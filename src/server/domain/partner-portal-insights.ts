/**
 * Partner portal: plans, effective terms, dashboard metrics and tools.
 *
 * Privacy rule (unchanged from the original portal): nothing here returns a client's phone,
 * email, income, documents, interest rate or full name. Lender names are returned only when the
 * partner's plan switches the `lender_names` feature on.
 */
import { CASE_STEPS, caseStepFor } from '../../shared/case-steps'
import { q } from '../db'
import { config } from '../config'
import { audit, getDef, type SessionUser } from '../engine'
import { bad, forbidden, fromCents, notFound, nowIso, safeJson, toCents } from '../util'
import { notify, notifyByEmail } from '../notify'
import { resolveBwRole } from '../../shared/bw-staff-access'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { PIPELINE_STAGES, STAGE_ORDER_MAP } from '../../shared/mortgage/workflow'
import type { StageCode } from '../../shared/mortgage/types'
import {
  PARTNER_AUDIENCES,
  PARTNER_FEATURE_KEYS,
  PARTNER_PAYOUT_MODELS,
  audienceIncludes,
  defaultPartnerFeatures,
  estimatePartnerPayout,
  type PartnerFeatureKey,
  type PartnerFeatures,
  type PartnerPayoutModel,
  type PartnerPayoutTerms,
} from '../../shared/partner-features'
import { clampString, dubaiDateString } from '../lib/website-security'
import { receiveEnquiry } from './enquiries'

const STAGE_BY_CODE = new Map(PIPELINE_STAGES.map(s => [s.code, s]))
const DISBURSED_ORDER = STAGE_ORDER_MAP['10_DISBURSAL' as StageCode] ?? 10
const SUBMITTED_ORDER = STAGE_ORDER_MAP['05_SUBMIT' as StageCode] ?? 5
const APPROVED_ORDER = STAGE_ORDER_MAP['06_PRE_APPROVAL' as StageCode] ?? 6
const PENDING_PAYOUT_STATUSES = new Set(['Draft', 'Pending Dual-Owner Approval', 'Approved'])

// ---------------------------------------------------------------- permissions

/** Features, plan assignment, bank updates and resources. */
export function canCustomisePartners(user: SessionUser | null | undefined): boolean {
  if (!user || user.party_id) return false
  return userHasRbacPermission(user, 'pipeline.partners_admin')
}

