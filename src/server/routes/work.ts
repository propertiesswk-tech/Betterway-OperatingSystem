import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { q } from '../db'
import { createRecord, getDef, listRecords } from '../engine'
import { notify } from '../notify'
import { bad, forbidden, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, need, parseListParams, reqCtx } from './helpers'

/** Handovers are between colleagues; clients and partners have no part in them. */
function staffId(req: FastifyRequest): number {
  if (req.user!.party_id) throw forbidden('Staff only')
  return req.user!.id
}

export const workRoutes: FastifyPluginAsync = async app => {
  app.get('/api/work/projects', async req => {
    need(req, 'projects', 'view')
    return { ok: true, ...listRecords(getDef('projects'), parseListParams((req.query ?? {}) as any), reqCtx(req)) }
  })

  app.post('/api/work/projects', async (req, reply) => {
    need(req, 'projects', 'create')
    const rec = createRecord(getDef('projects'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, project: rec }
  })

  app.get('/api/work/items', async req => {
    need(req, 'projects', 'view')
    return { ok: true, ...listRecords(getDef('work_items'), parseListParams((req.query ?? {}) as any), reqCtx(req)) }
  })

  app.get('/api/work/shift-handovers', async req => {
    // Every member of staff sees the handovers they sent or received, and nobody else's.
    const me = staffId(req)
    const handovers = q.all(
      `SELECT h.id, h.note, h.status, h.sent_at, h.acknowledged_at, h.to_user_id, f.name AS from_name, t.name AS to_name
         FROM shift_handovers h LEFT JOIN users f ON f.id = h.from_user_id LEFT JOIN users t ON t.id = h.to_user_id
        WHERE h.deleted_at IS NULL AND (h.from_user_id = ? OR h.to_user_id = ?) ORDER BY h.id DESC LIMIT 50`,
      me,
      me,
    )
    return { ok: true, handovers }
  })

  app.post('/api/work/shift-handovers', async (req, reply) => {
    const me = staffId(req)
    const b = body<{ toUserId?: number; note?: string }>(req)
    const note = String(b.note ?? '').trim().slice(0, 2000)
    if (!note) throw bad('Write what your colleague needs to know')
    const to = q.get<{ id: number; name: string }>(
      `SELECT id, name FROM users WHERE id = ? AND active = 1 AND party_id IS NULL AND deleted_at IS NULL`,
      Number(b.toUserId) || 0,
    )
    if (!to || to.id === me) throw bad('Choose the colleague who takes over')
    const rec = createRecord(
      getDef('shift_handovers'),
      {
        title: `${req.user!.name} to ${to.name}, ${todayStr()}`,
        from_user_id: me,
        to_user_id: to.id,
        status: 'Awaiting acknowledgement',
        note,
        sent_at: nowIso(),
      },
      { ...reqCtx(req), system: true },
    )
    notify(to.id, `Handover from ${req.user!.name}`, 'Open it to see what needs doing.', '/my-work', 'info')
    reply.code(201)
    return { ok: true, handover: rec }
  })

  app.post('/api/work/shift-handovers/:id/acknowledge', async req => {
    const me = staffId(req)
    const id = idOf((req.params as { id: string }).id)
    const r = q.run(
      `UPDATE shift_handovers SET status = 'Acknowledged', acknowledged_at = ?, updated_at = ?
        WHERE id = ? AND to_user_id = ? AND status = 'Awaiting acknowledgement' AND deleted_at IS NULL`,
      nowIso(),
      nowIso(),
      id,
      me,
    )
    if (!r.changes) throw bad('This handover is not waiting for you')
    return { ok: true }
  })

  app.get('/api/automations', async req => {
    need(req, 'admin', 'view')
    const rules = q.all(`SELECT * FROM automation_rules WHERE deleted_at IS NULL ORDER BY id DESC`)
    const runs = q.all(`SELECT * FROM workflow_runs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
    return { ok: true, rules, runs }
  })

  app.post('/api/automations', async (req, reply) => {
    need(req, 'admin', 'create')
    const rec = createRecord(getDef('automation_rules'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, rule: rec }
  })

  app.patch('/api/automations/:id', async req => {
    need(req, 'admin', 'edit')
    const id = Number((req.params as { id: string }).id)
    const b = body<{ active?: boolean; name?: string }>(req)
    q.run(
      `UPDATE automation_rules SET active = COALESCE(?, active), name = COALESCE(?, name), updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
      b.active === undefined ? null : b.active ? 1 : 0,
      b.name ?? null,
      nowIso(),
      id,
    )
    return { ok: true }
  })

  app.get('/api/automations/runs', async req => {
    need(req, 'admin', 'view')
    const runs = q.all(`SELECT * FROM workflow_runs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
    return { ok: true, runs }
  })
}
