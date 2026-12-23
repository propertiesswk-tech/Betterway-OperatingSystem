import crypto from 'node:crypto'
import ExcelJS from 'exceljs'
import { q } from '../db'
import type { SessionUser } from '../auth'
import { can, filterCaseLoginsForActor, MASK } from '../engine'
import { hmacWithAppSecret } from '../settings'
import { forbidden, fromCents, safeJson } from '../util'
import { BW_COMPANY_ADDRESS } from '../../shared/corporate-footer'
import { isOwnerBwUser, ownCasesOnly, ownLeadsOnly, resolveBwRole } from '../../shared/bw-staff-access'
import { EIBOR_SNAPSHOT } from '../../shared/mortgage/banks'
import { monthlySalaryAed } from '../../shared/hr-desk'
import { salaryParts } from './attendance-month'
import { latestDbEiborSnapshot } from './live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import {
  appendExcelCorporateFooter,
  applyExcelCorporateHeader,
  sanitizeSpreadsheetRow,
  styleExcelCorporateTableHeader,
} from './excel-letterhead'

export interface MasterBackupResult {
  filename: string
  generatedAtDubai: string
  sha256: string
  sheetCount: number
  totalRows: number
  counts: Record<string, number>
  buffer: Buffer
  snapshotJson: Record<string, unknown>
}

function safeSelectAll(sql: string, ...args: unknown[]): Record<string, any>[] {
  try {
    return q.all<Record<string, any>>(sql, ...args)
  } catch {
    return []
  }
}

function styleSheetHeader(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, columns: string[], title: string, refCode: string) {
  columns.forEach((col, i) => {
    ws.getColumn(i + 1).width = Math.min(44, Math.max(18, col.length + 6))
  })
  applyExcelCorporateHeader(wb, ws, {
    title,
    referenceCode: refCode,
    colCount: Math.max(2, columns.length),
  })
  const row = ws.addRow(columns)
  styleExcelCorporateTableHeader(row, columns.length)
  ws.views = [{ state: 'frozen', ySplit: row.number }]
}

function addSafeRow(ws: ExcelJS.Worksheet, cells: unknown[]) {
  ws.addRow(sanitizeSpreadsheetRow(cells))
}

function last4Digits(phone: string): string {
  const d = String(phone || '').replace(/\D/g, '')
  return d.length >= 4 ? d.slice(-4) : d
}

function maskPhone(raw: unknown, privileged: boolean): string {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (privileged) return s
  const d = s.replace(/\D/g, '')
  if (d.length < 4) return MASK
  return `+971 *** *** ${d.slice(-4)}`
}

/**
 * Generates the 17-Sheet Role-Scoped, Vault-Masked, Formula-Injection-Sanitized
 * Betterway Mortgages OS Master Excel Workbook (.xlsx).
 * Fail-closed: requires authenticated staff viewer OR explicit `{ systemCron: true }`.
 */
