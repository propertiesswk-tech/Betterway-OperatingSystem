import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Inbox, Mail, MessageCircle, Phone, Send } from 'lucide-react';
import { ENQUIRY_ANSWER_WAYS, type EnquiryMessageDto, type EnquiryThreadDto, waitingLabel } from '@shared/enquiries';
import type { GivePerson } from '@shared/give-out';
import { apiGet, apiPost } from '../../lib/api';
import { startOutboundCall } from '../../lib/pbxLive';
import { fmtDateTime, fmtRelativeTime } from '../../lib/format';
import { extractErrorMessage } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { useToast } from '../../lib/toast';
import { PeopleOptions } from '../../components/staff/give-to';
import { AREA, Chips, Field, INPUT, MUTED, Pill, type Tone } from '../../components/staff/bits';
import { ActionButton, EmptyState, ErrorBox, ModalDialog, PageHeader, SkeletonRows } from '../../ui/kit';
import { Pager } from '../../components/paging';

interface Desk {
  me: number;
  all: boolean;
  threads: EnquiryThreadDto[];
  total: number;
  size: number;
  counts: { waiting: number; open: number; mine: number; closed: number };
  people: GivePerson[];
  sources: Array<{ value: string; label: string }>;
}
interface Conversation {
  thread: EnquiryThreadDto;
  messages: EnquiryMessageDto[];
  lead: { id: number; ref: string; status: string; owner: string; next: string | null; open: boolean } | null;
  case: { id: number; ref: string; open: boolean } | null;
  partner: { id: number; name: string; code: string; status: string } | null;
}
type Show = 'waiting' | 'open' | 'mine' | 'closed';
const PANEL = 'rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] shadow-sm';

function waitTone(since: string): Tone {
  const min = (Date.now() - Date.parse(since)) / 60_000;
  return min >= 60 ? 'crimson' : min >= 20 ? 'amber' : 'gold';
}

