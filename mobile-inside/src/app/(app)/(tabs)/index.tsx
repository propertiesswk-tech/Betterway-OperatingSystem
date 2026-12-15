import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Divider, Empty, ErrorNote, Header, HeaderButton, ListRow, Loading, Pill, Screen, SearchBar, Segmented, tap } from '@/components/ui';
import { timeShort } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { Brand, space, useTheme } from '@/lib/theme';
import type { ChatThread, VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Tab = 'team' | 'whatsapp';

export default function Chats() {
  const t = useTheme();
  const live = useLiveConnected();
  const [tab, setTab] = useState<Tab>('team');
  const [q, setQ] = useState('');
  const threadsRes = useApi<{ ok?: boolean; threads: ChatThread[] }>('/api/chat/threads', { pollMs: live ? 0 : 15_000 });
  const vaultRes = useApi<{ ok?: boolean; leads: VaultLead[] }>(tab === 'whatsapp' ? '/api/crm-vault/leads' : null, {
    pollMs: live ? 60_000 : 25_000,
  });

  useLive((e) => {
    if (e.event === 'chat') void threadsRes.reload();
    if ((e.event === 'notification' || e.event === 'notify') && tab === 'whatsapp') void vaultRes.reload();
  });

  const allThreads = threadsRes.data?.threads ?? [];
  const teamRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return allThreads.filter(
      (r) => !r.archived && (!s || `${r.title} ${r.description ?? ''}`.toLowerCase().includes(s)),
    );
  }, [allThreads, q]);

  const waLeads = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (vaultRes.data?.leads ?? []).filter(
      (l) => !s || `${l.vaultRef} ${l.clientName} ${l.communityArea} ${l.mortgagePurpose}`.toLowerCase().includes(s),
    );
  }, [vaultRes.data, q]);

  return (
    <Screen>
      <Header
        title="Chats"
        subtitle={live ? 'Live · Betterway OS' : 'Connecting…'}
        right={<HeaderButton icon="plus" label="New chat" onPress={() => router.push('/new-chat')} />}
      />
      <View style={{ padding: space.lg, gap: space.md, backgroundColor: t.bg }}>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'team', label: 'Team', count: teamRows.length || undefined },
            { value: 'whatsapp', label: 'WhatsApp' },
          ]}
        />
        <SearchBar value={q} onChangeText={setQ} placeholder={tab === 'team' ? 'Search team chats' : 'Search client WhatsApp'} />
      </View>

      {tab === 'team' ? (
        threadsRes.loading ? (
          <Loading />
        ) : threadsRes.error && !threadsRes.data ? (
          <ErrorNote text={threadsRes.error} onRetry={() => void threadsRes.reload()} />
        ) : (
          <FlatList
            data={teamRows}
            keyExtractor={(r) => String(r.id)}
            ItemSeparatorComponent={() => <Divider />}
            refreshControl={<RefreshControl refreshing={threadsRes.refreshing} onRefresh={threadsRes.refresh} />}
            contentContainerStyle={{ paddingBottom: 100 }}
            ListEmptyComponent={
              <Empty
                icon="inbox"
                title="No team chats yet"
                body="Start a 1:1 or group conversation with Betterway colleagues."
              />
            }
            renderItem={({ item }) => (
              <ListRow
                title={item.title || 'Mortgage Team Chat'}
                subtitle={item.description || (item.kind === 'dm' ? 'Direct message' : item.kind === 'channel' ? 'Channel' : 'Group chat')}
                meta={timeShort(item.created_at)}
                left={<Avatar name={item.title || 'BW'} tone={item.kind === 'group' ? Brand.midnight : undefined} />}
                right={
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    {item.muted ? <Icon name="bellOff" size={14} color={t.textFaint} /> : null}
                    {item.pinned ? <Icon name="pin" size={14} color={Brand.gold} /> : null}
                    <Pill label={item.kind === 'dm' ? '1:1' : item.kind === 'channel' ? 'Channel' : 'Group'} />
                  </View>
                }
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: String(item.id), title: item.title } })}
              />
            )}
          />
        )
      ) : vaultRes.loading ? (
        <Loading />
      ) : vaultRes.error && !vaultRes.data ? (
        <ErrorNote text={vaultRes.error} onRetry={() => void vaultRes.reload()} />
      ) : (
        <FlatList
          data={waLeads}
          keyExtractor={(r) => String(r.id)}
          ItemSeparatorComponent={() => <Divider />}
          refreshControl={<RefreshControl refreshing={vaultRes.refreshing} onRefresh={vaultRes.refresh} />}
          contentContainerStyle={{ paddingBottom: 80 }}
          ListEmptyComponent={
            <Empty
              icon="chat"
              title="No WhatsApp conversations"
              body="Assigned Client Vault leads ready for masked WhatsApp outreach appear here."
            />
          }
          renderItem={({ item }) => (
            <ListRow
              title={`${item.vaultRef} · ${item.communityArea || item.mortgagePurpose}`}
              subtitle={item.advisorBrief || `Masked WhatsApp (${item.phone})`}
              meta={item.lastContactedAt ? timeShort(item.lastContactedAt) : 'Vault'}
              left={<Avatar name={item.vaultRef.replace(/\W/g, '') || 'WA'} tone={t.whatsapp} />}
              right={<Icon name="shield" size={15} color={t.brand} />}
              onPress={() =>
                router.push({
                  pathname: '/wa/[waId]',
                  params: { waId: `vault:${item.id}`, name: `${item.vaultRef} · ${item.communityArea || 'Client'}` },
                })
              }
            />
          )}
        />
      )}

      {tab === 'team' ? (
        <Pressable
          accessibilityLabel="New chat"
          onPress={() => {
            tap();
            router.push('/new-chat');
          }}
          style={({ pressed }) => ({
            position: 'absolute',
            right: 20,
            bottom: 24,
            width: 60,
            height: 60,
            borderRadius: 20,
            backgroundColor: t.brand,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.85 : 1,
            elevation: 4,
            shadowColor: '#000',
            shadowOpacity: 0.2,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 },
          })}
        >
          <Icon name="note" size={24} color={t.onBrand} />
        </Pressable>
      ) : null}
    </Screen>
  );
}
