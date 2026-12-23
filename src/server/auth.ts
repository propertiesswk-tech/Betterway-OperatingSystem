import crypto from 'node:crypto'
import { q, inDemo } from './db'
import { config } from './config'
import { nowIso, safeJson, bad, HttpError } from './util'
import { decryptSecret, getSetting, hmacWithAppSecret } from './settings'
import { pgPubSub, recordLiveAck } from './lib/pg-pubsub'
import {
  BW_ROLE_PERMISSIONS,
  BW_STAFF_ACCOUNTS,
  hardcodedBwAccountFor,
  isOwnerBwUser,
  normalizeBwEmail,
  parseBwRoleString,
  resolveBwRole,
  type BwRole,
} from '../shared/bw-staff-access'

export type Perms = '*' | Record<string, string[]>
export interface SessionUser {
  id: number
  emp_code?: string | null
  name: string
  email: string
  role_id: number | null
  role_name: string
  bw_role: BwRole | null
  isOwner: boolean
  dbVerified?: boolean
  permissions: Perms
  branch_id: number | null
  party_id: number | null
  apiKey?: boolean
  /** Signed in with a temporary password that must be replaced first. */
  mustChangePassword?: boolean
}

let onMissingStaffSync: (() => void) | null = null
export function registerStaffRosterSync(fn: () => void): void {
  onMissingStaffSync = fn
}

const liveScope = (): 'demo' | 'prod' => (inDemo() ? 'demo' : 'prod')

// ---------------------------------------------------------------- passwords (native scrypt$ + legacy Next.js v3 salt:hex64)
const N = 16384
const R = 8
const P = 1
const KEYLEN = 64
const LEGACY_HEX_64_RE = /^[0-9a-f]{64}$/i
const MAX_PW_LEN = 256

export function hashPassword(pw: string): string {
  if (typeof pw !== 'string' || pw.length === 0 || pw.length > MAX_PW_LEN) {
    throw bad('Password must be between 1 and 256 characters')
  }
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(pw, salt, KEYLEN, { N, r: R, p: P })
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(pw: string, stored: string | null | undefined): boolean {
  if (typeof pw !== 'string' || pw.length === 0 || pw.length > MAX_PW_LEN) {
    return false
  }
  if (!stored || typeof stored !== 'string') {
    crypto.scryptSync(pw, 'x'.repeat(16), KEYLEN, { N, r: R, p: P })
    return false
  }

  if (stored.startsWith('scrypt$')) {
    const [alg, n, r, p, salt, hash] = stored.split('$')
    if (alg !== 'scrypt' || !salt || !hash) return false
    const nVal = Number(n)
    const rVal = Number(r)
    const pVal = Number(p)
    if (!Number.isInteger(nVal) || !Number.isInteger(rVal) || !Number.isInteger(pVal)) return false
    if (nVal < 1024 || nVal > 131072 || (nVal & (nVal - 1)) !== 0 || rVal < 1 || rVal > 16 || pVal < 1 || pVal > 4) {
      return false
    }
    const exp = Buffer.from(hash, 'base64')
    if (exp.length !== KEYLEN) return false
    const calc = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), KEYLEN, { N: nVal, r: rVal, p: pVal })
    return exp.length === calc.length && crypto.timingSafeEqual(exp, calc)
  }

  // Legacy Next.js v3 format: `${salt}:${64-hex scrypt(password, salt, 32)}`
  const parts = stored.split(':')
  if (parts.length === 2) {
    const [salt, origHex] = parts
    if (!salt || !origHex || !LEGACY_HEX_64_RE.test(origHex)) return false
    const exp = Buffer.from(origHex, 'hex')
    const calc = crypto.scryptSync(pw, salt, 32)
    return exp.length === calc.length && crypto.timingSafeEqual(exp, calc)
  }

  crypto.scryptSync(pw, 'x'.repeat(16), KEYLEN, { N, r: R, p: P })
  return false
}

export function validatePasswordStrength(pw: string) {
  if (pw.length > 200) throw bad('Password must be no more than 200 characters')
  if (pw.length < 10) throw bad('Password must be at least 10 characters')
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !(/\d/.test(pw) || /[^a-zA-Z0-9]/.test(pw))) {
    throw bad('Password needs upper-case, lower-case letters and a digit or symbol')
  }
}

