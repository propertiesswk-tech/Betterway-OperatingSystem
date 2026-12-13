import { readSetting, writeSetting } from '@/lib/office/store';
import { getUserPushState } from '@/lib/notifications/push-dispatch';
import { getLatestMobileRelease, type MobileReleaseInfo } from '@/lib/mobile/release';

/*
 * Which phone app build each person runs. The app sends `X-BW-App-Build` on every request; `/auth/me` records it
 * (only when it changes). The dashboard compares it with the latest release and keeps nagging until they update.
 */

export interface AppBuildRecord {
  build: number;
  version: string;
  platform: 'android';
  seenAt: string;
}

const KEY_PREFIX = 'app_build:';

export function parseAppBuildHeaders(headers: Headers): Omit<AppBuildRecord, 'seenAt'> | null {
  if (headers.get('x-bw-client') !== 'native') return null;
  const build = Number(headers.get('x-bw-app-build'));
  if (!Number.isInteger(build) || build <= 0 || build >= 1_000_000) return null;
  const version = (headers.get('x-bw-app-version') || '').replace(/[^0-9A-Za-z.+-]/g, '').slice(0, 40);
  return { build, version, platform: 'android' };
}

export async function readAppBuild(userId: string): Promise<AppBuildRecord | null> {
  return readSetting<AppBuildRecord | null>(`${KEY_PREFIX}${userId}`, null).catch(() => null);
}

/** Store the reported build when it differs from what we have, or once a day so `seenAt` stays useful. */
export async function recordAppBuild(userId: string, headers: Headers): Promise<void> {
  const reported = parseAppBuildHeaders(headers);
  if (!reported || !userId) return;
  const current = await readAppBuild(userId);
  const stale = !current?.seenAt || Date.now() - Date.parse(current.seenAt) > 24 * 60 * 60 * 1000;
  if (current && current.build === reported.build && current.platform === reported.platform && !stale) return;
  await writeSetting(`${KEY_PREFIX}${userId}`, { ...reported, seenAt: new Date().toISOString() }, userId);
}

export interface UpdateStatus {
  latestBuild: number | null;
  latestVersion: string;
  myBuild: number | null;
  hasApp: boolean;
  needsUpdate: boolean;
  downloadUrl: string | null;
  releasePageUrl: string;
  publishedAt: string;
}

/**
 * needsUpdate: a newer build is published and this person has the app on a phone (a reported build, or a registered
 * phone push device from an install old enough not to report its build) running anything older.
 */
export function computeUpdateStatus(
  release: Pick<MobileReleaseInfo, 'buildNumber' | 'version' | 'assets' | 'releaseUrl' | 'publishedAt'>,
  myBuild: number | null,
  hasPhoneDevice: boolean,
): UpdateStatus {
  const latestBuild = release.buildNumber && release.buildNumber > 0 ? release.buildNumber : null;
  const hasApp = myBuild !== null || hasPhoneDevice;
  const needsUpdate = latestBuild !== null && hasApp && (myBuild === null || myBuild < latestBuild);
  const downloadUrl = release.assets?.androidApk?.url ?? null;
  return {
    latestBuild,
    latestVersion: release.version,
    myBuild,
    hasApp,
    needsUpdate,
    downloadUrl,
    releasePageUrl: release.releaseUrl,
    publishedAt: release.publishedAt,
  };
}

export async function getUpdateStatusForUser(userId: string, headers: Headers): Promise<UpdateStatus> {
  const fromHeaders = parseAppBuildHeaders(headers);
  const [release, stored, push] = await Promise.all([
    getLatestMobileRelease(),
    fromHeaders ? Promise.resolve(null) : readAppBuild(userId),
    getUserPushState(userId).catch(() => ({ devices: [] as Array<{ platform: string }> })),
  ]);
  const myBuild = fromHeaders?.build ?? stored?.build ?? null;
  const hasPhoneDevice = push.devices.some((d) => d.platform === 'android');
  return computeUpdateStatus(release, myBuild, hasPhoneDevice);
}
