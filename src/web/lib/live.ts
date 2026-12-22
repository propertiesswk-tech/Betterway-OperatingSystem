import { useEffect, useRef } from 'react';
import { areasMatch } from '@shared/live-areas';

/** Fired on window when the server says records changed (by anyone, on the OS or the phone app). */
export const LIVE_DATA_EVENT = 'bwos:live-data';

/** LiveNotifications owns the one stream; it calls this for each change ping and after a reconnect (`*`). */
export function announceLiveData(areas: string): void {
  window.dispatchEvent(new CustomEvent<string>(LIVE_DATA_EVENT, { detail: areas }));
}

let quiet = false;
/** True while a live refresh starts a page's own load function, so it can skip its loading placeholder. */
export const isLiveReload = (): boolean => quiet;

/** Reload this page's data when records in one of `areas` change. A hidden tab catches up when it is opened. */
export function useLiveReload(reload: () => unknown, areas: readonly string[]): void {
  const latest = useRef(reload);
  latest.current = reload;
  const key = areas.join(',');
  useEffect(() => {
    const wanted = key.split(',');
    let timer: number | undefined;
    let missed = false;
    const run = () => {
      if (document.visibilityState === 'hidden') {
        missed = true;
        return;
      }
      missed = false;
      quiet = true;
      try {
        void latest.current();
      } finally {
        quiet = false;
      }
    };
    const onData = (e: Event) => {
      if (!areasMatch((e as CustomEvent<string>).detail, wanted)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 300);
    };
    const onVisible = () => {
      if (missed) run();
    };
    window.addEventListener(LIVE_DATA_EVENT, onData);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(LIVE_DATA_EVENT, onData);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key]);
}
