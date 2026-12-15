import type { CallMedia, CallMediaHandlers, CallRecord, LiveKitJoin } from './types';

/** Web preview: calls run in the Android app only. */
export const callsSupported = false;

export function createCallMedia(_call: CallRecord, _lk: LiveKitJoin, _meId: string, h: CallMediaHandlers): CallMedia {
  return {
    start: async () => h.onState('failed'),
    setMuted: () => {},
    setVideoOff: () => {},
    setSpeaker: () => {},
    flipCamera: () => {},
    stop: async () => {},
  };
}
