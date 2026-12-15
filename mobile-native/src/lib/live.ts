import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js';
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { api } from './api';

/** A "something changed" ping from the server. It never carries message text; screens refetch. */
export interface LiveEvent {
  event: 'chat' | 'typing' | 'receipt' | 'call' | 'data';
  channel?: string;
  callId?: string;
  status?: string;
  /** For 'data': comma-separated areas that changed (cases, leads, tasks, approvals…). */
  areas?: string;
}

const listeners = new Set<(e: LiveEvent) => void>();
const connListeners = new Set<() => void>();
let connected = false;
let starting = false;
let client: RealtimeClient | null = null;
let channel: RealtimeChannel | null = null;
let dataChannel: RealtimeChannel | null = null;

const setConnected = (v: boolean) => {
  if (connected === v) return;
  connected = v;
  connListeners.forEach((l) => l());
};

/** Opens this user's private live topic. Without Realtime configured on the server, polling carries on alone. */
export async function startLive(): Promise<void> {
  if (client || starting) return;
  starting = true;
  try {
    const cfg = await api<{ enabled: boolean; url?: string; anonKey?: string; topic?: string; dataTopic?: string }>('/live').catch(
      () => null,
    );
    if (!cfg?.enabled || !cfg.url || !cfg.anonKey || !cfg.topic || client) return;
    // WebSocket URL (wss://): not every platform accepts an https:// address for a socket.
    client = new RealtimeClient(`${cfg.url.replace(/^http/, 'ws')}/realtime/v1`, { params: { apikey: cfg.anonKey } });
    const deliver = (msg: { event: string; payload?: unknown }) => {
      const e = { ...((msg.payload ?? {}) as Record<string, string>), event: msg.event } as LiveEvent;
      listeners.forEach((l) => l(e));
    };
    channel = client
      .channel(cfg.topic)
      .on('broadcast', { event: '*' }, deliver)
      .subscribe((status) => setConnected(status === 'SUBSCRIBED'));
    // Shared staff topic: "cases / leads / tasks changed" pings, so open screens refresh within a second.
    if (cfg.dataTopic) {
      dataChannel = client.channel(cfg.dataTopic).on('broadcast', { event: 'data' }, deliver).subscribe();
    }
  } finally {
    starting = false;
  }
}

export function stopLive(): void {
  starting = false;
  if (channel) void client?.removeChannel(channel);
  if (dataChannel) void client?.removeChannel(dataChannel);
  client?.disconnect();
  client = null;
  channel = null;
  dataChannel = null;
  setConnected(false);
}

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
