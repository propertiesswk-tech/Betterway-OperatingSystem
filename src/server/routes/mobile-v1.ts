import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { can, createRecord, filterCaseLoginsForActor, getDef, listRecords } from '../engine'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { evaluateDubaiArrival, getDutyScheduleForDate } from '../../shared/uae-company-standards'
import { loadSettings } from '../settings'
import { bad, forbidden, nowIso, todayStr } from '../util'
import { body, need, reqCtx } from './helpers'

export const mobileV1Routes: FastifyPluginAsync = async app => {
  app.get('/api/v1/bootstrap', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff mobile companion is for Betterway staff only')
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    const unreadNotifications = q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL`, user.id) ?? 0
    const openTasks = q.val<number>(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done'`, user.id) ?? 0
    return {
      ok: true,
      user,
      isOwner: isOwnerBwUser(user),
      eibor: snap.eibor,
      unreadNotifications,
      openTasks,
      serverTime: nowIso(),
    }
  })

  app.get('/api/v1/dashboard', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff mobile companion is for Betterway staff only')
    const today = todayStr()
    const casesRes = can(user, 'mortgage', 'view')
      ? listRecords(getDef('mortgage_cases'), { pageSize: 30 }, reqCtx(req))
      : { rows: [] }
    const rawLogins = q.all<any>(`SELECT * FROM case_logins WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 30`)
    const myLogins = filterCaseLoginsForActor(rawLogins, user)
    return {
      ok: true,
      today,
      cases: casesRes.rows,
      caseLoginsCount: myLogins.length,
    }
  })

  app.get('/api/v1/cases', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    need(req, 'mortgage', 'view')
    const role = resolveBwRole(user)
    const isLeadership = isOwnerBwUser(user) || role === 'OFFICE_ADMIN' || role === 'TEAM_MANAGER' || role === 'OPERATIONS_MANAGER'
    const res = listRecords(getDef('mortgage_cases'), { pageSize: 100 }, reqCtx(req))
    const cases = isLeadership
      ? res.rows
      : res.rows.filter(c => Number(c.advisor_id) === Number(user.id) || Number(c.created_by) === Number(user.id))
    return { ok: true, cases }
  })

  app.get('/api/v1/leads', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    need(req, 'crm', 'view')
    const role = resolveBwRole(user)
    const isLeadership = isOwnerBwUser(user) || role === 'OFFICE_ADMIN' || role === 'TEAM_MANAGER' || role === 'OPERATIONS_MANAGER'
    const res = listRecords(getDef('leads'), { pageSize: 100 }, reqCtx(req))
    const leads = isLeadership
      ? res.rows
      : res.rows.filter(l => Number(l.owner_id) === Number(user.id) || Number(l.created_by) === Number(user.id))
    return { ok: true, leads }
  })

  app.get('/api/v1/tasks', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const tasks = q.all(
      `SELECT * FROM tasks WHERE deleted_at IS NULL AND (assignee_id = ? OR created_by = ?) ORDER BY COALESCE(due_date,'9999-12-31') ASC LIMIT 100`,
      user.id,
      user.id,
    )
    return { ok: true, tasks }
  })

  app.post('/api/v1/attendance/checkin', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ checkin_mode?: string; lat?: number; lng?: number; notes?: string }>(req)
    const empRow = q.get<{ id: number }>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, user.id)
    if (!empRow) throw bad('Employee profile not linked to this account')
    const nowDate = new Date()
    const dutySettings = loadSettings()
    const schedule = getDutyScheduleForDate(nowDate, dutySettings)
    const arrival = evaluateDubaiArrival(nowDate, dutySettings)
    const rec = createRecord(
      getDef('attendance'),
      {
        employee_id: empRow.id,
        att_date: todayStr(),
        check_in: nowIso(),
        checkin_mode: b.checkin_mode || 'Office Reception QR',
        status: arrival.isLate ? 'Late' : 'Present',
        note: b.notes || `${schedule.shiftName} (${schedule.display})`,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, attendance: rec, schedule, lateMinutes: arrival.lateMinutes }
  })

  app.post('/api/v1/offline-sync', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ items?: Array<{ idempotencyKey: string; actionType: string; payload: Record<string, any>; queuedAt?: string }> }>(req)
    const items = Array.isArray(b.items) ? b.items.slice(0, 100) : []
    const results: Array<{ idempotencyKey: string; status: string }> = []
    for (const item of items) {
      const key = String(item.idempotencyKey || '').trim()
      if (!key) continue
      const existing = q.get<{ result_json: string }>(`SELECT result_json FROM offline_sync_queue_log WHERE idempotency_key = ?`, key)
      if (existing) {
        results.push({ idempotencyKey: key, status: 'deduplicated' })
        continue
      }
      const now = nowIso()
      q.run(
        `INSERT INTO offline_sync_queue_log(idempotency_key, user_id, device_id, action_type, payload_json, result_json, queued_at, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        key,
        user.id,
        req.sessionDeviceId || null,
        String(item.actionType || 'unknown').slice(0, 80),
        JSON.stringify(item.payload ?? {}),
        JSON.stringify({ ok: true }),
        item.queuedAt || now,
        now,
      )
      results.push({ idempotencyKey: key, status: 'synced' })
    }
    return { ok: true, results }
  })
}
