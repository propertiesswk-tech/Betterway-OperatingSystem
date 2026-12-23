import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppUpdateBanner } from '@/components/app-update-banner';
import { Icon, type IconName } from '@/components/icon';
import { SirenTopBar } from '@/components/siren-ui';
import { MY_DAY_AREAS, Section, StaffDayHome } from '@/components/staff-day-home';
import {
  Avatar,
  Card,
  Divider,
  ErrorBanner,
  IconBubble,
  KpiTile,
  ListRow,
  Skeleton,
  Txt,
  tap,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed, eventTime, firstName, greeting, timeAgo } from '@/lib/format';
import { openInside } from '@/lib/inside';
import { useLiveConnected } from '@/lib/live';
import { mapWebHrefToNativeRoute } from '@/lib/notifications-engine';
import { syncAlarmNotifications } from '@/lib/office';
import { ADMIN_ROLES, WARNING_ROLES, type OfficeNote } from '@/lib/shared/office';
import type { MyDay } from '@/lib/staff-day';
import { Brand, radius, space, useTheme } from '@/lib/theme';
import type { ChannelSummary, DashboardOverview, Task } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';

const INSIDE_ICON = require('@/../assets/brand/inside-icon.png');

type Shortcut = { key: string; label: string; icon?: IconName; image?: number; badge?: number; dot?: boolean; onPress: () => void; allowed?: boolean };

/**
 * Home, top to bottom: desk shortcuts, the working day (tasks, enquiry, cases, daily work, next-day plan,
 * follow-ups, bank logins), unread notifications, the owner block, coming up and the office desk.
 */
