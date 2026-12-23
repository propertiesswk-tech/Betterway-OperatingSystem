import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { config } from '../config'
import { createSession, hashPassword } from '../auth'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { COOKIE, extractProxyClientIp } from '../app'
import {
  buildGoogleAuthUrl,
  createOAuthStateToken,
  exchangeGoogleCodeForProfile,
  getGoogleWorkspaceAdminView,
  getGoogleWorkspaceCallbackUrl,
  getGoogleWorkspaceConfig,
  getGoogleWorkspacePublicConfig,
  GWS_STATE_COOKIE,
  saveGoogleWorkspaceConfig,
  sendGoogleWorkspaceGmailTest,
  syncGoogleWorkspaceCalendarEvent,
  syncGoogleWorkspaceDirectory,
  testGoogleWorkspaceConnection,
  validateGoogleSsoProfile,
  verifyOAuthStateToken,
} from '../integrations/google-workspace'
import { bad, nowIso } from '../util'
import { body, logAudit, need, reqCtx } from './helpers'

function resolveRequestCallbackUrl(req: any): string {
  const configured = getGoogleWorkspaceCallbackUrl()
  if (config.isProd) return configured
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim()
  if (!host) return configured
  const proto = String(req.headers['x-forwarded-proto'] || (req.protocol || 'http')).split(',')[0]!.trim()
  return `${proto}://${host}/api/auth/google/callback`
}

