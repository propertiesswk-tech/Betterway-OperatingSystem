import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Eye,
  FileWarning,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { DEMO_MORTGAGE_SCENARIOS, getDemoScenarioStats, type DemoMortgageScenario } from '@shared/mortgage/demo-scenarios-catalog';
import { fmtCompactMoney, fmtMoney, fmtPct } from '../../lib/format';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

function buildMortgageDeskLaunchUrl(s: DemoMortgageScenario): string {
  const residency =
    s.borrowerProfile === 'uae_national'
      ? 'uae_national'
      : s.borrowerProfile === 'non_resident'
        ? 'non_resident'
        : 'expat_resident';
  const employment = s.borrowerProfile === 'self_employed' || s.borrowerProfile === 'commercial' ? 'self_employed' : 'salaried';
  const params = new URLSearchParams({
    scenario: s.refCode,
    clientName: s.borrowerName,
    propertyValue: String(s.propertyValueAed),
    salary: String(s.monthlyIncomeAed),
    residency,
    employment,
    tenure: String(s.tenureYears || 25),
  });
  return `/mortgage-desk?${params.toString()}`;
}

export function DemoScenariosPage() {
  const [filter, setFilter] = useState<'ALL' | 'WIN' | 'IN_PROGRESS_RESCUE' | 'LOSS'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQ, setSearchQ] = useState('');
  const [active, setActive] = useState<DemoMortgageScenario>(DEMO_MORTGAGE_SCENARIOS[0]!);
  const [modalScenario, setModalScenario] = useState<DemoMortgageScenario | null>(null);
  const stats = useMemo(() => getDemoScenarioStats(), []);

  const categories = useMemo(() => {
    const uniq = new Set(DEMO_MORTGAGE_SCENARIOS.map((s) => s.borrowerProfile));
    return ['ALL', ...Array.from(uniq)];
  }, []);

  const list = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return DEMO_MORTGAGE_SCENARIOS.filter((s) => {
      if (filter !== 'ALL' && s.outcome !== filter) return false;
      if (categoryFilter !== 'ALL' && s.borrowerProfile !== categoryFilter) return false;
      if (!q) return true;
      return [
        s.refCode,
        s.title,
        s.nicheCategory,
        s.borrowerName,
        s.community,
        s.project,
        s.bankName,
        s.cbuaeRuleApplied,
        s.whatHappened,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [filter, categoryFilter, searchQ]);

  const activeAdvisorPayout = Math.round(active.commissionAed * 0.5);

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Advisor Simulation Pack · 16 Dubai Mortgage Blueprints"
        title="16 UAE Mortgage Demo Scenarios"
        subtitle="Real Dubai & Abu Dhabi underwriting scenarios across salaried, SME, non-resident, buyout rescues & cancellation lessons — launch any scenario directly into the Live Eligibility & Bank Offers."
        actions={
          <Link to={buildMortgageDeskLaunchUrl(active)}>
            <ActionButton variant="primary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />}>
              Open the chosen one in Eligibility & Bank Offers
            </ActionButton>
          </Link>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Catalog Scenarios" value={stats.totalScenarios} hint={`${stats.winsCount} Wins · ${stats.rescuesCount} Rescues · ${stats.lossesCount} Losses`} tone="navy" />
        <MetricTile label="Won Disbursal Volume" value={fmtCompactMoney(stats.totalWonVolumeAed)} hint="Verified closed volume" tone="emerald" />
        <MetricTile label="Active Rescue Pipeline" value={fmtCompactMoney(stats.activePipelineVolumeAed)} hint="Bank revert remediation" tone="gold" />
        <MetricTile label="Bank Commission Realized" value={fmtCompactMoney(stats.totalCommissionAed)} hint="50/50 Advisor Split eligible" tone="default" />
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabRail
          layoutIdPrefix="demo-outcome-tabs"
          value={filter}
          onChange={setFilter}
          tabs={[
            { id: 'ALL', label: 'All Scenarios', count: DEMO_MORTGAGE_SCENARIOS.length },
            { id: 'WIN', label: 'Wins', count: stats.winsCount },
            { id: 'IN_PROGRESS_RESCUE', label: 'In-Progress Rescues', count: stats.rescuesCount },
            { id: 'LOSS', label: 'Loss Lessons', count: stats.lossesCount },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by borrower category"
            className="h-9 px-3 rounded-xl text-xs font-semibold bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'ALL' ? 'All Categories' : cat.replace(/_/g, ' ').toUpperCase()}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search bank, community, niche…"
              className="h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {list.map((s) => {
            const advisorPayout = Math.round(s.commissionAed * 0.5);
            const hasReverts = Array.isArray(s.bankRevertDocs) && s.bankRevertDocs.length > 0;
            return (
              <SpotlightSurface
                key={s.id}
                className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                  active.id === s.id
                    ? 'border-[#0E6954] bg-[#0E6954]/8 shadow-sm'
                    : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]'
                }`}
              >
                <div onClick={() => setActive(s)} className="cursor-pointer space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono font-bold text-[#0E6954]">{s.refCode}</span>
                    <StatusBadge status={s.outcome === 'WIN' ? 'APPROVED' : s.outcome === 'LOSS' ? 'REJECTED' : 'PENDING'} label={s.outcomeBadge} />
                  </div>
                  <div className="text-xs font-bold leading-snug">{s.title}</div>
                  <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                    {s.nicheCategory} · {s.community}
                  </div>
                  <div className="text-[11px] font-mono font-semibold">
                    {fmtMoney(s.loanAmountAed)} @ {fmtPct(s.ratePct)} • {s.bankName}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <StatusPill
                      label={`Advisor 50% Payout: ${fmtMoney(advisorPayout)}`}
                      tone={advisorPayout > 0 ? 'gold' : 'slate'}
                    />
                    {hasReverts && (
                      <StatusPill label={`${s.bankRevertDocs!.length} Bank Revert Doc(s)`} tone="red" />
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                  <button
                    type="button"
                    onClick={() => {
                      setActive(s);
                      setModalScenario(s);
                    }}
                    className="text-[11px] font-bold text-[#0E6954] inline-flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" /> Deep-Dive Modal
                  </button>
                  <Link
                    to={buildMortgageDeskLaunchUrl(s)}
                    className="px-2.5 py-1 rounded-lg bg-[#0E6954] text-white text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" /> Launch Desk
                  </Link>
                </div>
              </SpotlightSurface>
            );
          })}
          {list.length === 0 && (
            <div className="sm:col-span-2 p-6 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border text-xs text-[var(--bwos-muted,#516075)]">
              No scenarios match your current search or category filter.
            </div>
          )}
        </div>

        {/* Sticky Active Dossier Brief */}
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
            <div className="p-2.5 rounded-xl bg-[#D7B158]/15 border border-[#D7B158]/35 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#6E510F] dark:text-[#ECD9A2]">
                <Award className="w-4 h-4" /> Advisor Commission Payout (50%)
              </span>
              <strong className="font-mono text-sm text-[#0E6954] dark:text-[#8ADBC4]">{fmtMoney(activeAdvisorPayout)}</strong>
            </div>

            {Array.isArray(active.bankRevertDocs) && active.bankRevertDocs.length > 0 && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-1.5" data-testid="bank-revert-alert">
                <div className="flex items-center gap-1.5 font-bold text-rose-700 dark:text-rose-300">
                  <FileWarning className="w-4 h-4 shrink-0" />
                  Bank Revert / Pending Credit Docs Alert
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-rose-800 dark:text-rose-200">
                  {active.bankRevertDocs.map((doc) => (
                    <li key={doc}>{doc}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Property / Loan ({active.ltvPct}%)</span>
              <strong className="font-mono">{fmtMoney(active.propertyValueAed)} / {fmtMoney(active.loanAmountAed)}</strong>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span>Monthly Income / DBR</span>
              <strong className="font-mono">{fmtMoney(active.monthlyIncomeAed)} · {fmtPct(active.dbrBeforePct)} → {fmtPct(active.dbrAfterPct)}</strong>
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
            <div className="flex gap-2 pt-2">
              <CorporateActionButton variant="secondary" size="sm" className="flex-1" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => setModalScenario(active)}>
                Deep Dive
              </CorporateActionButton>
              <Link to={buildMortgageDeskLaunchUrl(active)} className="flex-1">
                <CorporateActionButton variant="primary" size="sm" className="w-full" icon={<Play className="w-3.5 h-3.5" />}>
                  Launch in Eligibility & Bank Offers
                </CorporateActionButton>
              </Link>
            </div>
          </div>
        </SectionCard>
      </div>

      {/* Deep-Dive Scenario Modal */}
      {modalScenario && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-2xl w-full max-h-[88vh] overflow-y-auto rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#0E6954]">{modalScenario.refCode}</span>
                  <StatusPill label={modalScenario.outcomeBadge} tone={modalScenario.outcome === 'WIN' ? 'emerald' : modalScenario.outcome === 'LOSS' ? 'red' : 'gold'} />
                  <StatusPill label={`Advisor Payout: ${fmtMoney(Math.round(modalScenario.commissionAed * 0.5))}`} tone="gold" />
                </div>
                <h2 className="text-base font-bold mt-1">{modalScenario.title}</h2>
                <p className="text-xs opacity-75">
                  {modalScenario.borrowerName} · {modalScenario.nationality} · {modalScenario.employerOrCompany} · {modalScenario.project} ({modalScenario.community})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalScenario(null)}
                className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {Array.isArray(modalScenario.bankRevertDocs) && modalScenario.bankRevertDocs.length > 0 && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-1.5 text-xs">
                <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  Bank Credit Revert Documents Required
                </div>
                <ul className="list-disc pl-5 space-y-1">
                  {modalScenario.bankRevertDocs.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="opacity-65 text-[10.5px]">Property Value</div>
                <div className="font-mono font-bold">{fmtMoney(modalScenario.propertyValueAed)}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="opacity-65 text-[10.5px]">Loan ({modalScenario.ltvPct}% LTV)</div>
                <div className="font-mono font-bold">{fmtMoney(modalScenario.loanAmountAed)}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="opacity-65 text-[10.5px]">Monthly Income</div>
                <div className="font-mono font-bold">{fmtMoney(modalScenario.monthlyIncomeAed)}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="opacity-65 text-[10.5px]">Bank Commission</div>
                <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(modalScenario.commissionAed)}</div>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="font-bold text-[#0E6954] mb-1">Underwriting Challenge</div>
                <p className="leading-relaxed opacity-85">{modalScenario.whatHappened}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="font-bold text-[#0E6954] mb-1">Betterway Structuring Execution</div>
                <p className="leading-relaxed opacity-85">{modalScenario.howBetterwayHandledIt}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#D7B158]/10 border border-[#D7B158]/30">
                <div className="font-bold text-[#7A5B11] dark:text-[#ECD9A2] mb-1">CBUAE Policy Rule & Advisory Takeaway</div>
                <p className="leading-relaxed opacity-90">{modalScenario.cbuaeRuleApplied}</p>
                <p className="leading-relaxed font-semibold mt-1">{modalScenario.keyLesson}</p>
              </div>
              {modalScenario.cancellationReason && (
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25">
                  <div className="font-bold text-rose-700 dark:text-rose-300 mb-1">Cancellation Root Cause</div>
                  <p className="leading-relaxed">{modalScenario.cancellationReason}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <CorporateActionButton variant="secondary" size="sm" onClick={() => setModalScenario(null)}>
                Close Brief
              </CorporateActionButton>
              <Link to={buildMortgageDeskLaunchUrl(modalScenario)}>
                <CorporateActionButton variant="primary" size="sm" icon={<Play className="w-3.5 h-3.5" />}>
                  Launch & Prefill in Eligibility & Bank Offers
                </CorporateActionButton>
              </Link>
            </div>
          </div>
        </div>
      )}
    </CorporatePageTransition>
  );
}
