import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Plus, UserPlus, Users } from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../../../lib/api';
import { extractErrorMessage } from '../../../lib/http-messages';
import { useLiveReload } from '../../../lib/live';
import { useToast } from '../../../lib/toast';
import { count, Field, INPUT, MUTED, Pill } from '../../../components/staff/bits';
import { PeopleTiles } from '../../../components/staff/people-tiles';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, SectionCard, SkeletonRows } from '../../../ui/kit';

interface Person {
  id: number;
  name: string;
  designation: string;
  isOwner: boolean;
  /** A person can be in several teams and lead some of them. */
  inTeams: string[];
  leadsTeams: string[];
}
interface Team {
  id: string;
  name: string;
  leaderId: number | null;
  leaderName: string;
  leaderTitle: string;
  memberIds: number[];
  members: Array<{ id: number; name: string; title: string; depth: number }>;
  vacant: string[];
}
interface Change {
  add?: number[];
  remove?: number[];
  /** The people added leave this team. Without it they are in both. */
  from?: number;
  leaderId?: number;
  name?: string;
}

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
const LINE = 'border-[var(--bwos-border,rgba(7,14,26,0.12))]';

/** Teams on one screen: tap people into a team, make a new one, change the leader. Every tap is saved at once. */
export function TeamsPanel({ onOpenPerson }: { onOpenPerson: (id: number) => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ people: Person[]; teams: Team[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState<number[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const [ending, setEnding] = useState<Team | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await apiGet('/api/v1/teams'));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the teams'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  // "New Team" in the New menu opens the form straight away.
  const [params, setParams] = useSearchParams();
  const startNew = params.get('new') === '1';
  useEffect(() => {
    if (!startNew) return;
    setMaking([]);
    setParams({ tab: 'teams' }, { replace: true });
  }, [startNew, setParams]);
  useLiveReload(load, ['team']);

  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return <SkeletonRows rows={5} />;
  const { people, teams } = data;
  const names = (ids: number[]) => ids.map((id) => first(people.find((p) => p.id === id)?.name ?? '')).join(', ');
  const free = people.filter(inNone);
  const waiting = picked.filter((id) => free.some((p) => p.id === id));

  /** Runs one change, says what happened and shows the new teams. */
  async function run(work: Promise<unknown>, done: string): Promise<boolean> {
    setBusy(true);
    try {
      await work;
      toast.success(done);
      await load();
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const change = (t: Team, c: Change, done: string) => run(apiPatch(`/api/v1/teams/${t.id}`, c), done);

  return (
    <div className="space-y-4">
      {making ? (
        <NewTeam
          people={people}
          teams={teams}
          start={making}
          busy={busy}
          onCancel={() => setMaking(null)}
          onSave={(t) => run(apiPost('/api/v1/teams', t), `${t.name} is ready. Everyone in it has been told.`).then((ok) => { if (ok) { setMaking(null); setPicked([]); } })}
        />
      ) : (
        <ActionButton variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setMaking([])} data-testid="new-team">New team</ActionButton>
      )}

      {free.length && !making ? (
        <SectionCard title="Not in a team yet" subtitle="Tap the names, then tap the team they join." testId="free-people">
          <div className="flex flex-wrap gap-2">
            {free.map((p) => {
              const on = waiting.includes(p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => setPicked(on ? waiting.filter((x) => x !== p.id) : [...waiting, p.id])} className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold cursor-pointer ${on ? 'border-[#0E6954] bg-[#0E6954]/10 dark:border-[#4FC3A1]' : `${LINE} hover:bg-[var(--bwos-surface-2,#F6F4EF)]`}`}>
                  {on ? <Check className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#4FC3A1]" aria-hidden /> : null}{p.name}
                </button>
              );
            })}
          </div>
          {waiting.length ? (
            <div className={`mt-3 flex flex-wrap items-center gap-2 border-t pt-3 ${LINE}`} data-testid="put-in-team">
              <span className="text-sm">Put {names(waiting)} in:</span>
              {teams.filter((t) => t.leaderId).map((t) => (
                <ActionButton key={t.id} size="sm" disabled={busy} onClick={() => void change(t, { add: waiting }, `${names(waiting)} joined ${t.name}`).then((ok) => ok && setPicked([]))}>{t.name}</ActionButton>
              ))}
              <ActionButton size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setMaking(waiting)}>A new team</ActionButton>
            </div>
          ) : null}
        </SectionCard>
      ) : null}

      {teams.length ? (
        <div className="grid items-start gap-4 lg:grid-cols-2" data-testid="team-cards">
          {teams.map((t) => (
            <TeamCard
              key={t.id}
              team={t}
              people={people}
              teams={teams}
              busy={busy}
              adding={adding === t.id}
              setAdding={(on) => setAdding(on ? t.id : null)}
              change={(c, done) => change(t, c, done)}
              join={(id, to, move) => change(to, { add: [id], ...(move && { from: Number(t.id) }) }, move ? `${names([id])} moved to ${to.name}` : `${names([id])} is now also in ${to.name}`)}
              onEnd={() => setEnding(t)}
              onOpenPerson={onOpenPerson}
            />
          ))}
        </div>
      ) : making ? null : (
        <SectionCard><EmptyState icon={<Users className="w-5 h-5" />} title="No teams yet" description="Press New team, tap the leader, then tap the people." /></SectionCard>
      )}

      {ending ? (
        <ModalDialog
          open
          onClose={() => setEnding(null)}
          title={`End ${ending.name}?`}
          maxWidth="max-w-md"
          footer={
            <>
              <ActionButton variant="ghost" onClick={() => setEnding(null)}>Keep the team</ActionButton>
              <ActionButton variant="danger" loading={busy} onClick={() => void run(apiDelete(`/api/v1/teams/${ending.id}`), 'Team ended').then((ok) => ok && setEnding(null))}>End team</ActionButton>
            </>
          }
        >
          <p className="text-sm">{ending.leaderId ? ending.leaderName : 'The leader'} will no longer see the work and attendance of these {count(ending.members.length, 'person', 'people')}. Nobody’s sign-in, records or past work are removed.</p>
        </ModalDialog>
      ) : null}
    </div>
  );
}

function NewTeam({ people, teams, start, busy, onCancel, onSave }: {
  people: Person[];
  teams: Team[];
  start: number[];
  busy: boolean;
  onCancel: () => void;
  onSave: (t: { name: string; leaderId: number; memberIds: number[] }) => void;
}) {
  const [leader, setLeader] = useState<number | null>(null);
  const [members, setMembers] = useState<number[]>(start);
  const [typed, setTyped] = useState<string | null>(null);
  const boss = people.find((p) => p.id === leader);
  const name = typed ?? (boss ? suggestName(boss, teams) : '');
  const where = (p: Person) => teamsOf(p, teams) || p.designation || 'No team';
  const tapped = (id: number) => {
    if (id === leader) setLeader(null);
    else if (!leader) { setLeader(id); setMembers((m) => m.filter((x) => x !== id)); }
    else setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  };
  return (
    <SectionCard title="New team" subtitle={boss ? `${boss.name} leads. Now tap everyone in the team.` : 'Tap the person who leads the team.'} testId="new-team-form">
      <form onSubmit={(e) => { e.preventDefault(); if (leader) onSave({ name: name.trim(), leaderId: leader, memberIds: members }); }} className="space-y-4">
        <PeopleTiles top={inNone} people={people.filter((p) => !boss || p.id === leader || !p.isOwner)} chosen={leader ? [leader, ...members] : members} leader={leader} where={where} onTap={tapped} />
        {boss ? (
          <div className="max-w-sm">
            <Field label="Team name"><input required minLength={2} maxLength={80} value={name} onChange={(e) => setTyped(e.target.value)} className={INPUT} /></Field>
          </div>
        ) : null}
        <p className={`text-xs ${MUTED}`}>Somebody in another team stays there too. A person can be in several teams and lead more than one.</p>
        <div className="flex flex-wrap gap-2">
          <ActionButton type="submit" variant="primary" loading={busy} disabled={!leader || name.trim().length < 2}>{members.length ? `Create team with ${count(members.length, 'person', 'people')}` : 'Create team'}</ActionButton>
          <ActionButton variant="ghost" onClick={onCancel}>Cancel</ActionButton>
        </div>
      </form>
    </SectionCard>
  );
}

function TeamCard({ team, people, teams, busy, adding, setAdding, change, join, onEnd, onOpenPerson }: {
  team: Team;
  people: Person[];
  teams: Team[];
  busy: boolean;
  adding: boolean;
  setAdding: (on: boolean) => void;
  change: (c: Change, done: string) => Promise<boolean>;
  /** Into another team as well, or out of this one and into the other. */
  join: (id: number, to: Team, move: boolean) => Promise<boolean>;
  onEnd: () => void;
  onOpenPerson: (id: number) => void;
}) {
  const [chosen, setChosen] = useState<number[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [leading, setLeading] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const others = teams.filter((t) => t.id !== team.id && t.leaderId);
  const canJoin = people.filter((p) => !p.isOwner && p.id !== team.leaderId && !team.memberIds.includes(p.id));
  const where = (p: Person) => teamsOf(p, teams, team.id) || p.designation || 'No team';
  const close = () => { setAdding(false); setChosen([]); };
  const direct = new Set(team.memberIds);
  return (
    <SectionCard
      title={team.name}
      subtitle={count(team.members.length, 'member')}
      testId={`team-${team.id}`}
      actions={
        <>
          <ActionButton size="sm" variant="ghost" onClick={() => setRename(rename === null ? team.name : null)}>Rename</ActionButton>
          <ActionButton size="sm" variant="ghost" onClick={onEnd}>End team</ActionButton>
        </>
      }
    >
      {rename !== null ? (
        <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void change({ name: rename.trim() }, 'Name changed').then((ok) => ok && setRename(null)); }}>
          <input autoFocus required minLength={2} maxLength={80} value={rename} onChange={(e) => setRename(e.target.value)} aria-label="Team name" className={INPUT} />
          <ActionButton type="submit" variant="primary" loading={busy} disabled={!team.leaderId}>Save name</ActionButton>
        </form>
      ) : null}
      <div className="flex items-center gap-2 rounded-xl border border-[#D7B158]/50 bg-[#D7B158]/10 px-3 py-2">
        <button type="button" disabled={!team.leaderId} onClick={() => team.leaderId && onOpenPerson(team.leaderId)} className="min-w-0 flex-1 text-left enabled:cursor-pointer enabled:hover:text-[#0E6954] dark:enabled:hover:text-[#4FC3A1]">
          <span className="flex items-center gap-2 text-sm font-bold"><span className="truncate">{team.leaderId ? team.leaderName : 'No leader yet'}</span><Pill tone="gold">Leader</Pill></span>
          <span className={`block truncate text-xs ${MUTED}`}>{team.leaderTitle}</span>
        </button>
        <ActionButton size="sm" variant="ghost" aria-expanded={leading} onClick={() => setLeading(!leading)}>{leading ? 'Close' : team.leaderId ? 'Change leader' : 'Choose leader'}</ActionButton>
      </div>
      {leading ? (
        <div className={`mt-2 rounded-xl border p-3 ${LINE}`}>
          <p className="mb-2 text-xs font-semibold">Tap the new leader{team.leaderId ? `. ${first(team.leaderName)} stays in the team.` : '.'}</p>
          <PeopleTiles
            top={inNone}
            people={people.filter((p) => p.id !== team.leaderId)}
            chosen={[]}
            where={where}
            busy={busy}
            onTap={(id) => void change({ leaderId: id }, `${people.find((p) => p.id === id)?.name} now leads ${team.name}`).then((ok) => ok && setLeading(false))}
          />
        </div>
      ) : null}
      <ul className="mt-2 divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
        {team.members.map((m) => {
          const p = people.find((x) => x.id === m.id);
          const also = p ? teamsOf(p, teams, team.id) : '';
          const free = others.filter((t) => t.leaderId !== m.id && !t.memberIds.includes(m.id));
          return (
          <li key={m.id} style={{ paddingLeft: (m.depth - 1) * 14 }}>
            <div className="flex items-center gap-2 py-1.5">
              <button type="button" onClick={() => onOpenPerson(m.id)} className="min-w-0 flex-1 text-left cursor-pointer hover:text-[#0E6954] dark:hover:text-[#4FC3A1]">
                <span className="block truncate text-sm font-semibold">{m.name}</span>
                <span className={`block truncate text-xs ${MUTED}`}>{also ? `${m.title}. Also: ${also}` : m.title}</span>
              </button>
              {direct.has(m.id) ? <ActionButton size="sm" variant="ghost" aria-expanded={open === m.id} aria-label={`Change the teams of ${m.name}`} onClick={() => setOpen(open === m.id ? null : m.id)}>{open === m.id ? 'Close' : 'Change'}</ActionButton> : null}
            </div>
            {open === m.id ? (
              <div className="space-y-2 pb-3" data-testid={`move-${m.id}`}>
                {free.length ? ([['Also in', false], ['Move to', true]] as const).map(([label, moves]) => (
                  <div key={label} className="flex flex-wrap items-center gap-2">
                    <span className={`w-16 shrink-0 text-xs ${MUTED}`}>{label}</span>
                    {free.map((t) => <ActionButton key={t.id} size="sm" disabled={busy} aria-label={`${label} ${t.name}`} onClick={() => void join(m.id, t, moves)}>{t.name}</ActionButton>)}
                  </div>
                )) : null}
                <div className="flex flex-wrap gap-2">
                <ActionButton size="sm" disabled={busy} onClick={() => void change({ leaderId: m.id }, `${m.name} now leads ${team.name}`)}>Make leader</ActionButton>
                <ActionButton size="sm" variant="danger" disabled={busy} onClick={() => void change({ remove: [m.id] }, `${m.name} is out of ${team.name}`)}>Take out</ActionButton>
                </div>
              </div>
            ) : null}
          </li>
          );
        })}
      </ul>
      {team.vacant.length ? <p className={`mt-2 text-xs ${MUTED}`}>Empty positions: {team.vacant.join(', ')}</p> : null}
      {adding ? (
        <div className={`mt-3 rounded-xl border p-3 ${LINE}`} data-testid="add-people">
          <p className="mb-2 text-xs"><strong className="block">Tap everyone who joins {team.name}</strong><span className={MUTED}>They also stay in the teams they are in now.</span></p>
          <PeopleTiles top={inNone} people={canJoin} chosen={chosen} where={where} onTap={(id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))} />
          <div className="mt-3 flex flex-wrap gap-2">
            <ActionButton variant="primary" loading={busy} disabled={!chosen.length} onClick={() => void change({ add: chosen }, `${count(chosen.length, 'person', 'people')} joined ${team.name}`).then((ok) => ok && close())}>{chosen.length ? `Add ${count(chosen.length, 'person', 'people')}` : 'Add'}</ActionButton>
            <ActionButton variant="ghost" onClick={close}>Cancel</ActionButton>
          </div>
        </div>
      ) : (
        <ActionButton className="mt-3 w-full" icon={<UserPlus className="w-4 h-4" />} disabled={!team.leaderId} onClick={() => setAdding(true)}>Add people</ActionButton>
      )}
    </SectionCard>
  );
}
