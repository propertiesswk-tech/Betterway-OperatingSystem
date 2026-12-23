/**
 * Betterway Mortgage Broker L.L.C — Complete UAE CBUAE Mortgage Calculators & Advisor Math Engine
 * 12 Institutional Calculators:
 * 1. Fixed -> Post-Fixed EMI & Amortization + Insurance
 * 2. CBUAE 50% DBR & Maximum Borrowing Power (via cbuae-math.ts)
 * 3. UAE Upfront Cash-to-Close & Emirate Transfer Fees (Dubai DLD / Abu Dhabi ADM / Sharjah / RAK)
 * 4. Buyout / Refinance & Equity Release Savings + Break-Even
 * 5. Partial Prepayment & Lump-Sum Interest Saver
 * 6. Dubai Rent vs Buy Wealth Break-Even
 * 7. Off-Plan (50% LTV) vs Ready (80% LTV) Comparison
 * 8. Buy-to-Let Rental Yield, Net Cashflow & DSCR
 * 9. Fixed vs Variable (EIBOR Rate Shock) Simulator
 * 10. Credit Card Limit Optimizer (via credit-desk.ts)
 * 11. Bank DSA Commission, 5% UAE VAT & Advisor / 3rd-Party Split + Golden Visa + Age Tenure
 * 12. Currency Converter (AED <-> USD / EUR / GBP / INR / SAR)
 */

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));

export function calcMonthlyEmi(principalAed: number, annualRatePct: number, months: number): number {
  if (!Number.isFinite(principalAed) || !Number.isFinite(annualRatePct) || !Number.isFinite(months) || principalAed <= 0 || months <= 0) return 0;
  const n = Math.max(1, Math.round(months));
  const r = Math.max(0, annualRatePct) / 100 / 12;
  if (r <= 0) return Math.round(principalAed / n);
  return Math.round((principalAed * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1));
}

export function calcAmortizationSummary(input: {
  propertyPriceAed: number;
  ltvPct: number;
  fixedRatePct: number;
  fixedYears: number;
  reversionRatePct: number;
  tenureYears: number;
  lifeInsAnnualPct: number;
  propInsAnnualPct: number;
}) {
  const price = Math.max(0, Number(input.propertyPriceAed) || 0);
  const ltv = clamp(Number(input.ltvPct) || 0, 0, 100);
  const tenureYears = Math.round(clamp(Number(input.tenureYears) || 1, 1, 25));
  const fixedYears = clamp(Number(input.fixedYears) || 0, 0, tenureYears);
  const fixedRate = Math.max(0, Number(input.fixedRatePct) || 0);
  const reversionRate = Math.max(0, Number(input.reversionRatePct) || 0);
  const lifeInsPct = Math.max(0, Number(input.lifeInsAnnualPct) || 0);
  const propInsPct = Math.max(0, Number(input.propInsAnnualPct) || 0);

  const loanAed = Math.round((price * ltv) / 100);
  const downPaymentAed = Math.max(0, price - loanAed);
  const totalMonths = Math.max(12, tenureYears * 12);
  const fixedMonths = Math.min(totalMonths, Math.max(0, Math.round(fixedYears * 12)));

  const fixedEmiAed =
    fixedMonths === 0
      ? calcMonthlyEmi(loanAed, reversionRate, totalMonths)
      : calcMonthlyEmi(loanAed, fixedRate, totalMonths);
  const monthlyLifeInsAed = Math.round((loanAed * (lifeInsPct / 100)) / 12);
  const monthlyPropInsAed = Math.round((price * (propInsPct / 100)) / 12);

  let balance = loanAed;
  let totalInterestAed = 0;
  let postFixedEmiAed = fixedEmiAed;
  const yearlySchedule: Array<{
    year: number;
    ratePct: number;
    emiAed: number;
    principalPaidAed: number;
    interestPaidAed: number;
    endingBalanceAed: number;
  }> = [];

  for (let y = 1; y <= tenureYears; y++) {
    let yearPrincipal = 0;
    let yearInterest = 0;
    let yearRate = fixedRate;
    let yearEmi = fixedEmiAed;

    for (let m = 1; m <= 12; m++) {
      const monthIdx = (y - 1) * 12 + m;
      if (monthIdx > totalMonths || balance <= 0) break;
      const isFixed = monthIdx <= fixedMonths;
      const activeRate = isFixed ? fixedRate : reversionRate;
      if (!isFixed && monthIdx === fixedMonths + 1) {
        postFixedEmiAed = calcMonthlyEmi(balance, activeRate, Math.max(1, totalMonths - fixedMonths));
      }
      const emi = isFixed ? fixedEmiAed : postFixedEmiAed;
      yearRate = activeRate;
      yearEmi = emi;
      const interest = balance * (activeRate / 100 / 12);
      const principal = Math.min(balance, Math.max(0, emi - interest));
      balance = Math.max(0, balance - principal);
      yearPrincipal += principal;
      yearInterest += interest;
      totalInterestAed += interest;
    }

    yearlySchedule.push({
      year: y,
      ratePct: Number(yearRate.toFixed(2)),
      emiAed: Math.round(yearEmi),
      principalPaidAed: Math.round(yearPrincipal),
      interestPaidAed: Math.round(yearInterest),
      endingBalanceAed: Math.round(balance),
    });
  }

  return {
    loanAed,
    downPaymentAed,
    fixedEmiAed,
    postFixedEmiAed: Math.round(postFixedEmiAed),
    monthlyLifeInsAed,
    monthlyPropInsAed,
    totalMonthlyWithInsAed: fixedEmiAed + monthlyLifeInsAed + monthlyPropInsAed,
    totalInterestAed: Math.round(totalInterestAed),
    totalPayableAed: Math.round(loanAed + totalInterestAed),
    yearlySchedule,
  };
}

