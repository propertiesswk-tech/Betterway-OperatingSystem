import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileSearch, RefreshCw, Search } from 'lucide-react';
import { findPipelineStageDef, normalizePipelineStageCode } from '@shared/mortgage/workflow';
import { apiGet } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, EmptyState, PageHeader, SectionCard, SkeletonRows } from '../../ui/kit';
import { StatementCtoPanel } from '../../components/mortgage/StatementCtoPanel';
import { usePaged } from '../../components/paging';
import { useWhose, WhoseChips } from '../../components/staff/whose';
import { useMeta } from '../../lib/meta';

// Bank Statement Check: every case with the result of its bank statements against the case's requirements
// (salary, months covered, debts, DBR, returned cheques, cash turnover and the down payment), and the CTO window.
// Open a case here with ?case=<id>.

interface CtoRow {
  statements: number;
  avgMonthlyCreditsAed: number;
  avgBalanceAed: number;
  checksFailed: number;
  requirementsFailed?: number;
  requirementsToCheck?: number;
  requirementsFailedLabels?: string[];
}

interface CaseRow {
  id: string;
  caseCode: string;
  client: string;
  stageCode: string;
  stageLabel: string;
  stageOrder: number;
  loanAed: number;
  updatedAt: string;
  advisorId: number | null;
}

type Result = 'none' | 'fail' | 'check' | 'pass';
type Filter = 'attention' | Result | 'all';

const RESULT_LABEL: Record<Result, string> = {
  none: 'No statements yet',
  fail: 'Not met',
  check: 'To check',
  pass: 'All met',
};
const RESULT_TONE: Record<Result, string> = {
  none: 'bg-amber-100 text-amber-900 border-amber-300/60',
  fail: 'bg-rose-50 text-rose-700 border-rose-300/60',
  check: 'bg-amber-50 text-amber-900 border-amber-300/60',
  pass: 'bg-emerald-50 text-emerald-800 border-emerald-300/60',
};
const RANK: Record<Result, number> = { fail: 0, check: 1, none: 2, pass: 3 };

function resultOf(c: CtoRow | undefined): Result {
  if (!c || !c.statements) return 'none';
  if (c.requirementsFailed) return 'fail';
  if (c.requirementsToCheck || c.checksFailed) return 'check';
  return 'pass';
}

