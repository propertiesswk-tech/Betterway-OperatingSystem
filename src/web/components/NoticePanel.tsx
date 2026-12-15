import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, FileQuestion, Info, Lock, ShieldAlert } from 'lucide-react';
import { useMeta } from '../lib/meta';

export type NoticeTone = 'info' | 'warn' | 'error' | 'success';
export type NoticeMode = 'no-access' | 'not-found';

export function NoticePanel({
  mode,
  tone = 'info',
  title,
  message,
  action,
  className = '',
}: {
  mode?: NoticeMode;
  tone?: NoticeTone;
  title?: string;
  message?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  const { isOwner } = useMeta();

  if (mode === 'no-access' || mode === 'not-found') {
    const isDenied = mode === 'no-access';
    const Icon = isDenied ? Lock : FileQuestion;
    const defaultTitle = isDenied ? 'Restricted Sovereign Workspace' : 'Page Not Found';
    const defaultMsg = isDenied
      ? 'This desk is reserved for Managing Partners / Principals or designated Betterway staff roles.'
      : 'The requested route does not exist in Betterway OS. Use the launcher or return home.';
    const homeHref = isOwner ? '/owner' : '/home';

    return (
      <div
        role="region"
        aria-label={title || defaultTitle}
        className={`rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] p-6 md:p-8 flex flex-col items-start gap-4 shadow-sm ${className}`}
      >
        <div className="w-11 h-11 rounded-2xl bg-[#070E1A] text-[#D7B158] flex items-center justify-center">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#0E6954] dark:text-[#D7B158]">
            {isDenied ? '403 Access Guard' : '404 Route Guard'}
          </div>
          <h2 className="text-lg font-bold text-[var(--bwos-ink,#070E1A)] mt-1">{title || defaultTitle}</h2>
          <p className="text-xs md:text-sm text-[var(--bwos-muted,#516075)] mt-1 max-w-xl leading-relaxed">
            {message || defaultMsg}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {action || (
            <Link
              to={homeHref}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0E6954] hover:bg-[#0b5645] text-white text-xs font-semibold"
            >
              Return to {isOwner ? 'Owner Home' : 'Advisor Home'}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const styles: Record<NoticeTone, { box: string; Icon: React.ComponentType<{ className?: string }> }> = {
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
          {message && <p className="text-xs text-[var(--bwos-muted,#516075)] mt-0.5 leading-relaxed">{message}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
