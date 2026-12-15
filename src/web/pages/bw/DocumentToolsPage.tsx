import React, { useState } from 'react';
import { FileCheck2 } from 'lucide-react';
import { fmtMoney } from '../../lib/format';
import { PageHeader, SectionCard } from '../../ui/kit';

export function DocumentToolsPage() {
  const [propertyValue, setPropertyValue] = useState('2500000');
  const [loanAmount, setLoanAmount] = useState('2000000');
  const p = Number(propertyValue) || 0;
  const l = Number(loanAmount) || 0;
  const dldTransfer = p * 0.04;
  const mortgageReg = l * 0.0025 + 290;
  const trusteeFee = p >= 500000 ? 4200 : 2100;
  const titleDeedFee = 580;

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Closing Desk Tools" title="Bank & Property Closing Fee Estimator" subtitle="Instant DLD, Trustee Office & Mortgage Registration fee sheet for Dubai property transfers." />
      <SectionCard title="Dubai Transfer Breakdown" actions={<FileCheck2 className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs mb-4">
          <div>
            <label className="block font-semibold mb-1">Purchase Price (AED)</label>
            <input type="number" value={propertyValue} onChange={(e) => setPropertyValue(e.target.value)} className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Mortgage Amount (AED)</label>
            <input type="number" value={loanAmount} onChange={(e) => setLoanAmount(e.target.value)} className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>DLD Transfer Fee (4%)</span><strong className="font-mono">{fmtMoney(dldTransfer)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Mortgage Registration (0.25% + 290)</span><strong className="font-mono">{fmtMoney(mortgageReg)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>DLD Trustee Fee (incl. VAT)</span><strong className="font-mono">{fmtMoney(trusteeFee)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Title Deed Issuance</span><strong className="font-mono">{fmtMoney(titleDeedFee)}</strong></div>
        </div>
      </SectionCard>
    </div>
  );
}
