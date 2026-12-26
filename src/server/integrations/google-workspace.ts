import crypto from 'node:crypto'
import { q } from '../db'
import { config } from '../config'
import { hashPassword, loadUser, type SessionUser } from '../auth'
import { MASK } from '../engine'
import { getSetting, hmacWithAppSecret, setSettings } from '../settings'
import { BW_CORPORATE_DOMAIN } from '../../shared/bw-staff-access'
import { outsideFetch } from '../lib/net-guard'
import { bad, nowIso } from '../util'

export interface GoogleWorkspaceConfig {
  domain: string
  clientId: string
  clientSecret: string
  serviceAccountJson: string
  adminEmail: string
  ssoEnabled: boolean
  gmailEnabled: boolean
  calendarEnabled: boolean
  directorySyncEnabled: boolean
  lastSyncAt: string
  lastSyncCount: number
  syncedEmails: Record<string, string>
}

export interface GoogleOidcProfile {
  email?: string
  email_verified?: boolean
  hd?: string
  name?: string
  picture?: string
  sub?: string
}

export interface GoogleServiceAccountCredentials {
  client_email: string
  private_key: string
  token_uri: string
  project_id?: string
}

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function getGoogleWorkspaceDomain(): string {
  const raw = String(getSetting<string>('gws_domain') || BW_CORPORATE_DOMAIN).trim().toLowerCase()
  return DOMAIN_RE.test(raw) ? raw : BW_CORPORATE_DOMAIN
}

export function getGoogleWorkspaceCallbackUrl(originOverride?: string): string {
  const base = (originOverride || config.publicUrl || 'https://os.betterwaymortgages.ae').trim().replace(/\/+$/, '')
  return `${base}/api/auth/google/callback`
}

export function getGoogleWorkspaceConfig(): GoogleWorkspaceConfig {
  const rawSynced = getSetting<Record<string, string>>('gws_synced_emails')
  const syncedEmails = rawSynced && typeof rawSynced === 'object' && !Array.isArray(rawSynced) ? rawSynced : {}
  return {
    domain: getGoogleWorkspaceDomain(),
    clientId: String(getSetting<string>('gws_client_id') || '').trim(),
    clientSecret: String(getSetting<string>('gws_client_secret') || '').trim(),
    serviceAccountJson: String(getSetting<string>('gws_service_account_json') || '').trim(),
    adminEmail: String(getSetting<string>('gws_admin_email') || `warda@${BW_CORPORATE_DOMAIN}`).trim().toLowerCase(),
    ssoEnabled: Boolean(getSetting<boolean>('gws_sso_enabled')),
    gmailEnabled: Boolean(getSetting<boolean>('gws_gmail_enabled')),
    calendarEnabled: Boolean(getSetting<boolean>('gws_calendar_enabled')),
    directorySyncEnabled: Boolean(getSetting<boolean>('gws_directory_sync_enabled')),
    lastSyncAt: String(getSetting<string>('gws_last_sync_at') || ''),
    lastSyncCount: Number(getSetting<number>('gws_last_sync_count') || 0),
    syncedEmails,
  }
}

export function getGoogleWorkspacePublicConfig(): {
  enabled: boolean
  configured: boolean
  domain: string
} {
  const cfg = getGoogleWorkspaceConfig()
  const configured = Boolean(cfg.clientId && cfg.clientSecret)
  return {
    enabled: Boolean(cfg.ssoEnabled && configured),
    configured,
    domain: cfg.domain,
  }
}

