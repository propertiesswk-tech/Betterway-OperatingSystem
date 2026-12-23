import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Page, useJob } from '@/components/page';
import { Badge, Button, Card, Chip, Divider, EmptyState, Field, ListRow, Row, SectionHeader, Txt } from '@/components/ui';
import { Tick } from '@/components/tick';
import { api } from '@/lib/api';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Person = { id: number; name: string; designation: string; isOwner: boolean; inTeams: string[]; leadsTeams: string[] };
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
type Change = { add?: number[]; remove?: number[]; from?: number; leaderId?: number; name?: string };
/** What the person is doing: a new team, adding people to a team, or choosing its leader. */
type Job = { kind: 'new'; start: number[] } | { kind: 'add' | 'lead'; team: Team } | null;

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const inNone = (p: Person) => !p.isOwner && !p.inTeams.length && !p.leadsTeams.length;
/** "Leads Sales. In Bank Desk": all teams of a person, without the one on the screen. */
function teamsOf(p: Person, teams: Team[], here?: string): string {
  const say = (ids: string[]) => ids.filter((id) => id !== here).map((id) => teams.find((t) => t.id === id)?.name).filter(Boolean).join(', ');
  const leads = say(p.leadsTeams);
  const inside = say(p.inTeams);
  return [leads && `Leads ${leads}`, inside && `In ${inside}`].filter(Boolean).join('. ');
}
/** "Sara’s team", or "Sara’s team 2" when there is one already. */
function suggestName(boss: Person, teams: Team[]): string {
  const base = `${first(boss.name)}’s team`;
  let n = 1;
  while (teams.some((t) => t.name === (n > 1 ? `${base} ${n}` : base))) n++;
  return n > 1 ? `${base} ${n}` : base;
}
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** Owners, HR and the office admin: tap people into a team, make a new one, change the leader. Every tap is saved at once. */
export default function TeamBuilder() {
  const res = useApi<Teams>('/teams', { areas: ['team', 'users'] });
  const [job, setJob] = useState<Job>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, run] = useJob();
  const d = res.data;
  const save = (work: () => Promise<unknown>) => run(() => work().then(res.reload));
  const change = (t: Team, body: Change) => save(() => api(`/teams/${t.id}`, { method: 'PATCH', body }));

  if (d && job) {
    return (
      <PickPeople
        key={job.kind === 'new' ? 'new' : `${job.kind}-${job.team.id}`}
        d={d}
        job={job}
        busy={busy}
        onClose={() => setJob(null)}
        onSave={(body) =>
          void save(() => (job.kind === 'new' ? api('/teams', { body }) : api(`/teams/${job.team.id}`, { method: 'PATCH', body }))).then((ok) => {
            if (ok) {
              setJob(null);
              setPicked([]);
            }
          })
        }
      />
    );
  }

  const free = d?.people.filter(inNone) ?? [];
  const waiting = picked.filter((id) => free.some((p) => p.id === id));
  const end = (t: Team) =>
    Alert.alert(`End ${t.name}?`, `${t.leaderId ? t.leaderName : 'The leader'} will no longer see the work and attendance of these ${people(t.members.length)}. Nobody’s sign-in, records or past work are removed.`, [
      { text: 'Keep the team', style: 'cancel' },
      { text: 'End team', style: 'destructive', onPress: () => void save(() => api(`/teams/${t.id}`, { method: 'DELETE' })) },
    ]);
  return (
    <Page title="Make and change teams" subtitle="Tap people into a team. The leader sees their attendance, work and plans at once." feed={res}>
      {d ? <Button title="New team" icon="plus" onPress={() => setJob({ kind: 'new', start: [] })} /> : null}
      {free.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Not in a team yet" />
          <Txt variant="caption" tone="muted">
            Tap the names, then tap the team they join.
          </Txt>
          <Row style={{ flexWrap: 'wrap' }}>
            {free.map((p) => (
              <Chip key={p.id} label={p.name} selected={waiting.includes(p.id)} onPress={() => setPicked(waiting.includes(p.id) ? waiting.filter((x) => x !== p.id) : [...waiting, p.id])} />
            ))}
          </Row>
          {waiting.length ? (
            <Card>
              <Txt variant="field">{`Put ${people(waiting.length)} in:`}</Txt>
              <Row style={{ flexWrap: 'wrap', marginTop: space.sm }}>
                {d?.teams
                  .filter((t) => t.leaderId)
                  .map((t) => <Button key={t.id} small kind="secondary" title={t.name} disabled={busy} onPress={() => void change(t, { add: waiting }).then((ok) => ok && setPicked([]))} />)}
                <Button small kind="secondary" icon="plus" title="A new team" onPress={() => setJob({ kind: 'new', start: waiting })} />
              </Row>
            </Card>
          ) : null}
        </View>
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
            {t.members.map((m) => {
              const key = `${t.id}:${m.id}`;
              const direct = t.memberIds.includes(m.id);
              const p = d.people.find((x) => x.id === m.id);
              const also = p ? teamsOf(p, d.teams, t.id) : '';
              const free = d.teams.filter((x) => x.id !== t.id && x.leaderId && x.leaderId !== m.id && !x.memberIds.includes(m.id));
              return (
                <View key={m.id} style={{ paddingLeft: Math.min(m.depth - 1, 3) * space.lg }}>
                  <Divider inset={space.lg} />
                  <ListRow
                    title={m.name}
                    subtitle={also ? `${m.title}. Also: ${also}` : m.title}
                    chevron={false}
                    right={direct ? <Button small kind="ghost" title={open === key ? 'Close' : 'Change'} onPress={() => setOpen(open === key ? null : key)} /> : undefined}
                    onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(m.id) } })}
                  />
                  {open === key ? (
                    <View style={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md }}>
                      {free.length
                        ? ([['Also in', false], ['Move to', true]] as const).map(([label, moves]) => (
                            <View key={label} style={{ gap: 6 }}>
                              <Txt variant="caption" tone="muted">
                                {label}
                              </Txt>
                              <Row style={{ flexWrap: 'wrap' }}>
                                {free.map((x) => (
                                  <Button key={x.id} small kind="secondary" title={x.name} disabled={busy} onPress={() => void change(x, { add: [m.id], ...(moves && { from: Number(t.id) }) }).then((ok) => ok && setOpen(null))} />
                                ))}
                              </Row>
                            </View>
                          ))
                        : null}
                      <Row style={{ flexWrap: 'wrap' }}>
                        <Button small kind="secondary" title="Make leader" disabled={busy} onPress={() => void change(t, { leaderId: m.id }).then((ok) => ok && setOpen(null))} />
                        <Button small kind="danger" title="Take out" disabled={busy} onPress={() => void change(t, { remove: [m.id] }).then((ok) => ok && setOpen(null))} />
                      </Row>
                    </View>
                  ) : null}
                </View>
              );
            })}
            {t.vacant.length ? (
              <Txt variant="caption" tone="faint" style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>{`Empty positions: ${t.vacant.join(', ')}`}</Txt>
            ) : null}
          </Card>
          <Row style={{ marginTop: space.sm, flexWrap: 'wrap' }}>
            <Button small title="Add people" icon="personAdd" disabled={!t.leaderId} onPress={() => setJob({ kind: 'add', team: t })} style={{ flexGrow: 1 }} />
            <Button small title={t.leaderId ? 'Change leader' : 'Choose leader'} kind="secondary" onPress={() => setJob({ kind: 'lead', team: t })} style={{ flexGrow: 1 }} />
            <Button small title="End team" kind="ghost" onPress={() => end(t)} />
          </Row>
        </View>
      ))}
      {d && !d.teams.length ? <EmptyState icon="team" title="No teams yet" body="Press New team, tap the leader, then tap the people." /> : null}
    </Page>
  );
}

