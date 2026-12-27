import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Download } from 'lucide-react';
import type { AttendancePolicy, DayCode, MonthDay, MonthRow } from '@shared/attendance-month';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { dayLabel, Field, INPUT, MUTED, Pill, TH } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, StatTile } from '../../ui/kit';

interface Data {
  month: string;
  today: string;
  scope: 'everyone' | 'team' | 'me';
  canEdit: boolean;
  canSetPolicy: boolean;
  seesPay: boolean;
  policy: AttendancePolicy;
  codes: Record<Exclude<DayCode, ''>, { label: string; costs: string }>;
  marks: string[];
  rows: MonthRow[];
  totals: { present: number; late: number; absent: number; paidLeave: number; unpaidLeave: number; hours: number; gross: number; deduction: number; added: number; takenOff: number; net: number };
}
const CELL: Record<string, string> = {
  P: 'bg-emerald-500/14 text-emerald-800 dark:text-emerald-300',
  L: 'bg-amber-500/18 text-amber-800 dark:text-amber-300',
  F: 'bg-sky-500/14 text-sky-800 dark:text-sky-300',
  R: 'bg-sky-500/14 text-sky-800 dark:text-sky-300',
  H: 'bg-amber-500/18 text-amber-800 dark:text-amber-300',
  A: 'bg-rose-500/16 text-rose-800 dark:text-rose-300',
  U: 'bg-rose-500/16 text-rose-800 dark:text-rose-300',
  V: 'bg-violet-500/14 text-violet-800 dark:text-violet-300',
  O: 'text-slate-400',
  PH: 'bg-[#D7B158]/20 text-[#7A5A12] dark:text-[#D7B158]',
  W: 'bg-orange-500/18 text-orange-800 dark:text-orange-300',
};
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }).slice(0, 7);

