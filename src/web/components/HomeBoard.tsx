import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckSquare,
  Clock,
  Plus,
  StickyNote,
  Trash2,
  UserPlus,
  Volume2,
  X,
} from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';
import { fmtRelativeTime } from '../lib/format';
import { CorporateActionButton } from './motion/CorporatePrimitives21';
import { StatusPill } from './os/UiKit';
import { ActionButton, EmptyState, SectionCard } from '../ui/kit';
import { useLiveReload } from '../lib/live';

interface BoardTask {
  id: string | number;
  title: string;
  status: string;
  due_date?: string;
  priority?: string;
  assignee_id?: number;
  created_by?: number;
}

interface BoardNote {
  id: string | number;
  title?: string;
  body: string;
  color?: string;
  kind?: string;
  remind_at?: string | null;
  owner_name?: string;
  owner_id?: number;
  created_at?: string;
}

/** Colours chosen in the phone app, shown with the nearest one here. */
const APP_NOTE_COLORS: Record<string, NoteColor> = { yellow: 'gold', orange: 'gold', green: 'emerald', blue: 'navy', pink: 'rose', violet: 'alabaster' };

interface TeamOption {
  id: number;
  name: string;
  designation?: string;
}

type TaskFilter = 'open' | 'ongoing' | 'overdue' | 'to-me' | 'by-me' | 'done';
type NoteColor = 'emerald' | 'gold' | 'navy' | 'rose' | 'alabaster';

const NOTE_PALETTE: Record<NoteColor, { label: string; swatch: string; card: string }> = {
  emerald: {
    label: 'Emerald',
    swatch: 'bg-[#0E6954]',
    card: 'bg-[#EDF7F4] border-[#B6DFD1] text-[#073429] dark:bg-[#0E6954]/20 dark:border-[#0E6954]/45 dark:text-[#D9F4EC]',
  },
  gold: {
    label: 'Gold',
    swatch: 'bg-[#D7B158]',
    card: 'bg-[#FAF5E8] border-[#E4D19E] text-[#4E3909] dark:bg-[#D7B158]/20 dark:border-[#D7B158]/40 dark:text-[#F6E8BE]',
  },
  navy: {
    label: 'Navy',
    swatch: 'bg-[#070E1A]',
    card: 'bg-[#0C182D] border-[#263C63] text-[#F1F5F9]',
  },
  rose: {
    label: 'Rose',
    swatch: 'bg-rose-500',
    card: 'bg-rose-50 border-rose-200 text-rose-950 dark:bg-rose-500/18 dark:border-rose-400/35 dark:text-rose-100',
  },
  alabaster: {
    label: 'Alabaster',
    swatch: 'bg-[#F6F4EF] border border-slate-300',
    card: 'bg-[#F7F5F0] border-[rgba(7,14,26,0.1)] text-[#070E1A] dark:bg-white/[0.06] dark:border-white/10 dark:text-slate-100',
  },
};

function playTwoToneChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [
      { freq: 659.25, start: now, dur: 0.16 }, // E5
      { freq: 880.0, start: now + 0.19, dur: 0.24 }, // A5
    ];
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, t.start);
      gain.gain.setValueAtTime(0.001, t.start);
      gain.gain.exponentialRampToValueAtTime(0.14, t.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t.start + t.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t.start);
      osc.stop(t.start + t.dur + 0.02);
    }
    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 600);
  } catch {
    // gracefully ignore autoplay / headless audio errors
  }
}

