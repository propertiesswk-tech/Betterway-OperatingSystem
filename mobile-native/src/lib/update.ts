import { api, getAppBuildNumber } from './api';
import { getActiveApiBaseUrl, isTrustedApiBaseUrl } from './config';

export interface MobileUpdateStatus {
  ok?: boolean;
  myBuild: number;
  latestBuild: number;
  minSupportedBuild?: number;
  latestVersion?: string;
  currentVersion?: string;
  updateRequired?: boolean;
  needsUpdate: boolean;
  forceUpdate?: boolean;
  /** There is a newer app file. Only the Apps page says so; nobody is asked to install it. */
  newerFile?: boolean;
  downloadUrl: string | null;
  releasePageUrl?: string;
  releaseNotes?: string;
}

export const UPDATE_STATUS_PATH = '/mobile/update-status';

const PLAY_STORE_URL_PREFIX = 'https://play.google.com/store/apps/details?id=com.betterwaymortgages.os';

/** Fetch current Android build status from `GET /api/v1/mobile/update-status`. */
export async function checkMobileUpdateStatus(signal?: AbortSignal): Promise<MobileUpdateStatus> {
  const build = getAppBuildNumber();
  return api<MobileUpdateStatus>(`${UPDATE_STATUS_PATH}?build=${encodeURIComponent(String(build))}`, { signal });
}

/**
 * Only accept https:// update download links from the trusted Betterway OS origin
 * (`https://os.betterwaymortgages.ae/api/public/app/apk`) or the official Google Play Store listing.
 */
export function resolveSafeUpdateUrl(status: MobileUpdateStatus | null | undefined): string | null {
  const fallback = `${getActiveApiBaseUrl()}/api/public/app/apk`;
  const candidates = [status?.downloadUrl, status?.releasePageUrl, fallback];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!/^https:\/\//i.test(trimmed)) continue;
    try {
      const parsed = new URL(trimmed);
      if (isTrustedApiBaseUrl(parsed.origin)) return trimmed;
      if (trimmed.startsWith(PLAY_STORE_URL_PREFIX)) return trimmed;
    } catch {
      /* skip malformed candidate */
    }
  }
  return null;
}
