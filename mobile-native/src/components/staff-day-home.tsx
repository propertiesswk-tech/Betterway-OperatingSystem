import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { TaskRow } from '@/components/task-row';
import { Badge, Card, Divider, IconBubble, ListRow, ProgressBar, Row, Skeleton, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dayLabel } from '@/lib/format';
import { BANK_STATUSES, bankStatusTone, WORK_KIND_META, type MyDay, type WorkKind } from '@/lib/staff-day';
import { stageOf } from '@/lib/stages';
import { space, useTheme } from '@/lib/theme';
import type { DashboardOverview, Task } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const HOME_KINDS: WorkKind[] = ['CALL', 'VISIT', 'MEETING', 'BANK', 'DOCS', 'FOLLOW_UP'];

/** Every area a my-day number depends on: a save in any of them refreshes these cards straight away. */
export const MY_DAY_AREAS = ['tasks', 'leads', 'cases', 'day', 'attendance'];

/**
 * The working day on Home, in order: tasks · file an enquiry · my cases · daily work · next-day plan · follow-ups ·
 * bank logins. Updates live when anyone saves a record these cards count.
 */
export function StaffDayHome({ dashboard, onTask }: { dashboard?: DashboardOverview; onTask: (t: Task) => void }) {
  const day = useApi<MyDay>('/my-day', { pollMs: 120_000, areas: MY_DAY_AREAS });
  const d = day.data;
  if (!d) {
    return (
      <View style={{ gap: space.md, marginTop: space.lg }}>
        <Skeleton height={180} />
        <Skeleton height={72} />
        <Skeleton height={120} />
      </View>
    );
  }
  return (
    <View>
      <Section title="Tasks" action="Assign" onAction={() => router.push('/new-task')}>
        <TasksCard d={d} dashboard={dashboard} onTask={onTask} />
      </Section>
      {d.enquiries ? (
        <View style={{ marginTop: space.md }}>
          <EnquiryCard d={d} />
        </View>
      ) : null}
      {d.cases ? (
        <Section title="My cases" action="Open" onAction={() => router.push('/my-cases')}>
          <CasesCard d={d} />
        </Section>
      ) : null}
      <Section title="Daily work" action="Record work" onAction={() => router.push('/day-log')}>
        <WorkCard d={d} />
      </Section>
      <Section title="Next-day plan" action="Plan" onAction={() => router.push('/day-plan')}>
        <PlanCard d={d} />
      </Section>
      {d.myTeam ? (
        <Section title="My team" action="Open" onAction={() => router.push('/my-team')}>
          <MyTeamCard team={d.myTeam} />
        </Section>
      ) : null}
      {d.followUps ? (
        <Section title="Follow-ups" action="Open" onAction={() => router.push('/follow-ups')}>
          <FollowUpsCard d={d} />
        </Section>
      ) : null}
      {d.bankLogins ? (
        <Section title="Bank logins" action="Open" onAction={() => router.push('/bank-logins')}>
          <LoginsCard d={d} />
        </Section>
      ) : null}
    </View>
  );
}

/** A quiet section: title on the left, one text action on the right, then the card. */
export function Section({ title, action, onAction, children }: { title: string; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <View style={{ marginTop: space.xl }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm, paddingHorizontal: 2 }}>
        <Txt variant="h2" style={{ fontSize: 17 }} numberOfLines={1}>
          {title}
        </Txt>
        {action ? (
          <Pressable hitSlop={12} onPress={onAction} accessibilityRole="button" accessibilityLabel={`${title}: ${action}`}>
            <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
              {action}
            </Txt>
          </Pressable>
        ) : null}
      </Row>
      {children}
    </View>
  );
}

type Metric = { value: number | string; label: string; tone?: 'danger' | 'warning' | 'success' };

/** Equal columns of big numbers with small labels, split by hairlines. A zero is shown faint. */
function Metrics({ items }: { items: Metric[] }) {
  const t = useTheme();
  return (
    <Row style={{ alignItems: 'stretch' }}>
      {items.map((m, i) => {
        const zero = m.value === 0 || m.value === '0';
        return (
          <View
            key={m.label}
            style={{ flex: 1, paddingVertical: 2, paddingLeft: i ? space.md : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.border }}
            accessible
            accessibilityLabel={`${m.label}: ${m.value}`}>
            <Txt variant="numeral" style={{ fontSize: 22, lineHeight: 28 }} tone={zero ? 'faint' : (m.tone ?? 'text')}>
              {m.value}
            </Txt>
            <Txt variant="caption" tone="muted" numberOfLines={1}>
              {m.label}
            </Txt>
          </View>
        );
      })}
    </Row>
  );
}

