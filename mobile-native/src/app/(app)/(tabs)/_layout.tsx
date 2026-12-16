import { NativeTabs } from 'expo-router/native-tabs';

import { iconPair, type IconName } from '@/components/icon';
import { isSupervisor, useAuth } from '@/lib/auth';
import { useLive } from '@/lib/live';
import { useOwnerConfig } from '@/lib/owner-config';
import { useTheme } from '@/lib/theme';
import { useDashboardOverview } from '@/lib/use-dashboard';
import { useApi } from '@/lib/use-api';

/**
 * Role-adaptive + Owner-governed NativeTabs bar:
 * - Owner: Command · Approvals · Pipeline · Team
 * - Management (Team / Ops / Office Admin): Today · Tasks · Pipeline · Team
 * - Advisor / Staff: Today · Tasks · Pipeline · Me
 * Inbox is intentionally hidden because messaging & calling live in standalone Betterway Inside.
 */
export default function TabsLayout() {
  const t = useTheme();
  const { user, capabilities, hasPerm } = useAuth();
  const { isNavHidden } = useOwnerConfig();
  const owner = !!user?.isOwner;
  const supervisor = isSupervisor(user);
  const hasPipeline =
    (capabilities ? capabilities.pipelineScope !== 'NONE' : true) &&
    hasPerm(['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all']) &&
    !isNavHidden(['app:pipeline', '/os/pipeline']);
  const showTeam =
    supervisor &&
    hasPerm(['governance.hr_360_dossiers', 'governance.field_gps_monitor']) &&
    !isNavHidden(['app:employees', 'app:team', '/os/employees', '/os/team']);
  // Team chat, WhatsApp and calls live in standalone Betterway Inside (`mobile-inside/`).
  const showInbox = false;
  const { data } = useDashboardOverview(120_000);
  const pending = data?.kpis.pendingApprovalsCount ?? 0;
  const chatSummary = useApi<{ totalUnread?: number }>(showInbox ? '/chat?summary=1' : null, { pollMs: 60_000 });
  const chatUnread = chatSummary.data?.totalUnread ?? 0;
  useLive((e) => {
    if (showInbox && (e.event === 'chat' || e.event === 'receipt')) chatSummary.reload();
  });
  const myOpen = data?.myTasks.filter((x) => x.status !== 'Done' && x.due_date <= data.todayDubai).length ?? 0;

  const icon = (name: IconName) => {
    const { sf, md } = iconPair(name);
    return <NativeTabs.Trigger.Icon sf={sf} md={md} />;
  };

  return (
    <NativeTabs
      backgroundColor={t.surface}
      iconColor={{ default: t.textFaint, selected: t.primary }}
      indicatorColor={`${t.brand}22`}
      labelStyle={{ default: { color: t.textFaint }, selected: { color: t.primary } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>{owner ? 'Command' : 'Today'}</NativeTabs.Trigger.Label>
        {icon('home')}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="approvals" hidden={!owner}>
        <NativeTabs.Trigger.Label>Approvals</NativeTabs.Trigger.Label>
        {icon('approvals')}
        {pending > 0 ? <NativeTabs.Trigger.Badge>{String(pending)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="tasks" hidden={owner}>
        <NativeTabs.Trigger.Label>Tasks</NativeTabs.Trigger.Label>
        {icon('tasks')}
        {myOpen > 0 ? <NativeTabs.Trigger.Badge>{String(myOpen)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="pipeline" hidden={!hasPipeline}>
        <NativeTabs.Trigger.Label>Pipeline</NativeTabs.Trigger.Label>
        {icon('pipeline')}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="team" hidden={!showTeam}>
        <NativeTabs.Trigger.Label>Team</NativeTabs.Trigger.Label>
        {icon('team')}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="inbox" hidden={!showInbox}>
        <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
        {icon('inbox')}
        {chatUnread > 0 ? <NativeTabs.Trigger.Badge>{chatUnread > 99 ? '99+' : String(chatUnread)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="me" hidden={supervisor}>
        <NativeTabs.Trigger.Label>Me</NativeTabs.Trigger.Label>
        {icon('me')}
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
