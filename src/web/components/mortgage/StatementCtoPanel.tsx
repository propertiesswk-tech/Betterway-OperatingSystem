// CTO (credit turnover) and average balance from the client's bank statements, opened from the pipeline card.
// Upload a PDF or photo in any language (or paste the text); every transaction is listed with debit / credit / balance.
// Leave a credit out or fix a line and the monthly CTO, average daily balance and checks update at once.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Trash2, Upload, XCircle } from 'lucide-react';
import { analyzeStatement, type StatementTxn } from '@shared/mortgage/statement-analysis';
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
  const [active, setActive] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bankName, setBankName] = useState('');
  const [paste, setPaste] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function load(selectId?: number) {
    const res = await apiGet<{ statements: Statement[] }>(`/api/pipeline/cases/${encodeURIComponent(caseId)}/statements`);
    setList(res.statements || []);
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
                  <div className="mt-1 opacity-80">Top payer: {analysis.topPayer.name} ({Math.round(analysis.topPayer.share * 100)}% of credits)</div>
                )}
              </div>
              <div>
                <div className="font-bold mb-1">Checks</div>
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
