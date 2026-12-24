import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Plus, Send, UserPlus, UsersRound } from 'lucide-react';
import { groupTitle, type CaseChoice, type CaseGroup, type CaseGroupRow, type GroupFollowUp } from '@shared/case-groups';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtRelativeTime } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { AREA, Chips, count, dayLabel, dubaiTime, Field, INPUT, MUTED, Pill } from '../../components/staff/bits';
import { PeopleTiles } from '../../components/staff/people-tiles';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows } from '../../ui/kit';
import { usePaged } from '../../components/paging';

// A group for one case (or one topic): its people, their updates, and follow-ups with a name and a day.

interface Person { id: number; name: string; designation: string }
const LINE = 'border-[var(--bwos-border,rgba(7,14,26,0.1))]';
const PANEL = `rounded-2xl border ${LINE} bg-[var(--bwos-surface,#FFFFFF)] shadow-sm`;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
const dubaiDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

function useFeed<T>(url: string | null, areas: string[], failed: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!url) return;
    try {
      setData(await apiGet<T>(url));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, failed));
    }
  }, [url, failed]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, areas);
  return { data, setData, error, load };
}

export function CaseGroupsPage() {
  const [params, setParams] = useSearchParams();
  const openId = Number(params.get('group')) || 0;
  const ref = params.get('ref') ?? '';
  const [show, setShow] = useState<'open' | 'mine' | 'closed'>('open');
  const [making, setMaking] = useState<CaseChoice | true | null>(null);
  const [blocked, setBlocked] = useState('');
  const { data, error, load } = useFeed<{ groups: CaseGroupRow[] }>('/api/v1/case-groups', ['groups', 'tasks', 'cases'], 'Could not load the groups');
  const go = (id: number) => setParams(id ? { group: String(id) } : {}, { replace: !!openId && !!id });

  // "Group" on a case: opens the group of that case, or the form for a new one with the case chosen.
  useEffect(() => {
    if (!ref) return;
    let live = true;
    void apiGet<{ cases: CaseChoice[] }>(`/api/v1/case-groups/cases?ref=${encodeURIComponent(ref)}`)
      .then(({ cases: [found] }) => {
        if (!live) return;
        if (found?.group?.canOpen) return setParams({ group: String(found.group.id) }, { replace: true });
        setParams({}, { replace: true });
        if (!found) return setBlocked('This case was not found, or it is not one of yours.');
        if (found.group) return setBlocked(`This case has a group: ${found.group.title}. Ask ${found.group.leader} to add you.`);
        setMaking(found);
      })
      .catch((e) => live && setBlocked(extractErrorMessage(e, 'Could not open the case')));
    return () => { live = false; };
  }, [ref, setParams]);

  const groups = data?.groups ?? [];
  const lists = { open: groups.filter((g) => g.open), mine: groups.filter((g) => g.open && g.mine), closed: groups.filter((g) => !g.open) };
  const rows = lists[show];
  const paged = usePaged(rows, { key: show, open: openId });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Case Groups"
        subtitle="One group for one case: everyone who works on it, their updates, and who does what by which day."
        actions={<ActionButton variant="primary" onClick={() => { setMaking(true); setBlocked(''); }} data-testid="new-case-group"><Plus className="w-4 h-4" /> New group</ActionButton>}
      />
      {blocked ? <div role="status" className="rounded-xl border border-[#D7B158]/50 bg-[#D7B158]/10 px-3 py-2 text-sm">{blocked}</div> : null}
      {making ? <NewGroup start={making === true ? null : making} onCancel={() => setMaking(null)} onOpen={(id) => { setMaking(null); go(id); }} /> : null}
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      <div className="grid gap-4 lg:grid-cols-[330px_minmax(0,1fr)] lg:items-start">
        <div className={`space-y-3 ${openId ? 'hidden lg:block' : ''}`}>
          <Chips
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { value: 'open', label: 'Open', count: lists.open.length },
              { value: 'mine', label: 'I am in', count: lists.mine.length },
              { value: 'closed', label: 'Closed', count: lists.closed.length },
            ]}
          />
          {!data && !error ? <SkeletonRows rows={4} /> : null}
          <ul className="space-y-2" data-testid="case-group-list">
            {paged.rows.map((g) => (
              <li key={g.id}>
                <button type="button" aria-current={g.id === openId || undefined} onClick={() => go(g.id)} className={`w-full cursor-pointer space-y-1 rounded-2xl border p-3 text-left text-xs ${g.id === openId ? 'border-[#0E6954] bg-[#0E6954]/8 dark:border-[#4FC3A1]' : `${LINE} bg-[var(--bwos-surface,#FFFFFF)] hover:bg-[var(--bwos-surface-2,#F6F4EF)]`}`}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words text-sm font-semibold">{g.title}</span>
                    {g.unread && g.id !== openId ? <span className="shrink-0 rounded-full bg-[#0E6954] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">{g.unread} new</span> : null}
                  </span>
                  {g.case ? <span className={`block ${MUTED}`}>{g.case.stageLabel}</span> : null}
                  <span className={`block line-clamp-2 break-words ${MUTED}`}>{g.last}</span>
                  <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {g.late ? <Pill tone="crimson">{g.late} late</Pill> : null}
                    {g.followUps ? <Pill tone="slate">{count(g.followUps, 'follow-up')}</Pill> : null}
                    <span className={MUTED}>{fmtRelativeTime(g.lastAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {paged.pager}
          {data && !rows.length && (show !== 'open' || openId) ? <p className={`text-xs ${MUTED}`}>{show === 'closed' ? 'No closed groups.' : 'No groups here yet.'}</p> : null}
        </div>
        {openId ? (
          <GroupView key={openId} id={openId} onBack={() => go(0)} />
        ) : data ? (
          <div className={`${PANEL} hidden lg:block`}>
            <EmptyState title={groups.length ? 'Choose a group' : 'No groups yet'} description={groups.length ? 'The updates and follow-ups open here.' : 'Press “New group”, choose the case and tap the people who work on it.'} icon={<UsersRound className="w-5 h-5" />} />
          </div>
        ) : null}
      </div>
      {data && !groups.length && !openId && !making ? <div className="lg:hidden"><EmptyState title="No groups yet" description="Press “New group”, choose the case and tap the people who work on it." icon={<UsersRound className="w-5 h-5" />} /></div> : null}
    </div>
  );
}

/** Which case, who leads, who is in it. The people already on the case are chosen for you. */
function NewGroup({ start, onCancel, onOpen }: { start: CaseChoice | null; onCancel: () => void; onOpen: (id: number) => void }) {
  const toast = useToast();
  const { user } = useMeta();
  const me = Number(user?.id);
  const [find, setFind] = useState('');
  const [cases, setCases] = useState<CaseChoice[] | null>(null);
  const [topic, setTopic] = useState(false);
  const [chosen, setChosen] = useState<CaseChoice | null>(start);
  const [people, setPeople] = useState<Person[]>([]);
  const [members, setMembers] = useState<number[]>([]);
  const [leader, setLeader] = useState(me);
  const [typed, setTyped] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const name = typed ?? (chosen ? groupTitle(chosen) : '');
  const ready = topic || !!chosen;

  useEffect(() => void apiGet<{ people: Person[] }>('/api/v1/case-groups/people').then((r) => setPeople(r.people)).catch((e) => toast.error(e)), [toast]);
  useEffect(() => {
    if (ready) return;
    const t = window.setTimeout(() => void apiGet<{ cases: CaseChoice[] }>(`/api/v1/case-groups/cases?q=${encodeURIComponent(find)}`).then((r) => setCases(r.cases)).catch((e) => toast.error(e)), find ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [find, ready, toast]);
  useEffect(() => setMembers([...new Set([me, ...(chosen?.peopleIds ?? [])])].filter(Boolean)), [chosen, me]);

  const tap = (id: number) => setMembers((m) => {
    const next = m.includes(id) ? m.filter((x) => x !== id) : [...m, id];
    if (!next.includes(leader)) setLeader(next[0] ?? 0);
    else if (!leader) setLeader(id);
    return next;
  });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { group } = await apiPost<{ group: CaseGroup }>('/api/v1/case-groups', { title: name.trim(), ref: chosen?.ref ?? '', leaderId: leader, memberIds: members, note: note.trim() });
      toast.success(`${group.title} is ready. Everyone in it has been told.`);
      onOpen(group.id);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title="New group"
      subtitle={!ready ? 'Which case is it for?' : 'Tap everyone who works on it. Then choose who leads.'}
      actions={<ActionButton size="sm" variant="ghost" onClick={onCancel}>Cancel</ActionButton>}
    >
      {!ready ? (
        <div className="space-y-3" data-testid="pick-case">
          <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Client name or reference" aria-label="Find a case" className={`${INPUT} max-w-md`} />
          {!cases ? <SkeletonRows rows={3} /> : (
            <ul className="grid max-h-80 gap-2 overflow-y-auto p-0.5 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">
              {cases.map((c) => (
                <li key={c.ref}>
                  <button type="button" disabled={!!c.group && !c.group.canOpen} onClick={() => (c.group ? onOpen(c.group.id) : setChosen(c))} className={`h-full w-full cursor-pointer rounded-xl border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${LINE} enabled:hover:bg-[var(--bwos-surface-2,#F6F4EF)]`}>
                    <span className="block truncate text-sm font-semibold">{c.client}</span>
                    <span className={`block truncate text-xs ${MUTED}`}>{c.ref}</span>
                    <span className={`block truncate text-xs ${MUTED}`}>{c.group ? (c.group.canOpen ? 'Has a group. Open it' : `Has a group. Ask ${c.group.leader}`) : c.stageLabel}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {cases && !cases.length ? <p className={`text-xs ${MUTED}`}>No case found. Check the name or the reference.</p> : null}
          <ActionButton size="sm" variant="ghost" onClick={() => setTopic(true)}>The group is not for one case</ActionButton>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={save} data-testid="new-group-form">
          <PeopleTiles people={people} chosen={members} leader={leader} where={(p) => (chosen?.peopleIds.includes(p.id) ? 'Works on this case' : p.designation || 'Staff')} top={(p) => p.id === me || !!chosen?.peopleIds.includes(p.id)} busy={busy} onTap={tap} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Who leads the group?">
              <select value={leader} onChange={(e) => setLeader(Number(e.target.value))} className={INPUT}>
                {people.filter((p) => members.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Group name"><input required minLength={2} maxLength={120} value={name} onChange={(e) => setTyped(e.target.value)} className={INPUT} /></Field>
          </div>
          <Field label="First update (you can leave this empty)"><textarea rows={2} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className={AREA} placeholder="What is this about, and what comes first?" /></Field>
          <div className="flex flex-wrap gap-2">
            <ActionButton type="submit" variant="primary" disabled={busy || members.length < 2 || name.trim().length < 2}>{`Create group with ${count(members.length, 'person', 'people')}`}</ActionButton>
            {members.length < 2 ? <span className={`self-center text-xs ${MUTED}`}>Tap at least one more person.</span> : null}
            {start ? null : <ActionButton variant="ghost" onClick={() => { setChosen(null); setTopic(false); setTyped(null); }}>Another case</ActionButton>}
          </div>
        </form>
      )}
    </SectionCard>
  );
}

function GroupView({ id, onBack }: { id: number; onBack: () => void }) {
  const toast = useToast();
  const { data, setData, error, load } = useFeed<{ group: CaseGroup }>(`/api/v1/case-groups/${id}`, ['groups', 'tasks', 'cases'], 'Could not open this group');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const g = data?.group;
  const act = useCallback(async (go: () => Promise<{ group: CaseGroup }>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      setData(await go());
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  }, [setData, toast]);
  const url = `/api/v1/case-groups/${id}`;
  const days = useMemo(() => {
    const out: Array<{ day: string; rows: CaseGroup['updates'] }> = [];
    for (const u of g?.updates ?? []) {
      const day = dubaiDay(u.at);
      if (out.at(-1)?.day !== day) out.push({ day, rows: [] });
      out.at(-1)!.rows.push(u);
    }
    return out;
  }, [g?.updates]);

  if (error) return <div className="space-y-3"><ActionButton size="sm" variant="ghost" onClick={onBack}><ArrowLeft className="w-4 h-4" /> All groups</ActionButton><ErrorBox message={error} onRetry={() => void load()} /></div>;
  if (!g) return <SkeletonRows rows={6} />;
  return (
    <div className="space-y-4" data-testid="case-group">
      <div className={`${PANEL} space-y-3 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <button type="button" onClick={onBack} className={`mb-1 inline-flex min-h-8 cursor-pointer items-center gap-1 text-xs font-semibold lg:hidden ${MUTED}`}><ArrowLeft className="w-4 h-4" /> All groups</button>
            <h2 className="break-words text-lg font-semibold">{g.title}</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {g.case?.webPath ? <Link to={g.case.webPath} className="inline-flex h-8 items-center rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] px-3 text-xs font-semibold hover:bg-[var(--bwos-surface-2,#F6F4EF)]">Open the case</Link> : null}
            {g.canManage ? <ActionButton size="sm" onClick={() => setEditing(true)}><UserPlus className="w-4 h-4" /> People and name</ActionButton> : null}
          </div>
        </div>
        {!g.open ? <p className="text-sm"><Pill tone="slate">Closed</Pill> <span className={MUTED}>Nobody can write here until it is opened again.</span></p> : null}
        {g.case ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div><dt className={`text-xs ${MUTED}`}>Where the case is</dt><dd className="font-semibold">{g.case.stageLabel}{g.case.days !== null ? <span className={g.case.late ? 'text-rose-700 dark:text-rose-300' : `font-normal ${MUTED}`}>{`, ${g.case.days === 0 ? 'since today' : `for ${count(g.case.days, 'day')}`}${g.case.late ? ', too long' : ''}`}</span> : null}</dd></div>
            {g.case.next ? <div><dt className={`text-xs ${MUTED}`}>What comes next</dt><dd>{g.case.next}</dd></div> : null}
            {g.case.banks.length ? <div><dt className={`text-xs ${MUTED}`}>Banks</dt><dd>{g.case.banks.join(', ')}</dd></div> : null}
          </dl>
        ) : null}
        <ul className="flex flex-wrap gap-1.5" aria-label="People in this group">
          {g.people.map((p) => <li key={p.id} title={p.designation}><Pill tone={p.leader ? 'gold' : 'slate'}>{p.leader ? `${p.name}, leads` : p.name}</Pill></li>)}
        </ul>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:items-start">
        <FollowUps g={g} busy={busy} url={url} act={act} />
        <section className={`${PANEL} p-4 xl:order-first`} aria-label="Updates">
          <h3 className="text-sm font-semibold">Updates</h3>
          {g.open ? (
            <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void act(() => apiPost(`${url}/updates`, { body: text.trim() })).then((ok) => ok && setText('')); }}>
              <textarea required maxLength={4000} rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Write an update" placeholder="What happened on this case?" className={AREA} />
              <ActionButton type="submit" size="sm" variant="primary" disabled={busy || !text.trim()}><Send className="w-4 h-4" /> Send update</ActionButton>
            </form>
          ) : null}
          <div className="mt-4 space-y-4" data-testid="group-updates">
            {days.map(({ day, rows }) => (
              <div key={day}>
                <h4 className={`mb-2 text-xs font-semibold ${MUTED}`}>{day === today() ? 'Today' : dayLabel(day)}</h4>
                <ol className="space-y-3">
                  {rows.map((u) => (
                    <li key={u.id} className="flex items-start justify-between gap-3 text-sm">
                      {u.kind === 'update' ? (
                        <div className="min-w-0 flex-1 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] px-3 py-2"><span className="block text-xs font-semibold">{u.author}</span><p className="mt-0.5 whitespace-pre-wrap break-words">{u.body}</p></div>
                      ) : (
                        <p className={`min-w-0 flex-1 break-words px-3 text-xs ${MUTED}`}>{u.authorId ? <strong className="font-semibold">{u.author} </strong> : null}{u.authorId ? u.body.charAt(0).toLowerCase() + u.body.slice(1) : u.body}</p>
                      )}
                      <time dateTime={u.at} className={`shrink-0 pt-0.5 text-[11px] tabular-nums ${MUTED}`}>{dubaiTime(u.at)}</time>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      </div>
      {editing ? <EditGroup g={g} busy={busy} onClose={() => setEditing(false)} change={(c, done) => act(() => apiPatch(url, c), done)} /> : null}
    </div>
  );
}

type Act = (go: () => Promise<{ group: CaseGroup }>, done?: string) => Promise<boolean>;

function FollowUps({ g, busy, url, act }: { g: CaseGroup; busy: boolean; url: string; act: Act }) {
  const canGive = g.people.filter((p) => p.canGive);
  const [title, setTitle] = useState('');
  const [to, setTo] = useState(0);
  const [due, setDue] = useState(today);
  const [allDone, setAllDone] = useState(false);
  const open = g.followUpList.filter((f) => !f.done);
  const done = g.followUpList.filter((f) => f.done);
  const line = (f: GroupFollowUp) => (
    <li key={f.id} className={`flex items-start gap-3 border-t py-2.5 first:border-t-0 ${LINE}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={f.done}
        aria-label={f.done ? `Open again: ${f.title}` : `Mark done: ${f.title}`}
        disabled={busy || !f.canChange}
        onClick={() => void act(() => apiPatch(`${url}/follow-ups/${f.id}`, { done: !f.done }))}
        className={`mt-0.5 grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full border-2 disabled:cursor-not-allowed disabled:opacity-50 ${f.done ? 'border-[#0E6954] bg-[#0E6954] text-white' : 'border-[#0E6954]/60 dark:border-[#4FC3A1]'}`}
      >
        {f.done ? <Check className="w-3.5 h-3.5" aria-hidden /> : null}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`break-words text-sm ${f.done ? `line-through ${MUTED}` : 'font-semibold'}`}>{f.title}</p>
        <p className={`text-xs ${MUTED}`}>{f.to}{f.by && f.by !== f.to ? `, asked by ${f.by}` : ''}</p>
        {f.done || !f.due ? null : f.canChange ? (
          <label className="mt-1.5 inline-flex items-center gap-2 text-xs">
            <span className={f.late ? 'font-semibold text-rose-700 dark:text-rose-300' : MUTED}>{f.late ? 'Late, was for' : f.due === today() ? 'Today' : 'By'}</span>
            <input type="date" value={f.due} min={today()} disabled={busy} aria-label={`Day for: ${f.title}`} onChange={(e) => e.target.value && void act(() => apiPatch(`${url}/follow-ups/${f.id}`, { due: e.target.value }), 'Day changed')} className={`${INPUT} h-8 !w-[8.5rem] px-2 text-xs`} />
          </label>
        ) : <span className="mt-1.5 block"><Pill tone={f.late ? 'crimson' : 'slate'}>{f.late ? `Late, was for ${dayLabel(f.due)}` : dayLabel(f.due)}</Pill></span>}
      </div>
    </li>
  );
  return (
    <section className={`${PANEL} p-4`} aria-label="Follow-ups" data-testid="group-follow-ups">
      <h3 className="text-sm font-semibold">Follow-ups{open.length ? <span className={`ml-1.5 font-normal ${MUTED}`}>{open.length} open</span> : null}</h3>
      <ul className="mt-2">{open.map(line)}</ul>
      {!open.length ? <p className={`pb-1 text-xs ${MUTED}`}>Nothing open. Write below what has to be done, by whom and by when.</p> : null}
      {g.open ? (
        <form
          className={`mt-2 space-y-2 border-t pt-3 ${LINE}`}
          onSubmit={(e) => { e.preventDefault(); void act(() => apiPost(`${url}/follow-ups`, { title: title.trim(), assigneeId: to, due }), 'Follow-up given').then((ok) => ok && setTitle('')); }}
        >
          <input required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="What has to be done?" placeholder="What has to be done?" className={INPUT} />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            <Field label="Who does it?">
              <select required value={to || ''} onChange={(e) => setTo(Number(e.target.value))} className={INPUT}>
                <option value="" disabled>Choose a person</option>
                {canGive.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="By which day?"><input type="date" required min={today()} value={due} onChange={(e) => setDue(e.target.value)} className={INPUT} /></Field>
          </div>
          <ActionButton type="submit" size="sm" variant="primary" disabled={busy || !to || title.trim().length < 3}>Give follow-up</ActionButton>
        </form>
      ) : null}
      {done.length ? (
        <div className={`mt-3 border-t pt-2 ${LINE}`}>
          <ActionButton size="sm" variant="ghost" aria-expanded={allDone} onClick={() => setAllDone(!allDone)}>{allDone ? 'Hide finished' : `Show ${count(done.length, 'finished one')}`}</ActionButton>
          {allDone ? <ul>{done.map(line)}</ul> : null}
        </div>
      ) : null}
    </section>
  );
}

/** People, leader and name of a group. Every tap on a person is saved at once. */
function EditGroup({ g, busy, onClose, change }: { g: CaseGroup; busy: boolean; onClose: () => void; change: (c: { title?: string; leaderId?: number; add?: number[]; remove?: number[]; open?: boolean }, done: string) => Promise<boolean> }) {
  const toast = useToast();
  const [people, setPeople] = useState<Person[]>([]);
  const [title, setTitle] = useState(g.title);
  useEffect(() => void apiGet<{ people: Person[] }>('/api/v1/case-groups/people').then((r) => setPeople(r.people)).catch((e) => toast.error(e)), [toast]);
  const inside = g.people.map((p) => p.id);
  const leader = g.people.find((p) => p.leader)?.id ?? 0;
  const tap = (id: number) => {
    const name = people.find((p) => p.id === id)?.name ?? '';
    if (id === leader) return toast.error('Choose another leader first');
    void change(inside.includes(id) ? { remove: [id] } : { add: [id] }, inside.includes(id) ? `${name} is out of the group` : `${name} is in the group`);
  };
  return (
    <ModalDialog open onClose={onClose} maxWidth="max-w-2xl" title="People and name" subtitle="Tap a name to add or take out. It is saved at once.">
      <div className="space-y-4" data-testid="edit-group">
        {g.open ? (
          <>
            <PeopleTiles people={people} chosen={inside} leader={leader} where={(p) => p.designation || 'Staff'} top={(p) => inside.includes(p.id)} busy={busy} onTap={tap} />
            <Field label="Who leads the group?">
              <select value={leader} disabled={busy} onChange={(e) => void change({ leaderId: Number(e.target.value) }, 'Leader changed')} className={INPUT}>
                {g.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void change({ title: title.trim() }, 'Name changed'); }}>
              <Field label="Group name" className="flex-1"><input required minLength={2} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} /></Field>
              <ActionButton type="submit" disabled={busy || title.trim() === g.title || title.trim().length < 2}>Save name</ActionButton>
            </form>
          </>
        ) : null}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${LINE}`}>
          <p className={`max-w-sm text-xs ${MUTED}`}>{g.open ? 'Is the case finished? Close the group. Everything in it stays readable.' : 'Open the group again to write in it.'}</p>
          <ActionButton variant={g.open ? 'secondary' : 'primary'} disabled={busy} onClick={() => void change({ open: !g.open }, g.open ? 'Group closed' : 'Group is open again').then((ok) => ok && onClose())}>{g.open ? 'Close group' : 'Open again'}</ActionButton>
        </div>
      </div>
    </ModalDialog>
  );
}
