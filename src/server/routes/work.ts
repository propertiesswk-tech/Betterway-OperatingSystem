import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { createRecord, getDef, listRecords } from '../engine'
import { nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { body, need, parseListParams, reqCtx } from './helpers'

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
    need(req, 'projects', 'view')
    return { ok: true, ...listRecords(getDef('shift_handovers'), parseListParams((req.query ?? {}) as any), reqCtx(req)) }
  })

  app.post('/api/work/shift-handovers', async (req, reply) => {
    need(req, 'projects', 'create')
    const b = body<Record<string, any>>(req)
    const rec = createRecord(
      getDef('shift_handovers'),
      {
        shift_date: todayStr(),
        author_id: req.user!.id,
        ...b,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, handover: rec }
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
