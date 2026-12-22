/**
 * The Mortgage Desk: eligibility for all 24 banks and the 1 to 3 bank Proposal Studio.
 *
 * The web page (MortgageDeskPage) and the phone app (Mortgage desk screen) both run on this file, so a
 * figure typed in one gives the same loan, instalment, fees and total as in the other. Pure functions only:
 * no React, no network. The app keeps a byte-for-byte copy in mobile-native/src/lib/shared/desk.ts.
 */
import { EIBOR_SNAPSHOT, UAE_BANKS } from './banks';
import {
  annuityPayment,
  buildEligibilityAssessment,
  buildEligibilitySummary,
  evaluateBanks,
  type EligibilityAssessment,
  type EligibilityDetailedSummary,
  type EligibilityInput,
  type EligibilityRow,
} from './eligibility';
import {
  bankOptionDefaults,
  calculateProposal,
  DEFAULT_FEES,
  describeOptionTerms,
  isCustomBankCode,
  maxLtvPct,
  PROPOSAL_BANKS,
  type BankOptionResult,
  type CustomProposalFeeLine,
  type EmploymentStatus,
  type LoanProfile,
  type ProcessingFeeMode,
  type ProcessingFeeVatMode,
  type ProposalFees,
  type Residency,
  type TransactionType,
} from './proposal-sheet';

export const PROFILE_OPTIONS = [
  { id: 'STL', label: 'Salaried — Salary Transfer (STL)' },
  { id: 'NSTL', label: 'Salaried — No Salary Transfer (NSTL)' },
  { id: 'SE_FULL', label: 'Self-Employed — Full Financials (SE Full)' },
  { id: 'SE_LOW', label: 'Self-Employed — Bank Credits Low Doc (SE Low)' },
  { id: 'NR', label: 'Non-Resident International (NR)' },
] as const;

const PROPOSAL_BANK_CODE_SET = new Set(PROPOSAL_BANKS.map((b) => b.code.toUpperCase()));

export interface BankChoice {
  code: string;
  label: string;
  isCore: boolean;
  islamic: boolean;
  indicativeRate: number;
  revertMargin: number;
}

/** Every bank a proposal column can hold: the 12 core banks, the other UAE panel banks, and a bank typed by hand. */
export const ALL_24_BANK_CHOICES: BankChoice[] = [
  ...PROPOSAL_BANKS.map((b) => ({
    code: b.code,
    label: b.name,
    isCore: true,
    islamic: b.islamic,
    indicativeRate: b.profiles.STL?.fixedRatePct ?? 3.99,
    revertMargin: b.profiles.STL?.followOnMarginPct ?? 1.75,
  })),
  ...UAE_BANKS.filter((ub) => {
    const normalized = ub.short.toUpperCase().replace('RAKBANK', 'RAK').replace('EI', 'EIB');
    return !PROPOSAL_BANK_CODE_SET.has(normalized) && !PROPOSAL_BANK_CODE_SET.has(ub.short.toUpperCase());
  }).map((ub) => ({
    code: `CUSTOM_${ub.short.toUpperCase().replace(/[^A-Z0-9]/g, '')}`,
    label: `${ub.name} (Panel)`,
    isCore: false,
    islamic: ub.type === 'Islamic',
    indicativeRate: ub.indicativeFixed3Y,
    revertMargin: ub.revertMarginOver3m,
  })),
  { code: 'CUSTOM_USER', label: '+ Custom Bank (User-Typed Terms)', isCore: false, islamic: false, indicativeRate: 3.99, revertMargin: 1.5 },
];

export interface BankSlotConfig {
  enabled: boolean;
  bankCode: string;
  customBankName: string;
  blindAlias: string;
  fixedRatePct: string;
  fixedYears: string;
  revertMarginPct: string;
  eiborTenorMonths: '1' | '3' | '6';
  /** Bank processing fee % of loan (shown separately from valuation fee). */
  arrangementFeePct: string;
  processingFeeMinAed: string;
  processingFeeMode: ProcessingFeeMode;
  processingFeeCustomAed: string;
  processingFeeVatMode: ProcessingFeeVatMode;
  valuationFeeAed: string;
  earlySettlementPct: string;
  lifeInsMonthlyPct: string;
  propInsAnnualPct: string;
  cashbackAed: string;
}

type LiveProfileTerms = {
  fixedRatePct?: number | null;
  fixedMonths?: number | null;
  followOnMarginPct?: number | null;
  followOnEiborMonths?: number | null;
  processingFeePct?: number | null;
  processingFeeMinAed?: number | null;
  liveFollowOnRatePct?: number | null;
};

/** The parts of a bank from /api/v1/rates/live that the desk reads. */
export interface DeskLiveBank {
  code: string;
  name: string;
  fixedRatePct?: number | null;
  revertRate?: number | null;
  valuationFeeAed?: number;
  lifeInsurancePaPct?: number;
  propertyInsurancePaPct?: number;
  profiles?: Partial<Record<LoanProfile, LiveProfileTerms | null>>;
}

export interface DeskEibor {
  oneMonth?: number;
  threeMonth?: number;
  sixMonth?: number;
  oneYear?: number;
}

export interface DeskRates {
  eibor?: DeskEibor;
  banks: DeskLiveBank[];
}

