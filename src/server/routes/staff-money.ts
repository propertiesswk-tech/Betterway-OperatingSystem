// Expenses on the website and in the app: money a person spent for the company, and money one colleague owes another.
// The accounts screens read the same `expenses` records, so a claim approved here is approved there.
import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { loadUser, type SessionUser } from '../auth'
import { q } from '../db'
import { createRecord, getDef } from '../engine'
import { openStored, storage } from '../integrations/storage'
import { pingEntityChange } from '../lib/live-data'
import { notify } from '../notify'
import { bad, forbidden, fromCents, HttpError, notFound, nowIso, toCents, todayStr } from '../util'
import { idOf, logAudit, reqCtx } from './helpers'
import { BLOCKED_MIME_RE, BLOCKED_NAME_RE, insertAttachment, MAX_RECORD_FILE_BYTES } from './record-files'
import { roleOf, staffOnly, visibleStaff } from './staff-day'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { EXPENSE_CATEGORIES } from '../../shared/expenses'

type Row = Record<string, any>
const LINK = '/my-expenses'
const APPROVERS = new Set(['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER'])

const isOwner = (u: SessionUser) => u.isOwner || isOwnerBwUser(u)
const isApprover = (u: SessionUser) => APPROVERS.has(roleOf(u) ?? '')
const approverIds = (except: number): number[] =>
  q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL AND id <> ?`, except)
    .map(r => loadUser(Number(r.id)))
    .filter((u): u is SessionUser => !!u && isApprover(u))
    .map(u => Number(u.id))
const nameOf = (id: unknown) => String(q.val<string>(`SELECT name FROM users WHERE id = ?`, id) ?? '')
const claimant = (e: Row) => Number(q.val<number>(`SELECT user_id FROM employees WHERE id = ?`, e.employee_id) ?? 0) || Number(e.created_by)
const aed = (n: number) => `AED ${n.toLocaleString('en-US')}`
const receiptOf = (entity: string, id: number) =>
  q.get<Row>(`SELECT id, file_name, mime, stored_name FROM attachments WHERE link_entity = ? AND link_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, entity, id)

/** The receipt's name and type let the phone app open it in the right viewer. */
const canAddReceipt = (fromId: number, status: string, u: SessionUser) => fromId === Number(u.id) && ['Waiting', 'Rejected', 'Declined', 'Draft'].includes(status)
function receiptInfo(entity: string, id: number) {
  const f = receiptOf(entity, id)
  return { receipt: !!f, receiptFile: f ? { name: String(f.file_name || 'Receipt'), mime: String(f.mime || '') } : null }
}

/** People who approve expenses see everyone's; a team leader sees their team's; everyone sees their own. */
function companyRows(u: SessionUser): Row[] {
  const rows = q.all<Row>(`SELECT * FROM expenses WHERE deleted_at IS NULL AND COALESCE(notes,'') NOT LIKE '[Petty Cash]%' ORDER BY expense_date DESC, id DESC LIMIT 500`)
  if (isApprover(u)) return rows
  const seen = new Set(visibleStaff(u).map(p => Number(p.id)))
  return rows.filter(e => seen.has(claimant(e)))
}
function claimRows(u: SessionUser): Row[] {
  const rows = q.all<Row>(`SELECT * FROM staff_claims WHERE deleted_at IS NULL ORDER BY claim_date DESC, id DESC LIMIT 500`)
  return isOwner(u) ? rows : rows.filter(c => [c.from_user_id, c.to_user_id].some(x => Number(x) === Number(u.id)))
}

function companyDto(u: SessionUser, e: Row) {
  const who = claimant(e)
  const mine = who === Number(u.id)
  const approver = isApprover(u) && (!mine || isOwner(u))
  const status = e.status === 'Submitted' ? 'Waiting' : e.status === 'Approved' && e.claimed_on ? 'Payment asked' : String(e.status || 'Draft')
  return {
    kind: 'company' as const, id: Number(e.id), no: String(e.expense_no ?? ''), date: String(e.expense_date ?? '').slice(0, 10), from: nameOf(who), fromId: who, to: 'Company',
    category: String(e.category ?? ''), description: String(e.description ?? ''), amount: fromCents(e.amount),
    status, canAddReceipt: canAddReceipt(who, status, u),
    reply: String(e.notes ?? '').split('__BW_META__')[0]!.trim(), ...receiptInfo('expenses', Number(e.id)), paidOn: e.paid_on ?? null, mine,
    actions: [
      ...(['Submitted', 'Draft'].includes(e.status) && approver ? ['approve', 'reject'] : []),
      ...(e.status === 'Approved' && mine && !e.claimed_on ? ['claim'] : []),
      ...(e.status === 'Approved' && approver ? ['pay'] : []),
      ...(['Submitted', 'Rejected', 'Draft'].includes(e.status) && mine ? ['cancel'] : []),
    ],
  }
}
function claimDto(u: SessionUser, c: Row) {
  const from = Number(c.from_user_id) === Number(u.id)
  const to = Number(c.to_user_id) === Number(u.id)
  return {
    kind: 'staff' as const, id: Number(c.id), no: `SC-${c.id}`, date: String(c.claim_date), from: nameOf(c.from_user_id), fromId: Number(c.from_user_id), to: nameOf(c.to_user_id),
    category: String(c.category), description: String(c.description), amount: fromCents(c.amount), status: String(c.status), canAddReceipt: canAddReceipt(Number(c.from_user_id), String(c.status), u), reply: String(c.reply ?? ''), ...receiptInfo('staff_claims', Number(c.id)), paidOn: c.settled_at ?? null, mine: from || to,
    actions: [...(to && c.status === 'Waiting' ? ['accept', 'decline'] : []), ...(from && c.status === 'Accepted' ? ['received'] : []), ...(from && ['Waiting', 'Declined'].includes(c.status) ? ['cancel'] : [])],
  }
}

