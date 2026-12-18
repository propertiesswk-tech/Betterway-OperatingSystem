import React from 'react';
import { ArrowRight, Banknote, CircleDollarSign, Hourglass, Landmark, Sparkles, Trophy } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { InsightPeriod, PartnerInsights, PartnerSession, PortalView } from './types';
import { aed, Card, CopyField, EmptyNote, GoldButton, LoadState, PayoutPill, PP, SectionTitle, StageTracker, StatTile, shortDate, usePortalData } from './ui';

const PERIODS: Array<{ id: InsightPeriod; label: string; note: string }> = [
  { id: 'ytd', label: 'Year to date', note: 'All figures are year to date.' },
  { id: '12m', label: 'Last 12 months', note: 'All figures cover the last 12 months.' },
  { id: 'all', label: 'All time', note: 'All figures cover your whole history with Betterway.' },
];

function monthLabel(m: string): string {
  const d = new Date(`${m}-01T00:00:00Z`);
  return d.toLocaleDateString('en-AE', { month: 'short', timeZone: 'UTC' });
}

function greeting(): string {
  const h = Number(new Date().toLocaleString('en-AE', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dubai' }));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function ChartTip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-white px-3 py-2 text-[12.5px] shadow-md" style={{ borderColor: PP.line, color: PP.ink }}>
      {label && <p className="mb-1 font-semibold">{label}</p>}
      {payload.map(p => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
          <span style={{ color: PP.muted }}>{p.name}</span>
          <span className="ml-auto font-semibold tabular-nums">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

export function DashboardView({
  session,
  period,
  onPeriod,
  onNavigate,
  onRefer,
}: {
  session: PartnerSession;
  period: InsightPeriod;
  onPeriod: (p: InsightPeriod) => void;
  onNavigate: (v: PortalView) => void;
  onRefer: () => void;
}) {
  const { data, error, loading, reload } = usePortalData<PartnerInsights>(`/api/v1/partner-portal/dashboard?period=${period}`);
  const firstName = String(session.partner.contactName || '').split(/\s+/)[0] || 'partner';
  const periodNote = PERIODS.find(p => p.id === period)?.note;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: PP.ink }}>
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-[14px]" style={{ color: PP.muted }}>{periodNote}</p>
        </div>
        <div className="inline-flex rounded-xl border bg-white p-1" style={{ borderColor: PP.line }} role="radiogroup" aria-label="Period">
          {PERIODS.map(p => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={period === p.id}
              onClick={() => onPeriod(p.id)}
              className="rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
              style={period === p.id ? { background: PP.navy, color: '#fff' } : { color: PP.body }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      {data && (
        <>
          {data.distribution.total === 0 && data.revenue.paidAed === 0 && (
            <FirstSteps session={session} onRefer={onRefer} />
          )}

          <section className="space-y-4">
            <SectionTitle title="Revenue" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Paid to you" value={aed(data.revenue.paidAed)} icon={<Banknote className="h-4 w-4" />} accent hint="Payouts completed in this period" />
              <StatTile label="Being processed" value={aed(data.revenue.processingAed)} icon={<Hourglass className="h-4 w-4" />} hint="Approved and on the way" />
              <StatTile
                label="Expected"
                value={aed(data.revenue.expectedAed)}
                icon={<CircleDollarSign className="h-4 w-4" />}
                hint={
                  data.revenue.expectedUnknownCount
                    ? `Plus ${data.revenue.expectedUnknownCount} loan${data.revenue.expectedUnknownCount > 1 ? 's' : ''} waiting for the bank to confirm our fee`
                    : 'From disbursed loans not yet paid'
                }
              />
              <StatTile label="Loan volume (GMV)" value={aed(data.revenue.gmvAed, { compact: true })} icon={<Landmark className="h-4 w-4" />} hint={`${data.keyMetrics.disbursedCases} disbursed loan${data.keyMetrics.disbursedCases === 1 ? '' : 's'}`} />
            </div>

            {data.tier && <TierCard tier={data.tier} />}

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
              <Card title="Case distribution" subtitle={`${data.distribution.total} client${data.distribution.total === 1 ? '' : 's'} in this period`} className="xl:col-span-3">
                <Distribution data={data} />
              </Card>
              {data.byBank ? (
                <Card title="By bank" subtitle="Disbursed loans and paid payouts" className="xl:col-span-2" padded={false}>
                  <BankTable rows={data.byBank} />
                </Card>
              ) : (
                <Card title="By month" subtitle="Disbursed loan volume and payouts" className="xl:col-span-2" padded={false}>
                  <MonthTable months={data.months} />
                </Card>
              )}
            </div>
          </section>

          <section className="space-y-4">
            <SectionTitle title="Conversion" />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
              <Card title="Referred and disbursed by month" className="xl:col-span-3">
                <MonthlyBars months={data.months} />
              </Card>
              <Card title="Key metrics" className="xl:col-span-2">
                <Funnel funnel={data.funnel} />
                <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4" style={{ borderColor: PP.line }}>
                  <Metric label="Clients referred" value={String(data.keyMetrics.clientsReferred)} />
                  <Metric label="Active cases" value={String(data.keyMetrics.activeCases)} />
                  <Metric label="Conversion" value={`${data.keyMetrics.conversionPct}%`} />
                  <Metric label="Avg. days to disbursal" value={data.keyMetrics.avgDaysToDisbursal === null ? '—' : String(data.keyMetrics.avgDaysToDisbursal)} />
                  <Metric label="Average loan" value={aed(data.keyMetrics.avgLoanAed, { compact: true })} />
                  <Metric label="Disbursed" value={String(data.keyMetrics.disbursedCases)} />
                </dl>
              </Card>
            </div>
          </section>

          {data.recent.length > 0 && session.features.clients && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <SectionTitle title="Latest client activity" />
                <button type="button" onClick={() => onNavigate('clients')} className="inline-flex items-center gap-1 text-[13.5px] font-semibold" style={{ color: PP.goldText }}>
                  All clients <ArrowRight className="h-4 w-4" />
                </button>
              </div>
              <Card padded={false}>
                <ul className="divide-y" style={{ borderColor: PP.line }}>
                  {data.recent.map(c => (
                    <li key={c.ref} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[1.2fr_2fr_auto] sm:items-center" style={{ borderColor: PP.line }}>
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold" style={{ color: PP.ink }}>{c.clientFirstName}</p>
                        <p className="text-[12px]" style={{ color: PP.muted }}>{c.ref} · updated {shortDate(c.updatedAt)}</p>
                      </div>
                      <div>
                        <StageTracker milestoneKey={c.milestoneKey} />
                      </div>
                      <div className="sm:text-right">
                        <PayoutPill state={c.payoutState} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[12.5px]" style={{ color: PP.muted }}>{label}</dt>
      <dd className="text-[17px] font-semibold tabular-nums" style={{ color: PP.ink }}>{value}</dd>
    </div>
  );
}

function FirstSteps({ session, onRefer }: { session: PartnerSession; onRefer: () => void }) {
  return (
    <div className="overflow-hidden rounded-2xl" style={{ background: PP.navy }}>
      <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: PP.gold }}>
            <Sparkles className="h-4 w-4" /> Welcome to Betterway
          </p>
          <h2 className="mt-2 text-[22px] font-semibold text-white">Refer your first client in under a minute</h2>
          <ol className="mt-4 space-y-2 text-[14px]" style={{ color: '#C2CCD9' }}>
            <li>1. Share the client's name and number, with their permission.</li>
            <li>2. A Betterway adviser calls them and handles the bank work.</li>
            <li>3. Follow every step here and get paid when the loan is disbursed.</li>
          </ol>
          <GoldButton onClick={onRefer} className="mt-5">Refer a client</GoldButton>
        </div>
        {session.clientLink && (
          <div className="rounded-xl p-4" style={{ background: PP.navyRaised, border: `1px solid ${PP.navyLine}` }}>
            <p className="text-[13px] font-medium text-white">Or share your personal link</p>
            <p className="mb-3 mt-1 text-[12.5px]" style={{ color: '#C2CCD9' }}>Clients who apply through it are linked to you automatically.</p>
            <div className="[&_input]:bg-white [&_p]:text-[#C2CCD9]">
              <CopyField label="Your client link" value={session.clientLink} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TierCard({ tier }: { tier: NonNullable<PartnerInsights['tier']> }) {
  const pct = Math.min(100, Math.round((tier.disbursedThisYear / Math.max(1, tier.target)) * 100));
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-white p-5 sm:flex-row sm:items-center" style={{ borderColor: PP.line }}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ background: PP.goldTint, color: PP.goldText }}>
        <Trophy className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold" style={{ color: PP.ink }}>
          {tier.reached
            ? `Bonus tier reached: +${tier.extraSplitPct}% on your payouts this year`
            : `${tier.remaining} more disbursed loan${tier.remaining === 1 ? '' : 's'} this year unlocks +${tier.extraSplitPct}%`}
        </p>
        <div className="mt-2 h-2 rounded-full" style={{ background: PP.track }} role="progressbar" aria-valuemin={0} aria-valuemax={tier.target} aria-valuenow={tier.disbursedThisYear}>
          <div className="h-2 rounded-full" style={{ width: `${pct}%`, background: tier.reached ? PP.good : PP.gold }} />
        </div>
      </div>
      <p className="text-[13px] tabular-nums" style={{ color: PP.muted }}>
        {tier.disbursedThisYear} of {tier.target}
      </p>
    </div>
  );
}

function Distribution({ data }: { data: PartnerInsights }) {
  const buckets = data.distribution.buckets;
  const colorFor = (key: string, i: number) => (key === 'closed' ? PP.closed : PP.stageRamp[i] ?? PP.series1);
  const slices = buckets.map((b, i) => ({ ...b, fill: colorFor(b.key, i) })).filter(b => b.count > 0);
  return (
    <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-[200px_1fr]">
      <div className="relative mx-auto h-[200px] w-[200px]">
        {slices.length ? (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={slices} dataKey="count" nameKey="label" innerRadius={64} outerRadius={92} paddingAngle={slices.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                {slices.map(s => (
                  <Cell key={s.key} fill={s.fill} />
                ))}
              </Pie>
              <Tooltip content={<ChartTip />} />
            </PieChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full w-full rounded-full border-[28px]" style={{ borderColor: PP.track }} />
        )}
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-[12px]" style={{ color: PP.muted }}>Total cases</p>
            <p className="text-[28px] font-semibold tabular-nums" style={{ color: PP.ink }}>{data.distribution.total}</p>
          </div>
        </div>
      </div>
      <table className="w-full text-[13.5px]">
        <thead>
          <tr style={{ color: PP.muted }}>
            <th className="pb-2 text-left font-medium">Status</th>
            <th className="pb-2 text-right font-medium">Cases</th>
            <th className="pb-2 text-right font-medium">%</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b, i) => (
            <tr key={b.key} className="border-t" style={{ borderColor: PP.line }}>
              <td className="py-2">
                <span className="inline-flex items-center gap-2" style={{ color: PP.body }}>
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(b.key, i) }} aria-hidden />
                  {b.label}
                </span>
              </td>
              <td className="py-2 text-right tabular-nums" style={{ color: PP.ink }}>{b.count}</td>
              <td className="py-2 text-right tabular-nums" style={{ color: PP.muted }}>{b.pct}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BankTable({ rows }: { rows: NonNullable<PartnerInsights['byBank']> }) {
  if (!rows.length) return <div className="p-5"><EmptyNote title="No disbursed loans yet">Banks appear here once a loan is disbursed.</EmptyNote></div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <thead>
          <tr style={{ color: PP.muted }}>
            <th className="px-5 pb-2 pt-4 text-left font-medium">Bank</th>
            <th className="whitespace-nowrap px-3 pb-2 pt-4 text-right font-medium">GMV</th>
            <th className="whitespace-nowrap px-5 pb-2 pt-4 text-right font-medium">Paid to you</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.bank} className="border-t" style={{ borderColor: PP.line }}>
              <td className="px-5 py-2.5" style={{ color: PP.body }}>
                {r.bank}
                <span className="block text-[12px]" style={{ color: PP.muted }}>{r.cases} loan{r.cases === 1 ? '' : 's'}</span>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums" style={{ color: PP.ink }}>{aed(r.gmvAed, { compact: true })}</td>
              <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums" style={{ color: PP.ink }}>{aed(r.payoutsAed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MonthTable({ months }: { months: PartnerInsights['months'] }) {
  const rows = [...months].reverse().filter(m => m.disbursed || m.paidAed || m.referred).slice(0, 8);
  if (!rows.length) return <div className="p-5"><EmptyNote title="Nothing here yet">Monthly totals appear after your first referral.</EmptyNote></div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <thead>
          <tr style={{ color: PP.muted }}>
            <th className="px-5 pb-2 pt-4 text-left font-medium">Month</th>
            <th className="px-3 pb-2 pt-4 text-right font-medium">GMV</th>
            <th className="px-5 pb-2 pt-4 text-right font-medium">Paid to you</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(m => (
            <tr key={m.month} className="border-t" style={{ borderColor: PP.line }}>
              <td className="px-5 py-2.5" style={{ color: PP.body }}>
                {monthLabel(m.month)} {m.month.slice(0, 4)}
                <span style={{ color: PP.muted }}> · {m.disbursed} disbursed</span>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums" style={{ color: PP.ink }}>{aed(m.gmvAed, { compact: true })}</td>
              <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums" style={{ color: PP.ink }}>{aed(m.paidAed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MonthlyBars({ months }: { months: PartnerInsights['months'] }) {
  const chart = months.map(m => ({ name: monthLabel(m.month), Referred: m.referred, Disbursed: m.disbursed }));
  const empty = chart.every(c => !c.Referred && !c.Disbursed);
  return (
    <div>
      <div className="mb-3 flex gap-4 text-[12.5px]" style={{ color: PP.body }}>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: PP.series1 }} />Referred</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: PP.series2 }} />Disbursed</span>
      </div>
      <div className="h-[240px]">
        {empty ? (
          <EmptyNote title="No referrals in this period">Bars appear here month by month as you refer clients.</EmptyNote>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart} barGap={2} barCategoryGap="28%" margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke={PP.track} />
              <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: PP.muted, fontSize: 12 }} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: PP.muted, fontSize: 12 }} />
              <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(47,94,158,0.06)' }} />
              <Bar dataKey="Referred" fill={PP.series1} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              <Bar dataKey="Disbursed" fill={PP.series2} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function Funnel({ funnel }: { funnel: PartnerInsights['funnel'] }) {
  const steps = [
    { label: 'Referred', value: funnel.referred },
    { label: 'Sent to a bank', value: funnel.submitted },
    { label: 'Approved', value: funnel.approved },
    { label: 'Disbursed', value: funnel.disbursed },
  ];
  const max = Math.max(1, funnel.referred);
  return (
    <ul className="space-y-2.5" aria-label="Conversion by cases">
      {steps.map(s => (
        <li key={s.label}>
          <div className="mb-1 flex justify-between text-[13px]">
            <span style={{ color: PP.body }}>{s.label}</span>
            <span className="tabular-nums" style={{ color: PP.ink }}>
              {s.value}
              <span style={{ color: PP.muted }}> · {Math.round((s.value / max) * 100)}%</span>
            </span>
          </div>
          <div className="h-2 rounded-full" style={{ background: PP.track }}>
            <div className="h-2 rounded-full" style={{ width: `${(s.value / max) * 100}%`, background: PP.series1 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
