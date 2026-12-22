import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { Icon } from '@/components/icon';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Card, Divider, EmptyState, ErrorBanner, Field, ListRow, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { deskTarget, openDesk, type DeskLink, type DesksResponse } from '@/lib/desks';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** Every desk this person has in the OS, in the same folders. The server decides the list; nothing is added here. */
export default function Desks() {
  const t = useTheme();
  const { data, error, loading, refreshing, refresh, reload } = useApi<DesksResponse>('/desks', { areas: ['settings', 'users'] });
  const [query, setQuery] = useState('');
  const records = useMemo(() => new Set((data?.records ?? []).map((r) => r.key)), [data]);
  const q = query.trim().toLowerCase();
  const folders = (data?.folders ?? [])
    .map((f) => ({ ...f, desks: q ? f.desks.filter((d) => `${d.label} ${d.description} ${f.title}`.toLowerCase().includes(q)) : f.desks }))
    .filter((f) => f.desks.length);
  // Searching also reaches record lists that have no desk of their own.
  const listed = new Set((data?.folders ?? []).flatMap((f) => f.desks.map((d) => d.path)));
  const more = q ? (data?.records ?? []).filter((r) => !listed.has(`/e/${r.key}`) && r.plural.toLowerCase().includes(q)).slice(0, 20) : [];

  const row = (d: DeskLink) => {
    const inBrowser = deskTarget(d.path, records).kind === 'browser';
    return (
      <ListRow
        title={d.label}
        subtitle={inBrowser ? `${d.description ? `${d.description} · ` : ''}opens in the browser` : d.description}
        right={inBrowser ? <Icon name="globe" size={16} color={t.textFaint} /> : undefined}
        onPress={() => openDesk(d.path, records)}
      />
    );
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 80, gap: space.sm }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}>
      {data?.department ? <Txt tone="muted">Desks for {data.department.name}</Txt> : null}
      <Field label="Find a desk" value={query} onChangeText={setQuery} placeholder="Receipts, valuations, meetings…" autoCorrect={false} returnKeyType="search" />
      {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
      {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={140} />) : null}
      {folders.map((f) => (
        <View key={f.id}>
          <SectionHeader title={f.title} />
          <Card padded={false}>
            {f.desks.map((d, i) => (
              <View key={d.id}>
                {i ? <Divider inset={space.lg} /> : null}
                {row(d)}
              </View>
            ))}
          </Card>
        </View>
      ))}
      {more.length ? (
        <View>
          <SectionHeader title="Other records" />
          <Card padded={false}>
            {more.map((r, i) => (
              <View key={r.key}>
                {i ? <Divider inset={space.lg} /> : null}
                {row({ id: r.key, label: r.plural, path: `/e/${r.key}`, description: '' })}
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      {q && data && !folders.length && !more.length ? <EmptyState icon="search" title="No desk with that name" body="It may not be part of your department's access." /> : null}
    </KeyboardScroll>
  );
}
