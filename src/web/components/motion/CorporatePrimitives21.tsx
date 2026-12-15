import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Loader2 } from 'lucide-react';

export const DIFC_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Subtle Champagne-Gold / Sovereign Emerald rotating border beam (respects prefers-reduced-motion). */
export function BorderBeam({
  className = '',
  radius = 'rounded-3xl',
  children,
}: {
  className?: string;
  radius?: string;
  children?: React.ReactNode;
}) {
  if (children) {
    return (
      <div className={`bwos-border-beam p-[1px] ${radius} ${className}`}>
        <div className={`bwos-border-beam-inner ${radius} h-full w-full`}>{children}</div>
      </div>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${radius} ${className}`}
    >
      <span
        className="bwos-border-beam block h-full w-full opacity-45"
        style={{
          WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
          padding: '1px',
        }}
      />
    </span>
  );
}

/** Corporate-neat interactive spotlight card with subtle radial cursor glow & <= 2px elevation lift. */
export function SpotlightSurface({
  children,
  className = '',
  spotColor = 'rgba(215, 177, 88, 0.14)',
  lift = true,
  as = 'div',
}: {
  children: React.ReactNode;
  className?: string;
  spotColor?: string;
  lift?: boolean;
  as?: 'div' | 'section' | 'article';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });
  const reduceMotion = useReducedMotion();

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    if (reduceMotion || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setSpot({ x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
  }

  const Tag = as;
  return (
    <Tag
      ref={ref as React.RefObject<HTMLDivElement>}
      onMouseMove={handleMove}
      onMouseLeave={() => setSpot((s) => (s.active ? { ...s, active: false } : s))}
      className={`${lift ? 'bw-spotlight-card' : 'relative overflow-hidden'} ${className}`}
    >
      {!reduceMotion && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: spot.active ? 1 : 0,
            background: `radial-gradient(280px circle at ${spot.x}px ${spot.y}px, ${spotColor}, transparent 72%)`,
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </Tag>
  );
}

/** Animated segmented tab rail with smooth shared-element gliding pill. */
export function AnimatedTabRail<T extends string>({
  tabs,
  value,
  onChange,
  className = '',
  layoutIdPrefix,
}: {
  tabs: Array<{ id: T; label: string; icon?: React.ReactNode; count?: number; testId?: string }>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
  layoutIdPrefix?: string;
}) {
  const autoId = useId();
  const pillId = `${layoutIdPrefix || 'bw-tab-rail'}-${autoId}`;

  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bwos-surface-2,#EAE6DC)] dark:bg-white/[0.06] border border-[var(--bwos-border,rgba(7,14,26,0.09))] ${className}`}
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={active}
            data-testid={tab.testId}
            onClick={() => onChange(tab.id)}
            className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              active
                ? 'text-[var(--bwos-ink,#070E1A)] dark:text-white'
                : 'text-[var(--bwos-muted,#5E6B7B)] hover:text-[var(--bwos-ink,#070E1A)] dark:hover:text-white'
            }`}
          >
            {active && (
              <motion.span
                layoutId={pillId}
                transition={{ duration: 0.22, ease: DIFC_EASE }}
                className="absolute inset-0 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] dark:bg-[#0E6954] border border-[var(--bwos-border,rgba(7,14,26,0.09))] dark:border-[#D7B158]/40 shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className="font-mono-num px-1.5 py-0.2 rounded-full text-[10px] bg-[#0E6954]/12 text-[#0E6954] dark:bg-white/15 dark:text-white">
                  {tab.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Crisp DIFC input wrapper with subtle emerald focus aura. */
export function InteractiveField({
  label,
  htmlFor,
  rightSlot,
  icon,
  error,
  hint,
  required,
  children,
}: {
  label: string;
  htmlFor?: string;
  rightSlot?: React.ReactNode;
  icon?: React.ReactNode;
  error?: string | null;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">
          {label}
          {required && <span className="text-rose-600 ml-1">*</span>}
        </label>
        {rightSlot}
      </div>
      <div className="relative group/field">
        {icon && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--bwos-muted,#5E6B7B)] group-focus-within/field:text-[#0E6954] dark:group-focus-within/field:text-[#D7B158] transition-colors">
            {icon}
          </span>
        )}
        {children}
      </div>
      {error && (
        <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
      {hint && !error && <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">{hint}</p>}
    </div>
  );
}

/** Restrained corporate action button with subtle tactile press & optional gold bottom hairline. */
export function CorporateActionButton({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'obsidian' | 'gold' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
}) {
  const variantCls: Record<string, string> = {
    primary:
      'bg-gradient-to-r from-[#0A4A3E] via-[#0E6954] to-[#0A4A3E] text-white border-[#D7B158]/40 shadow-[0_10px_22px_-12px_rgba(14,105,84,0.62)] hover:brightness-108',
    obsidian:
      'bg-gradient-to-r from-[#070E1A] via-[#0C213D] to-[#0E6954] text-white border-[#D7B158]/45 shadow-[0_12px_26px_-12px_rgba(7,14,26,0.68)] hover:brightness-110',
    gold: 'bg-[#D7B158] text-[#070E1A] border-[#B78F35] hover:bg-[#c8a044] font-bold',
    secondary:
      'bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border-[var(--bwos-border,rgba(7,14,26,0.14))] hover:border-[#0E6954]',
    ghost: 'bg-transparent text-[var(--bwos-ink,#070E1A)] border-transparent hover:bg-[var(--bwos-surface-2,#F1EFE9)]',
  };
  const sizeCls: Record<string, string> = {
    sm: 'h-8 px-3 text-xs rounded-xl',
    md: 'h-9 px-4 text-xs sm:text-sm rounded-xl',
    lg: 'h-11 px-5 text-sm rounded-xl',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`group/btn relative inline-flex items-center justify-center gap-2 font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed overflow-hidden ${variantCls[variant]} ${sizeCls[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
      <span>{children}</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 bottom-0 h-px bg-gradient-to-r from-transparent via-[#D7B158]/80 to-transparent opacity-0 group-hover/btn:opacity-100 transition-opacity duration-300"
      />
    </button>
  );
}

/** Password strength indicator bar for auth & security screens. */
export function PasswordStrengthMeter({ password }: { password: string }) {
  const score = useMemo(() => {
    if (!password) return 0;
    let pts = 0;
    if (password.length >= 8) pts += 1;
    if (password.length >= 12) pts += 1;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) pts += 1;
    if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) pts += 1;
    return pts;
  }, [password]);

  if (!password) return null;
  const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Institutional'];
  const colors = ['bg-rose-500', 'bg-amber-500', 'bg-[#D7B158]', 'bg-[#179373]', 'bg-[#0E6954]'];

  return (
    <div className="space-y-1 pt-1" aria-live="polite">
      <div className="grid grid-cols-4 gap-1">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className={`h-1 rounded-full transition-colors duration-200 ${
              idx < score ? colors[score] : 'bg-[var(--bwos-border,rgba(7,14,26,0.12))]'
            }`}
          />
        ))}
      </div>
      <div className="flex items-center justify-between text-[10px] text-[var(--bwos-muted,#5E6B7B)]">
        <span>Credential strength</span>
        <span className="font-semibold text-[var(--bwos-ink,#070E1A)]">{labels[score]}</span>
      </div>
    </div>
  );
}

