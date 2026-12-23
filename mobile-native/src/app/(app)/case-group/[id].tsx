import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { DayPicker } from '@/components/day-picker';
import { Icon } from '@/components/icon';
import { Choice, Facts, Page, useJob } from '@/components/page';
import { Tick } from '@/components/tick';
import { Badge, Button, Card, Divider, Field, Row, SectionHeader, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { dayLabel, timeAgo, todayDubai } from '@/lib/format';
import type { CaseGroup, GroupFollowUp } from '@/lib/shared/case-groups';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Change = { title?: string; leaderId?: number; add?: number[]; remove?: number[]; open?: boolean };

/** One group: where its case is, its people, follow-ups with a name and a day, and the updates. */
export default function CaseGroupScreen() {
  const t = useTheme();
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const url = `/case-groups/${encodeURIComponent(id)}`;
  const res = useApi<{ group: CaseGroup }>(id ? url : null, { pollMs: 45_000, areas: ['groups', 'tasks', 'cases'] });
  const [busy, run] = useJob();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [giving, setGiving] = useState(false);
  const [finished, setFinished] = useState(false);
  const g = res.data?.group;
  const save = (path: string, method: 'POST' | 'PATCH', body: object, failed?: string) =>
    run(async () => {
      await api(`${url}${path}`, { method, body });
      await res.reload();
    }, failed);

  if (g && editing) return <EditGroup g={g} busy={busy} onClose={() => setEditing(false)} change={(c) => save('', 'PATCH', c)} />;
  const open = g?.followUpList.filter((f) => !f.done) ?? [];
  const done = g?.followUpList.filter((f) => f.done) ?? [];
  const line = (f: GroupFollowUp, i: number) => (
    <View key={f.id}>
      {i ? <Divider inset={space.lg} /> : null}
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: f.done, disabled: !f.canChange }}
        accessibilityLabel={`${f.title}, ${f.to}`}
        disabled={busy || !f.canChange}
        onPress={() => void save(`/follow-ups/${f.id}`, 'PATCH', { done: !f.done })}
        style={({ pressed }) => [{ padding: space.lg }, pressed && { backgroundColor: t.surfaceAlt }]}>
        <Row style={{ alignItems: 'flex-start', gap: space.md }}>
          <Icon name={f.done ? 'checkCircle' : 'circle'} size={22} color={f.done ? t.primary : t.textFaint} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="bodyStrong" style={f.done ? { textDecorationLine: 'line-through' } : undefined}>
              {f.title}
            </Txt>
            <Txt variant="caption" tone="muted">
              {f.by && f.by !== f.to ? `${f.to}, asked by ${f.by}` : f.to}
            </Txt>
          </View>
          {!f.done && f.due ? <Badge label={f.late ? `Late, ${dayLabel(f.due)}` : f.due === todayDubai() ? 'Today' : dayLabel(f.due)} tone={f.late ? 'danger' : 'neutral'} /> : null}
        </Row>
      </Pressable>
    </View>
  );

  return (
    <Page title={g?.title ?? 'Group'} subtitle={g ? g.people.map((p) => (p.leader ? `${p.name} (leads)` : p.name)).join(', ') : undefined} feed={res}>
      {g ? (
        <>
          {!g.open ? <Badge label="Closed" tone="neutral" /> : null}
          {g.case ? (
            <Card style={{ gap: space.md }}>
              <Facts
                items={[
                  ['Where the case is', g.case.stageLabel],
                  ...(g.case.days !== null ? [[g.case.late ? 'In this step, too long' : 'In this step', g.case.days ? `${g.case.days} ${g.case.days === 1 ? 'day' : 'days'}` : 'since today'] as const] : []),
                  ...g.case.banks.map((b) => ['Bank', b] as const),
                ]}
              />
              {g.case.next ? <Txt variant="caption">{`Next: ${g.case.next}`}</Txt> : null}
              {g.case.appPath ? <Button small kind="secondary" title="Open the case" icon="folder" onPress={() => router.push(g.case!.appPath as Href)} /> : null}
            </Card>
          ) : null}
          {g.canManage ? <Button small kind="secondary" title="People and name" icon="team" onPress={() => setEditing(true)} /> : null}

          <SectionHeader title={open.length ? `Follow-ups · ${open.length} open` : 'Follow-ups'} />
          {open.length ? <Card padded={false}>{open.map(line)}</Card> : <Txt variant="caption" tone="faint">Nothing open.</Txt>}
          {giving ? (
            <GiveFollowUp g={g} busy={busy} onClose={() => setGiving(false)} onSave={(b) => save('/follow-ups', 'POST', b, 'Follow-up not given')} />
          ) : g.open ? (
            <Button title="Give follow-up" icon="plus" kind="secondary" onPress={() => setGiving(true)} />
          ) : null}
          {done.length ? <Button small kind="secondary" title={finished ? 'Hide finished' : `Show finished (${done.length})`} onPress={() => setFinished(!finished)} /> : null}
          {finished && done.length ? <Card padded={false}>{done.map(line)}</Card> : null}

          <SectionHeader title="Updates" />
          {g.open ? (
            <Card style={{ gap: space.md }}>
              <Field label="What happened on this case?" value={text} onChangeText={setText} multiline maxLength={4000} />
              <Button title="Send update" icon="send" loading={busy} disabled={!text.trim()} onPress={() => void save('/updates', 'POST', { body: text.trim() }, 'Not sent').then((ok) => ok && setText(''))} />
            </Card>
          ) : null}
          {g.updates.map((u) =>
            u.kind === 'update' ? (
              <Card key={u.id} style={{ gap: 4 }}>
                <Txt variant="caption" tone="muted">{`${u.author} · ${timeAgo(u.at)}`}</Txt>
                <Txt>{u.body}</Txt>
              </Card>
            ) : (
              <Txt key={u.id} variant="caption" tone="muted" style={{ paddingHorizontal: space.sm }}>
                {`${u.authorId ? `${u.author} ${u.body.charAt(0).toLowerCase()}${u.body.slice(1)}` : u.body} · ${timeAgo(u.at)}`}
              </Txt>
            ),
          )}
        </>
      ) : null}
    </Page>
  );
}

