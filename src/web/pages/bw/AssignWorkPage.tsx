import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, UserPlus } from 'lucide-react';
import { byDepartment, WORK_WORDS, type GiveResult, type WorkKind, type WorkPage, type WorkPerson, type WorkRow, type WorkShow } from '@shared/give-out';
import { apiGet, apiPost } from '../../lib/api';
import { fmtRelativeTime } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { Chips, count, INPUT, MUTED, Pill, TH, TR } from '../../components/staff/bits';
import { PeopleOptions } from '../../components/staff/give-to';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../../ui/kit';
import { Pager } from '../../components/paging';

const KINDS = Object.keys(WORK_WORDS) as WorkKind[];
const OPEN: Record<WorkKind, string> = { numbers: '', leads: '/e/leads/', enquiries: '/enquiries?open=' };
const BOX = 'h-4 w-4 accent-[#0E6954] cursor-pointer';
/** On a phone these columns are lines under the client. */
const WIDE = 'hidden sm:table-cell';
const NOBODY = <span className="font-semibold text-rose-700 dark:text-rose-300">Nobody</span>;
/** The server takes this many in one go. */
const MOST = 500;
const n = (x: number) => x.toLocaleString('en-US');

/** Owners, HR and the office admin give numbers, leads and enquiries to anyone; managers to their own people. */
export function AssignWorkPage() {
  const { hasPerm } = useMeta();
  const [kind, setKind] = useState<WorkKind>('numbers');
  const [show, setShow] = useState<WorkShow>('none');
  const [person, setPerson] = useState('');
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<WorkPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Ticks stay while turning pages and searching, so a long selection can be given in one go.
  const [ticked, setTicked] = useState<Map<number, WorkRow>>(new Map());
  const [ticking, setTicking] = useState(false);
  const [giving, setGiving] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => { setQ(find.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(id);
  }, [find]);
  const address = useCallback((p: number) => `/api/v1/assign-work?${new URLSearchParams({ kind, show, person: person || '0', q, page: String(p) })}`, [kind, show, person, q]);
  const load = useCallback(async () => {
    if (!isLiveReload()) setError(null);
    try {
      setData(await apiGet<WorkPage>(address(page)));
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the work to give out'));
    }
  }, [address, page]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['leads', 'enquiries', 'team']);
  useEffect(() => setTicked(new Map()), [kind, show, person]);

  const words = WORK_WORDS[kind];
  const rows = data?.rows ?? [];
  /** Numbers still waiting on an uploaded sheet are not shown to a manager. */
  const officeOnly = kind === 'numbers' && show === 'none' && !!data && !data.all;
  const allTicked = rows.length > 0 && rows.every((r) => ticked.has(r.id));
  const tick = (list: WorkRow[], on: boolean) => setTicked((t) => {
    const next = new Map(t);
    for (const r of list) if (on) next.set(r.id, r); else next.delete(r.id);
    return next;
  });
  /** Ticks the lines of every page, as many as can be given in one go. */
  async function tickAll() {
    if (!data) return;
    setTicking(true);
    try {
      const all: WorkRow[] = [];
      for (let p = 1; p <= data.pages && all.length < MOST; p++) all.push(...(await apiGet<WorkPage>(address(p))).rows);
      setTicked(new Map(all.slice(0, MOST).map((r) => [r.id, r])));
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the work to give out'));
    } finally {
      setTicking(false);
    }
  }
  function choose(k: WorkKind) {
    setKind(k);
    // Every enquiry and lead arrives with somebody or soon has one; what matters there is what nobody worked on.
    setShow(k === 'numbers' ? 'none' : 'fresh');
    setPage(1);
    setData(null);
  }

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Assign Work"
        subtitle={data && !data.all ? 'Give leads and enquiries to your own people, or keep them for yourself. Of the numbers to call you see your own and those of the teams you lead.' : 'Give numbers to call, leads and enquiries to anyone in any department, or keep them for yourself.'}
        actions={hasPerm('crm.calling_lists_manage') ? <Link to="/calling-lists"><ActionButton size="sm">Share out a whole Bulk Sheet</ActionButton></Link> : undefined}
      />
      <TabsBar<WorkKind> value={kind} onChange={choose} tabs={KINDS.map((k) => ({ id: k, label: WORK_WORDS[k].tab, count: data?.nobody[k] || undefined }))} />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      <SectionCard title={data ? `${n(data.total)} ${words.many}` : ' '} subtitle="Tick the ones to give, then choose who takes them.">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Chips<WorkShow>
            label="Show"
            value={show}
            onChange={(v) => { setShow(v); setPage(1); }}
            options={[{ value: 'none', label: 'Nobody has it', count: data?.nobody[kind] }, { value: 'fresh', label: words.fresh }, { value: 'all', label: 'All open' }]}
          />
          {show !== 'none' ? (
            <select value={person} onChange={(e) => { setPerson(e.target.value); setPage(1); }} aria-label="Who has it" className={`${INPUT} sm:w-56`}>
              <option value="">With anyone</option>
              {data ? <PeopleOptions people={data.people} me={data.me} /> : null}
            </select>
          ) : null}
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Client or phone" aria-label="Search" className={`${INPUT} sm:w-52`} />
        </div>
        {!data && !error ? <SkeletonRows rows={6} /> : null}
        {data && !rows.length ? (
          <EmptyState
            icon={<Check className="w-5 h-5" />}
            title={officeOnly ? 'Nothing here for you to give out' : show === 'none' ? 'Everything is with somebody' : 'Nothing here'}
            description={officeOnly ? 'Numbers nobody has yet are given out by the Owners, HR and the office admin. Choose “All open” to see yours and those of your team.' : show === 'none' ? `Choose “${words.fresh}” or “All open” to move work from one person to another.` : 'Try another filter or search.'}
          />
        ) : null}
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:min-w-[760px]" data-testid="assign-work">
              <thead>
                <tr>
                  <th className={`${TH} w-8`}><input type="checkbox" className={BOX} aria-label="Tick everything on this page" checked={allTicked} onChange={(e) => tick(rows, e.target.checked)} /></th>
                  <th className={TH}>Client</th>
                  {['Details', 'Status', 'With', 'Since'].map((h) => <th key={h} className={`${TH} ${WIDE}`}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`${TR} ${ticked.has(r.id) ? 'bg-[#0E6954]/8' : ''}`}>
                    <td className="py-2 pr-3"><input type="checkbox" className={BOX} aria-label={`Tick ${r.name}`} checked={ticked.has(r.id)} onChange={(e) => tick([r], e.target.checked)} /></td>
                    <td className="py-2 pr-3">
                      {OPEN[kind] ? <Link to={`${OPEN[kind]}${r.id}`} className="font-semibold hover:text-[#0E6954] hover:underline">{r.name}</Link> : <span className="font-semibold">{r.name}</span>}
                      <div className={`${MUTED} whitespace-nowrap`}>{r.phone}</div>
                      <div className="mt-1 space-y-1 sm:hidden">
                        <div className={MUTED}>{r.detail}</div>
                        <div className="flex flex-wrap items-center gap-2"><Pill tone={r.fresh ? 'gold' : 'navy'}>{r.status}</Pill>{r.person ? <span>With {r.person}</span> : NOBODY}</div>
                      </div>
                    </td>
                    <td className={`py-2 pr-3 max-w-[320px] ${MUTED} ${WIDE}`}>{r.detail}</td>
                    <td className={`py-2 pr-3 ${WIDE}`}><Pill tone={r.fresh ? 'gold' : 'navy'}>{r.status}</Pill></td>
                    <td className={`py-2 pr-3 whitespace-nowrap ${WIDE}`}>{r.person || NOBODY}</td>
                    <td className={`py-2 whitespace-nowrap ${MUTED} ${WIDE}`}>{r.at ? fmtRelativeTime(r.at) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {data ? <Pager page={data.page} size={50} total={data.total} onPage={setPage} /> : null}
        {data && data.pages > 1 && allTicked && ticked.size < Math.min(data.total, MOST) ? (
          <div className="mt-3 text-center text-xs">
            This page is ticked.{' '}
            <button type="button" disabled={ticking} onClick={() => void tickAll()} className="min-h-8 font-semibold underline cursor-pointer disabled:opacity-50">{data.total > MOST ? `Tick the first ${MOST}` : 'Tick all pages'}</button>
          </div>
        ) : null}
      </SectionCard>

      {ticked.size ? (
        <div className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-3 rounded-2xl border border-[#D7B158]/60 bg-[#070E1A] px-4 py-3 text-sm text-white shadow-xl" role="status" data-testid="assign-bar">
          <b>{n(ticked.size)} ticked</b>
          <ActionButton variant="gold" size="sm" icon={<UserPlus className="w-4 h-4" />} onClick={() => setGiving(true)}>Choose who takes {ticked.size === 1 ? 'it' : 'them'}</ActionButton>
          <button type="button" onClick={() => setTicked(new Map())} className="min-h-8 px-2 text-xs font-semibold underline cursor-pointer">Untick all</button>
        </div>
      ) : null}
      {giving && data ? (
        <GiveDialog kind={kind} rows={[...ticked.values()]} people={data.people} me={data.me} onClose={() => setGiving(false)} onDone={() => { setGiving(false); setTicked(new Map()); void load(); }} />
      ) : null}
    </div>
  );
}

function GiveDialog({ kind, rows, people, me, onClose, onDone }: { kind: WorkKind; rows: WorkRow[]; people: WorkPerson[]; me: number; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [who, setWho] = useState<number[]>([]);
  const [find, setFind] = useState('');
  const [dncr, setDncr] = useState(false);
  const [busy, setBusy] = useState(false);
  const words = WORK_WORDS[kind];
  const askDncr = rows.some((r) => r.dncr);
  const held = rows.some((r) => r.person);
  const what = rows.length === 1 ? words.one : `${n(rows.length)} ${words.many}`;
  const wanted = find.trim().toLowerCase();
  const groups = byDepartment(people.filter((p) => `${p.name} ${p.job} ${p.department}`.toLowerCase().includes(wanted)), me);

  async function give(userIds: number[]) {
    setBusy(true);
    try {
      const r = await apiPost<GiveResult>('/api/v1/assign-work', { kind, ids: rows.map((x) => x.id), userIds, dncrChecked: dncr });
      if (!r.changed) toast.warn(userIds.length ? 'Nothing moved: they already have it.' : 'Nothing moved: nobody had it.');
      else if (!userIds.length) toast.success(`${count(r.changed, 'item')} taken back. Nobody has ${r.changed === 1 ? 'it' : 'them'} now.`);
      else toast.success(r.given.map((g) => `${g.name}: ${n(g.count)}`).join('\n'), 'Given');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      open
      onClose={onClose}
      title={`Who takes ${what}?`}
      subtitle="Choose one person, or several to share them evenly. Each of them is told at once."
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {held ? <ActionButton variant="ghost" disabled={busy} onClick={() => void give([])}>Take back, give to nobody</ActionButton> : null}
          <ActionButton variant="primary" loading={busy} disabled={!who.length || (askDncr && !dncr)} onClick={() => void give(who)}>
            {who.length > 1 ? `Share between ${who.length} people` : 'Give'}
          </ActionButton>
        </div>
      }
    >
      <div className="space-y-3" data-testid="give-dialog">
        {people.length > 8 ? <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a name or department" aria-label="Find a name or department" className={INPUT} /> : null}
        {groups.map((g) => (
          <section key={g.department} aria-label={g.department}>
            <h3 className={`mb-1.5 text-xs font-semibold ${MUTED}`}>{g.department}</h3>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
              {g.people.map((p) => {
                const on = who.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => setWho((w) => (on ? w.filter((x) => x !== p.id) : [...w, p.id]))}
                    className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 text-left cursor-pointer ${on ? 'border-[#0E6954] bg-[#0E6954]/10 dark:border-[#4FC3A1]' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))] hover:bg-[var(--bwos-surface-2,#F6F4EF)]'}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{p.name}</span>
                      <span className={`block truncate text-xs ${MUTED}`}>{p.job}</span>
                      <span className={`block text-xs ${MUTED}`}>{loadOf(p)}</span>
                    </span>
                    {on ? <Check className="w-4 h-4 shrink-0 text-[#0E6954] dark:text-[#4FC3A1]" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {!groups.length ? <p className={`text-xs ${MUTED}`}>Nobody by that name.</p> : null}
        {askDncr ? (
          <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-snug text-amber-950">
            <input type="checkbox" checked={dncr} onChange={(e) => setDncr(e.target.checked)} className="mt-0.5" data-testid="give-dncr" />
            <span>These numbers were checked against the UAE Do Not Call Registry (DNCR), and we may contact these people. You confirm this once for each Bulk Sheet.</span>
          </label>
        ) : null}
      </div>
    </ModalDialog>
  );
}

/** "12 to call, 3 leads (1 late)" so work goes to whoever has room. */
function loadOf(p: WorkPerson): string {
  const parts = [
    p.numbers ? `${n(p.numbers)} to call` : '',
    p.leads ? `${count(p.leads, 'lead')}${p.late ? ` (${p.late} late)` : ''}` : '',
    p.enquiries ? count(p.enquiries, 'enquiry', 'enquiries') : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : p.numbers === null ? '' : 'Nothing yet';
}
