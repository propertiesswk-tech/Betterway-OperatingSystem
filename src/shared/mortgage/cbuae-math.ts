
import { buildClosingCostLines, DEFAULT_FEES, type CostLine, type ProposalFees, type TransactionType } from './proposal-sheet';

export type CbuaeResidency = 'uae_national' | 'expat_resident' | 'non_resident';
export type CbuaeBorrowerProfile =
  | 'salaried'
  | 'self_employed_full'
  | 'self_employed_low_doc'
  | 'non_resident'
  | 'non_resident_salaried'
  | 'non_resident_self_employed';

export type SelfEmployedMethod = 'turnover_12m' | 'audited_net_profit' | 'bank_credits_low_doc';

export type SelfEmployedIndustryKey =
  | 'trading'
  | 'contracting'
  | 'retail_fb'
  | 'manufacturing'
  | 'real_estate'
  | 'consulting'
  | 'tech_saas'
  | 'healthcare'
  | 'custom';

export interface SelfEmployedIndustryBenchmark {
  key: SelfEmployedIndustryKey;
  label: string;
  defaultMarginPct: number;
  bankRangeLabel: string;
}

/** Current 2026 UAE Tier-1 Bank Underwriting Net Margin Benchmarks for 12-Month Company Turnover (CTO) Assessment. */
export const SELF_EMPLOYED_INDUSTRY_MARGINS: readonly SelfEmployedIndustryBenchmark[] = [
  { key: 'trading', label: 'General Trading / Import-Export', defaultMarginPct: 10, bankRangeLabel: '7% – 12%' },
  { key: 'contracting', label: 'Contracting / Construction / Fit-Out', defaultMarginPct: 10, bankRangeLabel: '8% – 12%' },
  { key: 'retail_fb', label: 'Retail / F&B / Hospitality', defaultMarginPct: 12, bankRangeLabel: '10% – 15%' },
  { key: 'manufacturing', label: 'Manufacturing / Logistics', defaultMarginPct: 12, bankRangeLabel: '10% – 15%' },
  { key: 'real_estate', label: 'Real Estate Brokerage / Property Mgmt', defaultMarginPct: 12, bankRangeLabel: '10% – 15%' },
  { key: 'consulting', label: 'Professional Services / Consulting / Legal', defaultMarginPct: 15, bankRangeLabel: '15% – 20%' },
  { key: 'tech_saas', label: 'Technology / IT / SaaS / Digital', defaultMarginPct: 18, bankRangeLabel: '15% – 20%' },
  { key: 'healthcare', label: 'Medical Clinic / Healthcare Practice', defaultMarginPct: 20, bankRangeLabel: '18% – 25%' },
  { key: 'custom', label: 'Custom Bank Policy Margin %', defaultMarginPct: 12, bankRangeLabel: 'Policy Override' },
] as const;

export function getIndustryMarginDefault(key?: SelfEmployedIndustryKey): number {
  return SELF_EMPLOYED_INDUSTRY_MARGINS.find((i) => i.key === key)?.defaultMarginPct ?? 12;
}

/**
 * Bidirectional Employment Type <-> Residency synchroniser.
 * Changing Employment updates Residency automatically; reversing Residency updates Employment automatically.
 */
export function syncEmploymentAndResidency(params: {
  changed: 'employment' | 'residency';
  employment: CbuaeBorrowerProfile;
  residency: CbuaeResidency;
}): { employment: CbuaeBorrowerProfile; residency: CbuaeResidency } {
  const { changed, employment, residency } = params;
  const isNonResEmp =
    employment === 'non_resident' ||
    employment === 'non_resident_salaried' ||
    employment === 'non_resident_self_employed';

  if (changed === 'employment') {
    if (isNonResEmp) {
      return {
        employment: employment === 'non_resident' ? 'non_resident_salaried' : employment,
        residency: 'non_resident',
      };
    }
    return {
      employment,
      residency: residency === 'non_resident' ? 'expat_resident' : residency,
    };
  }

  // Reversed: Residency changed -> match Employment type automatically
  if (residency === 'non_resident') {
    if (employment === 'self_employed_full' || employment === 'self_employed_low_doc') {
      return { employment: 'non_resident_self_employed', residency: 'non_resident' };
    }
    if (employment === 'non_resident_self_employed') {
      return { employment: 'non_resident_self_employed', residency: 'non_resident' };
    }
    return { employment: 'non_resident_salaried', residency: 'non_resident' };
  }

  // Resident (UAE Expat or UAE National)
  if (employment === 'non_resident_self_employed') {
    return { employment: 'self_employed_full', residency };
  }
  if (employment === 'non_resident_salaried' || employment === 'non_resident') {
    return { employment: 'salaried', residency };
  }
  return { employment, residency };
}

export interface IncomeAssessmentInput {
  residency: CbuaeResidency;
  borrowerProfile: CbuaeBorrowerProfile;
  monthlyIncomeAed: number;
  annualBonusAed?: number;
  annualRentalIncomeAed?: number;
  // Self-Employed (Resident or Non-Resident)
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
  // Non-Resident overseas income haircut
  foreignIncomeHaircutPct?: number;
  // Optional editable underwriting recognition percentages (defaults: 50% bonus, 80% rental)
  bonusCreditPct?: number;
  rentalCreditPct?: number;
}

export interface IncomeAssessmentResult {
  assessedMonthlyIncomeAed: number;
  grossMonthlyBeforeHaircutAed: number;
  apportionedCompanyEmiAed: number;
  rentalMonthlyAddBackAed: number;
  bonusMonthlyAddBackAed: number;
  methodUsed: 'salaried' | SelfEmployedMethod;
  isSelfEmployed: boolean;
  isNonResident: boolean;
  usedFormulaDerivation: boolean;
  formulaHeadline: string;
  formulaDetail: string;
  policyWarnings: string[];
}

/**
 * 2026 UAE Bank Underwriting Income Assessment Engine:
 * - Salaried: Base Salary + 50% Annual Bonus/12 + 80% Verified UAE Rental/12
 * - Self-Employed 12M Company Turnover (CTO): (12M Credit Turnover × Industry Margin % × Company Share %) ÷ 12 + 80% Rental/12
 * - Self-Employed 2Y Audited Net Profit: ((Avg or Lower-Declining 2Y Net Profit + Depreciation) × Share %) ÷ 12 + Expensed Director Salary + 80% Rental/12
 * - Self-Employed Low-Doc Bank Credits: Avg Monthly Credits × (Company Share % if company account) × Recognition %
 * - Non-Resident (Salaried OR Self-Employed): Applies Foreign Tax/FX Haircut % (default 15% when >0 specified, 0% if already net)
 * - Company Liabilities: Apportions company business loan EMIs by Company Shareholding %.
 */
