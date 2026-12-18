import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Home, Receipt, Wallet } from 'lucide-react';
import { apiGet } from '../../lib/api';
import {
  calculateDldClosingCosts,
  calculateMaxPrincipalFromEmi,
  calculateMonthlyEmi,
} from '../../../shared/mortgage/cbuae-math';
import { cbuaeMaxLtvPct, STRESS_ADD_PCT, type Residency } from '../../../shared/mortgage/eligibility';
import { aed, Card, Field, inputClass, PP, SectionTitle, StatTile } from './ui';


const num = (v: string) => {
  const n = Number(String(v).replace(/[,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function NumberInput({ value, onChange, suffix }: { value: string; onChange: (v: string) => void; suffix?: string }) {
  return (
    <div className="relative">
      <input inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} className={`${inputClass} tabular-nums ${suffix ? 'pr-14' : ''}`} />
      {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12.5px]" style={{ color: PP.muted }}>{suffix}</span>}
    </div>
  );
}

/**
 * Basic Betterway OS mortgage tools for partners: what a buyer can borrow, the monthly payment,
 * and the cash needed to buy. Uses the same CBUAE maths as the OS advisory desk.
 */
export function MortgageToolsView() {
  const [price, setPrice] = useState('2,000,000');
  const [salary, setSalary] = useState('40,000');
  const [debts, setDebts] = useState('0');
  const [rate, setRate] = useState('3.99');
  const [years, setYears] = useState('25');
  const [residency, setResidency] = useState<Residency>('expat_resident');
  const [firstHome, setFirstHome] = useState(true);
  const [offPlan, setOffPlan] = useState(false);

  // Seed the rate with Betterway's live best fixed rate once.
  useEffect(() => {
    apiGet<{ bestFixedPct?: number }>('/api/v1/public/rates', { skipAuth: true })
      .then(r => {
        if (typeof r?.bestFixedPct === 'number' && r.bestFixedPct > 0) setRate(r.bestFixedPct.toFixed(2));
      })
      .catch(() => undefined);
  }, []);

  const r = useMemo(() => {
    const p = num(price);
    const ratePct = num(rate);
    const tenure = Math.min(25, Math.max(1, num(years) || 25));
    const ltvPct = cbuaeMaxLtvPct({ residency, propertyValueAed: p, firstProperty: firstHome, offPlan });
    const maxLoanByLtv = Math.floor((p * ltvPct) / 100);
    // CBUAE: all monthly debts within 50% of income, tested at the rate plus a stress buffer.
    const emiRoom = Math.max(0, num(salary) * 0.5 - num(debts));
    const maxLoanByDbr = calculateMaxPrincipalFromEmi(emiRoom, ratePct + STRESS_ADD_PCT, tenure);
    const loan = Math.max(0, Math.min(maxLoanByLtv, maxLoanByDbr));
    const emi = calculateMonthlyEmi(loan, ratePct, tenure);
    const costs = calculateDldClosingCosts(p, loan);
    const downPayment = Math.max(0, p - loan);
    return { p, ltvPct, maxLoanByLtv, maxLoanByDbr, loan, emi, costs, downPayment, cashNeeded: downPayment + costs.total, limitedBy: maxLoanByDbr < maxLoanByLtv ? 'income' : 'LTV' };
  }, [price, salary, debts, rate, years, residency, firstHome, offPlan]);

  return (
    <div className="space-y-6">
      <SectionTitle title="Mortgage tools" note="Quick answers for your buyer. Betterway confirms the final figures with the bank." />

      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <Card title="Buyer and property">
          <div className="space-y-4">
            <Field label="Property price">
              <NumberInput value={price} onChange={setPrice} suffix="AED" />
            </Field>
            <Field label="Buyer's monthly income" hint="Salary, or assessed income if self-employed.">
              <NumberInput value={salary} onChange={setSalary} suffix="AED" />
            </Field>
            <Field label="Existing monthly debt payments" hint="Loans, car finance, and 5% of each credit card limit.">
              <NumberInput value={debts} onChange={setDebts} suffix="AED" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rate">
                <NumberInput value={rate} onChange={setRate} suffix="%" />
              </Field>
              <Field label="Term">
                <NumberInput value={years} onChange={setYears} suffix="years" />
              </Field>
            </div>
            <Field label="Buyer">
              <select value={residency} onChange={e => setResidency(e.target.value as Residency)} className={inputClass}>
                <option value="uae_national">UAE national</option>
                <option value="expat_resident">UAE resident expat</option>
                <option value="non_resident">Non-resident</option>
              </select>
            </Field>
            <div className="flex flex-wrap gap-4 text-[13.5px]" style={{ color: PP.body }}>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={firstHome} onChange={e => setFirstHome(e.target.checked)} className="h-4 w-4 accent-[#0E6954]" /> First home
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={offPlan} onChange={e => setOffPlan(e.target.checked)} className="h-4 w-4 accent-[#0E6954]" /> Off-plan
              </label>
            </div>
          </div>
        </Card>

        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile accent label="Can borrow up to" value={aed(r.loan, { compact: true })} hint={`Limited by ${r.limitedBy}`} icon={<Home className="h-4 w-4" />} />
            <StatTile label="Monthly payment" value={aed(r.emi)} hint={`${num(rate).toFixed(2)}% over ${Math.min(25, num(years) || 25)} years`} icon={<Calculator className="h-4 w-4" />} />
            <StatTile label="Down payment" value={aed(r.downPayment, { compact: true })} hint={`Max LTV ${r.ltvPct}%`} icon={<Wallet className="h-4 w-4" />} />
            <StatTile label="Total cash needed" value={aed(r.cashNeeded, { compact: true })} hint="Down payment + buying costs" icon={<Receipt className="h-4 w-4" />} />
          </div>

          <Card title="Buying costs" subtitle="Typical Dubai fees on a mortgaged purchase, VAT included where it applies.">
            <dl className="divide-y text-[14px]" style={{ borderColor: PP.line }}>
              {[
                ['DLD transfer fee (4% + AED 580)', r.costs.dldTransferFee],
                ['Trustee office fee', r.costs.trusteeFee],
                ['Mortgage registration (0.25% + AED 290)', r.costs.mortgageRegFee],
                ['Bank valuation', r.costs.bankValuationFee],
                ['Bank arrangement fee (up to 1%, shown at 0.5%)', r.costs.bankArrangementFee],
              ].map(([k, v]) => (
                <div key={String(k)} className="flex items-center justify-between py-2.5" style={{ borderColor: PP.line }}>
                  <dt style={{ color: PP.body }}>{k}</dt>
                  <dd className="tabular-nums font-medium" style={{ color: PP.ink }}>{aed(Number(v))}</dd>
                </div>
              ))}
              <div className="flex items-center justify-between py-2.5 font-semibold" style={{ borderColor: PP.line }}>
                <dt>Total buying costs</dt>
                <dd className="tabular-nums">{aed(r.costs.total)}</dd>
              </div>
            </dl>
          </Card>

          <Card title="How the limit is worked out">
            <ul className="space-y-2 text-[13.5px]" style={{ color: PP.body }}>
              <li>
                By value: {r.ltvPct}% of {aed(r.p)} = <strong className="tabular-nums">{aed(r.maxLoanByLtv)}</strong>
              </li>
              <li>
                By income: all debts within 50% of income, tested at {(num(rate) + STRESS_ADD_PCT).toFixed(2)}% ={' '}
                <strong className="tabular-nums">{aed(r.maxLoanByDbr)}</strong>
              </li>
              <li style={{ color: PP.muted }}>Indicative only. Each bank applies its own income rules, so refer the buyer for an exact answer.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
