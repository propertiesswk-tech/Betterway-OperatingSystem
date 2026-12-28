import * as Device from 'expo-device';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { Platform } from 'react-native';

import { api } from './api';
import { askPermission } from './ask-permission';
import { secure } from './secure';
import type { PhotoTask } from './shared/check-in';

// The app only shows and sends. What counts is decided by the server (src/server/domain/check-in.ts).

const K_PHONE = 'bw.phoneKey';

/** The key this phone was given with its first check-in. It stays in the phone's safe storage and never leaves for a backup. */
async function phoneHeaders(): Promise<Record<string, string>> {
  const key = await secure.get(K_PHONE).catch(() => null);
  return key ? { 'X-BW-Phone': key } : {};
}

export interface LivePhoto {
  photo: string;
  photoToken: string;
}

export async function newPhotoTask(): Promise<PhotoTask> {
  const { task } = await api<{ task: PhotoTask }>('/attendance/photo-task', { headers: await phoneHeaders() });
  if (task.phoneKey) await secure.set(K_PHONE, task.phoneKey);
  return task;
}

/**
 * Is the phone on a Wi-Fi, and which address did the router give it? Only a hint for the server: it learns a new
 * internet address of the office from it when an Owner or the Office Admin checks in there.
 */
async function wifiNow(): Promise<{ wifi: boolean; ip?: string } | undefined> {
  try {
    const { type } = await Network.getNetworkStateAsync();
    return type === Network.NetworkStateType.WIFI ? { wifi: true, ip: await Network.getIpAddressAsync() } : { wifi: false };
  } catch {
    return undefined;
  }
}

/** Sends a check-in or a step of a visit, together with the key and the name of this phone. */
export async function sendWithPhone<T>(path: string, body: Record<string, unknown>): Promise<T> {
  // On the office Wi-Fi no photo is taken, and the key comes with the task for a photo: ask for it once.
  if ((await secure.get(K_PHONE).catch(() => undefined)) === null) await newPhotoTask();
  return api<T>(path, { body: { ...body, phoneName: Device.modelName ?? undefined, network: await wifiNow() }, headers: await phoneHeaders() });
}

export interface LivePlace {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  /** Android says when an app invents the location. */
  mocked?: boolean;
}

const WAIT_MS = 20_000;

/** Where the phone is at this moment. A place it remembers from before is not enough. */
export async function livePlace(ask = true): Promise<LivePlace> {
  const known = await Location.getForegroundPermissionsAsync();
  const perm = known.granted || !known.canAskAgain || !ask ? known : await askPermission(() => Location.requestForegroundPermissionsAsync());
  if (!perm.granted) throw new Error('The location is switched off for this app. Allow it in the phone settings, then try again.');
  const read = () =>
    Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: ask }).catch(() => null),
      new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS)),
    ]);
  const p = ask ? await askPermission(read) : await read();
  if (!p) throw new Error('The phone could not find your location. Switch it on, go near a window or outside, and try again.');
  return {
    latitude: p.coords.latitude,
    longitude: p.coords.longitude,
    accuracy_m: p.coords.accuracy == null ? null : Math.round(p.coords.accuracy),
    ...(Platform.OS === 'android' ? { mocked: Boolean(p.mocked) } : {}),
  };
}
