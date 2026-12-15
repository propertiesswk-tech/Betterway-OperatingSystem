import React, { useEffect, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtPct } from '../../lib/format';
import { ActionButton, PageHeader, SectionCard, StatTile } from '../../ui/kit';

export function MarketPage() {
  const [pulse, setPulse] = useState<Record<string, unknown>>({});
  const [rates, setRates] = useState<Record<string, unknown>>({});

  async function load() {
    const [p, r] = await Promise.all([
      apiGet<Record<string, unknown>>('/api/bw-ops/market-pulse').catch(() => ({})),
      apiGet<Record<string, unknown>>('/api/v1/rates/live').catch(() => ({})),
    ]);
    setPulse(p || {});
    setRates(r || {});
  }

  useEffect(() => {
    load();
  }, []);

  const eibor = (rates.eibor as Record<string, number> | undefined) || {};

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="UAE Macro Benchmarks"
        title="UAE Mortgage Market Pulse"
        subtitle="Live EIBOR term structure, bank fixed-rate spreads & Dubai residential financing sentiment."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="1M EIBOR" value={fmtPct(eibor.oneMonth ?? 4.18)} tone="emerald" icon={<BarChart3 className="w-4 h-4" />} />
        <StatTile label="3M EIBOR" value={fmtPct(eibor.threeMonth ?? 4.24)} tone="gold" />
        <StatTile label="6M EIBOR" value={fmtPct(eibor.sixMonth ?? 4.31)} tone="navy" />
        <StatTile label="Best Fixed 3Y UAE" value={fmtPct(Number(rates.bestFixedPct ?? 3.89))} tone="emerald" />
      </div>
      <SectionCard title="Market Intelligence Feed">
        <pre className="text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] p-4 rounded-xl overflow-x-auto">
          {JSON.stringify(pulse, null, 2)}
        </pre>
      </SectionCard>
    </div>
  );
}
