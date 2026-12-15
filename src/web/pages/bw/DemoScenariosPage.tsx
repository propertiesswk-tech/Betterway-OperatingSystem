import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play, Sparkles } from 'lucide-react';
import { fmtMoney } from '../../lib/format';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

const DEMO_16 = [
  { id: '1', title: 'Expat First Home — Dubai Hills Villa', profile: 'RESIDENT', price: 4200000, salary: 65000, bank: 'Emirates NBD', ltv: 80 },
  { id: '2', title: 'UAE National First Home — Nad Al Sheba', profile: 'UAE_NATIONAL', price: 4800000, salary: 58000, bank: 'ADCB', ltv: 85 },
  { id: '3', title: 'Luxury Villa >5M — Palm Jumeirah', profile: 'RESIDENT', price: 11500000, salary: 145000, bank: 'FAB', ltv: 70 },
  { id: '4', title: 'Non-Resident UK Investor — Marina Gate', profile: 'NON_RESIDENT', price: 2900000, salary: 72000, bank: 'HSBC', ltv: 50 },
  { id: '5', title: 'Self-Employed SME Owner — Business Bay', profile: 'SELF_EMPLOYED', price: 3200000, salary: 80000, bank: 'Mashreq', ltv: 75 },
  { id: '6', title: 'Islamic Ijara Buyout — Arabian Ranches', profile: 'ISLAMIC', price: 5400000, salary: 70000, bank: 'DIB', ltv: 60 },
  { id: '7', title: 'Second Investment Unit — JVC 2BR', profile: 'INVESTMENT', price: 1750000, salary: 35000, bank: 'RAKBank', ltv: 60 },
  { id: '8', title: 'Off-Plan 50% Handover — Creek Harbour', profile: 'OFF_PLAN', price: 2600000, salary: 42000, bank: 'ADIB', ltv: 50 },
  { id: '9', title: 'Credit Card DBR Cleanup Case', profile: 'DBR_REPAIR', price: 2100000, salary: 32000, bank: 'CBD', ltv: 80 },
  { id: '10', title: 'Joint Husband-Wife Income — Town Square', profile: 'JOINT', price: 2800000, salary: 46000, bank: 'Emirates Islamic', ltv: 80 },
  { id: '11', title: 'Golden Visa Equity Release — Downtown', profile: 'EQUITY_RELEASE', price: 6200000, salary: 95000, bank: 'Standard Chartered', ltv: 60 },
  { id: '12', title: 'Rental Income Co-Borrower — JLT', profile: 'RENTAL', price: 1950000, salary: 28000, bank: 'SIB', ltv: 75 },
  { id: '13', title: 'Commercial Office DIFC Gate Village', profile: 'COMMERCIAL', price: 7500000, salary: 130000, bank: 'NBF', ltv: 60 },
  { id: '14', title: 'Non-Resident GCC National — Saadiyat', profile: 'NON_RESIDENT', price: 5100000, salary: 90000, bank: 'FAB', ltv: 60 },
  { id: '15', title: 'Refinance + Rate Reduction Switch', profile: 'BUYOUT', price: 3400000, salary: 52000, bank: 'ADCB', ltv: 75 },
  { id: '16', title: 'Distressed Cash-Buyer Bridge Takeout', profile: 'TAKEOUT', price: 3800000, salary: 64000, bank: 'Emirates NBD', ltv: 80 },
];

export function DemoScenariosPage() {
  const [active, setActive] = useState(DEMO_16[0]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Advisor Simulation Pack"
        title="16 UAE Mortgage Demo Scenarios"
        subtitle="Walk through real Dubai & Abu Dhabi underwriting scenarios during client consultations or staff training."
        actions={
          <Link to="/mortgage-desk">
            <ActionButton variant="primary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />}>
              Open Live Mortgage Desk
            </ActionButton>
          </Link>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {DEMO_16.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(s)}
              className={`text-left p-4 rounded-2xl border cursor-pointer transition-all ${
                active.id === s.id
                  ? 'border-[#0E6954] bg-[#0E6954]/8 shadow-sm'
                  : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-mono font-bold text-[#0E6954]">SCENARIO #{s.id}</span>
                <StatusBadge status="ACTIVE" label={`${s.ltv}% LTV`} />
              </div>
              <div className="text-xs font-bold">{s.title}</div>
              <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] mt-1">
                {fmtMoney(s.price)} • Recommended: {s.bank}
              </div>
            </button>
          ))}
        </div>

        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D7B158]" />
              Scenario #{active.id} Brief
            </span>
          }
          subtitle={active.title}
        >
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Property Value</span>
              <strong className="font-mono">{fmtMoney(active.price)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Monthly Income</span>
              <strong className="font-mono">{fmtMoney(active.salary)}</strong>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Target Financing ({active.ltv}%)</span>
              <strong className="font-mono text-[#0E6954]">{fmtMoney(active.price * (active.ltv / 100))}</strong>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Primary UAE Lender Fit</span>
              <strong>{active.bank}</strong>
            </div>
            <Link to="/mortgage-desk" className="block pt-2">
              <ActionButton variant="primary" size="md" className="w-full" icon={<Play className="w-3.5 h-3.5" />}>
                Run in Mortgage Desk
              </ActionButton>
            </Link>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
