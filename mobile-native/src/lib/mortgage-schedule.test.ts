import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aedFils, buildSchedule, instalmentFils } from './mortgage-schedule.ts';

/** The textbook annuity, as the eligibility engine works it: P × r ÷ (1 − (1 + r)^−n). */
const annuity = (p: number, pct: number, n: number) => (p * (pct / 1200)) / (1 - Math.pow(1 + pct / 1200, -n));

const fils = (aed: number) => Math.round(aed * 100);
const sumFils = (xs: number[]) => xs.reduce((s, x) => s + fils(x), 0);

test('a small loan worked by hand: 1,000 at 12% over 12 months', () => {
  const s = buildSchedule({ loanAed: 1000, ratePct: 12, years: 1 });
  // 1000 × 0.01 ÷ (1 − 1.01^−12) = 88.8488 → 88.85; eleven of those and a last one of 88.84.
  assert.equal(s.instalmentAed, 88.85);
  assert.equal(s.lastInstalmentAed, 88.84);
  assert.equal(s.totalPaidAed, 1066.19);
  assert.equal(s.totalInterestAed, 66.19);
  assert.equal(s.months, 12);
  assert.equal(s.years.length, 1);
  assert.equal(s.years[0].balanceAed, 0);
});

test('800,000 at 3.99% over 25 years: same instalment as the annuity formula, ends at zero', () => {
  const s = buildSchedule({ loanAed: 800_000, ratePct: 3.99, years: 25 });
  assert.equal(s.instalmentAed, 4218.28);
  assert.equal(s.instalmentAed, Math.round(annuity(800_000, 3.99, 300) * 100) / 100);
  assert.equal(s.lastInstalmentAed, 4217.62);
  assert.equal(s.totalInterestAed, 465_483.34);
  assert.equal(s.years.length, 25);
  assert.equal(s.years[24].balanceAed, 0);
  // Every fils is accounted for: principal repaid = loan; paid = loan + interest.
  assert.equal(sumFils(s.years.map((y) => y.principalAed)), fils(800_000));
  assert.equal(fils(s.totalPaidAed), fils(800_000) + fils(s.totalInterestAed));
  assert.equal(sumFils(s.years.map((y) => y.interestAed)), fils(s.totalInterestAed));
  // Each year's balance is the year before less that year's principal.
  let owed = fils(800_000);
  for (const y of s.years) {
    owed -= fils(y.principalAed);
    assert.equal(fils(y.balanceAed), owed);
    assert.equal(fils(y.paidAed), fils(y.principalAed) + fils(y.interestAed));
  }
});

test('fixed for 3 years then a follow-on rate: the instalment is worked out again on what is left', () => {
  const s = buildSchedule({ loanAed: 1_000_000, ratePct: 3.99, years: 25, fixedYears: 3, followOnRatePct: 5.49 });
  assert.equal(s.instalmentAed, 5272.85);
  assert.equal(s.followOnFromMonth, 37);
  assert.equal(s.followOnInstalmentAed, 6046.93);
  assert.equal(s.lastInstalmentAed, 6048.94);
  assert.equal(s.totalInterestAed, 786_214.13);
  assert.equal(s.years[2].ratePct, 3.99);
  assert.equal(s.years[3].ratePct, 5.49);
  // The new instalment is the annuity on the balance after year 3, over the 264 months left.
  assert.equal(fils(s.followOnInstalmentAed as number), instalmentFils(fils(s.years[2].balanceAed), 5.49, 264));
  assert.equal(s.years[24].balanceAed, 0);
  assert.equal(sumFils(s.years.map((y) => y.principalAed)), fils(1_000_000));
});

test('no follow-on rate, or the same rate, keeps one instalment', () => {
  const a = buildSchedule({ loanAed: 500_000, ratePct: 4.25, years: 20, fixedYears: 5, followOnRatePct: null });
  const b = buildSchedule({ loanAed: 500_000, ratePct: 4.25, years: 20, fixedYears: 5, followOnRatePct: 4.25 });
  const c = buildSchedule({ loanAed: 500_000, ratePct: 4.25, years: 20 });
  assert.equal(a.followOnInstalmentAed, null);
  assert.equal(b.followOnInstalmentAed, null);
  assert.deepEqual(a, c);
  assert.deepEqual(b, c);
});

test('zero rate and zero loan', () => {
  const z = buildSchedule({ loanAed: 120_000, ratePct: 0, years: 10 });
  assert.equal(z.instalmentAed, 1000);
  assert.equal(z.lastInstalmentAed, 1000);
  assert.equal(z.totalInterestAed, 0);
  assert.equal(z.totalPaidAed, 120_000);
  const none = buildSchedule({ loanAed: 0, ratePct: 3.99, years: 25 });
  assert.equal(none.instalmentAed, 0);
  assert.equal(none.totalPaidAed, 0);
  assert.equal(none.years.length, 0);
});

test('amounts are shown with the fils', () => {
  assert.equal(aedFils(1_234_567.891), 'AED 1,234,567.89');
  assert.equal(aedFils(4218.28), 'AED 4,218.28');
  assert.equal(aedFils(0.005), 'AED 0.01');
  assert.equal(aedFils(1000), 'AED 1,000.00');
  assert.equal(aedFils(-2.5), 'AED -2.50');
});
