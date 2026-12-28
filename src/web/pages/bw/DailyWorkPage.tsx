import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ListPlus, Minus, Plus, Trash2, Wand2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { addDays, AREA, Chips, count, dayLabel, dubaiTime, Field, GROUP_LABEL, groupOf, INPUT, KIND_LABEL, KIND_PLURAL, KINDS, lineFor, MUTED, Pill, PLAN_LABEL, type PlanState, reached, titleOf, type WorkLine, WorkText } from '../../components/staff/bits';
import { usePaged } from '../../components/paging';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../../ui/kit';

interface Entry extends WorkLine {
  id: string;
  outcome: string;
  notes: string;
  source: string;
  qty: number;
  planItemId: string | null;
  createdAt: string;
}
interface Plan extends WorkLine {
  id: string;
  date: string;
  state: PlanState;
  missReason: string;
  /** A number to reach, such as 40 calls; 0 for one single thing. */
  qty: number;
  doneQty: number;
  doneAt: string | null;
  auto?: boolean;
}
interface Work {
  today: string;
  date: string;
  /** Today and yesterday: finished work can still be written down. */
  canAdd: boolean;
  entries: Entry[];
  plan: Plan[];
  counts: { byKind: Record<string, number> };
}
interface DayPlan {
  date: string;
  nextWorkDate: string;
  minDate: string;
  maxDate: string;
  canEdit: boolean;
  items: Plan[];
  needReason: Plan[];
}
/** Lines the system writes by itself from the records (server: domain/work-sources.ts). */
const AUTO = new Set(['call', 'activity', 'lead', 'case', 'task', 'visit', 'record']);
/** What is counted most often comes first. */
const COUNTED = ['CALL', 'FOLLOW_UP', 'MEETING', 'VISIT', 'DOCS', 'LOGIN', 'BANK', 'ENQUIRY', 'B2B', 'OTHER'];
const dubaiDay = (iso: string) => new Date(Date.parse(iso) + 4 * 3_600_000).toISOString().slice(0, 10);
type Tab = 'work' | 'plan';