function FooterLink({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: space.lg, paddingVertical: space.md }, pressed && { backgroundColor: t.surfaceAlt }]}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
          {label}
        </Txt>
        <Icon name="chevron" size={13} color={t.textFaint} />
      </Row>
    </Pressable>
  );
}

function TasksCard({ d, dashboard, onTask }: { d: MyDay; dashboard?: DashboardOverview; onTask: (t: Task) => void }) {
  const t = useTheme();
  const { user } = useAuth();
  const me = String(user?.id ?? '');
  const open = (dashboard?.myTasks ?? []).filter((x) => x.status !== 'Done');
  const toMe = open.filter((x) => String(x.assigned_to) === me).slice(0, 3);
  return (
    <Card padded={false}>
      <View style={{ padding: space.lg, paddingBottom: space.md }}>
        <Metrics
          items={[
            { value: d.tasks.open, label: 'Open' },
            { value: d.tasks.overdue, label: 'Overdue', tone: 'danger' },
            { value: d.tasks.dueToday, label: 'Today', tone: 'warning' },
            { value: d.tasks.assignedByMe, label: 'By me' },
          ]}
        />
      </View>
      <Divider />
      {toMe.length ? (
        toMe.map((task, i) => (
          <View key={task.id}>
            {i ? <Divider inset={52} /> : null}
            <TaskRow task={task} onChange={onTask} />
          </View>
        ))
      ) : (
        <Row style={{ gap: space.sm, padding: space.lg }}>
          <Icon name="checkCircle" size={18} color={t.success} />
          <Txt variant="body" tone="muted">
            Nothing open. You are all clear.
          </Txt>
        </Row>
      )}
      <Divider />
      <FooterLink label="All my tasks" onPress={() => router.navigate('/tasks')} />
    </Card>
  );
}

function EnquiryCard({ d }: { d: MyDay }) {
  const t = useTheme();
  const e = d.enquiries!;
  return (
    <Card onPress={() => router.push('/new-lead')} style={{ paddingVertical: space.md }}>
      <Row style={{ gap: space.md }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" size={20} color={t.primaryText} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">Add a lead</Txt>
          <Txt variant="caption" tone="muted">
            {e.open} open · {e.filedToday} added today
          </Txt>
        </View>
        <Icon name="chevron" size={14} color={t.textFaint} />
      </Row>
    </Card>
  );
}

function CasesCard({ d }: { d: MyDay }) {
  const c = d.cases!;
  const notAtBank = d.bankLogins?.withoutBank ?? 0;
  const stages = Object.entries(c.byStage)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  return (
    <Card onPress={() => router.push('/my-cases')}>
      <Metrics
        items={[
          { value: c.visible, label: 'Cases' },
          { value: d.enquiries?.open ?? 0, label: 'Leads' },
          { value: notAtBank, label: 'Not at bank', tone: 'warning' },
        ]}
      />
      {stages.length ? (
        <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.md }}>
          {stages.map(([code, n]) => (
            <Badge key={code} label={`${stageOf(code)?.shortLabel ?? code} · ${n}`} tone="info" />
          ))}
        </Row>
      ) : null}
    </Card>
  );
}

