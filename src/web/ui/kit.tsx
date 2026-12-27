import React, { useId } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ChevronRight, Loader2, X } from 'lucide-react';
import { getStatusMeta } from '../lib/status';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  breadcrumbs,
  actions,
  badge,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  breadcrumbs?: Array<{ label: string; to?: string }>;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <header className="bwos-module-head">
      <div className="min-w-0 flex-[1_1_22rem]">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--bwos-muted,#5E6B7B)] mb-1.5">
            {breadcrumbs.map((b, idx) => (
              <React.Fragment key={`${b.label}-${idx}`}>
                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 opacity-60" />}
                {b.to ? (
                  <Link to={b.to} className="hover:text-[var(--bwos-emerald,#0E6954)] transition-colors">
                    {b.label}
                  </Link>
                ) : (
                  <span className="font-medium text-[var(--bwos-ink,#070E1A)]">{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        {eyebrow && (
          <div className="bwos-eyebrow">
            {eyebrow}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="bwos-module-title">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && (
          <p className="text-sm text-[var(--bwos-muted,#5E6B7B)] mt-1 max-w-3xl leading-relaxed">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full md:shrink-0">{actions}</div>}
    </header>
  );
}

export function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className = '',
  noPad = false,
  testId,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPad?: boolean;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={`bwos-card rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] shadow-sm ${className}`}
    >
      {(title || actions || subtitle) && (
        <div className="px-4 py-3.5 md:px-5 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm md:text-base font-semibold text-[var(--bwos-ink,#070E1A)] leading-snug">
                {title}
              </h2>
            )}
            {subtitle && <div className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{subtitle}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={noPad ? '' : 'p-4 md:p-5'}>{children}</div>
    </section>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = 'navy',
  to,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'emerald' | 'gold' | 'navy' | 'amber' | 'crimson';
  to?: string;
}) {
  const toneBorder: Record<string, string> = {
    emerald: 'border-l-[#0E6954]',
    gold: 'border-l-[#D7B158]',
    navy: 'border-l-[#070E1A] dark:border-l-[#D7B158]',
    amber: 'border-l-amber-500',
    crimson: 'border-l-rose-600',
  };
  const body = (
    <div
      className={`bwos-kpi bwos-card rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] border-l-4 ${toneBorder[tone] || toneBorder.navy} p-4 shadow-xs transition-all ${to ? 'hover:shadow-md hover:-translate-y-0.5 cursor-pointer' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--bwos-muted,#5E6B7B)]">
          {label}
        </div>
        {icon && <div className="text-[var(--bwos-emerald,#0E6954)] opacity-85">{icon}</div>}
      </div>
      <div className="mt-1.5 text-xl md:text-2xl font-bold tracking-tight text-[var(--bwos-ink,#070E1A)] font-mono">
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-[var(--bwos-muted,#5E6B7B)] truncate">{hint}</div>}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export function StatusBadge({ status, label }: { status: unknown; label?: string }) {
  const meta = getStatusMeta(status);
  const pillStyle: Record<string, string> = {
    emerald: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    gold: 'bg-amber-400/18 text-amber-800 dark:text-[#D7B158] border-[#D7B158]/40',
    navy: 'bg-slate-900/8 dark:bg-slate-200/12 text-[var(--bwos-ink,#070E1A)] border-slate-400/30',
    amber: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
    crimson: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
    slate: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-400/25',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${pillStyle[meta.tone] || pillStyle.slate}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
      {label || meta.label}
    </span>
  );
}

export function ActionButton({
  children,
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
}) {
  const variantCls: Record<string, string> = {
    primary: 'bg-[#0E6954] hover:bg-[#0b5645] text-white border-transparent shadow-xs',
    gold: 'bg-[#D7B158] hover:bg-[#c8a044] text-[#070E1A] border-transparent font-semibold shadow-xs',
    secondary:
      'bg-[var(--bwos-surface,#FFFFFF)] hover:bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)] border-[var(--bwos-border,rgba(7,14,26,0.14))]',
    ghost:
      'bg-transparent hover:bg-[var(--bwos-surface-2,rgba(7,14,26,0.06))] text-[var(--bwos-ink,#070E1A)] border-transparent',
    danger: 'bg-rose-600 hover:bg-rose-700 text-white border-transparent shadow-xs',
  };
  const sizeCls: Record<string, string> = {
    sm: 'min-h-8 py-1 px-2.5 text-xs rounded-lg',
    md: 'min-h-9 py-1.5 px-3.5 text-xs md:text-sm rounded-xl',
    lg: 'min-h-11 py-2 px-5 text-sm rounded-xl',
  };
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-1.5 font-medium border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed max-w-full sm:whitespace-nowrap ${variantCls[variant]} ${sizeCls[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-10 px-4 text-center flex flex-col items-center justify-center gap-2">
      {icon && (
        <div className="w-11 h-11 rounded-2xl bg-[var(--bwos-surface-2,#F4F2EC)] text-[var(--bwos-emerald,#0E6954)] flex items-center justify-center mb-1">
          {icon}
        </div>
      )}
      <div className="text-sm font-semibold text-[var(--bwos-ink,#070E1A)]">{title}</div>
      {description && <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] max-w-md">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 rounded-xl bg-[var(--bwos-surface-2,rgba(7,14,26,0.06))]" />
      ))}
    </div>
  );
}

export function TabsBar<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number; testId?: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  const railId = useId();
  return (
    <div
      role="tablist"
      className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[var(--bwos-surface-2,#EAE6DC)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]"
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active}
            type="button"
            data-testid={tab.testId}
            onClick={() => onChange(tab.id)}
            className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              active
                ? 'text-[var(--bwos-ink,#070E1A)]'
                : 'text-[var(--bwos-muted,#5E6B7B)] hover:text-[var(--bwos-ink,#070E1A)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`bw-tabs-pill-${railId}`}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-0 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] shadow-xs border border-[var(--bwos-border,rgba(7,14,26,0.08))]"
                aria-hidden="true"
              >
                <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-[#0E6954] to-[#D7B158]" />
              </motion.span>
            )}
            <span className="relative z-10">{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span className="relative z-10 font-mono-num px-1.5 py-0.2 rounded-full text-[10px] bg-[#0E6954]/12 text-[#0E6954] dark:text-emerald-300">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  // Rendered at the top of the page (a portal): inside the page area it would sit under the top bar and the
  // company footer, which the shell lifts onto their own layers.
  const dialog = (
    <div
      className="fixed inset-0 z-[58] flex items-center justify-center p-3 md:p-5 bg-slate-950/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[var(--bwos-ink,#070E1A)]">{title}</h3>
            {subtitle && <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--bwos-surface-2,#F1EFE9)] text-[var(--bwos-muted,#5E6B7B)]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] bg-[var(--bwos-surface-2,#F8F7F3)] flex flex-wrap justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}

export function ErrorBox({
  title = 'Unable to complete action',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[var(--bwos-ink,#070E1A)]"
    >
      <div className="min-w-0">
        <div className="text-sm font-semibold text-rose-700 dark:text-rose-300">{title}</div>
        <div className="text-xs text-[var(--bwos-muted,#516075)] mt-0.5 break-words">{message}</div>
      </div>
      {onRetry && (
        <ActionButton variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </ActionButton>
      )}
    </div>
  );
}

export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-400 font-medium mt-1">
      {message}
    </p>
  );
}

export function CorporateFooterBar({ compact = false }: { compact?: boolean }) {
  return (
    <footer className="mt-8 pt-4 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[11px] text-[var(--bwos-muted,#5E6B7B)] flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-[var(--bwos-ink,#070E1A)]">{BW_COMPANY_NAME}</span>
        <span>DET Licence {BW_DET_LICENCE}</span>
        <span>DUL {BW_DUL_NUMBER}</span>
        {!compact && <span>{BW_COMPANY_ADDRESS}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{BW_COMPANY_PHONE}</span>
        <span>{BW_COMPANY_EMAIL}</span>
        <span>{BW_COMPANY_PRIMARY_WEBSITE}</span>
        {!compact && <span className="text-[#0E6954] dark:text-[#D7B158] font-medium">{BW_FEE_POLICY}</span>}
        <a href="/privacy" className="underline-offset-2 hover:underline">Privacy</a>
        <a href="/legal" className="underline-offset-2 hover:underline">Terms of use</a>
      </div>
    </footer>
  );
}
