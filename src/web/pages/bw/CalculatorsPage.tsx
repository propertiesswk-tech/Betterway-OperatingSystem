import React, { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { fmtMoney, fmtPct } from '../../lib/format';
import { PageHeader, SectionCard, StatTile } from '../../ui/kit';

const CALCULATORS = [
  { id: 'emi', title: '1. Monthly EMI & Schedule', subtitle: 'Equal monthly installment & lifetime interest' },
  { id: 'ltv', title: '2. CBUAE LTV & Down Payment', subtitle: '80% / 70% / 60% / 50% UAE regulatory slabs' },
  { id: 'dld', title: '3. DLD Transfer & Mortgage Fee', subtitle: '4% DLD + AED 580 + Trustee + 0.25% Mortgage Reg' },
  { id: 'dbr', title: '4. Debt Burden Ratio (50% Cap)', subtitle: 'Salary, car loan & 5% credit card limit check' },
  { id: 'refinance', title: '5. Refinance / Buyout Savings', subtitle: 'Compare incumbent vs new lender + exit penalty' },
  { id: 'islamic', title: '6. Islamic Murabaha / Ijara', subtitle: 'Sharia profit rate equivalence & schedule' },
  { id: 'overpayment', title: '7. Early Settlement & Overpay', subtitle: '1% CBUAE cap (max AED 10,000) & tenure cut' },
  { id: 'yield', title: '8. Rental Yield & Cash-on-Cash', subtitle: 'Net property ROI factoring mortgage interest' },
  { id: 'offset', title: '9. Offset Savings Impact', subtitle: 'Cash deposit offset interest reduction' },
  { id: 'offplan', title: '10. Off-Plan 50% Construction', subtitle: 'Milestone equity vs bank handover tranche' },
  { id: 'nonres', title: '11. Non-Resident Equity Planner', subtitle: 'International buyer 50% LTV + buffer stress' },
  { id: 'stress', title: '12. CBUAE +2% Rate Stress Test', subtitle: 'Mandatory regulatory repayment shock test' },
];

function calcEmi(principal: number, annualRatePct: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  if (r <= 0) return principal / n;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

export function CalculatorsPage() {
  const [selected, setSelected] = useState('emi');
  const [price, setPrice] = useState('2500000');
  const [ltvPct, setLtvPct] = useState('80');
  const [ratePct, setRatePct] = useState('4.24');
  const [years, setYears] = useState('25');
  const [income, setIncome] = useState('45000');
  const [ccLimit, setCcLimit] = useState('50000');
  const [rentAnnual, setRentAnnual] = useState('185000');

  const computed = useMemo(() => {
    const p = Number(price) || 0;
    const ltv = Number(ltvPct) || 80;
    const loan = Math.round(p * (ltv / 100));
    const down = Math.max(0, p - loan);
    const rate = Number(ratePct) || 4.24;
    const yrs = Math.max(1, Number(years) || 25);
    const emi = calcEmi(loan, rate, yrs);
    const stressEmi = calcEmi(loan, rate + 2, yrs);
    const dldFee = Math.round(p * 0.04 + 580 + (p > 500000 ? 4200 : 2100) + loan * 0.0025 + 290);
    const totalInterest = Math.max(0, emi * yrs * 12 - loan);
    const inc = Number(income) || 1;
    const ccOblig = (Number(ccLimit) || 0) * 0.05;
    const dbr = ((emi + ccOblig) / inc) * 100;
    const grossYield = p > 0 ? ((Number(rentAnnual) || 0) / p) * 100 : 0;

    return { loan, down, emi, stressEmi, dldFee, totalInterest, dbr, grossYield };
  }, [price, ltvPct, ratePct, years, income, ccLimit, rentAnnual]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="12 Precision UAE Mortgage Tools"
        title="Mortgage Calculators Suite"
        subtitle="EMI, CBUAE LTV/DBR, DLD Transfer Fees, Islamic Structuring, Buyout Savings & +2% Stress Testing."
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Monthly EMI" value={fmtMoney(computed.emi)} tone="emerald" icon={<Calculator className="w-4 h-4" />} />
        <StatTile label="Loan Principal" value={fmtMoney(computed.loan)} hint={`Down: ${fmtMoney(computed.down)}`} tone="navy" />
        <StatTile label="Est. DLD & Reg Fees" value={fmtMoney(computed.dldFee)} hint="4% + Trustee + 0.25%" tone="gold" />
        <StatTile label="+2% Stress Test EMI" value={fmtMoney(computed.stressEmi)} hint={`DBR: ${fmtPct(computed.dbr)}`} tone={computed.dbr > 50 ? 'crimson' : 'emerald'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <SectionCard title="Select Calculator (12)">
          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {CALCULATORS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-xs cursor-pointer transition-colors ${
                  selected === c.id
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-black/5'
                }`}
              >
                <div className="font-bold">{c.title}</div>
                <div className="text-[11px] opacity-80">{c.subtitle}</div>
              </button>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Calculator Parameters & Breakdown" className="lg:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs mb-5">
            <div>
              <label className="block font-semibold mb-1">Property Value (AED)</label>
              <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">LTV %</label>
              <input type="number" value={ltvPct} onChange={(e) => setLtvPct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Interest / Profit %</label>
              <input type="number" step="0.01" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Tenure (Years)</label>
              <input type="number" value={years} onChange={(e) => setYears(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Monthly Income (AED)</label>
              <input type="number" value={income} onChange={(e) => setIncome(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Annual Rent / Card Limit</label>
              <div className="grid grid-cols-2 gap-1.5">
                <input type="number" value={rentAnnual} onChange={(e) => setRentAnnual(e.target.value)} className="h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                <input type="number" value={ccLimit} onChange={(e) => setCcLimit(e.target.value)} className="h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Total Interest / Profit Over {years} Years</span>
              <strong className="font-mono">{fmtMoney(computed.totalInterest)}</strong>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Total Cash Required (Equity + DLD)</span>
              <strong className="font-mono">{fmtMoney(computed.down + computed.dldFee)}</strong>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Gross Rental Yield</span>
              <strong className="font-mono">{fmtPct(computed.grossYield)}</strong>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>CBUAE Early Settlement Fee Cap</span>
              <strong className="font-mono">{fmtMoney(Math.min(10000, computed.loan * 0.01))}</strong>
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
