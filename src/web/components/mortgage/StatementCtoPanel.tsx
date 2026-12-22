// CTO (credit turnover) and average balance from the client's bank statements, opened from the pipeline card, the
// CTO Statement Check desk or the case page. Upload a PDF or photo in any language (or paste the text); every
// transaction is listed with debit / credit / balance and checked against the balance the bank printed.
// Every line can be corrected, added, removed or given a type (salary, own transfer, loan, cash…), the statement
// period can be corrected, and the client's figures the statements are checked against can be corrected and are
// saved for the case. The monthly CTO, average daily balance and every check update at once and show their working.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Plus, RotateCcw, Trash2, Upload, XCircle } from 'lucide-react';
import {
  analyzeStatement,
  CREDIT_TYPES,
  DEBIT_TYPES,
  lineType,
  sumMoney,
  withLineType,
  type LineType,
  type StatementAnalysis,
  type StatementPeriod,
  type StatementTxn,
} from '@shared/mortgage/statement-analysis';
import {
  matchStatementRequirements,
  type RequirementMatch,
  type RequirementStatus,
  type StatementHolder,
  type StatementRequirements,
} from '@shared/mortgage/statement-requirements';
import { apiDelete, apiGet, apiPost, apiPut, uploadFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, ModalDialog } from '../../ui/kit';

interface Statement {
  id: number;
  fileName: string;
  bankName: string;
  accountHint: string;
  method: string;
  currency: string;
  openingBalance: number | null;
  period: StatementPeriod | null;
  /** statement (printed on it) | assumed (from the lines) | edited */
  periodSource: string;
  transactions: StatementTxn[];
  warnings: string[];
  attachmentUrl: string;
  holder: StatementHolder | null;
  /** On save, go back to the period printed on the statement (or assumed from the lines). */
  periodReset?: boolean;
}

type Inputs = Partial<StatementRequirements>;

interface StatementsPayload {
  statements?: Statement[];
  requirements?: StatementRequirements;
  requirementsBase?: StatementRequirements;
  inputs?: Inputs;
  inputsUpdatedAt?: string;
}

const PROFILE_LABEL: Record<string, string> = {
  salaried: 'Salaried',
  self_employed_full: 'Self-employed',
  self_employed_low_doc: 'Self-employed (low-doc)',
  non_resident_salaried: 'Non-resident salaried',
  non_resident_self_employed: 'Non-resident self-employed',
};

const STATUS_STYLE: Record<RequirementStatus, { row: string; icon: React.ReactNode; word: string }> = {
  pass: { row: '', icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />, word: 'Met' },
  check: { row: 'bg-amber-50/70', icon: <AlertTriangle className="w-4 h-4 text-amber-600" />, word: 'Check' },
  fail: { row: 'bg-red-50/70', icon: <XCircle className="w-4 h-4 text-red-600" />, word: 'Not met' },
};

const PERIOD_SOURCE: Record<string, { text: string; cls: string }> = {
  statement: { text: 'Printed on the statement', cls: 'bg-emerald-50 text-emerald-800' },
  assumed: { text: 'Assumed from the lines: check it', cls: 'bg-amber-50 text-amber-900' },
  edited: { text: 'Corrected', cls: 'bg-sky-50 text-sky-800' },
};

/** Months the averages use: the latest 6 full months salaried, 12 self-employed. */
const monthsUsedFor = (req: StatementRequirements | null) => (req && /self_employed/.test(req.employmentProfile || '') ? 12 : 6);
const m2 = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

function analyse(s: Statement, monthsUsed: number): StatementAnalysis {
  return analyzeStatement(s.transactions, { openingBalance: s.openingBalance, currency: s.currency, period: s.periodReset ? null : s.period, window: monthsUsed });
}

const NUM_FIELDS: Array<{ key: keyof StatementRequirements; label: string; nullable?: boolean; placeholder?: string; step?: string }> = [
  { key: 'declaredIncomeAed', label: 'Monthly income (AED)', nullable: true },
  { key: 'declaredEmisAed', label: 'Loan EMIs / month (AED)', nullable: true },
  { key: 'creditCardLimitsAed', label: 'Card limits (AED)' },
  { key: 'loanAmountAed', label: 'Loan amount (AED)' },
  { key: 'propertyValueAed', label: 'Property value (AED)' },
  { key: 'tenorYears', label: 'Tenor (years)' },
  { key: 'ratePct', label: 'Rate % (blank: 3.99)', nullable: true, placeholder: '3.99', step: '0.01' },
];

