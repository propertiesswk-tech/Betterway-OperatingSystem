import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppUpdateBanner } from '@/components/app-update-banner';
import { Icon, type IconName } from '@/components/icon';
import { QuickInsideHome } from '@/components/quick-inside-home';
import {
  SirenActivityCard,
  SirenFeaturedCard,
  SirenFilterPills,
  SirenReminderHero,
  SirenTopBar,
  type SirenAvatarPeer,
} from '@/components/siren-ui';
import { TaskRow } from '@/components/task-row';
import {
  Avatar,
  Card,
  Divider,
  EmptyState,
  ErrorBanner,
  IconBubble,
  KpiTile,
  ListRow,
  Row,
  SectionHeader,
  Skeleton,
  Txt,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed, eventTime, humanize, timeAgo } from '@/lib/format';
import { mapWebHrefToNativeRoute } from '@/lib/notifications-engine';
import { syncAlarmNotifications } from '@/lib/office';
import { ADMIN_ROLES, type OfficeNote } from '@/lib/shared/office';
import { Brand, radius, space, useTheme } from '@/lib/theme';
import type { DashboardOverview, Task } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';

type HomeFilter = 'all' | 'priority' | 'pipeline' | 'tools' | 'desk';
type Suggestion = { icon: IconName; label: string; badge?: number; onPress: () => void };

