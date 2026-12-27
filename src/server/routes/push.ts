import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { sendNotification } from 'web-push'
import { isDemoWorkspace, q } from '../db'
import { registerNotificationPushHook } from '../notify'
import { hasLiveAck } from '../lib/pg-pubsub'
import { outsideFetch, safeFetch } from '../lib/net-guard'
import { decryptSecret, getSetting } from '../settings'
import { bad, nowIso, safeJson } from '../util'
import { body } from './helpers'

interface FcmServiceAccount {
  project_id: string
  client_email: string
  private_key: string
  token_uri?: string
}

let cachedFcmToken: { token: string; expiresAt: number; clientEmail: string } | null = null

async function getGcpMetadataFcmToken(): Promise<string> {
  if (cachedFcmToken && cachedFcmToken.clientEmail === '__gcp_metadata__' && cachedFcmToken.expiresAt > Date.now() + 60_000) {
    return cachedFcmToken.token
  }
  const res = await outsideFetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/firebase.messaging',
    {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(5000),
    },
  )
  if (!res.ok) throw new Error(`GCP Metadata FCM HTTP ${res.status}`)
  const data = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!data.access_token) throw new Error('GCP Metadata missing access_token')
  cachedFcmToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in ?? 3000) * 1000),
    clientEmail: '__gcp_metadata__',
  }
  return data.access_token
}

async function getFcmAccessToken(sa: FcmServiceAccount): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  if (cachedFcmToken && cachedFcmToken.clientEmail === sa.client_email && cachedFcmToken.expiresAt > Date.now() + 60_000) {
    return cachedFcmToken.token
  }
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token'
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  ).toString('base64url')
  const unsigned = `${header}.${claim}`
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url')
  const jwt = `${unsigned}.${sig}`

  const res = await safeFetch(tokenUri, {
    method: 'POST',
    label: 'FCM OAuth2 Token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }).toString(),
    timeoutMs: 10_000,
  })
  if (!res.ok) throw new Error(`FCM OAuth2 HTTP ${res.status}`)
  const data = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!data.access_token) throw new Error('FCM OAuth2 missing access_token')
  cachedFcmToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in ?? 3600) * 1000),
    clientEmail: sa.client_email,
  }
  return data.access_token
}

