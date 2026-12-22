import { router } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, KpiTile, ListRow, Row, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed } from '@/lib/format';
import { ADMIN_ROLES, commissionFigures, type AgentCommission } from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** Agent commissions with payment records. Owner / Office Admin see all; staff see only their own (the API filters). */
export default function Commissions() {
  const t = useTheme();
  const { user } = useAuth();
  const admin = !!user && ADMIN_ROLES.has(user.role);
  const { data, error, loading, refreshing, refresh, reload } = useApi<{ rows: AgentCommission[] }>('/office/commissions', { areas: ['office', 'finance'] });
  const rows = data?.rows ?? [];
  const sum = rows.reduce(
    (a, r) => {
      const f = commissionFigures(r);
      return { gross: a.gross + f.gross, paid: a.paid + f.paid, balance: a.balance + f.balance };
    },
    { gross: 0, paid: 0, balance: 0 },
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      {admin ? <Button title="New commission" icon="plus" onPress={() => router.push('/office/commission')} /> : null}
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      <Row style={{ gap: space.md }}>
        <View style={{ flex: 1 }}>
          <KpiTile icon="money" label="Paid out" value={aed(sum.paid)} tone={t.success} />
        </View>
        <View style={{ flex: 1 }}>
          <KpiTile icon="clock" label="Balance to pay" value={aed(sum.balance)} tone={t.accent} />
        </View>
      </Row>
      {loading && !data ? <Skeleton height={200} /> : null}
      <Card padded={false}>
        {rows.length === 0 && data ? (
          <EmptyState icon="money" title={admin ? 'No commission records yet' : 'No commissions for you yet'} />
        ) : (
          rows.map((r, i) => {
            const f = commissionFigures(r);
            return (
              <View key={r.id}>
                {i ? <Divider inset={space.lg} /> : null}
                <ListRow
                  title={`${r.agentName} · ${r.clientName || r.caseRef || '—'}`}
                  subtitle={`${r.bank || 'Bank —'} · due ${aed(f.gross)} · balance ${aed(f.balance)}`}
                  right={<Badge label={r.status} tone={r.status === 'Paid' ? 'success' : r.status === 'Partly paid' ? 'warning' : r.status === 'Cancelled' ? 'danger' : 'neutral'} />}
                  onPress={() => router.push({ pathname: '/office/commission', params: { id: r.id } })}
                />
              </View>
            );
          })
        )}
      </Card>
    </ScrollView>
  );
}
