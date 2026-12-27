import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, RefreshCw, Users } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { addDays, count, dayLabel, dubaiTime, KIND_LABEL, lineFor, Pill, PLAN_LABEL, type PlanState, workSummary } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, PageHeader, SectionCard, SkeletonRows, StatTile, TabsBar } from '../../ui/kit';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { FollowUpPanel, QuestionDialog, QuestionsForMe } from './my-team/FollowUp';
import { PersonActivity } from './my-team/PersonActivity';
import { ReportsPanel } from './my-team/ReportsPanel';
import { StaffReportPanel } from './my-team/StaffReportPanel';
import { TeamsPanel } from './my-team/TeamsPanel';

// A team is a position and every position that reports to it (Positions). Everyone in the team sees this
// board; the leader also sees client phone numbers and notes, and can open each person's full day. Owners and
// managers who see staff by role also see every team, and everyone's day under "Everyone today".

interface WorkEntry {
  id: string;
  kind: string;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  caseRef: string;
  outcome: string;
  notes: string;
  planItemId: string | null;
  createdAt: string;
}

interface PlanItem {
  id: string;
  kind: string;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  caseRef: string;
  notes: string;
  state: PlanState;
  missReason: string;
}

interface Attendance {
  checkIn: string | null;
  checkOut: string | null;
  status: string;
  lateMinutes: number;
  dailyClose: boolean;
}

interface PositionRow {
  positionId: string;
  positionCode: string;
  positionTitle: string;
  depth: number;
  isLeader: boolean;
  userId: string | null;
  name: string;
  vacant: boolean;
  self: boolean;
  canOpenDay: boolean;
  attendance: Attendance | null;
  work: { total: number; byKind: Record<string, number>; enquiries: number; caseLogins: number; tasksDone: number } | null;
  plan: { total: number; done: number; notDone: number } | null;
  entries: WorkEntry[];
  planItems: PlanItem[];
}

interface TeamUpdate {
  at: string;
  userId: string;
  name: string;
  positionTitle: string;
  type: string;
  kind: string | null;
  text: string;
  detail: string;
}

interface TeamBoard {
  id: string;
  name: string;
  viewerLeads: boolean;
  viewerOversees?: boolean;
  positions: PositionRow[];
  totals: {
    positions: number;
    people: number;
    vacant: number;
    checkedIn: number;
    late: number;
    planned: number;
    planDone: number;
    planMissed: number;
    planPending: number;
    workLogged: number;
    enquiries: number;
    caseLogins: number;
  };
  updates: TeamUpdate[];
}

interface MyTeamResponse {
  today: string;
  date: string;
  working: boolean;
  /** Sees every junior's day by role: the page also shows "Everyone today". */
  everyone?: boolean;
  teams: Array<{ id: string; name: string; viewerLeads: boolean; viewerOversees?: boolean; leaderTitle: string; leaderName: string; size: number }>;
  team: TeamBoard | null;
}

interface StaffDay {
  userId: string;
  name: string;
  designation: string;
  attendance: Attendance;
  work: { total: number; byKind: Record<string, number>; enquiries: number; caseLogins: number; tasksDone: number };
  plan: { total: number; done: number; notDone: number; items: PlanItem[] };
}

interface TeamDayResponse {
  today: string;
  date: string;
  working: boolean;
  scope?: 'all' | 'team';
  staff: StaffDay[];
  totals: { staff: number; checkedIn: number; late: number; planned: number; planDone: number; planMissed: number; planPending: number; workLogged: number };
}

function dayChip(date: string, i: number): string {
  if (i === 0) return 'Today';
  if (i === 1) return 'Yesterday';
  return dayLabel(date);
}

