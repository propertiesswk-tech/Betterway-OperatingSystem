import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import QRCode from 'qrcode'
import { config } from '../config'
import { q } from '../db'
import { extractRawBody, isProdEnv, timingSafeStringEqual } from '../lib/website-security'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '../../shared/corporate-footer'
import { nowIso, safeJson } from '../util'
import { assertCookieCsrfIfBrowser, safePublicBaseUrl } from './helpers'

type ReleaseChannel = 'mobile' | 'inside'

interface StoredReleaseInfo {
  version: string
  build: number
  tag: string
  title: string
  notes: string
  publishedAt: string
  releaseUrl?: string
  commitSha?: string
  androidApkUrl?: string
  androidAabUrl?: string
  apkSizeBytes?: number
  apkFileName?: string
}

/** Releases keep older APK/AAB files beside new ones: pick the highest version, not the first listed. */
export function newestReleaseAsset<T extends { name?: unknown }>(assets: T[], ext: string): T | undefined {
  const key = (name: string) => (/v?(\d+)\.(\d+)\.(\d+)/i.exec(name) ?? []).slice(1, 4).map(n => Number(n) || 0)
  return assets
    .filter(a => typeof a?.name === 'string' && a.name.toLowerCase().endsWith(ext))
    .map(a => ({ a, k: key(a.name as string) }))
    .sort((x, y) => (y.k[0] ?? 0) - (x.k[0] ?? 0) || (y.k[1] ?? 0) - (x.k[1] ?? 0) || (y.k[2] ?? 0) - (x.k[2] ?? 0))[0]?.a
}

const GITHUB_CACHE_TTL_MS = 5 * 60 * 1000
const githubReleaseCache = new Map<ReleaseChannel, { expiresAt: number; repo: string; info: StoredReleaseInfo | null }>()

