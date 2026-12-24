import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircleQuestion } from 'lucide-react';
import { ASK_ABOUT, askText, type AskAbout, type FollowUpPerson, type PersonPipeline, type StaffQuestion } from '@shared/staff-follow-up';
import { apiGet, apiPost } from '../../../lib/api';
import { fmtDateTime } from '../../../lib/format';
import { extractErrorMessage } from '../../../lib/http-messages';
import { useLiveReload } from '../../../lib/live';
import { useToast } from '../../../lib/toast';
import { AREA, Chips, count, dayLabel, Field, INPUT, MUTED, Pill, TH, TR } from '../../../components/staff/bits';
import { ActionButton, ErrorBox, ModalDialog, SectionCard, SkeletonRows } from '../../../ui/kit';
import { usePaged } from '../../../components/paging';

// Following up staff: everyone's open cases, leads and tasks with what is late, and questions that stay open until
// the person answers. HR follows up everyone except the Owners and the office admin; managers follow up their team.

const AREAS = ['team', 'cases', 'leads', 'tasks', 'day', 'attendance'];
const dubaiToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
const money = (n: number) => `AED ${n.toLocaleString('en-US')}`;
const LATE = 'font-semibold text-rose-700 dark:text-rose-300';

interface Lists {
  toMe: StaffQuestion[];
  byMe: StaffQuestion[];
}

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
  return { data, error, load };
}

