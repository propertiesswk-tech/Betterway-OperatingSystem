import Fastify, { type FastifyInstance, type FastifyPluginAsync, type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import type Database from 'better-sqlite3'
import { ZodError } from 'zod'
import { config } from './config'
import { enterDb } from './db'
import { userFromApiKey, userFromToken, type SessionUser } from './auth'
import { friendlyValidation } from './lib/friendly-errors'
import {
  getCloudflareEdgeSecret,
  isProdEnv,
  timingSafeStringEqual,
} from './lib/website-security'
import { ensureLiveRatesPersistenceRegistered } from './domain/live-rates-db'
import { HttpError } from './util'
import { websiteCompatRoutes } from './routes/website-compat'
import { clientPortalRoutes } from './routes/client-portal'
import { partnerPortalRoutes } from './routes/partner-portal'
import { hikvisionRoutes } from './routes/hikvision'
import { ratesRoutes } from './routes/rates'
import { caseLoginRoutes } from './routes/case-logins'
import { mortgageDeskRoutes } from './routes/mortgage-desk'
import { advisorDeskRoutes } from './routes/advisor-desk'

export const COOKIE = 'bw_sid'
export const DEMO_PREFIX = 'demo.'

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string
    user: SessionUser | null
    sessionHash?: string
    sessionDeviceId?: string
    isDemoSession?: boolean
    isApiKey?: boolean
  }
}

export interface BuildAppOptions {
  mainDb?: Database.Database
  getDemoDb?: () => Database.Database | null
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
  try {
    const u = new URL(rawUrl, 'http://localhost')
    for (const k of ['ticket', 'token', 'sig', 'signature', 'key', 'secret', 'password']) {
      if (u.searchParams.has(k)) u.searchParams.set(k, '[REDACTED]')
    }
    return u.pathname + (u.search ? u.search : '')
  } catch {
    return rawUrl.split('?')[0] ?? '/'
  }
}

export function extractProxyClientIp(req: FastifyRequest): string {
  const cfIp = String(req.headers['cf-connecting-ip'] ?? '').trim()
  if (cfIp) return cfIp
  const xff = String(req.headers['x-forwarded-for'] ?? '').trim()
  if (xff) {
    const first = xff.split(',')[0]?.trim()
    if (first) return first
  }
  const realIp = String(req.headers['x-real-ip'] ?? '').trim()
  if (realIp) return realIp
  return req.ip || '127.0.0.1'
}

export function rateLimitKey(req: FastifyRequest): string {
  if (req.user?.id) return `u:${req.user.id}`
  return `ip:${extractProxyClientIp(req)}`
}

export function rateLimitClientKey(req: FastifyRequest): string {
  return `ip:${extractProxyClientIp(req)}`
}

const PUBLIC_EXACT_PATHS = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/v1/auth/login',
  '/api/auth/logout',
  '/api/auth/branding',
  '/api/v1/mobile/update-status',
  '/api/v1/attendance/hikvision',
  '/api/v1/rates/cron-sync',
  '/api/v1/case-logins/bank-mail-webhook',
  '/api/live',
  '/api/app/download',
])

const PUBLIC_PREFIX_PATHS = [
  '/api/v1/intake/',
  '/api/v1/public/',
  '/api/public/',
  '/api/v1/portal/',
  '/api/v1/partner-portal/',
  '/api/demo/',
]

function isPublicApiPath(pathname: string): boolean {
  if (!pathname.startsWith('/api')) return true
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true
  return PUBLIC_PREFIX_PATHS.some(prefix => pathname.startsWith(prefix))
}

function isOriginAllowed(origin: string): boolean {
  if (!origin) return false
  if (
    origin === 'capacitor://localhost' ||
    origin === 'ionic://localhost' ||
    origin === 'http://localhost' ||
    origin === 'https://localhost' ||
    origin === 'null'
  ) {
    return !isProdEnv() || origin.startsWith('capacitor://') || origin.startsWith('ionic://')
  }
  const normalized = origin.trim().replace(/\/+$/, '')
  if (config.corsAllowedOrigins.some(allowed => allowed.replace(/\/+$/, '') === normalized)) {
    return true
  }
  if (config.baseUrl) {
    try {
      if (new URL(config.baseUrl).origin === normalized) return true
    } catch {
      /* ignore invalid baseUrl */
    }
  }
  return false
}