export function DailyWorkPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'plan' ? 'plan' : 'work';
  const [work, setWork] = useState<Work | null>(null);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** The day whose work is shown; empty is today. */
  const [day, setDay] = useState('');
  const [group, setGroup] = useState('');
  const [adding, setAdding] = useState<Partial<Plan> | null>(params.get('add') ? {} : null);
  const [lines, setLines] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const [w, p] = await Promise.all([apiGet<Work>(`/api/v1/daily-work${day ? `?date=${day}` : ''}`), apiGet<DayPlan>(`/api/v1/day-plan${date ? `?date=${date}` : ''}`)]);
      setWork(w);
      setPlan(p);
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load your day'));
    }
  }, [date, day]);
  useEffect(() => void load(), [load]);
  // “Record finished work” on My Work opens the form once.
  useEffect(() => { if (params.get('add')) setParams({}, { replace: true }); }, [params, setParams]);
  useLiveReload(load, ['day', 'leads', 'enquiries', 'cases', 'tasks', 'field', 'files']);

  async function run(key: string, job: () => Promise<unknown>, done?: string | ((r: unknown) => string)) {
    setBusy(key);
    try {
      const r = await job();
      if (done) toast.success(typeof done === 'function' ? done(r) : done);
      await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  }
  const counted = (k: string) => work?.entries.find((e) => e.kind === k && e.source === 'count')?.qty ?? 0;
  const todo = work?.plan.filter((p) => p.state !== 'done') ?? [];
  const isToday = !work || work.date === work.today;
  const dayName = !work || isToday ? 'today' : dayLabel(work.date);
  const total = (list: Entry[]) => list.reduce((n, e) => n + e.qty, 0);
  const entries = work?.entries ?? [];
  const groups = Object.keys(GROUP_LABEL).map((g) => ({ value: g, label: GROUP_LABEL[g]!, count: total(entries.filter((e) => groupOf(e) === g)) })).filter((g) => g.count);
  const open = groups.some((g) => g.value === group) ? group : '';
  const shown = open ? entries.filter((e) => groupOf(e) === open) : entries;
  const list = usePaged(shown, { key: `${work?.date}:${open}` });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="My Day"
        title="Daily Work & Plan"
        subtitle="Your calls, leads, cases, finished tasks and files are written here by themselves with their details, and what is left goes into the next plan in the evening. Add only what you did outside the system."
        actions={
          <>
            {tab === 'plan' || isToday ? <ActionButton icon={<ListPlus className="w-4 h-4" />} onClick={() => setLines(true)} data-testid="add-lines">Add many at once</ActionButton> : null}
            <ActionButton variant="primary" icon={<Plus className="w-4 h-4" />} disabled={tab === 'work' && work?.canAdd === false} onClick={() => setAdding({})} data-testid="add-entry">{tab === 'work' ? 'Record work' : 'Add to plan'}</ActionButton>
          </>
        }
      />
      <TabsBar<Tab> value={tab} onChange={(t) => setParams(t === 'plan' ? { tab: 'plan' } : {}, { replace: true })} tabs={[{ id: 'work', label: 'Today’s work', count: isToday ? work?.entries.length : undefined }, { id: 'plan', label: `Plan for ${plan ? dayLabel(plan.date) : 'the next day'}`, count: plan?.items.length }]} />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {(!work || !plan) && !error ? <SkeletonRows rows={7} /> : null}

      {work && tab === 'work' ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Chips label="Day" value={isToday ? '' : work.date} onChange={setDay} options={[{ value: '', label: 'Today' }, { value: addDays(work.today, -1), label: 'Yesterday' }]} />
            <input type="date" aria-label="Another day" value={work.date} max={work.today} onChange={(e) => { if (e.target.value) setDay(e.target.value === work.today ? '' : e.target.value); }} className={`${INPUT} h-8 !w-40`} />
            {!isToday && work.canAdd ? <span className={`text-xs ${MUTED}`}>Forgot something? “Record work” writes it on this day.</span> : null}
          </div>
          {isToday ? (
            <SectionCard title="Quick count" subtitle="Only for work done outside the system. Type your own number, or press plus and minus. Calls, follow-ups and tasks finished here are in the list below already.">
              <div className="grid gap-2 grid-cols-2 md:grid-cols-3 xl:grid-cols-5" data-testid="quick-count">
                {COUNTED.map((k) => (
                  <CountTile key={k} kind={k} value={counted(k)} all={work.counts.byKind[k] ?? 0} busy={!!busy} onSave={(body) => void run(k, () => apiPost('/api/v1/daily-work/quick', { kind: k, ...body }))} />
                ))}
              </div>
            </SectionCard>
          ) : null}
          <div className="grid gap-5 lg:grid-cols-2">
            <SectionCard title={`Planned for ${dayName}`} subtitle={work.plan.length ? `${work.plan.length - todo.length} of ${work.plan.length} done` : undefined}>
              {work.plan.length ? (
                <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="work-plan">
                  {work.plan.map((p) => {
                    const how = p.state === 'done' ? work.entries.find((e) => e.planItemId === p.id) : undefined;
                    return (
                      <li key={p.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                        <span className="min-w-0 flex-1">
                          <WorkText x={p} />
                          {p.qty ? <Reached p={p} /> : null}
                          {how ? <span className="block text-emerald-700 dark:text-emerald-300">Done at {dubaiTime(how.createdAt)}{[titleOf(how) === p.title ? '' : titleOf(how), how.outcome].filter(Boolean).map((v) => `: ${v}`).join('')}</span> : null}
                          {p.missReason ? <span className={`block ${MUTED}`}>Reason: {p.missReason}</span> : null}
                        </span>
                        {p.state === 'done' ? <Pill tone="emerald">Done</Pill> : work.canAdd ? <ActionButton size="sm" onClick={() => setAdding(p)}>Record it</ActionButton> : <Pill tone={PLAN_LABEL[p.state].tone}>{PLAN_LABEL[p.state].label}</Pill>}
                      </li>
                    );
                  })}
                </ul>
              ) : <EmptyState title={`Nothing was planned for ${dayName}`} description="Write tomorrow’s plan before you leave, so the day starts by itself." />}
            </SectionCard>
            <SectionCard title={isToday ? 'Done today' : `Done on ${dayName}`} subtitle={work.entries.length ? `${count(total(entries), 'piece of work', 'pieces of work')}. Press a number to see only those.` : undefined}>
              {entries.length ? (
                <>
                  <div className="mb-2" data-testid="work-groups"><Chips label="Kind of work" value={open} onChange={setGroup} options={[{ value: '', label: 'All', count: total(entries) }, ...groups]} /></div>
                  <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="work-entries">
                    {list.rows.map((e) => (
                      <li key={e.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                        <WorkText x={e} aside={[e.source === 'count' ? 'counted' : '', dubaiDay(e.createdAt) === work.date ? dubaiTime(e.createdAt) : `written on ${dayLabel(dubaiDay(e.createdAt))}, ${dubaiTime(e.createdAt)}`, AUTO.has(e.source) ? 'added by itself' : '', e.planItemId ? 'from the plan' : ''].filter(Boolean).join(' · ')} />
                        {isToday || dubaiDay(e.createdAt) === work.today ? <button type="button" aria-label="Remove this entry" title="Remove" onClick={() => void run(e.id, () => apiDelete(`/api/v1/daily-work/${e.id}`), 'Removed')} className="rounded-lg p-1.5 text-[var(--bwos-muted,#516075)] hover:text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button> : null}
                      </li>
                    ))}
                  </ul>
                  {list.pager}
                </>
              ) : <EmptyState title={isToday ? 'Nothing recorded yet' : 'Nothing was recorded on this day'} description={isToday ? 'Calls, follow-ups, leads, cases, tasks and files are added here for you as you work.' : undefined} />}
            </SectionCard>
          </div>
        </>
      ) : null}

      {plan && tab === 'plan' ? (
        <>
          {plan.needReason.length ? <Reasons items={plan.needReason} onSave={(id, reason) => run(id, () => apiPost(`/api/v1/day-plan/${id}/reason`, { reason }), 'Reason saved')} /> : null}
          <SectionCard
            title={`Plan for ${dayLabel(plan.date)}`}
            subtitle="It can be changed until the day starts."
            actions={
              <>
                <input type="date" aria-label="Day" value={plan.date} min={plan.minDate} max={plan.maxDate} onChange={(e) => setDate(e.target.value)} className={`${INPUT} h-9 !w-40`} />
                {plan.canEdit ? <ActionButton variant="gold" icon={<Wand2 className="w-4 h-4" />} loading={busy === 'fill'} onClick={() => void run('fill', () => apiPost('/api/v1/day-plan/fill', { date: plan.date }), (r) => { const n = (r as { added: number }).added; return n ? `${count(n, 'item')} added` : 'Nothing to add: everything open is in the plan already'; })} data-testid="fill-plan">Fill it for me</ActionButton> : null}
              </>
            }
          >
            {plan.items.length ? (
              <ol className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="plan-items">
                {plan.items.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <span className="min-w-0 flex-1"><WorkText x={p} aside={p.auto ? 'added by itself' : ''} />{p.qty && p.state !== 'planned' ? <Reached p={p} /> : null}</span>
                    <span className="flex items-center gap-2"><Pill tone={PLAN_LABEL[p.state].tone}>{PLAN_LABEL[p.state].label}</Pill>{plan.canEdit ? <button type="button" aria-label="Remove from the plan" title="Remove" onClick={() => void run(p.id, () => apiDelete(`/api/v1/day-plan/${p.id}`), 'Removed')} className="rounded-lg p-1.5 text-[var(--bwos-muted,#516075)] hover:text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button> : null}</span>
                  </li>
                ))}
              </ol>
            ) : <EmptyState title="No plan yet" description="In the evening everything still open is added by itself. “Fill it for me” does it now." />}
          </SectionCard>
        </>
      ) : null}
      {adding && plan ? <EntryDialog tab={tab} from={adding} date={tab === 'plan' ? plan.date : isToday ? '' : work?.date ?? ''} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); void load(); }} /> : null}
      {lines && plan ? <LinesDialog tab={tab} date={plan.date} onClose={() => setLines(false)} onSaved={() => { setLines(false); void load(); }} /> : null}
    </div>
  );
}

