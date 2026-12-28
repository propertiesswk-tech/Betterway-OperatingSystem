import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Landmark,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  findPipelineStageDef,
  normalizePipelineStageCode,
  PIPELINE_STAGES,
  STAGE_ORDER_MAP,
} from '@shared/mortgage/workflow';
import type { StageCode } from '@shared/mortgage/types';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney, fmtRelativeTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';
import { StatementCtoPanel } from '../../components/mortgage/StatementCtoPanel';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';
import { useWhose, WhoseChips } from '../../components/staff/whose';
import { useMeta } from '../../lib/meta';

type CtoStatus = Record<
  string,
  {
    statements: number;
    avgMonthlyCreditsAed: number;
    avgBalanceAed: number;
    checksFailed: number;
    /** Case requirements the statements do not meet (salary, months, DBR, returned cheques…). */
    requirementsFailed?: number;
    requirementsToCheck?: number;
    requirementsFailedLabels?: string[];
  }
>;

interface StageLogEntry {
  from: string;
  to: string;
  evidence: string;
  actorName: string;
  at: string;
  slaHours?: number;
}

interface PipelineCaseRow {
  id: string;
  case_code: string;
  borrower_name: string;
  mortgage_type: string;
  stage_code: StageCode;
  community: string;
  property_price_aed: number;
  requested_loan_aed: number;
  ltv_pct: number;
  dbr_pct: number;
  updated_at: string;
  advisor_id: number | null;
  stage_evidence_log?: StageLogEntry[];
}

