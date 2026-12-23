import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AlarmClock, AlertTriangle, Bell, BellRing, CheckCheck, ClipboardList, Crown, Info, MessagesSquare, Siren, X } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtRelativeTime } from '../lib/format';
import { announceLiveData } from '../lib/live';
import { leaveIdFromLink } from '@shared/hr-documents';
import { LeaveDecision } from './hr/LeaveDecision';

interface NotifRow {
  id: number | string;
  kind?: string;
  title?: string;
  message?: string;
  body?: string;
  link?: string;
  read_at?: string | null;
  created_at?: string;
}

const POPUP_PREF_KEY = 'bwos_notify_popups';
const POLL_MS = 20_000;

type KindStyle = { label: string; icon: typeof Bell; band: string; accent: string; button: string };

const KIND_STYLE: Record<string, KindStyle> = {
  owner: {
    label: 'From the owner',
    icon: Crown,
    band: 'bg-gradient-to-r from-[#8A6A1F] to-[#C9A24A]',
    accent: 'text-[#8A6A1F] dark:text-[#E3C77A]',
    button: 'bg-[#8A6A1F] hover:bg-[#755913]',
  },
  task: {
    label: 'New task',
    icon: ClipboardList,
    band: 'bg-gradient-to-r from-[#0A4A3E] to-[#0E6954]',
    accent: 'text-[#0E6954] dark:text-[#8ADBC4]',
    button: 'bg-[#0E6954] hover:bg-[#0A4A3E]',
  },
  approval: {
    label: 'Approval needed',
    icon: AlertTriangle,
    band: 'bg-gradient-to-r from-amber-600 to-amber-500',
    accent: 'text-amber-700 dark:text-amber-300',
    button: 'bg-amber-600 hover:bg-amber-700',
  },
  sos: {
    label: 'Urgent',
    icon: Siren,
    band: 'bg-gradient-to-r from-red-700 to-red-500',
    accent: 'text-red-700 dark:text-red-300',
    button: 'bg-red-600 hover:bg-red-700',
  },
  enquiry: {
    label: 'New enquiry',
    icon: MessagesSquare,
    band: 'bg-gradient-to-r from-[#0A4A3E] to-[#0E6954]',
    accent: 'text-[#0E6954] dark:text-[#8ADBC4]',
    button: 'bg-[#0E6954] hover:bg-[#0A4A3E]',
  },
  enquiry_late: {
    label: 'Still waiting for an answer',
    icon: AlarmClock,
    band: 'bg-gradient-to-r from-red-700 to-red-500',
    accent: 'text-red-700 dark:text-red-300',
    button: 'bg-red-600 hover:bg-red-700',
  },
  info: {
    label: 'Notification',
    icon: Info,
    band: 'bg-gradient-to-r from-[#0B1B33] to-[#24406B]',
    accent: 'text-[#24406B] dark:text-[#9DB8E4]',
    button: 'bg-[#24406B] hover:bg-[#0B1B33]',
  },
};

function styleFor(kind?: string): KindStyle {
  const k = String(kind || '').toLowerCase();
  if (k === 'call') return KIND_STYLE.sos;
  return KIND_STYLE[k] ?? KIND_STYLE.info;
}

function readPopupPref(): boolean {
  try {
    return localStorage.getItem(POPUP_PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Short two-tone chime. Browsers block sound until the user has clicked the page once; then it plays. */
function playChime(urgent: boolean): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tones = urgent ? [880, 660, 880] : [660, 990];
    tones.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.16);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 1_000);
  } catch {
    /* sound is optional */
  }
}

function showSystemNotification(n: NotifRow): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible') return;
    const sys = new Notification(n.title || 'Betterway OS', { body: n.body || n.message || '', tag: `bw-${n.id}` });
    sys.onclick = () => {
      window.focus();
      sys.close();
    };
  } catch {
    /* not available on this device */
  }
}