/** One kind of work done outside the system: the number can be typed, or changed one by one. */
function CountTile({ kind, value, all, busy, onSave }: { kind: string; value: number; all: number; busy: boolean; onSave: (body: { delta: number } | { qty: number }) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const name = KIND_PLURAL[kind]!;
  function commit() {
    const n = Number(text);
    if (!/^\d{1,3}$/.test(text.trim()) || n === value) setText(String(value));
    else onSave({ qty: n });
  }
  return (
    <div className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] px-3 py-2">
      <div className={`flex justify-between gap-2 text-xs font-semibold ${MUTED}`}><span>{name}</span>{all > value ? <span className="font-normal tabular-nums whitespace-nowrap">{all} in all</span> : null}</div>
      <div className="mt-1 flex items-center justify-between gap-1.5">
        <button type="button" aria-label={`One fewer: ${name}`} disabled={!value || busy} onClick={() => onSave({ delta: -1 })} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] cursor-pointer disabled:opacity-40"><Minus className="w-4 h-4" /></button>
        <input type="text" inputMode="numeric" maxLength={3} aria-label={`Number of ${name.toLowerCase()}`} value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="h-9 w-full min-w-0 rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] text-center text-base font-bold tabular-nums" />
        <button type="button" aria-label={`One more: ${name}`} disabled={busy || value >= 999} onClick={() => onSave({ delta: 1 })} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0E6954] text-white cursor-pointer disabled:opacity-60"><Plus className="w-4 h-4" /></button>
      </div>
    </div>
  );
}

