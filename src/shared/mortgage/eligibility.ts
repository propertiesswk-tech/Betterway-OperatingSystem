// Which banks can lend: uses the Proposal Sheet rates (proposal-rates.ts) and CBUAE rules only.
// CBUAE Regulations Regarding Mortgage Loans (rulebook.centralbank.ae), checked 30 Nov 2026:
//  - LTV, first home: UAE national 85% (<= AED 5M) / 75% (> AED 5M); expatriate 80% / 70%.
//  - LTV, second home or investment: national 65%, expatriate 60%. Off-plan: 50% for everyone.
//  - Maximum tenure 25 years. Debt burden (DBR) at most 50% of income.
//  - Maximum age at maturity is set by each bank, not by CBUAE.
// Non-resident LTV and the stress test are bank practice, not CBUAE rules (see NON_RESIDENT_LTV_PCT, STRESS_ADD_PCT).
import {
  calculateAssessedMonthlyIncome,
  type CbuaeBorrowerProfile,
  type IncomeAssessmentResult,
  type SelfEmployedIndustryKey,
  type SelfEmployedMethod,
} from './cbuae-math';
import { PROPOSAL_BANKS, type LoanProfile, type ProposalBank } from './proposal-rates';
import {
  buildClosingCostLines,
  DEFAULT_FEES,
  isPurchase,
  type CostLine,
  type ProposalFees,
  type TransactionType,
} from './proposal-sheet';

export type Residency = 'uae_national' | 'expat_resident' | 'non_resident';
export type Employment = 'salaried' | 'self_employed';

/** Banks commonly lend non-residents up to 60%; CBUAE sets no separate figure. */
export const NON_RESIDENT_LTV_PCT = 60;
/** Banks test DBR at the offered rate plus a buffer; 2% is the common buffer. */
export const STRESS_ADD_PCT = 2;
/** Banks count 5% of each credit card limit as a monthly debt. */
export const CARD_LIMIT_FACTOR = 0.05;

export function cbuaeMaxLtvPct(p: {
  residency: Residency;
  propertyValueAed: number;
  firstProperty: boolean;
  offPlan?: boolean;
  selfEmployedMethod?: SelfEmployedMethod;
}): number {
  if (p.offPlan) return 50;
  const lowDocCap = p.selfEmployedMethod === 'bank_credits_low_doc' ? (p.firstProperty ? 60 : 50) : 100;
  if (p.residency === 'non_resident') return Math.min(NON_RESIDENT_LTV_PCT, lowDocCap);
  if (p.selfEmployedMethod === 'bank_credits_low_doc') return lowDocCap;
  if (!p.firstProperty) return p.residency === 'uae_national' ? 65 : 60;
  if (p.residency === 'uae_national') return p.propertyValueAed <= 5_000_000 ? 85 : 75;
  return p.propertyValueAed <= 5_000_000 ? 80 : 70;
}

/** Why this case gets its LTV cap, in plain words (residency, first or second home, price band, off-plan, low-doc). */
export function cbuaeLtvCapBasis(p: {
  residency: Residency;
  propertyValueAed: number;
  firstProperty: boolean;
  offPlan?: boolean;
  selfEmployedMethod?: SelfEmployedMethod;
  customLtvCapPct?: number | null;
}): string {
  if (p.customLtvCapPct != null && p.customLtvCapPct > 0) return `Custom cap ${p.customLtvCapPct}% (override)`;
  if (p.offPlan) return 'Off-plan property: 50% cap';
  const who = p.residency === 'uae_national' ? 'UAE National' : p.residency === 'non_resident' ? 'Non-resident' : 'Expat resident';
  const parts = [who, p.firstProperty ? '1st property' : '2nd+ property'];
  if (p.selfEmployedMethod === 'bank_credits_low_doc') parts.push('Low-doc self-employed');
  else if (p.residency !== 'non_resident' && p.firstProperty) parts.push(p.propertyValueAed <= 5_000_000 ? 'price ≤ AED 5M' : 'price > AED 5M');
  return parts.join(' · ');
}

export function annuityPayment(principal: number, annualPct: number, months: number): number {
  if (!Number.isFinite(principal) || !Number.isFinite(annualPct) || !Number.isFinite(months) || principal <= 0 || months <= 0) return 0;
  const r = annualPct / 100 / 12;
  if (r <= 0) return principal / months;
  return (principal * r) / (1 - Math.pow(1 + r, -months));
}

export interface EligibilityInput {
  monthlyIncomeAed: number;
  propertyValueAed: number;
  existingEmisAed: number;
  creditCardLimitsAed: number;
  residency: Residency;
  employment: Employment;
  firstProperty: boolean;
  preference: 'all' | 'islamic' | 'conventional';
  tenureYears: number;
  offPlan?: boolean;
  loanProfile?: LoanProfile;
  ageYears?: number;
  // Optional 2026 UAE Self-Employed / Non-Resident Underwriting Inputs
  annualBonusAed?: number;
  annualRentalIncomeAed?: number;
  selfEmployedMethod?: SelfEmployedMethod;
  annualCompanyTurnover12mAed?: number;
  industryKey?: SelfEmployedIndustryKey;
  industryMarginPct?: number;
  companySharePct?: number;
  netProfitYear1Aed?: number;
  netProfitYear2Aed?: number;
  depreciationAddBackAed?: number;
  directorSalaryMonthlyAed?: number;
  avgMonthlyBankCreditsAed?: number;
  creditsBelongToCompany?: boolean;
  lowDocRecognitionPct?: number;
  companyMonthlyEmisAed?: number;
  lengthOfBusinessYears?: number;
  foreignIncomeHaircutPct?: number;
  // Editable Custom Stress & Underwriting Overrides (all optional; CBUAE standard defaults when omitted)
  stressMode?: 'buffer' | 'fixed';
  stressAddPct?: number;
  customStressRatePct?: number;
  customBaseRatePct?: number | null;
  dbrCapPct?: number;
  cardLimitFactorPct?: number;
  customLtvCapPct?: number | null;
  customIncomeMultiple?: number | null;
  customMaxAgeYears?: number | null;
  bonusCreditPct?: number;
  rentalCreditPct?: number;
  customProcessingFeePct?: number | null;
  customVatPct?: number;
  /** Transaction type (Resale / Handover / Buyout ...). Decides which DLD and agency fees apply. Default Resale. */
  transactionType?: TransactionType;
  /** Closing fees as edited on the proposal desk, so eligibility and proposal show the same cash figures. */
  closingFees?: Partial<ProposalFees>;
}

/**
 * Closing costs for one bank, from the same model the proposal uses (buildClosingCostLines).
 * Returns the fee lines without the down payment, plus the down payment on its own.
 */
function eligibilityClosing(
  i: EligibilityInput,
  propVal: number,
  loan: number,
  bank: { valuationFeeAed: number } | null,
  processing: { pct: number; minAed: number },
  vatPct: number,
) {
  const tx: TransactionType = i.transactionType ?? 'Resale';
  const fees: ProposalFees = { ...DEFAULT_FEES, ...(i.closingFees ?? {}), vatPct: i.closingFees?.vatPct ?? vatPct };
  const vatMult = 1 + Math.max(0, fees.vatPct) / 100;
  const processingFeeAed = loan > 0 ? Math.round(Math.max(loan * (processing.pct / 100), processing.minAed) * vatMult * 100) / 100 : 0;
  const valuationFeeAed = loan > 0 ? (bank?.valuationFeeAed ?? 0) : 0;
  const lines: CostLine[] = buildClosingCostLines({
    propertyValueAed: propVal,
    loanAmountAed: loan,
    transactionType: tx,
    fees,
    processingFee: { amountAed: processingFeeAed, basis: `${processing.pct}% of loan + ${fees.vatPct}% VAT` },
    valuationFee: { amountAed: valuationFeeAed, basis: 'Bank valuation fee' },
  });
  const pick = (key: string) => lines.find(l => l.key === key)?.amountAed ?? 0;
  const feeLines = lines.filter(l => l.key !== 'down');
  const totalFees = Math.round(feeLines.reduce((sum, l) => sum + l.amountAed, 0) * 100) / 100;
  const downPaymentAed = isPurchase(tx) ? Math.max(0, propVal - loan) : 0;
  return {
    lines,
    feeLines,
    downPaymentAed,
    dld: pick('dld'),
    agency: pick('agency'),
    trustee: pick('trustee'),
    mreg: pick('mreg'),
    processing: pick('processing'),
    valuation: pick('valuation'),
    totalFees,
  };
}

