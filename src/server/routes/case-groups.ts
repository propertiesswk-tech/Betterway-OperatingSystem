// Groups for one case: people, updates and follow-ups (domain/case-groups.ts).
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { caseChoices, changeFollowUp, changeGroup, giveFollowUp, listGroups, oneGroup, startGroup, writeUpdate } from '../domain/case-groups'
import { teamPeople } from '../domain/team-builder'
import { idOf, logAudit, reqCtx } from './helpers'
import { staffOnly } from './staff-day'

const person = z.coerce.number().int().positive()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the day')
const title = z.string().trim().min(2, 'Write a name for the group').max(120)

export const caseGroupRoutes: FastifyPluginAsync = async app => {
  const id = (params: unknown) => idOf((params as { id: string }).id)
  const limited = { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }

  app.get('/api/v1/case-groups', async req => ({ ok: true, groups: listGroups(staffOnly(req)) }))
  app.get('/api/v1/case-groups/cases', async req => {
    const { q = '', ref = '' } = z.object({ q: z.string().max(80).optional(), ref: z.string().max(60).optional() }).parse(req.query)
    return { ok: true, cases: caseChoices(staffOnly(req), q, ref) }
  })
  app.get('/api/v1/case-groups/people', async req => {
    staffOnly(req)
    return { ok: true, people: teamPeople([]).map(p => ({ id: p.id, name: p.name, designation: p.designation })) }
  })
  app.get('/api/v1/case-groups/:id', async req => ({ ok: true, group: oneGroup(staffOnly(req), id(req.params)) }))

  app.post('/api/v1/case-groups', limited, async (req, reply) => {
    const viewer = staffOnly(req)
    const b = z.object({ title, ref: z.string().trim().max(60).default(''), leaderId: person, memberIds: z.array(person).max(60), note: z.string().trim().max(4000).default('') }).parse(req.body)
    const group = startGroup(viewer, b)
    logAudit(reqCtx(req), 'case_groups', group.id, 'create', { case: b.ref, people: group.people.map(p => p.id) }, group.title)
    reply.code(201)
    return { ok: true, group }
  })
  app.patch('/api/v1/case-groups/:id', limited, async req => {
    const viewer = staffOnly(req)
    const ids = z.array(person).max(60).optional()
    const b = z.object({ title: title.optional(), leaderId: person.optional(), add: ids, remove: ids, open: z.boolean().optional() }).parse(req.body)
    const group = changeGroup(viewer, id(req.params), b)
    logAudit(reqCtx(req), 'case_groups', group.id, 'update', b, group.title)
    return { ok: true, group }
  })
  app.post('/api/v1/case-groups/:id/updates', limited, async req => ({ ok: true, group: writeUpdate(staffOnly(req), id(req.params), z.object({ body: z.string().trim().min(1, 'Write your update').max(4000) }).parse(req.body).body) }))
  app.post('/api/v1/case-groups/:id/follow-ups', limited, async (req, reply) => {
    const b = z.object({ title: z.string().trim().min(3, 'Write what has to be done').max(200), assigneeId: person, due: day }).parse(req.body)
    const group = giveFollowUp(staffOnly(req), id(req.params), b)
    reply.code(201)
    return { ok: true, group }
  })
  app.patch('/api/v1/case-groups/:id/follow-ups/:task', limited, async req => {
    const b = z.object({ done: z.boolean().optional(), due: day.optional() }).parse(req.body)
    return { ok: true, group: changeFollowUp(staffOnly(req), id(req.params), idOf((req.params as { task: string }).task), b) }
  })
}
