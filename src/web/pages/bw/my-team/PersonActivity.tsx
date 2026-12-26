import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Flag, MessageCircleQuestion } from 'lucide-react';
import { REPORT_CONCERNS } from '@shared/staff-reports';
import { apiGet, apiPost } from '../../../lib/api';
import { fmtDate } from '../../../lib/format';
import { extractErrorMessage } from '../../../lib/http-messages';
import { isLiveReload, useLiveReload } from '../../../lib/live';
import { useToast } from '../../../lib/toast';
import { addDays, AREA, Chips, count, dayLabel, dubaiTime, Field, INPUT, KIND_LABEL, lineFor, MUTED, Pill, PLAN_LABEL, type PlanState, TH, TR, workSummary } from '../../../components/staff/bits';
import { AskDialog, PipelineCard } from './FollowUp';
import { ActionButton, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, StatTile } from '../../../ui/kit';
import { usePaged } from '../../../components/paging';

interface Plan {
  id: string;
  kind: string;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  caseRef: string;
  state: PlanState;
  missReason: string;
}
interface Day {
  date: string;
  working: boolean;
  missed: boolean;
  attendance: { checkIn: string | null; checkOut: string | null; status: string; lateMinutes: number; dailyClose: boolean };
  signIns: number;
  calls: number;
  followUps: number;
  enquiries: number;
  cases: number;
  tasksDone: number;
  work: number;
  workByKind: Record<string, number>;
  planTotal: number;
  planDone: number;
  planItems: Plan[];
}
interface Activity {
  person: { id: number; name: string; designation: string };
  self: boolean;
  canReport: boolean;
  from: string;
  to: string;
  today: string;
  totals: Record<string, number>;
  open: { followUpsOverdue: number; leadsOpen: number; numbersToCall: number | null; tasksOpen: number; tasksOverdue: number };
  points: string[];
  days: Day[];
  nextPlan: { date: string; items: Plan[] };
  events: Array<{ at: string; date: string; type: string; title: string; detail: string; attention?: boolean }>;
  eventsCut: boolean;
}

const TYPES: Record<string, string> = {
  sign_in: 'Sign-ins',
  attendance: 'Attendance',
  call: 'Calls',
  follow_up: 'Follow-ups',
  enquiry: 'New leads',
  reply: 'Enquiries answered',
  case: 'Mortgage cases',
  task: 'Tasks',
  visit: 'Visits',
  work: 'Daily work',
  plan: 'Plan not done',
  leave: 'Leave',
  expense: 'Expenses',
  record: 'Records changed',
};
const RANGES = [
  { value: '1', label: 'Today' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: 'own', label: 'Choose dates' },
] as const;
type Range = (typeof RANGES)[number]['value'];

