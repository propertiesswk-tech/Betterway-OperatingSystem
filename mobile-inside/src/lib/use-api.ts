import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { api, errorText } from './api';
import { useLiveConnected } from './live';

const MAX_CACHE_ENTRIES = 60;
const cache = new Map<string, unknown>();

function putCache(key: string, value: unknown) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

export const clearApiCache = () => cache.clear();

/**
 * Loads `path` with bounded memory caching, refreshing ONLY while the screen is focused
 * and the app is in the foreground (`AppState.currentState === 'active'`), and stretching
 * fallback polling intervals automatically while the live SSE stream is connected.
 */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const live = useLiveConnected();
  const [data, setData] = useState<T | undefined>(() => (path ? (cache.get(path) as T | undefined) : undefined));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!data && Boolean(path));
  const [refreshing, setRefreshing] = useState(false);
  const pathRef = useRef(path);
  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  const [shownPath, setShownPath] = useState(path);
  if (shownPath !== path) {
    setShownPath(path);
    const cached = path ? (cache.get(path) as T | undefined) : undefined;
    setData(cached);
    setLoading(Boolean(path) && !cached);
  }

  const load = useCallback(async (mode: 'quiet' | 'pull' = 'quiet') => {
    const p = pathRef.current;
    if (!p) return;
    if (mode === 'pull') setRefreshing(true);
    try {
      const res = await api<T>(p);
      if (pathRef.current !== p) return;
      putCache(p, res);
      setData(res);
      setError(null);
    } catch (e) {
      if (pathRef.current === p) setError(errorText(e));
    } finally {
      if (pathRef.current === p) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!path) return undefined;
      pathRef.current = path;
      Promise.resolve().then(() => void load());

      const appSub = AppState.addEventListener('change', (next) => {
        if (next === 'active') void load();
      });

      const basePoll = opts.pollMs ?? 0;
      const effectivePollMs =
        basePoll > 0
          ? live
            ? Math.max(basePoll * 3, 180_000)
            : Math.max(basePoll, 30_000)
          : 0;

      const timer = effectivePollMs
        ? setInterval(() => {
            if (AppState.currentState === 'active') {
              void load();
            }
          }, effectivePollMs)
        : null;

      return () => {
        appSub.remove();
        if (timer) clearInterval(timer);
      };
    }, [path, opts.pollMs, live, load]),
  );

  return { data, error, loading, refreshing, reload: load, refresh: () => load('pull'), setData };
}
