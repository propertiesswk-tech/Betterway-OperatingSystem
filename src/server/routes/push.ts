import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { registerNotificationPushHook } from '../notify'
import { hasLiveAck } from '../lib/pg-pubsub'
import { getSetting } from '../settings'
import { bad, nowIso } from '../util'
import { body } from './helpers'

export async function dispatchPushWithLiveDedup(
  userId: number,
  payload: { title: string; body: string; url: string; tag: string; liveKey: string; channel: string },
) {
  if (hasLiveAck(userId, payload.liveKey)) {
    return { skipped: true, reason: 'live_ack_deduplicated' }
  }
  const subs = q.all<{ id: number; channel: string; endpoint_or_token: string }>(
    `SELECT id, channel, endpoint_or_token FROM push_subscriptions WHERE user_id = ? AND active = 1`,
    userId,
  )
  return { skipped: false, targets: subs.length }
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