export type UaeEmirate = 'Dubai (DLD)' | 'Abu Dhabi (ADM)' | 'Sharjah (SRERD)' | 'Ras Al Khaimah';

export function calcUpfrontCashToClose(input: {
  emirate: UaeEmirate;
  propertyPriceAed: number;
  ltvPct: number;
  processingFeePct: number;
  valuationFeeAed: number;
  agencyFeePct: number;
  feeFinancePct: number; // e.g. 0 to 6% rolled into mortgage
}) {
  const price = Math.max(0, Number(input.propertyPriceAed) || 0);
  const ltv = clamp(Number(input.ltvPct) || 0, 0, 100);
  const pfPct = Math.max(0, Number(input.processingFeePct) || 0);
  const valFee = Math.max(0, Number(input.valuationFeeAed) || 0);
  const agencyPct = Math.max(0, Number(input.agencyFeePct) || 0);
  const feeFinPct = clamp(Number(input.feeFinancePct) || 0, 0, 10);

  const baseLoanAed = Math.round((price * ltv) / 100);
  const rawFeeFinanceRequested = baseLoanAed > 0 ? Math.round((price * feeFinPct) / 100) : 0;
  const downPaymentAed = Math.max(0, price - baseLoanAed);

  const transferFeeRate = input.emirate === 'Abu Dhabi (ADM)' || input.emirate === 'Ras Al Khaimah' ? 0.02 : 0.04;
  const landDeptTransferFeeAed = price > 0 ? Math.round(price * transferFeeRate + (input.emirate === 'Dubai (DLD)' ? 580 : 0)) : 0;
  // Dubai registration trustee (DLD scale, incl. VAT); not a fee in the other emirates.
  const trusteeFeeAed = input.emirate === 'Dubai (DLD)' && price > 0 ? (price >= 500_000 ? 4200 : 2100) : 0;
  // Mortgage registration: Dubai 0.25% (DLD); Abu Dhabi 0.1% (ADM); Ras Al Khaimah 0.1% (RAK Municipality); Sharjah 0.25%.
  const mortgageRegRate = input.emirate === 'Abu Dhabi (ADM)' || input.emirate === 'Ras Al Khaimah' ? 0.001 : 0.0025;
  const bankProcessingFeeAed = Math.round(baseLoanAed * (pfPct / 100) * 1.05); // incl 5% VAT
  const valuationInclVatAed = Math.round(valFee);
  const agencyFeeInclVatAed = Math.round(price * (agencyPct / 100) * 1.05);

  const prelimMortgageReg =
    baseLoanAed + rawFeeFinanceRequested > 0
      ? Math.round((baseLoanAed + rawFeeFinanceRequested) * mortgageRegRate + (input.emirate === 'Dubai (DLD)' ? 290 : 0))
      : 0;
  const nonRegFees =
    landDeptTransferFeeAed + trusteeFeeAed + bankProcessingFeeAed + valuationInclVatAed + agencyFeeInclVatAed;
  const prelimFees = nonRegFees + prelimMortgageReg;
  // Fee financing cannot exceed actual upfront closing fees (prevents eating into mandatory CBUAE down payment).
  let feeFinanceAddedAed = Math.min(prelimFees, rawFeeFinanceRequested);
  let totalLoanWithFeesAed = baseLoanAed + feeFinanceAddedAed;
  let mortgageRegFeeAed =
    totalLoanWithFeesAed > 0 ? Math.round(totalLoanWithFeesAed * mortgageRegRate + (input.emirate === 'Dubai (DLD)' ? 290 : 0)) : 0;
  let totalFeesAed = nonRegFees + mortgageRegFeeAed;
  if (feeFinanceAddedAed > totalFeesAed) {
    feeFinanceAddedAed = totalFeesAed;
    totalLoanWithFeesAed = baseLoanAed + feeFinanceAddedAed;
    mortgageRegFeeAed =
      totalLoanWithFeesAed > 0 ? Math.round(totalLoanWithFeesAed * mortgageRegRate + (input.emirate === 'Dubai (DLD)' ? 290 : 0)) : 0;
    totalFeesAed = nonRegFees + mortgageRegFeeAed;
    feeFinanceAddedAed = Math.min(feeFinanceAddedAed, totalFeesAed);
    totalLoanWithFeesAed = baseLoanAed + feeFinanceAddedAed;
  }

  const netUpfrontCashAed = Math.max(0, downPaymentAed + Math.max(0, totalFeesAed - feeFinanceAddedAed));

  return {
    baseLoanAed,
    feeFinanceAddedAed,
    totalLoanWithFeesAed,
    downPaymentAed,
    landDeptTransferFeeAed,
    trusteeFeeAed,
    mortgageRegFeeAed,
    bankProcessingFeeAed,
    valuationInclVatAed,
    agencyFeeInclVatAed,
    totalFeesAed,
    netUpfrontCashAed,
  };
}

