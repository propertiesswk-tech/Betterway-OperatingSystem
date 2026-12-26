import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { createRecord, getDef, getRecord, SYSTEM_CTX, updateRecord, type Ctx } from '../engine'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { loadUser } from '../auth'
import { notify } from '../notify'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import {
  buildCommissionSlip,
  buildSalaryCertificate,
  commissionSlipTotals,
  HR_DOCUMENT_KINDS,
  isIsoDate,
  LEAVE_LINK_PREFIX,
  LEAVE_TYPES,
  leaveDays,
  leaveDaysInYear,
  longDate,
  monthlySalaryAed,
  type CommissionLine,
  type HrDocument,
} from '../../shared/hr-documents'
import { addDays, bad, conflict, forbidden, fromCents, notFound, nowIso, safeJson, todayStr } from '../util'
import { idOf, logAudit, reqCtx } from './helpers'
import { resolveOrEnsureEmployeeForUser } from '../domain/own-employee'

const LEAVE_PERM = 'governance.hr_360_dossiers'
const DOCS_PERM = 'governance.wps_payroll_eosb'
/** Leave that people can only report after it started. */
const BACKDATED_TYPES = new Set(['Sick', 'Compassionate'])
const MAX_LEAVE_DAYS = 120

interface EmployeeRow {
  id: number
  user_id: number | null
  emp_no: string | null
  name: string
  designation: string | null
  annual_leave_days: number | null
}

interface LeaveRow {
  id: number
  employee_id: number
  type: string
  from_date: string
  to_date: string
  days: number
  status: string
  reason: string | null
  decision_note: string | null
  decided_at: string | null
  created_at: string
  employee_name: string
  designation: string | null
  employee_user_id: number | null
  approver_name: string | null
}

const LEAVE_SQL = `SELECT l.id, l.employee_id, l.type, l.from_date, l.to_date, l.days, l.status, l.reason, l.decision_note, l.decided_at, l.created_at,
    e.name AS employee_name, e.designation, e.user_id AS employee_user_id, a.name AS approver_name
  FROM leave_requests l
  JOIN employees e ON e.id = l.employee_id
  LEFT JOIN users a ON a.id = l.approver_id
  WHERE l.deleted_at IS NULL`

const isoDate = z.string().refine(isIsoDate, 'Use a real date (YYYY-MM-DD)')
const text = (max: number) => z.string().trim().max(max).optional().default('')
const money = z.coerce.number().finite().min(0).max(1_000_000)

const leaveSchema = z.object({
  type: z.enum(LEAVE_TYPES),
  from: isoDate,
  to: isoDate,
  reason: text(1000),
  employeeId: z.coerce.number().int().positive().optional(),
})

const certificateSchema = z.object({
  kind: z.literal(HR_DOCUMENT_KINDS[0]),
  employeeId: z.coerce.number().int().positive(),
  designation: text(120),
  joinDate: z.union([isoDate, z.literal('')]).optional().default(''),
  nationality: text(80),
  passportNo: text(40),
  emiratesId: text(40),
  basicAed: money,
  housingAed: money.default(0),
  transportAed: money.default(0),
  otherAed: money.default(0),
  bankName: text(120),
  iban: text(40),
  addressedTo: text(160),
  purpose: text(200),
  /** Also keep these details on the staff file, so the next certificate starts filled in. */
  saveToFile: z.boolean().default(false),
})

const slipSchema = z.object({
  kind: z.literal(HR_DOCUMENT_KINDS[1]),
  employeeId: z.coerce.number().int().positive(),
  from: isoDate,
  to: isoDate,
  /** Keys returned by GET /api/hr-desk/commissions; the amounts always come from the records. */
  lineKeys: z.array(z.string().max(80)).max(200),
  adjustments: z
    .array(z.object({ label: z.string().trim().min(1).max(120), amountAed: z.coerce.number().finite().min(-1_000_000).max(1_000_000) }))
    .max(20)
    .default([]),
  note: text(500),
})

const documentSchema = z.discriminatedUnion('kind', [certificateSchema, slipSchema])

function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value ?? {})
  if (r.success) return r.data
  const first = r.error.issues[0]
  throw bad(first ? `${first.path.join('.') || 'Form'}: ${first.message}` : 'Check the form')
}

