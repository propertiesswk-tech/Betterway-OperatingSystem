import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { BwLive } from '../../modules/bw-live';
import { api, clientHeaders, getAuthToken } from './api';
import { getApiBaseUrlCandidates } from './config';
import { secure } from './secure';

const K_FCM = 'bw.inside.fcmToken';

/** Creates Android notification channels for Betterway Inside messages, calls, and vault alerts. */
export function ensureChannels() {
  if (Platform.OS === 'android') BwLive.ensureChannels();
}

async function notificationsAllowed(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * Enables instant delivery:
 * 1. Requests notification permission once.
 * 2. Registers Android FCM backup token at `POST /api/push/subscribe` when Firebase is present.
 * 3. Starts the native `BwLiveService` foreground SSE connection.
 */
export async function registerForPush(userId: number): Promise<boolean> {
  if (Platform.OS === 'web' || !Device.isDevice) return false;
  ensureChannels();
  const allowed = await notificationsAllowed().catch(() => false);
  let pushToken: string | null = null;
  try {
    const dev = await Notifications.getDevicePushTokenAsync();
    if (dev.type === 'android' && typeof dev.data === 'string' && dev.data) {
      await api('/api/push/subscribe', { method: 'POST', body: { channel: 'fcm', token: dev.data } });
      await secure.set(K_FCM, dev.data).catch(() => {});
      pushToken = dev.data;
    }
  } catch {
    /* Firebase not bundled in this build; BwLiveService carries live delivery */
  }
  startBackgroundConnection(userId, pushToken);
  return allowed;
}

export function startBackgroundConnection(userId: number, pushToken?: string | null) {
  const token = getAuthToken();
  if (!token || !BwLive.available) return;
  BwLive.start({
    baseUrls: getApiBaseUrlCandidates(),
    token,
    userId,
    headers: clientHeaders(),
    pushToken: pushToken ?? null,
  });
}

/** Stops native SSE service and deactivates FCM token at `DELETE /api/push/subscribe` before sign-out. */
export async function unregisterPush(): Promise<void> {
  if (Platform.OS === 'web') return;
  BwLive.stop();
  try {
    const fcm = await secure.get(K_FCM).catch(() => null);
    if (fcm) {
      await api('/api/push/subscribe', { method: 'DELETE', body: { token: fcm } }).catch(() => {});
      await secure.del(K_FCM);
    }
  } catch {
    /* sign-out must never block on push teardown */
  }
}

export async function setBadge(n: number) {
  if (Platform.OS === 'web') return;
  await Notifications.setBadgeCountAsync(Math.max(0, n)).catch(() => {});
}

export interface DeliveryHealth {
  notifications: boolean;
  background: boolean;
  fullScreenCalls: boolean;
  liveRunning: boolean;
}

export async function deliveryHealth(): Promise<DeliveryHealth> {
  const perm = Platform.OS === 'web' ? { granted: false } : await Notifications.getPermissionsAsync().catch(() => ({ granted: false }));
  return {
    notifications: perm.granted,
    background: BwLive.batteryUnrestricted(),
    fullScreenCalls: BwLive.canUseFullScreen(),
    liveRunning: BwLive.isRunning(),
  };
}
