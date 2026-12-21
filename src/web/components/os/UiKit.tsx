import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Landmark, RefreshCw, WalletCards } from 'lucide-react';
import { useLiveMarketRates } from '../../hooks/useLiveMarketRates';

export function fmtAed(amount: number | string | null | undefined, compact = false): string {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return 'AED 0';
  if (compact) {
    if (Math.abs(n) >= 1_000_000) return `AED ${(n / 1_000_000).toFixed(2)}M`;
    if (Math.abs(n) >= 1_000) return `AED ${(n / 1_000).toFixed(0)}K`;
  }
  return `AED ${Math.round(n).toLocaleString('en-US')}`;
}

export function StatusPill({
  label,
  tone = 'emerald',
  shine = false,
}: {
  label: string;
  tone?: 'emerald' | 'gold' | 'navy' | 'red' | 'blue' | 'slate' | 'ongoing' | 'alert' | 'followup';
  shine?: boolean;
}) {
  const cls: Record<string, string> = {
    emerald:
      'bg-[#edf7f4] text-[#0a4a3e] border-[#c5e4da] dark:bg-[rgba(23,147,115,0.18)] dark:text-[#8adbc4] dark:border-[rgba(82,184,154,0.28)]',
    gold: 'bg-[#faf5e8] text-[#8a6518] border-[#e6d6aa] dark:bg-[rgba(215,177,88,0.16)] dark:text-[#ecd9a2] dark:border-[rgba(215,177,88,0.30)]',
    navy: 'bg-[linear-gradient(135deg,#053429,#0c5d49)] text-[#ecd9a2] border-[#d7b158]/40 dark:bg-[#073f31] dark:text-[#ecd9a2] dark:border-[#d7b158]/35',
    red: 'bg-[#fdf0ef] text-[#9b1f1c] border-[#f3c6c3] dark:bg-[rgba(243,145,145,0.14)] dark:text-[#f39191] dark:border-[rgba(243,145,145,0.24)]',
    blue: 'bg-[var(--bw-info-tint)] text-[var(--bw-info)] border-[var(--bw-info-line)] dark:text-[var(--bw-info-soft)]',
    slate: 'bg-[#f7f8fa] text-[var(--bw-body)] border-[var(--bw-line)] dark:bg-white/[0.07] dark:border-white/10',
    ongoing: 'bw-pill-ongoing',
    alert: 'bw-pill-alert-red',
    followup: 'bw-pill-followup',
  };
  const resolved =
    shine && tone === 'emerald'
      ? 'bw-pill-ongoing'
      : shine && tone === 'red'
        ? 'bw-pill-alert-red'
        : shine && tone === 'gold'
          ? 'bw-pill-followup'
          : cls[tone] || cls.slate;

  return (
    <span
      data-bw-badge="1"
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${resolved}`}
    >
      {(tone === 'ongoing' || (shine && tone === 'emerald')) && (
        <span className="size-1.5 rounded-full bg-white shadow-[0_0_6px_#ffffff]" aria-hidden="true" />
      )}
      {(tone === 'alert' || (shine && tone === 'red')) && (
        <span className="size-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

export function GlossyBlackCard({
  children,
  className = '',
  accent = 'gold',
}: {
  children: React.ReactNode;
  className?: string;
  accent?: 'emerald' | 'gold' | 'dual';
}) {
  const topBorder =
    accent === 'emerald'
      ? 'border-t-2 border-t-[var(--bw-primary-mid)]'
      : 'border-t-2 border-t-[var(--bw-gold)]';

  return (
    <div className={`bw-glossy-black ${topBorder} ${className}`}>
      <div className="relative z-10">{children}</div>
    </div>
  );
}

export function ShineLink({
  to,
  children,
  variant = 'obsidian',
  className = '',
  showArrow = true,
}: {
  to: string;
  children: React.ReactNode;
  variant?: 'obsidian' | 'emerald' | 'gold' | 'outline';
  className?: string;
  showArrow?: boolean;
}) {
  const map = {
    obsidian: 'bw-btn bw-btn-obsidian',
    emerald: 'bw-btn bw-btn-primary',
    gold: 'bw-btn bw-btn-gold',
    outline: 'bw-btn bw-btn-outline',
  };
  return (
    <Link to={to} className={`group ${map[variant]} ${className}`}>
      <span>{children}</span>
      {showArrow && <ArrowRight size={14} className="transition-transform duration-150 group-hover:translate-x-0.5" />}
    </Link>
  );
}

export function MetricTile({
  label,
  value,
  hint,
  tone = 'default',
  status,
  statusText,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'default' | 'navy' | 'emerald' | 'gold' | 'red';
  /** Pass / fail for this case: paints the tile green or red and shows a pill (statusText, or Eligible / Not eligible). */
  status?: 'ok' | 'fail';
  statusText?: string;
}) {
  if (status) tone = status === 'ok' ? 'emerald' : 'red';
  const styles: Record<string, { wrap: string; bar: string; dot: string; val: string; sub: string; lbl: string }> = {
    navy: {
      wrap: 'bw-glossy-black border-[rgba(215,177,88,0.34)]',
      bar: 'bg-[linear-gradient(90deg,#0e6954,#d7b158)]',
      dot: 'bg-[#d7b158]',
      lbl: 'text-[#ecd9a2]',
      val: 'text-white',
      sub: 'text-[#cbd5e1]',
    },
    emerald: {
      wrap: 'bg-[var(--bw-tile-4)] border-[#c5e4da] dark:bg-[var(--bw-tile-4)] dark:border-[var(--bw-primary-line)]',
      bar: 'bg-[var(--bw-primary)]',
      dot: 'bg-[var(--bw-primary)]',
      lbl: 'text-[#0a4a3e] dark:text-[#8adbc4]',
      val: 'text-[#0b1320] dark:text-white',
      sub: 'text-[#39574f] dark:text-[#9cb9b0]',
    },
    gold: {
      wrap: 'bg-[var(--bw-tile-3)] border-[#e6d6aa] dark:bg-[var(--bw-tile-3)] dark:border-[var(--bw-gold-line)]',
      bar: 'bg-[var(--bw-gold)]',
      dot: 'bg-[var(--bw-gold)]',
      lbl: 'text-[#8a6518] dark:text-[#ecd9a2]',
      val: 'text-[#0b1320] dark:text-white',
      sub: 'text-[#5b4d2a] dark:text-[#d0c197]',
    },
    red: {
      wrap: 'bg-[var(--bw-danger-tint)] border-[var(--bw-danger-line)]',
      bar: 'bg-[var(--bw-danger)]',
      dot: 'bg-[var(--bw-danger)]',
      lbl: 'text-[var(--bw-danger)] dark:text-[var(--bw-danger-soft)]',
      val: 'text-[var(--bw-danger)] dark:text-[var(--bw-danger-soft)]',
      sub: 'text-[var(--bw-danger)]/85',
    },
    default: {
      wrap: 'bg-[var(--bw-tile-1)] border-[var(--bw-line)] dark:bg-[var(--bw-card)] dark:border-[var(--bw-line)]',
      bar: 'bg-[var(--bw-panel)] dark:bg-[var(--bw-gold)]',
      dot: 'bg-[var(--bw-panel)] dark:bg-[var(--bw-gold)]',
      lbl: 'text-[var(--bw-muted)]',
      val: 'text-[var(--bw-ink)]',
      sub: 'text-[var(--bw-muted)]',
    },
  };
  const s = styles[tone] || styles.default;

  return (
    <div
      className={`bw-metric-tile relative overflow-hidden rounded-[18px] border p-4 sm:p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_12px_28px_-20px_rgba(7,14,26,0.18)] dark:shadow-[0_14px_28px_-18px_rgba(0,0,0,0.68)] ${s.wrap}`}
    >
      <span aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] ${s.bar}`} />
      <div className="relative z-10 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10.5px] font-bold uppercase tracking-[0.12em] ${s.lbl}`}>{label}</span>
          {status ? (
            <span
              data-testid="metric-status"
              data-status={status}
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white ${
                status === 'ok' ? 'bg-emerald-600' : 'bg-red-600'
              }`}
            >
              {status === 'ok' ? '✔ ' : '✘ '}
              {statusText || (status === 'ok' ? 'Eligible' : 'Not eligible')}
            </span>
          ) : (
            <span className={`size-2 rounded-full ${s.dot}`} aria-hidden="true" />
          )}
        </div>
        <div className={`font-display text-2xl sm:text-[28px] font-bold font-mono-num tracking-[-0.03em] leading-none ${s.val}`}>
          {value}
        </div>
        {hint && <div className={`text-[11.5px] font-medium truncate ${s.sub}`}>{hint}</div>}
      </div>
    </div>
  );
}

export function WalletLoanCard({
  label,
  amount,
  subLabel,
  footerLeft,
  footerTo,
  footerLinkLabel,
}: {
  label: string;
  amount: string;
  subLabel?: string;
  footerLeft: string;
  footerTo: string;
  footerLinkLabel: string;
}) {
  return (
    <section className="bw-cash-card">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-2 font-bold text-[var(--bw-gold-soft)]">
          <Landmark size={15} className="text-[var(--bw-gold)]" /> {label}
        </span>
        <div className="flex items-center gap-2">
          <img src="/brand/betterway-icon.svg" alt="" aria-hidden="true" className="size-6 object-contain" />
          <WalletCards size={16} strokeWidth={1.6} className="text-[var(--bw-gold)]" />
        </div>
      </div>
      <div className="my-4">
        <div className="font-display text-2xl sm:text-[32px] font-extrabold tracking-[-0.03em] font-mono-num leading-none text-white">
          {amount}
        </div>
        {subLabel && <div className="text-xs text-[var(--bw-reverse-muted)] mt-1.5 font-medium">{subLabel}</div>}
      </div>
      <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/12 text-[11px] text-[var(--bw-reverse-muted)]">
        <span className="font-semibold">{footerLeft}</span>
        <Link
          to={footerTo}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#d7b158]/20 hover:bg-[#d7b158]/30 text-[#ecd9a2] border border-[#d7b158]/40 font-bold transition"
        >
          {footerLinkLabel} <ArrowUpRight size={13} />
        </Link>
      </div>
    </section>
  );
}

export function TonePanel({
  tone = 'alabaster',
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  tone?: 'alabaster' | 'emerald' | 'gold' | 'navy' | 'crimson';
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const toneCls: Record<string, string> = {
    alabaster: 'bg-[var(--bw-card,#FFFFFF)] border-[var(--bw-line,#DEDAD0)] text-[var(--bw-ink,#070E1A)]',
    emerald:
      'bg-[#edf7f4] dark:bg-[#08392d]/60 border-[#c5e4da] dark:border-[#179373]/40 text-[var(--bw-ink,#070E1A)]',
    gold: 'bg-[#faf5e8] dark:bg-[#2a2110]/55 border-[#e6d6aa] dark:border-[#D7B158]/35 text-[var(--bw-ink,#070E1A)]',
    navy: 'bg-[#070E1A] border-[#D7B158]/35 text-white',
    crimson: 'bg-[#fdf0ef] dark:bg-rose-950/40 border-[#f3c6c3] dark:border-rose-500/35 text-[var(--bw-ink,#070E1A)]',
  };

  return (
    <section className={`rounded-2xl border p-4 sm:p-5 shadow-xs ${toneCls[tone] || toneCls.alabaster} ${className}`}>
      {(title || subtitle || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-bold tracking-tight leading-snug">{title}</h3>}
            {subtitle && <p className="text-xs opacity-75 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function SwissSectionHeader({
  eyebrow,
  title,
  count,
  rightSlot,
}: {
  eyebrow?: string;
  title: string;
  count?: number;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 pb-2.5 border-b border-[var(--bw-line,#DEDAD0)]">
      <div className="min-w-0">
        {eyebrow && (
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0E6954] dark:text-[#D7B158]">
            {eyebrow}
          </div>
        )}
        <div className="flex items-center gap-2 mt-0.5">
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-[var(--bw-ink,#070E1A)]">{title}</h2>
          {typeof count === 'number' && (
            <span className="font-mono-num px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0E6954]/10 text-[#0E6954] dark:bg-[#D7B158]/16 dark:text-[#D7B158]">
              {count}
            </span>
          )}
        </div>
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
  );
}

export function LiveBankMarquee({ compact = false }: { compact?: boolean }) {
  const {
    data: rates,
    loading,
    syncing,
    refresh,
    eibor3m,
    eibor1m,
    eibor6m,
    baseRate,
    effectiveDate,
    isLive,
    sourceKind,
  } = useLiveMarketRates();

  const items = useMemo(() => {
    const bankItems = (rates?.banks || [])
      .flatMap((b) => {
        const stl = b?.profiles?.STL;
        const fixed = stl?.fixedRatePct ?? b.fixedRatePct;
        if (!b?.name || fixed == null) return [];
        const years = stl?.fixedMonths ? `${Math.round(stl.fixedMonths / 12)}y fixed` : 'fixed';
        const revert = stl?.liveFollowOnRatePct ?? b.revertRate;
        return [
          {
            name: b.name,
            value: revert
              ? `${Number(fixed).toFixed(2)}% (${years}) · Rev ${Number(revert).toFixed(2)}%`
              : `${Number(fixed).toFixed(2)}% (${years})`,
            sortKey: Number(fixed),
          },
        ];
      })
      .sort((a, b) => a.sortKey - b.sortKey)
      .slice(0, 12)
      .map(({ name, value }) => ({ name, value }));

    if (compact && bankItems.length > 0) return bankItems;

    const eiborFacts: Array<{ name: string; value: string }> = [];
    if (eibor3m != null) eiborFacts.push({ name: '3M EIBOR', value: `${eibor3m.toFixed(4)}%` });
    if (eibor1m != null) eiborFacts.push({ name: '1M EIBOR', value: `${eibor1m.toFixed(4)}%` });
    if (eibor6m != null) eiborFacts.push({ name: '6M EIBOR', value: `${eibor6m.toFixed(4)}%` });
    if (baseRate != null) eiborFacts.push({ name: 'CBUAE Base', value: `${baseRate.toFixed(2)}%` });

    const rules = rates?.cbuaeRules;
    eiborFacts.push(
      { name: 'Max LTV Expat', value: `${rules?.ltvCaps?.expatFirstHomeUpTo5M ?? 80}%` },
      { name: 'Max LTV UAE National', value: `${rules?.ltvCaps?.uaeNationalFirstHomeUpTo5M ?? 85}%` },
      { name: 'CBUAE Max DBR', value: `${rules?.maxDbrPct ?? 50}%` },
    );

    return [...eiborFacts, ...bankItems];
  }, [compact, rates, eibor3m, eibor1m, eibor6m, baseRate]);

  const badgeLabel =
    sourceKind === 'ADMIN_OVERRIDE' ? 'OVERRIDE' : isLive ? 'LIVE CBUAE' : 'SYNCED';

  return (
    <section
      className="w-full rounded-xl overflow-hidden border border-white/15 bg-[#070E1A]/55 text-white no-print"
      aria-label="Live UAE mortgage rates and CBUAE EIBOR"
      data-testid="live-eibor-marquee"
    >
      <div className="flex items-center">
        <div className="shrink-0 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#D7B158] border-r border-white/12 flex items-center gap-1.5">
          <span className="bw-status-pulse-dot is-live" aria-hidden="true" />
          <span>{badgeLabel}</span>
          {effectiveDate && (
            <span className="hidden sm:inline font-mono-num text-[10px] text-slate-300 font-normal">
              {effectiveDate}
            </span>
          )}
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={syncing}
            title="Sync Live CBUAE EIBOR Rates"
            aria-label="Sync Live CBUAE EIBOR Rates"
            className="ml-0.5 p-1 rounded-md hover:bg-white/10 text-[#ECD9A2] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="flex-1 overflow-hidden py-1.5">
          {loading && !rates ? (
            <div className="px-3 text-[11px] text-slate-300 font-mono-num">
              Loading live Central Bank of the UAE (CBUAE) EIBOR fixing…
            </div>
          ) : (
            <div className="bw-ticker-track items-center gap-6 px-3" style={{ animationDuration: '96s' }}>
              {[...items, ...items].map((it, i) => (
                <span key={`${it.name}-${i}`} className="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <span className="text-slate-300">{it.name}</span>
                  <span className="font-mono-num font-bold text-[#ECD9A2]">{it.value}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        <Link
          to="/mortgage-desk"
          className="hidden md:inline-flex shrink-0 px-3 py-1.5 text-[10.5px] font-bold text-[#ECD9A2] hover:text-white border-l border-white/12 transition-colors"
        >
          Live Desk →
        </Link>
      </div>
    </section>
  );
}
