import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { api } from '@/lib/api';
import { clockDubai, dayLabel, dueLabel } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { Task, TaskStatus } from '@/lib/types';
import { Icon } from './icon';
import { Badge, priorityTone, Row, success, Txt } from './ui';

const dubaiDay = (iso: string) => new Date(Date.parse(iso) + 4 * 3_600_000).toISOString().slice(0, 10);

/** One-tap completable task row (optimistic, reverts on failure); tapping the text opens the task with its files. */
export function TaskRow({ task, assignee, onChange }: { task: Task; assignee?: string; onChange: (next: Task) => void }) {
  const t = useTheme();
  const done = task.status === 'Done';
  const due = dueLabel(task.due_date || task.dueDate || '');

  const toggle = async () => {
    const next: TaskStatus = done ? 'Todo' : 'Done';
    if (next === 'Done') success();
    onChange({ ...task, status: next });
    try {
      await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status: next } });
    } catch {
      onChange(task);
    }
  };

  const assignmentLabel =
    task.fromName && task.toName
      ? `${task.fromName.split(' ')[0]} → ${task.toName.split(' ')[0]}`
      : assignee
        ? assignee
        : null;

  return (
    <Row style={{ paddingVertical: 13, paddingHorizontal: 16, alignItems: 'flex-start' }}>
      <Pressable
        onPress={toggle}
        hitSlop={12}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`Mark ${task.title} ${done ? 'not done' : 'done'}`}
        style={{ paddingTop: 1 }}>
        <Icon name={done ? 'checkCircle' : 'circle'} size={24} color={done ? t.success : t.textFaint} />
      </Pressable>
      <Pressable
        onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
        accessibilityRole="button"
        accessibilityLabel={`Open task ${task.title}`}
        style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Txt variant="bodyStrong" style={done && { textDecorationLine: 'line-through', color: t.textFaint }} numberOfLines={2}>
          {task.title}
        </Txt>
        {task.contactName || task.caseRef ? (
          <Txt variant="caption" tone="muted" numberOfLines={1}>
            {[task.contactName, task.caseRef].filter(Boolean).join(' · ')}
          </Txt>
        ) : null}
        {task.description ? (
          <Txt variant="caption" tone="muted" numberOfLines={2}>
            {task.description}
          </Txt>
        ) : null}
        {task.lastNote ? (
          <Txt variant="caption" tone="muted" numberOfLines={2}>
            Last note: {task.lastNote}
          </Txt>
        ) : null}
        <Row style={{ gap: 6, flexWrap: 'wrap' }}>
          {task.priority !== 'Normal' ? <Badge label={task.priority} tone={priorityTone(task.priority)} /> : null}
          {task.followUpStage && task.followUpStage !== 'New' ? (
            <Badge label={task.followUpStage} tone={task.followUpStage === 'Done' ? 'success' : task.followUpStage === 'Escalated' ? 'danger' : 'gold'} />
          ) : null}
          <Txt variant="caption" tone={due.overdue && !done ? 'danger' : 'muted'}>
            {done && task.completed_at ? `Finished ${dayLabel(dubaiDay(task.completed_at))}, ${clockDubai(task.completed_at)}` : due.text}
          </Txt>
          {assignmentLabel ? (
            <Txt variant="caption" tone="muted">
              · {assignmentLabel}
            </Txt>
          ) : null}
          {task.attachmentCount && task.attachmentCount > 0 ? (
            <Row style={{ gap: 3 }}>
              <Icon name="paperclip" size={12} color={t.primary} />
              <Txt variant="caption" tone="primary">
                {task.attachmentCount}
              </Txt>
            </Row>
          ) : null}
        </Row>
      </Pressable>
    </Row>
  );
}
