import * as Calls from 'expo-callkit-telecom';
import { router } from 'expo-router';
import { useEffect } from 'react';

import { api, getAuthToken, hydratePreferredServerUrl, setAuthToken } from '../api';
import { onLive } from '../live';
import { secure } from '../secure';
import type { CallRecord } from './types';
import { isTerminalCall } from './types';

async function ensureColdStartAuth(): Promise<void> {
  if (getAuthToken()) return;
  await hydratePreferredServerUrl().catch(() => {});
  const tok = await secure.get('bw.token').catch(() => null);
  if (tok) setAuthToken(tok);
}

/**
 * The phone's own call UI (CallKit on iOS, Core-Telecom on Android), driven by VoIP pushes from the
 * server so calls ring like WhatsApp even when the app is killed. The in-app call screen still shows
 * the call once answered; this module keeps the system call in step with it.
 */
interface NativeCall {
  sessionId: string;
  requestId?: string; // set once answered, until media is up
  answered: boolean;
  stopWatch?: () => void;
}
const byCall = new Map<string, NativeCall>();
// Sessions intentionally ended by this app (answeredElsewhere, remoteEnded, endNativeCall)
// so the asynchronous system CallEnded callback does not send a spurious decline/end to the server.
const suppressedSessions = new Set<string>();
const suppressSessionEnd = (sessionId: string) => {
  suppressedSessions.add(sessionId);
  if (suppressedSessions.size > 64) {
    const oldest = suppressedSessions.values().next().value;
    if (oldest) suppressedSessions.delete(oldest);
  }
};
let tokenSynced = false;
let muteHandler: ((muted: boolean) => void) | null = null;
let pendingAnswer: string | null = null;

/** A call answered on the system screen before the app could show it. */
export function takePendingAnswer(): string | null {
  const id = pendingAnswer;
  pendingAnswer = null;
  return id;
}

const serverCallIdOf = (session?: Calls.CallSession | null) =>
  session?.incomingCallEvent?.serverCallId ?? (session && session.origin !== 'incoming' ? session?.remoteParticipants[0]?.id.split('#')[1] : undefined);
const findBySession = (sessionId: string) => [...byCall.entries()].find(([, n]) => n.sessionId === sessionId);

/** True once this phone has a VoIP token on the server, so incoming calls ring natively. */
export const nativeRingReady = () => tokenSynced;

/** Watches a ringing call so the system ring stops when the caller hangs up (the woken app does this on iOS). */
function watchRinging(callId: string, sessionId: string) {
  const check = async () => {
    await ensureColdStartAuth();
    const res = await api<{ call: CallRecord }>(`/calls?id=${encodeURIComponent(callId)}`).catch(() => null);
    const n = byCall.get(callId);
    if (!res || !n || n.answered) return;
    const mine = res.call.group ? !res.call.group.joined.length || isTerminalCall(res.call.status) : isTerminalCall(res.call.status);
    if (mine) {
      n.stopWatch?.();
      byCall.delete(callId);
      suppressSessionEnd(sessionId);
      void Calls.reportCallEnded(sessionId, res.call.status === 'missed' ? 'unanswered' : 'remoteEnded');
    }
  };
  const offLive = onLive((e) => e.event === 'call' && e.callId === callId && void check());
  const timer = setInterval(check, 4_000);
  return () => {
    offLive();
    clearInterval(timer);
  };
}