export const googleWorkspaceRoutes: FastifyPluginAsync = async app => {
  // -------------------------------------------------------------------------
  // Public Google Workspace OAuth 2.0 / OIDC SSO Endpoints
  // -------------------------------------------------------------------------
  app.get('/api/auth/google/config', async () => {
    const pub = getGoogleWorkspacePublicConfig()
    return { ok: true, ...pub }
  })

  app.get('/api/auth/google/start', async (req, reply) => {
    const cfg = getGoogleWorkspaceConfig()
    if (!cfg.ssoEnabled || !cfg.clientId || !cfg.clientSecret) {
      return reply.redirect('/login?error=gws_not_configured')
    }
    const { state, cookieValue, expiresMs } = createOAuthStateToken()
    const redirectUri = resolveRequestCallbackUrl(req)
    const authUrl = buildGoogleAuthUrl(state, redirectUri)

    reply.setCookie(GWS_STATE_COOKIE, cookieValue, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: Math.floor(expiresMs / 1000),
    })
    return reply.redirect(authUrl)
  })

  app.get('/api/auth/google/callback', async (req, reply) => {
    const query = (req.query ?? {}) as { code?: string; state?: string; error?: string }
    const stateCookie = req.cookies?.[GWS_STATE_COOKIE]
    reply.clearCookie(GWS_STATE_COOKIE, { path: '/' })

    const wantsJson = String(req.headers.accept || '').includes('application/json')
    const failRedirect = (code: string, message: string, status = 403) => {
      if (wantsJson) {
        return reply.code(status).send({ ok: false, error: message, code })
      }
      return reply.redirect(`/login?error=${encodeURIComponent(code)}`)
    }

    const cfg = getGoogleWorkspaceConfig()
    if (!cfg.ssoEnabled || !cfg.clientId || !cfg.clientSecret) {
      return failRedirect('gws_not_configured', 'Google Workspace SSO is not enabled.', 400)
    }
    if (query.error) {
      return failRedirect('gws_cancelled', `Google sign-in returned: ${query.error}`, 400)
    }
    if (!verifyOAuthStateToken(stateCookie, query.state)) {
      return failRedirect('gws_invalid_state', 'Invalid or expired OAuth state token.', 400)
    }
    const code = String(query.code || '').trim()
    if (!code) {
      return failRedirect('gws_missing_code', 'Authorization code missing from Google callback.', 400)
    }

    let profile
    try {
      const redirectUri = resolveRequestCallbackUrl(req)
      profile = await exchangeGoogleCodeForProfile(code, redirectUri)
    } catch (err: any) {
      return failRedirect('gws_exchange_failed', err?.message || 'Google token exchange failed.', 400)
    }

    const validation = validateGoogleSsoProfile(profile, cfg.domain)
    const ip = extractProxyClientIp(req)
    const ua = String(req.headers['user-agent'] ?? '')

    if (!validation.ok) {
      q.run(
        `INSERT INTO login_events(at, email, user_id, success, reason, ip, user_agent) VALUES (?,?,?,?,?,?,?)`,
        nowIso(),
        String(profile.email || '').trim().toLowerCase(),
        null,
        0,
        `gws_${validation.code}`,
        ip ?? null,
        ua.slice(0, 200),
      )
      return failRedirect(`gws_${validation.code}`, validation.message, 403)
    }

    const user = validation.user
    // Google has confirmed who this is, so a temporary password that was never replaced is retired for good.
    if (q.get(`SELECT id FROM users WHERE id = ? AND must_change_password = 1`, user.id)) {
      q.run(
        `UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?`,
        hashPassword(`${crypto.randomBytes(24).toString('base64url')}aA1!`),
        nowIso(),
        user.id,
      )
    }
    const { token } = createSession(user.id, ip ?? undefined, ua)
    const nowMin = nowIso().slice(0, 16)
    q.run(`UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?`, nowMin, user.id)
    q.run(
      `INSERT INTO login_events(at, email, user_id, success, reason, ip, user_agent) VALUES (?,?,?,?,?,?,?)`,
      nowIso(),
      user.email,
      user.id,
      1,
      'gws_sso_ok',
      ip ?? null,
      ua.slice(0, 200),
    )

    reply.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: config.sessionHours * 3600,
    })

    const target = isOwnerBwUser(user) ? '/owner?sso=google' : '/home?sso=google'
    return reply.redirect(target)
  })

  // -------------------------------------------------------------------------
  // Admin / Owner Google Workspace Configuration & Sync Endpoints
  // -------------------------------------------------------------------------
  app.get('/api/integrations/google-workspace', async req => {
    need(req, 'admin', 'view')
    return { ok: true, config: getGoogleWorkspaceAdminView() }
  })

  app.put('/api/integrations/google-workspace', async req => {
    need(req, 'admin', 'edit')
    const patch = body<Record<string, unknown>>(req)
    const saved = saveGoogleWorkspaceConfig(patch)
    logAudit(reqCtx(req), 'settings', 0, 'google_workspace_update', {
      domain: saved.domain,
      ssoEnabled: saved.ssoEnabled,
      gmailEnabled: saved.gmailEnabled,
      calendarEnabled: saved.calendarEnabled,
      directorySyncEnabled: saved.directorySyncEnabled,
    })
    return { ok: true, config: saved }
  })

  app.post('/api/integrations/google-workspace/test', async req => {
    need(req, 'admin', 'edit')
    const result = await testGoogleWorkspaceConnection()
    return result
  })

  app.post('/api/integrations/google-workspace/sync-directory', async req => {
    need(req, 'admin', 'edit')
    const result = await syncGoogleWorkspaceDirectory(req.user!.id)
    if (result.ok) {
      logAudit(reqCtx(req), 'users', 0, 'google_workspace_directory_sync', {
        created: result.created,
        updated: result.updated,
        totalFetched: result.totalFetched,
      })
    }
    return result
  })

  app.post('/api/integrations/google-workspace/calendar-sync', async req => {
    need(req, 'admin', 'edit')
    const b = body<{
      organizerEmail?: string
      summary?: string
      description?: string
      startIso?: string
      endIso?: string
      attendees?: string[]
    }>(req)
    const start = b.startIso || new Date(Date.now() + 3600_000).toISOString()
    const end = b.endIso || new Date(Date.now() + 5400_000).toISOString()
    const summary = String(b.summary || 'Betterway OS — Calendar Sync Test').trim()
    if (!summary) throw bad('Event summary is required')
    return syncGoogleWorkspaceCalendarEvent({
      organizerEmail: b.organizerEmail || req.user?.email,
      summary,
      description: b.description,
      startIso: start,
      endIso: end,
      attendees: b.attendees,
    })
  })

  app.post('/api/integrations/google-workspace/gmail-test', async req => {
    need(req, 'admin', 'edit')
    const b = body<{ to?: string; subject?: string; bodyText?: string }>(req)
    return sendGoogleWorkspaceGmailTest({
      to: String(b.to || req.user?.email || '').trim(),
      subject: b.subject,
      bodyText: b.bodyText,
    })
  })
}