function resolveGithubReleaseRepo(): string {
  const fromEnv = (process.env.BW_GITHUB_REPO || '').trim()
  if (fromEnv) return fromEnv
  try {
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = 'release:github_repo'`)
    return String(row?.value ?? '').trim()
  } catch {
    return ''
  }
}

const CHANNEL_DEFAULTS: Record<
  ReleaseChannel,
  {
    appName: string
    packageId: string
    defaultVersion: string
    defaultBuild: number
    settingKey: string
    tag: string
    iconUrl: string
    defaultNotes: string
  }
> = {
  mobile: {
    appName: 'Betterway Mortgages OS',
    packageId: 'com.betterwaymortgages.os',
    defaultVersion: '4.8.0',
    defaultBuild: 60,
    settingKey: 'release:mobile_latest',
    tag: 'mobile-latest',
    iconUrl: '/brand/betterway-os-ios-icon-3d.png',
    defaultNotes: 'Betterway OS v4.8.0 — The full Mortgage Desk on the phone: eligibility for every bank with policy overrides, and the Proposal Studio (choose 1 to 3 banks, edit every rate and fee, save, PDF, Excel, WhatsApp); Eligibility and the Mortgage calculator on Home and on every case: bank-by-bank eligibility, the monthly instalment, cash to buy and a year-by-year repayment table, exact to the fils',
  },
  inside: {
    appName: 'Betterway Inside',
    packageId: 'com.betterwaymortgages.inside',
    defaultVersion: '1.3.5',
    defaultBuild: 14,
    settingKey: 'release:inside_latest',
    tag: 'inside-latest',
    iconUrl: '/brand/betterway-inside-ios-icon-3d.png',
    defaultNotes: 'Betterway Inside v1.3.5 — Also on Google Play internal testing',
  },
}

function readStoredRelease(channel: ReleaseChannel): StoredReleaseInfo | null {
  try {
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, CHANNEL_DEFAULTS[channel].settingKey)
    if (!row?.value) return null
    const parsed = safeJson<StoredReleaseInfo | null>(row.value, null)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function isAllowedReleaseUrl(candidate: string): boolean {
  try {
    const u = new URL(candidate)
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    return (
      host === 'github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host === 'os.betterwaymortgages.ae'
    )
  } catch {
    return false
  }
}

function shouldSkipGithubFallback(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    process.env.CI === 'true' ||
    Boolean(process.env.VITEST) ||
    process.env.BW_DISABLE_GITHUB_RELEASE_LOOKUP === '1'
  )
}

async function fetchLatestGithubRelease(channel: ReleaseChannel): Promise<StoredReleaseInfo | null> {
  if (shouldSkipGithubFallback()) return null
  const repo = resolveGithubReleaseRepo()
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) return null

  const now = Date.now()
  const cached = githubReleaseCache.get(channel)
  if (cached && cached.repo === repo && cached.expiresAt > now) {
    return cached.info
  }

  const meta = CHANNEL_DEFAULTS[channel]
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'BetterwayOS-ReleaseResolver/5',
    }
    const token = (process.env.GITHUB_TOKEN || process.env.BW_GITHUB_TOKEN || '').trim()
    if (token) headers.Authorization = `Bearer ${token}`

    const res = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(meta.tag)}`, {
      headers,
      signal: controller.signal,
    })
    if (!res.ok) {
      githubReleaseCache.set(channel, { expiresAt: now + GITHUB_CACHE_TTL_MS, repo, info: null })
      return null
    }
    const data = (await res.json().catch(() => null)) as Record<string, any> | null
    if (!data || typeof data !== 'object') {
      githubReleaseCache.set(channel, { expiresAt: now + GITHUB_CACHE_TTL_MS, repo, info: null })
      return null
    }

    const assets = Array.isArray(data.assets) ? (data.assets as Array<Record<string, any>>) : []
    const apkAsset = newestReleaseAsset(assets, '.apk')
    const aabAsset = newestReleaseAsset(assets, '.aab')

    const titleStr = String(data.name || `${meta.appName} (${meta.tag})`).trim()
    const bodyStr = String(data.body || '').trim()
    const apkName = typeof apkAsset?.name === 'string' ? apkAsset.name : ''
    const versionMatch = /v?(\d+\.\d+\.\d+)/i.exec(`${apkName} ${titleStr} ${bodyStr}`)
    const buildMatch = /build\s*#?\s*(\d+)/i.exec(`${titleStr} ${bodyStr}`)
    const commitMatch = /(?:commit|sha)[:\s`]+([a-f0-9]{7,40})/i.exec(bodyStr)

    const version = versionMatch?.[1] || meta.defaultVersion
    const parsedBuild = buildMatch ? Number(buildMatch[1]) : meta.defaultBuild
    const build = Number.isInteger(parsedBuild) && parsedBuild > 0 ? parsedBuild : meta.defaultBuild

    const rawApkUrl = typeof apkAsset?.browser_download_url === 'string' ? apkAsset.browser_download_url.trim() : ''
    const rawAabUrl = typeof aabAsset?.browser_download_url === 'string' ? aabAsset.browser_download_url.trim() : ''
    const rawReleaseUrl = typeof data.html_url === 'string' ? data.html_url.trim() : ''
    const rawCommit = commitMatch?.[1] || (typeof data.target_commitish === 'string' && /^[a-f0-9]{7,40}$/i.test(data.target_commitish) ? data.target_commitish : '')

    const info: StoredReleaseInfo = {
      version,
      build,
      tag: String(data.tag_name || meta.tag).trim().slice(0, 60),
      title: titleStr.slice(0, 180),
      notes: (bodyStr || meta.defaultNotes).slice(0, 1200),
      publishedAt: String(data.published_at || data.created_at || '').trim().slice(0, 60),
      commitSha: rawCommit ? rawCommit.slice(0, 40) : undefined,
      releaseUrl: isAllowedReleaseUrl(rawReleaseUrl) ? rawReleaseUrl : undefined,
      androidApkUrl: isAllowedReleaseUrl(rawApkUrl) ? rawApkUrl : undefined,
      androidAabUrl: isAllowedReleaseUrl(rawAabUrl) ? rawAabUrl : undefined,
      apkSizeBytes: typeof apkAsset?.size === 'number' && apkAsset.size > 0 ? Math.trunc(apkAsset.size) : undefined,
      apkFileName: apkName ? apkName.slice(0, 180) : undefined,
    }
    githubReleaseCache.set(channel, { expiresAt: now + GITHUB_CACHE_TTL_MS, repo, info })
    return info
  } catch {
    githubReleaseCache.set(channel, { expiresAt: now + 60_000, repo, info: null })
    return null
  } finally {
    clearTimeout(timer)
  }
}

function verifyReleaseWebhookOrOwner(req: FastifyRequest): { ok: true } | { ok: false; status: number; error: string } {
  if (req.user && isOwnerBwUser(req.user)) {
    assertCookieCsrfIfBrowser(req)
    return { ok: true }
  }
  const secret =
    (process.env.BW_CMS_REVALIDATE_SECRET || '').trim() ||
    (process.env.BW_INTAKE_HMAC_SECRET || '').trim() ||
    (process.env.INTAKE_HMAC_SECRET || '').trim() ||
    config.intakeHmacSecret ||
    ''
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

async function resolveLatestRelease(channel: ReleaseChannel): Promise<StoredReleaseInfo | null> {
  const stored = readStoredRelease(channel)
  if (stored) return stored
  return fetchLatestGithubRelease(channel)
}

/**
 * The latest Betterway OS phone release: BW_APP_VERSION / BW_APP_BUILD when set, else the published
 * `mobile-latest` release, else the built-in defaults. The download page and the phone's update check share it.
 */
export async function latestMobileAppRelease(): Promise<{ version: string; build: number; notes: string }> {
  const meta = CHANNEL_DEFAULTS.mobile
  const resolved = await resolveLatestRelease('mobile')
  const version = (process.env.BW_APP_VERSION?.trim() || resolved?.version || meta.defaultVersion).trim()
  const parsed = Number(process.env.BW_APP_BUILD?.trim() || resolved?.build || meta.defaultBuild)
  const build = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : meta.defaultBuild
  return { version, build, notes: resolved?.notes || meta.defaultNotes }
}

export const appDownloadRoutes: FastifyPluginAsync = async app => {

  const buildManifest = async (channel: ReleaseChannel) => {
    const meta = CHANNEL_DEFAULTS[channel]
    const resolved = await resolveLatestRelease(channel)
    const envVersion = (channel === 'inside' ? process.env.BW_INSIDE_VERSION : process.env.BW_APP_VERSION)?.trim()
    const envBuild = (channel === 'inside' ? process.env.BW_INSIDE_BUILD : process.env.BW_APP_BUILD)?.trim()
    const version = (envVersion || resolved?.version || meta.defaultVersion).trim()
    const parsedBuild = Number(envBuild || resolved?.build || meta.defaultBuild)
    const build = Number.isFinite(parsedBuild) && parsedBuild > 0 ? Math.trunc(parsedBuild) : meta.defaultBuild
    const base = safePublicBaseUrl()
    const envApk = (channel === 'inside' ? process.env.BW_INSIDE_APK_URL : process.env.BW_ANDROID_APK_URL)?.trim()
    const apkEndpoint = channel === 'inside' ? `${base}/api/public/inside/apk` : `${base}/api/public/app/apk`
    const latestApkUrl = envApk || resolved?.androidApkUrl || apkEndpoint

    const release: StoredReleaseInfo = resolved ?? {
      version,
      build,
      tag: meta.tag,
      title: `${meta.appName} v${version} (build ${build})`,
      notes: meta.defaultNotes,
      publishedAt: '',
    }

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
      commitSha: release.commitSha ?? null,
      apkSizeBytes: release.apkSizeBytes ?? null,
      apkFileName: release.apkFileName ?? null,
      publishedAt: release.publishedAt || null,
      releaseUrl: release.releaseUrl ?? null,
      mandatoryUpdate: false,
      downloadUrl: channel === 'inside' ? `${base}/get-inside` : `${base}/get-app`,
      insideManifestUrl: `${base}/inside-manifest.webmanifest`,
      androidApkUrl: latestApkUrl,
      release,
    }
  }

  const handleReleaseWebhook = (channel: ReleaseChannel) => async (req: FastifyRequest, reply: FastifyReply) => {
    const auth = verifyReleaseWebhookOrOwner(req)
    if (!auth.ok) {
      return reply.code(auth.status).send({ ok: false, error: auth.error })
    }
    const meta = CHANNEL_DEFAULTS[channel]
    const body = (req.body ?? {}) as Record<string, unknown>
    const version = String(body.version ?? meta.defaultVersion).trim().slice(0, 40) || meta.defaultVersion
    const rawBuild = Number(body.buildNumber ?? body.build ?? meta.defaultBuild)
    const build = Number.isInteger(rawBuild) && rawBuild > 0 ? rawBuild : meta.defaultBuild
    const assets = (body.assets && typeof body.assets === 'object' ? body.assets : {}) as Record<string, any>
    const rawApkUrl = typeof assets?.androidApk?.url === 'string' ? assets.androidApk.url.trim() : ''
    const rawAabUrl = typeof assets?.androidAab?.url === 'string' ? assets.androidAab.url.trim() : ''
    const rawReleaseUrl = typeof body.releaseUrl === 'string' ? body.releaseUrl.trim() : ''
    const rawApkSize = Number(assets?.androidApk?.size ?? body.apkSizeBytes ?? 0)
    const rawApkName = typeof assets?.androidApk?.name === 'string' ? assets.androidApk.name.trim() : ''

    const stored: StoredReleaseInfo = {
      version,
      build,
      tag: String(body.tag ?? meta.tag).trim().slice(0, 60) || meta.tag,
      title: String(body.title ?? `${meta.appName} v${version} (build ${build})`).trim().slice(0, 180),
      notes: String(body.notes ?? '').trim().slice(0, 1200),
      publishedAt: String(body.publishedAt ?? nowIso()).trim().slice(0, 60) || nowIso(),
      commitSha: typeof body.commitSha === 'string' ? body.commitSha.trim().slice(0, 40) : undefined,
      releaseUrl: isAllowedReleaseUrl(rawReleaseUrl) ? rawReleaseUrl : undefined,
      androidApkUrl: isAllowedReleaseUrl(rawApkUrl) ? rawApkUrl : undefined,
      androidAabUrl: isAllowedReleaseUrl(rawAabUrl) ? rawAabUrl : undefined,
      apkSizeBytes: Number.isFinite(rawApkSize) && rawApkSize > 0 ? Math.trunc(rawApkSize) : undefined,
      apkFileName: rawApkName ? rawApkName.slice(0, 180) : undefined,
    }
    q.run(
      `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      meta.settingKey,
      JSON.stringify(stored),
      nowIso(),
    )
    githubReleaseCache.delete(channel)
    return { ok: true, currentLatestOnly: true, packageId: meta.packageId, iconUrl: meta.iconUrl, release: stored }
  }

  app.get('/api/public/app/info', async () => buildManifest('mobile'))
  app.get('/api/v1/public/mobile-release', async () => buildManifest('mobile'))
  app.post('/api/v1/public/mobile-release', handleReleaseWebhook('mobile'))
  app.get('/api/v1/public/inside-release', async () => buildManifest('inside'))
  app.post('/api/v1/public/inside-release', handleReleaseWebhook('inside'))

  app.get('/api/inside/update-status', async () => {
    const resolved = await resolveLatestRelease('inside')
    const base = safePublicBaseUrl()
    const meta = CHANNEL_DEFAULTS.inside
    const latestVersion = (process.env.BW_INSIDE_VERSION || '').trim() || resolved?.version || meta.defaultVersion
    const latestBuild = Number((process.env.BW_INSIDE_BUILD || '').trim() || resolved?.build || meta.defaultBuild)
    return {
      ok: true,
      currentLatestOnly: true,
      packageId: meta.packageId,
      iconUrl: meta.iconUrl,
      latestVersion,
      latestBuild,
      minSupportedVersion: meta.defaultVersion,
      updateAvailable: false,
      forceReload: false,
      downloadUrl: `${base}/api/public/inside/apk`,
      releaseUrl: resolved?.releaseUrl || resolved?.androidApkUrl || undefined,
      releaseNotes: resolved?.notes || meta.defaultNotes,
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

  app.get('/api/public/app/apk', async (_req, reply) => {
    const resolved = await resolveLatestRelease('mobile')
    const configured = process.env.BW_ANDROID_APK_URL || resolved?.androidApkUrl
    if (configured) return reply.redirect(configured)
    return reply.code(404).send({
      ok: false,
      error: 'Direct APK download URL is configured via BW_ANDROID_APK_URL or mobile-latest GitHub Release webhook.',
    })
  })

  app.get('/api/public/inside/apk', async (_req, reply) => {
    const resolved = await resolveLatestRelease('inside')
    const configured = process.env.BW_INSIDE_APK_URL || resolved?.androidApkUrl
    if (configured) return reply.redirect(configured)
    return reply.code(404).send({
      ok: false,
      error: 'Direct Betterway Inside APK download URL is configured via BW_INSIDE_APK_URL or inside-latest GitHub Release webhook.',
    })
  })
}