export function HomeBoard() {
  const { user } = useMeta();
  const toast = useToast();

  const [tasks, setTasks] = useState<BoardTask[]>([]);
  const [notes, setNotes] = useState<BoardNote[]>([]);
  const [team, setTeam] = useState<TeamOption[]>([]);
  const [newTask, setNewTask] = useState('');
  const [newNote, setNewNote] = useState('');
  const [noteColor, setNoteColor] = useState<NoteColor>('gold');
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('open');
  const [loading, setLoading] = useState(true);

  // WebAudio 2-Tone Due-Task Alarm
  const [alarmEnabled, setAlarmEnabled] = useState(false);
  const [snoozeUntilMs, setSnoozeUntilMs] = useState<number>(0);
  const lastChimeRef = useRef<number>(0);

  // Assign-to-Staff Modal
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignTitle, setAssignTitle] = useState('');
  const [assignStaffId, setAssignStaffId] = useState('');
  const [assignPriority, setAssignPriority] = useState('High');
  const [assignDueDate, setAssignDueDate] = useState(() => new Date().toISOString().slice(0, 10));

  const todayStr = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    try {
      const [boardRes, teamRes] = await Promise.all([
        apiGet<{ ok?: boolean; tasks?: BoardTask[]; notes?: BoardNote[] }>('/api/home/board'),
        apiGet<{ members?: TeamOption[] }>('/api/team').catch(() => null),
      ]);
      setTasks(Array.isArray(boardRes?.tasks) ? boardRes.tasks : []);
      setNotes(Array.isArray(boardRes?.notes) ? boardRes.notes : []);
      if (teamRes?.members) {
        setTeam(teamRes.members);
        if (teamRes.members[0] && !assignStaffId) setAssignStaffId(String(teamRes.members[0].id));
      }
    } catch {
      // silent graceful fallback
    } finally {
      setLoading(false);
    }
  }, [assignStaffId]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['tasks', 'office', 'day', 'leads']);

  const isDoneStatus = (status: string) => {
    const s = String(status || '').toUpperCase();
    return s === 'DONE' || s === 'COMPLETED';
  };

  const dueOrOverdueTasks = useMemo(() => {
    return tasks.filter((t) => !isDoneStatus(t.status) && t.due_date && String(t.due_date) <= todayStr);
  }, [tasks, todayStr]);

  useEffect(() => {
    if (!alarmEnabled) return;
    if (dueOrOverdueTasks.length === 0) return;
    const tick = () => {
      const now = Date.now();
      if (now < snoozeUntilMs) return;
      if (now - lastChimeRef.current >= 60_000) {
        lastChimeRef.current = now;
        playTwoToneChime();
      }
    };
    tick();
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [alarmEnabled, snoozeUntilMs, dueOrOverdueTasks.length]);

  function snoozeAlarm(minutes: number) {
    setSnoozeUntilMs(Date.now() + minutes * 60_000);
    toast.info(`Due-task alarm snoozed for ${minutes >= 60 ? '1 hour' : `${minutes} minutes`}`);
  }

  const filteredTasks = useMemo(() => {
    const uid = Number(user?.id || 0);
    return tasks.filter((t) => {
      const done = isDoneStatus(t.status);
      const statusUpper = String(t.status || '').toUpperCase();
      if (taskFilter === 'done') return done;
      if (taskFilter === 'open') return !done;
      if (taskFilter === 'ongoing') return !done && (statusUpper.includes('PROGRESS') || statusUpper.includes('ONGOING') || statusUpper === 'TODO');
      if (taskFilter === 'overdue') return !done && Boolean(t.due_date && String(t.due_date) < todayStr);
      if (taskFilter === 'to-me') return !done && Number(t.assignee_id || 0) === uid;
      if (taskFilter === 'by-me') return Number(t.created_by || 0) === uid;
      return true;
    });
  }, [tasks, taskFilter, todayStr, user?.id]);

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    try {
      await apiPost('/api/home/tasks', { title: newTask.trim(), due_date: todayStr });
      setNewTask('');
      toast.success('Desk task added');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function assignStaffTask(e: React.FormEvent) {
    e.preventDefault();
    if (!assignTitle.trim()) return;
    try {
      await apiPost('/api/home/tasks', {
        title: assignTitle.trim(),
        assignee_id: Number(assignStaffId) || undefined,
        priority: assignPriority,
        due_date: assignDueDate,
      });
      setAssignTitle('');
      setAssignOpen(false);
      toast.success('Task assigned to staff member');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleTask(task: BoardTask) {
    const nextStatus = isDoneStatus(task.status) ? 'Todo' : 'Done';
    try {
      await apiPatch(`/api/home/tasks/${encodeURIComponent(String(task.id))}`, { status: nextStatus });
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!newNote.trim()) return;
    try {
      await apiPost('/api/home/notes', { body: newNote.trim(), color: noteColor });
      setNewNote('');
      toast.success('Color-coded sticky note pinned');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function removeNote(id: string | number) {
    try {
      await apiDelete(`/api/home/notes/${encodeURIComponent(String(id))}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  const snoozedRemainingMin = snoozeUntilMs > Date.now() ? Math.ceil((snoozeUntilMs - Date.now()) / 60_000) : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="My Desk Follow-Ups & Due-Task Alarm"
          subtitle="Live mortgage callbacks, filterable work queues & 2-tone WebAudio alert"
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !alarmEnabled;
                  setAlarmEnabled(next);
                  if (next) {
                    playTwoToneChime();
                    toast.success('WebAudio 2-tone due-task alarm enabled');
                  }
                }}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  alarmEnabled ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)]'
                }`}
              >
                {alarmEnabled ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
                {alarmEnabled ? 'Alarm On' : 'Alarm Off'}
              </button>
              <button
                type="button"
                onClick={() => setAssignOpen(true)}
                className="h-7 px-2.5 rounded-lg text-[11px] font-bold bg-[#D7B158]/25 text-[#6D5211] dark:text-[#ECD9A2] inline-flex items-center gap-1 cursor-pointer"
              >
                <UserPlus className="w-3 h-3" /> Assign Staff
              </button>
            </div>
          }
        >
          {/* Due-Task Alarm Banner & Snooze Controls */}
          {dueOrOverdueTasks.length > 0 && (
            <div className="mb-3 p-2.5 rounded-xl bg-[#D7B158]/15 border border-[#D7B158]/35 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-[#6E510F] dark:text-[#ECD9A2] inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                {dueOrOverdueTasks.length} due/overdue task(s)
                {snoozedRemainingMin > 0 ? ` · Snoozed ${snoozedRemainingMin}m` : ''}
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => playTwoToneChime()}
                  className="px-2 py-0.5 rounded bg-[#0E6954] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" /> Chime
                </button>
                {[
                  { label: '5m', mins: 5 },
                  { label: '15m', mins: 15 },
                  { label: '1h', mins: 60 },
                ].map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => snoozeAlarm(s.mins)}
                    className="px-2 py-0.5 rounded bg-white/80 dark:bg-black/30 font-semibold cursor-pointer"
                  >
                    Snooze {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Task Filter Pills */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {(
              [
                { id: 'open', label: 'Open' },
                { id: 'ongoing', label: 'Ongoing' },
                { id: 'overdue', label: 'Overdue' },
                { id: 'to-me', label: 'To Me' },
                { id: 'by-me', label: 'By Me' },
                { id: 'done', label: 'Done' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setTaskFilter(pill.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                  taskFilter === pill.id
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)]'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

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
          ) : filteredTasks.length === 0 ? (
            <EmptyState icon={<CheckSquare className="w-4 h-4" />} title={`No ${taskFilter} tasks`} />
          ) : (
            <ul className="space-y-2 max-h-60 overflow-y-auto">
              {filteredTasks.slice(0, 12).map((t) => {
                const done = isDoneStatus(t.status);
                const overdue = !done && Boolean(t.due_date && String(t.due_date) < todayStr);
                return (
                  <li
                    key={String(t.id)}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F7F5F0)] border border-[var(--bwos-border,rgba(7,14,26,0.06))]"
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() => toggleTask(t)}
                      className="w-4 h-4 accent-[#0E6954] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs truncate ${done ? 'line-through opacity-55' : 'font-medium'}`}>{t.title}</div>
                      {t.due_date && (
                        <div className={`text-[10px] font-mono ${overdue ? 'text-rose-600 font-bold' : 'opacity-65'}`}>
                          Due: {t.due_date}
                        </div>
                      )}
                    </div>
                    {t.priority && <StatusPill label={t.priority} tone={overdue ? 'red' : t.priority === 'High' ? 'gold' : 'slate'} />}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Color-Coded Sovereign Sticky Notes" subtitle="Pin quick borrower rate notes, DLD dates & executive reminders">
          <div className="flex flex-wrap items-center gap-2 mb-2.5">
            {(Object.keys(NOTE_PALETTE) as NoteColor[]).map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setNoteColor(col)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer border ${
                  noteColor === col ? 'border-[#0E6954] ring-1 ring-[#0E6954]' : 'border-transparent opacity-75'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${NOTE_PALETTE[col].swatch}`} />
                {NOTE_PALETTE[col].label}
              </button>
            ))}
          </div>

          <form onSubmit={addNote} className="flex gap-2 mb-3">
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Pin quick borrower rate note or DLD date…"
              className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
            />
            <ActionButton type="submit" variant="secondary" size="sm" icon={<StickyNote className="w-3.5 h-3.5" />}>
              Pin
            </ActionButton>
          </form>

          {notes.length === 0 ? (
            <EmptyState icon={<StickyNote className="w-4 h-4" />} title="No pinned sticky notes" />
          ) : (
            <ul className="space-y-2 max-h-60 overflow-y-auto">
              {notes.slice(0, 10).map((n) => {
                const rawColor = String(n.color || 'alabaster').toLowerCase() as NoteColor;
                const palette = NOTE_PALETTE[rawColor] || NOTE_PALETTE[APP_NOTE_COLORS[rawColor]!] || NOTE_PALETTE.gold;
                return (
                  <li
                    key={String(n.id)}
                    className={`flex items-start justify-between gap-2 p-3 rounded-xl border ${palette.card}`}
                  >
                    <div className="min-w-0">
                      {n.title && <div className="text-xs font-bold break-words">{n.title}</div>}
                      {n.body && <div className="text-xs font-medium break-words">{n.body}</div>}
                      <div className="text-[10px] opacity-70 mt-0.5">
                        {n.kind === 'alarm' && n.remind_at ? `Alarm ${n.remind_at.replace('T', ' ')} · ` : ''}
                        {n.owner_name && String(n.owner_id) !== String(user?.id) ? `${n.owner_name} · ` : ''}
                        {n.created_at ? fmtRelativeTime(n.created_at) : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeNote(n.id)}
                      className="opacity-70 hover:text-rose-600 p-1 cursor-pointer"
                      aria-label="Delete note"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      {/* Assign-to-Staff Modal */}
      {assignOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Assign Desk Task to Betterway Staff</h3>
              <button type="button" onClick={() => setAssignOpen(false)} className="p-1 cursor-pointer" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={assignStaffTask} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Task Instruction</label>
                <input
                  required
                  value={assignTitle}
                  onChange={(e) => setAssignTitle(e.target.value)}
                  placeholder="e.g. Follow up ENBD Valuation for BW-REF-2026-000104"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Assign To Staff Member</label>
                <select
                  value={assignStaffId}
                  onChange={(e) => setAssignStaffId(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  {team.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.name} {m.designation ? `(${m.designation})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Priority</label>
                  <select
                    value={assignPriority}
                    onChange={(e) => setAssignPriority(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="Normal">Normal</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Due Date</label>
                  <input
                    type="date"
                    value={assignDueDate}
                    onChange={(e) => setAssignDueDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <CorporateActionButton variant="secondary" size="sm" onClick={() => setAssignOpen(false)}>
                  Cancel
                </CorporateActionButton>
                <CorporateActionButton type="submit" variant="primary" size="sm" icon={<UserPlus className="w-3.5 h-3.5" />}>
                  Assign Task
                </CorporateActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
