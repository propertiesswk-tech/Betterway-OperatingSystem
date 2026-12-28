import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, KpiTile, Row, Skeleton, Txt } from '@/components/ui';
import { LinePhone } from '@/components/work-line';
import { useAuth } from '@/lib/auth';
import { clockDubai, dayLabel, shiftDate, todayDubai } from '@/lib/format';
import { itemLine, kindCount, kindMeta, PLAN_STATE_META, reached, WORK_KINDS, workGroup, type Attendance, type PlanItem, type WorkEntry } from '@/lib/staff-day';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Position = {
  positionId: string;
  positionCode: string;
  positionTitle: string;
  depth: number;
  isLeader: boolean;
  userId: string | null;
  name: string;
  designation: string;
  vacant: boolean;
  self: boolean;
  canOpenDay: boolean;
  attendance: Attendance | null;
  work: { total: number; byKind: Record<string, number>; enquiries: number; caseLogins: number; tasksDone: number } | null;
  plan: { total: number; done: number; notDone: number } | null;
  entries: WorkEntry[];
  planItems: PlanItem[];
};
type TeamUpdate = { at: string; userId: string; name: string; positionTitle: string; type: string; kind: string | null; text: string; detail: string };
type TeamSummary = { id: string; name: string; viewerLeads: boolean; viewerOversees?: boolean; leaderTitle: string; leaderName: string; size: number };
type MyTeam = {
  today: string;
  date: string;
  working: boolean;
  /** Sees every colleague's day by role. */
  everyone?: boolean;
  teams: TeamSummary[];
  team: {
    id: string;
    name: string;
    viewerLeads: boolean;
    positions: Position[];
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
  } | null;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The team built from positions (Positions in the web OS): the leader sees each position's day in full;
 * members see the same team without teammates' client phone numbers or private notes.
 */
export default function MyTeamScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [date, setDate] = useState('');
  const [teamId, setTeamId] = useState('');
  const qs = [date ? `date=${date}` : '', teamId ? `team=${encodeURIComponent(teamId)}` : ''].filter(Boolean).join('&');
  const res = useApi<MyTeam>(`/my-team${qs ? `?${qs}` : ''}`, { pollMs: 120_000, areas: ['day', 'attendance', 'leads', 'cases', 'tasks'] });
  const d = res.data;
  const team = d?.team ?? null;
  const today = d?.today ?? todayDubai();
  const dates = Array.from({ length: 7 }, (_, i) => shiftDate(today, -i));
  const past = !!d && d.date < today;
  const leader = d?.teams.find((x) => x.id === team?.id);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={t.primary} />}>
      <View>
        <Txt variant="title">{team?.name ?? 'My team'}</Txt>
        <Txt variant="caption" tone="muted">
          {team && leader
            ? `Led by ${leader.leaderTitle}${leader.leaderName && leader.leaderName !== 'Vacant' ? ` · ${leader.leaderName}` : ''} · ${team.totals.people} of ${team.totals.positions} positions filled`
            : 'Your team’s day, by position'}
        </Txt>
      </View>

      {d ? <TeamPages leads={!!d.everyone || d.teams.some((x) => x.viewerLeads || x.viewerOversees)} everyone={!!d.everyone} /> : null}

      {d && d.teams.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {d.teams.map((x) => (
            <Chip key={x.id} label={x.viewerLeads ? `${x.name} · You lead` : x.name} selected={team?.id === x.id} onPress={() => setTeamId(x.id)} />
          ))}
        </ScrollView>
      ) : null}

      {d?.team ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {dates.map((x, i) => (
            <Chip key={x} label={i === 0 ? 'Today' : i === 1 ? 'Yesterday' : dayLabel(x)} selected={d.date === x} onPress={() => setDate(i === 0 ? '' : x)} />
          ))}
        </ScrollView>
      ) : null}
      {res.error ? <ErrorBanner message={res.error.message} onRetry={res.reload} /> : null}

      {!d ? (
        <View style={{ gap: space.md }}>
          <Skeleton height={120} />
          <Skeleton height={200} />
        </View>
      ) : !team ? (
        <EmptyState
          icon="team"
          title="You are not in a team yet"
          body="An Owner, HR or the office admin puts you in a team. It then shows here on its own."
        />
      ) : (
        <>
          <Row style={{ flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>
            <KpiTile
              icon="clock"
              label="Checked in"
              value={`${team.totals.checkedIn}/${team.totals.people}`}
              hint={!d.working ? 'Day off' : team.totals.late ? `${team.totals.late} late` : undefined}
            />
            <KpiTile icon="tasks" label="Work recorded" value={String(team.totals.workLogged)} hint={`${count(team.totals.enquiries, 'new lead', 'new leads')} · ${count(team.totals.caseLogins, 'case', 'cases')}`} />
            <KpiTile icon="checkCircle" label="Plan done" value={`${team.totals.planDone}/${team.totals.planned}`} tone={t.success} />
            <KpiTile
              icon="warning"
              label={past ? 'Plan not done' : 'Plan still open'}
              value={String(past ? team.totals.planMissed : team.totals.planPending)}
              tone={past ? t.danger : t.warning}
            />
          </Row>

          {team.positions.map((p) => (
            <PositionCard key={p.positionId} p={p} working={d.working} past={past} />
          ))}
          {!team.viewerLeads ? (
            <Txt variant="caption" tone="faint">
              Client phone numbers and private notes of your teammates are shown only to the team leader.
            </Txt>
          ) : null}

          <Txt variant="h2" style={{ fontSize: 17, marginTop: space.sm }}>
            Team updates
          </Txt>
          {team.updates.length === 0 ? (
            <Card>
              <Txt variant="caption" tone="faint">
                Nothing recorded by the team for this day yet.
              </Txt>
            </Card>
          ) : (
            <Card padded={false}>
              {team.updates.map((u, i) => (
                <View key={`${u.at}-${u.userId}-${i}`} style={{ padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: t.border, gap: 2 }}>
                  <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                      {u.name}
                    </Txt>
                    <Txt variant="caption" tone="faint">
                      {u.type === 'reason' ? 'After the day' : clockDubai(u.at)}
                    </Txt>
                  </Row>
                  <Txt variant="caption" tone="faint" numberOfLines={1}>
                    {u.positionTitle}
                  </Txt>
                  <Txt variant="caption">
                    {u.type === 'work' && u.kind ? `${kindMeta(u.kind).one}: ` : ''}
                    {u.text}
                  </Txt>
                  {u.detail ? (
                    <Txt variant="caption" tone="muted">
                      {u.detail}
                    </Txt>
                  ) : null}
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </ScrollView>
  );
}

/** The other pages about the team: who sees which one follows the same rule as in the OS. */
function TeamPages({ leads, everyone }: { leads: boolean; everyone: boolean }) {
  const { user } = useAuth();
  const owner = !!user?.isOwner;
  const makesTeams = owner || user?.role === 'OFFICE_ADMIN' || user?.role === 'HR_MANAGER';
  return (
    <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
      {everyone ? <Button small kind="secondary" icon="team" title="Everyone today" onPress={() => router.push('/team-day')} /> : null}
      <Button small kind="secondary" icon="reply" title={leads ? 'Follow up staff' : 'Questions to me'} onPress={() => router.push('/staff-follow-up')} />
      <Button small kind="secondary" icon="trend" title={leads ? 'Staff report' : 'My report'} onPress={() => router.push('/staff-report')} />
      {leads ? <Button small kind="secondary" icon="folder" title="Team leads" onPress={() => router.push('/team-leads')} /> : null}
      {leads || owner ? <Button small kind="secondary" icon="flag" title="Reports to the Owners" onPress={() => router.push('/staff-reports')} /> : null}
      {makesTeams ? <Button small kind="secondary" icon="personAdd" title="Make and change teams" onPress={() => router.push('/team-builder')} /> : null}
    </Row>
  );
}

function PositionCard({ p, working, past }: { p: Position; working: boolean; past: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const indent = Math.min(Math.max(p.depth - 1, 0), 3) * space.lg;
  const head = (
    <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
      <View style={{ flex: 1 }}>
        <Txt variant="caption" tone="faint" numberOfLines={1} style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
          {p.positionTitle}
        </Txt>
        <Txt variant="bodyStrong" tone={p.vacant ? 'faint' : 'text'}>
          {p.name}
        </Txt>
      </View>
      {p.canOpenDay ? <Icon name="chevron" size={14} color={t.textFaint} /> : null}
    </Row>
  );

  if (p.vacant) {
    return (
      <Card style={{ marginLeft: indent, borderStyle: 'dashed' }}>
        {head}
        <Row style={{ marginTop: space.sm }}>
          <Badge label="Vacant" tone="neutral" />
        </Row>
      </Card>
    );
  }

  const a = p.attendance;
  const w = p.work;
  const plan = p.plan;
  // The leader (and the person themself) can open everything recorded; teammates see the summary here only.
  const openDay = p.canOpenDay ? () => router.push({ pathname: '/person/[id]', params: { id: String(p.userId) } }) : undefined;
  return (
    <Card style={{ marginLeft: indent, borderLeftWidth: p.isLeader ? 3 : 1, borderLeftColor: p.isLeader ? t.accent : t.border }}>
      <Pressable onPress={openDay} disabled={!openDay} accessibilityRole={openDay ? 'button' : undefined}>
        {head}
      </Pressable>

      <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.sm }}>
        {p.isLeader ? <Badge label="Team leader" tone="gold" /> : null}
        {p.self ? <Badge label="You" tone="info" /> : null}
        {a?.checkIn ? (
          <Badge label={`In ${a.checkIn}${a.checkOut ? ` · Out ${a.checkOut}` : ''}`} tone="success" />
        ) : !working && a?.status !== 'Waiting for approval' ? (
          <Badge label="Day off" tone="neutral" />
        ) : (
          <Badge label={a?.status || 'Not checked in'} tone={a?.status === 'Waiting for approval' ? 'warning' : 'danger'} />
        )}
        {a && a.lateMinutes > 0 ? <Badge label={`Late ${a.lateMinutes} min`} tone="warning" /> : null}
      </Row>

      <Txt variant="caption" tone="muted" style={{ marginTop: space.sm }}>
        {w?.total
          ? WORK_KINDS.filter((k) => w.byKind[k])
              .map((k) => kindCount(k, w.byKind[k]))
              .join(' · ')
          : 'No work recorded'}
        {w && (w.enquiries || w.caseLogins || w.tasksDone) ? ` · ${count(w.enquiries, 'new lead', 'new leads')}, ${count(w.caseLogins, 'case opened', 'cases opened')}, ${count(w.tasksDone, 'task', 'tasks')} done` : ''}
      </Txt>
      <Txt variant="caption" tone={plan?.notDone ? (past ? 'danger' : 'warning') : plan?.total ? 'success' : 'faint'} style={{ marginTop: 4 }}>
        {plan?.total ? `Plan: ${plan.done} of ${plan.total} done${plan.notDone ? ` · ${plan.notDone} ${past ? 'not done' : 'open'}` : ''}` : 'No plan made for this day'}
      </Txt>

      {p.entries.length || p.planItems.length ? (
        <Pressable onPress={() => setOpen((x) => !x)} hitSlop={8} accessibilityRole="button" style={{ marginTop: space.sm }}>
          <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
            {open ? 'Hide work and plan' : 'Show work and plan'}
          </Txt>
        </Pressable>
      ) : null}

      {open ? (
        <View style={{ marginTop: space.sm, gap: space.sm }}>
          {p.entries.length ? (
            <View style={{ gap: 6 }}>
              <Txt variant="caption" tone="faint" style={{ fontWeight: '700' }}>
                WORK RECORDED
              </Txt>
              {p.entries.map((e) => (
                <View key={e.id} style={{ paddingLeft: space.sm, borderLeftWidth: 2, borderColor: t.border }}>
                  <Txt variant="caption">
                    {e.qty > 1 || e.source === 'count' || workGroup(e) !== e.kind ? '' : `${kindMeta(e.kind).one}: `}{itemLine(e)}
                    {e.createdAt ? ` · ${clockDubai(e.createdAt)}` : ''}
                  </Txt>
                  {e.outcome ? (
                    <Txt variant="caption" tone="muted">
                      {e.outcome}
                    </Txt>
                  ) : null}
                  <LinePhone phone={e.contactPhone} name={e.contactName} />
                  {e.notes ? (
                    <Txt variant="caption" tone="faint">
                      {e.notes}
                    </Txt>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
          {p.planItems.length ? (
            <View style={{ gap: 6 }}>
              <Txt variant="caption" tone="faint" style={{ fontWeight: '700' }}>
                PLAN FOR THE DAY
              </Txt>
              {p.planItems.map((i) => (
                <View key={i.id} style={{ paddingLeft: space.sm, borderLeftWidth: 2, borderColor: i.state === 'done' ? t.success : past ? t.danger : t.warning, gap: 2 }}>
                  <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Txt variant="caption" style={{ flex: 1 }} numberOfLines={2}>
                      {i.qty ? '' : `${kindMeta(i.kind).one}: `}{[itemLine(i), reached(i)].filter(Boolean).join(' · ')}
                    </Txt>
                    <Badge label={PLAN_STATE_META[i.state].label} tone={PLAN_STATE_META[i.state].tone} />
                  </Row>
                  {i.missReason ? (
                    <Txt variant="caption" tone="muted">
                      Reason given: {i.missReason}
                    </Txt>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
