import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { createRecord, getDef, listRecords } from '../engine'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import {
  buildEligibilitySummary,
  evaluateBanks,
  type EligibilityInput,
} from '../../shared/mortgage/eligibility'
import {
  bankOptionDefaults,
  calculateProposal,
  DEFAULT_FEES,
  PROPOSAL_BANKS,
  type BankOptionInput,
  type BankOptionResult,
  type ProposalFees,
  type ProposalInput,
} from '../../shared/mortgage/proposal-sheet'
import { calculateCtoAndAvgBalance } from '../../shared/mortgage/cbuae-math'
import {
  computeCreditCardDbrImpact,
  CREDIT_ANALYST_STATEMENT_CHECKLIST,
} from '../../shared/mortgage/credit-desk'
import { PIPELINE_STAGES } from '../../shared/mortgage/workflow'
import { bad, r2 } from '../util'
import { need, parseListParams } from './helpers'

const eligibilitySchema = z
  .object({
    monthlyIncomeAed: z.coerce.number().positive('Monthly income must be greater than AED 0').max(50_000_000),
    propertyValueAed: z.coerce.number().positive('Property value must be greater than AED 0').max(500_000_000),
    existingEmisAed: z.coerce.number().min(0).max(50_000_000).default(0),
    creditCardLimitsAed: z.coerce.number().min(0).max(50_000_000).default(0),
    residency: z.enum(['uae_national', 'expat_resident', 'non_resident']).default('expat_resident'),
    employment: z.enum(['salaried', 'self_employed']).default('salaried'),
    firstProperty: z.boolean().default(true),
    preference: z.enum(['all', 'islamic', 'conventional']).default('all'),
    tenureYears: z.coerce.number().int().min(1).max(25).default(25),
    offPlan: z.boolean().optional(),
    loanProfile: z.enum(['STL', 'NSTL', 'SE_FULL', 'SE_LOW', 'NR']).optional(),
    ageYears: z.coerce.number().min(18).max(75).optional(),
    transactionType: z.enum(['Resale', 'Handover', 'Buyout', 'Equity Release', 'Buyout + Equity']).optional(),
    closingFees: z.record(z.string(), z.any()).optional(),
  })
  .passthrough()

const proposalOptionSchema = z
  .object({
    bankCode: z.string().trim().min(1).max(40),
    customBankName: z.string().trim().max(100).optional(),
    loanProfile: z.enum(['STL', 'NSTL', 'SE_FULL', 'SE_LOW', 'NR']).default('STL'),
    financePct: z.coerce.number().min(1).max(90).default(80),
    loanAmountAed: z.coerce.number().min(0).max(500_000_000).nullish(),
    tenureMonths: z.coerce.number().int().min(12).max(300).default(300),
    fixedRatePct: z.coerce.number().positive().max(20).nullish(),
    fixedMonths: z.coerce.number().int().min(0).max(300).optional(),
    followOnRatePct: z.coerce.number().positive().max(20).nullish(),
    lifeInsurancePaPct: z.coerce.number().min(0).max(5).optional(),
    propertyInsurancePaPct: z.coerce.number().min(0).max(5).optional(),
    processingFeePct: z.coerce.number().min(0).max(5).optional(),
    processingFeeMinAed: z.coerce.number().min(0).max(500_000).optional(),
    processingFeeMode: z.enum(['percent', 'custom_flat', 'waived']).optional(),
    processingFeeCustomAed: z.coerce.number().min(0).max(500_000).optional(),
    processingFeeVatMode: z.enum(['add_vat', 'vat_inclusive', 'no_vat']).optional(),
    valuationFeeAed: z.coerce.number().min(0).max(100_000).optional(),
    cashbackAed: z.coerce.number().min(0).max(1_000_000).optional(),
    earlySettlementPct: z.coerce.number().min(0).max(10).optional(),
    blindAlias: z.string().trim().max(60).optional(),
  })
  .passthrough()