export const staffMoneyRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/expenses', async req => {
    const u = staffOnly(req)
    return {
      ok: true,
      company: companyRows(u).map(e => companyDto(u, e)),
      staff: claimRows(u).map(c => claimDto(u, c)),
      approver: isApprover(u),
      seesOthers: visibleStaff(u).length > 1,
      categories: EXPENSE_CATEGORIES,
      // Names only: anyone may ask any colleague for money they are owed.
      people: q.all<Row>(`SELECT id, name FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL AND id <> ? ORDER BY name`, u.id).map(p => ({ id: Number(p.id), name: String(p.name) })),
    }
  })

  app.post('/api/v1/expenses', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = staffOnly(req)
    const b = z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date'),
        category: z.enum(EXPENSE_CATEGORIES),
        description: z.string().trim().min(2, 'Write what the money was spent on').max(500),
        amount: z.coerce.number().positive('Enter the amount').max(10_000_000),
        claimFrom: z.coerce.number().int().positive().nullish(),
      })
      .parse(req.body)
    if (b.date > todayStr()) throw bad('The date cannot be in the future')
    reply.code(201)
    if (b.claimFrom) {
      if (b.claimFrom === Number(u.id)) throw bad('Choose a colleague, not yourself')
      if (!q.get(`SELECT id FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1 AND party_id IS NULL`, b.claimFrom)) throw bad('This person is not on the staff list')
      const now = nowIso()
      const id = q.insert(`INSERT INTO staff_claims(from_user_id, to_user_id, claim_date, category, description, amount, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`, u.id, b.claimFrom, b.date, b.category, b.description, toCents(b.amount), now, now)
      notify(b.claimFrom, `${u.name} asks you for ${aed(b.amount)}`, b.description, LINK, 'approval', `claim:${id}`)
      pingEntityChange('staff_claims', 'create')
      return { ok: true, kind: 'staff', id }
    }
    const emp = q.val<number>(`SELECT id FROM employees WHERE deleted_at IS NULL AND (user_id = ? OR (user_id IS NULL AND lower(email) = lower(?))) ORDER BY CASE WHEN user_id IS NULL THEN 1 ELSE 0 END, id`, u.id, u.email)
    if (!emp) throw bad('Your sign-in is not linked to a staff record yet. Ask HR to link it.')
    const e = createRecord(getDef('expenses'), { employee_id: emp, expense_date: b.date, category: b.category, description: b.description, amount: b.amount }, { ...reqCtx(req), system: true })
    q.run(`UPDATE expenses SET status = 'Submitted', updated_at = ? WHERE id = ?`, nowIso(), e.id)
    for (const id of approverIds(u.id)) notify(id, `Expense to approve: ${aed(b.amount)}`, `${u.name} · ${b.category}: ${b.description}`, LINK, 'approval', `expense:${e.id}:${id}`)
    return { ok: true, kind: 'company', id: Number(e.id) }
  })

  const load = (req: FastifyRequest) => {
    const u = staffOnly(req)
    const p = req.params as { kind: string; id: string }
    const id = idOf(p.id)
    const staff = p.kind === 'staff'
    if (!staff && p.kind !== 'company') throw notFound('Expense not found')
    const row = (staff ? claimRows(u) : companyRows(u)).find(r => Number(r.id) === id)
    if (!row) throw notFound('Expense not found')
    return { u, id, staff, row, view: staff ? claimDto(u, row) : companyDto(u, row), entity: staff ? 'staff_claims' : 'expenses' }
  }

  app.post('/api/v1/expenses/:kind/:id/receipt', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async req => {
    const { u, id, view, entity } = load(req)
    if (!view.canAddReceipt) throw forbidden('A receipt is added by the person who asked, while it is still waiting')
    if (!req.isMultipart()) throw bad('Choose a photo or PDF of the receipt')
    for await (const part of req.parts()) {
      if (part.type !== 'file') continue
      const name = String(part.filename || 'receipt').replace(/[^\w.\- ]/g, '_').slice(-120)
      const mime = String(part.mimetype || '').split(';')[0]!.toLowerCase()
      if (BLOCKED_NAME_RE.test(name) || BLOCKED_MIME_RE.test(mime) || !(mime.startsWith('image/') || mime === 'application/pdf')) {
        part.file.resume()
        throw bad('Choose a photo or PDF of the receipt')
      }
      const chunks: Buffer[] = []
      let size = 0
      for await (const c of part.file) {
        size += c.length
        if (size > MAX_RECORD_FILE_BYTES) { part.file.resume(); throw new HttpError(413, 'The file is larger than 25 MB') }
        chunks.push(c)
      }
      if (!size) throw bad('The file is empty')
      const kept = await storage.putObject(`record-files/${entity}/${id}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}`, Buffer.concat(chunks), mime)
      insertAttachment(u, { fileName: name, category: 'Receipt', linkEntity: entity, linkId: id, size, mime, stored: kept.key })
      pingEntityChange(entity, 'update')
      return { ok: true }
    }
    throw bad('Choose a photo or PDF of the receipt')
  })

  app.get('/api/v1/expenses/:kind/:id/receipt', async (req, reply) => {
    const { id, entity } = load(req)
    const f = receiptOf(entity, id)
    const stream = f ? await openStored(String(f.stored_name)) : null
    if (!f || !stream) throw notFound('This expense has no receipt')
    reply
      .header('content-type', String(f.mime || 'application/octet-stream'))
      .header('content-disposition', `inline; filename="${String(f.file_name).replace(/["\r\n\\]/g, '_')}"`)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox")
      .header('cache-control', 'private, no-store')
    return reply.send(stream)
  })

  app.post('/api/v1/expenses/:kind/:id/:action', async req => {
    const { u, id, staff, row, view } = load(req)
    const action = String((req.params as { action: string }).action)
    const { note } = z.object({ note: z.string().trim().max(500).default('') }).parse(req.body ?? {})
    if (!(view.actions as string[]).includes(action)) throw bad('This step is not possible now. Reload the page to see how it stands.')
    if ((action === 'reject' || action === 'decline') && note.length < 2) throw bad('Write a short reason')
    const now = nowIso()
    const what = `${view.no ? `${view.no} · ` : ''}${view.description}`
    if (staff) {
      const set = (sql: string, ...a: unknown[]) => q.run(`UPDATE staff_claims SET ${sql}, updated_at = ? WHERE id = ?`, ...a, now, id)
      if (action === 'cancel') set('deleted_at = ?', now)
      else if (action === 'received') {
        set(`status = 'Settled', settled_at = ?`, todayStr())
        notify(Number(row.to_user_id), `${u.name} received ${aed(view.amount)} from you`, view.description, LINK, 'info')
      } else {
        set('status = ?, reply = ?, decided_at = ?', action === 'accept' ? 'Accepted' : 'Declined', note, now)
        notify(Number(row.from_user_id), `${u.name} ${action === 'accept' ? 'accepted' : 'declined'} your request for ${aed(view.amount)}`, note || view.description, LINK, 'info')
      }
      pingEntityChange('staff_claims', 'update')
      return { ok: true }
    }
    const meta = String(row.notes ?? '').split('__BW_META__')[1]
    const notes = (plain: string) => `${plain}${meta ? `${plain ? '\n' : ''}__BW_META__${meta}` : ''}`
    if (action === 'claim') {
      q.run(`UPDATE expenses SET claimed_on = ?, updated_at = ? WHERE id = ?`, todayStr(), now, id)
      for (const to of approverIds(u.id)) notify(to, `${view.from} asks to be paid ${aed(view.amount)}`, what, LINK, 'approval', `expense-pay:${id}:${to}`)
    } else if (action === 'cancel') q.run(`UPDATE expenses SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, id)
    else {
      const status = action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : 'Paid'
      q.run(
        `UPDATE expenses SET status = ?, approver_id = ?, paid_on = CASE WHEN ? = 'Paid' THEN ? ELSE paid_on END, notes = ?, updated_at = ? WHERE id = ?`,
        status, u.id, status, todayStr(), note ? notes(note) : row.notes, now, id,
      )
      if (view.fromId !== Number(u.id)) notify(view.fromId, `Your expense of ${aed(view.amount)} is ${status.toLowerCase()}`, note || what, LINK, 'info', `expense-${status}:${id}`)
    }
    logAudit(reqCtx(req), 'expenses', id, `expense_${action}`, { note }, view.no)
    pingEntityChange('expenses', 'update')
    return { ok: true }
  })
}