export function calcBuyoutAndEquityRelease(input: {
  currentBalanceAed: number;
  currentRatePct: number;
  remainingYears: number;
  newRatePct: number;
  newTenureYears: number;
  equityReleaseAed: number;
  valuationFeeAed: number;
  newProcessingFeePct: number;
}) {
  const balance = Math.max(0, Number(input.currentBalanceAed) || 0);
  const remYears = clamp(Number(input.remainingYears) || 1, 1, 25);
  const newYears = clamp(Number(input.newTenureYears) || remYears, 1, 25);
  const equity = Math.max(0, Number(input.equityReleaseAed) || 0);
  const valFee = Math.max(0, Number(input.valuationFeeAed) || 0);
  const pfPct = Math.max(0, Number(input.newProcessingFeePct) || 0);

  const oldEmiAed = calcMonthlyEmi(balance, Math.max(0, input.currentRatePct), remYears * 12);
  const newLoanAed = balance + equity;
  const newEmiAed = calcMonthlyEmi(newLoanAed, Math.max(0, input.newRatePct), newYears * 12);
  const pureBuyoutEmiAed = calcMonthlyEmi(balance, Math.max(0, input.newRatePct), remYears * 12);

  // CBUAE Early Settlement Cap: 1% of remaining balance OR AED 10,000 whichever is lower (+ 5% VAT)
  const earlySettlementFeeAed = balance > 0 ? Math.round(Math.min(balance * 0.01, 10_000) * 1.05) : 0;
  const dldMortgageReRegAed = newLoanAed > 0 ? Math.round(newLoanAed * 0.0025 + 290) : 0;
  const trusteeFeeAed = newLoanAed <= 0 ? 0 : newLoanAed >= 500_000 ? 4200 : 2100;
  const newProcessingFeeAed = Math.round(newLoanAed * (pfPct / 100) * 1.05);
  const totalSwitchingCostAed = earlySettlementFeeAed + dldMortgageReRegAed + valFee + newProcessingFeeAed + trusteeFeeAed;

  const monthlyPureSavingAed = oldEmiAed - pureBuyoutEmiAed;
  const breakEvenMonths = monthlyPureSavingAed > 0 ? Math.ceil(totalSwitchingCostAed / monthlyPureSavingAed) : 0;
  const horizonMonths = Math.min(60, remYears * 12);
  const fiveYearNetSavingsAed = monthlyPureSavingAed * horizonMonths - totalSwitchingCostAed;

  return {
    oldEmiAed,
    newLoanAed,
    newEmiAed,
    pureBuyoutEmiAed,
    earlySettlementFeeAed,
    dldMortgageReRegAed,
    trusteeFeeAed,
    newProcessingFeeAed,
    totalSwitchingCostAed,
    monthlyPureSavingAed,
    breakEvenMonths,
    fiveYearNetSavingsAed,
  };
}

