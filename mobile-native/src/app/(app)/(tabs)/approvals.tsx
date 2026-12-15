import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { Badge, Card, Chip, EmptyState, ErrorBanner, IconBubble, Row, ScreenHeader, Skeleton, Txt } from '@/components/ui';
import { APPROVAL_KIND, isOpen, waitingOnCoOwner } from '@/lib/approvals';
import { useAuth } from '@/lib/auth';
import { aed, humanize, timeAgo } from '@/lib/format';
import { Brand, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { Approval } from '@/lib/types';

type Filter = 'open' | 'done';

export default function Approvals() {
  const t = useTheme();
  const { user } = useAuth();
  const [filter, setFilter] = useState<Filter>('open');
  const { data, error, loading, refreshing, refresh, reload } = useApi<{ approvals: Approval[] }>('/approvals', { pollMs: 30_000 });
  const all = data?.approvals ?? [];
  const open = all.filter(isOpen);
  const list = filter === 'open' ? open : all.filter((a) => !isOpen(a));

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={loading && !data ? [] : list}
      keyExtractor={(a) => a.id}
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
          <EmptyState icon="approvals" title={filter === 'open' ? 'Nothing waiting on you' : 'No decisions yet'} body={filter === 'open' ? 'Payouts, seals, leave and deletes that need an owner appear here.' : undefined} />
        )
      }
      renderItem={({ item: a }) => {
        const kind = APPROVAL_KIND[a.approval_kind] ?? { label: humanize(a.approval_kind), icon: 'note' as const };
        const waiting = waitingOnCoOwner(a, user?.id);
        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <Card onPress={() => router.push({ pathname: '/approval/[id]', params: { id: a.id } })}>
              <Row style={{ alignItems: 'flex-start' }}>
                <IconBubble name={kind.icon} color={a.approval_kind === 'DELETE_PURGE' ? t.danger : Brand.gold} size={40} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                    <Txt variant="label" tone="faint">
                      {kind.label}
                    </Txt>
                    {a.approval_mode === '2_OF_2' ? <Badge label="2 owners" tone="gold" /> : null}
                  </Row>
                  <Txt variant="bodyStrong" numberOfLines={2}>
                    {a.title}
                  </Txt>
                  {a.summary ? (
                    <Txt variant="caption" tone="muted" numberOfLines={2}>
                      {a.summary}
                    </Txt>
                  ) : null}
                  <Row style={{ gap: 8, marginTop: 4, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Row style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {Number(a.amount_aed) > 0 ? <Txt variant="bodyStrong" tone="accent" numberOfLines={1} style={{ flexShrink: 0 }}>{aed(a.amount_aed, false)}</Txt> : null}
                      <Txt variant="caption" tone="faint">
                        {timeAgo(a.created_at)}
                      </Txt>
                    </Row>
                    <Badge
                      label={waiting ? 'Waiting co-owner' : a.status === 'OWNER_1_APPROVED' ? 'Needs 2nd owner' : humanize(a.status)}
                      tone={a.status === 'APPROVED' ? 'success' : a.status === 'REJECTED' ? 'danger' : waiting ? 'neutral' : 'warning'}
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
