import { createHash } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { Readable } from 'node:stream'
import Fastify, { type FastifyInstance, type FastifyPluginAsync, type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import fastifyStatic from '@fastify/static'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import type Database from 'better-sqlite3'
import { ZodError } from 'zod'
import { config } from './config'
import { getSetting } from './settings'
import { bindDb, currentDb, enterDb, inDemo, mainDb as globalMainDb } from './db'
import { consumeStreamTicketWithMeta, isDemoStreamTicket, loadUser, userFromApiKey, userFromToken, type SessionUser } from './auth'
import type { Ctx } from './engine'
import { friendlyValidation, publicErrorText } from './lib/friendly-errors'
import { seesSystemDetails } from '../shared/bw-staff-access'
import { isPrivateIp } from './lib/net-guard'
import { assertRbacPermission, resolveRequiredApiPermission } from './lib/rbac-enforce'
import { withShareCard } from './lib/share-card'
import {
  getCloudflareEdgeSecret,
  isProdEnv,
  isTrustedProxyPeer,
  timingSafeStringEqual,
} from './lib/website-security'
import { ensureLiveRatesPersistenceRegistered } from './domain/live-rates-db'
import { registerTaskAlerts } from './domain/task-alerts'
import { registerPositionRules } from './domain/position-rules'
import { registerMoneyRules } from './domain/money-records'
import { HttpError } from './util'
import { websiteCompatRoutes } from './routes/website-compat'
import { clientPortalRoutes } from './routes/client-portal'
import { partnerPortalRoutes } from './routes/partner-portal'
import { hikvisionRoutes } from './routes/hikvision'
import { ratesRoutes } from './routes/rates'
import { caseLoginRoutes } from './routes/case-logins'
import { mortgageDeskRoutes } from './routes/mortgage-desk'
import { advisorDeskRoutes } from './routes/advisor-desk'
import { authRoutes } from './routes/auth'
import { metaRoutes } from './routes/meta'
import { crudRoutes } from './routes/crud'
import { panelRoutes } from './routes/panel'
import { fileRoutes } from './routes/files'
import { recordFileRoutes } from './routes/record-files'
import { statementCtoRoutes } from './routes/statement-cto'
import { uploadRoutes } from './routes/uploads'
import { bankFormsRoutes } from './routes/bank-forms'
import { syncRoutes } from './routes/sync'
import { layoutRoutes } from './routes/layout'
import { adminRoutes } from './routes/admin'
import { appDownloadRoutes } from './routes/app-download'
import { appUpdateRoutes } from './routes/app-updates'
import { ownerHomeRoutes } from './routes/owner-home'
import { ownerSuiteRoutes } from './routes/owner-suite'
import { bwOpsRoutes } from './routes/bw-ops'
import { homeBoardRoutes } from './routes/home-board'
import { workRoutes } from './routes/work'
import { crmVaultRoutes } from './routes/crm-vault'
import { financeRoutes } from './routes/finance'
import { commissionsRoutes } from './routes/commissions'
import { complianceRoutes } from './routes/compliance'
import { checkInRoutes } from './routes/check-in'
import { fieldGpsRoutes } from './routes/field-gps'
import { hrDeskRoutes } from './routes/hr-desk'
import { chatRoutes } from './routes/chat'
import { insideAppRoutes } from './routes/inside-app'
import { pbxRoutes } from './routes/pbx'
import { pushRoutes } from './routes/push'
import { studioRoutes } from './routes/studio'
import { academyRoutes } from './routes/academy'
import { omniAiRoutes } from './routes/omni-ai'
import { utilitiesRoutes } from './routes/utilities'
import { websiteRoutes } from './routes/website'
import { mobileV1Routes } from './routes/mobile-v1'
import { desksRoutes } from './routes/desks'
import { officeRecordRoutes } from './routes/office-records'
import { staffDayRoutes } from './routes/staff-day'
import { registerLiveDataPings } from './lib/live-data'
import { coldCallingRoutes } from './routes/cold-calling'
import { attendanceSheetRoutes } from './routes/attendance-sheet'
import { assignWorkRoutes } from './routes/assign-work'
import { callingListRoutes } from './routes/calling-lists'
import { brandKitRoutes } from './routes/brand-kit'
import { enquiryDeskRoutes } from './routes/enquiry-desk'
import { salariesRoutes } from './routes/salaries'
import { caseGroupRoutes } from './routes/case-groups'
import { staffFollowUpRoutes } from './routes/staff-follow-up'
import { staffMoneyRoutes } from './routes/staff-money'
import { teamDeskRoutes } from './routes/team-desk'
import { permanentRefRoutes } from './routes/permanent-ref'
import { meetingsRoutes } from './routes/meetings'
import { googleWorkspaceRoutes } from './routes/google-workspace'
import { socialMediaRoutes } from './routes/social-media'
import { companyVaultRoutes } from './routes/company-vault'
import { onboardingKitsRoutes } from './routes/onboarding-kits'
import { DemoAccount, demoBuild } from './demo/account'
import { demoRoutes } from './routes/demo'

export const COOKIE = 'bw_sid'
export const DEMO_PREFIX = 'demo.'

declare module 'fastify' {
  interface FastifyInstance {
    demo: DemoAccount
  }
  interface FastifyRequest {
    rawBody?: string
    user: SessionUser | null
    ctx: Ctx
    sessionHash?: string
    sessionDeviceId?: string
    isDemoSession?: boolean
    isApiKey?: boolean
    _demoDb?: Database.Database | null
    _baseDb?: Database.Database | null
  }
}

export interface BuildAppOptions {
  mainDb?: Database.Database
  extraRoutes?: FastifyPluginAsync[]
}

const POISON_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 32 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map(item => stripDangerousKeys(item, depth + 1))
  }
  const out: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (POISON_KEYS.has(key)) continue
    out[key] = stripDangerousKeys((value as Record<string, unknown>)[key], depth + 1)
  }
  return out
}

