import React, { useEffect, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtPct } from '../../lib/format';
import { useLiveMarketRates } from '../../hooks/useLiveMarketRates';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';

export function MarketPage() {
  const [pulse, setPulse] = useState<Record<string, unknown>>({});
  const {
    data: liveRates,
    syncing,
    refresh,
    eibor1m,
    eibor3m,
    eibor6m,
    baseRate,
    effectiveDate,
    isLive,
    sourceKind,
  } = useLiveMarketRates();

  async function load(forceSync = false) {
    const [p] = await Promise.all([
      apiGet<Record<string, unknown>>('/api/bw-ops/market-pulse').catch(() => ({})),
      refresh(forceSync),
    ]);
    setPulse(p || {});
  }

  useEffect(() => {
    apiGet<Record<string, unknown>>('/api/bw-ops/market-pulse')
      .then((p) => setPulse(p || {}))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="UAE Macro Benchmarks"
        title="UAE Mortgage Market Pulse"
        subtitle={`Live CBUAE EIBOR term structure (${effectiveDate || 'Syncing…'}), CBUAE Base ${baseRate != null ? `${baseRate.toFixed(2)}%` : '—'} & 24-bank fixed/revert spreads.`}
        badge={
          <StatusBadge
            status={sourceKind === 'ADMIN_OVERRIDE' ? 'PENDING' : 'ACTIVE'}
            label={sourceKind === 'ADMIN_OVERRIDE' ? 'Admin Override' : isLive ? 'LIVE CBUAE' : 'Synced'}
          />
        }
        actions={
          <ActionButton
            variant="secondary"
            size="sm"
            loading={syncing}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => load(true)}
          >
            Sync Live CBUAE
          </ActionButton>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="1M EIBOR" value={eibor1m != null ? fmtPct(eibor1m, 4) : '—'} tone="emerald" icon={<BarChart3 className="w-4 h-4" />} />
        <StatTile label="3M EIBOR" value={eibor3m != null ? fmtPct(eibor3m, 4) : '—'} hint={effectiveDate || undefined} tone="gold" />
        <StatTile label="6M EIBOR" value={eibor6m != null ? fmtPct(eibor6m, 4) : '—'} tone="navy" />
        <StatTile
          label="Best Fixed 3Y UAE"
          value={liveRates?.bestFixedPct != null ? fmtPct(Number(liveRates.bestFixedPct), 2) : '—'}
          hint={liveRates?.banks?.length ? `${liveRates.banks.length} UAE panel lenders` : undefined}
          tone="emerald"
        />
      </div>
      <SectionCard title="Market Intelligence Feed">
        <pre className="text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] p-4 rounded-xl overflow-x-auto">
          {JSON.stringify(pulse, null, 2)}
        </pre>
      </SectionCard>
    </div>
  );
}
