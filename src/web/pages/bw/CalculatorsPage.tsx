import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Coins, Download, FileText, RefreshCw } from 'lucide-react';
import { EIBOR_SNAPSHOT } from '@shared/mortgage/banks';
import {
  AED_FX_RATES,
  calcAmortizationSummary,
  calcBuyoutAndEquityRelease,
  calcBuyToLetYieldAndDscr,
  calcEiborRateShock,
  calcMonthlyEmi,
  calcPrepaymentSavings,
  calcRentVsBuyDubai,
  calcUpfrontCashToClose,
  type UaeEmirate,
} from '@shared/mortgage/uae-calculators';
import { calculateCbuaeEligibility } from '@shared/mortgage/cbuae-math';
import { useLiveMarketRates } from '../../hooks/useLiveMarketRates';
import { fmtMoney, fmtPct } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  AnimatedNumber,
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { PageHeader, SectionCard } from '../../ui/kit';

const CALCULATORS = [
  { id: 'emi', title: '1. Standard EMI & Full Amortization', subtitle: 'Fixed -> revert EMI, insurance & full monthly/yearly schedule' },
  { id: 'rentbuy', title: '2. Buy vs Rent (10-Year Dubai Wealth)', subtitle: '10-year net equity vs cumulative Dubai rent & break-even' },
  { id: 'prepay', title: '3. Prepayment / Partial Settlement Saver', subtitle: 'Annual free prepayment & lump-sum interest + tenure shaved' },
  { id: 'buyout', title: '4. Refinance / Mortgage Buyout Breakeven', subtitle: 'Incumbent vs new bank + CBUAE 1% (max AED 10k) cap' },
  { id: 'equity', title: '5. Equity Release / Cash-Out (CBUAE LTV)', subtitle: 'Unlock tax-free UAE property equity under CBUAE LTV tiers' },
  { id: 'nonres', title: '6. Non-Resident UAE Mortgage Estimator', subtitle: 'International investor 60% LTV, FX haircut & transfer fees' },
  { id: 'upfront', title: '7. Complete DLD, Trustee & Upfront Cash', subtitle: 'Dubai DLD 4% / Abu Dhabi ADM 2% / Sharjah / RAK closing sheet' },
  { id: 'btl', title: '8. Buy-to-Let Yield, Service Charge & DSCR', subtitle: 'Gross/net yield after service charge, vacancy & monthly cashflow' },
  { id: 'shock', title: '9. Fixed-to-Revert EIBOR Rate Shock', subtitle: 'Monthly & 3-year impact across -0.75%, flat, +1% & +2% stress' },
  { id: 'offplan', title: '10. Off-Plan Payment Plan & Handover Loan', subtitle: 'Construction milestones (50% cap) vs handover ready mortgage' },
  { id: 'coborrower', title: '11. Co-Borrower Joint Affordability & Split', subtitle: 'Combined household income, DBR room & ownership/EMI split' },
  { id: 'cbuae', title: '12. CBUAE Stress-Test DBR Capacity', subtitle: 'Official UAE 50% DBR cap, 5% card rule & +2% stress buffer' },
] as const;

type CalcId = (typeof CALCULATORS)[number]['id'];

interface MonthlyAmortRow {
  month: number;
  year: number;
  ratePct: number;
  emiAed: number;
  principalAed: number;
  interestAed: number;
  balanceAed: number;
}

function buildFullMonthlySchedule(input: {
  loanAed: number;
  fixedRatePct: number;
  fixedYears: number;
  reversionRatePct: number;
  tenureYears: number;
}): MonthlyAmortRow[] {
  const loan = Math.max(0, input.loanAed);
  const totalMonths = Math.max(12, Math.min(300, Math.round(input.tenureYears * 12)));
  const fixedMonths = Math.min(totalMonths, Math.max(0, Math.round(input.fixedYears * 12)));
  if (loan <= 0) return [];

  const rows: MonthlyAmortRow[] = [];
  let bal = loan;
  let activeEmi = calcMonthlyEmi(loan, input.fixedRatePct, totalMonths);

  for (let m = 1; m <= totalMonths && bal > 0.01; m++) {
    const isFixed = m <= fixedMonths;
    const rate = isFixed ? input.fixedRatePct : input.reversionRatePct;
    if (!isFixed && m === fixedMonths + 1) {
      activeEmi = calcMonthlyEmi(bal, rate, Math.max(1, totalMonths - fixedMonths));
    }
    const interest = bal * (rate / 100 / 12);
    const principal = Math.min(bal, Math.max(0, activeEmi - interest));
    bal = Math.max(0, bal - principal);
    rows.push({
      month: m,
      year: Math.ceil(m / 12),
      ratePct: Number(rate.toFixed(2)),
      emiAed: Math.round(activeEmi),
      principalAed: Math.round(principal),
      interestAed: Math.round(interest),
      balanceAed: Math.round(bal),
    });
  }
  return rows;
}