function parseSafeJsonBody(raw: string): unknown {
  if (!raw || !raw.trim()) return {}
  const parsed = JSON.parse(raw, (key, val) => (POISON_KEYS.has(key) ? undefined : val))
  return stripDangerousKeys(parsed)
}

function parseSafeFormUrlEncoded(raw: string): Record<string, unknown> {
  const params = new URLSearchParams(raw)
  const out: Record<string, unknown> = Object.create(null)
  for (const [key, val] of params.entries()) {
    if (POISON_KEYS.has(key)) continue
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      const prev = out[key]
      out[key] = Array.isArray(prev) ? [...prev, val] : [prev, val]
    } else {
      out[key] = val
    }
  }
  return out
}

export function redactUrl(rawUrl: string): string {
  const redactedPath = String(rawUrl || '')
    .replace(
      /^(\/api\/(?:v1\/)?(?:public|intake|attendance|case-logins\/bank-mail-webhook|share|sign|invite|reset|tracking|track)\/(?:vcard\/|webhook\/|token\/)?)[^/?#]+/i,
      '$1[REDACTED]',
    )
  try {
    const u = new URL(redactedPath, 'http://localhost')
    for (const k of ['ticket', 'token', 'sig', 'signature', 'key', 'secret', 'password']) {
      if (u.searchParams.has(k)) u.searchParams.set(k, '[REDACTED]')
    }
    return u.pathname + (u.search ? u.search : '')
  } catch {
    return redactedPath
      .replace(/([?&](?:ticket|token|sig|signature|key|secret|password)=)[^&#]*/gi, '$1[REDACTED]')
      .split('#')[0] ?? '/'
  }
}

/** Extract verified proxy IP from Cloudflare, CloudFront, or XFF headers (only call after peer trust check!). */
export function extractProxyClientIp(headersOrReq: Record<string, any> | FastifyRequest | undefined): string | null {
  if (!headersOrReq) return null
  const isReq = 'headers' in headersOrReq && ('raw' in headersOrReq || 'socket' in headersOrReq || 'ip' in headersOrReq)
  let headers: Record<string, any> | undefined
  if (isReq) {
    const req = headersOrReq as FastifyRequest
    const peer = req.raw?.socket?.remoteAddress || req.ip
    if (!config.trustProxy || !isTrustedProxyPeer(peer)) return null
    headers = req.headers
  } else {
    headers = headersOrReq as Record<string, any>
  }
  if (!headers) return null

  const cf = headers['cf-connecting-ip']
  if (typeof cf === 'string' && cf.trim() && (!isProdEnv() || config.behindCloudflare)) {
    const clean = cf.trim().replace(/^::ffff:/i, '')
    if (net.isIP(clean)) return clean
  }

  const cfViewer = headers['cloudfront-viewer-address']
  if (typeof cfViewer === 'string' && cfViewer.trim()) {
    const raw = cfViewer.trim()
    const hostPart = raw.startsWith('[')
      ? raw.slice(1, raw.indexOf(']') > 0 ? raw.indexOf(']') : undefined)
      : raw.includes(':') && raw.indexOf(':') === raw.lastIndexOf(':')
        ? raw.slice(0, raw.lastIndexOf(':'))
        : raw
    const clean = hostPart.replace(/^::ffff:/i, '')
    if (net.isIP(clean)) return clean
  }

  const xff = headers['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim()) {
    const parts = xff
      .split(',')
      .map(s => s.trim().replace(/^::ffff:/i, ''))
      .filter(s => net.isIP(s) !== 0)
    if (parts.length) {
      for (let i = parts.length - 1; i >= 0; i--) {
        if (!isPrivateIp(parts[i]!)) return parts[i]!
      }
      return parts[0]!
    }
  }
  return null
}

export function rateLimitKey(req: FastifyRequest): string {
  const peer = String(req.raw?.socket?.remoteAddress || req.ip || '127.0.0.1').replace(/^::ffff:/i, '')
  if (config.trustProxy && isTrustedProxyPeer(peer)) {
    const proxied = extractProxyClientIp(req.headers)
    if (proxied) return proxied
  }
  return peer
}

export function rateLimitClientKey(req: FastifyRequest): string {
  if (req.user?.id) {
    return `user:${req.isDemoSession ? 'demo:' : ''}${req.user.id}${req.user.apiKey ? ':key' : ''}`
  }
  return rateLimitKey(req)
}

const PUBLIC_EXACT_PATHS = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/v1/auth/login',
  '/api/auth/logout',
  '/api/v1/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/branding',
  '/api/auth/google/config',
  '/api/auth/google/start',
  '/api/auth/google/callback',
  '/api/auth/qr-session',
  '/api/inside/update-status',
  '/api/push/vapid-public-key',
  '/api/v1/mobile/update-status',
  '/api/v1/attendance/hikvision',
  '/api/v1/rates/cron-sync',
  '/api/v1/case-logins/bank-mail-webhook',
  '/api/live',
  '/api/app/download',
])

/** What a person signed in with a temporary password may still call. */
const TEMP_PASSWORD_PATHS = new Set([
  '/api/auth/me',
  '/api/v1/auth/me',
  '/api/auth/change-password',
  '/api/v1/auth/change-password',
  '/api/auth/logout',
  '/api/v1/auth/logout',
])

const PUBLIC_PREFIX_PATHS = [
  '/api/v1/intake/',
  '/api/v1/live-chat/',
  '/api/v1/public/',
  '/api/public/',
  '/api/v1/portal/',
  '/api/v1/partner-portal/',
]

/** Never answered from the demo account: signing in, the app files and versions, and what other systems send us. */
const REAL_SYSTEM_ONLY = ['/api/health', '/api/auth/login', '/api/v1/auth/login', '/api/auth/qr-session', '/api/app/', '/api/public/app', '/api/public/inside', '/api/v1/mobile/update-status', '/api/inside/update-status', '/api/v1/public/app-updates', '/api/v1/public/mobile-release', '/api/v1/public/inside-release', '/api/v1/intake/', '/api/v1/attendance/hikvision', '/api/v1/rates/cron-sync', '/api/v1/case-logins/bank-mail-webhook']
const isRealSystemOnly = (pathname: string): boolean => !pathname.endsWith('/approve') && REAL_SYSTEM_ONLY.some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))

