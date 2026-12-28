import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DayPicker } from '@/components/day-picker';
import { AskForm, PersonPipelineSection } from '@/components/follow-up';
import { Choice, Facts, Page, useJob } from '@/components/page';
import { Badge, Button, Card, Field, KpiTile, Row, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { clockDubai, dayLabel, shiftDate, todayDubai } from '@/lib/format';
import { REPORT_CONCERNS, type ReportConcern } from '@/lib/shared/staff-reports';
import { itemLine, kindCount, kindMeta, PLAN_STATE_META, WORK_KINDS, type Attendance, type PlanItem } from '@/lib/staff-day';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Day = {
  date: string;
  working: boolean;
  missed: boolean;
  attendance: Attendance;
  signIns: number;
  calls: number;
  followUps: number;
  enquiries: number;
  cases: number;
  tasksDone: number;
  workByKind: Record<string, number>;
  planTotal: number;
  planDone: number;
  planItems: PlanItem[];
};
type Activity = {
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
  nextPlan: { date: string; items: PlanItem[] };
  events: { at: string; date: string; type: string; title: string; detail: string; attention?: boolean }[];
  eventsCut: boolean;
};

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
const n = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;

/** Everything one person did: attendance, sign-ins, calls, follow-ups, work and plans. A manager reports to the Owners from here. */
export default function PersonScreen() {
  const t = useTheme();
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const today = todayDubai();
  const [range, setRange] = useState<Range>('7');
  const [own, setOwn] = useState({ from: shiftDate(today, -6), to: today });
  const [type, setType] = useState('all');
  const [shown, setShown] = useState(40);
  const [reporting, setReporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const from = range === 'own' ? own.from : shiftDate(today, 1 - Number(range));
  const to = range === 'own' ? own.to : today;
  const res = useApi<Activity>(id ? `/team/person/${encodeURIComponent(id)}?from=${from}&to=${to}` : null, {
    pollMs: 120_000,
    areas: ['day', 'attendance', 'tasks', 'leads', 'calls'],
  });
  const d = res.data;
  const s = d?.totals;

  const count = new Map<string, number>();
  for (const e of d?.events ?? []) count.set(e.type, (count.get(e.type) ?? 0) + 1);
  const look = (d?.events ?? []).filter((e) => e.attention).length;
  const types = [
    { value: 'all', label: 'Everything', count: d?.events.length ?? 0 },
    ...(look ? [{ value: 'attention', label: 'To check', count: look }] : []),
    ...Object.keys(TYPES)
      .filter((k) => count.get(k))
      .map((k) => ({ value: k, label: TYPES[k], count: count.get(k) })),
  ];
  const events = (d?.events ?? []).filter((e) => type === 'all' || (type === 'attention' ? e.attention : e.type === type));

  return (
    <Page title={d?.person.name ?? 'Activity'} subtitle={d ? `${d.person.designation || 'Staff'} · ${dayLabel(d.from)} to ${dayLabel(d.to)}` : 'Everything recorded'} feed={res}>
      <Choice
        scroll
        options={RANGES}
        value={range}
        onChange={(v) => {
          setRange(v);
          setShown(40);
        }}
      />
      {range === 'own' ? (
        <Card style={{ gap: space.lg }}>
          <DayPicker label="From" value={own.from} max={own.to} onChange={(v) => setOwn((o) => ({ ...o, from: v }))} />
          <DayPicker label="To" value={own.to} min={own.from} max={today} onChange={(v) => setOwn((o) => ({ ...o, to: v }))} />
          <Txt variant="caption" tone="faint">
            Up to 31 days at a time.
          </Txt>
        </Card>
      ) : null}

      {d && s ? (
        <>
          {!d.self && !asking ? <Button title="Ask for an update" icon="reply" onPress={() => setAsking(true)} /> : null}
          {asking ? <AskForm person={d.person} onClose={() => setAsking(false)} /> : null}
          {d.canReport && !reporting ? <Button title="Report to the Owners" icon="flag" kind="gold" onPress={() => setReporting(true)} /> : null}
          {reporting ? <ReportForm key={`${d.from}-${d.to}`} d={d} onClose={() => setReporting(false)} /> : null}

          {d.points.length ? (
            <Card style={{ gap: space.sm }}>
              <Txt variant="bodyStrong">Points to check</Txt>
              <Txt variant="caption" tone="muted">
                Facts from the records. Speak to the person before you decide what they mean.
              </Txt>
              {d.points.map((p) => (
                <Txt key={p} variant="caption" tone="warning">
                  {`• ${p}`}
                </Txt>
              ))}
            </Card>
          ) : null}

          <PersonPipelineSection person={d.person} />

          <Row style={{ flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>
            <KpiTile icon="clock" label="Days at work" value={`${s.daysIn}/${s.workingDays}`} hint={s.daysLate ? `Late ${n(s.daysLate, 'day')}, ${s.lateMinutes} min` : 'Never late'} tone={s.daysLate ? t.warning : t.success} />
            <KpiTile icon="call" label="Calls" value={String(s.calls)} hint={`${s.callsConnected} answered`} />
            <KpiTile icon="reply" label="Follow-ups" value={String(s.followUps)} hint={`${d.open.followUpsOverdue} past the date`} tone={d.open.followUpsOverdue ? t.warning : t.success} />
            <KpiTile icon="checkCircle" label="Plan done" value={`${s.planDone}/${s.planned}`} hint={s.planMissed ? `${s.planMissed} not done` : 'Nothing missed'} tone={s.planMissed ? t.danger : t.success} />
            <KpiTile icon="tasks" label="Work recorded" value={String(s.workLogged)} hint={`${n(s.tasksDone, 'task')} finished`} />
            <KpiTile icon="personAdd" label="New leads" value={String(s.enquiries)} hint={`${d.open.leadsOpen} open now`} />
            <KpiTile icon="folder" label="Mortgage cases" value={String(s.cases)} hint={`${n(s.replies, 'enquiry', 'enquiries')} answered`} />
            <KpiTile icon="lock" label="Sign-ins" value={String(s.signIns)} hint={s.signInsFailed ? `${s.signInsFailed} failed` : 'None failed'} tone={s.signInsFailed ? t.warning : undefined} />
          </Row>

          <Card style={{ gap: space.sm }}>
            <Txt variant="bodyStrong">In numbers</Txt>
            <Facts
              items={[
                ['Follow-ups past the date', d.open.followUpsOverdue],
                ['Open leads', d.open.leadsOpen],
                ['Numbers still to call', d.open.numbersToCall ?? 'Not shown'],
                ['Open tasks', d.open.tasksOpen],
                ['Tasks past the date', d.open.tasksOverdue],
              ]}
            />
          </Card>

          <View>
            <SectionHeader title={`Plan for ${dayLabel(d.nextPlan.date)}`} />
            <Card style={{ gap: space.sm }}>
              {d.nextPlan.items.length ? (
                d.nextPlan.items.map((p) => (
                  <Txt key={p.id} variant="caption">
                    {`${p.qty ? '' : `${kindMeta(p.kind).one}: `}${itemLine(p)}`}
                  </Txt>
                ))
              ) : (
                <Txt variant="caption" tone="faint">
                  No plan written yet.
                </Txt>
              )}
            </Card>
          </View>

          <View>
            <SectionHeader title="Day by day" />
            <Card padded={false}>
              {d.days.map((x, i) => (
                <DayRow key={x.date} d={x} today={d.today} first={!i} />
              ))}
            </Card>
          </View>

          <View>
            <SectionHeader title="Full activity" />
            <Choice
              scroll
              options={types}
              value={type}
              onChange={(v) => {
                setType(v);
                setShown(40);
              }}
            />
            <Card padded={false} style={{ marginTop: space.md }}>
              {events.slice(0, shown).map((e, i) => (
                <View key={`${e.at}-${i}`} style={{ padding: space.md, gap: 2, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                  <Row style={{ justifyContent: 'space-between', gap: space.sm, alignItems: 'flex-start' }}>
                    <Txt variant="caption" style={{ flex: 1, fontWeight: '700' }}>
                      {e.title}
                    </Txt>
                    <Txt variant="caption" tone="faint">{`${dayLabel(e.date)}, ${clockDubai(e.at)}`}</Txt>
                  </Row>
                  {e.detail ? (
                    <Txt variant="caption" tone="muted">
                      {e.detail}
                    </Txt>
                  ) : null}
                  {e.attention ? (
                    <Row>
                      <Badge label="To check" tone="warning" />
                    </Row>
                  ) : null}
                </View>
              ))}
              {!events.length ? (
                <Txt variant="caption" tone="faint" style={{ padding: space.lg }}>
                  Nothing recorded for these days.
                </Txt>
              ) : null}
            </Card>
            {events.length > shown ? <Button title={`Show more (${events.length - shown} left)`} kind="secondary" style={{ marginTop: space.md }} onPress={() => setShown((x) => x + 80)} /> : null}
            {d.eventsCut ? (
              <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
                Showing the latest 1,500 entries. Choose fewer days to see all of them.
              </Txt>
            ) : null}
          </View>
        </>
      ) : null}
    </Page>
  );
}

function DayRow({ d, today, first }: { d: Day; today: string; first: boolean }) {
  const t = useTheme();
  const a = d.attendance;
  const work = WORK_KINDS.filter((k) => d.workByKind[k]).map((k) => kindCount(k, d.workByKind[k]));
  // Calls typed or counted are in the work line; these came from leads, lists and the office line.
  const moreCalls = d.calls - (d.workByKind.CALL ?? 0);
  const moreFollowUps = d.followUps - (d.workByKind.FOLLOW_UP ?? 0);
  const more = [
    moreCalls > 0 ? `${moreCalls} more ${moreCalls === 1 ? 'call' : 'calls'} from leads and lists` : '',
    moreFollowUps > 0 ? `${moreFollowUps} more ${moreFollowUps === 1 ? 'follow-up' : 'follow-ups'}` : '',
    d.enquiries ? n(d.enquiries, 'new lead') : '',
    d.cases ? n(d.cases, 'case') : '',
    d.tasksDone ? `${n(d.tasksDone, 'task')} finished` : '',
    d.signIns ? n(d.signIns, 'sign-in') : '',
  ].filter(Boolean);
  return (
    <View style={{ padding: space.md, gap: 4, borderTopWidth: first ? 0 : 1, borderColor: t.border }}>
      <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
        <Txt variant="bodyStrong">{dayLabel(d.date)}</Txt>
        <Row style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1 }}>
          {a.checkIn ? (
            <Badge label={`In ${a.checkIn}${a.checkOut ? ` · Out ${a.checkOut}` : ''}`} tone="success" />
          ) : d.working || a.status === 'Waiting for approval' ? (
            <Badge label={a.status || 'Not checked in'} tone={a.status === 'Waiting for approval' ? 'warning' : d.missed ? 'danger' : d.date === today ? 'warning' : 'neutral'} />
          ) : (
            <Badge label="Day off" tone="neutral" />
          )}
          {a.lateMinutes ? <Badge label={`Late ${a.lateMinutes} min`} tone="warning" /> : null}
        </Row>
      </Row>
      <Txt variant="caption" tone="muted">
        {[...work, ...more].join(' · ') || 'No work recorded'}
      </Txt>
      <Txt variant="caption" tone={!d.planTotal ? 'faint' : d.planDone === d.planTotal ? 'success' : 'warning'}>
        {d.planTotal ? `Plan: ${d.planDone} of ${d.planTotal} done` : 'No plan'}
      </Txt>
      {d.planItems
        .filter((p) => p.state === 'missed')
        .map((p) => (
          <Txt key={p.id} variant="caption" tone="danger">{`${PLAN_STATE_META.missed.label}: ${p.title}. ${p.missReason || 'No reason given'}`}</Txt>
        ))}
    </View>
  );
}

function ReportForm({ d, onClose }: { d: Activity; onClose: () => void }) {
  const [concern, setConcern] = useState<ReportConcern | ''>('');
  const [details, setDetails] = useState(() => (d.points.length ? `${d.points.map((p) => `• ${p}`).join('\n')}\n\n` : ''));
  const [busy, run] = useJob();
  const send = () =>
    run(async () => {
      const r = await api<{ report: { id: number } }>('/staff-reports', { body: { userId: d.person.id, from: d.from, to: d.to, concern, details } });
      router.replace({ pathname: '/staff-reports/[id]', params: { id: String(r.report.id) } });
    }, 'Not sent');
  return (
    <Card style={{ gap: space.lg }}>
      <View>
        <Txt variant="h2">{`Report ${d.person.name}`}</Txt>
        <Txt variant="caption" tone="muted">{`Covers ${dayLabel(d.from)} to ${dayLabel(d.to)}. The figures on this page are attached. Both Owners get a pop-up now. ${d.person.name} is not told about the report.`}</Txt>
      </View>
      <Choice label="What is it about?" options={REPORT_CONCERNS.map((c) => ({ value: c, label: c }))} value={concern as ReportConcern} onChange={setConcern} />
      <Field label="What should the Owners know?" value={details} onChangeText={setDetails} multiline maxLength={4000} style={{ minHeight: 150 }} />
      <Row>
        <Button title="Cancel" kind="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title="Send report" icon="send" loading={busy} disabled={!concern || details.trim().length < 5} onPress={() => void send()} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}