export function EnquiriesPage() {
  const [params, setParams] = useSearchParams();
  const openId = Number(params.get('open')) || 0;
  const [show, setShow] = useState<Show>('open');
  const [source, setSource] = useState('');
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The waiting times move on by themselves.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    const id = window.setTimeout(() => { setQ(find.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(id);
  }, [find]);

  const load = useCallback(async () => {
    try {
      setDesk(await apiGet<Desk>(`/api/v1/enquiry-desk?${new URLSearchParams({ show, source, q, page: String(page) })}`));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not load the enquiries'));
    }
  }, [show, source, q, page]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['enquiries']);
  const open = (id: number) => setParams(id ? { open: String(id) } : {}, { replace: !!openId && !!id });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Leads"
        title="Enquiries"
        subtitle={desk && !desk.all ? 'The enquiries given to you. Answer them, call the client and take them forward.' : 'Everything people send us from the website, live chat, the Partner Hub and the client portal. Whoever waits an hour without an answer is brought up again.'}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Chips<Show>
          label="Show"
          value={show}
          onChange={(v) => { setShow(v); setPage(1); }}
          options={[
            { value: 'waiting', label: 'Waiting for an answer', count: desk?.counts.waiting },
            { value: 'open', label: 'All open', count: desk?.counts.open },
            ...(desk?.all ? [{ value: 'mine' as const, label: 'Mine', count: desk.counts.mine }] : []),
            { value: 'closed', label: 'Closed', count: desk?.counts.closed },
          ]}
        />
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} aria-label="Where it came from" className={`${INPUT} sm:w-52`}>
            <option value="">From everywhere</option>
            {desk?.sources.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name, phone or words" aria-label="Search enquiries" className={`${INPUT} sm:w-52`} />
        </div>
      </div>
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_1fr]">
        <section aria-label="Enquiries" className={`${PANEL} ${openId ? 'hidden lg:block' : ''} lg:max-h-[72vh] overflow-y-auto`}>
          {!desk && !error ? <div className="p-4"><SkeletonRows rows={6} /></div> : null}
          {desk && !desk.threads.length ? (
            <EmptyState icon={<Inbox className="w-5 h-5" />} title={show === 'waiting' ? 'Nobody is waiting' : 'No enquiries here'} description={show === 'waiting' ? 'Everyone who wrote to us has an answer.' : 'New ones appear here on their own, with a pop-up.'} />
          ) : null}
          <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid="enquiry-list">
            {desk?.threads.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => open(t.id)}
                  aria-current={t.id === openId}
                  className={`block w-full px-4 py-3 text-left cursor-pointer ${t.id === openId ? 'bg-[#0E6954]/8' : 'hover:bg-[var(--bwos-surface-2,#F6F4EF)]'}`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-bold">{t.name || 'Website visitor'}</span>
                    <span className={`shrink-0 text-[11px] ${MUTED}`}>{fmtRelativeTime(t.lastMessageAt)}</span>
                  </span>
                  <span className={`block text-[11px] font-semibold ${MUTED}`}>{t.sourceLabel}{t.assignedName ? ` · ${t.assignedName}` : ''}</span>
                  <span className={`mt-0.5 block truncate text-xs ${MUTED}`}>{t.lastFrom === 'out' ? 'You answered: ' : ''}{t.lastMessage}</span>
                  {t.waitingSince ? <span className="mt-1.5 block"><Pill tone={waitTone(t.waitingSince)}>{waitingLabel(t.waitingSince)}</Pill></span> : null}
                </button>
              </li>
            ))}
          </ul>
          {desk ? <Pager page={page} size={desk.size} total={desk.total} onPage={setPage} className="px-4 pb-3" /> : null}
        </section>
        <section aria-label="Conversation" className={`${PANEL} ${openId ? '' : 'hidden lg:block'} min-h-[320px]`}>
          {openId && desk ? <ConversationView key={openId} id={openId} desk={desk} onBack={() => open(0)} onChanged={load} /> : <EmptyState icon={<MessageCircle className="w-5 h-5" />} title="Choose an enquiry" description="Its messages, contact details and answers open here." />}
        </section>
      </div>
    </div>
  );
}

