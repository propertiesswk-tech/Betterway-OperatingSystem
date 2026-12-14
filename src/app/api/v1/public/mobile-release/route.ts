import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { genericError } from '@/lib/security/guards';
import { getCurrentSessionUser } from '@/lib/auth/session';
import { readSetting, writeSetting } from '@/lib/office/store';
import {
  extractBuildNumber,
  FALLBACK_RELEASE,
  getLatestMobileRelease,
  rememberRelease,
  RELEASE_TAG,
  REPO,
  STORE_KEY,
  type MobileReleaseAsset,
  type MobileReleaseInfo,
} from '@/lib/mobile/release';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { checkRateLimit, clampString, extractTrustedClientIp, timingSafeStringEqual } from '@/lib/security/guards';

/**
 * GET /api/v1/public/mobile-release
 * Returns the latest published Betterway Android APK/AAB release info.
 * Combines the webhook-persisted DB record (`office:mobile_release_latest`) with live GitHub Release metadata.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const release = await getLatestMobileRelease(
      url.searchParams.get('refresh') === '1' && Boolean(await getCurrentSessionUser()),
    );
    return NextResponse.json({
      ok: true,
      release,
      repoUrl: `https://github.com/${REPO}`,
      releasesPageUrl: `https://github.com/${REPO}/releases/tag/${RELEASE_TAG}`,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: genericError(err, 'Unable to check mobile release') },
      { status: 500 },
    );
  }
}

/**
 * POST /api/v1/public/mobile-release
 * Called by GitHub Actions (`mobile-android.yml`) whenever a new Android APK/AAB is published
 * after a green-tick merge to `main`, or manually by an authenticated Owner to re-broadcast an update notice.
 * Persists the latest release metadata and creates an in-OS notification for every active Betterway OS user.
 */
function isAllowedGitHubReleaseUrl(candidate: string): boolean {
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'github.com') {
      return u.pathname.toLowerCase().startsWith(`/${REPO.toLowerCase()}/`);
    }
    return host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const clientIp = extractTrustedClientIp(req);
    const rate = checkRateLimit(`mobile-release-post:${clientIp}`, 15, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
    }

    const rawText = await req.text();
    if (rawText.length > 64 * 1024) {
      return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
    }

    const sessionUser = await getCurrentSessionUser();
    const isOwnerSession = sessionUser?.role === 'OWNER';

    if (!isOwnerSession) {
      const secret = process.env.BW_CMS_REVALIDATE_SECRET?.trim() || process.env.BW_INTAKE_HMAC_SECRET?.trim();
      const sigHeader = req.headers.get('x-betterway-signature');
      if (!secret) {
        return NextResponse.json(
          { error: 'MOBILE_RELEASE_WEBHOOK_UNCONFIGURED: Owner session or signing secret required.' },
          { status: 503 },
        );
      }
      if (!sigHeader) {
        return NextResponse.json({ error: 'Missing x-betterway-signature HMAC header' }, { status: 401 });
      }
      const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawText).digest('hex')}`;
      if (!timingSafeStringEqual(sigHeader, expected)) {
        return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
      }
    }

    const b = JSON.parse(rawText || '{}') as Record<string, unknown>;
    const version = clampString(b.version ?? '4.0.0', 40) || '4.0.0';
    const rawBuild = Number(b.buildNumber);
    const buildNumber = Number.isInteger(rawBuild) && rawBuild > 0 && rawBuild < 1_000_000 ? rawBuild : extractBuildNumber(String(b.title ?? ''));
    const tag = clampString(b.tag ?? RELEASE_TAG, 60) || RELEASE_TAG;
    const title = clampString(b.title ?? `Betterway Mortgages app v${version} (Android APK/AAB)`, 180);
    const notes = clampString(b.notes ?? FALLBACK_RELEASE.notes, 1200);
    const publishedAt = clampString(b.publishedAt ?? new Date().toISOString(), 60) || new Date().toISOString();
    const rawReleaseUrl = clampString(b.releaseUrl ?? FALLBACK_RELEASE.releaseUrl, 400);
    const releaseUrl = isAllowedGitHubReleaseUrl(rawReleaseUrl) ? rawReleaseUrl : FALLBACK_RELEASE.releaseUrl;
    const commitSha = b.commitSha ? clampString(b.commitSha, 40) : undefined;
    const rawWorkflowUrl = b.workflowRunUrl ? clampString(b.workflowRunUrl, 400) : '';
    const workflowRunUrl = rawWorkflowUrl && isAllowedGitHubReleaseUrl(rawWorkflowUrl) ? rawWorkflowUrl : undefined;

    const rawAssets = (b.assets && typeof b.assets === 'object' ? b.assets : {}) as Record<string, unknown>;
    const parseAsset = (v: unknown): MobileReleaseAsset | null => {
      if (!v || typeof v !== 'object') return null;
      const obj = v as Record<string, unknown>;
      const url = clampString(obj.url ?? '', 500);
      const name = clampString(obj.name ?? '', 180);
      if (!url || !name || !isAllowedGitHubReleaseUrl(url)) return null;
      return {
        name,
        url,
        sizeBytes: typeof obj.sizeBytes === 'number' ? obj.sizeBytes : undefined,
        updatedAt: publishedAt,
      };
    };

    const existing = await readSetting<MobileReleaseInfo | null>(STORE_KEY, null);
    const release: MobileReleaseInfo = {
      version,
      buildNumber,
      tag,
      title,
      notes,
      publishedAt,
      releaseUrl,
      commitSha,
      workflowRunUrl,
      source: 'webhook',
      assets: {
        androidApk: parseAsset(rawAssets.androidApk) ?? existing?.assets?.androidApk ?? null,
        androidAab: parseAsset(rawAssets.androidAab) ?? existing?.assets?.androidAab ?? null,
      },
      checkedAt: new Date().toISOString(),
    };

    await writeSetting(STORE_KEY, release, sessionUser?.id ?? 'SYSTEM');
    rememberRelease(release);

    // Notify all active OS users inside the in-OS notification bell as well.
    let notifiedUsers = 0;
    try {
      const db = await getSupabaseAdmin();
      const { data: activeUsers } = await db
        .from('users')
        .select('id')
        .eq('active', true);

      const userIds: string[] = (activeUsers ?? [])
        .map((u: { id?: string }) => u.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
      if (userIds.length > 0) {
        const availablePlatforms = 'Android';

        await db.from('notifications').insert(
          userIds.map((uid: string) => ({
            recipient_user_id: uid,
            severity: 'info',
            title: `Mobile App Update Ready: v${release.version}`,
            body: `A new Betterway Mortgages ${availablePlatforms} build was published after a verified merge. Open Mobile Apps to download & update.`,
            href: '/os/utilities?tab=mobile',
          })),
        );
        notifiedUsers = userIds.length;
      }
    } catch {
      // Non-fatal if DB notification table is unavailable in offline test runs
    }

    return NextResponse.json({
      ok: true,
      release,
      notifiedUsers,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: genericError(err, 'Unable to save mobile release notification') },
      { status: 500 },
    );
  }
}