/** Records are written by the route after its own checks; the person still shows in the audit log. */
const systemCtx = (req: FastifyRequest): Ctx => ({ ...reqCtx(req), system: true })

const employeeById = (id: number): EmployeeRow => {
  const row = q.get<EmployeeRow>(
    `SELECT id, user_id, emp_no, name, designation, annual_leave_days FROM employees WHERE id = ? AND deleted_at IS NULL`,
    id,
  )
  if (!row) throw notFound('Staff file not found')
  return row
}

function leaveBalance(employee: EmployeeRow, year = Number(todayStr().slice(0, 4))) {
  const rows = q.all<{ from_date: string; to_date: string; status: string }>(
    `SELECT from_date, to_date, status FROM leave_requests
     WHERE deleted_at IS NULL AND employee_id = ? AND type = 'Annual' AND status IN ('Approved', 'Pending') AND from_date <= ? AND to_date >= ?`,
    employee.id,
    `${year}-12-31`,
    `${year}-01-01`,
  )
  const sum = (status: string) =>
    rows.filter(r => r.status === status).reduce((s, r) => s + leaveDaysInYear(r.from_date.slice(0, 10), r.to_date.slice(0, 10), year), 0)
  const entitled = Number(employee.annual_leave_days ?? 30)
  const taken = sum('Approved')
  return { year, entitled, taken, pending: sum('Pending'), left: entitled - taken }
}

function leaveDto(l: LeaveRow, viewerId: number, canDecide: boolean, isOwner: boolean) {
  const own = Number(l.employee_user_id) === viewerId
  return {
    id: Number(l.id),
    employeeId: Number(l.employee_id),
    employeeName: l.employee_name,
    designation: l.designation || '',
    type: l.type,
    from: l.from_date.slice(0, 10),
    to: l.to_date.slice(0, 10),
    days: Number(l.days),
    status: l.status,
    reason: l.reason || '',
    decisionNote: l.decision_note || '',
    decidedAt: l.decided_at,
    approverName: l.approver_name || '',
    createdAt: l.created_at,
    own,
    canDecide: l.status === 'Pending' && canDecide && (!own || isOwner),
    canCancel: l.status === 'Pending' && own,
  }
}

const leaveById = (id: number): LeaveRow => {
  const row = q.get<LeaveRow>(`${LEAVE_SQL} AND l.id = ?`, id)
  if (!row) throw notFound('Leave request not found')
  return row
}

/** Colleagues with leave on the same days, for whoever decides. */
const awayAtTheSameTime = (l: { id: number; employee_id: number; from_date: string; to_date: string }) =>
  q
    .all<{ name: string; from_date: string; to_date: string; status: string }>(
      `SELECT e.name, l.from_date, l.to_date, l.status FROM leave_requests l JOIN employees e ON e.id = l.employee_id
       WHERE l.deleted_at IS NULL AND l.id <> ? AND l.employee_id <> ? AND l.status IN ('Approved', 'Pending') AND l.from_date <= ? AND l.to_date >= ?
       ORDER BY l.from_date LIMIT 12`,
      l.id,
      l.employee_id,
      l.to_date,
      l.from_date,
    )
    .map(r => ({ name: r.name, from: r.from_date.slice(0, 10), to: r.to_date.slice(0, 10), status: r.status }))

/** HR, Office Admin and Owners (or whoever the Owner gave the HR permission), except the person asking. */
function leaveApprovers(exceptUserIds: number[]): number[] {
  return q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)
    .map(u => Number(u.id))
    .filter(id => !exceptUserIds.includes(id) && userHasRbacPermission(loadUser(id), LEAVE_PERM))
}

/** Once decided or cancelled, the request stops waiting in everyone else's alerts. */
const closeLeaveAlerts = (leaveId: number) =>
  q.run(`UPDATE notifications SET read_at = ? WHERE link = ? AND kind = 'approval' AND read_at IS NULL`, nowIso(), `${LEAVE_LINK_PREFIX}${leaveId}`)

const dateRange = (from: string, to: string) => (from === to ? longDate(from) : `${longDate(from)} to ${longDate(to)}`)
const dayWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

