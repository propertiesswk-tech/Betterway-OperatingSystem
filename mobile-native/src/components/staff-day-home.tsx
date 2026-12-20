import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { TaskRow } from '@/components/task-row';
import { Badge, Button, Card, Divider, EmptyState, Row, Skeleton, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dayLabel } from '@/lib/format';
import { BANK_STATUSES, bankStatusTone, WORK_KIND_META, type MyDay, type WorkKind } from '@/lib/staff-day';
import { stageOf } from '@/lib/stages';
import { radius, space, useTheme } from '@/lib/theme';
import type { DashboardOverview, Task } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const HOME_KINDS: WorkKind[] = ['CALL', 'VISIT', 'MEETING', 'BANK', 'DOCS', 'FOLLOW_UP'];

/**
 * The top of Home, in the order staff work through their day:
 * 1 attendance · 2 tasks · 3 file an enquiry · 4 my cases · 5 daily work · 6 next-day plan · 7 follow-ups · 8 bank logins.
 */
export function StaffDayHome({ dashboard, onTask }: { dashboard?: DashboardOverview; onTask: (t: Task) => void }) {
  const { user } = useAuth();
  const day = useApi<MyDay>('/my-day', { pollMs: 120_000 });
  const d = day.data;
  if (!d) {
    return (
      <View style={{ gap: space.md, marginTop: space.md }}>
        <Skeleton height={150} />
        <Skeleton height={190} />
        <Skeleton height={110} />
      </View>
    );
  }
  const owner = !!user?.isOwner;
  const sections: { key: string; title: string; icon: IconName; action?: [string, () => void]; body: ReactNode }[] = [
    { key: 'attendance', title: 'Attendance', icon: 'clock', action: d.leader ? ['Team day »', () => router.push('/team-day')] : undefined, body: <AttendanceBody d={d} owner={owner} /> },
    { key: 'tasks', title: 'Tasks', icon: 'tasks', action: ['Assign +', () => router.push('/new-task')], body: <TasksBody d={d} dashboard={dashboard} onTask={onTask} /> },
  ];
  if (d.enquiries) {
    sections.push({ key: 'enquiry', title: 'File an enquiry', icon: 'personAdd', body: <EnquiryBody d={d} /> });
  }
  if (d.cases) {
    sections.push({ key: 'cases', title: 'My cases', icon: 'doc', action: ['Open »', () => router.push('/my-cases')], body: <CasesBody d={d} /> });
  }
  sections.push(
    { key: 'work', title: 'Daily work', icon: 'desk', action: ['Log work »', () => router.push('/day-log')], body: <WorkBody d={d} /> },
    {
      key: 'plan',
      title: 'Next-day plan',
      icon: 'calendar',
      action: d.leader ? ['Plan check »', () => router.push('/team-day')] : ['Plan »', () => router.push('/day-plan')],
      body: <PlanBody d={d} />,
    },
  );
  if (d.followUps) {
    sections.push({ key: 'followups', title: 'Follow-ups', icon: 'call', action: ['Open »', () => router.push('/follow-ups')], body: <FollowUpsBody d={d} /> });
  }
  if (d.bankLogins) {
    sections.push({ key: 'logins', title: 'Bank logins', icon: 'bank', action: ['Open »', () => router.push('/bank-logins')], body: <LoginsBody d={d} /> });
  }

  return (
    <View style={{ gap: space.lg, marginTop: space.md }}>
      {sections.map((s, i) => (
        <View key={s.key} style={{ gap: space.sm }}>
          <NumberedHeader n={i + 1} title={s.title} icon={s.icon} action={s.action} />
          {s.body}
        </View>
      ))}
    </View>
  );
}