export function getGoogleWorkspaceAdminView() {
  const cfg = getGoogleWorkspaceConfig()
  let serviceAccountEmail = ''
  if (cfg.serviceAccountJson) {
    try {
      const parsed = JSON.parse(cfg.serviceAccountJson) as { client_email?: string }
      serviceAccountEmail = String(parsed.client_email || '')
    } catch {
      serviceAccountEmail = ''
    }
  }
  return {
    domain: cfg.domain,
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret ? MASK : '',
    hasClientSecret: Boolean(cfg.clientSecret),
    serviceAccountJson: cfg.serviceAccountJson ? MASK : '',
    hasServiceAccount: Boolean(cfg.serviceAccountJson),
    serviceAccountEmail,
    adminEmail: cfg.adminEmail,
    ssoEnabled: cfg.ssoEnabled,
    gmailEnabled: cfg.gmailEnabled,
    calendarEnabled: cfg.calendarEnabled,
    directorySyncEnabled: cfg.directorySyncEnabled,
    callbackUrl: getGoogleWorkspaceCallbackUrl(),
    lastSyncAt: cfg.lastSyncAt || null,
    lastSyncCount: cfg.lastSyncCount,
    syncedEmailsCount: Object.keys(cfg.syncedEmails).length,
    dwdScopes: [
      'https://www.googleapis.com/auth/admin.directory.user.readonly',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/gmail.send',
    ],
  }
}

export function parseServiceAccountJson(raw: string): GoogleServiceAccountCredentials {
  let obj: any
  try {
    obj = JSON.parse(raw)
  } catch {
    throw bad('Service Account JSON is not valid JSON')
  }
  const clientEmail = String(obj?.client_email || '').trim()
  const privateKey = String(obj?.private_key || '').trim()
  const tokenUri = String(obj?.token_uri || 'https://oauth2.googleapis.com/token').trim()
  if (!clientEmail || !EMAIL_RE.test(clientEmail)) {
    throw bad('Service Account JSON is missing a valid client_email')
  }
  if (!privateKey || !privateKey.includes('BEGIN') || !privateKey.includes('PRIVATE KEY')) {
    throw bad('Service Account JSON is missing a valid PEM private_key')
  }
  try {
    crypto.createPrivateKey(privateKey)
  } catch {
    throw bad('Service Account private_key could not be parsed as a valid cryptographic key')
  }
  return {
    client_email: clientEmail,
    private_key: privateKey,
    token_uri: tokenUri,
    project_id: obj?.project_id ? String(obj.project_id) : undefined,
  }
}

export function saveGoogleWorkspaceConfig(patch: Record<string, unknown>) {
  const toSave: Record<string, unknown> = {}

  if (patch.domain !== undefined) {
    const clean = String(patch.domain || '').trim().toLowerCase()
    if (!DOMAIN_RE.test(clean)) throw bad('Enter a valid Google Workspace domain (e.g. betterwaymortgages.ae)')
    toSave.gws_domain = clean
  }
  if (patch.clientId !== undefined) {
    toSave.gws_client_id = String(patch.clientId || '').trim()
  }
  if (patch.clientSecret !== undefined) {
    const val = String(patch.clientSecret || '').trim()
    if (val !== MASK) {
      toSave.gws_client_secret = val
    }
  }
  if (patch.serviceAccountJson !== undefined) {
    const val = String(patch.serviceAccountJson || '').trim()
    if (val !== MASK) {
      if (val) {
        parseServiceAccountJson(val)
      }
      toSave.gws_service_account_json = val
    }
  }
  if (patch.adminEmail !== undefined) {
    const email = String(patch.adminEmail || '').trim().toLowerCase()
    if (email && !EMAIL_RE.test(email)) throw bad('Enter a valid Google Workspace Admin email address')
    toSave.gws_admin_email = email
  }
  if (patch.ssoEnabled !== undefined) toSave.gws_sso_enabled = Boolean(patch.ssoEnabled)
  if (patch.gmailEnabled !== undefined) toSave.gws_gmail_enabled = Boolean(patch.gmailEnabled)
  if (patch.calendarEnabled !== undefined) toSave.gws_calendar_enabled = Boolean(patch.calendarEnabled)
  if (patch.directorySyncEnabled !== undefined) toSave.gws_directory_sync_enabled = Boolean(patch.directorySyncEnabled)

  setSettings(toSave)
  return getGoogleWorkspaceAdminView()
}

// ---------------------------------------------------------------------------
// OAuth 2.0 / OIDC State Cookie & Authorization URL
// ---------------------------------------------------------------------------
export const GWS_STATE_COOKIE = 'bw_gws_state'
const STATE_TTL_MS = 10 * 60_000

