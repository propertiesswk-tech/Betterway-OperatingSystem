import { useCallback, useEffect, useRef, useState } from 'react';

import { api, errorText } from './api';

const cache = new Map<string, unknown>();

export const clearApiCache = () => cache.clear();

/**
 * Loads `path` and keeps the last good answer in memory so screens open instantly and refresh in place.
 * `pollMs` keeps data fresh when the live stream is down.
 */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}) {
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
      cache.set(p, res);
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

  useEffect(() => {
    if (!path) return;
    pathRef.current = path;
    Promise.resolve().then(() => load());
  }, [path, load]);

  useEffect(() => {
    if (!path || !opts.pollMs) return;
    const t = setInterval(() => void load(), opts.pollMs);
    return () => clearInterval(t);
  }, [path, opts.pollMs, load]);

  return { data, error, loading, refreshing, reload: load, refresh: () => load('pull'), setData };
}
