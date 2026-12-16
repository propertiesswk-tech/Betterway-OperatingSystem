import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { api } from './api';
import { nativeRingReady } from './calls/native-ring';
import type { CallRecord } from './calls/types';
import { onLive, useLiveConnected } from './live';

const shown = new Set<string>();

/** Opens the full-screen ringing view once per call. */
export function openIncomingCall(callId: string, answer = false) {
  if (shown.has(callId) && !answer) return;
  shown.add(callId);
  router.push({ pathname: '/call/[id]', params: answer ? { id: callId, answer: '1' } : { id: callId } });
}

async function checkRinging() {
  const res = await api<{ call: CallRecord | null }>('/calls').catch(() => null);
  // The server only returns a call that is ringing for me (incl. being added to a running group call).
  // With the system ring set up, the phone's own call screen handles it instead.
  if (res?.call && !nativeRingReady()) openIncomingCall(res.call.id);
}

/**
 * While the app is open, an incoming call takes over the screen (WhatsApp-style) instead of a banner.
 * Triggers: the live ping, the push arriving in the foreground, and a poll when live is down.
 */
export function useIncomingCalls(enabled: boolean, meId: string | undefined) {
  const live = useLiveConnected();
  useEffect(() => {
    if (!enabled) {
      shown.clear();
      return;
    }
    if (Platform.OS === 'web') return;
    void checkRinging();
    const offLive = onLive((e) => {
      if (e.event !== 'call') return;
      if (e.status === 'ringing') void checkRinging();
      else if (e.callId && (e.status === 'ended' || e.status === 'missed' || e.status === 'declined')) shown.delete(e.callId);
    });
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const d = n.request.content.data;
      if (d?.type === 'call' && typeof d.callId === 'string' && !nativeRingReady()) openIncomingCall(d.callId);
    });
    const app = AppState.addEventListener('change', (s) => s === 'active' && void checkRinging());
    const poll = live ? null : setInterval(() => AppState.currentState === 'active' && void checkRinging(), 30_000);
    return () => {
      offLive();
      sub.remove();
      app.remove();
      if (poll) clearInterval(poll);
    };
  }, [enabled, meId, live]);
}