export function calculateAssessedMonthlyIncome(input: IncomeAssessmentInput): IncomeAssessmentResult {
  const isNonResident =
    input.residency === 'non_resident' ||
    input.borrowerProfile === 'non_resident' ||
    input.borrowerProfile === 'non_resident_salaried' ||
    input.borrowerProfile === 'non_resident_self_employed';

  const isSelfEmployed =
    input.borrowerProfile === 'self_employed_full' ||
    input.borrowerProfile === 'self_employed_low_doc' ||
    input.borrowerProfile === 'non_resident_self_employed';

  const rawShare = input.companySharePct == null ? 100 : Number(input.companySharePct);
  const sharePct = Number.isFinite(rawShare) ? Math.max(0, Math.min(100, rawShare)) : 100;
  const bonusPct =
    input.bonusCreditPct != null && Number.isFinite(input.bonusCreditPct)
      ? Math.max(0, Math.min(100, input.bonusCreditPct))
      : 50;
  const rentalPct =
    input.rentalCreditPct != null && Number.isFinite(input.rentalCreditPct)
      ? Math.max(0, Math.min(100, input.rentalCreditPct))
      : 80;
  const bonusMonthlyAddBackAed = Math.round((Math.max(0, Number(input.annualBonusAed) || 0) * (bonusPct / 100)) / 12);
  const rentalMonthlyAddBackAed = Math.round((Math.max(0, Number(input.annualRentalIncomeAed) || 0) * (rentalPct / 100)) / 12);
  const companyEmis = Math.max(0, Number(input.companyMonthlyEmisAed) || 0);
  const apportionedCompanyEmiAed = isSelfEmployed ? Math.round(companyEmis * (sharePct / 100)) : 0;
  const policyWarnings: string[] = [];

  const defaultMethod: SelfEmployedMethod =
    input.borrowerProfile === 'self_employed_low_doc' ? 'bank_credits_low_doc' : 'turnover_12m';
  const seMethod: SelfEmployedMethod = input.selfEmployedMethod ?? defaultMethod;

  const hasTurnoverInput = (Number(input.annualCompanyTurnover12mAed) || 0) > 0;
  const hasAuditInput =
    (input.netProfitYear1Aed != null && Number.isFinite(Number(input.netProfitYear1Aed))) ||
    (input.netProfitYear2Aed != null && Number.isFinite(Number(input.netProfitYear2Aed)));
  const hasLowDocInput = (Number(input.avgMonthlyBankCreditsAed) || 0) > 0;

  let grossMonthlyBeforeHaircutAed = Math.max(0, Number(input.monthlyIncomeAed) || 0);
  let usedFormulaDerivation = false;
  let formulaHeadline = 'Monthly Verified Salary';
  let formulaDetail = `AED ${Math.round(grossMonthlyBeforeHaircutAed).toLocaleString('en-US')}/mo`;

  if (isSelfEmployed) {
    if (input.lengthOfBusinessYears != null && input.lengthOfBusinessYears < 2) {
      policyWarnings.push(
        `Length of Business (${input.lengthOfBusinessYears} yr) is below the standard 24-month UAE trade license requirement.`,
      );
    }
    if (seMethod === 'turnover_12m' && hasTurnoverInput) {
      usedFormulaDerivation = true;
      const turnover = Math.max(0, Number(input.annualCompanyTurnover12mAed) || 0);
      const marginPct = Math.max(
        1,
        Math.min(60, Number(input.industryMarginPct ?? getIndustryMarginDefault(input.industryKey)) || 12),
      );
      const directorSal = Math.max(0, Number(input.directorSalaryMonthlyAed) || 0);
      const bizMonthly = (turnover * (marginPct / 100) * (sharePct / 100)) / 12;
      // Turnover-based profit already pays the director, so salary is not added again (it would double count).
      if (directorSal > 0) policyWarnings.push('Director salary is not added on the turnover method: the margin already covers it.');
      grossMonthlyBeforeHaircutAed = Math.round(bizMonthly + rentalMonthlyAddBackAed);
      formulaHeadline = 'Self-Employed 12M Company Credit Turnover (CTO)';
      formulaDetail = `(AED ${Math.round(turnover).toLocaleString('en-US')} × ${marginPct}% margin × ${sharePct}% share) ÷ 12${rentalMonthlyAddBackAed > 0 ? ` + AED ${rentalMonthlyAddBackAed.toLocaleString('en-US')} (${rentalPct}% rent/12)` : ''}`;
    } else if (seMethod === 'audited_net_profit' && hasAuditInput) {
      usedFormulaDerivation = true;
      const rawY1 = input.netProfitYear1Aed != null ? Number(input.netProfitYear1Aed) : NaN;
      const rawY2 = input.netProfitYear2Aed != null ? Number(input.netProfitYear2Aed) : NaN;
      const y1 = Number.isFinite(rawY1) ? rawY1 : 0;
      const y2Provided = input.netProfitYear2Aed != null && Number.isFinite(rawY2);
      const y2 = y2Provided ? rawY2 : 0;
      const dep = Math.max(0, Number(input.depreciationAddBackAed) || 0);
      const directorSal = Math.max(0, Number(input.directorSalaryMonthlyAed) || 0);
      let effectiveProfit = Math.max(0, y1);
      let profitNote = `Year 1 AED ${Math.round(y1).toLocaleString('en-US')}`;
      if (y1 > 0 && y2Provided && y2 <= 0) {
        effectiveProfit = y2;
        profitNote = `Latest Year Net Loss/Zero AED ${Math.round(y2).toLocaleString('en-US')} (>20% YoY decline)`;
        policyWarnings.push(
          'Audited net profit declined >20% YoY into a latest-year net loss/zero: UAE banks assess on the lower recent year rather than Year 1 profit.',
        );
      } else if (y1 > 0 && y2 > 0) {
        const dropPct = ((y1 - y2) / y1) * 100;
        if (dropPct > 20) {
          effectiveProfit = y2;
          profitNote = `Lower Latest Year AED ${Math.round(y2).toLocaleString('en-US')} (${dropPct.toFixed(0)}% YoY drop)`;
          policyWarnings.push(
            `Audited net profit declined ${dropPct.toFixed(1)}% YoY (>20%): UAE banks assess on the lower recent year rather than 2-year average.`,
          );
        } else {
          effectiveProfit = (y1 + y2) / 2;
          profitNote = `2Y Avg AED ${Math.round(effectiveProfit).toLocaleString('en-US')}`;
        }
      } else if (y2 > 0) {
        effectiveProfit = y2;
        profitNote = `Audited Profit AED ${Math.round(y2).toLocaleString('en-US')}`;
        if (y1 < 0) {
          policyWarnings.push(
            'Year 1 audited financials show a net loss — UAE banks may require credit-committee review despite Year 2 profitability.',
          );
        }
      } else if (y1 <= 0 && y2 <= 0) {
        effectiveProfit = Math.min(y1, y2);
        profitNote =
          effectiveProfit < 0
            ? `Audited Net Loss AED ${Math.round(effectiveProfit).toLocaleString('en-US')}`
            : 'Audited Net Profit AED 0';
        policyWarnings.push(
          effectiveProfit < 0
            ? 'Audited financial statements show a net loss — net business profit contribution is AED 0/mo.'
            : 'Audited financial statements show AED 0 net profit — net business profit contribution is AED 0/mo.',
        );
      }
      const bizMonthly = Math.max(0, ((effectiveProfit + dep) * (sharePct / 100)) / 12);
      grossMonthlyBeforeHaircutAed = Math.round(bizMonthly + directorSal + rentalMonthlyAddBackAed);
      formulaHeadline = 'Self-Employed 2-Year Audited Net Profit';
      formulaDetail = `((${profitNote}${dep > 0 ? ` + AED ${Math.round(dep).toLocaleString('en-US')} depr.` : ''}) × ${sharePct}% share) ÷ 12${
        directorSal > 0 ? ` + AED ${Math.round(directorSal).toLocaleString('en-US')} dir. salary` : ''
      }${rentalMonthlyAddBackAed > 0 ? ` + AED ${rentalMonthlyAddBackAed.toLocaleString('en-US')} (${rentalPct}% rent/12)` : ''}`;
    } else if (seMethod === 'bank_credits_low_doc' && hasLowDocInput) {
      usedFormulaDerivation = true;
      const avgCredits = Math.max(0, Number(input.avgMonthlyBankCreditsAed) || 0);
      const companyAcct = Boolean(input.creditsBelongToCompany);
      const recognitionPct = Math.max(
        5,
        Math.min(100, Number(input.lowDocRecognitionPct ?? (companyAcct ? 30 : 100)) || (companyAcct ? 30 : 100)),
      );
      const factorShare = companyAcct ? sharePct / 100 : 1;
      grossMonthlyBeforeHaircutAed = Math.round(avgCredits * factorShare * (recognitionPct / 100) + rentalMonthlyAddBackAed);
      formulaHeadline = 'Self-Employed Low-Doc Bank Credits';
      formulaDetail = `AED ${Math.round(avgCredits).toLocaleString('en-US')}/mo credits${
        companyAcct ? ` × ${sharePct}% share` : ' (personal)'
      } × ${recognitionPct}% bank credit recognition`;
    } else {
      grossMonthlyBeforeHaircutAed = Math.round(
        Math.max(0, Number(input.monthlyIncomeAed) || 0) + rentalMonthlyAddBackAed,
      );
      formulaHeadline = 'Self-Employed Monthly Assessed Income';
      formulaDetail = `AED ${Math.round(grossMonthlyBeforeHaircutAed).toLocaleString('en-US')}/mo direct entry`;
    }
  } else {
    grossMonthlyBeforeHaircutAed = Math.round(
      Math.max(0, Number(input.monthlyIncomeAed) || 0) + bonusMonthlyAddBackAed + rentalMonthlyAddBackAed,
    );
    if (bonusMonthlyAddBackAed > 0 || rentalMonthlyAddBackAed > 0) {
      usedFormulaDerivation = true;
      formulaDetail = `AED ${Math.round(Number(input.monthlyIncomeAed) || 0).toLocaleString('en-US')} base${
        bonusMonthlyAddBackAed > 0 ? ` + AED ${bonusMonthlyAddBackAed.toLocaleString('en-US')} (${bonusPct}% bonus/12)` : ''
      }${rentalMonthlyAddBackAed > 0 ? ` + AED ${rentalMonthlyAddBackAed.toLocaleString('en-US')} (${rentalPct}% rent/12)` : ''}`;
    }
  }

  // Non-Resident overseas tax / FX haircut (15% unless the advisor sets another value; 0% means the income is already net)
  const haircutPct = isNonResident
    ? Math.max(0, Math.min(50, Number(input.foreignIncomeHaircutPct ?? 15) || 0))
    : 0;
  const assessedMonthlyIncomeAed =
    haircutPct > 0
      ? Math.round(grossMonthlyBeforeHaircutAed * (1 - haircutPct / 100))
      : grossMonthlyBeforeHaircutAed;

  if (haircutPct > 0) {
    usedFormulaDerivation = true;
    formulaHeadline = `${isSelfEmployed ? 'Non-Resident Self-Employed' : 'Non-Resident Overseas Salaried'} (After ${haircutPct}% Tax/FX Haircut)`;
    formulaDetail = `${formulaDetail} → AED ${grossMonthlyBeforeHaircutAed.toLocaleString('en-US')} × (100% − ${haircutPct}% FX/Tax haircut)`;
  }

  return {
    assessedMonthlyIncomeAed,
    grossMonthlyBeforeHaircutAed,
    apportionedCompanyEmiAed,
    rentalMonthlyAddBackAed,
    bonusMonthlyAddBackAed,
    methodUsed: isSelfEmployed ? seMethod : 'salaried',
    isSelfEmployed,
    isNonResident,
    usedFormulaDerivation,
    formulaHeadline,
    formulaDetail,
    policyWarnings,
  };
}

