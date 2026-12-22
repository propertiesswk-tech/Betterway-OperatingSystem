import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { createRecord, getDef } from '../engine'
import { generateGoAmlXml } from '../../shared/mortgage/statutory'
import { bad, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, need, reqCtx } from './helpers'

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
       WHERE k.deleted_at IS NULL ORDER BY k.id DESC LIMIT 200`,
    )
    return { ok: true, checks }
  })

  app.post('/api/compliance/kyc', async (req, reply) => {
    need(req, 'compliance', 'create')
    const rec = createRecord(getDef('kyc_checks'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, check: rec }
  })

  app.get('/api/compliance/aml', async req => {
    need(req, 'compliance', 'view')
    const reports = q.all(
      `SELECT a.*, p.name AS party_name FROM aml_reports a LEFT JOIN parties p ON p.id = a.party_id
       WHERE a.deleted_at IS NULL ORDER BY a.id DESC LIMIT 200`,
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
    const rep = q.get<any>(`SELECT * FROM aml_reports WHERE id = ? AND deleted_at IS NULL`, id)
    if (!rep) throw bad('AML report not found')
    const xml = generateGoAmlXml({
      reportId: String(rep.report_no || `AML-${rep.id}`),
      subjectName: String(rep.subject_name || 'Mortgage Applicant'),
      reason: String(rep.narrative || rep.summary || 'Suspicious Activity Filing (goAML UAE)'),
    })
    reply.header('content-type', 'application/xml; charset=utf-8')
    return xml
  })

  app.get('/api/compliance/calendar', async req => {
    need(req, 'compliance', 'view')
    const today = todayStr()
    const year = today.slice(0, 4)
    const statutoryDates = [
      { code: 'DET-LIC', title: 'Dubai DET Commercial Licence Renewal (1193921)', authority: 'Dubai DET', frequency: 'Annual', nextDate: `${year}-12-31` },
      { code: 'CBUAE-AML', title: 'FIU UAE goAML Annual Compliance Review', authority: 'UAE FIU', frequency: 'Annual', nextDate: `${year}-12-15` },
      { code: 'FTA-VAT', title: 'FTA VAT 201 Quarterly Return Filing', authority: 'FTA UAE', frequency: 'Quarterly', nextDate: `${year}-12-28` },
      { code: 'MOF-PINT', title: 'UAE MoF PINT AE B2B E-Invoicing Readiness', authority: 'MoF UAE', frequency: 'Milestone', nextDate: '2026-07-01' },
      { code: 'MOHRE-WPS', title: 'MOHRE Monthly Wage Protection System (.SIF)', authority: 'MOHRE', frequency: 'Monthly', nextDate: `${today.slice(0, 7)}-28` },
    ]
    return { ok: true, today, calendar: statutoryDates }
  })
}
