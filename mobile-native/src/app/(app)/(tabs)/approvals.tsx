import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import type { IconName } from '@/components/icon';
import { Badge, Card, Chip, EmptyState, ErrorBanner, IconBubble, Row, ScreenHeader, Skeleton, Txt } from '@/components/ui';
import { aed, humanize, timeAgo } from '@/lib/format';
import { Brand, space, useTheme } from '@/lib/theme';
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
  seal: 'doc',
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
  }>('/api/decisions', { pollMs: 30_000 });

  const all = data?.decisions ?? [];
  const open = all.filter(isDecisionPending);
  const list = filter === 'open' ? open : all.filter((a) => !isDecisionPending(a));

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={loading && !data ? [] : list}
      keyExtractor={(a) => `${a.kind}:${String(a.id)}`}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
      ListHeaderComponent={
        <View>
          <ScreenHeader subtitle="Owner desk" title="Approvals" />
          <View style={{ paddingHorizontal: space.xl, gap: space.md, marginBottom: space.md }}>
            {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
            <Row style={{ gap: space.sm }}>
              <Chip label="Waiting" count={open.length} selected={filter === 'open'} onPress={() => setFilter('open')} />
              <Chip label="Decided" selected={filter === 'done'} onPress={() => setFilter('done')} />
            </Row>
            {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={96} />) : null}
          </View>
        </View>
      }
      contentContainerStyle={{ paddingBottom: 120 }}
      ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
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
        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <Card
              onPress={() =>
                router.push({ pathname: '/approval/[id]', params: { id: String(a.id), kind: a.kind } })
              }>
              <Row style={{ alignItems: 'flex-start' }}>
                <IconBubble name={iconName} color={a.kind === 'delete' ? t.danger : Brand.gold} size={40} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                    <Txt variant="label" tone="faint">
                      {a.kind_label || humanize(a.kind)}
                    </Txt>
                    {a.approval_mode === '2_OF_2' ? <Badge label="2-of-2 Dual Owner" tone="gold" /> : null}
                  </Row>
                  <Txt variant="bodyStrong" numberOfLines={2}>
                    {a.title}
                  </Txt>
                  {a.detail ? (
                    <Txt variant="caption" tone="muted" numberOfLines={2}>
                      {a.detail}
                    </Txt>
                  ) : null}
                  <Row style={{ gap: 8, marginTop: 4, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Row style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {Number(a.amount_aed) > 0 ? (
                        <Txt variant="bodyStrong" tone="accent" numberOfLines={1} style={{ flexShrink: 0 }}>
                          {aed(Number(a.amount_aed), false)}
                        </Txt>
                      ) : null}
                      {a.requested_at ? (
                        <Txt variant="caption" tone="faint">
                          {timeAgo(a.requested_at)}
                        </Txt>
                      ) : null}
                    </Row>
                    <Badge
                      label={needsSecondOwner ? 'Needs 2nd owner' : humanize(a.status)}
                      tone={
                        /approved/i.test(a.status) && !needsSecondOwner
                          ? 'success'
                          : /rejected/i.test(a.status)
                            ? 'danger'
                            : 'warning'
                      }
                    />
                  </Row>
                </View>
              </Row>
            </Card>
          </View>
        );
      }}
    />
  );
}
