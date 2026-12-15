// 3-bank mortgage proposal, following the Proposal Sheet workbook:
//  - EMI per bank is the workbook's "Bank A/B/C" schedule: each month EMI = PMT(rate/12, months left,
//    opening balance), the rate switches from fixed to follow-on after the fixed period, and life
//    insurance is charged monthly on the opening balance.
//  - Property insurance is added on top (property value x rate p.a. / 12), which the workbook listed
//    as text only.
//  - Cost breakdown is the workbook's "Details / Charges / Amount" block, worked out per bank so each
//    bank's own processing and valuation fees are used.
import { EIBOR_SNAPSHOT } from './banks';
import { PROPOSAL_BANKS, type LoanProfile, type ProposalBank } from './proposal-rates';

export { PROPOSAL_BANKS, PROPOSAL_RATES_SOURCE, type LoanProfile, type ProposalBank } from './proposal-rates';

export const LOAN_PROFILE_LABELS: Record<LoanProfile, string> = {
  STL: 'Salary transfer (STL)',
  NSTL: 'No salary transfer (NSTL)',
  SE_FULL: 'Self-employed, full doc',
  SE_LOW: 'Self-employed, low doc',
  NR: 'Non-resident',
};

export const EMPLOYMENT_STATUSES = [
  'Salaried',
  'Self Employed (Full Doc)',
  'Self Employed (Low Doc)',
  'Non-Resident (Salaried)',
  'Non-Resident (Self Employed)',
] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const RESIDENCY_OPTIONS = ['UAE Resident (Expat)', 'UAE National', 'Non-Resident'] as const;
export type Residency = (typeof RESIDENCY_OPTIONS)[number];

