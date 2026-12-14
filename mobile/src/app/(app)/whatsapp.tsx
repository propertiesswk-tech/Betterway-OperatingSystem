import { router } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { Avatar, Badge, EmptyState, ErrorBanner, ListRow, Skeleton } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { useLive } from '@/lib/live';
import { space, useTheme } from '@/lib/theme';
import type { ExternalThread } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function WhatsAppLines() {
  const t = useTheme();
  const { data, error, loading, refreshing, refresh, reload } = useApi<{ threads: ExternalThread[] }>('/external-lines', { pollMs: 10_000 });
  useLive(useCallback((e) => { if (e.event === 'data' || e.event === 'chat') reload(); }, [reload]));
  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={data?.threads ?? []}
      keyExtractor={(x) => x.phoneKey}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
      contentContainerStyle={{ paddingBottom: 80 }}
      ListHeaderComponent={
        <View style={{ padding: space.xl, gap: space.sm }}>
          {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
          {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={64} />) : null}
        </View>
      }
      ListEmptyComponent={!loading && !error ? <EmptyState icon="chat" title="No client chats yet" body="Client WhatsApp and SMS messages appear here as soon as they arrive." /> : undefined}
      renderItem={({ item }) => (
        <ListRow
          left={<Avatar name={item.displayName} size={44} />}
          title={item.displayName}
          subtitle={item.lastMessagePreview}
          right={<View style={{ alignItems: 'flex-end', gap: 4 }}>{item.unreadCount ? <Badge label={String(item.unreadCount)} tone="success" /> : null}</View>}
          onPress={() => router.push({ pathname: '/wa/[key]', params: { key: item.phoneKey, name: item.displayName } })}
        />
      )}
    />
  );
}
