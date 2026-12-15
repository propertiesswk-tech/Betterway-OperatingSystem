// Calculator definitions for the app; the maths lives in lib/shared (byte-identical copies of the web OS engines).
import { calculateCbuaeEligibility, calculateMaxPrincipalFromEmi } from './shared/cbuae-math';
import {
  AED_FX_RATES,
  calcAdvisorTools,
  calcAmortizationSummary,
  calcBuyoutAndEquityRelease,
  calcBuyToLetYieldAndDscr,
  calcEiborRateShock,
  calcPrepaymentSavings,
  calcRentVsBuyDubai,
  calcUpfrontCashToClose,
  type UaeEmirate,
} from './shared/uae-calculators';
import { aed } from './format';

export type FieldDef =
  | { key: string; label: string; kind: 'num'; def: number; suffix?: string }
  | { key: string; label: string; kind: 'choice'; def: string; options: string[] }
  | { key: string; label: string; kind: 'toggle'; def: boolean };

export interface ResultRow {
  label: string;
  value: string;
  tone?: 'good' | 'bad' | 'accent';
}

export interface CalcResult {
  headline: { label: string; value: string };
  rows: ResultRow[];
  note?: string;
}

export interface CalcDef {
  id: string;
  title: string;
  tag: string;
  icon: 'calculator' | 'approvals' | 'bank' | 'money' | 'trend' | 'home' | 'warning' | 'doc' | 'globe' | 'pipeline';
  fields: FieldDef[];
  compute: (v: V) => CalcResult;
}

type V = Record<string, any>;
const full = (n: number) => aed(n, false);
const pct = (n: number) => `${Number(n).toFixed(2)}%`;
const EMIRATES: UaeEmirate[] = ['Dubai (DLD)', 'Abu Dhabi (ADM)', 'Sharjah (SRERD)', 'Ras Al Khaimah'];

