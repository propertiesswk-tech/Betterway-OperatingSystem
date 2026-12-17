import { router, Tabs } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { SirenFloatingDock, type SirenDockTab } from '@/components/siren-ui';
import { Sheet, tap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { Brand, font, space } from '@/lib/theme';

function QuickActionRow({
  icon,
  tone,
  title,
  subtitle,
  onPress,
}: {
  icon: IconName;
  tone: string;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: 16,
        borderRadius: 22,
        backgroundColor: pressed ? '#F2F6F4' : '#FFFFFF',
        borderWidth: 1,
        borderColor: '#E6ECE9',
        shadowColor: '#070E1A',
        shadowOpacity: 0.05,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 2,
      })}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: 15,
          backgroundColor: `${tone}18`,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={22} color={tone} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: font.bold, fontSize: 15.5, color: '#070E1A' }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 12.5, color: '#5A6676' }}>
          {subtitle}
        </Text>
      </View>
      <Icon name="chevron" size={18} color="#7B8798" />
    </Pressable>
  );
}

export default function TabsLayout() {
  const { boot, hasPerm } = useAuth();
  const [quickOpen, setQuickOpen] = useState(false);

  const showCalls = hasPerm('tools.meetings_pbx_inside');
  const showLeads = hasPerm(['cases.crm_vault_assign', 'crm.leads_create_edit', 'crm.leads_view_all']);
  const showDesk = Boolean(boot?.permissions.advisor_desk ?? true) && hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']);

  const leftSecond: SirenDockTab | null = showCalls
    ? { key: 'calls', label: 'Calls', icon: 'call' }
    : showDesk
      ? { key: 'desk', label: 'Desk', icon: 'desk' }
      : null;

  const rightFirst: SirenDockTab | null = showLeads
    ? { key: 'leads', label: 'Vault', icon: 'shield' }
    : showDesk && leftSecond?.key !== 'desk'
      ? { key: 'desk', label: 'Desk', icon: 'desk' }
      : null;

  const leftTabs: readonly SirenDockTab[] = [
    {
      key: 'index',
      label: 'Chats',
      icon: 'inbox',
      badge: boot?.counts.unread_notifications,
    },
    ...(leftSecond ? [leftSecond] : []),
  ];

  const rightTabs: readonly SirenDockTab[] = [
    ...(rightFirst ? [rightFirst] : []),
    {
      key: 'me',
      label: 'You',
      icon: 'me',
    },
  ];

  return (
    <>
      <Tabs
        screenOptions={{ headerShown: false }}
        tabBar={(props) => {
          const activeRoute = props.state.routes[props.state.index]?.name ?? 'index';
          return (
            <SirenFloatingDock
              leftTabs={leftTabs}
              rightTabs={rightTabs}
              activeKey={activeRoute}
              orbIcon="dialpad"
              orbLabel="Betterway Quick Connect"
              onPressOrb={() => setQuickOpen(true)}
              onSelectTab={(key) => {
                const target = props.state.routes.find((r) => r.name === key);
                if (!target) return;
                const ev = props.navigation.emit({
                  type: 'tabPress',
                  target: target.key,
                  canPreventDefault: true,
                });
                if (activeRoute !== key && !ev.defaultPrevented) {
                  props.navigation.navigate(key);
                }
              }}
            />
          );
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Chats' }} />
        <Tabs.Screen name="calls" options={{ title: 'Calls', href: showCalls ? undefined : null }} />
        <Tabs.Screen name="leads" options={{ title: 'Vault', href: showLeads ? undefined : null }} />
        <Tabs.Screen name="desk" options={{ title: 'Desk', href: showDesk ? undefined : null }} />
        <Tabs.Screen name="me" options={{ title: 'You' }} />
      </Tabs>

      <Sheet visible={quickOpen} onClose={() => setQuickOpen(false)} title="Betterway Quick Connect">
        {showCalls ? (
          <>
            <QuickActionRow
              icon="call"
              tone="#0E6954"
              title="Start LiveKit Voice Call"
              subtitle="1:1 or group HD voice call with colleagues"
              onPress={() => {
                setQuickOpen(false);
                router.push({ pathname: '/call-people', params: { video: '0' } });
              }}
            />
            <QuickActionRow
              icon="video"
              tone={Brand.midnight}
              title="Start LiveKit HD Video Call"
              subtitle="Instant encrypted team video meeting room"
              onPress={() => {
                setQuickOpen(false);
                router.push({ pathname: '/call-people', params: { video: '1' } });
              }}
            />
          </>
        ) : null}
        {showDesk ? (
          <QuickActionRow
            icon="desk"
            tone={Brand.gold}
            title="Open Advisor Desk"
            subtitle="Cases, bank logins, valuations & NOC milestones"
            onPress={() => {
              setQuickOpen(false);
              router.navigate('/desk');
            }}
          />
        ) : null}
        <QuickActionRow
          icon="note"
          tone="#0E6954"
          title="New Team Chat"
          subtitle="Start a direct message or advisory group thread"
          onPress={() => {
            setQuickOpen(false);
            router.push('/new-chat');
          }}
        />
      </Sheet>
    </>
  );
}
