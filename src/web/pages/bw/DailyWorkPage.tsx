import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ListPlus, Minus, Plus, Trash2, Wand2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { AREA, count, dayLabel, dubaiTime, Field, INPUT, KIND_LABEL, KIND_PLURAL, KINDS, lineFor, MUTED, Pill, PLAN_LABEL, type PlanState } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, TabsBar } from '../../ui/kit';

interface Entry {
  id: string;
  kind: string;
  title: string;
  contactName: string;
  contactPhone: string;
  company: string;
  caseRef: string;
  outcome: string;
  notes: string;
  source: string;
  qty: number;
  createdAt: string;
}
interface Plan extends Omit<Entry, 'outcome' | 'source' | 'qty' | 'createdAt'> {
  date: string;
  state: PlanState;
  missReason: string;
  auto?: boolean;
}
interface Work {
  today: string;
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
const COUNTED = ['CALL', 'FOLLOW_UP', 'MEETING', 'VISIT', 'DOCS', 'LOGIN'];
type Tab = 'work' | 'plan';

export function DailyWorkPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'plan' ? 'plan' : 'work';
  const [work, setWork] = useState<Work | null>(null);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<Partial<Plan> | null>(null);
  const [lines, setLines] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const [w, p] = await Promise.all([apiGet<Work>('/api/v1/daily-work'), apiGet<DayPlan>(`/api/v1/day-plan${date ? `?date=${date}` : ''}`)]);
      setWork(w);
      setPlan(p);
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load your day'));
    }
  }, [date]);
  useEffect(() => void load(), [load]);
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

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="My Day"
        title="Daily Work & Plan"
        subtitle="Your calls, leads, cases, tasks and files are written here by themselves, and what is left goes into the next plan in the evening. Add only what you did outside the system."
        actions={
          <>
            <ActionButton icon={<ListPlus className="w-4 h-4" />} onClick={() => setLines(true)} data-testid="add-lines">Add many at once</ActionButton>
            <ActionButton variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setAdding({})} data-testid="add-entry">{tab === 'work' ? 'Record work' : 'Add to plan'}</ActionButton>
          </>
        }
      />
      <TabsBar<Tab> value={tab} onChange={(t) => setParams(t === 'plan' ? { tab: 'plan' } : {}, { replace: true })} tabs={[{ id: 'work', label: 'Today’s work', count: work?.entries.length }, { id: 'plan', label: `Plan for ${plan ? dayLabel(plan.date) : 'the next day'}`, count: plan?.items.length }]} />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {(!work || !plan) && !error ? <SkeletonRows rows={7} /> : null}

      {work && tab === 'work' ? (
        <>
          <SectionCard title="Quick count" subtitle="Only for work done outside the system. Calls and follow-ups made here are already in the list below.">
            <div className="grid gap-2 grid-cols-2 md:grid-cols-3 xl:grid-cols-6" data-testid="quick-count">
              {COUNTED.map((k) => (
                <div key={k} className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] px-3 py-2">
                  <div className={`text-xs font-semibold ${MUTED}`}>{KIND_PLURAL[k]}</div>
                  <div className="mt-1 flex items-center justify-between">
                    <button type="button" aria-label={`One fewer: ${KIND_PLURAL[k]}`} disabled={!counted(k) || !!busy} onClick={() => void run(k, () => apiPost('/api/v1/daily-work/quick', { kind: k, delta: -1 }))} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] cursor-pointer disabled:opacity-40"><Minus className="w-4 h-4" /></button>
                    <span className="text-lg font-bold tabular-nums" aria-live="polite">{counted(k)}</span>
                    <button type="button" aria-label={`One more: ${KIND_PLURAL[k]}`} disabled={!!busy} onClick={() => void run(k, () => apiPost('/api/v1/daily-work/quick', { kind: k, delta: 1 }))} className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0E6954] text-white cursor-pointer disabled:opacity-60"><Plus className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
          <div className="grid gap-5 lg:grid-cols-2">
            <SectionCard title="Planned for today" subtitle={work.plan.length ? `${work.plan.length - todo.length} of ${work.plan.length} done` : undefined}>
              {work.plan.length ? (
                <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                  {work.plan.map((p) => (
                    <li key={p.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                      <span><b>{KIND_LABEL[p.kind] ?? p.kind}:</b> {lineFor(p)}{p.notes ? <span className={`block ${MUTED}`}>{p.notes}</span> : null}</span>
                      {p.state === 'done' ? <Pill tone="emerald">Done</Pill> : <ActionButton size="sm" onClick={() => setAdding(p)}>Record it</ActionButton>}
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="Nothing was planned for today" description="Write tomorrow’s plan before you leave, so the day starts by itself." />}
            </SectionCard>
            <SectionCard title="Done today" subtitle={count(work.entries.reduce((n, e) => n + e.qty, 0), 'piece of work', 'pieces of work')}>
              {work.entries.length ? (
                <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="work-entries">
                  {work.entries.map((e) => (
                    <li key={e.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                      <span className="min-w-0">
                        <b>{KIND_LABEL[e.kind] ?? e.kind}:</b> {e.source === 'count' ? `${e.qty} counted` : lineFor(e)} <span className={MUTED}>{dubaiTime(e.createdAt)}{AUTO.has(e.source) ? ' · added by itself' : ''}</span>
                        {e.outcome || e.notes ? <span className={`block ${MUTED}`}>{[e.outcome, e.notes].filter(Boolean).join(' · ')}</span> : null}
                      </span>
                      <button type="button" aria-label="Remove this entry" title="Remove" onClick={() => void run(e.id, () => apiDelete(`/api/v1/daily-work/${e.id}`), 'Removed')} className="rounded-lg p-1.5 text-[var(--bwos-muted,#516075)] hover:text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="Nothing recorded yet" description="Calls, follow-ups, leads, cases, tasks and files are added here for you as you work." />}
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
                <input type="date" aria-label="Day" value={plan.date} min={plan.minDate} max={plan.maxDate} onChange={(e) => setDate(e.target.value)} className={`${INPUT} h-9 w-40`} />
                {plan.canEdit ? <ActionButton variant="gold" icon={<Wand2 className="w-4 h-4" />} loading={busy === 'fill'} onClick={() => void run('fill', () => apiPost('/api/v1/day-plan/fill', { date: plan.date }), (r) => { const n = (r as { added: number }).added; return n ? `${count(n, 'item')} added` : 'Nothing to add: everything open is in the plan already'; })} data-testid="fill-plan">Fill it for me</ActionButton> : null}
              </>
            }
          >
            {plan.items.length ? (
              <ol className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="plan-items">
                {plan.items.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <span><b>{KIND_LABEL[p.kind] ?? p.kind}:</b> {lineFor(p)}{p.auto ? <span className={MUTED}> · added by itself</span> : null}{p.notes ? <span className={`block ${MUTED}`}>{p.notes}</span> : null}</span>
                    <span className="flex items-center gap-2"><Pill tone={PLAN_LABEL[p.state].tone}>{PLAN_LABEL[p.state].label}</Pill>{plan.canEdit ? <button type="button" aria-label="Remove from the plan" title="Remove" onClick={() => void run(p.id, () => apiDelete(`/api/v1/day-plan/${p.id}`), 'Removed')} className="rounded-lg p-1.5 text-[var(--bwos-muted,#516075)] hover:text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button> : null}</span>
                  </li>
                ))}
              </ol>
            ) : <EmptyState title="No plan yet" description="In the evening everything still open is added by itself. “Fill it for me” does it now." />}
          </SectionCard>
        </>
      ) : null}
      {adding && plan ? <EntryDialog tab={tab} from={adding} date={plan.date} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); void load(); }} /> : null}
      {lines && plan ? <LinesDialog tab={tab} date={plan.date} onClose={() => setLines(false)} onSaved={() => { setLines(false); void load(); }} /> : null}
    </div>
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
              <Field label={`${dayLabel(p.date)}: ${lineFor(p)}`} className="flex-1 basis-60"><input required maxLength={300} value={text[p.id] ?? ''} onChange={(e) => setText((t) => ({ ...t, [p.id]: e.target.value }))} placeholder="Client was travelling" className={INPUT} /></Field>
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
  const [f, setF] = useState({ kind: from.kind ?? 'CALL', title: from.title ?? '', contactName: from.contactName ?? '', contactPhone: from.contactPhone ?? '', company: from.company ?? '', caseRef: from.caseRef ?? '', outcome: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { outcome, ...plan } = f;
      if (tab === 'work') await apiPost('/api/v1/daily-work', { ...f, ...(from.id ? { planItemId: from.id } : {}) });
      else await apiPost('/api/v1/day-plan', { ...plan, date });
      toast.success(tab === 'work' ? 'Work recorded' : 'Added to the plan');
      onSaved();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title={tab === 'work' ? 'Record work' : `Add to the plan for ${dayLabel(date)}`} maxWidth="max-w-lg">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2" data-testid="entry-form">
        <Field label="Kind of work"><select value={f.kind} onChange={set('kind')} className={INPUT} name="kind">{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
        <Field label={tab === 'work' ? 'What did you do?' : 'What will you do?'}><input maxLength={160} value={f.title} onChange={set('title')} className={INPUT} name="title" /></Field>
        <Field label="Client or contact"><input maxLength={140} value={f.contactName} onChange={set('contactName')} className={INPUT} name="contactName" /></Field>
        <Field label="Phone"><input type="tel" maxLength={40} value={f.contactPhone} onChange={set('contactPhone')} className={INPUT} name="contactPhone" /></Field>
        <Field label="Bank, developer or company"><input maxLength={140} value={f.company} onChange={set('company')} className={INPUT} name="company" /></Field>
        <Field label="Case or lead number"><input maxLength={60} value={f.caseRef} onChange={set('caseRef')} className={INPUT} name="caseRef" /></Field>
        {tab === 'work' ? <Field label="Result" className="sm:col-span-2"><input maxLength={200} value={f.outcome} onChange={set('outcome')} placeholder="Interested, wants a call on Sunday" className={INPUT} name="outcome" /></Field> : null}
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
