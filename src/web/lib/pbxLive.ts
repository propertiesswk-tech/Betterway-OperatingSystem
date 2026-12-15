import { apiGet, apiPost } from './api';

export interface PbxSessionState {
  status: 'idle' | 'connecting' | 'ringing' | 'active' | 'ended' | 'error';
  muted: boolean;
  activeCallId?: string;
  remoteNumber?: string;
  remoteName?: string;
  startedAt?: number;
  gatewayMode: 'webrtc' | 'sip' | 'tel';
  error?: string;
}

let state: PbxSessionState = {
  status: 'idle',
  muted: false,
  gatewayMode: 'tel',
};

const listeners = new Set<(s: PbxSessionState) => void>();

function notify(): void {
  listeners.forEach((fn) => fn({ ...state }));
}

export function getPbxState(): PbxSessionState {
  return { ...state };
}

export function subscribePbxState(fn: (s: PbxSessionState) => void): () => void {
  listeners.add(fn);
  fn({ ...state });
  return () => listeners.delete(fn);
}

export async function probePbxGateway(): Promise<{ ready: boolean; mode: 'webrtc' | 'sip' | 'tel'; info?: Record<string, unknown> }> {
  try {
    const res = await apiGet<Record<string, unknown>>('/api/pbx/webrtc-key');
    const ready = Boolean(res?.configured || res?.wsUrl || res?.livekitUrl);
    const mode = res?.livekitUrl ? 'webrtc' : res?.wsUrl ? 'sip' : 'tel';
    state = { ...state, gatewayMode: mode };
    notify();
    return { ready, mode, info: res };
  } catch {
    state = { ...state, gatewayMode: 'tel' };
    notify();
    return { ready: false, mode: 'tel' };
  }
}

export async function startOutboundCall(params: {
  phone: string;
  contactName?: string;
  leadId?: string;
  caseId?: string;
}): Promise<{ ok: boolean; callId?: string; mode: string; message?: string }> {
  const cleanPhone = params.phone.trim();
  if (!cleanPhone) {
    return { ok: false, mode: state.gatewayMode, message: 'Phone number is required.' };
  }

  state = {
    ...state,
    status: 'connecting',
    remoteNumber: cleanPhone,
    remoteName: params.contactName || cleanPhone,
    startedAt: Date.now(),
    error: undefined,
  };
  notify();

  try {
    const res = await apiPost<{ ok?: boolean; id?: string; callId?: string; mode?: string; message?: string }>(
      '/api/v1/calls',
      {
        phone: cleanPhone,
        contact_name: params.contactName,
        lead_id: params.leadId,
        case_id: params.caseId,
        direction: 'OUTBOUND',
      },
    );
    state = {
      ...state,
      status: 'active',
      activeCallId: res.callId || res.id || `call-${Date.now()}`,
    };
    notify();
    return { ok: true, callId: state.activeCallId, mode: res.mode || state.gatewayMode, message: res.message };
  } catch {
    // Graceful fallback: open tel: dialer on mobile/desktop without failing call log intent
    state = { ...state, status: 'ringing', activeCallId: `local-${Date.now()}` };
    notify();
    if (typeof window !== 'undefined' && /^[\d+\-\s()]+$/.test(cleanPhone)) {
      window.location.href = `tel:${cleanPhone.replace(/\s+/g, '')}`;
    }
    return { ok: true, callId: state.activeCallId, mode: 'tel', message: 'Opened device dialer' };
  }
}

export function togglePbxMute(): void {
  state = { ...state, muted: !state.muted };
  notify();
}

export function endPbxCall(): void {
  state = {
    status: 'idle',
    muted: false,
    gatewayMode: state.gatewayMode,
  };
  notify();
}
