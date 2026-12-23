/**
 * Partner portal plans: the features an owner can switch on or off and the ways a partner can be paid.
 * Shared by the server (effective terms, API) and the web app (portal menu, admin editor).
 */

export const PARTNER_FEATURES = [
  { key: 'clients', label: 'Clients', hint: 'Each referred client with a live stage tracker', default: true },
  { key: 'payouts', label: 'Payouts', hint: 'Payout history, what is due and when', default: true },
  { key: 'earnings_calculator', label: 'Earnings calculator', hint: 'Estimate the payout on a loan', default: true },
  { key: 'bank_updates', label: 'Bank updates', hint: 'Rate and policy news from Betterway', default: true },
  { key: 'documents', label: 'Documents', hint: 'Checklists, agreement and marketing kit', default: true },
  { key: 'tutorials', label: 'How-to videos', hint: 'Short videos and guides', default: true },
  { key: 'digital_assets', label: 'Cards & social posts', hint: 'Posts, stories, flyers and cards with the partner\u2019s details', default: true },
  { key: 'mortgage_tools', label: 'Mortgage calculators', hint: 'How much a buyer can borrow, monthly payment and buying-cost calculators', default: true },
  { key: 'refer_earn', label: 'Invite a partner', hint: 'Invite other agents or affiliates', default: true },
  { key: 'client_link', label: 'Personal client link', hint: 'A tracked website link and QR code', default: true },
  { key: 'update_requests', label: 'Ask for an update', hint: 'Ask the Betterway team about a client', default: true },
  {
    key: 'lender_names',
    label: 'Bank names in earnings',
    hint: 'Shows which bank funded each loan. Off by default: it tells the partner the client\u2019s bank.',
    default: false,
  },
] as const

export type PartnerFeatureKey = (typeof PARTNER_FEATURES)[number]['key']
export type PartnerFeatures = Record<PartnerFeatureKey, boolean>

export const PARTNER_FEATURE_KEYS = PARTNER_FEATURES.map(f => f.key) as PartnerFeatureKey[]

export const PARTNER_PAYOUT_MODELS = ['Share of Betterway fee', 'Percent of loan', 'Flat fee per case'] as const
export type PartnerPayoutModel = (typeof PARTNER_PAYOUT_MODELS)[number]

export const PARTNER_AUDIENCES = ['Agents and affiliates', 'RERA agents only', 'Affiliates only'] as const

export function defaultPartnerFeatures(): PartnerFeatures {
  return Object.fromEntries(PARTNER_FEATURES.map(f => [f.key, f.default])) as PartnerFeatures
}

/** True when content or a plan aimed at `audience` should be shown to a partner of `partnerType`. */
export function audienceIncludes(audience: string | null | undefined, partnerType: string | null | undefined): boolean {
  const a = String(audience || PARTNER_AUDIENCES[0])
  if (a === 'RERA agents only') return partnerType !== 'Affiliate'
  if (a === 'Affiliates only') return partnerType === 'Affiliate'
  return true
}

export interface PartnerPayoutTerms {
  payoutModel: PartnerPayoutModel
  /** Share of Betterway's pre-VAT fee from the bank, in percent. */
  splitPct: number
  /** Percent of the loan amount. */
  loanPct: number
  flatFeeAed: number
  /** Target days from disbursal to payout. */
  payoutDays: number
  /** Disbursed cases in a calendar year after which the bonus share applies (0 = no tier). */
  boostAfterCases: number
  boostSplitPct: number
  inviteBonusAed: number
}

/**
 * Estimated partner payout for one disbursed loan. Returns null when the payout depends on a
 * figure that is not known yet (Betterway's fee before the bank confirms it).
 */
export function estimatePartnerPayout(
  terms: PartnerPayoutTerms,
  input: { loanAed?: number | null; betterwayFeeAed?: number | null; bonusTier?: boolean },
): number | null {
  const loan = Number(input.loanAed || 0)
  if (terms.payoutModel === 'Flat fee per case') return round2(terms.flatFeeAed)
  if (terms.payoutModel === 'Percent of loan') return loan > 0 ? round2((loan * terms.loanPct) / 100) : null
  const fee = Number(input.betterwayFeeAed || 0)
  if (!(fee > 0)) return null
  const pct = terms.splitPct + (input.bonusTier ? terms.boostSplitPct : 0)
  return round2((fee * Math.min(100, pct)) / 100)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}