/** Payout terms (plan numbers, per-partner custom terms): Owners and Office Admin only. */
export function canEditPartnerPayoutTerms(user: SessionUser | null | undefined): boolean {
  if (!user || user.party_id) return false
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

// ---------------------------------------------------------------- effective terms

export interface EffectivePartnerTerms {
  plan: { id: number; name: string; description: string } | null
  terms: PartnerPayoutTerms
  features: PartnerFeatures
  /** Which terms or features are set for this partner only. */
  customised: string[]
}

function asModel(v: unknown): PartnerPayoutModel | null {
  return (PARTNER_PAYOUT_MODELS as readonly string[]).includes(String(v)) ? (v as PartnerPayoutModel) : null
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

export function loadPartnerPlan(planId: unknown): Record<string, any> | null {
  const id = Number(planId)
  if (!Number.isInteger(id) || id <= 0) return null
  return q.get<Record<string, any>>(`SELECT * FROM partner_plans WHERE id = ? AND deleted_at IS NULL`, id) ?? null
}

/**
 * The Active plan marked "Give to New Partners on Approval" that fits this partner type.
 * A plan for one type (agents only, affiliates only) wins over one for both; then the oldest.
 */
export function defaultPlanFor(partnerType: unknown): Record<string, any> | null {
  const type = String(partnerType ?? '')
  const fits = q
    .all<Record<string, any>>(`SELECT * FROM partner_plans WHERE status = 'Active' AND deleted_at IS NULL ORDER BY id ASC`)
    .filter(p => Boolean(p.default_for_new) && audienceIncludes(p.audience, type))
  return fits.find(p => p.audience !== PARTNER_AUDIENCES[0]) ?? fits[0] ?? null
}

export function planTerms(plan: Record<string, any>): PartnerPayoutTerms {
  return {
    payoutModel: asModel(plan.payout_model) ?? 'Share of Betterway fee',
    splitPct: num(plan.split_pct),
    loanPct: num(plan.loan_pct),
    flatFeeAed: fromCents(plan.flat_fee_aed),
    payoutDays: Math.max(1, num(plan.payout_days, 30)),
    boostAfterCases: Math.max(0, num(plan.boost_after_cases)),
    boostSplitPct: num(plan.boost_split_pct),
    inviteBonusAed: fromCents(plan.invite_bonus_aed),
  }
}

export function planFeatures(plan: Record<string, any> | null): PartnerFeatures {
  const out = defaultPartnerFeatures()
  if (!plan) return out
  for (const key of PARTNER_FEATURE_KEYS) {
    const v = plan[`feature_${key}`]
    if (v !== null && v !== undefined) out[key] = Boolean(v)
  }
  return out
}

export function resolvePartnerTerms(partner: Record<string, any>): EffectivePartnerTerms {
  const plan = loadPartnerPlan(partner.plan_id)
  // Without a plan a partner keeps the terms they joined on: a share of the fee at their agreed split.
  const terms: PartnerPayoutTerms = plan
    ? planTerms(plan)
    : {
        payoutModel: 'Share of Betterway fee',
        splitPct: num(partner.default_split_pct, 20),
        loanPct: 0,
        flatFeeAed: 0,
        payoutDays: 30,
        boostAfterCases: 0,
        boostSplitPct: 0,
        inviteBonusAed: 0,
      }
  const features = planFeatures(plan)
  const customised: string[] = []

  const model = asModel(partner.custom_payout_model)
  if (model) {
    terms.payoutModel = model
    customised.push('payoutModel')
  }
  if (partner.custom_split_pct !== null && partner.custom_split_pct !== undefined) {
    terms.splitPct = num(partner.custom_split_pct)
    customised.push('splitPct')
  }
  if (partner.custom_loan_pct !== null && partner.custom_loan_pct !== undefined) {
    terms.loanPct = num(partner.custom_loan_pct)
    customised.push('loanPct')
  }
  if (partner.custom_flat_fee_aed !== null && partner.custom_flat_fee_aed !== undefined) {
    terms.flatFeeAed = fromCents(partner.custom_flat_fee_aed)
    customised.push('flatFeeAed')
  }
  if (partner.custom_payout_days !== null && partner.custom_payout_days !== undefined) {
    terms.payoutDays = Math.max(1, num(partner.custom_payout_days, 30))
    customised.push('payoutDays')
  }
  const overrides = safeJson<Record<string, unknown>>(partner.feature_overrides_json, {}) || {}
  for (const key of PARTNER_FEATURE_KEYS) {
    if (typeof overrides[key] === 'boolean') {
      features[key] = overrides[key] as boolean
      customised.push(`feature:${key}`)
    }
  }

  return {
    plan: plan ? { id: plan.id, name: String(plan.name), description: String(plan.description || '') } : null,
    terms,
    features,
    customised,
  }
}

/** The split stored on a new referral: the share of Betterway's fee under the partner's current terms. */
export function effectiveSplitPct(partner: Record<string, any>): number {
  const { terms } = resolvePartnerTerms(partner)
  return terms.payoutModel === 'Share of Betterway fee' ? terms.splitPct : 0
}

// ---------------------------------------------------------------- the partner's book

interface BookEntry {
  key: string
  ref: string
  clientFirstName: string
  stageCode: string
  stageOrder: number
  submittedAt: string
  updatedAt: string
  loanAed: number | null
  disbursedAt: string | null
  closed: boolean
  source: 'Referral form' | 'Client link' | 'Case'
  referralId: number | null
  mortgageCaseId: number | null
  /** Private: shown only with the lender_names feature. */
  bankName: string | null
  /** Private: used only to estimate the partner's payout. */
  betterwayFeeAed: number | null
  advisorUserId: number | null
}

const CLOSED_LEAD = /lost|disqualif|junk|spam|duplicate|closed|not interested/i

function firstName(name: unknown): string {
  return String(name || 'Client').trim().split(/\s+/)[0] || 'Client'
}

function orderOf(code: unknown): number {
  if (!code) return 1
  return STAGE_ORDER_MAP[String(code) as StageCode] ?? 1
}

function codeForOrder(order: number): string {
  return PIPELINE_STAGES.find(s => s.order === order)?.code ?? '01_ENQUIRY'
}

function upper(v: unknown): string {
  return String(v || '').trim().toUpperCase()
}

function laterOf(a: string, b: string | null | undefined): string {
  if (!b) return a
  return String(b) > String(a) ? String(b) : a
}

function pickBank(bankLogins: Array<Record<string, any>>): string | null {
  const won = bankLogins.find(b => /disburs|fol|final|approv|valuation/i.test(String(b.status || '')))
  const last = won ?? bankLogins[bankLogins.length - 1]
  return last?.bankName ? String(last.bankName) : null
}

export function collectPartnerBook(partner: Record<string, any>): BookEntry[] {
  const code = upper(partner.partner_code)
  const book = new Map<string, BookEntry>()
  const aliases = new Map<string, string>()
  const find = (...refs: unknown[]): BookEntry | undefined => {
    for (const r of refs) {
      const k = upper(r)
      if (!k) continue
      const hit = book.get(k) ?? book.get(aliases.get(k) || '')
      if (hit) return hit
    }
    return undefined
  }
  const add = (e: BookEntry, ...alias: unknown[]) => {
    book.set(e.key, e)
    for (const a of alias) if (upper(a)) aliases.set(upper(a), e.key)
  }
  const raise = (e: BookEntry, code: unknown) => {
    const o = orderOf(code)
    if (o > e.stageOrder) {
      e.stageOrder = o
      e.stageCode = String(code)
    }
  }

  // 1. Referrals sent from the portal.
  const referrals = q.all<Record<string, any>>(
    `SELECT r.id, r.referral_no, r.client_name, r.pipeline_stage, r.est_loan_aed, r.status, r.mortgage_case_id,
            r.created_at, r.updated_at, l.lead_no, l.owner_id, l.status AS lead_status
     FROM partner_referrals r LEFT JOIN leads l ON l.id = r.lead_id
     WHERE r.partner_agency_id = ? AND r.deleted_at IS NULL`,
    partner.id,
  )
  for (const r of referrals) {
    const ref = r.lead_no || r.referral_no
    const loan = fromCents(r.est_loan_aed)
    add(
      {
        key: upper(ref),
        ref,
        clientFirstName: firstName(r.client_name),
        stageCode: r.pipeline_stage || '01_ENQUIRY',
        stageOrder: orderOf(r.pipeline_stage),
        submittedAt: r.created_at,
        updatedAt: r.updated_at || r.created_at,
        loanAed: loan > 0 ? loan : null,
        disbursedAt: null,
        closed: r.status === 'Declined' || CLOSED_LEAD.test(String(r.lead_status || '')),
        source: 'Referral form',
        referralId: r.id,
        mortgageCaseId: r.mortgage_case_id ?? null,
        bankName: null,
        betterwayFeeAed: null,
        advisorUserId: r.owner_id ?? null,
      },
      r.referral_no,
    )
  }

  // 2. Clients who arrived through the partner's website link.
  const leads = q.all<Record<string, any>>(
    `SELECT id, lead_no, company, status, owner_id, est_value, created_at, updated_at
     FROM leads WHERE upper(COALESCE(partner_ref, '')) = ? AND deleted_at IS NULL`,
    code,
  )
  for (const l of leads) {
    const hit = find(l.lead_no)
    if (hit) {
      hit.advisorUserId = hit.advisorUserId ?? l.owner_id ?? null
      if (CLOSED_LEAD.test(String(l.status || ''))) hit.closed = true
      continue
    }
    const loan = fromCents(l.est_value)
    add({
      key: upper(l.lead_no),
      ref: l.lead_no,
      clientFirstName: firstName(l.company),
      stageCode: '01_ENQUIRY',
      stageOrder: 1,
      submittedAt: l.created_at,
      updatedAt: l.updated_at || l.created_at,
      loanAed: loan > 0 ? loan : null,
      disbursedAt: null,
      closed: CLOSED_LEAD.test(String(l.status || '')),
      source: 'Client link',
      referralId: null,
      mortgageCaseId: null,
      bankName: null,
      betterwayFeeAed: null,
      advisorUserId: l.owner_id ?? null,
    })
  }

  // 3. Case logins attributed to the partner.
  const cases = q.all<Record<string, any>>(
    `SELECT ref_id, permanent_ref, pipeline_stage, main_applicant_json, property_details_json, stage_history_json,
            bank_logins_json, created_at, updated_at
     FROM case_logins WHERE upper(COALESCE(partner_ref, '')) = ? AND deleted_at IS NULL`,
    code,
  )
  for (const c of cases) {
    const details = safeJson<Record<string, any>>(c.property_details_json, {}) || {}
    const history = safeJson<Array<Record<string, any>>>(c.stage_history_json, []) || []
    const banks = safeJson<Array<Record<string, any>>>(c.bank_logins_json, []) || []
    const applicant = safeJson<Record<string, any>>(c.main_applicant_json, {}) || {}
    let e = find(c.ref_id, c.permanent_ref)
    if (!e) {
      e = {
        key: upper(c.ref_id),
        ref: c.ref_id,
        clientFirstName: firstName(applicant.fullName),
        stageCode: '01_ENQUIRY',
        stageOrder: 1,
        submittedAt: c.created_at,
        updatedAt: c.updated_at || c.created_at,
        loanAed: null,
        disbursedAt: null,
        closed: false,
        source: 'Case',
        referralId: null,
        mortgageCaseId: null,
        bankName: null,
        betterwayFeeAed: null,
        advisorUserId: null,
      }
      add(e, c.permanent_ref)
    } else if (upper(c.permanent_ref)) {
      aliases.set(upper(c.permanent_ref), e.key)
    }
    raise(e, c.pipeline_stage)
    e.updatedAt = laterOf(e.updatedAt, c.updated_at)
    const loan = num(details.requestedLoanAed)
    if (loan > 0) e.loanAed = loan
    const disbursal = history.find(h => orderOf(h.stage) >= DISBURSED_ORDER)
    if (disbursal?.updatedAt) e.disbursedAt = e.disbursedAt ?? String(disbursal.updatedAt)
    e.bankName = pickBank(banks) ?? e.bankName
  }

  // 4. Mortgage cases: attributed to the partner, or matching a reference above.
  const keys = [...book.keys(), ...aliases.keys()]
  const caseIds = [...book.values()].map(e => e.mortgageCaseId).filter((v): v is number => Number.isInteger(v))
  const params: unknown[] = [partner.id]
  let where = 'm.partner_agency_id = ?'
  if (keys.length) {
    const ph = keys.map(() => '?').join(',')
    where += ` OR upper(COALESCE(m.permanent_ref, '')) IN (${ph}) OR upper(COALESCE(m.case_no, '')) IN (${ph})`
    params.push(...keys, ...keys)
  }
  if (caseIds.length) {
    where += ` OR m.id IN (${caseIds.map(() => '?').join(',')})`
    params.push(...caseIds)
  }
  const mortgages = q.all<Record<string, any>>(
    `SELECT m.id, m.case_no, m.permanent_ref, m.client_name, m.stage, m.loan_amount_aed, m.gross_commission_aed,
            m.disbursed_date, m.advisor_id, m.created_at, m.updated_at, b.name AS bank_name
     FROM mortgage_cases m LEFT JOIN banks b ON b.id = m.bank_id
     WHERE m.deleted_at IS NULL AND (${where})`,
    ...params,
  )
  for (const m of mortgages) {
    let e = [...book.values()].find(x => x.mortgageCaseId === m.id) ?? find(m.permanent_ref, m.case_no)
    if (!e) {
      e = {
        key: upper(m.permanent_ref || m.case_no),
        ref: m.permanent_ref || m.case_no,
        clientFirstName: firstName(m.client_name),
        stageCode: '01_ENQUIRY',
        stageOrder: 1,
        submittedAt: m.created_at,
        updatedAt: m.updated_at || m.created_at,
        loanAed: null,
        disbursedAt: null,
        closed: false,
        source: 'Case',
        referralId: null,
        mortgageCaseId: m.id,
        bankName: null,
        betterwayFeeAed: null,
        advisorUserId: null,
      }
      add(e, m.case_no)
    }
    e.mortgageCaseId = m.id
    raise(e, m.stage)
    e.updatedAt = laterOf(e.updatedAt, m.updated_at)
    const loan = fromCents(m.loan_amount_aed)
    if (loan > 0) e.loanAed = loan
    const fee = fromCents(m.gross_commission_aed)
    if (fee > 0) e.betterwayFeeAed = fee
    if (m.disbursed_date) e.disbursedAt = String(m.disbursed_date)
    if (m.bank_name) e.bankName = String(m.bank_name)
    e.advisorUserId = m.advisor_id ?? e.advisorUserId
  }

  for (const e of book.values()) {
    e.stageCode = e.stageOrder > 1 && !STAGE_BY_CODE.has(e.stageCode as StageCode) ? codeForOrder(e.stageOrder) : e.stageCode
    if (e.stageOrder >= DISBURSED_ORDER) {
      e.closed = false
      e.disbursedAt = e.disbursedAt ?? e.updatedAt
    }
  }
  return [...book.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

// ---------------------------------------------------------------- payouts

interface PayoutRow {
  id: number
  payoutNo: string
  referralId: number | null
  mortgageCaseId: number | null
  amountAed: number
  vatAmountAed: number
  totalAed: number
  status: string
  payoutDate: string | null
  bankRef: string | null
  createdAt: string
}

function loadPayouts(partnerId: number): PayoutRow[] {
  return q
    .all<Record<string, any>>(
      `SELECT id, payout_no, referral_id, mortgage_case_id, amount_aed, vat_amount_aed, total_aed, status,
              payout_date, bank_ref, created_at
       FROM partner_payouts WHERE partner_agency_id = ? AND deleted_at IS NULL ORDER BY id DESC`,
      partnerId,
    )
    .map(p => ({
      id: p.id,
      payoutNo: p.payout_no,
      referralId: p.referral_id ?? null,
      mortgageCaseId: p.mortgage_case_id ?? null,
      amountAed: fromCents(p.amount_aed),
      vatAmountAed: fromCents(p.vat_amount_aed),
      totalAed: fromCents(p.total_aed || p.amount_aed),
      status: p.status,
      payoutDate: p.payout_date ?? null,
      bankRef: p.bank_ref ?? null,
      createdAt: p.created_at,
    }))
}

function payoutsFor(e: BookEntry, payouts: PayoutRow[]): PayoutRow[] {
  return payouts.filter(
    p => (e.referralId && p.referralId === e.referralId) || (e.mortgageCaseId && p.mortgageCaseId === e.mortgageCaseId),
  )
}

function addDays(iso: string, days: number): string {
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00Z')
  if (Number.isNaN(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function bonusTierReached(terms: PartnerPayoutTerms, book: BookEntry[], year: string): boolean {
  if (!(terms.boostAfterCases > 0)) return false
  const count = book.filter(e => e.stageOrder >= DISBURSED_ORDER && String(e.disbursedAt || '').startsWith(year)).length
  return count >= terms.boostAfterCases
}

type PayoutState = 'Paid' | 'Processing' | 'Due' | 'After disbursal' | 'Not payable'

function payoutStateFor(e: BookEntry, linked: PayoutRow[]): PayoutState {
  if (linked.some(p => p.status === 'Paid')) return 'Paid'
  if (linked.some(p => PENDING_PAYOUT_STATUSES.has(p.status))) return 'Processing'
  if (e.closed) return 'Not payable'
  if (e.stageOrder >= DISBURSED_ORDER) return 'Due'
  return 'After disbursal'
}

// ---------------------------------------------------------------- stage buckets for partners

function bucketFor(e: BookEntry) {
  if (e.closed) return { key: 'closed', label: 'Closed', next: 'This case did not go ahead.' }
  return caseStepFor(e.stageOrder)
}

// ---------------------------------------------------------------- dashboard

export type InsightPeriod = 'ytd' | '12m' | 'all'

function periodStart(period: InsightPeriod, today: string): string {
  if (period === 'all') return '0000-00-00'
  if (period === '12m') return addDays(today, -365)
  return `${today.slice(0, 4)}-01-01`
}

function monthKeys(period: InsightPeriod, today: string): string[] {
  const [y, m] = today.split('-').map(Number)
  const count = period === 'ytd' ? m : 12
  const out: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1))
    out.push(d.toISOString().slice(0, 7))
  }
  return out
}

function sum(values: number[]): number {
  return Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100
}

export function buildPartnerInsights(partner: Record<string, any>, period: InsightPeriod = 'ytd') {
  const today = dubaiDateString()
  const from = periodStart(period, today)
  const inPeriod = (d: string | null | undefined) => Boolean(d) && String(d).slice(0, 10) >= from
  const eff = resolvePartnerTerms(partner)
  const book = collectPartnerBook(partner)
  const payouts = loadPayouts(partner.id)
  const year = today.slice(0, 4)
  const tier = bonusTierReached(eff.terms, book, year)

  const disbursedInPeriod = book.filter(e => e.stageOrder >= DISBURSED_ORDER && inPeriod(e.disbursedAt))
  const cohort = book.filter(e => inPeriod(e.submittedAt))
  const visible = book.filter(e => inPeriod(e.submittedAt) || inPeriod(e.disbursedAt))

  const estimateFor = (e: BookEntry) =>
    estimatePartnerPayout(eff.terms, { loanAed: e.loanAed, betterwayFeeAed: e.betterwayFeeAed, bonusTier: tier })

  const paidInPeriod = payouts.filter(p => p.status === 'Paid' && inPeriod(p.payoutDate || p.createdAt))
  const processing = payouts.filter(p => PENDING_PAYOUT_STATUSES.has(p.status))
  const awaiting = book.filter(e => payoutStateFor(e, payoutsFor(e, payouts)) === 'Due')
  const awaitingEstimates = awaiting.map(estimateFor)

  const distribution = [...CASE_STEPS.map(b => ({ key: b.key, label: b.label })), { key: 'closed', label: 'Closed' }].map(b => {
    const count = visible.filter(e => bucketFor(e).key === b.key).length
    return { ...b, count, pct: visible.length ? Math.round((count / visible.length) * 1000) / 10 : 0 }
  })

  const months = monthKeys(period, today).map(month => {
    const referred = book.filter(e => String(e.submittedAt || '').startsWith(month)).length
    const disbursed = book.filter(e => e.stageOrder >= DISBURSED_ORDER && String(e.disbursedAt || '').startsWith(month))
    return {
      month,
      referred,
      disbursed: disbursed.length,
      gmvAed: sum(disbursed.map(e => e.loanAed || 0)),
      paidAed: sum(payouts.filter(p => p.status === 'Paid' && String(p.payoutDate || p.createdAt).startsWith(month)).map(p => p.totalAed)),
    }
  })

  const daysToDisburse = disbursedInPeriod
    .map(e => (Date.parse(String(e.disbursedAt)) - Date.parse(String(e.submittedAt))) / 86_400_000)
    .filter(d => Number.isFinite(d) && d >= 0)

  const funnel = {
    referred: cohort.length,
    submitted: cohort.filter(e => e.stageOrder >= SUBMITTED_ORDER).length,
    approved: cohort.filter(e => e.stageOrder >= APPROVED_ORDER).length,
    disbursed: cohort.filter(e => e.stageOrder >= DISBURSED_ORDER).length,
  }

  let byBank: Array<{ bank: string; cases: number; gmvAed: number; payoutsAed: number }> | null = null
  if (eff.features.lender_names) {
    const groups = new Map<string, BookEntry[]>()
    for (const e of disbursedInPeriod) {
      const k = e.bankName || 'Bank to be confirmed'
      groups.set(k, [...(groups.get(k) || []), e])
    }
    byBank = [...groups.entries()]
      .map(([bank, list]) => ({
        bank,
        cases: list.length,
        gmvAed: sum(list.map(e => e.loanAed || 0)),
        payoutsAed: sum(list.flatMap(e => payoutsFor(e, payouts).filter(p => p.status === 'Paid').map(p => p.totalAed))),
      }))
      .sort((a, b) => b.gmvAed - a.gmvAed)
  }

  const disbursedThisYear = book.filter(e => e.stageOrder >= DISBURSED_ORDER && String(e.disbursedAt || '').startsWith(year)).length

  return {
    period: { key: period, from: from === '0000-00-00' ? null : from, to: today },
    plan: eff.plan,
    terms: eff.terms,
    features: eff.features,
    revenue: {
      paidAed: sum(paidInPeriod.map(p => p.totalAed)),
      processingAed: sum(processing.map(p => p.totalAed)),
      expectedAed: sum(awaitingEstimates.map(v => v ?? 0)),
      expectedUnknownCount: awaitingEstimates.filter(v => v === null).length,
      gmvAed: sum(disbursedInPeriod.map(e => e.loanAed || 0)),
    },
    byBank,
    distribution: { total: visible.length, buckets: distribution },
    months,
    funnel,
    keyMetrics: {
      clientsReferred: cohort.length,
      activeCases: book.filter(e => !e.closed && e.stageOrder < DISBURSED_ORDER).length,
      disbursedCases: disbursedInPeriod.length,
      conversionPct: funnel.referred ? Math.round((funnel.disbursed / funnel.referred) * 1000) / 10 : 0,
      avgDaysToDisbursal: daysToDisburse.length ? Math.round(sum(daysToDisburse) / daysToDisburse.length) : null,
      avgLoanAed: disbursedInPeriod.length ? Math.round(sum(disbursedInPeriod.map(e => e.loanAed || 0)) / disbursedInPeriod.length) : null,
    },
    tier:
      eff.terms.boostAfterCases > 0
        ? {
            target: eff.terms.boostAfterCases,
            disbursedThisYear,
            reached: disbursedThisYear >= eff.terms.boostAfterCases,
            remaining: Math.max(0, eff.terms.boostAfterCases - disbursedThisYear),
            extraSplitPct: eff.terms.boostSplitPct,
          }
        : null,
    recent: book.slice(0, 5).map(e => clientView(e, payouts, eff, tier)),
  }
}

// ---------------------------------------------------------------- clients and payouts

function clientView(e: BookEntry, payouts: PayoutRow[], eff: EffectivePartnerTerms, tier: boolean) {
  const linked = payoutsFor(e, payouts)
  const state = payoutStateFor(e, linked)
  const bucket = bucketFor(e)
  const stageDef = STAGE_BY_CODE.get(e.stageCode as StageCode)
  return {
    ref: e.ref,
    clientFirstName: e.clientFirstName,
    stage: e.closed ? 'Closed' : stageDef?.label || 'In progress',
    step: e.stageOrder,
    totalSteps: PIPELINE_STAGES.length,
    milestone: bucket.label,
    milestoneKey: bucket.key,
    nextStep: bucket.next,
    source: e.source,
    submittedAt: e.submittedAt,
    updatedAt: e.updatedAt,
    disbursedAt: e.stageOrder >= DISBURSED_ORDER ? e.disbursedAt : null,
    loanAed: e.loanAed,
    payoutState: state,
    expectedPayoutAed:
      state === 'Not payable'
        ? null
        : estimatePartnerPayout(eff.terms, { loanAed: e.loanAed, betterwayFeeAed: e.betterwayFeeAed, bonusTier: tier }),
    paidAed: sum(linked.filter(p => p.status === 'Paid').map(p => p.totalAed)),
    payoutDueOn: state === 'Due' && e.disbursedAt ? addDays(e.disbursedAt, eff.terms.payoutDays) : null,
    ...(eff.features.lender_names ? { bankName: e.bankName } : {}),
  }
}

export function listPartnerClients(partner: Record<string, any>) {
  const eff = resolvePartnerTerms(partner)
  const book = collectPartnerBook(partner)
  const payouts = loadPayouts(partner.id)
  const tier = bonusTierReached(eff.terms, book, dubaiDateString().slice(0, 4))
  return { clients: book.map(e => clientView(e, payouts, eff, tier)) }
}

export function listPartnerPayouts(partner: Record<string, any>) {
  const eff = resolvePartnerTerms(partner)
  const book = collectPartnerBook(partner)
  const payouts = loadPayouts(partner.id)
  const tier = bonusTierReached(eff.terms, book, dubaiDateString().slice(0, 4))
  const upcoming = book
    .filter(e => payoutStateFor(e, payoutsFor(e, payouts)) === 'Due')
    .map(e => clientView(e, payouts, eff, tier))
    .sort((a, b) => String(a.payoutDueOn).localeCompare(String(b.payoutDueOn)))
  const ibanOk = /^AE\d{21}$/.test(String(partner.corporate_iban || '').replace(/\s+/g, '').toUpperCase())
  return {
    terms: eff.terms,
    summary: {
      paidAed: sum(payouts.filter(p => p.status === 'Paid').map(p => p.totalAed)),
      processingAed: sum(payouts.filter(p => PENDING_PAYOUT_STATUSES.has(p.status)).map(p => p.totalAed)),
      expectedAed: sum(upcoming.map(u => u.expectedPayoutAed ?? 0)),
    },
    upcoming,
    payouts: payouts.map(p => ({
      id: p.id,
      payoutNo: p.payoutNo,
      amountAed: p.amountAed,
      vatAmountAed: p.vatAmountAed,
      totalAed: p.totalAed,
      status: p.status === 'Pending Dual-Owner Approval' ? 'Being approved' : p.status,
      payoutDate: p.payoutDate,
      bankRef: p.bankRef,
      createdAt: p.createdAt,
    })),
    // Betterway pays partners to a company bank account only (corporate payout rule).
    readiness: [
      { key: 'agreement', label: 'Partner agreement accepted', done: partner.status === 'Approved' },
      { key: 'licence', label: 'Company trade licence on file', done: Boolean(String(partner.trade_license || '').trim()) },
      { key: 'iban', label: 'Company bank account (UAE IBAN) on file', done: ibanOk },
      ...(partner.vat_registered
        ? [{ key: 'trn', label: 'VAT registration number (TRN) on file', done: /^\d{15}$/.test(String(partner.trn || '')) }]
        : []),
    ],
  }
}

/** What the partner portal compares every few seconds to know that something moved and what to tell the partner. */
export function partnerPulse(partner: Record<string, any>) {
  const { features } = resolvePartnerTerms(partner)
  const thread = q.val<number>(`SELECT id FROM enquiry_threads WHERE thread_key = ?`, `partner:${partner.id}`)
  const last = thread
    ? q.get<Record<string, any>>(`SELECT id, author_name, body FROM enquiry_messages WHERE thread_id = ? AND direction = 'out' ORDER BY id DESC LIMIT 1`, thread)
    : undefined
  return {
    message: last ? { id: Number(last.id), author: String(last.author_name || 'Betterway'), body: String(last.body).slice(0, 400) } : null,
    clients: features.clients
      ? collectPartnerBook(partner).map(e => {
          const b = bucketFor(e)
          return { ref: e.ref, name: e.clientFirstName, step: b.key, label: b.label, next: b.next }
        })
      : [],
    payouts: features.payouts ? loadPayouts(partner.id).map(p => ({ id: p.id, no: p.payoutNo, status: p.status, totalAed: p.totalAed })) : [],
    updates: features.bank_updates ? listPartnerUpdates(partner).updates.slice(0, 10).map(u => ({ id: u.id, title: u.title })) : [],
  }
}

// ---------------------------------------------------------------- tools

export function listPartnerUpdates(partner: Record<string, any>) {
  const rows = q.all<Record<string, any>>(
    `SELECT id, title, category, bank_name, body, link_url, audience, pinned, published_on, created_at
     FROM partner_announcements WHERE status = 'Published' AND deleted_at IS NULL
     ORDER BY pinned DESC, COALESCE(published_on, created_at) DESC, id DESC LIMIT 100`,
  )
  return {
    updates: rows
      .filter(r => audienceIncludes(r.audience, partner.partner_type))
      .slice(0, 50)
      .map(r => ({
        id: r.id,
        title: r.title,
        category: r.category,
        bankName: r.bank_name || null,
        body: r.body,
        linkUrl: r.link_url || null,
        pinned: Boolean(r.pinned),
        date: r.published_on || String(r.created_at || '').slice(0, 10),
      })),
  }
}

export function listPartnerResources(partner: Record<string, any>, kind: 'Documents centre' | 'Tutorials') {
  const rows = q.all<Record<string, any>>(
    `SELECT id, title, category, description, url, duration_min, audience
     FROM partner_resources WHERE status = 'Published' AND kind = ? AND deleted_at IS NULL
     ORDER BY sort_order ASC, id ASC LIMIT 200`,
    kind,
  )
  return {
    resources: rows
      .filter(r => audienceIncludes(r.audience, partner.partner_type))
      .map(r => ({
        id: r.id,
        title: r.title,
        category: r.category,
        description: r.description || '',
        url: r.url,
        durationMin: r.duration_min ?? null,
      })),
  }
}

export function buildReferAndEarn(partner: Record<string, any>) {
  const eff = resolvePartnerTerms(partner)
  const invited = q.all<Record<string, any>>(
    `SELECT id, partner_code, partner_type, contact_name, company_name, status, created_at
     FROM partner_agencies WHERE invited_by_partner_id = ? AND deleted_at IS NULL ORDER BY id DESC`,
    partner.id,
  )
  const qualified = (row: Record<string, any>) =>
    Boolean(
      q.get(
        `SELECT 1 AS ok FROM mortgage_cases WHERE partner_agency_id = ? AND stage >= '10' AND deleted_at IS NULL LIMIT 1`,
        row.id,
      ) ||
        q.get(
          `SELECT 1 AS ok FROM case_logins WHERE upper(COALESCE(partner_ref, '')) = ? AND pipeline_stage >= '10' AND deleted_at IS NULL LIMIT 1`,
          upper(row.partner_code),
        ),
    )
  const list = invited.map(r => {
    const ok = qualified(r)
    return {
      name: r.partner_type === 'Affiliate' ? firstName(r.contact_name) : String(r.company_name || firstName(r.contact_name)),
      partnerType: r.partner_type || 'RERA Agent',
      status: r.status === 'Approved' ? 'Active' : r.status === 'Pending Approval' ? 'Applied' : 'Not active',
      joinedAt: r.created_at,
      firstCaseDisbursed: ok,
    }
  })
  const code = encodeURIComponent(String(partner.partner_code))
  return {
    inviteCode: partner.partner_code,
    inviteLink: `${config.hubUrl}/?for=partner&do=apply&invite=${code}`,
    bonusAed: eff.terms.inviteBonusAed,
    invited: list,
    earnedAed: sum(list.filter(i => i.firstCaseDisbursed).map(() => eff.terms.inviteBonusAed)),
  }
}

export function partnerClientLink(partner: Record<string, any>) {
  return `${config.hubUrl}/?for=client&do=apply&ref=${encodeURIComponent(String(partner.partner_code))}`
}

export function partnerContact(partner: Record<string, any>) {
  const id = Number(partner.account_manager_id)
  if (!Number.isInteger(id) || id <= 0) return null
  const u = q.get<Record<string, any>>(
    `SELECT name, email, phone, designation FROM users WHERE id = ? AND deleted_at IS NULL`,
    id,
  )
  if (!u) return null
  return { name: u.name, email: u.email || null, phone: u.phone || null, title: u.designation || 'Partner manager' }
}

/** A partner asks the Betterway team for news on one of their clients. Goes to the adviser and partner manager. */
export function requestPartnerCaseUpdate(partner: Record<string, any>, ref: string, message?: string) {
  const eff = resolvePartnerTerms(partner)
  if (!eff.features.update_requests) throw forbidden('Update requests are not part of your plan')
  const book = collectPartnerBook(partner)
  const entry = book.find(e => e.key === upper(ref))
  if (!entry) throw notFound('No client with that reference in your account')
  const note = clampString(message ?? '', 500)
  const title = `Partner asks for an update · ${entry.ref}`
  const body = `${partner.company_name} (${partner.partner_code}) asked about ${entry.clientFirstName}.${note ? ` Note: ${note}` : ''}`
  const day = dubaiDateString()
  const notified = new Set<number>()
  for (const uid of [entry.advisorUserId, Number(partner.account_manager_id) || null]) {
    if (uid && !notified.has(uid)) {
      notify(uid, title, body, `/partners/${partner.id}`, 'approval', `partner-update:${partner.id}:${entry.key}:${day}:${uid}`)
      notified.add(uid)
    }
  }
  if (!notified.size) {
    notifyByEmail(
      'manager@betterwaymortgages.ae',
      title,
      body,
      `/partners/${partner.id}`,
      'approval',
      `partner-update:${partner.id}:${entry.key}:${day}`,
    )
  }
  receiveEnquiry({
    key: `partner:${partner.id}`, source: 'partner_message', subject: String(partner.company_name || ''), name: partner.contact_name || partner.company_name,
    phone: partner.phone, email: partner.email, partnerId: Number(partner.id), alreadyTold: notified,
    message: `Asked for an update on ${entry.ref} (${entry.clientFirstName}).${note ? ` ${note}` : ''}`,
  })
  return { ok: true, ref: entry.ref, sentAt: nowIso() }
}

// ---------------------------------------------------------------- admin: per-partner customisation

export interface PartnerTermsInput {
  planId?: number | null
  accountManagerId?: number | null
  features?: Partial<Record<PartnerFeatureKey, boolean | null>>
  custom?: {
    payoutModel?: PartnerPayoutModel | null
    splitPct?: number | null
    loanPct?: number | null
    flatFeeAed?: number | null
    payoutDays?: number | null
  }
}

export function partnerTermsForStaff(partner: Record<string, any>) {
  const eff = resolvePartnerTerms(partner)
  return {
    planId: partner.plan_id ?? null,
    accountManagerId: partner.account_manager_id ?? null,
    custom: {
      payoutModel: asModel(partner.custom_payout_model),
      splitPct: partner.custom_split_pct ?? null,
      loanPct: partner.custom_loan_pct ?? null,
      flatFeeAed: partner.custom_flat_fee_aed === null || partner.custom_flat_fee_aed === undefined ? null : fromCents(partner.custom_flat_fee_aed),
      payoutDays: partner.custom_payout_days ?? null,
    },
    featureOverrides: safeJson<Record<string, boolean>>(partner.feature_overrides_json, {}) || {},
    effective: eff,
  }
}

function sameNullable(a: unknown, b: unknown): boolean {
  const n = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(Number(v)))
  return n(a) === n(b)
}

export function updatePartnerTerms(actor: SessionUser, partnerId: number, input: PartnerTermsInput) {
  if (!canCustomisePartners(actor)) throw forbidden('Only partner administrators can customise partner accounts')
  const row = q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, partnerId)
  if (!row) throw notFound('Partner not found')

  const sets: string[] = []
  const vals: unknown[] = []
  const set = (col: string, v: unknown) => {
    sets.push(`${col} = ?`)
    vals.push(v)
  }

  if (input.planId !== undefined && !sameNullable(input.planId, row.plan_id)) {
    if (!canEditPartnerPayoutTerms(actor)) throw forbidden('Only Owners or Office Admin can change a partner\u2019s plan')
    if (input.planId !== null) {
      const plan = loadPartnerPlan(input.planId)
      if (!plan) throw bad('Plan not found')
      if (plan.status === 'Archived') throw bad('That plan is archived')
      if (!audienceIncludes(plan.audience, row.partner_type)) throw bad(`That plan is for ${String(plan.audience).toLowerCase()}`)
    }
    set('plan_id', input.planId)
  }

  if (input.accountManagerId !== undefined && !sameNullable(input.accountManagerId, row.account_manager_id)) {
    if (input.accountManagerId !== null) {
      const u = q.get(`SELECT id FROM users WHERE id = ? AND deleted_at IS NULL AND party_id IS NULL`, input.accountManagerId)
      if (!u) throw bad('Betterway contact not found')
    }
    set('account_manager_id', input.accountManagerId)
  }

  if (input.custom) {
    const c = input.custom
    const changes: Array<[string, unknown, unknown]> = []
    if (c.payoutModel !== undefined) {
      if (c.payoutModel !== null && !asModel(c.payoutModel)) throw bad('Unknown payout model')
      if ((c.payoutModel ?? null) !== (asModel(row.custom_payout_model) ?? null)) changes.push(['custom_payout_model', c.payoutModel, null])
    }
    const numeric: Array<[keyof NonNullable<PartnerTermsInput['custom']>, string, number, number]> = [
      ['splitPct', 'custom_split_pct', 0, 100],
      ['loanPct', 'custom_loan_pct', 0, 5],
      ['payoutDays', 'custom_payout_days', 1, 180],
    ]
    for (const [key, col, min, max] of numeric) {
      const v = c[key] as number | null | undefined
      if (v === undefined) continue
      if (v !== null && (!Number.isFinite(Number(v)) || Number(v) < min || Number(v) > max)) {
        throw bad(`${key} must be between ${min} and ${max}`)
      }
      if (!sameNullable(v, row[col])) changes.push([col, v === null ? null : key === 'payoutDays' ? Math.round(Number(v)) : Number(v), null])
    }
    if (c.flatFeeAed !== undefined) {
      if (c.flatFeeAed !== null && (!Number.isFinite(Number(c.flatFeeAed)) || Number(c.flatFeeAed) < 0 || Number(c.flatFeeAed) > 1_000_000)) {
        throw bad('Flat fee must be between AED 0 and AED 1,000,000')
      }
      const cents = c.flatFeeAed === null ? null : toCents(c.flatFeeAed)
      if (!sameNullable(cents, row.custom_flat_fee_aed)) changes.push(['custom_flat_fee_aed', cents, null])
    }
    if (changes.length && !canEditPartnerPayoutTerms(actor)) {
      throw forbidden('Only Owners or Office Admin can change payout terms')
    }
    for (const [col, v] of changes) set(col, v)
  }

  if (input.features) {
    const current = safeJson<Record<string, boolean>>(row.feature_overrides_json, {}) || {}
    const next: Record<string, boolean> = { ...current }
    for (const [key, v] of Object.entries(input.features)) {
      if (!(PARTNER_FEATURE_KEYS as string[]).includes(key)) throw bad(`Unknown feature: ${key}`)
      if (v === null || v === undefined) delete next[key]
      else next[key] = Boolean(v)
    }
    if (JSON.stringify(next) !== JSON.stringify(current)) set('feature_overrides_json', JSON.stringify(next))
  }

  if (sets.length) {
    const changed = Object.fromEntries(sets.map((s, i) => [s.replace(/ = \?$/, ''), vals[i]]))
    set('updated_at', nowIso())
    q.run(`UPDATE partner_agencies SET ${sets.join(', ')} WHERE id = ?`, ...vals, partnerId)
    audit({ user: actor }, getDef('partner_agencies'), partnerId, 'update', changed, `${row.partner_code} plan & terms`)
  }
  const fresh = q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ?`, partnerId)!
  return { partner: fresh, changed: sets.length > 0 }
}