export const TRANSACTION_TYPES = ['Resale', 'Handover', 'Buyout', 'Equity Release', 'Buyout + Equity'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Umm Al Quwain', 'Fujairah'] as const;

export const MAX_TENURE_MONTHS = 300;

/** Documents per employment status, from the workbook's "Document List" sheet. */
export const PROPOSAL_DOCUMENTS: Record<EmploymentStatus, string[]> = {
  Salaried: [
    'Passport copy',
    'Visa copy',
    'Emirates ID (front and back)',
    'Recent salary certificate',
    'Last 6 months payslips',
    'Last 6 months bank statements',
  ],
  'Self Employed (Full Doc)': [
    'Passport copy',
    'Visa page',
    'Emirates ID',
    'Trade licence (all pages)',
    'MOA and amendments (if any)',
    'Latest 6 months personal bank statements',
    'Latest 6 months company bank statements (all banks)',
    'Last 2 years audit report (optional)',
    'VAT certificate',
    'Last 4 quarters VAT returns',
    'Office lease / tenancy contract',
    'Credit report',
  ],
  'Self Employed (Low Doc)': [
    'Passport copy',
    'Visa page',
    'Emirates ID',
    'Trade licence (all pages)',
    'MOA and amendments (if any)',
    'Latest 6 months personal bank statements',
    'VAT certificate (optional)',
    'Office lease / tenancy contract',
    'Credit report',
  ],
  'Non-Resident (Salaried)': [
    'Passport copy',
    'National ID copy',
    'Latest 6 months personal bank statements in English (all accounts)',
    'Latest salary certificate',
    'Last 6 months payslips',
    'Latest utility bill',
    'Recent credit report',
  ],
  'Non-Resident (Self Employed)': [
    'Passport copy',
    'National ID copy',
    'Latest 6 months personal bank statements in English (all accounts)',
    'Company incorporation certificate',
    'Latest utility bill',
    'Recent credit report',
    'Company website',
  ],
};

/** Loan profile that matches an employment status (used as the default for each bank). */
/** Short tags for the bank dropdown, e.g. "ENBD · STL". */
export const LOAN_PROFILE_SHORT: Record<LoanProfile, string> = {
  STL: 'STL',
  NSTL: 'NSTL',
  SE_FULL: 'Self-employed full doc',
  SE_LOW: 'Self-employed low doc',
  NR: 'Non-resident',
};

/** Loan types listed under each bank in the bank dropdown for this client; the current one is always kept. */
export function bankDropdownProfiles(status: EmploymentStatus, current?: LoanProfile): LoanProfile[] {
  const base: LoanProfile[] =
    status === 'Salaried'
      ? ['STL', 'NSTL']
      : status.startsWith('Self Employed')
        ? ['SE_FULL', 'SE_LOW']
        : status === 'Non-Resident (Self Employed)'
          ? ['NR', 'SE_FULL', 'SE_LOW']
          : ['NR', 'STL', 'NSTL'];
  return current && !base.includes(current) ? [...base, current] : base;
}

/** Value of one bank-and-loan-type entry in the dropdown, and the reverse. */
export const bankProfileValue = (bankCode: string, profile: LoanProfile) => `${bankCode}|${profile}`;
export function parseBankProfileValue(value: string): { bankCode: string; profile: LoanProfile | null } {
  const [bankCode = '', profile = ''] = value.split('|');
  return { bankCode, profile: profile in LOAN_PROFILE_LABELS ? (profile as LoanProfile) : null };
}

export function defaultLoanProfile(status: EmploymentStatus): LoanProfile {
  if (status === 'Self Employed (Full Doc)') return 'SE_FULL';
  if (status === 'Self Employed (Low Doc)') return 'SE_LOW';
  if (status.startsWith('Non-Resident')) return 'NR';
  return 'STL';
}

/** Purchases have a down payment, DLD transfer and agency fee; refinances (buyout / equity) do not. */
export function isPurchase(tx: TransactionType): boolean {
  return tx === 'Resale' || tx === 'Handover';
}

/**
 * CBUAE maximum loan-to-value for a ready property.
 * Expat resident: 80% up to AED 5M, 70% above; UAE national: 85% / 75%; second property: 60% (national 65%);
 * self-employed low doc: 60% first / 50% second; non-resident: 60% (bank policy, not a CBUAE figure).
 */
export function maxLtvPct(input: {
  residency: Residency;
  employment: EmploymentStatus;
  propertyValueAed: number;
  firstProperty: boolean;
}): number {
  const lowDocCap = input.employment === 'Self Employed (Low Doc)' ? (input.firstProperty ? 60 : 50) : 100;
  if (input.residency === 'Non-Resident' || input.employment.startsWith('Non-Resident')) return Math.min(60, lowDocCap);
  if (input.employment === 'Self Employed (Low Doc)') return lowDocCap;
  if (!input.firstProperty) return input.residency === 'UAE National' ? 65 : 60;
  if (input.residency === 'UAE National') return input.propertyValueAed <= 5_000_000 ? 85 : 75;
  return input.propertyValueAed <= 5_000_000 ? 80 : 70;
}

export function eiborPct(
  months: number,
  liveEibor?: { oneMonth?: number; threeMonth?: number; sixMonth?: number; oneYear?: number },
): number {
  const l = {
    oneMonth: liveEibor?.oneMonth ?? EIBOR_SNAPSHOT.latest.oneMonth,
    threeMonth: liveEibor?.threeMonth ?? EIBOR_SNAPSHOT.latest.threeMonth,
    sixMonth: liveEibor?.sixMonth ?? EIBOR_SNAPSHOT.latest.sixMonth,
    oneYear: liveEibor?.oneYear ?? EIBOR_SNAPSHOT.latest.oneYear,
  };
  if (months <= 1) return l.oneMonth;
  if (months <= 3) return l.threeMonth;
  if (months <= 6) return l.sixMonth;
  return l.oneYear;
}

export function findBank(code: string, banks: ProposalBank[] = PROPOSAL_BANKS): ProposalBank | undefined {
  return banks.find((b) => b.code === code);
}

/** Excel PMT for a positive principal (returns the positive payment). */
export function pmt(monthlyRate: number, months: number, principal: number): number {
  if (!Number.isFinite(monthlyRate) || !Number.isFinite(months) || !Number.isFinite(principal) || principal <= 0 || months <= 0) return 0;
  if (monthlyRate <= 0) return principal / months;
  return (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
}

// ---------------------------------------------------------------------------------------------

export type ProcessingFeeMode = 'percent' | 'custom_flat' | 'waived';
export type ProcessingFeeVatMode = 'add_vat' | 'vat_inclusive' | 'no_vat';

export interface CustomProposalFeeLine {
  id: string;
  label: string;
  mode: 'fixed' | 'pct_property' | 'pct_loan';
  value: number;
  addVat: boolean;
}

export function isCustomBankCode(code: string): boolean {
  return code === 'CUSTOM' || code.startsWith('CUSTOM_');
}

function buildSyntheticCustomBank(code: string, customBankName?: string): ProposalBank {
  const label = customBankName?.trim() || 'Custom Bank Option';
  const defaultTerm = {
    fixedRatePct: 3.99,
    fixedMonths: 36,
    followOnMarginPct: 1.5,
    followOnEiborMonths: 3,
    processingFeePct: 0.5,
    processingFeeMinAed: 0,
    rateTermsText: 'Custom bank terms',
    followOnText: 'Custom follow-on rate',
    processingText: 'Custom processing fee',
  };
  return {
    code,
    name: label,
    islamic: false,
    lifeInsurancePaPct: 0.16,
    lifeInsuranceText: 'Custom life insurance',
    propertyInsurancePaPct: 0.04,
    propertyInsuranceFreeMonths: 0,
    propertyInsuranceText: 'Custom property insurance',
    valuationFeeAed: 3_150,
    valuationText: 'Custom valuation fee',
    earlySettlementText: '1% max AED 10,000 + VAT (CBUAE cap)',
    partialPaymentText: 'Per custom bank offer',
    locationsText: 'UAE',
    profiles: {
      STL: defaultTerm,
      NSTL: defaultTerm,
      SE_FULL: defaultTerm,
      SE_LOW: defaultTerm,
      NR: defaultTerm,
    },
  };
}

export interface BankOptionInput {
  bankCode: string; // '' = no bank in this column; 'CUSTOM*' = custom bank option
  customBankName?: string;
  loanProfile: LoanProfile;
  financePct: number; // loan as % of property value
  tenureMonths: number;
  fixedRatePct: number | null;
  fixedMonths: number;
  followOnRatePct: number | null;
  lifeInsurancePaPct: number;
  propertyInsurancePaPct: number;
  processingFeePct: number;
  processingFeeMinAed: number;
  /** How processing fee is computed: % of loan (with optional minimum), Custom Flat AED, or Waived (0). */
  processingFeeMode?: ProcessingFeeMode;
  /** Used when processingFeeMode === 'custom_flat'. */
  processingFeeCustomAed?: number;
  /** How UAE VAT is applied to processing fee: add_vat (+5%), vat_inclusive (split), or no_vat (0%). */
  processingFeeVatMode?: ProcessingFeeVatMode;
  valuationFeeAed: number;
}

/** Fresh option for a bank, filled from the live rates matrix (or custom defaults for CUSTOM*). */
export function bankOptionDefaults(
  bankCode: string,
  profile: LoanProfile,
  financePct: number,
  tenureMonths: number,
  liveOverrides?: {
    eibor?: { oneMonth?: number; threeMonth?: number; sixMonth?: number; oneYear?: number };
    banks?: ProposalBank[];
  },
): BankOptionInput {
  if (isCustomBankCode(bankCode)) {
    return {
      bankCode,
      customBankName: 'Custom Bank Option',
      loanProfile: profile,
      financePct,
      tenureMonths,
      fixedRatePct: 3.99,
      fixedMonths: 36,
      followOnRatePct: Math.round((1.5 + eiborPct(3, liveOverrides?.eibor)) * 100) / 100,
      lifeInsurancePaPct: 0.16,
      propertyInsurancePaPct: 0.04,
      processingFeePct: 0.5,
      processingFeeMinAed: 0,
      processingFeeMode: 'percent',
      processingFeeCustomAed: 0,
      processingFeeVatMode: 'add_vat',
      valuationFeeAed: 3_150,
    };
  }
  const bank = findBank(bankCode, liveOverrides?.banks);
  const terms = bank?.profiles[profile] ?? null;
  const rawFollowOn =
    terms && terms.followOnMarginPct != null
      ? Math.round((terms.followOnMarginPct + eiborPct(terms.followOnEiborMonths, liveOverrides?.eibor)) * 100) / 100
      : null;
  const followOn =
    rawFollowOn != null && terms?.floorRatePct != null && Number.isFinite(terms.floorRatePct)
      ? Math.max(terms.floorRatePct, rawFollowOn)
      : rawFollowOn;
  return {
    bankCode: bank ? bankCode : '',
    loanProfile: profile,
    financePct,
    tenureMonths,
    fixedRatePct: terms?.fixedRatePct ?? null,
    fixedMonths: terms?.fixedMonths ?? 36,
    followOnRatePct: followOn,
    lifeInsurancePaPct: bank?.lifeInsurancePaPct ?? 0,
    propertyInsurancePaPct: bank?.propertyInsurancePaPct ?? 0,
    processingFeePct: terms?.processingFeePct ?? 0,
    processingFeeMinAed: terms?.processingFeeMinAed ?? 0,
    processingFeeMode: 'percent',
    processingFeeCustomAed: 0,
    processingFeeVatMode: 'add_vat',
    valuationFeeAed: bank?.valuationFeeAed ?? 0,
  };
}

export interface ProposalFees {
  dldPct: number; // DLD transfer, % of property value (purchases)
  dldAdminAed: number; // DLD title deed / admin fee on transfer (purchases)
  agencyPct: number; // real estate agency, % of property value, + VAT (purchases)
  mortgageRegistrationPct: number; // DLD, % of loan. Government fee: no VAT.
  mortgageRegistrationAdminAed: number;
  /** Registration trustee (service partner) fee incl. VAT. null = DLD scale by property value. */
  trusteeFeeAed: number | null;
  arrangementFeeAed: number;
  vatPct: number;
  /** Optional custom extra fee lines added by the advisor. */
  customFees?: CustomProposalFeeLine[];
}

/**
 * Fee defaults, checked 30 Nov 2026 against dubailand.gov.ae service pages:
 * transfer 4% of price; mortgage registration 0.25% of the loan (no VAT, it is a government fee);
 * registration trustee AED 2,100 below AED 500,000 and AED 4,200 from AED 500,000 (both incl. VAT).
 * The admin amounts (AED 580 transfer, AED 290 mortgage) are the figures used across the app; DLD lists
 * them as title deed AED 250 plus AED 10 knowledge and AED 10 innovation fees per item.
 * The original Proposal Sheet used trustee AED 21,000, title deed AED 2,900 and VAT on mortgage
 * registration; those were wrong and are not used.
 */
export const DEFAULT_FEES: ProposalFees = {
  dldPct: 4,
  dldAdminAed: 580,
  agencyPct: 2,
  mortgageRegistrationPct: 0.25,
  mortgageRegistrationAdminAed: 290,
  trusteeFeeAed: null,
  arrangementFeeAed: 0,
  vatPct: 5,
  customFees: [],
};

/** DLD registration trustee scale (incl. VAT). */
export function trusteeFeeForValue(propertyValueAed: number): number {
  return propertyValueAed >= 500_000 ? 4_200 : 2_100;
}

export interface ProposalInput {
  propertyValueAed: number;
  residency: Residency;
  employment: EmploymentStatus;
  transactionType: TransactionType;
  firstProperty: boolean;
  fees: ProposalFees;
  /** Optional one-off part payment that reduces the EMI from the following month (workbook "Lump Sum"). */
  partPaymentAed: number;
  partPaymentMonth: number;
  /** Other monthly loan instalment the client keeps paying (workbook "P LOAN" sheet). */
  otherLoanEmiAed: number;
  options: BankOptionInput[];
}

export interface ScheduleRow {
  month: number;
  ratePct: number;
  openingBalance: number;
  emi: number;
  interest: number;
  principal: number;
  partPayment: number;
  lifeInsurance: number;
  propertyInsurance: number;
  totalMonthly: number;
  closingBalance: number;
}

export interface CostLine {
  key: string;
  label: string;
  basis: string;
  amountAed: number;
}

export interface BankOptionResult {
  input: BankOptionInput;
  bank: ProposalBank;
  terms: NonNullable<ProposalBank['profiles'][LoanProfile]>;
  errors: string[];
  loanAmountAed: number;
  ltvCapPct: number;
  first: { emi: number; lifeInsurance: number; propertyInsurance: number; total: number };
  afterFixed: { month: number; emi: number; lifeInsurance: number; propertyInsurance: number; total: number } | null;
  withOtherLoan: number;
  totals: { interest: number; lifeInsurance: number; propertyInsurance: number; paidToBank: number };
  processingFeeBaseAed: number;
  processingFeeVatAed: number;
  processingFeeAed: number;
  costLines: CostLine[];
  customerPaysAed: number;
  bankPaysAed: number;
  totalCostAed: number;
  schedule: ScheduleRow[];
}

export type OptionOutcome = { ok: true; result: BankOptionResult } | { ok: false; bankCode: string; errors: string[] } | null;

const round2 = (n: number) => Math.round(n * 100) / 100;

function validateOption(input: BankOptionInput, p: ProposalInput, ltvCap: number, bank: ProposalBank | undefined): string[] {
  const errors: string[] = [];
  if (!bank) return ['Choose a bank.'];
  const terms = bank.profiles[input.loanProfile];
  if (!terms) errors.push(`${bank.name} does not offer ${LOAN_PROFILE_LABELS[input.loanProfile]}.`);
  if (!(input.financePct > 0)) errors.push('Enter the finance %.');
  else if (input.financePct > ltvCap) errors.push(`Finance ${input.financePct}% is above the ${ltvCap}% maximum for this client.`);
  if (!Number.isInteger(input.tenureMonths) || input.tenureMonths < 12 || input.tenureMonths > MAX_TENURE_MONTHS)
    errors.push(`Tenure must be 12 to ${MAX_TENURE_MONTHS} months.`);
  if (input.fixedRatePct == null || !(input.fixedRatePct > 0) || input.fixedRatePct > 20) errors.push('Enter the fixed rate.');
  if (!Number.isInteger(input.fixedMonths) || input.fixedMonths < 0 || input.fixedMonths > input.tenureMonths)
    errors.push('Fixed period must be between 0 months and the tenure.');
  if (input.fixedMonths < input.tenureMonths && (input.followOnRatePct == null || !(input.followOnRatePct > 0) || input.followOnRatePct > 20))
    errors.push('Enter the follow-on rate.');
  for (const [v, label] of [
    [input.lifeInsurancePaPct, 'Life insurance'],
    [input.propertyInsurancePaPct, 'Property insurance'],
    [input.processingFeePct, 'Processing fee'],
  ] as const) {
    if (!(v >= 0) || v > 5) errors.push(`${label} % must be between 0 and 5.`);
  }
  if (!(input.processingFeeMinAed >= 0) || !(input.valuationFeeAed >= 0)) errors.push('Fees cannot be negative.');
  if (input.processingFeeCustomAed != null && input.processingFeeCustomAed < 0) errors.push('Custom processing fee cannot be negative.');
  if (p.partPaymentAed > 0 && (p.partPaymentMonth < 1 || p.partPaymentMonth > input.tenureMonths))
    errors.push('Part payment month must fall inside the tenure.');
  return errors;
}

export function calculateOption(input: BankOptionInput, p: ProposalInput): OptionOutcome {
  if (!input.bankCode) return null;
  const bank = isCustomBankCode(input.bankCode)
    ? buildSyntheticCustomBank(input.bankCode, input.customBankName)
    : findBank(input.bankCode);
  const ltvCap = maxLtvPct(p);
  const errors = validateOption(input, p, ltvCap, bank);
  if (!(p.propertyValueAed > 0)) errors.push('Enter the property value.');
  if (errors.length || !bank) return { ok: false, bankCode: input.bankCode, errors };
  const terms = bank.profiles[input.loanProfile]!;

  const value = p.propertyValueAed;
  const loan = Math.round((value * input.financePct) / 100);
  const fixedRate = input.fixedRatePct!;
  const followOn = input.followOnRatePct ?? fixedRate;
  const propertyMonthly = (value * input.propertyInsurancePaPct) / 100 / 12;

  const schedule: ScheduleRow[] = [];
  let balance = loan;
  const totals = { interest: 0, lifeInsurance: 0, propertyInsurance: 0, paidToBank: 0 };
  for (let m = 1; m <= input.tenureMonths && balance > 0.005; m++) {
    const ratePct = m > input.fixedMonths ? followOn : fixedRate;
    const r = ratePct / 100 / 12;
    const opening = balance;
    const emi = pmt(r, input.tenureMonths - m + 1, opening);
    const interest = opening * r;
    const principal = Math.min(opening, emi - interest);
    const life = (opening * input.lifeInsurancePaPct) / 100 / 12;
    const prop = m <= bank.propertyInsuranceFreeMonths ? 0 : propertyMonthly;
    const afterPrincipal = opening - principal;
    const partPayment = p.partPaymentAed > 0 && m === p.partPaymentMonth ? Math.min(afterPrincipal, p.partPaymentAed) : 0;
    balance = afterPrincipal - partPayment;
    totals.interest += interest;
    totals.lifeInsurance += life;
    totals.propertyInsurance += prop;
    totals.paidToBank += emi + partPayment;
    schedule.push({
      month: m,
      ratePct,
      openingBalance: opening,
      emi,
      interest,
      principal,
      partPayment,
      lifeInsurance: life,
      propertyInsurance: prop,
      totalMonthly: emi + life + prop,
      closingBalance: Math.max(0, balance),
    });
  }

  const row1 = schedule[0] ?? {
    emi: 0,
    lifeInsurance: 0,
    propertyInsurance: 0,
    totalMonthly: 0,
  };
  const rowAfter = input.fixedMonths < input.tenureMonths ? schedule[input.fixedMonths] : undefined;
  const vatRate = Math.max(0, Number(p.fees.vatPct) || 0) / 100;
  const vat = 1 + vatRate;
  const purchase = isPurchase(p.transactionType);
  const pctLabel = (n: number) => `${round2(n)}%`;

  // Processing fee mode (% of loan / Custom Flat AED / Waived) + VAT mode (+VAT / VAT Inclusive / No VAT)
  const pfMode: ProcessingFeeMode = input.processingFeeMode ?? 'percent';
  const pfVatMode: ProcessingFeeVatMode = input.processingFeeVatMode ?? 'add_vat';
  let processingFeeBaseAed = 0;
  let processingFeeVatAed = 0;
  let processingFeeAed = 0;
  let processingBasis = terms.processingText || `${pctLabel(input.processingFeePct)} + ${pctLabel(p.fees.vatPct)} VAT`;

  if (pfMode === 'waived') {
    processingFeeBaseAed = 0;
    processingFeeVatAed = 0;
    processingFeeAed = 0;
    processingBasis = 'Waived (0 AED promo / custom)';
  } else {
    const rawFee =
      pfMode === 'custom_flat'
        ? Math.max(0, Number(input.processingFeeCustomAed) || 0)
        : Math.max((loan * input.processingFeePct) / 100, input.processingFeeMinAed);

    if (pfVatMode === 'no_vat' || vatRate === 0) {
      processingFeeBaseAed = round2(rawFee);
      processingFeeVatAed = 0;
      processingFeeAed = round2(rawFee);
      processingBasis =
        pfMode === 'custom_flat'
          ? 'Custom flat AED (No VAT)'
          : `${pctLabel(input.processingFeePct)} of loan${input.processingFeeMinAed > 0 ? ` (min AED ${input.processingFeeMinAed.toLocaleString('en-US')})` : ''} · No VAT`;
    } else if (pfVatMode === 'vat_inclusive') {
      processingFeeAed = round2(rawFee);
      processingFeeBaseAed = round2(rawFee / vat);
      processingFeeVatAed = round2(processingFeeAed - processingFeeBaseAed);
      processingBasis =
        pfMode === 'custom_flat'
          ? `Custom flat AED (incl. ${pctLabel(p.fees.vatPct)} VAT)`
          : `${pctLabel(input.processingFeePct)} of loan (incl. ${pctLabel(p.fees.vatPct)} VAT)`;
    } else {
      processingFeeBaseAed = round2(rawFee);
      processingFeeAed = round2(rawFee * vat);
      processingFeeVatAed = round2(processingFeeAed - processingFeeBaseAed);
      processingBasis =
        pfMode === 'custom_flat'
          ? `Custom AED ${processingFeeBaseAed.toLocaleString('en-US')} + ${pctLabel(p.fees.vatPct)} VAT`
          : terms.processingText || `${pctLabel(input.processingFeePct)} + ${pctLabel(p.fees.vatPct)} VAT`;
    }
  }

  const costLines: CostLine[] = [];
  if (purchase) costLines.push({ key: 'down', label: 'Down payment', basis: `${pctLabel(100 - input.financePct)} of property value`, amountAed: value - loan });
  if (purchase && p.fees.dldPct > 0)
    costLines.push({
      key: 'dld',
      label: 'DLD transfer fee',
      basis: `${pctLabel(p.fees.dldPct)} of property value + AED ${p.fees.dldAdminAed.toLocaleString('en-US')}`,
      amountAed: (value * p.fees.dldPct) / 100 + p.fees.dldAdminAed,
    });
  if (purchase && p.fees.agencyPct > 0)
    costLines.push({ key: 'agency', label: 'Real estate agency fee', basis: `${pctLabel(p.fees.agencyPct)} + VAT`, amountAed: ((value * p.fees.agencyPct) / 100) * vat });
  costLines.push({
    key: 'mreg',
    label: 'Mortgage registration (DLD)',
    basis: `${pctLabel(p.fees.mortgageRegistrationPct)} of loan + AED ${p.fees.mortgageRegistrationAdminAed.toLocaleString('en-US')}`,
    amountAed: (loan * p.fees.mortgageRegistrationPct) / 100 + p.fees.mortgageRegistrationAdminAed,
  });
  costLines.push({ key: 'processing', label: 'Bank processing fee', basis: processingBasis, amountAed: processingFeeAed });
  costLines.push({ key: 'valuation', label: 'Valuation fee', basis: bank.valuationText || 'Fixed', amountAed: input.valuationFeeAed });
  const trustee = p.fees.trusteeFeeAed ?? trusteeFeeForValue(value);
  if (trustee > 0)
    costLines.push({
      key: 'trustee',
      label: 'Registration trustee fee',
      basis: p.fees.trusteeFeeAed == null ? `DLD scale, incl. VAT (${value >= 500_000 ? 'AED 500,000 or more' : 'below AED 500,000'})` : 'Entered amount',
      amountAed: trustee,
    });
  if (p.fees.arrangementFeeAed > 0) costLines.push({ key: 'arrangement', label: 'Mortgage arrangement fee', basis: 'Fixed', amountAed: p.fees.arrangementFeeAed });

  // Optional advisor-defined custom fee lines
  for (const cf of p.fees.customFees ?? []) {
    const val = Math.max(0, Number(cf.value) || 0);
    if (!cf.label?.trim() || val <= 0) continue;
    const baseAmt =
      cf.mode === 'pct_property'
        ? (value * val) / 100
        : cf.mode === 'pct_loan'
          ? (loan * val) / 100
          : val;
    const finalAmt = cf.addVat ? baseAmt * vat : baseAmt;
    const basis =
      cf.mode === 'pct_property'
        ? `${pctLabel(val)} of property${cf.addVat ? ` + ${pctLabel(p.fees.vatPct)} VAT` : ''}`
        : cf.mode === 'pct_loan'
          ? `${pctLabel(val)} of loan${cf.addVat ? ` + ${pctLabel(p.fees.vatPct)} VAT` : ''}`
          : cf.addVat
            ? `Custom fixed + ${pctLabel(p.fees.vatPct)} VAT`
            : 'Custom fixed fee';
    costLines.push({ key: `custom_${cf.id}`, label: cf.label.trim(), basis, amountAed: finalAmt });
  }

  for (const l of costLines) l.amountAed = round2(l.amountAed);

  const customerPaysAed = round2(costLines.reduce((s, l) => s + l.amountAed, 0));
  const feesOnly = customerPaysAed - (purchase ? value - loan : 0);

  return {
    ok: true,
    result: {
      input,
      bank,
      terms,
      errors: [],
      loanAmountAed: loan,
      ltvCapPct: ltvCap,
      first: { emi: row1.emi, lifeInsurance: row1.lifeInsurance, propertyInsurance: row1.propertyInsurance, total: row1.totalMonthly },
      afterFixed: rowAfter
        ? { month: rowAfter.month, emi: rowAfter.emi, lifeInsurance: rowAfter.lifeInsurance, propertyInsurance: rowAfter.propertyInsurance, total: rowAfter.totalMonthly }
        : null,
      withOtherLoan: row1.totalMonthly + Math.max(0, p.otherLoanEmiAed),
      totals,
      processingFeeBaseAed,
      processingFeeVatAed,
      processingFeeAed,
      costLines,
      customerPaysAed,
      bankPaysAed: loan,
      totalCostAed: round2((purchase ? value : 0) + feesOnly),
      schedule,
    },
  };
}

export interface ProposalResult {
  ltvCapPct: number;
  outcomes: OptionOutcome[];
  /** Index of the valid option with the lowest first-month total, or -1. */
  lowestIndex: number;
  ready: boolean;
  problems: string[];
}

export function calculateProposal(p: ProposalInput): ProposalResult {
  const outcomes = p.options.map((o) => calculateOption(o, p));
  let lowestIndex = -1;
  outcomes.forEach((o, i) => {
    if (o?.ok) {
      const best = lowestIndex >= 0 ? (outcomes[lowestIndex] as { ok: true; result: BankOptionResult }).result.first.total : Infinity;
      if (o.result.first.total < best) lowestIndex = i;
    }
  });
  const problems: string[] = [];
  if (!(p.propertyValueAed > 0)) problems.push('Enter the property value.');
  if (!outcomes.some((o) => o)) problems.push('Choose at least one bank.');
  // The same bank may appear more than once with different loan types (e.g. RAKBANK · STL and RAKBANK · NSTL);
  // only an exact repeat of bank and loan type is flagged.
  const seen = new Map<string, number>();
  p.options.forEach((o, i) => {
    if (!o.bankCode) return;
    const bankKey = isCustomBankCode(o.bankCode)
      ? `custom:${(o.customBankName || o.bankCode).trim().toLowerCase()}`
      : o.bankCode;
    const key = `${bankKey}|${o.loanProfile}`;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else problems.push(`Options ${first + 1} and ${i + 1} are the same bank and loan type; change one of them.`);
  });
  outcomes.forEach((o, i) => {
    if (o && !o.ok) problems.push(`Option ${i + 1}: ${o.errors.join(' ')}`);
  });
  return { ltvCapPct: maxLtvPct(p), outcomes, lowestIndex, ready: problems.length === 0, problems };
}

/** One row per year of the schedule (for print and the on-screen summary). */
export function yearlySummary(schedule: ScheduleRow[]) {
  const years: { year: number; paid: number; interest: number; principal: number; insurance: number; closingBalance: number }[] = [];
  for (const r of schedule) {
    const y = Math.ceil(r.month / 12);
    let row = years[y - 1];
    if (!row) {
      row = { year: y, paid: 0, interest: 0, principal: 0, insurance: 0, closingBalance: 0 };
      years.push(row);
    }
    row.paid += r.emi + r.partPayment;
    row.interest += r.interest;
    row.principal += r.principal + r.partPayment;
    row.insurance += r.lifeInsurance + r.propertyInsurance;
    row.closingBalance = r.closingBalance;
  }
  return years;
}
