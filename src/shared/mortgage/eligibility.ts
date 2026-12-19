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
        note: limited
          ? cappedByMultipleOnly
            ? `${rules.incomeMultipleCap}× annual income cap limits loan at ${Math.floor((maxLoan / propVal) * 100)}% LTV (${fmt(maxLoan)} vs ${fmt(byLtv)}). Shortfall ${fmt(shortfallAed)} — add ${fmt(extraIncomeForMultiple)}/mo income or ${fmt(shortfallAed)} down payment.`
            : `DBR caps loan at ${Math.floor((maxLoan / propVal) * 100)}% LTV (${fmt(maxLoan)} vs ${fmt(byLtv)}). Shortfall ${fmt(shortfallAed)} — cut card limits by ${fmt(cardCutNeeded)} or add ${fmt(shortfallAed)} down payment.`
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