export function StatementCheckPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const { hasPerm } = useMeta();
  const whose = useWhose(hasPerm('cases.login_view_all'));
  const { holders } = whose;
  const [everyCase, setCases] = useState<CaseRow[] | null>(null);
  const cases = useMemo(() => {
    const people = holders === null ? null : new Set(holders.split(','));
    return people && everyCase ? everyCase.filter((c) => people.has(String(c.advisorId))) : everyCase;
  }, [everyCase, holders]);
  const [cto, setCto] = useState<Record<string, CtoRow>>({});
  const [filter, setFilter] = useState<Filter>('attention');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const openId = params.get('case') ?? '';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, status] = await Promise.all([
        apiGet<{ cases?: Array<Record<string, unknown>> }>('/api/pipeline/cases'),
        apiGet<{ cases?: Record<string, CtoRow> }>('/api/pipeline/cto-status').catch(() => null),
      ]);
      const rows = Array.isArray(res?.cases) ? res.cases : [];
      setCases(
        rows.map((r) => {
          const code = normalizePipelineStageCode(r.stage_code || r.stage);
          const def = findPipelineStageDef(code);
          return {
            id: String(r.id ?? ''),
            caseCode: String(r.case_code || r.case_no || `BW-CASE-${r.id}`),
            client: String(r.borrower_name || r.client_name || 'Mortgage file'),
            stageCode: code,
            stageLabel: def?.shortLabel ?? code,
            stageOrder: def?.order ?? 0,
            loanAed: Number(r.requested_loan_aed ?? r.loan_amount_aed ?? 0) || 0,
            updatedAt: String(r.updated_at || r.created_at || ''),
            advisorId: Number(r.advisor_id) || null,
          };
        }),
      );
      setCto(status?.cases ?? {});
    } catch (err) {
      toast.error(err);
      setCases((prev) => prev ?? []);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const out: Record<Result, number> = { none: 0, fail: 0, check: 0, pass: 0 };
    for (const c of cases ?? []) out[resultOf(cto[c.id])] += 1;
    return out;
  }, [cases, cto]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cases ?? [])
      .filter((c) => {
        const r = resultOf(cto[c.id]);
        if (filter === 'attention' && r === 'pass') return false;
        if (filter !== 'attention' && filter !== 'all' && r !== filter) return false;
        return !q || `${c.caseCode} ${c.client}`.toLowerCase().includes(q);
      })
      .sort((a, b) => RANK[resultOf(cto[a.id])] - RANK[resultOf(cto[b.id])] || b.updatedAt.localeCompare(a.updatedAt));
  }, [cases, cto, filter, search]);

  const openCase = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set('case', id);
    else next.delete('case');
    setParams(next, { replace: true });
  };
  const opened = openId ? (cases ?? []).find((c) => c.id === openId) : undefined;

  const chips: Array<{ id: Filter; label: string; n?: number }> = [
    { id: 'attention', label: 'Needs attention', n: counts.none + counts.fail + counts.check },
    { id: 'fail', label: 'Not met', n: counts.fail },
    { id: 'check', label: 'To check', n: counts.check },
    { id: 'none', label: 'No statements yet', n: counts.none },
    { id: 'pass', label: 'All met', n: counts.pass },
    { id: 'all', label: 'All cases', n: cases?.length ?? 0 },
  ];
  const shownPage = usePaged(shown, { key: `${filter}|${search}|${whose.whose}` });

  return (
    <div className="space-y-5" data-testid="statement-check-page">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Bank Statement Check"
        subtitle="Add the client's bank statements to a case and see whether they meet its requirements: salary each month and its amount, employer, months covered, existing debts, DBR, returned cheques, cash turnover and the down payment."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => void load()} loading={loading}>
            Refresh
          </ActionButton>
        }
      />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={filter === c.id}
              onClick={() => setFilter(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                filter === c.id
                  ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                  : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
              }`}
            >
              {c.label}
              {c.n !== undefined ? <span className="ml-1.5 tabular-nums opacity-70">{c.n}</span> : null}
            </button>
          ))}
        </div>
        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-2.5" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Case number or client"
            aria-label="Search cases"
            className="w-full h-9 pl-9 pr-3 rounded-lg text-sm bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] focus:outline-none focus:border-[#0E6954]"
          />
        </div>
      </div>

      <WhoseChips state={whose} what="cases" />

      <SectionCard noPad>
        {!cases ? (
          <div className="p-4">
            <SkeletonRows rows={6} />
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<FileSearch className="w-6 h-6" />}
            title={cases.length ? 'No cases in this view' : 'No cases yet'}
            description={cases.length ? 'Try another filter or search.' : 'Cases appear here once they are on the All Mortgage Cases.'}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--bwos-muted,#516075)] border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                    <th className="px-4 py-2.5 font-semibold">Case</th>
                    <th className="px-3 py-2.5 font-semibold">Stage</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Loan</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Statements</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Received / month</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Avg balance</th>
                    <th className="px-3 py-2.5 font-semibold">Requirements</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {shownPage.rows.map((c) => {
                    const s = cto[c.id];
                    const r = resultOf(s);
                    return (
                      <tr key={c.id} className="border-b border-[var(--bwos-border,rgba(7,14,26,0.06))] align-top" data-testid="statement-check-row">
                        <td className="px-4 py-2.5">
                          <Link to={`/e/mortgage_cases/${c.id}`} className="font-mono font-bold text-[#0E6954] hover:underline">
                            {c.caseCode}
                          </Link>
                          <div className="font-semibold text-[var(--bwos-ink,#070E1A)]">{c.client}</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{c.stageLabel}</td>
                        <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{c.loanAed ? fmtMoney(c.loanAed) : '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{s?.statements ?? 0}</td>
                        <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{s?.statements ? fmtMoney(s.avgMonthlyCreditsAed) : '—'}</td>
                        <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{s?.statements ? fmtMoney(s.avgBalanceAed) : '—'}</td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${RESULT_TONE[r]}`}>
                            {RESULT_LABEL[r]}
                            {r === 'fail' ? ` · ${s!.requirementsFailed}` : ''}
                            {r === 'check' && s?.requirementsToCheck ? ` · ${s.requirementsToCheck}` : ''}
                          </span>
                          {s?.requirementsFailedLabels?.length ? (
                            <div className="mt-1 text-[11px] text-rose-700">{s.requirementsFailedLabels.join(', ')}</div>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <ActionButton size="sm" variant={r === 'none' ? 'primary' : 'secondary'} onClick={() => openCase(c.id)}>
                            {r === 'none' ? 'Add statements' : 'Open the statements'}
                          </ActionButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {shownPage.pager}
          </>
        )}
      </SectionCard>

      {openId && (opened || cases) ? (
        <StatementCtoPanel
          caseId={openId}
          caseLabel={opened ? `${opened.caseCode} · ${opened.client}` : `Case ${openId}`}
          onClose={() => openCase('')}
          onChanged={() => void load()}
        />
      ) : null}
    </div>
  );
}
