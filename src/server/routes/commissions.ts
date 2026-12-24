import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { audit, createRecord, getDef } from '../engine'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { calcAdvisorTools } from '../../shared/mortgage/uae-calculators'
import { bad, forbidden, fromCents, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

const previewSchema = z.object({
  propertyPriceAed: z.coerce.number().min(0).default(0),
  loanAmountAed: z.coerce.number().positive(),
  bankDsaPct: z.coerce.number().min(0).max(5).default(0.85),
  thirdPartySplitPct: z.coerce.number().min(0).max(100).default(0),
  advisorSplitPct: z.coerce.number().min(0).max(100).default(50),
  ageYears: z.coerce.number().min(18).max(75).default(35),
  employment: z.enum(['Salaried', 'Self-Employed']).default('Salaried'),
  isUaeNational: z.boolean().default(false),
})

/**
 * Computes Betterway Pre-VAT Bank DSA Commission splits via calcAdvisorTools:
 * 1. Gross Bank DSA (Pre-VAT) = round(loanAmount * bankDsaPct / 100)
 * 2. FTA 5% VAT on Bank Invoice = round(gross * 0.05) (house retains for VAT 201 remittance)
 * 3. Partner Agency share (if any) deducted FIRST from pre-VAT Gross Bank DSA
 * 4. Remaining House Net DSA Pool split 50/50 (or advisorSplitPct) between Advisor and House
 */
export function computePreVatCommissionSplit(input: z.infer<typeof previewSchema>) {
  const effectiveAdvisorGrossPct = ((100 - input.thirdPartySplitPct) * input.advisorSplitPct) / 100
  const calc = calcAdvisorTools({
    propertyPriceAed: input.propertyPriceAed || input.loanAmountAed,
    loanAmountAed: input.loanAmountAed,
    ageYears: input.ageYears,
    employment: input.employment,
    isUaeNational: input.isUaeNational,
    bankDsaPct: input.bankDsaPct,
    advisorSplitPct: effectiveAdvisorGrossPct,
    thirdPartySplitPct: input.thirdPartySplitPct,
  })
  const companyNetPoolAed = Math.max(0, calc.grossBankDsaAed - calc.thirdPartyPayoutAed)
  return {
    ...calc,
    companyNetPoolAed,
    partnerBasis: 'pre_vat_gross_dsa',
    advisorSplitBasis: 'net_pool_after_partner',
    bankDsaPct: input.bankDsaPct,
    thirdPartySplitPct: input.thirdPartySplitPct,
    advisorSplitPct: input.advisorSplitPct,
  }
}

export const commissionsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/commissions', async req => {
    const user = req.user!
    const role = resolveBwRole(user)
    const isPrivileged = isOwnerBwUser(user) || role === 'OFFICE_ADMIN' || role === 'OPERATIONS_MANAGER'
    if (!isPrivileged) need(req, 'cases', 'view')
    else need(req, 'finance', 'view')

    const rows = isPrivileged
      ? q.all(`SELECT * FROM agent_commissions WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000`)
      : q.all(`SELECT * FROM agent_commissions WHERE deleted_at IS NULL AND advisor_id = ? ORDER BY id DESC LIMIT 1000`, user.id)

    return {
      ok: true,
      commissions: rows.map(r => ({
        ...r,
        loanAmountAed: fromCents(Number(r.loan_amount_aed || 0)),
        grossCommissionAed: fromCents(Number(r.gross_commission || 0)),
        thirdPartyShareAed: fromCents(Number(r.third_party_share || 0)),
        companyNetPoolAed: fromCents(Number(r.company_net_pool || 0)),
        companyShareAed: fromCents(Number(r.company_share || 0)),
        advisorShareAed: fromCents(Number(r.advisor_share || 0)),
      })),
    }
  })

  app.post('/api/commissions/preview', async req => {
    const parsed = previewSchema.parse(req.body ?? {})
    return { ok: true, ...computePreVatCommissionSplit(parsed) }
  })

  app.post('/api/commissions', async (req, reply) => {
    need(req, 'finance', 'create')
    const b = body<Record<string, any>>(req)
    const parsed = previewSchema.parse({
      propertyPriceAed: b.propertyPriceAed ?? b.property_value_aed ?? 0,
      loanAmountAed: b.loanAmountAed ?? b.loan_amount_aed,
      bankDsaPct: b.bankDsaPct ?? b.bank_dsa_pct ?? 0.85,
      thirdPartySplitPct: b.thirdPartySplitPct ?? b.third_party_split_pct ?? 0,
      advisorSplitPct: b.advisorSplitPct ?? b.advisor_split_pct ?? 50,
    })
    const split = computePreVatCommissionSplit(parsed)
    const advisorId = Number(b.advisor_id || req.user!.id)
    const advUser = q.get<{ name: string }>(`SELECT name FROM users WHERE id = ?`, advisorId)
    const mortgageCaseId = Number(b.mortgage_case_id)
    if (!Number.isInteger(mortgageCaseId) || mortgageCaseId <= 0) throw bad('mortgage_case_id is required')

    const def = getDef('agent_commissions')
    const rec = createRecord(
      def,
      {
        advisor_id: advisorId,
        advisor_name: advUser?.name || req.user!.name,
        mortgage_case_id: mortgageCaseId,
        bank_id: b.bank_id ? Number(b.bank_id) : undefined,
        partner_agency_id: b.partner_agency_id ? Number(b.partner_agency_id) : undefined,
        source_type: b.source_type || 'Bank DSA',
        loan_amount_aed: parsed.loanAmountAed,
        bank_dsa_pct: parsed.bankDsaPct,
        gross_commission: split.grossBankDsaAed,
        third_party_share: split.thirdPartyPayoutAed,
        company_net_pool: split.companyNetPoolAed,
        company_share: split.houseNetAed,
        advisor_share: split.advisorPayoutAed,
        advisor_split_pct: parsed.advisorSplitPct,
        transaction_date: b.transaction_date || todayStr(),
        status: 'Pending',
        notes: b.notes || `FTA 5% VAT AED ${split.ftaVat5PctAed} (Total Bank Invoice AED ${split.totalBankInvoiceAed})`,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, commission: rec, split }
  })

  app.post('/api/commissions/:id/approve', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may approve advisor DSA commissions')
    const id = idOf((req.params as { id: string }).id)
    const approved = q.run(
      `UPDATE agent_commissions SET status = 'Approved', approved_by_id = ?, approved_date = ?, updated_at = ? WHERE id = ? AND status NOT IN ('Approved', 'Paid') AND deleted_at IS NULL`,
      req.user!.id,
      todayStr(),
      nowIso(),
      id,
    )
    if (!approved.changes) throw bad('This commission is already approved or paid')
    logAudit(reqCtx(req), 'agent_commissions', id, 'approve')
    return { ok: true, status: 'Approved' }
  })

  app.post('/api/commissions/:id/pay', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may release commission payouts')
    const id = idOf((req.params as { id: string }).id)
    const paid = q.run(
      `UPDATE agent_commissions SET status = 'Paid', paid_date = ?, updated_at = ? WHERE id = ? AND status = 'Approved' AND deleted_at IS NULL`,
      todayStr(),
      nowIso(),
      id,
    )
    if (!paid.changes) throw bad('Approve this commission first. Only an approved commission can be marked as paid')
    logAudit(reqCtx(req), 'agent_commissions', id, 'pay')
    return { ok: true, status: 'Paid' }
  })
}
