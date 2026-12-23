// Pay Salaries: one month for everybody. Every figure comes from attendanceMonth(), which is also the attendance sheet,
// so the sheet, this page, the payslip, the bank file, the workbook and the company statement show the same amount.
//
// A salary goes To check -> Approved -> Paid. Approving fixes the salary, the days and what was added or taken off;
// paying writes the payslip. If the attendance changes after that, the difference is shown and goes into the next month.
import { loadUser } from '../auth'
import { q, tx } from '../db'
import { createRecord, getDef, type Ctx } from '../engine'
import { pingEntityChange } from '../lib/live-data'
import { notify, notifyOwners } from '../notify'
import { loadSettings } from '../settings'
import { logAudit } from '../routes/helpers'
import { bad, conflict, forbidden, fromCents, notFound, nowIso, r2, todayStr, toCents } from '../util'
import { attendanceMonth, attendancePolicy, salaryParts, slipLines } from './attendance-month'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { aed, buildPayslip } from '../../shared/hr-documents'
import type { MonthRow } from '../../shared/attendance-month'
import { generateMohreWpsSif, isValidUaeIban } from '../../shared/mortgage/statutory'
import { bankSplit, monthName, nextPeriod, PAY_METHODS, salaryTotals, type PayMethod, type SalaryLine, type SalaryMonth, type SalaryRow } from '../../shared/salary'

type Row = Record<string, any>
export interface Payer {
  id: number
  name: string
  email: string
  owner: boolean
  /** May approve and pay; without it the person only looks. */
  canPay: boolean
}

export const SALARY_LINK = '/pay-salaries'
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function daysWhy(r: MonthRow, latesPerDay: number): string {
  const lateDays = latesPerDay ? Math.floor(r.late / latesPerDay) : 0
  return [
    r.absent && !r.noRecord ? `${r.absent} absent` : r.noRecord && r.deductionDays - r.unpaidLeave - r.half * 0.5 - r.notEmployed - lateDays > 0 ? 'marked absent' : '',
    r.unpaidLeave ? `${r.unpaidLeave} unpaid leave` : '',
    r.half ? plural(r.half, 'half day') : '',
    lateDays ? `${plural(lateDays, 'day')} for ${r.late} late arrivals` : '',
    r.notEmployed ? `${plural(r.notEmployed, 'day')} not employed` : '',
  ].filter(Boolean).join(', ')
}

const bankGaps = (e: Row): string[] =>
  [
    digits(e.mol_person_id).length === 14 ? '' : 'MOHRE person number (14 digits)',
    digits(e.bank_routing_code).length === 9 ? '' : 'bank routing code (9 digits)',
    isValidUaeIban(String(e.bank_iban || '')) ? '' : 'IBAN',
  ].filter(Boolean)

/** Commissions an Owner approved that are not paid and not in a salary yet, by the person's sign-in. */
function openCommissions(): Map<number, SalaryRow['commissions']> {
  const used = new Set(
    q.all<Row>(`SELECT lines FROM payslips WHERE deleted_at IS NULL AND lines LIKE '%"commission"%'`).flatMap(s => slipLines(s).filter(l => l.source === 'commission').map(l => l.refId)),
  )
  const out = new Map<number, SalaryRow['commissions']>()
  for (const c of q.all<Row>(
    `SELECT c.id, c.commission_no, c.advisor_id, c.advisor_share, m.client_name FROM agent_commissions c LEFT JOIN mortgage_cases m ON m.id = c.mortgage_case_id
     WHERE c.deleted_at IS NULL AND c.status = 'Approved' AND c.advisor_id IS NOT NULL ORDER BY c.id`,
  )) {
    if (used.has(Number(c.id))) continue
    const list = out.get(Number(c.advisor_id)) ?? []
    list.push({ id: Number(c.id), ref: String(c.commission_no || `COM-${c.id}`), client: String(c.client_name || ''), amountAed: fromCents(c.advisor_share ?? 0) })
    out.set(Number(c.advisor_id), list)
  }
  return out
}