/** "Follow up staff": who has something late, and the answers you wait for. */
export function FollowUpPanel({ leads, onOpenPerson, onOpenQuestion }: { leads: boolean; onOpenPerson: (id: number) => void; onOpenQuestion: (id: number) => void }) {
  const board = useFeed<{ today: string; people: FollowUpPerson[] }>(leads ? '/api/v1/team/follow-up' : null, AREAS, 'Could not load the staff list');
  const lists = useFeed<Lists>('/api/v1/staff-questions', ['team'], 'Could not load the questions');
  const [only, setOnly] = useState<'all' | 'late' | 'out'>('all');
  const [asking, setAsking] = useState<FollowUpPerson | null>(null);
  const people = board.data?.people ?? [];
  const late = people.filter((p) => p.late > 0);
  const out = people.filter((p) => !p.checkIn);
  const rows = only === 'late' ? late : only === 'out' ? out : people;
  const boardPage = usePaged(rows, { key: only });
  const num = (n: number, bad = 0, word = 'late') => (
    <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
      {n}
      {bad ? <span className={LATE}>{` · ${bad} ${word}`}</span> : null}
    </td>
  );

  return (
    <div className="space-y-5">
      {lists.error ? <ErrorBox message={lists.error} onRetry={() => void lists.load()} /> : null}
      {lists.data?.toMe.length || !leads ? (
        <SectionCard title="Questions to you" subtitle="Write the answer here. The person who asked gets it at once.">
          <QuestionList rows={lists.data?.toMe ?? []} side="to" onOpen={onOpenQuestion} empty={lists.data ? 'No questions for you.' : 'Loading…'} />
        </SectionCard>
      ) : null}

      {leads ? (
        <SectionCard
          title="Everyone’s open work"
          subtitle="Who has the most late work stands first. Choose a name to see the cases, leads and tasks."
          actions={
            <Chips
              label="Show"
              value={only}
              onChange={setOnly}
              options={[
                { value: 'all', label: 'Everyone', count: people.length },
                { value: 'late', label: 'With late work', count: late.length },
                { value: 'out', label: 'Not in today', count: out.length },
              ]}
            />
          }
        >
          {board.error ? <ErrorBox message={board.error} onRetry={() => void board.load()} /> : null}
          {!board.data && !board.error ? <SkeletonRows rows={6} /> : null}
          {board.data ? (
            rows.length ? (
              <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[940px] text-xs" data-testid="follow-up-board">
                  <thead>
                    <tr>{['Name', 'Today', 'Cases', 'Leads', 'Tasks', 'Still to call', 'Plan today', 'Last work', ''].map((h, i) => <th key={h || i} className={TH}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {boardPage.rows.map((p) => (
                      <tr key={p.id} className={TR}>
                        <td className="py-2 pr-3">
                          <button type="button" onClick={() => onOpenPerson(p.id)} className="text-left font-semibold hover:text-[#0E6954] hover:underline cursor-pointer">{p.name}</button>
                          <div className={`text-[11px] ${MUTED}`}>{p.designation}</div>
                        </td>
                        <td className="py-2 pr-3">{p.checkIn ? <Pill tone="emerald">{`In ${p.checkIn}`}</Pill> : <Pill tone={/leave|off|remote|field/i.test(p.dayStatus) ? 'slate' : 'amber'}>{p.dayStatus || 'Not in yet'}</Pill>}</td>
                        {num(p.cases, p.casesLate)}
                        {num(p.leads, p.followUpsOverdue, 'to follow up')}
                        {num(p.tasks, p.tasksOverdue)}
                        {p.numbersToCall === null ? <td className={`py-2 pr-3 ${MUTED}`}>Not shown</td> : num(p.numbersToCall)}
                        <td className="py-2 pr-3 tabular-nums whitespace-nowrap">{p.planToday ? `${p.planDone} of ${p.planToday} done` : <span className={MUTED}>No plan</span>}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{p.lastWorkAt ? fmtDateTime(p.lastWorkAt) : <span className={MUTED}>Nothing yet</span>}</td>
                        <td className="py-2 text-right whitespace-nowrap">
                          {p.waitingAnswers ? <span className="mr-2"><Pill tone="gold">{count(p.waitingAnswers, 'open question')}</Pill></span> : null}
                          <ActionButton size="sm" onClick={() => setAsking(p)}>Ask for an update</ActionButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {boardPage.pager}
              </>
            ) : (
              <p className={`text-xs ${MUTED}`}>{only === 'late' ? 'Nobody has late work.' : only === 'out' ? 'Everyone is in.' : 'Nobody to follow up yet.'}</p>
            )
          ) : null}
        </SectionCard>
      ) : null}

      {leads ? (
        <SectionCard title="Questions you asked" subtitle="Waiting ones first. A person who does not answer by the day is reminded every morning.">
          <QuestionList rows={lists.data?.byMe ?? []} side="by" onOpen={onOpenQuestion} empty={lists.data ? 'You have not asked anyone yet. Press “Ask for an update” next to a name.' : 'Loading…'} />
        </SectionCard>
      ) : null}
      {asking ? <AskDialog person={asking} onClose={() => setAsking(null)} /> : null}
    </div>
  );
}

const statusPill = (q: StaffQuestion) =>
  q.late ? <Pill tone="crimson">{`Late, was due ${dayLabel(q.due)}`}</Pill> : <Pill tone={q.status === 'Waiting' ? 'amber' : q.status === 'Answered' ? 'emerald' : 'slate'}>{q.status === 'Waiting' ? `Answer by ${dayLabel(q.due)}` : q.status}</Pill>;

export function QuestionList({ rows, side, onOpen, empty }: { rows: StaffQuestion[]; side: 'to' | 'by'; onOpen: (id: number) => void; empty: string }) {
  const paged = usePaged(rows);

  if (!rows.length) return <p className={`text-xs ${MUTED}`}>{empty}</p>;
  return (
    <>
      <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]" data-testid={`questions-${side}`}>
        {paged.rows.map((q) => {
          const last = q.messages.at(-1);
          return (
            <li key={q.id}>
              <button type="button" onClick={() => onOpen(q.id)} className="flex w-full flex-wrap items-start justify-between gap-2 py-3 text-left cursor-pointer hover:opacity-80">
                <span className="min-w-0 max-w-2xl">
                  <span className="block text-sm font-semibold break-words">{[side === 'to' ? `${q.askedBy} asks` : q.userName, q.subject || q.about].join(' · ')}</span>
                  {last ? <span className={`block text-xs break-words line-clamp-2 ${MUTED}`}>{last.author}: {last.body}</span> : null}
                </span>
                {statusPill(q)}
              </button>
            </li>
          );
        })}
      </ul>
      {paged.pager}
    </>
  );
}

/** One question with everything written on it. The person answers here; the one who asked can ask again or close it. */
export function QuestionDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const toast = useToast();
  const { data, error, load } = useFeed<{ question: StaffQuestion }>(`/api/v1/staff-questions/${id}`, ['team'], 'Could not open this question');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState('');
  const q = data?.question;
  const mine = !!q && q.canAnswer && !q.canClose;
  async function run(what: string, path: string, payload: unknown, done: string) {
    setBusy(what);
    try {
      await apiPost(`/api/v1/staff-questions/${id}/${path}`, payload);
      toast.success(done);
      setBody('');
      if (path === 'close') onClose();
      else await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy('');
    }
  }
  return (
    <ModalDialog open onClose={onClose} maxWidth="max-w-lg" title={q ? q.subject || q.about : 'Question'} subtitle={q ? `${q.askedBy} asked ${q.userName}` : undefined}>
      {error ? <ErrorBox message={error} onRetry={() => void load()} /> : null}
      {!q && !error ? <SkeletonRows rows={3} /> : null}
      {q ? (
        <div className="space-y-4 text-sm" data-testid="question-view">
          <div className="flex flex-wrap gap-1.5">{statusPill(q)}{q.subject ? <Pill tone="slate">{q.about}</Pill> : null}</div>
          <ol className="space-y-3">
            {q.messages.map((m) => (
              <li key={m.id} className={`rounded-xl px-3 py-2 text-xs ${m.authorId === q.userId ? 'ml-6 bg-[#0E6954]/10' : 'mr-6 bg-[var(--bwos-surface-2,#F6F4EF)]'}`}>
                <div className="font-semibold">{m.author} <span className={`font-normal ${MUTED}`}>{fmtDateTime(m.at)}</span></div>
                <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p>
              </li>
            ))}
          </ol>
          {q.canAnswer ? (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run('send', 'messages', { body }, mine ? 'Answer sent' : 'Sent'); }}>
              <Field label={mine ? 'Your answer' : 'Ask something more'}>
                <textarea required minLength={2} maxLength={4000} rows={3} value={body} onChange={(e) => setBody(e.target.value)} className={AREA} />
              </Field>
              <div className="flex flex-wrap justify-end gap-2">
                {q.canClose ? <ActionButton size="sm" loading={busy === 'close'} disabled={!!busy} onClick={() => void run('close', 'close', {}, 'Question closed')}>Close question</ActionButton> : null}
                <ActionButton type="submit" variant="primary" size="sm" loading={busy === 'send'} disabled={!!busy}>{mine ? 'Send answer' : 'Ask again'}</ActionButton>
              </div>
            </form>
          ) : q.canClose ? (
            <div className="text-right"><ActionButton size="sm" loading={busy === 'close'} onClick={() => void run('close', 'close', {}, 'Question closed')}>Close question</ActionButton></div>
          ) : null}
        </div>
      ) : null}
    </ModalDialog>
  );
}

/** Ask one person for an update. The first sentence is written already, so one tap sends it. */
export function AskDialog({ person, about = 'General', subject = '', onClose, onSent }: { person: { id: number; name: string }; about?: AskAbout; subject?: string; onClose: () => void; onSent?: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<AskAbout>(about);
  const [question, setQuestion] = useState(() => askText(about, person.name, subject));
  const [due, setDue] = useState(dubaiToday);
  const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/v1/staff-questions', { userId: person.id, about: kind, subject, question, due });
      toast.success(`Sent to ${person.name}`);
      onSent?.();
      onClose();
    } catch (err) {
      toast.error(err);
      setBusy(false);
    }
  }
  return (
    <ModalDialog open onClose={onClose} maxWidth="max-w-lg" title={`Ask ${person.name} for an update`} subtitle={subject || undefined}>
      <form onSubmit={send} className="space-y-4" data-testid="ask-form">
        {subject ? null : (
          <Field label="What is it about?">
            <select value={kind} onChange={(e) => { const k = e.target.value as AskAbout; setKind(k); setQuestion(askText(k, person.name, k === 'General' ? '' : `the open ${k.toLowerCase()}`)); }} className={INPUT}>
              {ASK_ABOUT.map((a) => <option key={a}>{a}</option>)}
            </select>
          </Field>
        )}
        <Field label="Your question">
          <textarea required minLength={5} maxLength={2000} rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} className={AREA} autoFocus />
        </Field>
        <Field label="Answer needed by" hint="If there is no answer by then, the person is reminded every morning and you are told.">
          <input type="date" required min={dubaiToday()} value={due} onChange={(e) => setDue(e.target.value)} className={INPUT} />
        </Field>
        <div className="flex justify-end gap-2">
          <ActionButton variant="ghost" onClick={onClose}>Cancel</ActionButton>
          <ActionButton type="submit" variant="primary" loading={busy}>Send question</ActionButton>
        </div>
      </form>
    </ModalDialog>
  );
}

