import { router, Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Divider, ErrorBanner, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { showValue, type DeskDef, type DeskField, type DeskRow } from '@/lib/desks';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** One OS record, grouped as on its OS page. It refreshes when anyone changes it. */
export default function RecordDetail() {
  const t = useTheme();
  const { entity, id } = useLocalSearchParams<{ entity: string; id: string }>();
  const def = useApi<{ desk: DeskDef }>(`/desks/${encodeURIComponent(entity)}`, { areas: ['users'] });
  const rec = useApi<DeskRow>(`/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`, { areas: [entity] });
  const desk = def.data?.desk;
  const row = rec.data;
  const error = def.error ?? rec.error;

  const sections = new Map<string, DeskField[]>();
  if (desk && row) {
    for (const f of desk.fields) {
      if (f.name === desk.statusField || !showValue(f, row)) continue;
      sections.set(f.section, [...(sections.get(f.section) ?? []), f]);
    }
  }
  const status = desk?.fields.find((f) => f.name === desk.statusField);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 80, gap: space.md }}
      refreshControl={<RefreshControl refreshing={rec.refreshing} onRefresh={rec.refresh} tintColor={t.primary} />}>
      <Stack.Screen options={{ title: desk?.label ?? '' }} />
      {error ? <ErrorBanner message={error.message} onRetry={() => { void def.reload(); void rec.reload(); }} /> : null}
      {!error && (!desk || !row) ? [0, 1, 2].map((i) => <Skeleton key={i} height={120} />) : null}
      {desk && row ? (
        <>
          <Txt variant="title">{row._title || desk.title.map((f) => row[f]).filter(Boolean).join(' ') || `#${row.id}`}</Txt>
          {status && showValue(status, row) ? <Badge label={showValue(status, row)} tone="info" style={{ alignSelf: 'flex-start' }} /> : null}
          {desk.edit ? (
            <Button title="Edit" icon="note" kind="secondary" onPress={() => router.push({ pathname: '/records/[entity]/edit', params: { entity, id } })} />
          ) : null}
          {[...sections].map(([title, fields]) => (
            <View key={title || 'main'}>
              {title ? <SectionHeader title={title} /> : null}
              <Card padded={false}>
                {fields.map((f, i) => (
                  <View key={f.name}>
                    {i ? <Divider inset={space.lg} /> : null}
                    <View style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: 2 }}>
                      <Txt variant="caption" tone="muted">{f.type === 'money' ? `${f.label} (AED)`.replace(/\(AED\) \(AED\)/, '(AED)') : f.label}</Txt>
                      <Txt selectable>{showValue(f, row)}</Txt>
                    </View>
                  </View>
                ))}
              </Card>
            </View>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}