export function salaryMonth(month: string, payer: Payer): SalaryMonth {
  const today = todayStr()
  const latesPerDay = attendancePolicy().latesPerDay
  const staff = new Map(q.all<Row>(`SELECT * FROM employees WHERE deleted_at IS NULL`).map(e => [Number(e.id), e]))
  const slips = new Map(q.all<Row>(`SELECT * FROM payslips WHERE deleted_at IS NULL AND period = ?`, month).map(s => [Number(s.employee_id), s]))
  const names = new Map(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))
  const commissions = payer.owner ? openCommissions() : new Map<number, SalaryRow['commissions']>()
  const running = month >= today.slice(0, 7)
  const rows = attendanceMonth(month, { today, everyone: true })
    // An Owner without a salary on file is not on the payroll.
    .filter(r => r.gross > 0 || !r.notTracked || slips.has(r.employeeId))
    .map((r): SalaryRow => {
      const e = staff.get(r.employeeId)!
      const slip = slips.get(r.employeeId)
      const fixed = r.payStatus !== 'To check'
      const person = r.userId ? loadUser(r.userId) : null
      const ownerRow = !!person && isOwnerBwUser(person)
      const parts = fixed ? { basicAed: fromCents(slip!.basic), housingAed: fromCents(slip!.housing), transportAed: fromCents(slip!.transport), otherAed: fromCents(slip!.other_pay) } : salaryParts(e)
      const check: string[] = []
      if (!fixed && r.gross <= 0) check.push('No salary on the staff file')
      if (!fixed && r.noRecord) check.push('No check-in this month. Nothing is taken off unless you mark the days on the attendance sheet')
      if (!fixed && r.net < 0) check.push('More is taken off than the salary. Move part of it to next month')
      if (r.changedAed) check.push(`The attendance changed after this salary was approved: ${aed(Math.abs(r.changedAed))} ${r.changedAed > 0 ? 'more to take off' : 'to give back'}`)
      return {
        employeeId: r.employeeId, userId: r.userId, name: r.name, empNo: r.empNo, designation: r.designation, joinDate: String(e.join_date || '').slice(0, 10),
        ...parts, gross: r.gross, dayPay: r.dayPay, attendance: r.deduction, additions: r.added, deductions: r.takenOff, net: r.net,
        status: r.payStatus, workingDays: r.workingDays, daysNotPaid: r.deductionDays, daysWhy: fixed ? String(slip!.days_why || '') : daysWhy(r, latesPerDay),
        lines: slipLines(slip), method: (slip?.method as PayMethod) || PAY_METHODS[0], note: String(slip?.notes || ''),
        approvedBy: slip?.approved_by_id ? (names.get(Number(slip.approved_by_id)) ?? '') : '', paidBy: slip?.paid_by_id ? (names.get(Number(slip.paid_by_id)) ?? '') : '',
        paidOn: String(slip?.paid_on || '').slice(0, 10), reference: String(slip?.reference || ''), documentId: slip?.document_id ? Number(slip.document_id) : null,
        check, bankGaps: bankGaps(e), changedAed: r.changedAed, commissions: (r.userId && commissions.get(r.userId)) || [],
        canAct: payer.canPay && (payer.owner || (!ownerRow && r.userId !== payer.id)),
      }
    })
  return { month, today, running, canPay: payer.canPay, isOwner: payer.owner, rows, totals: salaryTotals(rows) }
}

/** The rows to change, each one allowed for this person. */
function pick(month: string, ids: number[], payer: Payer): SalaryRow[] {
  if (!payer.canPay) throw forbidden('Only HR and the Owners approve and pay salaries')
  if (month > todayStr().slice(0, 7)) throw bad('This month has not started yet')
  const rows = new Map(salaryMonth(month, payer).rows.map(r => [r.employeeId, r]))
  return [...new Set(ids)].map(id => {
    const r = rows.get(id)
    if (!r) throw notFound('This person is not on the salary list of this month')
    if (!r.canAct) throw forbidden(`An Owner approves and pays the salary of ${r.name}`)
    return r
  })
}

