import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import type { PartnerPayoutTerms } from '../../../shared/partner-features';
import type { PayoutState } from './types';

/** Betterway partner portal palette. Gold text uses the deep tone for contrast on light surfaces. */
export const PP = {
  navy: '#070E1A',
  navyRaised: '#0C1524',
  navyLine: '#1D2D45',
  canvas: '#F4F2EC',
  card: '#FFFFFF',
  line: '#E4DFD3',
  ink: '#0B1320',
  body: '#273449',
  muted: '#5B6676',
  gold: '#D7B158',
  goldText: '#8A6518',
  goldTint: '#FBF5E6',
  // Chart series, validated for colour-blind separation and 3:1 contrast on white.
  series1: '#2F5E9E',
  series2: '#A87B1E',
  track: '#ECE8DE',
  // Ordered stages, light to dark in one hue; closed cases in neutral grey.
  stageRamp: ['#C7D5EA', '#9BB4D9', '#6F92C4', '#4A71AB', '#2F5E9E', '#1D3E6E'],
  closed: '#B8B2A6',
  good: '#0E6954',
  goodTint: '#EAF4F0',
  warn: '#8A5A00',
  warnTint: '#FDF3DC',
};

export function aed(v: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  if (opts.compact && Math.abs(n) >= 1_000_000) return `AED ${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 2)}M`;
  if (opts.compact && Math.abs(n) >= 10_000) return `AED ${Math.round(n / 1000)}K`;
  return `AED ${new Intl.NumberFormat('en-AE', { maximumFractionDigits: 0 }).format(n)}`;
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00+04:00` : iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-AE', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysUntil(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const due = Date.parse(`${isoDate.slice(0, 10)}T00:00:00+04:00`);
  const today = new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
  const now = Date.parse(`${today}T00:00:00+04:00`);
  if (!Number.isFinite(due)) return null;
  return Math.round((due - now) / 86_400_000);
}

/** Plain-English description of how a partner is paid. */
export function describeTerms(t: PartnerPayoutTerms): string {
  if (t.payoutModel === 'Flat fee per case') return `${aed(t.flatFeeAed)} for every disbursed loan`;
  if (t.payoutModel === 'Percent of loan') return `${t.loanPct}% of the loan amount on every disbursed loan`;
  return `${t.splitPct}% of the fee Betterway receives from the bank`;
}

/** Loads JSON from the portal API; `reload` refetches. */
export function usePortalData<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const load = useCallback(() => {
    if (!path) return;
    setLoading(true);
    setError(null);
    apiGet<T>(path, { skipAuth: true })
      .then(setData)
      .catch(e => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [path]);
  useEffect(load, [load]);
  return { data, error, loading, reload: load };
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
  padded = true,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`rounded-2xl border bg-white ${className}`} style={{ borderColor: PP.line }}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold" style={{ color: PP.ink }}>{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[13px]" style={{ color: PP.muted }}>{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  accent = false,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className="rounded-2xl border p-5"
      style={{ borderColor: accent ? '#E9D9AE' : PP.line, background: accent ? PP.goldTint : PP.card }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium" style={{ color: PP.muted }}>{label}</p>
        {icon && <span style={{ color: accent ? PP.goldText : PP.muted }}>{icon}</span>}
      </div>
      <p className="mt-2 text-[26px] font-semibold leading-tight tabular-nums" style={{ color: PP.ink }}>{value}</p>
      {hint && <p className="mt-1 text-[12.5px]" style={{ color: PP.muted }}>{hint}</p>}
    </div>
  );
}

export function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="text-lg font-semibold" style={{ color: PP.ink }}>{title}</h2>
      {note && <p className="text-[13px]" style={{ color: PP.muted }}>{note}</p>}
    </div>
  );
}

const PAYOUT_STYLE: Record<PayoutState, { bg: string; fg: string; label: string }> = {
  Paid: { bg: PP.goodTint, fg: PP.good, label: 'Paid' },
  Processing: { bg: '#E8EEF7', fg: '#1D3E6E', label: 'Being processed' },
  Due: { bg: PP.warnTint, fg: PP.warn, label: 'Payout due' },
  'After disbursal': { bg: '#F1EFE9', fg: PP.muted, label: 'After disbursal' },
  'Not payable': { bg: '#F1EFE9', fg: PP.muted, label: 'No payout' },
};

export function PayoutPill({ state }: { state: PayoutState }) {
  const s = PAYOUT_STYLE[state] ?? PAYOUT_STYLE['After disbursal'];
  return (
    <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap" style={{ background: s.bg, color: s.fg }}>
      {s.label}
    </span>
  );
}

const MILESTONES = [
  { key: 'new', label: 'Referred' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'bank', label: 'With bank' },
  { key: 'valuation', label: 'Valuation' },
  { key: 'offer', label: 'Final offer' },
  { key: 'disbursed', label: 'Disbursed' },
];

/** Six-milestone tracker; the 12 internal steps fold into these. */
export function StageTracker({ milestoneKey, compact = false }: { milestoneKey: string; compact?: boolean }) {
  if (milestoneKey === 'closed') {
    return <p className="text-[13px]" style={{ color: PP.muted }}>Closed: this case did not go ahead.</p>;
  }
  const idx = Math.max(0, MILESTONES.findIndex(m => m.key === milestoneKey));
  return (
    <>
    <ol className="flex w-full items-center gap-1" aria-label={`Stage ${idx + 1} of ${MILESTONES.length}: ${MILESTONES[idx].label}`}>
      {MILESTONES.map((m, i) => (
        <li key={m.key} className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className="h-1.5 rounded-full"
            style={{ background: i <= idx ? (i === MILESTONES.length - 1 && i === idx ? PP.good : PP.series1) : PP.track }}
          />
          {!compact && (
            <span className="hidden truncate text-[11px] sm:block" style={{ color: i === idx ? PP.ink : PP.muted, fontWeight: i === idx ? 600 : 400 }}>
              {m.label}
            </span>
          )}
        </li>
      ))}
    </ol>
    {!compact && (
      <p className="mt-1 text-[12px] font-semibold sm:hidden" style={{ color: PP.ink }}>
        {MILESTONES[idx].label}
      </p>
    )}
    </>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-1 text-[12.5px] font-medium" style={{ color: PP.muted }}>{label}</p>
      <div className="flex items-stretch overflow-hidden rounded-xl border" style={{ borderColor: PP.line }}>
        <input readOnly value={value} className="min-w-0 flex-1 bg-[#FBFAF7] px-3 py-2.5 text-[13px] outline-none" style={{ color: PP.body }} onFocus={e => e.currentTarget.select()} aria-label={label} />
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            });
          }}
          className="inline-flex items-center gap-1.5 border-l px-3.5 text-[13px] font-medium transition-colors hover:bg-[#FBF5E6]"
          style={{ borderColor: PP.line, color: PP.goldText }}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export function EmptyNote({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed px-5 py-8 text-center" style={{ borderColor: PP.line }}>
      <p className="text-[14px] font-semibold" style={{ color: PP.ink }}>{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-[13px]" style={{ color: PP.muted }}>{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function LoadState({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry?: () => void }) {
  if (error) {
    return (
      <div className="rounded-xl border px-4 py-3 text-[13px]" style={{ borderColor: '#F0C9C0', background: '#FDF1EE', color: '#8A2A17' }} role="alert">
        {error}{' '}
        {onRetry && (
          <button type="button" className="font-semibold underline" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  }
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading">
        {[0, 1, 2].map(i => (
          <div key={i} className="h-16 animate-pulse rounded-xl" style={{ background: '#ECE8DE' }} />
        ))}
      </div>
    );
  }
  return null;
}

export function GoldButton({
  children,
  onClick,
  type = 'button',
  disabled,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[14px] font-semibold transition-[filter,transform] hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      style={{ background: PP.gold, color: PP.navy }}
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  type = 'button',
  disabled,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border bg-white px-3.5 py-2 text-[13.5px] font-medium transition-colors hover:bg-[#FBFAF7] disabled:opacity-60 ${className}`}
      style={{ borderColor: PP.line, color: PP.body }}
    >
      {children}
    </button>
  );
}

export const inputClass =
  'w-full rounded-xl border bg-white px-3.5 py-2.5 text-[14px] outline-none transition-shadow focus:shadow-[0_0_0_3px_rgba(215,177,88,0.35)] border-[#E4DFD3] text-[#0B1320] placeholder:text-[#8A93A1]';

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium" style={{ color: PP.body }}>{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px]" style={{ color: PP.muted }}>{hint}</span>}
    </label>
  );
}