export async function dispatchPushWithLiveDedup(
  userId: number,
  payload: {
    title: string
    body: string
    url: string
    tag: string
    liveKey: string
    channel: string
    extraData?: Record<string, string>
  },
): Promise<{ skipped: boolean; reason?: string; configured: boolean; delivered: number; targets: number }> {
  // Notices of the demo account stay on its own screens; phones get nothing.
  if (isDemoWorkspace()) return { skipped: true, reason: 'demo', configured: false, delivered: 0, targets: 0 }
  if (hasLiveAck(userId, payload.liveKey)) {
    return { skipped: true, reason: 'live_ack_deduplicated', configured: true, delivered: 0, targets: 0 }
  }
  const subs = q.all<{
    id: number
    channel: string
    endpoint_or_token: string
    p256dh: string | null
    auth_secret: string | null
  }>(`SELECT id, channel, endpoint_or_token, p256dh, auth_secret FROM push_subscriptions WHERE user_id = ? AND active = 1`, userId)

  const vapidPublic = String(getSetting('vapid_public_key') || process.env.VAPID_PUBLIC_KEY || '').trim()
  const vapidPrivate = decryptSecret(String(getSetting('vapid_private_key') || process.env.VAPID_PRIVATE_KEY || '')).trim()
  const vapidSubject = String(getSetting('vapid_subject') || process.env.VAPID_SUBJECT || 'mailto:support@betterwaymortgages.ae').trim()
  const vapidReady = Boolean(vapidPublic && vapidPrivate)

  const rawFcm = decryptSecret(String(getSetting('fcm_service_account_json') || process.env.FCM_SERVICE_ACCOUNT_JSON || '')).trim()
  const fcmSa = rawFcm ? safeJson<FcmServiceAccount | null>(rawFcm, null) : null
  const fcmSaReady = Boolean(fcmSa?.project_id && fcmSa?.client_email && fcmSa?.private_key)
  const fcmAdcProject = String(getSetting('fcm_project_id') || process.env.FCM_PROJECT_ID || '').trim()
  const fcmProjectId = fcmSaReady ? fcmSa!.project_id : fcmAdcProject
  const fcmReady = Boolean(fcmSaReady || fcmAdcProject)

  if (!vapidReady && !fcmReady) {
    return { skipped: false, configured: false, delivered: 0, targets: subs.length }
  }

  let delivered = 0
  let fcmBearer: string | null = null
  if (fcmReady && subs.some(s => s.channel === 'fcm')) {
    try {
      fcmBearer = fcmSaReady ? await getFcmAccessToken(fcmSa!) : await getGcpMetadataFcmToken()
    } catch {
      fcmBearer = null
    }
  }

  const now = nowIso()
  for (const sub of subs) {
    if (sub.channel === 'web_push' && vapidReady && sub.p256dh && sub.auth_secret) {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint_or_token,
            keys: { p256dh: sub.p256dh, auth: sub.auth_secret },
          },
          JSON.stringify({
            title: payload.title,
            body: payload.body,
            url: payload.url,
            tag: payload.tag,
          }),
          {
            vapidDetails: { subject: vapidSubject, publicKey: vapidPublic, privateKey: vapidPrivate },
          },
        )
        delivered += 1
        q.run(`UPDATE push_subscriptions SET last_used_at = ? WHERE id = ?`, now, sub.id)
      } catch (err: any) {
        const status = Number(err?.statusCode ?? 0)
        if (status === 404 || status === 410) {
          q.run(`UPDATE push_subscriptions SET active = 0 WHERE id = ?`, sub.id)
        }
      }
    } else if (sub.channel === 'fcm' && fcmReady && fcmBearer && fcmProjectId) {
      try {
        const fcmRes = await safeFetch(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcmProjectId)}/messages:send`,
          {
            method: 'POST',
            label: 'FCM HTTP v1 Push',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${fcmBearer}`,
            },
            body: JSON.stringify({
              message: {
                token: sub.endpoint_or_token,
                notification: { title: payload.title, body: payload.body },
                data: {
                  url: payload.url,
                  tag: payload.tag,
                  channel: payload.channel,
                  ...(payload.extraData ?? {}),
                },
                ...(payload.channel === 'bw_calls_sos'
                  ? {
                      android: {
                        priority: 'HIGH',
                        notification: { channel_id: 'bw_calls_sos', sound: 'default' },
                      },
                    }
                  : {}),
              },
            }),
            timeoutMs: 8000,
          },
        )
        if (fcmRes.ok) {
          delivered += 1
          q.run(`UPDATE push_subscriptions SET last_used_at = ? WHERE id = ?`, now, sub.id)
        } else if (fcmRes.status === 404 || fcmRes.status === 410) {
          q.run(`UPDATE push_subscriptions SET active = 0 WHERE id = ?`, sub.id)
        }
      } catch {
        /* non-fatal transient push error */
      }
    }
  }

  return { skipped: false, configured: true, delivered, targets: subs.length }
}

registerNotificationPushHook((userId, payload) => {
  void dispatchPushWithLiveDedup(userId, payload)
})

export const pushRoutes: FastifyPluginAsync = async app => {
  app.get('/api/push/vapid-public-key', async () => ({
    ok: true,
    publicKey: String(getSetting('vapid_public_key') || process.env.VAPID_PUBLIC_KEY || ''),
  }))

  app.post('/api/push/subscribe', async (req, reply) => {
    const user = req.user!
    const b = body<{ channel?: string; endpoint?: string; token?: string; keys?: { p256dh?: string; auth?: string }; device_id?: string }>(req)
    const endpointOrToken = String(b.endpoint || b.token || '').trim()
    if (!endpointOrToken) throw bad('Push endpoint or FCM token is required')
    const now = nowIso()
    q.run(
      `INSERT INTO push_subscriptions(user_id, device_id, channel, endpoint_or_token, p256dh, auth_secret, user_agent, active, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(endpoint_or_token) DO UPDATE SET
         user_id = excluded.user_id,
         device_id = excluded.device_id,
         p256dh = COALESCE(excluded.p256dh, push_subscriptions.p256dh),
         auth_secret = COALESCE(excluded.auth_secret, push_subscriptions.auth_secret),
         active = 1,
         last_used_at = excluded.last_used_at`,
      user.id,
      b.device_id || null,
      b.channel === 'fcm' ? 'fcm' : 'web_push',
      endpointOrToken,
      b.keys?.p256dh || null,
      b.keys?.auth || null,
      String(req.headers['user-agent'] ?? '').slice(0, 200),
      now,
      now,
    )
    reply.code(201)
    return { ok: true }
  })

  app.delete('/api/push/subscribe', async req => {
    const b = body<{ endpoint?: string; token?: string }>(req)
    const endpointOrToken = String(b.endpoint || b.token || '').trim()
    if (endpointOrToken) {
      q.run(`UPDATE push_subscriptions SET active = 0 WHERE user_id = ? AND endpoint_or_token = ?`, req.user!.id, endpointOrToken)
    }
    return { ok: true }
  })
}