export function PipelinePage() {
  const toast = useToast();
  const { hasPerm } = useMeta();
  const whose = useWhose(hasPerm('cases.login_view_all'));
  const { holders } = whose;
  const [deals, setDeals] = useState<PipelineCaseRow[]>([]);
  const [view, setView] = useState<'kanban' | 'daylog'>('kanban');
  const [search, setSearch] = useState('');
  const [deskFilter, setDeskFilter] = useState<string>('ALL');
  const [moveModal, setMoveModal] = useState<{
    deal: PipelineCaseRow;
    targetStage: StageCode;
    evidence: string;
    exceptionApproved: boolean;
  } | null>(null);
  const [submittingMove, setSubmittingMove] = useState(false);
  const [cto, setCto] = useState<CtoStatus>({});
  const [ctoCase, setCtoCase] = useState<PipelineCaseRow | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ cases?: Array<Record<string, unknown>> }>('/api/pipeline/cases');
      const rows = Array.isArray(res?.cases) ? res.cases : [];
      setDeals(
        rows.map((r) => ({
          id: String(r.id ?? ''),
          case_code: String(r.case_code || r.case_no || `BW-CASE-${r.id}`),
          borrower_name: String(r.borrower_name || r.client_name || 'Mortgage File'),
          mortgage_type: String(r.mortgage_type || r.transaction_type || 'Resale Purchase'),
          stage_code: normalizePipelineStageCode(r.stage_code || r.stage),
          community: String(r.community || 'Dubai'),
          property_price_aed: Number(r.property_price_aed ?? r.property_value_aed ?? 0) || 0,
          requested_loan_aed: Number(r.requested_loan_aed ?? r.loan_amount_aed ?? 0) || 0,
          ltv_pct: Number(r.ltv_pct ?? 0) || 0,
          dbr_pct: Number(r.dbr_pct ?? 0) || 0,
          updated_at: String(r.updated_at || r.created_at || ''),
          advisor_id: Number(r.advisor_id) || null,
          stage_evidence_log: Array.isArray(r.stage_evidence_log)
            ? (r.stage_evidence_log as StageLogEntry[])
            : [],
        })),
      );
    } catch (err) {
      toast.error(err);
    }
    apiGet<{ cases?: CtoStatus }>('/api/pipeline/cto-status')
      .then((r) => setCto(r?.cases ?? {}))
      .catch(() => undefined);
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['cases', 'leads']);

  const filteredDeals = useMemo(() => {
    const q = search.trim().toLowerCase();
    const people = holders === null ? null : new Set(holders.split(','));
    return deals.filter((d) => {
      if (people && !people.has(String(d.advisor_id))) return false;
      const stageDef = findPipelineStageDef(d.stage_code);
      if (deskFilter !== 'ALL' && !stageDef.ownerDesk.toLowerCase().includes(deskFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      return `${d.case_code} ${d.borrower_name} ${d.community} ${d.mortgage_type}`
        .toLowerCase()
        .includes(q);
    });
  }, [deals, search, deskFilter, holders]);

  const byStage = useMemo(() => {
    const map: Record<string, PipelineCaseRow[]> = {};
    PIPELINE_STAGES.forEach((s) => {
      map[s.code] = [];
    });
    filteredDeals.forEach((d) => {
      const st = normalizePipelineStageCode(d.stage_code);
      if (!map[st]) map[st] = [];
      map[st]!.push(d);
    });
    return map;
  }, [filteredDeals]);

  const totals = useMemo(() => {
    const totalLoanAed = filteredDeals.reduce((s, d) => s + d.requested_loan_aed, 0);
    const preApprovedPlus = filteredDeals.filter(
      (d) => (STAGE_ORDER_MAP[d.stage_code] ?? 1) >= 6,
    ).length;
    const disbursedCount = filteredDeals.filter(
      (d) => (STAGE_ORDER_MAP[d.stage_code] ?? 1) >= 10,
    ).length;
    return { totalLoanAed, preApprovedPlus, disbursedCount };
  }, [filteredDeals]);

  function openStageMove(deal: PipelineCaseRow, rawTarget: string) {
    const targetStage = normalizePipelineStageCode(rawTarget);
    if (targetStage === deal.stage_code) return;
    setMoveModal({
      deal,
      targetStage,
      evidence: '',
      exceptionApproved: false,
    });
  }

  async function confirmStageMove(e: React.FormEvent) {
    e.preventDefault();
    if (!moveModal) return;
    const { deal, targetStage, evidence, exceptionApproved } = moveModal;
    const curOrder = STAGE_ORDER_MAP[deal.stage_code] ?? 1;
    const nextOrder = STAGE_ORDER_MAP[targetStage] ?? 1;
    const targetDef = findPipelineStageDef(targetStage);

    if (nextOrder > curOrder && evidence.trim().length < 4) {
      toast.warn(`Exit evidence required: ${targetDef.requiredEvidence}`);
      return;
    }
    if (nextOrder < curOrder && evidence.trim().length < 3) {
      toast.warn('Add a short reason for returning this file to an earlier stage.');
      return;
    }

    setSubmittingMove(true);
    try {
      await apiPost(`/api/pipeline/cases/${encodeURIComponent(deal.id)}/advance`, {
        stage_code: targetStage,
        evidence: evidence.trim(),
        exceptionApproved,
      });
      toast.success(`${deal.case_code} moved to ${targetDef.shortLabel}`);
      setMoveModal(null);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmittingMove(false);
    }
  }

  const allStageLogs = useMemo(() => {
    const flat: Array<StageLogEntry & { case_code: string; borrower_name: string; case_id: string }> = [];
    for (const d of filteredDeals) {
      for (const entry of d.stage_evidence_log ?? []) {
        flat.push({
          ...entry,
          case_code: d.case_code,
          borrower_name: d.borrower_name,
          case_id: d.id,
        });
      }
    }
    return flat.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }, [filteredDeals]);

  const allStageLogsPage = usePaged(allStageLogs, { key: `${search}|${deskFilter}|${whose.whose}` });
  const filteredDealsPage = usePaged(filteredDeals, { key: `${search}|${deskFilter}|${whose.whose}` });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Leads & Cases"
        title="All Mortgage Cases"
        subtitle="Every case in its step, from the first question to the keys. A case moves on when the papers of that step are there."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              variant={view === 'kanban' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setView('kanban')}
            >
              Board
            </ActionButton>
            <ActionButton
              variant={view === 'daylog' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setView('daylog')}
            >
              Proof of each step
            </ActionButton>
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void load()}
            >
              Refresh
            </ActionButton>
            {/* The step-by-step form asks for the phone number and the papers too. */}
            <Link to={hasPerm('cases.login_create') ? '/coordinator?new=1' : '/e/mortgage_cases/new'}>
              <ActionButton variant="gold" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
                New Case
              </ActionButton>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          label="Open cases"
          value={filteredDeals.length}
          hint="12 steps"
          tone="emerald"
          icon={<Landmark className="w-4 h-4" />}
        />
        <StatTile
          label="Loan amount in total"
          value={fmtMoney(totals.totalLoanAed)}
          hint="Asked for in open cases"
          tone="gold"
          icon={<ShieldCheck className="w-4 h-4" />}
        />
        <StatTile
          label="Pre-approved or further"
          value={totals.preApprovedPlus}
          hint="Steps 6 to 12"
          tone="navy"
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
        <StatTile
          label="Paid out and client care"
          value={totals.disbursedCount}
          hint="Steps 10 to 12"
          tone="emerald"
          icon={<Clock className="w-4 h-4" />}
        />
      </div>

      <WhoseChips state={whose} what="cases" />

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by BW-REF, client, area or type…"
            className="w-full h-9 pl-9 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'Advisory', 'Operations', 'Eligibility & Bank Offers', 'Accounts'] as const).map((desk) => (
            <button
              key={desk}
              type="button"
              onClick={() => setDeskFilter(desk)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition ${
                deskFilter === desk
                  ? 'bg-[#0E6954] text-white'
                  : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)] hover:bg-[#0E6954]/10'
              }`}
            >
              {desk === 'ALL' ? 'All Desks' : desk}
            </button>
          ))}
        </div>
      </div>

      {view === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {PIPELINE_STAGES.map((st) => {
            const list = byStage[st.code] || [];
            const stageVolume = list.reduce((s, d) => s + d.requested_loan_aed, 0);
            return (
              <SectionCard
                key={st.code}
                title={st.shortLabel}
                subtitle={`${st.ownerDesk}${st.slaHours > 0 ? ` · within ${st.slaHours} hours` : ''}`}
                actions={
                  <span className="px-2 py-0.5 rounded-full bg-[#0E6954]/12 text-[#0E6954] text-[11px] font-bold">
                    {list.length}
                  </span>
                }
              >
                {stageVolume > 0 && (
                  <div className="text-[10px] font-mono font-semibold text-slate-500 mb-2">
                    Vol: {fmtMoney(stageVolume)}
                  </div>
                )}
                <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                  {list.length === 0 ? (
                    <div className="text-[11px] text-[var(--bwos-muted,#516075)] py-4 text-center">
                      No files in {st.shortLabel}
                    </div>
                  ) : (
                    list.map((d) => {
                      const nextDef = PIPELINE_STAGES.find((x) => x.order === st.order + 1);
                      return (
                        <div
                          key={d.id}
                          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-black/5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-mono font-bold text-[#0E6954]">
                              {d.case_code}
                            </span>
                            {d.dbr_pct > 50 && (
                              <span className="text-[10px] font-bold text-red-600">
                                DBR {d.dbr_pct.toFixed(1)}%
                              </span>
                            )}
                          </div>
                          <Link
                            to={`/e/mortgage_cases/${d.id}`}
                            className="font-bold hover:text-[#0E6954] block truncate"
                          >
                            {d.borrower_name}
                          </Link>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono font-semibold text-[#0E6954] dark:text-[#D7B158]">
                              {fmtMoney(d.requested_loan_aed)}
                            </span>
                            <span className="text-[10px] opacity-70 truncate max-w-[110px]">
                              LTV {d.ltv_pct.toFixed(0)}% · {d.community}
                            </span>
                          </div>
                          <Link to={`/case-groups?ref=${encodeURIComponent(d.case_code)}`} className="inline-block text-[11px] font-semibold text-[#0E6954] hover:underline dark:text-[#4FC3A1]">Group</Link>

                          {st.order >= 2 && (
                            <button
                              type="button"
                              onClick={() => setCtoCase(d)}
                              className={`w-full text-left px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                !cto[d.id]
                                  ? 'bg-amber-100 text-amber-900'
                                  : cto[d.id]!.requirementsFailed
                                    ? 'bg-red-50 text-red-700'
                                    : cto[d.id]!.requirementsToCheck || cto[d.id]!.checksFailed
                                      ? 'bg-amber-50 text-amber-900'
                                      : 'bg-emerald-50 text-emerald-800'
                              }`}
                              title={cto[d.id]?.requirementsFailedLabels?.length ? `Not met: ${cto[d.id]!.requirementsFailedLabels!.join(', ')}` : undefined}
                            >
                              {cto[d.id]
                                ? `CTO ${fmtMoney(cto[d.id]!.avgMonthlyCreditsAed)}/mo · Avg bal ${fmtMoney(cto[d.id]!.avgBalanceAed)}${
                                    cto[d.id]!.requirementsFailed ? ` · ${cto[d.id]!.requirementsFailed} not met` : ''
                                  }${cto[d.id]!.requirementsToCheck ? ` · ${cto[d.id]!.requirementsToCheck} to check` : ''}`
                                : 'Add bank statements'}
                            </button>
                          )}
                          <div className="flex items-center gap-1.5 pt-1">
                            <select
                              value={st.code}
                              onChange={(e) => openStageMove(d, e.target.value)}
                              aria-label={`Move ${d.borrower_name} stage`}
                              className="flex-1 h-7 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[11px]"
                            >
                              {PIPELINE_STAGES.map((opt) => (
                                <option key={opt.code} value={opt.code}>
                                  {opt.shortLabel}
                                </option>
                              ))}
                            </select>
                            {nextDef && (
                              <button
                                type="button"
                                title={`Advance to ${nextDef.shortLabel}`}
                                onClick={() => openStageMove(d, nextDef.code)}
                                className="h-7 px-2 rounded-lg bg-[#0E6954] text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer hover:bg-[#0B5443]"
                              >
                                Next
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </SectionCard>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard
            title="Verified Stage Transition Audit Trail"
            subtitle="The proof saved at each step. It cannot be changed later."
          >
            {allStageLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Move any deal card across stages to record verified CBUAE exit evidence here.
              </div>
            ) : (
              <>
                <div className="space-y-2.5 text-xs">
                  {allStageLogsPage.rows.map((item, idx) => (
                    <div
                      key={`${item.case_id}-${item.at}-${idx}`}
                      className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link
                          to={`/e/mortgage_cases/${item.case_id}`}
                          className="font-bold text-[#0E6954] hover:underline"
                        >
                          {item.case_code} · {item.borrower_name}
                        </Link>
                        <span className="text-[10px] opacity-65">
                          {item.actorName} · {fmtRelativeTime(item.at)}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold">
                        {findPipelineStageDef(item.from).shortLabel} →{' '}
                        <span className="text-[#0E6954]">
                          {findPipelineStageDef(item.to).shortLabel}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-85">{item.evidence}</p>
                    </div>
                  ))}
                </div>
                {allStageLogsPage.pager}
              </>
            )}
          </SectionCard>

          <SectionCard title="All Active Files by Stage" subtitle="Snapshot of live mortgage cases">
            <div className="space-y-2 text-xs max-h-[540px] overflow-y-auto">
              {filteredDealsPage.rows.map((d) => (
                <div
                  key={d.id}
                  className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/e/mortgage_cases/${d.id}`}
                      className="font-bold hover:text-[#0E6954] block truncate"
                    >
                      {d.case_code} · {d.borrower_name}
                    </Link>
                    <div className="text-[11px] opacity-75">
                      {fmtMoney(d.requested_loan_aed)} · LTV {d.ltv_pct.toFixed(0)}% · {d.community}
                    </div>
                  </div>
                  <StatusBadge status={d.stage_code} />
                </div>
              ))}
            </div>
            {filteredDealsPage.pager}
          </SectionCard>
        </div>
      )}

      {/* Validated Stage Transition & Exit Evidence Modal */}
      {moveModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-black/10 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono font-bold text-[#0E6954]">
                  {moveModal.deal.case_code} · {moveModal.deal.borrower_name}
                </div>
                <h3 className="text-base font-bold mt-0.5">
                  {findPipelineStageDef(moveModal.deal.stage_code).shortLabel} →{' '}
                  {findPipelineStageDef(moveModal.targetStage).shortLabel}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/20 text-xs space-y-1">
              <div className="font-bold text-[#0E6954]">
                What this step needs ({findPipelineStageDef(moveModal.targetStage).ownerDesk}
                {findPipelineStageDef(moveModal.targetStage).slaHours > 0
                  ? ` · within ${findPipelineStageDef(moveModal.targetStage).slaHours} hours`
                  : ''}
                )
              </div>
              <div>{findPipelineStageDef(moveModal.targetStage).requiredEvidence}</div>
            </div>

            {(STAGE_ORDER_MAP[moveModal.deal.stage_code] ?? 1) <= 2 &&
              (STAGE_ORDER_MAP[moveModal.targetStage] ?? 1) >= 3 &&
              moveModal.deal.dbr_pct > 50 && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 space-y-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-red-600" />
                    CBUAE 50% Stressed DBR Alert ({moveModal.deal.dbr_pct.toFixed(1)}%)
                  </div>
                  <p>
                    Borrower DBR exceeds the 50% CBUAE threshold. Confirm credit exception / liability
                    settlement to advance past Eligibility.
                  </p>
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={moveModal.exceptionApproved}
                      onChange={(e) =>
                        setMoveModal((prev) =>
                          prev ? { ...prev, exceptionApproved: e.target.checked } : null,
                        )
                      }
                    />
                    Document Credit Committee / Liability Settlement Exception
                  </label>
                </div>
              )}

            {(STAGE_ORDER_MAP[moveModal.deal.stage_code] ?? 1) < 5 &&
              (STAGE_ORDER_MAP[moveModal.targetStage] ?? 1) >= 5 &&
              !cto[moveModal.deal.id] && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                  <span>No bank statements checked yet.</span>
                  <ActionButton type="button" size="sm" variant="secondary" onClick={() => setCtoCase(moveModal.deal)}>
                    Check statements
                  </ActionButton>
                </div>
              )}

            {(STAGE_ORDER_MAP[moveModal.deal.stage_code] ?? 1) < 5 &&
              (STAGE_ORDER_MAP[moveModal.targetStage] ?? 1) >= 5 &&
              (cto[moveModal.deal.id]?.requirementsFailed ?? 0) > 0 && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
                  <span>
                    The bank statements do not meet {cto[moveModal.deal.id]!.requirementsFailed} requirement(s):{' '}
                    {(cto[moveModal.deal.id]!.requirementsFailedLabels ?? []).join(', ')}.
                  </span>
                  <ActionButton type="button" size="sm" variant="secondary" onClick={() => setCtoCase(moveModal.deal)}>
                    Check statements
                  </ActionButton>
                </div>
              )}

            <form onSubmit={confirmStageMove} className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  Completed Evidence / Reference Note *
                </label>
                <textarea
                  required
                  rows={3}
                  value={moveModal.evidence}
                  onChange={(e) =>
                    setMoveModal((prev) => (prev ? { ...prev, evidence: e.target.value } : null))
                  }
                  placeholder="e.g. Written AIP uploaded (ENBD ref #44821), valid 60 days; valuation fee link sent."
                  className="w-full p-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <ActionButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setMoveModal(null)}
                >
                  Cancel
                </ActionButton>
                <ActionButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={submittingMove}
                >
                  {submittingMove
                    ? 'Moving…'
                    : `Move to ${findPipelineStageDef(moveModal.targetStage).shortLabel}`}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {ctoCase && (
        <StatementCtoPanel
          caseId={ctoCase.id}
          caseLabel={`${ctoCase.case_code} · ${ctoCase.borrower_name}`}
          onClose={() => setCtoCase(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}