export function calcPrepaymentSavings(input: {
  loanAed: number;
  annualRatePct: number;
  tenureYears: number;
  annualExtraPaymentAed: number;
  oneTimeLumpSumAed: number;
  lumpSumYear: number;
}) {
  const loan = Math.max(0, Number(input.loanAed) || 0);
  const tenureYears = Math.round(clamp(Number(input.tenureYears) || 1, 1, 25));
  const rate = Math.max(0, Number(input.annualRatePct) || 0);
  const annualExtra = Math.max(0, Number(input.annualExtraPaymentAed) || 0);
  const lumpSum = Math.max(0, Number(input.oneTimeLumpSumAed) || 0);
  const lumpYear = Math.max(1, Math.round(Number(input.lumpSumYear) || 1));

  const months = tenureYears * 12;
  if (loan <= 0 || months <= 0) {
    return {
      baseEmi: 0,
      baseTotalInterestAed: 0,
      newTotalInterestAed: 0,
      interestSavedAed: 0,
      monthsSaved: 0,
      yearsSaved: 0,
      newPayoffYears: 0,
    };
  }
  const r = rate / 100 / 12;
  const baseEmi = calcMonthlyEmi(loan, rate, months);

  // Compute exact baseline total interest via the same amortization loop for 100% consistency.
  let baseBal = loan;
  let baseTotalInterest = 0;
  let baseMonths = 0;
  for (let m = 1; m <= months && baseBal > 0.01; m++) {
    baseMonths = m;
    const intr = baseBal * r;
    const prin = Math.min(baseBal, Math.max(0, baseEmi - intr));
    baseBal -= prin;
    baseTotalInterest += intr;
  }

  let bal = loan;
  let totalInterestWithExtra = 0;
  let actualMonths = 0;

  for (let m = 1; m <= months && bal > 0.01; m++) {
    actualMonths = m;
    const interest = bal * r;
    const principal = Math.min(bal, Math.max(0, baseEmi - interest));
    bal -= principal;
    totalInterestWithExtra += interest;

    // Annual free partial prepayment at month 12, 24, 36...
    if (m % 12 === 0 && annualExtra > 0 && bal > 0.01) {
      bal = Math.max(0, bal - annualExtra);
    }
    if (m === lumpYear * 12 && lumpSum > 0 && bal > 0.01) {
      bal = Math.max(0, bal - lumpSum);
    }
  }

  const monthsSaved = Math.max(0, baseMonths - actualMonths);
  const interestSavedAed = Math.max(0, Math.round(baseTotalInterest - totalInterestWithExtra));
  return {
    baseEmi,
    baseTotalInterestAed: Math.round(baseTotalInterest),
    newTotalInterestAed: Math.round(totalInterestWithExtra),
    interestSavedAed,
    monthsSaved,
    yearsSaved: Number((monthsSaved / 12).toFixed(1)),
    newPayoffYears: Number((actualMonths / 12).toFixed(1)),
  };
}