interface SlipSource extends CommissionLine {
  key: string
}

/** Commission records of one person in a period: the OS ledger, then the phone app's office ledger. */
function commissionLines(employee: EmployeeRow, from: string, to: string): SlipSource[] {
  const ledger = q
    .all<Record<string, any>>(
      `SELECT c.id, c.commission_no, c.permanent_ref, c.loan_amount_aed, c.advisor_share, c.advisor_split_pct, c.status,
              COALESCE(c.transaction_date, substr(c.created_at, 1, 10)) AS on_date, m.client_name, m.permanent_ref AS case_ref
       FROM agent_commissions c LEFT JOIN mortgage_cases m ON m.id = c.mortgage_case_id
       WHERE c.deleted_at IS NULL AND c.status <> 'Cancelled' AND (c.employee_id = ? OR (c.advisor_id IS NOT NULL AND c.advisor_id = ?))
         AND COALESCE(c.transaction_date, substr(c.created_at, 1, 10)) >= ? AND COALESCE(c.transaction_date, substr(c.created_at, 1, 10)) <= ?
       ORDER BY on_date, c.id LIMIT 200`,
      employee.id,
      employee.user_id ?? -1,
      from,
      to,
    )
    .map(c => ({
      key: `ledger:${c.id}`,
      reference: String(c.commission_no || `COM-${c.id}`),
      description: [c.client_name, c.case_ref || c.permanent_ref].filter(Boolean).join(' · '),
      date: String(c.on_date || '').slice(0, 10),
      loanAed: fromCents(c.loan_amount_aed),
      splitPct: c.advisor_split_pct == null ? null : Number(c.advisor_split_pct),
      amountAed: fromCents(c.advisor_share),
      status: String(c.status || 'Pending'),
    }))
  const saved = safeJson<unknown>(q.val<string>(`SELECT value FROM settings WHERE key = ?`, 'office_mobile:commissions'), [])
  const office = (Array.isArray(saved) ? (saved as Array<Record<string, any>>) : [])
    .filter(r => {
      const day = String(r.dealDate || r.createdAt || '').slice(0, 10)
      const mine = employee.user_id
        ? String(r.agentUserId || '') === String(employee.user_id)
        : String(r.agentName || '').trim().toLowerCase() === employee.name.trim().toLowerCase()
      return mine && r.status !== 'Cancelled' && day >= from && day <= to
    })
    .map(r => {
      const loan = Number(r.loanAmount) || 0
      return {
        key: `office:${r.id}`,
        reference: String(r.caseRef || r.id),
        description: String(r.clientName || ''),
        date: String(r.dealDate || r.createdAt || '').slice(0, 10),
        loanAed: loan,
        splitPct: null,
        amountAed: Math.round((Number(r.commissionAmount) || (loan * (Number(r.commissionPct) || 0)) / 100) * 100) / 100,
        status: String(r.status || 'Pending'),
      }
    })
  return [...ledger, ...office]
}

function documentRow(d: Record<string, any>) {
  return {
    id: Number(d.id),
    docNo: String(d.doc_no),
    kind: String(d.kind),
    employeeId: Number(d.employee_id),
    employeeName: String(d.employee_name || ''),
    issueDate: String(d.issue_date || '').slice(0, 10),
    amountAed: fromCents(d.amount),
    status: String(d.status),
    cancelReason: String(d.cancel_reason || ''),
    issuedByName: String(d.issued_by_name || ''),
  }
}

const DOCUMENT_SQL = `SELECT d.id, d.doc_no, d.kind, d.employee_id, d.issue_date, d.amount, d.status, d.cancel_reason, e.name AS employee_name, u.name AS issued_by_name
  FROM hr_documents d JOIN employees e ON e.id = d.employee_id LEFT JOIN users u ON u.id = d.issued_by_id WHERE d.deleted_at IS NULL`

const openDocument = (id: number): { employeeId: number; status: string; document: HrDocument } => {
  const rec = getRecord(getDef('hr_documents'), id, SYSTEM_CTX)
  return { employeeId: Number(rec.employee_id), status: String(rec.status), document: rec.payload as HrDocument }
}