export interface EligibilityRow {
  bank: ProposalBank;
  profile: LoanProfile;
  verdict: 'Eligible' | 'Limited by DBR' | 'Not offered' | 'Rate not in sheet' | 'Not eligible';
  ratePct: number | null;
  stressRatePct: number | null;
  ltvCapPct: number;
  byLtvAed: number;
  byDbrAed: number;
  maxLoanAed: number;
  shortfallAed: number;
  emiAed: number;
  stressedEmiAed: number;
  stressedDbrPct: number;
  existingDbrPct: number;
  targetStressedDbrPct: number;
  excessMonthlyDebtAed: number;
  requiredCardReductionAed: number;
  downPaymentAed: number;
  estimatedFeesAed: number;
  totalHandoverCashAed: number;
  note: string;
  /** Why a bank said no, so the checklist can group the reasons without reading the note text. */
  failReason?: 'age' | 'min_salary' | 'property' | 'income' | 'dbr';
  /** The bank's minimum monthly income for this profile (0 when the sheet sets none). */
  minSalaryAed?: number;
}

export interface EligibilityDetailedSummary {
  monthlyIncomeAed: number;
  incomeAssessment: IncomeAssessmentResult;
  apportionedCompanyEmiAed: number;
  incomeMultipleCap: number;
  maxLoanByIncomeMultipleAed: number;
  propertyValueAed: number;
  maxAllowedDebtAed: number;
  existingEmisAed: number;
  cardBurdenAed: number;
  totalExistingDebtAed: number;
  existingDbrPct: number;
  emiRoomAed: number;
  emiDeficitAed: number;
  ltvCapPct: number;
  maxLoanByLtvAed: number;
  effectiveTenureYears: number;
  ageCapYears: number;
  appliedRules: {
    stressMode: 'buffer' | 'fixed';
    stressAddPct: number;
    customStressRatePct: number | null;
    customBaseRatePct: number | null;
    dbrCapPct: number;
    cardLimitFactorPct: number;
    ltvCapPct: number;
    incomeMultipleCap: number;
    ageCapYears: number;
    bonusCreditPct: number;
    rentalCreditPct: number;
    customProcessingFeePct: number | null;
    customVatPct: number;
    hasCustomOverrides: boolean;
  };
  eligibleCount: number;
  limitedCount: number;
  ineligibleCount: number;
  overallStatus: 'Eligible' | 'Limited by DBR' | 'Not Eligible';
  benchmarkBank: EligibilityRow | null;
  recommendedLoanAed: number;
  recommendedEmiAed: number;
  recommendedRatePct: number | null;
  recommendedStressRatePct: number;
  shortfallVsLtvAed: number;
  requiredCardReductionAed: number;
  requiredExtraIncomeAed: number;
  maxAffordablePropertyAed: number;
  handover: {
    propertyValueAed: number;
    loanAmountAed: number;
    downPaymentAed: number;
    dldTransferFeeAed: number;
    agencyFeeAed: number;
    trusteeFeeAed: number;
    mortgageRegFeeAed: number;
    valuationFeeAed: number;
    bankProcessingFeeAed: number;
    /** Every fee line (excl. down payment) exactly as the proposal would list it. */
    feeLines: CostLine[];
    totalFeesAed: number;
    totalCashAtHandoverAed: number;
    estimatedMonthlyEmiAed: number;
  };
  advisorRemark: string;
  remediationSteps: string[];
  calculationSteps: Array<{ label: string; formula: string; result: string }>;
}

const fmt = (n: number) => `AED ${Math.round(n).toLocaleString('en-US')}`;

function profileFor(i: EligibilityInput): LoanProfile {
  if (i.loanProfile) return i.loanProfile;
  if (i.residency === 'non_resident') return 'NR';
  return i.employment === 'self_employed' ? 'SE_FULL' : 'STL';
}

function borrowerProfileForAssessment(i: EligibilityInput): CbuaeBorrowerProfile {
  if (i.residency === 'non_resident') {
    return i.employment === 'self_employed' ? 'non_resident_self_employed' : 'non_resident_salaried';
  }
  if (i.employment === 'self_employed') {
    return i.selfEmployedMethod === 'bank_credits_low_doc' ? 'self_employed_low_doc' : 'self_employed_full';
  }
  return 'salaried';
}

function assessInputIncome(i: EligibilityInput): IncomeAssessmentResult {
  return calculateAssessedMonthlyIncome({
    residency: i.residency,
    borrowerProfile: borrowerProfileForAssessment(i),
    monthlyIncomeAed: i.monthlyIncomeAed,
    annualBonusAed: i.annualBonusAed,
    annualRentalIncomeAed: i.annualRentalIncomeAed,
    selfEmployedMethod: i.selfEmployedMethod,
    annualCompanyTurnover12mAed: i.annualCompanyTurnover12mAed,
    industryKey: i.industryKey,
    industryMarginPct: i.industryMarginPct,
    companySharePct: i.companySharePct,
    netProfitYear1Aed: i.netProfitYear1Aed,
    netProfitYear2Aed: i.netProfitYear2Aed,
    depreciationAddBackAed: i.depreciationAddBackAed,
    directorSalaryMonthlyAed: i.directorSalaryMonthlyAed,
    avgMonthlyBankCreditsAed: i.avgMonthlyBankCreditsAed,
    creditsBelongToCompany: i.creditsBelongToCompany,
    lowDocRecognitionPct: i.lowDocRecognitionPct,
    companyMonthlyEmisAed: i.companyMonthlyEmisAed,
    lengthOfBusinessYears: i.lengthOfBusinessYears,
    foreignIncomeHaircutPct: i.foreignIncomeHaircutPct,
    bonusCreditPct: i.bonusCreditPct,
    rentalCreditPct: i.rentalCreditPct,
  });
}

function resolveUnderwritingRules(i: EligibilityInput, propVal: number) {
  const defaultMaxAge = i.employment === 'self_employed' || i.residency === 'uae_national' ? 70 : 65;
  const maxAge =
    i.customMaxAgeYears != null && Number.isFinite(i.customMaxAgeYears) && i.customMaxAgeYears >= 40
      ? Math.min(85, Math.max(40, i.customMaxAgeYears))
      : defaultMaxAge;
  const rawAgeRemaining = i.ageYears != null && Number.isFinite(i.ageYears) ? maxAge - i.ageYears : 25;
  const underAge = i.ageYears != null && Number.isFinite(i.ageYears) && i.ageYears < 21;
  const ageCap = Math.max(1, rawAgeRemaining);
  const years = Math.max(1, Math.min(25, Math.min(i.tenureYears || 25, ageCap)));

  const defaultLtvCap = cbuaeMaxLtvPct({
    residency: i.residency,
    propertyValueAed: propVal,
    firstProperty: i.firstProperty,
    offPlan: i.offPlan,
    selfEmployedMethod: i.employment === 'self_employed' ? i.selfEmployedMethod : undefined,
  });
  const ltvCap =
    i.customLtvCapPct != null && Number.isFinite(i.customLtvCapPct) && i.customLtvCapPct > 0
      ? Math.min(95, Math.max(10, i.customLtvCapPct))
      : defaultLtvCap;

  const dbrCapPct =
    i.dbrCapPct != null && Number.isFinite(i.dbrCapPct) && i.dbrCapPct > 0
      ? Math.min(80, Math.max(10, i.dbrCapPct))
      : 50;
  const cardLimitFactorPct =
    i.cardLimitFactorPct != null && Number.isFinite(i.cardLimitFactorPct) && i.cardLimitFactorPct >= 0
      ? Math.min(25, Math.max(0, i.cardLimitFactorPct))
      : CARD_LIMIT_FACTOR * 100;
  const cardFactor = cardLimitFactorPct / 100;

  const stressMode: 'buffer' | 'fixed' = i.stressMode === 'fixed' ? 'fixed' : 'buffer';
  const stressAddPct =
    i.stressAddPct != null && Number.isFinite(i.stressAddPct)
      ? Math.min(10, Math.max(0, i.stressAddPct))
      : STRESS_ADD_PCT;
  const customStressRatePct =
    stressMode === 'fixed' && i.customStressRatePct != null && Number.isFinite(i.customStressRatePct) && i.customStressRatePct > 0
      ? Math.min(20, Math.max(0.5, i.customStressRatePct))
      : null;
  const customBaseRatePct =
    i.customBaseRatePct != null && Number.isFinite(i.customBaseRatePct) && i.customBaseRatePct > 0
      ? Math.min(20, Math.max(0.5, i.customBaseRatePct))
      : null;

  const defaultIncomeMultiple = i.residency === 'uae_national' ? 8 : 7;
  const incomeMultipleCap =
    i.customIncomeMultiple != null && Number.isFinite(i.customIncomeMultiple) && i.customIncomeMultiple > 0
      ? Math.min(15, Math.max(2, i.customIncomeMultiple))
      : defaultIncomeMultiple;

  const bonusCreditPct =
    i.bonusCreditPct != null && Number.isFinite(i.bonusCreditPct)
      ? Math.max(0, Math.min(100, i.bonusCreditPct))
      : 50;
  const rentalCreditPct =
    i.rentalCreditPct != null && Number.isFinite(i.rentalCreditPct)
      ? Math.max(0, Math.min(100, i.rentalCreditPct))
      : 80;
  const customProcessingFeePct =
    i.customProcessingFeePct != null && Number.isFinite(i.customProcessingFeePct) && i.customProcessingFeePct >= 0
      ? Math.min(5, i.customProcessingFeePct)
      : null;
  const customVatPct =
    i.customVatPct != null && Number.isFinite(i.customVatPct) && i.customVatPct >= 0
      ? Math.min(25, i.customVatPct)
      : 5;

  const hasCustomOverrides =
    stressMode === 'fixed' ||
    stressAddPct !== STRESS_ADD_PCT ||
    customBaseRatePct != null ||
    dbrCapPct !== 50 ||
    cardLimitFactorPct !== 5 ||
    ltvCap !== defaultLtvCap ||
    incomeMultipleCap !== defaultIncomeMultiple ||
    maxAge !== defaultMaxAge ||
    bonusCreditPct !== 50 ||
    rentalCreditPct !== 80 ||
    customProcessingFeePct != null ||
    customVatPct !== 5;

  return {
    years,
    maxAge,
    rawAgeRemaining,
    underAge,
    ltvCap,
    dbrCapPct,
    cardLimitFactorPct,
    cardFactor,
    stressMode,
    stressAddPct,
    customStressRatePct,
    customBaseRatePct,
    incomeMultipleCap,
    bonusCreditPct,
    rentalCreditPct,
    customProcessingFeePct,
    customVatPct,
    hasCustomOverrides,
  };
}