export function calcRentVsBuyDubai(input: {
  annualRentAed: number;
  annualRentGrowthPct: number;
  propertyPriceAed: number;
  ltvPct: number;
  interestRatePct: number;
  tenureYears: number;
  annualServiceChargeAed: number;
  annualAppreciationPct: number;
  horizonYears: number;
}) {
  const price = Math.max(0, Number(input.propertyPriceAed) || 0);
  const ltv = clamp(Number(input.ltvPct) || 0, 0, 100);
  const tenureYears = Math.round(clamp(Number(input.tenureYears) || 25, 1, 25));
  const horizonYears = Math.round(clamp(Number(input.horizonYears) || 5, 1, 25));
  const rate = Math.max(0, Number(input.interestRatePct) || 0);
  const rentGrowth = Number(input.annualRentGrowthPct) || 0;
  const appreciation = Number(input.annualAppreciationPct) || 0;
  const serviceCharge = Math.max(0, Number(input.annualServiceChargeAed) || 0);

  const loanAed = Math.round((price * ltv) / 100);
  const emiAed = calcMonthlyEmi(loanAed, rate, tenureYears * 12);
  const upfrontFeesAed = Math.round(price * 0.065);
  const downPaymentAed = Math.max(0, price - loanAed);

  let totalRentPaid = 0;
  let currentRent = Math.max(0, Number(input.annualRentAed) || 0);
  let bal = loanAed;
  let totalInterestPaid = 0;
  let totalEmisPaid = 0;
  let breakEvenYear = 0;

  for (let y = 1; y <= horizonYears; y++) {
    totalRentPaid += currentRent;
    currentRent *= 1 + rentGrowth / 100;

    for (let m = 1; m <= 12; m++) {
      if (bal <= 0) break;
      const intr = bal * (rate / 100 / 12);
      const prin = Math.min(bal, Math.max(0, emiAed - intr));
      bal = Math.max(0, bal - prin);
      totalInterestPaid += intr;
      totalEmisPaid += intr + prin;
    }

    const futureVal = price * Math.pow(1 + appreciation / 100, y);
    const netBuyCost = upfrontFeesAed + totalInterestPaid + serviceCharge * y - (futureVal - price);
    if (!breakEvenYear && netBuyCost < totalRentPaid) {
      breakEvenYear = y;
    }
  }

  const futurePropertyValAed = Math.round(price * Math.pow(1 + appreciation / 100, horizonYears));
  const netEquityBuiltAed = Math.round(futurePropertyValAed - bal);
  const buyNetAdvantageAed = Math.round(
    netEquityBuiltAed - downPaymentAed - upfrontFeesAed + totalRentPaid - totalEmisPaid - serviceCharge * horizonYears,
  );

  return {
    emiAed,
    totalRentPaidAed: Math.round(totalRentPaid),
    futurePropertyValAed,
    remainingLoanAed: Math.round(bal),
    netEquityBuiltAed,
    buyNetAdvantageAed,
    breakEvenYear,
    breakEvenLabel: breakEvenYear > 0 ? `Year ${breakEvenYear}` : `> ${horizonYears} Years`,
    verdict: buyNetAdvantageAed >= 0 ? 'Buying Builds More Wealth' : 'Renting Costs Less Over This Horizon',
  };
}

export function calcBuyToLetYieldAndDscr(input: {
  propertyPriceAed: number;
  annualRentAed: number;
  sizeSqft: number;
  serviceChargePerSqftAed: number;
  vacancyAndMaintPct: number;
  ltvPct: number;
  interestRatePct: number;
  tenureYears: number;
}) {
  const price = Math.max(0, Number(input.propertyPriceAed) || 0);
  const annualRent = Math.max(0, Number(input.annualRentAed) || 0);
  const sqft = Math.max(0, Number(input.sizeSqft) || 0);
  const scRate = Math.max(0, Number(input.serviceChargePerSqftAed) || 0);
  const vacPct = clamp(Number(input.vacancyAndMaintPct) || 0, 0, 100);
  const ltv = clamp(Number(input.ltvPct) || 0, 0, 100);
  const tenureYears = Math.round(clamp(Number(input.tenureYears) || 25, 1, 25));

  const annualServiceChargeAed = Math.round(sqft * scRate);
  const vacancyMaintAed = Math.round((annualRent * vacPct) / 100);
  const netOperatingIncomeAed = annualRent - annualServiceChargeAed - vacancyMaintAed;
  const grossYieldPct = price > 0 ? Number(((annualRent / price) * 100).toFixed(2)) : 0;
  const netYieldPct = price > 0 ? Number(((netOperatingIncomeAed / price) * 100).toFixed(2)) : 0;

  const loanAed = Math.round((price * ltv) / 100);
  const monthlyEmiAed = calcMonthlyEmi(loanAed, Math.max(0, input.interestRatePct), tenureYears * 12);
  const annualDebtServiceAed = monthlyEmiAed * 12;
  const annualNetCashflowAed = netOperatingIncomeAed - annualDebtServiceAed;
  const monthlyNetCashflowAed = Math.round(annualNetCashflowAed / 12);
  const totalCashInvestedAed = Math.round(price - loanAed + price * 0.065);
  const cashOnCashRoiPct = totalCashInvestedAed > 0 ? Number(((annualNetCashflowAed / totalCashInvestedAed) * 100).toFixed(2)) : 0;
  const dscr = annualDebtServiceAed > 0 ? Number((netOperatingIncomeAed / annualDebtServiceAed).toFixed(2)) : 0;
  const dscrVerdict =
    annualDebtServiceAed === 0
      ? annualNetCashflowAed >= 0
        ? 'Debt-Free Cash Purchase (No Mortgage)'
        : 'Negative Operating Cashflow'
      : dscr >= 1.25
        ? 'Strong Bank Investor DSCR (>=1.25x)'
        : dscr >= 1.0
          ? 'Self-Covering (1.0x–1.24x)'
          : 'Negative Cashflow (<1.0x)';

  return {
    annualServiceChargeAed,
    netOperatingIncomeAed,
    grossYieldPct,
    netYieldPct,
    loanAed,
    monthlyEmiAed,
    annualNetCashflowAed,
    monthlyNetCashflowAed,
    cashOnCashRoiPct,
    dscr,
    dscrVerdict,
  };
}