let started = false;
/** Once, at app start (native only). */
export function initNativeRing() {
  if (started) return;
  started = true;
  Calls.registerVoIPPush();

  Calls.addIncomingCallReportedListener(async ({ id }) => {
    const session = await Calls.getActiveCallSession();
    const callId = serverCallIdOf(session);
    if (!callId || session?.id !== id) return;
    byCall.set(callId, { sessionId: id, answered: false, stopWatch: watchRinging(callId, id) });
  });

  Calls.addCallAnsweredListener(async ({ id, requestId }) => {
    let entry = findBySession(id);
    if (!entry) {
      // Answered from a cold start: the reported event fired before JS was listening.
      const callId = serverCallIdOf(await Calls.getActiveCallSession());
      if (!callId) return void Calls.failIncomingCallConnected(id, requestId);
      byCall.set(callId, { sessionId: id, answered: false });
      entry = [callId, byCall.get(callId)!];
    }
    const [callId, n] = entry;
    n.stopWatch?.();
    byCall.set(callId, { ...n, answered: true, requestId, stopWatch: undefined });
    try {
      router.push({ pathname: '/call/[id]', params: { id: callId, answer: '1' } });
    } catch {
      pendingAnswer = callId; // cold start: the app shell opens it once signed in and mounted
    }
  });

  Calls.addCallEndedListener(({ id, session }) => {
    if (suppressedSessions.delete(id)) return;
    const entry = findBySession(id);
    const callId = entry?.[0] ?? serverCallIdOf(session);
    if (!callId) return;
    const active = byCall.get(callId);
    // Never decline/end a live answered call because a stale ringing session closed.
    if (active && active.answered && active.sessionId !== id) return;
    entry?.[1].stopWatch?.();
    if (!active || active.sessionId === id) byCall.delete(callId);
    // Declined or hung up on the system screen (or lock screen): tell the server. Idempotent if we started it.
    const action = entry?.[1].answered || session.origin !== 'incoming' ? 'end' : 'decline';
    void ensureColdStartAuth()
      .then(() => api('/calls', { body: { action, callId } }))
      .catch(() => {});
  });

  Calls.addSetMutedActionListener(({ isMuted }) => muteHandler?.(isMuted));
}

/** The call screen registers here so the system mute button reaches the microphone. */
export function setNativeMuteHandler(fn: ((muted: boolean) => void) | null) {
  muteHandler = fn;
}

/**
 * Makes sure the system knows about a call this phone is joining (lock-screen controls, audio keeps
 * running in the background). Answered in the app while the system was still ringing: stop that ring.
 */
export async function ensureNativeCall(callId: string, displayName: string, video: boolean) {
  const n = byCall.get(callId);
  if (n?.answered) return;
  if (n) {
    n.stopWatch?.();
    byCall.delete(callId);
    suppressSessionEnd(n.sessionId);
    await Calls.reportCallEnded(n.sessionId, 'answeredElsewhere').catch(() => {});
  }
  // The participant id carries the server call id so it survives an app restart mid-call.
  const sessionId = await Calls.startOutgoingCall({ id: `bw#${callId}`, displayName }, { hasVideo: video, supportsDTMF: false }).catch(() => null);
  if (sessionId) byCall.set(callId, { sessionId, answered: true });
}

/** Media is up: stop the system "connecting" state (and finish a CallKit answer). */
export async function nativeConnected(callId: string) {
  const n = byCall.get(callId);
  if (!n) return;
  if (n.requestId) {
    await Calls.fulfillIncomingCallConnected(n.requestId).catch(() => {});
    byCall.set(callId, { ...n, requestId: undefined });
  } else {
    await Calls.reportOutgoingCallConnected(n.sessionId).catch(() => {});
  }
}

/** Media failed to start after an answer from the system UI. */
export async function nativeFailed(callId: string) {
  const n = byCall.get(callId);
  if (n?.requestId) await Calls.failIncomingCallConnected(n.sessionId, n.requestId).catch(() => {});
}

/** The call is over: end the system call too. `remote` when someone else ended it. */
export async function endNativeCall(callId: string, remote: boolean) {
  const n = byCall.get(callId);
  if (!n) return;
  byCall.delete(callId);
  n.stopWatch?.();
  suppressSessionEnd(n.sessionId);
  if (remote) await Calls.reportCallEnded(n.sessionId, n.answered ? 'remoteEnded' : 'unanswered').catch(() => {});
  else await Calls.endCall(n.sessionId).catch(() => {});
}

export const setNativeSpeaker = (on: boolean) => Calls.setAudioSessionPortOverride(on);
export const hasNativeCall = (callId: string) => byCall.has(callId);

/** Keeps this phone's VoIP token registered with the server while signed in. */
export function useVoipTokenSync(enabled: boolean) {
  const voip = Calls.useVoIPPushToken();
  useEffect(() => {
    if (!enabled || !voip) return;
    api('/calls/voip-token', { body: voip })
      .then(() => (tokenSynced = true))
      .catch(() => {});
  }, [enabled, voip]);
}

/** On sign-out, so a shared phone stops ringing for the previous user. */
export async function unregisterVoipToken() {
  const voip = Calls.getVoIPPushToken();
  tokenSynced = false;
  if (voip) await api('/calls/voip-token', { method: 'DELETE', body: { token: voip.token } }).catch(() => {});
}
