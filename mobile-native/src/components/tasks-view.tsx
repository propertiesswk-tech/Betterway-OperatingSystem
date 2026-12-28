import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, SectionList, View } from 'react-native';

import { isSupervisor, useAuth } from '@/lib/auth';
import { todayDubai } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import type { Task } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';
import { SirenFilterPills } from './siren-ui';
import { TaskRow } from './task-row';
import { Button, Card, Divider, EmptyState, ErrorBanner, ScreenHeader, Segmented, Skeleton, Txt } from './ui';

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
    { areas: ['tasks'] },
  );
  const people = useDashboardOverview().data?.teamTaskSummary ?? [];
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.name.split(' ')[0];

  const rawTasks = useMemo(() => data?.tasks ?? [], [data?.tasks]);
  const openCount = useMemo(() => rawTasks.filter((x) => x.status !== 'Done').length, [rawTasks]);
  const doneCount = useMemo(() => rawTasks.filter((x) => x.status === 'Done').length, [rawTasks]);

  const sections = useMemo(() => {
    const today = todayDubai();
    const newest = (a: Task, b: Task) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '');
    const filtered = rawTasks.filter((x) => {
      if (filter === 'to-me') return (x.toId ?? x.assigned_to) === user?.id;
      if (filter === 'by-me') return (x.fromId ?? x.created_by) === user?.id;
      if (filter === 'done') return x.status === 'Done';
      if (filter === 'open') return x.status !== 'Done';
      return true;
    });

    if (filter === 'done') {
      return filtered.length ? [{ title: 'Done', data: filtered.sort(newest).slice(0, 100) }] : [];
    }

    const open = filtered.filter((x) => x.status !== 'Done');
    const done = filtered.filter((x) => x.status === 'Done').sort(newest);
    const dueOf = (x: Task) => (x.due_date || x.dueDate || '').trim();
    const groups = [
      {
        title: 'Overdue',
        data: open.filter((x) => {
          const d = dueOf(x);
          return d !== '' && d < today;
        }),
      },
      { title: 'Today', data: open.filter((x) => dueOf(x) === today) },
      {
        title: 'Upcoming',
        data: open.filter((x) => {
          const d = dueOf(x);
          return d === '' || d > today;
        }),
      },
    ];
    if (filter === 'all' || filter === 'to-me' || filter === 'by-me') {
      if (done.length) groups.push({ title: 'Done', data: done.slice(0, 30) });
    }
    return groups.filter((g) => g.data.length);
  }, [rawTasks, filter, user?.id]);

  const onChange = (next: Task) =>
    mutate((prev) => prev && { tasks: prev.tasks.map((x) => (x.id === next.id ? next : x)) });

  const filterPills = [
    { key: 'open', label: 'Open', count: openCount },
    { key: 'to-me', label: 'To me' },
    { key: 'by-me', label: 'By me' },
    { key: 'done', label: 'Done', count: doneCount },
    { key: 'all', label: 'All', count: rawTasks.length },
  ] as const;

  return (
    <SectionList
      style={{ flex: 1, backgroundColor: t.bg }}
      sections={sections}
      keyExtractor={(x) => x.id}
      stickySectionHeadersEnabled={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} />}
      contentContainerStyle={{ paddingBottom: 130 }}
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
            <SirenFilterPills
              items={filterPills}
              selectedKey={filter}
              onSelect={(k) => setFilter(k as TaskFilter)}
            />
            {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
            {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} height={74} />) : null}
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
              borderTopLeftRadius: index === 0 ? 24 : 0,
              borderTopRightRadius: index === 0 ? 24 : 0,
              borderBottomLeftRadius: index === section.data.length - 1 ? 24 : 0,
              borderBottomRightRadius: index === section.data.length - 1 ? 24 : 0,
              borderTopWidth: index === 0 ? 1 : 0,
              shadowOpacity: index === section.data.length - 1 ? 0.05 : 0,
              elevation: index === section.data.length - 1 ? 2 : 0,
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
