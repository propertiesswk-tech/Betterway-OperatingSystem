import { router } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, KpiTile, ListRow, Row, Skeleton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { aed } from '@/lib/format';
import { ADMIN_ROLES, invoiceTotals, type Invoice } from '@/lib/shared/office';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** Invoices made on the web OS or here — Owner and Office Admin only (the API enforces it too). */
export default function Invoices() {
  const t = useTheme();
  const { user } = useAuth();
  const admin = !!user && ADMIN_ROLES.has(user.role);
  const { data, error, loading, refreshing, refresh, reload } = useApi<{ rows: Invoice[] }>(admin ? '/office/invoices' : null, { areas: ['office', 'finance'] });
  const rows = data?.rows ?? [];
  const sum = (s: Invoice['status']) => rows.filter((r) => r.status === s).reduce((n, r) => n + invoiceTotals(r.lines).total, 0);

  if (!admin) return <EmptyState icon="lock" title="Invoices are for the Owner and Office Admin" />;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      <Button title="New invoice" icon="plus" onPress={() => router.push('/office/invoice')} />
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      <Row style={{ gap: space.md }}>
        <View style={{ flex: 1 }}>
          <KpiTile icon="money" label="Outstanding (issued)" value={aed(sum('Issued'))} />
        </View>
        <View style={{ flex: 1 }}>
          <KpiTile icon="check" label="Paid" value={aed(sum('Paid'))} tone={t.success} />
        </View>
      </Row>
      {loading && !data ? <Skeleton height={200} /> : null}
      <Card padded={false}>
        {rows.length === 0 && data ? (
          <EmptyState icon="doc" title="No invoices yet" />
        ) : (
          rows.map((r, i) => (
            <View key={r.id}>
              {i ? <Divider inset={space.lg} /> : null}
              <ListRow
                title={`${r.number} · ${r.client.company || r.client.name || '—'}`}
                subtitle={`${r.kind} · ${r.issueDate} · ${r.currency} ${invoiceTotals(r.lines).total.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                right={<Badge label={r.status} tone={r.status === 'Paid' ? 'success' : r.status === 'Issued' ? 'info' : r.status === 'Cancelled' ? 'danger' : 'neutral'} />}
                onPress={() => router.push({ pathname: '/office/invoice', params: { id: r.id } })}
              />
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}
