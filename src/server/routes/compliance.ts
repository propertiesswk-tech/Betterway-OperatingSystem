import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { can, createRecord, getDef, listRecords } from '../engine'
import { getSetting } from '../settings'
import { generateGoAmlXml } from '../../shared/mortgage/statutory'
import { statutoryDates, type ComplianceDate } from '../../shared/compliance-dates'
import { bad, forbidden, fromCents, todayStr } from '../util'
import { canUserAccessEntityRbac, userHasRbacPermission } from '../lib/rbac-enforce'
import { extractProxyClientIp } from '../app'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

/** Case dates staff plan around. */
const WORK_DATES = [
  { entity: 'case_valuations', field: 'scheduled_date', title: 'Valuation visit' },
  { entity: 'fol_records', field: 'expiry_date', title: 'Bank offer letter expires' },
] as const

export const complianceRoutes: FastifyPluginAsync = async app => {
  app.get('/api/compliance/dashboard', async req => {
    need(req, 'compliance', 'view')
    const kycPending = q.val<number>(`SELECT COUNT(*) FROM kyc_checks WHERE deleted_at IS NULL AND result = 'Pending'`) ?? 0
    const kycFlagged = q.val<number>(`SELECT COUNT(*) FROM kyc_checks WHERE deleted_at IS NULL AND result = 'Fail'`) ?? 0
    const amlOpen = q.val<number>(`SELECT COUNT(*) FROM aml_reports WHERE deleted_at IS NULL AND status NOT IN ('Filed', 'Not required', 'Closed')`) ?? 0
    const openCases = q.val<number>(`SELECT COUNT(*) FROM compliance_cases WHERE deleted_at IS NULL AND status <> 'Closed'`) ?? 0
    const dueItems = q.all(`SELECT * FROM compliance_items WHERE deleted_at IS NULL ORDER BY COALESCE(expiry_date, '9999-12-31') ASC LIMIT 40`)

    return {
      ok: true,
      metrics: { kycPending, kycFlagged, amlOpen, openCases },
      items: dueItems,
    }
  })

  app.get('/api/compliance/kyc', async req => {
    need(req, 'compliance', 'view')
    const checks = q.all(
      `SELECT k.*, p.name AS party_name, u.name AS checked_by_name FROM kyc_checks k
       LEFT JOIN parties p ON p.id = k.party_id LEFT JOIN users u ON u.id = k.checked_by
       WHERE k.deleted_at IS NULL ORDER BY k.id DESC LIMIT 1000`,
    )
    return { ok: true, checks }
  })

  app.post('/api/compliance/kyc', async (req, reply) => {
    need(req, 'compliance', 'create')
    const rec = createRecord(getDef('kyc_checks'), { ...body<Record<string, unknown>>(req), checked_by: req.user!.id, checked_on: todayStr() }, reqCtx(req))
    reply.code(201)
    return { ok: true, check: rec }
  })

  app.get('/api/compliance/aml', async req => {
    need(req, 'compliance', 'view')
    const reports = q.all(
      `SELECT a.*, p.name AS party_name FROM aml_reports a LEFT JOIN parties p ON p.id = a.party_id
       WHERE a.deleted_at IS NULL ORDER BY a.id DESC LIMIT 1000`,
    )
    return { ok: true, reports }
  })

  app.post('/api/compliance/aml', async (req, reply) => {
    need(req, 'compliance', 'create')
    const rec = createRecord(getDef('aml_reports'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, report: rec }
  })

  app.get('/api/compliance/aml/:id/goaml-xml', async (req, reply) => {
    need(req, 'compliance', 'view')
    const id = idOf((req.params as { id: string }).id)
    const rep = q.get<any>(
      `SELECT a.*, p.name AS party_name FROM aml_reports a LEFT JOIN parties p ON p.id = a.party_id WHERE a.id = ? AND a.deleted_at IS NULL`,
      id,
    )
    if (!rep) throw bad('AML report not found')
    const missing = [!rep.party_name && 'the client', !String(rep.narrative || '').trim() && 'the facts and indicators'].filter(Boolean)
    if (missing.length) throw bad(`Add ${missing.join(' and ')} to the report first`)
    const goaml = q.get<{ reference_no: string }>(
      `SELECT reference_no FROM compliance_items WHERE deleted_at IS NULL AND type = 'goAML Registration' AND COALESCE(reference_no, '') <> '' ORDER BY id DESC LIMIT 1`,
    )
    const xml = generateGoAmlXml({
      reportId: String(rep.report_no || `AML-${rep.id}`),
      subjectName: String(rep.party_name),
      reason: [rep.reason, rep.narrative].filter(Boolean).join(': '),
      reportType: String(rep.report_type || ''),
      entityId: goaml?.reference_no,
      amountAed: rep.amount ? fromCents(Number(rep.amount)) : undefined,
      transactionDate: rep.transaction_date ? String(rep.transaction_date) : undefined,
    })
    logAudit(reqCtx(req), 'aml_reports', id, 'export', { format: 'goAML draft' })
    reply.header('content-type', 'application/xml; charset=utf-8')
    return xml
  })

  // Everyone on staff gets the dates of the work they may see. Company deadlines need access to compliance.
  app.get('/api/compliance/calendar', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const today = todayStr()
    const calendar: ComplianceDate[] = []
    if (can(user, 'compliance', 'view') && userHasRbacPermission(user, ['finance.statements_view', 'governance.admin_console'])) {
      calendar.push(...statutoryDates(today, {
        licenceExpiry: String(getSetting('licence_expiry_date') || ''),
        vatRegistered: Boolean(getSetting('vat_registered')),
        vatFrequency: String(getSetting('vat_filing_frequency') || 'Quarterly'),
        yearEnd: String(getSetting('financial_year_end') || '12-31'),
        revenueOver50m: Boolean(getSetting('einv_revenue_over_50m')),
      }))
      for (const r of q.all<any>(
        `SELECT id, name, authority, reference_no, expiry_date FROM compliance_items WHERE deleted_at IS NULL AND expiry_date IS NOT NULL AND expiry_date <> '' AND status <> 'Not applicable'`,
      ))
        calendar.push({ code: `item-${r.id}`, title: `${r.name}: renew before it expires`, authority: String(r.authority || ''), frequency: 'Expiry date', nextDate: String(r.expiry_date).slice(0, 10), basis: r.reference_no ? `Number ${r.reference_no}` : '', link: `/e/compliance_items/${r.id}` })
      for (const r of q.all<any>(
        `SELECT id, type, period, due_date, basis FROM compliance_filings WHERE deleted_at IS NULL AND due_date IS NOT NULL AND status NOT IN ('Filed', 'Not applicable')`,
      ))
        calendar.push({ code: `filing-${r.id}`, title: [r.type, r.period].filter(Boolean).join(', '), authority: '', frequency: 'Added by the team', nextDate: String(r.due_date).slice(0, 10), basis: String(r.basis || ''), link: `/e/compliance_filings/${r.id}` })
      for (const r of q.all<any>(
        `SELECT id, report_no, filing_due FROM aml_reports WHERE deleted_at IS NULL AND filing_due IS NOT NULL AND status IN ('Draft', 'Under review')`,
      ))
        calendar.push({ code: `aml-${r.id}`, title: `Report ${r.report_no || r.id}: file on goAML`, authority: 'UAE Financial Intelligence Unit', frequency: 'Once', nextDate: String(r.filing_due).slice(0, 10), basis: 'Confidential. Do not tell the client.', link: `/e/aml_reports/${r.id}` })
    }
    for (const w of WORK_DATES) {
      const def = getDef(w.entity)
      if (!can(user, def.module, 'view') || !canUserAccessEntityRbac(user, w.entity)) continue
      const { rows } = listRecords(def, { pageSize: 200, sort: w.field, dir: 'asc', filters: [{ field: w.field, op: 'gte', value: today }] }, reqCtx(req))
      for (const r of rows) {
        const date = String(r[w.field] ?? '').slice(0, 10)
        if (date >= today) calendar.push({ code: `${w.entity}-${r.id}`, title: w.title, authority: String(r._labels?.mortgage_case_id ?? ''), frequency: 'Case date', nextDate: date, basis: '', link: `/e/${w.entity}/${r.id}` })
      }
    }
    for (const t of q.all<any>(
      `SELECT id, title, due_date FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND due_date >= ? AND status NOT IN ('Done', 'Cancelled') ORDER BY due_date LIMIT 100`,
      user.id,
      today,
    ))
      calendar.push({ code: `task-${t.id}`, title: String(t.title), authority: '', frequency: 'Your task', nextDate: String(t.due_date).slice(0, 10), basis: '', link: '/my-work' })
    calendar.sort((a, b) => a.nextDate.localeCompare(b.nextDate))
    return { ok: true, today, calendar }
  })
}
