import React, { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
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
} from '@shared/mortgage/uae-calculators';
import { calculateCbuaeEligibility } from '@shared/mortgage/cbuae-math';
import { computeCreditCardDbrImpact } from '@shared/mortgage/credit-desk';
import { fmtMoney, fmtPct } from '../../lib/format';
import { PageHeader, SectionCard, StatTile } from '../../ui/kit';

const CALCULATORS = [
  { id: 'emi', title: '1. Fixed -> Post-Fixed EMI & Schedule', subtitle: 'Equal monthly installment, insurance & reversion jump' },
  { id: 'cbuae', title: '2. CBUAE 50% DBR & Max Borrowing', subtitle: 'Official UAE LTV tiers, DBR room & +2% stress test' },
  { id: 'upfront', title: '3. Emirate Transfer & Upfront Cash', subtitle: 'Dubai DLD / Abu Dhabi ADM / Sharjah / RAK closing sheet' },
  { id: 'buyout', title: '4. Refinance / Buyout & Equity Release', subtitle: 'Incumbent vs new bank + 1% CBUAE cap (max AED 10k)' },
  { id: 'prepay', title: '5. Partial Prepayment & Lump-Sum Saver', subtitle: 'Months shaved & cumulative interest saved' },
  { id: 'rentbuy', title: '6. Dubai Rent vs Buy Wealth Break-Even', subtitle: 'Multi-year equity vs cumulative rent outflow' },
  { id: 'offplan', title: '7. Off-Plan (50%) vs Ready (80%) Split', subtitle: 'Compare developer equity vs ready bank leverage' },
  { id: 'btl', title: '8. Buy-to-Let Yield & DSCR', subtitle: 'Net rental yield after service charge & debt coverage' },
  { id: 'shock', title: '9. Fixed vs Variable EIBOR Rate Shock', subtitle: 'Impact across -0.75%, flat, +1% and +2% stress scenarios' },
  { id: 'cards', title: '10. Credit Card Limit Optimizer (5%)', subtitle: 'Extra mortgage capacity unlocked by closing cards' },
  { id: 'advisor', title: '11. Bank DSA, 5% VAT, Split & Golden Visa', subtitle: 'AED 2M Golden Visa check, age tenure & commission split' },
  { id: 'fx', title: '12. AED Multi-Currency Converter', subtitle: 'Instant AED conversion across USD, EUR, GBP, SAR & INR' },
] as const;

type CalcId = (typeof CALCULATORS)[number]['id'];

