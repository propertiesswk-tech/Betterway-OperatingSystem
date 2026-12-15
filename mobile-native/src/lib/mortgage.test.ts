// Run: node --test src/lib/mortgage.test.ts (Node 22.18+ strips types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dbrPct, dubaiCashToClose, maxLtvPct, monthlyPayment } from './mortgage.ts';

const near = (a: number, b: number, eps = 1) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('amortises like a standard annuity', () => {
  near(monthlyPayment(1_000_000, 0, 25), 3333.33, 0.01);
  near(monthlyPayment(2_000_000, 4.25, 25), 10834.81);
  assert.equal(monthlyPayment(0, 4, 25), 0);
});

test('applies CBUAE first-home LTV caps', () => {
  assert.equal(maxLtvPct('expat', 2_500_000), 80);
  assert.equal(maxLtvPct('expat', 6_000_000), 70);
  assert.equal(maxLtvPct('national', 2_500_000), 85);
  assert.equal(maxLtvPct('national', 6_000_000), 75);
  assert.equal(maxLtvPct('non_resident', 2_500_000), 60);
});

test('stresses DBR at 6.5% and counts card limits at 5%', () => {
  const expected = ((monthlyPayment(2_000_000, 6.5, 25) + 2_000 + 1_000) / 40_000) * 100;
  near(dbrPct({ income: 40_000, loan: 2_000_000, years: 25, existingEmis: 2_000, cardLimits: 20_000 }), expected, 1e-6);
  assert.equal(dbrPct({ income: 0, loan: 1, years: 1, existingEmis: 0, cardLimits: 0 }), 0);
});

test('adds DLD, mortgage registration and agency fees to the down payment', () => {
  // 500k down + 100,580 DLD + 5,290 reg + 52,500 agency incl. VAT
  near(dubaiCashToClose(2_500_000, 2_000_000), 658_370);
});