export function evaluateBanks(i: EligibilityInput): EligibilityRow[] {
  const incomeAssessment = assessInputIncome(i);
  const income = incomeAssessment.assessedMonthlyIncomeAed;
  const propVal = Math.max(0, Number(i.propertyValueAed) || 0);
  const rules = resolveUnderwritingRules(i, propVal);
  const months = Math.round(rules.years * 12);
  const ltvCap = rules.ltvCap;
  const cardBurden = Math.max(0, Number(i.creditCardLimitsAed) || 0) * rules.cardFactor;
  const otherDebt =
    Math.max(0, Number(i.existingEmisAed) || 0) + incomeAssessment.apportionedCompanyEmiAed + cardBurden;
  const maxAllowedDebt = income * (rules.dbrCapPct / 100);
  const rawRoom = maxAllowedDebt - otherDebt;
  const emiRoom = Math.max(0, rawRoom);
  const existingDbrPct = income > 0 ? Math.round(((otherDebt / income) * 100) * 10) / 10 : otherDebt > 0 ? 100 : 0;
  const profile = profileFor(i);
  const byLtv = Math.round((propVal * ltvCap) / 100);
  const maxByIncomeMultiple = Math.floor(income * 12 * rules.incomeMultipleCap);
  const vatMult = 1 + rules.customVatPct / 100;

  const cardsHeld = Math.max(0, Number(i.creditCardLimitsAed) || 0);
  // What closes a DBR gap, limited to the card limits the client actually holds.
  const dbrFixText = (cardCut: number, excessMonthly: number, shortfall: number) => {
    const income = excessMonthly > 0 ? Math.ceil(excessMonthly / (rules.dbrCapPct / 100)) : 0;
    if (cardCut > 0 && cardsHeld >= cardCut) return `cut card limits by ${fmt(cardCut)} or add ${fmt(shortfall)} down payment`;
    if (cardsHeld > 0) return `cancelling all cards (${fmt(cardsHeld)}) is not enough; add ${fmt(income)}/mo income or ${fmt(shortfall)} down payment`;
    return `add ${fmt(income)}/mo income or ${fmt(shortfall)} down payment`;
  };

  const rows = PROPOSAL_BANKS.filter((b) => i.preference === 'all' || (i.preference === 'islamic' ? b.islamic : !b.islamic)).map(
    (bank): EligibilityRow => {
      const terms = bank.profiles[profile];
      const emptyClosing = eligibilityClosing(i, propVal, 0, null, { pct: 0, minAed: 0 }, rules.customVatPct);
      const base: Omit<EligibilityRow, 'verdict' | 'ratePct' | 'stressRatePct' | 'note'> = {
        bank,
        profile,
        ltvCapPct: ltvCap,
        byLtvAed: byLtv,
        byDbrAed: 0,
        maxLoanAed: 0,
        shortfallAed: byLtv,
        emiAed: 0,
        stressedEmiAed: 0,
        stressedDbrPct: existingDbrPct,
        existingDbrPct,
        targetStressedDbrPct: existingDbrPct,
        excessMonthlyDebtAed: rawRoom < 0 ? Math.ceil(Math.abs(rawRoom)) : 0,
        requiredCardReductionAed: rawRoom < 0 && rules.cardFactor > 0 ? Math.ceil(Math.abs(rawRoom) / rules.cardFactor) : 0,
        downPaymentAed: emptyClosing.downPaymentAed,
        estimatedFeesAed: emptyClosing.totalFees,
        totalHandoverCashAed: emptyClosing.downPaymentAed + emptyClosing.totalFees,
      };
      if (!terms) {
        return { ...base, verdict: 'Not offered', ratePct: null, stressRatePct: null, note: 'No product for this client type in the rate sheet.' };
      }
      if (terms.fixedRatePct == null && rules.customBaseRatePct == null) {
        return { ...base, verdict: 'Rate not in sheet', ratePct: null, stressRatePct: null, note: 'Ask the bank for a rate.' };
      }

      const rate = rules.customBaseRatePct ?? terms.fixedRatePct!;
      const stressRate =
        rules.stressMode === 'fixed' && rules.customStressRatePct != null
          ? Number(rules.customStressRatePct.toFixed(2))
          : Number((rate + rules.stressAddPct).toFixed(2));

      if (rules.underAge || rules.rawAgeRemaining < 1) {
        const ageNote = rules.underAge
          ? `Borrower age (${i.ageYears}) is below the minimum 21-year UAE mortgage requirement.`
          : `Borrower age (${i.ageYears}) reaches/exceeds bank maturity limit (${rules.maxAge} years).`;
        return {
          ...base,
          verdict: 'Not eligible',
          ratePct: rate,
          stressRatePct: stressRate,
          note: ageNote,
          failReason: 'age',
        };
      }

      const minSalRequired =
        terms.minSalaryAed != null && Number.isFinite(terms.minSalaryAed) && terms.minSalaryAed > 0
          ? terms.minSalaryAed
          : i.residency === 'non_resident'
            ? 15_000
            : i.employment === 'salaried'
              ? 10_000
              : 0;
      if (income > 0 && minSalRequired > 0 && income < minSalRequired) {
        return {
          ...base,
          verdict: 'Not eligible',
          ratePct: rate,
          stressRatePct: stressRate,
          note: `Assessed monthly income (${fmt(income)}) is below the ${fmt(minSalRequired)}/mo minimum threshold.`,
          failReason: 'min_salary',
          minSalaryAed: minSalRequired,
        };
      }

      const unit = annuityPayment(1, stressRate, months);
      const byDbrRaw = unit > 0 ? Math.floor(emiRoom / unit) : 0;
      const byDbr = Math.min(byDbrRaw, maxByIncomeMultiple);
      const maxLoan = Math.max(0, Math.min(byLtv, byDbr));
      const emi = annuityPayment(maxLoan, rate, months);
      const stressedEmi = annuityPayment(maxLoan, stressRate, months);
      const stressed = income > 0 ? ((otherDebt + stressedEmi) / income) * 100 : otherDebt > 0 || maxLoan > 0 ? 100 : 0;

      const targetStressEmi = annuityPayment(byLtv, stressRate, months);
      const targetStressed =
        income > 0 ? ((otherDebt + targetStressEmi) / income) * 100 : byLtv > 0 || otherDebt > 0 ? 100 : 0;
      const monthlyExcessForFullLtv = Math.max(
        0,
        Math.ceil(otherDebt + targetStressEmi - maxAllowedDebt),
        rawRoom < 0 ? Math.ceil(Math.abs(rawRoom)) : 0,
      );
      const cardCutNeeded = monthlyExcessForFullLtv > 0 && rules.cardFactor > 0 ? Math.ceil(monthlyExcessForFullLtv / rules.cardFactor) : 0;
      const shortfallAed = Math.max(0, byLtv - maxLoan);

      const pfPct = rules.customProcessingFeePct ?? terms.processingFeePct;
      const pfMin = rules.customProcessingFeePct != null ? 0 : terms.processingFeeMinAed;
      const closing = eligibilityClosing(i, propVal, maxLoan, bank, { pct: pfPct, minAed: pfMin }, rules.customVatPct);
      const estFees = closing.totalFees;
      const downPaymentAed = closing.downPaymentAed;

      if (propVal <= 0) {
        return {
          ...base,
          verdict: 'Not eligible',
          ratePct: rate,
          stressRatePct: stressRate,
          byDbrAed: byDbr,
          stressedDbrPct: existingDbrPct,
          targetStressedDbrPct: existingDbrPct,
          note: `Enter property value > AED 0. Your DBR supports up to ${fmt(byDbr)} at ${stressRate}% stress.`,
          failReason: 'property',
          minSalaryAed: minSalRequired,
        };
      }
      if (income <= 0) {
        return {
          ...base,
          verdict: 'Not eligible',
          ratePct: rate,
          stressRatePct: stressRate,
          stressedDbrPct: 100,
          targetStressedDbrPct: 100,
          note: `Assessed monthly income is AED 0 — verified income is required to pass ${rules.dbrCapPct}% DBR.`,
          failReason: 'income',
          minSalaryAed: minSalRequired,
        };
      }
      if (maxLoan <= 0) {
        return {
          ...base,
          verdict: 'Not eligible',
          ratePct: rate,
          stressRatePct: stressRate,
          byDbrAed: 0,
          maxLoanAed: 0,
          shortfallAed: byLtv,
          stressedDbrPct: existingDbrPct,
          targetStressedDbrPct: Math.round(targetStressed * 10) / 10,
          excessMonthlyDebtAed: monthlyExcessForFullLtv,
          requiredCardReductionAed: cardCutNeeded,
          downPaymentAed: closing.downPaymentAed,
          estimatedFeesAed: estFees,
          totalHandoverCashAed: closing.downPaymentAed + estFees,
          note: `DBR broken (${existingDbrPct}% existing vs ${rules.dbrCapPct}% cap). Reduce monthly debt by ${fmt(Math.ceil(Math.abs(rawRoom)))}/mo${rules.cardFactor > 0 ? ` (or cut card limits by ${fmt(Math.ceil(Math.abs(rawRoom) / rules.cardFactor))})` : ''} to restore eligibility; full ${ltvCap}% LTV needs ${targetStressed.toFixed(1)}% DBR.`,
          failReason: 'dbr',
          minSalaryAed: minSalRequired,
        };
      }

      const limited = byDbr < byLtv;
      const cappedByMultipleOnly = limited && maxByIncomeMultiple < byDbrRaw && cardCutNeeded === 0;
      const extraIncomeForMultiple =
        byLtv > maxByIncomeMultiple ? Math.ceil((byLtv - maxByIncomeMultiple) / (12 * rules.incomeMultipleCap)) : 0;
      return {
        ...base,
        verdict: limited ? 'Limited by DBR' : 'Eligible',
        ratePct: rate,
        stressRatePct: stressRate,
        byLtvAed: byLtv,
        byDbrAed: byDbr,
        maxLoanAed: maxLoan,
        shortfallAed,
        emiAed: Math.round(emi),
        stressedEmiAed: Math.round(stressedEmi),
        stressedDbrPct: Math.round(stressed * 10) / 10,
        targetStressedDbrPct: Math.round(targetStressed * 10) / 10,
        excessMonthlyDebtAed: monthlyExcessForFullLtv,
        requiredCardReductionAed: cardCutNeeded,
        downPaymentAed,
        estimatedFeesAed: estFees,
        totalHandoverCashAed: downPaymentAed + estFees,
        minSalaryAed: minSalRequired,
        note: limited
          ? cappedByMultipleOnly
            ? `${rules.incomeMultipleCap}× annual income cap limits loan at ${Math.floor((maxLoan / propVal) * 100)}% LTV (${fmt(maxLoan)} vs ${fmt(byLtv)}). Shortfall ${fmt(shortfallAed)} — add ${fmt(extraIncomeForMultiple)}/mo income or ${fmt(shortfallAed)} down payment.`
            : `DBR caps loan at ${Math.floor((maxLoan / propVal) * 100)}% LTV (${fmt(maxLoan)} vs ${fmt(byLtv)}). Shortfall ${fmt(shortfallAed)} — ${dbrFixText(cardCutNeeded, monthlyExcessForFullLtv, shortfallAed)}.`
          : `${rate}% fixed (stress ${stressRate}%) · full ${ltvCap}% LTV eligible.`,
      };
    },
  );

  const rank: Record<EligibilityRow['verdict'], number> = {
    Eligible: 0,
    'Limited by DBR': 1,
    'Not eligible': 2,
    'Rate not in sheet': 3,
    'Not offered': 4,
  };
  return rows.sort((a, b) => rank[a.verdict] - rank[b.verdict] || (a.ratePct ?? 99) - (b.ratePct ?? 99));
}

