import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { clientHeaders, getAuthToken } from './api';
import { getActiveApiBaseUrl } from './config';
import { parseSse } from './sse';

/**
 * Foreground-only XHR SSE stream to Betterway OS (`GET /api/inside/stream`).
 * Automatically disconnects when the app moves to the background (so it never duplicates
 * `BwLiveService` or wakes the JS bridge in the background) and reconnects cleanly on foreground resume.
 */
export type LiveEvent = {
  event: 'chat' | 'notification' | 'notify' | 'pbx' | 'inside' | 'data' | 'ready';
  data: any;
};

const MAX_XHR_BUFFER_BYTES = 128_000;
const listeners = new Set<(e: LiveEvent) => void>();
const connListeners = new Set<() => void>();
let connected = false;
let xhr: XMLHttpRequest | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;
let wanted = false;

const setConnected = (v: boolean) => {
  if (connected === v) return;
  connected = v;
  connListeners.forEach((l) => l());
};

function abortSocketOnly() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const r = xhr;
  xhr = null;
  r?.abort();
  setConnected(false);
}

function scheduleReconnect() {
  if (!wanted || AppState.currentState !== 'active' || retryTimer) return;
  const delay = Math.min(30_000, 1500 * 2 ** Math.min(attempt, 5));
  attempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    open();
  }, delay);
}

function open() {
  const token = getAuthToken();
  if (!wanted || !token || xhr || AppState.currentState !== 'active') return;
  const req = new XMLHttpRequest();
  xhr = req;
  let seen = 0;
  let buffer = '';
  req.open('GET', `${getActiveApiBaseUrl()}/api/inside/stream`);
  const headers = { ...clientHeaders(), Accept: 'text/event-stream', Authorization: `Bearer ${token}` };
  for (const [k, v] of Object.entries(headers)) req.setRequestHeader(k, v);
  req.onreadystatechange = () => {
    if (req.readyState >= 3 && req.status === 200) {
      const text = req.responseText ?? '';
      const chunk = text.slice(seen);
      seen = text.length;
      if (!chunk) return;
      const { events, rest } = parseSse(buffer + chunk);
      buffer = rest;
      for (const ev of events) {
        if (ev.event === 'ready') {
          attempt = 0;
          setConnected(true);
        }
        let data: unknown = ev.data;
        try {
          data = JSON.parse(ev.data);
        } catch {
          /* keep raw string */
        }
        const evt = { event: ev.event as LiveEvent['event'], data };
        listeners.forEach((l) => l(evt));
      }
      if (seen > MAX_XHR_BUFFER_BYTES) req.abort();
    }
    if (req.readyState === 4) {
      if (xhr === req) xhr = null;
      setConnected(false);
      scheduleReconnect();
    }
  };
  req.onerror = () => {
    if (xhr === req) xhr = null;
    setConnected(false);
    scheduleReconnect();
  };
  req.send();
}

export function startLive() {
  wanted = true;
  if (AppState.currentState === 'active') open();
}

export function stopLive() {
  wanted = false;
  attempt = 0;
  abortSocketOnly();
}

AppState.addEventListener('change', (s) => {
  if (s === 'active' && wanted && !xhr) {
    attempt = 0;
    open();
  } else if ((s === 'background' || s === 'inactive') && xhr) {
    attempt = 0;
    abortSocketOnly();
  }
});

export function useLive(handler: (e: LiveEvent) => void) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const l = (e: LiveEvent) => ref.current(e);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
}

export function useLiveConnected(): boolean {
  return useSyncExternalStore(
    (cb) => {
      connListeners.add(cb);
      return () => connListeners.delete(cb);
    },
    () => connected,
    () => false,
  );
}
