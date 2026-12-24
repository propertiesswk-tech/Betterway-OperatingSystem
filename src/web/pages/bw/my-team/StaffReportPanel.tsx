import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiGet } from '../../../lib/api';
import { extractErrorMessage } from '../../../lib/http-messages';
import { isLiveReload, useLiveReload } from '../../../lib/live';
import { addDays, Chips, dayLabel, MUTED, TH, TR } from '../../../components/staff/bits';
import { ErrorBox, SectionCard, SkeletonRows } from '../../../ui/kit';
import { usePaged } from '../../../components/paging';

interface Row {
  userId: number;
  name: string;
  designation: string;
  daysIn: number;
  daysLate: number;
  lateMinutes: number;
  daysMissing: number;
  calls: number;
  followUps: number;
  enquiries: number;
  cases: number;
  tasksDone: number;
  work: number;
  planned: number;
  planDone: number;
  followUpsOverdue: number;
  numbersToCall: number | null;
  nextPlan: number;
}
type Span = 'today' | 'yesterday' | 'week' | 'month';
const SPANS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
] as const;

/** Monday to today, the first of the month to today, or one day. */
function spanDates(span: Span): { from: string; to: string } {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
  if (span === 'today') return { from: today, to: today };
  if (span === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  if (span === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  return { from: addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7)), to: today };
}

export function StaffReportPanel({ onOpenPerson }: { onOpenPerson: (id: number) => void }) {
  const [span, setSpan] = useState<Span>('week');
  const [data, setData] = useState<{ from: string; to: string; rows: Row[]; team: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { from, to } = spanDates(span);
  const load = useCallback(async () => {
    if (!isLiveReload()) setData(null);
    try {
      setData(await apiGet(`/api/v1/staff-report?from=${from}&to=${to}`));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the staff report'));
    }
  }, [from, to]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['day', 'attendance', 'tasks', 'leads', 'calls']);
  const paged = usePaged(data?.rows);

  return (
    <SectionCard
      title={data ? (data.from === data.to ? dayLabel(data.from) : `${dayLabel(data.from)} to ${dayLabel(data.to)}`) : 'Staff report'}
      subtitle="Choose a name to see everything behind the numbers"
      actions={
        <>
          <Chips label="Days" value={span} options={SPANS} onChange={setSpan} />
          <a href={`/api/v1/staff-report?from=${from}&to=${to}&format=csv`} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] px-2.5 text-xs font-medium hover:bg-[var(--bwos-surface-2,#F6F4EF)]">
            <Download className="w-3.5 h-3.5" /> Excel
          </a>
        </>
      }
    >
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? <SkeletonRows rows={6} /> : null}
      {data ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-xs" data-testid="staff-report">
              <thead>
                <tr>
                  {['Name', 'Days in', 'Late', 'Not in', 'Calls', 'Follow-ups', 'New leads', 'Cases', 'Tasks', 'Work', 'Plan done', 'Overdue follow-ups', 'Still to call', 'Next plan'].map((h) => <th key={h} className={TH}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((r) => (
                  <tr key={r.userId} className={TR}>
                    <td className="py-2 pr-3">
                      <button type="button" onClick={() => onOpenPerson(r.userId)} className="text-left font-semibold hover:text-[#0E6954] hover:underline cursor-pointer">{r.name}</button>
                      <div className={`text-[11px] ${MUTED}`}>{r.designation}</div>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{r.daysIn}</td>
                    <td className={`py-2 pr-3 tabular-nums ${r.daysLate ? 'font-semibold text-amber-700 dark:text-amber-300' : ''}`}>{r.daysLate ? `${r.daysLate} (${r.lateMinutes} min)` : 0}</td>
                    <td className={`py-2 pr-3 tabular-nums ${r.daysMissing ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}>{r.daysMissing}</td>
                    {[r.calls, r.followUps, r.enquiries, r.cases, r.tasksDone, r.work].map((v, i) => <td key={i} className="py-2 pr-3 tabular-nums">{v}</td>)}
                    <td className="py-2 pr-3 tabular-nums">{r.planned ? `${r.planDone} of ${r.planned}` : 'No plan'}</td>
                    <td className={`py-2 pr-3 tabular-nums ${r.followUpsOverdue ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}>{r.followUpsOverdue}</td>
                    <td className="py-2 pr-3 tabular-nums">{r.numbersToCall ?? 'Not shown'}</td>
                    <td className="py-2 tabular-nums">{r.nextPlan || <span className="text-amber-700 dark:text-amber-300">Not written</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {paged.pager}
        </>
      ) : null}
    </SectionCard>
  );
}
