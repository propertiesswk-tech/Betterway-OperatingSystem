/** Web preview: no system call UI. */
export const initNativeRing = () => {};
export const nativeRingReady = () => false;
export const setNativeMuteHandler = (_fn: ((muted: boolean) => void) | null) => {};
export const ensureNativeCall = async (_callId: string, _name: string, _video: boolean) => {};
export const nativeConnected = async (_callId: string) => {};
export const nativeFailed = async (_callId: string) => {};
export const endNativeCall = async (_callId: string, _remote: boolean) => {};
export const setNativeSpeaker = (_on: boolean) => {};
export const hasNativeCall = (_callId: string) => false;
export const useVoipTokenSync = (_enabled: boolean) => {};
export const unregisterVoipToken = async () => {};
export const takePendingAnswer = (): string | null => null;
