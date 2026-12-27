import React, { useEffect, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtMoney, fmtPct } from '../../lib/format';
import { usePaged } from '../../components/paging';
import { TH, TR } from '../../components/staff/bits';
import { useLiveMarketRates } from '../../hooks/useLiveMarketRates';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';

interface Pulse {
  communities?: Array<{ id: number; name: string; emirate?: string; avg_price_sqft?: number; gross_yield_pct?: number }>;
}

export function MarketPage() {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const paged = usePaged(pulse?.communities ?? []);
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
      apiGet<Pulse>('/api/bw-ops/market-pulse').catch(() => null),
      refresh(forceSync),
    ]);
    if (p) setPulse(p);
  }

  useEffect(() => {
    apiGet<Pulse>('/api/bw-ops/market-pulse')
      .then(setPulse)
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Bank Rates Today"
        subtitle={`EIBOR of ${effectiveDate || '…'} from the Central Bank of the UAE, its base rate ${baseRate != null ? `${baseRate.toFixed(2)}%` : '—'}, and the best fixed rate of our banks.`}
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
            Get the latest rates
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
      {pulse?.communities?.length ? (
        <SectionCard title="Prices by area" subtitle="Average price per square foot and what a year of rent brings. A guide for the first talk with a client; the bank's valuation decides." noPad>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={`${TH} pl-4`}>Area</th>
                  <th className={TH}>Emirate</th>
                  <th className={`${TH} text-right`}>Price per sq ft</th>
                  <th className={`${TH} text-right pr-4`}>Rent a year</th>
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((c) => (
                  <tr key={c.id} className={TR}>
                    <td className="py-2 pl-4 pr-3 font-semibold">{c.name}</td>
                    <td className="py-2 pr-3">{c.emirate || '—'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{c.avg_price_sqft ? fmtMoney(c.avg_price_sqft) : '—'}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{c.gross_yield_pct ? fmtPct(c.gross_yield_pct, 1) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-3">{paged.pager}</div>
        </SectionCard>
      ) : null}
    </div>
  );
}
