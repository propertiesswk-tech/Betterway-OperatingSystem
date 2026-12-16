import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { BwLive } from '../../modules/bw-live';
import { apiGet } from './api';
import { useLive } from './live';

const shown = new Set<string>();
const TERMINAL = new Set(['declined', 'missed', 'cancelled', 'ended']);

/** Opens the full-screen incoming call view once per call ID. */
export function openIncomingCall(
  callId: string,
  opts: { roomName?: string; title?: string; video?: boolean; group?: boolean; answer?: boolean } = {},
) {
  if (!callId) return;
  if (shown.has(callId) && !opts.answer) return;
  shown.add(callId);
  router.push({
    pathname: '/call/[id]',
    params: {
      id: callId,
      ...(opts.roomName ? { roomName: opts.roomName } : {}),
      ...(opts.title ? { title: opts.title } : {}),
      video: opts.video ? '1' : '0',
      group: opts.group ? '1' : '0',
      ...(opts.answer ? { answer: '1' } : {}),
    },
  });
}

export function clearIncomingCallShown(callId: string) {
  shown.delete(callId);
}

interface IncomingCallPayload {
  id?: string | number;
  callId?: string | number;
  roomName?: string;
  roomId?: string;
  title?: string;
  callerId?: string | number;
  callerName?: string;
  calleeId?: string | number;
  status?: string;
  video?: boolean;
  kind?: string;
  group?: {
    title?: string;
    invitees?: Array<{ id?: string | number }>;
    joined?: Array<string | number>;
    declined?: Array<string | number>;
  } | null;
}

function shouldRingForUser(call: IncomingCallPayload, myUserId?: number): boolean {
  const me = myUserId ? String(myUserId) : '';
  const status = String(call.status || 'ringing');
  if (TERMINAL.has(status)) return false;
  if (me && String(call.callerId ?? '') === me) return false;

  if (call.group) {
    if (!me) return true;
    const joined = (call.group.joined ?? []).map(String);
    const declined = (call.group.declined ?? []).map(String);
    const invitees = (call.group.invitees ?? []).map((i) => String(i?.id ?? ''));
    return !joined.includes(me) && !declined.includes(me) && invitees.includes(me);
  }
  if (status !== 'ringing') return false;
  if (!me || !call.calleeId) return true;
  return String(call.calleeId) === me;
}

/**
 * Listens on the live SSE stream (`GET /api/inside/stream`) AND foreground resume poll (`GET /api/v1/calls`)
 * for incoming team call alerts while the app is open. When the app is closed, `BwLiveService` + `IncomingCallActivity` handle ringing.
 */
export function useIncomingCalls(enabled: boolean, myUserId?: number) {
  useEffect(() => {
    if (!enabled) {
      shown.clear();
      return;
    }
    if (Platform.OS === 'web') return;

    const checkActiveRing = async () => {
      const res = await apiGet<{ ok?: boolean; call?: IncomingCallPayload | null }>('/api/v1/calls').catch(() => null);
      const call = res?.call;
      if (!call) return;
      const callId = String(call.id ?? call.callId ?? '');
      if (callId && shouldRingForUser(call, myUserId)) {
        openIncomingCall(callId, {
          roomName: call.roomName ?? call.roomId,
          title: call.group ? call.group.title || call.title || 'Group call' : call.callerName || call.title || 'Betterway team',
          video: Boolean(call.video || call.kind === 'video'),
          group: Boolean(call.group),
        });
      }
    };

    void checkActiveRing();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void checkActiveRing();
    });
    return () => sub.remove();
  }, [enabled, myUserId]);

  useLive((e) => {
    if (!enabled || Platform.OS === 'web') return;
    if (e.event === 'chat' && e.data?.type === 'call') {
      const call = (e.data.call ?? e.data) as IncomingCallPayload;
      const callId = String(call?.id ?? call?.callId ?? '');
      if (!callId) return;
      const status = String(call.status || 'ringing');
      if (TERMINAL.has(status)) {
        shown.delete(callId);
        BwLive.cancelCallAlert(callId);
        return;
      }
      if (shouldRingForUser(call, myUserId)) {
        openIncomingCall(callId, {
          roomName: call.roomName ?? call.roomId,
          title: call.group ? call.group.title || call.title || 'Group call' : call.callerName || call.title || 'Betterway team',
          video: Boolean(call.video || call.kind === 'video'),
          group: Boolean(call.group),
        });
      }
    }
  });
}
