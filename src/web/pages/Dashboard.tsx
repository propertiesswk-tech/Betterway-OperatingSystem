import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Award, Briefcase, ClipboardCheck, Landmark, RefreshCw, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PIPELINE_STAGES } from '@shared/mortgage/workflow';
import { apiGet } from '../lib/api';
import { fmtCompactMoney, fmtMoney, fmtPct } from '../lib/format';
import { useLiveMarketRates } from '../hooks/useLiveMarketRates';
import { EditableUiBlock, useUiCustomiser } from '../context/UiCustomiserContext';
import { CustomSectionBlocks } from '../components/office/CustomSectionBlocks';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatTile, StatusBadge } from '../ui/kit';
import { isLiveReload, useLiveReload } from '../lib/live';

interface DashboardTelemetry {
  totalCases?: number;
  activeCaseLogins?: number;
  totalValuations?: number;
  pendingFol?: number;
  pendingNoc?: number;
  stages?: Record<string, { count: number; loanVolumeAed: number }>;
}

export function Dashboard() {
  const { config } = useUiCustomiser();
  const { eibor1m, eibor3m, eibor6m, eibor1y, effectiveDate, refresh: refreshRates } = useLiveMarketRates();
  const [dash, setDash] = useState<DashboardTelemetry | null>(null);
  const [recentCases, setRecentCases] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    const [d, c] = await Promise.all([
      apiGet<DashboardTelemetry>('/api/bw-ops/dashboard').catch(() => null),
      apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/mortgage_cases?limit=6').catch(() => null),
      refreshRates(false),
    ]);
    setDash(d);
    setRecentCases(Array.isArray(c?.rows) ? c.rows : []);
    setLoading(false);
  }, [refreshRates]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['cases', 'leads', 'tasks', 'finance']);

  const byStage = useMemo(() => {
    const stagesMap = dash?.stages || {};
    return PIPELINE_STAGES.map((st) => ({
      stage: st.shortLabel,
      count: stagesMap[st.code]?.count ?? 0,
      volumeAed: stagesMap[st.code]?.loanVolumeAed ?? 0,
    }));
  }, [dash]);

  const totalVolumeAed = useMemo(() => {
    const stagesMap = dash?.stages || {};
    return Object.values(stagesMap).reduce((sum, s) => sum + Number(s?.loanVolumeAed || 0), 0);
  }, [dash]);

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
          <EditableUiBlock id="dashboard-kpis" defaultTitle="Executive Dashboard KPI Strip">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatTile
                label="Active Mortgage Cases"
                value={dash?.totalCases ?? 0}
                hint={`${dash?.totalValuations ?? 0} valuations logged`}
                tone="emerald"
                icon={<Briefcase className="w-4 h-4" />}
                to="/pipeline"
              />
              <StatTile
                label="Total Volume Under Review"
                value={fmtCompactMoney(totalVolumeAed)}
                hint="Live 12-stage portfolio"
                tone="gold"
                icon={<TrendingUp className="w-4 h-4" />}
                to="/sales"
              />
              <StatTile
                label="Live Bank Logins"
                value={dash?.activeCaseLogins ?? 0}
                hint="Across 24 UAE lenders"
                tone="navy"
                icon={<ClipboardCheck className="w-4 h-4" />}
                to="/coordinator"
              />
              <StatTile
                label="Pending FOL & NOC"
                value={`${dash?.pendingFol ?? 0} / ${dash?.pendingNoc ?? 0}`}
                hint="FOLs pending • NOCs pending"
                tone="gold"
                icon={<Award className="w-4 h-4" />}
                to="/sales-disbursal"
              />
            </div>
          </EditableUiBlock>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <EditableUiBlock
              id="dashboard-pipeline-chart"
              defaultTitle="12-Stage Pipeline Distribution"
              defaultSubtitle="Live database case distribution across UAE underwriting milestones"
              className="lg:col-span-2"
            >
              {({ title, subtitle }) => (
                <SectionCard title={title} subtitle={subtitle}>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={byStage}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="count" name="Cases" fill="#0E6954" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </SectionCard>
              )}
            </EditableUiBlock>

            {config.showEiborTicker && (
              <EditableUiBlock
                id="dashboard-eibor-curve"
                defaultTitle="UAE EIBOR Benchmark Curve"
                defaultSubtitle={effectiveDate ? `Central Bank of the UAE fixing (${effectiveDate})` : 'Central Bank of the UAE live fixing'}
              >
                {({ title, subtitle }) => (
                  <SectionCard title={title} subtitle={subtitle}>
                    <div className="space-y-2.5 text-xs">
                      {[
                        ['1M EIBOR', eibor1m],
                        ['3M EIBOR', eibor3m],
                        ['6M EIBOR', eibor6m],
                        ['1Y EIBOR', eibor1y],
                      ].map(([label, rate]) => (
                        <div
                          key={String(label)}
                          className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]"
                        >
                          <span className="font-semibold">{label}</span>
                          <span className="font-mono font-bold text-[#0E6954] dark:text-[#D7B158]">
                            {typeof rate === 'number' ? fmtPct(rate, 4) : '—'}
                          </span>
                        </div>
                      ))}
                      <Link to="/market" className="block pt-2 text-[#0E6954] dark:text-[#D7B158] font-semibold hover:underline">
                        View Full 24-Bank Margin Matrix →
                      </Link>
                    </div>
                  </SectionCard>
                )}
              </EditableUiBlock>
            )}
          </div>

          <EditableUiBlock id="dashboard-recent-cases" defaultTitle="Recent Brokerage Cases">
            {({ title }) => (
              <SectionCard title={title} actions={<StatusBadge status="ACTIVE" label="Live DB" />}>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  {recentCases.slice(0, 6).map((d, i) => (
                    <Link
                      key={String(d.id || i)}
                      to={d.id ? `/e/mortgage_cases/${d.id}` : '/pipeline'}
                      className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{String(d.client_name || d.case_number || d.title || 'Mortgage File')}</div>
                        <div className="text-[11px] opacity-75">{fmtMoney(Number(d.loan_amount_aed || 0) || 0)}</div>
                      </div>
                      <StatusBadge status={d.stage || d.status || '01_ENQUIRY'} />
                    </Link>
                  ))}
                  {recentCases.length === 0 && (
                    <div className="md:col-span-3 flex items-center gap-2 text-[var(--bwos-muted,#516075)]">
                      <Activity className="w-4 h-4 text-[#0E6954]" />
                      <span>Open Pipeline or Coordinator to manage live borrower applications.</span>
                    </div>
                  )}
                </div>
              </SectionCard>
            )}
          </EditableUiBlock>

          <CustomSectionBlocks scope="executive-dashboard" compact />
        </>
      )}
    </div>
  );
}
