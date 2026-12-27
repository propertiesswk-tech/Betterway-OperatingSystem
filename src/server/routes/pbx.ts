import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { AccessToken } from 'livekit-server-sdk'
import { isDemoWorkspace, q } from '../db'
import type { SessionUser } from '../auth'
import { liveScope } from '../notify'
import { pgPubSub } from '../lib/pg-pubsub'
import { getSetting } from '../settings'
import { bad, forbidden, notFound, nowIso, safeJson } from '../util'
import { body } from './helpers'
import { isOpenMeetingRoom } from './meetings'
import { dispatchPushWithLiveDedup } from './push'

export type CallStatus = 'ringing' | 'accepted' | 'declined' | 'missed' | 'cancelled' | 'ended'

export interface CallInvitee {
  id: string
  name: string
}

export interface NormalizedCallRecord {
  id: string
  callId: string
  roomId: string
  roomName: string
  video: boolean
  kind: 'video' | 'voice'
  title: string
  callerId: string
  callerName: string
  calleeId: string
  calleeName: string
  status: CallStatus
  createdAt: string
  answeredAt?: string
  endedAt?: string
  group?: {
    title: string
    invitees: CallInvitee[]
    joined: string[]
    declined: string[]
  }
}

const STALE_RING_MS = 60_000
const TERMINAL_STATUSES = new Set<string>(['declined', 'missed', 'cancelled', 'ended'])

export function isTerminalCallStatus(status: string | null | undefined): boolean {
  return TERMINAL_STATUSES.has(String(status || ''))
}

function getLiveKitConfig(): { url: string; apiKey: string; apiSecret: string; configured: boolean } {
  // Rooms are named after the call's number, so a demo call could meet a real one. The demo rings, but no line opens.
  if (isDemoWorkspace()) return { url: '', apiKey: '', apiSecret: '', configured: false }
  const url = String(getSetting('livekit_url') || process.env.LIVEKIT_URL || '').trim()
  const apiKey = String(getSetting('livekit_api_key') || process.env.LIVEKIT_API_KEY || '').trim()
  const apiSecret = String(getSetting('livekit_api_secret') || process.env.LIVEKIT_API_SECRET || '').trim()
  return {
    url,
    apiKey,
    apiSecret,
    configured: Boolean(url && apiKey && apiSecret),
  }
}

export async function mintLiveKitJoinForUser(
  user: { id: number; name: string },
  roomName: string,
): Promise<{ url: string; token: string } | null> {
  const lk = getLiveKitConfig()
  if (!lk.configured) return null
  const at = new AccessToken(lk.apiKey, lk.apiSecret, {
    identity: `bw-user-${user.id}`,
    name: user.name || `Staff #${user.id}`,
    ttl: '2h',
  })
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true })
  return {
    url: lk.url,
    token: await at.toJwt(),
  }
}

function normalizeCallRow(row: Record<string, any>): NormalizedCallRecord {
  const id = String(row.id)
  const roomName = String(row.room || `bw-room-${id}`)
  const kind = String(row.kind || 'voice') === 'video' ? 'video' : 'voice'
  const video = kind === 'video'
  const isGroup = Boolean(Number(row.is_group ?? 0))
  const callerId = String(row.created_by ?? '')
  const callerName = String(row.caller_name || 'Betterway Staff')
  const calleeId = row.callee_id ? String(row.callee_id) : ''
  const calleeName = String(row.callee_name || row.title || 'Betterway Team')
  const title = String(row.title || (isGroup ? 'Betterway Group Call' : calleeName || callerName))
  const status = (String(row.status || 'ringing') as CallStatus) || 'ringing'
  const invitees = safeJson<CallInvitee[]>(row.invitees_json, [])
  const joined = safeJson<string[]>(row.joined_json, callerId ? [callerId] : [])
  const declined = safeJson<string[]>(row.declined_json, [])

  const out: NormalizedCallRecord = {
    id,
    callId: id,
    roomId: roomName,
    roomName,
    video,
    kind,
    title,
    callerId,
    callerName,
    calleeId,
    calleeName,
    status,
    createdAt: String(row.created_at || nowIso()),
    ...(row.answered_at ? { answeredAt: String(row.answered_at) } : {}),
    ...(row.ended_at ? { endedAt: String(row.ended_at) } : {}),
  }

  if (isGroup) {
    out.group = {
      title,
      invitees,
      joined,
      declined,
    }
  }
  return out
}

