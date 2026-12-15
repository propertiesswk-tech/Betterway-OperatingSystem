import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtRelativeTime } from '../lib/format';

interface NotifRow {
  id: string;
  title?: string;
  message?: string;
  body?: string;
  read_at?: string | null;
  created_at?: string;
}

export function LiveNotifications() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NotifRow[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ ok?: boolean; notifications?: NotifRow[] }>('/api/notifications');
      setRows(Array.isArray(res?.notifications) ? res.notifications : []);
    } catch {
      // ignore if offline
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 45000);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const unread = rows.filter((n) => !n.read_at).length;

  async function markAllRead() {
    await apiPost('/api/notifications/read-all', {}).catch(() => undefined);
    setRows((prev) => prev.map((r) => ({ ...r, read_at: r.read_at || new Date().toISOString() })));
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] text-[var(--bwos-ink,#070E1A)] cursor-pointer transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#0E6954] text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--bwos-ink,#070E1A)]">Notifications ({unread} unread)</span>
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
          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
            {rows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--bwos-muted,#5E6B7B)]">No alerts yet</div>
            ) : (
              rows.slice(0, 12).map((n) => (
                <div key={n.id} className={`p-3 text-xs ${!n.read_at ? 'bg-[#0E6954]/5' : ''}`}>
                  <div className="font-semibold text-[var(--bwos-ink,#070E1A)]">{n.title || 'Update'}</div>
                  <div className="text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{n.message || n.body}</div>
                  {n.created_at && (
                    <div className="text-[10px] opacity-65 mt-1">{fmtRelativeTime(n.created_at)}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