/** Live required-field completion strip for institutional forms. */
export function FormProgressStrip({
  completed,
  total,
  label = 'Required Fields Completed',
}: {
  completed: number;
  total: number;
  label?: string;
}) {
  const safeTotal = Math.max(1, total);
  const pct = Math.min(100, Math.round((Math.min(completed, safeTotal) / safeTotal) * 100));
  const complete = completed >= safeTotal;

  return (
    <div className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] dark:bg-white/[0.04] px-3.5 py-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-[var(--bwos-ink,#070E1A)]">{label}</span>
        <span className="font-mono-num font-bold text-[#0E6954] dark:text-[#D7B158]">
          {Math.min(completed, safeTotal)} / {safeTotal} ({pct}%)
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[var(--bwos-border,rgba(7,14,26,0.1))] overflow-hidden">
        <motion.div
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.24, ease: DIFC_EASE }}
          className={`h-full rounded-full ${
            complete
              ? 'bg-gradient-to-r from-[#0E6954] to-[#179373]'
              : 'bg-gradient-to-r from-[#0E6954] to-[#D7B158]'
          }`}
        />
      </div>
    </div>
  );
}

/** Tabular-num animated counter (instantly snaps when prefers-reduced-motion is enabled). */
export function AnimatedNumber({
  value,
  duration = 380,
  prefix = '',
  suffix = '',
  decimals = 0,
  className = '',
}: {
  value: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = Number.isFinite(value) ? value : 0;
    prevRef.current = endVal;

    if (reduceMotion || startVal === endVal) {
      setDisplay(endVal);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(endVal);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, duration, reduceMotion]);

  const formatted =
    decimals > 0
      ? display.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      : Math.round(display).toLocaleString('en-US');

  return (
    <span className={`font-mono-num ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/** Crisp DIFC page container entrance (220ms, zero overshoot). */
export function CorporatePageTransition({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: DIFC_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
