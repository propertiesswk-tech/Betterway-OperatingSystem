// The enquiry inbox in the OS and the phone app, and the two places outside people write to it live: the chat on the
// website (relayed and signed by the website's server) and the Messages page of the Partner Hub.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { extractProxyClientIp } from '../app'
import type { SessionUser } from '../auth'
import { q } from '../db'
import { canAccessCaseLoginRow, createRecord, getDef, patchRecord } from '../engine'
import { sendClientPortalMessage, upsertWebsiteLead } from '../domain/case-logins'
import { answerEnquiry, ENQUIRY_DESK, enquiryHandlers, receiveEnquiry, repliesOnline, threadDto, threadMessages } from '../domain/enquiries'
import { giveEnquiry, leadGiven, peopleToGive } from '../domain/give-out'
import { pingEntityChange } from '../lib/live-data'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { extractRawBody, resolveIntakeClientIp, verifyWebsiteSignature } from '../lib/website-security'
import { notify } from '../notify'
import { bad, forbidden, notFound, nowIso, nowLocal } from '../util'
import { idOf, logAudit, reqCtx } from './helpers'
import { leadVisible, logDailyWork, staffOnly } from './staff-day'
import { ENQUIRY_ANSWER_WAYS, ENQUIRY_SOURCES, type EnquirySource } from '../../shared/enquiries'
import type { GivePerson } from '../../shared/give-out'

type Row = Record<string, any>
/** Chat ids are made by the website from random bytes; only a long one opens a conversation again. */
const CHAT_ID = /^[A-Za-z0-9_-]{20,80}$/

/** The people who answer enquiries see all of them; everyone else sees and answers the ones given to them. */
const seesAll = (user: SessionUser) => userHasRbacPermission(user, ENQUIRY_DESK)
function thread(req: FastifyRequest): Row {
  const user = staffOnly(req)
  const t = q.get<Row>(`SELECT * FROM enquiry_threads WHERE id = ?`, idOf((req.params as { id: string }).id))
  if (!t || (!seesAll(user) && Number(t.assigned_to) !== Number(user.id))) throw notFound('This conversation was not found, or it is with someone else now')
  return t
}
/** Who this person may hand an enquiry to: whoever answers enquiries, and everyone they give work to. */
function mayTake(user: SessionUser): GivePerson[] {
  const people = new Map(peopleToGive(user).map(p => [p.id, p]))
  if (seesAll(user)) for (const u of enquiryHandlers()) if (!people.has(Number(u.id))) people.set(Number(u.id), { id: Number(u.id), name: u.name, job: '', department: 'Answers enquiries' })
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name))
}
const changed = () => pingEntityChange('enquiry_threads', 'update')
const count = (sql: string, ...a: unknown[]) => Number(q.val<number>(sql, ...a) ?? 0)