/** Keyed HMAC fingerprint of the stored password hash (`pv`); password changes invalidate older sessions automatically. */
export function passwordFingerprint(passwordHash: string | null | undefined): string {
  return hmacWithAppSecret(`pv:${passwordHash ?? ''}`).slice(0, 24)
}

// ---------------------------------------------------------------- sessions & SSE stream tickets
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
export const sessionHash = sha

export function createSession(
  userId: number,
  ip?: string,
  ua?: string,
  deviceId?: string | null,
): { token: string; expires: Date; hash: string } {
  const token = crypto.randomBytes(32).toString('base64url')
  const hash = sha(token)
  const now = new Date()
  const exp = new Date(now.getTime() + config.sessionHours * 3600_000)
  const cleanDev = deviceId ? String(deviceId).trim().slice(0, 80) : null
  const u = q.get<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = ?`, userId)
  const pv = passwordFingerprint(u?.password_hash)

  q.run(
    `INSERT INTO sessions(id, user_id, created_at, expires_at, last_seen, ip, user_agent, device_id, pw_fingerprint)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    hash,
    userId,
    now.toISOString(),
    exp.toISOString(),
    now.toISOString(),
    ip ?? null,
    (ua ?? '').slice(0, 200),
    cleanDev,
    pv,
  )
  return { token, expires: exp, hash }
}

export function destroySession(token: string) {
  destroySessionByHash(sha(token))
}

export function destroySessionByHash(hash: string) {
  try {
    q.run(`UPDATE sip_ws_sessions SET revoked_at = ? WHERE session_hash = ? AND revoked_at IS NULL`, nowIso(), hash)
  } catch {
    /* optional table */
  }
  const sess = q.get<{ user_id: number }>(`SELECT user_id FROM sessions WHERE id = ?`, hash)
  q.run(`DELETE FROM sessions WHERE id = ?`, hash)
  if (sess?.user_id) {
    void pgPubSub.publish(`revoke:${liveScope()}:${sess.user_id}`, { sessionHash: hash })
  }
}

export function revokeOtherSessions(userId: number, exceptHash?: string): number {
  try {
    q.run(
      `UPDATE sip_ws_sessions SET revoked_at = ? WHERE user_id = ? AND COALESCE(session_hash, '') <> ? AND revoked_at IS NULL`,
      nowIso(),
      userId,
      exceptHash ?? '',
    )
  } catch {
    /* optional table */
  }
  const res = q.run(`DELETE FROM sessions WHERE user_id = ? AND id <> ?`, userId, exceptHash ?? '')
  void pgPubSub.publish(`revoke:${liveScope()}:${userId}`, { exceptHash: exceptHash ?? null })
  return Number(res?.changes ?? 0)
}

export const destroyUserSessions = revokeOtherSessions

const STREAM_TICKET_TTL_MS = 30_000
interface StreamTicketPayload {
  v: 1
  jti: string
  uid: number
  did: string | null
  sh: string | null
  demo: boolean
  exp: number
}

function parseStreamTicket(ticket: string | undefined): StreamTicketPayload | null {
  if (!ticket || typeof ticket !== 'string') return null
  const clean = ticket.trim()
  const parts = clean.split('.')
  if (parts.length !== 2) return null
  const [b64, sig] = parts
  if (!b64 || !sig) return null
  const expected = hmacWithAppSecret('sse:' + b64)
  const a = Buffer.from(sig, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const raw = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as Partial<StreamTicketPayload>
    if (
      raw.v !== 1 ||
      typeof raw.jti !== 'string' ||
      raw.jti.length < 16 ||
      typeof raw.uid !== 'number' ||
      !Number.isInteger(raw.uid) ||
      raw.uid <= 0 ||
      typeof raw.demo !== 'boolean' ||
      typeof raw.exp !== 'number'
    ) {
      return null
    }
    return {
      v: 1,
      jti: raw.jti,
      uid: raw.uid,
      did: typeof raw.did === 'string' && raw.did ? raw.did.slice(0, 80) : null,
      sh: typeof raw.sh === 'string' && raw.sh ? raw.sh : null,
      demo: raw.demo,
      exp: raw.exp,
    }
  } catch {
    return null
  }
}

