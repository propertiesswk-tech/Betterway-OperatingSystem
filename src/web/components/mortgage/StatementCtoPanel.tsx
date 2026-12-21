// CTO (credit turnover) and average balance from the client's bank statements, opened from the pipeline card.
// Upload a PDF or photo in any language (or paste the text); every transaction is listed with debit / credit / balance.
// Leave a credit out or fix a line and the monthly CTO, average daily balance and checks update at once.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw, Trash2, Upload, XCircle } from 'lucide-react';
import { analyzeStatement, type StatementTxn } from '@shared/mortgage/statement-analysis';
import {
  matchStatementRequirements,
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
  transactions: StatementTxn[];
  warnings: string[];
  attachmentUrl: string;
  holder: StatementHolder | null;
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

/**
 * Do the case's statements show what the case needs? Declared figures come from the enquiry and the case;
 * they can be changed here to test (not saved: update the enquiry to keep them).
 */
function RequirementMatchCard({ statements, base }: { statements: Statement[]; base: StatementRequirements }) {
  const [edit, setEdit] = useState<Partial<StatementRequirements>>({});
  const req = { ...base, ...edit };
  const match = useMemo(
    () =>
      matchStatementRequirements(
        statements.map((s) => ({
          label: s.bankName || s.fileName,
          bankName: s.bankName,
          transactions: s.transactions,
          openingBalance: s.openingBalance,
          currency: s.currency,
          holder: s.holder,
        })),
        req,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [statements, base, edit],
  );
  const numField = (key: 'declaredIncomeAed' | 'declaredEmisAed' | 'creditCardLimitsAed', label: string) => (
    <label className="block">
      <span className="block text-[10px] font-semibold opacity-70 mb-0.5">{label}</span>
      <input
        type="number"
        min={0}
        value={req[key] ?? ''}
        onChange={(e) => setEdit((p) => ({ ...p, [key]: e.target.value === '' ? (key === 'creditCardLimitsAed' ? 0 : null) : Number(e.target.value) }))}
        className="h-7 w-full px-1.5 rounded-md border border-black/10 bg-white text-[11px] font-mono"
      />
    </label>
  );
  return (
    <div className="p-3 rounded-xl border border-[#0E6954]/25 bg-white space-y-3" data-testid="cto-requirement-match">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-sm">Does the statement match the case?</div>
          <div className="opacity-70">
            {PROFILE_LABEL[req.employmentProfile] || req.employmentProfile} · needs {match.monthsRequired} months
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
        <div className="flex items-center justify-between mb-1">
          <span className="font-semibold">What the client declared (from the enquiry and the case)</span>
          {Object.keys(edit).length > 0 && (
            <button type="button" onClick={() => setEdit({})} className="flex items-center gap-1 text-[#0E6954] font-semibold">
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {numField('declaredIncomeAed', 'Monthly income (AED)')}
          <label className="block md:col-span-2">
            <span className="block text-[10px] font-semibold opacity-70 mb-0.5">Employer</span>
            <input
              value={req.employerName}
              onChange={(e) => setEdit((p) => ({ ...p, employerName: e.target.value }))}
              placeholder="As on the salary certificate"
              className="h-7 w-full px-1.5 rounded-md border border-black/10 bg-white text-[11px]"
            />
          </label>
          {numField('declaredEmisAed', 'Loan EMIs / month (AED)')}
          {numField('creditCardLimitsAed', 'Card limits (AED)')}
        </div>
        {Object.keys(edit).length > 0 && <div className="mt-1 opacity-70">Changed here to test only. Update the enquiry to keep these figures.</div>}
      </div>

      {match.salaryByMonth.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">Salary by month:</span>
          {match.salaryByMonth.map((m) => (
            <span
              key={m.month}
              className={`px-2 py-0.5 rounded-md font-mono ${m.notYetDue ? 'bg-black/5 opacity-60' : m.amount > 0 ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-700'}`}
              title={m.payer ? `Paid by ${m.payer}${m.day ? ` on day ${m.day}` : ''}` : undefined}
            >
              {m.label} {m.notYetDue ? 'not yet due' : m.amount > 0 ? Math.round(m.amount).toLocaleString() : 'none'}
            </span>
          ))}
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
              <td className="py-1.5 pl-1" title={STATUS_STYLE[c.status].word}>{STATUS_STYLE[c.status].icon}</td>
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

const money = (n: number | null | undefined, cur = 'AED') => (n == null ? '—' : `${cur} ${Math.round(n).toLocaleString()}`);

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
  const [requirements, setRequirements] = useState<StatementRequirements | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bankName, setBankName] = useState('');
  const [paste, setPaste] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function load(selectId?: number) {
    const res = await apiGet<{ statements: Statement[]; requirements?: StatementRequirements }>(`/api/pipeline/cases/${encodeURIComponent(caseId)}/statements`);
    setList(res.statements || []);
    if (res.requirements) setRequirements(res.requirements);
    setActive(selectId ?? res.statements?.[0]?.id ?? null);
    setDirty(false);
  }
  useEffect(() => {
    load().catch((e) => toast.error(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId]);

  const cur = list.find((s) => s.id === active) || null;
  const analysis = useMemo(
    () => (cur ? analyzeStatement(cur.transactions, { openingBalance: cur.openingBalance, currency: cur.currency }) : null),
    [cur],
  );
  // Several accounts: CTO and balances add up across them (AED).
  const combined = useMemo(() => {
    let cto = 0;
    let bal = 0;
    for (const s of list) {
      const a = analyzeStatement(s.transactions, { openingBalance: s.openingBalance, currency: s.currency });
      cto += a.avgMonthlyCreditsAed;
      bal += a.avgBalanceAed;
    }
    return { cto, bal };
  }, [list]);

  function patchTxn(id: string, patch: Partial<StatementTxn>) {
    if (!cur) return;
    setList((prev) =>
      prev.map((s) => (s.id === cur.id ? { ...s, transactions: s.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)) } : s)),
    );
    setDirty(true);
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
      await apiPut(`/api/pipeline/statements/${cur.id}`, { transactions: cur.transactions, openingBalance: cur.openingBalance, currency: cur.currency, bankName: cur.bankName });
      toast.success('Statement saved');
      await load(cur.id);
    });

  const onDelete = () =>
    cur &&
    window.confirm(`Remove ${cur.fileName} from this case's CTO?`) &&
    run(async () => {
      await apiDelete(`/api/pipeline/statements/${cur.id}`);
      await load();
    });

  const inputCls = 'h-7 px-1.5 rounded-md border border-black/10 bg-white text-[11px] w-full';

  return (
    <ModalDialog
      open
      onClose={onClose}
      maxWidth="max-w-6xl"
      title={`CTO & Average Balance · ${caseLabel}`}
      subtitle="Bank statements in any language: every debit and credit is read; leave out own transfers, loans or returned cheques and the figures update at once."
      footer={
        <>
          {cur && (
            <ActionButton variant="secondary" size="sm" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={onDelete} disabled={busy}>
              Remove statement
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
        <div className="grid md:grid-cols-[1fr_1fr] gap-3">
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-2">
            <div className="font-bold">Add a statement</div>
            <input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Bank name (optional)" className={inputCls} />
            <input ref={fileRef} type="file" accept="application/pdf,image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <ActionButton size="sm" variant="gold" icon={<Upload className="w-3.5 h-3.5" />} onClick={() => fileRef.current?.click()} disabled={busy}>
              {busy ? 'Reading…' : 'Upload PDF / photo'}
            </ActionButton>
            <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="…or paste statement lines (date, description, amounts, balance)" className="w-full p-2 rounded-md border border-black/10 bg-white text-[11px]" />
            <ActionButton size="sm" variant="secondary" onClick={onPaste} disabled={busy || paste.trim().length < 20}>
              Read pasted text
            </ActionButton>
          </div>
          <div className="p-3 rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/20 space-y-1">
            <div className="font-bold text-[#0E6954]">All accounts combined ({list.length})</div>
            <div className="text-lg font-mono font-bold">{fmtMoney(combined.cto)} <span className="text-[11px] font-sans opacity-70">avg monthly CTO</span></div>
            <div className="text-lg font-mono font-bold">{fmtMoney(combined.bal)} <span className="text-[11px] font-sans opacity-70">avg daily balance</span></div>
            <div className="flex flex-wrap gap-1.5 pt-2">
              {list.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => !dirty || window.confirm('Discard unsaved corrections?') ? (setActive(s.id), setDirty(false)) : undefined}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${s.id === active ? 'bg-[#0E6954] text-white' : 'bg-white border border-black/10'}`}
                >
                  {s.bankName || s.fileName}
                  {s.accountHint ? ` · ${s.accountHint}` : ''}
                </button>
              ))}
            </div>
          </div>
        </div>

        {list.length > 0 && requirements && <RequirementMatchCard statements={list} base={requirements} />}

        {cur && analysis && (
          <>
            {cur.warnings.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">{cur.warnings.join(' · ')}</div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1">
                Currency
                <select value={cur.currency} onChange={(e) => { setList((p) => p.map((s) => (s.id === cur.id ? { ...s, currency: e.target.value } : s))); setDirty(true); }} className="h-7 rounded-md border border-black/10 px-1">
                  <option>AED</option>
                  <option>USD</option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                Opening balance
                <input type="number" value={cur.openingBalance ?? ''} onChange={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); setList((p) => p.map((s) => (s.id === cur.id ? { ...s, openingBalance: v } : s))); setDirty(true); }} className="h-7 w-28 rounded-md border border-black/10 px-1" />
              </label>
              {cur.attachmentUrl && (
                <a href={cur.attachmentUrl} target="_blank" rel="noreferrer" className="underline text-[#0E6954]">Open original</a>
              )}
              <span className="opacity-70">Read by: {cur.method}</span>
            </div>

            <div className="grid lg:grid-cols-[1.1fr_1fr] gap-3">
              <div>
                <div className="font-bold mb-1">Monthly CTO & average balance</div>
                <table className="w-full text-[11px]">
                  <thead className="text-left opacity-70">
                    <tr><th>Month</th><th className="text-right">CTO (counted)</th><th className="text-right">All credits</th><th className="text-right">Debits</th><th className="text-right">Avg bal</th><th className="text-right">Min bal</th></tr>
                  </thead>
                  <tbody>
                    {analysis.months.map((m) => (
                      <tr key={m.month} className="border-t border-black/5">
                        <td>{m.label}</td>
                        <td className="text-right font-mono font-bold">{money(m.credits, '')}</td>
                        <td className="text-right font-mono">{money(m.creditsAll, '')}</td>
                        <td className="text-right font-mono">{money(m.debits, '')}</td>
                        <td className="text-right font-mono">{money(m.avgDailyBalance, '')}</td>
                        <td className={`text-right font-mono ${m.minDailyBalance != null && m.minDailyBalance < 0 ? 'text-red-600' : ''}`}>{money(m.minDailyBalance, '')}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-black/20 font-bold">
                      <td>Average</td>
                      <td className="text-right font-mono">{money(analysis.avgMonthlyCredits, analysis.currency)}</td>
                      <td colSpan={2} />
                      <td className="text-right font-mono">{money(analysis.avgBalance, analysis.currency)}</td>
                      <td className="text-right font-mono">{money(analysis.lowestBalance, '')}</td>
                    </tr>
                  </tbody>
                </table>
                {analysis.topPayer && (
                  <div className="mt-1 opacity-80">Top payer: {analysis.topPayer.name} ({Math.round(analysis.topPayer.share)}% of credits)</div>
                )}
              </div>
              <div>
                <div className="font-bold mb-1">Statement checks ({cur.bankName || cur.fileName})</div>
                <ul className="space-y-1">
                  {analysis.checks.map((c) => (
                    <li key={c.key} className="flex gap-1.5">
                      {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                      <span><b>{c.label}</b> — {c.detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div>
              <div className="font-bold mb-1">Transactions ({cur.transactions.length}) — untick “Count” to leave a credit out of CTO</div>
              <div className="max-h-80 overflow-auto border border-black/5 rounded-lg">
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 bg-[var(--bwos-surface-2,#F6F4EF)] text-left">
                    <tr><th className="p-1">Count</th><th>Date</th><th>Description</th><th className="w-24">Debit</th><th className="w-24">Credit</th><th className="w-24">Balance</th><th>Flags</th></tr>
                  </thead>
                  <tbody>
                    {cur.transactions.map((t) => (
                      <tr key={t.id} className={`border-t border-black/5 ${t.excluded ? 'opacity-50' : ''}`}>
                        <td className="p-1 text-center"><input type="checkbox" checked={!t.excluded} onChange={(e) => patchTxn(t.id, { excluded: !e.target.checked })} aria-label="Count this line" /></td>
                        <td><input type="date" value={t.date} onChange={(e) => patchTxn(t.id, { date: e.target.value })} className={inputCls} /></td>
                        <td className="min-w-[200px]"><input value={t.description} onChange={(e) => patchTxn(t.id, { description: e.target.value })} className={inputCls} /></td>
                        <td><input type="number" value={t.debit || ''} onChange={(e) => patchTxn(t.id, { debit: Number(e.target.value) || 0 })} className={inputCls} /></td>
                        <td><input type="number" value={t.credit || ''} onChange={(e) => patchTxn(t.id, { credit: Number(e.target.value) || 0 })} className={inputCls} /></td>
                        <td><input type="number" value={t.balance ?? ''} onChange={(e) => patchTxn(t.id, { balance: e.target.value === '' ? null : Number(e.target.value) })} className={inputCls} /></td>
                        <td className="opacity-70 whitespace-nowrap">{t.flags.join(', ')}</td>
                      </tr>
                    ))}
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