export default function Home() {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const { data, error, loading, refreshing, refresh, reload, updateTaskLocal, unreadNotifications } =
    useDashboardOverview(120_000);
  const [filter, setFilter] = useState<HomeFilter>('all');
  const owner = !!user?.isOwner;

  const updateTask = (next: Task) => updateTaskLocal(next);

  const unread = unreadNotifications || (data?.criticalAlerts.filter((n) => !n.is_read).length ?? 0);
  const checkedIn = !!data?.teamTaskSummary.find((m) => m.userId === user?.id)?.checkedInToday;
  const pending = data?.kpis.pendingApprovalsCount ?? 0;
  const openTasksCount = data?.myTasks.filter((x) => x.status !== 'Done').length ?? 0;

  const rawSuggestions: (Suggestion & { allowed?: boolean })[] = owner
    ? [
        { icon: 'approvals', label: 'Approvals', badge: pending, onPress: () => router.navigate('/approvals'), allowed: true },
        { icon: 'pipeline', label: 'Advisor Desk', onPress: () => router.push('/advisor-desk'), allowed: true },
        { icon: 'team', label: 'Team', onPress: () => router.navigate('/team'), allowed: true },
        { icon: 'calculator', label: 'Calculator', onPress: () => router.push('/calculator'), allowed: true },
        { icon: 'book', label: 'Academy', onPress: () => router.push('/academy'), allowed: true },
        { icon: 'personAdd', label: 'Enquiry', onPress: () => router.push('/new-lead'), allowed: true },
        { icon: 'plus', label: 'Task', onPress: () => router.push('/new-task'), allowed: true },
        { icon: 'bolt', label: 'Utilities', onPress: () => router.push('/utilities'), allowed: true },
      ]
    : [
        checkedIn
          ? { icon: 'clock', label: 'Close day', onPress: () => router.push('/day-close'), allowed: true }
          : { icon: 'qr', label: 'Check in', onPress: () => router.push('/check-in'), allowed: true },
        {
          icon: 'pipeline',
          label: 'Advisor Desk',
          onPress: () => router.push('/advisor-desk'),
          allowed: hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']),
        },
        {
          icon: 'personAdd',
          label: 'Enquiry',
          onPress: () => router.push('/new-lead'),
          allowed: hasPerm('crm.leads_create_edit'),
        },
        { icon: 'plus', label: 'Task', onPress: () => router.push('/new-task'), allowed: true },
        {
          icon: 'calculator',
          label: 'Calculator',
          onPress: () => router.push('/calculator'),
          allowed: hasPerm('mortgage.calculators_access'),
        },
        {
          icon: 'book',
          label: 'Academy',
          onPress: () => router.push('/academy'),
          allowed: hasPerm('tools.academy_access'),
        },
        {
          icon: 'pin',
          label: 'Field duty',
          onPress: () => router.push('/field-duty'),
          allowed: hasPerm(['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk']),
        },
        {
          icon: 'bolt',
          label: 'Utilities',
          onPress: () => router.push('/utilities'),
          allowed: hasPerm(['tools.document_word_pdf_studio', 'mortgage.calculators_access']),
        },
      ];
  const suggestions: Suggestion[] = rawSuggestions.filter((item) => item.allowed !== false);

  const eiborLabel = data ? `3M EIBOR ${Number(data.kpis.eibor3m).toFixed(2)}%` : 'Dubai HQ';
  const locationLabel = `Business Bay · ${eiborLabel}`;

  const reminderProps = owner
    ? pending > 0
      ? {
          icon: 'approvals' as IconName,
          title: 'Co-Owner Decision Queue',
          subtitle: `${pending} approval${pending === 1 ? '' : 's'} waiting for governance sign-off`,
          onPressReminder: () => router.navigate('/approvals'),
        }
      : {
          icon: 'bolt' as IconName,
          title: 'Live Desk Pulse',
          subtitle: data
            ? `${data.kpis.checkedInCount}/${data.kpis.totalStaffCount} in office · ${data.kpis.todayEnquiriesCount} new enquiries`
            : 'Synchronizing live UAE mortgage desk telemetry…',
          onPressReminder: () => router.navigate('/pipeline'),
        }
    : !checkedIn
      ? {
          icon: 'qr' as IconName,
          title: 'Reception Check-In',
          subtitle: 'Scan the Business Bay reception QR code to begin your shift',
          onPressReminder: () => router.push('/check-in'),
        }
      : {
          icon: 'clock' as IconName,
          title: 'Daily Desk Reminder',
          subtitle: `${openTasksCount} open task${openTasksCount === 1 ? '' : 's'} · Submit daily close before 18:00 GST`,
          onPressReminder: () => router.push('/day-close'),
        };

  const filterItems = [
    { key: 'all', label: 'See All' },
    { key: 'priority', label: 'Priority', count: owner ? pending : openTasksCount },
    { key: 'pipeline', label: 'Pipeline', count: data?.kpis.activeCasesCount },
    { key: 'tools', label: 'Tools' },
    { key: 'desk', label: 'Office Desk' },
  ] as const;

  const teamAvatars: SirenAvatarPeer[] = (data?.teamTaskSummary ?? []).map((m) => ({
    id: m.userId,
    name: m.name,
    initials: m.initials,
    avatarUrl: m.avatarUrl,
  }));

  const todays = data?.myTasks.filter((x) => x.due_date <= data.todayDubai) ?? [];
  const doneToday = todays.filter((x) => x.status === 'Done').length;
  const canAdvisorDesk = owner || hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']);
  const canSocialHub = owner || hasPerm('tools.social_media_hub');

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
        eyebrow="My Office ▾"
        locationLabel={locationLabel}
        onPressLocation={() => router.push(owner ? '/calculator' : '/check-in')}
        unreadCount={unread}
        onPressBell={() => router.push('/notifications')}
      />

      <View style={{ paddingHorizontal: space.xl, paddingBottom: 130 }}>
        <AppUpdateBanner />
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}

        <SirenReminderHero
          icon={reminderProps.icon}
          title={reminderProps.title}
          subtitle={reminderProps.subtitle}
          onPressReminder={reminderProps.onPressReminder}
          searchPlaceholder="Search cases, clients, BW-REF..."
          onPressSearch={() => router.push('/search')}
          onPressFilter={() => router.push('/utilities')}
        />

        <View style={{ marginTop: 14 }}>
          <SirenFilterPills
            items={filterItems}
            selectedKey={filter}
            onSelect={(k) => setFilter(k as HomeFilter)}
          />
        </View>

        {loading && !data ? (
          <View style={{ gap: space.md, marginTop: space.lg }}>
            <Skeleton height={186} />
            <Skeleton height={124} />
            <Skeleton height={210} />
          </View>
        ) : data ? (
          <>
            {/* RECOMMENDED HORIZONTAL FEATURED CAROUSEL */}
            {filter !== 'desk' ? (
              <View>
                <SectionHeader
                  title="Recommended"
                  action="See all »"
                  onAction={() => router.navigate('/pipeline')}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 14, paddingHorizontal: space.xl }}
                  style={{ marginHorizontal: -space.xl }}>
                  {owner ? (
                    <SirenFeaturedCard
                      featured
                      icon="bank"
                      orgName="Live Loan Book"
                      verifiedLabel="CBUAE Portfolio"
                      headline={aed(data.kpis.loanBookAed)}
                      metricSubtitle={`${data.kpis.activeCasesCount} active cases · DSA ${aed(data.kpis.expectedDsaAed)}`}
                      avatars={teamAvatars}
                      ctaLabel="Open"
                      onPress={() => router.navigate('/pipeline')}
                    />
                  ) : (
                    <SirenFeaturedCard
                      featured
                      icon="tasks"
                      orgName="Today's Focus"
                      verifiedLabel={checkedIn ? 'Checked In · HQ' : 'Advisor Desk'}
                      headline={`${doneToday}/${todays.length} tasks`}
                      metricSubtitle={`${data.kpis.activeCasesCount} active cases · ${data.kpis.totalLeadsCount} assigned leads`}
                      avatars={teamAvatars}
                      ctaLabel="Open"
                      onPress={() => router.push(canAdvisorDesk ? '/advisor-desk' : '/tasks')}
                    />
                  )}

                  {owner ? (
                    <SirenFeaturedCard
                      icon="approvals"
                      orgName="Owner Quorum"
                      verifiedLabel="2-of-2 Governance"
                      headline={`${pending} Waiting`}
                      metricSubtitle={
                        pending > 0
                          ? data.pendingApprovals.slice(0, 2).map((a) => a.title).join(' · ')
                          : 'All Co-Owner approvals & seals cleared'
                      }
                      avatars={teamAvatars.slice(0, 2)}
                      extraAvatarCount={0}
                      ctaLabel="Open"
                      onPress={() => router.navigate('/approvals')}
                    />
                  ) : (
                    <SirenFeaturedCard
                      icon={checkedIn ? 'clock' : 'qr'}
                      orgName={checkedIn ? 'Daily Close' : 'Office Shift'}
                      verifiedLabel="Business Bay HQ"
                      headline={checkedIn ? 'Close Day' : 'Check In'}
                      metricSubtitle={
                        checkedIn
                          ? 'Submit your daily close summary before sign-off'
                          : 'Scan the reception QR code on arrival'
                      }
                      avatars={teamAvatars.slice(0, 2)}
                      extraAvatarCount={0}
                      ctaLabel="Open"
                      onPress={() => router.push(checkedIn ? '/day-close' : '/check-in')}
                    />
                  )}

                  <SirenFeaturedCard
                    icon="calculator"
                    orgName="CBUAE Quick Quote"
                    verifiedLabel="Live Rate Desk"
                    headline={`3M EIBOR ${Number(data.kpis.eibor3m).toFixed(2)}%`}
                    metricSubtitle="50% DBR stress cap · LTV & cash-to-close breakdown"
                    avatars={teamAvatars.slice(0, 3)}
                    extraAvatarCount={0}
                    ctaLabel="Open"
                    onPress={() => router.push('/calculator')}
                  />

                  <SirenFeaturedCard
                    icon="book"
                    orgName="Growth & Academy"
                    verifiedLabel="Betterway Studio"
                    headline="Social & Academy"
                    metricSubtitle="Daily reel packs, compliance & CBUAE 80% pass modules"
                    avatars={teamAvatars.slice(0, 3)}
                    extraAvatarCount={0}
                    ctaLabel="Open"
                    onPress={() => router.push(canSocialHub ? '/social-media' : '/academy')}
                  />
                </ScrollView>
              </View>
            ) : null}

            {/* UNREAD NOTIFICATIONS & BETTERWAY INSIDE LIVE HUB */}
            {filter === 'all' || filter === 'priority' ? <Alerts data={data} /> : null}
            {filter === 'all' || filter === 'desk' ? <QuickInsideHome team={data.teamTaskSummary} /> : null}

            {/* LATEST ACTIVITY STACK (TACTILE 24PX WHITE CARDS) */}
            {filter === 'all' || filter === 'pipeline' || filter === 'priority' ? (
              <LatestActivitySection data={data} owner={owner} filter={filter} />
            ) : null}

            {/* QUICK TOOLS SHORTCUT GRID */}
            {filter === 'all' || filter === 'tools' ? <Suggestions items={suggestions} /> : null}

            {/* ROLE WORKFLOWS, TASKS, TEAM PULSE & DEADLINES */}
            {filter === 'all' || filter === 'priority' || filter === 'pipeline' ? (
              owner ? (
                <OwnerSections data={data} onTask={updateTask} showTeamPulse={filter !== 'priority'} />
              ) : (
                <StaffSections data={data} onTask={updateTask} />
              )
            ) : null}

            {/* OFFICE DESK */}
            {filter === 'all' || filter === 'desk' ? (
              <View style={{ marginTop: space.lg }}>
                <OfficeDesk />
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

function LatestActivitySection({
  data,
  owner,
  filter,
}: {
  data: DashboardOverview;
  owner: boolean;
  filter: HomeFilter;
}) {
  const activeStages = data.stageCounts.filter((s) => s.count > 0);
  const displayStages = (activeStages.length > 0 ? activeStages : data.stageCounts).slice(0, 4);

  return (
    <View>
      <SectionHeader
        title="Latest Activity"
        action="See all »"
        onAction={() => router.navigate('/pipeline')}
      />
      <View style={{ gap: 12 }}>
        {owner && data.pendingApprovals.length > 0 && filter !== 'pipeline'
          ? data.pendingApprovals.slice(0, 2).map((item) => (
              <SirenActivityCard
                key={`apr-${item.id}`}
                icon="approvals"
                accentColor="#D7B158"
                eyebrow="Owner Governance · Verified"
                headline={item.title}
                subtitle={`Mode ${item.approval_mode === '2_OF_2' ? '2-of-2 Dual Owner' : '1-of-2 Co-Owner'} · ${humanize(item.status)}`}
                tags={[
                  humanize(item.approval_kind || 'Approval'),
                  item.approval_mode === '2_OF_2' ? '2-of-2 Quorum' : '1-of-2 Quorum',
                  humanize(item.status),
                ]}
                bookmarked
                onPress={() => router.navigate('/approvals')}
              />
            ))
          : null}

        {displayStages.map((s) => (
          <SirenActivityCard
            key={s.code}
            icon="pipeline"
            accentColor={s.accentHex || '#0E6954'}
            eyebrow={`Stage ${String(s.order).padStart(2, '0')} · Mortgage Pipeline`}
            headline={s.label}
            subtitle={`${s.count} active case${s.count === 1 ? '' : 's'} · Volume ${s.loanVolumeAed ? aed(s.loanVolumeAed) : 'AED 0'}`}
            tags={[
              s.shortLabel,
              `${s.count} Case${s.count === 1 ? '' : 's'}`,
              s.loanVolumeAed ? aed(s.loanVolumeAed) : 'Ready',
            ]}
            bookmarked={s.count > 0}
            onPress={() => router.navigate({ pathname: '/pipeline', params: { stage: s.code } })}
          />
        ))}

        {!owner && data.assignedClients.length > 0
          ? data.assignedClients.slice(0, 2).map((c) => (
              <SirenActivityCard
                key={c.id}
                icon="personAdd"
                accentColor="#0E6954"
                eyebrow={`${c.referenceCode} · Assigned Client`}
                headline={c.contactName}
                subtitle={`Property ${aed(c.propertyPriceAed)} · ${c.phoneDisplay}`}
                tags={[humanize(c.status), c.sourceChannel, c.receivedDateDubai || 'Dubai']}
                bookmarked
                onPress={() => router.navigate({ pathname: '/pipeline', params: { view: 'leads' } })}
              />
            ))
          : null}
      </View>
    </View>
  );
}

function OwnerSections({
  data,
  onTask,
  showTeamPulse,
}: {
  data: DashboardOverview;
  onTask: (t: Task) => void;
  showTeamPulse: boolean;
}) {
  const t = useTheme();
  const k = data.kpis;
  const critical = data.teamTasks.filter(
    (x) => x.status !== 'Done' && (x.priority === 'Critical' || x.due_date < data.todayDubai),
  );
  const nameOf = (id: string) => data.teamTaskSummary.find((m) => m.userId === id)?.name.split(' ')[0];

  return (
    <View>
      {k.pendingApprovalsCount > 0 || critical.length > 0 || k.activeFieldVisitsCount > 0 ? (
        <>
          <SectionHeader title="Needs you now" />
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
                  title={`${k.activeFieldVisitsCount} team member${k.activeFieldVisitsCount > 1 ? 's' : ''} in the field`}
                  subtitle="Bank, valuation and trustee visits in progress"
                  chevron={false}
                />
              </>
            ) : null}
          </Card>
        </>
      ) : null}

      <View style={styles.grid}>
        <KpiTile
          icon="bolt"
          label="Enquiries today"
          value={String(k.todayEnquiriesCount)}
          onPress={() => router.navigate({ pathname: '/pipeline', params: { view: 'leads' } })}
        />
        <KpiTile icon="money" label="Expected DSA" value={aed(k.expectedDsaAed)} tone={t.accent} />
        <KpiTile
          icon="pipeline"
          label="Active cases"
          value={String(k.activeCasesCount)}
          onPress={() => router.navigate('/pipeline')}
        />
        <KpiTile
          icon="team"
          label="Team in office"
          value={`${k.checkedInCount}/${k.totalStaffCount}`}
          tone={t.info}
          onPress={() => router.navigate('/team')}
        />
      </View>

      {showTeamPulse ? (
        <>
          <SectionHeader title="Team pulse" action="All »" onAction={() => router.navigate('/team')} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.md, paddingRight: space.xl }}
            style={{ marginHorizontal: -space.xl, paddingLeft: space.xl }}>
            {data.teamTaskSummary.map((m) => (
              <Card
                key={m.userId}
                style={{ width: 132, alignItems: 'center' }}
                onPress={() => router.push({ pathname: '/staff/[id]', params: { id: m.userId } })}>
                <Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={52} online={m.checkedInToday} />
                <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: space.sm }}>
                  {m.name.split(' ')[0]}
                </Txt>
                <Txt variant="caption" tone="faint" numberOfLines={1}>
                  {m.designation}
                </Txt>
                <Row style={{ marginTop: space.sm, gap: 6 }}>
                  <Txt variant="caption" tone="muted">
                    {m.openCount} open
                  </Txt>
                  {m.criticalCount ? (
                    <Txt variant="caption" tone="danger">
                      · {m.criticalCount}!
                    </Txt>
                  ) : null}
                </Row>
              </Card>
            ))}
          </ScrollView>
        </>
      ) : null}

      <Deadlines data={data} />
      <MyTasks data={data} onTask={onTask} />
    </View>
  );
}

