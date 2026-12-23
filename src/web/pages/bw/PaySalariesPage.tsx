import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Banknote, Check, Download, FileText, Landmark, Plus, Trash2 } from 'lucide-react';
import { ADDITION_NAMES, DEDUCTION_NAMES, monthName, nextPeriod, PAY_METHODS, salaryOf, type PayMethod, type SalaryMonth, type SalaryRow, type SalaryStatus } from '@shared/salary';
import { apiGet, apiPost, apiPut, downloadAuthFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { Chips, count, dayLabel, Field, INPUT, MUTED, Pill, type Tone } from '../../components/staff/bits';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, StatTile } from '../../ui/kit';

const LINE = 'border-[var(--bwos-border,rgba(7,14,26,0.1))]';
const TONE: Record<SalaryStatus, Tone> = { 'To check': 'amber', Approved: 'navy', Paid: 'emerald' };
const money = (n: number) => fmtMoney(n, 'AED', 2);
const dubaiToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
/** Until the 20th people still work on last month's salaries. */
const usualMonth = () => {
  const d = dubaiToday();
  return Number(d.slice(8)) < 20 ? nextPeriod(d.slice(0, 7), -1) : d.slice(0, 7);
};
type Filter = 'all' | SalaryStatus;

export function PaySalariesPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const asked = params.get('month') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : usualMonth();
  const [data, setData] = useState<SalaryMonth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [chosen, setChosen] = useState<number[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'approve' | 'pay' | null>(null);
  const [slip, setSlip] = useState<StudioDocumentPayload | null>(null);

  const load = useCallback(async () => {
    if (!isLiveReload()) setData(null);
    try {
      setData(await apiGet<SalaryMonth>(`/api/v1/salaries?month=${month}`));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the salaries'));
    }
  }, [month]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['attendance', 'hr']);

  const goTo = (m: string) => {
    setChosen([]);
    setParams((p) => { const n = new URLSearchParams(p); n.set('month', m); return n; }, { replace: true });
  };
  const rows = data?.rows ?? [];
  const shown = filter === 'all' ? rows : rows.filter((r) => r.status === filter);
  const ready = (r: SalaryRow) => r.canAct && ((r.status === 'To check' && r.gross > 0 && r.net >= 0) || (r.status === 'Approved' && !r.changedAed));
  const picked = rows.filter((r) => chosen.includes(r.employeeId) && ready(r));
  // Nothing ticked means everybody who is ready.
  const forStep = (s: SalaryStatus) => (picked.length ? picked : rows.filter(ready)).filter((r) => r.status === s);
  const toApprove = forStep('To check');
  const toPay = forStep('Approved');
  const toggle = (id: number) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const open = rows.find((r) => r.employeeId === openId) ?? null;
  const bankReady = rows.some((r) => r.status !== 'To check' && r.method === PAY_METHODS[0]);

  async function download(path: string, name: string | null) {
    try {
      await downloadAuthFile(path, name);
    } catch (e) {
      toast.error(e);
    }
  }
  async function openSlip(id: number) {
    try {
      setSlip((await apiGet<{ document: StudioDocumentPayload }>(`/api/hr-desk/documents/${id}`)).document);
    } catch (e) {
      toast.error(e);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="HR & Team"
        title="Pay Salaries"
        subtitle={data && !data.canPay ? 'The salaries of the month. HR and the Owners approve and pay them.' : 'Check each salary, approve it, send the bank file, then mark it as paid. The days come from the attendance sheet.'}
        actions={
          <>
            <input type="month" value={month} max={dubaiToday().slice(0, 7)} onChange={(e) => e.target.value && goTo(e.target.value)} aria-label="Salary month" className={`${INPUT} w-44`} />
            <ActionButton icon={<Download className="w-4 h-4" />} onClick={() => void download(`/api/v1/salaries/${month}/sheet`, `salaries-${month}.csv`)}>Excel</ActionButton>
          </>
        }
      />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? <SkeletonRows rows={8} /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label={`${monthName(month)}, AED`} value={fmtMoney(data.totals.net, '', 2)} hint={count(data.totals.people, 'person', 'people')} tone="navy" />
            <StatTile label="Paid, AED" value={fmtMoney(data.totals.paid, '', 2)} hint={count(rows.filter((r) => r.status === 'Paid').length, 'person', 'people')} tone="emerald" />
            <StatTile label="Still to pay, AED" value={fmtMoney(data.totals.left, '', 2)} tone="amber" />
            <StatTile label="Taken off for days, AED" value={fmtMoney(data.totals.attendance, '', 2)} hint={`Added ${fmtMoney(data.totals.additions, '')}, taken off ${fmtMoney(data.totals.deductions, '')}`} tone="gold" />
          </div>
          {data.running ? <p className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-sm">{monthName(month)} is not finished. Days after today are not counted yet, so a later absence changes the amount.</p> : null}

          {rows.length ? (
            <SectionCard noPad>
              <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${LINE}`}>
                <Chips label="Show" value={filter} onChange={setFilter} options={[{ value: 'all' as Filter, label: 'Everyone', count: rows.length }, ...(['To check', 'Approved', 'Paid'] as const).map((s) => ({ value: s as Filter, label: s, count: rows.filter((r) => r.status === s).length }))]} />
                {data.canPay ? (
                  <div className="flex flex-wrap gap-2">
                    <ActionButton variant="primary" icon={<Check className="w-4 h-4" />} disabled={!toApprove.length} onClick={() => setConfirm('approve')} data-testid="approve-salaries">Approve{toApprove.length ? ` (${toApprove.length})` : ''}</ActionButton>
                    <ActionButton icon={<Landmark className="w-4 h-4" />} disabled={!bankReady} onClick={() => void download(`/api/v1/salaries/${month}/bank-file`, null)}>Bank file</ActionButton>
                    <ActionButton variant="gold" icon={<Banknote className="w-4 h-4" />} disabled={!toPay.length} onClick={() => setConfirm('pay')} data-testid="pay-salaries">Mark as paid{toPay.length ? ` (${toPay.length})` : ''}</ActionButton>
                  </div>
                ) : null}
              </div>
              <ul data-testid="salary-list">
                {shown.map((r) => (
                  <li key={r.employeeId} className={`flex items-start gap-3 border-b px-4 py-3 last:border-b-0 ${LINE}`}>
                    {data.canPay ? <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[#0E6954] disabled:opacity-30" aria-label={`Choose ${r.name}`} disabled={!ready(r)} checked={chosen.includes(r.employeeId) && ready(r)} onChange={() => toggle(r.employeeId)} /> : null}
                    <button type="button" onClick={() => setOpenId(r.employeeId)} data-testid={`salary-${r.employeeId}`} className="grid min-w-0 flex-1 cursor-pointer grid-cols-2 gap-x-4 gap-y-1 text-left md:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_minmax(0,1.1fr)] md:items-center">
                      <span className="col-span-2 min-w-0 md:col-span-1">
                        <span className="block truncate text-sm font-semibold">{r.name}</span>
                        <span className={`block truncate text-xs ${MUTED}`}>{r.designation || r.empNo}</span>
                      </span>
                      <Amount label="Monthly salary" value={r.gross} />
                      <Amount label={r.daysNotPaid ? count(r.daysNotPaid, 'day') + ' not paid' : 'Days'} value={-r.attendance} />
                      <Amount label="Added or taken off" value={r.additions - r.deductions} />
                      <span className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
                        <span className="text-base font-bold tabular-nums">{money(r.net)}</span>
                        <Pill tone={TONE[r.status]}>{r.status}</Pill>
                      </span>
                      {r.check.length ? <span className="col-span-2 text-xs text-amber-700 dark:text-amber-300 md:col-span-5">{r.check.join('. ')}.</span> : null}
                      {data.canPay && !r.canAct && r.status !== 'Paid' ? <span className={`col-span-2 text-xs md:col-span-5 ${MUTED}`}>An Owner approves and pays this salary.</span> : null}
                    </button>
                  </li>
                ))}
                {!shown.length ? <li className={`px-4 py-6 text-sm ${MUTED}`}>Nobody here.</li> : null}
              </ul>
            </SectionCard>
          ) : (
            <SectionCard><EmptyState icon={<Banknote className="w-5 h-5" />} title="Nobody is on the salary list" description="People appear here once their monthly salary is on the staff file." /></SectionCard>
          )}
          <p className={`text-xs ${MUTED}`}>One day of pay is the monthly salary divided by the working days of the month, Sundays and public holidays left out.</p>
        </>
      ) : null}

      {open && data ? <SalaryDialog key={`${open.employeeId}:${open.status}`} row={open} data={data} onClose={() => setOpenId(null)} onChanged={setData} onSlip={(id) => void openSlip(id)} /> : null}
      {confirm && data ? (
        <ConfirmStep
          step={confirm}
          rows={confirm === 'approve' ? toApprove : toPay}
          data={data}
          onClose={() => setConfirm(null)}
          onDone={(next) => { setData(next); setConfirm(null); setChosen([]); }}
        />
      ) : null}
      {slip ? <DocumentPreviewStudio open document={slip} onClose={() => setSlip(null)} /> : null}
    </div>
  );
}

function Amount({ label, value }: { label: string; value: number }) {
  return (
    <span className="min-w-0">
      <span className={`block truncate text-[11px] ${MUTED}`}>{label}</span>
      <span className="block text-sm tabular-nums">{value ? fmtMoney(value, '', 2) : '0'}</span>
    </span>
  );
}

function ConfirmStep({ step, rows, data, onClose, onDone }: { step: 'approve' | 'pay'; rows: SalaryRow[]; data: SalaryMonth; onClose: () => void; onDone: (d: SalaryMonth) => void }) {
  const toast = useToast();
  const [paidOn, setPaidOn] = useState(data.today);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const total = rows.reduce((s, r) => s + r.net, 0);
  const look = rows.filter((r) => r.check.length);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const next = await apiPost<SalaryMonth>(`/api/v1/salaries/${data.month}/${step}`, { employeeIds: rows.map((r) => r.employeeId), ...(step === 'pay' ? { paidOn, reference } : {}) });
      toast.success(step === 'approve' ? 'Approved. Now send the bank file and mark them as paid.' : 'Marked as paid. Everyone got the payslip.');
      onDone(next);
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title={step === 'approve' ? `Approve ${count(rows.length, 'salary', 'salaries')}` : `Mark ${count(rows.length, 'salary', 'salaries')} as paid`} maxWidth="max-w-lg">
      <form onSubmit={go} className="space-y-4" data-testid={`confirm-${step}`}>
        <p className="text-sm">{monthName(data.month)}, together <b className="tabular-nums">{money(total)}</b>.</p>
        <ul className={`max-h-56 overflow-y-auto rounded-xl border ${LINE}`}>
          {rows.map((r) => <li key={r.employeeId} className={`flex justify-between gap-3 border-b px-3 py-2 text-sm last:border-b-0 ${LINE}`}><span className="min-w-0 truncate">{r.name}{step === 'pay' ? <span className={`block text-[11px] ${MUTED}`}>{r.method}</span> : null}</span><span className="tabular-nums">{money(r.net)}</span></li>)}
        </ul>
        {step === 'approve' ? (
          <>
            <p className={`text-xs ${MUTED}`}>The salary and the days are fixed from now on. You can open a salary again until it is paid.</p>
            {data.running ? <p className="text-xs text-amber-700 dark:text-amber-300">The month is not finished. A later absence is not taken off unless you open the salary again.</p> : null}
            {look.length ? <p className="text-xs text-amber-700 dark:text-amber-300">Look again at: {look.map((r) => r.name).join(', ')}.</p> : null}
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Paid on"><input type="date" required min={`${data.month}-01`} max={data.today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={INPUT} /></Field>
              <Field label="Bank reference" hint="If you have one."><input maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} className={INPUT} /></Field>
            </div>
            <p className={`text-xs ${MUTED}`}>Do this after the bank sent the money. The system does not move money. Each person gets a message and the payslip.</p>
          </>
        )}
        <div className="flex justify-end gap-2"><ActionButton variant="ghost" onClick={onClose}>Not now</ActionButton><ActionButton type="submit" variant={step === 'approve' ? 'primary' : 'gold'} loading={busy} disabled={!rows.length}>{step === 'approve' ? 'Approve' : 'Mark as paid'}</ActionButton></div>
      </form>
    </ModalDialog>
  );
}

interface Draft {
  kind: 'add' | 'off';
  label: string;
  amount: string;
}

function SalaryDialog({ row, data, onClose, onChanged, onSlip }: { row: SalaryRow; data: SalaryMonth; onClose: () => void; onChanged: (d: SalaryMonth) => void; onSlip: (id: number) => void }) {
  const toast = useToast();
  const editable = row.canAct && row.status === 'To check' && row.gross > 0;
  const [drafts, setDrafts] = useState<Draft[]>(() => row.lines.filter((l) => l.source === 'manual').map((l) => ({ kind: l.amountAed < 0 ? 'off' : 'add', label: l.label, amount: String(Math.abs(l.amountAed)) })));
  const [commissionIds, setCommissionIds] = useState<number[]>(() => row.lines.filter((l) => l.source === 'commission').map((l) => l.refId!));
  const [method, setMethod] = useState<PayMethod>(row.method);
  const [note, setNote] = useState(row.note);
  const [reason, setReason] = useState('');
  const [undo, setUndo] = useState(false);
  const [busy, setBusy] = useState(false);

  const taken = row.lines.filter((l) => l.source === 'commission');
  const commissions = [...taken.map((l) => ({ id: l.refId!, label: l.label, amountAed: l.amountAed })), ...row.commissions.map((c) => ({ id: c.id, label: `Commission ${c.ref}${c.client ? `, ${c.client}` : ''}`, amountAed: c.amountAed }))];
  const fixedLines = row.lines.filter((l) => l.source === 'attendance-correction');
  const manual = drafts.map((d) => ({ label: d.label, amountAed: (d.kind === 'off' ? -1 : 1) * (Number(d.amount) || 0) }));
  const all = editable ? [...manual, ...commissions.filter((c) => commissionIds.includes(c.id)), ...fixedLines] : row.lines;
  const f = salaryOf(row, row.workingDays, row.daysNotPaid, all);
  const change = (i: number, next: Partial<Draft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...next } : x)));

  async function run(fn: () => Promise<SalaryMonth>, done: string, close = true) {
    setBusy(true);
    try {
      onChanged(await fn());
      toast.success(done);
      if (close) onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }
  const save = () => apiPut<SalaryMonth>(`/api/v1/salaries/${data.month}/${row.employeeId}`, { lines: manual.filter((l) => l.amountAed), ...(data.isOwner ? { commissionIds } : {}), method, note });
  const post = (what: string, body: Record<string, unknown> = {}) => apiPost<SalaryMonth>(`/api/v1/salaries/${data.month}/${what}`, { employeeId: row.employeeId, ...body });

  const parts: Array<[string, number]> = [['Basic salary', row.basicAed], ['Housing allowance', row.housingAed], ['Transport allowance', row.transportAed], ['Other allowances', row.otherAed]];
  return (
    <ModalDialog open onClose={onClose} title={row.name} subtitle={`${monthName(data.month)} · ${row.designation || row.empNo}`} maxWidth="max-w-xl">
      <div className="space-y-4" data-testid="salary-dialog">
        <dl className={`divide-y rounded-xl border text-sm ${LINE} divide-[var(--bwos-border,rgba(7,14,26,0.08))]`}>
          {parts.filter(([l, v]) => v || l === 'Basic salary').map(([l, v]) => <Line key={l} label={l} value={v} />)}
          <Line label="Monthly salary" value={f.gross} strong />
          {row.daysNotPaid ? <Line label={`${count(row.daysNotPaid, 'day')} not paid × ${money(f.dayPay)}`} hint={row.daysWhy} value={-f.attendance} /> : <Line label="Days not paid" hint={`${row.workingDays} working days`} value={0} />}
          {all.filter((l) => l.amountAed).map((l, i) => <Line key={i} label={l.label || 'Write what it is for'} value={l.amountAed} />)}
          <Line label="To pay" value={f.net} strong big />
        </dl>
        {row.check.length ? <p className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-sm">{row.check.join('. ')}.</p> : null}
        {row.gross <= 0 ? <Link to={`/e/employees/${row.employeeId}/edit`} className="inline-flex text-sm font-semibold text-[#0E6954] dark:text-emerald-300 underline">Add the salary on the staff file</Link> : null}

        {editable ? (
          <>
            <div className="space-y-2">
              {drafts.map((d, i) => (
                <div key={i} className="grid grid-cols-[1fr_7rem_2.5rem] items-end gap-2">
                  <Field label={d.kind === 'add' ? 'Added for' : 'Taken off for'}>
                    <input list={`names-${d.kind}`} maxLength={120} value={d.label} onChange={(e) => change(i, { label: e.target.value })} className={INPUT} />
                  </Field>
                  <Field label="AED"><input type="number" inputMode="decimal" min={0} step="0.01" value={d.amount} onChange={(e) => change(i, { amount: e.target.value })} className={`${INPUT} tabular-nums`} /></Field>
                  <button type="button" aria-label={`Remove ${d.label || 'this line'}`} title="Remove" onClick={() => setDrafts((x) => x.filter((_, j) => j !== i))} className={`flex h-10 items-center justify-center rounded-xl border cursor-pointer ${LINE}`}><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
              <datalist id="names-add">{ADDITION_NAMES.map((n) => <option key={n} value={n} />)}</datalist>
              <datalist id="names-off">{DEDUCTION_NAMES.map((n) => <option key={n} value={n} />)}</datalist>
              <div className="flex flex-wrap gap-2">
                <ActionButton size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setDrafts((d) => [...d, { kind: 'add', label: 'Overtime', amount: '' }])}>Add to salary</ActionButton>
                <ActionButton size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setDrafts((d) => [...d, { kind: 'off', label: 'Salary advance', amount: '' }])}>Take off</ActionButton>
              </div>
            </div>
            {data.isOwner && commissions.length ? (
              <fieldset className="space-y-1.5">
                <legend className="text-xs font-semibold">Approved commissions to pay with this salary</legend>
                {commissions.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[#0E6954]" checked={commissionIds.includes(c.id)} onChange={() => setCommissionIds((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))} /><span className="min-w-0 flex-1 truncate">{c.label}</span><span className="tabular-nums">{money(c.amountAed)}</span></label>
                ))}
              </fieldset>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Paid by"><select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} className={INPUT}>{PAY_METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
              <Field label="Note" hint="Only HR and the Owners see it."><input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={INPUT} /></Field>
            </div>
          </>
        ) : (
          <p className={`text-xs ${MUTED}`}>
            {[row.approvedBy ? `Approved by ${row.approvedBy}` : '', row.paidOn ? `paid on ${dayLabel(row.paidOn)}${row.paidBy ? ` by ${row.paidBy}` : ''}` : '', row.method, row.reference ? `reference ${row.reference}` : '', row.note].filter(Boolean).join(' · ')}
          </p>
        )}
        {method === PAY_METHODS[0] && row.bankGaps.length && row.status !== 'Paid' ? <p className="text-xs text-amber-700 dark:text-amber-300">Missing for the bank file: {row.bankGaps.join(', ')}. <Link to={`/e/employees/${row.employeeId}/edit`} className="font-semibold underline">Open the staff file</Link></p> : null}

        {undo ? (
          <Field label="Why is the payment taken back?" hint="The payslip is cancelled and the person is told."><input autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} /></Field>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Link to={`/attendance-sheet?month=${data.month}`} className="mr-auto inline-flex min-h-9 items-center text-sm font-semibold text-[#0E6954] dark:text-emerald-300">Attendance sheet</Link>
          {row.documentId ? <ActionButton icon={<FileText className="w-4 h-4" />} onClick={() => onSlip(row.documentId!)}>Payslip</ActionButton> : null}
          {row.canAct && row.status === 'Paid' && row.changedAed ? <ActionButton variant="primary" loading={busy} onClick={() => void run(() => post('carry'), 'The difference is in the next salary')}>Put the difference into next month</ActionButton> : null}
          {row.canAct && row.status === 'Approved' ? <ActionButton loading={busy} onClick={() => void run(() => post('reopen'), 'Open again', false)}>Open again</ActionButton> : null}
          {data.isOwner && row.status === 'Paid' ? <ActionButton variant={undo ? 'danger' : 'secondary'} loading={busy} disabled={undo && reason.trim().length < 3} onClick={() => (undo ? void run(() => post('reopen', { reason }), 'Payment taken back', false) : setUndo(true))}>Take payment back</ActionButton> : null}
          {editable ? (
            <>
              <ActionButton loading={busy} onClick={() => void run(save, 'Saved')}>Save</ActionButton>
              <ActionButton variant="primary" loading={busy} disabled={f.net < 0} onClick={() => void run(async () => { await save(); return apiPost<SalaryMonth>(`/api/v1/salaries/${data.month}/approve`, { employeeIds: [row.employeeId] }); }, `Salary of ${row.name} approved`)}>Save and approve</ActionButton>
            </>
          ) : null}
        </div>
      </div>
    </ModalDialog>
  );
}

function Line({ label, value, hint, strong, big }: { label: string; value: number; hint?: string; strong?: boolean; big?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 px-3 py-2 ${strong ? 'font-bold' : ''} ${big ? 'text-base' : ''}`}>
      <dt className="min-w-0">{label}{hint ? <span className={`block text-xs font-normal ${MUTED}`}>{hint}</span> : null}</dt>
      <dd className="tabular-nums whitespace-nowrap">{fmtMoney(value, '', 2)}</dd>
    </div>
  );
}