export async function buildApp(
  mainDbOrOpts?: Database.Database | BuildAppOptions,
  getDemoDbArg?: () => Database.Database | null,
  extraRoutesArg?: FastifyPluginAsync[],
): Promise<FastifyInstance> {
  let mainDb: Database.Database | undefined
  let getDemoDb: (() => Database.Database | null) | undefined = getDemoDbArg
  let extraRoutes: FastifyPluginAsync[] = extraRoutesArg ?? []

  if (
    mainDbOrOpts &&
    typeof mainDbOrOpts === 'object' &&
    ('mainDb' in mainDbOrOpts || 'getDemoDb' in mainDbOrOpts || 'extraRoutes' in mainDbOrOpts)
  ) {
    mainDb = mainDbOrOpts.mainDb
    getDemoDb = mainDbOrOpts.getDemoDb
    extraRoutes = mainDbOrOpts.extraRoutes ?? []
  } else {
    mainDb = mainDbOrOpts as Database.Database | undefined
  }

  const maxUploadMb = Math.max(25, config.maxUploadMb || 25)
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

  await app.register(cookie)

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https:'],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })

  await app.register(multipart, {
    limits: {
      fileSize: maxUploadMb * 1024 * 1024,
      files: 12,
      fields: 60,
    },
  })

  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: rateLimitKey,
  })

  // Custom JSON & form parsers that preserve rawBody for HMAC checks AND strip prototype-pollution keys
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
    req.isDemoSession = false
    req.isApiKey = false

    const pathOnly = req.url.split('?')[0] ?? '/'

    // CORS headers
    const origin = String(req.headers.origin ?? '').trim()
    if (origin && isOriginAllowed(origin)) {
      reply.header('Access-Control-Allow-Origin', origin)
      reply.header('Vary', 'Origin')
      reply.header('Access-Control-Allow-Credentials', 'true')
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
      reply.header(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-BW-Client, X-BW-Session, X-BW-App-Build, X-BW-App-Version, X-Betterway-Signature, X-Betterway-Timestamp, X-Betterway-Edge-Secret, X-Betterway-Origin-Secret, X-Betterway-Client-IP, X-Betterway-Relay-TS, X-Betterway-Relay-Sig, X-Hikvision-Signature, X-Webhook-Secret, X-Cron-Secret',
      )
    }

    if (req.method === 'OPTIONS' && pathOnly.startsWith('/api')) {
      reply.code(204).send()
      return
    }

    // Cloudflare Origin Lock: fail closed on all /api/* routes except /api/health when secret is configured
    if (pathOnly.startsWith('/api') && pathOnly !== '/api/health') {
      const edgeSecret = getCloudflareEdgeSecret()
      if (edgeSecret) {
        const providedEdge = String(
          req.headers['x-betterway-edge-secret'] ?? req.headers['x-betterway-origin-secret'] ?? '',
        ).trim()
        if (!providedEdge || !timingSafeStringEqual(providedEdge, edgeSecret)) {
          reply.code(403).send({
            error: 'ORIGIN_LOCKED',
            code: 'ORIGIN_LOCKED',
            message: 'Direct origin access forbidden. Requests must traverse Cloudflare.',
          })
          return
        }
      }
    }

    // Demo route lockdown in production
    if (pathOnly.startsWith('/api/demo/') && isProdEnv()) {
      reply.code(403).send({ error: 'Demo workspace is disabled in production', code: 'DEMO_DISABLED' })
      return
    }

    // Clean prototype-pollution keys from query params
    if (req.query && typeof req.query === 'object') {
      ;(req as any).query = stripDangerousKeys(req.query)
    }

    // Extract Betterway OS staff session / API key
    const cookieTok = String(req.cookies?.[COOKIE] ?? '').trim()
    const headerTok = String(req.headers['x-bw-session'] ?? '').trim()
    const authHeader = String(req.headers.authorization ?? '').trim()
    const bearerTok = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
    const rawSessionTok = cookieTok || headerTok || (bearerTok.startsWith('bw_') ? '' : bearerTok)

    const finishInDb = (targetDb: Database.Database | undefined, tokenToVerify: string, isDemo: boolean) => {
      enterDb(targetDb, () => {
        if (bearerTok.startsWith('bw_')) {
          const apiUser = userFromApiKey(bearerTok)
          if (apiUser) {
            req.user = apiUser
            req.isApiKey = true
          }
        }
        if (!req.user && tokenToVerify) {
          const res = userFromToken(tokenToVerify)
          if (res) {
            req.user = res.user
            req.sessionHash = res.hash
            req.sessionDeviceId = res.deviceId ?? undefined
            req.isDemoSession = isDemo
          }
        }
        done()
      })
    }

    if (rawSessionTok.startsWith(DEMO_PREFIX)) {
      if (isProdEnv()) {
        reply.code(403).send({ error: 'Demo sessions are disabled in production', code: 'DEMO_DISABLED' })
        return
      }
      const demoDb = getDemoDb?.()
      if (!demoDb) {
        reply.code(503).send({ error: 'Demo workspace unavailable', code: 'DEMO_UNAVAILABLE' })
        return
      }
      finishInDb(demoDb, rawSessionTok.slice(DEMO_PREFIX.length), true)
      return
    }

    finishInDb(mainDb, rawSessionTok, false)
  })

  app.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
    const pathOnly = req.url.split('?')[0] ?? '/'
    if (!pathOnly.startsWith('/api')) return
    if (isPublicApiPath(pathOnly)) return

    if (!req.user) {
      return reply.code(401).send({ error: 'Authentication required' })
    }

    const mutating = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE'
    if (mutating && !req.isApiKey) {
      const hasCookieAuth = !!req.cookies?.[COOKIE]
      const clientHdr = String(req.headers['x-bw-client'] ?? '').trim()
      if (hasCookieAuth && !clientHdr) {
        return reply.code(403).send({ error: 'Missing X-BW-Client CSRF header' })
      }
    }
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

  await app.register(websiteCompatRoutes)
  await app.register(clientPortalRoutes)
  await app.register(partnerPortalRoutes)
  await app.register(hikvisionRoutes)
  await app.register(ratesRoutes)
  await app.register(caseLoginRoutes)
  await app.register(mortgageDeskRoutes)
  await app.register(advisorDeskRoutes)

  for (const plugin of extraRoutes) {
    await app.register(plugin)
  }

  return app
}