export function calcEiborRateShock(input: {
  loanAed: number;
  tenureYears: number;
  fixedRatePct: number;
  eibor3mPct: number;
  bankMarginPct: number;
}) {
  const loan = Math.max(0, Number(input.loanAed) || 0);
  const tenureYears = Math.round(clamp(Number(input.tenureYears) || 25, 1, 25));
  const months = tenureYears * 12;
  const fixedEmi = calcMonthlyEmi(loan, Math.max(0, input.fixedRatePct), months);
  const baseVarRate = Math.max(0, input.eibor3mPct) + Math.max(0, input.bankMarginPct);

  const scenarios = [
    { label: 'EIBOR Drops -0.75%', ratePct: Math.max(2.5, baseVarRate - 0.75) },
    { label: 'EIBOR Flat (Current)', ratePct: baseVarRate },
    { label: 'EIBOR Rises +1.00%', ratePct: baseVarRate + 1.0 },
    { label: 'CBUAE Stress (+2.00%)', ratePct: baseVarRate + 2.0 },
  ].map((s) => {
    const emi = calcMonthlyEmi(loan, s.ratePct, months);
    return {
      label: s.label,
      ratePct: Number(s.ratePct.toFixed(2)),
      emiAed: emi,
      monthlyDiffVsFixedAed: emi - fixedEmi,
      threeYearDiffAed: (emi - fixedEmi) * 36,
    };
  });

  return { fixedEmi, baseVarRate: Number(baseVarRate.toFixed(2)), scenarios };
}

export function calcAdvisorTools(input: {
  propertyPriceAed: number;
  loanAmountAed: number;
  ageYears: number;
  employment: 'Salaried' | 'Self-Employed';
  isUaeNational: boolean;
  bankDsaPct: number;
  advisorSplitPct: number;
  thirdPartySplitPct: number;
}) {
  const price = Math.max(0, Number(input.propertyPriceAed) || 0);
  const loan = Math.max(0, Number(input.loanAmountAed) || 0);
  const age = clamp(Number(input.ageYears) || 35, 18, 85);
  const maxAge = input.employment === 'Self-Employed' || input.isUaeNational ? 70 : 65;
  const maxTenureByAge = Math.max(0, Math.min(25, maxAge - age));
  const goldenVisaEligible = price >= 2_000_000;
  const goldenVisaShortfallAed = Math.max(0, 2_000_000 - price);

  const grossBankDsaAed = Math.round((loan * Math.max(0, input.bankDsaPct)) / 100);
  const ftaVat5PctAed = Math.round(grossBankDsaAed * 0.05);
  const totalBankInvoiceAed = grossBankDsaAed + ftaVat5PctAed;
  // Splits can never pay out more than the gross: the advisor is paid first, the third party gets what is left of 100%.
  const advisorPct = clamp(Number(input.advisorSplitPct) || 0, 0, 100);
  const thirdPartyPct = clamp(Number(input.thirdPartySplitPct) || 0, 0, 100 - advisorPct);
  const advisorPayoutAed = Math.round((grossBankDsaAed * advisorPct) / 100);
  const thirdPartyPayoutAed = Math.round((grossBankDsaAed * thirdPartyPct) / 100);
  const houseNetAed = Math.max(0, grossBankDsaAed - advisorPayoutAed - thirdPartyPayoutAed);

  return {
    maxAge,
    maxTenureByAge,
    goldenVisaEligible,
    goldenVisaShortfallAed,
    grossBankDsaAed,
    ftaVat5PctAed,
    totalBankInvoiceAed,
    advisorPayoutAed,
    thirdPartyPayoutAed,
    houseNetAed,
  };
}

export const AED_FX_RATES = [
  { code: 'USD', name: 'US Dollar', perAed: 1 / 3.6725 },
  { code: 'EUR', name: 'Euro', perAed: 1 / 3.98 },
  { code: 'GBP', name: 'British Pound', perAed: 1 / 4.66 },
  { code: 'SAR', name: 'Saudi Riyal', perAed: 3.75 / 3.6725 },
  { code: 'INR', name: 'Indian Rupee', perAed: 84.5 / 3.6725 },
];