export const proposalRequestSchema = z.object({
  clientName: z.string().trim().min(2).max(120).optional(),
  leadRef: z.string().trim().max(40).optional(),
  permanentRef: z.string().trim().max(40).optional(),
  mortgageCaseId: z.coerce.number().int().positive().optional(),
  leadId: z.coerce.number().int().positive().optional(),
  partyId: z.coerce.number().int().positive().optional(),
  blindBankMode: z.boolean().default(false),
  notes: z.string().trim().max(2000).optional(),
  save: z.boolean().default(true),
  propertyValueAed: z.coerce.number().positive().max(500_000_000),
  residency: z.enum(['UAE Resident (Expat)', 'UAE National', 'Non-Resident']).default('UAE Resident (Expat)'),
  employment: z
    .enum([
      'Salaried',
      'Self Employed (Full Doc)',
      'Self Employed (Low Doc)',
      'Non-Resident (Salaried)',
      'Non-Resident (Self Employed)',
    ])
    .default('Salaried'),
  transactionType: z.enum(['Resale', 'Handover', 'Buyout', 'Equity Release', 'Buyout + Equity']).default('Resale'),
  firstProperty: z.boolean().default(true),
  partPaymentAed: z.coerce.number().min(0).max(500_000_000).default(0),
  partPaymentMonth: z.coerce.number().int().min(0).max(300).default(0),
  otherLoanEmiAed: z.coerce.number().min(0).max(10_000_000).default(0),
  fees: z.record(z.string(), z.any()).optional(),
  options: z.array(proposalOptionSchema).min(1).max(6),
})

const FEE_NUMBER_KEYS = [
  'dldPct',
  'dldAdminAed',
  'agencyPct',
  'mortgageRegistrationPct',
  'mortgageRegistrationAdminAed',
  'arrangementFeeAed',
  'vatPct',
] as const

/** Keeps only known, finite, non-negative fee values; anything else falls back to the DLD defaults. */
function sanitizeProposalFees(raw: Record<string, unknown> | undefined): ProposalFees {
  const out: ProposalFees = { ...DEFAULT_FEES, customFees: [] }
  if (!raw) return out
  for (const key of FEE_NUMBER_KEYS) {
    const v = Number(raw[key])
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '' && Number.isFinite(v) && v >= 0) out[key] = v
  }
  for (const key of ['trusteeFeeAed', 'existingBankSettlementAed'] as const) {
    const rawVal = raw[key]
    if (rawVal === null || rawVal === undefined || rawVal === '') out[key] = null
    else if (Number.isFinite(Number(rawVal)) && Number(rawVal) >= 0) out[key] = Number(rawVal)
  }
  if (Array.isArray(raw.customFees)) {
    out.customFees = raw.customFees
      .slice(0, 20)
      .map((cf: any, i: number) => ({
        id: String(cf?.id ?? i).slice(0, 40),
        label: String(cf?.label ?? '').trim().slice(0, 80),
        mode: cf?.mode === 'pct_property' || cf?.mode === 'pct_loan' ? cf.mode : 'fixed',
        value: Math.max(0, Number(cf?.value) || 0),
        addVat: Boolean(cf?.addVat),
      }))
      .filter(cf => cf.label && cf.value > 0)
  }
  return out
}

/**
 * Builds the ProposalInput the same way for saving, the Excel workbook and any other export, so every
 * output shows exactly the figures the advisor sees on screen. Unknown bank codes are rejected instead of
 * being dropped silently.
 */
export function buildProposalInputFromRequest(
  parsed: z.infer<typeof proposalRequestSchema>,
  eibor?: { oneMonth?: number; threeMonth?: number; sixMonth?: number; oneYear?: number },
): ProposalInput {
  const options: BankOptionInput[] = parsed.options.map(opt => {
    const def = bankOptionDefaults(opt.bankCode, opt.loanProfile, opt.financePct, opt.tenureMonths, { eibor })
    if (!def.bankCode) throw bad(`Unknown proposal bank code: ${opt.bankCode}`)
    return {
      ...def,
      customBankName: opt.customBankName ?? def.customBankName,
      loanAmountAed: opt.loanAmountAed ?? null,
      fixedRatePct: opt.fixedRatePct ?? def.fixedRatePct,
      fixedMonths: opt.fixedMonths ?? def.fixedMonths,
      followOnRatePct: opt.followOnRatePct ?? def.followOnRatePct,
      lifeInsurancePaPct: opt.lifeInsurancePaPct ?? def.lifeInsurancePaPct,
      propertyInsurancePaPct: opt.propertyInsurancePaPct ?? def.propertyInsurancePaPct,
      processingFeePct: opt.processingFeePct ?? def.processingFeePct,
      processingFeeMinAed: opt.processingFeeMinAed ?? def.processingFeeMinAed,
      processingFeeMode: opt.processingFeeMode ?? def.processingFeeMode,
      processingFeeCustomAed: opt.processingFeeCustomAed ?? def.processingFeeCustomAed,
      processingFeeVatMode: opt.processingFeeVatMode ?? def.processingFeeVatMode,
      valuationFeeAed: opt.valuationFeeAed ?? def.valuationFeeAed,
    }
  })
  return {
    propertyValueAed: parsed.propertyValueAed,
    residency: parsed.residency,
    employment: parsed.employment,
    transactionType: parsed.transactionType,
    firstProperty: parsed.firstProperty,
    fees: sanitizeProposalFees(parsed.fees as Record<string, unknown> | undefined),
    partPaymentAed: parsed.partPaymentAed,
    partPaymentMonth: parsed.partPaymentMonth,
    otherLoanEmiAed: parsed.otherLoanEmiAed,
    options,
  }
}