function participantIdsOf(call: NormalizedCallRecord): number[] {
  const ids = new Set<number>()
  const add = (raw: string | number | undefined | null) => {
    const n = Number(raw)
    if (Number.isInteger(n) && n > 0) ids.add(n)
  }
  add(call.callerId)
  add(call.calleeId)
  if (call.group) {
    for (const inv of call.group.invitees) add(inv.id)
    for (const j of call.group.joined) add(j)
    for (const d of call.group.declined) add(d)
  }
  return [...ids]
}

function broadcastCallState(call: NormalizedCallRecord, targetUserIds?: number[]) {
  const scope = liveScope()
  const recipients = targetUserIds ?? participantIdsOf(call)
  const payload = { type: 'call', call }
  for (const uid of recipients) {
    void pgPubSub.publish(`chat:${scope}:${uid}`, payload)
  }
}

function dispatchIncomingCallWakePush(call: NormalizedCallRecord, recipientUserIds: number[]) {
  const callerIdNum = Number(call.callerId)
  const kindLabel = `${call.group ? 'Group ' : ''}${call.video ? 'video' : 'voice'} call`
  for (const uid of recipientUserIds) {
    if (!uid || uid === callerIdNum) continue
    void dispatchPushWithLiveDedup(uid, {
      title: call.group ? call.title : call.callerName,
      body: `Incoming ${kindLabel} · Tap to answer in Betterway Inside`,
      url: `/call/${call.id}`,
      tag: `bw-call-${call.id}`,
      liveKey: `call:${call.id}`,
      channel: 'bw_calls_sos',
      extraData: {
        type: 'call',
        callId: call.id,
        roomName: call.roomName,
        title: call.group ? call.title : call.callerName,
        video: call.video ? '1' : '0',
        group: call.group ? '1' : '0',
      },
    })
  }
}

function expireStaleRingingRow(row: Record<string, any>): Record<string, any> {
  if (String(row.status || '') !== 'ringing') return row
  const createdMs = Date.parse(String(row.created_at || ''))
  if (Number.isFinite(createdMs) && Date.now() - createdMs > STALE_RING_MS) {
    const now = nowIso()
    q.run(
      `UPDATE video_calls SET status = 'missed', ended_at = COALESCE(ended_at, ?), updated_at = ? WHERE id = ? AND status = 'ringing'`,
      now,
      now,
      row.id,
    )
    const fresh = q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE id = ?`, row.id)
    if (fresh) return fresh
  }
  return row
}

function lookupUsersByIds(rawIds: Array<number | string>): Array<{ id: number; name: string }> {
  const cleanIds = Array.from(
    new Set(
      rawIds
        .map(v => Number(v))
        .filter(n => Number.isInteger(n) && n > 0),
    ),
  )
  if (!cleanIds.length) return []
  const out: Array<{ id: number; name: string }> = []
  for (const uid of cleanIds) {
    const u = q.get<{ id: number; name: string }>(
      `SELECT id, name FROM users WHERE id = ? AND active = 1 AND deleted_at IS NULL AND party_id IS NULL`,
      uid,
    )
    if (u) out.push({ id: Number(u.id), name: String(u.name || `Staff #${uid}`) })
  }
  return out
}

