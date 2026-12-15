import { router } from 'expo-router';
import { Platform } from 'react-native';

import { useLive } from './live';

const shown = new Set<string>();

/** Opens the full-screen incoming call view once per call ID. */
export function openIncomingCall(callId: string, opts: { roomName?: string; title?: string; video?: boolean; answer?: boolean } = {}) {
  if (shown.has(callId) && !opts.answer) return;
  shown.add(callId);
  router.push({
    pathname: '/call/[id]',
    params: {
      id: callId,
      ...(opts.roomName ? { roomName: opts.roomName } : {}),
      ...(opts.title ? { title: opts.title } : {}),
      video: opts.video ? '1' : '0',
      ...(opts.answer ? { answer: '1' } : {}),
    },
  });
}

/**
 * Listens on the live SSE stream (`GET /api/inside/stream`) for incoming team call alerts while
 * the app is open. When the app is closed, `BwLiveService` + `IncomingCallActivity` handle ringing.
 */
export function useIncomingCalls(enabled: boolean) {
  useLive((e) => {
    if (!enabled || Platform.OS === 'web') return;
    if (e.event === 'chat' && e.data?.type === 'call') {
      const call = e.data.call ?? e.data;
      const callId = String(call?.id ?? call?.callId ?? '');
      if (callId && (!call.status || call.status === 'ringing')) {
        openIncomingCall(callId, {
          roomName: call.roomName ?? call.roomId,
          title: call.callerName ?? call.title ?? 'Betterway team',
          video: Boolean(call.video || call.kind === 'video'),
        });
      }
    }
  });
}
