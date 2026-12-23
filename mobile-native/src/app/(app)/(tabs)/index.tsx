import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppUpdateBanner } from '@/components/app-update-banner';
import { HomeSearch, Line, Lines, NextUpCard, ShortcutTiles, StatRow, type NextUp, type Stat } from '@/components/home-parts';
import { SirenTopBar } from '@/components/siren-ui';
import { Section, StaffDayHome } from '@/components/staff-day-home';
import { Avatar, Card, Divider, ErrorBanner, ListRow, Skeleton, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed, dayLabel, dueLabel, firstName, greeting } from '@/lib/format';
import { syncAlarmNotifications } from '@/lib/office';
import { ADMIN_ROLES, WARNING_ROLES, type OfficeNote } from '@/lib/shared/office';
import { HOME_SHORTCUTS, useShortcuts } from '@/lib/shortcuts';
import type { MyDay } from '@/lib/staff-day';
import { Brand, space, useTheme } from '@/lib/theme';
import type { DashboardOverview, Task } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';

/**
 * Home, top to bottom: greeting and search, the one thing to do next, three numbers of today, eight shortcuts,
 * then one line for each area. Everything else is under All pages.
 */
export default function Home() {
  const t = useTheme();
  const { user } = useAuth();
  const { data, error, refreshing, refresh, reload, updateTaskLocal, unreadNotifications } = useDashboardOverview(120_000);
  const { items, day, reloadDay, waiting } = useShortcuts();
  const owner = !!user?.isOwner;
  const unread = unreadNotifications || (data?.criticalAlerts.filter((n) => !n.is_read).length ?? 0);
  const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'long', day: 'numeric', month: 'long' });
  const updateTask = (next: Task) => updateTaskLocal(next);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentInsetAdjustmentBehavior="never"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            refresh();
            reloadDay();
          }}
          tintColor={t.brand}
        />
      }>
      <LinearGradient colors={[Brand.mistStart, Brand.mistMid]} style={styles.header}>
        <SirenTopBar
          avatarName={user?.name}
          avatarInitials={user?.initials}
          avatarUrl={user?.avatarUrl}
          online={!!day?.attendance.today.checkIn && !day.attendance.today.checkOut}
          onPressAvatar={() => router.push('/profile')}
          eyebrow={today}
          locationLabel={`${greeting()}, ${firstName(user?.name) || 'there'}`}
          locationIcon={null}
          unreadCount={unread}
          onPressBell={() => router.push('/notifications')}
        />
        <HomeSearch />
      </LinearGradient>

      <View style={{ paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: 130 }}>
        <AppUpdateBanner />
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}

        {data && day ? (
          <View style={{ gap: space.md }}>
            <NextUpCard next={nextUp(owner, data, day, waiting)} />
            <StatRow stats={owner ? ownerStats(data) : staffStats(day)} />
          </View>
        ) : error ? null : (
          <View style={{ gap: space.md }}>
            <Skeleton height={76} />
            <Skeleton height={76} />
          </View>
        )}

        <Section title="Shortcuts" action="All pages" onAction={() => router.push('/desks')}>
          <ShortcutTiles items={items.slice(0, HOME_SHORTCUTS)} />
        </Section>

        {owner && data ? <CompanyToday data={data} /> : null}

        <Section title="My day">
          <StaffDayHome day={day} dashboard={data ?? undefined} onTask={updateTask} />
        </Section>

        <OfficeDesk />
      </View>
    </ScrollView>
  );
}

/** What to do next. The first thing that is true wins: what waits for this person, then what is late, then the plan. */
function nextUp(owner: boolean, data: DashboardOverview, day: MyDay, waiting: number): NextUp {
  const approvals = data.kpis.pendingApprovalsCount;
  if (owner && approvals)
    return { kind: 'Waiting for you', title: `${approvals} approval${approvals === 1 ? '' : 's'} to decide`, icon: 'approvals', go: () => router.navigate('/approvals') };
  const a = day.attendance.today;
  if (!owner && day.working && !a.checkIn) return { kind: 'Start your day', title: 'Check in at the office', icon: 'qr', go: () => router.push('/check-in') };
  if (waiting)
    return { kind: 'Answer within one hour', title: waiting === 1 ? '1 enquiry is waiting' : `${waiting} enquiries are waiting`, icon: 'inbox', go: () => router.push('/enquiries') };
  const due = (day.followUps?.overdue ?? 0) + (day.followUps?.dueToday ?? 0);
  if (due) return { kind: 'Call your clients', title: due === 1 ? '1 follow-up is due' : `${due} follow-ups are due`, icon: 'call', go: () => router.push('/follow-ups') };
  const task = data.myTasks
    .filter((x) => x.status !== 'Done' && x.due_date && x.due_date <= data.todayDubai && String(x.assigned_to) === String(data.user.id))
    .sort((x, y) => x.due_date.localeCompare(y.due_date))[0];
  if (task) return { kind: `Task · ${dueLabel(task.due_date).text}`, title: task.title, icon: 'tasks', go: () => router.push({ pathname: '/task/[id]', params: { id: task.id } }) };
  if (owner) return { kind: 'All clear', title: 'See what the team did today', icon: 'team', go: () => router.push('/my-team') };
  if (!day.plan.next.count) return { kind: 'Before you go home', title: `Plan your work for ${dayLabel(day.plan.next.date)}`, icon: 'calendar', go: () => router.push('/day-plan') };
  return { kind: 'All clear', title: 'Write down the work you did', icon: 'note', go: () => router.push('/day-log') };
}

