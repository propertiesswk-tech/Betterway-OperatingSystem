import { router } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { Avatar, Badge, EmptyState, ErrorBanner, ListRow, Skeleton } from '@/components/ui';
import { useLive } from '@/lib/live';
import { space, useTheme } from '@/lib/theme';
import type { VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function Leads() {
  const t = useTheme();
  const { data, error, loading, refreshing, refresh, reload } = useApi<{ leads: VaultLead[] }>('/inside/lead-vault', { pollMs: 30_000 });
  useLive(useCallback((e) => { if (e.event === 'data') reload(); }, [reload]));
  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={data?.leads ?? []}
      keyExtractor={(l) => l.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
      contentContainerStyle={{ paddingBottom: 80 }}
      ListHeaderComponent={
        <View style={{ padding: space.xl, gap: space.sm }}>
          {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
          {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={64} />) : null}
        </View>
      }
      ListEmptyComponent={!loading && !error ? <EmptyState icon="team" title="No leads assigned yet" body="Leads your manager assigns to you appear here." /> : undefined}
      renderItem={({ item }) => (
        <ListRow
          left={<Avatar name={item.displayName} size={44} />}
          title={item.displayName}
          subtitle={`${item.vaultCode} · ${item.stage} · ${item.revealed ? item.revealedPhone : item.phoneDisplay}`}
          right={<Badge label={item.revealed ? 'Visible' : 'Hidden'} tone={item.revealed ? 'success' : 'neutral'} />}
          onPress={() => router.push({ pathname: '/lead/[id]', params: { id: item.id } })}
        />
      )}
    />
  );
}
