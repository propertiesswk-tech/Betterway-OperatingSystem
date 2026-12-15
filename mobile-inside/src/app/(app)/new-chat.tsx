import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, View } from 'react-native';

import { Avatar, Divider, Empty, ErrorNote, Header, ListRow, Loading, SearchBar } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { space, useTheme } from '@/lib/theme';
import type { ChatThread, TeamMember } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function NewChat() {
  const t = useTheme();
  const { boot } = useAuth();
  const myId = boot?.user.id;
  const team = useApi<{ ok?: boolean; members: TeamMember[] }>('/api/team');
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (team.data?.members ?? []).filter(
      (p) => p.id !== myId && (!s || `${p.name} ${p.designation ?? ''} ${p.email}`.toLowerCase().includes(s)),
    );
  }, [team.data, myId, q]);

  const open = async (p: TeamMember) => {
    try {
      const r = await apiPost<{ ok: boolean; thread: ChatThread }>('/api/chat/threads', {
        title: p.name,
        kind: 'dm',
        memberIds: [p.id],
      });
      router.replace({ pathname: '/chat/[id]', params: { id: String(r.thread.id), title: p.name } });
    } catch (e) {
      Alert.alert('Could not open chat', errorText(e));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header title="New chat" subtitle={`${rows.length} Betterway colleagues`} onBack={() => router.back()} />
      <View style={{ padding: space.lg }}>
        <SearchBar value={q} onChangeText={setQ} placeholder="Search Betterway team" />
      </View>
      {team.loading ? (
        <Loading />
      ) : team.error && !team.data ? (
        <ErrorNote text={team.error} onRetry={() => void team.reload()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(p) => String(p.id)}
          ItemSeparatorComponent={() => <Divider />}
          ListEmptyComponent={<Empty icon="team" title="No colleagues found" />}
          renderItem={({ item }) => (
            <ListRow
              title={item.name}
              subtitle={item.designation || 'Betterway Mortgages'}
              left={<Avatar name={item.name} />}
              onPress={() => void open(item)}
            />
          )}
        />
      )}
    </View>
  );
}
