import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Page, useJob } from '@/components/page';
import { Badge, Button, Card, Divider, EmptyState, Field, ListRow, Row, SectionHeader, tap, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Person = { id: number; name: string; designation: string; isOwner: boolean; inTeam: string | null; leadsTeam: string | null };
type Team = {
  id: string;
  name: string;
  leaderId: number | null;
  leaderName: string;
  leaderTitle: string;
  memberIds: number[];
  members: { id: number; name: string; title: string; depth: number }[];
  vacant: string[];
};
type Teams = { people: Person[]; teams: Team[] };

/** Owners, HR and the office admin make a team in one go: who leads, who is in it, save. */
export default function TeamBuilder() {
  const res = useApi<Teams>('/teams', { areas: ['team', 'users'] });
  const [editing, setEditing] = useState<Team | 'new' | null>(null);
  const [, run] = useJob();
  const d = res.data;
  if (d && editing) {
    return (
      <TeamForm
        d={d}
        team={editing === 'new' ? null : editing}
        onDone={() => {
          setEditing(null);
          void res.reload();
        }}
      />
    );
  }
  const free = d?.people.filter((p) => !p.isOwner && !p.inTeam && !p.leadsTeam) ?? [];
  const end = (t: Team) =>
    Alert.alert(`End ${t.name}?`, `${t.leaderName} will no longer see the work and attendance of these ${t.members.length} people. Nobody’s sign-in, records or past work are removed.`, [
      { text: 'Keep the team', style: 'cancel' },
      { text: 'End team', style: 'destructive', onPress: () => void run(() => api(`/teams/${t.id}`, { method: 'DELETE' }).then(res.reload)) },
    ]);
  return (
    <Page title="Make and change teams" subtitle="Choose who leads and who is in the team. Their attendance, work and plans then show under the leader." feed={res}>
      {d ? <Button title="Make a team" icon="plus" onPress={() => setEditing('new')} /> : null}
      {d ? (
        <Txt variant="caption" tone="muted">
          {free.length ? `Not in a team yet: ${free.map((p) => p.name).join(', ')}` : 'Everyone is in a team.'}
        </Txt>
      ) : null}
      {d?.teams.map((t) => (
        <View key={t.id}>
          <SectionHeader title={t.name} />
          <Card padded={false}>
            <ListRow
              title={t.leaderId ? t.leaderName : 'No leader yet'}
              subtitle={t.leaderTitle}
              right={<Badge label="Leader" tone="gold" />}
              onPress={t.leaderId ? () => router.push({ pathname: '/person/[id]', params: { id: String(t.leaderId) } }) : undefined}
            />
            {t.members.map((m) => (
              <View key={m.id} style={{ paddingLeft: Math.min(m.depth - 1, 3) * space.lg }}>
                <Divider inset={space.lg} />
                <ListRow title={m.name} subtitle={m.title} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(m.id) } })} />
              </View>
            ))}
            {t.vacant.length ? (
              <Txt variant="caption" tone="faint" style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>{`Empty positions: ${t.vacant.join(', ')}`}</Txt>
            ) : null}
          </Card>
          <Row style={{ marginTop: space.sm }}>
            <Button small title="Change" kind="secondary" onPress={() => setEditing(t)} style={{ flex: 1 }} />
            <Button small title="End team" kind="ghost" onPress={() => end(t)} style={{ flex: 1 }} />
          </Row>
        </View>
      ))}
      {d && !d.teams.length ? <EmptyState icon="team" title="No teams yet" body="Choose a leader and tick the people in the team. It takes one step." /> : null}
    </Page>
  );
}

function TeamForm({ d, team, onDone }: { d: Teams; team: Team | null; onDone: () => void }) {
  const [leader, setLeader] = useState<number | null>(team?.leaderId ?? null);
  const [members, setMembers] = useState<ReadonlySet<number>>(new Set(team?.memberIds ?? []));
  const [name, setName] = useState(team?.name ?? '');
  const [named, setNamed] = useState(!!team);
  const [find, setFind] = useState('');
  const [busy, run] = useJob();
  const other = (id: string | null) => (id && id !== team?.id ? d.teams.find((t) => t.id === id)?.name : undefined);
  const wanted = find.trim().toLowerCase();
  const people = d.people.filter((p) => `${p.name} ${p.designation}`.toLowerCase().includes(wanted));
  const boss = d.people.find((p) => p.id === leader);

  const choose = (p: Person) => {
    setLeader(p.id);
    setMembers((m) => new Set([...m].filter((x) => x !== p.id)));
    if (!named) setName(`${p.name.split(' ')[0]}’s team`);
    setFind('');
  };
  const toggle = (id: number) =>
    setMembers((m) => {
      const next = new Set(m);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Page title={team ? `Change ${team.name}` : 'Make a team'} subtitle="Choose the leader, tick the people, save.">
      <SectionHeader title="1. Who leads?" />
      {boss ? (
        <Card padded={false}>
          <ListRow title={boss.name} subtitle={boss.designation} right={<Button small title="Change" kind="ghost" onPress={() => setLeader(null)} />} />
        </Card>
      ) : null}
      {boss ? <Field label="Team name" value={name} maxLength={80} onChangeText={(v) => { setName(v); setNamed(true); }} /> : null}
      {boss ? <SectionHeader title={`2. Who is in the team? (${members.size})`} /> : null}
      <Field label="Find a name" value={find} onChangeText={setFind} autoCorrect={false} />
      <Card padded={false}>
        {people
          .filter((p) => (boss ? !p.isOwner && p.id !== leader : true))
          .map((p, i) => {
            const on = members.has(p.id);
            const now = other(p.inTeam);
            return (
              <View key={p.id}>
                {i ? <Divider inset={space.lg} /> : null}
                {boss ? (
                  <Tick on={on} title={p.name} subtitle={`${p.designation}${now ? ` · now in ${now}, will move` : ''}${other(p.leadsTeam) ? ` · leads ${other(p.leadsTeam)}` : ''}`} onPress={() => toggle(p.id)} />
                ) : (
                  <ListRow title={p.name} subtitle={p.designation} onPress={() => choose(p)} />
                )}
              </View>
            );
          })}
        {!people.length ? (
          <Txt variant="caption" tone="faint" style={{ padding: space.lg }}>
            Nobody by that name.
          </Txt>
        ) : null}
      </Card>
      <Row>
        <Button title="Cancel" kind="secondary" onPress={onDone} style={{ flex: 1 }} />
        <Button
          title={team ? 'Save team' : 'Make team'}
          icon="check"
          loading={busy}
          disabled={!leader || !members.size || name.trim().length < 2}
          style={{ flex: 1 }}
          onPress={() => void run(() => api('/teams', { body: { id: team ? Number(team.id) : null, name, leaderId: leader, memberIds: [...members] } })).then((ok) => ok && onDone())}
        />
      </Row>
    </Page>
  );
}

function Tick({ on, title, subtitle, onPress }: { on: boolean; title: string; subtitle: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={title}
      onPress={() => {
        tap();
        onPress();
      }}>
      <ListRow title={title} subtitle={subtitle} left={<Icon name={on ? 'checkCircle' : 'circle'} size={22} color={on ? t.primary : t.textFaint} />} />
    </Pressable>
  );
}
