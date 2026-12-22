import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { api, ApiError } from './api';
import { onLive } from './live';

// Stale-while-revalidate bounded memory cache with pub/sub so sibling hooks stay in sync without unbounded RAM growth.
const MAX_CACHE_ENTRIES = 60;
const cache = new Map<string, unknown>();
const cacheSubs = new Map<string, Set<(v: unknown) => void>>();
const inflightSilent = new Map<string, Promise<unknown>>();

function emitCache(path: string, value: unknown) {
  if (cache.has(path)) {
    cache.delete(path);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(path, value);
  cacheSubs.get(path)?.forEach((fn) => fn(value));
}

export const clearApiCache = () => {
  cache.clear();
  inflightSilent.clear();
};

export function useApi<T>(path: string | null, opts: { pollMs?: number; areas?: string[] } = {}) {
  const [entry, setEntry] = useState<{ path: string | null; value: T | undefined }>(() => ({
    path,
    value: path ? (cache.get(path) as T | undefined) : undefined,
  }));
  const [error, setError] = useState<ApiError | null>(null);
  const [loadedPath, setLoadedPath] = useState<string | null>(() => (path && cache.has(path) ? path : null));
  const [refreshing, setRefreshing] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  const areasKey = opts.areas?.join(',') ?? '';

  const data = entry.path === path ? entry.value : path ? (cache.get(path) as T | undefined) : undefined;
  const loading = !!path && data === undefined && loadedPath !== path;

  // Stay synchronized when another screen updates or mutates the same cached path.
  useEffect(() => {
    if (!path) return;
    let set = cacheSubs.get(path);
    if (!set) {
      set = new Set();
      cacheSubs.set(path, set);
    }
    const onUpdate = (v: unknown) => {
      setEntry({ path, value: v as T });
      setError(null);
      setLoadedPath(path);
    };
    set.add(onUpdate);
    return () => {
      set?.delete(onUpdate);
      if (set && set.size === 0) cacheSubs.delete(path);
    };
  }, [path]);

  const load = useCallback(
    async (mode: 'refresh' | 'silent') => {
      if (!path) return;
      if (mode === 'refresh') {
        inflight.current?.abort();
        const ctrl = new AbortController();
        inflight.current = ctrl;
        setRefreshing(true);
        try {
          const res = await api<T>(path, { signal: ctrl.signal });
          emitCache(path, res);
          setError(null);
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
          setError(err instanceof ApiError ? err : new ApiError(String(err), 0));
        } finally {
          if (inflight.current === ctrl) {
            setLoadedPath(path);
            setRefreshing(false);
          }
        }
        return;
      }

      // Deduplicate concurrent silent loads for the same path (e.g., Home & TabsLayout polling /dashboard)
      const shared = inflightSilent.get(path);
      if (shared) {
        try {
          await shared;
          setError(null);
        } catch (err) {
          if ((err as Error)?.name !== 'AbortError') {
            setError(err instanceof ApiError ? err : new ApiError(String(err), 0));
          }
        } finally {
          setLoadedPath(path);
        }
        return;
      }

      const promise = api<T>(path)
        .then((res) => {
          emitCache(path, res);
          return res;
        })
        .finally(() => {
          if (inflightSilent.get(path) === promise) inflightSilent.delete(path);
        });
      inflightSilent.set(path, promise);

      try {
        await promise;
        setError(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof ApiError ? err : new ApiError(String(err), 0));
      } finally {
        setLoadedPath(path);
      }
    },
    [path],
  );

  useEffect(() => () => inflight.current?.abort(), []);

  // While the screen is in front: load now, poll if asked, refetch when someone saves a record in one of
  // `areas` (live "data" ping from the server) and when the app comes back from the background.
  useFocusEffect(
    useCallback(() => {
      void load('silent');
      let debounce: ReturnType<typeof setTimeout> | null = null;
      const soon = () => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => void load('silent'), 400);
      };
      // Only screens that name their areas follow live data pings, so one save never refetches every screen.
      const wantedAreas = areasKey ? new Set(areasKey.split(',')) : null;
      const offLive = onLive((e) => {
        if (e.event !== 'data' || !wantedAreas || !e.areas) return;
        // `*`: an Owner decision was carried out, which can change any record.
        if (e.areas.split(',').some((a) => a.trim() === '*' || wantedAreas.has(a.trim()))) soon();
      });
      const appSub = AppState.addEventListener('change', (next) => {
        if (next === 'active') soon();
      });
      // Never poll while backgrounded; enforce a battery-safe floor unless an active call screen explicitly polls <5s.
      const effectivePollMs = opts.pollMs
        ? opts.pollMs <= 3_000 && path?.startsWith('/calls')
          ? opts.pollMs
          : Math.max(opts.pollMs, 30_000)
        : 0;
      const t = effectivePollMs
        ? setInterval(() => {
            if (AppState.currentState === 'active') {
              void load('silent');
            }
          }, effectivePollMs)
        : null;
      return () => {
        if (t) clearInterval(t);
        if (debounce) clearTimeout(debounce);
        offLive();
        appSub.remove();
      };
    }, [load, opts.pollMs, areasKey, path]),
  );

  const mutate = useCallback(
    (updater: (prev: T | undefined) => T | undefined) => {
      setEntry((prev) => {
        const base = prev.path === path ? prev.value : path ? (cache.get(path) as T | undefined) : undefined;
        const next = updater(base);
        if (path && next !== undefined) emitCache(path, next);
        return { path, value: next };
      });
    },
    [path],
  );

  const refresh = useCallback(() => load('refresh'), [load]);
  const reload = useCallback(() => load('silent'), [load]);

  return useMemo(
    () => ({ data, error, loading, refreshing, refresh, reload, mutate }),
    [data, error, loading, refreshing, refresh, reload, mutate],
  );
}
