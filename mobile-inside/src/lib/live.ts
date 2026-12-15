import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { clientHeaders, getAuthToken } from './api';
import { getActiveApiBaseUrl } from './config';
import { parseSse } from './sse';

/**
 * Persistent foreground XHR SSE stream to Betterway OS (`GET /api/inside/stream`).
 * Reconnects with exponential backoff when the socket drops or the app returns to foreground.
 */
export type LiveEvent = {
  event: 'chat' | 'notification' | 'notify' | 'pbx' | 'inside' | 'ready';
  data: any;
};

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

function scheduleReconnect() {
  if (!wanted || retryTimer) return;
  const delay = Math.min(30_000, 1500 * 2 ** Math.min(attempt, 5));
  attempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    open();
  }, delay);
}

function open() {
  const token = getAuthToken();
  if (!wanted || !token || xhr) return;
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
      if (seen > 2_000_000) req.abort();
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
  open();
}

export function stopLive() {
  wanted = false;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  attempt = 0;
  const r = xhr;
  xhr = null;
  r?.abort();
  setConnected(false);
}

AppState.addEventListener('change', (s) => {
  if (s === 'active' && wanted && !xhr) {
    attempt = 0;
    open();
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