export function CalculatorsPage() {
  const { user } = useMeta();
  const toast = useToast();
  const {
    data: liveRates,
    syncing: ratesSyncing,
    refresh: refreshLiveRates,
    eibor3m,
    eibor1m,
    eibor6m,
    baseRate: liveBaseRate,
    effectiveDate: liveEffectiveDate,
    isLive: ratesAreLive,
    sourceKind: ratesSourceKind,
    banks: liveBanks,
  } = useLiveMarketRates();
  const [selected, setSelected] = useState<CalcId>('emi');
  const [showFxPanel, setShowFxPanel] = useState(false);
  const [schedView, setSchedView] = useState<'yearly' | 'monthly'>('yearly');
  const [schedYearFilter, setSchedYearFilter] = useState('ALL');
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);
  const userEditedRevertRef = useRef(false);

  // Shared core inputs
  const [emirate, setEmirate] = useState<UaeEmirate>('Dubai (DLD)');
  const [price, setPrice] = useState('2500000');
  const [ltvPct, setLtvPct] = useState('80');
  const [ratePct, setRatePct] = useState('3.99');
  const [fixedYears, setFixedYears] = useState('3');
  const [reversionRatePct, setReversionRatePct] = useState(() =>
    (EIBOR_SNAPSHOT.latest.threeMonth + 1.5).toFixed(2),
  );
  const [years, setYears] = useState('25');

  const activeEibor3m = eibor3m ?? EIBOR_SNAPSHOT.latest.threeMonth;

  useEffect(() => {
    if (eibor3m != null && !userEditedRevertRef.current) {
      setReversionRatePct((eibor3m + 1.5).toFixed(2));
    }
  }, [eibor3m]);
  const [income, setIncome] = useState('45000');
  const [existingEmis, setExistingEmis] = useState('2500');
  const [ccLimit, setCcLimit] = useState('60000');
  const [ageYears, setAgeYears] = useState('36');

  // Specialized calculator inputs
  const [rentAnnual, setRentAnnual] = useState('185000');
  const [rentGrowthPct, setRentGrowthPct] = useState('4');
  const [appreciationPct, setAppreciationPct] = useState('4.5');
  const [sizeSqft, setSizeSqft] = useState('1450');
  const [serviceChargeSqft, setServiceChargeSqft] = useState('16');
  const [newRatePct, setNewRatePct] = useState('3.99');
  const [annualExtraAed, setAnnualExtraAed] = useState('50000');
  const [lumpSumAed, setLumpSumAed] = useState('200000');
  const [lumpSumYear, setLumpSumYear] = useState('3');
  const [existingMortgageBal, setExistingMortgageBal] = useState('1200000');
  const [equityMaxLtvPct, setEquityMaxLtvPct] = useState('75');
  const [nonResHaircutPct, setNonResHaircutPct] = useState('15');
  const [offPlanConstructionPct, setOffPlanConstructionPct] = useState('50');
  const [offPlanBookingPct, setOffPlanBookingPct] = useState('10');
  const [coIncomeAed, setCoIncomeAed] = useState('28000');
  const [coEmisAed, setCoEmisAed] = useState('1500');
  const [coCardsAed, setCoCardsAed] = useState('30000');
  const [coSharePct, setCoSharePct] = useState('40');

  const p = Number(price) || 0;
  const ltv = Math.min(85, Math.max(10, Number(ltvPct) || 80));
  const rFixed = Number(ratePct) || 4.24;
  const fYrs = Math.max(1, Number(fixedYears) || 3);
  const rRev = Number(reversionRatePct) || 5.85;
  const yrs = Math.max(1, Math.min(25, Number(years) || 25));

  const amort = useMemo(
    () =>
      calcAmortizationSummary({
        propertyPriceAed: p,
        ltvPct: ltv,
        fixedRatePct: rFixed,
        fixedYears: fYrs,
        reversionRatePct: rRev,
        tenureYears: yrs,
        lifeInsAnnualPct: 0.16,
        propInsAnnualPct: 0.04,
      }),
    [p, ltv, rFixed, fYrs, rRev, yrs],
  );

  const monthlySchedule = useMemo(
    () =>
      buildFullMonthlySchedule({
        loanAed: amort.loanAed,
        fixedRatePct: rFixed,
        fixedYears: fYrs,
        reversionRatePct: rRev,
        tenureYears: yrs,
      }),
    [amort.loanAed, rFixed, fYrs, rRev, yrs],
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
        existingEmisAed: Number(existingEmis) || 0,
        creditCardLimitsAed: Number(ccLimit) || 0,
        residency: 'expat_resident',
        borrowerProfile: 'salaried',
        ageYears: Number(ageYears) || 35,
        isFirstHome: true,
        isOffPlan: false,
        interestRatePct: rFixed,
      }),
    [p, income, existingEmis, ccLimit, ageYears, rFixed],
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

  const equityCalc = useMemo(() => {
    const capPct = Math.min(85, Math.max(50, Number(equityMaxLtvPct) || 75));
    const maxTotalLoan = Math.round((p * capPct) / 100);
    const existingBal = Math.max(0, Number(existingMortgageBal) || 0);
    const maxCashOut = Math.max(0, maxTotalLoan - existingBal);
    const newEmi = calcMonthlyEmi(maxTotalLoan, rFixed, yrs * 12);
    const dldReg = Math.round(maxTotalLoan * 0.0025 + 290);
    const netCashToHand = Math.max(0, maxCashOut - dldReg - 3150 - Math.round(maxTotalLoan * 0.00525));
    return { capPct, maxTotalLoan, existingBal, maxCashOut, newEmi, dldReg, netCashToHand };
  }, [p, equityMaxLtvPct, existingMortgageBal, rFixed, yrs]);

  const nonRes = useMemo(() => {
    const haircut = Math.min(50, Math.max(0, Number(nonResHaircutPct) || 15));
    const netAssessedIncome = Math.round((Number(income) || 0) * (1 - haircut / 100));
    const elig = calculateCbuaeEligibility({
      propertyPriceAed: p,
      monthlyIncomeAed: netAssessedIncome,
      existingEmisAed: Number(existingEmis) || 0,
      creditCardLimitsAed: Number(ccLimit) || 0,
      residency: 'non_resident',
      borrowerProfile: 'non_resident_salaried',
      ageYears: Number(ageYears) || 38,
      isFirstHome: true,
      isOffPlan: false,
      interestRatePct: Math.max(rFixed, 4.99),
    });
    const nrUpfront = calcUpfrontCashToClose({
      emirate,
      propertyPriceAed: p,
      ltvPct: 60,
      processingFeePct: 1,
      valuationFeeAed: 3150,
      agencyFeePct: 2,
      feeFinancePct: 0,
    });
    return { haircut, netAssessedIncome, elig, nrUpfront };
  }, [p, income, existingEmis, ccLimit, ageYears, rFixed, nonResHaircutPct, emirate]);

  const prepay = useMemo(
    () =>
      calcPrepaymentSavings({
        loanAed: amort.loanAed,
        annualRatePct: rFixed,
        tenureYears: yrs,
        annualExtraPaymentAed: Number(annualExtraAed) || 0,
        oneTimeLumpSumAed: Number(lumpSumAed) || 0,
        lumpSumYear: Number(lumpSumYear) || 3,
      }),
    [amort.loanAed, rFixed, yrs, annualExtraAed, lumpSumAed, lumpSumYear],
  );

  const rentBuy = useMemo(
    () =>
      calcRentVsBuyDubai({
        annualRentAed: Number(rentAnnual) || 0,
        annualRentGrowthPct: Number(rentGrowthPct) || 4,
        propertyPriceAed: p,
        ltvPct: ltv,
        interestRatePct: rFixed,
        tenureYears: yrs,
        annualServiceChargeAed: (Number(sizeSqft) || 1450) * (Number(serviceChargeSqft) || 16),
        annualAppreciationPct: Number(appreciationPct) || 4.5,
        horizonYears: 10,
      }),
    [rentAnnual, rentGrowthPct, p, ltv, rFixed, yrs, sizeSqft, serviceChargeSqft, appreciationPct],
  );

  const btl = useMemo(
    () =>
      calcBuyToLetYieldAndDscr({
        propertyPriceAed: p,
        annualRentAed: Number(rentAnnual) || 0,
        sizeSqft: Number(sizeSqft) || 1450,
        serviceChargePerSqftAed: Number(serviceChargeSqft) || 16,
        vacancyAndMaintPct: 8,
        ltvPct: 60,
        interestRatePct: rFixed,
        tenureYears: yrs,
      }),
    [p, rentAnnual, sizeSqft, serviceChargeSqft, rFixed, yrs],
  );

  const shock = useMemo(
    () =>
      calcEiborRateShock({
        loanAed: amort.loanAed,
        tenureYears: yrs,
        fixedRatePct: rFixed,
        eibor3mPct: activeEibor3m,
        bankMarginPct: 1.5,
      }),
    [amort.loanAed, yrs, rFixed, activeEibor3m],
  );

  const offPlan = useMemo(() => {
    const bookPct = Math.min(40, Math.max(5, Number(offPlanBookingPct) || 10));
    const constPct = Math.min(80, Math.max(20, Number(offPlanConstructionPct) || 50));
    const bookingAed = Math.round((p * bookPct) / 100);
    const oqoodDldAed = Math.round(p * 0.04 + 580);
    const constructionCashAed = Math.round((p * Math.max(0, constPct - bookPct)) / 100);
    const handoverBalanceAed = Math.max(0, p - bookingAed - constructionCashAed);
    const offPlanBankCapAed = Math.round(p * 0.5);
    const handoverMortgageAed = Math.min(handoverBalanceAed, Math.round(p * 0.8));
    const handoverEmiAed = calcMonthlyEmi(handoverMortgageAed, rFixed, yrs * 12);
    return {
      bookPct,
      constPct,
      bookingAed,
      oqoodDldAed,
      constructionCashAed,
      handoverBalanceAed,
      offPlanBankCapAed,
      handoverMortgageAed,
      handoverEmiAed,
    };
  }, [p, offPlanBookingPct, offPlanConstructionPct, rFixed, yrs]);

  const joint = useMemo(() => {
    const totalIncome = (Number(income) || 0) + (Number(coIncomeAed) || 0);
    const totalEmis = (Number(existingEmis) || 0) + (Number(coEmisAed) || 0);
    const totalCards = (Number(ccLimit) || 0) + (Number(coCardsAed) || 0);
    const jointElig = calculateCbuaeEligibility({
      propertyPriceAed: p,
      monthlyIncomeAed: totalIncome,
      existingEmisAed: totalEmis,
      creditCardLimitsAed: totalCards,
      residency: 'expat_resident',
      borrowerProfile: 'salaried',
      ageYears: Number(ageYears) || 35,
      isFirstHome: true,
      isOffPlan: false,
      interestRatePct: rFixed,
    });
    const coPct = Math.min(90, Math.max(10, Number(coSharePct) || 40));
    const mainPct = 100 - coPct;
    const jointEmi = calcMonthlyEmi(jointElig.eligibleLoanAed, rFixed, yrs * 12);
    return {
      totalIncome,
      totalEmis,
      totalCards,
      jointElig,
      mainPct,
      coPct,
      jointEmi,
      mainEmiShare: Math.round((jointEmi * mainPct) / 100),
      coEmiShare: Math.round((jointEmi * coPct) / 100),
      extraPowerVsSolo: Math.max(0, jointElig.eligibleLoanAed - cbuae.eligibleLoanAed),
    };
  }, [p, income, existingEmis, ccLimit, coIncomeAed, coEmisAed, coCardsAed, coSharePct, ageYears, rFixed, yrs, cbuae.eligibleLoanAed]);

  const activeMeta = CALCULATORS.find((c) => c.id === selected)!;

  function downloadAmortizationCsv() {
    const isYr = schedView === 'yearly';
    const headers = isYr
      ? ['Year', 'Rate %', 'Monthly EMI (AED)', 'Principal Paid (AED)', 'Interest Paid (AED)', 'Ending Balance (AED)']
      : ['Month', 'Year', 'Rate %', 'EMI (AED)', 'Principal (AED)', 'Interest (AED)', 'Ending Balance (AED)'];
    const rows = isYr
      ? amort.yearlySchedule.map((y) => [y.year, y.ratePct, y.emiAed, y.principalPaidAed, y.interestPaidAed, y.endingBalanceAed])
      : monthlySchedule.map((m) => [m.month, m.year, m.ratePct, m.emiAed, m.principalAed, m.interestAed, m.balanceAed]);
    const csv = ['\ufeff' + headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Betterway-Amortization-${schedView}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 8000);
    toast.success(`Downloaded ${schedView} amortization CSV`);
  }

  function openBrandedCalcStudio() {
    const ref = `BW-REF-${new Date().getFullYear()}-CALC`;
    setStudioDoc({
      title: `Dubai Mortgage Analysis — ${activeMeta.title}`,
      docCategory: 'INSTITUTIONAL MORTGAGE CALCULATORS',
      referenceCode: ref,
      advisorName: user?.name || 'Betterway Advisory Desk',
      advisorEmail: user?.email || 'info@betterwaymortgages.ae',
      executiveSummary: `${activeMeta.subtitle}. Based on property value ${fmtMoney(p)}, ${ltv}% LTV (${fmtMoney(amort.loanAed)} loan), ${rFixed}% fixed (${fYrs}Y) reverting to ${rRev}% over ${yrs} years.`,
      metrics: [
        { label: 'Loan Amount', value: fmtMoney(amort.loanAed), hint: `${ltv}% LTV` },
        { label: 'Fixed EMI', value: fmtMoney(amort.fixedEmiAed), hint: `Revert: ${fmtMoney(amort.postFixedEmiAed)}` },
        { label: 'Upfront Cash', value: fmtMoney(upfront.netUpfrontCashAed), hint: `Fees: ${fmtMoney(upfront.totalFeesAed)}` },
        { label: 'CBUAE Max Loan', value: fmtMoney(cbuae.eligibleLoanAed), hint: `Stressed DBR: ${fmtPct(cbuae.stressedDbrPct)}` },
      ],
      sections: [
        {
          id: 'inputs',
          title: 'Active Scenario Inputs',
          type: 'kv',
          kv: [
            { label: 'Emirate & Property Value', value: `${emirate} · ${fmtMoney(p)}` },
            { label: 'Loan Amount & LTV', value: `${fmtMoney(amort.loanAed)} (${ltv}%)` },
            { label: 'Fixed / Revert Rate', value: `${rFixed}% (${fYrs}Y) -> ${rRev}%` },
            { label: 'Tenure & Monthly Income', value: `${yrs} Years · ${fmtMoney(Number(income) || 0)}/mo` },
            { label: '10Y Buy vs Rent Advantage', value: `${fmtMoney(rentBuy.buyNetAdvantageAed)} (${rentBuy.breakEvenLabel})` },
            { label: 'Prepayment Interest Saved', value: `${fmtMoney(prepay.interestSavedAed)} (${prepay.monthsSaved} mos saved)` },
            { label: 'Buyout 5Y Net Savings', value: `${fmtMoney(buyout.fiveYearNetSavingsAed)} (BE ${buyout.breakEvenMonths} mos)` },
            { label: 'BTL Net Yield & DSCR', value: `${fmtPct(btl.netYieldPct)} · ${btl.dscr}x` },
          ],
        },
        {
          id: 'amort-schedule',
          title: 'Year-by-Year Amortization Schedule',
          type: 'table',
          headers: ['Year', 'Rate %', 'Monthly EMI', 'Principal Paid', 'Interest Paid', 'Closing Balance'],
          rows: amort.yearlySchedule.map((y) => [
            `Year ${y.year}`,
            fmtPct(y.ratePct),
            fmtMoney(y.emiAed),
            fmtMoney(y.principalPaidAed),
            fmtMoney(y.interestPaidAed),
            fmtMoney(y.endingBalanceAed),
          ]),
        },
      ],
      csvExport: {
        filename: `Betterway-Calculator-${selected}.csv`,
        headers: ['Year', 'Rate %', 'EMI AED', 'Principal AED', 'Interest AED', 'Closing Balance AED'],
        rows: amort.yearlySchedule.map((y) => [y.year, y.ratePct, y.emiAed, y.principalPaidAed, y.interestPaidAed, y.endingBalanceAed]),
      },
    });
  }

  const displayedMonthlyRows = useMemo(() => {
    if (schedYearFilter === 'ALL') return monthlySchedule.slice(0, 60);
    const yrNum = Number(schedYearFilter);
    return monthlySchedule.filter((r) => r.year === yrNum);
  }, [monthlySchedule, schedYearFilter]);

  const principalSharePct =
    amort.totalPayableAed > 0 ? Math.round((amort.loanAed / amort.totalPayableAed) * 100) : 50;

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="12 Institutional Dubai Mortgage Calculators"
        title="Mortgage Calculators Suite"
        subtitle="EMI & Full Amortization, 10Y Buy vs Rent, Prepayment, Buyout, Equity Release, Non-Resident, DLD Upfront, BTL Yield, EIBOR Shock, Off-Plan, Co-Borrower & CBUAE Stress DBR."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CorporateActionButton
              variant={showFxPanel ? 'gold' : 'secondary'}
              size="sm"
              data-testid="calc-btn-fx"
              icon={<Coins className="w-3.5 h-3.5" />}
              onClick={() => setShowFxPanel((v) => !v)}
            >
              AED FX Rates
            </CorporateActionButton>
            <CorporateActionButton
              variant="obsidian"
              size="sm"
              icon={<FileText className="w-3.5 h-3.5" />}
              onClick={openBrandedCalcStudio}
            >
              Branded Export Studio
            </CorporateActionButton>
          </div>
        }
      />

      {/* Live CBUAE EIBOR Fixing & Sync Strip */}
      <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[#070E1A] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill
            label={ratesSourceKind === 'ADMIN_OVERRIDE' ? 'ADMIN OVERRIDE' : ratesAreLive ? 'LIVE CBUAE' : 'SYNCED'}
            tone={ratesSourceKind === 'ADMIN_OVERRIDE' ? 'gold' : 'ongoing'}
          />
          <span className="font-mono">
            3M EIBOR: <strong className="text-[#ECD9A2]">{eibor3m != null ? `${eibor3m.toFixed(4)}%` : '—'}</strong>
          </span>
          <span className="font-mono text-slate-300">
            1M: {eibor1m != null ? `${eibor1m.toFixed(4)}%` : '—'} · 6M: {eibor6m != null ? `${eibor6m.toFixed(4)}%` : '—'}
          </span>
          <span className="font-mono text-slate-300">
            CBUAE Base: {liveBaseRate != null ? `${liveBaseRate.toFixed(2)}%` : '—'}
          </span>
          {liveEffectiveDate && (
            <span className="font-mono text-[11px] text-slate-300">Fixing {liveEffectiveDate}</span>
          )}
          {liveBanks.length > 0 && (
            <span className="text-[11px] text-emerald-300 font-semibold">
              Best 3Y Fixed: {Number(liveRates?.bestFixedPct ?? 3.89).toFixed(2)}% ({liveBanks.length} banks)
            </span>
          )}
        </div>
        <CorporateActionButton
          variant="gold"
          size="sm"
          loading={ratesSyncing}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
          onClick={async () => {
            const res = await refreshLiveRates(true);
            if (res?.eibor?.threeMonth) {
              toast.success(`Live CBUAE EIBOR synced (${res.eibor.effectiveDate || res.eibor.asOfDate} · 3M ${Number(res.eibor.threeMonth).toFixed(4)}%)`);
            }
          }}
        >
          Sync Live CBUAE Rates
        </CorporateActionButton>
      </div>

      {showFxPanel && (
        <SectionCard title="Live AED Multi-Currency Equivalents (Property Price & Loan)">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            {AED_FX_RATES.map((fx) => {
              const liveRate = liveRates?.fxPerAed?.[fx.code as keyof NonNullable<typeof liveRates.fxPerAed>] ?? fx.perAed;
              return (
                <div key={fx.code} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                  <div className="font-semibold text-[11px]">{fx.name} ({fx.code})</div>
                  <div className="font-mono font-bold text-sm text-[#0E6954] mt-0.5">
                    {(p * liveRate).toLocaleString('en-US', { maximumFractionDigits: 0 })} {fx.code}
                  </div>
                  <div className="text-[10px] opacity-70 font-mono">
                    Loan: {(amort.loanAed * liveRate).toLocaleString('en-US', { maximumFractionDigits: 0 })} {fx.code}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* Live KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <MetricTile
          label="Monthly EMI (Fixed)"
          value={<AnimatedNumber value={amort.fixedEmiAed} prefix="AED " />}
          hint={`Post-Fixed: ${fmtMoney(amort.postFixedEmiAed)} · w/ Ins ${fmtMoney(amort.totalMonthlyWithInsAed)}`}
          tone="emerald"
        />
        <MetricTile
          label="CBUAE Max Borrowing"
          value={<AnimatedNumber value={cbuae.eligibleLoanAed} prefix="AED " />}
          hint={`LTV Cap ${cbuae.maxLtvPct}% · Stressed DBR ${fmtPct(cbuae.stressedDbrPct)}`}
          tone="navy"
        />
        <MetricTile
          label="Upfront Cash to Close"
          value={<AnimatedNumber value={upfront.netUpfrontCashAed} prefix="AED " />}
          hint={`Closing Fees: ${fmtMoney(upfront.totalFeesAed)}`}
          tone="gold"
        />
        <MetricTile
          label="+2% EIBOR Stress EMI"
          value={<AnimatedNumber value={shock.scenarios[3]?.emiAed ?? 0} prefix="AED " />}
          hint={`Lifetime Interest: ${fmtMoney(amort.totalInterestAed)}`}
          tone={cbuae.stressedDbrPct > 50 ? 'red' : 'default'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 12-Calculator Selector */}
        <SectionCard title="Select Calculator (12)" className="lg:col-span-4">
          <div className="space-y-1.5 max-h-[38rem] overflow-y-auto pr-1">
            {CALCULATORS.map((c) => {
              const active = selected === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`calc-btn-${c.id}`}
                  onClick={() => setSelected(c.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs cursor-pointer transition-all border ${
                    active
                      ? 'bg-[#070E1A] text-white border-[#D7B158] shadow-xs'
                      : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent hover:border-[#0E6954]/40'
                  }`}
                >
                  <div className="font-bold">{c.title}</div>
                  <div className={`text-[11px] mt-0.5 ${active ? 'text-[#ECD9A2]' : 'opacity-75'}`}>{c.subtitle}</div>
                </button>
              );
            })}
          </div>
        </SectionCard>

        {/* Right Active Calculator Workspace */}
        <SectionCard title={activeMeta.title} subtitle={activeMeta.subtitle} className="lg:col-span-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs mb-5" data-testid="calc-active-panel">
            <div>
              <label className="block font-semibold mb-1">Property Value (AED)</label>
              <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Finance / LTV %</label>
              <input type="number" max={85} value={ltvPct} onChange={(e) => setLtvPct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Fixed Rate % / Yrs</label>
              <div className="flex gap-1.5">
                <input type="number" step="0.01" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="w-2/3 h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" />
                <input type="number" min={1} max={10} value={fixedYears} onChange={(e) => setFixedYears(e.target.value)} className="w-1/3 h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" title="Fixed Years" />
              </div>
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
              <label className="block font-semibold mb-1">Card Limits / Existing EMIs</label>
              <div className="flex gap-1.5">
                <input type="number" value={ccLimit} onChange={(e) => setCcLimit(e.target.value)} className="w-1/2 h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" title="Credit Card Limits" />
                <input type="number" value={existingEmis} onChange={(e) => setExistingEmis(e.target.value)} className="w-1/2 h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" title="Existing Monthly EMIs" />
              </div>
            </div>
          </div>

          {/* 1. Standard EMI */}
          {selected === 'emi' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span className="opacity-75 block">Loan Amount</span><strong className="font-mono text-sm">{fmtMoney(amort.loanAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4]"><span className="text-[#0A4A3E] block">Fixed Monthly EMI</span><strong className="font-mono text-sm text-[#0E6954]">{fmtMoney(amort.fixedEmiAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span className="opacity-75 block">Total w/ Life & Prop Ins.</span><strong className="font-mono text-sm">{fmtMoney(amort.totalMonthlyWithInsAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"><span className="opacity-75 block">Revert EMI (@ {rRev}%)</span><strong className="font-mono text-sm">{fmtMoney(amort.postFixedEmiAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#FAF5E8]"><span className="text-[#8A6518] block">Lifetime Interest</span><strong className="font-mono text-sm text-[#8A6518]">{fmtMoney(amort.totalInterestAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white"><span className="text-[#ECD9A2] block">Total Payable</span><strong className="font-mono text-sm">{fmtMoney(amort.totalPayableAed)}</strong></div>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span>Principal ({principalSharePct}%)</span>
                  <span>Interest ({100 - principalSharePct}%)</span>
                </div>
                <div className="h-3 rounded-full overflow-hidden flex bg-black/10">
                  <div className="bg-[#0E6954]" style={{ width: `${principalSharePct}%` }} />
                  <div className="bg-[#D7B158]" style={{ width: `${100 - principalSharePct}%` }} />
                </div>
              </div>
            </div>
          )}

          {/* 2. Buy vs Rent (10-Year Dubai Wealth Comparison) */}
          {selected === 'rentbuy' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block"><span className="font-semibold block mb-1">Annual Dubai Rent (AED)</span><input type="number" value={rentAnnual} onChange={(e) => setRentAnnual(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Annual Rent Growth %</span><input type="number" step="0.5" value={rentGrowthPct} onChange={(e) => setRentGrowthPct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Annual Property Appreciation %</span><input type="number" step="0.5" value={appreciationPct} onChange={(e) => setAppreciationPct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>10-Year Cumulative Rent Paid</span><strong className="font-mono">{fmtMoney(rentBuy.totalRentPaidAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>10-Year Projected Property Value</span><strong className="font-mono">{fmtMoney(rentBuy.futurePropertyValAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>10-Year Net Equity Built</span><strong className="font-mono text-[#0E6954]">{fmtMoney(rentBuy.netEquityBuiltAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#FAF5E8] flex justify-between"><span>10-Year Net Wealth Advantage</span><strong className="font-mono">{fmtMoney(rentBuy.buyNetAdvantageAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Break-Even Horizon</span><strong className="font-mono">{rentBuy.breakEvenLabel}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white flex justify-between"><span>Verdict</span><strong className="text-[#D7B158]">{rentBuy.verdict}</strong></div>
              </div>
            </div>
          )}

          {/* 3. Prepayment / Partial Settlement */}
          {selected === 'prepay' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block"><span className="font-semibold block mb-1">Annual Free Prepayment (AED)</span><input type="number" value={annualExtraAed} onChange={(e) => setAnnualExtraAed(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">One-Time Lump Sum (AED)</span><input type="number" value={lumpSumAed} onChange={(e) => setLumpSumAed(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Lump Sum Year</span><input type="number" min={1} max={25} value={lumpSumYear} onChange={(e) => setLumpSumYear(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Total Interest Saved</span><strong className="font-mono text-[#0E6954]">{fmtMoney(prepay.interestSavedAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white flex justify-between"><span>Tenure Shaved</span><strong className="font-mono text-[#D7B158]">{prepay.monthsSaved} mos ({prepay.yearsSaved} yrs)</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Original Lifetime Interest</span><strong className="font-mono">{fmtMoney(prepay.baseTotalInterestAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>New Payoff Horizon</span><strong className="font-mono">{prepay.newPayoffYears} years</strong></div>
              </div>
            </div>
          )}

          {/* 4. Refinance / Buyout */}
          {selected === 'buyout' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block"><span className="font-semibold block mb-1">Current Bank Rate %</span><input type="number" step="0.01" value={reversionRatePct} onChange={(e) => { userEditedRevertRef.current = true; setReversionRatePct(e.target.value); }} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">New Refinance Bank Rate %</span><input type="number" step="0.01" value={newRatePct} onChange={(e) => setNewRatePct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Monthly EMI Saving</span><strong className="font-mono text-[#0E6954]">{fmtMoney(buyout.monthlyPureSavingAed)}/mo</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Early Settlement Fee (CBUAE Cap)</span><strong className="font-mono">{fmtMoney(buyout.earlySettlementFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Total Switching Costs</span><strong className="font-mono">{fmtMoney(buyout.totalSwitchingCostAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#FAF5E8] flex justify-between"><span>Break-Even Horizon</span><strong className="font-mono">{buyout.breakEvenMonths} months</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white col-span-2 flex justify-between"><span>5-Year Net Refinance Savings</span><strong className="font-mono text-[#D7B158]">{fmtMoney(buyout.fiveYearNetSavingsAed)}</strong></div>
              </div>
            </div>
          )}

          {/* 5. Equity Release / Cash-Out */}
          {selected === 'equity' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block"><span className="font-semibold block mb-1">Existing Mortgage Balance (AED)</span><input type="number" value={existingMortgageBal} onChange={(e) => setExistingMortgageBal(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">CBUAE Equity Release LTV Cap %</span><input type="number" max={85} value={equityMaxLtvPct} onChange={(e) => setEquityMaxLtvPct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Max Total Facility ({equityCalc.capPct}% LTV)</span><strong className="font-mono">{fmtMoney(equityCalc.maxTotalLoan)}</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Gross Tax-Free Equity Cash-Out</span><strong className="font-mono text-[#0E6954]">{fmtMoney(equityCalc.maxCashOut)}</strong></div>
                <div className="p-3 rounded-xl bg-[#FAF5E8] flex justify-between"><span>Net Cash After DLD/Val/Proc Fees</span><strong className="font-mono">{fmtMoney(equityCalc.netCashToHand)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white flex justify-between"><span>New Monthly EMI (@ {rFixed}%)</span><strong className="font-mono text-[#D7B158]">{fmtMoney(equityCalc.newEmi)}</strong></div>
              </div>
            </div>
          )}

          {/* 6. Non-Resident UAE Mortgage Estimator */}
          {selected === 'nonres' && (
            <div className="space-y-3 text-xs">
              <label className="block max-w-xs"><span className="font-semibold block mb-1">Overseas Income Tax / FX Haircut %</span><input type="number" value={nonResHaircutPct} onChange={(e) => setNonResHaircutPct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Net Assessed Overseas Income</span><strong className="font-mono">{fmtMoney(nonRes.netAssessedIncome)}/mo</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Max Non-Resident Loan (60% Cap)</span><strong className="font-mono text-[#0E6954]">{fmtMoney(nonRes.elig.eligibleLoanAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>40% Down Payment + DLD/Fees</span><strong className="font-mono">{fmtMoney(nonRes.nrUpfront.netUpfrontCashAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white flex justify-between"><span>Indicative NR Monthly EMI</span><strong className="font-mono text-[#D7B158]">{fmtMoney(calcMonthlyEmi(nonRes.elig.eligibleLoanAed, Math.max(rFixed, 4.99), yrs * 12))}</strong></div>
              </div>
            </div>
          )}

          {/* 7. Complete DLD, Trustee & Upfront Cash */}
          {selected === 'upfront' && (
            <div className="space-y-3 text-xs">
              <select value={emirate} onChange={(e) => setEmirate(e.target.value as UaeEmirate)} className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border font-semibold">
                <option value="Dubai (DLD)">Dubai (DLD — 4% + AED 580)</option>
                <option value="Abu Dhabi (ADM)">Abu Dhabi (ADM — 2%)</option>
                <option value="Sharjah (SRERD)">Sharjah (SRERD — 4%)</option>
                <option value="Ras Al Khaimah">Ras Al Khaimah (2%)</option>
              </select>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Down Payment ({100 - ltv}%)</span><strong className="font-mono">{fmtMoney(upfront.downPaymentAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Land Dept Transfer Fee</span><strong className="font-mono">{fmtMoney(upfront.landDeptTransferFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>DLD Registration Trustee</span><strong className="font-mono">{fmtMoney(upfront.trusteeFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Mortgage Registration</span><strong className="font-mono">{fmtMoney(upfront.mortgageRegFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Valuation + Bank Processing (w/ VAT)</span><strong className="font-mono">{fmtMoney(upfront.valuationInclVatAed + upfront.bankProcessingFeeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Real Estate Agency (2% + VAT)</span><strong className="font-mono">{fmtMoney(upfront.agencyFeeInclVatAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white col-span-2 flex justify-between"><span>Total Upfront Cash Required to Close</span><strong className="font-mono text-[#D7B158]">{fmtMoney(upfront.netUpfrontCashAed)}</strong></div>
              </div>
            </div>
          )}

          {/* 8. Buy-to-Let Rental Yield & DSCR */}
          {selected === 'btl' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block"><span className="font-semibold block mb-1">Annual Rent (AED)</span><input type="number" value={rentAnnual} onChange={(e) => setRentAnnual(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Unit Size (sqft)</span><input type="number" value={sizeSqft} onChange={(e) => setSizeSqft(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Service Charge / sqft (AED)</span><input type="number" value={serviceChargeSqft} onChange={(e) => setServiceChargeSqft(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Gross Rental Yield</span><strong className="font-mono">{fmtPct(btl.grossYieldPct)}</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Net Operating Yield</span><strong className="font-mono text-[#0E6954]">{fmtPct(btl.netYieldPct)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Annual Service Charge</span><strong className="font-mono">{fmtMoney(btl.annualServiceChargeAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>DSCR Coverage Ratio</span><strong className="font-mono">{btl.dscr}x ({btl.dscrVerdict})</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white col-span-2 flex justify-between"><span>Monthly Net Cashflow (60% LTV)</span><strong className="font-mono text-[#D7B158]">{fmtMoney(btl.monthlyNetCashflowAed)} / mo (CoC {fmtPct(btl.cashOnCashRoiPct)})</strong></div>
              </div>
            </div>
          )}

          {/* 9. Fixed-to-Revert EIBOR Rate Shock */}
          {selected === 'shock' && (
            <div className="space-y-2.5 text-xs">
              {shock.scenarios.map((s) => (
                <div key={s.label} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <span className="font-bold">{s.label}</span>
                    <span className="ml-2 font-mono text-[11px] opacity-75">Rate: {fmtPct(s.ratePct)}</span>
                  </div>
                  <div className="font-mono font-bold">
                    {fmtMoney(s.emiAed)} / mo{' '}
                    <span className={s.monthlyDiffVsFixedAed > 0 ? 'text-rose-600' : 'text-[#0E6954]'}>
                      ({s.monthlyDiffVsFixedAed >= 0 ? '+' : ''}{fmtMoney(s.monthlyDiffVsFixedAed)}/mo)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 10. Off-Plan Construction Payment Plan & Handover Mortgage */}
          {selected === 'offplan' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block"><span className="font-semibold block mb-1">Booking / Down Payment %</span><input type="number" value={offPlanBookingPct} onChange={(e) => setOffPlanBookingPct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Total Paid During Construction %</span><input type="number" value={offPlanConstructionPct} onChange={(e) => setOffPlanConstructionPct(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Booking Deposit + 4% Oqood</span><strong className="font-mono">{fmtMoney(offPlan.bookingAed + offPlan.oqoodDldAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Construction Milestones Cash</span><strong className="font-mono">{fmtMoney(offPlan.constructionCashAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#FAF5E8] flex justify-between"><span>Off-Plan CBUAE 50% Mortgage Cap</span><strong className="font-mono">{fmtMoney(offPlan.offPlanBankCapAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Handover Balance Mortgage</span><strong className="font-mono text-[#0E6954]">{fmtMoney(offPlan.handoverMortgageAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white col-span-2 flex justify-between"><span>Projected Handover Monthly EMI</span><strong className="font-mono text-[#D7B158]">{fmtMoney(offPlan.handoverEmiAed)} / mo</strong></div>
              </div>
            </div>
          )}

          {/* 11. Co-Borrower Joint Affordability & Share Split */}
          {selected === 'coborrower' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="block"><span className="font-semibold block mb-1">Co-Borrower Income</span><input type="number" value={coIncomeAed} onChange={(e) => setCoIncomeAed(e.target.value)} className="w-full h-8 px-2 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Co-Borrower EMIs</span><input type="number" value={coEmisAed} onChange={(e) => setCoEmisAed(e.target.value)} className="w-full h-8 px-2 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Co-Borrower Cards</span><input type="number" value={coCardsAed} onChange={(e) => setCoCardsAed(e.target.value)} className="w-full h-8 px-2 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
                <label className="block"><span className="font-semibold block mb-1">Co-Borrower Share %</span><input type="number" min={10} max={90} value={coSharePct} onChange={(e) => setCoSharePct(e.target.value)} className="w-full h-8 px-2 rounded-lg border font-mono bg-[var(--bwos-surface-2,#F6F4EF)]" /></label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Combined Household Income</span><strong className="font-mono">{fmtMoney(joint.totalIncome)}/mo</strong></div>
                <div className="p-3 rounded-xl bg-[#EDF7F4] flex justify-between"><span>Joint Max Eligible Loan</span><strong className="font-mono text-[#0E6954]">{fmtMoney(joint.jointElig.eligibleLoanAed)}</strong></div>
                <div className="p-3 rounded-xl bg-[#FAF5E8] flex justify-between"><span>Extra Borrowing vs Solo</span><strong className="font-mono">+{fmtMoney(joint.extraPowerVsSolo)}</strong></div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Joint Stressed DBR</span><strong className="font-mono">{fmtPct(joint.jointElig.stressedDbrPct)}</strong></div>
                <div className="p-3 rounded-xl bg-[#070E1A] text-white col-span-2 flex flex-wrap justify-between gap-2">
                  <span>EMI Share Split ({joint.mainPct}% / {joint.coPct}%)</span>
                  <strong className="font-mono text-[#D7B158]">Main: {fmtMoney(joint.mainEmiShare)}/mo · Co-Borrower: {fmtMoney(joint.coEmiShare)}/mo</strong>
                </div>
              </div>
            </div>
          )}

          {/* 12. CBUAE Stress-Test DBR Capacity */}
          {selected === 'cbuae' && (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>CBUAE Max Loan by DBR</span><strong className="font-mono">{fmtMoney(cbuae.maxLoanByDbrAed)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>CBUAE Max Loan by LTV ({cbuae.maxLtvPct}%)</span><strong className="font-mono">{fmtMoney(cbuae.maxLoanByLtvAed)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Stressed Interest Rate (+2%)</span><strong className="font-mono">{fmtPct(cbuae.stressRatePct)}</strong></div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Post-Loan Stressed DBR</span><strong className="font-mono">{fmtPct(cbuae.stressedDbrPct)}</strong></div>
              <div className="p-3 rounded-xl bg-[#EDF7F4] col-span-2 flex justify-between">
                <span>Recommended Maximum CBUAE Loan</span>
                <strong className="font-mono text-[#0E6954]">{fmtMoney(cbuae.eligibleLoanAed)}</strong>
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Full Year-by-Year AND Month-by-Month Amortization Schedule */}
      <SectionCard
        title="Complete Amortization Schedule (Year-by-Year & Month-by-Month)"
        subtitle={`Principal ${fmtMoney(amort.loanAed)} (${principalSharePct}%) vs Lifetime Interest ${fmtMoney(amort.totalInterestAed)} (${100 - principalSharePct}%)`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AnimatedTabRail
              layoutIdPrefix="calc-amort-toggle"
              value={schedView}
              onChange={setSchedView}
              tabs={[
                { id: 'yearly', label: 'Year-by-Year', count: amort.yearlySchedule.length },
                { id: 'monthly', label: 'Month-by-Month', count: monthlySchedule.length },
              ]}
            />
            {schedView === 'monthly' && (
              <select
                value={schedYearFilter}
                onChange={(e) => setSchedYearFilter(e.target.value)}
                className="h-8 px-2 rounded-lg text-xs border bg-[var(--bwos-surface-2,#F6F4EF)]"
              >
                <option value="ALL">First 5 Years (M1–M60)</option>
                {amort.yearlySchedule.map((y) => (
                  <option key={y.year} value={String(y.year)}>
                    Year {y.year} (12 mos)
                  </option>
                ))}
              </select>
            )}
            <CorporateActionButton variant="secondary" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={downloadAmortizationCsv}>
              CSV
            </CorporateActionButton>
          </div>
        }
      >
        <div className="overflow-x-auto max-h-96">
          {schedView === 'yearly' ? (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bwos-surface,#FFFFFF)] border-b">
                <tr className="text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 px-2.5">Year</th>
                  <th className="py-2 px-2.5">Rate</th>
                  <th className="py-2 px-2.5">Monthly EMI</th>
                  <th className="py-2 px-2.5">Principal Paid</th>
                  <th className="py-2 px-2.5">Interest Paid</th>
                  <th className="py-2 px-2.5">Split</th>
                  <th className="py-2 px-2.5 text-right">Closing Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {amort.yearlySchedule.map((row) => {
                  const totalYr = Math.max(1, row.principalPaidAed + row.interestPaidAed);
                  const pPct = Math.round((row.principalPaidAed / totalYr) * 100);
                  return (
                    <tr key={row.year}>
                      <td className="py-2 px-2.5 font-bold">Year {row.year}</td>
                      <td className="py-2 px-2.5 font-mono">{fmtPct(row.ratePct)}</td>
                      <td className="py-2 px-2.5 font-mono">{fmtMoney(row.emiAed)}</td>
                      <td className="py-2 px-2.5 font-mono text-[#0E6954] font-semibold">{fmtMoney(row.principalPaidAed)}</td>
                      <td className="py-2 px-2.5 font-mono text-[#8A6518]">{fmtMoney(row.interestPaidAed)}</td>
                      <td className="py-2 px-2.5 w-32">
                        <div className="h-2 rounded-full overflow-hidden flex bg-black/10">
                          <div className="bg-[#0E6954]" style={{ width: `${pPct}%` }} />
                          <div className="bg-[#D7B158]" style={{ width: `${100 - pPct}%` }} />
                        </div>
                      </td>
                      <td className="py-2 px-2.5 font-mono text-right font-bold">{fmtMoney(row.endingBalanceAed)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bwos-surface,#FFFFFF)] border-b">
                <tr className="text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 px-2.5">Month</th>
                  <th className="py-2 px-2.5">Year</th>
                  <th className="py-2 px-2.5">Rate</th>
                  <th className="py-2 px-2.5">EMI</th>
                  <th className="py-2 px-2.5">Principal</th>
                  <th className="py-2 px-2.5">Interest</th>
                  <th className="py-2 px-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {displayedMonthlyRows.map((m) => (
                  <tr key={m.month}>
                    <td className="py-1.5 px-2.5 font-mono font-bold">M{m.month}</td>
                    <td className="py-1.5 px-2.5">Y{m.year}</td>
                    <td className="py-1.5 px-2.5 font-mono">{fmtPct(m.ratePct)}</td>
                    <td className="py-1.5 px-2.5 font-mono">{fmtMoney(m.emiAed)}</td>
                    <td className="py-1.5 px-2.5 font-mono text-[#0E6954]">{fmtMoney(m.principalAed)}</td>
                    <td className="py-1.5 px-2.5 font-mono text-[#8A6518]">{fmtMoney(m.interestAed)}</td>
                    <td className="py-1.5 px-2.5 font-mono text-right font-semibold">{fmtMoney(m.balanceAed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>

      <DocumentPreviewStudio
        open={Boolean(studioDoc)}
        onClose={() => setStudioDoc(null)}
        document={studioDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </CorporatePageTransition>
  );
}