/**
 * Produces a complete, human-friendly step-by-step calculation breakdown, exact remediation plan
 * when eligibility is broken or limited, and a Final Handover Cash Summary for UI & Corporate Reports.
 */
export function buildEligibilitySummary(i: EligibilityInput, rows: EligibilityRow[]): EligibilityDetailedSummary {
  const incomeAssessment = assessInputIncome(i);
  const income = incomeAssessment.assessedMonthlyIncomeAed;
  const propVal = Math.max(0, Number(i.propertyValueAed) || 0);
  const rules = resolveUnderwritingRules(i, propVal);
  const personalEmis = Math.max(0, Number(i.existingEmisAed) || 0);
  const apportionedCompanyEmiAed = incomeAssessment.apportionedCompanyEmiAed;
  const existingEmis = personalEmis + apportionedCompanyEmiAed;
  const ccLimits = Math.max(0, Number(i.creditCardLimitsAed) || 0);
  const cardBurdenAed = Math.round(ccLimits * rules.cardFactor);
  const totalExistingDebtAed = Math.round(existingEmis + cardBurdenAed);
  const maxAllowedDebtAed = Math.floor(income * (rules.dbrCapPct / 100));
  const rawRoom = income * (rules.dbrCapPct / 100) - totalExistingDebtAed;
  const emiRoomAed = Math.max(0, Math.floor(rawRoom));
  const emiDeficitAed = rawRoom < 0 ? Math.ceil(Math.abs(rawRoom)) : 0;
  const existingDbrPct = income > 0 ? Number(((totalExistingDebtAed / income) * 100).toFixed(1)) : totalExistingDebtAed > 0 ? 100 : 0;

  const effectiveTenureYears = rules.years;
  const ageCapYears = rules.maxAge;
  const ltvCapPct = rules.ltvCap;
  const maxLoanByLtvAed = Math.round((propVal * ltvCapPct) / 100);
  const incomeMultipleCap = rules.incomeMultipleCap;
  const maxLoanByIncomeMultipleAed = Math.floor(income * 12 * incomeMultipleCap);

  const eligibleCount = rows.filter((r) => r.verdict === 'Eligible').length;
  const limitedCount = rows.filter((r) => r.verdict === 'Limited by DBR').length;
  const ineligibleCount = rows.filter((r) => r.verdict === 'Not eligible').length;

  const benchmarkBank =
    rows.find((r) => r.verdict === 'Eligible') ??
    rows.find((r) => r.verdict === 'Limited by DBR') ??
    rows.find((r) => r.ratePct != null) ??
    null;

  const recommendedLoanAed = benchmarkBank?.maxLoanAed ?? 0;
  const recommendedEmiAed = benchmarkBank?.emiAed ?? 0;
  const recommendedRatePct = benchmarkBank?.ratePct ?? null;
  const recommendedStressRatePct =
    benchmarkBank?.stressRatePct ??
    (rules.stressMode === 'fixed' && rules.customStressRatePct != null
      ? rules.customStressRatePct
      : Number(((rules.customBaseRatePct ?? 3.99) + rules.stressAddPct).toFixed(2)));
  const shortfallVsLtvAed = Math.max(0, maxLoanByLtvAed - recommendedLoanAed);
  const excessMonthly = benchmarkBank?.excessMonthlyDebtAed ?? emiDeficitAed;
  const requiredCardReductionAed = excessMonthly > 0 && rules.cardFactor > 0 ? Math.ceil(excessMonthly / rules.cardFactor) : 0;
  const incomeShortfallForMultiple =
    maxLoanByLtvAed > maxLoanByIncomeMultipleAed
      ? Math.ceil((maxLoanByLtvAed - maxLoanByIncomeMultipleAed) / (12 * incomeMultipleCap))
      : 0;
  const requiredExtraIncomeAed = Math.max(
    excessMonthly > 0 ? Math.ceil(excessMonthly / (rules.dbrCapPct / 100)) : 0,
    incomeShortfallForMultiple,
  );
  const rawMaxAffordablePropertyAed =
    benchmarkBank && ltvCapPct > 0 ? Math.floor(benchmarkBank.byDbrAed / (ltvCapPct / 100)) : 0;
  const isLowerFirstHomeTier =
    i.firstProperty &&
    !i.offPlan &&
    i.residency !== 'non_resident' &&
    i.selfEmployedMethod !== 'bank_credits_low_doc' &&
    i.customLtvCapPct == null &&
    (ltvCapPct === 80 || ltvCapPct === 85);
  const maxAffordablePropertyAed =
    isLowerFirstHomeTier && rawMaxAffordablePropertyAed > 5_000_000 ? 5_000_000 : rawMaxAffordablePropertyAed;

  const overallStatus: EligibilityDetailedSummary['overallStatus'] =
    eligibleCount > 0 ? 'Eligible' : limitedCount > 0 ? 'Limited by DBR' : 'Not Eligible';

  const terms = benchmarkBank ? benchmarkBank.bank.profiles[benchmarkBank.profile] : null;
  const pfPct = rules.customProcessingFeePct ?? (terms?.processingFeePct ?? 0);
  const pfMin = rules.customProcessingFeePct != null ? 0 : (terms?.processingFeeMinAed ?? 0);
  const closing = eligibilityClosing(
    i,
    propVal,
    recommendedLoanAed,
    benchmarkBank ? benchmarkBank.bank : { valuationFeeAed: 3150 },
    terms || rules.customProcessingFeePct != null ? { pct: pfPct, minAed: pfMin } : { pct: 0, minAed: 0 },
    rules.customVatPct,
  );
  const valFee = closing.valuation;
  const bankPf = closing.processing;
  const downPaymentAed = closing.downPaymentAed;
  const totalFeesAed = closing.totalFees;
  const totalCashAtHandoverAed = Math.round((downPaymentAed + totalFeesAed) * 100) / 100;

  const remediationSteps: string[] = [...incomeAssessment.policyWarnings];
  let advisorRemark = '';

  if (overallStatus === 'Eligible') {
    advisorRemark = `Approved for full ${ltvCapPct}% LTV (${fmt(recommendedLoanAed)}) across ${eligibleCount} UAE bank${eligibleCount > 1 ? 's' : ''}. Best indicative rate: ${recommendedRatePct}% (${fmt(recommendedEmiAed)}/mo EMI, ${benchmarkBank?.stressedDbrPct ?? 0}% stressed DBR vs ${rules.dbrCapPct}% cap at ${recommendedStressRatePct.toFixed(2)}% stress).`;
    remediationSteps.push(`Proceed to Bank Pre-Approval with ${benchmarkBank?.bank.name || 'top-ranked lender'} (est. 3–5 working days).`);
    remediationSteps.push(`Prepare ${fmt(totalCashAtHandoverAed)} total cash at handover (${fmt(downPaymentAed)} down payment + ${fmt(totalFeesAed)} DLD/bank fees).`);
  } else if (overallStatus === 'Limited by DBR') {
    advisorRemark = `Partially eligible (DBR limited): assessed income supports ${fmt(recommendedLoanAed)} (${propVal > 0 ? Math.floor((recommendedLoanAed / propVal) * 100) : 0}% LTV) instead of full ${ltvCapPct}% LTV (${fmt(maxLoanByLtvAed)}) — shortfall of ${fmt(shortfallVsLtvAed)}.`;
    remediationSteps.push(`Option A (Extra Down Payment): Proceed immediately with ${fmt(recommendedLoanAed)} loan by bringing ${fmt(downPaymentAed)} down payment (${fmt(shortfallVsLtvAed)} above standard ${100 - ltvCapPct}%).`);
    if (requiredCardReductionAed > 0 && ccLimits > 0) {
      remediationSteps.push(`Option B (Cancel / Lower Credit Cards): Reduce total card limits by ${fmt(Math.min(ccLimits, requiredCardReductionAed))} to free up to ${fmt(Math.round(Math.min(ccLimits, requiredCardReductionAed) * rules.cardFactor))}/mo in DBR.`);
    }
    if (requiredExtraIncomeAed > 0) {
      remediationSteps.push(`Option C (Co-Borrower / Bonus / Rental Income): Add ${fmt(requiredExtraIncomeAed)}/mo verified income to unlock full ${ltvCapPct}% LTV.`);
    }
    if (maxAffordablePropertyAed > 0) {
      remediationSteps.push(`Option D (Target Budget Fit): At current DBR, full ${ltvCapPct}% LTV works on properties up to ${fmt(maxAffordablePropertyAed)}.`);
    }
  } else {
    const firstIneligible = rows.find((r) => r.verdict === 'Not eligible');
    if (propVal <= 0 || income <= 0) {
      advisorRemark = 'Incomplete inputs: please enter both Income Details and Property Value above AED 0 to calculate UAE bank eligibility and handover cash.';
    } else if (emiDeficitAed > 0) {
      advisorRemark = `Eligibility broken under ${rules.dbrCapPct}% DBR cap: existing liabilities (${fmt(totalExistingDebtAed)}/mo = ${existingDbrPct}% DBR) already exceed ${rules.dbrCapPct}% of assessed monthly income (${fmt(maxAllowedDebtAed)}/mo) by ${fmt(emiDeficitAed)}/mo. No bank can lend until monthly debt is reduced.`;
      remediationSteps.push(`Step 1 (Restore ${rules.dbrCapPct}% Cap): Clear ${fmt(emiDeficitAed)}/mo of existing loan EMIs${rules.cardFactor > 0 ? ` OR cancel/reduce credit card limits by ${fmt(Math.ceil(emiDeficitAed / rules.cardFactor))}` : ''} to bring existing DBR back within cap.`);
      remediationSteps.push(`Step 2 (Unlock Full ${ltvCapPct}% LTV = ${fmt(maxLoanByLtvAed)}): Free a total of ${fmt(excessMonthly)}/mo in DBR${requiredCardReductionAed > 0 ? ` (equivalent to ${fmt(requiredCardReductionAed)} in card limits)` : ''} OR add ${fmt(requiredExtraIncomeAed)}/mo income.`);
      remediationSteps.push(`Step 3 (Cash Purchase Fallback): Without debt restructuring, full handover cash required would be ${fmt(totalCashAtHandoverAed)}.`);
    } else if (firstIneligible?.note) {
      advisorRemark = `Eligibility blocked across UAE partner banks: ${firstIneligible.note}`;
      remediationSteps.push('Add a qualified Co-Borrower who meets age and minimum salary criteria, or adjust underwriting inputs.');
    } else {
      advisorRemark = `No matching UAE bank product available for this residency/profile combination (${i.residency.replace('_', ' ')} · ${i.employment}). Review profile or preference filters.`;
      remediationSteps.push('Switch Bank Type filter to "Islamic and conventional" or adjust Residency / Loan Profile.');
    }
  }

  const calculationSteps: Array<{ label: string; formula: string; result: string }> = [];
  if (incomeAssessment.usedFormulaDerivation || i.employment === 'self_employed' || i.residency === 'non_resident') {
    calculationSteps.push({
      label: `0. ${incomeAssessment.formulaHeadline}`,
      formula: incomeAssessment.formulaDetail,
      result: `${fmt(income)} / mo assessed`,
    });
  }

  const liabilityFormula =
    apportionedCompanyEmiAed > 0
      ? `${fmt(personalEmis)} personal + ${fmt(apportionedCompanyEmiAed)} company share EMIs + (${fmt(ccLimits)} cards × ${rules.cardLimitFactorPct}% = ${fmt(cardBurdenAed)})`
      : `${fmt(personalEmis)} EMIs + (${fmt(ccLimits)} cards × ${rules.cardLimitFactorPct}% = ${fmt(cardBurdenAed)})`;

  const stressFormula =
    rules.stressMode === 'fixed' && rules.customStressRatePct != null
      ? `Custom fixed stress rate ${rules.customStressRatePct}% · ${effectiveTenureYears} yrs`
      : `${recommendedRatePct != null ? `${recommendedRatePct}% rate + ${rules.stressAddPct}% buffer` : `Standard +${rules.stressAddPct}% stress`} · ${effectiveTenureYears} yrs`;

  calculationSteps.push(
    {
      label: `1. Monthly Income & ${rules.dbrCapPct}% DBR Cap`,
      formula: `${fmt(income)} × ${rules.dbrCapPct}% · ${incomeMultipleCap}× Annual Cap (${fmt(maxLoanByIncomeMultipleAed)})`,
      result: `${fmt(maxAllowedDebtAed)} / mo max total debt`,
    },
    {
      label: '2. Existing Monthly Obligations',
      formula: liabilityFormula,
      result: `${fmt(totalExistingDebtAed)} / mo (${existingDbrPct}% existing DBR)`,
    },
    {
      label: '3. Available Monthly Room for Mortgage',
      formula: `${fmt(maxAllowedDebtAed)} − ${fmt(totalExistingDebtAed)}`,
      result: emiDeficitAed > 0 ? `AED 0 (Over ${rules.dbrCapPct}% cap by ${fmt(emiDeficitAed)}/mo)` : `${fmt(emiRoomAed)} / mo available`,
    },
    {
      label: '4. Stress Test Rate & Max Tenure',
      formula: stressFormula,
      result: `${recommendedStressRatePct.toFixed(2)}% stress rate (${effectiveTenureYears * 12} months)`,
    },
    {
      label: '5. Max Loan by DBR vs LTV Cap',
      formula: `DBR Max ${fmt(benchmarkBank?.byDbrAed ?? 0)} vs LTV ${ltvCapPct}% (${fmt(maxLoanByLtvAed)})`,
      result: `${fmt(recommendedLoanAed)} recommended (${shortfallVsLtvAed > 0 ? `${fmt(shortfallVsLtvAed)} below LTV` : 'Full LTV'})`,
    },
    {
      label: '6. Final Handover Cash Required',
      formula: `${fmt(downPaymentAed)} Down Payment + ${fmt(totalFeesAed)} ${closing.feeLines.filter(l => l.amountAed > 0).map(l => l.label.replace(/ fee$/i, '')).join(', ') || 'fees'}`,
      result: `${fmt(totalCashAtHandoverAed)} total cash at handover`,
    },
  );

  return {
    monthlyIncomeAed: income,
    incomeAssessment,
    apportionedCompanyEmiAed,
    incomeMultipleCap,
    maxLoanByIncomeMultipleAed,
    propertyValueAed: propVal,
    maxAllowedDebtAed,
    existingEmisAed: existingEmis,
    cardBurdenAed,
    totalExistingDebtAed,
    existingDbrPct,
    emiRoomAed,
    emiDeficitAed,
    ltvCapPct,
    maxLoanByLtvAed,
    effectiveTenureYears,
    ageCapYears,
    appliedRules: {
      stressMode: rules.stressMode,
      stressAddPct: rules.stressAddPct,
      customStressRatePct: rules.customStressRatePct,
      customBaseRatePct: rules.customBaseRatePct,
      dbrCapPct: rules.dbrCapPct,
      cardLimitFactorPct: rules.cardLimitFactorPct,
      ltvCapPct,
      incomeMultipleCap,
      ageCapYears,
      bonusCreditPct: rules.bonusCreditPct,
      rentalCreditPct: rules.rentalCreditPct,
      customProcessingFeePct: rules.customProcessingFeePct,
      customVatPct: rules.customVatPct,
      hasCustomOverrides: rules.hasCustomOverrides,
    },
    eligibleCount,
    limitedCount,
    ineligibleCount,
    overallStatus,
    benchmarkBank,
    recommendedLoanAed,
    recommendedEmiAed,
    recommendedRatePct,
    recommendedStressRatePct,
    shortfallVsLtvAed,
    requiredCardReductionAed,
    requiredExtraIncomeAed,
    maxAffordablePropertyAed,
    handover: {
      propertyValueAed: propVal,
      loanAmountAed: recommendedLoanAed,
      downPaymentAed,
      dldTransferFeeAed: closing.dld,
      agencyFeeAed: closing.agency,
      trusteeFeeAed: closing.trustee,
      mortgageRegFeeAed: closing.mreg,
      valuationFeeAed: valFee,
      bankProcessingFeeAed: bankPf,
      feeLines: closing.feeLines,
      totalFeesAed,
      totalCashAtHandoverAed,
      estimatedMonthlyEmiAed: recommendedEmiAed,
    },
    advisorRemark,
    remediationSteps,
    calculationSteps,
  };
}

