import crypto from 'node:crypto'
import net from 'node:net'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { config } from '../config'
import { isDemoWorkspace, q } from '../db'
import { isPrivateIp } from './net-guard'
import { bad, HttpError, nowIso } from '../util'

export const CLIENT_PORTAL_COOKIE = 'bw_client_portal_session'
export const PARTNER_PORTAL_COOKIE = 'bw_partner_session'
const PORTAL_TTL_SECONDS = 60 * 60 * 12 // 12h isolated session

const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // excludes ambiguous 0/O, 1/I/L

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function clampString(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

export function parseFiniteNumber(
  value: unknown,
  opts: { fallback?: number; min?: number; max?: number } = {},
): number {
  const { fallback = 0, min = -1e15, max = 1e15 } = opts
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function isProdEnv(): boolean {
  return process.env.NODE_ENV === 'production' || config.isProd
}

export function getIntakeHmacSecret(): string {
  return (process.env.BW_INTAKE_HMAC_SECRET ?? process.env.INTAKE_HMAC_SECRET ?? config.intakeHmacSecret ?? '').trim()
}

export function getHikvisionHmacSecret(): string {
  return (process.env.BW_HIKVISION_HMAC_SECRET ?? process.env.HIKVISION_HMAC_SECRET ?? config.hikvisionHmacSecret ?? '').trim()
}

export function getBankMailWebhookSecret(): string {
  return (
    process.env.BW_BANK_MAIL_WEBHOOK_SECRET ??
    process.env.BANK_MAIL_WEBHOOK_SECRET ??
    config.bankMailWebhookSecret ??
    ''
  ).trim()
}

export function getCloudflareEdgeSecret(): string {
  return (
    process.env.BW_CLOUDFLARE_EDGE_SECRET ??
    process.env.CLOUDFLARE_EDGE_SECRET ??
    config.cloudflareEdgeSecret ??
    ''
  ).trim()
}

/**
 * Verifies `x-betterway-signature: sha256=<hex>` from betterwaymortgages.ae.
 * Supports optional `x-betterway-timestamp` replay protection (5-minute window).
 * Fails closed in production when `BW_INTAKE_HMAC_SECRET` is missing.
 */
export function verifyWebsiteSignature(
  rawBody: string,
  signatureHeader: string | string[] | undefined | null,
  timestampHeader?: string | string[] | undefined | null,
): { ok: true } | { ok: false; status: number; error: string } {
  const secret = getIntakeHmacSecret()
  if (!secret) {
    if (isProdEnv()) {
      return { ok: false, status: 503, error: 'INTAKE_UNCONFIGURED: Webhook signing secret not provisioned.' }
    }
    return { ok: true }
  }
  const sig = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader
  if (!sig || !sig.trim()) {
    return { ok: false, status: 401, error: 'Missing x-betterway-signature HMAC header' }
  }
  const tsRaw = (Array.isArray(timestampHeader) ? timestampHeader[0] : timestampHeader)?.trim() || ''
  if (!tsRaw && process.env.BW_REQUIRE_SIGNATURE_TIMESTAMP === 'true') {
    return { ok: false, status: 401, error: 'Missing x-betterway-timestamp header' }
  }
  if (tsRaw) {
    const tsNum = Number(tsRaw)
    const tsMs = Number.isFinite(tsNum) ? (tsNum < 1e12 ? tsNum * 1000 : tsNum) : Date.parse(tsRaw)
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60_000) {
      return { ok: false, status: 401, error: 'Stale or invalid x-betterway-timestamp header' }
    }
    const expectedTs = `sha256=${crypto.createHmac('sha256', secret).update(`${tsRaw}.${rawBody}`).digest('hex')}`
    if (timingSafeStringEqual(sig.trim(), expectedTs)) return { ok: true }
  }
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`
  if (!timingSafeStringEqual(sig.trim(), expected)) {
    return { ok: false, status: 401, error: 'Invalid HMAC signature' }
  }
  return { ok: true }
}

/**
 * Extracts and verifies the visitor IP relayed by the website server:
 * `x-betterway-client-ip`, `x-betterway-relay-ts` (5m window), and `x-betterway-relay-sig` (HMAC of `${ip}|${ts}`).
 */
export function websiteRelayedClientIp(headers: Record<string, any> | undefined): string | null {
  if (!headers) return null
  const secret = getIntakeHmacSecret()
  const rawIp = headers['x-betterway-client-ip']
  const rawTs = headers['x-betterway-relay-ts']
  const rawSig = headers['x-betterway-relay-sig']
  const ip = (Array.isArray(rawIp) ? rawIp[0] : rawIp)?.trim()
  const ts = (Array.isArray(rawTs) ? rawTs[0] : rawTs)?.trim()
  const sig = (Array.isArray(rawSig) ? rawSig[0] : rawSig)?.trim()
  if (!secret || !ip || !ts || !sig || ip.length > 64 || !/^[0-9a-fA-F:.]+$/.test(ip)) return null
  const age = Math.abs(Date.now() - Number(ts))
  if (!Number.isFinite(age) || age > 5 * 60_000) return null
  const expected = crypto.createHmac('sha256', secret).update(`${ip}|${ts}`).digest('hex')
  return timingSafeStringEqual(sig, expected) ? ip : null
}

export function isTrustedProxyPeer(addr: string | undefined): boolean {
  if (!addr) return false
  const clean = addr.trim().replace(/^::ffff:/i, '')
  if (!net.isIP(clean)) return false
  return clean === '127.0.0.1' || clean === '::1' || isPrivateIp(clean)
}

export function resolveIntakeClientIp(
  req: FastifyRequest,
  fallbackProxyExtractor?: (h: Record<string, any> | undefined) => string | null,
): string {
  const relayed = websiteRelayedClientIp(req.headers)
  if (relayed) return relayed

  const rawPeer = String(req.raw?.socket?.remoteAddress || req.ip || '')
    .trim()
    .replace(/^::ffff:/i, '')
  if (config.trustProxy && isTrustedProxyPeer(rawPeer) && fallbackProxyExtractor) {
    const proxied = fallbackProxyExtractor(req.headers)
    if (proxied && net.isIP(proxied)) return proxied
  }
  if (rawPeer && net.isIP(rawPeer)) return rawPeer
  return isProdEnv() ? 'unknown' : '127.0.0.1'
}

export function randomReferenceTail(length = 6): string {
  let out = ''
  for (let i = 0; i < length; i++) out += REF_ALPHABET[crypto.randomInt(REF_ALPHABET.length)]
  return out
}

export function generatePermanentRef(prefix: 'BW-LGN' | 'BW-REF', year: string, existing: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const ref = `${prefix}-${year}-${randomReferenceTail(6)}`
    if (!existing.has(ref) && !existing.has(ref.toUpperCase())) return ref
  }
  return `${prefix}-${year}-${randomReferenceTail(10)}`
}

export function generateTempPassword(): string {
  let out = ''
  for (let i = 0; i < 8; i++) {
    out += REF_ALPHABET[crypto.randomInt(REF_ALPHABET.length)]
    if (i === 3) out += '-'
  }
  return `BW-${out}`
}

export function dubaiDateString(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const y = parts.find(p => p.type === 'year')?.value ?? '2026'
  const m = parts.find(p => p.type === 'month')?.value ?? '01'
  const day = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${day}`
}

// ------------------------------------------------------------------ Client Portal Signed Session
export interface ClientPortalSession {
  kind: 'CLIENT_PORTAL'
  caseLoginId: string
  refId: string
  /** Fingerprint of the password in force at sign-in, so a changed password ends every open session. */
  pv: string
  iat: number
  exp: number
}

const fingerprint = (...hashes: unknown[]) =>
  crypto.createHash('sha256').update(hashes.map(h => String(h ?? '')).join('|')).digest('base64url').slice(0, 22)

function clientPasswordVersion(caseLoginId: string): string {
  const r = q.get<{ a: string | null; b: string | null }>(
    `SELECT portal_password_hash AS a, portal_temp_password_hash AS b FROM case_logins WHERE id = ? AND deleted_at IS NULL`,
    Number(caseLoginId),
  )
  return r ? fingerprint(r.a, r.b) : ''
}

function partnerPasswordVersion(partnerId: string): string {
  const r = q.get<{ a: string | null }>(`SELECT portal_password_hash AS a FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, Number(partnerId))
  return r ? fingerprint(r.a) : ''
}

function missingSessionSecret(): HttpError {
  // The setting's name goes to the server log only; the visitor sees a plain message.
  console.error('[config] BW_SESSION_SECRET is not set; portal sign-in is off until it is.')
  return new HttpError(503, 'Sign-in is not available right now. Please contact Betterway Mortgages.')
}

function getClientPortalSecret(): string {
  const s = (
    process.env.BW_CLIENT_PORTAL_SECRET ??
    config.clientPortalSecret ??
    process.env.BW_SESSION_SECRET ??
    ''
  ).trim()
  if (s) return `client-portal:${isDemoWorkspace() ? 'demo:' : ''}${s}`
  if (isProdEnv()) throw missingSessionSecret()
  return `client-portal:${isDemoWorkspace() ? 'demo:' : ''}dev-betterway-session-secret-change-in-prod`
}

export function signClientPortalToken(input: { caseLoginId: string | number; refId: string }): string {
  const nowSec = Math.floor(Date.now() / 1000)
  const body: ClientPortalSession = {
    kind: 'CLIENT_PORTAL',
    caseLoginId: String(input.caseLoginId),
    refId: input.refId.toUpperCase(),
    pv: clientPasswordVersion(String(input.caseLoginId)),
    iat: nowSec,
    exp: nowSec + PORTAL_TTL_SECONDS,
  }
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', getClientPortalSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyClientPortalToken(token: string | null | undefined): ClientPortalSession | null {
  if (!token || !token.includes('.')) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null
  const expected = crypto.createHmac('sha256', getClientPortalSecret()).update(encoded).digest('base64url')
  if (!timingSafeStringEqual(sig, expected)) return null
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ClientPortalSession
    if (
      parsed.kind !== 'CLIENT_PORTAL' ||
      !parsed.caseLoginId ||
      !parsed.refId ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null
    return parsed
  } catch {
    return null
  }
}

export function getClientPortalSession(req: FastifyRequest): ClientPortalSession | null {
  const s = verifyClientPortalToken(req.cookies?.[CLIENT_PORTAL_COOKIE])
  return s && s.pv && s.pv === clientPasswordVersion(s.caseLoginId) ? s : null
}

export function attachClientPortalCookie(req: FastifyRequest, reply: FastifyReply, token: string): void {
  const secure =
    config.cookieSecure ??
    (isProdEnv() && (req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https'))
  reply.setCookie(CLIENT_PORTAL_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(secure),
    path: '/',
    maxAge: PORTAL_TTL_SECONDS,
  })
}

export function clearClientPortalCookie(req: FastifyRequest, reply: FastifyReply): void {
  const secure =
    config.cookieSecure ??
    (isProdEnv() && (req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https'))
  reply.setCookie(CLIENT_PORTAL_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(secure),
    path: '/',
    maxAge: 0,
  })
}

// ------------------------------------------------------------------ Partner Portal Signed Session
export interface PartnerSession {
  kind: 'PARTNER'
  partnerId: string
  code: string
  /** Fingerprint of the password in force at sign-in. */
  pv: string
  exp: number
}

function getPartnerPortalSecret(): string {
  const s = (
    process.env.BW_PARTNER_PORTAL_SECRET ??
    config.partnerPortalSecret ??
    process.env.BW_SESSION_SECRET ??
    ''
  ).trim()
  if (s) return `partner-portal:${isDemoWorkspace() ? 'demo:' : ''}${s}`
  if (isProdEnv()) throw missingSessionSecret()
  return `partner-portal:${isDemoWorkspace() ? 'demo:' : ''}dev-betterway-session-secret-change-in-prod`
}

export function signPartnerToken(partnerId: string | number, code: string): string {
  const body: PartnerSession = {
    kind: 'PARTNER',
    partnerId: String(partnerId),
    code: code.toUpperCase(),
    pv: partnerPasswordVersion(String(partnerId)),
    exp: Math.floor(Date.now() / 1000) + PORTAL_TTL_SECONDS,
  }
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', getPartnerPortalSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyPartnerToken(token: string | null | undefined): PartnerSession | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null
  const expected = crypto.createHmac('sha256', getPartnerPortalSecret()).update(encoded).digest('base64url')
  if (!timingSafeStringEqual(sig, expected)) return null
  try {
    const s = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PartnerSession
    if (s.kind !== 'PARTNER' || !s.partnerId || !s.code || typeof s.exp !== 'number') return null
    if (s.exp < Math.floor(Date.now() / 1000)) return null
    return s
  } catch {
    return null
  }
}

export function getPartnerSession(req: FastifyRequest): PartnerSession | null {
  const s = verifyPartnerToken(req.cookies?.[PARTNER_PORTAL_COOKIE])
  return s && s.pv && s.pv === partnerPasswordVersion(s.partnerId) ? s : null
}

export function attachPartnerCookie(req: FastifyRequest, reply: FastifyReply, token: string): void {
  const secure =
    config.cookieSecure ??
    (isProdEnv() && (req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https'))
  reply.setCookie(PARTNER_PORTAL_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(secure),
    path: '/',
    maxAge: PORTAL_TTL_SECONDS,
  })
}

export function clearPartnerCookie(req: FastifyRequest, reply: FastifyReply): void {
  const secure =
    config.cookieSecure ??
    (isProdEnv() && (req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https'))
  reply.setCookie(PARTNER_PORTAL_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(secure),
    path: '/',
    maxAge: 0,
  })
}

// ------------------------------------------------------------------ DB-Backed Lockout Inspection (Multi-Task Safe)
export function checkDbLockout(key: string, maxFailures = 5): { locked: boolean; retryAfterSec: number } {
  const cleanKey = String(key || '').trim().slice(0, 240)
  if (!cleanKey) return { locked: false, retryAfterSec: 0 }
  const row = q.get<{ hits: number; expires_at: number }>(
    `SELECT hits, expires_at FROM app_rate_limits WHERE key = ?`,
    cleanKey,
  )
  if (!row) return { locked: false, retryAfterSec: 0 }
  const nowMs = Date.now()
  if (Number(row.expires_at) <= nowMs) return { locked: false, retryAfterSec: 0 }
  if (Number(row.hits) >= maxFailures) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((Number(row.expires_at) - nowMs) / 1000)) }
  }
  return { locked: false, retryAfterSec: 0 }
}

export function clearDbLockout(key: string): void {
  const cleanKey = String(key || '').trim().slice(0, 240)
  if (!cleanKey) return
  try {
    q.run(`DELETE FROM app_rate_limits WHERE key = ?`, cleanKey)
  } catch {
    /* ignore */
  }
}

// ------------------------------------------------------------------ Strict Client Portal File Magic-Byte Validation (10 MB, PDF/PNG/JPEG/WebP)
export const MAX_CLIENT_PORTAL_FILE_BYTES = 10 * 1024 * 1024

const PORTAL_FILE_RULES: Record<string, { mimes: ReadonlySet<string>; check: (b: Buffer) => boolean }> = {
  pdf: {
    mimes: new Set(['application/pdf']),
    check: b => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-',
  },
  png: {
    mimes: new Set(['image/png']),
    check: b =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  jpg: {
    mimes: new Set(['image/jpeg', 'image/jpg']),
    check: b => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  jpeg: {
    mimes: new Set(['image/jpeg', 'image/jpg']),
    check: b => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  webp: {
    mimes: new Set(['image/webp']),
    check: b =>
      b.length >= 12 &&
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50,
  },
}

export function validateClientPortalFile(fileName: string, mimeType: string, bytes: Buffer): void {
  if (!bytes || bytes.byteLength === 0) throw bad('The uploaded file is empty.')
  if (bytes.byteLength > MAX_CLIENT_PORTAL_FILE_BYTES) {
    throw new HttpError(413, 'Files must be 10 MB or smaller.')
  }
  const cleanName = String(fileName || '').trim()
  if (!cleanName || cleanName.includes('\0') || cleanName.includes('..')) {
    throw bad('Invalid file name.')
  }
  const ext = cleanName.toLowerCase().split('.').pop() ?? ''
  const rule = PORTAL_FILE_RULES[ext]
  if (!rule) {
    throw bad('Upload a PDF, PNG, JPEG, or WebP file.')
  }
  const cleanMime = String(mimeType || '').split(';')[0]!.trim().toLowerCase()
  if (!cleanMime || !rule.mimes.has(cleanMime)) {
    throw bad(`File type (${cleanMime || 'unknown'}) does not match .${ext} extension. Upload a PDF, PNG, JPEG, or WebP file.`)
  }
  if (!rule.check(bytes)) {
    throw bad(`Invalid .${ext.toUpperCase()} file signature. Please upload an authentic ${ext.toUpperCase()} file.`)
  }
}

export function safeFileName(raw: string, fallback = 'document.pdf'): string {
  const clean = String(raw ?? '')
    .replace(/[\r\n"\\/;<>:*?|]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .trim()
    .slice(0, 96)
  return clean || fallback
}

export function extractRawBody(req: FastifyRequest): string {
  const raw = (req as any).rawBody
  if (typeof raw === 'string') return raw
  if (req.body === undefined || req.body === null) return ''
  if (typeof req.body === 'string') return req.body
  return JSON.stringify(req.body)
}

export function nowTimestampIso(): string {
  return nowIso()
}

/** Browser origins allowed to send the Hub's own forms (partner request, mortgage application, question) without the website signature. */
export function isHubApplyOrigin(origin: string, prod = isProdEnv()): boolean {
  const o = origin.trim().replace(/\/+$/, '').toLowerCase()
  if (/^https:\/\/(hub|os)\.betterwaymortgages\.(ae|com)$/.test(o)) return true
  return !prod && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)
}
