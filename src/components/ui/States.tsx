'use client';

import type { ReactNode } from 'react';

/** One look for loading, empty and error screens, so every page tells the user what is happening and what to do next. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="grid place-items-center gap-2 py-10 text-sm text-[var(--bw-muted)]">
      <span className="size-6 animate-spin rounded-full border-2 border-[var(--bw-line-strong)] border-t-[var(--bw-primary)]" />
      {label}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-1.5 rounded-2xl border border-dashed border-[var(--bw-line-strong)] px-4 py-10 text-center">
      <div className="text-sm font-extrabold">{title}</div>
      {hint ? <p className="max-w-sm text-xs text-[var(--bw-muted)]">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="grid place-items-center gap-2 rounded-2xl border border-red-300 bg-red-50 px-4 py-8 text-center text-red-800">
      <div className="text-sm font-bold">{message}</div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-bold">
          Try again
        </button>
      ) : null}
    </div>
  );
}
