import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Avatar, Button, Divider, Empty, ErrorNote, Header, ListRow, Loading, SearchBar, tap } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { startTeamCall } from '@/lib/calls/actions';
import { space, useTheme } from '@/lib/theme';
import type { TeamMember } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function CallPeople() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { boot } = useAuth();
  const { callId, video, exclude } = useLocalSearchParams<{ callId?: string; video?: string; exclude?: string }>();
  const team = useApi<{ ok?: boolean; members: TeamMember[] }>('/api/team');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const isVideo = video === '1';
  const adding = Boolean(callId);

  const rows = useMemo(() => {
    const skip = new Set([String(boot?.user.id ?? ''), ...(exclude ? exclude.split(',') : [])]);
    const s = q.trim().toLowerCase();
    return (team.data?.members ?? []).filter(
      (p) => !skip.has(String(p.id)) && (!s || `${p.name} ${p.designation ?? ''}`.toLowerCase().includes(s)),
    );
  }, [team.data, q, boot?.user.id, exclude]);

  const toggle = (id: number) => {
    tap();
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const go = async () => {
    if (!picked.length) return;
    setBusy(true);
    try {
      if (adding && callId) {
        await apiPost('/api/v1/calls', { action: 'invite', callId, userIds: picked });
        router.back();
        return;
      }
      const names = rows
        .filter((r) => picked.includes(r.id))
        .map((r) => r.name.split(' ')[0])
        .slice(0, 3)
        .join(', ');
      router.back();
      await startTeamCall(
        picked.length === 1 ? { calleeId: picked[0], title: names } : { userIds: picked, title: `Group · ${names}` },
        isVideo,
      );
    } catch (e) {
      Alert.alert(adding ? 'Could not add to call' : 'Could not start call', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const label = !picked.length
    ? 'Choose who to call'
    : adding
      ? `Ring ${picked.length} colleague${picked.length > 1 ? 's' : ''}`
      : picked.length > 1
        ? `Group ${isVideo ? 'video' : 'voice'} call (${picked.length + 1} people)`
        : `${isVideo ? 'Video' : 'Voice'} call`;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header
        title={adding ? 'Add colleagues to call' : isVideo ? 'New video call' : 'New voice call'}
        subtitle="Select one or more Betterway colleagues"
        onBack={() => router.back()}
      />
      <View style={{ padding: space.lg }}>
        <SearchBar value={q} onChangeText={setQ} placeholder="Search Betterway team" />
      </View>
      <View style={{ flex: 1 }}>
        {team.loading ? (
          <Loading />
        ) : team.error && !team.data ? (
          <ErrorNote text={team.error} onRetry={() => void team.reload()} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(p) => String(p.id)}
            ItemSeparatorComponent={() => <Divider />}
            contentContainerStyle={{ paddingBottom: space.md }}
            ListEmptyComponent={<Empty icon="team" title={q ? 'No colleagues found' : 'No colleagues available'} />}
            renderItem={({ item }) => {
              const on = picked.includes(item.id);
              return (
                <ListRow
                  title={item.name}
                  subtitle={item.designation || 'Betterway Mortgages'}
                  left={<Avatar name={item.name} userId={item.id} />}
                  right={<Icon name={on ? 'checkCircle' : 'circle'} size={24} color={on ? t.brand : t.textFaint} />}
                  onPress={() => toggle(item.id)}
                />
              );
            }}
          />
        )}
      </View>
      <View
        style={{
          paddingHorizontal: space.lg,
          paddingTop: space.md,
          paddingBottom: Math.max(space.lg, insets.bottom + space.md),
          backgroundColor: t.bg,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: t.border,
        }}
      >
        <Button label={label} icon={adding ? 'personAdd' : isVideo ? 'video' : 'call'} loading={busy} disabled={!picked.length} onPress={() => void go()} />
      </View>
    </View>
  );
}
