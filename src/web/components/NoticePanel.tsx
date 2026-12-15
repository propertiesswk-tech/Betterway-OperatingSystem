import React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';

export function NoticePanel({
  tone = 'info',
  title,
  message,
  action,
  className = '',
}: {
  tone?: 'info' | 'warn' | 'error' | 'success';
  title: string;
  message?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  const styles: Record<string, { box: string; Icon: React.ComponentType<{ className?: string }> }> = {
    info: {
      box: 'bg-[#0E6954]/8 border-[#0E6954]/25 text-[var(--bwos-ink,#070E1A)]',
      Icon: Info,
    },
    warn: {
      box: 'bg-amber-500/10 border-amber-500/30 text-[var(--bwos-ink,#070E1A)]',
      Icon: AlertTriangle,
    },
    error: {
      box: 'bg-rose-500/10 border-rose-500/30 text-[var(--bwos-ink,#070E1A)]',
      Icon: ShieldAlert,
    },
    success: {
      box: 'bg-emerald-500/10 border-emerald-500/30 text-[var(--bwos-ink,#070E1A)]',
      Icon: CheckCircle2,
    },
  };
  const { box, Icon } = styles[tone] || styles.info;

  return (
    <div className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${box} ${className}`}>
      <div className="flex items-start gap-3 min-w-0">
        <Icon className="w-5 h-5 shrink-0 mt-0.5 text-[#0E6954] dark:text-[#D7B158]" />
        <div className="min-w-0">
          <div className="text-sm font-semibold leading-snug">{title}</div>
          {message && <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-0.5 leading-relaxed">{message}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