const ownerStats = ({ kpis: k }: DashboardOverview): Stat[] => [
  { label: 'New leads', value: k.todayEnquiriesCount, go: () => router.navigate({ pathname: '/pipeline', params: { view: 'leads' } }) },
  { label: 'Open cases', value: k.activeCasesCount, go: () => router.navigate('/pipeline') },
  { label: 'In the office', value: `${k.checkedInCount}/${k.totalStaffCount}`, go: () => router.navigate('/team') },
];

const staffStats = (d: MyDay): Stat[] => [
  { label: 'Open tasks', value: d.tasks.open, go: () => router.navigate('/tasks') },
  d.leader && d.team
    ? { label: 'In the office', value: `${d.team.checkedIn}/${d.team.staff}`, go: () => router.push('/team-day') }
    : { label: 'Calls today', value: d.work.byKind.CALL ?? 0, go: () => router.push('/day-log') },
  d.followUps
    ? { label: 'Follow-ups', value: d.followUps.overdue + d.followUps.dueToday, go: () => router.push('/follow-ups') }
    : { label: 'Work done', value: d.work.total, go: () => router.push('/day-log') },
];

function CompanyToday({ data }: { data: DashboardOverview }) {
  const k = data.kpis;
  const urgent = data.teamTasks.filter((x) => x.status !== 'Done' && (x.priority === 'Critical' || x.due_date < data.todayDubai));
  return (
    <Section title="The company today">
      <Lines>
        {urgent.length ? (
          <Line icon="warning" title="Urgent and late tasks" summary={urgent[0].title} mark={String(urgent.length)} onPress={() => router.push('/all-tasks')} />
        ) : null}
        <Line icon="money" title="Bank commission expected" summary={aed(k.expectedDsaAed)} onPress={() => router.push('/office/commissions')} />
        {k.activeFieldVisitsCount ? (
          <Line icon="pin" title="Out on visits" summary={`${k.activeFieldVisitsCount} now, at a bank, valuation or trustee office`} onPress={() => router.push('/field-duty')} />
        ) : null}
        {data.teamTaskSummary.length ? (
          <Line icon="team" title="Team" summary="Who is in and what is open">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}>
              {data.teamTaskSummary.map((m) => (
                <Card key={m.userId} style={styles.person} onPress={() => router.push({ pathname: '/staff/[id]', params: { id: m.userId } })}>
                  <Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={44} online={m.checkedInToday} />
                  <Txt variant="field" numberOfLines={1} style={{ marginTop: space.sm }}>
                    {firstName(m.name)}
                  </Txt>
                  <Txt variant="caption" tone={m.criticalCount ? 'danger' : 'muted'} numberOfLines={1}>
                    {m.criticalCount ? `${m.criticalCount} urgent` : `${m.openCount} open`}
                  </Txt>
                </Card>
              ))}
            </ScrollView>
          </Line>
        ) : null}
      </Lines>
    </Section>
  );
}

/** Home board, notes, invoices, commissions and warnings: the same records as the web OS. Keeps phone alarms in sync. */
function OfficeDesk() {
  const { user, hasPerm } = useAuth();
  const { data } = useApi<{ rows: OfficeNote[] }>('/office/notes', { pollMs: 120_000, areas: ['office'] });
  useEffect(() => {
    if (data && user) void syncAlarmNotifications(data.rows, user.id).catch(() => {});
  }, [data, user]);
  const open = (data?.rows ?? []).filter((n) => !n.done);
  const alerts = open.filter((n) => n.kind === 'alert' && n.createdBy !== user?.id && !(n.dismissedBy ?? []).includes(user?.id ?? '')).length;
  const admin = !!user && ADMIN_ROLES.has(user.role);
  const register = !!user && WARNING_ROLES.has(user.role);
  const rows: ReactNode[] = [
    <ListRow key="board" title="Home board" subtitle="Tasks and closings by department" onPress={() => router.push('/office/board')} />,
    <ListRow
      key="notes"
      title="Notes and alarms"
      subtitle={alerts ? `${open.length} open, ${alerts} new for you` : `${open.length} open`}
      emphasis={alerts > 0}
      onPress={() => router.push('/office/notes')}
    />,
    hasPerm('finance.vat_invoice_issue') ? <ListRow key="invoices" title="Invoices" subtitle="Tax invoices, shared as PDF" onPress={() => router.push('/office/invoices')} /> : null,
    hasPerm('finance.commissions_50_50') ? (
      <ListRow key="commissions" title={admin ? 'Agent commissions' : 'My commissions'} subtitle="Per deal, VAT, payments and balance" onPress={() => router.push('/office/commissions')} />
    ) : null,
    <ListRow
      key="warnings"
      title={register ? 'Warnings and notices' : 'My warnings'}
      subtitle={register ? 'Issue warnings and see the replies' : 'Read and accept'}
      onPress={() => router.push('/office/warnings')}
    />,
  ].filter(Boolean);
  return (
    <View style={{ marginTop: space.md }}>
      <Lines>
        <Line icon="desk" title="Office" summary="Board, notes, alarms and warnings" mark={alerts ? `${alerts} new` : undefined}>
          {rows.map((r, i) => (
            <View key={i}>
              {i ? <Divider inset={space.lg} /> : null}
              {r}
            </View>
          ))}
        </Line>
      </Lines>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: space.lg, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  person: { width: 96, alignItems: 'center', paddingVertical: space.md, paddingHorizontal: space.sm },
});