export const enquiryDeskRoutes: FastifyPluginAsync = async app => {
  // ---------------------------------------------------------------- the inbox
  app.get('/api/v1/enquiry-desk', async req => {
    const user = staffOnly(req)
    const all = seesAll(user)
    const qs = (req.query ?? {}) as Row
    const show = ['waiting', 'mine', 'open', 'closed'].includes(String(qs.show)) ? String(qs.show) : 'open'
    const where: string[] = all ? [] : [`assigned_to = ?`]
    const args: unknown[] = all ? [] : [user.id]
    const within = all ? '1=1' : `assigned_to = ${Number(user.id)}`
    if (show === 'waiting') where.push(`waiting_since IS NOT NULL AND status <> 'Closed'`)
    if (show === 'open') where.push(`status <> 'Closed'`)
    if (show === 'mine') { where.push(`assigned_to = ? AND status <> 'Closed'`); args.push(user.id) }
    if (show === 'closed') where.push(`status = 'Closed'`)
    const source = String(qs.source ?? '')
    if (source in ENQUIRY_SOURCES) { where.push(`source = ?`); args.push(source) }
    const text = String(qs.q ?? '').trim().toLowerCase().slice(0, 80).replace(/[%_]/g, '')
    if (text) {
      where.push(`(lower(contact_name) LIKE ? OR contact_phone LIKE ? OR lower(contact_email) LIKE ? OR lower(subject) LIKE ? OR lower(last_message) LIKE ?)`)
      args.push(...Array(5).fill(`%${text}%`))
    }
    // The phone app asks for no page and gets the first 200.
    const page = Math.max(0, Math.floor(Number(qs.page)) || 0)
    const size = page ? 25 : 200
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const rows = q.all<Row>(
      `SELECT * FROM enquiry_threads ${filter} ORDER BY CASE WHEN waiting_since IS NULL THEN 1 ELSE 0 END, last_message_at DESC, id DESC LIMIT ${size} OFFSET ${Math.max(0, page - 1) * size}`,
      ...args,
    )
    return {
      ok: true,
      me: Number(user.id),
      /** False: only the enquiries given to this person. */
      all,
      threads: rows.map(threadDto),
      total: count(`SELECT COUNT(*) FROM enquiry_threads ${filter}`, ...args),
      size,
      counts: {
        waiting: count(`SELECT COUNT(*) FROM enquiry_threads WHERE ${within} AND waiting_since IS NOT NULL AND status <> 'Closed'`),
        open: count(`SELECT COUNT(*) FROM enquiry_threads WHERE ${within} AND status <> 'Closed'`),
        mine: count(`SELECT COUNT(*) FROM enquiry_threads WHERE assigned_to = ? AND status <> 'Closed'`, user.id),
        closed: count(`SELECT COUNT(*) FROM enquiry_threads WHERE ${within} AND status = 'Closed'`),
      },
      people: mayTake(user),
      sources: Object.entries(ENQUIRY_SOURCES).map(([value, s]) => ({ value, label: s.label })),
      ways: ENQUIRY_ANSWER_WAYS,
    }
  })

  app.get('/api/v1/enquiry-desk/:id', async req => {
    const user = staffOnly(req)
    const t = thread(req)
    const lead = t.lead_id ? q.get<Row>(`SELECT id, lead_no, permanent_ref, status, owner_id, created_by, next_follow_up FROM leads WHERE id = ? AND deleted_at IS NULL`, t.lead_id) : undefined
    const kase = t.case_login_id ? q.get<Row>(`SELECT * FROM case_logins WHERE id = ? AND deleted_at IS NULL`, t.case_login_id) : undefined
    const partner = t.partner_id ? q.get<Row>(`SELECT id, company_name, partner_code, status FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, t.partner_id) : undefined
    return {
      ok: true,
      thread: threadDto(t),
      messages: threadMessages(Number(t.id)),
      lead: lead ? { id: Number(lead.id), ref: String(lead.permanent_ref || lead.lead_no || ''), status: String(lead.status || 'New'), owner: String(q.val<string>(`SELECT name FROM users WHERE id = ?`, lead.owner_id) ?? ''), next: lead.next_follow_up ?? null, open: leadVisible(user, lead) } : null,
      case: kase ? { id: Number(kase.id), ref: String(kase.permanent_ref || kase.ref_id), open: canAccessCaseLoginRow(kase, user) } : null,
      partner: partner ? { id: Number(partner.id), name: String(partner.company_name), code: String(partner.partner_code), status: String(partner.status) } : null,
    }
  })

  app.post('/api/v1/enquiry-desk/:id/reply', async req => {
    const user = staffOnly(req)
    const t = thread(req)
    const b = z.object({ message: z.string().trim().max(4000).default(''), way: z.enum(ENQUIRY_ANSWER_WAYS).optional() }).parse(req.body)
    const online = repliesOnline(t) && !b.way
    if (online && !b.message) throw bad('Write your reply')
    if (!online && !b.way) throw bad('Choose how you answered: phone call, WhatsApp, e-mail or in person')
    if (online && t.case_login_id) sendClientPortalMessage(Number(t.case_login_id), user, b.message)
    answerEnquiry(Number(t.id), user, online ? b.message : `${b.way}${b.message ? `: ${b.message}` : ''}`, { source: online ? 'reply' : 'outside' })
    // Answering counts as a follow-up on the lead and in today's work, so nothing is typed twice.
    const lead = t.lead_id ? q.get<Row>(`SELECT * FROM leads WHERE id = ? AND deleted_at IS NULL`, t.lead_id) : undefined
    let actId = 0
    if (lead && !online) {
      const act = createRecord(
        getDef('activities'),
        {
          type: b.way === 'Phone call' ? 'Call' : b.way === 'Met in person' ? 'Meeting' : b.way, subject: `Answered: ${t.contact_name}`.slice(0, 200), contact_name: t.contact_name, phone: t.contact_phone || undefined,
          direction: 'Outbound', status: 'Done', outcome: 'Connected', start_at: nowLocal(), owner_id: user.id, link_entity: 'leads', link_id: Number(lead.id), notes: b.message,
        },
        { ...reqCtx(req), system: true },
      )
      actId = Number(act.id)
      if (String(lead.status || 'New') === 'New') q.run(`UPDATE leads SET status = 'Contacted', updated_at = ? WHERE id = ?`, nowIso(), lead.id)
      pingEntityChange('leads', 'update')
    }
    if (!online || t.last_from === 'in') {
      logDailyWork(user, { kind: 'ENQUIRY', title: `Answered enquiry · ${t.contact_name || 'Visitor'}`, contactName: t.contact_name, contactPhone: t.contact_phone, outcome: online ? 'Replied online' : b.way, notes: b.message.slice(0, 500) }, 'enquiry', actId ? `act:${actId}` : '')
    }
    return { ok: true, thread: threadDto(thread(req)), messages: threadMessages(Number(t.id)) }
  })

  app.post('/api/v1/enquiry-desk/:id/note', async req => {
    const user = staffOnly(req)
    const t = thread(req)
    const { message } = z.object({ message: z.string().trim().min(1).max(4000) }).parse(req.body)
    q.insert(`INSERT INTO enquiry_messages(thread_id, direction, author_id, author_name, body, created_at) VALUES (?, 'note', ?, ?, ?, ?)`, t.id, user.id, user.name, message, nowIso())
    changed()
    return { ok: true, messages: threadMessages(Number(t.id)) }
  })

  app.post('/api/v1/enquiry-desk/:id/assign', async req => {
    const user = staffOnly(req)
    const t = thread(req)
    const { userId } = z.object({ userId: z.coerce.number().int().positive() }).parse(req.body)
    const to = mayTake(user).find(p => p.id === userId)
    if (!to) throw forbidden('You can hand it to the people who answer enquiries, or to your own people. The Owners, HR and the office admin can give it to anyone.')
    giveEnquiry(t, to, user)
    if (Number(to.id) !== Number(user.id)) notify(Number(to.id), `${user.name} gave you an enquiry: ${t.contact_name || 'Visitor'}`, String(t.last_message).slice(0, 220), `/enquiries?open=${t.id}`, 'enquiry')
    changed()
    return { ok: true, thread: threadDto(thread(req)) }
  })

  app.post('/api/v1/enquiry-desk/:id/close', async req => {
    const user = staffOnly(req)
    const t = thread(req)
    const { reopen } = z.object({ reopen: z.boolean().default(false) }).parse(req.body ?? {})
    const now = nowIso()
    if (reopen) q.run(`UPDATE enquiry_threads SET status = ?, closed_at = NULL, closed_by = '', updated_at = ? WHERE id = ?`, t.assigned_to ? 'In progress' : 'New', now, t.id)
    else q.run(`UPDATE enquiry_threads SET status = 'Closed', waiting_since = NULL, reminders = 0, closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ?`, now, user.name, now, t.id)
    changed()
    return { ok: true, thread: threadDto(thread(req)) }
  })

  /** A chat visitor becomes a lead: same rules as the website form, so a known phone number is not added twice. */
  app.post('/api/v1/enquiry-desk/:id/lead', async req => {
    const user = staffOnly(req)
    const t = thread(req)
    if (t.lead_id) throw bad('This enquiry is already on the leads list')
    const b = z.object({ name: z.string().trim().min(2, 'Write the client’s name').max(120), phone: z.string().trim().min(7, 'Write the client’s phone number').max(40), email: z.string().trim().email().max(160).or(z.literal('')).default(''), userId: z.coerce.number().int().positive().optional() }).parse(req.body)
    const to = b.userId ?? Number(t.assigned_to ?? user.id)
    if (!mayTake(user).some(p => p.id === to) && to !== Number(t.assigned_to)) throw forbidden('You can give the lead to your own people. The Owners, HR and the office admin can give it to anyone.')
    const said = threadMessages(Number(t.id)).filter(m => m.direction === 'in').map(m => m.body).join('\n').slice(0, 2500)
    const res = upsertWebsiteLead({ contactName: b.name, contactPhone: b.phone, contactEmail: b.email || undefined, source: ENQUIRY_SOURCES[t.source as EnquirySource]?.label ?? 'Website', sourcePage: t.page || undefined, notes: said })
    q.run(`UPDATE enquiry_threads SET lead_id = ?, contact_name = ?, contact_phone = ?, contact_email = ?, updated_at = ? WHERE id = ?`, res.lead.id, b.name, b.phone, b.email || t.contact_email, nowIso(), t.id)
    // A client we already know stays with the person who has them.
    if (!res.duplicate && Number(res.lead.owner_id) !== to) {
      leadGiven(patchRecord(getDef('leads'), Number(res.lead.id), { owner_id: to }, { user, system: true }), null, user)
    }
    const owner = String(q.val<string>(`SELECT u.name FROM leads l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`, res.lead.id) ?? '')
    logAudit(reqCtx(req), 'leads', Number(res.lead.id), 'from-enquiry', { enquiryId: Number(t.id), by: user.name }, b.name)
    pingEntityChange('leads', 'create')
    changed()
    return { ok: true, leadId: Number(res.lead.id), ref: res.referenceCode, existing: res.duplicate, owner, thread: threadDto(thread(req)) }
  })

  // ---------------------------------------------------------------- website live chat (signed by the website's server)
  const chatSchema = z.object({
    sessionId: z.string().trim().regex(/^[A-Za-z0-9_-]{8,80}$/),
    message: z.string().trim().min(1).max(4000),
    contactName: z.string().trim().max(120).optional().nullable(),
    contactPhone: z.string().trim().max(40).optional().nullable(),
    contactEmail: z.string().trim().max(160).optional().nullable(),
    page: z.string().trim().max(200).optional().nullable(),
    locale: z.string().trim().max(12).optional().nullable(),
  })
  const signed = (req: FastifyRequest) => verifyWebsiteSignature(extractRawBody(req), req.headers['x-betterway-signature'], req.headers['x-betterway-timestamp'])

  app.post('/api/v1/live-chat/messages', async (req, reply) => {
    const sig = signed(req)
    if (!sig.ok) return reply.code(sig.status).send({ error: sig.error })
    const b = chatSchema.parse(req.body ?? {})
    const ip = resolveIntakeClientIp(req, extractProxyClientIp)
    for (const [key, max] of [[`chat:ip:${ip}`, 60], [`chat:session:${b.sessionId}`, 40]] as const) {
      const rl = await checkDbRateLimit(key, max, 10 * 60)
      if (!rl.allowed) return reply.code(429).send({ error: 'Too many messages. Please wait a few minutes.' })
    }
    const phone = b.contactPhone && b.contactPhone.replace(/\D/g, '').length >= 7 ? b.contactPhone : ''
    const key = `chat:${b.sessionId}`
    // A visitor who leaves a phone number is a lead from the first message.
    let leadId = Number(q.val<number>(`SELECT lead_id FROM enquiry_threads WHERE thread_key = ?`, key) ?? 0)
    let referenceCode: string | null = null
    if (phone && !leadId) {
      const res = upsertWebsiteLead({ contactName: b.contactName || 'Website visitor', contactPhone: phone, contactEmail: b.contactEmail || undefined, source: 'Website live chat', sourcePage: b.page || undefined, notes: b.message })
      leadId = Number(res.lead.id)
      referenceCode = res.referenceCode
    } else if (leadId) {
      referenceCode = String(q.val<string>(`SELECT lead_no FROM leads WHERE id = ?`, leadId) ?? '') || null
    }
    const { messageId } = receiveEnquiry({
      key, source: 'website_chat', subject: 'Website live chat', name: b.contactName || '', phone, email: b.contactEmail || '', page: b.page || '', locale: b.locale || '', leadId: leadId || null, message: b.message,
    })
    return reply.code(201).send({ ok: true, sessionId: b.sessionId, messageId, referenceCode })
  })

  /** New answers for one chat, asked for by the website every few seconds while the chat is open. */
  app.post('/api/v1/live-chat/poll', async (req, reply) => {
    const sig = signed(req)
    if (!sig.ok) return reply.code(sig.status).send({ error: sig.error })
    const b = z.object({ sessionId: z.string().trim().regex(CHAT_ID), after: z.coerce.number().int().min(0).default(0) }).parse(req.body ?? {})
    const rl = await checkDbRateLimit(`chat:poll:${b.sessionId}`, 240, 10 * 60)
    if (!rl.allowed) return reply.code(429).send({ error: 'Please wait a moment.' })
    const t = q.get<Row>(`SELECT id, assigned_name FROM enquiry_threads WHERE thread_key = ?`, `chat:${b.sessionId}`)
    reply.header('cache-control', 'no-store')
    if (!t) return { ok: true, messages: [] }
    return {
      ok: true,
      messages: threadMessages(Number(t.id), { after: b.after, notes: false }).map(m => ({ id: m.id, from: m.direction === 'in' ? 'visitor' : 'team', author: m.direction === 'in' ? '' : m.author.split(' ')[0], body: m.body, at: m.at })),
    }
  })
}
