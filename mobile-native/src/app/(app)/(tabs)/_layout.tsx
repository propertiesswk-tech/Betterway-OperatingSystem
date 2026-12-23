import { LinearGradient } from 'expo-linear-gradient';
import { router, Tabs } from 'expo-router';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { SirenFloatingDock, type SirenDockItem } from '@/components/siren-ui';
import { Row, Txt, tap } from '@/components/ui';
import { isSupervisor, useAuth } from '@/lib/auth';
import { useLive } from '@/lib/live';
import { useOwnerConfig } from '@/lib/owner-config';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';

interface OrbQuickAction {
  key: string;
  title: string;
  subtitle: string;
  icon: IconName;
  accent: string;
  href: '/check-in?mode=scan' | '/scan' | '/calculator' | '/new-lead';
}

const ORB_ACTIONS: readonly OrbQuickAction[] = [
  {
    key: 'check-in',
    title: 'Office check-in',
    subtitle: 'Scan the reception code to check in',
    icon: 'qr',
    accent: '#0E6954',
    href: '/check-in?mode=scan',
  },
  {
    key: 'scan',
    title: 'Scan a document',
    subtitle: 'Emirates ID, passport or salary letter to a clean PDF',
    icon: 'doc',
    accent: '#179373',
    href: '/scan',
  },
  {
    key: 'calculator',
    title: 'Eligibility and quote',
    subtitle: 'How much a client can borrow, monthly payment and cash needed',
    icon: 'calculator',
    accent: '#D7B158',
    href: '/calculator',
  },
  {
    key: 'new-lead',
    title: 'Add a lead',
    subtitle: 'A new client who may want a mortgage',
    icon: 'personAdd',
    accent: '#0E6954',
    href: '/new-lead',
  },
];

/**
 * Role-adaptive + Owner-governed 5-slot floating dock with raised center Scanner & Tools Orb:
 * - Owner: Home · Cases · [ Scanner Orb ] · Approvals · Team
 * - Management (Team / Ops / Office Admin): Today · Cases · [ Scanner Orb ] · Tasks · Team
 * - Advisor / Staff: Today · Cases · [ Scanner Orb ] · Tasks · Me
 * Inbox is intentionally hidden because messaging & calling live in standalone Betterway Inside.
 */
export default function TabsLayout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user, capabilities, hasPerm } = useAuth();
  const { isNavHidden } = useOwnerConfig();
  const [orbOpen, setOrbOpen] = useState(false);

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

  const homeItem: SirenDockItem = {
    key: 'index',
    label: owner ? 'Home' : 'Today',
    icon: 'home',
  };
  const pipelineItem: SirenDockItem = {
    key: 'pipeline',
    label: 'Cases',
    icon: 'pipeline',
  };
  const workItem: SirenDockItem = owner
    ? { key: 'approvals', label: 'Approvals', icon: 'approvals', badge: pending }
    : { key: 'tasks', label: 'Tasks', icon: 'tasks', badge: myOpen };
  const teamItem: SirenDockItem = { key: 'team', label: 'Team', icon: 'team' };
  const meItem: SirenDockItem = { key: 'me', label: 'Me', icon: 'me' };
  const inboxItem: SirenDockItem = { key: 'inbox', label: 'Inbox', icon: 'inbox', badge: chatUnread };

  let leftTabs: readonly SirenDockItem[];
  let rightTabs: readonly SirenDockItem[];

  if (hasPipeline) {
    leftTabs = [homeItem, pipelineItem];
    rightTabs = [workItem, showInbox ? inboxItem : showTeam ? teamItem : meItem];
  } else if (showTeam) {
    leftTabs = [homeItem, workItem];
    rightTabs = [teamItem, meItem];
  } else {
    leftTabs = [homeItem];
    rightTabs = [workItem, meItem];
  }

  const launchOrbAction = (href: OrbQuickAction['href']) => {
    tap();
    setOrbOpen(false);
    // iOS cannot open a full screen while the sheet is still closing: it would stay stuck on the way.
    setTimeout(() => router.push(href), Platform.OS === 'ios' ? 350 : 0);
  };

  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: t.bg },
        }}
        tabBar={(props) => {
          const activeRoute = props.state.routes[props.state.index]?.name ?? 'index';
          return (
            <SirenFloatingDock
              leftTabs={leftTabs}
              rightTabs={rightTabs}
              activeKey={activeRoute}
              orbIcon="qr"
              orbLabel="Quick Scanner and Mortgage Tools"
              onPressOrb={() => setOrbOpen(true)}
              onSelectTab={(key) => {
                if (activeRoute === key) return;
                const href =
                  key === 'pipeline'
                    ? '/pipeline'
                    : key === 'approvals'
                      ? '/approvals'
                      : key === 'tasks'
                        ? '/tasks'
                        : key === 'team'
                          ? '/team'
                          : key === 'inbox'
                            ? '/inbox'
                            : key === 'me'
                              ? '/me'
                              : '/';
                router.navigate(href);
              }}
            />
          );
        }}>
        <Tabs.Screen name="index" options={{ title: owner ? 'Home' : 'Today' }} />
        <Tabs.Screen name="pipeline" options={{ title: 'Cases' }} />
        <Tabs.Screen name="approvals" options={{ title: 'Approvals' }} />
        <Tabs.Screen name="tasks" options={{ title: 'Tasks' }} />
        <Tabs.Screen name="team" options={{ title: 'Team' }} />
        <Tabs.Screen name="inbox" options={{ title: 'Inbox', href: showInbox ? undefined : null }} />
        <Tabs.Screen name="me" options={{ title: 'Me' }} />
      </Tabs>

      <Modal
        visible={orbOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setOrbOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOrbOpen(false)}>
          <Pressable
            onPress={() => {}}
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 18) + 8 }]}>
            <View style={styles.grabber} />
            <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="label" style={{ color: Brand.teal }}>
                  Quick actions
                </Txt>
                <Txt variant="h2" style={{ marginTop: 2 }}>
                  What do you want to do?
                </Txt>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close quick actions"
                hitSlop={8}
                onPress={() => {
                  tap();
                  setOrbOpen(false);
                }}
                style={styles.closeBtn}>
                <Icon name="close" size={17} color="#334155" />
              </Pressable>
            </Row>

            <View style={{ gap: 10, marginTop: 14 }}>
              {ORB_ACTIONS.map((item, idx) => (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  onPress={() => launchOrbAction(item.href)}
                  style={({ pressed }) => [
                    styles.actionCard,
                    pressed && { opacity: 0.88, transform: [{ scale: 0.985 }] },
                  ]}>
                  {idx === 0 ? (
                    <LinearGradient
                      colors={['#1BA37E', '#0E6954']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.actionIconBox}>
                      <Icon name={item.icon} size={21} color="#FFFFFF" />
                    </LinearGradient>
                  ) : (
                    <View style={[styles.actionIconBox, { backgroundColor: `${item.accent}18` }]}>
                      <Icon name={item.icon} size={21} color={item.accent} />
                    </View>
                  )}
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Txt variant="bodyStrong" numberOfLines={1}>
                      {item.title}
                    </Txt>
                    <Txt variant="caption" tone="muted" numberOfLines={2}>
                      {item.subtitle}
                    </Txt>
                  </View>
                  <Icon name="chevron" size={16} color="#94A3B8" />
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 14, 26, 0.42)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#F7F6F2',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: space.xl,
    paddingTop: 12,
    borderTopWidth: 1.5,
    borderColor: '#FFFFFF',
    shadowColor: '#070E1A',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 20,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginBottom: 14,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5EAE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E6EBE8',
    shadowColor: '#070E1A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  actionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
