import type { FastifyPluginAsync } from 'fastify'
import QRCode from 'qrcode'
import { BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '../../shared/corporate-footer'
import { safePublicBaseUrl } from './helpers'

export const appDownloadRoutes: FastifyPluginAsync = async app => {
  const buildManifest = (channel: 'mobile' | 'inside') => {
    const version = process.env.BW_APP_VERSION || '5.0.0'
    const build = Number(process.env.BW_APP_BUILD || 500)
    const base = safePublicBaseUrl()
    return {
      ok: true,
      appName: channel === 'inside' ? 'Betterway Inside' : 'Betterway Mortgages OS',
      company: BW_COMPANY_NAME,
      website: BW_COMPANY_PRIMARY_WEBSITE,
      packageId: channel === 'inside' ? 'ae.betterwaymortgages.inside' : 'ae.betterwaymortgages.os',
      version,
      build,
      mandatoryUpdate: false,
      downloadUrl: `${base}/app`,
      insideManifestUrl: `${base}/inside-manifest.webmanifest`,
      androidApkUrl: process.env.BW_ANDROID_APK_URL || `${base}/api/public/app/apk`,
    }
  }

  app.get('/api/public/app/info', async () => buildManifest('mobile'))
  app.get('/api/v1/public/mobile-release', async () => buildManifest('mobile'))
  app.get('/api/v1/public/inside-release', async () => buildManifest('inside'))

  app.get('/api/inside/update-status', async () => ({
    ok: true,
    latestVersion: process.env.BW_APP_VERSION || '5.0.0',
    minSupportedVersion: '5.0.0',
    updateAvailable: false,
    forceReload: false,
    releaseNotes: 'Betterway OS v5 — UAE Mortgage Advisory, Client Portal & Sovereign DIFC Suite',
  }))

  app.get('/api/public/app/qr.svg', async (_req, reply) => {
    const base = safePublicBaseUrl()
    const svg = await QRCode.toString(`${base}/inside`, { type: 'svg', margin: 1, width: 220 })
    reply.header('content-type', 'image/svg+xml; charset=utf-8')
    return svg
  })

  app.get('/api/public/app/apk', async (_req, reply) => {
    const configured = process.env.BW_ANDROID_APK_URL
    if (configured) return reply.redirect(configured)
    return reply.code(404).send({
      ok: false,
      error: 'Direct APK download URL is configured via BW_ANDROID_APK_URL in production releases.',
    })
  })
}
