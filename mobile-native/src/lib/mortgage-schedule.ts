/**
 * Month-by-month repayment schedule for the Mortgage calculator, worked in fils so every figure is exact:
 * - the instalment is the bank's annuity on the balance, rounded to the fils;
 * - each month's interest is the balance times the monthly rate, rounded to the fils;
 * - the last instalment clears whatever is left, so the loan ends at exactly zero.
 * A fixed rate can change to a follow-on rate after the fixed years: the instalment is then worked out
 * again on the balance left over the months left, as UAE banks do.
 * No imports, so the web tests can check it too.
 */

export interface ScheduleInput {
  loanAed: number;
  /** Rate for the whole term, or for the fixed years when a follow-on rate is given. */
  ratePct: number;
  years: number;
  /** Years at ratePct before followOnRatePct starts. */
  fixedYears?: number;
  /** Rate after the fixed years; leave out (or null) to keep ratePct for the whole term. */
  followOnRatePct?: number | null;
}

export interface ScheduleYear {
  year: number;
  /** Rate charged in the year's last month. */
  ratePct: number;
  paidAed: number;
  interestAed: number;
  principalAed: number;
  /** What is still owed at the end of the year. */
  balanceAed: number;
}

export interface Schedule {
  loanAed: number;
  months: number;
  /** Instalment from month 1. */
  instalmentAed: number;
  /** Instalment once the follow-on rate starts (null when the rate does not change). */
  followOnInstalmentAed: number | null;
  /** First month at the follow-on rate (null when the rate does not change). */
  followOnFromMonth: number | null;
  /** The last instalment, which clears the loan to the fils. */
  lastInstalmentAed: number;
  totalInterestAed: number;
  totalPaidAed: number;
  years: ScheduleYear[];
}

const toFils = (aed: number) => Math.round(aed * 100);
const toAed = (fils: number) => fils / 100;

/** The annuity instalment, in fils, that repays balanceFils over months at ratePct a year. */
export function instalmentFils(balanceFils: number, ratePct: number, months: number): number {
  if (balanceFils <= 0) return 0;
  if (months <= 1) return balanceFils + Math.round(balanceFils * (Math.max(0, ratePct) / 1200));
  const r = Math.max(0, ratePct) / 1200;
  if (r === 0) return Math.ceil(balanceFils / months);
  return Math.round((balanceFils * r) / (1 - Math.pow(1 + r, -months)));
}

export function buildSchedule(input: ScheduleInput): Schedule {
  const loan = Math.max(0, toFils(Number(input.loanAed) || 0));
  const months = Math.max(1, Math.round((Number(input.years) || 0) * 12));
  const rate = Math.max(0, Number(input.ratePct) || 0);
  const follow = input.followOnRatePct == null || !Number.isFinite(Number(input.followOnRatePct)) ? null : Math.max(0, Number(input.followOnRatePct));
  const fixedMonths = Math.max(0, Math.round((Number(input.fixedYears) || 0) * 12));
  const changes = follow != null && follow !== rate && fixedMonths > 0 && fixedMonths < months;

  let balance = loan;
  let instalment = instalmentFils(balance, rate, months);
  const first = instalment;
  let followInstalment: number | null = null;
  let last = 0;
  let totalInterest = 0;
  let totalPaid = 0;
  const years: ScheduleYear[] = [];
  let y = { paid: 0, interest: 0, principal: 0 };

  for (let m = 1; m <= months && balance > 0; m++) {
    const monthRate = changes && m > fixedMonths ? (follow as number) : rate;
    if (changes && m === fixedMonths + 1) {
      instalment = instalmentFils(balance, monthRate, months - fixedMonths);
      followInstalment = instalment;
    }
    const interest = Math.round(balance * (monthRate / 1200));
    let principal = instalment - interest;
    if (m === months || principal >= balance) principal = balance;
    const paid = principal + interest;
    balance -= principal;
    last = paid;
    totalInterest += interest;
    totalPaid += paid;
    y.paid += paid;
    y.interest += interest;
    y.principal += principal;
    if (m % 12 === 0 || m === months || balance === 0) {
      years.push({
        year: Math.ceil(m / 12),
        ratePct: monthRate,
        paidAed: toAed(y.paid),
        interestAed: toAed(y.interest),
        principalAed: toAed(y.principal),
        balanceAed: toAed(balance),
      });
      y = { paid: 0, interest: 0, principal: 0 };
    }
  }

  return {
    loanAed: toAed(loan),
    months,
    instalmentAed: toAed(first),
    followOnInstalmentAed: followInstalment == null ? null : toAed(followInstalment),
    followOnFromMonth: changes ? fixedMonths + 1 : null,
    lastInstalmentAed: toAed(last),
    totalInterestAed: toAed(totalInterest),
    totalPaidAed: toAed(totalPaid),
    years,
  };
}

/** AED with the fils, e.g. "AED 1,234,567.89". */
export function aedFils(n: number): string {
  const f = Math.round((Number(n) || 0) * 100);
  const sign = f < 0 ? '-' : '';
  const a = Math.abs(f);
  const whole = Math.floor(a / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `AED ${sign}${whole}.${String(a % 100).padStart(2, '0')}`;
}
