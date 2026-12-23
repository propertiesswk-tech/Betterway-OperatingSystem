import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, type LucideIcon } from 'lucide-react';

export type PopupTone = 'gold' | 'emerald' | 'amber' | 'red' | 'navy';

/** Colours of a pop-up in the middle of the screen: the same in the OS, the Partner Hub and the client portal. */
export const POPUP_TONES: Record<PopupTone, { band: string; accent: string; button: string }> = {
  gold: { band: 'bg-gradient-to-r from-[#8A6A1F] to-[#C9A24A]', accent: 'text-[#8A6A1F] dark:text-[#E3C77A]', button: 'bg-[#8A6A1F] hover:bg-[#755913]' },
  emerald: { band: 'bg-gradient-to-r from-[#0A4A3E] to-[#0E6954]', accent: 'text-[#0E6954] dark:text-[#8ADBC4]', button: 'bg-[#0E6954] hover:bg-[#0A4A3E]' },
  amber: { band: 'bg-gradient-to-r from-amber-600 to-amber-500', accent: 'text-amber-700 dark:text-amber-300', button: 'bg-amber-600 hover:bg-amber-700' },
  red: { band: 'bg-gradient-to-r from-red-700 to-red-500', accent: 'text-red-700 dark:text-red-300', button: 'bg-red-600 hover:bg-red-700' },
  navy: { band: 'bg-gradient-to-r from-[#0B1B33] to-[#24406B]', accent: 'text-[#24406B] dark:text-[#9DB8E4]', button: 'bg-[#24406B] hover:bg-[#0B1B33]' },
};

export const popupQuietButton =
  'rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--bwos-muted,#516075)] hover:bg-black/[0.04] cursor-pointer';
export const popupOutlineButton =
  'rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] px-3.5 py-2 text-xs font-semibold text-[var(--bwos-ink,#070E1A)] hover:bg-black/[0.04] cursor-pointer';

/** One message in the middle of the screen. Esc, the cross or a click outside closes it. */
export function PopupCard({
  tone,
  icon: Icon,
  label,
  note,
  title,
  body,
  children,
  actions,
  onClose,
  kind = 'info',
}: {
  tone: PopupTone;
  icon: LucideIcon;
  label: string;
  note?: string;
  title: string;
  body?: string;
  children?: React.ReactNode;
  actions: React.ReactNode;
  onClose: () => void;
  kind?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The keyboard goes to the pop-up and back again, but never away from someone who is typing.
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (before?.matches('input, textarea, select, [contenteditable="true"]')) return;
    card.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-[#070E1A]/45 backdrop-blur-[2px] animate-[fade_160ms_ease-out] motion-reduce:animate-none"
      data-testid="notification-popup"
      data-kind={kind}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={card}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="bw-notify-title"
        aria-describedby="bw-notify-body"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl outline-none bg-[var(--bwos-surface,#FFFFFF)] shadow-[0_30px_80px_-20px_rgba(7,14,26,0.55)] ring-1 ring-black/10 animate-[rise_220ms_ease-out] motion-reduce:animate-none"
      >
        <div className={`flex items-center justify-between gap-3 px-5 py-3 text-white ${POPUP_TONES[tone].band}`}>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] opacity-90">{label}</div>
              {note && <div className="text-[11px] opacity-80">{note}</div>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1.5 rounded-full p-2.5 hover:bg-white/20 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-4">
          <h2 id="bw-notify-title" className="text-base font-extrabold leading-snug text-[var(--bwos-ink,#070E1A)]">{title}</h2>
          {body && <p id="bw-notify-body" className="mt-1.5 text-sm leading-relaxed text-[var(--bwos-muted,#516075)] whitespace-pre-line">{body}</p>}
        </div>
        {children}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] px-5 py-3">{actions}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Short two-tone chime. Browsers block sound until the user has clicked the page once; then it plays. */
export function playChime(urgent = false): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tones = urgent ? [880, 660, 880] : [660, 990];
    tones.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.16);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 1_000);
  } catch {
    /* sound is optional */
  }
}
