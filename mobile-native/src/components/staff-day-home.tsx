import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { Line, Lines } from '@/components/home-parts';
import { TaskRow } from '@/components/task-row';
import { Button, Divider, ListRow, Row, Skeleton, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dayLabel, eventTime } from '@/lib/format';
import { kindCount, WORK_KINDS, type MyDay } from '@/lib/staff-day';
import { space } from '@/lib/theme';
import type { DashboardOverview, Task } from '@/lib/types';

/**
 * The working day on Home, one line for each area: tasks, leads and cases, work done today, the next-day plan,
 * follow-ups, bank applications, the team and what is coming up. Tasks and dates open under their line, the rest
 * opens its page.
 */
export function StaffDayHome({ day: d, dashboard, onTask }: { day?: MyDay; dashboard?: DashboardOverview; onTask: (t: Task) => void }) {
  const { user } = useAuth();
  if (!d) return <Skeleton height={320} />;

  const me = String(user?.id ?? '');
  const toMe = (dashboard?.myTasks ?? []).filter((x) => x.status !== 'Done' && String(x.assigned_to) === me).slice(0, 3);
  const f = d.followUps;
  const b = d.bankLogins;
  const next = d.plan.next;
  const events = (dashboard?.upcomingDeadlines ?? []).slice(0, 4);

  return (
    <Lines>
      <Line
        icon="tasks"
        title="Tasks"
        summary={d.tasks.open ? `${d.tasks.open} open${d.tasks.dueToday ? `, ${d.tasks.dueToday} for today` : ''}` : 'Nothing open'}
        mark={d.tasks.overdue ? `${d.tasks.overdue} late` : undefined}
        startOpen={toMe.length > 0}>
        {toMe.map((task, i) => (
          <View key={task.id}>
            {i ? <Divider inset={52} /> : null}
            <TaskRow task={task} onChange={onTask} />
          </View>
        ))}
        <Row style={{ gap: space.sm, paddingHorizontal: space.lg, paddingTop: toMe.length ? space.md : 0 }}>
          <Button small kind="secondary" title="All my tasks" onPress={() => router.navigate('/tasks')} />
          <Button small kind="secondary" icon="plus" title="Give a task" onPress={() => router.push('/new-task')} />
        </Row>
      </Line>

      {d.cases || d.enquiries ? (
        <Line
          icon="pipeline"
          title="Leads and cases"
          summary={[d.enquiries ? plural(d.enquiries.open, 'open lead') : '', d.cases ? plural(d.cases.visible, 'case') : ''].filter(Boolean).join(', ')}
          onPress={() => router.push('/my-cases')}
        />
      ) : null}

      <Line icon="note" title="Work done today" summary={workLine(d)} onPress={() => router.push('/day-log')} />

      <Line
        icon="calendar"
        title="Next-day plan"
        summary={`${dayLabel(next.date)}: ${next.count ? `${next.count} planned` : 'not planned yet'}`}
        mark={d.plan.missedWithoutReason ? `${d.plan.missedWithoutReason} not done` : undefined}
        onPress={() => router.push('/day-plan')}
      />

      {f ? (
        <Line
          icon="clock"
          title="Follow-ups"
          summary={[f.dueToday ? `${f.dueToday} today` : 'None today', f.upcoming ? `${f.upcoming} later` : '', f.unscheduled ? `${f.unscheduled} no date` : ''].filter(Boolean).join(', ')}
          mark={f.overdue ? `${f.overdue} late` : undefined}
          onPress={() => router.push('/follow-ups')}
        />
      ) : null}

      {b && (b.total || b.withoutBank) ? (
        <Line
          icon="bank"
          title="Bank applications"
          summary={`${b.active} with banks now${b.withoutBank ? `, ${plural(b.withoutBank, 'case')} not sent yet` : ''}`}
          onPress={() => router.push('/bank-logins')}
        />
      ) : null}

      {d.leader && d.team && !user?.isOwner ? (
        <Line
          icon="team"
          title="Team today"
          summary={`${d.team.checkedIn} of ${d.team.staff} in the office${d.team.planned ? `, plan ${d.team.planDone}/${d.team.planned}` : ''}`}
          mark={d.team.late ? `${d.team.late} late` : undefined}
          markTone="warning"
          onPress={() => router.push('/team-day')}
        />
      ) : null}

      {events.length ? (
        <Line icon="bell" title="Coming up" summary={`${events[0].title}, ${eventTime(events[0].starts_at)}`}>
          {events.map((e, i) => (
            <View key={e.id}>
              {i ? <Divider inset={space.lg} /> : null}
              <ListRow title={e.title} subtitle={eventTime(e.starts_at)} chevron={false} />
            </View>
          ))}
        </Line>
      ) : null}
    </Lines>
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

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "19 calls, 1 visit, plan 1/3", or that nothing is written down yet. */
function workLine(d: MyDay): string {
  const parts = WORK_KINDS.filter((k) => d.work.byKind[k]).map((k) => kindCount(k, d.work.byKind[k]));
  const done = parts.length ? parts.slice(0, 2).join(', ') + (parts.length > 2 ? ` and ${parts.length - 2} more` : '') : 'Nothing recorded yet';
  return d.plan.today.total ? `${done}, plan ${d.plan.today.done}/${d.plan.today.total}` : done;
}