const slipOf = (month: string, employeeId: number) => q.get<Row>(`SELECT * FROM payslips WHERE deleted_at IS NULL AND period = ? AND employee_id = ?`, month, employeeId)

/** The person's slip for the month; there can only ever be one. */
function ensureSlip(month: string, employeeId: number, ctx: Ctx): number {
  const have = slipOf(month, employeeId)
  if (have) return Number(have.id)
  return Number(createRecord(getDef('payslips'), { employee_id: employeeId, period: month, slip_key: `${employeeId}:${month}`, status: 'Draft', method: PAY_METHODS[0] }, { ...ctx, system: true }).id)
}

/** Changes a slip only while it still has the expected status, so two people never approve or pay it twice. */
function moveSlip(id: number, from: string, set: Row, name: string, ctx: Ctx): void {
  const keys = Object.keys(set)
  const done = q.run(`UPDATE payslips SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ? AND status = ? AND deleted_at IS NULL`, ...keys.map(k => set[k]), nowIso(), ctx.user?.id ?? null, id, from)
  if (Number(done.changes) !== 1) throw conflict(`The salary of ${name} was changed by someone else a moment ago. Load the page again.`)
}

export interface LineInput {
  label: string
  amountAed: number
}

/** What HR adds or takes off by hand, the commissions an Owner puts in, how it is paid and a note. */
export function saveLines(month: string, employeeId: number, input: { lines: LineInput[]; commissionIds?: number[]; method: PayMethod; note: string }, payer: Payer, ctx: Ctx): void {
  const row = pick(month, [employeeId], payer)[0]!
  if (row.status !== 'To check') throw conflict(`The salary of ${row.name} is already ${row.status.toLowerCase()}. Open it again to change it.`)
  const manual = input.lines.map((l): SalaryLine => ({ label: l.label, amountAed: r2(l.amountAed), source: 'manual' })).filter(l => l.amountAed !== 0)
  const before = row.lines.filter(l => l.source === 'commission')
  let commission = before
  if (payer.owner && input.commissionIds) {
    const open = new Map(row.commissions.map(c => [c.id, c]))
    commission = [...new Set(input.commissionIds)].map(id => {
      const kept = before.find(l => l.refId === id)
      if (kept) return kept
      const c = open.get(id)
      if (!c) throw conflict('One of the commissions is already paid or in another salary. Load the page again.')
      return { label: `Commission ${c.ref}${c.client ? `, ${c.client}` : ''}`, amountAed: c.amountAed, source: 'commission', refId: c.id }
    })
  }
  const lines = [...manual, ...commission, ...row.lines.filter(l => l.source === 'attendance-correction')]
  tx(() => moveSlip(ensureSlip(month, employeeId, ctx), 'Draft', { lines: JSON.stringify(lines), method: input.method, notes: input.note }, row.name, ctx))
  logAudit(ctx, 'payslips', employeeId, 'salary-lines', { month, lines: [row.lines, lines] }, `${row.name} ${month}`)
  pingEntityChange('payslips', 'update')
}

