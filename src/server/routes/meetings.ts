import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import type { SessionUser } from '../auth'
import { q } from '../db'
import { bad, forbidden, notFound, nowIso, safeJson } from '../util'
import { body, logAudit, reqCtx } from './helpers'

function mintRoomCode(): string {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase()
  return `BW-MTG-${raw}`
}

function sanitizeMeetingRow(row: Record<string, any>) {
  return {
    id: Number(row.id),
    roomCode: String(row.room_code || ''),
    title: String(row.title || 'Team Mortgage Review'),
    status: String(row.status || 'scheduled') as 'scheduled' | 'live' | 'ended',
    scheduledAt: row.scheduled_at ? String(row.scheduled_at) : null,
    permanentRef: row.permanent_ref ? String(row.permanent_ref) : null,
    participants: safeJson<string[]>(row.participants_json, []),
    externalProvider: row.external_provider ? String(row.external_provider) : null,
    externalUrl: row.external_url ? String(row.external_url) : null,
    notes: String(row.notes || ''),
    createdBy: Number(row.created_by || 0),
    createdByName: String(row.created_by_name || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

const MEETING_MANAGERS = new Set(['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'])

const managesMeetings = (user: SessionUser) => isOwnerBwUser(user) || MEETING_MANAGERS.has(String(resolveBwRole(user)))

/** A meeting belongs to the person who made it, the people named in it, and management. */
function canSeeMeeting(user: SessionUser, row: Record<string, any>): boolean {
  if (managesMeetings(user) || Number(row.created_by) === Number(user.id)) return true
  const me = [user.name, user.email].map(v => String(v || '').trim().toLowerCase()).filter(Boolean)
  return safeJson<string[]>(row.participants_json, []).some(p => {
    const name = String(p).trim().toLowerCase()
    return name === 'all' || name === 'all staff' || name === 'everyone' || me.includes(name)
  })
}

const roomCodeOf = (req: FastifyRequest) => String((req.params as { code?: string }).code ?? '').trim().toUpperCase()

/** The meeting for this room code. Holding the code (from the invite link) counts as an invitation to join. */
function meetingByCode(code: string): Record<string, any> {
  const row = code
    ? q.get<Record<string, any>>(`SELECT * FROM team_meetings WHERE upper(room_code) = ? AND deleted_at IS NULL`, code)
    : undefined
  if (!row) throw notFound('Meeting room not found')
  return row
}

/** True for a room code of a meeting that has not ended. Staff who hold the code may join its audio and video. */
export function isOpenMeetingRoom(roomCode: string): boolean {
  const code = roomCode.trim().toUpperCase()
  return Boolean(
    /^BW-MTG-[0-9A-F]{6,}$/.test(code) &&
      q.get(`SELECT id FROM team_meetings WHERE upper(room_code) = ? AND status <> 'ended' AND deleted_at IS NULL`, code),
  )
}

export const meetingsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/meetings', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Team Meetings are restricted to Betterway staff')
    const invited = String((req.query as { room?: string })?.room ?? '').trim().toUpperCase()
    const rows = q
      .all<Record<string, any>>(`SELECT * FROM team_meetings WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 400`)
      .filter(r => canSeeMeeting(user, r) || (invited && String(r.room_code).toUpperCase() === invited))
      .slice(0, 120)
    return {
      ok: true,
      meetings: rows.map(sanitizeMeetingRow),
    }
  })

  app.post('/api/v1/meetings', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Team Meetings are restricted to Betterway staff')
    const b = body<{
      title?: string
      status?: 'scheduled' | 'live' | 'ended'
      scheduledAt?: string
      permanentRef?: string
      participants?: string[] | string
      externalProvider?: string
      externalUrl?: string
      notes?: string
    }>(req)

    const title = String(b.title ?? '').trim() || 'Betterway Case Review Room'
    const status = b.status === 'live' ? 'live' : b.status === 'ended' ? 'ended' : 'scheduled'
    const permanentRef = String(b.permanentRef ?? '').trim().toUpperCase() || null
    const participantsArr = Array.isArray(b.participants)
      ? b.participants.map(p => String(p).trim()).filter(Boolean).slice(0, 30)
      : typeof b.participants === 'string'
        ? b.participants.split(/[,;]+/).map(p => p.trim()).filter(Boolean).slice(0, 30)
        : [user.name]

    const externalUrl = String(b.externalUrl ?? '').trim()
    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
      throw bad('External meeting link must start with https:// or http://')
    }

    let roomCode = mintRoomCode()
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = q.get<{ id: number }>(`SELECT id FROM team_meetings WHERE room_code = ?`, roomCode)
      if (!exists) break
      roomCode = mintRoomCode()
    }

    const now = nowIso()
    const id = q.insert(
      `INSERT INTO team_meetings(
         room_code, title, status, scheduled_at, permanent_ref, participants_json,
         external_provider, external_url, notes, created_by, created_by_name, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      roomCode,
      title.slice(0, 160),
      status,
      b.scheduledAt ? String(b.scheduledAt).slice(0, 40) : now,
      permanentRef ? permanentRef.slice(0, 40) : null,
      JSON.stringify(participantsArr),
      b.externalProvider ? String(b.externalProvider).slice(0, 40) : null,
      externalUrl ? externalUrl.slice(0, 500) : null,
      String(b.notes ?? '').slice(0, 2000),
      user.id,
      user.name,
      now,
      now,
    )

    const row = q.get<Record<string, any>>(`SELECT * FROM team_meetings WHERE id = ?`, id)!
    logAudit(reqCtx(req), 'team_meetings', id, 'create', { roomCode, permanentRef }, roomCode)
    reply.code(201)
    return {
      ok: true,
      meeting: sanitizeMeetingRow(row),
    }
  })

  app.patch('/api/v1/meetings/:code/status', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Team Meetings are restricted to Betterway staff')
    const code = roomCodeOf(req)
    const existing = meetingByCode(code)
    if (!managesMeetings(user) && Number(existing.created_by) !== Number(user.id)) {
      throw forbidden('Only the person who created this meeting, or a manager, can start or end it')
    }

    const b = body<{ status?: string }>(req)
    const status = b.status === 'live' ? 'live' : b.status === 'ended' ? 'ended' : b.status === 'scheduled' ? 'scheduled' : null
    if (!status) throw bad('status must be live, ended, or scheduled')

    const now = nowIso()
    q.run(`UPDATE team_meetings SET status = ?, updated_at = ? WHERE id = ?`, status, now, existing.id)
    logAudit(reqCtx(req), 'team_meetings', Number(existing.id), 'status', { status }, code)
    const fresh = q.get<Record<string, any>>(`SELECT * FROM team_meetings WHERE id = ?`, existing.id)!
    return {
      ok: true,
      meeting: sanitizeMeetingRow(fresh),
    }
  })

  app.post('/api/v1/meetings/:code/signal', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Team Meetings are restricted to Betterway staff')
    const code = roomCodeOf(req)
    meetingByCode(code)

    const b = body<{ signalType?: string; payload?: unknown }>(req)
    const signalType = String(b.signalType ?? '').trim().toLowerCase()
    if (!['offer', 'answer', 'ice', 'join', 'leave', 'screenshare'].includes(signalType)) {
      throw bad('signalType must be one of offer, answer, ice, join, leave, screenshare')
    }

    const payloadJson = JSON.stringify(b.payload ?? {}).slice(0, 64_000)
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO meeting_signals(room_code, sender_id, sender_name, signal_type, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      code,
      user.id,
      user.name,
      signalType,
      payloadJson,
      now,
    )

    reply.code(201)
    return {
      ok: true,
      signal: {
        id,
        roomCode: code,
        senderId: user.id,
        senderName: user.name,
        signalType,
        payload: b.payload ?? {},
        createdAt: now,
      },
    }
  })

  app.get('/api/v1/meetings/:code/signal', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Team Meetings are restricted to Betterway staff')
    const code = roomCodeOf(req)
    meetingByCode(code)

    const afterId = Math.max(0, Number((req.query as { afterId?: string })?.afterId || 0))
    const rows = q.all<Record<string, any>>(
      `SELECT * FROM meeting_signals WHERE room_code = ? AND id > ? ORDER BY id ASC LIMIT 120`,
      code,
      afterId,
    )
    return {
      ok: true,
      roomCode: code,
      signals: rows.map(r => ({
        id: Number(r.id),
        roomCode: String(r.room_code),
        senderId: Number(r.sender_id),
        senderName: String(r.sender_name || ''),
        signalType: String(r.signal_type),
        payload: safeJson(r.payload_json, {}),
        createdAt: String(r.created_at),
      })),
    }
  })
}