export function destroyDeviceSessions(deviceId: string): number {
  const clean = String(deviceId || '').trim().slice(0, 80)
  if (!clean) return 0
  try {
    q.run(
      `UPDATE sip_ws_sessions SET revoked_at = ?
       WHERE revoked_at IS NULL AND session_hash IN (SELECT id FROM sessions WHERE device_id = ?)`,
      nowIso(),
      clean,
    )
  } catch {
    /* ignore */
  }
  const users = q.all<{ user_id: number }>(`SELECT DISTINCT user_id FROM sessions WHERE device_id = ?`, clean)
  const res = q.run(`DELETE FROM sessions WHERE device_id = ?`, clean)
  for (const u of users) {
    void pgPubSub.publish(`revoke:${liveScope()}:${u.user_id}`, { deviceId: clean })
  }
  return Number(res?.changes ?? 0)
}

export function issueStreamTicket(
  userId: number,
  deviceId?: string | null,
  sessHash?: string | null,
): { ticket: string; expires_in_s: number } {
  const u = loadUser(userId)
  if (!u || u.party_id) throw new HttpError(403, 'Staff only')
  const payload: StreamTicketPayload = {
    v: 1,
    jti: crypto.randomBytes(16).toString('hex'),
    uid: userId,
    did: deviceId ? String(deviceId).trim().slice(0, 80) : null,
    sh: sessHash ? String(sessHash).trim() : null,
    demo: inDemo(),
    exp: Date.now() + STREAM_TICKET_TTL_MS,
  }
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const ticket = `${b64}.${hmacWithAppSecret('sse:' + b64)}`
  return { ticket, expires_in_s: Math.floor(STREAM_TICKET_TTL_MS / 1000) }
}

export function isDemoStreamTicket(ticket: string | undefined): boolean {
  const entry = parseStreamTicket(ticket)
  return !!entry && entry.exp > Date.now() && entry.demo
}

function isDeviceSessionAuthorized(userId: number, deviceId: string): boolean {
  const dev = q.get<{ status: string; revoked_at: string | null }>(
    `SELECT status, revoked_at FROM staff_devices WHERE user_id = ? AND device_id = ?`,
    userId,
    deviceId,
  )
  if (!dev || dev.status === 'Blocked' || !!dev.revoked_at) return false
  if (getSetting('mobile_require_device_approval') && dev.status !== 'Approved') return false
  return true
}