export function createOAuthStateToken(): { state: string; cookieValue: string; expiresMs: number } {
  const nonce = crypto.randomBytes(24).toString('base64url')
  const exp = Date.now() + STATE_TTL_MS
  const payload = Buffer.from(JSON.stringify({ nonce, exp }), 'utf8').toString('base64url')
  const sig = hmacWithAppSecret(`gws_oauth_state:${payload}`)
  return {
    state: nonce,
    cookieValue: `${payload}.${sig}`,
    expiresMs: STATE_TTL_MS,
  }
}

export function verifyOAuthStateToken(cookieValue: string | undefined, queryState: string | undefined): boolean {
  if (!cookieValue || !queryState) return false
  const parts = String(cookieValue).trim().split('.')
  if (parts.length !== 2) return false
  const [payload, sig] = parts
  if (!payload || !sig) return false
  const expected = hmacWithAppSecret(`gws_oauth_state:${payload}`)
  const a = Buffer.from(sig, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      nonce?: string
      exp?: number
    }
    if (!parsed.nonce || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false
    const nA = Buffer.from(parsed.nonce, 'utf8')
    const nB = Buffer.from(String(queryState).trim(), 'utf8')
    return nA.length === nB.length && crypto.timingSafeEqual(nA, nB)
  } catch {
    return false
  }
}

