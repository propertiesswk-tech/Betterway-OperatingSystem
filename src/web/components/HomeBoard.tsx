import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Plus, StickyNote, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, EmptyState, SectionCard } from '../ui/kit';
import { fmtRelativeTime } from '../lib/format';

interface BoardTask {
  id: string;
  title: string;
  status: string;
  due_date?: string;
  priority?: string;
}

interface BoardNote {
  id: string;
  title?: string;
  body: string;
  created_at?: string;
}

export function HomeBoard() {
  const toast = useToast();
  const [tasks, setTasks] = useState<BoardTask[]>([]);
  const [notes, setNotes] = useState<BoardNote[]>([]);
  const [newTask, setNewTask] = useState('');
  const [newNote, setNewNote] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ ok?: boolean; tasks?: BoardTask[]; notes?: BoardNote[] }>('/api/home/board');
      setTasks(Array.isArray(res?.tasks) ? res.tasks : []);
      setNotes(Array.isArray(res?.notes) ? res.notes : []);
    } catch {
      // silent graceful fallback
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    try {
      await apiPost('/api/home/tasks', { title: newTask.trim() });
      setNewTask('');
      toast.success('Desk task added');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleTask(task: BoardTask) {
    const nextStatus = task.status === 'DONE' ? 'OPEN' : 'DONE';
    try {
      await apiPatch(`/api/home/tasks/${encodeURIComponent(task.id)}`, { status: nextStatus });
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!newNote.trim()) return;
    try {
      await apiPost('/api/home/notes', { body: newNote.trim() });
      setNewNote('');
      toast.success('Desk note saved');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function removeNote(id: string) {
    try {
      await apiDelete(`/api/home/notes/${encodeURIComponent(id)}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <SectionCard title="My Desk Follow-Ups" subtitle="Live mortgage case reminders & callback checklist">
        <form onSubmit={addTask} className="flex gap-2 mb-3">
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="Add follow-up (e.g. Call ADCB RM on Valuation #204)…"
            className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          />
          <ActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
            Add
          </ActionButton>
        </form>
        {loading ? (
          <div className="text-xs text-[var(--bwos-muted,#5E6B7B)]">Loading tasks…</div>
        ) : tasks.length === 0 ? (
          <EmptyState icon={<CheckSquare className="w-4 h-4" />} title="No open desk follow-ups" />
        ) : (
          <ul className="space-y-2 max-h-60 overflow-y-auto">
            {tasks.slice(0, 8).map((t) => {
              const done = t.status === 'DONE' || t.status === 'COMPLETED';
              return (
                <li
                  key={t.id}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F7F5F0)] border border-[var(--bwos-border,rgba(7,14,26,0.06))]"
                >
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() => toggleTask(t)}
                    className="w-4 h-4 accent-[#0E6954] cursor-pointer"
                  />
                  <span className={`text-xs flex-1 ${done ? 'line-through opacity-55' : 'font-medium'}`}>
                    {t.title}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Quick Sovereign Scratchpad" subtitle="Private advisor notes synced to your workspace">
        <form onSubmit={addNote} className="flex gap-2 mb-3">
          <input
            type="text"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Pin quick borrower rate note or DLD date…"
            className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
          />
          <ActionButton type="submit" variant="secondary" size="sm" icon={<StickyNote className="w-3.5 h-3.5" />}>
            Save
          </ActionButton>
        </form>
        {notes.length === 0 ? (
          <EmptyState icon={<StickyNote className="w-4 h-4" />} title="No pinned scratchpad notes" />
        ) : (
          <ul className="space-y-2 max-h-60 overflow-y-auto">
            {notes.slice(0, 8).map((n) => (
              <li
                key={n.id}
                className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F7F5F0)] border border-[var(--bwos-border,rgba(7,14,26,0.06))]"
              >
                <div className="min-w-0">
                  <div className="text-xs text-[var(--bwos-ink,#070E1A)] break-words">{n.body}</div>
                  {n.created_at && (
                    <div className="text-[10px] text-[var(--bwos-muted,#5E6B7B)] mt-0.5">
                      {fmtRelativeTime(n.created_at)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => removeNote(n.id)}
                  className="text-[var(--bwos-muted,#5E6B7B)] hover:text-rose-600 p-1"
                  aria-label="Delete note"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
