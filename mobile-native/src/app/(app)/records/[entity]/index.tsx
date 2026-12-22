import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { Badge, Button, EmptyState, ErrorBanner, Field, ListRow, Skeleton, Txt } from '@/components/ui';
import { showValue, type DeskDef, type DeskRow } from '@/lib/desks';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const PAGE = 40;

/** One record list from the OS: search it, open a record, add one when this person's role may. */
export default function RecordList() {
  const t = useTheme();
  const { entity } = useLocalSearchParams<{ entity: string }>();
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [size, setSize] = useState(PAGE);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(query.trim());
      setSize(PAGE);
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  const key = encodeURIComponent(entity);
  const def = useApi<{ desk: DeskDef }>(`/desks/${key}`, { areas: ['users'] });
  const list = useApi<{ rows: DeskRow[]; total: number }>(`/api/e/${key}?pageSize=${size}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { areas: [entity] });
  const desk = def.data?.desk;
  const rows = list.data?.rows ?? [];
  const error = def.error ?? list.error;

  const titleOf = (r: DeskRow) => r._title || desk?.title.map((f) => r[f]).filter(Boolean).join(' ') || `#${r.id}`;
  const shown = (desk?.fields ?? []).filter((f) => f.list && f.name !== desk?.statusField && !desk?.title.includes(f.name)).slice(0, 3);

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={desk ? rows : []}
      keyExtractor={(r) => String(r.id)}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} tintColor={t.primary} />}
      contentContainerStyle={{ paddingBottom: 80 }}
      ListHeaderComponent={
        <View style={{ padding: space.xl, gap: space.md }}>
          <Stack.Screen options={{ title: desk?.plural ?? '' }} />
          {desk?.create ? (
            <Button title={`New ${desk.label.toLowerCase()}`} icon="plus" onPress={() => router.push({ pathname: '/records/[entity]/edit', params: { entity } })} />
          ) : null}
          <Field label="Search" value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
          {error ? <ErrorBanner message={error.message} onRetry={() => { void def.reload(); void list.reload(); }} /> : null}
          {!error && (!desk || (list.loading && !list.data)) ? [0, 1, 2, 3].map((i) => <Skeleton key={i} height={60} />) : null}
          {list.data ? <Txt variant="caption" tone="muted">{list.data.total} {list.data.total === 1 ? 'record' : 'records'}</Txt> : null}
        </View>
      }
      ListEmptyComponent={desk && list.data ? <EmptyState icon="folder" title={q ? 'Nothing matches that search' : `No ${desk.plural.toLowerCase()} yet`} /> : undefined}
      ListFooterComponent={
        list.data && list.data.total > rows.length && rows.length >= size && size < 2000 ? (
          <View style={{ padding: space.xl }}>
            <Button title="Show more" kind="secondary" onPress={() => setSize(size + PAGE)} />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => {
        const status = desk?.fields.find((f) => f.name === desk.statusField);
        return (
          <ListRow
            title={titleOf(item)}
            subtitle={shown.map((f) => showValue(f, item)).filter(Boolean).join(' · ')}
            right={status && showValue(status, item) ? <Badge label={showValue(status, item)} /> : undefined}
            onPress={() => router.push({ pathname: '/records/[entity]/[id]', params: { entity, id: String(item.id) } })}
          />
        );
      }}
    />
  );
}