/** A bank's column filled from the live rates, else from the rate sheet. Everything in it can be typed over. */
export function buildSlotDefaults(
  bankCode: string,
  profile: LoanProfile,
  alias: string,
  eibor?: DeskEibor,
  liveBanks?: DeskLiveBank[],
): BankSlotConfig {
  const choice = ALL_24_BANK_CHOICES.find((c) => c.code === bankCode);
  const normCode = bankCode.replace(/^CUSTOM_/, '').toUpperCase();
  const liveBank = (liveBanks || []).find((b) => b.code.toUpperCase() === normCode || b.code.toUpperCase() === bankCode.toUpperCase());
  const liveTerms = liveBank?.profiles?.[profile] ?? liveBank?.profiles?.STL ?? null;

  if (isCustomBankCode(bankCode)) {
    const cleanName = bankCode === 'CUSTOM_USER' ? 'Custom UAE Bank' : (liveBank?.name || choice?.label.replace(' (Panel)', '') || 'Custom Bank');
    const eiborMo = liveTerms?.followOnEiborMonths === 1 ? '1' : liveTerms?.followOnEiborMonths === 6 ? '6' : '3';
    return {
      enabled: true,
      bankCode,
      customBankName: cleanName,
      blindAlias: alias,
      fixedRatePct: String(liveTerms?.fixedRatePct ?? choice?.indicativeRate ?? 3.99),
      fixedYears: String(Math.max(1, Math.round((liveTerms?.fixedMonths || 36) / 12))),
      revertMarginPct: String(liveTerms?.followOnMarginPct ?? choice?.revertMargin ?? 1.65),
      eiborTenorMonths: eiborMo,
      arrangementFeePct: String(liveTerms?.processingFeePct ?? 0.5),
      processingFeeMinAed: String(liveTerms?.processingFeeMinAed ?? 0),
      processingFeeMode: 'percent',
      processingFeeCustomAed: '0',
      processingFeeVatMode: 'add_vat',
      valuationFeeAed: String(liveBank?.valuationFeeAed ?? 3150),
      earlySettlementPct: '1',
      lifeInsMonthlyPct: ((liveBank?.lifeInsurancePaPct ?? 0.16) / 12).toFixed(4),
      propInsAnnualPct: String(liveBank?.propertyInsurancePaPct ?? 0.04),
      cashbackAed: '0',
    };
  }
  const def = bankOptionDefaults(bankCode, profile, 80, 300, { eibor });
  const bank = PROPOSAL_BANKS.find((b) => b.code === bankCode);
  const terms = liveTerms ?? bank?.profiles[profile];
  const eiborMo = terms?.followOnEiborMonths === 1 ? '1' : terms?.followOnEiborMonths === 6 ? '6' : '3';
  return {
    enabled: true,
    bankCode,
    customBankName: liveBank?.name || bank?.name || bankCode,
    blindAlias: alias,
    fixedRatePct: String(liveTerms?.fixedRatePct ?? def.fixedRatePct ?? 3.99),
    fixedYears: String(Math.max(1, Math.round((liveTerms?.fixedMonths || def.fixedMonths || 36) / 12))),
    revertMarginPct: String(terms?.followOnMarginPct ?? 1.75),
    eiborTenorMonths: eiborMo,
    arrangementFeePct: String(liveTerms?.processingFeePct ?? def.processingFeePct ?? 0.5),
    processingFeeMinAed: String(liveTerms?.processingFeeMinAed ?? def.processingFeeMinAed ?? 0),
    processingFeeMode: def.processingFeeMode ?? 'percent',
    processingFeeCustomAed: String(def.processingFeeCustomAed ?? 0),
    processingFeeVatMode: def.processingFeeVatMode ?? 'add_vat',
    valuationFeeAed: String(liveBank?.valuationFeeAed ?? def.valuationFeeAed ?? 3150),
    earlySettlementPct: '1',
    lifeInsMonthlyPct: (((liveBank?.lifeInsurancePaPct ?? def.lifeInsurancePaPct ?? 0.16)) / 12).toFixed(4),
    propInsAnnualPct: String(liveBank?.propertyInsurancePaPct ?? def.propertyInsurancePaPct ?? 0.04),
    cashbackAed: '0',
  };
}

/**
 * Read an edited number. Blank or invalid input gives the fallback; a typed 0 stays 0,
 * so a waived fee or a zero income is never silently swapped for a demo default.
 */
