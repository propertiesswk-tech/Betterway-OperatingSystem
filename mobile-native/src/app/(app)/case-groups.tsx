import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Choice, Page, useJob } from '@/components/page';
import { Tick } from '@/components/tick';
import { Badge, Button, Card, Divider, EmptyState, ErrorBanner, Field, ListRow, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { groupTitle, type CaseChoice, type CaseGroup, type CaseGroupRow } from '@/lib/shared/case-groups';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Person = { id: number; name: string; designation: string };
type Show = 'open' | 'mine' | 'closed';
const openGroup = (id: number, replace = false) => router[replace ? 'replace' : 'push']({ pathname: '/case-group/[id]', params: { id: String(id) } });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Groups for one case: the list, and a new one. Opened from a case it goes straight to the group of that case. */
export default function CaseGroupsScreen() {
  const { ref = '' } = useLocalSearchParams<{ ref?: string }>();
  const res = useApi<{ groups: CaseGroupRow[] }>('/case-groups', { pollMs: 60_000, areas: ['groups', 'tasks', 'cases'] });
  const [show, setShow] = useState<Show>('open');
  const [making, setMaking] = useState<CaseChoice | true | null>(null);
  const [blocked, setBlocked] = useState('');

  useEffect(() => {
    if (!ref) return;
    let live = true;
    api<{ cases: CaseChoice[] }>(`/case-groups/cases?ref=${encodeURIComponent(ref)}`)
      .then(({ cases: [found] }) => {
        if (!live) return;
        if (!found) setBlocked('This case was not found, or it is not one of yours.');
        else if (found.group?.canOpen) openGroup(found.group.id, true);
        else if (found.group) setBlocked(`This case has a group: ${found.group.title}. Ask ${found.group.leader} to add you.`);
        else setMaking(found);
      })
      .catch((e: Error) => live && setBlocked(e.message));
    return () => {
      live = false;
    };
  }, [ref]);

  if (making) return <NewGroup start={making === true ? null : making} onClose={() => setMaking(null)} />;
  const groups = res.data?.groups ?? [];
  const lists: Record<Show, CaseGroupRow[]> = { open: groups.filter((g) => g.open), mine: groups.filter((g) => g.open && g.mine), closed: groups.filter((g) => !g.open) };
  return (
    <Page title="Case groups" subtitle="One group for one case: its people, their updates and who does what." feed={res}>
      {blocked ? <ErrorBanner message={blocked} /> : null}
      <Button title="New group" icon="plus" onPress={() => setMaking(true)} />
      <Choice
        value={show}
        onChange={setShow}
        options={[
          { value: 'open', label: 'Open', count: lists.open.length },
          { value: 'mine', label: 'I am in', count: lists.mine.length },
          { value: 'closed', label: 'Closed', count: lists.closed.length },
        ]}
      />
      {lists[show].map((g) => (
        <Card key={g.id} style={{ gap: space.sm }} onPress={() => openGroup(g.id)}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Txt variant="bodyStrong" style={{ flex: 1 }}>
              {g.title}
            </Txt>
            {g.unread ? <Badge label={`${g.unread} new`} tone="success" /> : null}
          </Row>
          {g.case ? (
            <Txt variant="caption" tone="muted">
              {g.case.stageLabel}
            </Txt>
          ) : null}
          <Txt variant="caption" tone="muted" numberOfLines={2}>
            {g.last}
          </Txt>
          <Row style={{ flexWrap: 'wrap' }}>
            {g.late ? <Badge label={`${g.late} late`} tone="danger" /> : null}
            {g.followUps ? <Badge label={plural(g.followUps, 'follow-up')} tone="neutral" /> : null}
            <Txt variant="caption" tone="faint">
              {timeAgo(g.lastAt)}
            </Txt>
          </Row>
        </Card>
      ))}
      {res.data && !lists[show].length ? <EmptyState icon="team" title={show === 'closed' ? 'No closed groups' : 'No groups yet'} body={show === 'closed' ? undefined : 'Press “New group”, choose the case and tap the people who work on it.'} /> : null}
    </Page>
  );
}

/** Which case, who is in it, who leads. The people already on the case are chosen for you. */
function NewGroup({ start, onClose }: { start: CaseChoice | null; onClose: () => void }) {
  const { user } = useAuth();
  const me = Number(user?.id);
  const [chosen, setChosen] = useState<CaseChoice | null>(start);
  const [topic, setTopic] = useState(false);
  const [find, setFind] = useState('');
  const [asked, setAsked] = useState('');
  const [members, setMembers] = useState<number[]>(() => [...new Set([me, ...(start?.peopleIds ?? [])])].filter(Boolean));
  const [leader, setLeader] = useState(me);
  const [typed, setTyped] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, run] = useJob();
  const ready = topic || !!chosen;
  const name = typed ?? (chosen ? groupTitle(chosen) : '');
  const cases = useApi<{ cases: CaseChoice[] }>(ready ? null : `/case-groups/cases?q=${encodeURIComponent(asked)}`);
  const staff = useApi<{ people: Person[] }>('/case-groups/people');
  useEffect(() => {
    const id = setTimeout(() => setAsked(find.trim()), 300);
    return () => clearTimeout(id);
  }, [find]);

  if (!ready) {
    return (
      <Page title="New group" subtitle="Which case is it for?" feed={cases}>
        <Field label="Client name or reference" value={find} onChangeText={setFind} autoCorrect={false} />
        {cases.data ? (
          <Card padded={false}>
            {cases.data.cases.map((c, i) => (
              <View key={c.ref}>
                {i ? <Divider inset={space.lg} /> : null}
                <ListRow
                  title={c.client}
                  subtitle={`${c.ref}\n${c.group ? (c.group.canOpen ? 'Has a group. Open it' : `Has a group. Ask ${c.group.leader}`) : c.stageLabel}`}
                  chevron={!c.group || c.group.canOpen}
                  onPress={
                    c.group && !c.group.canOpen
                      ? undefined
                      : () => {
                          if (c.group) return openGroup(c.group.id, true);
                          setChosen(c);
                          setMembers([...new Set([me, ...c.peopleIds])]);
                          setFind('');
                        }
                  }
                />
              </View>
            ))}
            {!cases.data.cases.length ? (
              <Txt variant="caption" tone="faint" style={{ padding: space.lg }}>
                No case found. Check the name or the reference.
              </Txt>
            ) : null}
          </Card>
        ) : null}
        <Button title="The group is not for one case" kind="secondary" onPress={() => setTopic(true)} />
        <Button title="Cancel" kind="secondary" onPress={onClose} />
      </Page>
    );
  }

  const people = staff.data?.people ?? [];
  const first = (p: Person) => p.id === me || !!chosen?.peopleIds.includes(p.id);
  const wanted = find.trim().toLowerCase();
  const list = people.filter((p) => `${p.name} ${p.designation}`.toLowerCase().includes(wanted)).sort((a, b) => Number(first(b)) - Number(first(a)));
  const tapPerson = (id: number) => {
    const next = members.includes(id) ? members.filter((x) => x !== id) : [...members, id];
    setMembers(next);
    if (!next.includes(leader)) setLeader(next[0] ?? 0);
  };
  return (
    <Page title="New group" subtitle="Tap everyone who works on it. Then choose who leads." feed={staff}>
      <Field label="Group name" value={name} maxLength={120} onChangeText={setTyped} />
      {people.length > 8 ? <Field label="Find a name" value={find} onChangeText={setFind} autoCorrect={false} /> : null}
      <Card padded={false}>
        {list.map((p, i) => (
          <View key={p.id}>
            {i ? <Divider inset={space.lg} /> : null}
            <Tick on={members.includes(p.id)} leader={p.id === leader} title={p.name} subtitle={chosen?.peopleIds.includes(p.id) ? 'Works on this case' : p.designation || 'Staff'} onPress={() => tapPerson(p.id)} />
          </View>
        ))}
      </Card>
      {members.length > 1 ? <Choice label="Who leads the group?" value={String(leader)} onChange={(v) => setLeader(Number(v))} options={people.filter((p) => members.includes(p.id)).map((p) => ({ value: String(p.id), label: p.name }))} /> : null}
      <Field label="First update (you can leave this empty)" value={note} onChangeText={setNote} multiline maxLength={4000} />
      <Row>
        <Button title="Cancel" kind="secondary" onPress={onClose} />
        <Button
          title={members.length < 2 ? 'Tap one more person' : `Create group with ${plural(members.length, 'person', 'people')}`}
          icon="check"
          loading={busy}
          disabled={members.length < 2 || name.trim().length < 2}
          style={{ flex: 1 }}
          onPress={() =>
            void run(async () => {
              const { group } = await api<{ group: CaseGroup }>('/case-groups', { body: { title: name.trim(), ref: chosen?.ref ?? '', leaderId: leader, memberIds: members, note: note.trim() } });
              onClose();
              openGroup(group.id);
            }, 'Group not created')
          }
        />
      </Row>
    </Page>
  );
}
