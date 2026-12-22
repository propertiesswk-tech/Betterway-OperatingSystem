import { BW_COMPANY_ADDRESS } from '../../shared/corporate-footer'
import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { alertStickyNote } from '../domain/task-alerts'
import { can, createRecord, getDef, requestDeleteOrExecute, updateRecord, type Ctx } from '../engine'
import { liveScope } from '../notify'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { bad, forbidden, fromCents, notFound, nowIso, safeJson, toCents, todayStr } from '../util'
import { body, idOf, logAudit, reqCtx } from './helpers'

/**
 * Office papers in the phone app: sticky notes, warnings, tax invoices and commissions.
 * They are the same records the OS shows (sticky_notes, employee_warnings, custom_invoices, agent_commissions);
 * this file only translates between the app's record shape and those tables. Payouts to outside agents have no
 * mortgage case, so they are kept as a list of their own (`office_mobile:commissions`) that both sides read here.
 */
type Rec = Record<string, any>
type User = NonNullable<Ctx['user']>

const COLLECTIONS = ['notes', 'commissions', 'invoices', 'warnings'] as const
type Collection = (typeof COLLECTIONS)[number]
const TEAM_NOTE_ROLES = ['OWNER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER', 'OFFICE_ADMIN']
const HR_ROLES = ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN']
const FINANCE_ROLES = ['OWNER', 'OFFICE_ADMIN']

const text = (v: unknown, max = 300): string => String(v ?? '').trim().slice(0, max)
const amount = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}
const day = (v: unknown, fallback: string | null = null): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : fallback)

function readList(key: string): Rec[] {
  const raw = safeJson(q.val<string>(`SELECT value FROM settings WHERE key = ?`, key) ?? '[]', [])
  return Array.isArray(raw) ? (raw as Rec[]) : []
}

