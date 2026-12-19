import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getAuthToken, nativeClientHeaders } from './api';
import { getActiveApiBaseUrl } from './config';
import { toLiveEvent, type LiveEvent } from './live-events';
import { parseSse } from './sse';

export type { LiveEvent, LiveNotification } from './live-events';

const STREAM_PATH = '/api/inside/stream';
// The stream text accumulates in responseText; reopen before it grows large.
const MAX_XHR_BUFFER_BYTES = 128_000;

const listeners = new Set<(e: LiveEvent) => void>();
const connListeners = new Set<() => void>();
let connected = false;
let wanted = false;
let xhr: XMLHttpRequest | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;

const setConnected = (v: boolean) => {
  if (connected === v) return;
  connected = v;
  connListeners.forEach((l) => l());
};

const emit = (e: LiveEvent) => listeners.forEach((l) => l(e));

function closeSocket() {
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
  req.open('GET', `${getActiveApiBaseUrl()}${STREAM_PATH}`);
  const headers = { ...nativeClientHeaders(), Accept: 'text/event-stream', Authorization: `Bearer ${token}` };
  for (const [k, v] of Object.entries(headers)) req.setRequestHeader(k, v);
  req.onreadystatechange = () => {
    if (req.readyState >= 3 && req.status === 200) {
      const text = req.responseText ?? '';
      const chunk = text.slice(seen);
      seen = text.length;
      if (chunk) {
        const { events, rest } = parseSse(buffer + chunk);
        buffer = rest;
        for (const ev of events) {
          if (ev.event === 'ready') {
            attempt = 0;
            setConnected(true);
            continue;
          }
          let data: unknown = ev.data;
          try {
            data = JSON.parse(ev.data);
          } catch {
            /* keep the raw string */
          }
          const mapped = toLiveEvent(ev.event, data);
          if (mapped) emit(mapped);
        }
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

/**
 * Opens this user's live stream (`GET /api/inside/stream`): new alerts arrive the moment they are created,
 * chat and call pings refresh open screens. Foreground only: push notifications cover the background.
 */
export async function startLive(): Promise<void> {
  wanted = true;
  if (AppState.currentState === 'active') open();
}

export function stopLive(): void {
  wanted = false;
  attempt = 0;
  closeSocket();
}

AppState.addEventListener('change', (s) => {
  if (s === 'active' && wanted && !xhr) {
    attempt = 0;
    open();
  } else if (s === 'background' && xhr) {
    attempt = 0;
    closeSocket();
  }
});

/** Calls `handler` for every live ping while the component is mounted. */
export function useLive(handler: (e: LiveEvent) => void): void {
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

/** True while the live connection is up; screens poll slower then. */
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

/** Lets non-React code (notification handlers) listen too. */
export function onLive(handler: (e: LiveEvent) => void): () => void {
  listeners.add(handler);
  return () => listeners.delete(handler);
}