export interface CbuaeEligibilityInput {
  propertyPriceAed: number;
  monthlyIncomeAed: number;
  existingEmisAed: number;
  creditCardLimitsAed: number;
  residency: CbuaeResidency;
  borrowerProfile: CbuaeBorrowerProfile;
  ageYears: number;
  isFirstHome: boolean;
  isOffPlan?: boolean;
  interestRatePct?: number;
  stressRatePct?: number;
  requestedLoanAed?: number;
  // Optional Salaried add-backs
  annualBonusAed?: number;
  annualRentalIncomeAed?: number;
  // Optional Self-Employed / Non-Resident underwriting inputs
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
}

export interface CbuaeClosingBreakdown {
  dldTransferFee: number;
  /** Real estate agency fee (2% + VAT on a resale). */
  agencyFee: number;
  trusteeFee: number;
  mortgageRegFee: number;
  bankValuationFee: number;
  /** Bank processing fee incl. VAT (kept under its old name for existing callers). */
  bankArrangementFee: number;
  /** Every fee line with its basis, as Eligibility & Bank Offers shows it. */
  lines: CostLine[];
  total: number;
}

export interface CbuaeCalculationStep {
  step: string;
  formula: string;
  value: string;
}

export interface CbuaeEligibilityResult {
  assessedMonthlyIncomeAed: number;
  incomeAssessment: IncomeAssessmentResult;
  apportionedCompanyEmiAed: number;
  incomeMultipleCap: number;
  maxLoanByIncomeMultipleAed: number;
  maxLtvPct: number;
  maxLoanByLtvAed: number;
  maxTenureYears: number;
  interestRatePct: number;
  stressRatePct: number;
  cardMonthlyLiabilityAed: number;
  existingMonthlyDebtAed: number;
  existingDbrPct: number;
  maxAllowedTotalDebtAed: number;
  availableMortgageEmiAed: number;
  maxLoanByDbrAed: number;
  eligibleLoanAed: number;
  requestedLoanAed: number;
  actualLtvPct: number;
  monthlyEmiAtRateAed: number;
  monthlyEmiAtStressAed: number;
  stressedDbrPct: number;
  targetLoanEmiAtRateAed: number;
  targetLoanEmiAtStressAed: number;
  targetStressedDbrPct: number;
  excessMonthlyDebtAed: number;
  requiredCardLimitReductionAed: number;
  requiredExtraMonthlyIncomeAed: number;
  loanShortfallVsLtvAed: number;
  maxAffordablePropertyPriceAed: number;
  verdictStatus: 'Eligible' | 'Partially Eligible (DBR Limited)' | 'Not Eligible';
  eligible: boolean;
  reasons: string[];
  advisorRemark: string;
  calculationSteps: CbuaeCalculationStep[];
  closingBreakdown: CbuaeClosingBreakdown;
  dldClosingCostsAed: number;
  downPaymentAed: number;
  totalCashToCloseAed: number;
  goldenVisaEligible: boolean;
}