export function approveSalaries(month: string, ids: number[], payer: Payer, ctx: Ctx): number {
  const rows = pick(month, ids, payer)
  if (!rows.length) throw bad('Choose at least one person')
  const latesPerDay = attendancePolicy().latesPerDay
  for (const r of rows) {
    if (r.status !== 'To check') throw conflict(`The salary of ${r.name} is already ${r.status.toLowerCase()}`)
    if (r.gross <= 0) throw bad(`${r.name} has no salary on the staff file. Add it under Staff & Salaries first.`)
    if (r.net < 0) throw bad(`More is taken off than the salary of ${r.name}. Move part of it to next month.`)
    checkCommissions(r)
  }
  tx(() => {
    for (const r of rows)
      moveSlip(ensureSlip(month, r.employeeId, ctx), 'Draft', {
        status: 'Approved', basic: toCents(r.basicAed), housing: toCents(r.housingAed), transport: toCents(r.transportAed), other_pay: toCents(r.otherAed), allowances: toCents(r2(r.gross - r.basicAed)),
        overtime: toCents(r.additions), attendance_deduction: toCents(r.attendance), deductions: toCents(r2(r.attendance + r.deductions)), net_pay: toCents(r.net),
        unpaid_days: r.daysNotPaid, days_why: r.daysWhy, working_days: r.workingDays, late_rule: latesPerDay, method: r.method, approved_by_id: payer.id,
      }, r.name, ctx)
  })
  const total = r2(rows.reduce((s, r) => s + r.net, 0))
  logAudit(ctx, 'payslips', 0, 'salaries-approved', { month, people: rows.map(r => r.name), total }, `Salaries ${month}`)
  pingEntityChange('payslips', 'update')
  if (!payer.owner) {
    const waiting = salaryMonth(month, payer).rows.filter(r => r.status === 'To check' && !r.canAct && r.gross > 0).map(r => r.name)
    notifyOwners(`Salaries of ${monthName(month)} approved`, [`${plural(rows.length, 'person', 'people')}, ${aed(total)}, approved by ${payer.name}.`, waiting.length ? `Waiting for an Owner: ${waiting.join(', ')}.` : ''].filter(Boolean).join(' '), `${SALARY_LINK}?month=${month}`, 'approval')
  }
  return rows.length
}

/** A commission may have been paid on its own since it was put into the salary. */
function checkCommissions(r: SalaryRow): void {
  for (const l of r.lines) {
    if (l.source !== 'commission') continue
    const c = q.get<Row>(`SELECT status, advisor_share FROM agent_commissions WHERE id = ? AND deleted_at IS NULL`, l.refId)
    if (c?.status !== 'Approved' || fromCents(c.advisor_share ?? 0) !== l.amountAed) throw conflict(`${l.label} of ${r.name} was changed or paid already. Take it off this salary first.`)
  }
}

export function paySalaries(month: string, ids: number[], how: { paidOn: string; reference: string }, payer: Payer, ctx: Ctx): number {
  const rows = pick(month, ids, payer)
  if (!rows.length) throw bad('Choose at least one person')
  if (how.paidOn > todayStr()) throw bad('The payment day is in the future')
  if (how.paidOn < `${month}-01`) throw bad(`The payment day is before ${monthName(month)}`)
  for (const r of rows) {
    if (r.status === 'Paid') throw conflict(`${r.name} is already paid for ${monthName(month)}`)
    if (r.status !== 'Approved') throw bad(`Approve the salary of ${r.name} first`)
    if (r.changedAed) throw conflict(`The attendance of ${r.name} changed after the salary was approved. Open the salary again and approve the new amount.`)
    checkCommissions(r)
  }
  const issuer = { name: payer.name, title: q.val<string>(`SELECT designation FROM users WHERE id = ?`, payer.id) || 'Human Resources', email: payer.email }
  const issueDate = todayStr()
  tx(() => {
    for (const r of rows) {
      const doc = createRecord(
        getDef('hr_documents'),
        { kind: 'Payslip', employee_id: r.employeeId, issue_date: issueDate, period_from: `${month}-01`, period_to: `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate())}`, amount: r.net, issued_by_id: payer.id, status: 'Issued' },
        { ...ctx, system: true },
      )
      const payslip = buildPayslip(
        {
          ...r, reference: String(doc.doc_no), issueDate, month: monthName(month), employeeName: r.name, employeeNo: r.empNo, paidOn: how.paidOn, bankReference: how.reference,
          iban: String(q.val<string>(`SELECT bank_iban FROM employees WHERE id = ?`, r.employeeId) ?? ''),
        },
        issuer,
      )
      q.run(`UPDATE hr_documents SET payload = ? WHERE id = ?`, JSON.stringify(payslip), Number(doc.id))
      moveSlip(Number(slipOf(month, r.employeeId)!.id), 'Approved', { status: 'Paid', paid_by_id: payer.id, paid_on: how.paidOn, reference: how.reference, document_id: Number(doc.id) }, r.name, ctx)
      for (const l of r.lines.filter(x => x.source === 'commission')) {
        const c = q.run(`UPDATE agent_commissions SET status = 'Paid', paid_date = ?, updated_at = ? WHERE id = ? AND status = 'Approved' AND deleted_at IS NULL`, how.paidOn, nowIso(), l.refId)
        if (Number(c.changes) !== 1) throw conflict(`${l.label} of ${r.name} was paid already`)
      }
    }
  })
  const total = r2(rows.reduce((s, r) => s + r.net, 0))
  logAudit(ctx, 'payslips', 0, 'salaries-paid', { month, people: rows.map(r => r.name), total, paidOn: how.paidOn, reference: how.reference }, `Salaries ${month}`)
  pingEntityChange('payslips', 'update')
  if (rows.some(r => r.lines.some(l => l.source === 'commission'))) pingEntityChange('agent_commissions', 'update')
  for (const r of rows) if (r.userId && r.userId !== payer.id) notify(r.userId, `Your salary for ${monthName(month)} is paid`, `${aed(r.net)}. Your payslip is under Leave & HR Documents.`, '/hr-desk?tab=documents', 'info', `salary-paid:${month}:${r.employeeId}:${nowIso()}`)
  if (!payer.owner) notifyOwners(`Salaries of ${monthName(month)} paid`, `${plural(rows.length, 'person', 'people')}, ${aed(total)}, paid by ${payer.name}.`, `${SALARY_LINK}?month=${month}`, 'info')
  return rows.length
}