export function CalculatorsPage() {
  const [selected, setSelected] = useState<CalcId>('emi');
  const [emirate, setEmirate] = useState<UaeEmirate>('Dubai (DLD)');
  const [price, setPrice] = useState('2500000');
  const [ltvPct, setLtvPct] = useState('80');
  const [ratePct, setRatePct] = useState('4.24');
  const [reversionRatePct, setReversionRatePct] = useState('5.85');
  const [years, setYears] = useState('25');
  const [income, setIncome] = useState('45000');
  const [ccLimit, setCcLimit] = useState('60000');
  const [targetCcLimit, setTargetCcLimit] = useState('15000');
  const [rentAnnual, setRentAnnual] = useState('185000');
  const [sizeSqft, setSizeSqft] = useState('1450');
  const [newRatePct, setNewRatePct] = useState('3.99');
  const [lumpSumAed, setLumpSumAed] = useState('200000');
  const [ageYears, setAgeYears] = useState('36');
  const [dsaPct, setDsaPct] = useState('0.85');

  const p = Number(price) || 0;
  const ltv = Number(ltvPct) || 80;
  const rFixed = Number(ratePct) || 4.24;
  const rRev = Number(reversionRatePct) || 5.85;
  const yrs = Math.max(1, Number(years) || 25);

  const amort = useMemo(
    () =>
      calcAmortizationSummary({
        propertyPriceAed: p,
        ltvPct: ltv,
        fixedRatePct: rFixed,
        fixedYears: 3,
        reversionRatePct: rRev,
        tenureYears: yrs,
        lifeInsAnnualPct: 0.16,
        propInsAnnualPct: 0.04,
      }),
    [p, ltv, rFixed, rRev, yrs],
  );

  const upfront = useMemo(
    () =>
      calcUpfrontCashToClose({
        emirate,
        propertyPriceAed: p,
        ltvPct: ltv,
        processingFeePct: 0.5,
        valuationFeeAed: 3150,
        agencyFeePct: 2,
        feeFinancePct: 0,
      }),
    [emirate, p, ltv],
  );

  const cbuae = useMemo(
    () =>
      calculateCbuaeEligibility({
        propertyPriceAed: p,
        monthlyIncomeAed: Number(income) || 0,
        existingEmisAed: 0,
        creditCardLimitsAed: Number(ccLimit) || 0,
        residency: 'expat_resident',
        borrowerProfile: 'salaried',
        ageYears: Number(ageYears) || 35,
        isFirstHome: true,
        isOffPlan: false,
        interestRatePct: rFixed,
      }),
    [p, income, ccLimit, ageYears, rFixed],
  );

  const buyout = useMemo(
    () =>
      calcBuyoutAndEquityRelease({
        currentBalanceAed: amort.loanAed,
        currentRatePct: rRev,
        remainingYears: yrs,
        newRatePct: Number(newRatePct) || 3.99,
        newTenureYears: yrs,
        equityReleaseAed: 0,
        valuationFeeAed: 3150,
        newProcessingFeePct: 0.5,
      }),
    [amort.loanAed, rRev, yrs, newRatePct],
  );

  const prepay = useMemo(
    () =>
      calcPrepaymentSavings({
        loanAed: amort.loanAed,
        annualRatePct: rFixed,
        tenureYears: yrs,
        annualExtraPaymentAed: 50000,
        oneTimeLumpSumAed: Number(lumpSumAed) || 0,
        lumpSumYear: 3,
      }),
    [amort.loanAed, rFixed, yrs, lumpSumAed],
  );

  const rentBuy = useMemo(
    () =>
      calcRentVsBuyDubai({
        annualRentAed: Number(rentAnnual) || 0,
        annualRentGrowthPct: 4,
        propertyPriceAed: p,
        ltvPct: ltv,
        interestRatePct: rFixed,
        tenureYears: yrs,
        annualServiceChargeAed: (Number(sizeSqft) || 1200) * 16,
        annualAppreciationPct: 4,
        horizonYears: 7,
      }),
    [rentAnnual, p, ltv, rFixed, yrs, sizeSqft],
  );

  const btl = useMemo(
    () =>
      calcBuyToLetYieldAndDscr({
        propertyPriceAed: p,
        annualRentAed: Number(rentAnnual) || 0,
        sizeSqft: Number(sizeSqft) || 1200,
        serviceChargePerSqftAed: 16,
        vacancyAndMaintPct: 8,
        ltvPct: 60,
        interestRatePct: rFixed,
        tenureYears: yrs,
      }),
    [p, rentAnnual, sizeSqft, rFixed, yrs],
  );

  const shock = useMemo(
    () =>
      calcEiborRateShock({
        loanAed: amort.loanAed,
        tenureYears: yrs,
        fixedRatePct: rFixed,
        eibor3mPct: 4.24,
        bankMarginPct: 1.5,
      }),
    [amort.loanAed, yrs, rFixed],
  );

  const cardImpact = useMemo(
    () =>
      computeCreditCardDbrImpact(
        [{ bank: 'All Cards', oldLimitAed: Number(ccLimit) || 0, newLimitAed: Number(targetCcLimit) || 0 }],
        6.5,
        yrs,
      ),
    [ccLimit, targetCcLimit, yrs],
  );

  const advisorTools = useMemo(
    () =>
      calcAdvisorTools({
        propertyPriceAed: p,
        loanAmountAed: amort.loanAed,
        ageYears: Number(ageYears) || 35,
        employment: 'Salaried',
        isUaeNational: false,
        bankDsaPct: Number(dsaPct) || 0.85,
        advisorSplitPct: 40,
        thirdPartySplitPct: 0,
      }),
    [p, amort.loanAed, ageYears, dsaPct],
  );

  const offPlanAmort = useMemo(
    () =>
      calcAmortizationSummary({
        propertyPriceAed: p,
        ltvPct: 50,
        fixedRatePct: rFixed,
        fixedYears: 3,
        reversionRatePct: rRev,
        tenureYears: yrs,
        lifeInsAnnualPct: 0.16,
        propInsAnnualPct: 0.04,
      }),
    [p, rFixed, rRev, yrs],
  );

  const activeMeta = CALCULATORS.find((c) => c.id === selected)!;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="12 Institutional UAE Mortgage Tools"
        title="Mortgage Calculators Suite"
        subtitle="EMI, CBUAE LTV/DBR, Emirate Transfer Fees, Buyout Savings, BTL Yield, EIBOR Shock, Credit Card Optimizer & FX."
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Monthly EMI (Fixed)" value={fmtMoney(amort.fixedEmiAed)} hint={`Post-Fixed: ${fmtMoney(amort.postFixedEmiAed)}`} tone="emerald" icon={<Calculator className="w-4 h-4" />} />
        <StatTile label="CBUAE Recommended Loan" value={fmtMoney(cbuae.eligibleLoanAed)} hint={`LTV Cap ${cbuae.maxLtvPct}%`} tone="navy" />
        <StatTile label="Upfront Cash to Close" value={fmtMoney(upfront.netUpfrontCashAed)} hint={`Fees: ${fmtMoney(upfront.totalFeesAed)}`} tone="gold" />
        <StatTile label="DBR / Shock EMI" value={fmtPct(cbuae.stressedDbrPct)} hint={`+2% Shock: ${fmtMoney(shock.scenarios[3]?.emiAed ?? 0)}`} tone={cbuae.stressedDbrPct > 50 ? 'crimson' : 'emerald'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <SectionCard title="Select Calculator (12)">
          <div className="space-y-1.5 max-h-[34rem] overflow-y-auto">
            {CALCULATORS.map((c) => (
              <button
                key={c.id}
                type="button"
                data-testid={`calc-btn-${c.id}`}
                onClick={() => setSelected(c.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-xs cursor-pointer transition-colors ${
                  selected === c.id ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-black/5'
                }`}
              >
                <div className="font-bold">{c.title}</div>
                <div className="text-[11px] opacity-80">{c.subtitle}</div>
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard title={activeMeta.title} subtitle={activeMeta.subtitle} className="lg:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs mb-5" data-testid="calc-active-panel">
            <div>
              <label className="block font-semibold mb-1">Property Value (AED)</label>
              <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Finance / LTV %</label>
              <input type="number" max={85} value={ltvPct} onChange={(e) => setLtvPct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Fixed Rate %</label>
              <input type="number" step="0.01" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Tenure (Years)</label>
              <input type="number" max={25} value={years} onChange={(e) => setYears(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Monthly Income (AED)</label>
              <input type="number" value={income} onChange={(e) => setIncome(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Credit Card Limits (AED)</label>
              <input type="number" value={ccLimit} onChange={(e) => setCcLimit(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
          </div>

          {selected === 'emi' && (
            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span>Loan Amount:</span> <strong className="font-mono">{fmtMoney(amort.loanAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span>Fixed Monthly EMI:</span> <strong className="font-mono">{fmtMoney(amort.fixedEmiAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span>With Insurance:</span> <strong className="font-mono">{fmtMoney(amort.totalMonthlyWithInsAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span>Post-Fixed Reversion EMI:</span> <strong className="font-mono">{fmtMoney(amort.postFixedEmiAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span>Lifetime Interest:</span> <strong className="font-mono">{fmtMoney(amort.totalInterestAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span>Total Payable:</span> <strong className="font-mono">{fmtMoney(amort.totalPayableAed)}</strong></div>
              </div>
            </div>
          )}

          {selected === 'cbuae' && (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>CBUAE Max Loan by DBR</span><strong className="font-mono">{fmtMoney(cbuae.maxLoanByDbrAed)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>CBUAE Max Loan by LTV ({cbuae.maxLtvPct}%)</span><strong className="font-mono">{fmtMoney(cbuae.maxLoanByLtvAed)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Stressed Interest Rate</span><strong className="font-mono">{fmtPct(cbuae.stressRatePct)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Post-Loan Stressed DBR</span><strong className="font-mono">{fmtPct(cbuae.stressedDbrPct)}</strong></div>
            </div>
          )}

          {selected === 'upfront' && (
            <div className="space-y-3 text-xs">
              <select value={emirate} onChange={(e) => setEmirate(e.target.value as UaeEmirate)} className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border">
                <option value="Dubai (DLD)">Dubai (DLD — 4%)</option>
                <option value="Abu Dhabi (ADM)">Abu Dhabi (ADM — 2%)</option>
                <option value="Sharjah (SRERD)">Sharjah (SRERD — 4%)</option>
                <option value="Ras Al Khaimah">Ras Al Khaimah (2%)</option>
              </select>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Down Payment</span><strong className="font-mono">{fmtMoney(upfront.downPaymentAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Land Dept Transfer</span><strong className="font-mono">{fmtMoney(upfront.landDeptTransferFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Mortgage Registration</span><strong className="font-mono">{fmtMoney(upfront.mortgageRegFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Trustee + Processing + Val</span><strong className="font-mono">{fmtMoney(upfront.trusteeFeeAed + upfront.bankProcessingFeeAed + upfront.valuationInclVatAed)}</strong></div>
              </div>
            </div>
          )}

          {selected === 'buyout' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-3">
                <label>Current Follow-On Rate % <input type="number" step="0.01" value={reversionRatePct} onChange={(e) => setReversionRatePct(e.target.value)} className="w-20 h-8 px-2 rounded-lg border font-mono ml-1" /></label>
                <label>New Bank Rate % <input type="number" step="0.01" value={newRatePct} onChange={(e) => setNewRatePct(e.target.value)} className="w-20 h-8 px-2 rounded-lg border font-mono ml-1" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Monthly EMI Saving</span><strong className="font-mono text-[#0E6954]">{fmtMoney(buyout.monthlyPureSavingAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Early Settlement Fee (CBUAE Cap)</span><strong className="font-mono">{fmtMoney(buyout.earlySettlementFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Break-Even Horizon</span><strong className="font-mono">{buyout.breakEvenMonths} months</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>5-Year Net Savings</span><strong className="font-mono text-[#0E6954]">{fmtMoney(buyout.fiveYearNetSavingsAed)}</strong></div>
              </div>
            </div>
          )}

          {selected === 'prepay' && (
            <div className="space-y-3 text-xs">
              <label className="block">One-Time Lump Sum Payment in Year 3 (AED) <input type="number" value={lumpSumAed} onChange={(e) => setLumpSumAed(e.target.value)} className="w-32 h-8 px-2 rounded-lg border font-mono ml-2" /></label>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Interest Saved</span><strong className="font-mono text-[#0E6954]">{fmtMoney(prepay.interestSavedAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Tenure Shaved</span><strong className="font-mono">{prepay.monthsSaved} months ({prepay.yearsSaved} yrs)</strong></div>
              </div>
            </div>
          )}

          {selected === 'rentbuy' && (
            <div className="space-y-3 text-xs">
              <label className="block">Current Annual Rent (AED) <input type="number" value={rentAnnual} onChange={(e) => setRentAnnual(e.target.value)} className="w-32 h-8 px-2 rounded-lg border font-mono ml-2" /></label>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>7Y Rent Paid</span><strong className="font-mono">{fmtMoney(rentBuy.totalRentPaidAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>7Y Net Equity Built</span><strong className="font-mono">{fmtMoney(rentBuy.netEquityBuiltAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Break-Even</span><strong className="font-mono">{rentBuy.breakEvenLabel}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Verdict</span><strong>{rentBuy.verdict}</strong></div>
              </div>
            </div>
          )}

          {selected === 'offplan' && (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Ready Equity (20%)</span><strong className="font-mono">{fmtMoney(p * 0.2)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Off-Plan Required Equity (50%)</span><strong className="font-mono">{fmtMoney(p * 0.5)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Ready EMI ({ltv}%)</span><strong className="font-mono">{fmtMoney(amort.fixedEmiAed)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Off-Plan Handover EMI (50%)</span><strong className="font-mono">{fmtMoney(offPlanAmort.fixedEmiAed)}</strong></div>
            </div>
          )}

          {selected === 'btl' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-3">
                <label>Annual Rent (AED) <input type="number" value={rentAnnual} onChange={(e) => setRentAnnual(e.target.value)} className="w-28 h-8 px-2 rounded-lg border font-mono ml-1" /></label>
                <label>Unit Size (sqft) <input type="number" value={sizeSqft} onChange={(e) => setSizeSqft(e.target.value)} className="w-24 h-8 px-2 rounded-lg border font-mono ml-1" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Gross Yield</span><strong className="font-mono">{fmtPct(btl.grossYieldPct)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Net Operating Yield</span><strong className="font-mono">{fmtPct(btl.netYieldPct)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>DSCR Ratio</span><strong className="font-mono">{btl.dscr}x ({btl.dscrVerdict})</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Monthly Net Cashflow</span><strong className="font-mono">{fmtMoney(btl.monthlyNetCashflowAed)}</strong></div>
              </div>
            </div>
          )}

          {selected === 'shock' && (
            <div className="space-y-2 text-xs">
              {shock.scenarios.map((s) => (
                <div key={s.label} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                  <span className="font-semibold">{s.label} ({fmtPct(s.ratePct)})</span>
                  <span className="font-mono font-bold">{fmtMoney(s.emiAed)} / mo ({s.monthlyDiffVsFixedAed >= 0 ? '+' : ''}{fmtMoney(s.monthlyDiffVsFixedAed)})</span>
                </div>
              ))}
            </div>
          )}

          {selected === 'cards' && (
            <div className="space-y-3 text-xs">
              <label className="block">Target Reduced Limit (AED) <input type="number" value={targetCcLimit} onChange={(e) => setTargetCcLimit(e.target.value)} className="w-32 h-8 px-2 rounded-lg border font-mono ml-2" /></label>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Monthly DBR Freed</span><strong className="font-mono text-[#0E6954]">{fmtMoney(cardImpact.monthlyDbrFreedAed)}/mo</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Extra Mortgage Capacity</span><strong className="font-mono text-[#0E6954]">{fmtMoney(cardImpact.extraMortgageCapacityAed)}</strong></div>
              </div>
            </div>
          )}

          {selected === 'advisor' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-3">
                <label>Borrower Age <input type="number" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} className="w-20 h-8 px-2 rounded-lg border font-mono ml-1" /></label>
                <label>Bank DSA % <input type="number" step="0.05" value={dsaPct} onChange={(e) => setDsaPct(e.target.value)} className="w-20 h-8 px-2 rounded-lg border font-mono ml-1" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Max Tenure by Age ({advisorTools.maxAge})</span><strong className="font-mono">{advisorTools.maxTenureByAge} yrs</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>UAE 10Y Golden Visa</span><strong>{advisorTools.goldenVisaEligible ? 'Eligible (>= AED 2M)' : `Short by ${fmtMoney(advisorTools.goldenVisaShortfallAed)}`}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Gross Bank DSA + 5% VAT</span><strong className="font-mono">{fmtMoney(advisorTools.totalBankInvoiceAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Advisor Payout / House Net</span><strong className="font-mono">{fmtMoney(advisorTools.advisorPayoutAed)} / {fmtMoney(advisorTools.houseNetAed)}</strong></div>
              </div>
            </div>
          )}

          {selected === 'fx' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {AED_FX_RATES.map((fx) => (
                <div key={fx.code} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
                  <span className="font-semibold">{fx.name} ({fx.code})</span>
                  <strong className="font-mono">{(p * fx.perAed).toLocaleString('en-US', { maximumFractionDigits: 0 })} {fx.code}</strong>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
