import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { TaskRow } from '@/components/task-row';
import { Avatar, Badge, Button, Card, Divider, EmptyState, Row, SectionHeader, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { dmChannel } from '@/lib/channels';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { DashboardOverview, Task } from '@/lib/types';

export default function StaffDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { data, mutate } = useApi<DashboardOverview>('/dashboard/overview');
  const m = data?.teamTaskSummary.find((x) => x.userId === id);
  if (!m || !data) return <EmptyState icon="team" title="Loading…" />;

  const tasks = data.teamTasks.filter((x) => x.assigned_to === id);
  const open = tasks.filter((x) => x.status !== 'Done');
  const onChange = (next: Task) =>
    mutate((prev) => prev && { ...prev, teamTasks: prev.teamTasks.map((x) => (x.id === next.id ? next : x)), myTasks: prev.myTasks.map((x) => (x.id === next.id ? next : x)) });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, paddingBottom: 80 }}>
      <Stack.Screen options={{ title: m.name.split(' ')[0] }} />
      <View style={{ alignItems: 'center', gap: space.xs }}>
        <Avatar name={m.name} initials={m.initials} url={m.avatarUrl} size={84} online={m.checkedInToday} />
        <Txt variant="title" style={{ marginTop: space.sm }}>
          {m.name}
        </Txt>
        <Txt tone="muted">{m.designation}</Txt>
        <Badge label={m.checkedInToday ? 'In office today' : 'Not checked in'} tone={m.checkedInToday ? 'success' : 'neutral'} style={{ alignSelf: 'center' }} />
      </View>

      <Row style={{ gap: space.md, marginTop: space.xl }}>
        {id !== user?.id ? (
          <Button
            title="Message"
            icon="chat"
            kind="secondary"
            style={{ flex: 1 }}
            onPress={() => user && router.push({ pathname: '/thread/[channel]', params: { channel: dmChannel(user.id, id), title: m.name } })}
          />
        ) : null}
        <Button title="Assign task" icon="plus" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/new-task', params: { assignee: id } })} />
      </Row>

      <Row style={{ gap: space.md, marginTop: space.lg }}>
        {[
          ['Open', m.openCount, t.text],
          ['Critical', m.criticalCount, t.danger],
          ['Done', m.doneCount, t.success],
        ].map(([k, v, c]) => (
          <Card key={String(k)} style={{ flex: 1, alignItems: 'center' }}>
            <Txt variant="numeral" style={{ color: String(c) }}>
              {String(v)}
            </Txt>
            <Txt variant="caption" tone="muted">
              {String(k)}
            </Txt>
          </Card>
        ))}
      </Row>

      <SectionHeader title="Open tasks" />
      <Card padded={false}>
        {open.length ? (
          open.map((task, i) => (
            <View key={task.id}>
              {i ? <Divider inset={52} /> : null}
              <TaskRow task={task} onChange={onChange} />
            </View>
          ))
        ) : (
          <EmptyState icon="checkCircle" title="No open tasks" />
        )}
      </Card>
    </ScrollView>
  );
}
