// Assign Work: numbers to call, leads and enquiries given to the staff who call and take them forward.
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { giveOut, peopleToGive, workToGive } from '../domain/give-out'
import { logAudit, reqCtx } from './helpers'
import { staffOnly } from './staff-day'
import { WORK_WORDS, type WorkKind } from '../../shared/give-out'

const KIND = z.enum(Object.keys(WORK_WORDS) as [WorkKind, ...WorkKind[]])
const id = z.coerce.number().int().positive()

export const assignWorkRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/assign-work', async req => {
    const f = z
      .object({ kind: KIND.default('numbers'), show: z.enum(['none', 'fresh', 'all']).default('none'), person: z.coerce.number().int().min(0).default(0), q: z.string().max(80).default(''), page: z.coerce.number().int().min(1).max(100_000).default(1) })
      .parse(req.query ?? {})
    return { ok: true, ...workToGive(staffOnly(req), f) }
  })

  /** The names for a "Give to" choice on a lead, a number or an enquiry. */
  app.get('/api/v1/assign-work/people', async req => {
    const user = staffOnly(req)
    return { ok: true, me: Number(user.id), people: peopleToGive(user) }
  })

  app.post('/api/v1/assign-work', async req => {
    const user = staffOnly(req)
    const b = z.object({ kind: KIND, ids: z.array(id).min(1, 'Tick what you want to give').max(500), userIds: z.array(id).max(60).default([]), dncrChecked: z.boolean().optional() }).parse(req.body)
    const ctx = reqCtx(req)
    const res = giveOut(b, user, ctx)
    if (res.changed) logAudit(ctx, 'assign_work', 0, b.userIds.length ? 'assign' : 'take-back', { kind: b.kind, ids: b.ids, given: res.given }, `${res.changed} ${WORK_WORDS[b.kind].many}`)
    return { ok: true, ...res }
  })
}