/** Opens an approved salary again. Only an Owner takes back a payment that was recorded by mistake, with the reason. */
export function reopenSalary(month: string, employeeId: number, reason: string, payer: Payer, ctx: Ctx): void {
  const r = pick(month, [employeeId], payer)[0]!
  if (r.status === 'To check') throw conflict('This salary is open already')
  const slip = slipOf(month, employeeId)!
  if (r.status === 'Paid') {
    if (!payer.owner) throw forbidden('Only an Owner takes back a payment')
    if (reason.length < 3) throw bad('Write why the payment is taken back')
  }
  // A correction of this month in a later salary: not possible once that one is approved, and not needed while it is open.
  const fixes = (x: Row) => slipLines(x).some(l => l.source === 'attendance-correction' && l.refId === Number(slip.id))
  const later = q.all<Row>(`SELECT id, period, status, lines FROM payslips WHERE deleted_at IS NULL AND lines LIKE '%attendance-correction%'`).filter(fixes)
  const used = later.find(x => x.status !== 'Draft')
  if (used) throw conflict(`This month was already corrected in the salary of ${monthName(used.period)}, so it cannot be taken back`)
  tx(() => {
    moveSlip(Number(slip.id), r.status, { status: 'Draft', approved_by_id: null, paid_by_id: null, paid_on: null, reference: '', document_id: null }, r.name, ctx)
    if (r.status !== 'Paid') return
    for (const x of later) q.run(`UPDATE payslips SET lines = ?, updated_at = ? WHERE id = ?`, JSON.stringify(slipLines(x).filter(l => !(l.source === 'attendance-correction' && l.refId === Number(slip.id)))), nowIso(), x.id)
    if (r.documentId) q.run(`UPDATE hr_documents SET status = 'Cancelled', cancel_reason = ?, updated_at = ?, updated_by = ? WHERE id = ?`, reason, nowIso(), payer.id, r.documentId)
    for (const l of r.lines.filter(x => x.source === 'commission')) q.run(`UPDATE agent_commissions SET status = 'Approved', paid_date = NULL, updated_at = ? WHERE id = ? AND status = 'Paid'`, nowIso(), l.refId)
  })
  logAudit(ctx, 'payslips', Number(slip.id), 'salary-reopened', { month, from: r.status, amount: r.net, reason }, `${r.name} ${month}`)
  pingEntityChange('payslips', 'update')
  if (r.status === 'Paid' && r.userId) notify(r.userId, `Your payslip for ${monthName(month)} was cancelled`, 'HR is correcting it. You are told when the new one is ready.', '/hr-desk?tab=documents', 'info')
}

