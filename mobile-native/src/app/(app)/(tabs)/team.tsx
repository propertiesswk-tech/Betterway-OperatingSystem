import { router } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';

import { Avatar, Badge, Card, ErrorBanner, ProgressBar, Row, ScreenHeader, Skeleton, Txt } from '@/components/ui';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { DashboardOverview } from '@/lib/types';

export default function Team() {
  const t = useTheme();
  const { data, error, loading, refreshing, refresh, reload } = useApi<DashboardOverview>('/dashboard/overview', { pollMs: 60_000 });
  const team = [...(data?.teamTaskSummary ?? [])].sort((a, b) => Number(b.checkedInToday) - Number(a.checkedInToday) || b.criticalCount - a.criticalCount);
  const inOffice = team.filter((m) => m.checkedInToday).length;

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={team}
      keyExtractor={(m) => m.userId}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
      contentContainerStyle={{ paddingBottom: 120 }}
      ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
      ListHeaderComponent={
        <View>
          <ScreenHeader subtitle={`${inOffice} of ${team.length} in office today`} title="Team" />
          <View style={{ paddingHorizontal: space.xl, marginBottom: space.md }}>
            {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
            {loading && !data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} height={76} style={{ marginBottom: space.sm }} />) : null}
          </View>
        </View>
      }
      renderItem={({ item: m }) => {
        const total = m.openCount + m.doneCount;
        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <Card onPress={() => router.push({ pathname: '/staff/[id]', params: { id: m.userId } })}>
              <Row>
                <Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={48} online={m.checkedInToday} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                    <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                      {m.name}
                    </Txt>
                    {m.criticalCount ? <Badge label={`${m.criticalCount} critical`} tone="danger" /> : null}
                  </Row>
                  <Txt variant="caption" tone="muted" numberOfLines={1}>
                    {m.designation} · {m.checkedInToday ? 'In office' : 'Not checked in'}
                  </Txt>
                  <Row style={{ gap: space.sm }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ProgressBar value={total ? m.doneCount / total : 0} color={t.success} />
                    </View>
                    <Txt variant="caption" tone="faint" style={{ flexShrink: 0 }}>
                      {m.openCount} open
                    </Txt>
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
