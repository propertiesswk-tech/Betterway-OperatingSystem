import React, { useEffect, useState } from 'react';
import { Check, Plus, RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { Pill } from '../../components/staff/bits';
import { ActionButton, PageHeader, SectionCard, StatusBadge, TabsBar } from '../../ui/kit';
import { usePaged } from '../../components/paging';

interface Task {
  id: number;
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  due_date?: string;
  assignee_id?: number;
  created_by?: number;
  updated_at?: string;
  /** Server: domain/task-details.ts */
  details?: { client: string; phone: string; ref: string; givenBy: string; lastNote: string };
}

interface Handover {
  id: number;
  note?: string;
  status?: string;
  sent_at?: string;
  to_user_id?: number;
  from_name?: string;
  to_name?: string;
}

const FIELD = 'px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]';
const EMPTY = 'py-6 text-center text-[var(--bwos-muted,#516075)]';

export function MyWorkPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useMeta();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
  const [all, setAll] = useState<Task[]>([]);
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [team, setTeam] = useState<Array<{ id: number; name: string }>>([]);
  const [toUserId, setToUserId] = useState('');
  const [note, setNote] = useState('');

  async function load() {
    const [t, h] = await Promise.all([
      apiGet<{ tasks?: Task[] }>('/api/home/tasks').catch(() => null),
      apiGet<{ handovers?: Handover[] }>('/api/work/shift-handovers').catch(() => null),
    ]);
    if (t?.tasks) setAll(t.tasks);
    if (h?.handovers) setHandovers(h.handovers);
  }

  useEffect(() => {
    load();
    apiGet<{ members?: Array<{ id: number; name: string }> }>('/api/team')
      .then((r) => setTeam(r?.members || []))
      .catch(() => undefined);
  }, []);
  useLiveReload(load, ['tasks', 'day']);

  async function run(job: () => Promise<unknown>, done: string) {
    try {
      await job();
      toast.success(done);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await apiPost('/api/work/shift-handovers', { toUserId: Number(toUserId), note: note.trim() });
      setNote('');
    }, 'Handover sent');
  }

  const openTasks = all.filter((t) => t.status !== 'Done').sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  const doneTasks = all.filter((t) => t.status === 'Done').sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const tasks = tab === 'open' ? openTasks : doneTasks;
  const tasksPage = usePaged(tasks, { key: tab });
  const handoversPage = usePaged(handovers, { size: 10 });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="My Day"
        title="My Work"
        subtitle="Your tasks, open and finished, and notes for the colleague who takes over from you."
        actions={<ActionButton icon={<Plus className="w-4 h-4" />} onClick={() => navigate('/daily-work?add=1')}>Record finished work</ActionButton>}
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Tasks" subtitle="A finished task is also written in your daily work, with its details.">
          <div className="mb-3"><TabsBar value={tab} onChange={setTab} tabs={[{ id: 'open', label: 'Open', count: openTasks.length }, { id: 'done', label: 'Finished', count: doneTasks.length }]} /></div>
          <div className="space-y-2 text-xs" data-testid="my-tasks">
            {tasks.length === 0 && <div className={EMPTY}>{tab === 'open' ? 'No open tasks.' : 'No finished tasks yet.'}</div>}
            {tasksPage.rows.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-start gap-3">
                <TaskText t={t} me={Number(user?.id)} today={today} toName={team.find((m) => m.id === t.assignee_id)?.name} />
                {tab === 'open' ? (
                  <ActionButton variant="secondary" size="sm" icon={<Check className="w-3.5 h-3.5" />} onClick={() => run(() => apiPatch(`/api/home/tasks/${t.id}`, { status: 'Done' }), 'Task done')}>Done</ActionButton>
                ) : (
                  <ActionButton variant="ghost" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={() => run(() => apiPatch(`/api/home/tasks/${t.id}`, { status: 'Todo' }), 'Task is open again')}>Open again</ActionButton>
                )}
              </div>
            ))}
          </div>
          {tasksPage.pager}
        </SectionCard>

        <SectionCard title="Handovers">
          <form onSubmit={send} className="grid gap-2 mb-3">
            <select required aria-label="Colleague" value={toUserId} onChange={(e) => setToUserId(e.target.value)} className={`h-9 ${FIELD}`}>
              <option value="">Who takes over?</option>
              {team.filter((m) => m.id !== Number(user?.id)).map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <textarea required aria-label="Handover note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is open, and what needs doing next?" className={`py-2 ${FIELD}`} />
            <ActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>Send handover</ActionButton>
          </form>
          <div className="space-y-2 text-xs">
            {handovers.length === 0 && <div className={EMPTY}>No handovers yet.</div>}
            {handoversPage.rows.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{h.from_name} to {h.to_name}</span>
                  <StatusBadge status={h.status || ''} label={h.status === 'Acknowledged' ? 'Read' : 'Not read yet'} />
                </div>
                <div className="mt-1 whitespace-pre-wrap">{h.note}</div>
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                  <span className="text-[11px] opacity-70">{fmtDateTime(h.sent_at)}</span>
                  {h.to_user_id === Number(user?.id) && h.status !== 'Acknowledged' && (
                    <ActionButton variant="secondary" size="sm" onClick={() => run(() => apiPost(`/api/work/shift-handovers/${h.id}/acknowledge`, {}), 'Marked as read')}>
                      I have read this
                    </ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
          {handoversPage.pager}
        </SectionCard>
      </div>
    </div>
  );
}

/** A task with everything known about it: what to do, for which client, from whom, and when it was finished. */
function TaskText({ t, me, today, toName }: { t: Task; me: number; today: string; toName?: string }) {
  const d = t.details;
  const done = t.status === 'Done';
  const late = !done && !!t.due_date && t.due_date.slice(0, 10) < today;
  const facts = [
    d?.givenBy && t.created_by !== me ? `From ${d.givenBy}` : '',
    t.assignee_id && t.assignee_id !== me ? `For ${toName ?? 'a colleague'}` : '',
    t.due_date ? `Due ${fmtDate(t.due_date)}` : '',
  ].filter(Boolean);
  return (
    <div className="min-w-0 flex-1 break-words space-y-0.5">
      <div className="font-semibold">{t.title}{t.priority && t.priority !== 'Normal' ? <span className="ml-2"><Pill tone={t.priority === 'Low' ? 'slate' : 'amber'}>{t.priority}</Pill></span> : null}</div>
      {t.description ? <div className="whitespace-pre-wrap">{t.description}</div> : null}
      {d && (d.client || d.ref) ? <div>{[d.client, d.ref, d.phone].filter(Boolean).join(' · ')}</div> : null}
      {d?.lastNote ? <div>Last note: {d.lastNote}</div> : null}
      <div className={`text-[11px] ${late ? 'text-rose-600 font-semibold' : 'opacity-70'}`}>{[...facts, late ? 'late' : '', done && t.updated_at ? `Finished ${fmtDateTime(t.updated_at)}` : ''].filter(Boolean).join(' · ')}</div>
    </div>
  );
}