const dbrRequestSchema = z.object({
  cards: z
    .array(
      z.object({
        bank: z.string().trim().min(1).max(80),
        oldLimitAed: z.coerce.number().min(0).max(50_000_000),
        newLimitAed: z.coerce.number().min(0).max(50_000_000),
      }),
    )
    .max(30)
    .optional(),
  statements: z
    .array(
      z.object({
        month: z.string().trim().min(1).max(40),
        creditsAed: z.coerce.number().min(0).max(500_000_000),
        minBalanceAed: z.coerce.number().max(500_000_000),
        avgBalanceAed: z.coerce.number().max(500_000_000),
        transactionCount: z.coerce.number().int().min(0).optional(),
      }),
    )
    .max(24)
    .optional(),
  stressRatePct: z.coerce.number().min(0).max(20).default(6.5),
  tenureYears: z.coerce.number().int().min(1).max(25).default(25),
})

export const mortgageDeskRoutes: FastifyPluginAsync = async app => {
  app.get('/api/mortgage-desk', async req => {
    need(req, 'cases', 'view')
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    return {
      ok: true,
      stages: PIPELINE_STAGES,
      eibor: snap.eibor,
      banksCount: PROPOSAL_BANKS.length,
      statementChecklist: CREDIT_ANALYST_STATEMENT_CHECKLIST,
    }
  })

  const handleEligibility = async (rawInput: unknown) => {
    const parsed = eligibilitySchema.parse(rawInput ?? {})
    const input: EligibilityInput = {
      ...parsed,
      monthlyIncomeAed: parsed.monthlyIncomeAed,
      propertyValueAed: parsed.propertyValueAed,
      existingEmisAed: parsed.existingEmisAed,
      creditCardLimitsAed: parsed.creditCardLimitsAed,
      residency: parsed.residency,
      employment: parsed.employment,
      firstProperty: parsed.firstProperty,
      preference: parsed.preference,
      tenureYears: parsed.tenureYears,
      transactionType: parsed.transactionType,
      // Same closing fee clean-up as the proposal, so the eligibility cash figure matches the proposal's upfront cash.
      closingFees: parsed.closingFees ? sanitizeProposalFees(parsed.closingFees) : undefined,
    }
    const banks = evaluateBanks(input)
    const summary = buildEligibilitySummary(input, banks)
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    return {
      ok: true,
      input,
      summary,
      banks,
      eibor: snap.eibor,
    }
  }

  app.post('/api/mortgage-desk/eligibility', async req => {
    need(req, 'cases', 'view')
    return handleEligibility(req.body)
  })

  app.get('/api/mortgage-desk/eligibility', async req => {
    need(req, 'cases', 'view')
    const qObj = (req.query ?? {}) as Record<string, any>
    const normalized = {
      ...qObj,
      firstProperty: qObj.firstProperty !== undefined ? qObj.firstProperty !== 'false' && qObj.firstProperty !== '0' : true,
      offPlan: qObj.offPlan === 'true' || qObj.offPlan === '1',
    }
    return handleEligibility(normalized)
  })

  const handleProposalPost = async (req: any) => {
    need(req, 'cases', 'view')
    const parsed = proposalRequestSchema.parse(req.body ?? {})
    if (parsed.save !== false) {
      need(req, 'proposals', 'create')
    }
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    const proposalInput = buildProposalInputFromRequest(parsed, snap.eibor)
    const options = proposalInput.options

    const proposal = calculateProposal(proposalInput)

    let savedRecord: Record<string, any> | null = null
    if (parsed.save !== false) {
      const okResults = proposal.outcomes
        .filter((o): o is { ok: true; result: BankOptionResult } => Boolean(o && o.ok))
        .map(o => o.result)
      const primaryLoan = okResults[0]?.loanAmountAed ?? Math.round((parsed.propertyValueAed * (options[0]?.financePct ?? 80)) / 100)
      const primaryLtv = parsed.propertyValueAed > 0 ? r2((primaryLoan / parsed.propertyValueAed) * 100) : 80
      const lowestTotal = okResults.length ? Math.min(...okResults.map(r => r.totalCostAed)) : 0
      const bankIds = [0, 1, 2].map(idx => {
        const code = options[idx]?.bankCode
        if (!code) return null
        return (
          q.val<number>(
            `SELECT id FROM banks WHERE (upper(COALESCE(short_name, '')) = ? OR upper(name) LIKE ?) AND deleted_at IS NULL LIMIT 1`,
            code.toUpperCase(),
            `%${code.toUpperCase()}%`,
          ) ?? null
        )
      })
      const entityEmployment = parsed.employment.startsWith('Self') ? 'Self-Employed' : 'Salaried'
      const entityTx =
        parsed.transactionType === 'Buyout' || parsed.transactionType === 'Buyout + Equity'
          ? 'Buyout / Refinance'
          : parsed.transactionType

      savedRecord = createRecord(
        getDef('mortgage_proposals'),
        {
          lead_ref: parsed.leadRef || parsed.permanentRef || null,
          mortgage_case_id: parsed.mortgageCaseId ?? null,
          lead_id: parsed.leadId ?? null,
          party_id: parsed.partyId ?? null,
          client_name: parsed.clientName || 'Mortgage Desk Client',
          advisor_id: req.user!.id,
          property_value_aed: parsed.propertyValueAed,
          loan_amount_aed: primaryLoan,
          ltv_pct: primaryLtv,
          residency: parsed.residency,
          employment: entityEmployment,
          transaction_type: entityTx,
          first_property: parsed.firstProperty,
          blind_bank_mode: parsed.blindBankMode,
          bank_1_id: bankIds[0],
          bank_2_id: bankIds[1],
          bank_3_id: bankIds[2],
          lowest_total_cost_aed: lowestTotal,
          fees_json: proposalInput.fees,
          options_json: proposal.outcomes,
          status: 'Draft',
          notes: parsed.notes ?? '',
        },
        { user: req.user! },
      )
    }

    return {
      ok: true,
      id: savedRecord?.id ?? null,
      proposalNo: savedRecord?.proposal_no ?? null,
      leadRef: savedRecord?.lead_ref ?? parsed.leadRef ?? parsed.permanentRef ?? null,
      savedRecord,
      input: proposalInput,
      proposal,
      eibor: snap.eibor,
    }
  }

  app.post('/api/mortgage-desk/proposal', handleProposalPost)
  app.post('/api/v1/proposals', handleProposalPost)
  app.get('/api/v1/proposals', async req => {
    need(req, 'proposals', 'view')
    return listRecords(getDef('mortgage_proposals'), parseListParams((req.query ?? {}) as Record<string, any>), {
      user: req.user!,
    })
  })

  app.post('/api/mortgage-desk/dbr', async req => {
    need(req, 'cases', 'view')
    const parsed = dbrRequestSchema.parse(req.body ?? {})
    if (!parsed.cards?.length && !parsed.statements?.length) {
      throw bad('Provide credit card limits (cards) or monthly bank statements (statements)')
    }
    const impact = parsed.cards?.length
      ? computeCreditCardDbrImpact(parsed.cards, parsed.stressRatePct, parsed.tenureYears)
      : null
    const cto = parsed.statements?.length ? calculateCtoAndAvgBalance(parsed.statements) : null
    return {
      ok: true,
      impact,
      cto,
      checklist: CREDIT_ANALYST_STATEMENT_CHECKLIST,
    }
  })

  app.get('/api/mortgage-desk/valuations', async req => {
    need(req, 'cases', 'view')
    return listRecords(getDef('case_valuations'), parseListParams((req.query ?? {}) as Record<string, any>), {
      user: req.user!,
    })
  })

  app.post('/api/mortgage-desk/valuations', async (req, reply) => {
    need(req, 'cases', 'create')
    const row = createRecord(getDef('case_valuations'), (req.body ?? {}) as Record<string, any>, {
      user: req.user!,
    })
    return reply.code(201).send({ ok: true, row })
  })
}