export function AttendanceSheetPage() {
  const toast = useToast();
  const [asked] = useState(() => new URLSearchParams(window.location.search).get('month') ?? '');
  const [month, setMonth] = useState(() => (/^\d{4}-\d{2}$/.test(asked) ? asked : thisMonth()));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ row: MonthRow | null; date: string; day?: MonthDay } | null>(null);
  const load = useCallback(async () => {
    if (!isLiveReload()) setData(null);
    try {
      setData(await apiGet<Data>(`/api/v1/attendance/month?month=${month}`));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the attendance sheet'));
    }
  }, [month]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['attendance', 'hr']);
  const dates = data?.rows[0]?.days.map((d) => d.date) ?? [];
  const noRecord = data?.rows.filter((r) => r.noRecord) ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="HR & Team"
        title={data?.scope === 'me' ? 'My Attendance' : 'Attendance Sheet'}
        subtitle={data?.canEdit ? 'One letter per day for each person. Choose a day to correct it, or a date at the top to make it a public holiday.' : 'One letter per day. HR and the office admin correct mistakes.'}
        actions={
          <>
            <input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" className={`${INPUT} w-44`} />
            <a href={`/api/v1/attendance/month?month=${month}&format=csv`} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-3.5 text-xs font-medium hover:bg-[var(--bwos-surface-2,#F6F4EF)]"><Download className="w-4 h-4" /> Excel</a>
          </>
        }
      />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? <SkeletonRows rows={8} /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label="Days present" value={data.totals.present} hint={`${data.totals.hours} hours`} tone="emerald" />
            <StatTile label="Late" value={data.totals.late} tone="amber" />
            <StatTile label="Absent" value={data.totals.absent} hint={`${data.totals.unpaidLeave} unpaid leave`} tone="crimson" />
            {data.seesPay ? <StatTile label="Taken off for days" value={fmtMoney(data.totals.deduction)} hint={`To pay ${fmtMoney(data.totals.net)}`} tone="gold" /> : <StatTile label="Paid leave" value={data.totals.paidLeave} tone="gold" />}
          </div>
          {data.rows.length ? (
            <SectionCard noPad>
              <div className="overflow-x-auto p-4">
                <table className="border-separate border-spacing-0.5 text-[11px]" data-testid="attendance-sheet">
                  <thead>
                    <tr>
                      <th className={`${TH} sticky left-0 z-10 bg-[var(--bwos-surface,#FFFFFF)] min-w-40`}>Name</th>
                      {dates.map((d) => {
                        const label = `${dayLabel(d)}${data.policy.holidays.includes(d) ? ', public holiday' : ''}`;
                        const inner = <><span className="block text-[9px] font-normal opacity-70">{dayLabel(d).slice(0, 2)}</span>{Number(d.slice(8))}</>;
                        return (
                          <th key={d} className="p-0 text-center font-semibold">
                            {data.canEdit ? <button type="button" title={label} aria-label={label} onClick={() => setEdit({ row: null, date: d })} className={`w-8 rounded py-1 cursor-pointer hover:bg-[var(--bwos-surface-2,#F1EFE9)] ${d === data.today ? 'text-[#0E6954]' : ''}`}>{inner}</button> : <span title={label} className="block w-8 py-1">{inner}</span>}
                          </th>
                        );
                      })}
                      {['Present', 'Late', 'Absent', 'Leave', 'Hours', ...(data.seesPay ? ['Salary', 'Taken off for days', 'Added', 'Taken off', 'To pay', 'Status'] : [])].map((h) => <th key={h} className="px-2 text-right font-semibold whitespace-nowrap">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.employeeId}>
                        <th scope="row" className="sticky left-0 z-10 bg-[var(--bwos-surface,#FFFFFF)] pr-3 text-left font-semibold whitespace-nowrap">{r.name}<span className={`block text-[10px] font-normal ${MUTED}`}>{r.designation || r.empNo}</span></th>
                        {r.days.map((d) => {
                          const title = `${r.name}, ${dayLabel(d.date)}: ${d.code ? data.codes[d.code].label : 'nothing yet'}${d.in ? `, in ${d.in}` : ''}${d.out ? `, out ${d.out}` : ''}${d.lateMinutes ? `, ${d.lateMinutes} min late` : ''}`;
                          const cls = `flex h-8 w-8 items-center justify-center rounded font-bold ${CELL[d.code] ?? ''}`;
                          return <td key={d.date} className="p-0">{data.canEdit && d.date <= data.today ? <button type="button" title={title} aria-label={title} onClick={() => setEdit({ row: r, date: d.date, day: d })} className={`${cls} cursor-pointer hover:ring-2 hover:ring-[#0E6954]`}>{d.code || '·'}</button> : <span title={title} className={cls}>{d.code || '·'}</span>}</td>;
                        })}
                        {[r.present, r.late, r.absent, r.paidLeave + r.unpaidLeave, r.hours].map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{v}</td>)}
                        {data.seesPay ? <><td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtMoney(r.gross, '')}</td><td className="px-2 text-right tabular-nums whitespace-nowrap font-semibold">{r.noRecord && !r.deduction && r.payStatus === 'To check' ? 'Check' : fmtMoney(r.deduction, '', 2)}</td><td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtMoney(r.added, '', 2)}</td><td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtMoney(r.takenOff, '', 2)}</td><td className="px-2 text-right tabular-nums whitespace-nowrap font-semibold">{fmtMoney(r.net, '', 2)}</td><td className="px-2"><Pill tone={r.payStatus === 'Paid' ? 'emerald' : r.payStatus === 'Approved' ? 'navy' : 'amber'}>{r.payStatus}</Pill></td></> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={`flex flex-wrap gap-x-4 gap-y-1.5 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] px-4 py-3 text-[11px] ${MUTED}`}>
                {Object.entries(data.codes).map(([c, v]) => <span key={c} title={v.costs}><b className={`mr-1 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 ${CELL[c] ?? ''}`}>{c}</b>{v.label}</span>)}
              </div>
            </SectionCard>
          ) : <SectionCard><EmptyState icon={<CalendarDays className="w-5 h-5" />} title="No staff on the sheet" description="People appear here once HR adds their staff record and links it to their sign-in." /></SectionCard>}
          {data.canEdit && noRecord.length ? <p className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs">No check-in at all this month: {noRecord.map((r) => r.name).join(', ')}. Nothing is deducted for them until you mark their days, because they may not use check-in.</p> : null}
          {data.seesPay ? <p className={`text-xs ${MUTED}`}>Attendance is not kept for the Owners and the office admin, so they are not on this sheet. Their salary is on <Link to={`/pay-salaries?month=${month}`} className="font-semibold underline">Pay Salaries</Link>, with the same amounts for everybody here.</p> : null}
          {data.canEdit ? <LateRule data={data} onSaved={load} /> : data.policy.latesPerDay ? <p className={`text-xs ${MUTED}`}>Every {data.policy.latesPerDay} late days cost one day of pay.</p> : null}
        </>
      ) : null}
      {edit && data ? <MarkDialog edit={edit} data={data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast.success('Saved'); void load(); }} /> : null}
    </div>
  );
}