export function consumeStreamTicketWithMeta(ticket: string | undefined): {
  user: SessionUser
  sessionHash: string | null
  deviceId: string | null
} | null {
  const entry = parseStreamTicket(ticket)
  if (!entry) return null
  if (Date.now() > entry.exp) return null
  if (entry.demo !== inDemo()) return null
  if (entry.sh) {
    const sess = q.get<{ expires_at: string; pw_fingerprint: string | null }>(
      `SELECT expires_at, pw_fingerprint FROM sessions WHERE id = ? AND user_id = ?`,
      entry.sh,
      entry.uid,
    )
    if (!sess || new Date(sess.expires_at) < new Date()) return null
    const pwRow = q.get<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = ?`, entry.uid)
    if (pwRow?.password_hash && (!sess.pw_fingerprint || sess.pw_fingerprint !== passwordFingerprint(pwRow.password_hash))) {
      return null
    }
  }
  if (entry.did && !isDeviceSessionAuthorized(entry.uid, entry.did)) return null
  const user = loadUser(entry.uid)
  if (!user || user.party_id) return null
  // Atomically enforce single-use across all ECS tasks via live_ack_tokens
  const fresh = recordLiveAck(entry.uid, `sse:${entry.jti}`, entry.sh || entry.did || 'sse', 60)
  if (!fresh) return null
  return { user, sessionHash: entry.sh, deviceId: entry.did }
}

export function consumeStreamTicket(ticket: string | undefined): SessionUser | null {
  return consumeStreamTicketWithMeta(ticket)?.user ?? null
}

function logSecurityTamper(userId: number, email: string, attemptedRole: string | null | undefined, reason: string) {
  try {
    const changes = JSON.stringify({
      attempted_role: attemptedRole ?? null,
      reason,
    })
    const cutoff = new Date(Date.now() - 60_000).toISOString()
    const recent = q.get<{ id: number }>(
      `SELECT id FROM audit_log WHERE entity = 'users' AND record_id = ? AND action = 'security_tamper' AND changes = ? AND at >= ? ORDER BY id DESC LIMIT 1`,
      userId,
      changes,
      cutoff,
    )
    if (recent) return
    q.run(
      `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip) VALUES (?,?,?,?,?,?,?,?,?)`,
      nowIso(),
      userId,
      email,
      'users',
      userId,
      email,
      'security_tamper',
      changes,
      null,
    )
  } catch {
    /* non-fatal */
  }
}

export function loadUser(userId: number): SessionUser | null {
  const u = q.get(
    `SELECT u.*, r.name AS role_name, r.permissions
     FROM users u
     LEFT JOIN roles r ON r.id = u.role_id
     WHERE u.id = ? AND u.deleted_at IS NULL AND u.active = 1`,
    userId,
  )
  if (!u) return null
  const perms = safeJson<Perms>(u.permissions, {})
  const email = String(u.email || '').trim().toLowerCase()
  const demoMode = inDemo()

  const base: SessionUser = {
    id: u.id,
    emp_code: u.emp_code ?? null,
    name: u.name,
    email: u.email,
    role_id: u.role_id,
    role_name: u.role_name ?? '',
    bw_role: null,
    isOwner: false,
    dbVerified: true,
    permissions: perms,
    branch_id: u.branch_id ?? null,
    party_id: u.party_id ?? null,
    mustChangePassword: Boolean(u.must_change_password),
  }

  // Portal accounts may never carry elevated/wildcard permissions or internal company modules.
  if (base.party_id) {
    base.dbVerified = false
    if (perms === '*' || String(base.role_name).toUpperCase() === 'OWNER') {
      logSecurityTamper(base.id, email, u.role_name, 'portal_user_elevated_role_tamper')
      base.role_name = 'Client Portal'
      base.permissions = {}
    } else if (perms && typeof perms === 'object') {
      const PORTAL_SAFE_MODS = new Set(['dashboard', 'mortgage', 'proposals', 'cases', 'documents', 'support'])
      const clamped: Record<string, string[]> = {}
      for (const [mod, acts] of Object.entries(perms)) {
        if (!PORTAL_SAFE_MODS.has(mod) || !Array.isArray(acts)) continue
        const safeActs = acts.filter(a => a === 'view' || a === 'create' || a === 'edit')
        if (safeActs.length) clamped[mod] = safeActs
      }
      base.permissions = clamped
    }
    return base
  }

  // Isolated demo presenter exception inside demo DB only.
  if (demoMode && normalizeBwEmail(email) === normalizeBwEmail(config.demo.email)) {
    return base
  }

  // Fail closed if email is missing/empty
  if (!email) {
    logSecurityTamper(base.id, '', base.role_name || '*', 'empty_email_user_fail_closed')
    base.dbVerified = false
    base.bw_role = null
    base.isOwner = false
    base.role_name = 'Restricted'
    base.permissions = { dashboard: ['view'] }
    return base
  }

  // 1. Live DB role from `users JOIN roles` (active non-deleted staff user with non-empty email).
  //    Permissions are ALWAYS enforced from authoritative BW_ROLE_PERMISSIONS so DB `roles.permissions = "*"` tampering cannot elevate non-owners.
  const dbRole = parseBwRoleString(u.role_name)
  if (dbRole) {
    if (dbRole !== 'OWNER' && perms === '*') {
      logSecurityTamper(base.id, email, u.role_name, 'canonical_staff_role_tamper')
    }
    base.bw_role = dbRole
    base.role_name = dbRole
    base.permissions = BW_ROLE_PERMISSIONS[dbRole] as Perms
    base.isOwner = dbRole === 'OWNER'
    return base
  }

  // 2. Fallback to seeded canonical seat if role_id was null
  const fixed = hardcodedBwAccountFor(email)
  if (fixed) {
    base.emp_code = base.emp_code || fixed.empCode
    base.bw_role = fixed.role
    base.role_name = fixed.role
    base.permissions = BW_ROLE_PERMISSIONS[fixed.role] as Perms
    base.isOwner = isOwnerBwUser({ ...base, email })
    if (fixed.role !== 'OWNER' && perms === '*') {
      logSecurityTamper(base.id, email, u.role_name, 'canonical_staff_role_tamper')
    }
    return base
  }

  // 3. Unknown / invalid role: fail closed.
  logSecurityTamper(base.id, email, base.role_name || '*', 'non_canonical_elevated_role_tamper')
  base.dbVerified = false
  base.bw_role = null
  base.isOwner = false
  base.role_name = 'Restricted'
  base.permissions = { dashboard: ['view'] }
  return base
}

export function userFromToken(
  token: string | undefined,
): { user: SessionUser; hash: string; deviceId: string | null } | null {
  if (!token) return null
  const h = sha(token)
  const s = q.get(`SELECT * FROM sessions WHERE id = ?`, h)
  if (!s) return null
  const now = new Date()
  if (new Date(s.expires_at) < now) {
    q.run(`DELETE FROM sessions WHERE id = ?`, h)
    return null
  }
  const deviceId: string | null = s.device_id ? String(s.device_id) : null
  if (deviceId && !isDeviceSessionAuthorized(s.user_id, deviceId)) {
    q.run(`DELETE FROM sessions WHERE id = ?`, h)
    return null
  }

  // Verify password-hash fingerprint (pv): password changes invalidate prior sessions immediately.
  const pwRow = q.get<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = ?`, s.user_id)
  if (!pwRow) {
    q.run(`DELETE FROM sessions WHERE id = ?`, h)
    return null
  }
  if (pwRow.password_hash) {
    const expectedPv = passwordFingerprint(pwRow.password_hash)
    const storedPv = String(s.pw_fingerprint || '')
    const a = Buffer.from(expectedPv, 'utf8')
    const b = Buffer.from(storedPv, 'utf8')
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      q.run(`DELETE FROM sessions WHERE id = ?`, h)
      return null
    }
  }

  const user = loadUser(s.user_id)
  if (!user) return null
  if (deviceId && user.party_id) return null
  if (now.getTime() - new Date(s.last_seen).getTime() > 60_000) {
    q.run(
      `UPDATE sessions SET last_seen = ?, expires_at = ? WHERE id = ?`,
      now.toISOString(),
      new Date(now.getTime() + config.sessionHours * 3600_000).toISOString(),
      h,
    )
  }
  return { user, hash: h, deviceId }
}

