'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CheckCircle2, Clock, X } from '@/components/ui/icons';
import { NOTE_BG, alarmIsDue, dubaiNowLocal, type OfficeNote } from '@/lib/office/types';

const SNOOZE_KEY = 'bw_alarm_snooze';

function snoozed(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(SNOOZE_KEY) || '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

/** Repeating two-tone beep via Web Audio; returns a stop function. */
function ring(): () => void {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => undefined;
  const ctx = new Ctx();
  let stopped = false;
  const beep = (at: number, f: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    o.type = 'sine';
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    o.connect(g).connect(ctx.destination);
    o.start(at);
    o.stop(at + 0.3);
  };
  const burst = () => {
    if (stopped) return;
    const t = ctx.currentTime;
    beep(t, 880);
    beep(t + 0.35, 660);
    beep(t + 0.7, 880);
  };
  burst();
  const iv = setInterval(burst, 2000);
  const cap = setTimeout(() => stop(), 60_000);
  function stop() {
    stopped = true;
    clearInterval(iv);
    clearTimeout(cap);
    void ctx.close().catch(() => undefined);
  }
  return stop;
}

/** Rings due alarms and pops up unseen alerts anywhere in the OS. */
export function AlarmWatcher({ userId }: { userId: string }) {
  const [notes, setNotes] = useState<OfficeNote[]>([]);
  const [active, setActive] = useState<OfficeNote | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const notified = useRef(new Set<string>());

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/office/notes', { cache: 'no-store' });
      if (r.ok) setNotes(((await r.json()) as { rows: OfficeNote[] }).rows ?? []);
    } catch {
      /* offline: keep last list */
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const check = () => {
      if (active) return;
      const now = dubaiNowLocal();
      const sn = snoozed();
      const due = notes.find(
        (n) =>
          (sn[n.id] ?? 0) < Date.now() &&
          (alarmIsDue(n, userId, now) || (n.kind === 'alert' && !n.done && n.createdBy !== userId && !n.dismissedBy.includes(userId))),
      );
      if (!due) return;
      setActive(due);
      if (due.kind === 'alarm') stopRef.current = ring();
      if (!notified.current.has(due.id) && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        notified.current.add(due.id);
        try {
          new Notification(due.kind === 'alarm' ? `⏰ ${due.title}` : `Alert: ${due.title}`, { body: due.body || `From ${due.createdByName}`, tag: due.id });
        } catch {
          /* some browsers block constructor notifications */
        }
      }
    };
    check();
    const t = setInterval(check, 15_000);
    return () => clearInterval(t);
  }, [notes, active, userId]);

  useEffect(() => () => stopRef.current?.(), []);

  const close = async (mode: 'dismiss' | 'snooze' | 'done') => {
    const n = active;
    stopRef.current?.();
    stopRef.current = null;
    setActive(null);
    if (!n) return;
    if (mode === 'snooze') {
      const sn = snoozed();
      sn[n.id] = Date.now() + 10 * 60_000;
      try {
        sessionStorage.setItem(SNOOZE_KEY, JSON.stringify(sn));
      } catch {
        /* private mode */
      }
      return;
    }
    const body = mode === 'done' ? { id: n.id, action: 'done' } : { id: n.id, action: 'dismiss', day: n.kind === 'alarm' && n.repeatDaily ? dubaiNowLocal().slice(0, 10) : undefined };
    await fetch('/api/v1/office/notes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
    void load();
  };

  if (!active) return null;
  const canDone = active.createdBy === userId || active.audience === userId;
  return (
    <div className="fixed inset-0 z-[200] grid place-items-center p-4 no-print" role="alertdialog" aria-modal="true" aria-label={active.title}>
      <div className="absolute inset-0 bg-[rgb(13_24_17/0.5)] backdrop-blur-[3px]" />
      <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[24px] p-5 text-[#2b2414] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.55)]" style={{ background: NOTE_BG[active.color] ?? NOTE_BG.orange }}>
        <div className="flex items-center gap-3">
          <span className={`grid size-12 place-items-center rounded-full bg-white/70 ${active.kind === 'alarm' ? 'bw-alarm-ring' : ''}`}>
            <BellRing size={24} />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-[0.08em] opacity-70">{active.kind === 'alarm' ? `Alarm · ${active.alarmAt.replace('T', ' ')}` : 'Alert'}</div>
            <h2 className="m-0 text-[19px] font-bold leading-tight">{active.title}</h2>
          </div>
          <button type="button" onClick={() => void close('dismiss')} aria-label="Dismiss" className="ms-auto grid size-8 place-items-center rounded-full border-0 bg-white/60">
            <X size={16} />
          </button>
        </div>
        {active.body && <p className="m-0 mt-3 whitespace-pre-wrap text-[14px] leading-relaxed">{active.body}</p>}
        <p className="m-0 mt-3 text-[12px] opacity-70">From {active.createdByName}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void close('dismiss')} className="h-10 rounded-full border-0 bg-[#2b2414] px-4 text-[13px] font-semibold text-white">
            Dismiss
          </button>
          {active.kind === 'alarm' && (
            <button type="button" onClick={() => void close('snooze')} className="inline-flex h-10 items-center gap-1.5 rounded-full border-0 bg-white/70 px-4 text-[13px] font-semibold">
              <Clock size={14} /> Snooze 10 min
            </button>
          )}
          {canDone && (
            <button type="button" onClick={() => void close('done')} className="inline-flex h-10 items-center gap-1.5 rounded-full border-0 bg-white/70 px-4 text-[13px] font-semibold">
              <CheckCircle2 size={14} /> Mark done
            </button>
          )}
          {typeof Notification !== 'undefined' && Notification.permission === 'default' && (
            <button type="button" onClick={() => void Notification.requestPermission()} className="h-10 rounded-full border-0 bg-white/40 px-3 text-[12px] font-semibold">
              Enable desktop alerts
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