function writeList(key: string, rows: Rec[]): void {
  q.run(
    `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    JSON.stringify(rows),
    nowIso(),
  )
}

// ------------------------------------------------------------------------------------------------ sticky notes

/** `done_by` holds the people who dismissed the note, plus this mark once the note itself is done. */
const DONE = 'done'
export const NOTE_OPEN_SQL = `COALESCE(done_by, '[]') NOT LIKE '%"${DONE}"%'`
/** The OS names its note colours differently; each side shows its nearest one. */
const APP_COLOR: Record<string, string> = { gold: 'yellow', emerald: 'green', navy: 'blue', rose: 'pink', alabaster: 'violet' }

function noteToApp(r: Rec): Rec {
  const marks = (safeJson(r.done_by, []) as unknown[]).map(String)
  const forUser = Number(r.for_user_id) || null
  return {
    id: String(r.id),
    kind: ['note', 'alert', 'alarm'].includes(r.kind) ? r.kind : 'note',
    title: r.title || text(r.body, 80),
    body: r.title ? r.body || '' : '',
    color: APP_COLOR[r.color] ?? r.color ?? 'yellow',
    audience: Number(r.broadcast) ? 'all' : forUser ? String(forUser) : 'me',
    audienceName: Number(r.broadcast)
      ? 'Whole team'
      : forUser
        ? (q.val<string>(`SELECT name FROM users WHERE id = ?`, forUser) ?? 'Colleague')
        : 'Only me',
    alarmAt: r.remind_at || '',
    repeatDaily: r.repeat === 'daily',
    pinned: Boolean(Number(r.pinned)),
    done: marks.includes(DONE),
    dismissedBy: marks.filter((m) => m !== DONE),
    extra: {},
    createdBy: String(r.owner_id),
    createdByName: r.owner_name || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

function noteById(id: number): Rec {
  const row = q.get<Rec>(`SELECT * FROM sticky_notes WHERE id = ? AND deleted_at IS NULL`, id)
  if (!row) throw notFound('Note not found')
  return row
}

const mayEditNote = (row: Rec, user: User) => isOwnerBwUser(user) || Number(row.owner_id) === Number(user.id)

function noteColumns(r: Rec): unknown[] {
  const audience = String(r.audience ?? 'me')
  const marks = [...(Array.isArray(r.dismissedBy) ? r.dismissedBy.map(String) : []), ...(r.done ? [DONE] : [])]
  return [
    /^\d+$/.test(audience) ? Number(audience) : null,
    audience === 'all' ? 1 : 0,
    text(r.title, 120),
    text(r.body, 2000),
    text(r.color, 20) || 'yellow',
    ['note', 'alert', 'alarm'].includes(r.kind) ? r.kind : 'note',
    r.kind === 'alarm' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(r.alarmAt)) ? r.alarmAt : null,
    r.kind === 'alarm' && r.repeatDaily ? 'daily' : 'none',
    r.pinned ? 1 : 0,
    JSON.stringify(marks),
  ]
}

function insertNote(r: Rec, ownerId: number, ownerName: string, at: string): number {
  return q.insert(
    `INSERT INTO sticky_notes(for_user_id, broadcast, title, body, color, kind, remind_at, repeat, pinned, done_by, owner_id, owner_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ...noteColumns(r),
    ownerId,
    ownerName,
    at,
    nowIso(),
  )
}

function saveNote(r: Rec, user: User): Rec {
  if (!text(r.title) && !text(r.body)) throw bad('Note title or text is required')
  const id = existingId(r.id)
  if (id) {
    const cur = noteById(id)
    if (!mayEditNote(cur, user)) throw forbidden('You can only edit your own sticky note')
    // An edit never widens who sees it unless this person may post to the team.
    if (r.audience === 'all' && !Number(cur.broadcast) && !TEAM_NOTE_ROLES.includes(resolveBwRole(user) ?? '')) {
      throw forbidden('Only owners and managers can post a note to the whole team')
    }
    q.run(
      `UPDATE sticky_notes SET for_user_id = ?, broadcast = ?, title = ?, body = ?, color = ?, kind = ?, remind_at = ?, repeat = ?, pinned = ?, done_by = ?, updated_at = ? WHERE id = ?`,
      ...noteColumns({ ...noteToApp(cur), ...r }),
      nowIso(),
      id,
    )
    return noteToApp(noteById(id))
  }
  const row = noteById(insertNote({ ...r, done: false, dismissedBy: [] }, Number(user.id), user.name, nowIso()))
  alertStickyNote(row, user, '/home?open=office-notes')
  return noteToApp(row)
}

// --------------------------------------------------------------------------------------------------- warnings

const LEVEL_FROM_APP: Record<string, string> = { 'Verbal warning': 'Verbal warning (recorded)', Suspension: 'Suspension notice' }
const CATEGORY_FROM_APP: Record<string, string> = {
  'Compliance / CBUAE / PDPL': 'CBUAE / compliance breach',
  'Policy breach': 'Conduct & behaviour',
}
const pick = (field: string, value: string, fallback: string): string => {
  const f = getDef('employee_warnings').fields.find((x) => x.name === field)
  const options = (f?.options ?? []).map((o: any) => (typeof o === 'string' ? o : o.value))
  return options.includes(value) ? value : fallback
}

function warningToApp(r: Rec): Rec {
  const emp = r.employee_id ? q.get<Rec>(`SELECT user_id FROM employees WHERE id = ?`, r.employee_id) : undefined
  const status = String(r.status || '')
  return {
    id: String(r.id),
    refNo: r.warning_no || '',
    employeeId: emp?.user_id ? String(emp.user_id) : '',
    employeeName: r.employee_name || '',
    employeeDesignation: r.designation || '',
    department: r.department || '',
    level: r.level,
    category: r.category,
    incidentDate: r.incident_date || '',
    issuedDate: r.issue_date || '',
    subject: r.subject || r.category || '',
    details: r.description || '',
    previousWarnings: r.previous_warnings || '',
    actionRequired: r.expected_improvement || '',
    consequence: r.consequence || '',
    reviewDate: r.review_date || '',
    witness: r.witness || '',
    acknowledged: Boolean(r.acknowledged_at),
    acknowledgedAt: r.acknowledged_at || '',
    employeeResponse: r.employee_response || '',
    status: status.startsWith('Closed') ? 'Closed' : status === 'Withdrawn' ? 'Withdrawn' : 'Open',
    extra: {},
    issuedBy: String(r.created_by ?? ''),
    issuedByName: r.issued_by_name || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Only the person warned, matched by staff record; the name counts only when no staff record is linked. */
const isWarnedPerson = (r: Rec, user: User): boolean =>
  r.employee_id
    ? Number(q.val<number>(`SELECT user_id FROM employees WHERE id = ?`, r.employee_id)) === Number(user.id)
    : String(r.employee_name || '').trim().toLowerCase() === user.name.trim().toLowerCase()

export function warningsFor(user: User): Rec[] {
  const rows = q.all<Rec>(`SELECT * FROM employee_warnings WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 300`)
  return HR_ROLES.includes(resolveBwRole(user) ?? '') || isOwnerBwUser(user) ? rows : rows.filter((r) => isWarnedPerson(r, user))
}

function warningInput(r: Rec, current?: Rec): Rec {
  const userId = Number(r.employeeId) || 0
  const empId = userId ? q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, userId) : null
  const closed = r.status === 'Closed' ? 'Closed – improved' : r.status === 'Withdrawn' ? 'Withdrawn' : null
  const wasOpen = current && !String(current.status).startsWith('Closed') && current.status !== 'Withdrawn'
  const level = LEVEL_FROM_APP[r.level] ?? String(r.level || '')
  const category = CATEGORY_FROM_APP[r.category] ?? String(r.category || '')
  return {
    ...(empId ? { employee_id: empId } : {}),
    employee_name: text(r.employeeName, 160) || (userId ? q.val<string>(`SELECT name FROM users WHERE id = ?`, userId) : '') || 'Staff member',
    designation: text(r.employeeDesignation, 160),
    department: text(r.department, 160),
    level: pick('level', level, 'First written warning'),
    category: pick('category', category, 'Other'),
    incident_date: day(r.incidentDate),
    issue_date: day(r.issuedDate, todayStr()),
    subject: text(r.subject, 200),
    description: text(r.details, 6000) || text(r.subject, 200) || 'No details recorded',
    previous_warnings: text(r.previousWarnings, 2000),
    expected_improvement: text(r.actionRequired, 3000),
    consequence: text(r.consequence, 2000),
    review_date: day(r.reviewDate),
    witness: text(r.witness, 200),
    status: closed ?? (wasOpen ? current!.status : 'Issued'),
  }
}

function saveWarning(r: Rec, ctx: Ctx): Rec {
  const def = getDef('employee_warnings')
  const id = existingId(r.id)
  const current = id ? q.get<Rec>(`SELECT * FROM employee_warnings WHERE id = ? AND deleted_at IS NULL`, id) : undefined
  if (id && !current) throw notFound('Warning not found')
  const input = { ...warningInput(r, current), ...(current ? {} : { issued_by_name: ctx.user!.name }) }
  const rec = current ? updateRecord(def, id!, input, ctx) : createRecord(def, input, { ...ctx, system: true })
  return warningToApp(q.get<Rec>(`SELECT * FROM employee_warnings WHERE id = ?`, rec.id)!)
}

// --------------------------------------------------------------------------------------------------- invoices

const DOC_TYPE: Record<string, string> = { 'Commission Invoice': 'Bank DSA Tax Invoice' }
const EMPTY_BANK = { accountName: '', bankName: '', branch: '', accountNumber: '', iban: '', swift: '', ifsc: '', country: 'United Arab Emirates', currency: 'AED' }

function invoiceToApp(r: Rec): Rec {
  const data = safeJson(r.data, {}) as Rec
  const app = (data.app ?? {}) as Rec
  const client = { name: '', company: '', trn: '', address: '', contactPerson: '', phone: '', email: '', ...(app.client ?? {}) }
  const shown = client.company || client.name
  if (shown !== r.bill_to_company) Object.assign(client, { company: r.bill_to_company || '' })
  Object.assign(client, {
    trn: r.bill_to_trn || '',
    address: r.bill_to_address || '',
    contactPerson: r.bill_to_contact || '',
    phone: r.bill_to_phone || '',
    email: r.bill_to_email || '',
  })
  const lines = Array.isArray(app.lines)
    ? app.lines
    : (Array.isArray(data.lines) ? data.lines : []).map((l: Rec, i: number) => ({
        id: String(l.id || `ln-${i + 1}`),
        description: String(l.descriptionEn || l.description || ''),
        qty: Number(l.qty) || 0,
        rate: Number(l.unitPrice) || 0,
        vatPct: l.vatApplicable === false ? 0 : 5,
      }))
  return {
    id: String(r.id),
    kind: r.doc_type === 'Bank DSA Tax Invoice' ? 'Commission Invoice' : r.doc_type || 'Tax Invoice',
    number: r.invoice_no || '',
    issueDate: r.invoice_date || '',
    supplyDate: r.supply_date || '',
    dueDate: r.due_date || '',
    currency: r.currency || 'AED',
    status: ['Sent', 'Part paid'].includes(r.status) ? 'Issued' : r.status || 'Draft',
    seller: app.seller ?? {
      name: 'Betterway Mortgage Broker L.L.C',
      company: 'Betterway Mortgage Broker L.L.C',
      trn: data.companyTrn || '',
      address: BW_COMPANY_ADDRESS,
      contactPerson: '',
      phone: '',
      email: '',
    },
    client,
    payTo: app.payTo ?? { ...EMPTY_BANK, accountName: 'Betterway Mortgage Broker L.L.C', bankName: data.bankName || '', iban: data.iban || '', swift: data.swift || '' },
    clientBank: app.clientBank ?? EMPTY_BANK,
    lines,
    notes: data.notes || '',
    terms: app.terms || '',
    extra: app.extra ?? {},
    createdBy: String(r.created_by ?? ''),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

const cents2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100

function saveInvoice(r: Rec, ctx: Ctx, keepNumber = false): Rec {
  const def = getDef('custom_invoices')
  const id = existingId(r.id)
  const current = id ? q.get<Rec>(`SELECT * FROM custom_invoices WHERE id = ? AND deleted_at IS NULL`, id) : undefined
  if (id && !current) throw notFound('Invoice not found')
  const client = (r.client ?? {}) as Rec
  const company = text(client.company, 200) || text(client.name, 200)
  if (!company) throw bad('Add the client or party name')
  const lines = (Array.isArray(r.lines) ? r.lines : []).slice(0, 100).map((l: Rec, i: number) => ({
    id: text(l.id, 60) || `ln-${i + 1}`,
    description: text(l.description, 500),
    qty: amount(l.qty),
    rate: Number(l.rate) || 0,
    vatPct: amount(l.vatPct),
  }))
  // VAT per line, rounded to fils, totals summed from the rounded lines (same as the app shows).
  const subtotal = cents2(lines.reduce((s: number, l: Rec) => s + cents2(l.qty * l.rate), 0))
  const vat = cents2(lines.reduce((s: number, l: Rec) => s + cents2((cents2(l.qty * l.rate) * l.vatPct) / 100), 0))
  const total = cents2(subtotal + vat)
  const old = current ? (safeJson(current.data, {}) as Rec) : {}
  const oldArabic = new Map((Array.isArray(old.lines) ? old.lines : []).map((l: Rec) => [String(l.id), l.descriptionAr || '']))
  const status = ['Draft', 'Issued', 'Paid', 'Cancelled'].includes(r.status) ? r.status : 'Draft'
  const input: Rec = {
    doc_type: pickInvoice('doc_type', DOC_TYPE[r.kind] ?? String(r.kind || ''), 'Tax Invoice'),
    invoice_date: day(r.issueDate, todayStr()),
    supply_date: day(r.supplyDate, day(r.issueDate, todayStr())),
    due_date: day(r.dueDate, todayStr()),
    currency: pickInvoice('currency', String(r.currency || ''), 'AED'),
    ex_rate: current?.ex_rate ?? 1,
    bill_to_company: company,
    bill_to_contact: text(client.contactPerson, 200),
    bill_to_phone: text(client.phone, 40),
    bill_to_email: text(client.email, 200),
    bill_to_trn: text(client.trn, 40),
    bill_to_address: text(client.address, 500),
    // "Sent" and "Part paid" show as Issued in the app; saving there must not lose them.
    status: current && status === 'Issued' && ['Sent', 'Part paid'].includes(current.status) ? current.status : status,
    data: {
      ...old,
      lines: lines.map((l: Rec) => ({ id: l.id, descriptionEn: l.description, descriptionAr: oldArabic.get(l.id) || '', qty: l.qty, unitPrice: l.rate, vatApplicable: l.vatPct > 0 })),
      bankName: text(r.payTo?.bankName, 160),
      iban: text(r.payTo?.iban, 60),
      swift: text(r.payTo?.swift, 20),
      companyTrn: text(r.seller?.trn, 40),
      notes: text(r.notes, 3000),
      app: { seller: r.seller, client: r.client, payTo: r.payTo, clientBank: r.clientBank, lines, terms: text(r.terms, 3000), extra: r.extra ?? {} },
    },
  }
  const rec = current ? updateRecord(def, id!, input, ctx) : createRecord(def, input, ctx)
  q.run(
    `UPDATE custom_invoices SET subtotal = ?, vat_total = ?, total = ?, total_aed = ?, updated_at = ? WHERE id = ?`,
    toCents(subtotal),
    toCents(vat),
    toCents(total),
    toCents(cents2(total * (Number(input.ex_rate) || 1))),
    nowIso(),
    rec.id,
  )
  const number = text(r.number, 60)
  if (keepNumber && number && !q.val(`SELECT id FROM custom_invoices WHERE invoice_no = ?`, number)) {
    q.run(`UPDATE custom_invoices SET invoice_no = ? WHERE id = ?`, number, rec.id)
  }
  return invoiceToApp(q.get<Rec>(`SELECT * FROM custom_invoices WHERE id = ?`, rec.id)!)
}

function pickInvoice(field: string, value: string, fallback: string): string {
  const f = getDef('custom_invoices').fields.find((x) => x.name === field)
  const options = (f?.options ?? []).map((o: any) => (typeof o === 'string' ? o : o.value))
  return options.includes(value) ? value : fallback
}

// ------------------------------------------------------------------------------------------------ commissions

const PAYOUTS = 'office_mobile:commissions'
/** Commission records made from a mortgage case appear in the app with this id prefix and are changed in their own desk. */
const CASE_PREFIX = 'case-'

function caseCommissionToApp(r: Rec): Rec {
  const adviser = q.get<Rec>(`SELECT name, phone, email FROM users WHERE id = ?`, r.advisor_id) ?? {}
  const theCase = r.mortgage_case_id ? q.get<Rec>(`SELECT * FROM mortgage_cases WHERE id = ?`, r.mortgage_case_id) : undefined
  const share = fromCents(Number(r.advisor_share || 0))
  const payments = q
    .all<Rec>(`SELECT * FROM commission_payments WHERE commission_id = ? AND deleted_at IS NULL AND COALESCE(status, '') NOT IN ('Bounced', 'Reversed') ORDER BY id`, r.id)
    .map((p) => ({ id: String(p.id), date: p.payment_date || '', amount: fromCents(Number(p.amount || 0)), method: 'Bank transfer', reference: p.reference || '', note: p.notes || '' }))
  // Marked paid without a payment line: show the whole share as paid.
  if (r.status === 'Paid' && !payments.length) payments.push({ id: 'paid', date: r.paid_date || '', amount: share, method: 'Bank transfer', reference: r.commission_no || '', note: '' })
  return {
    id: `${CASE_PREFIX}${r.id}`,
    recordId: Number(r.id),
    source: 'case',
    agentName: r.advisor_name || adviser.name || 'Advisor',
    agentType: 'In-house advisor',
    agentUserId: String(r.advisor_id ?? ''),
    agentCompany: '',
    agentPhone: adviser.phone || '',
    agentEmail: adviser.email || '',
    agentBank: EMPTY_BANK,
    clientName: theCase?.client_name || theCase?.applicant_name || theCase?.borrower_name || '',
    caseRef: r.permanent_ref || theCase?.permanent_ref || r.commission_no || '',
    bank: r.bank_id ? (q.val<string>(`SELECT name FROM banks WHERE id = ?`, r.bank_id) ?? '') : '',
    loanAmount: fromCents(Number(r.loan_amount_aed || 0)),
    commissionPct: 0,
    commissionAmount: share,
    vatPct: 0,
    currency: 'AED',
    dealDate: r.transaction_date || '',
    status: r.status === 'Disputed' ? 'On hold' : r.status === 'Approved' ? 'Pending' : r.status || 'Pending',
    approved: r.status === 'Approved',
    payments,
    notes: r.notes || '',
    extra: {},
    createdBy: String(r.created_by ?? ''),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

function commissionsFor(user: User): Rec[] {
  const all = FINANCE_ROLES.includes(resolveBwRole(user) ?? '') || isOwnerBwUser(user)
  const fromCases = all
    ? q.all<Rec>(`SELECT * FROM agent_commissions WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 300`)
    : q.all<Rec>(`SELECT * FROM agent_commissions WHERE deleted_at IS NULL AND advisor_id = ? ORDER BY id DESC LIMIT 300`, user.id)
  const payouts = readList(PAYOUTS)
    .filter((r) => all || String(r.agentUserId || '') === String(user.id))
    .map((r) => ({ ...r, source: 'payout' }))
  return [...payouts, ...fromCases.map(caseCommissionToApp)].sort((a: Rec, b: Rec) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

function savePayout(r: Rec, ctx: Ctx): Rec {
  if (String(r.id || '').startsWith(CASE_PREFIX)) throw bad('This commission belongs to a mortgage case. Open its record to change it.')
  if (!text(r.agentName)) throw bad('Add the agent name')
  const now = nowIso()
  const list = readList(PAYOUTS)
  const idx = list.findIndex((x) => r.id && String(x.id) === String(r.id))
  const old = idx >= 0 ? list[idx]! : null
  const { source: _source, ...input } = r
  const rec: Rec = {
    ...old,
    ...input,
    id: old?.id ?? (text(r.id, 80) || `com-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`),
    payments: (Array.isArray(r.payments) ? r.payments : old?.payments ?? []).slice(0, 200),
    createdBy: old?.createdBy || String(ctx.user!.id),
    createdByName: old?.createdByName || ctx.user!.name,
    createdAt: old?.createdAt || now,
    updatedAt: now,
  }
  if (idx >= 0) list[idx] = rec
  else list.unshift(rec)
  writeList(PAYOUTS, list)
  logAudit(ctx, 'agent_payouts', 0, old ? 'update' : 'create', { id: rec.id, status: rec.status, payments: rec.payments.length }, rec.agentName)
  return { ...rec, source: 'payout' }
}

// ------------------------------------------------------------------------------------------------ old records

const importedScopes = new Set<string>()

/**
 * Notes, warnings and invoices saved by earlier app versions were kept apart from the OS records.
 * They move into the shared tables once; the old copies stay in settings untouched.
 */
export function importLegacyOfficePapers(): void {
  const scope = liveScope()
  if (importedScopes.has(scope)) return
  importedScopes.add(scope)
  const old = { notes: readList('office_mobile:notes'), warnings: readList('office_mobile:warnings'), invoices: readList('office_mobile:invoices') }
  if (!old.notes.length && !old.warnings.length && !old.invoices.length) return
  const token = JSON.stringify(crypto.randomUUID())
  q.run(`INSERT INTO settings(key, value, updated_at) VALUES ('office_legacy_imported', ?, ?) ON CONFLICT(key) DO NOTHING`, token, nowIso())
  // Another server instance, or an earlier start, already moved them.
  if (q.val<string>(`SELECT value FROM settings WHERE key = 'office_legacy_imported'`) !== token) return
  const ctx: Ctx = { user: null, system: true }
  const each = (name: string, rows: Rec[], move: (r: Rec) => void) => {
    for (const r of [...rows].reverse()) {
      try {
        move(r)
      } catch (err) {
        console.error(`[office] could not move an old ${name} record (${r.id}): ${(err as Error).message}`)
      }
    }
  }
  each('note', old.notes, (r) => {
    if (Number(r.createdBy)) insertNote(r, Number(r.createdBy), text(r.createdByName, 160), String(r.createdAt || nowIso()))
  })
  each('warning', old.warnings, (r) => {
    const rec = createRecord(getDef('employee_warnings'), { ...warningInput(r), issued_by_name: text(r.issuedByName || r.createdByName, 160) }, ctx)
    const ack = r.acknowledged ? r.acknowledgedAt || nowIso() : null
    q.run(
      `UPDATE employee_warnings SET created_by = ?, acknowledged_at = ?, employee_response = ?, status = CASE WHEN status = 'Issued' AND ? IS NOT NULL THEN 'Acknowledged by employee' ELSE status END WHERE id = ?`,
      Number(r.issuedBy || r.createdBy) || null,
      ack,
      text(r.employeeResponse, 1000),
      ack,
      rec.id,
    )
  })
  each('invoice', old.invoices, (r) => {
    const rec = saveInvoice({ ...r, id: '' }, ctx, true)
    q.run(`UPDATE custom_invoices SET created_by = ? WHERE id = ?`, Number(r.createdBy) || null, Number(rec.id))
  })
}

/** App ids for records not saved yet look like "note-abc"; saved ones are the OS record number. */
function existingId(v: unknown): number | null {
  return /^\d+$/.test(String(v ?? '')) ? Number(v) : null
}

// ---------------------------------------------------------------------------------------------------- routes

export const officeRecordRoutes: FastifyPluginAsync = async (app) => {
  const collection = (req: { params: unknown }): Collection => {
    const name = String((req.params as { collection: string }).collection || '') as Collection
    if (!COLLECTIONS.includes(name)) throw notFound('Unknown office collection')
    return name
  }
  const hasRole = (user: User, roles: string[]) => isOwnerBwUser(user) || roles.includes(resolveBwRole(user) ?? '')
  const mayWrite = (user: User, col: Collection) => {
    if (col === 'warnings' && !hasRole(user, HR_ROLES)) throw forbidden('Only HR, the office admin and owners can issue or change a warning')
    if ((col === 'invoices' || col === 'commissions') && !(hasRole(user, FINANCE_ROLES) && can(user, 'finance', 'create'))) {
      throw forbidden('Only the office admin and owners can change accounts records')
    }
  }

  app.get('/api/v1/office/:collection', async (req) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const col = collection(req)
    importLegacyOfficePapers()
    if (col === 'notes') {
      const rows = q.all<Rec>(
        `SELECT * FROM sticky_notes WHERE deleted_at IS NULL AND ${NOTE_OPEN_SQL} AND (owner_id = ? OR for_user_id = ? OR broadcast = 1) ORDER BY pinned DESC, id DESC LIMIT 200`,
        user.id,
        user.id,
      )
      return { ok: true, rows: rows.map(noteToApp) }
    }
    if (col === 'warnings') return { ok: true, rows: warningsFor(user).map(warningToApp) }
    if (col === 'commissions') return { ok: true, rows: commissionsFor(user) }
    if (!hasRole(user, FINANCE_ROLES)) throw forbidden('Tax invoices are for the office admin and owners')
    return {
      ok: true,
      rows: q.all<Rec>(`SELECT * FROM custom_invoices WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`).map(invoiceToApp),
    }
  })

  app.post('/api/v1/office/:collection', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const col = collection(req)
    mayWrite(user, col)
    importLegacyOfficePapers()
    const rec = { ...(body<{ record?: Rec }>(req).record ?? {}) }
    const ctx = reqCtx(req)
    const record =
      col === 'notes' ? saveNote(rec, user) : col === 'warnings' ? saveWarning(rec, ctx) : col === 'invoices' ? saveInvoice(rec, ctx) : savePayout(rec, ctx)
    reply.code(201)
    return { ok: true, record }
  })

  app.patch('/api/v1/office/:collection', async (req) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const col = collection(req)
    const b = body<{ id?: string; action?: string; response?: string }>(req)
    if (col === 'notes') {
      const id = idOf(b.id)
      const row = noteById(id)
      const mine = Number(row.for_user_id) === Number(user.id)
      if (!mayEditNote(row, user) && !mine && !Number(row.broadcast)) throw notFound('Note not found')
      const marks = new Set((safeJson(row.done_by, []) as unknown[]).map(String))
      if (b.action === 'done') {
        if (!mayEditNote(row, user) && !mine) throw forbidden('Only its writer can close a note for everyone')
        marks.add(DONE)
      } else if (b.action === 'dismiss') marks.add(String(user.id))
      else throw bad('Unknown action')
      q.run(`UPDATE sticky_notes SET done_by = ?, updated_at = ? WHERE id = ?`, JSON.stringify([...marks]), nowIso(), id)
      return { ok: true, record: noteToApp(noteById(id)) }
    }
    if (col === 'warnings' && b.action === 'acknowledge') {
      const id = idOf(b.id)
      const row = q.get<Rec>(`SELECT * FROM employee_warnings WHERE id = ? AND deleted_at IS NULL`, id)
      if (!row || (!isWarnedPerson(row, user) && !hasRole(user, HR_ROLES))) throw notFound('Warning not found')
      if (!isWarnedPerson(row, user)) throw forbidden('Only the employee can acknowledge their warning')
      updateRecord(
        getDef('employee_warnings'),
        id,
        {
          acknowledged_at: nowIso(),
          ...(b.response ? { employee_response: text(b.response, 1000) } : {}),
          ...(row.status === 'Issued' ? { status: 'Acknowledged by employee' } : {}),
        },
        { ...reqCtx(req), system: true },
      )
      return { ok: true, record: warningToApp(q.get<Rec>(`SELECT * FROM employee_warnings WHERE id = ?`, id)!) }
    }
    throw bad('Unknown action')
  })

  app.delete('/api/v1/office/:collection', async (req) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const col = collection(req)
    const rawId = String((req.query as { id?: string })?.id || '')
    if (col === 'notes') {
      const id = idOf(rawId)
      if (!mayEditNote(noteById(id), user)) throw forbidden('You can only delete your own sticky note')
      q.run(`UPDATE sticky_notes SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
      return { ok: true }
    }
    mayWrite(user, col)
    if (col === 'commissions') {
      const list = readList(PAYOUTS)
      const rec = list.find((r) => String(r.id) === rawId)
      if (!rec) throw rawId.startsWith(CASE_PREFIX) ? bad('This commission belongs to a mortgage case and cannot be deleted here') : notFound('Record not found')
      writeList(PAYOUTS, list.filter((r) => r !== rec))
      logAudit(reqCtx(req), 'agent_payouts', 0, 'delete', rec, text(rec.agentName))
      return { ok: true }
    }
    const def = getDef(col === 'warnings' ? 'employee_warnings' : 'custom_invoices')
    return requestDeleteOrExecute(def, idOf(rawId), reqCtx(req), 'Deleted from the phone app')
  })
}