const SSE_STREAM_PATHS = new Set([
  '/api/chat/stream',
  '/api/inside/stream',
  '/api/field-gps/stream',
  '/api/notifications/stream',
])

const liveKitOrigins = new WeakMap<object, { value: string; until: number }>()
/** The team-call server's own address, for the browser's list of places a page may talk to. */
function liveKitHttpOrigin(): string {
  const known = liveKitOrigins.get(currentDb())
  if (known && Date.now() < known.until) return known.value || "'self'"
  let value = ''
  try {
    const url = new URL(String(getSetting('livekit_url') || process.env.LIVEKIT_URL || '').trim().replace(/^ws/i, 'http'))
    if (/^https?:$/.test(url.protocol)) value = url.origin
  } catch {
    /* not set up */
  }
  liveKitOrigins.set(currentDb(), { value, until: Date.now() + 60_000 })
  return value || "'self'"
}

function isPublicApiPath(pathname: string): boolean {
  if (!pathname.startsWith('/api')) return true
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true
  if (pathname.startsWith('/api/auth/qr-session/') && !pathname.endsWith('/approve')) return true
  return PUBLIC_PREFIX_PATHS.some(prefix => pathname.startsWith(prefix))
}

function resolveOriginCorsPolicy(origin: string): { allowed: boolean; allowCredentials: boolean } {
  const clean = origin.trim()
  if (!clean || clean === 'null') {
    return { allowed: false, allowCredentials: false }
  }
  const normOrigin = clean.replace(/\/+$/, '').toLowerCase()
  const prod = isProdEnv()

  const isBwDomainOrigin = prod
    ? /^https:\/\/([a-z0-9-]+\.)?betterwaymortgages\.(ae|com)$/i.test(normOrigin)
    : /^https?:\/\/([a-z0-9-]+\.)?betterwaymortgages\.(ae|com)$/i.test(normOrigin)

  let isWebsiteOrBaseOrigin = false
  for (const rawUrl of [config.websiteUrl, config.baseUrl]) {
    if (!rawUrl) continue
    try {
      if (new URL(rawUrl).origin.toLowerCase() === normOrigin) {
        isWebsiteOrBaseOrigin = true
        break
      }
    } catch {
      /* ignore invalid URL */
    }
  }

  const isConfiguredCorsOrigin = config.corsAllowedOrigins.includes(normOrigin)
  const escapedAmplifyId = config.amplifyAppId ? config.amplifyAppId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : ''
  const isAmplifyOrigin =
    !!escapedAmplifyId && new RegExp(`^https://[a-z0-9-]+\\.${escapedAmplifyId}\\.amplifyapp\\.com$`, 'i').test(normOrigin)
  const isDevLocalhost = !prod && /^https?:\/\/localhost(:\d+)?$/i.test(normOrigin)
  const isCapacitorOrigin = /^(?:capacitor|ionic):\/\/localhost(:\d+)?$/i.test(normOrigin)
  const isHttpsLocalhost = /^https:\/\/localhost(:\d+)?$/i.test(normOrigin)

  const allowed =
    isBwDomainOrigin ||
    isWebsiteOrBaseOrigin ||
    isConfiguredCorsOrigin ||
    isAmplifyOrigin ||
    isDevLocalhost ||
    isCapacitorOrigin ||
    isHttpsLocalhost

  const allowCredentials =
    isBwDomainOrigin ||
    isWebsiteOrBaseOrigin ||
    isConfiguredCorsOrigin ||
    isAmplifyOrigin ||
    isDevLocalhost ||
    isCapacitorOrigin

  return { allowed, allowCredentials }
}