export const hrDeskRoutes: FastifyPluginAsync = async app => {
  const staff = (req: FastifyRequest) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    return user
  }
  const require = (req: FastifyRequest, perm: string, message: string) => {
    const user = staff(req)
    if (!userHasRbacPermission(user, perm)) throw forbidden(message)
    return user
  }

  // ------------------------------------------------------------------ my own leave and documents
  app.get('/api/hr-desk/me', async req => {
    const user = staff(req)
    const employee = employeeById(resolveOrEnsureEmployeeForUser(user).id)
    const canDecide = userHasRbacPermission(user, LEAVE_PERM)
    const owner = isOwnerBwUser(user)
    const requests = q.all<LeaveRow>(`${LEAVE_SQL} AND l.employee_id = ? ORDER BY l.from_date DESC, l.id DESC LIMIT 60`, employee.id)
    return {
      ok: true,
      employee: { id: Number(employee.id), name: employee.name, designation: employee.designation || '' },
      balance: leaveBalance(employee),
      requests: requests.map(l => leaveDto(l, user.id, canDecide, owner)),
      documents: q.all(`${DOCUMENT_SQL} AND d.employee_id = ? AND d.status = 'Issued' ORDER BY d.id DESC LIMIT 60`, employee.id).map(documentRow),
      leaveTypes: LEAVE_TYPES,
      canApproveLeave: canDecide,
      canIssueDocuments: userHasRbacPermission(user, DOCS_PERM),
      waiting: canDecide
        ? Number(q.val(`SELECT COUNT(*) FROM leave_requests WHERE deleted_at IS NULL AND status = 'Pending'`) ?? 0)
        : 0,
    }
  })

  app.get('/api/hr-desk/me/documents/:id', async req => {
    const user = staff(req)
    const doc = openDocument(idOf((req.params as { id: string }).id))
    const employee = resolveOrEnsureEmployeeForUser(user)
    if (doc.employeeId !== Number(employee.id) || doc.status !== 'Issued') throw notFound('Document not found')
    return { ok: true, document: doc.document }
  })

  // ------------------------------------------------------------------ leave requests
  app.post('/api/hr-desk/leave', async (req, reply) => {
    const user = staff(req)
    const b = parse(leaveSchema, req.body)
    const mine = resolveOrEnsureEmployeeForUser(user)
    const forOther = b.employeeId != null && b.employeeId !== Number(mine.id)
    if (forOther && !userHasRbacPermission(user, LEAVE_PERM)) throw forbidden('You can only ask for your own leave')
    const employee = employeeById(forOther ? b.employeeId! : Number(mine.id))

    if (b.to < b.from) throw bad('The last day is before the first day')
    const days = leaveDays(b.from, b.to)
    if (days > MAX_LEAVE_DAYS) throw bad(`One request can cover up to ${MAX_LEAVE_DAYS} days`)
    const today = todayStr()
    if (!forOther && b.from < today && !BACKDATED_TYPES.has(b.type)) throw bad('The first day has passed. Ask HR to record past leave for you.')
    if (b.from < addDays(today, -90)) throw bad('Leave older than 90 days cannot be added here')
    if (b.from > addDays(today, 550)) throw bad('That date is too far ahead')
    const clash = q.get<{ from_date: string; to_date: string; status: string }>(
      `SELECT from_date, to_date, status FROM leave_requests
       WHERE deleted_at IS NULL AND employee_id = ? AND status IN ('Pending', 'Approved') AND from_date <= ? AND to_date >= ? LIMIT 1`,
      employee.id,
      b.to,
      b.from,
    )
    if (clash) throw conflict(`There is already ${clash.status.toLowerCase()} leave for ${dateRange(clash.from_date.slice(0, 10), clash.to_date.slice(0, 10))}`)

    const rec = createRecord(
      getDef('leave_requests'),
      { employee_id: employee.id, type: b.type, from_date: b.from, to_date: b.to, days, reason: b.reason, status: 'Pending' },
      systemCtx(req),
    )
    const id = Number(rec.id)
    const balance = leaveBalance(employee, Number(b.from.slice(0, 4)))
    const details = [
      `${b.type} leave · ${dayWord(days)} · ${dateRange(b.from, b.to)}`,
      b.type === 'Annual' ? `Annual leave left in ${balance.year}: ${dayWord(balance.left)}${days > balance.left ? ' (this request goes over it)' : ''}` : '',
      b.reason ? `Reason: ${b.reason.slice(0, 200)}` : '',
      forOther ? `Entered by ${user.name}` : '',
    ].filter(Boolean)
    const requesterId = Number(employee.user_id) || user.id
    for (const approver of leaveApprovers([requesterId, user.id])) {
      notify(approver, `${employee.name} asks for leave`, details.join('\n'), `${LEAVE_LINK_PREFIX}${id}`, 'approval', `leave:${id}:${approver}`)
    }
    if (forOther && employee.user_id) {
      notify(employee.user_id, 'A leave request was entered for you', details.join('\n'), `${LEAVE_LINK_PREFIX}${id}`, 'info', `leave-for:${id}`)
    }
    reply.code(201)
    return { ok: true, request: leaveDto(leaveById(id), user.id, userHasRbacPermission(user, LEAVE_PERM), isOwnerBwUser(user)) }
  })

  app.get('/api/hr-desk/leave', async req => {
    const user = require(req, LEAVE_PERM, 'Only HR, Office Admin and Owners see everyone\'s leave')
    const owner = isOwnerBwUser(user)
    // Waiting requests first, then the latest dates.
    const rows = q.all<LeaveRow>(`${LEAVE_SQL} ORDER BY CASE WHEN l.status = 'Pending' THEN 0 ELSE 1 END, l.from_date DESC, l.id DESC LIMIT 1000`)
    const today = todayStr()
    return {
      ok: true,
      requests: rows.map(l => leaveDto(l, user.id, true, owner)),
      awayToday: rows.filter(l => l.status === 'Approved' && l.from_date.slice(0, 10) <= today && l.to_date.slice(0, 10) >= today).map(l => l.employee_name),
      staff: q
        .all<{ id: number; name: string }>(`SELECT id, name FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') NOT IN ('Resigned', 'Terminated') ORDER BY name`)
        .map(e => ({ id: Number(e.id), name: e.name })),
    }
  })

  app.get('/api/hr-desk/leave/:id', async req => {
    const user = staff(req)
    const l = leaveById(idOf((req.params as { id: string }).id))
    const canDecide = userHasRbacPermission(user, LEAVE_PERM)
    if (!canDecide && Number(l.employee_user_id) !== user.id) throw notFound('Leave request not found')
    return {
      ok: true,
      request: leaveDto(l, user.id, canDecide, isOwnerBwUser(user)),
      balance: leaveBalance(employeeById(l.employee_id), Number(l.from_date.slice(0, 4))),
      alsoAway: canDecide ? awayAtTheSameTime(l) : [],
    }
  })

  app.post('/api/hr-desk/leave/:id/decide', async req => {
    const user = require(req, LEAVE_PERM, 'Only HR, Office Admin and Owners decide leave')
    const id = idOf((req.params as { id: string }).id)
    const b = parse(z.object({ decision: z.enum(['Approved', 'Rejected']), note: text(500) }), req.body)
    const l = leaveById(id)
    if (Number(l.employee_user_id) === user.id && !isOwnerBwUser(user)) throw forbidden('Someone else has to decide your own leave')
    if (b.decision === 'Rejected' && !b.note) throw bad('Write the reason, so the person knows why')
    const at = nowIso()
    // The status check is part of the write: of two people deciding at once, only the first counts.
    const done = q.run(
      `UPDATE leave_requests SET status = ?, approver_id = ?, decision_note = ?, decided_at = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ? AND status = 'Pending'`,
      b.decision,
      user.id,
      b.note,
      at,
      at,
      user.id,
      id,
    )
    if (Number(done.changes) !== 1) throw conflict(`This request is already ${leaveById(id).status.toLowerCase()}`)
    logAudit(reqCtx(req), 'leave_requests', id, 'update', { status: ['Pending', b.decision], decision_note: [null, b.note] }, `${l.employee_name} · ${l.type}`)
    closeLeaveAlerts(id)
    if (l.employee_user_id) {
      notify(
        l.employee_user_id,
        b.decision === 'Approved' ? 'Your leave is approved' : 'Your leave was not approved',
        [`${l.type} leave · ${dayWord(Number(l.days))} · ${dateRange(l.from_date.slice(0, 10), l.to_date.slice(0, 10))}`, b.note, `Decided by ${user.name}`].filter(Boolean).join('\n'),
        `${LEAVE_LINK_PREFIX}${id}`,
        'info',
        `leave-decided:${id}`,
      )
    }
    return { ok: true, request: leaveDto(leaveById(id), user.id, true, isOwnerBwUser(user)) }
  })

  app.post('/api/hr-desk/leave/:id/cancel', async req => {
    const user = staff(req)
    const id = idOf((req.params as { id: string }).id)
    const l = leaveById(id)
    if (Number(l.employee_user_id) !== user.id) throw forbidden('You can only cancel your own request')
    const done = q.run(
      `UPDATE leave_requests SET status = 'Cancelled', updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ? AND status = 'Pending'`,
      nowIso(),
      user.id,
      id,
    )
    if (Number(done.changes) !== 1) throw conflict('This request is already decided. Ask HR to change it.')
    logAudit(reqCtx(req), 'leave_requests', id, 'update', { status: ['Pending', 'Cancelled'] }, `${l.employee_name} · ${l.type}`)
    closeLeaveAlerts(id)
    return { ok: true, request: leaveDto(leaveById(id), user.id, false, false) }
  })

  // ------------------------------------------------------------------ salary certificates and commission slips
  const DOCS_ONLY = 'Only HR, Office Admin and Owners issue staff documents'

  app.get('/api/hr-desk/staff', async req => {
    require(req, DOCS_PERM, DOCS_ONLY)
    const rows = q.all<Record<string, any>>(
      `SELECT id, emp_no, name, designation, join_date, nationality, passport_no, emirates_id, basic_salary, housing_allowance, transport_allowance, other_allowance, bank_name, bank_iban
       FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') NOT IN ('Resigned', 'Terminated') ORDER BY name`,
    )
    return {
      ok: true,
      staff: rows.map(e => ({
        id: Number(e.id),
        empNo: String(e.emp_no || ''),
        name: String(e.name),
        designation: String(e.designation || ''),
        joinDate: String(e.join_date || '').slice(0, 10),
        nationality: String(e.nationality || ''),
        passportNo: String(e.passport_no || ''),
        emiratesId: String(e.emirates_id || ''),
        basicAed: fromCents(e.basic_salary),
        housingAed: fromCents(e.housing_allowance),
        transportAed: fromCents(e.transport_allowance),
        otherAed: fromCents(e.other_allowance),
        bankName: String(e.bank_name || ''),
        iban: String(e.bank_iban || ''),
      })),
    }
  })

  app.get('/api/hr-desk/commissions', async req => {
    require(req, DOCS_PERM, DOCS_ONLY)
    const b = parse(z.object({ employeeId: z.coerce.number().int().positive(), from: isoDate, to: isoDate }), req.query)
    if (b.to < b.from) throw bad('The period ends before it starts')
    return { ok: true, lines: commissionLines(employeeById(b.employeeId), b.from, b.to) }
  })

  app.get('/api/hr-desk/documents', async req => {
    require(req, DOCS_PERM, DOCS_ONLY)
    return { ok: true, documents: q.all(`${DOCUMENT_SQL} ORDER BY d.id DESC LIMIT 1000`).map(documentRow) }
  })

  app.get('/api/hr-desk/documents/:id', async req => {
    require(req, DOCS_PERM, DOCS_ONLY)
    return { ok: true, document: openDocument(idOf((req.params as { id: string }).id)).document }
  })

  app.post('/api/hr-desk/documents', async (req, reply) => {
    const user = require(req, DOCS_PERM, DOCS_ONLY)
    const b = parse(documentSchema, req.body)
    const employee = employeeById(b.employeeId)
    if (Number(employee.user_id) === user.id && !isOwnerBwUser(user)) throw forbidden('Someone else has to issue your own document')
    const issueDate = todayStr()
    const issuer = { name: user.name, title: q.val<string>(`SELECT designation FROM users WHERE id = ?`, user.id) || 'Human Resources', email: user.email }
    const person = { employeeName: employee.name, employeeNo: employee.emp_no || '' }

    let amount: number
    let period: { period_from?: string; period_to?: string } = {}
    let addressedTo = ''
    let build: (reference: string) => HrDocument
    if (b.kind === 'Salary certificate') {
      amount = monthlySalaryAed(b)
      if (!(b.basicAed > 0)) throw bad('Enter the basic salary')
      addressedTo = b.addressedTo
      build = reference => buildSalaryCertificate({ ...b, ...person, reference, issueDate }, issuer)
      if (b.saveToFile) {
        // Only what was filled in: an empty box never clears the staff file.
        const typed = Object.fromEntries(
          Object.entries({
            designation: b.designation,
            join_date: b.joinDate,
            nationality: b.nationality,
            passport_no: b.passportNo,
            emirates_id: b.emiratesId,
            bank_name: b.bankName,
            bank_iban: b.iban,
          }).filter(([, v]) => v),
        )
        updateRecord(
          getDef('employees'),
          employee.id,
          { ...typed, basic_salary: b.basicAed, housing_allowance: b.housingAed, transport_allowance: b.transportAed, other_allowance: b.otherAed },
          systemCtx(req),
        )
      }
    } else {
      if (b.to < b.from) throw bad('The period ends before it starts')
      const chosen = new Set(b.lineKeys)
      const lines = commissionLines(employee, b.from, b.to).filter(l => chosen.has(l.key))
      if (lines.length !== chosen.size) throw conflict('The commission records changed. Load the period again.')
      if (!lines.length && !b.adjustments.length) throw bad('Choose at least one commission line, or add an amount')
      amount = commissionSlipTotals({ lines, adjustments: b.adjustments }).net
      period = { period_from: b.from, period_to: b.to }
      build = reference =>
        buildCommissionSlip(
          { ...person, designation: employee.designation || '', reference, issueDate, periodFrom: b.from, periodTo: b.to, lines, adjustments: b.adjustments, note: b.note },
          issuer,
        )
    }

    const def = getDef('hr_documents')
    const created = createRecord(
      def,
      { kind: b.kind, employee_id: employee.id, issue_date: issueDate, ...period, addressed_to: addressedTo, amount, issued_by_id: user.id, status: 'Issued' },
      systemCtx(req),
    )
    const document = build(String(created.doc_no))
    q.run(`UPDATE hr_documents SET payload = ? WHERE id = ?`, JSON.stringify(document), Number(created.id))
    if (employee.user_id && Number(employee.user_id) !== user.id) {
      notify(employee.user_id, `Your ${b.kind.toLowerCase()} is ready`, `${created.doc_no} · issued by ${user.name}`, '/hr-desk?tab=documents', 'info', `hr-doc:${created.id}`)
    }
    reply.code(201)
    return { ok: true, id: Number(created.id), document }
  })

  app.post('/api/hr-desk/documents/:id/cancel', async req => {
    const user = require(req, DOCS_PERM, DOCS_ONLY)
    const id = idOf((req.params as { id: string }).id)
    const b = parse(z.object({ reason: z.string().trim().min(3, 'Write why it is cancelled').max(300) }), req.body)
    const row = q.get<{ doc_no: string; kind: string }>(`SELECT doc_no, kind FROM hr_documents WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw notFound('Document not found')
    if (row.kind === 'Payslip') throw bad('A payslip follows the payment. An Owner takes the payment back on Pay Salaries, and the payslip is cancelled with it.')
    const done = q.run(
      `UPDATE hr_documents SET status = 'Cancelled', cancel_reason = ?, updated_at = ?, updated_by = ? WHERE id = ? AND status = 'Issued'`,
      b.reason,
      nowIso(),
      user.id,
      id,
    )
    if (Number(done.changes) !== 1) throw conflict('This document is already cancelled')
    logAudit(reqCtx(req), 'hr_documents', id, 'update', { status: ['Issued', 'Cancelled'], cancel_reason: [null, b.reason] }, row.doc_no)
    return { ok: true }
  })
}
