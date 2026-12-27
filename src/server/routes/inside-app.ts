import type { FastifyPluginAsync } from 'fastify'
import { isDemoWorkspace, q } from '../db'
import { liveScope } from '../notify'
import { pgPubSub, recordLiveAck } from '../lib/pg-pubsub'
import { liveDataChannel } from '../lib/live-data'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '../../shared/corporate-footer'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { getUserEffectiveRbac, isExternalInsideCollaborator } from '../lib/rbac-enforce'
import { staffPhotosById } from '../lib/staff-identity'
import { bad, forbidden, nowIso, todayStr } from '../util'
import { body } from './helpers'
import { applyCallLifecycleAction } from './pbx'

function assertStaffOrExternalInside(user: any): { isExternal: boolean } {
  if (!user?.party_id) return { isExternal: false }
  if (isExternalInsideCollaborator(user)) return { isExternal: true }
  throw forbidden('Betterway Inside is for authorized Betterway staff and invited external partners only')
}

export const insideAppRoutes: FastifyPluginAsync = async app => {
  app.get('/api/inside/bootstrap', async req => {
    const user = req.user!
    const { isExternal } = assertStaffOrExternalInside(user)
    const unreadNotifications = q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL`, user.id) ?? 0
    const openTasks = isExternal
      ? 0
      : q.val<number>(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done'`, user.id) ?? 0
    const threads = q.all(
      `SELECT t.*, m.last_read_id, m.pinned, m.muted, m.archived
       FROM chat_threads t
       INNER JOIN chat_members m ON m.thread_id = t.id AND m.user_id = ?
       ORDER BY COALESCE(m.pinned, 0) DESC, t.id DESC LIMIT 60`,
      user.id,
    )
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    return {
      ok: true,
      appName: 'Betterway Inside',
      companyName: BW_COMPANY_NAME,
      website: BW_COMPANY_PRIMARY_WEBSITE,
      user: { ...user, designation: q.val<string>(`SELECT designation FROM users WHERE id = ?`, user.id) ?? '' },
      isOwner: !isExternal && isOwnerBwUser(user),
      isExternal,
      demo: isDemoWorkspace(),
      rbacPermissions: getUserEffectiveRbac(user),
      unreadNotifications,
      openTasks,
      threads,
      eibor: snap.eibor,
      // Next to every name in the app. Partners see the first letters.
      photos: isExternal ? {} : staffPhotosById(),
      serverTime: nowIso(),
    }
  })

  app.post('/api/inside/live-ack', async req => {
    const user = req.user!
    assertStaffOrExternalInside(user)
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
    assertStaffOrExternalInside(user)
    reply.hijack()
    // Keep the CORS headers set for allowed origins: writing to the raw response would otherwise drop them.
    const corsHeaders = Object.fromEntries(
      Object.entries(reply.getHeaders()).filter(([k, v]) => v !== undefined && (k.toLowerCase().startsWith('access-control-') || k.toLowerCase() === 'vary')),
    ) as Record<string, string | number | string[]>
    reply.raw.writeHead(200, {
      ...corsHeaders,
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
    // Staff only: external collaborators never learn when company records change.
    const unsubData =
      user.party_id || isExternalInsideCollaborator(user)
        ? () => {}
        : pgPubSub.subscribe(liveDataChannel(), ev => {
            reply.raw.write(`event: data\ndata: ${JSON.stringify(ev)}\n\n`)
          })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 55_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsubNotify()
      unsubChat()
      unsubData()
    })
  })

  app.get('/api/inside/vault', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const rows = isOwnerBwUser(user)
      ? q.all(`SELECT id, vault_ref, phone_last4, community_area, mortgage_purpose, loan_band, status, assigned_user_id, share_mode FROM crm_vault_leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
      : q.all(`SELECT id, vault_ref, phone_last4, community_area, mortgage_purpose, loan_band, status, assigned_user_id, share_mode FROM crm_vault_leads WHERE deleted_at IS NULL AND assigned_user_id = ? ORDER BY id DESC LIMIT 100`, user.id)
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
