import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { liveScope } from '../notify'
import { pgPubSub, recordLiveAck } from '../lib/pg-pubsub'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '../../shared/corporate-footer'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { getUserEffectiveRbac } from '../lib/rbac-enforce'
import { bad, forbidden, nowIso, todayStr } from '../util'
import { body } from './helpers'
import { applyCallLifecycleAction } from './pbx'

export const insideAppRoutes: FastifyPluginAsync = async app => {
  app.get('/api/inside/bootstrap', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Betterway Inside is for staff only')
    const unreadNotifications = q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL`, user.id) ?? 0
    const openTasks = q.val<number>(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done'`, user.id) ?? 0
    const threads = q.all(
      `SELECT t.* FROM chat_threads t INNER JOIN chat_members m ON m.thread_id = t.id AND m.user_id = ? ORDER BY t.id DESC LIMIT 30`,
      user.id,
    )
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    return {
      ok: true,
      appName: 'Betterway Inside',
      companyName: BW_COMPANY_NAME,
      website: BW_COMPANY_PRIMARY_WEBSITE,
      user,
      isOwner: isOwnerBwUser(user),
      rbacPermissions: getUserEffectiveRbac(user),
      unreadNotifications,
      openTasks,
      threads,
      eibor: snap.eibor,
      serverTime: nowIso(),
    }
  })

  app.post('/api/inside/live-ack', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ eventId?: string; deviceToken?: string; ttlSec?: number }>(req)
    const eventId = String(b.eventId ?? '').trim()
    if (!eventId) throw bad('eventId is required')
    const recorded = recordLiveAck(user.id, eventId, String(b.deviceToken ?? ''), Number(b.ttlSec ?? 120))
    const callActionMatch = /^call:(decline|end):(\d+)$/.exec(eventId)
    if (callActionMatch) {
      const action = callActionMatch[1] as 'decline' | 'end'
      const targetCallId = callActionMatch[2]!
      try {
        applyCallLifecycleAction(user, targetCallId, action)
      } catch {
        /* best-effort lock-screen / notification shade call action sync */
      }
    }
    return { ok: true, recorded, eventId }
  })

  app.get('/api/inside/stream', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, userId: user.id, at: nowIso() })}\n\n`)
    const unsubNotify = pgPubSub.subscribe(`notify:${liveScope()}:${user.id}`, ev => {
      reply.raw.write(`event: notification\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    const unsubChat = pgPubSub.subscribe(`chat:${liveScope()}:${user.id}`, ev => {
      reply.raw.write(`event: chat\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 25_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsubNotify()
      unsubChat()
    })
  })

  app.get('/api/inside/vault', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const rows = isOwnerBwUser(user)
      ? q.all(`SELECT id, vault_ref, phone_last4, community_area, mortgage_purpose, loan_band, status, assigned_user_id FROM crm_vault_leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
      : q.all(`SELECT id, vault_ref, phone_last4, community_area, mortgage_purpose, loan_band, status, assigned_user_id FROM crm_vault_leads WHERE deleted_at IS NULL AND assigned_user_id = ? ORDER BY id DESC LIMIT 100`, user.id)
    return { ok: true, leads: rows }
  })

  app.get('/api/inside/calls', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const calls = q.all(
      `SELECT id, pbx_call_id, direction, event_state, destination, contact_name, created_at FROM pbx_calls WHERE user_id = ? ORDER BY id DESC LIMIT 50`,
      user.id,
    )
    return { ok: true, calls }
  })

  app.get('/api/inside/summary', async req => {
    const user = req.user!
    const today = todayStr()
    const myCases = q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL AND advisor_id = ?`, user.id) ?? 0
    const myLogins = q.val<number>(`SELECT COUNT(*) FROM case_logins WHERE deleted_at IS NULL AND created_by_user_id = ?`, user.id) ?? 0
    return { ok: true, today, myCases, myLogins }
  })
}
