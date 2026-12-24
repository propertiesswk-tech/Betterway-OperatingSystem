import React, { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { usePaged } from '../../components/paging';

interface Task {
  id: number;
  title: string;
  status?: string;
  due_date?: string;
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
  const { user } = useMeta();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [team, setTeam] = useState<Array<{ id: number; name: string }>>([]);
  const [toUserId, setToUserId] = useState('');
  const [note, setNote] = useState('');

  async function load() {
    const [t, h] = await Promise.all([
      apiGet<{ tasks?: Task[] }>('/api/home/tasks').catch(() => null),
      apiGet<{ handovers?: Handover[] }>('/api/work/shift-handovers').catch(() => null),
    ]);
    if (t?.tasks) setTasks(t.tasks.filter((x) => x.status !== 'Done'));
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

  const tasksPage = usePaged(tasks);
  const handoversPage = usePaged(handovers, { size: 10 });

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="My Day" title="My Work" subtitle="Your open tasks, and notes for the colleague who takes over from you." />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title={`Open tasks (${tasks.length})`}>
          <div className="space-y-2 text-xs">
            {tasks.length === 0 && <div className={EMPTY}>No open tasks.</div>}
            {tasksPage.rows.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap justify-between items-center gap-2">
                <div>
                  <div className="font-semibold">{t.title}</div>
                  {t.due_date && <div className="text-[11px] opacity-70 mt-0.5">Due {fmtDate(t.due_date)}</div>}
                </div>
                <ActionButton variant="secondary" size="sm" icon={<Check className="w-3.5 h-3.5" />} onClick={() => run(() => apiPatch(`/api/home/tasks/${t.id}`, { status: 'Done' }), 'Task done')}>
                  Done
                </ActionButton>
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
