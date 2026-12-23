import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { RecordFiles } from '@/components/record-files';
import { Badge, Button, Card, Divider, ErrorBanner, ListRow, IconBubble, priorityTone, Row, Skeleton, Txt, success, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { dueLabel } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import type { Task, TaskStatus } from '@/lib/types';
import { useApi } from '@/lib/use-api';

/** One task: what it is, who gave it to whom, when it is due, its case, and its files (view and add). */
export default function TaskScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const res = useApi<{ task: Task }>(id ? `/tasks/${encodeURIComponent(id)}` : null, { areas: ['tasks'] });
  const task = res.data?.task;
  const [saving, setSaving] = useState(false);

  const setStatus = async (status: TaskStatus) => {
    if (!task) return;
    setSaving(true);
    try {
      await api(`/tasks/${encodeURIComponent(task.id)}`, { method: 'PATCH', body: { status } });
      if (status === 'Done') success();
      res.mutate((prev) => (prev ? { task: { ...prev.task, status } } : prev));
    } catch (e) {
      warn();
      res.reload();
      throw e;
    } finally {
      setSaving(false);
    }
  };

  const done = task?.status === 'Done';
  const due = dueLabel(task?.due_date || '');

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 80 }}
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={t.brand} />}>
      <Stack.Screen options={{ title: 'Task' }} />
      {res.error ? <ErrorBanner message={res.error.message} onRetry={res.reload} /> : null}
      {!task ? (
        res.loading ? (
          <View style={{ gap: space.md }}>
            <Skeleton height={150} />
            <Skeleton height={120} />
          </View>
        ) : null
      ) : (
        <>
          <Card>
            <Txt variant="title" style={[{ fontSize: 22, lineHeight: 28 }, done && { textDecorationLine: 'line-through', color: t.textFaint }]}>
              {task.title}
            </Txt>
            <Row style={{ gap: 6, flexWrap: 'wrap', marginTop: space.sm }}>
              <Badge label={done ? 'Done' : task.status === 'In Progress' ? 'In progress' : 'Open'} tone={done ? 'success' : 'info'} />
              {task.priority !== 'Normal' ? <Badge label={task.priority} tone={priorityTone(task.priority)} /> : null}
              <Txt variant="caption" tone={due.overdue && !done ? 'danger' : 'muted'}>
                {due.text}
              </Txt>
            </Row>
            {task.fromName || task.toName ? (
              <Txt variant="caption" tone="muted" style={{ marginTop: space.sm }}>
                {task.fromName && task.toName && task.fromName !== task.toName ? `${task.fromName} → ${task.toName}` : `For ${task.toName || task.fromName}`}
              </Txt>
            ) : null}
            {task.description ? (
              <>
                <Divider />
                <Txt variant="body" style={{ marginTop: space.md }}>
                  {task.description}
                </Txt>
              </>
            ) : null}
            <Button
              title={done ? 'Reopen task' : 'Mark as done'}
              icon={done ? 'circle' : 'checkCircle'}
              kind={done ? 'secondary' : 'primary'}
              loading={saving}
              onPress={() => void setStatus(done ? 'Todo' : 'Done').catch(() => {})}
              style={{ marginTop: space.lg }}
            />
          </Card>

          {task.case_id ? (
            <Card padded={false} style={{ marginTop: space.md }}>
              <ListRow
                left={<IconBubble name="pipeline" color={t.brand} />}
                title="Open the case"
                subtitle="This task is about a mortgage case"
                onPress={() => router.push({ pathname: '/case/[id]', params: { id: task.case_id! } })}
              />
            </Card>
          ) : null}

          {task.group_id ? (
            <Card padded={false} style={{ marginTop: space.md }}>
              <ListRow
                left={<IconBubble name="team" color={t.brand} />}
                title="Open the group"
                subtitle={task.group_title}
                onPress={() => router.push({ pathname: '/case-group/[id]', params: { id: task.group_id! } })}
              />
            </Card>
          ) : null}

          <RecordFiles type="task" id={task.id} />
        </>
      )}
    </ScrollView>
  );
}