export function numOr(v: string | number | null | undefined, fallback: number): number {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  const t = v.trim();
  if (!t) return fallback;
  const n = Number(t);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Live recalculation rules for the cash table in the eligibility preview: fees stay the same % of the
 * price / loan they were opened with, the down payment is price − loan, and the total follows every
 * hidden or edited line.
 */
function handoverCashCalcRules(
  h: { downPaymentAed: number; propertyValueAed: number; loanAmountAed: number; feeLines: Array<{ key: string; label: string; basis: string }> },
  txType: string,
): DeskCalcRules {
  const prop = 'Property Value';
  const loan = 'Recommended Mortgage Loan';
  const down = txType === 'Handover' ? 'Client Equity (incl. amounts already paid to developer)' : 'Down Payment Required';
  const fixedOf = (basis: string) => Number(basis.match(/\+\s*AED\s*([\d,]+)/i)?.[1]?.replace(/,/g, '') ?? 0);
  const pct: NonNullable<DeskCalcRules['pct']> = [];
  for (const l of h.feeLines) {
    const row = `${l.label} (${l.basis})`;
    if (l.key === 'dld' || l.key === 'agency') pct.push({ row, of: prop, fixed: fixedOf(l.basis) });
    else if (l.key === 'mreg' || l.key === 'processing') pct.push({ row, of: loan, fixed: fixedOf(l.basis) });
  }
  const purchaseDown = h.downPaymentAed > 0 && Math.abs(h.downPaymentAed - (h.propertyValueAed - h.loanAmountAed)) < 1;
  return {
    total: 'Total Cash Required',
    exclude: [prop, loan],
    pct,
    diff: purchaseDown ? [{ row: down, a: prop, b: loan }] : [],
  };
}

export type LoanBasis = 'eligible' | 'max_ltv' | 'custom';
export type SlotTuple = [BankSlotConfig, BankSlotConfig, BankSlotConfig];

/** Everything typed on the desk. Numbers stay as typed text, so a blank box and a typed 0 are never confused. */
export interface DeskState {
  permanentRef: string;
  linkedLeadId?: number;
  linkedCaseId?: number;
  clientName: string;
  residency: 'expat_resident' | 'uae_national' | 'non_resident';
  employment: 'salaried' | 'self_employed';
  loanProfile: LoanProfile;
  propertyType: 'READY' | 'OFF_PLAN';
  firstProperty: boolean;
  propertyValue: string;
  monthlyIncome: string;
  annualBonus: string;
  annualRental: string;
  existingEmis: string;
  creditCardLimits: string;
  tenureYears: string;
  ageYears: string;
  preference: 'all' | 'conventional' | 'islamic';
  // Policy overrides
  stressMode: 'buffer' | 'fixed';
  stressAddPct: string;
  customStressRatePct: string;
  customDbrCapPct: string;
  customLtvCapPct: string;
  customIncomeMultiple: string;
  customMaxAgeYears: string;
  bonusCreditPct: string;
  rentalCreditPct: string;
  // Self-employed income
  seMethod: 'turnover_12m' | 'audited_net_profit' | 'bank_credits_low_doc';
  seCtoCreditPct: string;
  seLowDocCreditPct: string;
  seTurnover12m: string;
  seNetProfitY1: string;
  seNetProfitY2: string;
  seSharePct: string;
  // Proposal
  txType: TransactionType;
  slots: SlotTuple;
  dldPct: string;
  dldAdminAed: string;
  /** Blank = the DLD trustee office fee for this price. '0' = not charged. */
  trusteeFeeOverride: string;
  mortgageRegPct: string;
  mortgageRegAdminAed: string;
  agencyPct: string;
  mandateFeeAed: string;
  customFees: CustomProposalFeeLine[];
  /** Which loan the proposal quotes: the CBUAE eligible loan (DBR-limited), the max LTV loan, or a typed amount. */
  loanBasis: LoanBasis;
  customLoanAed: string;
  /** Buyouts: current bank's early settlement fee. Blank = CBUAE cap estimate (1%, max AED 10,000 + VAT). */
  existingSettlementAed: string;
  blindMode: boolean;
}

/** CBUAE standard policy values; the "reset" button puts these back. */
export const STANDARD_POLICY = {
  stressMode: 'buffer',
  stressAddPct: '2',
  customStressRatePct: '6.5',
  customDbrCapPct: '50',
  customLtvCapPct: '',
  customIncomeMultiple: '',
  customMaxAgeYears: '',
  bonusCreditPct: '50',
  rentalCreditPct: '80',
} as const;

export function defaultDeskState(): DeskState {
  return {
    permanentRef: '',
    clientName: '',
    residency: 'expat_resident',
    employment: 'salaried',
    loanProfile: 'STL',
    propertyType: 'READY',
    firstProperty: true,
    propertyValue: '1000000',
    monthlyIncome: '10000',
    annualBonus: '0',
    annualRental: '0',
    existingEmis: '0',
    creditCardLimits: '0',
    tenureYears: '25',
    ageYears: '35',
    preference: 'all',
    ...STANDARD_POLICY,
    seMethod: 'turnover_12m',
    seCtoCreditPct: '12',
    seLowDocCreditPct: '25',
    seTurnover12m: '4800000',
    seNetProfitY1: '550000',
    seNetProfitY2: '620000',
    seSharePct: '100',
    txType: 'Resale',
    slots: [
      buildSlotDefaults('ENBD', 'STL', 'Bank A'),
      buildSlotDefaults('DIB', 'STL', 'Bank B'),
      buildSlotDefaults('ADIB', 'STL', 'Bank C'),
    ],
    dldPct: '4',
    dldAdminAed: '580',
    trusteeFeeOverride: '',
    mortgageRegPct: '0.25',
    mortgageRegAdminAed: '290',
    agencyPct: '2',
    mandateFeeAed: '0',
    customFees: [],
    loanBasis: 'eligible',
    customLoanAed: '',
    existingSettlementAed: '',
    blindMode: false,
  };
}

const money = (n: number) => `AED ${Math.round(n).toLocaleString('en-US')}`;
const pct = (n: number, decimals = 2) => `${n.toFixed(decimals)}%`;
export const bankLetter = (i: number) => String.fromCharCode(65 + i);

/** The profile the banks are asked for: a non-resident is always priced as non-resident. */
export function activeLoanProfile(d: DeskState): LoanProfile {
  return d.residency === 'non_resident' ? 'NR' : d.loanProfile;
}

/** Changing the bank profile keeps the employment and the income method in step, so both desks use the same LTV cap. */
export function applyLoanProfile(d: DeskState, p: LoanProfile): Partial<DeskState> {
  const patch: Partial<DeskState> = {
    loanProfile: p,
    employment: p === 'SE_FULL' || p === 'SE_LOW' ? 'self_employed' : 'salaried',
  };
  if (p === 'SE_LOW') patch.seMethod = 'bank_credits_low_doc';
  else if (p === 'SE_FULL' && d.seMethod === 'bank_credits_low_doc') patch.seMethod = 'turnover_12m';
  return patch;
}

export function applySeMethod(d: DeskState, m: DeskState['seMethod']): Partial<DeskState> {
  const patch: Partial<DeskState> = { seMethod: m };
  if (d.residency !== 'non_resident') {
    if (m === 'bank_credits_low_doc') patch.loanProfile = 'SE_LOW';
    else if (d.loanProfile === 'SE_LOW') patch.loanProfile = 'SE_FULL';
  }
  return patch;
}

/** Closing fees exactly as edited on the proposal desk. Eligibility uses the same numbers, so both show the same cash. */
export function buildClosingFees(d: DeskState): ProposalFees {
  return {
    ...DEFAULT_FEES,
    dldPct: numOr(d.dldPct, DEFAULT_FEES.dldPct),
    dldAdminAed: numOr(d.dldAdminAed, DEFAULT_FEES.dldAdminAed),
    agencyPct: numOr(d.agencyPct, 0),
    mortgageRegistrationPct: numOr(d.mortgageRegPct, DEFAULT_FEES.mortgageRegistrationPct),
    mortgageRegistrationAdminAed: numOr(d.mortgageRegAdminAed, DEFAULT_FEES.mortgageRegistrationAdminAed),
    trusteeFeeAed: d.trusteeFeeOverride.trim() ? Math.max(0, numOr(d.trusteeFeeOverride, 0)) : null,
    arrangementFeeAed: Math.max(0, numOr(d.mandateFeeAed, 0)),
    existingBankSettlementAed: d.existingSettlementAed.trim() ? Math.max(0, numOr(d.existingSettlementAed, 0)) : null,
    vatPct: 5,
    customFees: d.customFees,
  };
}

export function buildEligibilityPayload(d: DeskState): EligibilityInput {
  return {
    monthlyIncomeAed: Math.max(0, numOr(d.monthlyIncome, 0)),
    propertyValueAed: Math.max(0, numOr(d.propertyValue, 0)),
    existingEmisAed: Math.max(0, numOr(d.existingEmis, 0)),
    creditCardLimitsAed: Math.max(0, numOr(d.creditCardLimits, 0)),
    residency: d.residency,
    employment: d.employment,
    firstProperty: d.firstProperty,
    preference: d.preference,
    tenureYears: Math.min(25, Math.max(1, Math.round(numOr(d.tenureYears, 25)))),
    offPlan: d.propertyType === 'OFF_PLAN',
    loanProfile: activeLoanProfile(d),
    ageYears: Math.min(75, Math.max(18, numOr(d.ageYears, 35))),
    annualBonusAed: Math.max(0, numOr(d.annualBonus, 0)),
    annualRentalIncomeAed: Math.max(0, numOr(d.annualRental, 0)),
    // Policy overrides (a typed 0 is kept: 0% bonus credit means the bonus is ignored)
    stressMode: d.stressMode,
    stressAddPct: Math.max(0, numOr(d.stressAddPct, 2)),
    customStressRatePct: d.stressMode === 'fixed' ? numOr(d.customStressRatePct, 6.5) : undefined,
    dbrCapPct: numOr(d.customDbrCapPct, 50),
    customLtvCapPct: d.customLtvCapPct.trim() ? numOr(d.customLtvCapPct, 0) : null,
    customIncomeMultiple: d.customIncomeMultiple.trim() ? numOr(d.customIncomeMultiple, 0) : null,
    customMaxAgeYears: d.customMaxAgeYears.trim() ? numOr(d.customMaxAgeYears, 0) : null,
    bonusCreditPct: numOr(d.bonusCreditPct, 50),
    rentalCreditPct: numOr(d.rentalCreditPct, 80),
    // Same transaction type and closing fees as the proposal desk
    transactionType: d.txType,
    closingFees: buildClosingFees(d),
    ...(d.employment === 'self_employed'
      ? {
          selfEmployedMethod: d.seMethod,
          annualCompanyTurnover12mAed: Math.max(0, numOr(d.seTurnover12m, 0)),
          industryMarginPct: numOr(d.seCtoCreditPct, 12),
          lowDocRecognitionPct: numOr(d.seLowDocCreditPct, 25),
          avgMonthlyBankCreditsAed: Math.round(Math.max(0, numOr(d.seTurnover12m, 0)) / 12),
          netProfitYear1Aed: numOr(d.seNetProfitY1, 0),
          netProfitYear2Aed: numOr(d.seNetProfitY2, 0),
          companySharePct: numOr(d.seSharePct, 100),
        }
      : {}),
  };
}

/** One line of the 24-bank grid. */
export interface DeskBankRow {
  code: string;
  name: string;
  islamic: boolean;
  verdict: EligibilityRow['verdict'];
  ratePct: number | null;
  stressRatePct: number | null;
  maxLoanAed: number;
  emiAed: number;
  stressedDbrPct: number;
  note: string;
  /** The code a proposal column uses for this bank. */
  proposalCode: string;
}

export interface DeskEligibility {
  input: EligibilityInput;
  core: EligibilityRow[];
  summary: EligibilityDetailedSummary;
  rows: DeskBankRow[];
  assessment: EligibilityAssessment;
}

export const canLend = (r: { verdict: EligibilityRow['verdict'] }) => r.verdict === 'Eligible' || r.verdict === 'Limited by DBR';

const panelKey = (short: string) => short.toUpperCase().replace('RAKBANK', 'RAK').replace('EI', 'EIB');

/** The 12 core banks from the engine plus the other UAE panel banks on their live rates: the full 24-bank grid. */
function buildBankGrid(d: DeskState, core: EligibilityRow[], s: EligibilityDetailedSummary, liveBanks: DeskLiveBank[]): DeskBankRow[] {
  const coreCodes = new Set(core.map((r) => r.bank.code.toUpperCase()));
  const extraBanks = UAE_BANKS.filter((ub) => {
    if (coreCodes.has(panelKey(ub.short)) || coreCodes.has(ub.short.toUpperCase())) return false;
    if (d.preference === 'islamic' && ub.type !== 'Islamic') return false;
    if (d.preference === 'conventional' && ub.type === 'Islamic') return false;
    return true;
  });
  const months = Math.max(12, s.effectiveTenureYears * 12);
  const liveByCode = new Map(liveBanks.map((b) => [b.code.toUpperCase(), b]));
  // Rules that stop every bank (age, missing property value or income) stop the panel banks too.
  const blockedBy = core.find((r) => r.failReason === 'age' || r.failReason === 'property' || r.failReason === 'income');
  const panelMinIncome = d.residency === 'non_resident' ? 15_000 : d.employment === 'salaried' ? 10_000 : 0;
  const assessedIncome = s.monthlyIncomeAed;
  const profile = activeLoanProfile(d);

  const extraRows = extraBanks.map((ub): DeskBankRow => {
    const live = liveByCode.get(panelKey(ub.short).replace('SC', 'SCB')) || liveByCode.get(ub.short.toUpperCase());
    const liveProf = live?.profiles?.[profile] ?? live?.profiles?.STL ?? null;
    const supported = (d.residency !== 'non_resident' || ub.nonResidentSupported) && (d.loanProfile !== 'SE_LOW' || ub.lowDocSupported);
    const rate = liveProf?.fixedRatePct ?? live?.fixedRatePct ?? ub.indicativeFixed3Y;
    const liveRevert = liveProf?.liveFollowOnRatePct ?? live?.revertRate ?? null;
    const stressRate =
      d.stressMode === 'fixed'
        ? numOr(d.customStressRatePct, 6.5)
        : Number((rate + Math.max(0, numOr(d.stressAddPct, 2))).toFixed(2));
    const unit = annuityPayment(1, stressRate, months);
    const byDbr = unit > 0 ? Math.min(Math.floor(s.emiRoomAed / unit), s.maxLoanByIncomeMultipleAed) : 0;
    const byLtv = s.maxLoanByLtvAed;
    const belowMinIncome = assessedIncome > 0 && panelMinIncome > 0 && assessedIncome < panelMinIncome;
    const lendable = supported && !blockedBy && !belowMinIncome;
    const maxLoan = lendable ? Math.max(0, Math.min(byLtv, byDbr)) : 0;
    const stressedEmi = maxLoan > 0 ? Math.round(annuityPayment(maxLoan, stressRate, months)) : 0;
    return {
      code: ub.short,
      name: ub.name,
      islamic: ub.type === 'Islamic',
      verdict: !supported ? 'Not offered' : !lendable || maxLoan <= 0 ? 'Not eligible' : byDbr < byLtv ? 'Limited by DBR' : 'Eligible',
      ratePct: rate,
      stressRatePct: stressRate,
      maxLoanAed: maxLoan,
      emiAed: maxLoan > 0 ? Math.round(annuityPayment(maxLoan, rate, months)) : 0,
      stressedDbrPct: assessedIncome > 0 ? Number((((s.totalExistingDebtAed + stressedEmi) / assessedIncome) * 100).toFixed(1)) : 100,
      note: !supported
        ? 'Profile not offered on this bank panel'
        : blockedBy
          ? blockedBy.note
          : belowMinIncome
            ? `Assessed monthly income (${money(assessedIncome)}) is below the ${money(panelMinIncome)}/mo minimum threshold.`
            : maxLoan <= 0
              ? `DBR broken: existing debts already use the ${s.appliedRules.dbrCapPct}% cap.`
              : byDbr < byLtv
                ? `DBR caps the loan at ${money(maxLoan)} vs ${money(byLtv)} full LTV. ${ub.note}`
                : liveRevert != null
                  ? `${ub.note} · Live Revert ${liveRevert.toFixed(2)}%`
                  : ub.note,
      proposalCode: `CUSTOM_${ub.short.toUpperCase().replace(/[^A-Z0-9]/g, '')}`,
    };
  });

  return [
    ...core.map((r): DeskBankRow => ({
      code: r.bank.code,
      name: r.bank.name,
      islamic: r.bank.islamic,
      verdict: r.verdict,
      ratePct: r.ratePct,
      stressRatePct: r.stressRatePct,
      maxLoanAed: r.maxLoanAed,
      emiAed: r.emiAed,
      stressedDbrPct: r.stressedDbrPct,
      note: r.note,
      proposalCode: r.bank.code,
    })),
    ...extraRows,
  ];
}

/** The live eligibility: engine result, 24-bank grid, and the pass / watch / fail checks from the same rows. */
export function evaluateDesk(d: DeskState, liveBanks: DeskLiveBank[] = []): DeskEligibility {
  const input = buildEligibilityPayload(d);
  const core = evaluateBanks(input);
  const summary = buildEligibilitySummary(input, core);
  const rows = buildBankGrid(d, core, summary, liveBanks);
  return { input, core, summary, rows, assessment: buildEligibilityAssessment(input, core, summary, rows.map((r) => r.verdict)) };
}

/** Blind mode hides lender names in the advice text too, matching the grid's "UAE Bank Option N". */
/** Replaces bank names with their aliases, as whole words only: hiding EIB must leave "EIBOR" readable. */
export function maskBankNames(text: string, aliases?: Record<string, string>): string {
  const byName = new Map(Object.entries(aliases ?? {}).filter(([name]) => name.trim().length > 1).map(([name, alias]) => [name.toLowerCase(), alias]));
  if (!text || !byName.size) return text;
  const names = [...byName.keys()].sort((x, y) => y.length - x.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text.replace(new RegExp(`(?<![A-Za-z0-9])(?:${names.join('|')})(?![A-Za-z0-9])`, 'gi'), (m) => byName.get(m.toLowerCase()) ?? m);
}

const gridAliases = (rows: DeskBankRow[]) => Object.fromEntries(rows.map((r, i) => [r.name, `UAE Bank Option ${i + 1}`]));

export const maskDeskBankNames = (text: string, rows: DeskBankRow[], blind: boolean): string => (blind ? maskBankNames(text, gridAliases(rows)) : text);

function resolveEiborTenor(tenor: '1' | '3' | '6', eibor?: DeskEibor): number {
  if (tenor === '1') return eibor?.oneMonth ?? EIBOR_SNAPSHOT.latest.oneMonth;
  if (tenor === '6') return eibor?.sixMonth ?? EIBOR_SNAPSHOT.latest.sixMonth;
  return eibor?.threeMonth ?? EIBOR_SNAPSHOT.latest.threeMonth;
}

function proposalProfileLabels(d: DeskState): { residency: Residency; employment: EmploymentStatus } {
  const selfEmployed = d.employment === 'self_employed';
  if (d.residency === 'non_resident') {
    return { residency: 'Non-Resident', employment: selfEmployed ? 'Non-Resident (Self Employed)' : 'Non-Resident (Salaried)' };
  }
  return {
    residency: d.residency === 'uae_national' ? 'UAE National' : 'UAE Resident (Expat)',
    employment: !selfEmployed ? 'Salaried' : d.loanProfile === 'SE_LOW' ? 'Self Employed (Low Doc)' : 'Self Employed (Full Doc)',
  };
}

export interface LoanPlan {
  residency: Residency;
  employment: EmploymentStatus;
  propValue: number;
  capPct: number;
  capLoanAed: number;
  eligibleLoanAed: number;
  loanAmountAed: number;
  financePct: number;
  months: number;
  years: number;
  tenureAgeCapped: boolean;
  note: string;
}

/**
 * The loan and tenure every bank option is quoted on. Eligible loan (DBR/income-limited) by default,
 * never above the proposal LTV cap; tenure follows the age cap from the eligibility engine.
 */
export function computeLoanPlan(d: DeskState, summary: EligibilityDetailedSummary): LoanPlan {
  const labels = proposalProfileLabels(d);
  const propValue = Math.max(0, numOr(d.propertyValue, 0));
  const capPct = maxLtvPct({ ...labels, propertyValueAed: propValue, firstProperty: d.firstProperty });
  const capLoanAed = Math.round((propValue * capPct) / 100);
  const eligibleLoanAed = Math.max(0, Math.round(summary.recommendedLoanAed || 0));
  let loanAmountAed = capLoanAed;
  let note = '';
  if (d.loanBasis === 'eligible') {
    if (eligibleLoanAed > 0) {
      loanAmountAed = Math.min(eligibleLoanAed, capLoanAed);
      if (eligibleLoanAed < capLoanAed) note = `DBR/income limits the loan below the ${capPct}% LTV cap.`;
    } else {
      note = 'No eligible loan on current income/DBR. Quoting the max LTV loan for reference only.';
    }
  } else if (d.loanBasis === 'custom') {
    loanAmountAed = d.customLoanAed.trim() ? Math.max(0, Math.round(numOr(d.customLoanAed, capLoanAed))) : capLoanAed;
    if (loanAmountAed > capLoanAed) note = `Typed loan is above the ${capPct}% LTV cap (${money(capLoanAed)}). Banks will not accept it.`;
    else if (eligibleLoanAed > 0 && loanAmountAed > eligibleLoanAed) note = 'Typed loan is above the CBUAE eligible loan on current income/DBR.';
  }
  const askedYears = Math.min(25, Math.max(1, numOr(d.tenureYears, 25)));
  const ageCapYears = summary.effectiveTenureYears > 0 ? summary.effectiveTenureYears : askedYears;
  const years = Math.max(1, Math.min(askedYears, ageCapYears));
  const months = Math.min(300, Math.max(12, Math.round(years * 12)));
  return {
    ...labels,
    propValue,
    capPct,
    capLoanAed,
    eligibleLoanAed,
    loanAmountAed,
    financePct: propValue > 0 && loanAmountAed > 0 ? Math.round((loanAmountAed / propValue) * 10000) / 100 : capPct,
    months,
    years: months / 12,
    tenureAgeCapped: years < askedYears,
    note,
  };
}

/** The body POST /api/mortgage-desk/proposal saves and /api/utilities/proposal-excel exports. */
export function buildProposalPayload(d: DeskState, plan: LoanPlan, eibor?: DeskEibor) {
  const ref = d.permanentRef.trim().toUpperCase() || undefined;
  return {
    clientName: d.clientName.trim() || 'Mortgage Desk Client',
    leadRef: ref,
    permanentRef: ref,
    leadId: d.linkedLeadId,
    mortgageCaseId: d.linkedCaseId,
    blindBankMode: d.blindMode,
    save: true,
    propertyValueAed: plan.propValue,
    residency: plan.residency,
    employment: plan.employment,
    transactionType: d.txType,
    firstProperty: d.firstProperty,
    otherLoanEmiAed: Math.max(0, numOr(d.existingEmis, 0)),
    fees: buildClosingFees(d),
    options: d.slots
      .filter((s) => s.enabled)
      .map((s) => ({
        bankCode: s.bankCode,
        customBankName: isCustomBankCode(s.bankCode) ? s.customBankName || 'Custom Bank' : undefined,
        loanProfile: activeLoanProfile(d),
        financePct: Math.min(90, Math.max(1, plan.financePct)),
        loanAmountAed: plan.loanAmountAed > 0 ? plan.loanAmountAed : null,
        tenureMonths: plan.months,
        fixedRatePct: s.fixedRatePct.trim() ? numOr(s.fixedRatePct, 0) : null,
        fixedMonths: Math.min(plan.months, Math.max(12, Math.round(numOr(s.fixedYears, 3) * 12))),
        followOnRatePct: Number((numOr(s.revertMarginPct, 0) + resolveEiborTenor(s.eiborTenorMonths, eibor)).toFixed(2)),
        lifeInsurancePaPct: Number((Math.max(0, numOr(s.lifeInsMonthlyPct, 0)) * 12).toFixed(4)),
        propertyInsurancePaPct: Math.max(0, numOr(s.propInsAnnualPct, 0)),
        processingFeePct: Math.max(0, numOr(s.arrangementFeePct, 0)),
        processingFeeMinAed: Math.max(0, numOr(s.processingFeeMinAed, 0)),
        processingFeeMode: s.processingFeeMode,
        processingFeeCustomAed: Math.max(0, numOr(s.processingFeeCustomAed, 0)),
        processingFeeVatMode: s.processingFeeVatMode,
        valuationFeeAed: Math.max(0, numOr(s.valuationFeeAed, 0)),
        cashbackAed: Math.max(0, numOr(s.cashbackAed, 0)),
        earlySettlementPct: Math.max(0, numOr(s.earlySettlementPct, 1)),
        blindAlias: s.blindAlias || undefined,
      })),
  };
}

export type DeskProposalPayload = ReturnType<typeof buildProposalPayload>;

/** Stable fingerprint of the proposal inputs (without the save flag): tells whether the desk changed since it was saved. */
export function proposalSignature(payload: DeskProposalPayload): string {
  const { save: _save, ...rest } = payload;
  return JSON.stringify(rest);
}

/** Interest, insurance and fees over the first 5 years, less cashback. The down payment is not a cost. */
export function computeFiveYearTco(r: BankOptionResult, cashbackAed: number): number {
  const first60 = r.schedule.slice(0, 60).reduce((s, row) => s + row.interest + row.lifeInsurance + row.propertyInsurance, 0);
  const fees = r.costLines.filter((l) => l.key !== 'down').reduce((s, l) => s + l.amountAed, 0);
  return Math.round(first60 + fees - cashbackAed);
}

/** One bank column of the comparison, ready to show. */
export interface DeskOffer {
  idx: number;
  slot: BankSlotConfig;
  result: BankOptionResult;
  /** The bank's name, or its alias in blind mode. */
  name: string;
  cashbackAed: number;
  tco5yAed: number;
}

export type DeskOutcome = { ok: true; result: BankOptionResult } | { ok: false; bankCode: string; errors: string[] };

export interface DeskProposal {
  payload: DeskProposalPayload;
  plan: LoanPlan;
  signature: string;
  outcomes: DeskOutcome[];
  activeSlots: BankSlotConfig[];
  offers: DeskOffer[];
  /** Column with the lowest 5-year cost. */
  bestIdx?: number;
}

/** The live comparison: every edit runs through here, and the screen, the preview and Excel all show this. */
export function calculateDeskProposal(d: DeskState, summary: EligibilityDetailedSummary, eibor?: DeskEibor): DeskProposal {
  const plan = computeLoanPlan(d, summary);
  const payload = buildProposalPayload(d, plan, eibor);
  const result = calculateProposal({
    propertyValueAed: payload.propertyValueAed,
    residency: payload.residency,
    employment: payload.employment,
    transactionType: payload.transactionType,
    firstProperty: payload.firstProperty,
    fees: payload.fees,
    partPaymentAed: 0,
    partPaymentMonth: 0,
    otherLoanEmiAed: payload.otherLoanEmiAed,
    options: payload.options.map((o) => ({
      ...bankOptionDefaults(o.bankCode, o.loanProfile, o.financePct, o.tenureMonths, { eibor }),
      ...o,
      customBankName: o.customBankName,
    })),
  });
  const outcomes = result.outcomes as DeskOutcome[];
  const activeSlots = d.slots.filter((s) => s.enabled);
  const offers: DeskOffer[] = [];
  outcomes.forEach((out, idx) => {
    const slot = activeSlots[idx];
    if (!slot || !out?.ok) return;
    const cashbackAed = numOr(slot.cashbackAed, 0);
    offers.push({
      idx,
      slot,
      result: out.result,
      name: d.blindMode ? slot.blindAlias || `Bank ${bankLetter(idx)}` : out.result.bank.name,
      cashbackAed,
      tco5yAed: computeFiveYearTco(out.result, cashbackAed),
    });
  });
  const best = offers.length ? offers.reduce((a, b) => (b.tco5yAed < a.tco5yAed ? b : a)) : undefined;
  return { payload, plan, signature: proposalSignature(payload), outcomes, activeSlots, offers, bestIdx: best?.idx };
}

/** Another bank in a column: its own terms are loaded, the column keeps its alias and stays shown or hidden. */
export function selectBankForSlot(d: DeskState, idx: number, bankCode: string, rates: DeskRates): SlotTuple {
  const next = [...d.slots] as SlotTuple;
  const alias = next[idx]!.blindAlias || `Bank ${bankLetter(idx)}`;
  next[idx] = { ...buildSlotDefaults(bankCode, d.loanProfile, alias, rates.eibor, rates.banks), enabled: next[idx]!.enabled };
  return next;
}

export function setActiveBankCount(slots: SlotTuple, count: 1 | 2 | 3): SlotTuple {
  return slots.map((s, i) => ({ ...s, enabled: i < count })) as SlotTuple;
}

/** The first three banks that can lend, each with its own terms, for the proposal columns. Null when none can. */
export function topBanksToSlots(d: DeskState, rows: DeskBankRow[], rates: DeskRates): SlotTuple | null {
  const top = rows.filter(canLend).slice(0, 3);
  if (!top.length) return null;
  return d.slots.map((s, i) =>
    top[i] ? buildSlotDefaults(top[i]!.proposalCode, d.loanProfile, `Bank ${bankLetter(i)}`, rates.eibor, rates.banks) : s,
  ) as SlotTuple;
}

/** Same shape as StudioCalcRules (src/shared/studio-recalc.ts), so the preview recomputes totals after an edit. */
export interface DeskCalcRules {
  total?: string;
  exclude?: string[];
  pct?: Array<{ row: string; of: string; fixed?: number }>;
  diff?: Array<{ row: string; a: string; b: string }>;
}

type DeskBind = { section: string; row: string; col?: number };

/** A client document: the web Preview Studio and the app's preview both open this. */
export interface DeskDocument {
  /** 'staff' documents (HR) carry no client or advisor wording. */
  audience?: 'client' | 'staff';
  disclaimerText?: string;
  title: string;
  subtitle?: string;
  docCategory: string;
  referenceCode: string;
  clientName: string;
  advisorName: string;
  advisorEmail: string;
  executiveSummary: string;
  showSignatureBlock?: boolean;
  blindModeSupported: boolean;
  blindMode: boolean;
  bankAliases: Record<string, string>;
  metrics: Array<{ label: string; value: string; hint?: string; hintBind?: DeskBind; hintTemplate?: string }>;
  sections: Array<{
    id: string;
    title: string;
    type: 'kv' | 'table' | 'bullets' | 'text';
    kv?: Array<{ label: string; value: string }>;
    headers?: string[];
    rows?: string[][];
    bullets?: string[];
    calc?: DeskCalcRules;
  }>;
  csvExport: { filename: string; headers: string[]; rows: Array<Array<string | number>> };
}

type DeskAdvisor = { name: string; email: string };

export function buildEligibilityDocument(d: DeskState, e: DeskEligibility, advisor: DeskAdvisor): DeskDocument {
  const { summary: s, assessment: a, rows } = e;
  const ref = d.permanentRef || `BW-REF-${new Date().getFullYear()}-ELIG`;
  const h = s.handover;
  return {
    title: `CBUAE Mortgage Eligibility & Lender Sizing — ${d.clientName.trim() || 'Mortgage Desk Client'}`,
    docCategory: 'CBUAE UNDERWRITING ENGINE',
    referenceCode: ref,
    clientName: d.clientName,
    advisorName: advisor.name,
    advisorEmail: advisor.email,
    blindModeSupported: true,
    blindMode: d.blindMode,
    bankAliases: gridAliases(rows),
    executiveSummary: `${a.status === 'not_eligible' ? 'NOT ELIGIBLE' : 'ELIGIBLE'} — ${a.headline}. ${s.advisorRemark}`,
    metrics: [
      { label: 'Max Loan Sizing', value: money(s.recommendedLoanAed), hint: `${s.eligibleCount} full-LTV banks` },
      { label: 'CBUAE LTV Cap', value: pct(s.ltvCapPct, 0), hint: `Max ${money(s.maxLoanByLtvAed)}` },
      { label: 'Existing DBR', value: pct(s.existingDbrPct), hint: `Room: ${money(s.emiRoomAed)}/mo` },
      {
        label: 'Est. Monthly EMI',
        value: money(s.recommendedEmiAed),
        hint: `Handover Cash: ${money(h.totalCashAtHandoverAed)}`,
        // Follows the cash table below: hiding or editing a fee there updates this card at once.
        hintBind: { section: 'handover-cash', row: 'Total Cash Required' },
        hintTemplate: 'Handover Cash: {value}',
      },
    ],
    sections: [
      {
        id: 'elig-checks',
        title: `Eligibility Checks (${a.passCount} passed · ${a.warnCount} to watch · ${a.failCount} failed)`,
        type: 'table',
        headers: ['Check', 'Status', 'Result', 'Detail'],
        rows: a.checks.map((c) => [c.label, c.status === 'pass' ? '✔ PASS' : c.status === 'warn' ? '! CHECK' : '✘ FAIL', c.value, c.detail]),
      },
      {
        id: 'recommendations',
        title: 'Recommendations',
        type: 'bullets',
        bullets: a.recommendations.map(
          (r, i) => `${i + 1}. [${r.tone === 'go' ? 'Next step' : r.tone === 'fix' ? 'Fix' : 'Option'}] ${r.title} — ${r.detail}`,
        ),
      },
      {
        id: 'calc-steps',
        title: 'Step-by-Step CBUAE Underwriting Calculation',
        type: 'table',
        headers: ['Step', 'Formula / Policy Basis', 'Computed Result'],
        rows: s.calculationSteps.map((x) => [x.label, x.formula, x.result]),
      },
      {
        id: 'handover-cash',
        title: `Estimated Cash Needed & Closing Breakdown (${d.txType})`,
        type: 'kv',
        calc: handoverCashCalcRules(h, d.txType),
        kv: [
          { label: 'Property Value', value: money(h.propertyValueAed) },
          { label: 'Recommended Mortgage Loan', value: money(h.loanAmountAed) },
          {
            label: d.txType === 'Handover' ? 'Client Equity (incl. amounts already paid to developer)' : 'Down Payment Required',
            value: money(h.downPaymentAed),
          },
          // Every fee on its own line, with the basis built from the edited numbers.
          ...h.feeLines.map((l) => ({ label: `${l.label} (${l.basis})`, value: money(l.amountAed) })),
          { label: 'Total Cash Required', value: money(h.totalCashAtHandoverAed) },
        ],
      },
      {
        id: 'lender-grid',
        title: `UAE Bank Qualification Grid (${rows.length} banks)`,
        type: 'table',
        headers: ['UAE Bank', 'Type', 'Verdict', 'Rate %', 'Max Loan', 'Est. EMI', 'Stressed DBR', 'Reason / Advice'],
        rows: rows.map((r, i) => [
          d.blindMode ? `UAE Bank Option ${i + 1}` : r.name,
          r.islamic ? 'Islamic' : 'Conventional',
          canLend(r) ? `✔ ${r.verdict}` : r.verdict === 'Rate not in sheet' ? r.verdict : `✘ ${r.verdict}`,
          r.ratePct != null ? pct(r.ratePct) : 'Manual',
          money(r.maxLoanAed),
          money(r.emiAed),
          pct(r.stressedDbrPct),
          maskDeskBankNames(r.note, rows, d.blindMode),
        ]),
      },
    ],
    csvExport: {
      filename: `Betterway-Eligibility-${ref}.csv`,
      headers: ['Bank', 'Type', 'Verdict', 'Rate %', 'Max Loan AED', 'EMI AED', 'Stressed DBR %', 'Reason / Advice'],
      rows: rows.map((r) => [r.name, r.islamic ? 'Islamic' : 'Conventional', r.verdict, r.ratePct ?? '', r.maxLoanAed, r.emiAed, r.stressedDbrPct, r.note]),
    },
  };
}

export function buildProposalDocument(
  d: DeskState,
  p: DeskProposal,
  advisor: DeskAdvisor,
  saved?: { proposalNo?: string; leadRef?: string | null; isCurrent: boolean },
): DeskDocument {
  const { plan, offers } = p;
  const client = d.clientName.trim() || 'Mortgage Desk Client';
  const ref = d.permanentRef || saved?.leadRef || (saved?.isCurrent ? saved.proposalNo : undefined) || `BW-REF-${new Date().getFullYear()}-PROP`;
  const count = `${p.activeSlots.length}-Bank`;
  const mandateFee = Math.max(0, numOr(d.mandateFeeAed, 0));
  const feeStatement =
    mandateFee > 0
      ? `A mortgage arrangement fee of ${money(mandateFee)} is included in the upfront cash shown for every option.`
      : 'No broker or arrangement fee is charged to the client (AED 0).';
  const tenure = `${Number(plan.years.toFixed(1))} Years${plan.tenureAgeCapped ? ' (age-capped)' : ''}`;
  const each = (label: string, cell: (o: DeskOffer) => string) => [label, ...offers.map(cell)];
  // One fee schedule with a column per bank: rows are every cost line any option has, in order.
  const feeKeys: Array<{ key: string; label: string }> = [];
  offers.forEach((o) =>
    o.result.costLines.forEach((l) => {
      if (!feeKeys.some((k) => k.key === l.key)) feeKeys.push({ key: l.key, label: l.label });
    }),
  );
  const names = offers.map((o) => o.name);

  return {
    title: `Official ${count} Mortgage Comparison Proposal — ${client}`,
    subtitle: `${d.txType} · ${money(plan.propValue)} Property Value · Loan ${money(plan.loanAmountAed)} (${plan.financePct}% LTV) · ${tenure}`,
    docCategory: `${count.toUpperCase()} PROPOSAL STUDIO`,
    referenceCode: ref,
    clientName: client,
    advisorName: advisor.name,
    advisorEmail: advisor.email,
    showSignatureBlock: true,
    blindModeSupported: true,
    blindMode: d.blindMode,
    bankAliases: Object.fromEntries(offers.map((o) => [o.result.bank.name, o.slot.blindAlias || `Bank ${bankLetter(o.idx)}`])),
    executiveSummary: `Tailored ${d.txType} financing comparison (${count}) on a property valued at ${money(plan.propValue)}: loan ${money(plan.loanAmountAed)} (${plan.financePct}% LTV, CBUAE cap ${plan.capPct}%), ${tenure.toLowerCase()}. Bank rates, insurance, DLD and closing fees, and 5-year total cost of ownership are shown per bank. ${feeStatement}`,
    metrics: offers.slice(0, 3).map((o) => ({
      label: `${o.name}${o.idx === p.bestIdx ? ' ★' : ''}`,
      value: `${money(o.result.first.emi)}/mo`,
      hint: `${o.result.input.fixedRatePct}% fixed · 5Y TCO ${money(o.tco5yAed)}`,
    })),
    sections: [
      {
        id: 'comparison-matrix',
        title: `Executive ${count} Side-by-Side Comparison Matrix`,
        type: 'table',
        headers: ['Metric', ...names],
        rows: [
          each('Loan Amount (LTV)', (o) => `${money(o.result.loanAmountAed)} (${o.result.input.financePct}%)`),
          each('Tenure', (o) => `${Number((o.result.input.tenureMonths / 12).toFixed(1))} years`),
          each('Fixed Rate & Period', (o) => `${o.result.input.fixedRatePct}% for ${Math.round(o.result.input.fixedMonths / 12)}Y`),
          each('Revert Variable Rate', (o) => `${o.result.input.followOnRatePct}% (${o.slot.revertMarginPct}% + ${o.slot.eiborTenorMonths}M EIBOR)`),
          each('Monthly EMI (Fixed)', (o) => money(o.result.first.emi)),
          each('Monthly Total (incl. Ins.)', (o) => money(o.result.first.total)),
          each('Monthly EMI (Revert)', (o) => (o.result.afterFixed ? money(o.result.afterFixed.emi) : 'N/A')),
          each('Bank Processing Fee', (o) => money(o.result.processingFeeAed)),
          each('Valuation Fee', (o) => money(o.result.costLines.find((l) => l.key === 'valuation')?.amountAed ?? 0)),
          each('Upfront Cash Required', (o) => money(o.result.customerPaysAed)),
          each('Cashback / Rebate', (o) => money(o.cashbackAed)),
          each('5-Year Total Cost (TCO)', (o) => money(o.tco5yAed)),
          each('Lifetime Total Interest', (o) => money(o.result.totals.interest)),
          each('Early Settlement Fee (later)', (o) => {
            const feePct = numOr(o.slot.earlySettlementPct, 1);
            const capped = Math.min((o.result.loanAmountAed * feePct) / 100, 10_000);
            return `${feePct}% of balance, max AED 10,000 + VAT (on today's loan: ${money(Math.round(capped * 1.05))})`;
          }),
        ],
      },
      ...(offers.length
        ? [
            {
              id: 'closing-costs',
              title: 'Closing Fee Schedule per Bank (DLD, registration, bank processing, valuation and other fees)',
              type: 'table' as const,
              // Hiding or editing a fee row updates every bank's Total Upfront Cash in the preview.
              calc: { total: 'Total Upfront Cash' },
              headers: ['Fee Item', ...names],
              rows: [
                ...feeKeys.map(({ key, label }) =>
                  each(label, (o) => {
                    const line = o.result.costLines.find((l) => l.key === key);
                    return line ? `${money(line.amountAed)} — ${line.basis}` : '—';
                  }),
                ),
                each('Total Upfront Cash', (o) => money(o.result.customerPaysAed)),
              ],
            },
            {
              id: 'lender-terms',
              title: 'Lender Terms (as entered on the desk)',
              type: 'table' as const,
              headers: ['Term', ...names],
              rows: (
                [
                  ['Rate', 'rate'],
                  ['After fixed period', 'followOn'],
                  ['Processing fee', 'processing'],
                  ['Valuation fee', 'valuation'],
                  ['Life insurance', 'lifeInsurance'],
                  ['Property insurance', 'propertyInsurance'],
                ] as const
              ).map(([label, key]) => each(label, (o) => describeOptionTerms(o.result)[key])),
            },
          ]
        : []),
    ],
    csvExport: {
      filename: `Betterway-${count}-Proposal-${ref}.csv`,
      headers: ['Bank', 'Loan AED', 'Fixed Rate %', 'Fixed Yrs', 'Revert %', 'Fixed EMI', 'Revert EMI', 'Upfront Cash', 'Cashback', '5Y TCO', 'Total Interest'],
      rows: offers.map((o) => [
        o.name,
        o.result.loanAmountAed,
        o.result.input.fixedRatePct ?? '',
        Math.round(o.result.input.fixedMonths / 12),
        o.result.input.followOnRatePct ?? '',
        Math.round(o.result.first.emi),
        Math.round(o.result.afterFixed?.emi ?? 0),
        Math.round(o.result.customerPaysAed),
        o.cashbackAed,
        o.tco5yAed,
        Math.round(o.result.totals.interest),
      ]),
    },
  };
}
