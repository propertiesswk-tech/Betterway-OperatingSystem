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
  }
> = {
  mobile: {
    appName: 'Betterway Mortgages OS',
    packageId: 'com.betterwaymortgages.os',
    defaultVersion: '4.2.0',
    defaultBuild: 50,
    settingKey: 'release:mobile_latest',
    tag: 'mobile-latest',
  },
  inside: {
    appName: 'Betterway Inside',
    packageId: 'com.betterwaymortgages.inside',
    defaultVersion: '1.2.1',
    defaultBuild: 5,
    settingKey: 'release:inside_latest',
    tag: 'inside-latest',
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

export const appDownloadRoutes: FastifyPluginAsync = async app => {
  const buildManifest = (channel: ReleaseChannel) => {
    const meta = CHANNEL_DEFAULTS[channel]
    const stored = readStoredRelease(channel)
    const envVersion = (channel === 'inside' ? process.env.BW_INSIDE_VERSION : process.env.BW_APP_VERSION)?.trim()
    const envBuild = (channel === 'inside' ? process.env.BW_INSIDE_BUILD : process.env.BW_APP_BUILD)?.trim()
    const version = (envVersion || stored?.version || meta.defaultVersion).trim()
    const parsedBuild = Number(envBuild || stored?.build || meta.defaultBuild)
    const build = Number.isFinite(parsedBuild) && parsedBuild > 0 ? Math.trunc(parsedBuild) : meta.defaultBuild
    const base = safePublicBaseUrl()
    const envApk = (channel === 'inside' ? process.env.BW_INSIDE_APK_URL : process.env.BW_ANDROID_APK_URL)?.trim()
    const apkEndpoint = channel === 'inside' ? `${base}/api/public/inside/apk` : `${base}/api/public/app/apk`
    return {
      ok: true,
      appName: meta.appName,
      company: BW_COMPANY_NAME,
      website: BW_COMPANY_PRIMARY_WEBSITE,
      packageId: meta.packageId,
      version,
      build,
      mandatoryUpdate: false,
      downloadUrl: channel === 'inside' ? `${base}/get-inside` : `${base}/get-app`,
      insideManifestUrl: `${base}/inside-manifest.webmanifest`,
      androidApkUrl: envApk || stored?.androidApkUrl || apkEndpoint,
      release: stored ?? {
        version,
        build,
        tag: meta.tag,
        title: `${meta.appName} v${version} (build ${build})`,
        notes: 'Betterway OS v5 UAE Mortgage Advisory & Operations Suite',
        publishedAt: '',
      },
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
    }
    q.run(
      `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      meta.settingKey,
      JSON.stringify(stored),
      nowIso(),
    )
    return { ok: true, packageId: meta.packageId, release: stored }
  }

  app.get('/api/public/app/info', async () => buildManifest('mobile'))
  app.get('/api/v1/public/mobile-release', async () => buildManifest('mobile'))
  app.post('/api/v1/public/mobile-release', handleReleaseWebhook('mobile'))
  app.get('/api/v1/public/inside-release', async () => buildManifest('inside'))
  app.post('/api/v1/public/inside-release', handleReleaseWebhook('inside'))

  app.get('/api/inside/update-status', async () => {
    const stored = readStoredRelease('inside')
    const base = safePublicBaseUrl()
    const latestVersion = (process.env.BW_INSIDE_VERSION || '').trim() || stored?.version || '1.2.1'
    const latestBuild = Number((process.env.BW_INSIDE_BUILD || '').trim() || stored?.build || 5)
    return {
      ok: true,
      packageId: 'com.betterwaymortgages.inside',
      latestVersion,
      latestBuild,
      minSupportedVersion: '1.2.1',
      updateAvailable: false,
      forceReload: false,
      downloadUrl: `${base}/api/public/inside/apk`,
      releaseUrl: stored?.releaseUrl || stored?.androidApkUrl || undefined,
      releaseNotes: 'Betterway Inside v1.2.1 — LiveKit HD Calls, Client Vault FLAG_SECURE & Always-On Alerts',
    }
  })

  app.get('/api/public/app/qr.svg', async (_req, reply) => {
    const base = safePublicBaseUrl()
    const svg = await QRCode.toString(`${base}/get-app`, { type: 'svg', margin: 1, width: 220 })
    reply.header('content-type', 'image/svg+xml; charset=utf-8')
    return svg
  })

  app.get('/api/public/app/apk', async (_req, reply) => {
    const stored = readStoredRelease('mobile')
    const configured = process.env.BW_ANDROID_APK_URL || stored?.androidApkUrl
    if (configured) return reply.redirect(configured)
    return reply.code(404).send({
      ok: false,
      error: 'Direct APK download URL is configured via BW_ANDROID_APK_URL or mobile-latest GitHub Release webhook.',
    })
  })

  app.get('/api/public/inside/apk', async (_req, reply) => {
    const stored = readStoredRelease('inside')
    const configured = process.env.BW_INSIDE_APK_URL || stored?.androidApkUrl
    if (configured) return reply.redirect(configured)
    return reply.code(404).send({
      ok: false,
      error: 'Direct Betterway Inside APK download URL is configured via BW_INSIDE_APK_URL or inside-latest GitHub Release webhook.',
    })
  })
}
