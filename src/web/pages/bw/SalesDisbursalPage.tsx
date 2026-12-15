import React, { useEffect, useState } from 'react';
import { Landmark, TrendingUp } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtCompactMoney, fmtMoney } from '../../lib/format';
import { PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';

export function SalesDisbursalPage() {
  const [deals, setDeals] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/mortgage_cases?limit=120')
      .then((res) => setDeals(res?.rows || []))
      .catch(() => undefined);
  }, []);

  const disbursed = deals.filter((d) => ['DISBURSED', 'CLIENT_CARE', 'DLD_TRANSFER'].includes(String(d.stage || '').toUpperCase()));
  const totalVol = disbursed.reduce((sum, d) => sum + (Number(d.loan_amount_aed) || 0), 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Disbursal Settlement"
        title="Sales & Disbursal Ledger"
        subtitle="Completed DLD mortgage transfers, disbursed bank volumes & fee invoicing eligibility."
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Disbursed & Transfer Cases" value={disbursed.length} tone="emerald" icon={<Landmark className="w-4 h-4" />} />
        <StatTile label="Disbursed Volume" value={fmtCompactMoney(totalVol)} tone="gold" icon={<TrendingUp className="w-4 h-4" />} />
        <StatTile label="Est. Bank Brokerage (0.85%)" value={fmtCompactMoney(totalVol * 0.0085)} tone="navy" />
      </div>

      <SectionCard title="Closing & Disbursal Queue">
        <div className="space-y-2 text-xs">
          {disbursed.length === 0 ? (
            <div className="py-6 text-center text-[var(--bwos-muted,#5E6B7B)]">No deals in DLD Transfer / Disbursed stages yet.</div>
          ) : (
            disbursed.map((d, i) => (
              <div key={String(d.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div>
                  <div className="font-bold">{String(d.client_name || d.title || 'Mortgage')}</div>
                  <div className="text-[11px] font-mono">{fmtMoney(d.loan_amount_aed || 0)}</div>
                </div>
                <StatusBadge status={d.stage || 'DISBURSED'} />
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
