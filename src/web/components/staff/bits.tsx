import React from 'react';

// Small pieces shared by the pages about people and their day: My Team, Daily Work & Plan, Staff Report, Enquiries,
// Team Leads, My Expenses and the Attendance Sheet.

export type PlanState = 'done' | 'missed' | 'due' | 'planned';
export type Tone = 'emerald' | 'amber' | 'crimson' | 'slate' | 'gold' | 'navy';

const TONE: Record<Tone, string> = {
  emerald: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  amber: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  crimson: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  slate: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-400/25',
  gold: 'bg-amber-400/18 text-amber-800 dark:text-[#D7B158] border-[#D7B158]/40',
  navy: 'bg-slate-900/8 dark:bg-slate-200/12 text-[var(--bwos-ink,#070E1A)] border-slate-400/30',
};

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${TONE[tone]}`}>{children}</span>
  );
}

export const KIND_LABEL: Record<string, string> = {
  CALL: 'Call',
  VISIT: 'Visit',
  MEETING: 'Meeting',
  BANK: 'Bank work',
  DOCS: 'Documents',
  LOGIN: 'Bank submission',
  FOLLOW_UP: 'Follow-up',
  ENQUIRY: 'Enquiry',
  B2B: 'Partner work',
  OTHER: 'Other',
};
export const KIND_PLURAL: Record<string, string> = {
  CALL: 'Calls',
  VISIT: 'Visits',
  MEETING: 'Meetings',
  BANK: 'Bank work',
  DOCS: 'Documents',
  LOGIN: 'Bank submissions',
  FOLLOW_UP: 'Follow-ups',
  ENQUIRY: 'Enquiries',
  B2B: 'Partner work',
  OTHER: 'Other work',
};
export const KINDS = Object.keys(KIND_LABEL);

export const PLAN_LABEL: Record<PlanState, { label: string; tone: Tone }> = {
  done: { label: 'Done', tone: 'emerald' },
  missed: { label: 'Not done', tone: 'crimson' },
  due: { label: 'Due today', tone: 'amber' },
  planned: { label: 'Planned', tone: 'slate' },
};

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Wed, 11 Mar" for a stored date. */
export function dayLabel(date: string): string {
  if (!date) return '';
  return new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function dubaiTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
}

export function workSummary(byKind: Record<string, number>): string {
  const parts = KINDS.filter((k) => byKind[k]).map((k) => `${byKind[k]} ${(byKind[k] === 1 ? KIND_LABEL[k]! : KIND_PLURAL[k]!).toLowerCase()}`);
  return parts.length ? parts.join(' · ') : 'No work recorded';
}

export function lineFor(x: { title: string; contactName: string; company: string; caseRef: string; contactPhone: string }): string {
  const who = [x.contactName, x.company, x.caseRef].filter((v) => v && !x.title.toLowerCase().includes(v.trim().toLowerCase())).join(' · ');
  return [x.title, who, x.contactPhone].filter(Boolean).join(' · ');
}

export const MUTED = 'text-[var(--bwos-muted,#516075)]';
export const INK = 'text-[var(--bwos-ink,#070E1A)]';
export const INPUT =
  'h-10 w-full min-w-0 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] px-3 text-sm text-[var(--bwos-ink,#070E1A)]';
export const AREA = `${INPUT} h-auto py-2`;

export function Field({ label, hint, className = '', children }: { label: string; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="block text-xs font-semibold">{label}</span>
      {children}
      {hint ? <span className={`block text-[11px] ${MUTED}`}>{hint}</span> : null}
    </label>
  );
}

/** A row of buttons where one is chosen: days, filters, views. */
export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: ReadonlyArray<{ value: T; label: string; count?: number }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-8 px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
            value === o.value
              ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
              : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.1))] hover:bg-[var(--bwos-surface-2,#F6F4EF)]'
          }`}
        >
          {o.label}
          {typeof o.count === 'number' ? <span className="ml-1.5 opacity-75 tabular-nums">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export const TH = `py-2 pr-3 text-left text-[11px] font-semibold uppercase tracking-wider ${MUTED}`;
export const TR = 'border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] align-top';