/** Only what differs from the enquiry and the case, in a fixed order, to compare two sets of corrections. */
function effective(inputs: Inputs, base: StatementRequirements): string {
  const b = base as unknown as Record<string, unknown>;
  return JSON.stringify(
    Object.entries(inputs)
      .filter(([k, v]) => b[k] !== v)
      .sort(([a], [z]) => a.localeCompare(z)),
  );
}

const shown = (v: unknown) => (v == null || v === '' ? 'blank' : typeof v === 'number' ? v.toLocaleString('en-US') : PROFILE_LABEL[String(v)] || String(v));

/**
 * Do the case's statements show what the case needs? The client's figures come from the enquiry and the case;
 * corrected here, they are saved for this case's statement check.
 */
function RequirementMatchCard({
  match,
  req,
  base,
  edit,
  setEdit,
  saved,
  savedAt,
  busy,
  onSave,
  onReset,
}: {
  match: RequirementMatch;
  req: StatementRequirements;
  base: StatementRequirements;
  edit: Inputs;
  setEdit: React.Dispatch<React.SetStateAction<Inputs>>;
  saved: Inputs;
  savedAt: string;
  busy: boolean;
  onSave: () => void;
  onReset: () => void;
}) {
  const dirty = effective(edit, base) !== effective(saved, base);
  const hasSaved = effective(saved, base) !== '[]';
  const r = req as unknown as Record<string, unknown>;
  const b = base as unknown as Record<string, unknown>;
  const changedHint = (key: string) =>
    r[key] !== b[key] ? <span className="block text-[10px] font-semibold text-amber-800 mt-0.5">Enquiry: {shown(b[key])}</span> : null;
  const inputCls = 'h-7 w-full px-1.5 rounded-md border border-black/10 bg-white text-[11px]';
  return (
    <div className="p-3 rounded-xl border border-[#0E6954]/25 bg-white space-y-3" data-testid="cto-requirement-match">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-sm">Does the statement match the case?</div>
          <div className="opacity-70">
            {PROFILE_LABEL[req.employmentProfile] || req.employmentProfile} · needs {match.monthsRequired} full months
            {req.loanAmountAed > 0 ? ` · loan ${fmtMoney(req.loanAmountAed)} over ${req.tenorYears || 25} yrs` : ' · no loan amount on the case'}
            {req.propertyValueAed > 0 ? ` · property ${fmtMoney(req.propertyValueAed)}` : ''}
            {req.transactionType ? ` · ${req.transactionType}` : ''}
          </div>
        </div>
        <div className="flex gap-1.5 font-bold">
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">{match.passed} met</span>
          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">{match.toCheck} to check</span>
          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800">{match.failed} not met</span>
        </div>
      </div>

      <div className="p-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <span className="font-semibold">The client's figures (from the enquiry and the case; correct them here)</span>
          <span className="flex items-center gap-2">
            {(hasSaved || dirty) && (
              <button type="button" onClick={onReset} disabled={busy} className="flex items-center gap-1 text-[#0E6954] font-semibold disabled:opacity-50">
                <RotateCcw className="w-3 h-3" /> Back to the enquiry's figures
              </button>
            )}
            {dirty && (
              <ActionButton size="sm" variant="primary" onClick={onSave} disabled={busy} data-testid="cto-save-inputs">
                Save figures
              </ActionButton>
            )}
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
          <label className="block md:col-span-2">
            <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Employment</span>
            <select value={req.employmentProfile} onChange={(e) => setEdit((p) => ({ ...p, employmentProfile: e.target.value }))} className={inputCls}>
              {Object.entries(PROFILE_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            {changedHint('employmentProfile')}
          </label>
          <label className="block md:col-span-2">
            <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Employer</span>
            <input value={req.employerName} onChange={(e) => setEdit((p) => ({ ...p, employerName: e.target.value }))} placeholder="As on the salary certificate" className={inputCls} />
            {changedHint('employerName')}
          </label>
          <label className="block md:col-span-2">
            <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Salary bank</span>
            <input value={req.salaryBank} onChange={(e) => setEdit((p) => ({ ...p, salaryBank: e.target.value }))} placeholder="e.g. Emirates NBD" className={inputCls} />
            {changedHint('salaryBank')}
          </label>
          {NUM_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="block text-[10px] font-semibold opacity-70 mb-0.5">{f.label}</span>
              <input
                type="number"
                min={0}
                step={f.step ?? '1'}
                placeholder={f.placeholder}
                value={(r[f.key] as number | null | undefined) ?? ''}
                onChange={(e) =>
                  setEdit((p) => ({
                    ...p,
                    [f.key]: e.target.value === '' ? (f.nullable ? null : f.key === 'tenorYears' ? 25 : 0) : Number(e.target.value),
                  }))
                }
                className={`${inputCls} font-mono`}
              />
              {changedHint(f.key)}
            </label>
          ))}
        </div>
        <div className="mt-1 opacity-70">
          {dirty
            ? 'Not saved yet: the checks below already use these figures. Save to keep them for this case.'
            : hasSaved
              ? `Corrected figures saved for this case${savedAt ? ` (${dayLabel(savedAt.slice(0, 10))})` : ''}. The enquiry itself is not changed.`
              : 'Figures from the enquiry and the case.'}
        </div>
      </div>

      {match.salaryByMonth.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">Salary by month:</span>
          {match.salaryByMonth.map((m) => (
            <span
              key={m.month}
              className={`px-2 py-0.5 rounded-md font-mono ${m.notYetDue ? 'bg-black/5 opacity-60' : m.amount > 0 ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-700'}`}
              title={
                [m.payer ? `Paid by ${m.payer}${m.day ? ` on day ${m.day}` : ''}` : '', m.shiftedFrom ? `Paid on ${dayLabel(m.shiftedFrom)}` : '', m.partial ? 'Part month: not in the average' : '']
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
            >
              {m.label} {m.notYetDue ? 'not yet due' : m.amount > 0 ? m2(m.amount) : 'none'}
              {m.shiftedFrom ? ' *' : ''}
              {m.partial ? ' (part)' : ''}
            </span>
          ))}
          {match.averageSalaryAed != null && <span className="opacity-70">Average {m2(match.averageSalaryAed)}</span>}
        </div>
      )}

      <table className="w-full text-[11px]">
        <thead className="text-left opacity-70">
          <tr>
            <th className="w-6" />
            <th className="py-1">Requirement</th>
            <th>Required</th>
            <th>Statement shows</th>
          </tr>
        </thead>
        <tbody>
          {match.checks.map((c) => (
            <tr key={c.key} className={`border-t border-black/5 align-top ${STATUS_STYLE[c.status].row}`}>
              <td className="py-1.5 pl-1" title={STATUS_STYLE[c.status].word}>
                {STATUS_STYLE[c.status].icon}
              </td>
              <td className="py-1.5 pr-2 font-semibold whitespace-nowrap">{c.label}</td>
              <td className="py-1.5 pr-2">{c.required}</td>
              <td className="py-1.5">
                {c.found}
                {c.action && <div className="mt-0.5 font-semibold text-[#5B4300]">→ {c.action}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StatementCtoPanel({
  caseId,
  caseLabel,
  onClose,
  onChanged,
}: {
  caseId: string;
  caseLabel: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const [list, setList] = useState<Statement[]>([]);
  const [base, setBase] = useState<StatementRequirements | null>(null);
  const [saved, setSaved] = useState<Inputs>({});
  const [savedAt, setSavedAt] = useState('');
  const [edit, setEdit] = useState<Inputs>({});
  const [active, setActive] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bankName, setBankName] = useState('');
  const [paste, setPaste] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  function takeRequirements(res: StatementsPayload) {
    const b = res.requirementsBase ?? res.requirements ?? null;
    if (!b) return;
    setBase(b);
    setSaved(res.inputs ?? {});
    setEdit(res.inputs ?? {});
    setSavedAt(res.inputsUpdatedAt ?? '');
  }

  async function load(selectId?: number) {
    const res = await apiGet<StatementsPayload>(`/api/pipeline/cases/${encodeURIComponent(caseId)}/statements`);
    setList(res.statements || []);
    takeRequirements(res);
    setActive(selectId ?? res.statements?.[0]?.id ?? null);
    setDirty(false);
  }
  useEffect(() => {
    load().catch((e) => toast.error(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId]);

  const req = useMemo(() => (base ? { ...base, ...edit } : null), [base, edit]);
  const monthsUsed = monthsUsedFor(req);
  const cur = list.find((s) => s.id === active) || null;
  const analysis = useMemo(() => (cur ? analyse(cur, monthsUsed) : null), [cur, monthsUsed]);
  // Several accounts: each account's average over its latest full months, added up (AED).
  const combined = useMemo(() => {
    const rows = list.map((s) => ({ s, a: analyse(s, monthsUsed) }));
    return { rows, cto: sumMoney(rows.map((r) => r.a.avgMonthlyCreditsAed)), bal: sumMoney(rows.map((r) => r.a.avgBalanceAed)) };
  }, [list, monthsUsed]);
  const match = useMemo(
    () =>
      req && list.length
        ? matchStatementRequirements(
            list.map((s) => ({
              label: s.bankName || s.fileName,
              bankName: s.bankName,
              transactions: s.transactions,
              openingBalance: s.openingBalance,
              currency: s.currency,
              holder: s.holder,
              period: s.periodReset ? null : s.period,
            })),
            req,
          )
        : null,
    [list, req],
  );

  function patchCur(patch: Partial<Statement>) {
    if (!cur) return;
    setList((prev) => prev.map((s) => (s.id === cur.id ? { ...s, ...patch } : s)));
    setDirty(true);
  }
  function patchTxn(id: string, patch: Partial<StatementTxn>) {
    if (!cur) return;
    patchCur({ transactions: cur.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  }
  function addLine() {
    if (!cur) return;
    const last = [...cur.transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).pop();
    const date = cur.period?.to ?? last?.date ?? new Date().toISOString().slice(0, 10);
    const line: StatementTxn = { id: `n${Date.now().toString(36)}`, date, description: '', debit: 0, credit: 0, balance: null, flags: ['reviewed'], excluded: false };
    // In date order, after the lines of the same day, so the running balance check reads it where the bank would.
    let at = cur.transactions.length;
    while (at > 0 && cur.transactions[at - 1]!.date > date) at -= 1;
    patchCur({ transactions: [...cur.transactions.slice(0, at), line, ...cur.transactions.slice(at)] });
  }
  function removeLine(id: string) {
    if (!cur) return;
    patchCur({ transactions: cur.transactions.filter((t) => t.id !== id) });
  }
  function pick(id: number) {
    if (id === active) return;
    if (dirty && !window.confirm('Discard unsaved corrections?')) return;
    if (dirty) load(id).catch((e) => toast.error(e));
    else setActive(id);
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      onChanged?.();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const onFile = (f: File | undefined) =>
    f &&
    run(async () => {
      const res = await uploadFile<{ statement: Statement }>(`/api/pipeline/cases/${encodeURIComponent(caseId)}/statements`, f, { bankName });
      toast.success(`${res.statement.transactions.length} transactions read (${res.statement.method})`);
      await load(res.statement.id);
    });

  const onPaste = () =>
    run(async () => {
      const res = await apiPost<{ statement: Statement }>(`/api/pipeline/cases/${encodeURIComponent(caseId)}/statements/text`, { text: paste, bankName });
      setPaste('');
      await load(res.statement.id);
    });

  const onSave = () =>
    cur &&
    run(async () => {
      await apiPut(`/api/pipeline/statements/${cur.id}`, {
        transactions: cur.transactions,
        openingBalance: cur.openingBalance,
        currency: cur.currency,
        bankName: cur.bankName,
        period: cur.periodReset ? null : cur.period,
      });
      toast.success('Statement saved');
      await load(cur.id);
    });

  const onDiscard = () => cur && window.confirm('Discard the changes to this statement?') && run(() => load(cur.id));

  const onDelete = () =>
    cur &&
    window.confirm(`Remove ${cur.fileName} from this case's CTO?`) &&
    run(async () => {
      await apiDelete(`/api/pipeline/statements/${cur.id}`);
      await load();
    });

  const saveInputs = (inputs: Inputs, message: string) =>
    run(async () => {
      const res = await apiPut<StatementsPayload>(`/api/pipeline/cases/${encodeURIComponent(caseId)}/statement-inputs`, { inputs });
      takeRequirements(res);
      toast.success(message);
    });

  const inputCls = 'h-7 px-1.5 rounded-md border border-black/10 bg-white text-[11px] w-full';
  const issueById = new Map((analysis?.lineIssues ?? []).map((l) => [l.id, l]));
  const used = analysis?.months.filter((m) => m.inAverage) ?? [];
  const usd = cur?.currency === 'USD';
  const periodLook = cur ? (cur.periodReset ? { text: 'Back to the statement period on save', cls: PERIOD_SOURCE.assumed!.cls } : PERIOD_SOURCE[cur.periodSource] ?? PERIOD_SOURCE.assumed!) : null;
  // The period as set (the analysis widens it when a line falls outside, and says so in its notes).
  const shownPeriod = cur && !cur.periodReset && cur.period ? cur.period : analysis?.period ?? null;
  const setPeriod = (from: string, to: string) => cur && patchCur({ period: { from, to }, periodSource: 'edited', periodReset: false });

  return (
    <ModalDialog
      open
      onClose={onClose}
      maxWidth="max-w-6xl"
      title={`CTO & Average Balance · ${caseLabel}`}
      subtitle="Every line is read and checked against the bank's printed balance. Correct, add or remove a line, set its type, or correct the statement period: every figure and check updates at once."
      footer={
        <>
          {cur && (
            <ActionButton variant="secondary" size="sm" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={onDelete} disabled={busy}>
              Remove statement
            </ActionButton>
          )}
          {cur && dirty && (
            <ActionButton variant="secondary" size="sm" onClick={onDiscard} disabled={busy}>
              Discard changes
            </ActionButton>
          )}
          <ActionButton variant="secondary" size="sm" onClick={onClose}>
            Close
          </ActionButton>
          {cur && (
            <ActionButton variant="primary" size="sm" onClick={onSave} disabled={busy || !dirty}>
              Save corrections
            </ActionButton>
          )}
        </>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="grid md:grid-cols-[1fr_1.2fr] gap-3">
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-2">
            <div className="font-bold">Add a statement</div>
            <input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Bank name (optional)" className={inputCls} />
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/*"
              hidden
              onChange={(e) => {
                onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <ActionButton size="sm" variant="gold" icon={<Upload className="w-3.5 h-3.5" />} onClick={() => fileRef.current?.click()} disabled={busy}>
              {busy ? 'Reading…' : 'Upload PDF / photo'}
            </ActionButton>
            <textarea
              rows={3}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="…or paste statement lines (date, description, amounts, balance)"
              className="w-full p-2 rounded-md border border-black/10 bg-white text-[11px]"
            />
            <ActionButton size="sm" variant="secondary" onClick={onPaste} disabled={busy || paste.trim().length < 20}>
              Read pasted text
            </ActionButton>
          </div>
          <div className="p-3 rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/20 space-y-1" data-testid="cto-combined">
            <div className="font-bold text-[#0E6954]">All accounts combined ({list.length})</div>
            <div className="text-lg font-mono font-bold">
              {fmtMoney(combined.cto, 'AED', 2)} <span className="text-[11px] font-sans opacity-70">avg monthly CTO</span>
            </div>
            <div className="text-lg font-mono font-bold">
              {fmtMoney(combined.bal, 'AED', 2)} <span className="text-[11px] font-sans opacity-70">avg daily balance</span>
            </div>
            {combined.rows.length > 0 && (
              <table className="w-full text-[11px] mt-1">
                <thead className="text-left opacity-70">
                  <tr>
                    <th>Account</th>
                    <th>Months used</th>
                    <th className="text-right">Avg CTO (AED)</th>
                    <th className="text-right">Avg balance (AED)</th>
                  </tr>
                </thead>
                <tbody>
                  {combined.rows.map(({ s, a }) => {
                    const u = a.months.filter((m) => m.inAverage);
                    return (
                      <tr key={s.id} className="border-t border-black/5">
                        <td>
                          <button
                            type="button"
                            onClick={() => pick(s.id)}
                            className={`font-bold underline-offset-2 text-left ${s.id === active ? 'text-[#0E6954] underline' : 'hover:underline'}`}
                          >
                            {s.bankName || s.fileName}
                            {s.accountHint ? ` · ${s.accountHint}` : ''}
                          </button>
                        </td>
                        <td>{u.length ? `${u[0]!.label} – ${u[u.length - 1]!.label} (${u.length})` : '—'}</td>
                        <td className="text-right font-mono">{m2(a.avgMonthlyCreditsAed)}</td>
                        <td className="text-right font-mono">{a.balanceKnown ? m2(a.avgBalanceAed) : `${m2(a.avgBalanceAed)}*`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <div className="opacity-70">
              Each account's average over its latest {monthsUsed} full months, added up{combined.rows.some((r) => !r.a.balanceKnown) ? '; * some days have no known balance' : ''}.
            </div>
          </div>
        </div>

        {match && req && base && (
          <RequirementMatchCard
            match={match}
            req={req}
            base={base}
            edit={edit}
            setEdit={setEdit}
            saved={saved}
            savedAt={savedAt}
            busy={busy}
            onSave={() => saveInputs(edit, 'Figures saved for this case')}
            onReset={() => window.confirm("Go back to the enquiry's figures for this case?") && saveInputs({}, "Back to the enquiry's figures")}
          />
        )}

        {cur && analysis && (
          <>
            {cur.warnings.length > 0 && <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">{cur.warnings.join(' · ')}</div>}
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Bank</span>
                <input value={cur.bankName} onChange={(e) => patchCur({ bankName: e.target.value })} placeholder="Bank name" className="h-7 w-36 rounded-md border border-black/10 px-1.5" />
              </label>
              <label className="block">
                <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Currency</span>
                <select value={cur.currency} onChange={(e) => patchCur({ currency: e.target.value })} className="h-7 rounded-md border border-black/10 px-1">
                  <option>AED</option>
                  <option>USD</option>
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Opening balance (before the first line)</span>
                <input
                  type="number"
                  step="0.01"
                  value={cur.openingBalance ?? ''}
                  onChange={(e) => patchCur({ openingBalance: e.target.value === '' ? null : Number(e.target.value) })}
                  className="h-7 w-36 rounded-md border border-black/10 px-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Statement from</span>
                <input
                  type="date"
                  value={shownPeriod?.from ?? ''}
                  onChange={(e) => e.target.value && setPeriod(e.target.value, shownPeriod?.to ?? e.target.value)}
                  className="h-7 rounded-md border border-black/10 px-1"
                  data-testid="cto-period-from"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-semibold opacity-70 mb-0.5">to</span>
                <input
                  type="date"
                  value={shownPeriod?.to ?? ''}
                  onChange={(e) => e.target.value && setPeriod(shownPeriod?.from ?? e.target.value, e.target.value)}
                  className="h-7 rounded-md border border-black/10 px-1"
                  data-testid="cto-period-to"
                />
              </label>
              {periodLook && <span className={`px-2 py-1 rounded-md font-semibold ${periodLook.cls}`}>{periodLook.text}</span>}
              {cur.periodSource === 'edited' && !cur.periodReset && (
                <button type="button" onClick={() => patchCur({ periodReset: true })} className="flex items-center gap-1 text-[#0E6954] font-semibold">
                  <RotateCcw className="w-3 h-3" /> Use the statement's period
                </button>
              )}
              {cur.attachmentUrl && (
                <a href={cur.attachmentUrl} target="_blank" rel="noreferrer" className="underline text-[#0E6954]">
                  Open original
                </a>
              )}
              <span className="opacity-70">Read by: {cur.method}</span>
            </div>

            {analysis.notes.length > 0 && (
              <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-950 space-y-0.5" data-testid="cto-notes">
                {analysis.notes.map((n) => (
                  <div key={n} className="flex gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-px" />
                    <span>{n}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid lg:grid-cols-[1.25fr_1fr] gap-3">
              <div>
                <div className="font-bold mb-1">Monthly CTO & average balance ({analysis.currency})</div>
                <table className="w-full text-[11px]">
                  <thead className="text-left opacity-70">
                    <tr>
                      <th>Month</th>
                      <th>Days</th>
                      <th className="text-right">CTO (counted)</th>
                      <th className="text-right">All credits</th>
                      <th className="text-right">Debits</th>
                      <th className="text-right">Avg bal</th>
                      <th className="text-right">Min bal</th>
                      <th className="text-center" title="Opening + credits − debits = closing">
                        Adds up
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.months.map((m) => (
                      <tr
                        key={m.month}
                        data-testid="cto-month-row"
                        className={`border-t border-black/5 ${m.inAverage ? '' : 'opacity-55'}`}
                        title={m.inAverage ? 'Used in the averages' : m.partial ? 'Part month: not in the averages' : 'Earlier month: not in the averages'}
                      >
                        <td className="whitespace-nowrap">
                          {m.inAverage ? <span className="text-[#0E6954]">● </span> : <span className="opacity-40">○ </span>}
                          {m.label}
                        </td>
                        <td className="whitespace-nowrap">{m.partial ? `${m.firstDay}–${m.lastDay} (part)` : m.daysInMonth}</td>
                        <td className="text-right font-mono font-bold">{m2(m.credits)}</td>
                        <td className="text-right font-mono">{m2(m.creditsAll)}</td>
                        <td className="text-right font-mono">{m2(m.debits)}</td>
                        <td className="text-right font-mono">{m2(m.avgDailyBalance)}</td>
                        <td className={`text-right font-mono ${m.minDailyBalance != null && m.minDailyBalance < 0 ? 'text-red-600' : ''}`}>{m2(m.minDailyBalance)}</td>
                        <td className="text-center">
                          {m.balanceMatches == null ? (
                            '—'
                          ) : m.balanceMatches ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 inline" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-red-600 inline" />
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-black/20 font-bold">
                      <td colSpan={2}>Average of {analysis.averageMonths}</td>
                      <td className="text-right font-mono">{m2(analysis.avgMonthlyCredits)}</td>
                      <td colSpan={2} />
                      <td className="text-right font-mono">{analysis.balanceKnown ? m2(analysis.avgBalance) : '—'}</td>
                      <td className="text-right font-mono">{m2(analysis.lowestBalance)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
                {used.length > 0 && (
                  <div data-testid="cto-working" className="mt-2 p-2 rounded-lg bg-black/[0.03] font-mono text-[10.5px] leading-relaxed space-y-0.5">
                    <div>
                      <b>Average CTO</b> = ({used.map((m) => m2(m.credits)).join(' + ')}) ÷ {used.length} = {m2(analysis.averageCredits)} ÷ {used.length} ={' '}
                      <b>{m2(analysis.avgMonthlyCredits)}</b> {analysis.currency}
                      {usd ? ` × 3.6725 = AED ${m2(analysis.avgMonthlyCreditsAed)}` : ''}
                    </div>
                    {analysis.balanceKnown && (
                      <div>
                        <b>Average balance</b> = ({used.map((m) => m2(m.avgDailyBalance)).join(' + ')}) ÷ {used.length} = <b>{m2(analysis.avgBalance)}</b> {analysis.currency}
                        {usd ? ` × 3.6725 = AED ${m2(analysis.avgBalanceAed)}` : ''}
                      </div>
                    )}
                    <div className="font-sans opacity-70">
                      ● months used: the latest {monthsUsed} full months. A month's average balance = the sum of each day's closing balance ÷ the days covered. Credits
                      left out (own transfers, loans, refunds, returned cheques) are in “All credits” but not in the CTO.
                    </div>
                  </div>
                )}
                {analysis.topPayer && (
                  <div className="mt-1 opacity-80">
                    Top payer: {analysis.topPayer.name} ({Math.round(analysis.topPayer.share)}% of credits)
                  </div>
                )}
              </div>
              <div>
                <div className="font-bold mb-1">Statement checks ({cur.bankName || cur.fileName})</div>
                <ul className="space-y-1">
                  {analysis.checks.map((c) => (
                    <li key={c.key} className="flex gap-1.5">
                      {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                      <span>
                        <b>{c.label}</b> — {c.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <div className="font-bold">
                  Transactions ({cur.transactions.length}) — untick “Count” to leave a credit out, or set the line's type
                  {analysis.lineIssues.length > 0 && <span className="ml-2 text-red-700">· {analysis.lineIssues.length} line(s) do not add up (in red)</span>}
                </div>
                <ActionButton size="sm" variant="secondary" icon={<Plus className="w-3.5 h-3.5" />} onClick={addLine} disabled={busy} data-testid="cto-add-line">
                  Add line
                </ActionButton>
              </div>
              <div className="max-h-96 overflow-auto border border-black/5 rounded-lg">
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 bg-[var(--bwos-surface-2,#F6F4EF)] text-left z-[1]">
                    <tr>
                      <th className="p-1">Count</th>
                      <th>Date</th>
                      <th>Description</th>
                      <th className="w-24">Debit</th>
                      <th className="w-24">Credit</th>
                      <th className="w-28">Balance</th>
                      <th className="w-36">Type</th>
                      <th className="w-7" />
                    </tr>
                  </thead>
                  <tbody>
                    {cur.transactions.map((t) => {
                      const issue = issueById.get(t.id);
                      const types = t.credit > 0 ? CREDIT_TYPES : DEBIT_TYPES;
                      return (
                        <tr
                          key={t.id}
                          data-testid="cto-line-row"
                          className={`border-t border-black/5 align-top ${issue ? 'bg-red-50' : ''} ${t.credit > 0 && t.excluded ? 'opacity-50' : ''}`}
                        >
                          <td className="p-1 text-center">
                            {t.credit > 0 ? (
                              <input type="checkbox" checked={!t.excluded} onChange={(e) => patchTxn(t.id, { excluded: !e.target.checked })} aria-label="Count this credit" />
                            ) : null}
                          </td>
                          <td>
                            <input type="date" value={t.date} onChange={(e) => e.target.value && patchTxn(t.id, { date: e.target.value })} className={inputCls} aria-label="Date" />
                          </td>
                          <td className="min-w-[200px]">
                            <input value={t.description} onChange={(e) => patchTxn(t.id, { description: e.target.value })} className={inputCls} aria-label="Description" />
                            {issue && (
                              <div className="text-[10px] font-semibold text-red-700 mt-0.5">
                                Previous balance + credit − debit = {m2(issue.expected)}; statement shows {m2(issue.printed)} (difference {m2(issue.difference)})
                              </div>
                            )}
                          </td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={t.debit || ''}
                              onChange={(e) => patchTxn(t.id, { debit: Number(e.target.value) || 0 })}
                              className={`${inputCls} font-mono`}
                              aria-label="Debit"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={t.credit || ''}
                              onChange={(e) => patchTxn(t.id, { credit: Number(e.target.value) || 0 })}
                              className={`${inputCls} font-mono`}
                              aria-label="Credit"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              value={t.balance ?? ''}
                              onChange={(e) => patchTxn(t.id, { balance: e.target.value === '' ? null : Number(e.target.value) })}
                              className={`${inputCls} font-mono ${issue ? 'border-red-400' : ''}`}
                              aria-label="Balance"
                            />
                          </td>
                          <td>
                            <select value={lineType(t)} onChange={(e) => patchTxn(t.id, withLineType(t, e.target.value as LineType))} className={inputCls} aria-label="Type">
                              {types.map((d) => (
                                <option key={d.value} value={d.value}>
                                  {d.label}
                                </option>
                              ))}
                            </select>
                            {t.flags.includes('uncertain') && !t.flags.includes('reviewed') && (
                              <div className="text-[10px] font-semibold text-amber-800 mt-0.5" title="No running balance confirmed whether this is a debit or a credit">
                                Debit or credit? Check
                              </div>
                            )}
                          </td>
                          <td className="text-center">
                            <button type="button" onClick={() => removeLine(t.id)} className="p-1 rounded hover:bg-red-50 text-red-700" aria-label="Remove line" title="Remove line">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
        {!list.length && <div className="text-center py-6 opacity-70">No statements yet. Upload the client's last 6 (salaried) or 12 (self-employed) months.</div>}
      </div>
    </ModalDialog>
  );
}