function PositionCard({ row, past, working, onOpenPerson }: { row: PositionRow; past: boolean; working: boolean; onOpenPerson: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const att = row.attendance;
  const hasDetail = row.entries.length > 0 || row.planItems.length > 0;
  return (
    <div
      className={`rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 ${
        row.isLeader ? 'border-l-4 border-l-[#D7B158]' : ''
      }`}
      style={{ marginLeft: row.depth > 1 ? `${(row.depth - 1) * 16}px` : undefined }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--bwos-muted,#516075)]">{row.positionTitle}</div>
          {row.userId && row.canOpenDay ? (
            <button
              type="button"
              onClick={() => onOpenPerson(row.userId!)}
              className="block max-w-full truncate text-left text-sm font-bold text-[var(--bwos-ink,#070E1A)] hover:text-[#0E6954] hover:underline cursor-pointer"
              data-testid={`open-person-${row.userId}`}
            >
              {row.name}
            </button>
          ) : (
            <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)] truncate">{row.name}</div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {row.isLeader ? <Pill tone="gold">Team leader</Pill> : null}
          {row.self ? <Pill tone="navy">You</Pill> : null}
          {row.vacant ? <Pill tone="slate">Vacant</Pill> : null}
          {att ? (
            att.checkIn ? (
              <Pill tone="emerald">{`In ${att.checkIn}${att.checkOut ? ` · Out ${att.checkOut}` : ''}`}</Pill>
            ) : att.status === 'Waiting for approval' ? (
              <Pill tone="amber">{att.status}</Pill>
            ) : working ? (
              <Pill tone="crimson">{att.status || 'Not checked in'}</Pill>
            ) : (
              <Pill tone="slate">Day off</Pill>
            )
          ) : null}
          {att && att.lateMinutes > 0 ? <Pill tone="amber">{`Late ${att.lateMinutes} min`}</Pill> : null}
        </div>
      </div>

      {row.work && row.plan ? (
        <>
          <p className="mt-2 text-xs text-[var(--bwos-muted,#516075)]">
            {workSummary(row.work.byKind)}
            {row.work.enquiries || row.work.caseLogins || row.work.tasksDone
              ? ` · ${count(row.work.enquiries, 'new lead', 'new leads')}, ${count(row.work.caseLogins, 'case opened', 'cases opened')}, ${count(row.work.tasksDone, 'task', 'tasks')} done`
              : ''}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-xs font-semibold ${
                row.plan.notDone ? (past ? 'text-rose-600' : 'text-amber-600') : row.plan.total ? 'text-emerald-700 dark:text-emerald-300' : 'text-[var(--bwos-muted,#516075)]'
              }`}
            >
              {row.plan.total ? `Plan: ${row.plan.done} of ${row.plan.total} done${row.plan.notDone ? ` · ${row.plan.notDone} ${past ? 'not done' : 'open'}` : ''}` : 'No plan made for this day'}
            </span>
            <span className="flex flex-wrap items-center gap-3">
            {row.userId && row.canOpenDay ? (
              <button type="button" onClick={() => onOpenPerson(row.userId!)} className="text-xs font-semibold text-[#0E6954] hover:underline cursor-pointer">
                Open full activity
              </button>
            ) : null}
            {hasDetail ? (
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E6954] hover:underline cursor-pointer"
                aria-expanded={open}
              >
                {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                {open ? 'Hide work and plan' : 'Show work and plan'}
              </button>
            ) : null}
            </span>
          </div>
        </>
      ) : null}

      {open ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--bwos-muted,#516075)] mb-1.5">Work done</div>
            {row.entries.length ? (
              <ul className="space-y-1.5">
                {row.entries.map((e) => (
                  <li key={e.id} className="text-xs border-l-2 border-[#0E6954]/50 pl-2">
                    <span className="font-semibold">{KIND_LABEL[e.kind] ?? e.kind}:</span> {lineFor(e)}
                    <span className="text-[var(--bwos-muted,#516075)]"> · {dubaiTime(e.createdAt)}</span>
                    {e.outcome ? <div className="text-[var(--bwos-muted,#516075)]">Outcome: {e.outcome}</div> : null}
                    {e.notes ? <div className="text-[var(--bwos-muted,#516075)]">Notes: {e.notes}</div> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--bwos-muted,#516075)]">Nothing logged.</p>
            )}
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--bwos-muted,#516075)] mb-1.5">Plan for the day</div>
            {row.planItems.length ? (
              <ul className="space-y-1.5">
                {row.planItems.map((p) => (
                  <li key={p.id} className="text-xs flex items-start justify-between gap-2">
                    <span>
                      <span className="font-semibold">{KIND_LABEL[p.kind] ?? p.kind}:</span> {lineFor(p)}
                      {p.missReason ? <span className="block text-[var(--bwos-muted,#516075)]">Reason given: {p.missReason}</span> : null}
                    </span>
                    <Pill tone={PLAN_LABEL[p.state].tone}>{PLAN_LABEL[p.state].label}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--bwos-muted,#516075)]">No plan.</p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Everyone's day for Owners and managers (as on the phone's Team day): attendance, work logged and the plan. */
function EveryoneToday({ day, past, onOpenPerson }: { day: TeamDayResponse; past: boolean; onOpenPerson: (id: string) => void }) {
  const [onlyGaps, setOnlyGaps] = useState(false);
  const working = day.working;
  const staff = day.staff.filter((s) => !onlyGaps || s.plan.notDone > 0 || (working && (!s.attendance.checkIn || s.work.total === 0)));
  return (
    <SectionCard
      title={past ? 'Everyone that day' : 'Everyone today'}
      subtitle={`${day.totals.checkedIn} of ${day.totals.staff} checked in${day.totals.late ? ` · ${day.totals.late} late` : ''} · ${count(day.totals.workLogged, 'piece of work', 'pieces of work')} recorded · plan ${day.totals.planDone} of ${day.totals.planned} done`}
      actions={
        <div className="flex gap-1.5" role="group" aria-label="Show">
          {[
            { v: false, label: 'Everyone' },
            { v: true, label: 'Only gaps' },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={onlyGaps === o.v}
              onClick={() => setOnlyGaps(o.v)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                onlyGaps === o.v
                  ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                  : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      }
    >
      {staff.length === 0 ? (
        <p className="text-xs text-[var(--bwos-muted,#516075)]">
          {onlyGaps ? 'No gaps: everyone checked in, recorded work and finished their plan.' : 'No staff to show.'}
        </p>
      ) : (
        <div className="overflow-x-auto" data-testid="everyone-today">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--bwos-muted,#516075)]">
                <th className="py-2 pr-3 font-semibold">Name</th>
                <th className="py-2 pr-3 font-semibold">Attendance</th>
                <th className="py-2 pr-3 font-semibold">Work done</th>
                <th className="py-2 font-semibold">Plan</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.userId} className="border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] align-top">
                  <td className="py-2 pr-3">
                    <button type="button" onClick={() => onOpenPerson(s.userId)} className="text-left font-semibold text-[var(--bwos-ink,#070E1A)] hover:text-[#0E6954] hover:underline cursor-pointer">
                      {s.name}
                    </button>
                    {s.designation ? <div className="text-[11px] text-[var(--bwos-muted,#516075)]">{s.designation}</div> : null}
                  </td>
                  <td className="py-2 pr-3">
                    <div className="flex flex-wrap gap-1">
                      {s.attendance.checkIn ? (
                        <Pill tone="emerald">{`In ${s.attendance.checkIn}${s.attendance.checkOut ? ` · Out ${s.attendance.checkOut}` : ''}`}</Pill>
                      ) : s.attendance.status === 'Waiting for approval' ? (
                        <Pill tone="amber">{s.attendance.status}</Pill>
                      ) : working ? (
                        <Pill tone="crimson">{s.attendance.status || 'Not checked in'}</Pill>
                      ) : (
                        <Pill tone="slate">Day off</Pill>
                      )}
                      {s.attendance.lateMinutes > 0 ? <Pill tone="amber">{`Late ${s.attendance.lateMinutes} min`}</Pill> : null}
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-[var(--bwos-muted,#516075)]">
                    {workSummary(s.work.byKind)}
                    {s.work.enquiries || s.work.caseLogins || s.work.tasksDone
                      ? ` · ${count(s.work.enquiries, 'new lead', 'new leads')}, ${count(s.work.caseLogins, 'case opened', 'cases opened')}, ${count(s.work.tasksDone, 'task', 'tasks')} done`
                      : ''}
                  </td>
                  <td className="py-2">
                    <span
                      className={`font-semibold ${
                        s.plan.notDone ? (past ? 'text-rose-600' : 'text-amber-600') : s.plan.total ? 'text-emerald-700 dark:text-emerald-300' : 'text-[var(--bwos-muted,#516075)]'
                      }`}
                    >
                      {s.plan.total ? `${s.plan.done} of ${s.plan.total} done${s.plan.notDone ? ` · ${s.plan.notDone} ${past ? 'not done' : 'open'}` : ''}` : 'No plan'}
                    </span>
                    {s.plan.items.length ? (
                      <ul className="mt-1 space-y-0.5">
                        {s.plan.items.map((p) => (
                          <li key={p.id} className="text-[11px] text-[var(--bwos-muted,#516075)]">
                            {KIND_LABEL[p.kind] ?? p.kind}: {lineFor(p)}
                            {p.missReason ? ` (reason: ${p.missReason})` : ''}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

type Tab = 'today' | 'follow-up' | 'report' | 'reports' | 'teams';

/** My Team: today's board, the staff report, reports to the Owners and the teams, or one person's full activity. */
export function MyTeamPage() {
  const [params, setParams] = useSearchParams();
  const { bwRole, isOwner } = useMeta();
  const person = params.get('person') ?? '';
  const asked = params.get('tab') as Tab | null;
  const makesTeams = isOwner || bwRole === 'OFFICE_ADMIN' || bwRole === 'HR_MANAGER';
  const [leads, setLeads] = useState(false);
  const tab: Tab = params.get('report') ? 'reports' : asked && ['follow-up', 'report', 'reports', 'teams'].includes(asked) ? asked : 'today';
  const go = (next: Record<string, string>) => setParams(next);
  const question = Number(params.get('question')) || null;
  const openQuestion = (id: number | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('question', String(id));
    else next.delete('question');
    setParams(next);
  };
  const questionBox = question ? <QuestionDialog key={question} id={question} onClose={() => openQuestion(null)} /> : null;

  if (person) {
    return (
      <>
        <PersonActivity key={person} userId={person} onBack={() => go(asked ? { tab: asked } : {})} onReported={(id) => go({ report: String(id) })} onOpenQuestion={openQuestion} />
        {questionBox}
      </>
    );
  }
  const tabs: Array<{ id: Tab; label: string; testId: string }> = [
    { id: 'today', label: 'Team today', testId: 'team-tab-today' },
    { id: 'follow-up', label: leads ? 'Follow up staff' : 'Questions to me', testId: 'team-tab-follow-up' },
    { id: 'report', label: leads ? 'Staff report' : 'My report', testId: 'team-tab-report' },
    ...(leads || isOwner ? [{ id: 'reports' as const, label: 'Reports to the Owners', testId: 'team-tab-reports' }] : []),
    ...(makesTeams ? [{ id: 'teams' as const, label: 'Make and change teams', testId: 'team-tab-teams' }] : []),
  ];
  const bar = <TabsBar tabs={tabs} value={tab} onChange={(t) => go(t === 'today' ? {} : { tab: t })} />;
  const openPerson = (id: string | number) => go({ person: String(id), ...(tab === 'today' ? {} : { tab }) });
  return (
    <>
      {tab === 'today' ? null : (
        <div className="space-y-5">
          <PageHeader eyebrow="My Team" title={tabs.find((t) => t.id === tab)?.label ?? 'My Team'} subtitle={SUBTITLE[tab]} />
          {bar}
          {tab === 'follow-up' ? <FollowUpPanel key={String(leads)} leads={leads} onOpenPerson={openPerson} onOpenQuestion={openQuestion} /> : null}
          {tab === 'report' ? <StaffReportPanel onOpenPerson={openPerson} /> : null}
          {tab === 'reports' ? <ReportsPanel openId={Number(params.get('report')) || null} onOpen={(id) => go(id ? { report: String(id) } : { tab: 'reports' })} onOpenPerson={openPerson} /> : null}
          {tab === 'teams' ? <TeamsPanel onOpenPerson={openPerson} /> : null}
        </div>
      )}
      <div hidden={tab !== 'today'}>
        <TeamBoardToday bar={bar} openPerson={openPerson} onLeads={setLeads} top={<QuestionsForMe onOpen={openQuestion} />} />
      </div>
      {questionBox}
    </>
  );
}

const SUBTITLE: Record<Tab, string> = {
  today: '',
  'follow-up': 'Open cases, leads and tasks of each person, what is late, and the answers you wait for.',
  report: 'One line per person for the days you choose: attendance, calls, follow-ups, work and plan.',
  reports: 'What managers reported about a person, and what the Owners decided.',
  teams: 'Choose who leads and who is in the team. Attendance, daily work and plans then show under the leader.',
};

function TeamBoardToday({ bar, top, openPerson, onLeads }: { bar: React.ReactNode; top: React.ReactNode; openPerson: (id: string) => void; onLeads: (leads: boolean) => void }) {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<MyTeamResponse | null>(null);
  const [everyone, setEveryone] = useState<TeamDayResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [date, setDate] = useState('');
  const teamId = params.get('team') ?? '';
  const [loading, setLoading] = useState(false);

  const chooseTeam = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set('team', id);
    else next.delete('team');
    setParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (date) qs.set('date', date);
      if (teamId) qs.set('team', teamId);
      const res = await apiGet<MyTeamResponse>(`/api/v1/my-team${qs.toString() ? `?${qs}` : ''}`);
      // Everyone's day only for those who see all staff by role; a Team Manager who leads by position already sees
      // those people on the team board.
      const all = res.everyone
        ? await apiGet<TeamDayResponse>(`/api/v1/team-day${date ? `?date=${date}` : ''}`).catch(() => null)
        : null;
      setData(res);
      onLeads(!!res.everyone || res.teams.some((t) => t.viewerLeads || t.viewerOversees));
      setEveryone(all && Array.isArray(all.staff) && all.scope !== 'team' ? all : null);
      setErr(null);
    } catch (e) {
      setErr(extractErrorMessage(e, 'Could not load your team'));
    } finally {
      setLoading(false);
    }
  }, [date, teamId, onLeads]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 120_000);
    return () => window.clearInterval(id);
  }, [load]);
  useLiveReload(load, ['day', 'attendance', 'tasks']);

  const team = data?.team ?? null;
  const today = data?.today ?? '';
  const shown = data?.date ?? today;
  const past = !!data && data.date < data.today;
  const working = data?.working ?? true;
  const leader = team?.positions.find((p) => p.isLeader);
  const dates = today ? Array.from({ length: 7 }, (_, i) => addDays(today, -i)) : [];
  // Some teammates' phone numbers and notes are hidden from this viewer.
  const someHidden = !!team?.positions.some((p) => p.userId && !p.self && !p.canOpenDay);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="My Team"
        title={team ? team.name : 'My Team'}
        subtitle={
          team && leader
            ? `Led by ${leader.positionTitle}${leader.vacant ? ' (vacant)' : ` · ${leader.name}`} · ${team.totals.people} of ${team.totals.positions} positions filled`
            : 'Your team by position: who is in, the plan for the day, the work done and the team’s updates.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data && data.teams.length > 1 ? (
              <select
                value={team?.id ?? ''}
                onChange={(e) => chooseTeam(e.target.value)}
                className="min-h-8 rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-2 text-xs"
                aria-label="Team"
              >
                {data.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.viewerLeads ? ' (you lead)' : t.viewerOversees ? ` (${t.leaderName && t.leaderName !== 'Vacant' ? t.leaderName : t.leaderTitle})` : ''}
                  </option>
                ))}
              </select>
            ) : null}
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load} loading={loading}>
              Refresh
            </ActionButton>
          </div>
        }
      />

      {bar}
      {top}
      {err ? <ErrorBox message={err} /> : null}

      {!data && !err ? <SkeletonRows rows={6} /> : null}

      {data && (team || everyone) ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Day">
          {dates.map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={shown === d}
              onClick={() => setDate(i === 0 ? '' : d)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                shown === d
                  ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                  : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
              }`}
            >
              {dayChip(d, i)}
            </button>
          ))}
        </div>
      ) : null}

      {data && !team ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title={everyone ? 'No teams set up yet' : 'You are not in a team yet'}
          description={
            everyone
              ? 'Choose a leader and the people in the team under “Make and change teams”. Everyone’s day is below.'
              : 'Ask HR, the office admin or an Owner to add you to a team. Your own numbers are under “My report”.'
          }
        />
      ) : null}

      {team ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile
              label="Checked in"
              value={`${team.totals.checkedIn}/${team.totals.people}`}
              hint={!working ? 'Day off' : team.totals.late ? `${team.totals.late} late` : 'On time'}
              tone={team.totals.late ? 'amber' : 'emerald'}
            />
            <StatTile
              label="Work done"
              value={team.totals.workLogged}
              hint={`${count(team.totals.enquiries, 'new lead', 'new leads')} · ${count(team.totals.caseLogins, 'case opened', 'cases opened')}`}
              tone="navy"
            />
            <StatTile label="Plan done" value={`${team.totals.planDone}/${team.totals.planned}`} tone="emerald" />
            <StatTile
              label={past ? 'Plan not done' : 'Plan still open'}
              value={past ? team.totals.planMissed : team.totals.planPending}
              tone={past ? 'crimson' : 'gold'}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-3">
              {team.positions.map((row) => (
                <PositionCard key={row.positionId} row={row} past={past} working={working} onOpenPerson={openPerson} />
              ))}
              {someHidden ? (
                <p className="text-xs text-[var(--bwos-muted,#516075)]">
                  Client phone numbers and private notes of your teammates are shown only to the team leader.
                </p>
              ) : null}
            </div>

            <SectionCard title="Team updates" subtitle={past ? 'What the team did that day' : 'Latest first, refreshed every 2 minutes'}>
              {team.updates.length ? (
                <ol className="space-y-3">
                  {team.updates.map((u, i) => (
                    <li key={`${u.at}-${u.userId}-${i}`} className="text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-[var(--bwos-ink,#070E1A)]">{u.name}</span>
                        <span className="text-[var(--bwos-muted,#516075)] tabular-nums">{u.type === 'reason' ? 'After the day' : dubaiTime(u.at)}</span>
                      </div>
                      <div className="text-[11px] text-[var(--bwos-muted,#516075)]">{u.positionTitle}</div>
                      <div className="mt-0.5">
                        {u.kind && u.type === 'work' ? <span className="font-semibold">{KIND_LABEL[u.kind] ?? u.kind}: </span> : null}
                        {u.text}
                      </div>
                      {u.detail ? <div className="text-[var(--bwos-muted,#516075)]">{u.detail}</div> : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-[var(--bwos-muted,#516075)]">No updates for this day yet.</p>
              )}
            </SectionCard>
          </div>
        </>
      ) : null}

      {everyone ? <EveryoneToday day={everyone} past={past || everyone.date < everyone.today} onOpenPerson={openPerson} /> : null}
    </div>
  );
}
