import React, { useCallback, useEffect, useState } from 'react';
import { Paperclip, Plus, Receipt } from 'lucide-react';
import { apiGet, apiPost, uploadFile } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { AREA, Chips, Field, INPUT, MUTED, Pill, type Tone } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows, StatTile, TabsBar } from '../../ui/kit';
import { usePaged } from '../../components/paging';

type Action = 'approve' | 'reject' | 'claim' | 'pay' | 'cancel' | 'accept' | 'decline' | 'received';
interface Item {
  kind: 'company' | 'staff';
  id: number;
  no: string;
  date: string;
  from: string;
  to: string;
  category: string;
  description: string;
  amount: number;
  status: string;
  reply: string;
  receipt: boolean;
  paidOn: string | null;
  mine: boolean;
  actions: Action[];
}
interface Data {
  company: Item[];
  staff: Item[];
  approver: boolean;
  seesOthers: boolean;
  categories: string[];
  people: Array<{ id: number; name: string }>;
}
const ACTION: Record<Action, { label: string; done: string; variant: 'primary' | 'secondary' | 'danger'; ask?: string }> = {
  approve: { label: 'Approve', done: 'Approved', variant: 'primary' },
  reject: { label: 'Reject', done: 'Rejected', variant: 'secondary', ask: 'Why is it rejected?' },
  claim: { label: 'Ask to be paid', done: 'The approvers have been asked to pay you', variant: 'primary' },
  pay: { label: 'Mark as paid', done: 'Marked as paid', variant: 'primary' },
  cancel: { label: 'Remove', done: 'Removed', variant: 'secondary' },
  accept: { label: 'Yes, I owe this', done: 'Accepted', variant: 'primary' },
  decline: { label: 'Decline', done: 'Declined', variant: 'secondary', ask: 'Why do you decline?' },
  received: { label: 'I received the money', done: 'Settled', variant: 'primary' },
};
const TONE: Record<string, Tone> = { Waiting: 'amber', Draft: 'slate', 'Payment asked': 'gold', Approved: 'emerald', Accepted: 'emerald', Paid: 'navy', Settled: 'navy', Rejected: 'crimson', Declined: 'crimson' };

