import { router } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, ListRow, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { WARNING_ROLES, type WarningRecord } from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** HR, the office admin and owners: the full warning register and "Issue warning". Everyone else: only their own warnings (the API filters). */
export default function Warnings() {
  const t = useTheme();
  const { user } = useAuth();
  const owner = !!user && WARNING_ROLES.has(user.role);
  const { data, error, loading, refreshing, refresh, reload } = useApi<{ rows: WarningRecord[] }>('/office/warnings', { areas: ['office', 'hr'] });
  const rows = data?.rows ?? [];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      {owner ? <Button title="Issue warning" icon="flag" onPress={() => router.push('/office/warning')} /> : null}
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      {loading && !data ? <Skeleton height={160} /> : null}
      <Card padded={false}>
        {rows.length === 0 && data ? (
          <EmptyState icon="flag" title={owner ? 'No warnings issued' : 'You have no warnings on record'} />
        ) : (
          rows.map((w, i) => (
            <View key={w.id}>
              {i ? <Divider inset={space.lg} /> : null}
              <ListRow
                title={`${w.employeeName} · ${w.subject || w.category}`}
                subtitle={`${w.level} · ${w.refNo} · ${w.issuedDate}${w.status !== 'Open' ? ` · ${w.status}` : ''}`}
                right={<Badge label={w.acknowledged ? 'Acknowledged' : 'To acknowledge'} tone={w.acknowledged ? 'success' : 'warning'} />}
                onPress={() => router.push({ pathname: '/office/warning', params: { id: w.id } })}
              />
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}