function StaffSections({ data, onTask }: { data: DashboardOverview; onTask: (t: Task) => void }) {
  return (
    <View>
      <MyTasks data={data} onTask={onTask} />
      <Deadlines data={data} />
    </View>
  );
}

function MyTasks({ data, onTask }: { data: DashboardOverview; onTask: (t: Task) => void }) {
  const open = data.myTasks.filter((x) => x.status !== 'Done').slice(0, 6);
  return (
    <>
      <SectionHeader title="My tasks" action="Add +" onAction={() => router.push('/new-task')} />
      <Card padded={false}>
        {open.length ? (
          open.map((task, i) => (
            <View key={task.id}>
              {i ? <Divider inset={52} /> : null}
              <TaskRow task={task} onChange={onTask} />
            </View>
          ))
        ) : (
          <EmptyState icon="checkCircle" title="All clear" body="No open tasks. Nice work." />
        )}
      </Card>
    </>
  );
}

function Deadlines({ data }: { data: DashboardOverview }) {
  if (!data.upcomingDeadlines.length) return null;
  return (
    <>
      <SectionHeader title="Coming up" />
      <Card padded={false}>
        {data.upcomingDeadlines.slice(0, 4).map((e, i) => (
          <View key={e.id}>
            {i ? <Divider inset={64} /> : null}
            <ListRow left={<IconBubble name="clock" color={Brand.gold} />} title={e.title} subtitle={eventTime(e.starts_at)} chevron={false} />
          </View>
        ))}
      </Card>
    </>
  );
}