export function buildGoogleAuthUrl(state: string, redirectUri: string): string {
  const cfg = getGoogleWorkspaceConfig()
  if (!cfg.clientId || !cfg.clientSecret) {
    throw bad('Google Workspace OAuth Client ID and Secret are not configured')
  }
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    hd: cfg.domain,
    prompt: 'select_account',
    state,
    access_type: 'online',
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export async function exchangeGoogleCodeForProfile(code: string, redirectUri: string): Promise<GoogleOidcProfile> {
  const cfg = getGoogleWorkspaceConfig()
  if (!cfg.clientId || !cfg.clientSecret) {
    throw bad('Google Workspace OAuth is not configured')
  }
  const tokenRes = await outsideFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  })
  if (!tokenRes.ok) {
    throw bad('Google OAuth token exchange failed')
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string }
  if (!tokenJson.access_token) {
    throw bad('Google OAuth response did not include an access token')
  }
  const infoRes = await outsideFetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: `Bearer ${tokenJson.access_token}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!infoRes.ok) {
    throw bad('Unable to retrieve verified Google Workspace profile')
  }
  return (await infoRes.json()) as GoogleOidcProfile
}

export type GoogleSsoValidationResult =
  | { ok: true; user: SessionUser; email: string }
  | { ok: false; code: 'unverified_email' | 'domain_mismatch' | 'account_not_found'; message: string }

/**
 * Strictly enforces Google Workspace SSO security policy:
 *  1. `email_verified === true`
 *  2. Email domain (and optional OIDC `hd` claim) matches configured Workspace domain (`betterwaymortgages.ae`)
 *  3. Matches an existing active, non-deleted, non-portal staff account in `users`
 */
export function validateGoogleSsoProfile(
  profile: GoogleOidcProfile,
  expectedDomain = getGoogleWorkspaceDomain(),
): GoogleSsoValidationResult {
  if (profile.email_verified !== true) {
    return {
      ok: false,
      code: 'unverified_email',
      message: 'Google Workspace account email must be verified before signing in.',
    }
  }
  const cleanEmail = String(profile.email || '').trim().toLowerCase()
  const domainClean = String(expectedDomain || BW_CORPORATE_DOMAIN).trim().toLowerCase()
  const atIdx = cleanEmail.lastIndexOf('@')
  const emailDomain = atIdx > 0 ? cleanEmail.slice(atIdx + 1) : ''

  if (!cleanEmail || !EMAIL_RE.test(cleanEmail) || emailDomain !== domainClean) {
    return {
      ok: false,
      code: 'domain_mismatch',
      message: `Only verified @${domainClean} Google Workspace accounts may sign in.`,
    }
  }
  if (profile.hd && String(profile.hd).trim().toLowerCase() !== domainClean) {
    return {
      ok: false,
      code: 'domain_mismatch',
      message: `Google Workspace hosted domain (${profile.hd}) does not match @${domainClean}.`,
    }
  }

  const row = q.get<{ id: number }>(
    `SELECT id FROM users WHERE lower(email) = ? AND active = 1 AND deleted_at IS NULL AND party_id IS NULL LIMIT 1`,
    cleanEmail,
  )
  if (!row) {
    return {
      ok: false,
      code: 'account_not_found',
      message: `No active Betterway OS staff seat exists for ${cleanEmail}. Ask an Owner to provision your seat first.`,
    }
  }
  const user = loadUser(row.id)
  if (!user || user.party_id) {
    return {
      ok: false,
      code: 'account_not_found',
      message: `Staff account ${cleanEmail} is unavailable.`,
    }
  }
  return { ok: true, user, email: cleanEmail }
}

// ---------------------------------------------------------------------------
// Service Account Domain-Wide Delegation (RS256 JWT)
// ---------------------------------------------------------------------------
export async function mintGoogleServiceAccountAccessToken(
  sa: GoogleServiceAccountCredentials,
  subjectEmail: string,
  scopes: string[],
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' }), 'utf8').toString('base64url')
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      sub: subjectEmail,
      scope: scopes.join(' '),
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
    'utf8',
  ).toString('base64url')

  const signer = crypto.createSign('RSA-SHA256')
  signer.update(`${header}.${claim}`)
  signer.end()
  const signature = signer.sign(sa.private_key).toString('base64url')
  const assertion = `${header}.${claim}.${signature}`

  const res = await outsideFetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw bad(`Google Service Account token exchange failed (${res.status}): ${errText.slice(0, 180)}`)
  }
  const data = (await res.json()) as { access_token?: string }
  if (!data.access_token) throw bad('Google token endpoint returned no access_token')
  return data.access_token
}

export async function testGoogleWorkspaceConnection() {
  const cfg = getGoogleWorkspaceConfig()
  const checks: Array<{ name: string; ok: boolean; detail: string }> = []

  checks.push({
    name: 'Workspace Domain',
    ok: DOMAIN_RE.test(cfg.domain),
    detail: cfg.domain,
  })

  const clientIdLooksValid = cfg.clientId.endsWith('.apps.googleusercontent.com')
  checks.push({
    name: 'OAuth 2.0 Client ID',
    ok: Boolean(cfg.clientId),
    detail: cfg.clientId
      ? clientIdLooksValid
        ? 'Valid Google OAuth Client ID format'
        : 'Client ID set (verify it ends with .apps.googleusercontent.com)'
      : 'Not configured yet',
  })

  checks.push({
    name: 'OAuth 2.0 Client Secret',
    ok: Boolean(cfg.clientSecret),
    detail: cfg.clientSecret ? 'Encrypted at rest (AES-256-GCM)' : 'Not configured yet',
  })

  if (cfg.serviceAccountJson) {
    try {
      const sa = parseServiceAccountJson(cfg.serviceAccountJson)
      checks.push({
        name: 'Domain-Wide Delegation Service Account',
        ok: true,
        detail: `Valid RSA key for ${sa.client_email}`,
      })
    } catch (err: any) {
      checks.push({
        name: 'Domain-Wide Delegation Service Account',
        ok: false,
        detail: err?.message || 'Invalid Service Account JSON',
      })
    }
  } else {
    checks.push({
      name: 'Domain-Wide Delegation Service Account',
      ok: true,
      detail: 'Optional — upload Service Account JSON to enable Admin SDK Directory, Calendar & Gmail sync',
    })
  }

  let discoveryReachable = false
  let discoveryNote = 'Skipped'
  try {
    const res = await outsideFetch('https://accounts.google.com/.well-known/openid-configuration', {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    })
    discoveryReachable = res.ok
    discoveryNote = res.ok ? 'Google OIDC Discovery endpoint reachable (HTTP 200)' : `HTTP ${res.status}`
  } catch (err: any) {
    discoveryReachable = false
    discoveryNote = `Offline / egress restricted (${String(err?.message || 'network unreachable').slice(0, 80)})`
  }
  checks.push({
    name: 'Google OIDC Discovery Endpoint',
    ok: discoveryReachable,
    detail: discoveryNote,
  })

  const readyForSso = Boolean(cfg.clientId && cfg.clientSecret && DOMAIN_RE.test(cfg.domain))
  return {
    ok: checks.every(c => c.ok) || readyForSso,
    readyForSso,
    readyForDwd: Boolean(cfg.serviceAccountJson && cfg.adminEmail),
    callbackUrl: getGoogleWorkspaceCallbackUrl(),
    checks,
  }
}

export async function syncGoogleWorkspaceDirectory(actorUserId: number) {
  const cfg = getGoogleWorkspaceConfig()
  if (!cfg.serviceAccountJson) {
    return {
      ok: false,
      configured: false,
      setupRequired: true,
      message:
        'Upload a Google Cloud Service Account JSON with Domain-Wide Delegation enabled to pull @' +
        cfg.domain +
        ' users from the Admin SDK Directory API.',
      guidance: [
        '1. In Google Cloud Console, create a Service Account and generate a JSON key.',
        '2. Enable the Admin SDK API, Google Calendar API, and Gmail API.',
        '3. In Google Workspace Admin Console -> Security -> API Controls -> Domain-wide Delegation, authorize the Service Account Client ID with scopes: admin.directory.user.readonly, calendar.events, gmail.send.',
        `4. Set Workspace Admin Email to a Super Admin on @${cfg.domain} (e.g. ${cfg.adminEmail}) and paste/upload the JSON key above.`,
      ],
    }
  }

  const sa = parseServiceAccountJson(cfg.serviceAccountJson)
  const accessToken = await mintGoogleServiceAccountAccessToken(sa, cfg.adminEmail, [
    'https://www.googleapis.com/auth/admin.directory.user.readonly',
  ])

  const url = `https://admin.googleapis.com/admin/directory/v1/users?domain=${encodeURIComponent(cfg.domain)}&maxResults=100`
  const res = await outsideFetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw bad(`Google Admin SDK Directory API returned ${res.status}: ${text.slice(0, 180)}`)
  }
  const data = (await res.json()) as {
    users?: Array<{
      primaryEmail?: string
      name?: { fullName?: string }
      suspended?: boolean
      organizations?: Array<{ title?: string }>
      phones?: Array<{ value?: string }>
    }>
  }

  const gwsUsers = Array.isArray(data.users) ? data.users : []
  const advisorRole = q.get<{ id: number }>(`SELECT id FROM roles WHERE name = 'ADVISOR' AND deleted_at IS NULL`)
  const now = nowIso()
  const syncedMap: Record<string, string> = { ...cfg.syncedEmails }
  let created = 0
  let updated = 0

  for (const gu of gwsUsers) {
    const email = String(gu.primaryEmail || '').trim().toLowerCase()
    if (!email || !email.endsWith(`@${cfg.domain}`)) continue
    const fullName = String(gu.name?.fullName || email.split('@')[0] || 'Betterway Staff').trim()
    const title = String(gu.organizations?.[0]?.title || '').trim()
    const phone = String(gu.phones?.[0]?.value || '').trim()
    const isActive = gu.suspended ? 0 : 1

    const existing = q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, email)
    if (existing) {
      // Google only fills what is still empty: a name, title or number changed in the OS stays.
      q.run(
        `UPDATE users
         SET name = COALESCE(NULLIF(name, ''), ?),
             designation = COALESCE(NULLIF(designation, ''), ?),
             phone = COALESCE(NULLIF(phone, ''), ?),
             updated_at = ?
         WHERE id = ?`,
        fullName,
        title,
        phone,
        now,
        existing.id,
      )
      updated++
    } else {
      const randomInitialPw = crypto.randomBytes(18).toString('base64url') + 'aA1!'
      q.insert(
        `INSERT INTO users(name, email, role_id, designation, phone, password_hash, active, must_change_password, created_at, updated_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        fullName,
        email,
        advisorRole?.id ?? null,
        title || 'Mortgage Advisor',
        phone || '',
        hashPassword(randomInitialPw),
        isActive,
        now,
        now,
        actorUserId,
      )
      created++
    }
    syncedMap[email] = now
  }

  setSettings({
    gws_last_sync_at: now,
    gws_last_sync_count: gwsUsers.length,
    gws_synced_emails: syncedMap,
  })

  return {
    ok: true,
    configured: true,
    totalFetched: gwsUsers.length,
    created,
    updated,
    syncedAt: now,
  }
}

export async function syncGoogleWorkspaceCalendarEvent(opts: {
  organizerEmail?: string
  summary: string
  description?: string
  startIso: string
  endIso: string
  attendees?: string[]
}) {
  const cfg = getGoogleWorkspaceConfig()
  if (!cfg.serviceAccountJson) {
    return {
      ok: false,
      configured: false,
      setupRequired: true,
      message: 'Configure a Google Workspace Service Account JSON with calendar.events DWD scope to push events to Google Calendar.',
    }
  }
  const sa = parseServiceAccountJson(cfg.serviceAccountJson)
  const subject = (opts.organizerEmail || cfg.adminEmail || `warda@${cfg.domain}`).trim().toLowerCase()
  const token = await mintGoogleServiceAccountAccessToken(sa, subject, [
    'https://www.googleapis.com/auth/calendar.events',
  ])
  const res = await outsideFetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(subject)}/events`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      summary: opts.summary,
      description: opts.description || 'Scheduled via Betterway OS',
      start: { dateTime: opts.startIso, timeZone: 'Asia/Dubai' },
      end: { dateTime: opts.endIso, timeZone: 'Asia/Dubai' },
      attendees: (opts.attendees || []).filter(e => EMAIL_RE.test(e)).map(email => ({ email })),
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw bad(`Google Calendar API returned ${res.status}: ${errText.slice(0, 180)}`)
  }
  const ev = (await res.json()) as { id?: string; htmlLink?: string }
  return { ok: true, configured: true, eventId: ev.id || '', htmlLink: ev.htmlLink || '' }
}