/** How far a number in the plan has come. It fills by itself with every call or other work of that kind. */
function Reached({ p }: { p: Plan }) {
  return (
    <span className="mt-1 flex items-center gap-2">
      <span className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--bwos-border,rgba(7,14,26,0.12))]" aria-hidden><span className="block h-full rounded-full bg-[#0E6954]" style={{ width: `${Math.min(100, (p.doneQty / p.qty) * 100)}%` }} /></span>
      <span className="font-semibold tabular-nums">{reached(p)}</span>
    </span>
  );
}

function Reasons({ items, onSave }: { items: Plan[]; onSave: (id: string, reason: string) => Promise<void> }) {
  const [text, setText] = useState<Record<string, string>>({});
  return (
    <SectionCard title="Planned but not done" subtitle="Write why, so your team leader does not have to ask.">
      <ul className="space-y-3">
        {items.map((p) => (
          <li key={p.id}>
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void onSave(p.id, text[p.id] ?? ''); }}>
              <Field label={[`${dayLabel(p.date)}: ${lineFor(p) || KIND_PLURAL[p.kind]}`, reached(p)].filter(Boolean).join(' · ')} className="flex-1 basis-60"><input required maxLength={300} value={text[p.id] ?? ''} onChange={(e) => setText((t) => ({ ...t, [p.id]: e.target.value }))} placeholder="Client was travelling" className={INPUT} /></Field>
              <ActionButton type="submit">Save reason</ActionButton>
            </form>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function EntryDialog({ tab, from, date, onClose, onSaved }: { tab: Tab; from: Partial<Plan>; date: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: from.kind ?? 'CALL', qty: from.qty ? String(Math.max(1, from.qty - (from.doneQty ?? 0))) : '', title: from.id ? titleOf(from as Plan) : '', contactName: from.contactName ?? '', contactPhone: from.contactPhone ?? '', company: from.company ?? '', caseRef: from.caseRef ?? '', outcome: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { outcome, qty, ...rest } = f;
      const body = { ...rest, ...(qty ? { qty: Number(qty) } : {}), ...(date ? { date } : {}) };
      if (tab === 'work') await apiPost('/api/v1/daily-work', { ...body, outcome, ...(from.id ? { planItemId: from.id } : {}) });
      else await apiPost('/api/v1/day-plan', body);
      toast.success(tab === 'work' ? 'Work recorded' : 'Added to the plan');
      onSaved();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title={tab === 'plan' ? `Add to the plan for ${dayLabel(date)}` : date ? `Record work of ${dayLabel(date)}` : 'Record work'} subtitle={tab === 'plan' ? 'One thing to do, or a number to reach, such as 40 calls.' : 'One piece of work with its details, or a number, such as 40 calls.'} maxWidth="max-w-lg">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2" data-testid="entry-form">
        <Field label="Kind of work"><select value={f.kind} onChange={set('kind')} className={INPUT} name="kind">{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
        <Field label="How many"><input type="text" inputMode="numeric" pattern="[1-9][0-9]{0,2}" title="A number from 1 to 999" maxLength={3} value={f.qty} onChange={set('qty')} placeholder="Leave empty for one" className={INPUT} name="qty" /></Field>
        <Field label={tab === 'work' ? 'What did you do?' : 'What will you do?'} className="sm:col-span-2"><input maxLength={160} value={f.title} onChange={set('title')} className={INPUT} name="title" /></Field>
        <Field label="Client or contact"><input maxLength={140} value={f.contactName} onChange={set('contactName')} className={INPUT} name="contactName" /></Field>
        <Field label="Phone"><input type="tel" maxLength={40} value={f.contactPhone} onChange={set('contactPhone')} className={INPUT} name="contactPhone" /></Field>
        <Field label="Bank, developer or company"><input maxLength={140} value={f.company} onChange={set('company')} className={INPUT} name="company" /></Field>
        <Field label="Case or lead number"><input maxLength={60} value={f.caseRef} onChange={set('caseRef')} className={INPUT} name="caseRef" /></Field>
        {tab === 'work' ? <Field label="Result" className="sm:col-span-2"><input maxLength={200} value={f.outcome} onChange={set('outcome')} placeholder={Number(f.qty) > 1 ? '6 interested, 9 want a call back' : 'Interested, wants a call on Monday'} className={INPUT} name="outcome" /></Field> : null}
        <Field label="Notes" className="sm:col-span-2"><textarea rows={2} maxLength={2000} value={f.notes} onChange={set('notes')} className={AREA} name="notes" /></Field>
        <div className="flex justify-end gap-2 sm:col-span-2"><ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" variant="primary" loading={busy}>Save</ActionButton></div>
      </form>
    </ModalDialog>
  );
}

function LinesDialog({ tab, date, onClose, onSaved }: { tab: Tab; date: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState('CALL');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const n = text.split(/\r?\n/).filter((l) => l.trim()).length;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/v1/daily-work/lines', { target: tab, kind, text, ...(tab === 'plan' ? { date } : {}) });
      toast.success(`${count(n, 'line')} added`);
      onSaved();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title={tab === 'work' ? 'Add many entries to today' : `Add many to the plan for ${dayLabel(date)}`} subtitle="One client per line. Name, phone, result and notes are sorted for you." maxWidth="max-w-lg">
      <form onSubmit={save} className="space-y-3">
        <Field label="Kind of work"><select value={kind} onChange={(e) => setKind(e.target.value)} className={INPUT}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
        <Field label="Clients" hint={`${count(n, 'line')} · up to 100 at a time`}><textarea required rows={8} maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Ahmed 050 123 4567 interested, 2 bed in JVC\nMariam 055 987 6543 no answer'} className={AREA} /></Field>
        <div className="flex justify-end gap-2"><ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" variant="primary" loading={busy} disabled={!n || n > 100}>Add {count(n, 'line')}</ActionButton></div>
      </form>
    </ModalDialog>
  );
}