function WorkCard({ d }: { d: MyDay }) {
  const t = useTheme();
  const p = d.plan.today;
  return (
    <Card onPress={() => router.push('/day-log')}>
      <Row style={{ flexWrap: 'wrap', rowGap: space.md }}>
        {HOME_KINDS.map((k) => {
          const n = d.work.byKind[k] ?? 0;
          return (
            <Row key={k} style={{ width: '33.3%', gap: space.sm }}>
              <IconBubble name={WORK_KIND_META[k].icon} color={n ? t.primary : t.textFaint} size={30} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyStrong" tone={n ? 'text' : 'faint'}>
                  {n}
                </Txt>
                <Txt variant="caption" tone="muted" numberOfLines={1} style={{ fontSize: 11.5 }}>
                  {WORK_KIND_META[k].label}
                </Txt>
              </View>
            </Row>
          );
        })}
      </Row>
      {p.total ? (
        <View style={{ marginTop: space.lg, gap: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="caption" tone="muted">
              Today’s plan
            </Txt>
            <Txt variant="caption" tone={p.open ? 'text' : 'success'} style={{ fontWeight: '700' }}>
              {p.done} of {p.total} done
            </Txt>
          </Row>
          <ProgressBar value={p.done / p.total} color={p.open ? t.primary : t.success} />
        </View>
      ) : (
        <Txt variant="caption" tone="faint" style={{ marginTop: space.md }}>
          {d.work.total ? `${d.work.total} pieces of work today` : 'Nothing recorded yet today'}
        </Txt>
      )}
    </Card>
  );
}

function PlanCard({ d }: { d: MyDay }) {
  const p = d.plan;
  const team = d.team;
  return (
    <Card padded={false}>
      <ListRow
        title={dayLabel(p.next.date)}
        subtitle={p.next.count ? `${p.next.count} item${p.next.count === 1 ? '' : 's'} planned` : 'Nothing planned yet'}
        right={<Badge label={p.next.count ? 'Planned' : 'Plan now'} tone={p.next.count ? 'success' : 'warning'} />}
        onPress={() => router.push('/day-plan')}
      />
      {p.missedWithoutReason ? (
        <>
          <Divider inset={space.lg} />
          <ListRow
            title={`${p.missedWithoutReason} missed item${p.missedWithoutReason === 1 ? '' : 's'}`}
            subtitle="Add the reason"
            right={<Badge label="Needs reason" tone="danger" />}
            onPress={() => router.push('/day-plan')}
          />
        </>
      ) : null}
      {d.leader && team ? (
        <>
          <Divider inset={space.lg} />
          <ListRow
            title="Team today"
            subtitle={`${team.checkedIn}/${team.staff} in${team.late ? ` · ${team.late} late` : ''} · plan ${team.planDone} of ${team.planned} done`}
            onPress={() => router.push('/team-day')}
          />
        </>
      ) : null}
    </Card>
  );
}

/** The team built from positions: name, who leads it and how many positions, one tap to the team's day. */
function MyTeamCard({ team }: { team: NonNullable<MyDay['myTeam']> }) {
  const t = useTheme();
  const led = team.leaderName && team.leaderName !== 'Vacant' ? ` · ${team.leaderName}` : '';
  return (
    <Card onPress={() => router.push('/my-team')} style={{ paddingVertical: space.md }}>
      <Row style={{ gap: space.md }}>
        <IconBubble name="team" color={t.primary} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyStrong" numberOfLines={1}>
            {team.name}
          </Txt>
          <Txt variant="caption" tone="muted" numberOfLines={2}>
            {team.viewerLeads ? `You lead · ${team.size} positions` : `Led by ${team.leaderTitle}${led} · ${team.size} positions`}
          </Txt>
        </View>
        <Icon name="chevron" size={14} color={t.textFaint} />
      </Row>
    </Card>
  );
}

function FollowUpsCard({ d }: { d: MyDay }) {
  const f = d.followUps!;
  return (
    <Card onPress={() => router.push('/follow-ups')}>
      <Metrics
        items={[
          { value: f.overdue, label: 'Overdue', tone: 'danger' },
          { value: f.dueToday, label: 'Today', tone: 'warning' },
          { value: f.upcoming, label: 'Later' },
          { value: f.unscheduled, label: 'No date', tone: 'warning' },
        ]}
      />
    </Card>
  );
}

function LoginsCard({ d }: { d: MyDay }) {
  const b = d.bankLogins!;
  const statuses = BANK_STATUSES.filter((s) => b.byStatus[s]);
  return (
    <Card onPress={() => router.push('/bank-logins')}>
      <Metrics
        items={[
          { value: b.active, label: 'Live at banks' },
          { value: b.total, label: 'In all' },
        ]}
      />
      {statuses.length ? (
        <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.md }}>
          {statuses.map((s) => (
            <Badge key={s} label={`${s} · ${b.byStatus[s]}`} tone={bankStatusTone(s)} />
          ))}
        </Row>
      ) : (
        <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
          No case sent to a bank yet
        </Txt>
      )}
    </Card>
  );
}
