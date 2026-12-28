import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import QRCode from 'qrcode'
import { config } from '../config'
import { q } from '../db'
import { APK_MIME, currentAppFile, isNewerApp, openAppFile, saveAppFile, type AppChannel, type AppFile } from '../lib/app-files'
import { safeFetch } from '../lib/net-guard'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { extractRawBody, isProdEnv, timingSafeStringEqual } from '../lib/website-security'
import { extractProxyClientIp } from '../app'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { releaseNotesFor } from '../../shared/app-release-notes'
import { BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '../../shared/corporate-footer'
import { bad, nowIso, safeJson } from '../util'
import { assertCookieCsrfIfBrowser, safePublicBaseUrl } from './helpers'

/** What a published version tells the apps and the download pages. Where the build comes from is never part of it. */
interface StoredReleaseInfo {
  version: string
  build: number
  /** Text sent with the release, if any. What people read comes from `releaseNotesFor`. */
  notes: string
  publishedAt: string
  apkSizeBytes?: number
  /** Fingerprint of the native parts in this app file. A phone with the same parts gets every change by itself. */
  runtimeVersion?: string
}

const runtimeOf = (raw: unknown): string | undefined => /^[a-f0-9]{40,64}$/.exec(String(raw ?? ''))?.[0]

/** The app file of a published version in the private release store. Stays on this server. */
interface ReleaseSource {
  info: StoredReleaseInfo
  assetUrl: string
  sha256?: string
}

/** Releases keep older APK/AAB files beside new ones: pick the highest version, not the first listed. */
export function newestReleaseAsset<T extends { name?: unknown }>(assets: T[], ext: string): T | undefined {
  const key = (name: string) => (/v?(\d+)\.(\d+)\.(\d+)/i.exec(name) ?? []).slice(1, 4).map(n => Number(n) || 0)
  return assets
    .filter(a => typeof a?.name === 'string' && a.name.toLowerCase().endsWith(ext))
    .map(a => ({ a, k: key(a.name as string) }))
    .sort((x, y) => (y.k[0] ?? 0) - (x.k[0] ?? 0) || (y.k[1] ?? 0) - (x.k[1] ?? 0) || (y.k[2] ?? 0) - (x.k[2] ?? 0))[0]?.a
}

const SOURCE_CACHE_MS = 5 * 60 * 1000
const sourceCache = new Map<AppChannel, { expiresAt: number; source: ReleaseSource | null }>()

let fetchSource: typeof safeFetch = safeFetch
/** Tests stand in for the release store. */
export function setReleaseSourceForTests(fn: typeof safeFetch | null): void {
  fetchSource = fn ?? safeFetch
  sourceCache.clear()
}

function releaseRepo(): string {
  const fromEnv = (process.env.BW_GITHUB_REPO || '').trim()
  const repo = fromEnv || String(q.get<{ value: string }>(`SELECT value FROM settings WHERE key = 'release:github_repo'`)?.value ?? '').trim()
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : ''
}

const CHANNEL_DEFAULTS: Record<
  AppChannel,
  {
    appName: string
    packageId: string
    defaultVersion: string
    defaultBuild: number
    settingKey: string
    tag: string
    iconUrl: string
    fileName: string
  }
> = {
  mobile: {
    appName: 'Betterway OS',
    fileName: 'Betterway-OS',
    packageId: 'com.betterwaymortgages.os',
    defaultVersion: '4.16.0',
    defaultBuild: 69,
    settingKey: 'release:mobile_latest',
    tag: 'mobile-latest',
    iconUrl: '/brand/betterway-os-ios-icon-3d.png',
  },
  inside: {
    appName: 'Betterway Inside',
    fileName: 'Betterway-Inside',
    packageId: 'com.betterwaymortgages.inside',
    defaultVersion: '1.4.0',
    defaultBuild: 16,
    settingKey: 'release:inside_latest',
    tag: 'inside-latest',
    iconUrl: '/brand/betterway-inside-ios-icon-3d.png',
  },
}

/** A text sent with a release, unless it is a build note, which is not for the people who use the app. */
function peopleNotes(raw: unknown): string {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!text || /https?:|github|commit|\bsha\b|merge|\bCI\b|webhook|react native|expo|kotlin|gradle|auto-published|\bmain\b|com\.betterway/i.test(text)) return ''
  return text.slice(0, 1200)
}