export function PersonActivity({ userId, onBack, onReported, onOpenQuestion }: { userId: string; onBack: () => void; onReported: (reportId: number) => void; onOpenQuestion: (id: number) => void }) {
  const [range, setRange] = useState<Range>('7');
  const [own, setOwn] = useState({ from: '', to: '' });
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState('all');
  const [reporting, setReporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const today = data?.today ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

  const load = useCallback(async () => {
    const from = range === 'own' ? own.from : addDays(today, 1 - Number(range));
    const to = range === 'own' ? own.to : today;
    if (!from || !to) return;
    if (!isLiveReload()) setData(null);
    try {
      setData(await apiGet<Activity>(`/api/v1/team/person/${userId}?from=${from}&to=${to}`));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load this person’s activity'));
    }
    // `today` only moves at midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, range, own.from, own.to]);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['day', 'attendance', 'tasks', 'leads', 'calls']);

  const events = useMemo(() => (data?.events ?? []).filter((e) => type === 'all' || (type === 'attention' ? e.attention : e.type === type)), [data, type]);
  const types = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of data?.events ?? []) n.set(e.type, (n.get(e.type) ?? 0) + 1);
    const look = (data?.events ?? []).filter((e) => e.attention).length;
    return [
      { value: 'all', label: 'Everything', count: data?.events.length ?? 0 },
      ...(look ? [{ value: 'attention', label: 'To check', count: look }] : []),
      ...Object.keys(TYPES).filter((t) => n.get(t)).map((t) => ({ value: t, label: TYPES[t]!, count: n.get(t)! })),
    ];
  }, [data]);
  const t = data?.totals;
  const eventsPage = usePaged(events, { size: 50, key: `${range}|${type}` });

  return (
    <div className="space-y-5" data-testid="person-activity">
      <PageHeader
        eyebrow="My Team"
        title={data?.person.name ?? 'Activity'}
        subtitle={data ? `${data.person.designation || 'Staff'} · everything recorded from ${fmtDate(data.from)} to ${fmtDate(data.to)}` : undefined}
        actions={
          <>
            <ActionButton size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />} onClick={onBack}>
              Back to the team
            </ActionButton>
            {data && !data.self ? (
              <ActionButton size="sm" variant="primary" icon={<MessageCircleQuestion className="w-3.5 h-3.5" />} onClick={() => setAsking(true)} data-testid="ask-person">
                Ask for an update
              </ActionButton>
            ) : null}
            {data?.canReport ? (
              <ActionButton size="sm" variant="gold" icon={<Flag className="w-3.5 h-3.5" />} onClick={() => setReporting(true)} data-testid="report-person">
                Report to the Owners
              </ActionButton>
            ) : null}
          </>
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <Chips label="Days" value={range} options={RANGES} onChange={setRange} />
        {range === 'own' ? (
          <div className="flex flex-wrap gap-2">
            <Field label="From"><input type="date" max={today} value={own.from} onChange={(e) => setOwn((o) => ({ ...o, from: e.target.value }))} className={INPUT} /></Field>
            <Field label="To"><input type="date" max={today} min={own.from || undefined} value={own.to} onChange={(e) => setOwn((o) => ({ ...o, to: e.target.value }))} className={INPUT} /></Field>
            <p className={`self-end pb-2 text-xs ${MUTED}`}>Up to 31 days at a time.</p>
          </div>
        ) : null}
      </div>
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!data && !error && (range !== 'own' || (own.from && own.to)) ? <SkeletonRows rows={8} /> : null}

      {data && t ? (
        <>
          {data.points.length ? (
            <SectionCard title="Points to check" subtitle="Facts from the records. Speak to the person before you decide what they mean.">
              <ul className="grid gap-2 sm:grid-cols-2 text-sm" data-testid="activity-points">
                {data.points.map((p) => (
                  <li key={p} className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2">{p}</li>
                ))}
              </ul>
            </SectionCard>
          ) : null}

          <PipelineCard person={data.person} onOpenQuestion={onOpenQuestion} />

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label="Days in the office" value={`${t.daysIn}/${t.workingDays}`} hint={t.daysLate ? `Late ${count(t.daysLate!, 'day')}, ${t.lateMinutes} min` : 'Never late'} tone={t.daysLate ? 'amber' : 'emerald'} />
            <StatTile label="Calls" value={t.calls} hint={`${t.callsConnected} answered`} />
            <StatTile label="Follow-ups" value={t.followUps} hint={`${data.open.followUpsOverdue} past the date now`} tone={data.open.followUpsOverdue ? 'amber' : 'emerald'} />
            <StatTile label="Plan done" value={`${t.planDone}/${t.planned}`} hint={t.planMissed ? `${t.planMissed} not done` : 'Nothing missed'} tone={t.planMissed ? 'crimson' : 'emerald'} />
            <StatTile label="Work recorded" value={t.workLogged} hint={`${count(t.tasksDone!, 'task')} finished`} />
            <StatTile label="New leads" value={t.enquiries} hint={`${data.open.leadsOpen} open now`} />
            <StatTile label="Mortgage cases" value={t.cases} hint={`${count(t.replies!, 'enquiry', 'enquiries')} answered`} />
            <StatTile label="Sign-ins" value={t.signIns} hint={t.signInsFailed ? `${t.signInsFailed} failed` : 'None failed'} tone={t.signInsFailed ? 'amber' : 'navy'} />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <SectionCard className="lg:col-span-2" title="Day by day" subtitle="Attendance, work and the plan for each day">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-xs">
                  <thead><tr><th className={TH}>Day</th><th className={TH}>Attendance</th><th className={TH}>Work</th><th className={TH}>Plan</th></tr></thead>
                  <tbody>
                    {data.days.map((d) => {
                      // Calls typed or counted are in the work line; these came from leads, lists and the office line.
                      const moreCalls = d.calls - (d.workByKind.CALL ?? 0);
                      const moreFollowUps = d.followUps - (d.workByKind.FOLLOW_UP ?? 0);
                      return (
                      <tr key={d.date} className={TR}>
                        <td className="py-2 pr-3 font-semibold whitespace-nowrap">{dayLabel(d.date)}</td>
                        <td className="py-2 pr-3">
                          <div className="flex flex-wrap gap-1">
                            {d.attendance.checkIn ? <Pill tone="emerald">{`In ${d.attendance.checkIn}${d.attendance.checkOut ? ` · Out ${d.attendance.checkOut}` : ''}`}</Pill> : d.attendance.status === 'Waiting for approval' ? <Pill tone="amber">{d.attendance.status}</Pill> : d.working ? <Pill tone={d.missed ? 'crimson' : d.date === data.today ? 'amber' : 'slate'}>{d.attendance.status || 'Not checked in'}</Pill> : <Pill tone="slate">Day off</Pill>}
                            {d.attendance.lateMinutes ? <Pill tone="amber">{`Late ${d.attendance.lateMinutes} min`}</Pill> : null}
                          </div>
                        </td>
                        <td className="py-2 pr-3">
                          {workSummary(d.workByKind)}
                          <div className={MUTED}>
                            {[moreCalls > 0 && `${moreCalls} more ${moreCalls === 1 ? 'call' : 'calls'} from leads and lists`, moreFollowUps > 0 && `${moreFollowUps} more ${moreFollowUps === 1 ? 'follow-up' : 'follow-ups'}`, d.enquiries && count(d.enquiries, 'new lead'), d.cases && count(d.cases, 'case'), d.tasksDone && `${count(d.tasksDone, 'task')} finished`, d.signIns && count(d.signIns, 'sign-in')].filter(Boolean).join(' · ')}
                          </div>
                        </td>
                        <td className="py-2">
                          {d.planTotal ? `${d.planDone} of ${d.planTotal} done` : <span className={MUTED}>No plan</span>}
                          {d.planItems.filter((p) => p.state === 'missed').map((p) => (
                            <div key={p.id} className="text-rose-700 dark:text-rose-300">{p.title}{p.missReason ? `: ${p.missReason}` : ': no reason given'}</div>
                          ))}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SectionCard>
            <div className="space-y-5">
              <SectionCard title={`Plan for ${dayLabel(data.nextPlan.date)}`} subtitle="The next working day">
                {data.nextPlan.items.length ? (
                  <ul className="space-y-2 text-xs">
                    {data.nextPlan.items.map((p) => (
                      <li key={p.id} className="flex items-start justify-between gap-2">
                        <span><b>{KIND_LABEL[p.kind] ?? p.kind}:</b> {lineFor(p)}</span>
                        <Pill tone={PLAN_LABEL[p.state].tone}>{PLAN_LABEL[p.state].label}</Pill>
                      </li>
                    ))}
                  </ul>
                ) : <p className={`text-xs ${MUTED}`}>No plan written yet.</p>}
              </SectionCard>
              <SectionCard title="In numbers">
                <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-xs">
                  {([['Follow-ups past the date', data.open.followUpsOverdue], ['Open leads', data.open.leadsOpen], ['Numbers still to call', data.open.numbersToCall ?? 'Not shown'], ['Open tasks', data.open.tasksOpen], ['Tasks past the date', data.open.tasksOverdue]] as const).map(([k, v]) => (
                    <React.Fragment key={k}><dt className={MUTED}>{k}</dt><dd className="font-semibold tabular-nums text-right">{v}</dd></React.Fragment>
                  ))}
                </dl>
              </SectionCard>
            </div>
          </div>

          <SectionCard title="Full activity" subtitle={data.eventsCut ? 'The latest 1,500 entries. Choose fewer days to see all of them.' : 'Newest first'}>
            <div className="mb-3"><Chips label="Show" value={type} options={types} onChange={setType} /></div>
            {events.length ? (
              <>
                <ol className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="activity-events">
                  {eventsPage.rows.map((e, i) => (
                    <li key={`${e.at}-${i}`} className="grid grid-cols-[92px_1fr] gap-3 py-2 text-xs">
                      <span className={`tabular-nums ${MUTED}`}>{dayLabel(e.date)}<br />{dubaiTime(e.at)}</span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold break-words">{e.title}</span>
                          {e.attention ? <Pill tone="amber">To check</Pill> : null}
                        </span>
                        {e.detail ? <span className={`block break-words ${MUTED}`}>{e.detail}</span> : null}
                      </span>
                    </li>
                  ))}
                </ol>
                {eventsPage.pager}
              </>
            ) : <p className={`text-xs ${MUTED}`}>Nothing recorded for these days.</p>}
          </SectionCard>
        </>
      ) : null}
      {asking && data ? <AskDialog person={data.person} onClose={() => setAsking(false)} /> : null}
      {reporting && data ? <ReportDialog data={data} onClose={() => setReporting(false)} onSent={onReported} /> : null}
    </div>
  );
}

function ReportDialog({ data, onClose, onSent }: { data: Activity; onClose: () => void; onSent: (id: number) => void }) {
  const toast = useToast();
  const [concern, setConcern] = useState<string>('');
  const [details, setDetails] = useState(() => (data.points.length ? `${data.points.map((p) => `• ${p}`).join('\n')}\n\n` : ''));
  const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiPost<{ report: { id: number } }>('/api/v1/staff-reports', { userId: data.person.id, from: data.from, to: data.to, concern, details });
      toast.success('Report sent to the Owners');
      onSent(res.report.id);
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title={`Report ${data.person.name} to the Owners`} subtitle={`Covers ${fmtDate(data.from)} to ${fmtDate(data.to)}. The figures on this page are attached.`} maxWidth="max-w-lg">
      <form onSubmit={send} className="space-y-4" data-testid="report-form">
        <Field label="What is it about?">
          <select required value={concern} onChange={(e) => setConcern(e.target.value)} className={INPUT}>
            <option value="">Choose…</option>
            {REPORT_CONCERNS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="What should the Owners know?" hint="The points above are filled in for you. Change or remove them, and add what you saw yourself.">
          <textarea required minLength={5} maxLength={4000} rows={7} value={details} onChange={(e) => setDetails(e.target.value)} className={AREA} />
        </Field>
        <p className={`text-xs ${MUTED}`}>Both Owners get a pop-up now. {data.person.name} is not told about the report.</p>
        <div className="flex justify-end gap-2">
          <ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton>
          <ActionButton type="submit" variant="primary" loading={busy}>Send report</ActionButton>
        </div>
      </form>
    </ModalDialog>
  );
}
