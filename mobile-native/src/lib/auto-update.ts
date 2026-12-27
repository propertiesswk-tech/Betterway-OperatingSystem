import { usePathname } from 'expo-router';
import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { AppState, Keyboard } from 'react-native';

import { mayRestart } from './auto-update-rule';

const CHECK_EVERY_MS = 15 * 60_000;

/**
 * Small changes arrive by themselves. When the app opens, it asks Betterway OS for an update made for its native
 * parts, downloads it without a word and uses it at the next start. Here is the rest: ask again when the person comes
 * back or keeps the app open for long, and start the downloaded update after a longer break. Nobody is asked to do
 * anything. A new app file is needed only when the native parts change: see `components/app-update-banner.tsx`.
 */
export function useAutoUpdate(): void {
  const { isUpdatePending } = Updates.useUpdates();
  const pathname = usePathname();
  const now = useRef({ waiting: false, path: pathname, wrote: false });

  useEffect(() => {
    now.current.waiting = isUpdatePending;
  }, [isUpdatePending]);
  useEffect(() => {
    now.current.path = pathname;
    now.current.wrote = false;
  }, [pathname]);

  useEffect(() => {
    if (!Updates.isEnabled) return;
    let lastCheck = Date.now(); // the app has just asked by itself, while it started
    let left = 0;
    let pathBefore = '';
    let settle: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      if (Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      try {
        if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
      } catch {
        // No internet, or the server is busy: the next check will do.
      }
    };

    const typing = Keyboard.addListener('keyboardDidShow', () => {
      now.current.wrote = true;
    });
    const app = AppState.addEventListener('change', (state) => {
      clearTimeout(settle);
      if (state === 'background') {
        left = Date.now();
        pathBefore = now.current.path;
        return;
      }
      if (state !== 'active' || !left) return;
      const awayMs = Date.now() - left;
      left = 0;
      // A tapped notification or an answered call opens its page first.
      settle = setTimeout(() => {
        const s = now.current;
        if (mayRestart({ waiting: s.waiting, awayMs, wrote: s.wrote, pathBefore, pathNow: s.path })) void Updates.reloadAsync().catch(() => {});
        else void check();
      }, 700);
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void check();
    }, CHECK_EVERY_MS);

    return () => {
      typing.remove();
      app.remove();
      clearInterval(timer);
      clearTimeout(settle);
    };
  }, []);
}