export function MyExpensesPage() {
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'company' | 'staff'>('company');
  const [who, setWho] = useState<'todo' | 'mine' | 'all'>('all');
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<{ item: Item; action: Action } | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await apiGet<Data>('/api/v1/expenses'));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the expenses'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['finance']);

  async function act(item: Item, action: Action, note = '') {
    try {
      await apiPost(`/api/v1/expenses/${item.kind}/${item.id}/${action}`, { note });
      toast.success(ACTION[action].done);
      setAsking(null);
      void load();
    } catch (e) {
      toast.error(e);
    }
  }
  const needsMe = (i: Item) => i.actions.some((a) => !['cancel'].includes(a));
  const all = data?.[tab] ?? [];
  const rows = all.filter((i) => (who === 'mine' ? i.mine : who === 'todo' ? needsMe(i) : true));
  const mine = data?.company.filter((i) => i.mine) ?? [];
  const total = (status: string[]) => fmtMoney(mine.filter((i) => status.includes(i.status)).reduce((n, i) => n + i.amount, 0), 'AED', 2);
  const paged = usePaged(rows, { key: `${tab}-${who}` });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="My Day"
        title="My Expenses"
        subtitle="Money you spent for the company, and money colleagues owe each other. Add it here or in the phone app, with a photo of the receipt."
        actions={<ActionButton variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)} data-testid="add-expense">Add an expense</ActionButton>}
      />
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? <SkeletonRows rows={6} /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label="Waiting for approval" value={total(['Waiting'])} tone="amber" />
            <StatTile label="Approved, not paid" value={total(['Approved', 'Payment asked'])} tone="emerald" />
            <StatTile label="Paid to you" value={total(['Paid'])} />
            <StatTile label="For you to answer" value={[...data.company, ...data.staff].filter(needsMe).length} tone="gold" />
          </div>
          <SectionCard
            title={tab === 'company' ? 'Company expenses' : 'Between colleagues'}
            subtitle={tab === 'company' ? (data.approver ? 'You approve expenses, so you see everyone’s.' : 'The Owners, the office admin and the Operations Manager approve these.') : 'Only the two people and the Owners see these.'}
            actions={<TabsBar value={tab} onChange={setTab} tabs={[{ id: 'company', label: 'From the company', count: data.company.length }, { id: 'staff', label: 'Between colleagues', count: data.staff.length }]} />}
          >
            <div className="mb-3">
              <Chips label="Show" value={who} onChange={setWho} options={[{ value: 'all', label: 'All' }, { value: 'todo', label: 'For me to answer', count: all.filter(needsMe).length }, ...(data.seesOthers && tab === 'company' ? [{ value: 'mine' as const, label: 'Only mine' }] : [])]} />
            </div>
            {rows.length ? (
              <>
                <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="expense-list">
                  {paged.rows.map((i) => (
                    <li key={`${i.kind}-${i.id}`} className="flex flex-wrap items-start justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1 basis-60">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">{fmtMoney(i.amount, 'AED', 2)} <span className="font-normal">{i.description}</span></div>
                        <div className={`text-xs ${MUTED}`}>{[fmtDate(i.date), i.category, i.kind === 'staff' ? `${i.from} asks ${i.to}` : i.from, i.no].filter(Boolean).join(' · ')}</div>
                        {i.reply ? <div className="mt-1 text-xs">Answer: {i.reply}</div> : null}
                        {i.receipt ? <a href={`/api/v1/expenses/${i.kind}/${i.id}/receipt`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#0E6954] hover:underline"><Paperclip className="w-3.5 h-3.5" />Open receipt</a> : <span className={`mt-1 block text-xs ${MUTED}`}>No receipt added</span>}
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Pill tone={TONE[i.status] ?? 'slate'}>{i.status}</Pill>
                        {i.actions.map((a) => (
                          <ActionButton key={a} size="sm" variant={ACTION[a].variant} onClick={() => (ACTION[a].ask ? setAsking({ item: i, action: a }) : void act(i, a))}>{ACTION[a].label}</ActionButton>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
                {paged.pager}
              </>
            ) : <EmptyState icon={<Receipt className="w-5 h-5" />} title="Nothing here" description={tab === 'company' ? 'Add what you spent for the company and send it for approval.' : 'Ask a colleague for money they owe you, for example a shared taxi.'} />}
          </SectionCard>
        </>
      ) : null}
      {adding && data ? <AddDialog data={data} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void load(); }} /> : null}
      {asking ? <ReasonDialog title={ACTION[asking.action].ask!} label={ACTION[asking.action].label} onClose={() => setAsking(null)} onSend={(note) => void act(asking.item, asking.action, note)} /> : null}
    </div>
  );
}

function ReasonDialog({ title, label, onClose, onSend }: { title: string; label: string; onClose: () => void; onSend: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <ModalDialog open onClose={onClose} title={title} maxWidth="max-w-md">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSend(note); }}>
        <Field label="Short reason" hint="The person who asked reads this."><textarea required minLength={2} maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={AREA} /></Field>
        <div className="flex justify-end gap-2"><ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" variant="primary">{label}</ActionButton></div>
      </form>
    </ModalDialog>
  );
}

function AddDialog({ data, onClose, onSaved }: { data: Data; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
  const [f, setF] = useState({ claimFrom: '', date: today, category: data.categories[0] ?? 'Other', description: '', amount: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiPost<{ kind: string; id: number }>('/api/v1/expenses', { ...f, amount: Number(f.amount), claimFrom: f.claimFrom ? Number(f.claimFrom) : null });
      // The expense is saved either way; a receipt that fails can be added again.
      if (file) await uploadFile(`/api/v1/expenses/${res.kind}/${res.id}/receipt`, file).catch((err) => toast.error(err, 'Saved, but the receipt was not added'));
      toast.success(f.claimFrom ? 'Sent to your colleague' : 'Sent for approval');
      onSaved();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} title="Add an expense" subtitle="The person who answers it gets a pop-up at once." maxWidth="max-w-lg">
      <form onSubmit={save} className="space-y-4" data-testid="expense-form">
        <Field label="Who pays you back?">
          <select value={f.claimFrom} onChange={set('claimFrom')} className={INPUT} name="claimFrom">
            <option value="">The company</option>
            {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date"><input required type="date" max={today} value={f.date} onChange={set('date')} className={INPUT} name="date" /></Field>
          <Field label="What for"><select value={f.category} onChange={set('category')} className={INPUT} name="category">{data.categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Amount (AED)"><input required type="number" min="0.01" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} className={INPUT} name="amount" /></Field>
        </div>
        <Field label="Details"><textarea required minLength={2} maxLength={500} rows={2} value={f.description} onChange={set('description')} placeholder="Taxi to the bank for a client signing" className={AREA} name="description" /></Field>
        <Field label="Receipt" hint="A photo or PDF. You can also add it from the phone app."><input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-xs" /></Field>
        <div className="flex justify-end gap-2"><ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" variant="primary" loading={busy}>{f.claimFrom ? 'Ask for the money' : 'Send for approval'}</ActionButton></div>
      </form>
    </ModalDialog>
  );
}