export default function Home() {
  const t = useTheme();
  const { user } = useAuth();
  const { data, error, loading, refreshing, refresh, reload, updateTaskLocal, unreadNotifications } =
    useDashboardOverview(120_000);
  const owner = !!user?.isOwner;
  const updateTask = (next: Task) => updateTaskLocal(next);
  const unread = unreadNotifications || (data?.criticalAlerts.filter((n) => !n.is_read).length ?? 0);
  const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'long', day: 'numeric', month: 'long' });
  const checkedIn = !!data?.teamTaskSummary.find((m) => m.userId === user?.id)?.checkedInToday;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentInsetAdjustmentBehavior="never"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} />}>
      <SirenTopBar
        avatarName={user?.name}
        avatarInitials={user?.initials}
        avatarUrl={user?.avatarUrl}
        online={checkedIn}
        onPressAvatar={() => router.push('/profile')}
        eyebrow={today}
        locationLabel={`${greeting()}, ${firstName(user?.name) || 'there'}`}
        locationIcon={null}
        unreadCount={unread}
        onPressBell={() => router.push('/notifications')}
      />

      <View style={{ paddingHorizontal: space.xl, paddingBottom: 130 }}>
        <AppUpdateBanner />
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}

        <DeskShortcuts pendingApprovals={data?.kpis.pendingApprovalsCount ?? 0} />

        <StaffDayHome dashboard={data ?? undefined} onTask={updateTask} />

        {loading && !data ? (
          <View style={{ gap: space.md, marginTop: space.xl }}>
            <Skeleton height={124} />
            <Skeleton height={160} />
          </View>
        ) : data ? (
          <>
            <Alerts data={data} />
            {owner ? <OwnerSections data={data} /> : <Deadlines data={data} />}
            <OfficeDesk />
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

/** The first thing on Home: one tap to the tools used every day, Betterway Inside included. */
function DeskShortcuts({ pendingApprovals }: { pendingApprovals: number }) {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const owner = !!user?.isOwner;
  const live = useLiveConnected();
  const day = useApi<MyDay>(owner ? null : '/my-day', { pollMs: 120_000, areas: MY_DAY_AREAS });
  const canInside = owner || hasPerm('tools.meetings_pbx_inside');
  const chat = useApi<{ channels: Record<string, ChannelSummary>; totalUnread?: number }>(canInside ? '/chat?summary=1' : null, {
    pollMs: live ? 120_000 : 60_000,
  });
  // Without the enquiries permission the list holds only the ones given to this person.
  const answers = owner || hasPerm(['crm.enquiries_desk', 'crm.leads_create_edit']);
  const desk = useApi<{ counts: { waiting: number } }>(answers ? '/enquiry-desk?show=waiting' : null, { pollMs: 60_000, areas: ['enquiries'] });
  const enquiries: Shortcut = {
    key: 'enquiries',
    icon: 'inbox',
    label: 'Enquiries',
    badge: desk.data?.counts.waiting ?? 0,
    onPress: () => router.push('/enquiries'),
    allowed: answers,
  };
  const calls: Shortcut = { key: 'calls', icon: 'call', label: 'Calls', onPress: () => router.push('/call-sheet'), allowed: owner || hasPerm('crm.cold_calling_desk') };
  const leads: Shortcut = { key: 'leads', icon: 'personAdd', label: 'Leads', onPress: () => router.push({ pathname: '/my-cases', params: { view: 'enquiries' } }), allowed: owner || hasPerm(['crm.leads_create_edit', 'crm.leads_view_all']) };
  const assign: Shortcut = { key: 'assign', icon: 'send', label: 'Assign work', onPress: () => router.push('/assign-work'), allowed: owner || hasPerm(['crm.calling_lists_manage', 'crm.leads_view_all']) };
  const cards: Shortcut = { key: 'cards', icon: 'card', label: 'My card', onPress: () => router.push('/digital-card') };
  const expenses: Shortcut = { key: 'expenses', icon: 'money', label: 'Expenses', onPress: () => router.push('/expenses') };
  const guide: Shortcut = { key: 'guide', icon: 'book', label: 'Button guide', onPress: () => router.push('/guide') };
  const month: Shortcut = { key: 'month', icon: 'calendar', label: 'Attendance', onPress: () => router.push('/attendance-sheet') };
  const a = day.data?.attendance.today;
  const attendance: Shortcut = !a?.checkIn
    ? { key: 'att', icon: 'qr', label: 'Check in', dot: !!day.data?.working, onPress: () => router.push('/check-in') }
    : !a.checkOut
      ? { key: 'att', icon: 'clock', label: 'Close day', onPress: () => router.push('/day-close') }
      : { key: 'att', icon: 'checkCircle', label: 'Day closed', onPress: () => router.push('/day-close') };
  const inside: Shortcut = {
    key: 'inside',
    image: INSIDE_ICON,
    label: 'Inside',
    badge: chat.data?.totalUnread ?? 0,
    onPress: () => void openInside(),
    allowed: canInside,
  };
  const all: Shortcut[] = owner
    ? [
        { key: 'approvals', icon: 'approvals', label: 'Approvals', badge: pendingApprovals, onPress: () => router.navigate('/approvals') },
        inside,
        calls,
        leads,
        enquiries,
        assign,
        { key: 'my-team', icon: 'team', label: 'My team', onPress: () => router.push('/my-team') },
        { key: 'follow-up', icon: 'reply', label: 'Follow up', onPress: () => router.push('/staff-follow-up') },
        { key: 'report', icon: 'trend', label: 'Staff report', onPress: () => router.push('/staff-report') },
        { key: 'reports', icon: 'flag', label: 'Reports', onPress: () => router.push('/staff-reports') },
        expenses,
        month,
        cards,
        { key: 'desk', icon: 'pipeline', label: 'Advisor desk', onPress: () => router.push('/advisor-desk') },
        { key: 'elig', icon: 'approvals', label: 'Eligibility', onPress: () => router.push('/calculator') },
        { key: 'proposal', icon: 'doc', label: 'Proposal', onPress: () => router.push({ pathname: '/calculator', params: { tab: 'proposal' } }) },
        { key: 'calc', icon: 'calculator', label: 'Calculator', onPress: () => router.push('/mortgage-calculator') },
        { key: 'academy', icon: 'book', label: 'Academy', onPress: () => router.push('/academy') },
        { key: 'leave', icon: 'clock', label: 'Leave', onPress: () => router.push('/hr/leave') },
        { key: 'hrdocs', icon: 'doc', label: 'HR papers', onPress: () => router.push('/hr/documents') },
        guide,
        { key: 'utilities', icon: 'bolt', label: 'Tools', onPress: () => router.push('/utilities') },
        { key: 'search', icon: 'search', label: 'Search', onPress: () => router.push('/search') },
      ]
    : [
        attendance,
        inside,
        calls,
        leads,
        enquiries,
        assign,
        { key: 'my-team', icon: 'team', label: 'My team', onPress: () => router.push('/my-team') },
        { key: 'follow-up', icon: 'reply', label: 'Follow up', onPress: () => router.push('/staff-follow-up'), allowed: ['HR_MANAGER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'].includes(String(user?.role)) },
        expenses,
        month,
        cards,
        {
          key: 'desk',
          icon: 'pipeline',
          label: 'Advisor desk',
          onPress: () => router.push('/advisor-desk'),
          allowed: hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']),
        },
        { key: 'elig', icon: 'approvals', label: 'Eligibility', onPress: () => router.push('/calculator'), allowed: hasPerm('mortgage.calculators_access') },
        {
          key: 'proposal',
          icon: 'doc',
          label: 'Proposal',
          onPress: () => router.push({ pathname: '/calculator', params: { tab: 'proposal' } }),
          allowed: hasPerm('mortgage.proposal_generate'),
        },
        {
          key: 'calc',
          icon: 'calculator',
          label: 'Calculator',
          onPress: () => router.push('/mortgage-calculator'),
          allowed: hasPerm('mortgage.calculators_access'),
        },
        { key: 'academy', icon: 'book', label: 'Academy', onPress: () => router.push('/academy'), allowed: hasPerm('tools.academy_access') },
        { key: 'leave', icon: 'clock', label: 'Leave', onPress: () => router.push('/hr/leave') },
        { key: 'hrdocs', icon: 'doc', label: 'HR papers', onPress: () => router.push('/hr/documents') },
        guide,
        {
          key: 'field',
          icon: 'pin',
          label: 'Visits',
          onPress: () => router.push('/field-duty'),
          allowed: hasPerm(['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk']),
        },
        {
          key: 'utilities',
          icon: 'bolt',
          label: 'Tools',
          onPress: () => router.push('/utilities'),
          allowed: hasPerm(['tools.document_word_pdf_studio', 'mortgage.calculators_access']),
        },
        { key: 'search', icon: 'search', label: 'Search', onPress: () => router.push('/search') },
      ];
  const items = all.filter((s) => s.allowed !== false);

  return (
    <Section title="Shortcuts">
      <Card style={{ paddingHorizontal: space.sm, paddingVertical: space.md }}>
        <View style={styles.tiles}>
          {items.map((it) => (
            <Pressable
              key={it.key}
              onPress={() => {
                tap();
                it.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={it.badge ? `${it.label}, ${it.badge} new` : it.label}
              style={({ pressed }) => [styles.tileWrap, pressed && { opacity: 0.7 }]}>
              <View style={[styles.tile, { backgroundColor: it.image ? 'transparent' : t.surfaceAlt }]}>
                {it.image ? (
                  <Image source={it.image} style={styles.tileImage} contentFit="contain" accessibilityIgnoresInvertColors />
                ) : it.icon ? (
                  <Icon name={it.icon} size={22} color={Brand.teal} />
                ) : null}
                {it.badge ? (
                  <View style={[styles.tileBadge, { backgroundColor: t.danger, borderColor: t.surface }]}>
                    <Txt style={styles.tileBadgeText}>{it.badge > 99 ? '99+' : it.badge}</Txt>
                  </View>
                ) : it.dot ? (
                  <View style={[styles.tileDot, { backgroundColor: t.warning, borderColor: t.surface }]} />
                ) : null}
              </View>
              <Txt variant="caption" tone="text" style={styles.tileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                {it.label}
              </Txt>
            </Pressable>
          ))}
        </View>
      </Card>
    </Section>
  );
}

function OwnerSections({ data }: { data: DashboardOverview }) {
  const t = useTheme();
  const k = data.kpis;
  const critical = data.teamTasks.filter(
    (x) => x.status !== 'Done' && (x.priority === 'Critical' || x.due_date < data.todayDubai),
  );
  const nameOf = (id: string) => data.teamTaskSummary.find((m) => m.userId === id)?.name.split(' ')[0];
  const needs = k.pendingApprovalsCount > 0 || critical.length > 0 || k.activeFieldVisitsCount > 0;

  return (
    <View>
      {needs ? (
        <Section title="Needs you now">
          <Card padded={false}>
            {k.pendingApprovalsCount > 0 ? (
              <ListRow
                left={<IconBubble name="approvals" color={Brand.gold} />}
                title={`${k.pendingApprovalsCount} approval${k.pendingApprovalsCount > 1 ? 's' : ''} waiting`}
                subtitle={data.pendingApprovals.slice(0, 2).map((a) => a.title).join(' · ')}
                onPress={() => router.navigate('/approvals')}
              />
            ) : null}
            {critical.length > 0 ? (
              <>
                {k.pendingApprovalsCount > 0 ? <Divider inset={64} /> : null}
                <ListRow
                  left={<IconBubble name="warning" color={t.danger} />}
                  title={`${critical.length} critical or overdue task${critical.length > 1 ? 's' : ''}`}
                  subtitle={critical
                    .slice(0, 2)
                    .map((x) => `${x.title}${nameOf(x.assigned_to) ? ` (${nameOf(x.assigned_to)})` : ''}`)
                    .join(' · ')}
                  onPress={() => router.push('/all-tasks')}
                />
              </>
            ) : null}
            {k.activeFieldVisitsCount > 0 ? (
              <>
                {k.pendingApprovalsCount > 0 || critical.length > 0 ? <Divider inset={64} /> : null}
                <ListRow
                  left={<IconBubble name="pin" color={t.info} />}
                  title={`${k.activeFieldVisitsCount} in the field now`}
                  subtitle="Bank, valuation and trustee visits"
                  chevron={false}
                />
              </>
            ) : null}
          </Card>
        </Section>
      ) : null}

      <Section title="Business today">
        <View style={styles.grid}>
          <KpiTile
            icon="bolt"
            label="New leads today"
            value={String(k.todayEnquiriesCount)}
            onPress={() => router.navigate({ pathname: '/pipeline', params: { view: 'leads' } })}
          />
          <KpiTile icon="money" label="Expected DSA" value={aed(k.expectedDsaAed)} tone={t.accent} />
          <KpiTile icon="pipeline" label="Active cases" value={String(k.activeCasesCount)} onPress={() => router.navigate('/pipeline')} />
          <KpiTile
            icon="team"
            label="Team in office"
            value={`${k.checkedInCount}/${k.totalStaffCount}`}
            tone={t.info}
            onPress={() => router.navigate('/team')}
          />
        </View>
      </Section>

      {data.teamTaskSummary.length ? (
        <Section title="Team" action="All" onAction={() => router.navigate('/team')}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.md, paddingHorizontal: space.xl }}
            style={{ marginHorizontal: -space.xl }}>
            {data.teamTaskSummary.map((m) => (
              <Card
                key={m.userId}
                style={{ width: 120, alignItems: 'center', paddingVertical: space.md }}
                onPress={() => router.push({ pathname: '/staff/[id]', params: { id: m.userId } })}>
                <Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={46} online={m.checkedInToday} />
                <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: space.sm }}>
                  {m.name.split(' ')[0]}
                </Txt>
                <Txt variant="caption" tone={m.criticalCount ? 'danger' : 'muted'} numberOfLines={1}>
                  {m.openCount} open{m.criticalCount ? ` · ${m.criticalCount} urgent` : ''}
                </Txt>
              </Card>
            ))}
          </ScrollView>
        </Section>
      ) : null}

      <Deadlines data={data} />
    </View>
  );
}

function Deadlines({ data }: { data: DashboardOverview }) {
  if (!data.upcomingDeadlines.length) return null;
  return (
    <Section title="Coming up">
      <Card padded={false}>
        {data.upcomingDeadlines.slice(0, 4).map((e, i) => (
          <View key={e.id}>
            {i ? <Divider inset={64} /> : null}
            <ListRow left={<IconBubble name="calendar" color={Brand.gold} />} title={e.title} subtitle={eventTime(e.starts_at)} chevron={false} />
          </View>
        ))}
      </Card>
    </Section>
  );
}

/** Unread alerts only, as plain rows; the colour of the icon says how urgent each one is. */
function Alerts({ data }: { data: DashboardOverview }) {
  const t = useTheme();
  const { user } = useAuth();
  const unreadAll = data.criticalAlerts.filter((n) => !n.is_read);
  const items = unreadAll.slice(0, 3);
  if (!items.length) return null;
  const colorFor = (s: 'info' | 'warning' | 'critical') => (s === 'critical' ? t.danger : s === 'warning' ? t.warning : t.brand);

  return (
    <Section title={`Notifications · ${unreadAll.length > 99 ? '99+' : unreadAll.length} new`} action="View all" onAction={() => router.push('/notifications')}>
      <Card padded={false}>
        {items.map((n, i) => (
          <View key={n.id}>
            {i ? <Divider inset={64} /> : null}
            <ListRow
              left={<IconBubble name={n.severity === 'info' ? 'bell' : 'warning'} color={colorFor(n.severity)} />}
              title={n.title}
              subtitle={[n.body, timeAgo(n.created_at)].filter(Boolean).join(' · ')}
              emphasis={n.severity === 'critical'}
              onPress={() => {
                const target = mapWebHrefToNativeRoute(n.href, user?.id);
                router.push((target || '/notifications') as never);
              }}
            />
          </View>
        ))}
      </Card>
    </Section>
  );
}

/** Home board, notes & alarms, invoices, commissions and warnings (same records as the web OS). Keeps phone alarms in sync. */
function OfficeDesk() {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const { data } = useApi<{ rows: OfficeNote[] }>('/office/notes', { pollMs: 120_000, areas: ['office'] });
  useEffect(() => {
    if (data && user) void syncAlarmNotifications(data.rows, user.id).catch(() => {});
  }, [data, user]);
  const open = (data?.rows ?? []).filter((n) => !n.done);
  const alerts = open.filter(
    (n) => n.kind === 'alert' && n.createdBy !== user?.id && !(n.dismissedBy ?? []).includes(user?.id ?? ''),
  ).length;
  const alarms = open.filter((n) => n.kind === 'alarm').length;
  const admin = !!user && ADMIN_ROLES.has(user.role);
  const canInvoices = hasPerm('finance.vat_invoice_issue');
  const canCommissions = hasPerm('finance.commissions_50_50');
  const register = !!user && WARNING_ROLES.has(user.role);
  const notesLine = [`${open.length} open`, alerts ? `${alerts} new alert${alerts > 1 ? 's' : ''}` : '', alarms ? `${alarms} alarm${alarms > 1 ? 's' : ''}` : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <Section title="Office">
      <Card padded={false}>
        <ListRow
          title="All pages"
          subtitle="Everything you can open in the OS"
          left={<IconBubble name="desk" color={t.primary} />}
          onPress={() => router.push('/desks')}
        />
        <Divider inset={64} />
        <ListRow
          title="Home board"
          subtitle="Today’s tasks and closings by department"
          left={<IconBubble name="team" color={t.brand} />}
          onPress={() => router.push('/office/board')}
        />
        <Divider inset={64} />
        <ListRow
          title="Notes & alarms"
          subtitle={notesLine}
          left={<IconBubble name="bell" color={alerts ? t.danger : t.accent} />}
          right={
            alerts > 0 ? (
              <View style={[styles.countBadge, { backgroundColor: t.danger }]}>
                <Txt style={styles.tileBadgeText}>{alerts > 99 ? '99+' : String(alerts)}</Txt>
              </View>
            ) : undefined
          }
          onPress={() => router.push('/office/notes')}
        />
        {canInvoices ? (
          <>
            <Divider inset={64} />
            <ListRow
              title="Invoices"
              subtitle="Tax invoices, shared as PDF"
              left={<IconBubble name="doc" color={t.info} />}
              onPress={() => router.push('/office/invoices')}
            />
          </>
        ) : null}
        {canCommissions ? (
          <>
            <Divider inset={64} />
            <ListRow
              title={admin ? 'Agent commissions' : 'My commissions'}
              subtitle="Per deal, VAT, payments and balance"
              left={<IconBubble name="money" color={t.success} />}
              onPress={() => router.push('/office/commissions')}
            />
          </>
        ) : null}
        <Divider inset={64} />
        <ListRow
          title={register ? 'Warnings & notices' : 'My warnings'}
          subtitle={register ? 'Issue warnings and track replies' : 'Read and accept'}
          left={<IconBubble name="flag" color={t.danger} />}
          onPress={() => router.push('/office/warnings')}
        />
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  tileWrap: { width: '25%', alignItems: 'center', paddingHorizontal: 2 },
  tile: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileImage: { width: 52, height: 52, borderRadius: 16 },
  tileLabel: { fontWeight: '600', marginTop: 6, textAlign: 'center', fontSize: 12 },
  tileBadge: {
    position: 'absolute',
    top: -5,
    right: -7,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileBadgeText: { color: '#ffffff', fontSize: 10.5, fontWeight: '800' },
  tileDot: { position: 'absolute', top: -2, right: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
