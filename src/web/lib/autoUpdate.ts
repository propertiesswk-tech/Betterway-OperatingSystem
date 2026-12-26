import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * The web app updates itself. Every answer of the server names the version of the pages it serves (`X-BW-Build`).
 * When that differs from the version this page came from, the new pages are loaded at a moment nobody notices:
 * when the person opens another page, when the app has been in the background, or after a long pause. Never while
 * something typed is not saved, during a call, or while a request is on its way. Nobody is asked anything.
 */

const SWITCH_KEY = 'bwos_version_switch';
/** During a release the old and the new server both answer for a while: do not go back and forth between them. */
const SETTLE_MS = 10 * 60_000;
const BACKGROUND_MS = 60_000;
const IDLE_MS = 10 * 60_000;

const running = typeof document === 'undefined' ? '' : document.querySelector<HTMLMetaElement>('meta[name="bwos-build"]')?.content ?? '';

let waiting = '';
let holds: Array<() => boolean> = [];
let writing = 0;
let typed = false;
let lastTouch = Date.now();
let hiddenSince = 0;

/** Keeps this version while `busy` says that something runs which a page load would cut off, such as a call. */
export function holdUpdatesWhile(busy: () => boolean): void {
  holds.push(busy);
}
const held = () => {
  holds = holds.filter((busy) => busy());
  return holds.length > 0;
};

function lastSwitch(): { from?: string; to?: string; at?: number } {
  try {
    return JSON.parse(localStorage.getItem(SWITCH_KEY) || '{}');
  } catch {
    return {};
  }
}

/** Called with the version named in each answer of the server. */
export function noteServerBuild(build: string | null): void {
  if (!build || !running) return;
  if (build === running) {
    waiting = '';
    return;
  }
  const last = lastSwitch();
  if (last.at && Date.now() - last.at < SETTLE_MS && (last.from === build || last.to === build)) return;
  waiting = build;
}

function loadNewVersion(): void {
  try {
    localStorage.setItem(SWITCH_KEY, JSON.stringify({ from: running, to: waiting, at: Date.now() }));
  } catch {
    // Without storage the page cannot tell that it has just switched, so it stays on this version.
    waiting = '';
    return;
  }
  window.location.reload();
}

const quietMoment = () => !held() && !writing && !typed && !document.querySelector('[role="dialog"]');

/** The new pages replaced the ones this tab came from, so a page that was not opened yet is gone from the server. */
export const isMissingPageFile = (error: unknown): boolean =>
  /ChunkLoadError|dynamically imported module|Importing a module script failed|Unable to preload CSS|is not a valid JavaScript MIME type/i.test(String((error as Error)?.message ?? error ?? ''));

/** Loads the page again after a missing file; false when that was just tried, so the person must be told. */
export function reloadForMissingFile(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem('bwos_chunk_reload') || 0) < 30_000) return false;
    sessionStorage.setItem('bwos_chunk_reload', String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

function watchRequests(): void {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const saving = !/^(GET|HEAD)$/i.test(init?.method ?? (input instanceof Request ? input.method : 'GET'));
    if (saving) writing += 1;
    try {
      const res = await original(input, init);
      noteServerBuild(res.headers.get('x-bw-build'));
      return res;
    } finally {
      if (saving) writing -= 1;
    }
  };
}

export function startAutoUpdate(): void {
  if (!running) return;
  watchRequests();
  window.addEventListener('vite:preloadError', () => reloadForMissingFile());

  const touch = () => { lastTouch = Date.now(); };
  const change = () => {
    touch();
    typed = true;
  };
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchmove']) window.addEventListener(name, touch, { passive: true, capture: true });
  for (const name of ['input', 'change', 'drop']) window.addEventListener(name, change, true);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenSince = Date.now();
      return;
    }
    const away = hiddenSince ? Date.now() - hiddenSince : 0;
    hiddenSince = 0;
    touch();
    if (away < BACKGROUND_MS) return;
    // A phone freezes the page in the background, so ask now, before the person starts something.
    void fetch('/api/health', { cache: 'no-store' }).then(() => { if (waiting && quietMoment()) loadNewVersion(); }).catch(() => undefined);
  });

  window.setInterval(() => {
    const rested = hiddenSince ? Date.now() - hiddenSince > BACKGROUND_MS : Date.now() - lastTouch > IDLE_MS;
    if (waiting && rested && quietMoment()) loadNewVersion();
  }, 20_000);
}

/** Opening another page is the natural moment: the page is loaded anyway, now in the new version. */
export function AutoUpdateOnNavigation(): null {
  const { pathname } = useLocation();
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    typed = false;
    if (waiting && !held() && !writing) loadNewVersion();
  }, [pathname]);
  return null;
}