function Alerts({ data }: { data: DashboardOverview }) {
  const t = useTheme();
  const { user } = useAuth();
  const dark = t.scheme === 'dark';
  const unreadAll = data.criticalAlerts.filter((n) => !n.is_read);
  const items = unreadAll.slice(0, 4);
  if (!items.length) return null;

  const paletteFor = (severity: 'info' | 'warning' | 'critical') => {
    if (severity === 'critical') {
      return {
        bg: dark ? '#2a1215' : '#fef2f2',
        border: dark ? '#991b1b' : '#f87171',
        accent: dark ? '#f87171' : '#dc2626',
        pillBg: '#dc2626',
        pillFg: '#ffffff',
        label: 'URGENT',
        title: dark ? '#ffffff' : '#7f1d1d',
        body: dark ? '#fecaca' : '#450a0a',
        time: dark ? '#fca5a5' : '#991b1b',
      };
    }
    if (severity === 'warning') {
      return {
        bg: dark ? '#291e0b' : '#fffbeb',
        border: dark ? '#b45309' : '#f59e0b',
        accent: dark ? '#fbbf24' : '#b45309',
        pillBg: '#b45309',
        pillFg: '#ffffff',
        label: 'ACTION',
        title: dark ? '#ffffff' : '#78350f',
        body: dark ? '#fde68a' : '#451a03',
        time: dark ? '#fcd34d' : '#92400e',
      };
    }
    return {
      bg: dark ? '#0d2820' : '#edf7f4',
      border: dark ? '#179373' : '#0e6954',
      accent: dark ? '#3fc79e' : '#0e6954',
      pillBg: '#0e6954',
      pillFg: '#ffffff',
      label: 'UPDATE',
      title: dark ? '#ffffff' : '#072a21',
      body: dark ? '#d1fae5' : '#1e3a32',
      time: dark ? '#6ee7b7' : '#0e6954',
    };
  };

  return (
    <View style={{ marginTop: space.lg }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm }}>
        <Row style={{ gap: 8, alignItems: 'center' }}>
          <Txt variant="h2">Notifications</Txt>
          <View style={styles.unreadCountPill}>
            <Txt style={styles.unreadCountText}>{unreadAll.length > 99 ? '99+' : String(unreadAll.length)} new</Txt>
          </View>
        </Row>
        <Pressable hitSlop={10} onPress={() => router.push('/notifications')}>
          <Txt variant="caption" tone="primary" style={{ fontWeight: '700' }}>
            View all →
          </Txt>
        </Pressable>
      </Row>
      <View style={{ gap: space.sm }}>
        {items.map((n) => {
          const p = paletteFor(n.severity);
          const openItem = () => {
            const target = mapWebHrefToNativeRoute(n.href, user?.id);
            router.push((target || '/notifications') as never);
          };
          return (
            <Pressable
              key={n.id}
              onPress={openItem}
              accessibilityRole="button"
              accessibilityLabel={`${p.label} notification: ${n.title}`}
              style={({ pressed }) => [
                styles.alertCard,
                { backgroundColor: p.bg, borderColor: p.border, borderLeftColor: p.accent, opacity: pressed ? 0.88 : 1 },
              ]}>
              <View style={[styles.alertIconWrap, { backgroundColor: p.pillBg }]}>
                <Icon name={n.severity === 'info' ? 'bell' : 'warning'} size={16} color={p.pillFg} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.alertSeverityPill, { backgroundColor: p.pillBg }]}>
                    <Txt style={{ color: p.pillFg, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>{p.label}</Txt>
                  </View>
                  <Txt variant="caption" style={{ color: p.time, fontWeight: '600', flexShrink: 0 }}>
                    {timeAgo(n.created_at)}
                  </Txt>
                </Row>
                <Txt variant="bodyStrong" style={{ color: p.title }} numberOfLines={2}>
                  {n.title}
                </Txt>
                {n.body ? (
                  <Txt variant="caption" style={{ color: p.body }} numberOfLines={2}>
                    {n.body}
                  </Txt>
                ) : null}
              </View>
              <Icon name="chevron" size={15} color={p.accent} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Suggestions({ items }: { items: Suggestion[] }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: space.md }}>
      <SectionHeader title="Desk Shortcuts" />
      <View style={styles.tiles}>
        {items.map((it) => (
          <Pressable
            key={it.label}
            onPress={it.onPress}
            accessibilityRole="button"
            accessibilityLabel={it.badge ? `${it.label}, ${it.badge} waiting` : it.label}
            style={({ pressed }) => [styles.tileWrap, pressed && { transform: [{ scale: 0.96 }] }]}>
            <View style={[styles.tile, { backgroundColor: t.surface, borderColor: t.border, borderRadius: 20 }]}>
              <Icon name={it.icon} size={24} color={Brand.teal} />
              {it.badge ? (
                <View style={[styles.tileBadge, { backgroundColor: '#0E6954' }]}>
                  <Txt style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>{it.badge > 99 ? '99+' : it.badge}</Txt>
                </View>
              ) : null}
            </View>
            <Txt
              variant="caption"
              style={{ fontWeight: '600', marginTop: 6, textAlign: 'center', fontSize: 12 }}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}>
              {it.label}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Home board, notes & alarms and invoices (same records as the web OS). Keeps phone alarms in sync. */
function OfficeDesk() {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const { data } = useApi<{ rows: OfficeNote[] }>('/office/notes', { pollMs: 120_000 });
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
  const canWarnings = hasPerm(['governance.hr_360_dossiers', 'governance.wps_payroll_eosb']);
  return (
    <View style={{ marginBottom: space.lg }}>
      <SectionHeader title="Office desk" />
      <Card padded={false}>
        <ListRow
          title="Home board"
          subtitle="Daily tasks, completed & closings by department · tasks from → to"
          left={<IconBubble name="team" color={t.brand} />}
          onPress={() => router.push('/office/board')}
        />
        <Divider inset={64} />
        <ListRow
          title="Notes & alarms"
          subtitle={`${open.length} open${alerts ? ` · ${alerts} new alert${alerts > 1 ? 's' : ''}` : ''}${alarms ? ` · ${alarms} alarm${alarms > 1 ? 's' : ''}` : ''}`}
          left={<IconBubble name="bell" color={alerts ? '#dc2626' : t.accent} />}
          right={
            alerts > 0 ? (
              <View style={styles.deskAlertBadge}>
                <Txt style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>{alerts > 99 ? '99+' : String(alerts)}</Txt>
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
              subtitle="UAE VAT invoices with IBAN, SWIFT & IFSC · share as PDF"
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
              subtitle="Commission per deal, VAT, payment records and balance"
              left={<IconBubble name="money" color={t.success} />}
              onPress={() => router.push('/office/commissions')}
            />
          </>
        ) : null}
        {canWarnings ? (
          <>
            <Divider inset={64} />
            <ListRow
              title={user?.role === 'OWNER' ? 'Warning register' : 'My warnings'}
              subtitle={
                user?.role === 'OWNER'
                  ? 'Issue warnings and track acknowledgement'
                  : 'Read and acknowledge warnings issued to you'
              }
              left={<IconBubble name="flag" color={t.danger} />}
              onPress={() => router.push('/office/warnings')}
            />
          </>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  unreadCountPill: {
    backgroundColor: '#dc2626',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  unreadCountText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  alertCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: 20,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
  },
  alertIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  alertSeverityPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg, justifyContent: 'space-between' },
  tileWrap: { width: '23%', alignItems: 'center' },
  tile: {
    width: '100%',
    aspectRatio: 1.08,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#070E1A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  tileBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.lg },
  deskAlertBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 7,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