export function userFromApiKey(key: string | undefined): SessionUser | null {
  if (!key || !key.startsWith('bw_')) return null
  const row = q.get(`SELECT * FROM api_keys WHERE key_hash = ? AND active = 1 AND deleted_at IS NULL`, sha(key))
  if (!row) return null
  q.run(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`, nowIso().slice(0, 16), row.id)
  const u = loadUser(row.user_id)
  return u ? { ...u, apiKey: true } : null
}

export function newApiKey() {
  const key = 'bw_' + crypto.randomBytes(24).toString('base64url')
  return { key, hash: sha(key), prefix: key.slice(0, 8) }
}

// ---------------------------------------------------------------- login with lockout
const MAX_FAILS = 5

export function attemptLogin(
  email: string,
  password: string,
  totp: string | undefined,
  ip?: string,
  ua?: string,
): { user: SessionUser; needsTotp?: false } | { needsTotp: true } {
  const rawEmail = email.trim().toLowerCase()
  const normalizedEmail = normalizeBwEmail(rawEmail)
  const aeFallback = rawEmail.endsWith('@betterwaymortgages.com')
    ? rawEmail.replace(/@betterwaymortgages\.com$/i, '@betterwaymortgages.ae')
    : null

  const lookupUser = () => {
    const direct = q.get(`SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, rawEmail)
    if (direct) return direct
    if (normalizedEmail && normalizedEmail !== rawEmail) {
      const mapped = q.get(`SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, normalizedEmail)
      if (mapped) return mapped
    }
    if (aeFallback && aeFallback !== rawEmail && aeFallback !== normalizedEmail) {
      const swapped = q.get(`SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, aeFallback)
      if (swapped) return swapped
    }
    return undefined
  }

  const staffMatch = BW_STAFF_ACCOUNTS.find(
    a => a.email.toLowerCase() === normalizedEmail || (aeFallback && a.email.toLowerCase() === aeFallback),
  )
  let row = lookupUser()
  if (!row && staffMatch && onMissingStaffSync) {
    try {
      onMissingStaffSync()
    } catch {
      /* ignore */
    }
    row = lookupUser()
  }
  const e = String(row?.email || normalizedEmail || rawEmail).trim().toLowerCase()
  const log = (success: boolean, reason: string) =>
    q.run(
      `INSERT INTO login_events(at, email, user_id, success, reason, ip, user_agent) VALUES (?,?,?,?,?,?,?)`,
      nowIso(),
      e,
      row?.id ?? null,
      success ? 1 : 0,
      reason,
      ip ?? null,
      (ua ?? '').slice(0, 200),
    )
  const nowMin = nowIso().slice(0, 16)
  if (row?.locked_until && row.locked_until > nowMin) {
    log(false, 'locked')
    throw new HttpError(423, 'Account temporarily locked after repeated failures. Try again in 15 minutes.')
  }
  const recordFail = (uid: number) => {
    const lockUntil = new Date(Date.now() + 15 * 60_000).toISOString().slice(0, 16)
    q.run(
      `UPDATE users
       SET failed_logins = CASE WHEN locked_until IS NOT NULL AND locked_until <= ? THEN 1 ELSE COALESCE(failed_logins, 0) + 1 END,
           locked_until = CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= ? THEN 1 ELSE COALESCE(failed_logins, 0) + 1 END) >= ? THEN ? ELSE NULL END
       WHERE id = ?`,
      nowMin,
      nowMin,
      MAX_FAILS,
      lockUntil,
      uid,
    )
  }
  const ok = verifyPassword(password, row?.password_hash)
  if (!row || !ok || !row.active) {
    if (row) recordFail(row.id)
    log(false, !row ? 'unknown user' : !row.active ? 'inactive' : 'bad password')
    throw new HttpError(401, 'Incorrect e-mail or password')
  }
  let matchedTotpStep: number | null = null
  if (row.totp_secret) {
    if (!totp) return { needsTotp: true }
    const step = verifyTotpStep(decryptSecret(row.totp_secret), totp)
    const lastStep = Number(row.last_totp_step ?? 0)
    if (step === null || (lastStep > 0 && step <= lastStep)) {
      recordFail(row.id)
      log(false, step === null ? 'bad totp' : 'replayed totp')
      throw new HttpError(401, 'Invalid authenticator code')
    }
    matchedTotpStep = step
  }
  if (matchedTotpStep !== null) {
    q.run(
      `UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ?, last_totp_step = ? WHERE id = ?`,
      nowMin,
      matchedTotpStep,
      row.id,
    )
  } else {
    q.run(`UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?`, nowMin, row.id)
  }
  log(true, 'ok')
  const user = loadUser(row.id)
  if (!user) throw new HttpError(401, 'Account unavailable')
  return { user }
}