const MAX_SIZED_ANSWER = 30 * 1024 * 1024
function* inPieces(buf: Buffer): Generator<Buffer> {
  for (let i = 0; i < buf.length; i += 1024 * 1024) yield buf.subarray(i, i + 1024 * 1024)
}

export async function buildApp(
  mainDbOrOpts?: Database.Database | BuildAppOptions,
): Promise<FastifyInstance> {
  let explicitMainDb: Database.Database | undefined
  let extraRoutes: FastifyPluginAsync[] = []
  registerTaskAlerts()
  registerPositionRules()
  registerMoneyRules()

  if (
    mainDbOrOpts &&
    typeof mainDbOrOpts === 'object' &&
    ('mainDb' in mainDbOrOpts || 'extraRoutes' in mainDbOrOpts)
  ) {
    explicitMainDb = mainDbOrOpts.mainDb
    extraRoutes = mainDbOrOpts.extraRoutes ?? []
  } else {
    explicitMainDb = mainDbOrOpts as Database.Database | undefined
  }

  const capturedBaseDb = explicitMainDb ?? currentDb()
  const maxUploadMb = Math.max(50, config.maxUploadMb || 50)
  const quietLogs = (process.env.NODE_ENV === 'test' || !!process.env.VITEST) && process.env.BW_LOG !== '1'

  const app = Fastify({
    trustProxy: config.trustProxy,
    bodyLimit: maxUploadMb * 1024 * 1024,
    logger: quietLogs
      ? false
      : {
          level: config.isProd ? 'info' : 'warn',
          serializers: {
            req(req) {
              return { method: req.method, url: redactUrl(req.url) }
            },
          },
        },
  })

  const demo = new DemoAccount(app, capturedBaseDb)
  app.decorate('demo', demo)
  app.addHook('onClose', async () => demo.stop())

  await app.register(cookie)

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // 'wasm-unsafe-eval' lets the picture-to-text reader run; it does not allow outside or inline scripts.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'blob:', 'https:'],
        // The pages talk to this server, to the team-call server and to the phone line, and to nothing else.
        connectSrc: ["'self'", 'data:', 'blob:', 'wss:', ...(config.isProd ? [] : ['ws:']), () => liveKitHttpOrigin()],
        frameSrc: [
          "'self'",
          'blob:',
          'https://www.youtube.com',
          'https://www.youtube-nocookie.com',
          'https://player.vimeo.com',
          'https://www.google.com',
          'https://maps.google.com',
        ],
        frameAncestors: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
  app.addHook('onSend', async (req, reply, payload) => {
    // Answers of the system differ per person: no browser or network in between may keep them.
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'private, no-store')
    // The hosting refuses an answer of 32 MB or more that states its size, and sends one in pieces without a limit.
    if (Buffer.isBuffer(payload) && payload.length > MAX_SIZED_ANSWER) {
      reply.removeHeader('content-length')
      return Readable.from(inPieces(payload))
    }
    if (Number(reply.getHeader('content-length')) > MAX_SIZED_ANSWER) reply.removeHeader('content-length')
    return payload
  })
  // Only our own pages may ask for the camera, microphone, location or screen; nothing else is ever used.
  app.addHook('onSend', async (_req, reply) => {
    reply.header('permissions-policy', 'camera=(self), microphone=(self), geolocation=(self), display-capture=(self), fullscreen=(self "https://www.youtube.com" "https://www.youtube-nocookie.com" "https://player.vimeo.com"), clipboard-write=(self), payment=(), usb=(), serial=(), bluetooth=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()')
  })

  await app.register(multipart, {
    limits: {
      fileSize: maxUploadMb * 1024 * 1024,
      files: 25,
      fields: 60,
    },
  })

  await app.register(rateLimit, {
    max: isProdEnv() ? 300 : Number(process.env.BW_DEV_RATE_LIMIT_MAX || 2000),
    timeWindow: '1 minute',
    keyGenerator: rateLimitClientKey,
    allowList: (req) => !req.url.startsWith('/api/') || req.url === '/api/health' || !!demoBuild.getStore(),
  })

  // Custom JSON & form parsers preserving rawBody for HMAC checks AND stripping prototype-pollution keys
  app.removeContentTypeParser('application/json')
  app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: maxUploadMb * 1024 * 1024 }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : String(body ?? '')
    req.rawBody = raw
    try {
      done(null, parseSafeJsonBody(raw))
    } catch {
      done(new HttpError(400, 'Invalid JSON request body'))
    }
  })

  app.removeContentTypeParser('application/x-www-form-urlencoded')
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: maxUploadMb * 1024 * 1024 },
    (req, body, done) => {
      const raw = typeof body === 'string' ? body : String(body ?? '')
      req.rawBody = raw
      try {
        done(null, parseSafeFormUrlEncoded(raw))
      } catch {
        done(new HttpError(400, 'Invalid form request body'))
      }
    },
  )

  app.addHook('onRequest', (req: FastifyRequest, reply: FastifyReply, done) => {
    req.user = null
    req.ctx = { user: null }
    req.isDemoSession = false
    req.isApiKey = false
    req._demoDb = null
    req._baseDb = capturedBaseDb

    const pathOnly = req.url.split('?')[0] ?? '/'

    // The demo is being filled: a call from inside this server, as one of the demo's people. No request from outside
    // can carry this.
    const filling = demoBuild.getStore()
    if (filling) {
      req._demoDb = filling.db
      req.isDemoSession = true
      enterDb(filling.db, () => {
        req.user = loadUser(filling.userId)
        req.ctx = { user: req.user }
        done()
      })
      return
    }

    // 1. Cloudflare Origin Lock FIRST (runs on ALL non-/api/health routes BEFORE OPTIONS / CORS / auth)
    if (pathOnly !== '/api/health') {
      const edgeSecret = getCloudflareEdgeSecret()
      if (edgeSecret) {
        const providedEdge = String(
          req.headers['x-betterway-edge-secret'] ?? req.headers['x-betterway-origin-secret'] ?? '',
        ).trim()
        if (!providedEdge || !timingSafeStringEqual(providedEdge, edgeSecret)) {
          reply.code(403).send({
            error: 'Access denied',
          })
          return
        }
      }
    }

    // 2. Strict CORS Policy
    const origin = String(req.headers.origin ?? '').trim()
    if (origin) {
      const policy = resolveOriginCorsPolicy(origin)
      if (policy.allowed) {
        reply.header('Access-Control-Allow-Origin', origin)
        reply.header('Vary', 'Origin')
        if (policy.allowCredentials) {
          reply.header('Access-Control-Allow-Credentials', 'true')
        }
        reply.header('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS')
        reply.header(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-BW-Client, X-BW-App, X-BW-App-Platform, X-BW-Session, X-BW-App-Build, X-BW-App-Version, X-BW-App-Runtime, X-BW-Live-Service, X-BW-Live-Push-Token, X-Betterway-Signature, X-Betterway-Timestamp, X-Betterway-Edge-Secret, X-Betterway-Origin-Secret, X-Betterway-Client-IP, X-Betterway-Relay-TS, X-Betterway-Relay-Sig, X-Hikvision-Signature, X-Webhook-Secret, X-Cron-Secret',
        )
        reply.header('Access-Control-Expose-Headers', 'Content-Disposition')
        if (req.method === 'OPTIONS') {
          reply.code(204).send()
          return
        }
      } else if (req.method === 'OPTIONS') {
        reply.code(204).send()
        return
      }
    } else if (req.method === 'OPTIONS' && pathOnly.startsWith('/api')) {
      reply.code(204).send()
      return
    }

    if (req.query && typeof req.query === 'object') {
      ;(req as any).query = stripDangerousKeys(req.query)
    }

    // 4. Session & Workspace Resolution
    const cookieTok = String(req.cookies?.[COOKIE] ?? '').trim()
    const headerTok = String(req.headers['x-bw-session'] ?? '').trim()
    const authHeader = String(req.headers.authorization ?? '').trim()
    const bearerTok = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
    const rawSessionTok = cookieTok || headerTok || (bearerTok.startsWith('bw_') ? '' : bearerTok)

    const rawQueryTicket =
      SSE_STREAM_PATHS.has(pathOnly) && req.query && typeof (req.query as any).ticket === 'string'
        ? String((req.query as any).ticket).trim()
        : ''

    const finishInDb = (targetDb: Database.Database | undefined, tokenToVerify: string, isDemo: boolean) => {
      enterDb(targetDb, () => {
        if (bearerTok.startsWith('bw_')) {
          const apiUser = userFromApiKey(bearerTok)
          if (apiUser) {
            req.user = apiUser
            req.isApiKey = true
          }
        }
        if (isDemo && tokenToVerify) demo.recognise(tokenToVerify)
        if (!req.user && tokenToVerify) {
          const res = userFromToken(tokenToVerify)
          if (res) {
            req.user = res.user
            req.sessionHash = res.hash
            req.sessionDeviceId = res.deviceId ?? undefined
            req.isDemoSession = isDemo
          }
        }
        if (!req.user && rawQueryTicket) {
          const meta = consumeStreamTicketWithMeta(rawQueryTicket)
          if (meta) {
            req.user = meta.user
            req.sessionHash = meta.sessionHash ?? undefined
            req.sessionDeviceId = meta.deviceId ?? undefined
            req.isDemoSession = isDemo
          }
        }
        req.ctx = { user: req.user, ip: extractProxyClientIp(req) ?? undefined }
        done()
      })
    }

    // 3. The demo account: its own database, and only while an Owner has it switched on.
    const demoSignIn = rawSessionTok.startsWith(DEMO_PREFIX) || (!rawSessionTok && rawQueryTicket !== '' && isDemoStreamTicket(rawQueryTicket))
    if (demoSignIn && !isRealSystemOnly(pathOnly)) {
      if (!demo.on) {
        if (!pathOnly.startsWith('/api')) return finishInDb(explicitMainDb, '', false)
        // Signing out and in again must stay possible with an old demo sign-in still in the browser.
        reply.clearCookie(COOKIE, { path: '/' })
        if (PUBLIC_EXACT_PATHS.has(pathOnly)) return finishInDb(explicitMainDb, '', false)
        // 401 takes the app back to its sign-in page.
        reply.code(pathOnly.endsWith('/auth/me') ? 401 : 403).send({ error: 'The demo account is switched off', code: 'DEMO_DISABLED' })
        return
      }
      const demoDb = demo.current()
      if (!demoDb) {
        reply.code(503).header('retry-after', '3').send({ error: 'The demo is being prepared. Try again in a few seconds.', code: 'DEMO_UNAVAILABLE' })
        return
      }
      req._demoDb = demoDb
      req.isDemoSession = true
      const demoTok = rawSessionTok.startsWith(DEMO_PREFIX) ? rawSessionTok.slice(DEMO_PREFIX.length) : ''
      finishInDb(demoDb, demoTok, true)
      return
    }

    finishInDb(explicitMainDb, demoSignIn ? '' : rawSessionTok, false)
  })

  // Re-bind AsyncLocalStorage across body parsing / multipart boundaries so demo or test contexts never leak across tasks.
  app.addHook('preParsing', (req, _reply, payload, done) => {
    if (req.isDemoSession && req._demoDb) bindDb(req._demoDb)
    else if (!req.isDemoSession && req._baseDb) bindDb(req._baseDb)
    done(null, payload)
  })

  app.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.isDemoSession && req._demoDb) {
      if (!inDemo() || currentDb() !== req._demoDb) bindDb(req._demoDb)
      if (!inDemo() || currentDb() !== req._demoDb) {
        throw new HttpError(500, 'Something went wrong. Reload the page and try again.')
      }
    } else if (req._baseDb) {
      if (currentDb() !== req._baseDb) bindDb(req._baseDb)
      const isRunningGlobalMain = req._baseDb === globalMainDb
      if (currentDb() !== req._baseDb || (isRunningGlobalMain && inDemo())) {
        throw new HttpError(500, 'Something went wrong. Reload the page and try again.')
      }
    }

    const pathOnly = req.url.split('?')[0] ?? '/'
    if (!pathOnly.startsWith('/api')) return
    if (isPublicApiPath(pathOnly)) return

    if (!req.user) {
      return reply.code(401).send({ error: 'Authentication required' })
    }

    const mutating = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE'
    if (mutating && !req.isApiKey) {
      const hasCookieAuth = Boolean(req.cookies?.[COOKIE])
      const clientHdr = String(req.headers['x-bw-client'] ?? '').trim().toLowerCase()
      if (hasCookieAuth && clientHdr !== 'web' && clientHdr !== 'mobile' && clientHdr !== 'native') {
        return reply.code(403).send({ error: 'This request was not accepted. Reload the page and try again.' })
      }
    }

    // A temporary password opens nothing but the screen that replaces it.
    if (req.user.mustChangePassword && !req.isApiKey && !TEMP_PASSWORD_PATHS.has(pathOnly)) {
      return reply.code(403).send({ error: 'You signed in with a temporary password. Choose a new password to continue.', code: 'MUST_CHANGE_PASSWORD' })
    }

    // Strict Owner-Controlled Role & Per-User RBAC Enforcement (fail-closed)
    if (!req.user.isOwner) {
      const requiredPerm = resolveRequiredApiPermission(req.method, pathOnly)
      if (requiredPerm) {
        assertRbacPermission(req.user, requiredPerm)
      }
    }
  })

  // Error answers never name settings, services or protocol details, except to an Owner or the IT role, who fix them.
  app.addHook('preSerialization', async (req, reply, payload: any) => {
    if (reply.statusCode < 400 || !payload || typeof payload !== 'object' || seesSystemDetails(req.user)) return payload
    const error = typeof payload.error === 'string' ? publicErrorText(reply.statusCode, payload.error) : payload.error
    const message = typeof payload.message === 'string' ? publicErrorText(reply.statusCode, payload.message) : payload.message
    if (error === payload.error && message === payload.message) return payload
    req.log.warn({ path: req.url.split('?')[0], error: payload.error, message: payload.message }, 'technical error text withheld')
    return { ...payload, ...(error !== undefined ? { error } : {}), ...(message !== undefined ? { message } : {}) }
  })

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof ZodError || err?.name === 'ZodError') {
      const issues = Array.isArray(err?.issues) ? err.issues : []
      return reply.code(400).send(friendlyValidation(issues))
    }
    if (err instanceof HttpError) {
      const extra =
        err.details && typeof err.details === 'object' && !Array.isArray(err.details)
          ? (err.details as Record<string, unknown>)
          : err.details !== undefined
            ? { details: err.details }
            : {}
      return reply.code(err.status).send({
        error: err.message,
        ...extra,
      })
    }
    const code = String(err?.code ?? '')
    if (
      err?.statusCode === 413 ||
      code === 'FST_ERR_CTP_BODY_TOO_LARGE' ||
      code === 'FST_REQ_FILE_TOO_LARGE' ||
      code === 'FST_FILES_LIMIT'
    ) {
      return reply.code(413).send({ error: 'Uploaded file or request payload exceeds size limit' })
    }
    if (typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message || 'Bad request' })
    }
    if (!quietLogs) {
      app.log.error(err)
    }
    return reply.code(500).send({
      error: isProdEnv() ? 'Internal server error' : String(err?.message || 'Internal server error'),
    })
  })

  ensureLiveRatesPersistenceRegistered()
  // Phones refresh Home the moment tasks, enquiries, cases or day plans change (see lib/live-data.ts).
  registerLiveDataPings(app)

  await app.register(websiteCompatRoutes)
  await app.register(clientPortalRoutes)
  await app.register(partnerPortalRoutes)
  await app.register(hikvisionRoutes)
  await app.register(ratesRoutes)
  await app.register(caseLoginRoutes)
  await app.register(mortgageDeskRoutes)
  await app.register(advisorDeskRoutes)
  await app.register(authRoutes)
  await app.register(metaRoutes)
  await app.register(crudRoutes)
  await app.register(panelRoutes)
  await app.register(fileRoutes)
  await app.register(recordFileRoutes)
  await app.register(statementCtoRoutes)
  await app.register(uploadRoutes)
  await app.register(bankFormsRoutes)
  await app.register(syncRoutes)
  await app.register(layoutRoutes)
  await app.register(adminRoutes)
  await app.register(appDownloadRoutes)
  await app.register(appUpdateRoutes)
  await app.register(ownerHomeRoutes)
  await app.register(ownerSuiteRoutes)
  await app.register(bwOpsRoutes)
  await app.register(homeBoardRoutes)
  await app.register(workRoutes)
  await app.register(crmVaultRoutes)
  await app.register(financeRoutes)
  await app.register(commissionsRoutes)
  await app.register(hrDeskRoutes)
  await app.register(complianceRoutes)
  await app.register(checkInRoutes)
  await app.register(fieldGpsRoutes)
  await app.register(chatRoutes)
  await app.register(insideAppRoutes)
  await app.register(pbxRoutes)
  await app.register(pushRoutes)
  await app.register(studioRoutes)
  await app.register(academyRoutes)
  await app.register(omniAiRoutes)
  await app.register(utilitiesRoutes)
  await app.register(websiteRoutes)
  await app.register(mobileV1Routes)
  await app.register(desksRoutes)
  await app.register(officeRecordRoutes)
  await app.register(staffDayRoutes)
  await app.register(coldCallingRoutes)
  await app.register(callingListRoutes)
  await app.register(assignWorkRoutes)
  await app.register(enquiryDeskRoutes)
  await app.register(brandKitRoutes)
  await app.register(teamDeskRoutes)
  await app.register(staffMoneyRoutes)
  await app.register(attendanceSheetRoutes)
  await app.register(salariesRoutes)
  await app.register(staffFollowUpRoutes)
  await app.register(caseGroupRoutes)
  await app.register(permanentRefRoutes)
  await app.register(meetingsRoutes)
  await app.register(googleWorkspaceRoutes)
  await app.register(socialMediaRoutes)
  await app.register(companyVaultRoutes)
  await app.register(onboardingKitsRoutes)
  await app.register(demoRoutes)

  for (const plugin of extraRoutes) {
    await app.register(plugin)
  }

  // Serve static Privacy Policy + built SPA (dist/web) + /inside manifest meta injection
  const distWebDir = path.resolve(process.cwd(), 'dist', 'web')
  const publicDir = path.resolve(process.cwd(), 'public')
  const staticRoot = fs.existsSync(distWebDir) ? distWebDir : fs.existsSync(publicDir) ? publicDir : null

  // The privacy policy and the terms of use open without the app, so app stores, clients and staff can always read them.
  for (const [url, file] of [['/privacy', 'privacy.html'], ['/legal', 'legal.html'], ['/terms', 'legal.html']] as const) {
    app.get(url, async (_req, reply) => {
      const found = [distWebDir, publicDir].map(dir => path.join(dir, file)).find(f => fs.existsSync(f))
      if (!found) return reply.code(404).send('Page not found')
      return reply.header('content-type', 'text/html; charset=utf-8').send(fs.readFileSync(found, 'utf8'))
    })
  }

  if (staticRoot) {
    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
      wildcard: false,
      index: false,
      // The logo in an e-mail signature is loaded by the reader's web mail, so other sites may show our brand pictures.
      setHeaders: (res, file) => {
        // A file in assets/ has its content in its name, so it never changes; every other file is asked for again.
        if (file.startsWith(path.join(staticRoot, 'assets') + path.sep)) res.header('Cache-Control', 'public, max-age=31536000, immutable')
        else if (file.endsWith('.html') || file.endsWith(`${path.sep}sw.js`)) res.header('Cache-Control', 'no-cache')
        if (['brand', 'staff'].some(d => file.startsWith(path.join(staticRoot, d) + path.sep))) res.header('Cross-Origin-Resource-Policy', 'cross-origin')
      },
    })

    // The page knows which version it is, and every answer names the version served now: see src/web/lib/autoUpdate.ts.
    const builtIndex = path.join(staticRoot, 'index.html')
    const webBuild = fs.existsSync(builtIndex) ? createHash('sha256').update(fs.readFileSync(builtIndex)).digest('hex').slice(0, 12) : ''
    const pageHtml = (file: string) => fs.readFileSync(file, 'utf8').replace('</head>', () => `<meta name="bwos-build" content="${webBuild}" /></head>`)
    if (webBuild) app.addHook('onSend', async (req, reply) => { if (req.url.startsWith('/api/')) reply.header('x-bw-build', webBuild) })

    const sendInsideHtml = (reply: FastifyReply) => {
      const indexFile = path.join(staticRoot, 'index.html')
      if (!fs.existsSync(indexFile)) {
        return reply.code(404).send({ error: 'Frontend bundle not built' })
      }
      const html = pageHtml(indexFile)
        .replace(/href="\/manifest\.webmanifest"/gi, 'href="/inside-manifest.webmanifest"')
        .replace(/<title>[^<]*<\/title>/i, '<title>Betterway Inside</title>')
        .replace(
          '</head>',
          '<meta name="apple-mobile-web-app-title" content="Betterway Inside" /></head>',
        )
      reply.header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-cache')
      return html
    }

    app.get('/inside', async (_req, reply) => sendInsideHtml(reply))
    app.get('/inside/*', async (_req, reply) => sendInsideHtml(reply))

    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api')) {
        return reply.code(404).send({ error: 'Not found' })
      }
      // A page file of an earlier version: the page must learn that it is gone and not get a web page as its code.
      if (req.url.startsWith('/assets/')) return reply.code(404).send({ error: 'Not found' })
      const indexFile = path.join(staticRoot, 'index.html')
      if (fs.existsSync(indexFile)) {
        reply.header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-cache')
        // The Cloudflare Worker in front replaces Host and passes the address the visitor used in X-Forwarded-Host.
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        return withShareCard(pageHtml(indexFile), req.url, host)
      }
      return reply.code(404).send({ error: 'Not found' })
    })
  }

  return app
}
