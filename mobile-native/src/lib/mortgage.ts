// Planning estimates using CBUAE statutory rules (mirrors betterwaymortgages.ae calculators).

/** Monthly instalment for a fully amortising loan. */
export function monthlyPayment(principal: number, annualRatePct: number, years: number): number {
  const n = Math.round(years * 12);
  if (principal <= 0 || n <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  if (r === 0) return principal / n;
  return (principal * r) / (1 - Math.pow(1 + r, -n));
}

export type Residency = 'national' | 'expat' | 'non_resident';

/** CBUAE max LTV for a first home (non-resident follows lender policy; 60% standard cap). */
export function maxLtvPct(residency: Residency, price: number): number {
  if (residency === 'non_resident') return 60;
  const above5m = price > 5_000_000;
  if (residency === 'national') return above5m ? 75 : 85;
  return above5m ? 70 : 80;
}

/** DBR at the 50% cap uses card limits at 5% of limit as a monthly liability; stress rate default 6.5%. */
export function dbrPct(opts: { income: number; loan: number; years: number; existingEmis: number; cardLimits: number; stressRatePct?: number }): number {
  if (opts.income <= 0) return 0;
  const stressed = monthlyPayment(opts.loan, opts.stressRatePct ?? 6.5, opts.years);
  return ((stressed + opts.existingEmis + opts.cardLimits * 0.05) / opts.income) * 100;
}

/** Dubai cash needed at transfer: down payment + 4% DLD + AED 580 title + 0.25% mortgage reg + AED 290 + 2% agency (+VAT). */
export function dubaiCashToClose(price: number, loan: number): number {
  const down = Math.max(price - loan, 0);
  const dld = price * 0.04 + 580;
  const mortgageReg = loan * 0.0025 + 290;
  const agency = price * 0.02 * 1.05;
  return down + dld + mortgageReg + agency;
}