/** Attendance corrected after the salary was paid: the difference goes into the next month that is still open. */
export function carryDifference(month: string, employeeId: number, payer: Payer, ctx: Ctx): string {
  const r = pick(month, [employeeId], payer)[0]!
  if (r.status !== 'Paid' || !r.changedAed) throw bad('There is no difference to put right')
  let to = nextPeriod(month)
  while (['Approved', 'Paid'].includes(String(slipOf(to, employeeId)?.status))) to = nextPeriod(to)
  const slip = slipOf(month, employeeId)!
  tx(() => {
    const id = ensureSlip(to, employeeId, ctx)
    const lines: SalaryLine[] = [...slipLines(slipOf(to, employeeId)), { label: `Attendance of ${monthName(month)} corrected`, amountAed: r2(-r.changedAed), source: 'attendance-correction', refId: Number(slip.id) }]
    moveSlip(id, 'Draft', { lines: JSON.stringify(lines) }, r.name, ctx)
  })
  logAudit(ctx, 'payslips', Number(slip.id), 'salary-difference', { month, to, amount: -r.changedAed }, `${r.name} ${month}`)
  pingEntityChange('payslips', 'update')
  return to
}

/** The month's salary file for the bank (WPS): approved and paid salaries, with exactly the amounts on the payslips. */
export function bankFile(month: string, payer: Payer, ctx: Ctx): { name: string; content: string } {
  const settings = loadSettings()
  const employerId = digits(settings.wps_employer_id)
  const employerRouting = digits(settings.hr_wps_bank_routing || settings.wps_bank_routing)
  const all = salaryMonth(month, payer).rows
  const rows = all.filter(r => r.status !== 'To check' && r.method === PAY_METHODS[0] && r.net > 0)
  if (!rows.length) throw bad(`No approved salary for ${monthName(month)} is paid through the bank salary file. Approve the salaries first.`)
  // A wrong or made-up number would be rejected by the bank or pay the wrong account, so nothing is filled in here.
  const missing: string[] = []
  if (employerId.length < 1 || employerId.length > 13) missing.push('the company’s MOHRE employer number (Admin, HR settings)')
  if (employerRouting.length !== 9) missing.push('the company bank’s 9-digit routing code (Admin, HR settings)')
  for (const r of rows) if (r.bankGaps.length) missing.push(`${r.name}: ${r.bankGaps.join(', ')}`)
  if (missing.length) throw bad(`The salary file cannot be made yet. Add: ${missing.join('; ')}.`)
  const staff = new Map(q.all<Row>(`SELECT id, mol_person_id, bank_routing_code, bank_iban FROM employees`).map(e => [Number(e.id), e]))
  const content = generateMohreWpsSif(
    employerId.padStart(13, '0'),
    month,
    rows.map(r => {
      const e = staff.get(r.employeeId)!
      const { fixed, variable } = bankSplit(r)
      return { molId: digits(e.mol_person_id), routingCode: digits(e.bank_routing_code), iban: String(e.bank_iban).replace(/\s+/g, '').toUpperCase(), fixedAed: fixed, variableAed: variable, daysNotPaid: r.daysNotPaid }
    }),
    employerRouting,
  )
  const stamp = new Date(Date.now() + 4 * 3600_000).toISOString().replace(/\D/g, '').slice(2, 14)
  const name = `${employerId.padStart(13, '0')}${stamp}.SIF`
  const total = r2(rows.reduce((s, r) => s + r.net, 0))
  // The file itself holds account numbers and can be made again at any time, so only its name and total are kept.
  createRecord(getDef('wps_batches'), { period: month, file_name: name, employees: rows.length, total, employer_id: employerId, bank_routing: employerRouting, created: nowIso() }, { ...ctx, system: true })
  logAudit(ctx, 'employees', 0, 'wps_file', { period: month, employees: rows.length, total }, `Salary file ${month}`)
  return { name, content }
}

/** Salaries paid so far, for the company statement. Commissions paid with a salary are inside it. */
export const salariesPaidAed = (): number => fromCents(Number(q.val<number>(`SELECT COALESCE(SUM(net_pay), 0) FROM payslips WHERE deleted_at IS NULL AND status = 'Paid'`) ?? 0))