export async function sendGoogleWorkspaceGmailTest(opts: { to: string; subject?: string; bodyText?: string }) {
  const cfg = getGoogleWorkspaceConfig()
  if (!cfg.serviceAccountJson) {
    return {
      ok: false,
      configured: false,
      setupRequired: true,
      message: 'Configure a Google Workspace Service Account JSON with gmail.send DWD scope to send emails via Gmail API.',
    }
  }
  const to = String(opts.to || cfg.adminEmail).trim().toLowerCase()
  if (!EMAIL_RE.test(to)) throw bad('Enter a valid recipient email address')
  const from = cfg.adminEmail || `warda@${cfg.domain}`
  const sa = parseServiceAccountJson(cfg.serviceAccountJson)
  const token = await mintGoogleServiceAccountAccessToken(sa, from, [
    'https://www.googleapis.com/auth/gmail.send',
  ])
  const subject = opts.subject || 'Betterway OS — Google Workspace Gmail Integration Test'
  const bodyText =
    opts.bodyText ||
    `This is an automated test message from Betterway OS confirming Google Workspace Gmail API connectivity for @${cfg.domain}.`

  const rawMime = [
    `From: Betterway OS <${from}>`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    bodyText,
  ].join('\r\n')

  const rawEncoded = Buffer.from(rawMime, 'utf8').toString('base64url')
  const res = await outsideFetch(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(from)}/messages/send`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ raw: rawEncoded }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw bad(`Gmail API returned ${res.status}: ${errText.slice(0, 180)}`)
  }
  const sent = (await res.json()) as { id?: string }
  return { ok: true, configured: true, messageId: sent.id || '', from, to }
}
