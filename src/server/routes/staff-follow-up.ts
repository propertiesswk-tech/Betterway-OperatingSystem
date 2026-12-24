// Following up staff: the list of people, one person's pipeline, and questions with their answers (domain/staff-follow-up.ts).
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { callScope } from '../domain/call-scope'
import { askStaff, closeQuestion, followUpBoard, oneQuestion, personPipeline, questionLists, writeOnQuestion } from '../domain/staff-follow-up'
import { ASK_ABOUT } from '../../shared/staff-follow-up'
import { forbidden, todayStr } from '../util'
import { idOf, logAudit, reqCtx } from './helpers'
import { canSeeTeamDay, staffOnly, targetUser, visibleStaff } from './staff-day'

export const staffFollowUpRoutes: FastifyPluginAsync = async app => {
  const id = (params: unknown) => idOf((params as { id: string }).id)

  app.get('/api/v1/team/follow-up', async req => {
    const viewer = staffOnly(req)
    if (!canSeeTeamDay(viewer)) throw forbidden('Only people who lead or look after staff see this')
    return { ok: true, today: todayStr(), people: followUpBoard(visibleStaff(viewer).filter(p => Number(p.id) !== Number(viewer.id)), callScope(viewer)) }
  })

  app.get('/api/v1/team/person/:id/pipeline', async req => {
    const viewer = staffOnly(req)
    const person = targetUser(viewer, id(req.params))
    if (Number(person.id) !== Number(viewer.id)) logAudit(reqCtx(req), 'users', Number(person.id), 'view-pipeline', {}, person.name)
    return { ok: true, ...personPipeline(person, viewer) }
  })

  app.get('/api/v1/staff-questions', async req => ({ ok: true, ...questionLists(staffOnly(req)) }))
  app.get('/api/v1/staff-questions/:id', async req => ({ ok: true, question: oneQuestion(staffOnly(req), id(req.params)) }))

  app.post('/api/v1/staff-questions', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const viewer = staffOnly(req)
    const b = z
      .object({
        userId: z.coerce.number().int().positive(),
        about: z.enum(ASK_ABOUT).default('General'),
        subject: z.string().trim().max(200).default(''),
        question: z.string().trim().min(5, 'Write your question').max(2000),
        due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the day for the answer'),
      })
      .parse(req.body)
    const person = targetUser(viewer, b.userId)
    const question = askStaff(viewer, person, b)
    logAudit(reqCtx(req), 'users', Number(person.id), 'asked-for-update', { question: question.id, about: b.about, subject: b.subject }, person.name)
    reply.code(201)
    return { ok: true, question }
  })
  app.post('/api/v1/staff-questions/:id/messages', async req => ({ ok: true, question: writeOnQuestion(staffOnly(req), id(req.params), z.object({ body: z.string().trim().min(2, 'Write your answer').max(4000) }).parse(req.body).body) }))
  app.post('/api/v1/staff-questions/:id/close', async req => ({ ok: true, question: closeQuestion(staffOnly(req), id(req.params)) }))
}