export function applyCallLifecycleAction(
  actor: SessionUser,
  rawCallId: string | number,
  action: 'accept' | 'decline' | 'end' | 'timeout' | 'invite',
  inviteUserIds?: Array<number | string>,
): NormalizedCallRecord | null {
  const numericId = Number(String(rawCallId || '').trim())
  if (!Number.isInteger(numericId) || numericId <= 0) return null
  const row = q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE id = ?`, numericId)
  if (!row) return null

  const current = normalizeCallRow(row)
  const meStr = String(actor.id)
  const participants = participantIdsOf(current)
  const isParticipant = actor.isOwner || participants.includes(Number(actor.id))
  if (!isParticipant) throw forbidden('You are not a participant in this call')

  const now = nowIso()
  let nextStatus: CallStatus = current.status
  let answeredAt: string | null = row.answered_at ? String(row.answered_at) : null
  let endedAt: string | null = row.ended_at ? String(row.ended_at) : null
  let isGroup = Boolean(Number(row.is_group ?? 0))
  const invitees = safeJson<CallInvitee[]>(row.invitees_json, [])
  const joined = new Set<string>(safeJson<string[]>(row.joined_json, current.callerId ? [current.callerId] : []))
  const declined = new Set<string>(safeJson<string[]>(row.declined_json, []))

  if (action === 'accept') {
    if (!isTerminalCallStatus(nextStatus)) {
      declined.delete(meStr)
      joined.add(meStr)
      nextStatus = 'accepted'
      if (!answeredAt) answeredAt = now
    }
  } else if (action === 'decline') {
    if (!isTerminalCallStatus(nextStatus)) {
      if (isGroup) {
        joined.delete(meStr)
        declined.add(meStr)
        const nonCallerInvitees = invitees.map(i => i.id).filter(id => id !== current.callerId)
        const anyRemaining = nonCallerInvitees.some(id => !declined.has(id))
        const anyOtherJoined = [...joined].some(id => id !== current.callerId)
        if (!anyRemaining && !anyOtherJoined) {
          nextStatus = 'declined'
          endedAt = endedAt || now
        }
      } else if (nextStatus === 'ringing') {
        nextStatus = 'declined'
        endedAt = endedAt || now
      }
    }
  } else if (action === 'timeout') {
    if (nextStatus === 'ringing') {
      nextStatus = 'missed'
      endedAt = endedAt || now
    }
  } else if (action === 'end') {
    if (!isTerminalCallStatus(nextStatus)) {
      if (isGroup && meStr !== current.callerId && joined.size > 2) {
        joined.delete(meStr)
      } else {
        nextStatus = nextStatus === 'ringing' && meStr === current.callerId ? 'cancelled' : 'ended'
        endedAt = endedAt || now
      }
    }
  } else if (action === 'invite') {
    const added = lookupUsersByIds((inviteUserIds ?? []).filter(uid => String(uid) !== meStr))
    if (added.length > 0) {
      if (!isGroup) {
        isGroup = true
        if (current.calleeId && !invitees.some(i => i.id === current.calleeId)) {
          invitees.push({ id: current.calleeId, name: current.calleeName || 'Betterway Staff' })
        }
      }
      const newlyRung: number[] = []
      for (const u of added) {
        const uidStr = String(u.id)
        declined.delete(uidStr)
        if (!invitees.some(i => i.id === uidStr)) {
          invitees.push({ id: uidStr, name: u.name })
        }
        if (!joined.has(uidStr)) newlyRung.push(u.id)
      }
      q.run(
        `UPDATE video_calls
         SET is_group = ?, invitees_json = ?, joined_json = ?, declined_json = ?, updated_at = ?
         WHERE id = ?`,
        isGroup ? 1 : 0,
        JSON.stringify(invitees),
        JSON.stringify([...joined]),
        JSON.stringify([...declined]),
        now,
        numericId,
      )
      const updatedInviteRow = q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE id = ?`, numericId)!
      const updatedInviteCall = normalizeCallRow(updatedInviteRow)
      broadcastCallState(updatedInviteCall)
      if (newlyRung.length > 0) dispatchIncomingCallWakePush(updatedInviteCall, newlyRung)
      return updatedInviteCall
    }
  }

  q.run(
    `UPDATE video_calls
     SET status = ?, is_group = ?, invitees_json = ?, joined_json = ?, declined_json = ?, answered_at = ?, ended_at = ?, updated_at = ?
     WHERE id = ?`,
    nextStatus,
    isGroup ? 1 : 0,
    JSON.stringify(invitees),
    JSON.stringify([...joined]),
    JSON.stringify([...declined]),
    answeredAt,
    endedAt,
    now,
    numericId,
  )
  const fresh = q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE id = ?`, numericId)!
  const updated = normalizeCallRow(fresh)
  broadcastCallState(updated)
  return updated
}

/** Records a call the person is about to place from their own phone. */
export function logOutboundCall(
  user: SessionUser,
  to: string,
  opts: { contactName?: string; partyId?: number; leadId?: number } = {},
): { id: number; callId: string } {
  const dest = to.trim()
  if (!dest) throw bad('Destination phone number is required')
  const callId = `BW-CALL-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  const now = nowIso()
  const id = q.insert(
    `INSERT INTO pbx_calls(pbx_call_id, direction, event_state, destination, internal_ext, user_id, contact_name, party_id, lead_id, started_at, created_at, updated_at)
     VALUES (?, 'out', 'dialer_handoff', ?, '', ?, ?, ?, ?, ?, ?, ?)`,
    callId,
    dest.slice(0, 40),
    user.id,
    String(opts.contactName ?? '').slice(0, 120) || null,
    opts.partyId ? Number(opts.partyId) : null,
    opts.leadId ? Number(opts.leadId) : null,
    now,
    now,
    now,
  )
  return { id, callId }
}

