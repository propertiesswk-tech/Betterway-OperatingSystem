import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';

import { useGivesWork } from '@/components/give-to';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Field, Row, Skeleton, Txt } from '@/components/ui';
import { startContact } from '@/lib/contact';
import { OUTCOME_LABEL } from '@/lib/shared/calling-lists';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface CallRow {
  id: number;
  list_name: string;
  full_name: string;
  phone: string;
  status: string;
  attempt_count: number;
  particular_remarks: string;
  callback_at: string | null;
  is_overdue: boolean;
  assigned_to_name: string | null;
}
interface CallSheet {
  summary: { total: number; newCount: number; followUpTotal: number; overdueCallbacks: number };
  rows: CallRow[];
  total: number;
  page: number;
  pages: number;
}
const VIEWS = { new: 'status=new', back: 'view=followups', all: 'view=all' } as const;
type View_ = keyof typeof VIEWS;

/** The numbers assigned to this person: call, then report on that number. */
export default function CallSheetScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ listId?: string }>();
  const gives = useGivesWork();
  const [listId, setListId] = useState(params.listId ?? '');
  const [view, setView] = useState<View_>('new');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(query.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  const list = useApi<CallSheet>(`/cold-calling?${VIEWS[view]}&page=${page}${listId ? `&listId=${encodeURIComponent(listId)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { areas: ['leads'] });
  const d = list.data;
  const pick = (v: View_) => {
    setView(v);
    setPage(1);
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={d?.rows ?? []}
      keyExtractor={(r) => String(r.id)}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} tintColor={t.primary} />}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 80, gap: space.md }}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          <View>
            <Txt variant="title">Numbers to call</Txt>
            <Txt variant="caption" tone="muted">
              {listId && d?.rows[0] ? d.rows[0].list_name : gives ? 'Yours and everyone else’s' : 'Everything assigned to you'}
            </Txt>
          </View>
          {listId ? <Button small kind="secondary" title="Show all my numbers" onPress={() => { setListId(''); setPage(1); }} /> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            <Chip label="Not called" count={listId ? undefined : d?.summary.newCount} selected={view === 'new'} onPress={() => pick('new')} />
            <Chip label="Call back" count={listId ? undefined : d?.summary.followUpTotal} color={d?.summary.overdueCallbacks ? t.danger : undefined} selected={view === 'back'} onPress={() => pick('back')} />
            <Chip label="All" count={listId ? undefined : d?.summary.total} selected={view === 'all'} onPress={() => pick('all')} />
          </ScrollView>
          <Field label="Search" value={query} onChangeText={setQuery} placeholder="Name or number" autoCorrect={false} returnKeyType="search" />
          {list.error ? <ErrorBanner message={list.error.message} onRetry={list.reload} /> : null}
          {!d && !list.error ? [0, 1, 2].map((i) => <Skeleton key={i} height={110} />) : null}
        </View>
      }
      ListEmptyComponent={d ? <EmptyState icon="checkCircle" title={q ? 'Nothing matches that search' : view === 'new' ? 'No numbers waiting' : 'Nothing here'} body={view === 'new' && !q ? 'You get a notification when numbers are assigned to you.' : undefined} /> : undefined}
      ListFooterComponent={
        d && d.pages > 1 ? (
          <Row style={{ gap: space.md, justifyContent: 'space-between' }}>
            <Button small kind="secondary" title="Previous" disabled={page <= 1} onPress={() => setPage(page - 1)} />
            <Txt variant="caption" tone="muted">
              {`Page ${d.page} of ${d.pages}`}
            </Txt>
            <Button small kind="secondary" title="Next" disabled={page >= d.pages} onPress={() => setPage(page + 1)} />
          </Row>
        ) : undefined
      }
      renderItem={({ item }) => (
        <Card onPress={() => router.push({ pathname: '/call-sheet/[id]', params: { id: String(item.id), listId } })}>
          <Row style={{ justifyContent: 'space-between', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong" numberOfLines={1}>
                {item.full_name}
              </Txt>
              <Txt tone="muted">{item.phone}</Txt>
              {gives ? (
                <Txt variant="caption" tone={item.assigned_to_name ? 'faint' : 'danger'}>
                  {item.assigned_to_name ? `With ${item.assigned_to_name}` : 'Nobody has it'}
                </Txt>
              ) : null}
            </View>
            <Badge label={OUTCOME_LABEL[item.status] ?? item.status} tone={item.status === 'interested' || item.status === 'converted' ? 'success' : item.is_overdue ? 'danger' : 'neutral'} />
          </Row>
          {item.callback_at ? (
            <Txt variant="caption" tone={item.is_overdue ? 'danger' : 'muted'} style={{ marginTop: 6 }}>
              {`Call again ${item.callback_at.slice(0, 16).replace('T', ' ')}`}
            </Txt>
          ) : null}
          {item.particular_remarks ? (
            <Txt variant="caption" tone="muted" numberOfLines={2} style={{ marginTop: 4 }}>
              {item.particular_remarks}
            </Txt>
          ) : null}
          <Row style={{ gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
            <Button small icon="call" title="Call" onPress={() => void startContact(item.id, 'call')} />
            <Button small kind="secondary" icon="chat" title="Chat" onPress={() => void startContact(item.id, 'message')} />
            <Button small kind="secondary" icon="check" title="Report" onPress={() => router.push({ pathname: '/call-sheet/[id]', params: { id: String(item.id), listId } })} />
          </Row>
        </Card>
      )}
    />
  );
}
