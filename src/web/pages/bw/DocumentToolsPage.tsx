import React, { useState } from 'react';
import { FileCheck2 } from 'lucide-react';
import { calculateDldClosingCosts } from '@shared/mortgage/cbuae-math';
import { calcUpfrontCashToClose, type UaeEmirate } from '@shared/mortgage/uae-calculators';
import { fmtMoney } from '../../lib/format';
import { PageHeader, SectionCard } from '../../ui/kit';

export function DocumentToolsPage() {
  const [emirate, setEmirate] = useState<UaeEmirate>('Dubai (DLD)');
  const [propertyValue, setPropertyValue] = useState('2500000');
  const [ltvPct, setLtvPct] = useState('80');

  const price = Number(propertyValue) || 0;
  const ltv = Number(ltvPct) || 80;
  const loan = Math.round((price * ltv) / 100);
  const dldOnly = calculateDldClosingCosts(price, loan);
  const upfront = calcUpfrontCashToClose({
    emirate,
    propertyPriceAed: price,
    ltvPct: ltv,
    processingFeePct: 0.5,
    valuationFeeAed: 3150,
    agencyFeePct: 2,
    feeFinancePct: 0,
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Closing Desk Tools"
        title="Bank & Property Closing Fee Estimator"
        subtitle="Instant DLD / ADM / SRERD Transfer, Trustee Office, Valuation & Mortgage Registration fee sheet."
      />
      <SectionCard title="Emirate Transfer & Closing Breakdown" actions={<FileCheck2 className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs mb-4">
          <div>
            <label className="block font-semibold mb-1">Emirate Land Department</label>
            <select
              value={emirate}
              onChange={(e) => setEmirate(e.target.value as UaeEmirate)}
              className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              <option value="Dubai (DLD)">Dubai (DLD — 4% + AED 580)</option>
              <option value="Abu Dhabi (ADM)">Abu Dhabi (ADM — 2%)</option>
              <option value="Sharjah (SRERD)">Sharjah (SRERD — 4%)</option>
              <option value="Ras Al Khaimah">Ras Al Khaimah (2%)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Purchase Price (AED)</label>
            <input
              type="number"
              value={propertyValue}
              onChange={(e) => setPropertyValue(e.target.value)}
              className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Mortgage LTV %</label>
            <input
              type="number"
              max={85}
              value={ltvPct}
              onChange={(e) => setLtvPct(e.target.value)}
              className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Land Dept Transfer Fee</span><strong className="font-mono">{fmtMoney(upfront.landDeptTransferFeeAed)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Mortgage Registration</span><strong className="font-mono">{fmtMoney(upfront.mortgageRegFeeAed)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Trustee Office (incl. VAT)</span><strong className="font-mono">{fmtMoney(upfront.trusteeFeeAed)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Bank Processing + Val</span><strong className="font-mono">{fmtMoney(upfront.bankProcessingFeeAed + upfront.valuationInclVatAed)}</strong></div>
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between"><span>Agency Fee (2% + VAT)</span><strong className="font-mono">{fmtMoney(upfront.agencyFeeInclVatAed)}</strong></div>
          <div className="p-3 rounded-xl bg-[#0E6954] text-white flex justify-between"><span>Net Upfront Cash Needed</span><strong className="font-mono">{fmtMoney(upfront.netUpfrontCashAed)}</strong></div>
        </div>
        <div className="mt-3 text-[11px] text-[var(--bwos-muted,#516075)]">
          Dubai Standard DLD Estimate (excl. broker agency fee): {fmtMoney(dldOnly.total)} across {fmtMoney(loan)} mortgage principal.
        </div>
      </SectionCard>
    </div>
  );
}
