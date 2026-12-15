import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { AccessToken } from 'livekit-server-sdk'
import { q } from '../db'
import { getSetting } from '../settings'
import { bad, forbidden, nowIso } from '../util'
import { body } from './helpers'

export const pbxRoutes: FastifyPluginAsync = async app => {
  app.get('/api/pbx/webrtc-key', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const ext = q.get<any>(`SELECT id, extension_no, sip_login, display_name, caller_id, is_online FROM pbx_extensions WHERE user_id = ? AND active = 1`, user.id)
    const keyConfigured = Boolean(getSetting('pbx_api_key'))
    return {
      ok: true,
      configured: keyConfigured && Boolean(ext),
      extension: ext ?? null,
      webrtcKey: ext ? crypto.randomBytes(16).toString('hex') : null,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    }
  })

  app.post('/api/pbx/call', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ to?: string; party_id?: number; lead_id?: number; contact_name?: string }>(req)
    const dest = String(b.to ?? '').trim()
    if (!dest) throw bad('Destination phone number is required')
    const callId = `BW-CALL-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO pbx_calls(pbx_call_id, direction, event_state, destination, user_id, contact_name, party_id, lead_id, created_at, updated_at)
       VALUES (?, 'out', 'initiated', ?, ?, ?, ?, ?, ?, ?)`,
      callId,
      dest.slice(0, 40),
      user.id,
      String(b.contact_name ?? '').slice(0, 120) || null,
      b.party_id ? Number(b.party_id) : null,
      b.lead_id ? Number(b.lead_id) : null,
      now,
      now,
    )
    reply.code(201)
    return { ok: true, id, callId, status: 'initiated' }
  })

  app.post('/api/pbx/sms', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ to?: string; message?: string }>(req)
    const to = String(b.to ?? '').trim()
    const message = String(b.message ?? '').trim()
    if (!to || !message) throw bad('Recipient number and message are required')
    const id = q.insert(
      `INSERT INTO pbx_sms(direction, phone, body, user_id, status, created_at) VALUES ('out', ?, ?, ?, 'Queued', ?)`,
      to.slice(0, 40),
      message.slice(0, 1000),
      user.id,
      nowIso(),
    )
    reply.code(201)
    return { ok: true, id, status: 'Queued' }
  })

  app.get('/api/pbx/cdrs', async req => {
    const user = req.user!
    const rows = user.isOwner
      ? q.all(`SELECT * FROM pbx_calls ORDER BY id DESC LIMIT 200`)
      : q.all(`SELECT * FROM pbx_calls WHERE user_id = ? ORDER BY id DESC LIMIT 100`, user.id)
    return { ok: true, calls: rows }
  })

  // LiveKit Video & VoIP Call Token Routes
  app.post('/api/v1/calls', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ title?: string; callee_user_id?: number; kind?: string }>(req)
    const room = `bw-room-${crypto.randomBytes(6).toString('hex')}`
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO video_calls(room_name, title, created_by, callee_user_id, kind, status, started_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
      room,
      String(b.title ?? 'Mortgage Desk Call').slice(0, 140),
      user.id,
      b.callee_user_id ? Number(b.callee_user_id) : null,
      b.kind === 'audio' ? 'audio' : 'video',
      now,
      now,
    )
    reply.code(201)
    return { ok: true, id, roomName: room, url: getSetting('livekit_url') || '' }
  })

  app.post('/api/v1/calls/voip-token', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ roomName?: string }>(req)
    const roomName = String(b.roomName || `bw-lobby-${user.id}`).trim()
    const apiKey = String(getSetting('livekit_api_key') || process.env.LIVEKIT_API_KEY || '')
    const apiSecret = String(getSetting('livekit_api_secret') || process.env.LIVEKIT_API_SECRET || '')
    if (!apiKey || !apiSecret) {
      return {
        ok: true,
        configured: false,
        roomName,
        identity: `bw-user-${user.id}`,
        token: null,
      }
    }
    const at = new AccessToken(apiKey, apiSecret, {
      identity: `bw-user-${user.id}`,
      name: user.name,
      ttl: '2h',
    })
    at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true })
    return {
      ok: true,
      configured: true,
      roomName,
      identity: `bw-user-${user.id}`,
      url: String(getSetting('livekit_url') || process.env.LIVEKIT_URL || ''),
      token: await at.toJwt(),
    }
  })
}
