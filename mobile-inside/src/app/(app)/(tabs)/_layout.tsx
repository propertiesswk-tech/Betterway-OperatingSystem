import { Tabs } from 'expo-router';
import { Platform, Text, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { useAuth } from '@/lib/auth';
import { font, useTheme } from '@/lib/theme';

function TabIcon({ name, color, badge }: { name: IconName; color: ColorValue; badge?: number }) {
  const t = useTheme();
  return (
    <View style={{ width: 30, height: 26, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={23} color={color} />
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: -4,
            right: -10,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 4,
            backgroundColor: t.danger,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#fff', fontFamily: font.bold, fontSize: 10 }}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function TabsLayout() {
  const t = useTheme();
  const { boot, hasPerm } = useAuth();
  const showCalls = hasPerm('tools.meetings_pbx_inside');
  const showLeads = hasPerm(['cases.crm_vault_assign', 'crm.leads_create_edit', 'crm.leads_view_all']);
  const showDesk = Boolean(boot?.permissions.advisor_desk ?? true) && hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.brand,
        tabBarInactiveTintColor: t.textFaint,
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 12 },
        tabBarStyle: {
          backgroundColor: t.surface,
          borderTopColor: t.border,
          height: Platform.OS === 'ios' ? 88 : 68,
          paddingTop: 8,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Chats',
          tabBarIcon: ({ color }) => <TabIcon name="inbox" color={color} badge={boot?.counts.unread_notifications} />,
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: 'Calls',
          href: showCalls ? undefined : null,
          tabBarIcon: ({ color }) => <TabIcon name="call" color={color} />,
        }}
      />
      <Tabs.Screen
        name="leads"
        options={{
          title: 'Leads',
          href: showLeads ? undefined : null,
          tabBarIcon: ({ color }) => <TabIcon name="leads" color={color} />,
        }}
      />
      <Tabs.Screen
        name="desk"
        options={{
          title: 'Desk',
          href: showDesk ? undefined : null,
          tabBarIcon: ({ color }) => <TabIcon name="desk" color={color} />,
        }}
      />
      <Tabs.Screen
        name="me"
        options={{ title: 'You', tabBarIcon: ({ color }) => <TabIcon name="me" color={color} /> }}
      />
    </Tabs>
  );
}
