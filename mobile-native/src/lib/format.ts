const aedCompact = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
};

export const aed = (n: number | null | undefined, compact = true) =>
  `AED ${compact ? aedCompact(Number(n || 0)) : Math.round(Number(n || 0)).toLocaleString('en-US')}`;

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diff = (Date.now() - ts) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(ts).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' });
}

const dubaiDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(d);
export const todayDubai = () => dubaiDay(new Date());

/** "Today" / "Tomorrow" / "Overdue · 3 Mar" for a YYYY-MM-DD due date. */
export function dueLabel(date: string | null | undefined): { text: string; overdue: boolean; today: boolean } {
  const clean = String(date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(clean)) return { text: 'No due date', overdue: false, today: false };
  const isoDay = clean.slice(0, 10);
  const today = todayDubai();
  const tomorrow = dubaiDay(new Date(Date.now() + 86400000));
  const parsed = new Date(`${isoDay}T00:00:00+04:00`);
  const pretty = Number.isNaN(parsed.getTime())
    ? isoDay
    : parsed.toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' });
  if (isoDay === today) return { text: 'Today', overdue: false, today: true };
  if (isoDay === tomorrow) return { text: 'Tomorrow', overdue: false, today: false };
  if (isoDay < today) return { text: `Overdue · ${pretty}`, overdue: true, today: false };
  return { text: pretty, overdue: false, today: false };
}

export const eventTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function greeting(): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: 'numeric', hourCycle: 'h23' }).format(new Date())) % 24;
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export const firstName = (name: string | undefined) => (name || '').split(' ')[0];

export const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** A YYYY-MM-DD date moved by n calendar days. */
export function shiftDate(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Mon 21 Dec" for a YYYY-MM-DD date. */
export function dayLabel(date: string | null | undefined): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return '';
  return new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** "14:05" in Dubai time for an ISO timestamp. */
export function clockDubai(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime())) return '';
  return ts.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
}