function PickPeople({ d, job, busy, onClose, onSave }: {
  d: Teams;
  job: NonNullable<Job>;
  busy: boolean;
  onClose: () => void;
  onSave: (body: Change & { memberIds?: number[] }) => void;
}) {
  const [leader, setLeader] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number[]>(job.kind === 'new' ? job.start : []);
  const [typed, setTyped] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const making = job.kind === 'new';
  const team = making ? null : job.team;
  const boss = d.people.find((p) => p.id === leader);
  const name = typed ?? (making ? (boss ? suggestName(boss, d.teams) : '') : team!.name);
  const wanted = find.trim().toLowerCase();
  const list = d.people
    .filter((p) => `${p.name} ${p.designation}`.toLowerCase().includes(wanted))
    .filter((p) =>
      job.kind === 'new'
        ? !boss || p.id === leader || !p.isOwner
        : job.kind === 'add'
          ? !p.isOwner && p.id !== job.team.leaderId && !job.team.memberIds.includes(p.id)
          : p.id !== job.team.leaderId,
    )
    .sort((a, b) => Number(!inNone(a)) - Number(!inNone(b)));
  const where = (p: Person) => teamsOf(p, d.teams, team?.id) || p.designation || 'No team';
  const onTap = (id: number) => {
    if (job.kind === 'lead') setLeader(id === leader ? null : id);
    else if (making && id === leader) setLeader(null);
    else if (making && !leader) {
      setLeader(id);
      setChosen((c) => c.filter((x) => x !== id));
      setFind('');
    } else setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  };
  const text =
    job.kind === 'lead'
      ? { title: `Who leads ${job.team.name}?`, hint: job.team.leaderId ? `${first(job.team.leaderName)} stays in the team.` : 'Tap the leader.', button: 'Save leader' }
      : job.kind === 'add'
        ? { title: `Add to ${job.team.name}`, hint: 'Tap everyone who joins. They also stay in the teams they are in now.', button: chosen.length ? `Add ${people(chosen.length)}` : 'Add' }
        : { title: 'New team', hint: boss ? `${boss.name} leads. Now tap everyone in the team. People in another team stay there too.` : 'Tap the person who leads the team.', button: chosen.length ? `Create team with ${people(chosen.length)}` : 'Create team' };
  const ready = job.kind === 'add' ? chosen.length > 0 : !!leader && name.trim().length >= 2;

  return (
    <Page title={text.title} subtitle={text.hint}>
      {making && boss ? <Field label="Team name" value={name} maxLength={80} onChangeText={setTyped} /> : null}
      {d.people.length > 8 ? <Field label="Find a name" value={find} onChangeText={setFind} autoCorrect={false} /> : null}
      <Card padded={false}>
        {list.map((p, i) => (
          <View key={p.id}>
            {i ? <Divider inset={space.lg} /> : null}
            <Tick on={p.id === leader || chosen.includes(p.id)} leader={p.id === leader} title={p.name} subtitle={where(p)} onPress={() => onTap(p.id)} />
          </View>
        ))}
        {!list.length ? (
          <Txt variant="caption" tone="faint" style={{ padding: space.lg }}>
            {wanted ? 'Nobody by that name.' : 'Everyone is in this team.'}
          </Txt>
        ) : null}
      </Card>
      <Row>
        <Button title="Cancel" kind="secondary" onPress={onClose} />
        <Button
          title={text.button}
          icon="check"
          loading={busy}
          disabled={!ready}
          style={{ flex: 1 }}
          onPress={() => onSave(job.kind === 'add' ? { add: chosen } : job.kind === 'lead' ? { leaderId: leader! } : { name: name.trim(), leaderId: leader!, memberIds: chosen })}
        />
      </Row>
    </Page>
  );
}
