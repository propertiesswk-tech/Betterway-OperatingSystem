import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { q, inDemo } from '../db'
import {
  attemptLogin,
  createSession,
  destroySession,
  destroySessionByHash,
  hashPassword,
  issueStreamTicket,
  newTotpSecret,
  revokeOtherSessions,
  validatePasswordStrength,
  verifyPassword,
  verifyTotp,
} from '../auth'
import { config } from '../config'
import {
  BW_BRAND_COLORS,
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
  BW_OFFICIAL_WEBSITES,
  BW_TRADING_NAME,
} from '../../shared/corporate-footer'
import { normalizeBwEmail } from '../../shared/bw-staff-access'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { getUserEffectiveRbac } from '../lib/rbac-enforce'
import { resolveServerStaffPortrait } from '../lib/staff-portraits'
import { encryptSecret, decryptSecret, publicSettings, hmacWithAppSecret } from '../settings'
import { audit } from '../engine'
import { bad, forbidden, nowIso, safeJson } from '../util'
import { COOKIE, extractProxyClientIp } from '../app'
import { body, logAudit, reqCtx } from './helpers'

function setSessionCookie(reply: any, token: string) {
  reply.setCookie(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: config.sessionHours * 3600,
  })
}

export const authRoutes: FastifyPluginAsync = async app => {
  const handleLogin = async (req: any, reply: any) => {
    const b = body<{ email?: string; password?: string; totp?: string; device_id?: string }>(req)
    const email = String(b.email ?? '').trim().toLowerCase()
    const password = String(b.password ?? '')
    if (!email || !password) throw bad('Email and password are required')

    const ip = extractProxyClientIp(req)
    const rl = checkDbRateLimit(`auth:login:${ip}:${email}`, 25, 300)
    if (!rl.allowed) {
      return reply.code(429).send({ error: 'Too many login attempts. Please wait a few minutes.', resetAt: rl.resetAt })
    }

    const ua = String(req.headers['user-agent'] ?? '')
    const result = attemptLogin(email, password, b.totp, ip ?? undefined, ua)
    if (result.needsTotp) {
      return { ok: false, needsTotp: true }
    }

    const user = result.user
    const deviceId = b.device_id ? String(b.device_id).trim().slice(0, 80) : null
    const { token, hash, expires } = createSession(user.id, ip ?? undefined, ua, deviceId)
    setSessionCookie(reply, token)

    const userRow = q.get<{ must_change_password: number; totp_secret: string | null }>(
      `SELECT must_change_password, totp_secret FROM users WHERE id = ?`,
      user.id,
    )

    return {
      ok: true,
      token,
      sessionHash: hash,
      expiresAt: expires.toISOString(),
      user,
      rbacPermissions: getUserEffectiveRbac(user),
      mustChangePassword: Boolean(userRow?.must_change_password),
      totpEnabled: Boolean(userRow?.totp_secret),
      demo: inDemo(),
    }
  }

  app.post('/api/auth/login', handleLogin)
  app.post('/api/v1/auth/login', handleLogin)

  const handleLogout = async (req: any, reply: any) => {
    const cookieTok = req.cookies?.[COOKIE]
    const authHdr = String(req.headers.authorization ?? '')
    const bearerTok = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : undefined
    const tok = cookieTok || bearerTok
    if (tok) destroySession(tok)
    else if (req.sessionHash) destroySessionByHash(req.sessionHash)
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  }

  app.post('/api/auth/logout', handleLogout)
  app.post('/api/v1/auth/logout', handleLogout)

  const handleMe = async (req: any) => {
    if (!req.user) throw forbidden('Authentication required')
    const row = q.get<{
      must_change_password: number
      totp_secret: string | null
      phone: string | null
      designation: string | null
      photo_stored: string | null
    }>(`SELECT must_change_password, totp_secret, phone, designation, photo_stored FROM users WHERE id = ?`, req.user.id)

    const prefRow = q.get<{ prefs_json: string }>(`SELECT prefs_json FROM user_ui_preferences WHERE user_id = ?`, req.user.id)

    const resolvedPortrait = resolveServerStaffPortrait({
      explicitPhoto: row?.photo_stored ?? null,
      name: req.user.name,
      email: req.user.email,
    })

    return {
      ok: true,
      user: {
        ...req.user,
        phone: row?.phone ?? '',
        designation: row?.designation ?? '',
        avatar_url: resolvedPortrait?.avatarUrl ?? row?.photo_stored ?? null,
      },
      rbacPermissions: getUserEffectiveRbac(req.user),
      mustChangePassword: Boolean(row?.must_change_password),
      totpEnabled: Boolean(row?.totp_secret),
      uiPreferences: safeJson(prefRow?.prefs_json, {}),
      settings: publicSettings(),
      demo: inDemo(),
    }
  }

  app.get('/api/auth/me', handleMe)
  app.get('/api/v1/auth/me', handleMe)

  const handleChangePassword = async (req: any, reply: any) => {
    const user = req.user!
    const b = body<{ currentPassword?: string; newPassword?: string }>(req)
    const curPw = String(b.currentPassword ?? '')
    const newPw = String(b.newPassword ?? '')

    const row = q.get<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = ?`, user.id)
    if (!row || !verifyPassword(curPw, row.password_hash)) {
      throw bad('Current password is incorrect')
    }
    validatePasswordStrength(newPw)
    const nextHash = hashPassword(newPw)
    q.run(`UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?`, nextHash, nowIso(), user.id)

    revokeOtherSessions(user.id)
    const { token, expires } = createSession(
      user.id,
      extractProxyClientIp(req) ?? undefined,
      String(req.headers['user-agent'] ?? ''),
      req.sessionDeviceId,
    )
    setSessionCookie(reply, token)
    logAudit(reqCtx(req), 'users', user.id, 'change_password', {}, user.email)
    return { ok: true, token, expiresAt: expires.toISOString() }
  }

  app.post('/api/auth/change-password', handleChangePassword)
  app.post('/api/v1/auth/change-password', handleChangePassword)

  app.post('/api/auth/forgot-password', async (req, reply) => {
    const b = body<{ email?: string }>(req)
    const email = String(b.email ?? '').trim().toLowerCase()
    if (!email || !email.includes('@')) throw bad('Enter a valid work email address')

    const ip = extractProxyClientIp(req)
    const rl = checkDbRateLimit(`auth:forgot:${ip}`, 10, 900)
    if (!rl.allowed) return reply.code(429).send({ error: 'Too many requests' })

    const normalized = normalizeBwEmail(email)
    const aeFallback = email.endsWith('@betterwaymortgages.com')
      ? email.replace(/@betterwaymortgages\.com$/i, '@betterwaymortgages.ae')
      : normalized
    const row =
      q.get<{ id: number; name: string }>(`SELECT id, name FROM users WHERE lower(email) = ? AND deleted_at IS NULL AND active = 1`, email) ||
      q.get<{ id: number; name: string }>(`SELECT id, name FROM users WHERE lower(email) = ? AND deleted_at IS NULL AND active = 1`, normalized) ||
      q.get<{ id: number; name: string }>(`SELECT id, name FROM users WHERE lower(email) = ? AND deleted_at IS NULL AND active = 1`, aeFallback)
    if (row) {
      const resetToken = crypto.randomBytes(24).toString('base64url')
      const tokenHash = hmacWithAppSecret(`pwreset:${resetToken}`)
      const exp = new Date(Date.now() + 30 * 60_000).toISOString()
      q.run(
        `INSERT INTO settings(key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        `pw_reset:${tokenHash}`,
        JSON.stringify({ userId: row.id, expiresAt: exp }),
      )
      logAudit({ user: null, system: true, ip: ip ?? undefined }, 'users', row.id, 'password_reset_requested', { email }, email)
    }
    return { ok: true, message: 'If an active Betterway account matches that email, a reset link has been queued for approval.' }
  })

  app.post('/api/auth/reset-password', async req => {
    const b = body<{ token?: string; newPassword?: string }>(req)
    const tok = String(b.token ?? '').trim()
    const pw = String(b.newPassword ?? '')
    if (!tok || !pw) throw bad('Reset token and new password are required')
    validatePasswordStrength(pw)

    const tokenHash = hmacWithAppSecret(`pwreset:${tok}`)
    const settingKey = `pw_reset:${tokenHash}`
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, settingKey)
    if (!row) throw bad('Invalid or expired password reset token')
    const data = safeJson<{ userId?: number; expiresAt?: string }>(row.value, {})
    if (!data.userId || !data.expiresAt || new Date(data.expiresAt) < new Date()) {
      q.run(`DELETE FROM settings WHERE key = ?`, settingKey)
      throw bad('Password reset token has expired')
    }
    q.run(`UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?`, hashPassword(pw), nowIso(), data.userId)
    q.run(`DELETE FROM settings WHERE key = ?`, settingKey)
    revokeOtherSessions(data.userId)
    return { ok: true }
  })

  app.get('/api/auth/sessions', async req => {
    const user = req.user!
    const rows = q.all<{ id: string; ip: string | null; user_agent: string | null; device_id: string | null; created_at: string; last_seen: string; expires_at: string }>(
      `SELECT id, ip, user_agent, device_id, created_at, last_seen, expires_at FROM sessions WHERE user_id = ? ORDER BY last_seen DESC`,
      user.id,
    )
    return {
      ok: true,
      sessions: rows.map(r => ({
        id: r.id.slice(0, 12),
        current: r.id === req.sessionHash,
        ip: r.ip,
        userAgent: r.user_agent,
        deviceId: r.device_id,
        createdAt: r.created_at,
        lastSeen: r.last_seen,
        expiresAt: r.expires_at,
      })),
    }
  })

  app.delete('/api/auth/sessions/:prefix', async req => {
    const user = req.user!
    const prefix = String((req.params as { prefix: string }).prefix || '').trim()
    if (!prefix || prefix.length < 8) throw bad('Invalid session reference')
    const rows = q.all<{ id: string }>(`SELECT id FROM sessions WHERE user_id = ?`, user.id)
    const hit = rows.find(r => r.id.startsWith(prefix))
    if (hit) destroySessionByHash(hit.id)
    return { ok: true }
  })

  app.post('/api/auth/revoke-others', async req => {
    const user = req.user!
    const revoked = revokeOtherSessions(user.id, req.sessionHash)
    return { ok: true, revoked }
  })

  app.get('/api/auth/branding', async () => {
    const s = publicSettings()
    return {
      ok: true,
      companyName: s.company_name || BW_COMPANY_NAME,
      tradingName: BW_TRADING_NAME,
      tagline: 'UAE Mortgage Advisory & Bank Placement OS',
      detLicence: s.company_trade_license || BW_DET_LICENCE,
      dulNumber: s.company_dul || BW_DUL_NUMBER,
      address: s.company_address || BW_COMPANY_ADDRESS,
      phone: s.company_phone || BW_COMPANY_PHONE,
      email: s.company_email || BW_COMPANY_EMAIL,
      feePolicy: BW_FEE_POLICY,
      websites: [...BW_OFFICIAL_WEBSITES],
      colors: BW_BRAND_COLORS,
      demo: inDemo(),
    }
  })

  const handleStreamTicket = async (req: any) => {
    const user = req.user!
    return issueStreamTicket(user.id, req.sessionDeviceId, req.sessionHash)
  }

  app.post('/api/auth/stream-ticket', handleStreamTicket)
  app.post('/api/v1/auth/stream-ticket', handleStreamTicket)

  app.get('/api/auth/ui-preferences', async req => {
    const user = req.user!
    const row = q.get<{ prefs_json: string; updated_at: string }>(`SELECT prefs_json, updated_at FROM user_ui_preferences WHERE user_id = ?`, user.id)
    return { ok: true, preferences: safeJson(row?.prefs_json, {}), updatedAt: row?.updated_at ?? null }
  })

  app.put('/api/auth/ui-preferences', async req => {
    const user = req.user!
    const b = body<Record<string, unknown>>(req)
    const prefs = b.preferences && typeof b.preferences === 'object' ? b.preferences : b
    const json = JSON.stringify(prefs)
    if (json.length > 65536) throw bad('UI preferences payload too large')
    const now = nowIso()
    q.run(
      `INSERT INTO user_ui_preferences(user_id, prefs_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at`,
      user.id,
      json,
      now,
    )
    return { ok: true, preferences: prefs, updatedAt: now }
  })

  // QR Desktop login handoff (stored in DB settings with 2-min TTL)
  app.post('/api/auth/qr-session', async () => {
    const code = crypto.randomBytes(18).toString('base64url')
    const exp = new Date(Date.now() + 120_000).toISOString()
    q.run(
      `INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      `qr_login:${code}`,
      JSON.stringify({ status: 'PENDING', expiresAt: exp }),
    )
    return { ok: true, code, expiresAt: exp }
  })

  const approveQrCode = (req: any, code: string) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const clean = String(code ?? '').trim()
    if (!clean) throw bad('QR session code is required')
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, `qr_login:${clean}`)
    const data = safeJson<{ status?: string; expiresAt?: string }>(row?.value, {})
    if (!row || !data.expiresAt || new Date(data.expiresAt) < new Date()) throw bad('QR session expired')
    q.run(
      `UPDATE settings SET value = ? WHERE key = ?`,
      JSON.stringify({ status: 'APPROVED', userId: user.id, expiresAt: data.expiresAt }),
      `qr_login:${clean}`,
    )
    return { ok: true, approvedBy: user.name, email: user.email }
  }

  app.post('/api/auth/qr-session/approve', async req => {
    const b = body<{ code?: string; token?: string }>(req)
    return approveQrCode(req, String(b.code ?? b.token ?? ''))
  })

  app.post('/api/auth/qr-session/:token/approve', async req => {
    const token = String((req.params as { token: string }).token ?? '')
    return approveQrCode(req, token)
  })

  app.get('/api/auth/qr-session/:code/info', async req => {
    const code = String((req.params as { code: string }).code ?? '').trim()
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, `qr_login:${code}`)
    const data = safeJson<{ status?: string; expiresAt?: string }>(row?.value, {})
    if (!row || !data.expiresAt || new Date(data.expiresAt) < new Date()) {
      return { ok: false, status: 'EXPIRED' }
    }
    return { ok: true, status: data.status || 'PENDING', expiresAt: data.expiresAt }
  })

  app.get('/api/auth/qr-session/:code', async (req, reply) => {
    const code = String((req.params as { code: string }).code ?? '').trim()
    const key = `qr_login:${code}`
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, key)
    const data = safeJson<{ status?: string; userId?: number; expiresAt?: string }>(row?.value, {})
    if (!row || !data.expiresAt || new Date(data.expiresAt) < new Date()) {
      q.run(`DELETE FROM settings WHERE key = ?`, key)
      return { ok: false, status: 'EXPIRED' }
    }
    if (data.status !== 'APPROVED' || !data.userId) {
      return { ok: true, status: 'PENDING' }
    }
    const uRow = q.get<{ id: number }>(`SELECT id FROM users WHERE id = ? AND active = 1 AND deleted_at IS NULL`, data.userId)
    q.run(`DELETE FROM settings WHERE key = ?`, key)
    if (!uRow) return { ok: false, status: 'EXPIRED' }
    const user = (await import('../auth')).loadUser(uRow.id)
    if (!user) return { ok: false, status: 'EXPIRED' }
    const { token, expires } = createSession(
      user.id,
      extractProxyClientIp(req) ?? undefined,
      String(req.headers['user-agent'] ?? ''),
    )
    setSessionCookie(reply, token)
    return { ok: true, status: 'APPROVED', token, expiresAt: expires.toISOString(), user }
  })

  app.post('/api/auth/totp/setup', async req => {
    const user = req.user!
    const secret = newTotpSecret()
    const issuer = encodeURIComponent('Betterway Mortgages OS')
    const account = encodeURIComponent(user.email)
    return {
      ok: true,
      secret,
      otpauthUrl: `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}`,
    }
  })

  app.post('/api/auth/totp/enable', async req => {
    const user = req.user!
    const b = body<{ secret?: string; code?: string }>(req)
    const secret = String(b.secret ?? '').trim()
    const code = String(b.code ?? '').trim()
    if (!verifyTotp(secret, code)) throw bad('Invalid authenticator code')
    q.run(`UPDATE users SET totp_secret = ?, updated_at = ? WHERE id = ?`, encryptSecret(secret), nowIso(), user.id)
    logAudit(reqCtx(req), 'users', user.id, 'totp_enabled', {}, user.email)
    return { ok: true }
  })

  app.post('/api/auth/totp/disable', async req => {
    const user = req.user!
    const b = body<{ password?: string }>(req)
    const row = q.get<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = ?`, user.id)
    if (!row || !verifyPassword(String(b.password ?? ''), row.password_hash)) throw bad('Password is incorrect')
    q.run(`UPDATE users SET totp_secret = NULL, last_totp_step = NULL, updated_at = ? WHERE id = ?`, nowIso(), user.id)
    logAudit(reqCtx(req), 'users', user.id, 'totp_disabled', {}, user.email)
    return { ok: true }
  })
}