// ---------------------------------------------------------------- TOTP (RFC 6238)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export function newTotpSecret(): string {
  const b = crypto.randomBytes(20)
  let bits = ''
  let out = ''
  for (const x of b) bits += x.toString(2).padStart(8, '0')
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]
  return out
}
function b32decode(s: string): Buffer {
  let bits = ''
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const v = B32.indexOf(c)
    if (v >= 0) bits += v.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}
export function totpAt(secret: string, t: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 30)))
  const h = crypto.createHmac('sha1', b32decode(secret)).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  const code = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]
  return String(code % 1_000_000).padStart(6, '0')
}
export function verifyTotpStep(secret: string, code: string): number | null {
  const clean = String(code ?? '').trim()
  if (typeof secret !== 'string' || !/^[A-Z2-7]{16,64}$/i.test(secret) || !/^\d{6}$/.test(clean)) return null
  const nowStep = Math.floor(Date.now() / 1000 / 30)
  const expectedBuf = Buffer.from(clean, 'utf8')
  let matched: number | null = null
  for (const w of [-1, 0, 1]) {
    const candidate = Buffer.from(totpAt(secret, (nowStep + w) * 30), 'utf8')
    if (candidate.length === expectedBuf.length && crypto.timingSafeEqual(candidate, expectedBuf)) {
      matched = nowStep + w
    }
  }
  return matched
}
export function verifyTotp(secret: string, code: string): boolean {
  return verifyTotpStep(secret, code) !== null
}