type View = 'cases' | 'leads' | 'tasks' | 'questions';

/** What this person has open now, with what is late, and a question on any line. */
export function PipelineCard({ person, onOpenQuestion }: { person: { id: number; name: string }; onOpenQuestion: (id: number) => void }) {
  const { data, error, load } = useFeed<PersonPipeline>(`/api/v1/team/person/${person.id}/pipeline`, AREAS, 'Could not load the open work');
  const [view, setView] = useState<View>('cases');
  const [ask, setAsk] = useState<{ about: AskAbout; subject: string } | null>(null);
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return <SkeletonRows rows={4} />;

  const askButton = (about: AskAbout, subject: string) => (data.canAsk ? <ActionButton size="sm" className="shrink-0" onClick={() => setAsk({ about, subject })}>Ask about this</ActionButton> : null);
  const total = view === 'questions' ? data.questions.length : data.totals[view];
  const line = (key: number, title: React.ReactNode, pill: React.ReactNode, details: Array<string | false>, action: React.ReactNode) => (
    <li key={key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">{title}{pill}</div>
        {details.filter(Boolean).map((d) => <p key={String(d)} className={`mt-0.5 text-xs break-words ${MUTED}`}>{d}</p>)}
      </div>
      {action}
    </li>
  );
  const ids = (ref: string, client: string) => [client, ref].filter(Boolean).join(' · ');

  return (
    <SectionCard
      testId="person-pipeline"
      title="Open now"
      subtitle="Cases, leads and tasks that are not finished. Late ones first."
      actions={
        <Chips
          label="Open work"
          value={view}
          onChange={setView}
          options={[
            { value: 'cases', label: 'Mortgage cases', count: data.totals.cases },
            { value: 'leads', label: 'Leads', count: data.totals.leads },
            { value: 'tasks', label: 'Tasks', count: data.totals.tasks },
            ...(data.canAsk ? [{ value: 'questions' as const, label: 'Questions', count: data.questions.length }] : []),
          ]}
        />
      }
    >
      {view === 'questions' ? (
        <QuestionList rows={data.questions} side="by" onOpen={onOpenQuestion} empty="No questions yet." />
      ) : !total ? (
        <p className={`text-xs ${MUTED}`}>{view === 'cases' ? 'No open mortgage cases.' : view === 'leads' ? 'No open leads.' : 'No open tasks.'}</p>
      ) : (
        <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
          {view === 'cases'
            ? data.cases.map((c) =>
                line(
                  c.id,
                  c.canOpen ? <Link to={`/case-logins/${c.id}`} className="hover:text-[#0E6954] hover:underline">{ids(c.ref, c.client)}</Link> : <span>{ids(c.ref, c.client)}</span>,
                  <Pill tone={c.state === 'late' ? 'crimson' : 'emerald'}>{`${c.stageLabel} · ${c.days ? count(c.days, 'day') : 'since today'}`}</Pill>,
                  [[c.part, c.loanAed > 0 && `loan ${money(c.loanAed)}`].filter(Boolean).join(' · '), !!c.banks.length && c.banks.join(' · '), !!c.next && `Next: ${c.next}`],
                  <span className="flex flex-wrap items-center gap-2">{askButton('Mortgage case', ids(c.ref, c.client))}<Link to={`/case-groups?ref=${encodeURIComponent(c.ref)}`} className="text-xs font-semibold text-[#0E6954] hover:underline dark:text-[#4FC3A1]">Group</Link></span>,
                ),
              )
            : view === 'leads'
              ? data.leads.map((l) =>
                  line(
                    l.id,
                    l.canOpen ? <Link to={`/e/leads/${l.id}`} className="hover:text-[#0E6954] hover:underline">{ids(l.ref, l.client)}</Link> : <span>{ids(l.ref, l.client)}</span>,
                    <Pill tone={l.state === 'late' ? 'crimson' : l.next ? 'emerald' : 'amber'}>{l.next ? `${l.state === 'late' ? 'Was due' : 'Next call'} ${dayLabel(l.next)}` : 'No follow-up date'}</Pill>,
                    [l.status, l.last ? `Last: ${l.last}${l.lastAt ? ` (${fmtDateTime(l.lastAt)})` : ''}` : 'Nothing written on this lead yet'],
                    askButton('Lead', ids(l.ref, l.client)),
                  ),
                )
              : data.tasks.map((t) =>
                  line(
                    t.id,
                    <span>{t.title}</span>,
                    <Pill tone={t.state === 'late' ? 'crimson' : 'slate'}>{t.due ? `${t.state === 'late' ? 'Was due' : 'Due'} ${dayLabel(t.due)}` : 'No date'}</Pill>,
                    [!!t.from && `Given by ${t.from}`],
                    askButton('Task', t.title),
                  ),
                )}
        </ul>
      )}
      {view !== 'questions' && total > data[view].length ? <p className={`mt-2 text-xs ${MUTED}`}>Showing the {data[view].length} most urgent of {total}.</p> : null}
      {ask ? <AskDialog person={person} about={ask.about} subject={ask.subject} onClose={() => setAsk(null)} onSent={() => void load()} /> : null}
    </SectionCard>
  );
}

/** Questions waiting for me, at the top of My Team. */
export function QuestionsForMe({ onOpen }: { onOpen: (id: number) => void }) {
  const { data } = useFeed<Lists>('/api/v1/staff-questions', ['team'], '');
  const waiting = (data?.toMe ?? []).filter((q) => q.status === 'Waiting');
  if (!waiting.length) return null;
  return (
    <SectionCard title={<span className="inline-flex items-center gap-2"><MessageCircleQuestion className="h-4 w-4 text-[#0E6954]" />{count(waiting.length, 'question')} waiting for your answer</span>}>
      <QuestionList rows={waiting} side="to" onOpen={onOpen} empty="" />
    </SectionCard>
  );
}