function readStoredRelease(channel: AppChannel): StoredReleaseInfo | null {
  const meta = CHANNEL_DEFAULTS[channel]
  try {
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, meta.settingKey)
    const r = row?.value ? safeJson<Partial<StoredReleaseInfo> | null>(row.value, null) : null
    if (!r || typeof r !== 'object' || !r.version) return null
    // Records saved by older versions also held links to the release store; only these fields leave this function.
    return {
      version: String(r.version),
      build: Number(r.build) || meta.defaultBuild,
      notes: peopleNotes(r.notes),
      publishedAt: String(r.publishedAt || ''),
      apkSizeBytes: Number(r.apkSizeBytes) > 0 ? Number(r.apkSizeBytes) : undefined,
      runtimeVersion: runtimeOf(r.runtimeVersion),
    }
  } catch {
    return null
  }
}

function sourceLookupOff(): boolean {
  if (fetchSource !== safeFetch) return false
  return process.env.NODE_ENV === 'test' || process.env.CI === 'true' || process.env.BW_DISABLE_GITHUB_RELEASE_LOOKUP === '1'
}

function sourceHeaders(accept: string): Record<string, string> {
  const token = (process.env.BW_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim()
  return { Accept: accept, 'User-Agent': 'BetterwayOS', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

/** The newest version in the private release store. Needs a read-only token (BW_GITHUB_TOKEN) once the store is private. */
async function latestSource(channel: AppChannel): Promise<ReleaseSource | null> {
  if (sourceLookupOff()) return null
  const cached = sourceCache.get(channel)
  if (cached && cached.expiresAt > Date.now()) return cached.source
  const meta = CHANNEL_DEFAULTS[channel]
  let source: ReleaseSource | null = null
  try {
    const repo = releaseRepo()
    if (repo) {
      const res = await fetchSource(`https://api.github.com/repos/${repo}/releases/tags/${meta.tag}`, {
        headers: sourceHeaders('application/vnd.github+json'),
        timeoutMs: 6000,
        allowedHostSuffixes: ['github.com'],
        label: 'Release store',
      })
      const data = res.ok ? ((await res.json().catch(() => null)) as Record<string, any> | null) : null
      const apk = newestReleaseAsset(Array.isArray(data?.assets) ? (data!.assets as Array<Record<string, any>>) : [], '.apk')
      if (data && apk && typeof apk.url === 'string') {
        const text = `${apk.name} ${data.name ?? ''} ${data.body ?? ''}`
        source = {
          assetUrl: apk.url,
          sha256: /^sha256:([a-f0-9]{64})$/i.exec(String(apk.digest ?? ''))?.[1],
          info: {
            version: /v?(\d+\.\d+\.\d+)/i.exec(text)?.[1] || meta.defaultVersion,
            build: Number(/build\s*#?\s*(\d+)/i.exec(text)?.[1]) || meta.defaultBuild,
            notes: peopleNotes(data.body),
            publishedAt: String(data.published_at || '').slice(0, 60),
            apkSizeBytes: Number(apk.size) > 0 ? Number(apk.size) : undefined,
            runtimeVersion: runtimeOf(/native parts ([a-f0-9]{40,64})/.exec(String(data.body ?? ''))?.[1]),
          },
        }
      }
    }
  } catch (err) {
    console.warn(`[app-files] the release store did not answer for ${channel}:`, (err as Error).message)
  }
  sourceCache.set(channel, { expiresAt: Date.now() + (source ? SOURCE_CACHE_MS : 60_000), source })
  return source
}

const fetching = new Map<AppChannel, Promise<AppFile | null>>()

/** The app file to hand out: the one on this server, or a newer one fetched once from the release store. */
async function appFileFor(channel: AppChannel): Promise<AppFile | null> {
  const have = currentAppFile(channel)
  const source = await latestSource(channel)
  if (!source || (have && !isNewerApp(source.info, have))) return have
  let job = fetching.get(channel)
  if (!job) {
    job = (async () => {
      try {
        const res = await fetchSource(source.assetUrl, {
          headers: sourceHeaders('application/octet-stream'),
          timeoutMs: 120_000,
          maxRedirects: 3,
          allowedHostSuffixes: ['github.com', 'githubusercontent.com'],
          label: 'Release store',
        })
        if (!res.ok || !res.body) throw new Error(`answer ${res.status}`)
        return await saveAppFile(channel, { ...source.info, sha256: source.sha256 }, Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]))
      } catch (err) {
        console.warn(`[app-files] ${channel} could not be fetched:`, (err as Error).message)
        return have
      }
    })().finally(() => fetching.delete(channel))
    fetching.set(channel, job)
  }
  return job
}

export const webhookSecret = () =>
  (process.env.BW_CMS_REVALIDATE_SECRET || '').trim() ||
  (process.env.BW_INTAKE_HMAC_SECRET || '').trim() ||
  (process.env.INTAKE_HMAC_SECRET || '').trim() ||
  config.intakeHmacSecret ||
  ''

function verifyReleaseWebhookOrOwner(req: FastifyRequest): { ok: true } | { ok: false; status: number; error: string } {
  if (req.user && isOwnerBwUser(req.user)) {
    assertCookieCsrfIfBrowser(req)
    return { ok: true }
  }
  const secret = webhookSecret()
  if (!secret) {
    return isProdEnv()
      ? { ok: false, status: 503, error: 'RELEASE_WEBHOOK_UNCONFIGURED: Owner session or signing secret required.' }
      : { ok: false, status: 401, error: 'Missing Owner session or webhook secret' }
  }
  const sig = String(req.headers['x-betterway-signature'] ?? '').trim()
  if (!sig) {
    return { ok: false, status: 401, error: 'Missing x-betterway-signature HMAC header' }
  }
  const rawBody = extractRawBody(req)
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`
  if (!timingSafeStringEqual(sig, expected)) {
    return { ok: false, status: 401, error: 'Invalid HMAC signature' }
  }
  return { ok: true }
}

/**
 * May the app ask people to install a new file? No, unless the Owner decides it for a build that must not be used any
 * more (BW_MOBILE_MIN_BUILD, BW_INSIDE_MIN_BUILD; not set). Every installed version asks only when the server says so.
 */
export const mustInstall = (channel: AppChannel, build: number): boolean =>
  build > 0 && build < (Number(channel === 'inside' ? process.env.BW_INSIDE_MIN_BUILD : process.env.BW_MOBILE_MIN_BUILD) || 0)

/**
 * Is there a newer app file for this phone? Only shown on the Apps page. Every change that keeps the native parts
 * reaches the phone by itself (routes/app-updates.ts). Older apps do not name their parts; there the build decides.
 */
export function needsNewAppFile(req: FastifyRequest, build: number, latestBuild: number, latestRuntime: string | undefined): boolean {
  if (build > latestBuild) return false
  const own = runtimeOf(req.headers['x-bw-app-runtime'])
  return own && latestRuntime ? own !== latestRuntime : build < latestBuild
}

async function resolveLatestRelease(channel: AppChannel): Promise<StoredReleaseInfo | null> {
  return readStoredRelease(channel) ?? (await latestSource(channel))?.info ?? null
}

/**
 * The latest Betterway OS phone release: BW_APP_VERSION / BW_APP_BUILD when set, else the published
 * `mobile-latest` release, else the built-in defaults. The download page and the phone's update check share it.
 */
export async function latestMobileAppRelease(): Promise<{ version: string; build: number; notes: string; runtimeVersion?: string }> {
  const meta = CHANNEL_DEFAULTS.mobile
  const resolved = await resolveLatestRelease('mobile')
  const version = (process.env.BW_APP_VERSION?.trim() || resolved?.version || meta.defaultVersion).trim()
  const parsed = Number(process.env.BW_APP_BUILD?.trim() || resolved?.build || meta.defaultBuild)
  const build = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : meta.defaultBuild
  return { version, build, notes: releaseNotesFor('mobile', version, resolved?.notes), runtimeVersion: resolved?.runtimeVersion }
}

export const appDownloadRoutes: FastifyPluginAsync = async app => {

  const buildManifest = async (channel: AppChannel) => {
    const meta = CHANNEL_DEFAULTS[channel]
    const resolved = await resolveLatestRelease(channel)
    const envVersion = (channel === 'inside' ? process.env.BW_INSIDE_VERSION : process.env.BW_APP_VERSION)?.trim()
    const envBuild = (channel === 'inside' ? process.env.BW_INSIDE_BUILD : process.env.BW_APP_BUILD)?.trim()
    const version = (envVersion || resolved?.version || meta.defaultVersion).trim()
    const parsedBuild = Number(envBuild || resolved?.build || meta.defaultBuild)
    const build = Number.isFinite(parsedBuild) && parsedBuild > 0 ? Math.trunc(parsedBuild) : meta.defaultBuild
    const base = safePublicBaseUrl()
    const publishedAt = resolved?.publishedAt || null

    return {
      ok: true,
      currentLatestOnly: true,
      appName: meta.appName,
      company: BW_COMPANY_NAME,
      website: BW_COMPANY_PRIMARY_WEBSITE,
      packageId: meta.packageId,
      iconUrl: meta.iconUrl,
      version,
      build,
      apkSizeBytes: currentAppFile(channel)?.size ?? resolved?.apkSizeBytes ?? null,
      publishedAt,
      mandatoryUpdate: false,
      downloadUrl: channel === 'inside' ? `${base}/get-inside` : `${base}/get-app`,
      insideManifestUrl: `${base}/inside-manifest.webmanifest`,
      androidApkUrl: channel === 'inside' ? `${base}/api/public/inside/apk` : `${base}/api/public/app/apk`,
      release: { version, build, title: `${meta.appName} ${version}`, notes: releaseNotesFor(channel, version, resolved?.notes), publishedAt: publishedAt || '' },
    }
  }

  const saveRelease = (channel: AppChannel, r: StoredReleaseInfo) => {
    q.run(
      `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      CHANNEL_DEFAULTS[channel].settingKey,
      JSON.stringify(r),
      nowIso(),
    )
    sourceCache.delete(channel)
  }

  const handleReleaseWebhook = (channel: AppChannel) => async (req: FastifyRequest, reply: FastifyReply) => {
    const auth = verifyReleaseWebhookOrOwner(req)
    if (!auth.ok) {
      return reply.code(auth.status).send({ ok: false, error: auth.error })
    }
    const meta = CHANNEL_DEFAULTS[channel]
    const body = (req.body ?? {}) as Record<string, any>
    const rawBuild = Number(body.buildNumber ?? body.build ?? meta.defaultBuild)
    const size = Number(body.assets?.androidApk?.sizeBytes ?? body.assets?.androidApk?.size ?? body.apkSizeBytes ?? 0)
    const release: StoredReleaseInfo = {
      version: String(body.version ?? meta.defaultVersion).trim().slice(0, 40) || meta.defaultVersion,
      build: Number.isInteger(rawBuild) && rawBuild > 0 ? rawBuild : meta.defaultBuild,
      notes: peopleNotes(body.notes),
      publishedAt: String(body.publishedAt ?? nowIso()).trim().slice(0, 60) || nowIso(),
      apkSizeBytes: Number.isFinite(size) && size > 0 ? Math.trunc(size) : undefined,
      runtimeVersion: runtimeOf(body.runtimeVersion),
    }
    saveRelease(channel, release)
    return { ok: true, currentLatestOnly: true, packageId: meta.packageId, iconUrl: meta.iconUrl, release: { ...release, notes: releaseNotesFor(channel, release.version, release.notes) } }
  }

  // The build sends the app file itself. Signed: HMAC-SHA256 of "channel|version|build|sha256 of the file|unix time".
  app.addContentTypeParser(APK_MIME, (_req, payload, done) => done(null, payload))
  const handleFileUpload = (channel: AppChannel) => async (req: FastifyRequest, reply: FastifyReply) => {
    const secret = webhookSecret()
    const h = (name: string) => String(req.headers[name] ?? '').trim()
    const [version, build, sha256, ts] = [h('x-bw-app-version'), h('x-bw-app-build'), h('x-bw-file-sha256').toLowerCase(), h('x-betterway-timestamp')]
    const expected = `sha256=${crypto.createHmac('sha256', secret || crypto.randomBytes(32)).update([channel, version, build, sha256, ts].join('|')).digest('hex')}`
    const fresh = /^\d{10}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) < 600
    if (!secret || !fresh || !timingSafeStringEqual(h('x-betterway-signature'), expected)) {
      return reply.code(401).send({ ok: false, error: 'This request was not accepted.' })
    }
    if (!/^\d+\.\d+\.\d+$/.test(version) || !/^\d{1,6}$/.test(build) || !/^[a-f0-9]{64}$/.test(sha256)) throw bad('Version, build and file check are required')
    if (!req.body || typeof (req.body as Readable).pipe !== 'function') throw bad('Send the app file')
    const file = await saveAppFile(channel, { version, build: Number(build), sha256 }, req.body as Readable)
    return { ok: true, version: file.version, build: file.build, size: file.size }
  }

  const handleDownload = (channel: AppChannel) => async (req: FastifyRequest, reply: FastifyReply) => {
    const meta = CHANNEL_DEFAULTS[channel]
    // Generous for an office behind one address, small enough that nobody can use the file to flood the server.
    const limit = checkDbRateLimit(`app-file:${extractProxyClientIp(req) || 'unknown'}`, 120, 60 * 60)
    if (!limit.allowed) return reply.code(429).send({ ok: false, error: 'Too many downloads from this connection. Please try again later.' })
    const file = await appFileFor(channel)
    const stream = file ? await openAppFile(file) : null
    if (!file || !stream) {
      return reply.code(404).send({ ok: false, error: 'The app file is not available right now. Please ask the Betterway office.' })
    }
    return reply
      .header('content-type', APK_MIME)
      .header('content-length', String(file.size))
      .header('content-disposition', `attachment; filename="${meta.fileName}-${file.version}.apk"`)
      .header('cache-control', 'private, no-cache')
      .header('x-robots-tag', 'noindex')
      .send(stream)
  }

  app.get('/api/public/app/info', async () => buildManifest('mobile'))
  app.get('/api/v1/public/mobile-release', async () => buildManifest('mobile'))
  app.post('/api/v1/public/mobile-release', handleReleaseWebhook('mobile'))
  app.put('/api/v1/public/mobile-release/file', { bodyLimit: 200 * 1024 * 1024 }, handleFileUpload('mobile'))
  app.get('/api/v1/public/inside-release', async () => buildManifest('inside'))
  app.post('/api/v1/public/inside-release', handleReleaseWebhook('inside'))
  app.put('/api/v1/public/inside-release/file', { bodyLimit: 200 * 1024 * 1024 }, handleFileUpload('inside'))

  app.get('/api/inside/update-status', async req => {
    const resolved = await resolveLatestRelease('inside')
    const base = safePublicBaseUrl()
    const meta = CHANNEL_DEFAULTS.inside
    const latestVersion = (process.env.BW_INSIDE_VERSION || '').trim() || resolved?.version || meta.defaultVersion
    const latestBuild = Number((process.env.BW_INSIDE_BUILD || '').trim() || resolved?.build || meta.defaultBuild)
    const build = Number(req.headers['x-bw-app-build'])
    return {
      ok: true,
      currentLatestOnly: true,
      packageId: meta.packageId,
      iconUrl: meta.iconUrl,
      latestVersion,
      latestBuild,
      minSupportedVersion: meta.defaultVersion,
      updateAvailable: mustInstall('inside', build),
      newerFile: build > 0 && needsNewAppFile(req, build, latestBuild, resolved?.runtimeVersion),
      forceReload: false,
      downloadUrl: `${base}/api/public/inside/apk`,
      releaseNotes: releaseNotesFor('inside', latestVersion, resolved?.notes),
    }
  })

  app.get('/api/public/app/qr.svg', async (_req, reply) => {
    const base = safePublicBaseUrl()
    const svg = await QRCode.toString(`${base}/get-app`, { type: 'svg', margin: 1, width: 220 })
    reply.header('content-type', 'image/svg+xml; charset=utf-8')
    return svg
  })

  app.get('/api/public/inside/qr.svg', async (_req, reply) => {
    const base = safePublicBaseUrl()
    const svg = await QRCode.toString(`${base}/get-inside`, { type: 'svg', margin: 1, width: 220 })
    reply.header('content-type', 'image/svg+xml; charset=utf-8')
    return svg
  })

  app.get('/api/public/app/apk', handleDownload('mobile'))
  app.get('/api/public/inside/apk', handleDownload('inside'))
}
