import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppUpdateBanner } from '@/components/app-update-banner';
import { Icon, type IconName } from '@/components/icon';
import { QuickInsideHome } from '@/components/quick-inside-home';
import { TaskRow } from '@/components/task-row';
import {
  Avatar,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorBanner,
  IconBubble,
  KpiTile,
  ListRow,
  ProgressBar,
  Row,
  ScreenHeader,
  SectionHeader,
  Skeleton,
  Txt,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed, eventTime, firstName, greeting, humanize, timeAgo } from '@/lib/format';
import { mapWebHrefToNativeRoute } from '@/lib/notifications-engine';
import { Brand, radius, space, useTheme } from '@/lib/theme';
import { useDashboardOverview } from '@/lib/use-dashboard';
import { useApi } from '@/lib/use-api';
import { syncAlarmNotifications } from '@/lib/office';
import { ADMIN_ROLES, type OfficeNote } from '@/lib/shared/office';
import type { DashboardOverview, Task } from '@/lib/types';

export default function Home() {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const { data, error, loading, refreshing, refresh, reload, updateTaskLocal, unreadNotifications } = useDashboardOverview(60_000);
  const owner = !!user?.isOwner;

  const updateTask = (next: Task) => updateTaskLocal(next);

  const unread = unreadNotifications || (data?.criticalAlerts.filter((n) => !n.is_read).length ?? 0);
  const checkedIn = !!data?.teamTaskSummary.find((m) => m.userId === user?.id)?.checkedInToday;
  const pending = data?.kpis.pendingApprovalsCount ?? 0;
  const rawSuggestions: (Suggestion & { allowed?: boolean })[] = owner
    ? [
        { icon: 'approvals', label: 'Approvals', badge: pending, onPress: () => router.navigate('/approvals'), allowed: true },
        { icon: 'pipeline', label: 'Advisor Desk', onPress: () => router.push('/advisor-desk'), allowed: true },
        { icon: 'team', label: 'Team', onPress: () => router.navigate('/team'), allowed: true },
        { icon: 'calculator', label: 'Calculator', onPress: () => router.push('/calculator'), allowed: true },
        { icon: 'doc', label: 'Academy', onPress: () => router.push('/academy'), allowed: true },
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
          icon: 'doc',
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

  const bellBg = unread > 0 ? (t.scheme === 'dark' ? '#3b1114' : '#fef2f2') : t.surfaceAlt;
  const bellBorder = unread > 0 ? '#dc2626' : t.border;
  const bellIconColor = unread > 0 ? (t.scheme === 'dark' ? '#fca5a5' : '#b91c1c') : t.text;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentInsetAdjustmentBehavior="never"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      <ScreenHeader
        subtitle={`${greeting()} · ${new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short' })}`}
        title={firstName(user?.name) || 'Betterway'}
        right={
          <Row style={{ gap: space.sm }}>
            <Pressable
              onPress={() => router.push('/notifications')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Notifications, ${unread} unread`}
              style={[styles.roundBtn, { backgroundColor: bellBg, borderWidth: 1.5, borderColor: bellBorder }]}>
              <Icon name="bell" size={20} color={bellIconColor} />
              {unread > 0 ? (
                <View style={[styles.bellBadge, { borderColor: t.bg }]}>
                  <Txt style={styles.bellBadgeText}>{unread > 99 ? '99+' : String(unread)}</Txt>
                </View>
              ) : null}
            </Pressable>
            <Pressable onPress={() => router.push('/profile')} accessibilityLabel="Profile">
              <Avatar name={user?.name} initials={user?.initials} url={user?.avatarUrl} size={36} />
            </Pressable>
          </Row>
        }
      />
      <View style={{ paddingHorizontal: space.xl, paddingBottom: 120 }}>
        <AppUpdateBanner />
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        <SearchBar />
        <Suggestions items={suggestions} />
        {loading && !data ? (
          <View style={{ gap: space.md }}>
            <Skeleton height={170} />
            <Skeleton height={110} />
            <Skeleton height={220} />
          </View>
        ) : data ? (
          <>
            {owner ? <OwnerHome data={data} onTask={updateTask} /> : <StaffHome data={data} onTask={updateTask} />}
            <View style={{ marginTop: space.lg }}>
              <OfficeDesk />
            </View>
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Hero({ eyebrow, value, caption, chips }: { eyebrow: string; value: string; caption: string; chips: [string, string][] }) {
  const t = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: t.hero, borderRadius: t.cardRadius + 4 }]}>
      <Image source={require('@/../assets/brand/mark.png')} style={styles.heroMark} contentFit="contain" />
      <View style={[styles.heroBar, { backgroundColor: t.brand }]} />
      <Txt variant="label" style={{ color: Brand.goldGleam }}>
        {eyebrow}
      </Txt>
      <Txt style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      <Txt variant="caption" tone="heroMuted">
        {caption}
      </Txt>
      <Row style={{ marginTop: space.lg, gap: space.sm, flexWrap: 'wrap' }}>
        {chips.map(([k, v]) => (
          <View key={k} style={styles.heroChip}>
            <Txt variant="caption" tone="heroMuted">
              {k}
            </Txt>
            <Txt variant="bodyStrong" tone="heroText">
              {v}
            </Txt>
          </View>
        ))}
      </Row>
    </View>
  );
}

function OwnerHome({ data, onTask }: { data: DashboardOverview; onTask: (t: Task) => void }) {
  const t = useTheme();
  const k = data.kpis;
  const critical = data.teamTasks.filter((x) => x.status !== 'Done' && (x.priority === 'Critical' || x.due_date < data.todayDubai));
  const maxStage = Math.max(1, ...data.stageCounts.map((s) => s.count));
  const nameOf = (id: string) => data.teamTaskSummary.find((m) => m.userId === id)?.name.split(' ')[0];

  return (
    <View>
      <Hero
        eyebrow="Live loan book"
        value={aed(k.loanBookAed)}
        caption={`${k.activeCasesCount} active cases · expected DSA ${aed(k.expectedDsaAed)}`}
        chips={[
          ['3M EIBOR', `${Number(k.eibor3m).toFixed(3)}%`],
          ['Leads', String(k.totalLeadsCount)],
          ['In office', `${k.checkedInCount}/${k.totalStaffCount}`],
        ]}
      />

      <Alerts data={data} />

      <QuickInsideHome team={data.teamTaskSummary} />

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
                  subtitle={critical.slice(0, 2).map((x) => `${x.title}${nameOf(x.assigned_to) ? ` (${nameOf(x.assigned_to)})` : ''}`).join(' · ')}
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
        <KpiTile icon="bolt" label="Enquiries today" value={String(k.todayEnquiriesCount)} onPress={() => router.navigate({ pathname: '/pipeline', params: { view: 'leads' } })} />
        <KpiTile icon="money" label="Expected DSA" value={aed(k.expectedDsaAed)} tone={t.accent} />
        <KpiTile icon="pipeline" label="Active cases" value={String(k.activeCasesCount)} onPress={() => router.navigate('/pipeline')} />
        <KpiTile icon="team" label="Team in office" value={`${k.checkedInCount}/${k.totalStaffCount}`} tone={t.info} onPress={() => router.navigate('/team')} />
      </View>

      <SectionHeader title="Pipeline" action="Open" onAction={() => router.navigate('/pipeline')} />
      <Card>
        {data.stageCounts.map((s) => (
          <Pressable key={s.code} onPress={() => router.navigate({ pathname: '/pipeline', params: { stage: s.code } })} style={styles.funnelRow}>
            <Txt variant="caption" tone="muted" style={{ width: 82 }} numberOfLines={1}>
              {s.shortLabel.replace(/^\d+\s/, '')}
            </Txt>
            <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: t.surfaceAlt, overflow: 'hidden' }}>
              <View style={{ width: `${(s.count / maxStage) * 100}%`, minWidth: s.count ? 6 : 0, height: 10, borderRadius: 5, backgroundColor: s.accentHex }} />
            </View>
            <Txt variant="bodyStrong" style={{ width: 26, textAlign: 'right' }}>
              {s.count}
            </Txt>
            <Txt variant="caption" tone="faint" style={{ width: 58, textAlign: 'right' }} numberOfLines={1}>
              {s.loanVolumeAed ? aed(s.loanVolumeAed).replace('AED ', '') : '—'}
            </Txt>
          </Pressable>
        ))}
      </Card>

      <SectionHeader title="Team pulse" action="All" onAction={() => router.navigate('/team')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingRight: space.xl }} style={{ marginHorizontal: -space.xl, paddingLeft: space.xl }}>
        {data.teamTaskSummary.map((m) => (
          <Card key={m.userId} style={{ width: 128, alignItems: 'center' }} onPress={() => router.push({ pathname: '/staff/[id]', params: { id: m.userId } })}>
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

      <Deadlines data={data} />
      <MyTasks data={data} onTask={onTask} />
    </View>
  );
}

function StaffHome({ data, onTask }: { data: DashboardOverview; onTask: (t: Task) => void }) {
  const t = useTheme();
  const { user } = useAuth();
  const me = data.teamTaskSummary.find((m) => m.userId === user?.id);
  const todays = data.myTasks.filter((x) => x.due_date <= data.todayDubai);
  const done = todays.filter((x) => x.status === 'Done').length;

  return (
    <View>
      <Hero
        eyebrow="Today"
        value={`${done}/${todays.length || 0} done`}
        caption={todays.length ? `${todays.length - done} task${todays.length - done === 1 ? '' : 's'} left for today` : 'No tasks due today'}
        chips={[
          ['My cases', String(data.kpis.activeCasesCount)],
          ['My leads', String(data.kpis.totalLeadsCount)],
          ['3M EIBOR', `${Number(data.kpis.eibor3m).toFixed(3)}%`],
        ]}
      />
      {todays.length ? (
        <View style={{ marginTop: space.md }}>
          <ProgressBar value={done / todays.length} color={t.brand} />
        </View>
      ) : null}

      <Alerts data={data} />

      <QuickInsideHome team={data.teamTaskSummary} />

      <Card style={{ marginTop: space.lg }}>
        <View style={{ gap: space.md }}>
          <Row style={{ alignItems: 'center' }}>
            <IconBubble name={me?.checkedInToday ? 'checkCircle' : 'qr'} color={me?.checkedInToday ? t.success : t.accent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="bodyStrong">{me?.checkedInToday ? 'Checked in at the office' : 'Not checked in yet'}</Txt>
              <Txt variant="caption" tone="muted">
                {me?.checkedInToday ? 'Submit your daily close before you leave.' : 'Scan the reception QR to start your day.'}
              </Txt>
            </View>
          </Row>
          <Button small title={me?.checkedInToday ? 'Close day' : 'Check in'} kind={me?.checkedInToday ? 'secondary' : 'primary'} onPress={() => router.push(me?.checkedInToday ? '/day-close' : '/check-in')} />
        </View>
      </Card>

      <MyTasks data={data} onTask={onTask} />

      {data.assignedClients.length ? (
        <>
          <SectionHeader title="My clients" action="All" onAction={() => router.navigate({ pathname: '/pipeline', params: { view: 'leads' } })} />
          <Card padded={false}>
            {data.assignedClients.slice(0, 5).map((c, i) => (
              <View key={c.id}>
                {i ? <Divider inset={16} /> : null}
                <ListRow title={c.contactName} subtitle={`${c.referenceCode} · ${c.sourceChannel} · ${aed(c.propertyPriceAed)}`} right={<Txt variant="caption" tone="muted">{humanize(c.status)}</Txt>} chevron={false} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <Deadlines data={data} />
    </View>
  );
}

function MyTasks({ data, onTask }: { data: DashboardOverview; onTask: (t: Task) => void }) {
  const open = data.myTasks.filter((x) => x.status !== 'Done').slice(0, 6);
  return (
    <>
      <SectionHeader title="My tasks" action="Add" onAction={() => router.push('/new-task')} />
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

type Suggestion = { icon: IconName; label: string; badge?: number; onPress: () => void };

/** Full-width search entry, the first thing on the home screen. */
function SearchBar() {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => router.push('/search')}
      accessibilityRole="search"
      accessibilityLabel="Search clients, cases and people"
      style={({ pressed }) => [styles.search, { backgroundColor: t.surfaceAlt, opacity: pressed ? 0.85 : 1 }]}>
      <Icon name="search" size={19} color={t.text} />
      <Txt style={{ flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: '600' }} numberOfLines={1}>
        Search clients, cases
      </Txt>
      <Pressable
        onPress={() => router.push('/utilities')}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Utilities"
        style={[styles.searchChip, { backgroundColor: t.surface }]}>
        <Icon name="bolt" size={14} color={t.text} />
        <Txt variant="caption" style={{ fontWeight: '700' }}>
          Tools
        </Txt>
      </Pressable>
    </Pressable>
  );
}

/** Grid of square shortcut tiles: the most-used actions one tap away. */
function Suggestions({ items }: { items: Suggestion[] }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: space.lg }}>
      <SectionHeader title="Suggestions" />
      <View style={styles.tiles}>
        {items.map((it) => (
          <Pressable
            key={it.label}
            onPress={it.onPress}
            accessibilityRole="button"
            accessibilityLabel={it.badge ? `${it.label}, ${it.badge} waiting` : it.label}
            style={({ pressed }) => [styles.tileWrap, pressed && { transform: [{ scale: 0.96 }] }]}>
            <View style={[styles.tile, { backgroundColor: t.surfaceAlt, borderRadius: t.cardRadius }]}>
              <Icon name={it.icon} size={26} color={t.text} />
              {it.badge ? (
                <View style={[styles.tileBadge, { backgroundColor: '#0e6954' }]}>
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

const styles = StyleSheet.create({
  hero: { padding: space.xl, overflow: 'hidden' },
  heroMark: { position: 'absolute', right: -18, top: -10, width: 150, height: 165, opacity: 0.08 },
  heroBar: { width: 28, height: 4, borderRadius: 2, marginBottom: space.md },
  roundBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#dc2626',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800', lineHeight: 12 },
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
    borderRadius: radius.lg,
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
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 54, borderRadius: radius.pill, paddingLeft: space.lg, paddingRight: 8 },
  searchChip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 38, paddingHorizontal: 12, borderRadius: radius.pill, flexShrink: 0 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg, justifyContent: 'space-between' },
  tileWrap: { width: '23%', alignItems: 'center' },
  tile: { width: '100%', aspectRatio: 1.1, alignItems: 'center', justifyContent: 'center' },
  tileBadge: { position: 'absolute', top: 6, right: 6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  heroValue: { color: '#fff', fontSize: 34, lineHeight: 42, fontWeight: '800', letterSpacing: -1, marginTop: space.xs, fontVariant: ['tabular-nums'] },
  heroChip: { flexGrow: 1, minWidth: 88, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.08)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.lg },
  funnelRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 7 },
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
        <ListRow title="Home board" subtitle="Daily tasks, completed & closings by department · tasks from → to" left={<IconBubble name="team" color={t.primary} />} onPress={() => router.push('/office/board')} />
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
            <ListRow title="Invoices" subtitle="UAE VAT invoices with IBAN, SWIFT & IFSC · share as PDF" left={<IconBubble name="doc" color={t.info} />} onPress={() => router.push('/office/invoices')} />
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
              subtitle={user?.role === 'OWNER' ? 'Issue warnings and track acknowledgement' : 'Read and acknowledge warnings issued to you'}
              left={<IconBubble name="flag" color={t.danger} />}
              onPress={() => router.push('/office/warnings')}
            />
          </>
        ) : null}
      </Card>
    </View>
  );
}
