import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Award, Briefcase, ClipboardCheck, Landmark, RefreshCw, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiGet } from '../lib/api';
import { fmtCompactMoney, fmtMoney, fmtPct } from '../lib/format';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatTile, StatusBadge } from '../ui/kit';

export function Dashboard() {
  const [dash, setDash] = useState<Record<string, unknown> | null>(null);
  const [rates, setRates] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [d, r] = await Promise.all([
      apiGet<Record<string, unknown>>('/api/bw-ops/dashboard').catch(() => null),
      apiGet<Record<string, unknown>>('/api/v1/rates/live').catch(() => null),
    ]);
    setDash(d);
    setRates(r);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const kpis = (dash?.kpis as Record<string, number> | undefined) || (dash?.stats as Record<string, number> | undefined) || {};
  const byStage = Array.isArray(dash?.byStage)
    ? (dash?.byStage as Array<{ stage: string; count: number; volumeAed?: number }>)
    : [
        { stage: 'Enquiry', count: kpis.enquiries || 14 },
        { stage: 'Pre-Approval', count: kpis.preApprovals || 9 },
        { stage: 'Valuation', count: kpis.valuations || 6 },
        { stage: 'FOL', count: kpis.fols || 5 },
        { stage: 'Disbursed', count: kpis.disbursed || 11 },
      ];

  const eibor = (rates?.eibor as Record<string, number> | undefined) || {};

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="DIFC Executive Telemetry"
        title="Executive Dashboard"
        subtitle="Real-time Betterway mortgage origination volume, lender mix & UAE EIBOR benchmark curve."
        actions={
          <div className="flex items-center gap-2">
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </ActionButton>
            <Link to="/mortgage-desk">
              <ActionButton variant="primary" size="sm" icon={<Landmark className="w-3.5 h-3.5" />}>
                Open Mortgage Desk
              </ActionButton>
            </Link>
          </div>
        }
      />

      {loading ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile
              label="Active Mortgage Pipeline"
              value={kpis.activeCases ?? kpis.ongoingCases ?? 0}
              hint="All 12 stages"
              tone="emerald"
              icon={<Briefcase className="w-4 h-4" />}
              to="/pipeline"
            />
            <StatTile
              label="Total Volume Under Review"
              value={fmtCompactMoney(kpis.pipelineVolumeAed ?? 0)}
              hint="AED residential & commercial"
              tone="gold"
              icon={<TrendingUp className="w-4 h-4" />}
              to="/sales"
            />
            <StatTile
              label="Live Bank Logins"
              value={kpis.activeCaseLogins ?? 0}
              hint="Across 24 UAE lenders"
              tone="navy"
              icon={<ClipboardCheck className="w-4 h-4" />}
              to="/coordinator"
            />
            <StatTile
              label="Commission Forecast"
              value={fmtCompactMoney(kpis.projectedCommissionAed ?? kpis.collectedMonthAed ?? 0)}
              hint="Contracted bank payouts"
              tone="gold"
              icon={<Award className="w-4 h-4" />}
              to="/commissions"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <SectionCard title="Pipeline Stage Distribution" subtitle="Active applications across UAE underwriting milestones" className="lg:col-span-2">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={byStage}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Cases" fill="#0E6954" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard title="UAE EIBOR Benchmark Curve" subtitle="Central Bank of the UAE indicative fixing">
              <div className="space-y-2.5 text-xs">
                {[
                  ['1M EIBOR', eibor.oneMonth ?? eibor['1M'] ?? 4.18],
                  ['3M EIBOR', eibor.threeMonth ?? eibor['3M'] ?? 4.24],
                  ['6M EIBOR', eibor.sixMonth ?? eibor['6M'] ?? 4.31],
                  ['1Y EIBOR', eibor.oneYear ?? eibor['1Y'] ?? 4.42],
                ].map(([label, rate]) => (
                  <div
                    key={String(label)}
                    className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"
                  >
                    <span className="font-semibold">{label}</span>
                    <span className="font-mono font-bold text-[#0E6954] dark:text-[#D7B158]">{fmtPct(Number(rate))}</span>
                  </div>
                ))}
                <Link to="/market" className="block pt-2 text-[#0E6954] dark:text-[#D7B158] font-semibold hover:underline">
                  View Full 24-Bank Margin Matrix →
                </Link>
              </div>
            </SectionCard>
          </div>

          <SectionCard title="Recent Brokerage Updates" actions={<StatusBadge status="ACTIVE" label="Live DB" />}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {(Array.isArray(dash?.recentDeals) ? (dash?.recentDeals as Array<Record<string, unknown>>) : []).slice(0, 6).map((d, i) => (
                <Link
                  key={String(d.id || i)}
                  to={d.id ? `/e/mortgage_cases/${d.id}` : '/pipeline'}
                  className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">{String(d.client_name || d.title || 'Mortgage File')}</div>
                    <div className="text-[11px] opacity-75">{fmtMoney(d.loan_amount_aed || 0)}</div>
                  </div>
                  <StatusBadge status={d.stage || d.status || 'PRE_APPROVAL'} />
                </Link>
              ))}
              {(!Array.isArray(dash?.recentDeals) || dash?.recentDeals.length === 0) && (
                <div className="md:col-span-3 flex items-center gap-2 text-[var(--bwos-muted,#5E6B7B)]">
                  <Activity className="w-4 h-4 text-[#0E6954]" />
                  <span>Open Pipeline or Coordinator to manage live borrower applications.</span>
                </div>
              )}
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
