import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { getActiveApiBaseUrl, getApiBaseUrlCandidates, setActiveApiBaseUrl } from './config';

/** Headers every Betterway Inside request carries. `native` + Bearer is the CSRF-safe mobile session. */
export function clientHeaders(): Record<string, string> {
  const cfg = Constants.expoConfig;
  const build = Platform.OS === 'ios' ? cfg?.ios?.buildNumber : cfg?.android?.versionCode;
  return {
    'X-BW-Client': 'native',
    'X-BW-App': 'inside',
    'X-BW-App-Version': String(cfg?.version ?? ''),
    ...(build ? { 'X-BW-App-Build': String(build) } : {}),
    'X-BW-App-Platform': Platform.OS,
    // Which native parts this app has: with the same ones as the newest app file, no install is needed.
    ...(Updates.isEnabled && Updates.runtimeVersion ? { 'X-BW-App-Runtime': Updates.runtimeVersion } : {}),
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
let onMustChangePassword: (() => void) | null = null;

export const setAuthToken = (t: string | null) => {
  authToken = t;
};
export const getAuthToken = () => authToken;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};
export const setMustChangePasswordHandler = (fn: (() => void) | null) => {
  onMustChangePassword = fn;
};

const TIMEOUT_MS = 15_000;

async function fetchWithTimeout(url: string, init: RequestInit, signal?: AbortSignal, ms = TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Calls the Betterway OS v5 Fastify backend. `path` is the full API path (e.g. `/api/inside/bootstrap`).
 * A `FormData` body is sent as an upload, everything else as JSON.
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const candidates = getApiBaseUrlCandidates();
  const upload = init.body instanceof FormData;
  const reqInit: RequestInit = {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      Accept: 'application/json',
      ...clientHeaders(),
      ...(init.body !== undefined && !upload ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: init.body === undefined ? undefined : upload ? (init.body as FormData) : JSON.stringify(init.body),
  };
  let res: Response | null = null;
  let timedOut = false;
  for (let i = 0; i < candidates.length; i += 1) {
    const base = candidates[i]!;
    try {
      const attempt = await fetchWithTimeout(`${base}${path}`, reqInit, init.signal, upload ? 60_000 : i === 0 ? TIMEOUT_MS : 10_000);
      if (attempt.status >= 502 && attempt.status <= 526 && i < candidates.length - 1) continue;
      res = attempt;
      if (base !== getActiveApiBaseUrl()) setActiveApiBaseUrl(base);
      break;
    } catch (err) {
      if (init.signal?.aborted) throw err;
      if ((err as Error)?.name === 'AbortError') timedOut = true;
    }
  }
  if (!res) {
    throw new ApiError(
      timedOut ? 'This is taking too long. Check your internet connection and try again.' : 'No connection. Check your internet and try again.',
      0,
    );
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) {
    const msg = httpErrorText(res.status, data?.error ?? data?.message);
    if (res.status === 401 && authToken) onUnauthorized?.();
    if (res.status === 403 && /temporary password|must change password/i.test(msg)) onMustChangePassword?.();
    throw new ApiError(msg, res.status);
  }
  return data;
}

export const apiGet = <T>(path: string, signal?: AbortSignal) => api<T>(path, { signal });
export const apiPost = <T>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const apiPatch = <T>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body });
export const apiDelete = <T>(path: string, body?: unknown) => api<T>(path, { method: 'DELETE', body });

const GENERIC_SERVER_TEXT =
  /^(unexpected server error|internal server error|not found|bad request|bad gateway|service unavailable|gateway timeout|request failed|forbidden|unauthorized|rate limit exceeded.*)$/i;

export function httpErrorText(status: number, serverText?: unknown): string {
  const raw = typeof serverText === 'string' ? serverText.trim() : '';
  if (raw && !GENERIC_SERVER_TEXT.test(raw)) return raw;
  if (status === 400) return 'Some details are missing or not valid. Check and try again.';
  if (status === 401) return 'Your session has ended. Please sign in again.';
  if (status === 403) return 'You do not have access to this. Ask your Office Admin if you need it.';
  if (status === 404) return 'This item no longer exists or was moved. Pull down to refresh.';
  if (status === 409) return 'This was just changed by someone else. Refresh and try again.';
  if (status === 413) return 'This file is too large. Try a smaller file.';
  if (status === 429) return 'Too many attempts in a short time. Wait a minute, then try again.';
  if (status === 408 || status === 504) return 'This is taking too long. Please try again.';
  if (status === 502 || status === 503) return 'Betterway is updating. Try again in a minute.';
  if (status >= 500) return 'Something went wrong on our side. Please try again in a moment.';
  return 'Something went wrong. Please try again.';
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