export const pbxRoutes: FastifyPluginAsync = async app => {
  // No calling service is connected on the server: calls and texts to clients go out from the person's own phone,
  // and this log records them. The apps ask here first and then open the phone's dialler.
  app.get('/api/pbx/webrtc-key', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const ext = q.get<any>(
      `SELECT id, extension_no, display_name, is_online FROM pbx_extensions WHERE user_id = ? AND active = 1`,
      user.id,
    )
    return { ok: true, configured: false, extension: ext ?? null, webrtcKey: null }
  })

  app.post('/api/pbx/call', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ to?: string; party_id?: number; lead_id?: number; contact_name?: string; contactName?: string }>(req)
    const logged = logOutboundCall(user, String(b.to ?? ''), {
      contactName: b.contact_name ?? b.contactName,
      partyId: b.party_id,
      leadId: b.lead_id,
    })
    reply.code(201)
    return { ok: true, id: logged.id, callId: logged.callId, status: 'dialer_handoff', pbxConfigured: false }
  })

  app.post('/api/pbx/sms', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ to?: string; message?: string }>(req)
    const to = String(b.to ?? '').trim()
    const message = String(b.message ?? '').trim()
    if (!to || !message) throw bad('Recipient number and message are required')
    const id = q.insert(
      `INSERT INTO pbx_sms(direction, phone, body, user_id, status, created_at) VALUES ('out', ?, ?, ?, 'Logged', ?)`,
      to.slice(0, 40),
      message.slice(0, 1000),
      user.id,
      nowIso(),
    )
    reply.code(201)
    return { ok: true, id, status: 'Logged', sent: false }
  })

  app.get('/api/pbx/cdrs', async req => {
    const user = req.user!
    const rows = user.isOwner
      ? q.all(`SELECT * FROM pbx_calls ORDER BY id DESC LIMIT 200`)
      : q.all(`SELECT * FROM pbx_calls WHERE user_id = ? ORDER BY id DESC LIMIT 100`, user.id)
    return { ok: true, calls: rows }
  })

  // ---------------------------------------------------------------------------
  // LiveKit Team Voice & Video Calling (1:1, Group & Chat Thread)
  // Powers Betterway Inside (Android + Web /inside) and Betterway OS Mobile
  // ---------------------------------------------------------------------------

  app.get('/api/v1/calls', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const queryId = String((req.query as { id?: string })?.id ?? '').trim()

    if (queryId) {
      const numericId = Number(queryId)
      const row =
        Number.isInteger(numericId) && numericId > 0
          ? q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE id = ?`, numericId)
          : q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE room = ? ORDER BY id DESC LIMIT 1`, queryId)
      if (!row) throw notFound('Call not found')
      const checked = expireStaleRingingRow(row)
      const call = normalizeCallRow(checked)
      const participants = participantIdsOf(call)
      if (!participants.includes(Number(user.id))) throw forbidden('You are not a participant in this call')
      const livekit = !isTerminalCallStatus(call.status) ? await mintLiveKitJoinForUser(user, call.roomName) : null
      return { ok: true, call, livekit }
    }

    // Active incoming call poll for req.user (used by mobile-inside & mobile-native on foreground resume)
    const recent = q.all<Record<string, any>>(
      `SELECT * FROM video_calls WHERE status IN ('ringing', 'accepted') ORDER BY id DESC LIMIT 25`,
    )
    const meStr = String(user.id)
    for (const rawRow of recent) {
      const checked = expireStaleRingingRow(rawRow)
      const call = normalizeCallRow(checked)
      if (isTerminalCallStatus(call.status)) continue
      if (call.callerId === meStr) continue
      if (!call.group) {
        if (call.status === 'ringing' && call.calleeId === meStr) {
          return { ok: true, call }
        }
      } else {
        const invited = call.group.invitees.some(i => i.id === meStr)
        const alreadyIn = call.group.joined.includes(meStr)
        const alreadyDeclined = call.group.declined.includes(meStr)
        if (invited && !alreadyIn && !alreadyDeclined) {
          return { ok: true, call }
        }
      }
    }
    return { ok: true, call: null }
  })

  app.post('/api/v1/calls', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{
      action?: 'start' | 'accept' | 'decline' | 'end' | 'timeout' | 'invite'
      callId?: string | number
      id?: string | number
      entity?: string
      record_id?: number
      title?: string
      callee_user_id?: number | string
      calleeId?: number | string
      user_ids?: Array<number | string>
      userIds?: Array<number | string>
      kind?: string
      video?: boolean
    }>(req)

    const action = b.action
    if (action && action !== 'start') {
      const targetCallId = b.callId ?? b.id
      if (!targetCallId) throw bad('callId is required')
      const updated = applyCallLifecycleAction(user, targetCallId, action, b.userIds ?? b.user_ids)
      if (!updated) throw notFound('Call not found')
      const livekit = !isTerminalCallStatus(updated.status) ? await mintLiveKitJoinForUser(user, updated.roomName) : null
      return {
        ok: true,
        id: Number(updated.id),
        roomName: updated.roomName,
        url: livekit?.url || getLiveKitConfig().url,
        call: updated,
        livekit,
      }
    }

    // Start a new 1:1, Group, Chat-Thread, or Ad-Hoc Room call
    const entity = String(b.entity || 'team_call').slice(0, 60)
    const recordId = Number(b.record_id || 0)
    const isVideo = Boolean(b.video === true || String(b.kind || '').toLowerCase() === 'video')
    const kind: 'video' | 'voice' = isVideo ? 'video' : 'voice'

    const rawTargets: Array<number | string> = []
    if (Array.isArray(b.user_ids)) rawTargets.push(...b.user_ids)
    if (Array.isArray(b.userIds)) rawTargets.push(...b.userIds)
    if (b.callee_user_id !== undefined && b.callee_user_id !== null && b.callee_user_id !== '') {
      rawTargets.push(b.callee_user_id)
    }
    if (b.calleeId !== undefined && b.calleeId !== null && b.calleeId !== '') {
      rawTargets.push(b.calleeId)
    }
    if (entity === 'chat_thread' && recordId > 0 && rawTargets.length === 0) {
      const threadMembers = q.all<{ user_id: number }>(
        `SELECT user_id FROM chat_members WHERE thread_id = ? AND user_id <> ?`,
        recordId,
        user.id,
      )
      for (const m of threadMembers) rawTargets.push(m.user_id)
    }

    const targets = lookupUsersByIds(rawTargets.filter(uid => Number(uid) !== Number(user.id)))
    const isGroup = targets.length > 1 || entity === 'chat_thread'
    const singleCallee = !isGroup && targets.length === 1 ? targets[0]! : null
    const initialStatus: CallStatus = targets.length > 0 ? 'ringing' : 'accepted'

    let defaultTitle = 'Betterway Team Call'
    if (isGroup) {
      if (entity === 'chat_thread' && recordId > 0) {
        const threadTitle = q.val<string>(`SELECT title FROM chat_threads WHERE id = ?`, recordId)
        defaultTitle = threadTitle || 'Betterway Channel Call'
      } else if (targets.length > 0) {
        defaultTitle = `Group · ${targets.map(t => t.name.split(' ')[0]).slice(0, 3).join(', ')}`
      } else {
        defaultTitle = 'Betterway Group Call'
      }
    } else if (singleCallee) {
      defaultTitle = singleCallee.name
    }

    const title = String(b.title ?? '').trim().slice(0, 140) || defaultTitle
    const room = `bw-room-${crypto.randomBytes(6).toString('hex')}`
    const lk = getLiveKitConfig()
    const now = nowIso()

    const invitees: CallInvitee[] = targets.map(t => ({ id: String(t.id), name: t.name }))
    const joined: string[] = [String(user.id)]

    const id = q.insert(
      `INSERT INTO video_calls(
         entity, record_id, room, url, created_by, created_at,
         title, kind, status, caller_name, callee_id, callee_name,
         is_group, invitees_json, joined_json, declined_json, answered_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
      entity,
      recordId,
      room,
      lk.url,
      user.id,
      now,
      title,
      kind,
      initialStatus,
      user.name,
      singleCallee ? singleCallee.id : null,
      singleCallee ? singleCallee.name : title,
      isGroup ? 1 : 0,
      JSON.stringify(invitees),
      JSON.stringify(joined),
      initialStatus === 'accepted' ? now : null,
      now,
    )

    const row = q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE id = ?`, id)!
    const call = normalizeCallRow(row)
    const livekit = await mintLiveKitJoinForUser(user, room)

    if (targets.length > 0) {
      const targetIds = targets.map(t => t.id)
      broadcastCallState(call, [user.id, ...targetIds])
      dispatchIncomingCallWakePush(call, targetIds)
    }

    reply.code(201)
    return {
      ok: true,
      id,
      roomName: room,
      url: lk.url,
      call,
      livekit,
    }
  })

  app.post('/api/v1/calls/voip-token', async req => {
    const user = req.user!
    const b = body<{ roomName?: string; token?: string }>(req)
    if (user.party_id) throw forbidden('Staff only')
    // A token opens the microphone and camera of a room, so it is only given for the person's own lobby a meeting that is open, or a call they are in.
    const roomName = String(b.roomName || `bw-lobby-${user.id}`).trim()
    if (roomName !== `bw-lobby-${user.id}` && !isOpenMeetingRoom(roomName)) {
      const row = q.get<Record<string, any>>(`SELECT * FROM video_calls WHERE room = ? ORDER BY id DESC LIMIT 1`, roomName)
      const call = row ? normalizeCallRow(row) : null
      if (!call || isTerminalCallStatus(call.status) || !participantIdsOf(call).includes(Number(user.id))) {
        throw forbidden('You are not a participant in this call')
      }
    }
    const join = await mintLiveKitJoinForUser(user, roomName)
    if (!join) {
      return {
        ok: true,
        configured: false,
        roomName,
        identity: `bw-user-${user.id}`,
        token: null,
      }
    }
    return {
      ok: true,
      configured: true,
      roomName,
      identity: `bw-user-${user.id}`,
      url: join.url,
      token: join.token,
    }
  })

  app.delete('/api/v1/calls/voip-token', async () => {
    return { ok: true }
  })
}