function LateRule({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const toast = useToast();
  const [n, setN] = useState(String(data.policy.latesPerDay));
  return (
    <SectionCard title="Late rule" subtitle="How many late days cost one day of pay. 0 means being late costs nothing.">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); apiPut('/api/v1/attendance/policy', { latesPerDay: Number(n) }).then(() => { toast.success('Late rule saved'); onSaved(); }).catch((err) => toast.error(err)); }}>
        <Field label="Late days for one day of pay"><input type="number" min={0} max={31} required disabled={!data.canSetPolicy} value={n} onChange={(e) => setN(e.target.value)} className={`${INPUT} w-40`} /></Field>
        {data.canSetPolicy ? <ActionButton type="submit" variant="primary" disabled={n === String(data.policy.latesPerDay)}>Save</ActionButton> : <p className={`pb-2 text-xs ${MUTED}`}>Only an Owner or the office admin changes this.</p>}
      </form>
    </SectionCard>
  );
}

function MarkDialog({ edit, data, onClose, onSaved }: { edit: { row: MonthRow | null; date: string; day?: MonthDay }; data: Data; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const holiday = data.policy.holidays.includes(edit.date);
  const [status, setStatus] = useState(edit.row ? '' : holiday ? 'Working day' : 'Public holiday');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/v1/attendance/month/mark', { date: edit.date, employeeId: edit.row?.employeeId ?? null, status, reason });
      onSaved();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  const d = edit.day;
  return (
    <ModalDialog open onClose={onClose} title={edit.row ? `${edit.row.name}, ${dayLabel(edit.date)}` : dayLabel(edit.date)} maxWidth="max-w-md">
      <form onSubmit={save} className="space-y-4" data-testid="attendance-mark">
        {edit.row ? (
          <>
            <p className="text-sm">Now: <b>{d?.code ? data.codes[d.code].label : 'nothing yet'}</b>{d?.in ? ` · in ${d.in}` : ''}{d?.out ? ` · out ${d.out}` : ''}{d?.lateMinutes ? ` · ${d.lateMinutes} minutes late` : ''}</p>
            <Field label="Change to"><select required value={status} onChange={(e) => setStatus(e.target.value)} className={INPUT}><option value="">Choose…</option>{data.marks.map((m) => <option key={m} value={m}>{m === 'Remote' ? 'Working from home' : m === 'Field Bank Visit' ? 'Bank or client visit' : m}</option>)}</select></Field>
            <Field label="Reason" hint={`${edit.row.name} gets a message about the change.`}><input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} /></Field>
          </>
        ) : (
          <p className="text-sm">{holiday ? 'This day is a public holiday now. Make it a normal working day again?' : 'Make this day a public holiday for everybody? Nobody is marked absent and nothing is deducted.'}</p>
        )}
        <div className="flex justify-end gap-2"><ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" variant="primary" loading={busy}>{edit.row ? 'Save' : holiday ? 'Make it a working day' : 'Make it a holiday'}</ActionButton></div>
      </form>
    </ModalDialog>
  );
}