function rawMonthlyEmi(principalAed: number, annualRatePct: number, tenureYears: number): number {
  if (
    !Number.isFinite(principalAed) ||
    !Number.isFinite(annualRatePct) ||
    !Number.isFinite(tenureYears) ||
    principalAed <= 0 ||
    tenureYears <= 0
  ) {
    return 0;
  }
  const n = Math.max(1, Math.round(tenureYears * 12));
  const r = annualRatePct / 100 / 12;
  if (r <= 0) return principalAed / n;
  return (principalAed * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

export function calculateMonthlyEmi(principalAed: number, annualRatePct: number, tenureYears: number): number {
  return Math.round(rawMonthlyEmi(principalAed, annualRatePct, tenureYears));
}

export function calculateMaxPrincipalFromEmi(maxEmiAed: number, annualRatePct: number, tenureYears: number): number {
  if (
    !Number.isFinite(maxEmiAed) ||
    !Number.isFinite(annualRatePct) ||
    !Number.isFinite(tenureYears) ||
    maxEmiAed <= 0 ||
    tenureYears <= 0
  ) {
    return 0;
  }
  const n = Math.max(1, Math.round(tenureYears * 12));
  const r = annualRatePct / 100 / 12;
  if (r <= 0) return Math.floor(maxEmiAed * n);
  const pv = (maxEmiAed * (Math.pow(1 + r, n) - 1)) / (r * Math.pow(1 + r, n));
  // Use Math.floor so the resulting EMI at stress rate never rounds above the 50% CBUAE cap.
  return Math.floor(pv);
}

/**
 * Buying costs for the quick calculators, from the same fee model as Eligibility & Bank Offers proposal
 * (buildClosingCostLines), so every screen shows the same DLD, agency, registration, bank and trustee figures.
 * Defaults: resale purchase, standard Dubai fees, bank processing 0.5% + VAT, valuation AED 3,150.
 */
export function calculateDldClosingCosts(
  propertyPriceAed: number,
  loanAmountAed: number,
  opts: {
    transactionType?: TransactionType;
    fees?: Partial<ProposalFees>;
    processingFeePct?: number;
    valuationFeeAed?: number;
  } = {},
): CbuaeClosingBreakdown {
  const price = Math.max(0, Number.isFinite(propertyPriceAed) ? propertyPriceAed : 0);
  const loan = Math.max(0, Number.isFinite(loanAmountAed) ? loanAmountAed : 0);
  const fees: ProposalFees = { ...DEFAULT_FEES, ...(opts.fees ?? {}) };
  const vat = 1 + Math.max(0, fees.vatPct) / 100;
  const pfPct = opts.processingFeePct ?? 0.5;
  const processing = loan > 0 ? Math.round(loan * (pfPct / 100) * vat) : 0;
  const valuation = loan > 0 ? Math.round(opts.valuationFeeAed ?? 3_150) : 0;
  const lines = buildClosingCostLines({
    propertyValueAed: price,
    loanAmountAed: loan,
    transactionType: opts.transactionType ?? 'Resale',
    fees,
    processingFee: { amountAed: processing, basis: `${pfPct}% of loan + ${fees.vatPct}% VAT` },
    valuationFee: { amountAed: valuation, basis: 'Typical bank valuation, incl. VAT' },
  })
    .filter((l) => l.key !== 'down')
    .map((l) => ({ ...l, amountAed: Math.round(l.amountAed) }));
  const pick = (key: string) => lines.find((l) => l.key === key)?.amountAed ?? 0;
  return {
    dldTransferFee: pick('dld'),
    agencyFee: pick('agency'),
    trusteeFee: pick('trustee'),
    mortgageRegFee: pick('mreg'),
    bankValuationFee: pick('valuation'),
    bankArrangementFee: pick('processing'),
    lines,
    total: lines.reduce((sum, l) => sum + l.amountAed, 0),
  };
}

const fmtNum = (n: number) => `AED ${Math.round(n).toLocaleString('en-US')}`;

export function calculateCbuaeEligibility(input: CbuaeEligibilityInput): CbuaeEligibilityResult {
  const propertyPrice = Math.max(0, Number(input.propertyPriceAed) || 0);
  const incomeAssessment = calculateAssessedMonthlyIncome(input);
  const monthlyIncome = incomeAssessment.assessedMonthlyIncomeAed;
  const personalEmis = Math.max(0, Number(input.existingEmisAed) || 0);
  const apportionedCompanyEmiAed = incomeAssessment.apportionedCompanyEmiAed;
  const existingEmis = personalEmis + apportionedCompanyEmiAed;
  const ccLimits = Math.max(0, Number(input.creditCardLimitsAed) || 0);
  const rawAge = Number(input.ageYears);
  const ageYears = Number.isFinite(rawAge) && rawAge > 0 ? Math.max(18, Math.min(85, rawAge)) : 35;

  const isNonResident = incomeAssessment.isNonResident;
  const isSelfEmployed = incomeAssessment.isSelfEmployed;
  const isLowDoc =
    input.borrowerProfile === 'self_employed_low_doc' ||
    (isSelfEmployed && input.selfEmployedMethod === 'bank_credits_low_doc');

  const reasons: string[] = [];
  let maxLtvPct = 80;

  if (input.isOffPlan) {
    maxLtvPct = 50;
  } else if (isNonResident) {
    maxLtvPct = isLowDoc ? Math.min(60, input.isFirstHome ? 60 : 50) : 60;
  } else if (isLowDoc) {
    maxLtvPct = input.isFirstHome ? 60 : 50;
  } else if (!input.isFirstHome) {
    maxLtvPct = input.residency === 'uae_national' ? 65 : 60;
  } else if (input.residency === 'uae_national') {
    maxLtvPct = propertyPrice <= 5_000_000 ? 85 : 75;
  } else {
    maxLtvPct = propertyPrice <= 5_000_000 ? 80 : 70;
  }

  const maxAge = !isSelfEmployed && input.residency !== 'uae_national' ? 65 : 70;
  const rawTenureRemaining = maxAge - ageYears;
  const maxTenureYears = Math.max(1, Math.min(25, rawTenureRemaining));
  const rawRate = Number(input.interestRatePct ?? (isNonResident ? 4.99 : 3.99));
  const rate = Number.isFinite(rawRate) ? Math.max(0, rawRate) : isNonResident ? 4.99 : 3.99;
  const rawStress = Number(input.stressRatePct ?? Number((rate + 2).toFixed(2)));
  const stressRate = Number.isFinite(rawStress) ? Math.max(rate, rawStress) : Number((rate + 2).toFixed(2));

  const maxLoanByLtvAed = Math.round((propertyPrice * maxLtvPct) / 100);
  const incomeMultipleCap = input.residency === 'uae_national' ? 8 : 7;
  const maxLoanByIncomeMultipleAed = Math.floor(monthlyIncome * 12 * incomeMultipleCap);

  const cardMonthlyLiabilityAed = Math.round(ccLimits * 0.05);
  const existingMonthlyDebtAed = Math.round(existingEmis + cardMonthlyLiabilityAed);
  const existingDbrPct =
    monthlyIncome > 0 ? Number(((existingMonthlyDebtAed / monthlyIncome) * 100).toFixed(2)) : existingMonthlyDebtAed > 0 ? 100 : 0;

  const maxAllowedTotalDebtAed = Math.floor(monthlyIncome * 0.5);
  const rawEmiRoom = monthlyIncome * 0.5 - existingMonthlyDebtAed;
  const availableMortgageEmiAed = Math.max(0, Math.floor(rawEmiRoom));
  const maxLoanByDbrAed = calculateMaxPrincipalFromEmi(availableMortgageEmiAed, stressRate, maxTenureYears);

  const isAgeIneligible =
    rawTenureRemaining < 1 || (Number.isFinite(rawAge) && rawAge > 0 && rawAge < 21);
  const eligibleLoanAed = isAgeIneligible
    ? 0
    : Math.max(0, Math.min(maxLoanByLtvAed, maxLoanByDbrAed, maxLoanByIncomeMultipleAed));
  const requestedLoanAed =
    input.requestedLoanAed != null && Number.isFinite(Number(input.requestedLoanAed))
      ? Math.max(0, Number(input.requestedLoanAed))
      : eligibleLoanAed;
  const actualLtvPct = propertyPrice > 0 ? Number(((requestedLoanAed / propertyPrice) * 100).toFixed(2)) : 0;

  const monthlyEmiAtRateAed = calculateMonthlyEmi(requestedLoanAed, rate, maxTenureYears);
  const exactStressEmi = rawMonthlyEmi(requestedLoanAed, stressRate, maxTenureYears);
  const monthlyEmiAtStressAed = Math.round(exactStressEmi);

  // Use exact unrounded stress EMI for CBUAE 50% DBR precision (prevents 50.01% rounding false-fail).
  const rawStressedDbrPct =
    monthlyIncome > 0
      ? ((exactStressEmi + existingMonthlyDebtAed) / monthlyIncome) * 100
      : requestedLoanAed > 0 || existingMonthlyDebtAed > 0
        ? 100
        : 0;
  const stressedDbrPct = Number(rawStressedDbrPct.toFixed(2));

  // Full-LTV target figures (always computed so broken/limited eligibility still shows exact numbers!)
  const targetLoanEmiAtRateAed = calculateMonthlyEmi(maxLoanByLtvAed, rate, maxTenureYears);
  const exactTargetStressEmi = rawMonthlyEmi(maxLoanByLtvAed, stressRate, maxTenureYears);
  const targetLoanEmiAtStressAed = Math.round(exactTargetStressEmi);
  const targetStressedDbrPct =
    monthlyIncome > 0
      ? Number((((exactTargetStressEmi + existingMonthlyDebtAed) / monthlyIncome) * 100).toFixed(2))
      : maxLoanByLtvAed > 0
        ? 100
        : 0;

  // Remediation / gap calculations
  const monthlyShortfallForTarget = Math.max(0, Math.ceil(exactTargetStressEmi + existingMonthlyDebtAed - monthlyIncome * 0.5));
  const excessMonthlyDebtAed = Math.max(
    monthlyShortfallForTarget,
    rawEmiRoom < 0 ? Math.ceil(Math.abs(rawEmiRoom)) : 0,
  );
  const requiredCardLimitReductionAed = excessMonthlyDebtAed > 0 ? Math.ceil(excessMonthlyDebtAed / 0.05) : 0;
  const incomeShortfallForMultiple =
    maxLoanByLtvAed > maxLoanByIncomeMultipleAed
      ? Math.ceil((maxLoanByLtvAed - maxLoanByIncomeMultipleAed) / (12 * incomeMultipleCap))
      : 0;
  const requiredExtraMonthlyIncomeAed = Math.max(
    excessMonthlyDebtAed > 0 ? Math.ceil(excessMonthlyDebtAed * 2) : 0,
    incomeShortfallForMultiple,
  );
  const loanShortfallVsLtvAed = Math.max(0, maxLoanByLtvAed - eligibleLoanAed);
  const rawMaxAffordablePriceAed =
    maxLtvPct > 0 ? Math.floor(Math.min(maxLoanByDbrAed, maxLoanByIncomeMultipleAed) / (maxLtvPct / 100)) : 0;
  // CBUAE restricts 80%/85% first-home LTV strictly to properties <= AED 5,000,000.
  const isLowerFirstHomeLtvTier =
    Boolean(input.isFirstHome) && !input.isOffPlan && !isNonResident && !isLowDoc && (maxLtvPct === 80 || maxLtvPct === 85);
  const maxAffordablePropertyPriceAed =
    isLowerFirstHomeLtvTier && rawMaxAffordablePriceAed > 5_000_000 ? 5_000_000 : rawMaxAffordablePriceAed;

  if (propertyPrice <= 0) {
    reasons.push('Enter a valid target property price greater than AED 0.');
  }
  if (monthlyIncome <= 0) {
    reasons.push('Assessed monthly income is AED 0 — verified income is required to qualify under CBUAE 50% DBR rules.');
  }
  if (Number.isFinite(rawAge) && rawAge > 0 && rawAge < 21) {
    reasons.push(`Borrower age (${rawAge}) is below the minimum 21-year UAE mortgage requirement.`);
  }
  if (rawTenureRemaining < 1) {
    reasons.push(`Borrower age (${ageYears}) reaches/exceeds bank maturity limit (${maxAge} years).`);
  }
  if (rawEmiRoom <= 0 && monthlyIncome > 0) {
    reasons.push(
      `Existing monthly obligations (${fmtNum(existingMonthlyDebtAed)} = ${existingDbrPct}% DBR) already consume or exceed the 50% CBUAE limit (${fmtNum(maxAllowedTotalDebtAed)}/mo) by ${fmtNum(Math.ceil(Math.abs(rawEmiRoom)))}/mo.`,
    );
  }
  if (stressedDbrPct > 50.0001) {
    reasons.push(`Stressed DBR ${stressedDbrPct}% exceeds CBUAE 50% cap (tested at ${stressRate.toFixed(2)}%).`);
  }
  if (actualLtvPct > maxLtvPct) {
    reasons.push(`Requested LTV ${actualLtvPct}% exceeds CBUAE ${maxLtvPct}% cap.`);
  }
  if (input.requestedLoanAed != null && monthlyIncome > 0 && requestedLoanAed > maxLoanByIncomeMultipleAed) {
    reasons.push(
      `Requested loan (${fmtNum(requestedLoanAed)}) exceeds CBUAE ${incomeMultipleCap}× annual income cap (${fmtNum(maxLoanByIncomeMultipleAed)}).`,
    );
  }
  if (input.borrowerProfile === 'salaried' && !isNonResident && monthlyIncome > 0 && monthlyIncome < 10_000) {
    reasons.push('Resident salaried minimum salary threshold is AED 10,000/month across UAE banks.');
  }
  if (isNonResident && monthlyIncome > 0 && monthlyIncome < 15_000) {
    reasons.push('Non-Resident minimum assessed overseas income threshold is AED 15,000/month equivalent across UAE banks.');
  }

  const eligible = reasons.length === 0 && eligibleLoanAed > 0;
  const isPartiallyLimited = eligible && eligibleLoanAed < maxLoanByLtvAed;
  const verdictStatus: CbuaeEligibilityResult['verdictStatus'] = !eligible
    ? 'Not Eligible'
    : isPartiallyLimited
      ? 'Partially Eligible (DBR Limited)'
      : 'Eligible';

  let advisorRemark = '';
  if (!eligible) {
    if (monthlyIncome <= 0 || propertyPrice <= 0) {
      advisorRemark = 'Incomplete inputs: enter both income details and target property price to generate a binding CBUAE assessment.';
    } else if (rawEmiRoom <= 0) {
      advisorRemark = `Eligibility broken: existing liabilities (${fmtNum(existingMonthlyDebtAed)}/mo, ${existingDbrPct}% DBR) exceed the 50% cap (${fmtNum(maxAllowedTotalDebtAed)}/mo). Clear ${fmtNum(Math.ceil(Math.abs(rawEmiRoom)))}/mo in loan EMIs or cancel/reduce credit card limits by ${fmtNum(Math.ceil(Math.abs(rawEmiRoom) / 0.05))} just to reach 50% DBR, or reduce card limits by ${fmtNum(requiredCardLimitReductionAed)} / add a co-borrower earning ${fmtNum(requiredExtraMonthlyIncomeAed)}/mo to qualify for full ${maxLtvPct}% LTV (${fmtNum(maxLoanByLtvAed)}).`;
    } else {
      advisorRemark = `${reasons.join(' ')}${excessMonthlyDebtAed > 0 ? ` Reduce monthly liabilities by ${fmtNum(excessMonthlyDebtAed)}/mo (or reduce credit card limits by ${fmtNum(requiredCardLimitReductionAed)}) to restore CBUAE compliance.` : ''}`;
    }
  } else if (isPartiallyLimited) {
    const capReason =
      maxLoanByIncomeMultipleAed < maxLoanByDbrAed
        ? `CBUAE ${incomeMultipleCap}× annual income multiple cap (${fmtNum(maxLoanByIncomeMultipleAed)})`
        : '50% DBR ceiling';
    const cardClause =
      requiredCardLimitReductionAed > 0
        ? `, OR reduce credit card limits by ${fmtNum(requiredCardLimitReductionAed)} (frees ${fmtNum(monthlyShortfallForTarget)}/mo DBR)`
        : '';
    advisorRemark = `Approved up to ${fmtNum(eligibleLoanAed)} (${actualLtvPct}% LTV) due to ${capReason} — ${fmtNum(loanShortfallVsLtvAed)} below full ${maxLtvPct}% LTV (${fmtNum(maxLoanByLtvAed)}). To bridge the gap: pay ${fmtNum(loanShortfallVsLtvAed)} extra down payment${cardClause}, OR add ${fmtNum(requiredExtraMonthlyIncomeAed)}/mo co-borrower income. Full ${maxLtvPct}% LTV is achievable on properties up to ${fmtNum(maxAffordablePropertyPriceAed)}.`;
  } else {
    advisorRemark = `Strong CBUAE Pass: qualifies for full ${maxLtvPct}% LTV (${fmtNum(eligibleLoanAed)}) at ${stressedDbrPct}% stressed DBR (well within 50% ceiling & ${incomeMultipleCap}× annual income cap) over ${maxTenureYears} years. Ready for bank pre-approval submission.`;
  }

  const downPaymentAed = Math.max(0, propertyPrice - requestedLoanAed);
  const closingBreakdown = calculateDldClosingCosts(propertyPrice, requestedLoanAed);

  const calculationSteps: CbuaeCalculationStep[] = [];
  if (incomeAssessment.usedFormulaDerivation || isSelfEmployed || isNonResident) {
    calculationSteps.push({
      step: `0. ${incomeAssessment.formulaHeadline}`,
      formula: incomeAssessment.formulaDetail,
      value: `${fmtNum(monthlyIncome)} / mo assessed`,
    });
  }

  const liabilityFormula =
    apportionedCompanyEmiAed > 0
      ? `${fmtNum(personalEmis)} personal + ${fmtNum(apportionedCompanyEmiAed)} company share EMIs + (${fmtNum(ccLimits)} × 5% = ${fmtNum(cardMonthlyLiabilityAed)})`
      : `${fmtNum(personalEmis)} EMIs + (${fmtNum(ccLimits)} × 5% = ${fmtNum(cardMonthlyLiabilityAed)})`;

  calculationSteps.push(
    {
      step: '1. Monthly Income & 50% CBUAE Debt Ceiling',
      formula: `${fmtNum(monthlyIncome)} × 50% · Max Multiple ${incomeMultipleCap}× Annual (${fmtNum(maxLoanByIncomeMultipleAed)})`,
      value: `${fmtNum(maxAllowedTotalDebtAed)} / mo`,
    },
    {
      step: '2. Existing Monthly Obligations (EMIs + 5% Card Limits)',
      formula: liabilityFormula,
      value: `${fmtNum(existingMonthlyDebtAed)} / mo (${existingDbrPct}% existing DBR)`,
    },
    {
      step: '3. Available Monthly Room for New Mortgage (at Stress Rate)',
      formula: `${fmtNum(maxAllowedTotalDebtAed)} − ${fmtNum(existingMonthlyDebtAed)}`,
      value:
        rawEmiRoom < 0
          ? `AED 0 (Deficit of ${fmtNum(Math.ceil(Math.abs(rawEmiRoom)))} / mo over 50% cap)`
          : `${fmtNum(availableMortgageEmiAed)} / mo`,
    },
    {
      step: '4. Maximum Tenure & CBUAE Stress Rate',
      formula: `Min(25 yrs, Max Age ${maxAge} − Age ${ageYears}) · Offer ${rate.toFixed(2)}% + 2% stress`,
      value: `${maxTenureYears} years @ ${stressRate.toFixed(2)}% stress rate`,
    },
    {
      step: `5. Borrowing Power by DBR, ${incomeMultipleCap}× Income Cap & LTV`,
      formula: `Min(DBR ${fmtNum(maxLoanByDbrAed)}, ${incomeMultipleCap}× Annual ${fmtNum(maxLoanByIncomeMultipleAed)}, LTV ${maxLtvPct}% ${fmtNum(maxLoanByLtvAed)})`,
      value: `${fmtNum(eligibleLoanAed)} recommended (${actualLtvPct}% LTV)`,
    },
    {
      step: '6. Target Full-LTV Stress Test',
      formula: `EMI on ${fmtNum(maxLoanByLtvAed)} @ ${stressRate.toFixed(2)}% = ${fmtNum(targetLoanEmiAtStressAed)}/mo + ${fmtNum(existingMonthlyDebtAed)}/mo`,
      value: `${targetStressedDbrPct}% DBR (${targetStressedDbrPct <= 50 ? 'PASS' : `OVER by ${(targetStressedDbrPct - 50).toFixed(2)}%`})`,
    },
  );

  return {
    assessedMonthlyIncomeAed: monthlyIncome,
    incomeAssessment,
    apportionedCompanyEmiAed,
    incomeMultipleCap,
    maxLoanByIncomeMultipleAed,
    maxLtvPct,
    maxLoanByLtvAed,
    maxTenureYears,
    interestRatePct: rate,
    stressRatePct: stressRate,
    cardMonthlyLiabilityAed,
    existingMonthlyDebtAed,
    existingDbrPct,
    maxAllowedTotalDebtAed,
    availableMortgageEmiAed,
    maxLoanByDbrAed,
    eligibleLoanAed,
    requestedLoanAed,
    actualLtvPct,
    monthlyEmiAtRateAed,
    monthlyEmiAtStressAed,
    stressedDbrPct,
    targetLoanEmiAtRateAed,
    targetLoanEmiAtStressAed,
    targetStressedDbrPct,
    excessMonthlyDebtAed,
    requiredCardLimitReductionAed,
    requiredExtraMonthlyIncomeAed,
    loanShortfallVsLtvAed,
    maxAffordablePropertyPriceAed,
    verdictStatus,
    eligible,
    reasons,
    advisorRemark,
    calculationSteps,
    closingBreakdown,
    dldClosingCostsAed: closingBreakdown.total,
    downPaymentAed,
    totalCashToCloseAed: downPaymentAed + closingBreakdown.total,
    goldenVisaEligible: propertyPrice >= 2_000_000,
  };
}

export function calculateBuyoutSavings(params: {
  outstandingBalanceAed: number;
  currentRatePct: number;
  newRatePct: number;
  remainingYears: number;
}) {
  const balance = Number.isFinite(params.outstandingBalanceAed) ? Math.max(0, params.outstandingBalanceAed) : 0;
  const remYears = Number.isFinite(params.remainingYears) ? Math.max(0, params.remainingYears) : 0;
  if (balance <= 0 || remYears <= 0) {
    return {
      currentEmi: 0,
      newEmi: 0,
      monthlySavingsAed: 0,
      earlySettlementInclVat: 0,
      switchingCostsAed: 0,
      breakEvenMonths: 0,
      fiveYearNetSavingsAed: 0,
    };
  }
  const currentEmi = calculateMonthlyEmi(balance, params.currentRatePct, remYears);
  const newEmi = calculateMonthlyEmi(balance, params.newRatePct, remYears);
  const rawMonthlyDiff = currentEmi - newEmi;
  const monthlySavingsAed = Math.max(0, rawMonthlyDiff);
  // CBUAE early settlement cap: 1% of remaining balance or AED 10,000, whichever is lower (+ 5% VAT)
  const earlySettlementBase = Math.min(balance * 0.01, 10_000);
  const earlySettlementInclVat = Math.round(earlySettlementBase * 1.05);
  const trusteeFee = balance >= 500_000 ? 4_200 : 2_100;
  const switchingCostsAed = earlySettlementInclVat + 3_150 + trusteeFee + Math.round(balance * 0.0025 + 290);
  const breakEvenMonths = monthlySavingsAed > 0 ? Math.ceil(switchingCostsAed / monthlySavingsAed) : 0;
  const horizonMonths = Math.min(60, Math.round(remYears * 12));
  const fiveYearNetSavingsAed = Math.round(rawMonthlyDiff * horizonMonths - switchingCostsAed);
  return {
    currentEmi,
    newEmi,
    monthlySavingsAed,
    earlySettlementInclVat,
    switchingCostsAed,
    breakEvenMonths,
    fiveYearNetSavingsAed,
  };
}

export interface MonthlyStatementRow {
  month: string;
  creditsAed: number;
  minBalanceAed: number;
  avgBalanceAed: number;
  transactionCount?: number;
}

/** Matches Betterway CTO Calculation_.xlsx & Average Balance_.xlsx rules for Low-Doc & Non-Resident checks. */
export function calculateCtoAndAvgBalance(rows: MonthlyStatementRow[]) {
  if (!rows.length) {
    return {
      monthsCount: 0,
      totalCreditsAed: 0,
      avgMonthlyCreditsAed: 0,
      lowestEndBalanceAed: 0,
      overallAvgBalanceAed: 0,
      qualifiesLowDocSelfEmployed: false,
      qualifiesNonResident: false,
      indicativeMaxLoanAed: 0,
      notes: ['Add 6 months of personal bank statement figures.'],
    };
  }
  const totalCreditsAed = rows.reduce((s, r) => s + Number(r.creditsAed || 0), 0);
  const avgMonthlyCreditsAed = Math.round(totalCreditsAed / rows.length);
  const lowestEndBalanceAed = Math.min(...rows.map((r) => Number(r.minBalanceAed || 0)));
  const overallAvgBalanceAed = Math.round(rows.reduce((s, r) => s + Number(r.avgBalanceAed || 0), 0) / rows.length);

  // Betterway 15-Year Playbook:
  // Self-Employed Low-Doc: >=40k/mo credits & >=15k maintained balance -> up to AED 2.0M (50-60% LTV)
  // Non-Resident: >=40k/mo credits, >=15k month-end balance, >=25k avg balance -> up to AED 2.2M
  const qualifiesLowDocSelfEmployed = rows.length >= 6 && avgMonthlyCreditsAed >= 40_000 && lowestEndBalanceAed >= 15_000;
  const qualifiesNonResident = qualifiesLowDocSelfEmployed && overallAvgBalanceAed >= 25_000;

  const notes: string[] = [];
  if (rows.length < 6) notes.push('Banks require minimum 6 continuous months of statements.');
  if (avgMonthlyCreditsAed < 40_000) notes.push(`Average monthly credits AED ${avgMonthlyCreditsAed.toLocaleString()} is below AED 40,000 Low-Doc/Non-Resident threshold.`);
  if (lowestEndBalanceAed < 15_000) notes.push(`Lowest month-end balance AED ${lowestEndBalanceAed.toLocaleString()} fell below AED 15,000 minimum maintenance rule.`);
  if (overallAvgBalanceAed < 25_000) notes.push(`Overall average balance AED ${overallAvgBalanceAed.toLocaleString()} is below AED 25,000 Non-Resident threshold.`);
  if (notes.length === 0) notes.push('Meets Betterway Low-Doc Self-Employed (up to AED 2.0M) and Non-Resident (up to AED 2.2M) bank statement thresholds.');

  return {
    monthsCount: rows.length,
    totalCreditsAed,
    avgMonthlyCreditsAed,
    lowestEndBalanceAed,
    overallAvgBalanceAed,
    qualifiesLowDocSelfEmployed,
    qualifiesNonResident,
    indicativeMaxLoanAed: qualifiesNonResident ? 2_200_000 : qualifiesLowDocSelfEmployed ? 2_000_000 : 0,
    notes,
  };
}

/** USD to AED at the CBUAE fixed peg. */
export const USD_AED_PEG = 3.6725;

/**
 * Average daily balance for one calendar month, as in the Average Balance workbook:
 * sum of each day's closing balance divided by the number of days in that month.
 * Every day must be present (days without transactions repeat the previous closing balance),
 * otherwise the average would be overstated or understated.
 */
export function averageDailyBalance(balances: number[], year: number, month: number, currency: 'AED' | 'USD' = 'AED') {
  const days = new Date(year, month, 0).getDate(); // month is 1-12
  const clean = balances.filter((n) => Number.isFinite(n));
  if (clean.length !== balances.length) return { ok: false as const, days, error: 'Some balances are not numbers.' };
  if (clean.length !== days) return { ok: false as const, days, error: `Enter ${days} daily balances (got ${clean.length}).` };
  const avg = clean.reduce((s, n) => s + n, 0) / days;
  return { ok: true as const, days, average: avg, averageAed: currency === 'USD' ? avg * USD_AED_PEG : avg };
}