export type EligibilityCheckStatus = 'pass' | 'warn' | 'fail';

export interface EligibilityCheck {
  key: string;
  label: string;
  status: EligibilityCheckStatus;
  /** Short figure for the check, e.g. "38.2% of 50% cap". */
  value: string;
  detail: string;
}

export interface EligibilityRecommendation {
  key: string;
  /** go = ready to act; fix = removes a blocker; option = another way to close a gap. */
  tone: 'go' | 'fix' | 'option';
  title: string;
  detail: string;
}

export interface EligibilityAssessment {
  status: 'eligible' | 'limited' | 'not_eligible';
  headline: string;
  checks: EligibilityCheck[];
  recommendations: EligibilityRecommendation[];
  passCount: number;
  warnCount: number;
  failCount: number;
}

const DOCUMENTS_BY_PROFILE: Record<'salaried' | 'self_employed' | 'non_resident', string> = {
  salaried:
    'Passport, visa and Emirates ID; salary certificate; last 3 payslips; 6 months salary-account statements; credit card and loan statements.',
  self_employed:
    'Passport, visa and Emirates ID; trade licence and MOA; 2 years audited financials; 6–12 months personal and company bank statements; credit card and loan statements.',
  non_resident:
    'Passport; proof of income (salary certificate or company documents); 6 months bank statements; credit report from the home country; proof of address.',
};

