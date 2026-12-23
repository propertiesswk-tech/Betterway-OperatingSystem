import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../../../lib/api';
import { extractErrorMessage } from '../../../lib/http-messages';
import { useLiveReload } from '../../../lib/live';
import { useToast } from '../../../lib/toast';
import { count, Field, INPUT, MUTED, Pill } from '../../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, SectionCard, SkeletonRows } from '../../../ui/kit';

interface Person {
  id: number;
  name: string;
  designation: string;
  isOwner: boolean;
  inTeam: string | null;
  leadsTeam: string | null;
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

export function TeamsPanel({ onOpenPerson }: { onOpenPerson: (id: number) => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ people: Person[]; teams: Team[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Team | 'new' | null>(null);
  const [ending, setEnding] = useState<Team | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await apiGet('/api/v1/teams'));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the teams'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['team']);

  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return <SkeletonRows rows={5} />;
  const free = data.people.filter((p) => !p.isOwner && !p.inTeam && !p.leadsTeam);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={`text-sm ${MUTED}`}>{free.length ? `Not in a team yet: ${free.map((p) => p.name).join(', ')}` : 'Everyone is in a team.'}</p>
        <ActionButton variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setEditing('new')} data-testid="make-team">Make a team</ActionButton>
      </div>
      {data.teams.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="team-cards">
          {data.teams.map((t) => (
            <SectionCard
              key={t.id}
              title={t.name}
              subtitle={count(t.members.length, 'member')}
              actions={
                <>
                  <ActionButton size="sm" onClick={() => setEditing(t)}>Change</ActionButton>
                  <ActionButton size="sm" variant="ghost" onClick={() => setEnding(t)}>End team</ActionButton>
                </>
              }
            >
              <button type="button" disabled={!t.leaderId} onClick={() => t.leaderId && onOpenPerson(t.leaderId)} className="block w-full rounded-xl border border-[#D7B158]/50 bg-[#D7B158]/10 px-3 py-2 text-left enabled:cursor-pointer enabled:hover:bg-[#D7B158]/20">
                <span className="flex items-center justify-between gap-2 text-sm font-bold">{t.leaderId ? t.leaderName : 'No leader yet'}<Pill tone="gold">Leader</Pill></span>
                <span className={`block text-xs ${MUTED}`}>{t.leaderTitle}</span>
              </button>
              <ul className="mt-2 divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                {t.members.map((m) => (
                  <li key={m.id} style={{ paddingLeft: (m.depth - 1) * 14 }}>
                    <button type="button" onClick={() => onOpenPerson(m.id)} className="w-full py-2 text-left cursor-pointer hover:text-[#0E6954]">
                      <span className="block text-sm font-semibold">{m.name}</span>
                      <span className={`block text-xs ${MUTED}`}>{m.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {t.vacant.length ? <p className={`mt-2 text-xs ${MUTED}`}>Empty positions: {t.vacant.join(', ')}</p> : null}
            </SectionCard>
          ))}
        </div>
      ) : (
        <SectionCard><EmptyState icon={<Users className="w-5 h-5" />} title="No teams yet" description="Choose a leader and tick the people in the team. It takes one step." /></SectionCard>
      )}
      {editing ? <TeamDialog team={editing === 'new' ? null : editing} people={data.people} teams={data.teams} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} /> : null}
      {ending ? (
        <ModalDialog
          open
          onClose={() => setEnding(null)}
          title={`End ${ending.name}?`}
          maxWidth="max-w-md"
          footer={
            <>
              <ActionButton variant="ghost" onClick={() => setEnding(null)}>Keep the team</ActionButton>
              <ActionButton
                variant="danger"
                onClick={() => {
                  apiDelete(`/api/v1/teams/${ending.id}`)
                    .then(() => { toast.success('Team ended'); setEnding(null); void load(); })
                    .catch((e) => toast.error(e));
                }}
              >
                End team
              </ActionButton>
            </>
          }
        >
          <p className="text-sm">{ending.leaderName} will no longer see the work and attendance of these {ending.members.length} people. Nobody’s sign-in, records or past work are removed.</p>
        </ModalDialog>
      ) : null}
    </div>
  );
}

function TeamDialog({ team, people, teams, onClose, onSaved }: { team: Team | null; people: Person[]; teams: Team[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [leader, setLeader] = useState(team?.leaderId ? String(team.leaderId) : '');
  const [name, setName] = useState(team?.name ?? '');
  const [named, setNamed] = useState(!!team);
  const [members, setMembers] = useState<Set<number>>(new Set(team?.memberIds ?? []));
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const teamName = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);
  const list = people.filter((p) => !p.isOwner && String(p.id) !== leader && `${p.name} ${p.designation}`.toLowerCase().includes(find.trim().toLowerCase()));

  const chooseLeader = (id: string) => {
    setLeader(id);
    setMembers((m) => new Set([...m].filter((x) => String(x) !== id)));
    const p = people.find((x) => String(x.id) === id);
    if (p && !named) setName(`${p.name.split(' ')[0]}’s team`);
  };
  const toggle = (id: number) => setMembers((m) => { const n = new Set(m); if (!n.delete(id)) n.add(id); return n; });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/v1/teams', { id: team ? Number(team.id) : null, name, leaderId: Number(leader), memberIds: [...members] });
      toast.success(team ? 'Team changed' : 'Team made. The leader and the members have been told.');
      onSaved();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title={team ? `Change ${team.name}` : 'Make a team'} subtitle="Choose the leader, tick the people, save." maxWidth="max-w-xl">
      <form onSubmit={save} className="space-y-4" data-testid="team-form">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="1. Who leads?">
            <select required value={leader} onChange={(e) => chooseLeader(e.target.value)} className={INPUT} name="leader">
              <option value="">Choose the leader…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}
            </select>
          </Field>
          <Field label="Team name">
            <input required minLength={2} maxLength={80} value={name} onChange={(e) => { setName(e.target.value); setNamed(true); }} className={INPUT} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold">2. Who is in the team? ({members.size} chosen)</legend>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a name" aria-label="Find a name" className={INPUT} />
          <ul className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
            {list.map((p) => {
              const other = p.inTeam && p.inTeam !== team?.id ? teamName.get(p.inTeam) : null;
              return (
                <li key={p.id}>
                  <label className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-[var(--bwos-surface-2,#F6F4EF)]">
                    <input type="checkbox" checked={members.has(p.id)} onChange={() => toggle(p.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{p.name}</span>
                      <span className={`block text-xs ${MUTED}`}>{p.designation}{other ? ` · now in ${other}, will move` : ''}</span>
                    </span>
                    {p.leadsTeam && p.leadsTeam !== team?.id ? <Pill tone="gold">{`Leads ${teamName.get(p.leadsTeam) ?? 'a team'}`}</Pill> : null}
                  </label>
                </li>
              );
            })}
            {list.length ? null : <li className={`px-3 py-4 text-xs ${MUTED}`}>Nobody by that name.</li>}
          </ul>
        </fieldset>
        <div className="flex justify-end gap-2">
          <ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton>
          <ActionButton type="submit" variant="primary" loading={busy} disabled={!leader || !members.size}>{team ? 'Save team' : 'Make team'}</ActionButton>
        </div>
      </form>
    </ModalDialog>
  );
}
