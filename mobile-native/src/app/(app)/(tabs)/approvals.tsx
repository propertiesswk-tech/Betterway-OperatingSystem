import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import type { IconName } from '@/components/icon';
import { SirenActivityCard, SirenFilterPills } from '@/components/siren-ui';
import { EmptyState, ErrorBanner, ScreenHeader, Skeleton } from '@/components/ui';
import { aed, humanize, timeAgo } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

export interface OwnerDecisionItem {
  kind: 'owner_approval' | 'seal' | 'withdrawal' | 'delete' | 'master_log' | 'payout';
  id: number | string;
  approval_id?: number | null;
  kind_label: string;
  approval_mode: '1_OF_2' | '2_OF_2';
  status: string;
  title: string;
  detail: string;
  requested_by: string | null;
  requested_at: string | null;
  amount_aed: number | null;
  open_link?: string;
}

const KIND_ICON: Record<string, IconName> = {
  owner_approval: 'approvals',
  seal: 'shield',
  withdrawal: 'warning',
  delete: 'trash',
  master_log: 'note',
  payout: 'money',
};

function isDecisionPending(d: OwnerDecisionItem): boolean {
  return !/^(approved|rejected|restored)/i.test(String(d.status || ''));
}

type Filter = 'open' | 'done';

export default function Approvals() {
  const t = useTheme();
  const [filter, setFilter] = useState<Filter>('open');
  const { data, error, loading, refreshing, refresh, reload } = useApi<{
    ok?: boolean;
    count?: number;
    decisions: OwnerDecisionItem[];
  }>('/api/decisions', { pollMs: 60_000, areas: ['approvals'] });

  const all = data?.decisions ?? [];
  const open = all.filter(isDecisionPending);
  const decided = all.filter((a) => !isDecisionPending(a));
  const list = filter === 'open' ? open : decided;

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={loading && !data ? [] : list}
      keyExtractor={(a) => `${a.kind}:${String(a.id)}`}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} />}
      ListHeaderComponent={
        <View>
          <ScreenHeader subtitle="Co-Owner Governance" title="Approvals" />
          <View style={{ paddingHorizontal: space.xl, gap: space.md, marginBottom: space.md }}>
            {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
            <SirenFilterPills
              items={[
                { key: 'open', label: 'Waiting', count: open.length },
                { key: 'done', label: 'Decided', count: decided.length },
              ]}
              selectedKey={filter}
              onSelect={(k) => setFilter(k as Filter)}
            />
            {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={116} />) : null}
          </View>
        </View>
      }
      contentContainerStyle={{ paddingBottom: 130 }}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      ListEmptyComponent={
        loading ? undefined : (
          <EmptyState
            icon="approvals"
            title={filter === 'open' ? 'Nothing waiting on you' : 'No decided items in queue'}
            body={
              filter === 'open'
                ? 'Payouts, corporate seals, master log changes, withdrawals and 2-of-2 deletions appear here.'
                : undefined
            }
          />
        )
      }
      renderItem={({ item: a }) => {
        const iconName: IconName = KIND_ICON[a.kind] ?? 'approvals';
        const needsSecondOwner = /owner.?1.?approved|second owner/i.test(String(a.status || ''));
        const accent = a.kind === 'delete' ? t.danger : a.approval_mode === '2_OF_2' ? '#D7B158' : '#0E6954';
        const subtitleParts = [
          Number(a.amount_aed) > 0 ? aed(Number(a.amount_aed), false) : null,
          a.detail || null,
        ].filter(Boolean);

        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <SirenActivityCard
              icon={iconName}
              accentColor={accent}
              eyebrow={a.kind_label || humanize(a.kind)}
              rightLabel={a.requested_at ? timeAgo(a.requested_at) : undefined}
              headline={a.title}
              subtitle={subtitleParts.join(' · ') || 'Co-Owner review required'}
              tags={[
                a.approval_mode === '2_OF_2' ? '2-of-2 Dual Owner' : '1-of-2 Co-Owner',
                needsSecondOwner ? 'Needs 2nd Owner' : humanize(a.status),
                a.requested_by ? `By ${a.requested_by}` : 'Betterway OS',
              ]}
              bookmarked={isDecisionPending(a)}
              onPress={() =>
                router.push({ pathname: '/approval/[id]', params: { id: String(a.id), kind: a.kind } })
              }
            />
          </View>
        );
      }}
    />
  );
}
