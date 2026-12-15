/** Dubai-time display helpers (UTC+4, no daylight saving). */
const DUBAI_OFFSET_MS = 4 * 3600_000;

const toDubai = (iso: string) => new Date(new Date(iso).getTime() + DUBAI_OFFSET_MS);

export function timeShort(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const dd = toDubai(iso);
  const today = toDubai(now.toISOString());
  const sameDay = dd.toISOString().slice(0, 10) === today.toISOString().slice(0, 10);
  if (sameDay) return dd.toISOString().slice(11, 16);
  const diffDays = Math.floor((today.getTime() - dd.getTime()) / 86_400_000);
  if (diffDays < 1) return 'Yesterday';
  if (diffDays < 7) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dd.getUTCDay()]!;
  return `${dd.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getUTCMonth()]}`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = toDubai(iso);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getUTCMonth()];
  return `${dd.getUTCDate()} ${mon}, ${dd.toISOString().slice(11, 16)}`;
}

export function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return toDubai(iso).toISOString().slice(11, 16);
}

export function duration(sec: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function aed(n: number | null | undefined): string {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `AED ${(v / 1_000_000).toFixed(v >= 10_000_000 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  if (v >= 1000) return `AED ${Math.round(v / 1000)}K`;
  return `AED ${v}`;
}

export function initials(name: string): string {
  const parts = String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0]![0]! + (parts.length > 1 ? parts[parts.length - 1]![0]! : '')).toUpperCase();
}

/** ISO for a Dubai local date + time chosen in the app (e.g. "2026-12-14", "11:00"). */
export function dubaiIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time)) return null;
  const [h, m] = time.split(':');
  const d = new Date(`${date}T${h!.padStart(2, '0')}:${m}:00+04:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Today's date in Dubai plus `days`, as YYYY-MM-DD. */
export function dubaiDate(days = 0): string {
  return new Date(Date.now() + DUBAI_OFFSET_MS + days * 86_400_000).toISOString().slice(0, 10);
}

export function telHref(raw: string): string | null {
  const clean = String(raw || '').replace(/[^\d+]/g, '');
  return clean.length >= 6 ? `tel:${clean}` : null;
}
