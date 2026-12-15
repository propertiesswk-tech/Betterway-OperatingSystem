import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

import { createScreenSecureController } from '../../src/lib/screen-secure';

/**
 * Betterway Inside's always-on Android connection (see android/.../BwLiveService.kt) plus
 * ref-counted FLAG_SECURE protection for the Client Privacy Vault. On web or Expo Go without
 * native code, every method is a safe no-op so the app still runs cleanly.
 */
export interface StartOptions {
  baseUrls: string[];
  token: string;
  userId: number;
  headers: Record<string, string>;
  pushToken?: string | null;
}

interface BwLiveNative {
  start(opts: StartOptions): boolean;
  stop(): void;
  isRunning(): boolean;
  isConnected(): boolean;
  ensureChannels(): void;
  setActiveThread(threadId: number): void;
  clearThread(threadId: number): void;
  setOngoingCall(callId: string, title: string, video: boolean): void;
  cancelCallAlert(callId: string): void;
  setScreenSecure(enabled: boolean): void;
  acquireScreenSecure(): number;
  releaseScreenSecure(): number;
  resetScreenSecure(): void;
  batteryUnrestricted(): boolean;
  openBatterySettings(): void;
  canUseFullScreen(): boolean;
  openFullScreenSettings(): void;
  openNotificationSettings(): void;
  startRingtone(): void;
  stopRingtone(): void;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<BwLiveNative>('BwLive') : null;

const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return native ? fn() : fallback;
  } catch {
    return fallback;
  }
};

const screenSecure = createScreenSecureController((enabled) => {
  safe(() => native!.setScreenSecure(enabled), undefined);
});

export const BwLive = {
  available: Boolean(native),
  start: (opts: StartOptions) => safe(() => native!.start(opts), false),
  stop: () => {
    screenSecure.reset();
    safe(() => native!.resetScreenSecure(), undefined);
    return safe(() => native!.stop(), undefined);
  },
  isRunning: () => safe(() => native!.isRunning(), false),
  isConnected: () => safe(() => native!.isConnected(), false),
  ensureChannels: () => safe(() => native!.ensureChannels(), undefined),
  setActiveThread: (threadId: number | null) => safe(() => native!.setActiveThread(threadId ?? 0), undefined),
  clearThread: (threadId: number) => safe(() => native!.clearThread(threadId), undefined),
  setOngoingCall: (callId: string | null, title = '', video = false) =>
    safe(() => native!.setOngoingCall(callId ?? '', title, video), undefined),
  cancelCallAlert: (callId: string) => safe(() => native!.cancelCallAlert(callId), undefined),
  setScreenSecure: (enabled: boolean) => safe(() => native!.setScreenSecure(enabled), undefined),
  acquireScreenSecure: () => screenSecure.acquire(),
  releaseScreenSecure: () => screenSecure.release(),
  resetScreenSecure: () => {
    screenSecure.reset();
    safe(() => native!.resetScreenSecure(), undefined);
  },
  batteryUnrestricted: () => safe(() => native!.batteryUnrestricted(), true),
  openBatterySettings: () => safe(() => native!.openBatterySettings(), undefined),
  canUseFullScreen: () => safe(() => native!.canUseFullScreen(), true),
  openFullScreenSettings: () => safe(() => native!.openFullScreenSettings(), undefined),
  openNotificationSettings: () => safe(() => native!.openNotificationSettings(), undefined),
  startRingtone: () => safe(() => native!.startRingtone(), undefined),
  stopRingtone: () => safe(() => native!.stopRingtone(), undefined),
};