function NumberedHeader({ n, title, icon, action }: { n: number; title: string; icon: IconName; action?: [string, () => void] }) {
  const t = useTheme();
  return (
    <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
      <Row style={{ gap: space.sm, alignItems: 'center' }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Txt style={{ color: t.primaryText, fontSize: 13, fontWeight: '800' }}>{n}</Txt>
        </View>
        <Icon name={icon} size={16} color={t.textMuted} />
        <Txt variant="h2" style={{ fontSize: 18 }}>
          {title}
        </Txt>
      </Row>
      {action ? (
        <Pressable hitSlop={10} onPress={action[1]} accessibilityRole="button">
          <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
            {action[0]}
          </Txt>
        </Pressable>
      ) : null}
    </Row>
  );
}

function Stat({ value, label, tone, onPress }: { value: number | string; label: string; tone?: 'danger' | 'warning' | 'success' | 'faint'; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flex: 1, minWidth: 70, backgroundColor: t.surfaceAlt, borderRadius: radius.md, padding: space.sm }}>
      <Txt variant="numeral" style={{ fontSize: 20 }} tone={tone ?? 'text'}>
        {value}
      </Txt>
      <Txt variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

// 1 ------------------------------------------------------------------------------------------------------------------
function AttendanceBody({ d, owner }: { d: MyDay; owner: boolean }) {
  const t = useTheme();
  const a = d.attendance.today;
  const week = [...d.attendance.week].reverse();
  const dot = (x: MyDay['attendance']['week'][number]) => {
    if (/leave/i.test(x.status)) return { bg: t.info, label: 'Leave' };
    if (x.checkIn) return x.lateMinutes > 0 ? { bg: t.warning, label: `In ${x.checkIn}, late` } : { bg: t.success, label: `In ${x.checkIn}` };
    if (!x.working) return { bg: t.surfaceAlt, label: 'Day off' };
    if (x.date === d.today) return { bg: 'transparent', label: 'Not yet' };
    return { bg: t.danger, label: 'Absent' };
  };
  return (
    <Card>
      {owner ? (
        <Txt variant="bodyStrong">Owners are not tracked. Team attendance is below.</Txt>
      ) : (
        <>
          <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">
                {!d.working && !a.checkIn
                  ? 'Day off today'
                  : a.checkIn
                    ? `Checked in ${a.checkIn}${a.checkOut ? ` · out ${a.checkOut}` : ''}`
                    : 'Not checked in yet'}
              </Txt>
              <Txt variant="caption" tone={a.lateMinutes > 0 ? 'warning' : 'muted'}>
                {a.lateMinutes > 0 ? `Late by ${a.lateMinutes} min · ` : ''}
                {a.dailyClose
                  ? 'Daily close sent'
                  : a.checkIn
                    ? 'Daily close not sent yet'
                    : d.working
                      ? 'Scan the reception QR on arrival'
                      : 'No duty today. Check in only if you are working.'}
              </Txt>
            </View>
            {!a.checkIn ? (
              <Button small icon="qr" title="Check in" onPress={() => router.push('/check-in')} />
            ) : !a.checkOut ? (
              <Button small kind="secondary" icon="clock" title="Close day" onPress={() => router.push('/day-close')} />
            ) : (
              <Badge label="Day done" tone="success" />
            )}
          </Row>
          <Row style={{ marginTop: space.md, justifyContent: 'space-between' }}>
            {week.map((x) => {
              const s = dot(x);
              return (
                <View key={x.date} style={{ alignItems: 'center', gap: 4, flex: 1 }} accessible accessibilityLabel={`${dayLabel(x.date)}: ${s.label}`}>
                  <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: s.bg, borderWidth: 1.5, borderColor: s.bg === 'transparent' ? t.textFaint : s.bg }} />
                  <Txt variant="caption" tone={x.date === d.today ? 'text' : 'faint'} style={{ fontSize: 11 }}>
                    {dayLabel(x.date).slice(0, 2)}
                  </Txt>
                </View>
              );
            })}
          </Row>
        </>
      )}
      {d.team ? (
        <Pressable onPress={() => router.push('/team-day')} style={{ marginTop: space.md }}>
          {!owner ? <Divider /> : null}
          <Row style={{ justifyContent: 'space-between', marginTop: owner ? 0 : space.sm }}>
            <Txt variant="caption" tone="muted">
              Team today: {d.team.checkedIn}/{d.team.staff} checked in{d.team.late ? ` · ${d.team.late} late` : ''}
            </Txt>
            <Icon name="chevron" size={13} color={t.textFaint} />
          </Row>
        </Pressable>
      ) : null}
    </Card>
  );
}

