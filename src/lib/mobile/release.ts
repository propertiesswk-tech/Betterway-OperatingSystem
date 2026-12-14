import { readSetting } from '@/lib/office/store';

/*
 * The latest phone app release (GitHub release `mobile-latest`), as stored by the build workflow's webhook or read
 * from the GitHub API. `buildNumber` is the Android versionCode; the update alert compares it
 * with the build each phone reports.
 */
export const STORE_KEY = 'office:mobile_release_latest';
export const REPO = 'swkpropertiesuae/BETTERWAYOS';
export const RELEASE_TAG = 'mobile-latest';
export const CACHE_TTL_MS = 5 * 60 * 1000;

export interface MobileReleaseAsset {
  name: string;
  url: string;
  sizeBytes?: number;
  updatedAt?: string;
}

export interface MobileReleaseInfo {
  version: string;
  tag: string;
  title: string;
  notes: string;
  publishedAt: string;
  releaseUrl: string;
  commitSha?: string;
  workflowRunUrl?: string;
  /** Android versionCode of this release, when known. */
  buildNumber?: number;
  source: 'webhook' | 'github' | 'fallback';
  assets: {
    androidApk: MobileReleaseAsset | null;
    androidAab: MobileReleaseAsset | null;
  };
  checkedAt: string;
}

export const FALLBACK_RELEASE: MobileReleaseInfo = {
  version: '4.0.0',
  tag: RELEASE_TAG,
  title: 'Betterway Mortgages app v4.0.0 (Android APK/AAB)',
  notes:
    'Native Android app automatically rebuilt and published on every green-tick merge to main.',
  publishedAt: '2026-01-01T00:00:00.000Z',
  releaseUrl: `https://github.com/${REPO}/releases/tag/${RELEASE_TAG}`,
  source: 'fallback',
  assets: {
    androidApk: null,
    androidAab: null,
  },
  checkedAt: new Date(0).toISOString(),
};

let ghCache: { expiresAt: number; data: MobileReleaseInfo | null } = {
  expiresAt: 0,
  data: null,
};

function extractVersion(titleOrName: string): string {
  const m = titleOrName.match(/v?(\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.]+)?)/);
  return m ? m[1] : '4.0.0';
}

/** `build 43` in a release title (the workflow writes it there). */
export function extractBuildNumber(text: string): number | undefined {
  const m = /\bbuild\s+(\d{1,6})\b/i.exec(text || '');
  return m ? Number(m[1]) : undefined;
}

function pickAsset(
  assets: Array<{ name?: string; browser_download_url?: string; size?: number; updated_at?: string }>,
  matcher: (name: string) => boolean,
): MobileReleaseAsset | null {
  const found = assets.find((a) => typeof a.name === 'string' && typeof a.browser_download_url === 'string' && matcher(a.name.toLowerCase()));
  if (!found || !found.name || !found.browser_download_url) return null;
  return {
    name: found.name,
    url: found.browser_download_url,
    sizeBytes: typeof found.size === 'number' ? found.size : undefined,
    updatedAt: typeof found.updated_at === 'string' ? found.updated_at : undefined,
  };
}

export async function fetchGitHubLatestRelease(forceRefresh: boolean): Promise<MobileReleaseInfo | null> {
  if (!forceRefresh && ghCache.data && Date.now() < ghCache.expiresAt) {
    return ghCache.data;
  }
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'BetterwayOS-MobileReleaseChecker/4.1',
    };
    const token = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${RELEASE_TAG}`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return ghCache.data;

    const json = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      created_at?: string;
      target_commitish?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number; updated_at?: string }>;
    };

    const rawAssets = Array.isArray(json.assets) ? json.assets : [];
    const androidApk = pickAsset(rawAssets, (n) => n.endsWith('.apk'));
    const androidAab = pickAsset(rawAssets, (n) => n.endsWith('.aab'));

    // Most recent asset timestamp often updates even when the rolling tag's original published_at does not.
    const timestamps = [
      json.published_at,
      json.created_at,
      androidApk?.updatedAt,
      androidAab?.updatedAt,
    ]
      .filter((t): t is string => Boolean(t))
      .sort();
    const latestTimestamp = timestamps[timestamps.length - 1] || new Date().toISOString();

    const title = json.name || FALLBACK_RELEASE.title;
    const version = extractVersion(androidApk?.name || title);

    const parsed: MobileReleaseInfo = {
      version,
      buildNumber: extractBuildNumber(title),
      tag: json.tag_name || RELEASE_TAG,
      title,
      notes: (json.body || FALLBACK_RELEASE.notes).slice(0, 1200),
      publishedAt: latestTimestamp,
      releaseUrl: json.html_url || FALLBACK_RELEASE.releaseUrl,
      commitSha: json.target_commitish ? String(json.target_commitish).slice(0, 12) : undefined,
      source: 'github',
      assets: { androidApk, androidAab },
      checkedAt: new Date().toISOString(),
    };

    ghCache = { expiresAt: Date.now() + CACHE_TTL_MS, data: parsed };
    return parsed;
  } catch {
    return ghCache.data;
  }
}


export function rememberRelease(release: MobileReleaseInfo): void {
  ghCache = { expiresAt: Date.now() + CACHE_TTL_MS, data: release };
}

/** Webhook record and GitHub release merged: the newest wins, missing files come from the other. */
export async function getLatestMobileRelease(refresh = false): Promise<MobileReleaseInfo> {
  const [stored, live] = await Promise.all([
    readSetting<MobileReleaseInfo | null>(STORE_KEY, null).catch(() => null),
    fetchGitHubLatestRelease(refresh),
  ]);
  if (stored && live) {
    const storedTs = Date.parse(stored.publishedAt || '') || 0;
    const liveTs = Date.parse(live.publishedAt || '') || 0;
    const primary = liveTs >= storedTs ? live : stored;
    const secondary = liveTs >= storedTs ? stored : live;
    return {
      ...secondary,
      ...primary,
      buildNumber: primary.buildNumber ?? secondary.buildNumber,
      assets: {
        androidApk: primary.assets?.androidApk ?? secondary.assets?.androidApk ?? null,
        androidAab: primary.assets?.androidAab ?? secondary.assets?.androidAab ?? null,
      },
      checkedAt: new Date().toISOString(),
    };
  }
  if (live) return live;
  if (stored) return { ...stored, checkedAt: new Date().toISOString() };
  return FALLBACK_RELEASE;
}
