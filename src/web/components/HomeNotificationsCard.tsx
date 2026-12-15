import React, { useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtRelativeTime } from '../lib/format';
import { ActionButton, EmptyState, SectionCard } from '../ui/kit';

interface NotificationRow {
  id: string;
  title?: string;
  message?: string;
  body?: string;
  read_at?: string | null;
  created_at?: string;
}

export function HomeNotificationsCard() {
  const [rows, setRows] = useState<NotificationRow[]>([]);

  async function load() {
    try {
      const res = await apiGet<{ ok?: boolean; notifications?: NotificationRow[] }>('/api/notifications');
      setRows(Array.isArray(res?.notifications) ? res.notifications : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function markAllRead() {
    await apiPost('/api/notifications/read-all', {}).catch(() => undefined);
    load();
  }

  const unread = rows.filter((n) => !n.read_at).length;

  return (
    <SectionCard
      title="Recent Alerts & Notifications"
      subtitle={`${unread} unread across bank logins & desk workflows`}
      actions={
        unread > 0 && (
          <ActionButton variant="ghost" size="sm" icon={<Check className="w-3.5 h-3.5" />} onClick={markAllRead}>
            Mark all read
          </ActionButton>
        )
      }
    >
      {rows.length === 0 ? (
        <EmptyState icon={<Bell className="w-4 h-4" />} title="No new system alerts" />
      ) : (
        <ul className="space-y-2 max-h-56 overflow-y-auto">
          {rows.slice(0, 6).map((n) => (
            <li
              key={n.id}
              className={`p-2.5 rounded-xl border text-xs ${
                !n.read_at
                  ? 'bg-[#0E6954]/8 border-[#0E6954]/25 font-medium'
                  : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.06))]'
              }`}
            >
              <div className="font-semibold text-[var(--bwos-ink,#070E1A)]">{n.title || 'Workspace Update'}</div>
              <div className="text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{n.message || n.body}</div>
              {n.created_at && <div className="text-[10px] opacity-70 mt-1">{fmtRelativeTime(n.created_at)}</div>}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