export function LiveNotifications() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NotifRow[]>([]);
  const [queue, setQueue] = useState<NotifRow[]>([]);
  const [popups, setPopups] = useState<boolean>(readPopupPref);
  const [live, setLive] = useState(false);
  const [desktopPermission, setDesktopPermission] = useState<string>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const ref = useRef<HTMLDivElement>(null);
  const lastSeenId = useRef<number | null>(null);
  const popupsRef = useRef(popups);
  popupsRef.current = popups;

  const announce = useCallback((fresh: NotifRow[]) => {
    if (!fresh.length) return;
    setRows((prev) => {
      const known = new Set(prev.map((r) => String(r.id)));
      return [...fresh.filter((r) => !known.has(String(r.id))), ...prev].slice(0, 120);
    });
    fresh.forEach(showSystemNotification);
    if (!popupsRef.current) return;
    // Someone already looking at the very page a list notice opens is not interrupted; it stays under the bell.
    const here = `${window.location.pathname}${window.location.search}`;
    const loud = fresh.filter((r) => !(r.link?.startsWith('/calling-lists?') && r.link === here));
    if (!loud.length) return;
    setQueue((prev) => {
      const known = new Set(prev.map((r) => String(r.id)));
      return [...prev, ...loud.filter((r) => !known.has(String(r.id)))];
    });
    playChime(loud.some((n) => ['sos', 'call', 'enquiry_late'].includes(String(n.kind || '').toLowerCase())));
  }, []);

  const noteSeen = useCallback((items: NotifRow[]) => {
    const max = Math.max(0, ...items.map((r) => Number(r.id) || 0));
    if (lastSeenId.current == null || max > lastSeenId.current) lastSeenId.current = max;
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ ok?: boolean; notifications?: NotifRow[] }>('/api/notifications');
      const list = Array.isArray(res?.notifications) ? res.notifications : [];
      // Anything newer than what we have already shown, and still unread, pops up (covers missed stream events).
      if (lastSeenId.current != null) {
        const since = lastSeenId.current;
        const fresh = list.filter((r) => Number(r.id) > since && !r.read_at).reverse();
        if (fresh.length) announce(fresh);
      } else {
        // First load: leave requests still waiting for this approver pop up again, so none is forgotten overnight.
        const waiting = list.filter((r) => r.kind === 'approval' && !r.read_at && leaveIdFromLink(r.link) != null).reverse();
        if (waiting.length && popupsRef.current) setQueue((prev) => [...prev, ...waiting.filter((r) => !prev.some((p) => String(p.id) === String(r.id)))]);
      }
      noteSeen(list);
      setRows(list);
    } catch {
      // offline: keep what we have
    }
  }, [announce, noteSeen]);

  // Initial load + safety poll.
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  // Live stream: a one-time ticket authorises the EventSource; a new ticket is fetched on every reconnect.
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    let stopped = false;
    let retry = 0;
    let dropped = false;
    let timer: number | undefined;

    const connect = async () => {
      if (stopped) return;
      try {
        const t = await apiPost<{ ticket?: string }>('/api/auth/stream-ticket', {});
        if (stopped || !t?.ticket) throw new Error('no ticket');
        es = new EventSource(`/api/notifications/stream?ticket=${encodeURIComponent(t.ticket)}`, { withCredentials: true });
        es.addEventListener('ready', () => {
          retry = 0;
          setLive(true);
          // Back online: catch up on whatever changed while the stream was down.
          if (dropped) announceLiveData('*');
          dropped = false;
        });
        es.addEventListener('data', (ev: MessageEvent) => {
          try {
            const { areas } = JSON.parse(String(ev.data || '{}')) as { areas?: string };
            if (areas) announceLiveData(areas);
          } catch {
            /* ignore a broken ping */
          }
        });
        es.addEventListener('notification', (ev: MessageEvent) => {
          try {
            const row = JSON.parse(String(ev.data || '{}')) as NotifRow;
            if (row && row.id != null) {
              noteSeen([row]);
              announce([row]);
            }
          } catch {
            void load();
          }
        });
        es.onerror = () => {
          setLive(false);
          dropped = true;
          es?.close();
          es = null;
          schedule();
        };
      } catch {
        setLive(false);
        schedule();
      }
    };
    const schedule = () => {
      if (stopped) return;
      retry = Math.min(retry + 1, 6);
      timer = window.setTimeout(() => void connect(), Math.min(60_000, 1_500 * 2 ** retry));
    };
    void connect();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      es?.close();
    };
  }, [announce, load, noteSeen]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const unread = rows.filter((n) => !n.read_at).length;
  const current = queue[0] ?? null;

  const markRead = useCallback(async (id: NotifRow['id']) => {
    setRows((prev) => prev.map((r) => (String(r.id) === String(id) ? { ...r, read_at: r.read_at || new Date().toISOString() } : r)));
    await apiPost(`/api/notifications/${id}/read`, {}).catch(() => undefined);
  }, []);

  const nextPopup = useCallback(() => setQueue((prev) => prev.slice(1)), []);

  const openNotification = useCallback(
    (n: NotifRow) => {
      void markRead(n.id);
      if (n.link) navigate(n.link);
    },
    [markRead, navigate],
  );

  // Esc = later (keeps it unread in the bell).
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') nextPopup();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, nextPopup]);

  async function markAllRead() {
    await apiPost('/api/notifications/read-all', {}).catch(() => undefined);
    setRows((prev) => prev.map((r) => ({ ...r, read_at: r.read_at || new Date().toISOString() })));
    setQueue([]);
  }

  function togglePopups() {
    const next = !popups;
    setPopups(next);
    try {
      localStorage.setItem(POPUP_PREF_KEY, next ? 'on' : 'off');
    } catch {
      /* ignore */
    }
    if (!next) setQueue([]);
  }

  async function enableDesktopAlerts() {
    if (typeof Notification === 'undefined') return;
    const res = await Notification.requestPermission().catch(() => 'denied');
    setDesktopPermission(res);
  }

  const style = current ? styleFor(current.kind) : null;
  const Icon = style?.icon ?? Bell;
  const leaveId = current?.kind === 'approval' ? leaveIdFromLink(current.link) : null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
        data-testid="notifications-bell"
        className="relative p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] text-[var(--bwos-ink,#070E1A)] cursor-pointer transition-colors"
      >
        {unread > 0 ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#0E6954] text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
        <span
          className={`absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full ${live ? 'bg-emerald-500' : 'bg-slate-400'}`}
          title={live ? 'Live' : 'Reconnecting — checking every 20 seconds'}
        />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--bwos-ink,#070E1A)]">
              Notifications ({unread} unread)
              <span className={`ml-1.5 text-[10px] font-semibold ${live ? 'text-emerald-600' : 'text-slate-500'}`}>
                {live ? '● Live' : '○ Reconnecting'}
              </span>
            </span>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E6954] dark:text-[#D7B158] cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
          </div>
          <div className="px-4 py-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--bwos-ink,#070E1A)]">
              <input type="checkbox" checked={popups} onChange={togglePopups} data-testid="notifications-popup-toggle" />
              Pop-up alerts
            </label>
            {desktopPermission === 'default' && (
              <button type="button" onClick={enableDesktopAlerts} className="font-semibold text-[#0E6954] dark:text-[#D7B158] cursor-pointer">
                Enable desktop alerts
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
            {rows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--bwos-muted,#5E6B7B)]">No alerts yet</div>
            ) : (
              rows.slice(0, 20).map((n) => {
                const s = styleFor(n.kind);
                return (
                  <button
                    type="button"
                    key={n.id}
                    onClick={() => {
                      setOpen(false);
                      openNotification(n);
                    }}
                    className={`block w-full text-left p-3 text-xs cursor-pointer hover:bg-black/[0.03] ${!n.read_at ? 'bg-[#0E6954]/5' : ''}`}
                  >
                    <div className={`text-[9.5px] font-bold uppercase tracking-wider ${s.accent}`}>{s.label}</div>
                    <div className="font-semibold text-[var(--bwos-ink,#070E1A)]">{n.title || 'Update'}</div>
                    <div className="text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{n.message || n.body}</div>
                    {n.created_at && <div className="text-[10px] opacity-65 mt-1">{fmtRelativeTime(n.created_at)}</div>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {current && style && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-[#070E1A]/45 backdrop-blur-[2px] animate-[fade_160ms_ease-out] motion-reduce:animate-none"
          data-testid="notification-popup"
          data-kind={current.kind || 'info'}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) nextPopup();
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bw-notify-title"
            aria-describedby="bw-notify-body"
            className="w-full max-w-md overflow-hidden rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] shadow-[0_30px_80px_-20px_rgba(7,14,26,0.55)] ring-1 ring-black/10 animate-[rise_220ms_ease-out] motion-reduce:animate-none"
          >
            <div className={`flex items-center justify-between gap-3 px-5 py-3 text-white ${style.band}`}>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] opacity-90">{style.label}</div>
                  <div className="text-[11px] opacity-80">
                    {current.created_at ? fmtRelativeTime(current.created_at) : 'Just now'}
                    {queue.length > 1 ? ` · 1 of ${queue.length}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={nextPopup}
                aria-label="Close"
                className="rounded-full p-1.5 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-5 py-4">
              <h2 id="bw-notify-title" className="text-base font-extrabold leading-snug text-[var(--bwos-ink,#070E1A)]">
                {current.title || 'New notification'}
              </h2>
              {(current.body || current.message) && (
                <p id="bw-notify-body" className="mt-1.5 text-sm leading-relaxed text-[var(--bwos-muted,#516075)] whitespace-pre-line">
                  {current.body || current.message}
                </p>
              )}
            </div>
            {leaveId != null && (
              <div className="px-5 pb-4">
                <LeaveDecision
                  key={leaveId}
                  leaveId={leaveId}
                  onDone={() => {
                    void markRead(current.id);
                    nextPopup();
                  }}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] px-5 py-3">
              <button
                type="button"
                onClick={nextPopup}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--bwos-muted,#516075)] hover:bg-black/[0.04] cursor-pointer"
              >
                Later
              </button>
              <button
                type="button"
                data-testid="notification-popup-read"
                onClick={() => {
                  void markRead(current.id);
                  nextPopup();
                }}
                className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] px-3.5 py-2 text-xs font-semibold text-[var(--bwos-ink,#070E1A)] hover:bg-black/[0.04] cursor-pointer"
              >
                Mark read
              </button>
              {current.link && (
                <button
                  type="button"
                  autoFocus
                  data-testid="notification-popup-open"
                  onClick={() => {
                    openNotification(current);
                    nextPopup();
                  }}
                  className={`rounded-xl px-4 py-2 text-xs font-bold text-white cursor-pointer ${style.button}`}
                >
                  Open
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
