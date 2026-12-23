import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { playChime, POPUP_TONES, PopupCard, popupQuietButton, type PopupTone } from '../PopupCard';

/** How often an open portal asks whether something changed in the OS. */
export const PORTAL_POLL_MS = 8_000;

/** Goes up by one each time something changed; every list on the page then loads again without blinking. */
export const PortalRefreshContext = createContext(0);
export const usePortalRefresh = () => useContext(PortalRefreshContext);

/** Runs `check` every few seconds while the page is visible, and at once when the person comes back to it. */
export function usePolling(check: () => void, everyMs = PORTAL_POLL_MS): void {
  const ref = useRef(check);
  ref.current = check;
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') ref.current();
    };
    tick();
    const id = window.setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [everyMs]);
}

export interface PortalPopup {
  key: string;
  tone: PopupTone;
  icon: LucideIcon;
  label: string;
  title: string;
  body?: string;
  openLabel?: string;
  onOpen?: () => void;
}

/** Pop-ups in the middle of the screen, one after another. */
export function usePortalPopups() {
  const [queue, setQueue] = useState<PortalPopup[]>([]);
  const push = useCallback((items: PortalPopup[]) => {
    if (!items.length) return;
    setQueue((prev) => [...prev, ...items.filter((i) => !prev.some((p) => p.key === i.key))]);
    playChime();
  }, []);
  const next = useCallback(() => setQueue((prev) => prev.slice(1)), []);
  const current = queue[0];
  const element = current ? (
    <PopupCard
      key={current.key}
      kind={current.key.split(':')[0]}
      tone={current.tone}
      icon={current.icon}
      label={current.label}
      note={queue.length > 1 ? `1 of ${queue.length}` : 'Just now'}
      title={current.title}
      body={current.body}
      onClose={next}
      actions={
        <>
          <button type="button" onClick={next} className={popupQuietButton}>{current.onOpen ? 'Later' : 'Close'}</button>
          {current.onOpen && (
            <button
              type="button"
              autoFocus
              data-testid="notification-popup-open"
              onClick={() => {
                current.onOpen?.();
                next();
              }}
              className={`rounded-xl px-4 py-2 text-xs font-bold text-white cursor-pointer ${POPUP_TONES[current.tone].button}`}
            >
              {current.openLabel || 'Open'}
            </button>
          )}
        </>
      }
    />
  ) : null;
  return { push, element };
}

/** What this browser last showed the person, so a change made while they were away still pops up next time. */
export function readSeen<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export function writeSeen(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private window: pop-ups then work only while the page is open */
  }
}

/** Portals are always light: outside visitors never chose the dark look a staff member may have set on this device. */
export function useLightPage(): void {
  useEffect(() => {
    const root = document.documentElement;
    const theme = root.getAttribute('data-theme');
    const dark = root.classList.contains('dark');
    root.setAttribute('data-theme', 'light');
    root.classList.remove('dark');
    return () => {
      if (theme) root.setAttribute('data-theme', theme);
      if (dark) root.classList.add('dark');
    };
  }, []);
}
