export type CallStatus = 'ringing' | 'accepted' | 'declined' | 'missed' | 'cancelled' | 'ended';

export interface CallRecord {
  id: string;
  roomId: string;
  video: boolean;
  callerId: string;
  callerName: string;
  calleeId: string;
  calleeName: string;
  status: CallStatus;
  createdAt: string;
  answeredAt?: string;
  endedAt?: string;
  group?: {
    channel: string;
    title: string;
    invitees: { id: string; name: string; invitedAt?: string }[];
    joined: string[];
    declined: string[];
  };
}

/** Someone else connected to the call. `streamUrl` is set while their camera is on. */
export interface CallPeer {
  peerId: string;
  userId: string;
  name: string;
  streamUrl: string | null;
  connected: boolean;
}

/** Where and how this member joins the call's LiveKit room (from GET /calls?id). */
export interface LiveKitJoin {
  url: string;
  token: string;
}

export type MediaState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export interface CallMediaHandlers {
  onState: (s: MediaState) => void;
  onLocalStream: (streamUrl: string | null) => void;
  onPeers: (peers: CallPeer[]) => void;
}

export interface CallMedia {
  start(): Promise<void>;
  setMuted(muted: boolean): void;
  setVideoOff(off: boolean): void;
  setSpeaker(on: boolean): void;
  flipCamera(): void;
  stop(): Promise<void>;
}

export const isTerminalCall = (s: CallStatus) => s !== 'ringing' && s !== 'accepted';
