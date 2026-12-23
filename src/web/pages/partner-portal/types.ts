import type { PartnerFeatures, PartnerPayoutTerms } from '../../../shared/partner-features';

export interface PartnerProfile {
  id: number;
  partnerCode: string;
  partnerType: 'RERA Agent' | 'Affiliate' | string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  status: string;
}

export interface PartnerPlanRef {
  id: number;
  name: string;
  description: string;
}

export interface PartnerContact {
  name: string;
  email: string | null;
  phone: string | null;
  title: string;
}

export interface PartnerSession {
  authenticated?: boolean;
  partner: PartnerProfile;
  plan: PartnerPlanRef | null;
  terms: PartnerPayoutTerms;
  features: PartnerFeatures;
  contact: PartnerContact | null;
  clientLink: string | null;
}

/** What the portal compares every few seconds (GET /api/v1/partner-portal/pulse). */
export interface PartnerPulse {
  message: { id: number; author: string; body: string } | null;
  clients: Array<{ ref: string; name: string; step: string; label: string; next: string }>;
  payouts: Array<{ id: number; no: string; status: string; totalAed: number }>;
  updates: Array<{ id: number; title: string }>;
}

export type PayoutState = 'Paid' | 'Processing' | 'Due' | 'After disbursal' | 'Not payable';

export interface PartnerClient {
  ref: string;
  clientFirstName: string;
  stage: string;
  step: number;
  totalSteps: number;
  milestone: string;
  milestoneKey: string;
  nextStep: string;
  source: string;
  submittedAt: string;
  updatedAt: string;
  disbursedAt: string | null;
  loanAed: number | null;
  payoutState: PayoutState;
  expectedPayoutAed: number | null;
  paidAed: number;
  payoutDueOn: string | null;
  bankName?: string | null;
}

export type InsightPeriod = 'ytd' | '12m' | 'all';

export interface PartnerInsights {
  period: { key: InsightPeriod; from: string | null; to: string };
  plan: PartnerPlanRef | null;
  terms: PartnerPayoutTerms;
  features: PartnerFeatures;
  revenue: { paidAed: number; processingAed: number; expectedAed: number; expectedUnknownCount: number; gmvAed: number };
  byBank: Array<{ bank: string; cases: number; gmvAed: number; payoutsAed: number }> | null;
  distribution: { total: number; buckets: Array<{ key: string; label: string; count: number; pct: number }> };
  months: Array<{ month: string; referred: number; disbursed: number; gmvAed: number; paidAed: number }>;
  funnel: { referred: number; submitted: number; approved: number; disbursed: number };
  keyMetrics: {
    clientsReferred: number;
    activeCases: number;
    disbursedCases: number;
    conversionPct: number;
    avgDaysToDisbursal: number | null;
    avgLoanAed: number | null;
  };
  tier: { target: number; disbursedThisYear: number; reached: boolean; remaining: number; extraSplitPct: number } | null;
  recent: PartnerClient[];
}

export interface PartnerPayoutsData {
  terms: PartnerPayoutTerms;
  summary: { paidAed: number; processingAed: number; expectedAed: number };
  upcoming: PartnerClient[];
  payouts: Array<{
    id: number;
    payoutNo: string;
    amountAed: number;
    vatAmountAed: number;
    totalAed: number;
    status: string;
    payoutDate: string | null;
    bankRef: string | null;
    createdAt: string;
  }>;
  readiness: Array<{ key: string; label: string; done: boolean }>;
}

export interface PartnerUpdate {
  id: number;
  title: string;
  category: string;
  bankName: string | null;
  body: string;
  linkUrl: string | null;
  pinned: boolean;
  date: string;
}

export interface PartnerResource {
  id: number;
  title: string;
  category: string;
  description: string;
  url: string;
  durationMin: number | null;
}

export interface PartnerReferEarn {
  inviteCode: string;
  inviteLink: string;
  bonusAed: number;
  earnedAed: number;
  invited: Array<{ name: string; partnerType: string; status: string; joinedAt: string; firstCaseDisbursed: boolean }>;
}

export type PortalView =
  | 'dashboard'
  | 'messages'
  | 'clients'
  | 'payouts'
  | 'calculator'
  | 'assets'
  | 'mortgage-tools'
  | 'updates'
  | 'documents'
  | 'tutorials'
  | 'refer-earn'
  | 'plan';
