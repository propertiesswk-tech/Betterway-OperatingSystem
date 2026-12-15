import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, SectionList, View } from 'react-native';

import { useAuth, isSupervisor } from '@/lib/auth';
import { useTheme, space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';
import type { Task } from '@/lib/types';
import { todayDubai } from '@/lib/format';
import { TaskRow } from './task-row';
import { Button, Card, Chip, Divider, EmptyState, ErrorBanner, ScreenHeader, Segmented, Skeleton, Txt } from './ui';

type Scope = 'mine' | 'team';
type TaskFilter = 'open' | 'to-me' | 'by-me' | 'done' | 'all';

/** Shared by the Tasks tab (advisors) and the All tasks screen (owners), matching Web Home task logic. */
export function TasksView({ initialScope = 'mine', showHeader = true }: { initialScope?: Scope; showHeader?: boolean }) {
  const t = useTheme();
  const { user } = useAuth();
  const supervisor = isSupervisor(user);
  const [scope, setScope] = useState<Scope>(supervisor ? initialScope : 'mine');
  const [filter, setFilter] = useState<TaskFilter>('open');
  const { data, error, loading, refreshing, refresh, reload, mutate } = useApi<{ tasks: Task[] }>(
    `/tasks?scope=${scope === 'team' ? 'all' : 'mine'}`,
  );
  const people = useDashboardOverview().data?.teamTaskSummary ?? [];
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.name.split(' ')[0];

  const sections = useMemo(() => {
    const today = todayDubai();
    const raw = data?.tasks ?? [];
    const filtered = raw.filter((x) => {
      if (filter === 'to-me') return (x.toId ?? x.assigned_to) === user?.id;
      if (filter === 'by-me') return (x.fromId ?? x.created_by) === user?.id;
      if (filter === 'done') return x.status === 'Done';
      if (filter === 'open') return x.status !== 'Done';
      return true;
    });

    if (filter === 'done') {
      return filtered.length ? [{ title: 'Done', data: filtered.slice(0, 50) }] : [];
    }

    const open = filtered.filter((x) => x.status !== 'Done');
    const done = filtered.filter((x) => x.status === 'Done');
    const dueOf = (x: Task) => (x.due_date || x.dueDate || '').trim();
    const groups = [
      { title: 'Overdue', data: open.filter((x) => { const d = dueOf(x); return d !== '' && d < today; }) },
      { title: 'Today', data: open.filter((x) => dueOf(x) === today) },
      { title: 'Upcoming', data: open.filter((x) => { const d = dueOf(x); return d === '' || d > today; }) },
    ];
    if (filter === 'all' || filter === 'to-me' || filter === 'by-me') {
      if (done.length) groups.push({ title: 'Done', data: done.slice(0, 30) });
    }
    return groups.filter((g) => g.data.length);
  }, [data, filter, user?.id]);

  const onChange = (next: Task) => mutate((prev) => prev && { tasks: prev.tasks.map((x) => (x.id === next.id ? next : x)) });

  const filters: [TaskFilter, string][] = [
    ['open', 'Open'],
    ['to-me', 'To me'],
    ['by-me', 'By me'],
    ['done', 'Done'],
    ['all', 'All'],
  ];

  return (
    <SectionList
      style={{ flex: 1, backgroundColor: t.bg }}
      sections={sections}
      keyExtractor={(x) => x.id}
      stickySectionHeadersEnabled={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
      contentContainerStyle={{ paddingBottom: 120 }}
      ListHeaderComponent={
        <View>
          {showHeader ? (
            <ScreenHeader
              subtitle="Assigned from → to"
              title="Tasks"
              right={<Button small icon="plus" title="Assign" onPress={() => router.push('/new-task')} />}
            />
          ) : (
            <View style={{ height: space.lg }} />
          )}
          <View style={{ paddingHorizontal: space.xl, gap: space.md }}>
            {supervisor ? (
              <Segmented<Scope>
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'mine', label: 'Mine' },
                  { value: 'team', label: 'Whole team' },
                ]}
              />
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {filters.map(([k, label]) => (
                <Chip key={k} label={label} selected={filter === k} onPress={() => setFilter(k)} />
              ))}
            </ScrollView>
            {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
            {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={64} />) : null}
          </View>
        </View>
      }
      renderSectionHeader={({ section }) => (
        <Txt
          variant="label"
          tone={section.title === 'Overdue' ? 'danger' : 'faint'}
          style={{ paddingHorizontal: space.xl, marginTop: space.xl, marginBottom: space.sm }}>
          {section.title} · {section.data.length}
        </Txt>
      )}
      renderItem={({ item, index, section }) => (
        <View style={{ marginHorizontal: space.xl }}>
          <Card
            padded={false}
            style={{
              borderTopLeftRadius: index === 0 ? t.cardRadius : 0,
              borderTopRightRadius: index === 0 ? t.cardRadius : 0,
              borderBottomLeftRadius: index === section.data.length - 1 ? t.cardRadius : 0,
              borderBottomRightRadius: index === section.data.length - 1 ? t.cardRadius : 0,
              borderTopWidth: index === 0 ? undefined : 0,
            }}>
            {index ? <Divider inset={52} /> : null}
            <TaskRow
              task={item}
              onChange={onChange}
              assignee={scope === 'team' && item.assigned_to !== user?.id ? nameOf(item.assigned_to) : undefined}
            />
          </Card>
        </View>
      )}
      ListEmptyComponent={
        loading ? undefined : (
          <EmptyState icon="checkCircle" title="No tasks here" body="Tap Assign to create a task and attach any file format." />
        )
      }
    />
  );
}
