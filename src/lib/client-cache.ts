'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveRefresh } from '@/lib/live/client';

const memCache = new Map<string, { ts: number; data: unknown }>();
const STORAGE_PREFIX = 'bw_os_cache_v4:';
let clientHydrated = false;
let activeCacheUserId: string | null = null;

export function markClientHydrated(): void {
  clientHydrated = true;
}

/** Binds the client cache to the signed-in user and wipes caches whenever the account changes. */
export function setCacheUserId(userId: string | null): void {
  if (activeCacheUserId !== userId) {
    activeCacheUserId = userId;
    invalidateApiCache();
  }
}

/** Strict allowlist: ONLY non-PII shared catalog/UI endpoints may persist in sessionStorage. */
const SESSION_STORAGE_ALLOWLIST = [
  '/api/v1/masters',
  '/api/v1/rates/live',
  '/api/v1/settings/ui-customizer',
];

function isSessionStorageAllowed(key: string): boolean {
  return SESSION_STORAGE_ALLOWLIST.some((p) => key === p || key.startsWith(`${p}?`) || key.startsWith(`${p}/`));
}

function scopedKey(key: string): string {
  return `${activeCacheUserId ?? 'anon'}::${key}`;
}

export function readCachedJson<T>(key: string, maxAgeMs = 120_000): T | null {
  const sk = scopedKey(key);
  const hit = memCache.get(sk);
  if (hit && Date.now() - hit.ts <= maxAgeMs) {
    return hit.data as T;
  }
  if (typeof window !== 'undefined' && isSessionStorageAllowed(key)) {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_PREFIX + sk);
      if (raw) {
        const parsed = JSON.parse(raw) as { ts: number; data: T };
        if (parsed && Date.now() - parsed.ts <= maxAgeMs * 3) {
          memCache.set(sk, parsed);
          return parsed.data;
        }
      }
    } catch {
      /* ignore storage quota errors */
    }
  }
  return null;
}

export function writeCachedJson<T>(key: string, data: T): void {
  const sk = scopedKey(key);
  const entry = { ts: Date.now(), data };
  memCache.set(sk, entry);
  if (typeof window !== 'undefined' && isSessionStorageAllowed(key)) {
    try {
      window.sessionStorage.setItem(STORAGE_PREFIX + sk, JSON.stringify(entry));
    } catch {
      /* ignore */
    }
  }
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    memCache.clear();
  } else {
    const matchSuffix = `::${prefix}`;
    for (const k of memCache.keys()) {
      if (k.includes(matchSuffix) || k.startsWith(prefix)) memCache.delete(k);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (!k) continue;
        if (k.startsWith('bw_os_cache_v3:')) {
          keysToRemove.push(k);
        } else if (k.startsWith(STORAGE_PREFIX) && (!prefix || k.includes(`::${prefix}`))) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) window.sessionStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}

export function prefetchApi(url: string): void {
  if (typeof window === 'undefined') return;
  if (readCachedJson(url, 30_000)) return;
  fetch(url, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d) writeCachedJson(url, d);
    })
    .catch(() => {});
}

export function readMemCachedJson<T>(key: string, maxAgeMs = 120_000): T | null {
  const hit = memCache.get(scopedKey(key));
  if (hit && Date.now() - hit.ts <= maxAgeMs) {
    return hit.data as T;
  }
  return null;
}

/**
 * Zero-loading stale-while-revalidate hook (SSR hydration-safe):
 * - Matches SSR HTML on hard reload (memCache is always empty on reload -> zero React #418 hydration mismatch)
 * - Reads in-memory cache synchronously at 0ms on every in-app route switch
 * - Hydrates sessionStorage cache immediately on mount and refreshes live data silently in the background
 */
export function useInstantApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(() => (clientHydrated && url ? readMemCachedJson<T>(url) : null));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!url) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const r = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (controller.signal.aborted) return;
      if (r.ok) {
        const json = (await r.json()) as T;
        if (controller.signal.aborted) return;
        writeCachedJson(url, json);
        setData(json);
        setError(null);
      } else {
        setError(r.status === 401 || r.status === 403 ? 'You do not have access to this page.' : 'We could not load this. Please try again.');
      }
    } catch {
      // Aborted requests are normal; a real network failure is shown so the page can offer a retry.
      if (!controller.signal.aborted) setError('You look offline. Check your connection and try again.');
    } finally {
      if (!controller.signal.aborted) {
        setRefreshing(false);
      }
    }
  }, [url]);

  useEffect(() => {
    if (!url) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      setData(null);
      setRefreshing(false);
      return;
    }
    const cached = readCachedJson<T>(url);
    if (cached) setData(cached);
    void reload();
    return () => {
      controllerRef.current?.abort();
    };
  }, [url, reload]);

  useLiveRefresh(reload);

  // `loading` is true only until the first answer; with cached data the page shows it at once and refreshes quietly.
  const loading = data === null && error === null && url !== null;
  return { data, setData, refreshing, reload, error, loading };
}
