import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play, Sparkles } from 'lucide-react';
import { DEMO_MORTGAGE_SCENARIOS, getDemoScenarioStats, type DemoMortgageScenario } from '@shared/mortgage/demo-scenarios-catalog';
import { fmtCompactMoney, fmtMoney, fmtPct } from '../../lib/format';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';

export function DemoScenariosPage() {
  const [filter, setFilter] = useState<'ALL' | 'WIN' | 'IN_PROGRESS_RESCUE' | 'LOSS'>('ALL');
  const [active, setActive] = useState<DemoMortgageScenario>(DEMO_MORTGAGE_SCENARIOS[0]!);
  const stats = useMemo(() => getDemoScenarioStats(), []);

  const list = useMemo(() => {
    if (filter === 'ALL') return DEMO_MORTGAGE_SCENARIOS;
    return DEMO_MORTGAGE_SCENARIOS.filter((s) => s.outcome === filter);
  }, [filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Advisor Simulation Pack"
        title="16 UAE Mortgage Demo Scenarios"
        subtitle="Real Dubai & Abu Dhabi underwriting scenarios across salaried, SME, non-resident, buyout rescues & cancellation lessons."
        actions={
          <Link to="/mortgage-desk">
            <ActionButton variant="primary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />}>
              Open Live Mortgage Desk
            </ActionButton>
          </Link>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Catalog Scenarios" value={stats.totalScenarios} hint={`${stats.winsCount} Wins • ${stats.rescuesCount} Rescues • ${stats.lossesCount} Losses`} tone="navy" />
        <StatTile label="Won Disbursal Volume" value={fmtCompactMoney(stats.totalWonVolumeAed)} tone="emerald" />
        <StatTile label="Active Rescue Pipeline" value={fmtCompactMoney(stats.activePipelineVolumeAed)} tone="amber" />
        <StatTile label="Bank Commission Realized" value={fmtCompactMoney(stats.totalCommissionAed)} tone="gold" />
      </div>

      <TabsBar
        value={filter}
        onChange={setFilter}
        tabs={[
          { id: 'ALL', label: 'All Scenarios', count: DEMO_MORTGAGE_SCENARIOS.length },
          { id: 'WIN', label: 'Wins', count: stats.winsCount },
          { id: 'IN_PROGRESS_RESCUE', label: 'In-Progress Rescues', count: stats.rescuesCount },
          { id: 'LOSS', label: 'Loss Lessons', count: stats.lossesCount },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {list.map((s) => (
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
              <div className="flex items-center justify-between mb-1 gap-2">
                <span className="text-[10px] font-mono font-bold text-[#0E6954]">{s.refCode}</span>
                <StatusBadge status={s.outcome === 'WIN' ? 'APPROVED' : s.outcome === 'LOSS' ? 'REJECTED' : 'PENDING'} label={s.outcomeBadge} />
              </div>
              <div className="text-xs font-bold">{s.title}</div>
              <div className="text-[11px] text-[var(--bwos-muted,#516075)] mt-1">
                {fmtMoney(s.loanAmountAed)} @ {fmtPct(s.ratePct)} • {s.bankName}
              </div>
            </button>
          ))}
        </div>

        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D7B158]" />
              {active.refCode} Dossier Brief
            </span>
          }
          subtitle={`${active.borrowerName}${active.coBorrowerName ? ` + ${active.coBorrowerName}` : ''} • ${active.community}`}
        >
          <div className="space-y-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Property / Loan ({active.ltvPct}%)</span>
              <strong className="font-mono">{fmtMoney(active.propertyValueAed)} / {fmtMoney(active.loanAmountAed)}</strong>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>DBR Improvement</span>
              <strong className="font-mono">{fmtPct(active.dbrBeforePct)} → {fmtPct(active.dbrAfterPct)}</strong>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Bank & Product</span>
              <strong>{active.bankName} ({active.productRateLabel})</strong>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
              <div className="font-bold text-[#0E6954]">What Happened</div>
              <p className="leading-relaxed opacity-85">{active.whatHappened}</p>
              <div className="font-bold text-[#0E6954] pt-1">How Betterway Handled It</div>
              <p className="leading-relaxed opacity-85">{active.howBetterwayHandledIt}</p>
              <div className="font-bold text-[#8F6B17] dark:text-[#D7B158] pt-1">CBUAE Rule / Key Lesson</div>
              <p className="leading-relaxed opacity-85">{active.keyLesson} ({active.cbuaeRuleApplied})</p>
            </div>
            <Link to="/mortgage-desk" className="block pt-2">
              <ActionButton variant="primary" size="md" className="w-full" icon={<Play className="w-3.5 h-3.5" />}>
                Simulate in Mortgage Desk
              </ActionButton>
            </Link>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