// 2 ------------------------------------------------------------------------------------------------------------------
function TasksBody({ d, dashboard, onTask }: { d: MyDay; dashboard?: DashboardOverview; onTask: (t: Task) => void }) {
  const { user } = useAuth();
  const me = String(user?.id ?? '');
  const open = (dashboard?.myTasks ?? []).filter((x) => x.status !== 'Done');
  const toMe = open.filter((x) => String(x.assigned_to) === me).slice(0, 4);
  const fromMe = open.filter((x) => String(x.assigned_to) !== me && String(x.created_by) === me).slice(0, 3);
  return (
    <>
      <Row style={{ gap: space.sm }}>
        <Stat value={d.tasks.open} label="To me" onPress={() => router.navigate('/tasks')} />
        <Stat value={d.tasks.overdue} label="Overdue" tone={d.tasks.overdue ? 'danger' : 'faint'} />
        <Stat value={d.tasks.dueToday} label="Due today" tone={d.tasks.dueToday ? 'warning' : 'faint'} />
        <Stat value={d.tasks.assignedByMe} label="From me" />
      </Row>
      <Card padded={false}>
        {toMe.length ? (
          toMe.map((task, i) => (
            <View key={task.id}>
              {i ? <Divider inset={52} /> : null}
              <TaskRow task={task} onChange={onTask} />
            </View>
          ))
        ) : (
          <EmptyState icon="checkCircle" title="No open tasks" body="Tasks given to you appear here." />
        )}
      </Card>
      {fromMe.length ? (
        <>
          <Txt variant="caption" tone="muted" style={{ fontWeight: '700' }}>
            Given by me, still open
          </Txt>
          <Card padded={false}>
            {fromMe.map((task, i) => (
              <View key={task.id}>
                {i ? <Divider inset={52} /> : null}
                <TaskRow task={task} assignee={task.toName} onChange={onTask} />
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <Row style={{ gap: space.sm }}>
        <Button small icon="plus" title="Assign a task" onPress={() => router.push('/new-task')} style={{ flex: 1 }} />
        <Button small kind="secondary" title="All my tasks" onPress={() => router.navigate('/tasks')} style={{ flex: 1 }} />
      </Row>
      <Txt variant="caption" tone="faint">
        Tasks go to yourself, colleagues at your level or juniors. Never to the Owners or to seniors.
      </Txt>
    </>
  );
}

// 3 ------------------------------------------------------------------------------------------------------------------
function EnquiryBody({ d }: { d: MyDay }) {
  const t = useTheme();
  return (
    <Card onPress={() => router.push('/new-lead')}>
      <Row style={{ gap: space.md }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" size={20} color={t.primaryText} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">File a new enquiry</Txt>
          <Txt variant="caption" tone="muted">
            Client details, contact, source, income, liabilities, property and follow-up
          </Txt>
        </View>
        <Icon name="chevron" size={14} color={t.textFaint} />
      </Row>
      <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
        {d.enquiries!.filedToday} filed today · {d.enquiries!.open} open enquir{d.enquiries!.open === 1 ? 'y' : 'ies'} of yours
      </Txt>
    </Card>
  );
}

// 4 ------------------------------------------------------------------------------------------------------------------
function CasesBody({ d }: { d: MyDay }) {
  const c = d.cases!;
  const stages = Object.entries(c.byStage)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  return (
    <Card onPress={() => router.push('/my-cases')}>
      <Row style={{ gap: space.sm }}>
        <Stat value={c.visible} label="Cases" />
        <Stat value={d.enquiries?.open ?? 0} label="Enquiries" onPress={() => router.push({ pathname: '/my-cases', params: { view: 'enquiries' } })} />
        <Stat value={d.bankLogins?.withoutBank ?? 0} label="Not at bank" tone={(d.bankLogins?.withoutBank ?? 0) > 0 ? 'warning' : 'faint'} />
      </Row>
      {stages.length ? (
        <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.sm }}>
          {stages.map(([code, n]) => (
            <Badge key={code} label={`${stageOf(code)?.shortLabel ?? code} · ${n}`} tone="info" />
          ))}
        </Row>
      ) : null}
      <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
        Only your own clients’ case logins and enquiries are listed.
      </Txt>
    </Card>
  );
}

// 5 ------------------------------------------------------------------------------------------------------------------
function WorkBody({ d }: { d: MyDay }) {
  const t = useTheme();
  return (
    <Card onPress={() => router.push('/day-log')}>
      <Row style={{ flexWrap: 'wrap', gap: 0, rowGap: space.sm }}>
        {HOME_KINDS.map((k) => (
          <View key={k} style={{ width: '33.3%', gap: 2 }}>
            <Row style={{ gap: 6 }}>
              <Icon name={WORK_KIND_META[k].icon} size={14} color={d.work.byKind[k] ? t.primary : t.textFaint} />
              <Txt variant="numeral" style={{ fontSize: 18 }} tone={d.work.byKind[k] ? 'text' : 'faint'}>
                {d.work.byKind[k] ?? 0}
              </Txt>
            </Row>
            <Txt variant="caption" tone="muted">
              {WORK_KIND_META[k].label}
            </Txt>
          </View>
        ))}
      </Row>
      <Txt variant="caption" tone="faint" style={{ marginTop: space.sm }}>
        {d.work.total} entr{d.work.total === 1 ? 'y' : 'ies'} today · {d.work.enquiries} enquiries filed · {d.work.caseLogins} case logins · {d.work.tasksDone} tasks done
      </Txt>
      {d.plan.today.total ? (
        <Txt variant="caption" tone={d.plan.today.open ? 'warning' : 'success'} style={{ marginTop: 4, fontWeight: '700' }}>
          Today’s plan: {d.plan.today.done} of {d.plan.today.total} done
        </Txt>
      ) : null}
    </Card>
  );
}

// 6 ------------------------------------------------------------------------------------------------------------------
function PlanBody({ d }: { d: MyDay }) {
  const p = d.plan;
  return (
    <Card onPress={() => router.push('/day-plan')}>
      <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">
            {dayLabel(p.next.date)}: {p.next.count ? `${p.next.count} item${p.next.count === 1 ? '' : 's'} planned` : 'nothing planned yet'}
          </Txt>
          <Txt variant="caption" tone="muted">
            Plan calls, visits and work in the same sections as daily work. On the day, logged work ticks them off.
          </Txt>
        </View>
        {!p.next.count ? <Badge label="Plan now" tone="warning" /> : <Badge label="Planned" tone="success" />}
      </Row>
      {p.missedWithoutReason ? (
        <Txt variant="caption" tone="danger" style={{ marginTop: space.sm, fontWeight: '700' }}>
          {p.missedWithoutReason} earlier planned item{p.missedWithoutReason === 1 ? ' was' : 's were'} not done. Give the reason.
        </Txt>
      ) : null}
      {d.team ? (
        <Txt variant="caption" tone={d.team.planPending ? 'warning' : 'faint'} style={{ marginTop: space.sm }}>
          Team plan today: {d.team.planDone} of {d.team.planned} done
          {d.team.planPending ? ` · ${d.team.planPending} still open` : ''}
        </Txt>
      ) : null}
    </Card>
  );
}

// 7 ------------------------------------------------------------------------------------------------------------------
function FollowUpsBody({ d }: { d: MyDay }) {
  const f = d.followUps!;
  return (
    <Row style={{ gap: space.sm }}>
      <Stat value={f.overdue} label="Overdue" tone={f.overdue ? 'danger' : 'faint'} onPress={() => router.push('/follow-ups')} />
      <Stat value={f.dueToday} label="Today" tone={f.dueToday ? 'warning' : 'faint'} onPress={() => router.push('/follow-ups')} />
      <Stat value={f.upcoming} label="Upcoming" onPress={() => router.push('/follow-ups')} />
      <Stat value={f.unscheduled} label="No date" tone={f.unscheduled ? 'warning' : 'faint'} onPress={() => router.push('/follow-ups')} />
    </Row>
  );
}

// 8 ------------------------------------------------------------------------------------------------------------------
function LoginsBody({ d }: { d: MyDay }) {
  const b = d.bankLogins!;
  const statuses = BANK_STATUSES.filter((s) => b.byStatus[s]);
  return (
    <Card onPress={() => router.push('/bank-logins')}>
      <Txt variant="bodyStrong">
        {b.active} live bank submission{b.active === 1 ? '' : 's'} · {b.total} in all
      </Txt>
      {statuses.length ? (
        <Row style={{ gap: space.sm, flexWrap: 'wrap', marginTop: space.sm }}>
          {statuses.map((s) => (
            <Badge key={s} label={`${s} · ${b.byStatus[s]}`} tone={bankStatusTone(s)} />
          ))}
        </Row>
      ) : (
        <Txt variant="caption" tone="faint">
          No case has been sent to a bank yet.
        </Txt>
      )}
    </Card>
  );
}