export const CALCULATORS: CalcDef[] = [
  {
    id: 'emi',
    title: 'EMI & amortization',
    tag: 'Fixed → variable',
    icon: 'calculator',
    fields: [
      { key: 'price', label: 'Property price', kind: 'num', def: 2_500_000 },
      { key: 'ltv', label: 'LTV', kind: 'num', def: 80, suffix: '%' },
      { key: 'fixed', label: 'Fixed rate', kind: 'num', def: 3.99, suffix: '%' },
      { key: 'fixedYears', label: 'Fixed years', kind: 'num', def: 3 },
      { key: 'revert', label: 'Reversion rate', kind: 'num', def: 5.49, suffix: '%' },
      { key: 'tenure', label: 'Tenure (years)', kind: 'num', def: 25 },
    ],
    compute: (v: V) => {
      const r = calcAmortizationSummary({
        propertyPriceAed: v.price,
        ltvPct: v.ltv,
        fixedRatePct: v.fixed,
        fixedYears: v.fixedYears,
        reversionRatePct: v.revert,
        tenureYears: v.tenure,
        lifeInsAnnualPct: 0.2,
        propInsAnnualPct: 0.04,
      });
      return {
        headline: { label: 'Monthly EMI (fixed period)', value: full(r.fixedEmiAed) },
        rows: [
          { label: 'Loan', value: full(r.loanAed) },
          { label: 'Down payment', value: full(r.downPaymentAed) },
          { label: 'EMI after fixed period', value: full(r.postFixedEmiAed), tone: r.postFixedEmiAed > r.fixedEmiAed ? 'bad' : undefined },
          { label: 'With life & property insurance', value: full(r.totalMonthlyWithInsAed) },
          { label: 'Total interest', value: full(r.totalInterestAed) },
          { label: 'Total payable', value: full(r.totalPayableAed) },
        ],
      };
    },
  },
  {
    id: 'dbr',
    title: 'CBUAE 50% DBR',
    tag: 'Max loan',
    icon: 'approvals',
    fields: [
      { key: 'price', label: 'Property price', kind: 'num', def: 2_500_000 },
      { key: 'income', label: 'Monthly income', kind: 'num', def: 40_000 },
      { key: 'emis', label: 'Existing EMIs', kind: 'num', def: 0 },
      { key: 'cards', label: 'Card limits', kind: 'num', def: 0 },
      { key: 'age', label: 'Age', kind: 'num', def: 35 },
      { key: 'residency', label: 'Residency', kind: 'choice', def: 'expat_resident', options: ['expat_resident', 'uae_national', 'non_resident'] },
      { key: 'profile', label: 'Employment', kind: 'choice', def: 'salaried', options: ['salaried', 'self_employed_full', 'self_employed_low_doc'] },
      { key: 'firstHome', label: 'First home', kind: 'toggle', def: true },
      { key: 'offPlan', label: 'Off-plan', kind: 'toggle', def: false },
    ],
    compute: (v: V) => {
      const r = calculateCbuaeEligibility({
        propertyPriceAed: v.price,
        monthlyIncomeAed: v.income,
        existingEmisAed: v.emis,
        creditCardLimitsAed: v.cards,
        residency: v.residency,
        borrowerProfile: v.residency === 'non_resident' ? 'non_resident' : v.profile,
        ageYears: v.age,
        isFirstHome: v.firstHome,
        isOffPlan: v.offPlan,
      });
      return {
        headline: { label: 'Eligible loan', value: full(r.eligibleLoanAed) },
        rows: [
          { label: 'Max LTV', value: `${r.maxLtvPct}%` },
          { label: 'Max loan by LTV', value: full(r.maxLoanByLtvAed) },
          { label: 'Max loan by DBR', value: full(r.maxLoanByDbrAed) },
          { label: 'Max tenure', value: `${r.maxTenureYears} years` },
          { label: 'EMI at stress rate', value: full(r.monthlyEmiAtStressAed) },
          { label: 'Stressed DBR', value: pct(r.stressedDbrPct), tone: r.stressedDbrPct > 50 ? 'bad' : 'good' },
          { label: 'Cash to close', value: full(r.totalCashToCloseAed) },
          { label: 'Golden Visa (AED 2M+)', value: r.goldenVisaEligible ? 'Eligible' : 'Not eligible', tone: r.goldenVisaEligible ? 'good' : undefined },
        ],
        note: r.reasons.length ? r.reasons.join('\n') : r.eligible ? 'Within CBUAE limits.' : undefined,
      };
    },
  },
  {
    id: 'cash',
    title: 'DLD & cash to close',
    tag: '4 emirates',
    icon: 'bank',
    fields: [
      { key: 'emirate', label: 'Emirate', kind: 'choice', def: EMIRATES[0], options: EMIRATES },
      { key: 'price', label: 'Property price', kind: 'num', def: 2_500_000 },
      { key: 'ltv', label: 'LTV', kind: 'num', def: 80, suffix: '%' },
      { key: 'proc', label: 'Bank processing fee', kind: 'num', def: 1, suffix: '%' },
      { key: 'val', label: 'Valuation fee', kind: 'num', def: 3000 },
      { key: 'agency', label: 'Agency fee', kind: 'num', def: 2, suffix: '%' },
      { key: 'fin', label: 'Fees financed', kind: 'num', def: 0, suffix: '%' },
    ],
    compute: (v: V) => {
      const r = calcUpfrontCashToClose({
        emirate: v.emirate,
        propertyPriceAed: v.price,
        ltvPct: v.ltv,
        processingFeePct: v.proc,
        valuationFeeAed: v.val,
        agencyFeePct: v.agency,
        feeFinancePct: v.fin,
      });
      return {
        headline: { label: 'Cash needed upfront', value: full(r.netUpfrontCashAed) },
        rows: [
          { label: 'Down payment', value: full(r.downPaymentAed) },
          { label: 'Land dept transfer', value: full(r.landDeptTransferFeeAed) },
          { label: 'Trustee', value: full(r.trusteeFeeAed) },
          { label: 'Mortgage registration', value: full(r.mortgageRegFeeAed) },
          { label: 'Bank processing', value: full(r.bankProcessingFeeAed) },
          { label: 'Valuation incl. VAT', value: full(r.valuationInclVatAed) },
          { label: 'Agency incl. VAT', value: full(r.agencyFeeInclVatAed) },
          { label: 'Total loan incl. financed fees', value: full(r.totalLoanWithFeesAed) },
        ],
      };
    },
  },
  {
    id: 'buyout',
    title: 'Buyout & equity release',
    tag: '1% cap',
    icon: 'money',
    fields: [
      { key: 'bal', label: 'Current balance', kind: 'num', def: 1_500_000 },
      { key: 'rate', label: 'Current rate', kind: 'num', def: 5.75, suffix: '%' },
      { key: 'remain', label: 'Remaining years', kind: 'num', def: 20 },
      { key: 'newRate', label: 'New rate', kind: 'num', def: 4.25, suffix: '%' },
      { key: 'newTenure', label: 'New tenure', kind: 'num', def: 20 },
      { key: 'equity', label: 'Equity release', kind: 'num', def: 0 },
      { key: 'val', label: 'Valuation fee', kind: 'num', def: 3000 },
      { key: 'proc', label: 'New processing fee', kind: 'num', def: 0.5, suffix: '%' },
    ],
    compute: (v: V) => {
      const r = calcBuyoutAndEquityRelease({
        currentBalanceAed: v.bal,
        currentRatePct: v.rate,
        remainingYears: v.remain,
        newRatePct: v.newRate,
        newTenureYears: v.newTenure,
        equityReleaseAed: v.equity,
        valuationFeeAed: v.val,
        newProcessingFeePct: v.proc,
      });
      return {
        headline: { label: 'Monthly saving', value: full(r.monthlyPureSavingAed) },
        rows: [
          { label: 'Current EMI', value: full(r.oldEmiAed) },
          { label: 'New EMI (same term)', value: full(r.pureBuyoutEmiAed) },
          { label: 'New EMI incl. equity', value: full(r.newEmiAed) },
          { label: 'Early settlement fee', value: full(r.earlySettlementFeeAed) },
          { label: 'Total switching cost', value: full(r.totalSwitchingCostAed) },
          { label: 'Break-even', value: r.breakEvenMonths ? `${r.breakEvenMonths} months` : '—' },
          { label: '5-year net saving', value: full(r.fiveYearNetSavingsAed), tone: r.fiveYearNetSavingsAed >= 0 ? 'good' : 'bad' },
        ],
      };
    },
  },
  {
    id: 'prepay',
    title: 'Prepayment saver',
    tag: '20–30% free',
    icon: 'trend',
    fields: [
      { key: 'loan', label: 'Loan', kind: 'num', def: 2_000_000 },
      { key: 'rate', label: 'Rate', kind: 'num', def: 4.5, suffix: '%' },
      { key: 'tenure', label: 'Tenure (years)', kind: 'num', def: 25 },
      { key: 'annual', label: 'Extra payment / year', kind: 'num', def: 50_000 },
      { key: 'lump', label: 'One-time lump sum', kind: 'num', def: 0 },
      { key: 'lumpYear', label: 'Lump sum in year', kind: 'num', def: 3 },
    ],
    compute: (v: V) => {
      const r = calcPrepaymentSavings({
        loanAed: v.loan,
        annualRatePct: v.rate,
        tenureYears: v.tenure,
        annualExtraPaymentAed: v.annual,
        oneTimeLumpSumAed: v.lump,
        lumpSumYear: v.lumpYear,
      });
      return {
        headline: { label: 'Interest saved', value: full(r.interestSavedAed) },
        rows: [
          { label: 'EMI', value: full(r.baseEmi) },
          { label: 'Interest without prepayment', value: full(r.baseTotalInterestAed) },
          { label: 'Interest with prepayment', value: full(r.newTotalInterestAed) },
          { label: 'Paid off in', value: `${r.newPayoffYears} years`, tone: 'good' },
          { label: 'Years saved', value: String(r.yearsSaved) },
        ],
      };
    },
  },
  {
    id: 'rentbuy',
    title: 'Rent vs buy',
    tag: 'Break-even',
    icon: 'home',
    fields: [
      { key: 'rent', label: 'Annual rent', kind: 'num', def: 120_000 },
      { key: 'rentGrowth', label: 'Rent growth / year', kind: 'num', def: 5, suffix: '%' },
      { key: 'price', label: 'Property price', kind: 'num', def: 2_000_000 },
      { key: 'ltv', label: 'LTV', kind: 'num', def: 80, suffix: '%' },
      { key: 'rate', label: 'Rate', kind: 'num', def: 4.5, suffix: '%' },
      { key: 'tenure', label: 'Tenure', kind: 'num', def: 25 },
      { key: 'service', label: 'Service charge / year', kind: 'num', def: 18_000 },
      { key: 'growth', label: 'Appreciation / year', kind: 'num', def: 4, suffix: '%' },
      { key: 'horizon', label: 'Horizon (years)', kind: 'num', def: 7 },
    ],
    compute: (v: V) => {
      const r = calcRentVsBuyDubai({
        annualRentAed: v.rent,
        annualRentGrowthPct: v.rentGrowth,
        propertyPriceAed: v.price,
        ltvPct: v.ltv,
        interestRatePct: v.rate,
        tenureYears: v.tenure,
        annualServiceChargeAed: v.service,
        annualAppreciationPct: v.growth,
        horizonYears: v.horizon,
      });
      return {
        headline: { label: r.verdict, value: full(r.buyNetAdvantageAed) },
        rows: [
          { label: 'EMI', value: full(r.emiAed) },
          { label: 'Rent paid over horizon', value: full(r.totalRentPaidAed) },
          { label: 'Future property value', value: full(r.futurePropertyValAed) },
          { label: 'Remaining loan', value: full(r.remainingLoanAed) },
          { label: 'Net equity built', value: full(r.netEquityBuiltAed), tone: 'good' },
          { label: 'Break-even year', value: String(r.breakEvenYear) },
        ],
      };
    },
  },
  {
    id: 'offplan',
    title: 'Off-plan vs ready',
    tag: '50% vs 80%',
    icon: 'pipeline',
    fields: [
      { key: 'price', label: 'Property price', kind: 'num', def: 2_500_000 },
      { key: 'rate', label: 'Rate', kind: 'num', def: 4.99, suffix: '%' },
    ],
    compute: (v: V) => {
      const emi = (ltv: number) =>
        calcAmortizationSummary({ propertyPriceAed: v.price, ltvPct: ltv, fixedRatePct: v.rate, fixedYears: 3, reversionRatePct: v.rate + 1, tenureYears: 25, lifeInsAnnualPct: 0.2, propInsAnnualPct: 0.04 }).fixedEmiAed;
      return {
        headline: { label: 'Off-plan cash needed (50% + 4% Oqood)', value: full(v.price * 0.54) },
        rows: [
          { label: 'Off-plan max mortgage (50%)', value: full(v.price * 0.5) },
          { label: 'Off-plan EMI (25y)', value: full(emi(50)) },
          { label: 'Ready cash needed (20% + 4% DLD)', value: full(v.price * 0.24) },
          { label: 'Ready max mortgage (80%)', value: full(v.price * 0.8) },
          { label: 'Ready EMI (25y)', value: full(emi(80)) },
        ],
      };
    },
  },
  {
    id: 'yield',
    title: 'Rental yield & DSCR',
    tag: 'Buy-to-let',
    icon: 'trend',
    fields: [
      { key: 'price', label: 'Property price', kind: 'num', def: 1_500_000 },
      { key: 'rent', label: 'Annual rent', kind: 'num', def: 110_000 },
      { key: 'size', label: 'Size (sqft)', kind: 'num', def: 1100 },
      { key: 'sc', label: 'Service charge / sqft', kind: 'num', def: 16 },
      { key: 'vac', label: 'Vacancy & maintenance', kind: 'num', def: 8, suffix: '%' },
      { key: 'ltv', label: 'LTV', kind: 'num', def: 60, suffix: '%' },
      { key: 'rate', label: 'Rate', kind: 'num', def: 4.75, suffix: '%' },
      { key: 'tenure', label: 'Tenure', kind: 'num', def: 25 },
    ],
    compute: (v: V) => {
      const r = calcBuyToLetYieldAndDscr({
        propertyPriceAed: v.price,
        annualRentAed: v.rent,
        sizeSqft: v.size,
        serviceChargePerSqftAed: v.sc,
        vacancyAndMaintPct: v.vac,
        ltvPct: v.ltv,
        interestRatePct: v.rate,
        tenureYears: v.tenure,
      });
      return {
        headline: { label: 'Net yield', value: pct(r.netYieldPct) },
        rows: [
          { label: 'Gross yield', value: pct(r.grossYieldPct) },
          { label: 'Net operating income', value: full(r.netOperatingIncomeAed) },
          { label: 'Monthly EMI', value: full(r.monthlyEmiAed) },
          { label: 'Monthly net cashflow', value: full(r.monthlyNetCashflowAed), tone: r.monthlyNetCashflowAed >= 0 ? 'good' : 'bad' },
          { label: 'Cash-on-cash ROI', value: pct(r.cashOnCashRoiPct) },
          { label: 'DSCR', value: `${r.dscr}x`, tone: r.dscr >= 1.25 ? 'good' : r.dscr < 1 ? 'bad' : undefined },
        ],
        note: r.dscrVerdict,
      };
    },
  },
  {
    id: 'shock',
    title: 'EIBOR rate shock',
    tag: 'Stress test',
    icon: 'warning',
    fields: [
      { key: 'loan', label: 'Loan', kind: 'num', def: 2_000_000 },
      { key: 'tenure', label: 'Tenure', kind: 'num', def: 25 },
      { key: 'fixed', label: 'Fixed rate', kind: 'num', def: 3.99, suffix: '%' },
      { key: 'eibor', label: '3M EIBOR', kind: 'num', def: 4.41, suffix: '%' },
      { key: 'margin', label: 'Bank margin', kind: 'num', def: 1.5, suffix: '%' },
    ],
    compute: (v: V) => {
      const r = calcEiborRateShock({ loanAed: v.loan, tenureYears: v.tenure, fixedRatePct: v.fixed, eibor3mPct: v.eibor, bankMarginPct: v.margin });
      return {
        headline: { label: `Fixed EMI · variable base ${r.baseVarRate}%`, value: full(r.fixedEmi) },
        rows: r.scenarios.map((s) => ({
          label: `${s.label} (${s.ratePct}%)`,
          value: `${full(s.emiAed)} · ${s.monthlyDiffVsFixedAed >= 0 ? '+' : ''}${Math.round(s.monthlyDiffVsFixedAed).toLocaleString('en-US')}/mo`,
          tone: s.monthlyDiffVsFixedAed > 0 ? 'bad' : 'good',
        })),
      };
    },
  },
  {
    id: 'cc',
    title: 'Card limit optimizer',
    tag: '5% rule',
    icon: 'money',
    fields: [
      { key: 'oldLimit', label: 'Current total card limits', kind: 'num', def: 120_000 },
      { key: 'newLimit', label: 'After closing / reducing', kind: 'num', def: 30_000 },
    ],
    compute: (v: V) => {
      // Mirrors computeCreditCardDbrImpact (web credit-desk): 5% of limit counts as monthly debt.
      const reduced = Math.max(0, v.oldLimit - v.newLimit);
      const freed = Math.round(reduced * 0.05);
      return {
        headline: { label: 'Extra mortgage capacity', value: full(calculateMaxPrincipalFromEmi(freed, 6.5, 25)) },
        rows: [
          { label: 'Limit reduced', value: full(reduced) },
          { label: 'Monthly DBR freed', value: full(freed), tone: 'good' },
        ],
        note: 'Freed monthly amount valued at a 6.5% stress rate over 25 years.',
      };
    },
  },
  {
    id: 'advisor',
    title: 'DSA, Golden Visa & age',
    tag: 'Advisor',
    icon: 'doc',
    fields: [
      { key: 'price', label: 'Property price', kind: 'num', def: 2_500_000 },
      { key: 'loan', label: 'Loan', kind: 'num', def: 2_000_000 },
      { key: 'age', label: 'Age', kind: 'num', def: 40 },
      { key: 'emp', label: 'Employment', kind: 'choice', def: 'Salaried', options: ['Salaried', 'Self-Employed'] },
      { key: 'national', label: 'UAE National', kind: 'toggle', def: false },
      { key: 'dsa', label: 'Bank DSA', kind: 'num', def: 0.85, suffix: '%' },
      { key: 'advisor', label: 'Advisor split', kind: 'num', def: 30, suffix: '%' },
      { key: 'third', label: 'Referrer split', kind: 'num', def: 10, suffix: '%' },
    ],
    compute: (v: V) => {
      const r = calcAdvisorTools({
        propertyPriceAed: v.price,
        loanAmountAed: v.loan,
        ageYears: v.age,
        employment: v.emp,
        isUaeNational: v.national,
        bankDsaPct: v.dsa,
        advisorSplitPct: v.advisor,
        thirdPartySplitPct: v.third,
      });
      return {
        headline: { label: 'House net commission', value: full(r.houseNetAed) },
        rows: [
          { label: 'Gross bank DSA', value: full(r.grossBankDsaAed) },
          { label: 'Bank invoice incl. 5% VAT', value: full(r.totalBankInvoiceAed) },
          { label: 'Advisor payout', value: full(r.advisorPayoutAed) },
          { label: 'Referrer payout', value: full(r.thirdPartyPayoutAed) },
          { label: 'Max tenure by age', value: `${r.maxTenureByAge} years (max age ${r.maxAge})` },
          {
            label: 'Golden Visa',
            value: r.goldenVisaEligible ? 'Eligible' : `Short by ${full(r.goldenVisaShortfallAed)}`,
            tone: r.goldenVisaEligible ? 'good' : undefined,
          },
        ],
      };
    },
  },
  {
    id: 'fx',
    title: 'Currency converter',
    tag: 'AED / FX',
    icon: 'globe',
    fields: [
      { key: 'amount', label: 'Amount in AED', kind: 'num', def: 2_500_000 },
      { key: 'usdRate', label: 'AED per USD (peg)', kind: 'num', def: 3.6725 },
    ],
    compute: (v: V) => ({
      headline: { label: 'USD (CBUAE peg)', value: `USD ${Math.round(v.amount / v.usdRate).toLocaleString('en-US')}` },
      rows: AED_FX_RATES.filter((f) => f.code !== 'USD').map((f) => ({
        label: f.name,
        value: `${f.code} ${Math.round(v.amount * f.perAed).toLocaleString('en-US')}`,
      })),
      note: 'Non-USD rates are indicative reference rates from Betterway OS, not live market quotes.',
    }),
  },
  {
    id: 'area',
    title: 'Area converter',
    tag: 'sqft ↔ sqm',
    icon: 'home',
    fields: [
      { key: 'sqft', label: 'Square feet', kind: 'num', def: 1200 },
      { key: 'price', label: 'Price (optional)', kind: 'num', def: 0 },
    ],
    compute: (v: V) => {
      const sqm = v.sqft * 0.09290304;
      return {
        headline: { label: 'Square metres', value: `${sqm.toFixed(1)} m²` },
        rows: v.price > 0 && v.sqft > 0
          ? [
              { label: 'Price per sqft', value: full(v.price / v.sqft) },
              { label: 'Price per m²', value: full(v.price / sqm) },
            ]
          : [{ label: '1 m²', value: '10.764 sqft' }],
      };
    },
  },
  {
    id: 'pdc',
    title: 'PDC cheque schedule',
    tag: 'Post-dated',
    icon: 'doc',
    fields: [
      { key: 'total', label: 'Total amount', kind: 'num', def: 120_000 },
      { key: 'count', label: 'Number of cheques', kind: 'num', def: 4 },
      { key: 'everyMonths', label: 'Every (months)', kind: 'num', def: 3 },
      { key: 'firstInDays', label: 'First cheque in (days)', kind: 'num', def: 0 },
    ],
    compute: (v: V) => {
      const n = Math.min(24, Math.max(1, Math.round(v.count)));
      const each = Math.floor(v.total / n);
      const start = new Date(Date.now() + v.firstInDays * 86_400_000);
      const rows: ResultRow[] = Array.from({ length: n }, (_, i) => {
        const d = new Date(start);
        d.setMonth(d.getMonth() + i * Math.max(1, Math.round(v.everyMonths)));
        const amt = i === n - 1 ? v.total - each * (n - 1) : each;
        return { label: `Cheque ${i + 1} · ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`, value: full(amt) };
      });
      return { headline: { label: `${n} cheques`, value: full(each) + ' each' }, rows };
    },
  },
];

export const calcById = (id: string) => CALCULATORS.find((c) => c.id === id);