export async function buildMasterBackupWorkbook(
  viewer?: SessionUser | null,
  opts: { systemCron?: boolean } = {},
): Promise<MasterBackupResult> {
  if (!viewer && !opts.systemCron) {
    throw new Error('FORBIDDEN: buildMasterBackupWorkbook requires an authenticated viewer or explicit systemCron flag.')
  }
  if (viewer?.party_id) {
    throw forbidden('Portal accounts cannot export internal company backups.')
  }

  const isSystemCron = Boolean(opts.systemCron && !viewer)
  const role = viewer ? resolveBwRole(viewer) : 'OWNER'
  const isOwner = isSystemCron || Boolean(viewer && isOwnerBwUser(viewer))
  const isLeadership = isOwner || role === 'OFFICE_ADMIN' || role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER'
  const isOwnerOrAdmin = isOwner || role === 'OFFICE_ADMIN' || role === 'OPERATIONS_MANAGER'
  const isAdvisorOnly = !isLeadership && ownCasesOnly(viewer)

  const effectiveActor: SessionUser = viewer ?? {
    id: 1,
    emp_code: 'BW-CRON',
    name: 'System Backup',
    email: 'cron@betterwaymortgages.ae',
    role_id: null,
    role_name: 'Owner',
    bw_role: 'OWNER',
    isOwner: true,
    permissions: '*',
    branch_id: null,
    party_id: null,
  }

  const canViewCrm = isSystemCron || can(effectiveActor, 'crm', 'view')
  const canViewMortgage = isSystemCron || can(effectiveActor, 'mortgage', 'view')
  const canViewCases = isSystemCron || can(effectiveActor, 'cases', 'view')
  const canViewFinance = isSystemCron || can(effectiveActor, 'finance', 'view')
  const canViewCompliance = isSystemCron || can(effectiveActor, 'compliance', 'view')
  const canReadHr = isOwner || role === 'OFFICE_ADMIN' || role === 'HR_MANAGER'
  const canReadAudit = isOwner || role === 'OFFICE_ADMIN' || can(effectiveActor, 'admin', 'view')

  const users = isLeadership || canReadHr
    ? safeSelectAll(
        `SELECT id, emp_code, name, email, role_id, designation, department_id, active FROM users WHERE deleted_at IS NULL ORDER BY id ASC`,
      )
    : safeSelectAll(
        `SELECT id, emp_code, name, email, role_id, designation, department_id, active FROM users WHERE id = ? AND deleted_at IS NULL`,
        effectiveActor.id,
      )

  const leads = !canViewCrm
    ? []
    : ownLeadsOnly(viewer)
      ? safeSelectAll(
          `SELECT * FROM leads WHERE deleted_at IS NULL AND (owner_id = ? OR created_by = ?) ORDER BY id ASC LIMIT 10000`,
          effectiveActor.id,
          effectiveActor.id,
        )
      : isLeadership || role === 'HR_MANAGER'
        ? safeSelectAll(`SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
        : []

  const cases = !canViewMortgage
    ? []
    : isAdvisorOnly
      ? safeSelectAll(
          `SELECT * FROM mortgage_cases WHERE deleted_at IS NULL AND (advisor_id = ? OR created_by = ?) ORDER BY id ASC LIMIT 10000`,
          effectiveActor.id,
          effectiveActor.id,
        )
      : isLeadership
        ? safeSelectAll(`SELECT * FROM mortgage_cases WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
        : []

  const submissions = isOwnerOrAdmin && canViewCases
    ? safeSelectAll(`SELECT * FROM bank_submissions WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const valuations = isOwnerOrAdmin && canViewCases
    ? safeSelectAll(`SELECT * FROM case_valuations WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const activities = isOwnerOrAdmin && canViewCrm
    ? safeSelectAll(`SELECT * FROM activities WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const fieldReports = isOwnerOrAdmin
    ? safeSelectAll(`SELECT * FROM forensic_field_reports WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const fieldSessions = isOwnerOrAdmin
    ? safeSelectAll(`SELECT * FROM field_sessions WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const closings = isOwner
    ? safeSelectAll(`SELECT * FROM closing_forensic_dossiers WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const folRecords = isOwnerOrAdmin && (canViewCases || can(effectiveActor, 'disbursal', 'view'))
    ? safeSelectAll(`SELECT * FROM fol_records WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const cheques = isOwner
    ? safeSelectAll(`SELECT * FROM closing_cheque_ledger ORDER BY id ASC LIMIT 10000`)
    : []
  const managerCheques = isOwnerOrAdmin && (canViewCases || can(effectiveActor, 'disbursal', 'view'))
    ? safeSelectAll(`SELECT * FROM manager_cheques WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const commissions = isOwnerOrAdmin && canViewFinance
    ? safeSelectAll(`SELECT * FROM agent_commissions WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : isAdvisorOnly
      ? safeSelectAll(
          `SELECT * FROM agent_commissions WHERE deleted_at IS NULL AND advisor_id = ? ORDER BY id ASC LIMIT 5000`,
          effectiveActor.id,
        )
      : []
  const tasks = isOwnerOrAdmin
    ? safeSelectAll(`SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : safeSelectAll(
        `SELECT * FROM tasks WHERE deleted_at IS NULL AND (assignee_id = ? OR created_by = ?) ORDER BY id ASC LIMIT 5000`,
        effectiveActor.id,
        effectiveActor.id,
      )
  const invoices = isOwnerOrAdmin && canViewFinance
    ? safeSelectAll(`SELECT * FROM invoices WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const partners = isOwnerOrAdmin
    ? safeSelectAll(`SELECT * FROM partner_agencies WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 5000`)
    : []
  const banks = safeSelectAll(`SELECT * FROM banks WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1000`)
  const communities = safeSelectAll(`SELECT * FROM communities WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1000`)
  const developers = safeSelectAll(`SELECT * FROM developers WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1000`)
  const kycChecks = isOwnerOrAdmin && canViewCompliance
    ? safeSelectAll(`SELECT * FROM kyc_checks WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 5000`)
    : []
  const amlReports = isOwnerOrAdmin && canViewCompliance
    ? safeSelectAll(`SELECT * FROM aml_reports WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 5000`)
    : []
  const auditEvents = canReadAudit
    ? safeSelectAll(`SELECT * FROM audit_log ORDER BY id DESC LIMIT 5000`)
    : []
  const rawCaseLogins = canViewCases && (isLeadership || isAdvisorOnly)
    ? safeSelectAll(`SELECT * FROM case_logins WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const caseLogins = isSystemCron ? rawCaseLogins : filterCaseLoginsForActor(rawCaseLogins, effectiveActor)
  const expenses = isOwnerOrAdmin && canViewFinance
    ? safeSelectAll(`SELECT * FROM expenses WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 10000`)
    : []
  const employees = canReadHr
    ? safeSelectAll(`SELECT * FROM employees WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 5000`)
    : []
  const payslips = canReadHr
    ? safeSelectAll(`SELECT employee_id, period, net_pay, paid_on FROM payslips WHERE deleted_at IS NULL AND status = 'Paid' ORDER BY period ASC, id ASC LIMIT 10000`)
    : []

  // Hard vault index (by HMAC hash + last4 fallback) for non-Owner masking
  const vaultLeads = safeSelectAll(
    `SELECT id, vault_ref, assigned_user_id, phone_last4, phone_hash FROM crm_vault_leads WHERE deleted_at IS NULL`,
  )
  const vaultByHash = new Map<string, { id: number; assigned_user_id: number | null }>()
  const vaultByLast4 = new Map<string, { id: number; assigned_user_id: number | null }>()
  for (const vl of vaultLeads) {
    const entry = { id: Number(vl.id), assigned_user_id: vl.assigned_user_id ?? null }
    if (vl.phone_hash) vaultByHash.set(String(vl.phone_hash), entry)
    if (vl.phone_last4) vaultByLast4.set(String(vl.phone_last4), entry)
  }

  const findVaultHit = (rawPhone: unknown) => {
    const digits = String(rawPhone || '').replace(/\D/g, '')
    if (!digits) return null
    const h = hmacWithAppSecret(`vault_phone:${digits}`)
    return vaultByHash.get(h) ?? vaultByLast4.get(last4Digits(digits)) ?? null
  }

  const dubaiDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date())
  const generatedAtDubai = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date())

  const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Betterway Mortgage Broker L.L.C'
  wb.created = new Date()

  const counts: Record<string, number> = {
    Staff: users.length,
    Daily_Leads: leads.length,
    Mortgage_Cases: cases.length,
    Bank_Submissions: submissions.length,
    Valuations_Schedule: valuations.length + activities.length,
    Field_Meetings: fieldReports.length + fieldSessions.length,
    FOL_NOC_Disbursals: closings.length + folRecords.length,
    Manager_Cheques: cheques.length + managerCheques.length,
    Advisor_Commissions: commissions.length,
    Daily_Tasks: tasks.length,
    Invoices_VAT: invoices.length,
    Partner_Agencies: partners.length,
    Bank_APL_Catalog: banks.length + communities.length + developers.length,
    Compliance_Audit: kycChecks.length + amlReports.length + auditEvents.length,
    Case_Desk_Logins: caseLogins.length,
    Expenses_HR: expenses.length + employees.length,
  }

  const refCode = `BW-MASTER-${dubaiDate.replace(/-/g, '')}`
  const hdr = (ws: ExcelJS.Worksheet, cols: string[], title: string) => styleSheetHeader(wb, ws, cols, title, refCode)

  // Sheet 01
  const ws01 = wb.addWorksheet('01_Executive_Summary')
  hdr(ws01, ['Betterway Mortgages OS — Master Backup Section', 'Live Record Count', 'Notes'], 'Master Backup — Executive Summary')
  addSafeRow(ws01, ['Backup Generated (Asia/Dubai GST)', generatedAtDubai, BW_COMPANY_ADDRESS])
  addSafeRow(ws01, ['CBUAE 3M EIBOR Benchmark', `${snap.eibor.threeMonth ?? EIBOR_SNAPSHOT.latest.threeMonth}%`, `As of ${snap.eibor.asOfDate}`])
  for (const [k, v] of Object.entries(counts)) addSafeRow(ws01, [k.replace(/_/g, ' '), v, 'Role-scoped live snapshot'])
  appendExcelCorporateFooter(ws01, { title: 'Executive Summary', referenceCode: refCode, colCount: 3 })

  // Sheet 02
  const ws02 = wb.addWorksheet('02_Staff_and_Roles')
  hdr(ws02, ['Emp Code', 'Name', 'Email', 'Designation', 'Active'], 'Staff Directory & Roles')
  for (const u of users) addSafeRow(ws02, [u.emp_code || '', u.name, u.email, u.designation || '', u.active ? 'Active' : 'Inactive'])

  // Sheet 03
  const ws03 = wb.addWorksheet('03_Daily_Leads_CRM')
  hdr(ws03, ['Lead No', 'Client Name', 'Phone', 'Email', 'Source', 'Community', 'Property AED', 'Status'], 'Daily Leads CRM')
  for (const l of leads) {
    const vHit = !isOwner ? findVaultHit(l.phone) : null
    if (vHit && vHit.assigned_user_id !== effectiveActor.id && role !== 'OFFICE_ADMIN') continue
    const maskedName = vHit ? `Vault Protected Lead #${vHit.id}` : l.company || l.contact_name || ''
    const phone = vHit ? MASK : maskPhone(l.phone, isOwnerOrAdmin)
    const email = vHit ? MASK : isOwnerOrAdmin ? l.email || '' : MASK
    addSafeRow(ws03, [
      l.lead_no || '',
      maskedName,
      phone,
      email,
      l.source || '',
      l.target_community || '',
      fromCents(Number(l.property_value_aed || l.est_value || 0)),
      l.status || '',
    ])
  }

  // Sheet 04
  const ws04 = wb.addWorksheet('04_12Step_Mortgage_Cases')
  hdr(ws04, ['Case No', 'Borrower', 'Phone', 'Stage', 'Property AED', 'Loan AED', 'DSA %', 'Gross DSA AED'], '12-Step Mortgage Cases')
  for (const c of cases) {
    addSafeRow(ws04, [
      c.case_no || '',
      c.client_name || '',
      MASK,
      c.stage || '',
      fromCents(Number(c.property_value_aed || 0)),
      fromCents(Number(c.loan_amount_aed || 0)),
      c.dsa_pct ?? 0,
      fromCents(Number(c.gross_commission_aed || 0)),
    ])
  }

  // Sheet 05
  const ws05 = wb.addWorksheet('05_Bank_Submissions')
  hdr(ws05, ['Submission No', 'Case ID', 'Bank ID', 'Bank Portal Ref', 'Rate %', 'Loan AED', 'Status'], 'Bank Submissions')
  for (const s of submissions) {
    addSafeRow(ws05, [
      s.submission_no || s.id,
      s.mortgage_case_id || '',
      s.bank_id || '',
      s.bank_portal_ref || '',
      s.rate_pct ?? '',
      fromCents(Number(s.loan_amount_aed || 0)),
      s.status || '',
    ])
  }

  // Sheet 06
  const ws06 = wb.addWorksheet('06_Valuations_Schedule')
  hdr(ws06, ['Type', 'Ref / Subject', 'Valuer / Type', 'Appraised AED / Status', 'Date'], 'Valuations & Schedule')
  for (const v of valuations) {
    addSafeRow(ws06, [
      'Valuation',
      v.valuation_no || v.id,
      v.valuation_company || '',
      fromCents(Number(v.valued_amount_aed || 0)),
      v.scheduled_date || '',
    ])
  }
  for (const a of activities) {
    addSafeRow(ws06, ['Activity', a.subject || '', a.type || '', a.status || '', a.start_at || ''])
  }

  // Sheet 07
  const ws07 = wb.addWorksheet('07_Field_Visits_Meetings')
  hdr(ws07, ['Kind', 'Ref / Session', 'Location', 'Status', 'Date'], 'Field Visits & Meetings')
  for (const f of fieldReports) {
    addSafeRow(ws07, [
      'Field Report',
      f.report_no || f.id,
      `${f.community || ''} / ${f.building_or_project || ''}`,
      f.verification_status || '',
      f.visit_date || '',
    ])
  }
  for (const s of fieldSessions) {
    addSafeRow(ws07, ['Field Session', s.session_no || s.id, s.assigned_location || '', s.status || '', s.duty_date || ''])
  }

  // Sheet 08
  const ws08 = wb.addWorksheet('08_Fol_Noc_Disbursals')
  hdr(ws08, ['Record Kind', 'Ref / Dossier No', 'Client / Case', 'Amount AED', 'Status', 'Date'], 'FOL, NOC & Disbursals')
  for (const d of closings) {
    addSafeRow(ws08, [
      'Closing Dossier',
      d.dossier_no || d.id,
      d.client_name || '',
      Number(d.property_price_aed || 0),
      d.status || '',
      d.trustee_date || '',
    ])
  }
  for (const f of folRecords) {
    addSafeRow(ws08, [
      'FOL',
      f.fol_no || f.id,
      f.mortgage_case_id || '',
      fromCents(Number(f.approved_loan_aed || 0)),
      f.status || '',
      f.issued_date || '',
    ])
  }

  // Sheet 09
  const ws09 = wb.addWorksheet('09_Manager_Cheques_Ledger')
  hdr(ws09, ['Source', 'Cheque / Ref #', 'Bank', 'Payee', 'Amount AED', 'Status', 'Date'], 'Manager’s Cheques Ledger')
  for (const c of cheques) {
    addSafeRow(ws09, ['Closing Ledger', c.cheque_no || c.id, c.bank_name || '', c.payee_name || c.purpose || '', Number(c.amount_aed || 0), c.status || '', c.cheque_date || ''])
  }
  for (const m of managerCheques) {
    addSafeRow(ws09, ['Manager Cheque', m.cheque_no || m.id, m.issuing_bank || '', m.payee_name || '', fromCents(Number(m.amount_aed || 0)), m.status || '', m.issue_date || ''])
  }

  // Sheet 10
  const ws10 = wb.addWorksheet('10_Advisor_DSA_Commissions')
  hdr(ws10, ['Commission No', 'Advisor', 'Source', 'Gross Pre-VAT AED', 'Partner AED', 'Advisor AED', 'House AED', 'Status'], 'Advisor DSA Commissions')
  for (const cm of commissions) {
    addSafeRow(ws10, [
      cm.commission_no || cm.id,
      cm.advisor_name || '',
      cm.source_type || '',
      fromCents(Number(cm.gross_commission || 0)),
      fromCents(Number(cm.third_party_share || 0)),
      fromCents(Number(cm.advisor_share || 0)),
      fromCents(Number(cm.company_share || 0)),
      cm.status || '',
    ])
  }

  // Sheet 11
  const ws11 = wb.addWorksheet('11_Tasks_Daily_ToDo')
  hdr(ws11, ['Task ID', 'Title', 'Priority', 'Status', 'Due Date'], 'Tasks Daily To-Do')
  for (const t of tasks) addSafeRow(ws11, [t.id, t.title, t.priority || '', t.status || '', t.due_date || ''])

  // Sheet 12
  const ws12 = wb.addWorksheet('12_Accounts_Invoices_VAT')
  hdr(ws12, ['Invoice No', 'Party / Counterparty', 'Subtotal AED', 'VAT AED', 'Total AED', 'Status', 'Date'], 'Accounts & VAT Invoices')
  for (const inv of invoices) {
    addSafeRow(ws12, [
      inv.invoice_no || inv.id,
      inv.reference || '',
      fromCents(Number(inv.subtotal || 0)),
      fromCents(Number(inv.vat_total || 0)),
      fromCents(Number(inv.total || 0)),
      inv.status || '',
      inv.invoice_date || '',
    ])
  }

  // Sheet 13
  const ws13 = wb.addWorksheet('13_Partner_Agencies_ORN')
  hdr(ws13, ['Code', 'Agency Name', 'ORN', 'Referral Split %', 'Status'], 'Partner Agencies & ORN')
  for (const p of partners) {
    addSafeRow(ws13, [p.partner_code || p.id, p.company_name || '', p.rera_orn || '', p.default_split_pct ?? 0, p.status || ''])
  }

  // Sheet 14
  const ws14 = wb.addWorksheet('14_Bank_APL_Catalog')
  hdr(ws14, ['Entity Type', 'Code', 'Name', 'Emirate / Finance Type', 'Status'], 'Partner Banks & APL Catalog')
  for (const b of banks) addSafeRow(ws14, ['Bank', b.code || b.id, b.name || '', b.bank_type || 'Conventional', b.active ? 'Active' : 'Inactive'])
  for (const c of communities) addSafeRow(ws14, ['Community', c.code || c.id, c.name || '', c.emirate || 'Dubai', 'Active'])
  for (const d of developers) addSafeRow(ws14, ['Developer', d.code || d.id, d.name || '', d.emirate || 'Dubai', 'Active'])

  // Sheet 15
  const ws15 = wb.addWorksheet('15_Audit_and_Compliance')
  hdr(ws15, ['Category', 'Reference / Entity', 'Action / Check', 'Result / Status', 'Timestamp'], 'Audit & Regulatory Compliance')
  for (const k of kycChecks) addSafeRow(ws15, ['KYC', k.id, k.check_type || '', k.result || '', k.checked_on || ''])
  for (const a of amlReports) addSafeRow(ws15, ['AML / goAML', a.report_no || a.id, a.report_type || '', a.status || '', a.filed_on || ''])
  for (const ev of auditEvents) addSafeRow(ws15, ['Audit Log', `${ev.entity}#${ev.record_id || ''}`, ev.action || '', `user#${ev.user_id || ''}`, ev.at || ''])

  // Sheet 16
  const ws16 = wb.addWorksheet('16_Case_Desk_Logins')
  hdr(ws16, ['Ref ID', 'Created By', 'Channel', 'Pipeline Stage', 'Main Applicant', 'Portal Activated', 'Created Date'], 'Case Desk Logins')
  for (const cl of caseLogins) {
    const mainApp = safeJson<Record<string, any>>(cl.main_applicant_json, {})
    addSafeRow(ws16, [
      cl.ref_id,
      cl.created_by_name,
      cl.lead_channel,
      cl.pipeline_stage,
      mainApp.fullName || '',
      cl.portal_activated ? 'Yes' : 'No',
      cl.created_date_dubai,
    ])
  }

  // Sheet 17
  const ws17 = wb.addWorksheet('17_Expenses_HR_Payroll')
  hdr(ws17, ['Category', 'Code / Date / Month', 'Party / Employee', 'Amount AED', 'Status'], 'Expenses & HR Payroll Master')
  for (const ex of expenses) addSafeRow(ws17, ['Expense', ex.expense_date || ex.expense_no || '', ex.description || ex.category || '', fromCents(Number(ex.amount || 0)), ex.status || ''])
  for (const emp of employees) addSafeRow(ws17, ['Monthly salary', emp.emp_no || emp.id, emp.name || '', monthlySalaryAed(salaryParts(emp)), emp.status || ''])
  const staffName = new Map(employees.map(e => [Number(e.id), String(e.name || '')]))
  for (const s of payslips) addSafeRow(ws17, ['Salary paid', s.period || '', staffName.get(Number(s.employee_id)) ?? '', fromCents(Number(s.net_pay || 0)), `Paid ${s.paid_on || ''}`.trim()])

  const rawBuf = await wb.xlsx.writeBuffer()
  const buffer = Buffer.from(rawBuf)
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')
  const totalRows = Object.values(counts).reduce((a, b) => a + b, 0)

  return {
    filename: `Betterway-Master-Backup-${dubaiDate}.xlsx`,
    generatedAtDubai,
    sha256,
    sheetCount: wb.worksheets.length,
    totalRows,
    counts,
    buffer,
    snapshotJson: { generatedAtDubai, dubaiDate, refCode, sheetCount: wb.worksheets.length, totalRows, counts, sha256 },
  }
}
