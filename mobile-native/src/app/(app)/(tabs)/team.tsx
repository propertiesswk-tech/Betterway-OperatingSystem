import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { SirenFilterPills } from '@/components/siren-ui';
import { Avatar, Badge, Card, EmptyState, ErrorBanner, ProgressBar, Row, ScreenHeader, Skeleton, Txt } from '@/components/ui';
import { fontFor, space, useTheme } from '@/lib/theme';
import { useDashboardOverview } from '@/lib/use-dashboard';

type TeamFilter = 'all' | 'office' | 'critical';

export default function Team() {
  const t = useTheme();
  const [filter, setFilter] = useState<TeamFilter>('all');
  const { data, error, loading, refreshing, refresh, reload } = useDashboardOverview(60_000);

  const sortedTeam = useMemo(
    () =>
      [...(data?.teamTaskSummary ?? [])].sort(
        (a, b) => Number(b.checkedInToday) - Number(a.checkedInToday) || b.criticalCount - a.criticalCount,
      ),
    [data?.teamTaskSummary],
  );

  const inOffice = sortedTeam.filter((m) => m.checkedInToday);
  const withCritical = sortedTeam.filter((m) => m.criticalCount > 0);
  const filtered =
    filter === 'office' ? inOffice : filter === 'critical' ? withCritical : sortedTeam;

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={filtered}
      keyExtractor={(m) => m.userId}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} />}
      contentContainerStyle={{ paddingBottom: 130 }}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      ListEmptyComponent={
        loading ? undefined : (
          <EmptyState
            icon="team"
            title={filter === 'all' ? 'No team members loaded' : 'No matching team members'}
            body={filter !== 'all' ? 'Switch back to All Team to view everyone.' : undefined}
          />
        )
      }
      ListHeaderComponent={
        <View>
          <ScreenHeader subtitle={`${inOffice.length} of ${sortedTeam.length} in office today`} title="Team" />
          <View style={{ paddingHorizontal: space.xl, gap: space.md, marginBottom: space.md }}>
            <SirenFilterPills
              items={[
                { key: 'all', label: 'All Team', count: sortedTeam.length },
                { key: 'office', label: 'In Office', count: inOffice.length },
                { key: 'critical', label: 'Critical Tasks', count: withCritical.length },
              ]}
              selectedKey={filter}
              onSelect={(k) => setFilter(k as TeamFilter)}
            />
            {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
            {loading && !data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} height={96} />) : null}
          </View>
        </View>
      }
      renderItem={({ item: m }) => {
        const total = m.openCount + m.doneCount;
        return (
          <View style={{ paddingHorizontal: space.xl }}>
            <Card
              style={{ borderRadius: 24, padding: 18 }}
              onPress={() => router.push({ pathname: '/staff/[id]', params: { id: m.userId } })}>
              <Row style={{ alignItems: 'center' }}>
                <View style={styles.avatarRing}>
                  <Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={48} online={m.checkedInToday} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                    <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 16 }}>
                      {m.name}
                    </Txt>
                    {m.criticalCount ? <Badge label={`${m.criticalCount} critical`} tone="danger" /> : null}
                  </Row>
                  <Txt variant="caption" tone="muted" numberOfLines={1}>
                    {m.designation}
                  </Txt>
                  <View style={{ marginTop: 4 }}>
                    <ProgressBar value={total ? m.doneCount / total : 0} color={t.success} />
                  </View>
                </View>
              </Row>

              <View style={styles.metaRow}>
                <View style={styles.metaPill}>
                  <Txt style={styles.metaPillText}>{m.checkedInToday ? 'Checked In · HQ' : 'Away / Field'}</Txt>
                </View>
                <View style={styles.metaPill}>
                  <Txt style={styles.metaPillText}>{m.openCount} Open</Txt>
                </View>
                <View style={styles.metaPill}>
                  <Txt style={styles.metaPillText}>{m.doneCount} Done</Txt>
                </View>
              </View>
            </Card>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  avatarRing: {
    padding: 2,
    borderRadius: 27,
    borderWidth: 1.5,
    borderColor: '#D8EBE4',
    backgroundColor: '#FFFFFF',
  },
  metaRow: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  metaPill: {
    backgroundColor: '#F2F6F4',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#E3ECE8',
  },
  metaPillText: {
    fontFamily: fontFor(600),
    fontSize: 12,
    color: '#234239',
  },
});