function GiveFollowUp({ g, busy, onClose, onSave }: { g: CaseGroup; busy: boolean; onClose: () => void; onSave: (b: { title: string; assigneeId: number; due: string }) => Promise<boolean> }) {
  const [title, setTitle] = useState('');
  const [to, setTo] = useState('');
  const [due, setDue] = useState(todayDubai);
  return (
    <Card style={{ gap: space.lg }}>
      <Field label="What has to be done?" value={title} onChangeText={setTitle} maxLength={200} />
      <Choice label="Who does it?" value={to} onChange={setTo} options={g.people.filter((p) => p.canGive).map((p) => ({ value: String(p.id), label: p.name }))} />
      <DayPicker label="By which day?" value={due} min={todayDubai()} onChange={setDue} />
      <Row>
        <Button title="Cancel" kind="secondary" onPress={onClose} />
        <Button title="Give follow-up" icon="check" loading={busy} disabled={!to || title.trim().length < 3} style={{ flex: 1 }} onPress={() => void onSave({ title: title.trim(), assigneeId: Number(to), due }).then((ok) => ok && onClose())} />
      </Row>
    </Card>
  );
}

/** People, leader and name. Every tap on a person is saved at once. */
function EditGroup({ g, busy, onClose, change }: { g: CaseGroup; busy: boolean; onClose: () => void; change: (c: Change) => Promise<boolean> }) {
  const staff = useApi<{ people: { id: number; name: string; designation: string }[] }>('/case-groups/people');
  const [title, setTitle] = useState(g.title);
  const inside = g.people.map((p) => p.id);
  const leader = g.people.find((p) => p.leader)?.id;
  const list = [...(staff.data?.people ?? [])].sort((a, b) => Number(inside.includes(b.id)) - Number(inside.includes(a.id)));
  const tapPerson = (id: number) => {
    if (id === leader) return Alert.alert('This person leads the group', 'Choose another leader first.');
    if (!busy) void change(inside.includes(id) ? { remove: [id] } : { add: [id] });
  };
  return (
    <Page title="People and name" subtitle={g.open ? 'Tap a name to add or take out. It is saved at once.' : 'This group is closed.'} feed={staff}>
      {g.open ? (
        <>
          <Card padded={false}>
            {list.map((p, i) => (
              <View key={p.id}>
                {i ? <Divider inset={space.lg} /> : null}
                <Tick on={inside.includes(p.id)} leader={p.id === leader} title={p.name} subtitle={p.designation || 'Staff'} onPress={() => tapPerson(p.id)} />
              </View>
            ))}
          </Card>
          <Choice label="Who leads the group?" value={String(leader)} onChange={(v) => Number(v) !== leader && void change({ leaderId: Number(v) })} options={g.people.map((p) => ({ value: String(p.id), label: p.name }))} />
          <Field label="Group name" value={title} maxLength={120} onChangeText={setTitle} />
          {title.trim() !== g.title && title.trim().length > 1 ? <Button title="Save name" icon="check" loading={busy} onPress={() => void change({ title: title.trim() })} /> : null}
        </>
      ) : null}
      <Button title={g.open ? 'Close group' : 'Open again'} kind="secondary" loading={busy} onPress={() => void change({ open: !g.open }).then((ok) => ok && onClose())} />
      <Button title="Done" onPress={onClose} />
    </Page>
  );
}
