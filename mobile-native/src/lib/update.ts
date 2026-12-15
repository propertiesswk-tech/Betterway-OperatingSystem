import { api, getAppBuildNumber } from './api';
import { getActiveApiBaseUrl } from './config';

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
  downloadUrl: string | null;
  releasePageUrl?: string;
  releaseNotes?: string;
}

export const UPDATE_STATUS_PATH = '/mobile/update-status';

/** Fetch current Android build status from `GET /api/v1/mobile/update-status`. */
export async function checkMobileUpdateStatus(signal?: AbortSignal): Promise<MobileUpdateStatus> {
  const build = getAppBuildNumber();
  return api<MobileUpdateStatus>(`${UPDATE_STATUS_PATH}?build=${encodeURIComponent(String(build))}`, { signal });
}

/** Only accept https:// update download links from trusted origins (or the active Betterway OS server). */
export function resolveSafeUpdateUrl(status: MobileUpdateStatus | null | undefined): string | null {
  const candidate = status?.downloadUrl || status?.releasePageUrl || `${getActiveApiBaseUrl()}/api/app/download`;
  const trimmed = candidate.trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : null;
}
