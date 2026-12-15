import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Avatar, Button, Card, Divider, ListRow, tap, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { DashboardOverview } from '@/lib/types';

/**
 * Pick people for a call. Without `callId`: start a new group call (video or voice).
 * With `callId`: add them to the call in progress (a 1:1 call becomes a group call).
 */
export default function CallPeople() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { callId, video, exclude } = useLocalSearchParams<{ callId?: string; video?: string; exclude?: string }>();
  const skip = new Set([user?.id, ...(exclude ? exclude.split(',') : [])]);
  const team = (useApi<DashboardOverview>('/dashboard/overview').data?.teamTaskSummary ?? []).filter((m) => !skip.has(m.userId));
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const adding = !!callId;
  const isVideo = video === '1';

  const toggle = (id: string) => {
    tap();
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const go = async () => {
    setBusy(true);
    try {
      if (adding) {
        await api('/calls', { body: { action: 'invite', callId, userIds: picked } });
        router.back();
      } else {
        const res = await api<{ call: { id: string } }>('/calls', {
          body: picked.length === 1 ? { action: 'start', calleeId: picked[0], video: isVideo } : { action: 'start', userIds: picked, video: isVideo },
        });
        router.replace({ pathname: '/call/[id]', params: { id: res.call.id } });
      }
    } catch (err) {
      warn();
      Alert.alert(adding ? 'Could not add' : 'Could not call', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const label = adding ? `Add ${picked.length || ''} to call`.replace('  ', ' ') : picked.length > 1 ? `Group ${isVideo ? 'video' : 'voice'} call (${picked.length + 1})` : `${isVideo ? 'Video' : 'Voice'} call`;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ title: adding ? 'Add people' : isVideo ? 'New video call' : 'New voice call' }} />
      <ScrollView contentContainerStyle={{ padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) + 112 }}>
        <Card padded={false}>
          {team.map((m, i) => {
            const on = picked.includes(m.userId);
            return (
              <View key={m.userId}>
                {i ? <Divider inset={68} /> : null}
                <ListRow
                  left={<Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={40} online={m.checkedInToday} />}
                  title={m.name}
                  subtitle={m.designation}
                  onPress={() => toggle(m.userId)}
                  chevron={false}
                  right={<Icon name={on ? 'checkCircle' : 'circle'} size={24} color={on ? t.brand : t.textFaint} />}
                />
              </View>
            );
          })}
        </Card>
        {!team.length ? (
          <Txt tone="muted" style={{ textAlign: 'center', marginTop: space.xl }}>
            Nobody else to add.
          </Txt>
        ) : null}
      </ScrollView>
      <View
        style={{
          position: 'absolute',
          left: space.xl,
          right: space.xl,
          bottom: Math.max(insets.bottom, space.lg) + 8,
        }}>
        <Button title={label} icon={adding ? 'personAdd' : isVideo ? 'video' : 'call'} onPress={go} loading={busy} disabled={!picked.length} />
      </View>
    </View>
  );
}