/**
 * Pass / warn / fail checklist and numbered recommendations for one eligibility run.
 * Uses the same rows and summary as the desk, so every figure matches the tables.
 */
export function buildEligibilityAssessment(
  i: EligibilityInput,
  rows: EligibilityRow[],
  summary: EligibilityDetailedSummary = buildEligibilitySummary(i, rows),
  /** Verdicts of every bank shown to the user (rate-sheet banks plus panel banks), for the bank count. */
  shownVerdicts: Array<EligibilityRow['verdict']> = rows.map((r) => r.verdict),
): EligibilityAssessment {
  const checks: EligibilityCheck[] = [];
  const recs: EligibilityRecommendation[] = [];
  const s = summary;
  const cap = s.appliedRules.dbrCapPct;
  const income = s.monthlyIncomeAed;
  const propVal = s.propertyValueAed;
  const pct = (n: number) => `${Number(n.toFixed(1))}%`;
  const priced = rows.filter((r) => r.verdict !== 'Not offered' && r.verdict !== 'Rate not in sheet');

  // 1. Inputs
  const missing = [propVal <= 0 ? 'property value' : '', income <= 0 ? 'assessed income' : ''].filter(Boolean);
  checks.push({
    key: 'inputs',
    label: 'Property value and income',
    status: missing.length ? 'fail' : 'pass',
    value: missing.length ? `Missing ${missing.join(' and ')}` : `${fmt(propVal)} · ${fmt(income)}/mo`,
    detail: missing.length
      ? `Enter the ${missing.join(' and ')} to test eligibility.`
      : `Property ${fmt(propVal)}; assessed monthly income ${fmt(income)}.`,
  });

  // 2. Age and tenure
  const requestedTenure = Math.max(1, Math.min(25, i.tenureYears || 25));
  if (i.ageYears == null || !Number.isFinite(i.ageYears)) {
    checks.push({
      key: 'age',
      label: 'Age and tenure',
      status: 'warn',
      value: `${s.effectiveTenureYears} yrs (age not entered)`,
      detail: `Enter the client's age to check the ${s.ageCapYears}-year age limit at loan maturity.`,
    });
  } else {
    const age = i.ageYears;
    const endAge = age + s.effectiveTenureYears;
    const ageFail = age < 21 || age >= s.ageCapYears;
    const capped = !ageFail && s.effectiveTenureYears < requestedTenure;
    checks.push({
      key: 'age',
      label: 'Age and tenure',
      status: ageFail ? 'fail' : capped ? 'warn' : 'pass',
      value: ageFail ? `Age ${age}` : `${s.effectiveTenureYears} yrs · ends at ${endAge}`,
      detail: age < 21
        ? `Age ${age} is below the 21-year minimum.`
        : ageFail
          ? `Age ${age} is at or past the ${s.ageCapYears}-year limit at maturity.`
          : capped
            ? `Tenure cut from ${requestedTenure} to ${s.effectiveTenureYears} years so the loan ends by age ${s.ageCapYears}.`
            : `Age ${age} + ${s.effectiveTenureYears} years = ${endAge}, within the ${s.ageCapYears}-year limit.`,
    });
  }

  // 3. Bank minimum income
  if (income > 0 && priced.length) {
    const salaryFails = priced.filter((r) => r.failReason === 'min_salary');
    const highestMin = Math.max(0, ...priced.map((r) => r.minSalaryAed ?? 0));
    const lowestMin = Math.min(...priced.map((r) => r.minSalaryAed ?? 0));
    checks.push({
      key: 'min_salary',
      label: 'Bank minimum income',
      status: salaryFails.length === 0 ? 'pass' : salaryFails.length === priced.length ? 'fail' : 'warn',
      value: salaryFails.length ? `${salaryFails.length} of ${priced.length} banks below minimum` : `Meets all ${priced.length} banks`,
      detail: salaryFails.length
        ? `${fmt(income)}/mo is under the minimum of ${salaryFails.map((r) => r.bank.name).slice(0, 4).join(', ')}${salaryFails.length > 4 ? ` and ${salaryFails.length - 4} more` : ''} (from ${fmt(Math.min(...salaryFails.map((r) => r.minSalaryAed ?? 0)))}/mo).`
        : highestMin > 0
          ? `${fmt(income)}/mo meets every bank's minimum (${lowestMin === highestMin ? fmt(highestMin) : `${fmt(lowestMin)}–${fmt(highestMin)}`}/mo).`
          : `${fmt(income)}/mo; no minimum income set for this profile.`,
    });
  }

  // 4. Existing debt burden
  checks.push({
    key: 'existing_dbr',
    label: 'Existing debt burden (DBR)',
    status: s.emiDeficitAed > 0 ? 'fail' : s.existingDbrPct > cap * 0.6 ? 'warn' : 'pass',
    value: `${pct(s.existingDbrPct)} of ${cap}% cap`,
    detail: s.emiDeficitAed > 0
      ? `Existing debts ${fmt(s.totalExistingDebtAed)}/mo already exceed ${cap}% of income (${fmt(s.maxAllowedDebtAed)}/mo) by ${fmt(s.emiDeficitAed)}/mo.`
      : `Existing debts ${fmt(s.totalExistingDebtAed)}/mo (EMIs ${fmt(s.existingEmisAed)} + cards ${fmt(s.cardBurdenAed)}); room left for the mortgage ${fmt(s.emiRoomAed)}/mo.`,
  });

  // 5. Stressed DBR at the recommended loan
  const bench = s.benchmarkBank;
  if (bench && s.recommendedLoanAed > 0) {
    const stressed = bench.stressedDbrPct;
    checks.push({
      key: 'stressed_dbr',
      label: 'Stress-tested DBR',
      status: stressed <= cap + 0.05 ? 'pass' : 'fail',
      value: `${pct(stressed)} at ${s.recommendedStressRatePct.toFixed(2)}%`,
      detail: `With the ${fmt(s.recommendedLoanAed)} loan at a ${s.recommendedStressRatePct.toFixed(2)}% stress rate, total debt is ${pct(stressed)} of income (cap ${cap}%).`,
    });
  } else {
    checks.push({
      key: 'stressed_dbr',
      label: 'Stress-tested DBR',
      status: 'fail',
      value: 'No loan passes',
      detail: `No bank can lend while the stress-tested debt burden is above ${cap}%.`,
    });
  }

  // 6. LTV and down payment
  const minDown = Math.max(0, propVal - s.maxLoanByLtvAed);
  const loanLtv = propVal > 0 ? Math.floor((s.recommendedLoanAed / propVal) * 100) : 0;
  checks.push({
    key: 'ltv',
    label: `Loan-to-value (${s.ltvCapPct}% cap)`,
    status: s.recommendedLoanAed <= 0 ? 'fail' : s.shortfallVsLtvAed > 0 ? 'warn' : 'pass',
    value: s.recommendedLoanAed > 0 ? `${loanLtv}% · ${fmt(s.recommendedLoanAed)}` : 'No loan',
    detail: s.recommendedLoanAed <= 0
      ? `Full ${s.ltvCapPct}% LTV would be ${fmt(s.maxLoanByLtvAed)}; nothing passes yet.`
      : s.shortfallVsLtvAed > 0
        ? `Income supports ${fmt(s.recommendedLoanAed)} (${loanLtv}%) instead of ${fmt(s.maxLoanByLtvAed)} (${s.ltvCapPct}%): ${fmt(s.shortfallVsLtvAed)} more down payment needed.`
        : `Full ${s.ltvCapPct}% LTV: loan ${fmt(s.recommendedLoanAed)}, minimum down payment ${fmt(minDown)}.`,
  });

  // 7. Income multiple
  if (income > 0 && propVal > 0) {
    const overMultiple = s.maxLoanByLtvAed > s.maxLoanByIncomeMultipleAed;
    checks.push({
      key: 'income_multiple',
      label: `Income multiple (${s.incomeMultipleCap}× annual)`,
      status: overMultiple ? 'warn' : 'pass',
      value: `Up to ${fmt(s.maxLoanByIncomeMultipleAed)}`,
      detail: overMultiple
        ? `${s.incomeMultipleCap}× annual income allows ${fmt(s.maxLoanByIncomeMultipleAed)}, below the ${fmt(s.maxLoanByLtvAed)} LTV loan.`
        : `${s.incomeMultipleCap}× annual income allows ${fmt(s.maxLoanByIncomeMultipleAed)}, above the LTV loan.`,
    });
  }

  // 8. Credit cards
  const cards = Math.max(0, Number(i.creditCardLimitsAed) || 0);
  checks.push({
    key: 'cards',
    label: 'Credit card limits',
    status: cards > 0 && s.requiredCardReductionAed > 0 ? 'warn' : 'pass',
    value: cards > 0 ? `${fmt(cards)} → ${fmt(s.cardBurdenAed)}/mo` : 'None declared',
    detail: cards > 0
      ? `Banks count ${s.appliedRules.cardLimitFactorPct}% of total limits (${fmt(s.cardBurdenAed)}/mo) as debt even when unused.${s.requiredCardReductionAed > 0 ? ` Cutting limits by ${fmt(Math.min(cards, s.requiredCardReductionAed))} frees ${fmt(Math.round(Math.min(cards, s.requiredCardReductionAed) * s.appliedRules.cardLimitFactorPct / 100))}/mo.` : ''}`
      : 'No card limits count against the debt burden.',
  });

  // 9. Bank coverage, over every bank the user sees
  const fullCount = shownVerdicts.filter((v) => v === 'Eligible').length;
  const reducedCount = shownVerdicts.filter((v) => v === 'Limited by DBR').length;
  const askCount = shownVerdicts.filter((v) => v === 'Rate not in sheet').length;
  const noCount = shownVerdicts.length - fullCount - reducedCount - askCount;
  checks.push({
    key: 'banks',
    label: 'Banks that can lend',
    status: fullCount > 0 ? 'pass' : reducedCount > 0 ? 'warn' : 'fail',
    value: `${fullCount} full · ${reducedCount} reduced · ${noCount} no${askCount ? ` · ${askCount} ask` : ''}`,
    detail: fullCount > 0
      ? `${fullCount} of ${shownVerdicts.length} banks approve the full ${s.ltvCapPct}% LTV${reducedCount ? `; ${reducedCount} more at a reduced loan` : ''}.`
      : reducedCount > 0
        ? `${reducedCount} of ${shownVerdicts.length} banks can lend a reduced amount; none at full LTV.`
        : `None of the ${shownVerdicts.length} banks can lend on these figures.`,
  });

  // 10. Income policy notes
  s.incomeAssessment.policyWarnings.forEach((w, idx) =>
    checks.push({ key: `policy_${idx}`, label: 'Income policy', status: 'warn', value: 'Check', detail: w }),
  );

  // Recommendations
  const status: EligibilityAssessment['status'] =
    s.overallStatus === 'Eligible' ? 'eligible' : s.overallStatus === 'Limited by DBR' ? 'limited' : 'not_eligible';
  const docKey = i.residency === 'non_resident' ? 'non_resident' : i.employment;

  if (missing.length) {
    recs.push({ key: 'inputs', tone: 'fix', title: `Enter the ${missing.join(' and ')}`, detail: 'Eligibility needs both to run the DBR and LTV tests.' });
  } else {
    if (status === 'eligible') {
      const top = rows.filter((r) => r.verdict === 'Eligible').slice(0, 3);
      recs.push({
        key: 'apply',
        tone: 'go',
        title: `Apply to ${top.map((r) => r.bank.name).join(', ')}`,
        detail: top.map((r) => `${r.bank.name}: ${r.ratePct}% · EMI ${fmt(r.emiAed)}/mo · loan ${fmt(r.maxLoanAed)}`).join(' | '),
      });
    } else if (status === 'limited') {
      const top = rows.filter((r) => r.verdict === 'Limited by DBR').slice(0, 3);
      recs.push({
        key: 'apply_reduced',
        tone: 'go',
        title: `Proceed at ${fmt(s.recommendedLoanAed)} with ${top.map((r) => r.bank.name).join(', ')}`,
        detail: `Bring ${fmt(s.handover.downPaymentAed)} down payment (${fmt(s.shortfallVsLtvAed)} above the standard ${100 - s.ltvCapPct}%), or use one of the options below to reach the full ${s.ltvCapPct}% LTV.`,
      });
    }

    const excess = bench?.excessMonthlyDebtAed ?? s.emiDeficitAed;
    const restoresCapOnly = s.emiDeficitAed > 0 && excess <= s.emiDeficitAed;
    if (status !== 'eligible' && excess > 0) {
      if (s.existingEmisAed > 0) {
        const clear = Math.min(s.existingEmisAed, excess);
        recs.push({
          key: 'clear_emis',
          tone: 'fix',
          title: `Close loans worth ${fmt(clear)}/mo in EMIs`,
          detail: clear < excess
            ? `Frees ${fmt(clear)} of the ${fmt(excess)}/mo needed; combine with a card or income step.`
            : restoresCapOnly
              ? `Brings existing debts back within the ${cap}% cap so banks can lend again.`
              : `Frees the ${fmt(excess)}/mo needed for the full ${s.ltvCapPct}% LTV loan of ${fmt(s.maxLoanByLtvAed)}.`,
        });
      }
      if (cards > 0 && s.requiredCardReductionAed > 0) {
        const cut = Math.min(cards, s.requiredCardReductionAed);
        recs.push({
          key: 'cut_cards',
          tone: 'fix',
          title: `Reduce or cancel card limits by ${fmt(cut)}`,
          detail: cut < s.requiredCardReductionAed
            ? `Cancelling every card frees ${fmt(s.cardBurdenAed)}/mo, short of the ${fmt(excess)}/mo needed; combine with another step.`
            : `Frees ${fmt(Math.round(cut * s.appliedRules.cardLimitFactorPct / 100))}/mo. Ask for a liability letter showing the new limit.`,
        });
      }
    }
    if (status !== 'eligible' && s.requiredExtraIncomeAed > 0) {
      recs.push({
        key: 'extra_income',
        tone: 'option',
        title: `Add ${fmt(s.requiredExtraIncomeAed)}/mo of provable income`,
        detail: 'A co-borrower (spouse or close relative), documented bonus or rental income closes the gap.',
      });
    }
    if (status === 'limited' && s.shortfallVsLtvAed > 0) {
      recs.push({
        key: 'extra_down',
        tone: 'option',
        title: `Bring ${fmt(s.shortfallVsLtvAed)} extra down payment`,
        detail: `Keeps this property: loan ${fmt(s.recommendedLoanAed)}, total cash ${fmt(s.handover.totalCashAtHandoverAed)} including fees.`,
      });
    }
    if (status !== 'eligible' && s.maxAffordablePropertyAed > 0 && s.maxAffordablePropertyAed < propVal) {
      recs.push({
        key: 'budget',
        tone: 'option',
        title: `Target properties up to ${fmt(s.maxAffordablePropertyAed)}`,
        detail: `At the current debt burden the full ${s.ltvCapPct}% LTV fits a price up to ${fmt(s.maxAffordablePropertyAed)}.`,
      });
    }

    // Longer tenure, where the age limit still allows it.
    const ageRoom = i.ageYears != null && Number.isFinite(i.ageYears) ? s.ageCapYears - i.ageYears : 25;
    const maxTenure = Math.max(1, Math.min(25, Math.floor(ageRoom)));
    if (status !== 'eligible' && maxTenure > s.effectiveTenureYears) {
      const alt = evaluateBanks({ ...i, tenureYears: maxTenure });
      const altBest = alt.find((r) => r.verdict === 'Eligible') ?? alt.find((r) => r.verdict === 'Limited by DBR');
      if (altBest && altBest.maxLoanAed > s.recommendedLoanAed) {
        recs.push({
          key: 'tenure',
          tone: 'option',
          title: `Extend tenure to ${maxTenure} years`,
          detail: `Loan rises from ${fmt(s.recommendedLoanAed)} to ${fmt(altBest.maxLoanAed)} (EMI ${fmt(altBest.emiAed)}/mo with ${altBest.bank.name}).`,
        });
      }
    }

    // Bank type filter
    if (status !== 'eligible' && i.preference !== 'all') {
      const alt = evaluateBanks({ ...i, preference: 'all' });
      const more = alt.filter((r) => r.verdict === 'Eligible').length;
      if (more > 0) {
        recs.push({
          key: 'preference',
          tone: 'option',
          title: `Include ${i.preference === 'islamic' ? 'conventional' : 'Islamic'} banks`,
          detail: `${more} bank${more > 1 ? 's' : ''} approve the full LTV once both bank types are considered.`,
        });
      }
    }

    const salaryFails = priced.filter((r) => r.failReason === 'min_salary');
    if (salaryFails.length && salaryFails.length === priced.length) {
      const lowest = Math.min(...salaryFails.map((r) => r.minSalaryAed ?? 0));
      recs.push({
        key: 'min_salary',
        tone: 'fix',
        title: `Reach ${fmt(lowest)}/mo assessed income`,
        detail: `Add a co-borrower or documented income of ${fmt(Math.max(0, lowest - income))}/mo to meet the lowest bank minimum.`,
      });
    }
    const ageCheck = checks.find((c) => c.key === 'age');
    if (ageCheck?.status === 'fail') {
      recs.push({
        key: 'age',
        tone: 'fix',
        title: 'Age limit blocks the loan',
        detail: `The loan must end by age ${s.ageCapYears}. Consider a co-borrower within the age limit or a cash purchase.`,
      });
    } else if (ageCheck?.status === 'warn' && i.ageYears != null && s.effectiveTenureYears < 10) {
      recs.push({
        key: 'age',
        tone: 'fix',
        title: `Only ${s.effectiveTenureYears} year${s.effectiveTenureYears > 1 ? 's' : ''} left before the age limit`,
        detail: `A short tenure keeps the EMI high. Ask banks with a higher maturity age, add a co-borrower within the limit, or plan a larger down payment.`,
      });
    }

    if (status !== 'not_eligible') {
      recs.push({
        key: 'cash',
        tone: 'go',
        title: `Arrange ${fmt(s.handover.totalCashAtHandoverAed)} cash`,
        detail: `${fmt(s.handover.downPaymentAed)} down payment + ${fmt(s.handover.totalFeesAed)} fees (${s.handover.feeLines.filter((l) => l.amountAed > 0).map((l) => `${l.label} ${fmt(l.amountAed)}`).join(', ') || 'no fees'}).`,
      });
      recs.push({ key: 'documents', tone: 'go', title: 'Collect documents for pre-approval', detail: DOCUMENTS_BY_PROFILE[docKey] });
    }
  }

  const passCount = checks.filter((c) => c.status === 'pass').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;
  const headline =
    status === 'eligible'
      ? `Eligible: ${fmt(s.recommendedLoanAed)} at ${s.ltvCapPct}% LTV with ${s.eligibleCount} bank${s.eligibleCount > 1 ? 's' : ''}`
      : status === 'limited'
        ? `Eligible for a reduced loan: ${fmt(s.recommendedLoanAed)} (${loanLtv}% LTV)`
        : 'Not eligible on the current figures';
  return { status, headline, checks, recommendations: recs, passCount, warnCount, failCount };
}
