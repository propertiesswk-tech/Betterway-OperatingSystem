import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Avatar, Button, Card, Chip, Field, Row, success, Txt, warn } from '@/components/ui';
import { api, uploadRecordFile, type PickedMobileFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { todayDubai } from '@/lib/format';
import { radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { TaskPriority } from '@/lib/types';
import { KeyboardScroll } from '@/components/keyboard-scroll';

const PRIORITIES: TaskPriority[] = ['Critical', 'High', 'Normal', 'Low'];

function addDays(n: number) {
  const d = new Date(`${todayDubai()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function fmtBytes(n?: number | null): string {
  if (!n || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function NewTask() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { assignee, caseId, caseLabel } = useLocalSearchParams<{ assignee?: string; caseId?: string; caseLabel?: string }>();
  const { user } = useAuth();
  // Only people this user may give work to: never the Owners, never anyone senior or in their line-manager chain.
  const assignees = useApi<{ assignees: { id: number | string; name: string; designation: string; self: boolean }[] }>('/tasks/assignees', { areas: ['users'] });
  const team = (assignees.data?.assignees ?? []).map((a) => ({ userId: String(a.id), name: a.name, designation: a.designation, self: a.self }));
  const canAssign = team.length > 1;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('Normal');
  const [due, setDue] = useState(todayDubai());
  const [to, setTo] = useState(String(assignee ?? user?.id ?? ''));
  const [files, setFiles] = useState<PickedMobileFile[]>([]);
  const [busy, setBusy] = useState(false);

  const dueOptions: [string, string][] = [
    ['Today', todayDubai()],
    ['Tomorrow', addDays(1)],
    ['In 3 days', addDays(3)],
    ['Next week', addDays(7)],
  ];

  const pickFiles = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const picked: PickedMobileFile[] = res.assets.map((a) => ({
        uri: a.uri,
        name: a.name || 'attachment',
        mimeType: a.mimeType,
        size: a.size,
        file: a.file,
      }));
      setFiles((prev) => [...prev, ...picked].slice(0, 10));
    } catch (err) {
      warn();
      Alert.alert('Could not open file picker', (err as Error).message);
    }
  };

  const removeFile = (idx: number) => setFiles((prev) => prev.filter((_, i) => i !== idx));

  const save = async () => {
    if (!title.trim()) {
      warn();
      return;
    }
    setBusy(true);
    try {
      const created = await api<{ task?: { id: string } }>('/tasks', {
        body: {
          title: title.trim(),
          description: description.trim(),
          priority,
          dueDate: due,
          assignedTo: to || undefined,
          caseId,
        },
      });
      const taskId = created.task?.id;
      let failed = 0;
      if (taskId) {
        for (const f of files) {
          try {
            await uploadRecordFile('task', taskId, f);
          } catch {
            failed += 1;
          }
        }
      }
      if (failed && taskId) {
        // The task exists; say so plainly and open it, where the files can be added again.
        warn();
        Alert.alert('Task created', `${failed} of ${files.length} files did not upload. Add them again from the task.`);
        router.replace({ pathname: '/task/[id]', params: { id: taskId } });
        return;
      }
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not create task', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const targetName = team.find((m) => m.userId === to)?.name ?? user?.name ?? 'Me';

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, gap: space.lg, paddingBottom: Math.max(insets.bottom, space.xl) + space.xxl }}
      keyboardShouldPersistTaps="handled">
      <View>
        <Txt variant="title">Assign a task</Txt>
        {caseLabel ? <Txt tone="muted">For {caseLabel}</Txt> : <Txt variant="caption" tone="muted">Synced live across Web Home, Dashboard &amp; Mobile.</Txt>}
      </View>

      <Field
        label="What needs doing"
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. Chase salary certificate from client"
        autoFocus
        maxLength={200}
      />

      <View style={{ gap: space.sm }}>
        <Txt variant="field">
          Priority
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {PRIORITIES.map((p) => (
            <Chip
              key={p}
              label={p}
              selected={priority === p}
              color={p === 'Critical' ? t.danger : p === 'High' ? t.warning : undefined}
              onPress={() => setPriority(p)}
            />
          ))}
        </Row>
      </View>

      <View style={{ gap: space.sm }}>
        <Txt variant="field">
          Due
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {dueOptions.map(([label, value]) => (
            <Chip key={label} label={label} selected={due === value} onPress={() => setDue(value)} />
          ))}
        </Row>
      </View>

      {canAssign && team.length ? (
        <View style={{ gap: space.sm }}>
          <Txt variant="field">
            Assign to
          </Txt>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            {team.map((m) => (
              <Chip
                key={m.userId}
                label={m.self ? 'Me' : m.name.split(' ')[0]}
                selected={to === m.userId}
                onPress={() => setTo(m.userId)}
              />
            ))}
          </Row>
          {to && to !== String(user?.id) ? (
            <Row>
              <Avatar size={24} name={targetName} />
              <Txt variant="caption" tone="muted">
                From {user?.name?.split(' ')[0]} → to {targetName}
              </Txt>
            </Row>
          ) : null}
          <Txt variant="caption" tone="faint">
            Tasks cannot be given to the Owners or to anyone senior to you.
          </Txt>
        </View>
      ) : null}

      <Field label="Notes (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} />

      {/* All-Format File Attachments (PDF, Images, Office, Audio, Video, ZIP, etc.) */}
      <View style={{ gap: space.sm }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: space.xs }}>
          <Txt variant="field">
            Attachments (all formats · up to 25 MB)
          </Txt>
          {files.length > 0 ? (
            <Txt variant="caption" tone="primary">
              {files.length} selected
            </Txt>
          ) : null}
        </Row>
        <Button title="Attach files (any format)" icon="paperclip" kind="secondary" small onPress={pickFiles} />
        {files.length > 0 ? (
          <Card padded={false}>
            {files.map((f, idx) => (
              <Row
                key={`${f.name}-${idx}`}
                style={{
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  borderTopWidth: idx ? 1 : 0,
                  borderColor: t.border,
                }}>
                <Icon name="doc" size={16} color={t.primary} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="caption" numberOfLines={1} style={{ fontWeight: '600' }}>
                    {f.name}
                  </Txt>
                  {f.size ? (
                    <Txt variant="caption" tone="faint" style={{ fontSize: 11 }}>
                      {fmtBytes(f.size)}
                    </Txt>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => removeFile(idx)}
                  hitSlop={10}
                  accessibilityLabel={`Remove ${f.name}`}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: radius.pill,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: t.surfaceAlt,
                  }}>
                  <Icon name="close" size={13} color={t.textMuted} />
                </Pressable>
              </Row>
            ))}
          </Card>
        ) : null}
      </View>

      <Button
        title={files.length > 0 ? `Assign task & upload ${files.length} file${files.length === 1 ? '' : 's'}` : 'Assign task'}
        loading={busy}
        disabled={!title.trim()}
        onPress={save}
      />
    </KeyboardScroll>
  );
}