function ConversationView({ id, desk, onBack, onChanged }: { id: number; desk: Desk; onBack: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<Conversation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'reply' | 'outside' | 'note'>('reply');
  const [way, setWay] = useState<string>('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [makingLead, setMakingLead] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<Conversation>(`/api/v1/enquiry-desk/${id}`);
      setData(res);
      setMode((m) => (m === 'reply' && !res.thread.replyOnline ? 'outside' : m));
      setError(null);
    } catch (e) {
      setError(extractErrorMessage(e, 'Could not open this enquiry'));
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  useLiveReload(load, ['enquiries']);
  const messages = data?.messages.length ?? 0;
  useEffect(() => {
    const list = end.current?.parentElement;
    list?.scrollTo({ top: list.scrollHeight });
  }, [messages]);

  async function run(job: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(true);
    try {
      await job();
      if (done) toast.success(done);
      await load();
      onChanged();
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (error) return <div className="p-4"><ErrorBox message={error} onRetry={() => void load()} /></div>;
  if (!data) return <div className="p-4"><SkeletonRows rows={5} /></div>;
  const t = data.thread;
  const digits = t.phone.replace(/\D/g, '').replace(/^0(?=5\d{8}$)/, '971');

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(
      () => (mode === 'note' ? apiPost(`/api/v1/enquiry-desk/${id}/note`, { message: text }) : apiPost(`/api/v1/enquiry-desk/${id}/reply`, { message: text, ...(mode === 'outside' ? { way } : {}) })),
      mode === 'note' ? 'Note saved' : mode === 'outside' ? 'Answer recorded' : undefined,
    );
    if (ok) setText('');
  }

  return (
    <div className="flex h-full flex-col" data-testid="enquiry-open">
      <header className="border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] p-4">
        <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[#0E6954] lg:hidden"><ArrowLeft className="w-3.5 h-3.5" /> All enquiries</button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold">{t.name || 'Website visitor'}</h2>
            <p className={`text-xs ${MUTED}`}>{t.sourceLabel}{t.page ? ` · from ${t.page}` : ''} · {fmtDateTime(t.createdAt)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              {t.waitingSince ? <Pill tone={waitTone(t.waitingSince)}>{waitingLabel(t.waitingSince)}</Pill> : <Pill tone={t.status === 'Closed' ? 'slate' : 'emerald'}>{t.status === 'Closed' ? 'Closed' : 'Answered'}</Pill>}
              {t.phone ? <a href={`tel:${t.phone}`} onClick={(e) => { e.preventDefault(); void startOutboundCall({ phone: t.phone, contactName: t.name }); }} className="inline-flex items-center gap-1 font-semibold text-[#0E6954] hover:underline"><Phone className="w-3.5 h-3.5" />{t.phone}</a> : null}
              {digits.length >= 9 ? <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#0E6954] hover:underline"><MessageCircle className="w-3.5 h-3.5" />WhatsApp</a> : null}
              {t.email ? <a href={`mailto:${t.email}`} className="inline-flex items-center gap-1 font-semibold text-[#0E6954] hover:underline"><Mail className="w-3.5 h-3.5" />{t.email}</a> : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {desk.people.length > 1 ? (
              <select aria-label="Who handles it" value={t.assignedTo ?? ''} disabled={busy} onChange={(e) => void run(() => apiPost(`/api/v1/enquiry-desk/${id}/assign`, { userId: Number(e.target.value) }), 'Handed over')} className="h-8 rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface,#FFFFFF)] px-2 text-xs">
                <option value="" disabled>Nobody yet</option>
                {t.assignedTo && !desk.people.some((p) => p.id === t.assignedTo) ? <option value={t.assignedTo}>{t.assignedName}</option> : null}
                <PeopleOptions people={desk.people} me={desk.me} />
              </select>
            ) : null}
            {t.status === 'Closed'
              ? <ActionButton size="sm" loading={busy} onClick={() => void run(() => apiPost(`/api/v1/enquiry-desk/${id}/close`, { reopen: true }), 'Opened again')}>Open again</ActionButton>
              : <ActionButton size="sm" loading={busy} onClick={() => void run(() => apiPost(`/api/v1/enquiry-desk/${id}/close`, {}), 'Closed')}>Close</ActionButton>}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {data.lead ? <Chip to={data.lead.open ? `/e/leads/${data.lead.id}` : ''}>Lead {data.lead.ref} · {data.lead.status}{data.lead.owner ? ` · ${data.lead.owner}` : ''}</Chip> : null}
          {data.case ? <Chip to={data.case.open ? `/coordinator?case=${data.case.id}` : ''}>Case {data.case.ref}</Chip> : null}
          {data.partner ? <Chip to={desk.all ? '/partners' : ''}>Partner {data.partner.name} · {data.partner.status}</Chip> : null}
          {!data.lead && !data.case && !data.partner ? <ActionButton size="sm" variant="gold" onClick={() => setMakingLead(true)}>Add to leads</ActionButton> : null}
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-4 lg:max-h-[42vh]" data-testid="enquiry-messages">
        {data.messages.map((m) => (
          <div key={m.id} className={`flex ${m.direction === 'in' ? 'justify-start' : 'justify-end'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${m.direction === 'in' ? 'bg-[var(--bwos-surface-2,#F1EFE9)]' : m.direction === 'note' ? 'border border-dashed border-[#D7B158] bg-[#D7B158]/10' : 'bg-[#0E6954] text-white'}`}>
              <div className={`text-[11px] font-semibold ${m.direction === 'out' ? 'opacity-85' : MUTED}`}>{m.direction === 'note' ? `Private note · ${m.author}` : m.direction === 'in' ? m.author || t.name || 'Visitor' : m.author} · {fmtDateTime(m.at)}</div>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{m.body}</p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>

      <form onSubmit={send} className="space-y-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] p-4" data-testid="enquiry-reply">
        <Chips
          label="What are you adding?"
          value={mode}
          onChange={setMode}
          options={[
            ...(t.replyOnline ? [{ value: 'reply' as const, label: 'Reply online' }] : []),
            { value: 'outside' as const, label: 'I already answered' },
            { value: 'note' as const, label: 'Private note' },
          ]}
        />
        {mode === 'outside' ? (
          <Field label="How did you answer?">
            <select required value={way} onChange={(e) => setWay(e.target.value)} className={INPUT}>
              <option value="">Choose…</option>
              {ENQUIRY_ANSWER_WAYS.map((w) => <option key={w}>{w}</option>)}
            </select>
          </Field>
        ) : null}
        <textarea required={mode !== 'outside'} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} aria-label={mode === 'note' ? 'Private note' : 'Your answer'} placeholder={mode === 'reply' ? `Write to ${t.name || 'the visitor'}…` : mode === 'outside' ? 'What was said? (optional)' : 'Only the team sees this'} className={AREA} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={`text-[11px] ${MUTED}`}>{mode === 'reply' ? 'They see it at once where they wrote to us.' : mode === 'outside' ? 'This stops the reminders and counts as today’s work.' : 'Never sent to the client or partner.'}</p>
          <ActionButton type="submit" variant="primary" loading={busy} icon={<Send className="w-3.5 h-3.5" />}>{mode === 'reply' ? 'Send reply' : mode === 'outside' ? 'Record answer' : 'Save note'}</ActionButton>
        </div>
      </form>
      {makingLead ? <LeadDialog t={t} desk={desk} onClose={() => setMakingLead(false)} onSave={async (b) => { if (await run(() => apiPost(`/api/v1/enquiry-desk/${id}/lead`, b), 'Added to leads')) setMakingLead(false); }} busy={busy} /> : null}
    </div>
  );
}

/** What the enquiry belongs to; a link when this person may open it. */
function Chip({ to, children }: { to: string; children: React.ReactNode }) {
  const look = 'rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] px-2.5 py-1.5 font-semibold';
  return to ? <Link to={to} className={`${look} hover:underline`}>{children}</Link> : <span className={look}>{children}</span>;
}

function LeadDialog({ t, desk, busy, onClose, onSave }: { t: EnquiryThreadDto; desk: Desk; busy: boolean; onClose: () => void; onSave: (b: { name: string; phone: string; email: string; userId?: number }) => void }) {
  const [f, setF] = useState({ name: t.name === 'Website visitor' ? '' : t.name, phone: t.phone, email: t.email });
  const [who, setWho] = useState(String(t.assignedTo ?? desk.me));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <ModalDialog open onClose={onClose} title="Add to leads" subtitle="A phone number we already have opens the lead we know. It is not added twice." maxWidth="max-w-md">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, userId: Number(who) || undefined }); }}>
        <Field label="Client’s name"><input required minLength={2} value={f.name} onChange={set('name')} className={INPUT} /></Field>
        <Field label="Phone"><input required type="tel" minLength={7} value={f.phone} onChange={set('phone')} className={INPUT} /></Field>
        <Field label="E-mail (optional)"><input type="email" value={f.email} onChange={set('email')} className={INPUT} /></Field>
        {desk.people.length > 1 ? (
          <Field label="Who takes it forward">
            <select value={who} onChange={(e) => setWho(e.target.value)} className={INPUT}>
              {t.assignedTo && !desk.people.some((p) => p.id === t.assignedTo) ? <option value={t.assignedTo}>{t.assignedName}</option> : null}
              <PeopleOptions people={desk.people} me={desk.me} />
            </select>
          </Field>
        ) : null}
        <div className="flex justify-end gap-2"><ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" variant="primary" loading={busy}>Add to leads</ActionButton></div>
      </form>
    </ModalDialog>
  );
}
