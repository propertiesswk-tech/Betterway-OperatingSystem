import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { attachSessionCookie, getCurrentSessionUser, signSessionForSessionUser } from '@/lib/auth/session';
import { toSessionUser } from '@/lib/domain/staff';
import { logAudit } from '@/lib/auth/approvals';
import { deleteSetting, listSettings, readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { recordScreenTimeEvent } from '@/lib/attendance/screen-time';
import { todayDubaiIso } from '@/lib/pipeline/service';
import { checkRateLimit, extractTrustedClientIp, timingSafeStringEqual } from '@/lib/security/guards';

export type QrChallengeStatus = 'pending' | 'scanned' | 'confirmed' | 'expired';

interface QrChallengeRecord {
  challengeId: string;
  secretCode: string;
  /** Separate secret held only by the requesting desktop browser (never encoded in the QR code). */
  pollSecret?: string;
  /** 4-digit code shown on the computer screen; the phone user must type it to approve a sign-in. */
  matchCode?: string;
  /** Bound user id for 'unlock' challenges so another account cannot approve or redeem them. */
  expectedUserId?: string;
  purpose: 'signin' | 'unlock';
  status: QrChallengeStatus;
  deviceLabel: string;
  createdAt: string;
  expiresAt: string;
  approvedUserId?: string;
  approvedUserName?: string;
  approvedUserEmail?: string;
  consumed?: boolean;
}

const KEY_PREFIX = 'auth:qr_challenge:';
const QR_POLL_COOKIE = 'bw_qr_poll';
const TTL_SECONDS = 120;
const NO_STORE = { 'Cache-Control': 'private, no-store' };
const CHALLENGE_ID_RE = /^qr_[a-zA-Z0-9_-]{8,50}$/;

const keyFor = (id: string) => `${KEY_PREFIX}${id.replace(/[^\w-]/g, '').slice(0, 64)}`;

async function pruneExpiredQrChallenges(): Promise<void> {
  try {
    const all = await listSettings<QrChallengeRecord>(KEY_PREFIX, 100);
    const nowMs = Date.now();
    const expiredKeys = Object.entries(all)
      .filter(([, rec]) => !rec || !rec.expiresAt || new Date(rec.expiresAt).getTime() <= nowMs || rec.consumed)
      .map(([suffix]) => `${KEY_PREFIX}${suffix}`)
      .slice(0, 30);
    if (expiredKeys.length > 0) {
      await Promise.allSettled(expiredKeys.map((k) => deleteSetting(k)));
    }
  } catch {
    /* opportunistic cleanup */
  }
}

function extractQrPollSecret(req: Request, challengeId: string): string {
  const hdr = req.headers.get('x-qr-poll-secret')?.trim();
  if (hdr) return hdr;
  const cookieHeader = req.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === QR_POLL_COOKIE) {
      try {
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        const prefix = `${challengeId}:`;
        if (val.startsWith(prefix)) return val.slice(prefix.length);
      } catch {
        return '';
      }
    }
  }
  return '';
}

function getOrigin(req: Request): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl && /^https?:\/\//.test(envUrl)) return envUrl.replace(/\/$/, '');
  if (process.env.BW_TRUST_CLOUDFLARE === 'true' || process.env.BW_TRUST_PROXY === 'true') {
    const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    if (fwdHost && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(fwdHost)) {
      const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
      const proto = fwdProto === 'http' || fwdProto === 'https' ? fwdProto : 'https';
      return `${proto}://${fwdHost}`;
    }
  }
  try {
    return new URL(req.url).origin;
  } catch {
    return 'https://os.betterwaymortgages.ae';
  }
}

export async function GET(req: Request) {
  const clientIp = extractTrustedClientIp(req);
  const pollRate = checkRateLimit(`qr-poll:${clientIp}`, 120, 60_000);
  if (!pollRate.allowed) {
    return NextResponse.json(
      { error: 'Too many QR poll requests.' },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(pollRate.retryAfterSec) } },
    );
  }

  const challengeId = new URL(req.url).searchParams.get('challengeId')?.trim() || '';
  if (!challengeId || !CHALLENGE_ID_RE.test(challengeId)) {
    return NextResponse.json({ error: 'Invalid challengeId' }, { status: 400, headers: NO_STORE });
  }

  const rec = await readSetting<QrChallengeRecord | null>(keyFor(challengeId), null);
  if (!rec) {
    return NextResponse.json({ status: 'expired' as QrChallengeStatus }, { headers: NO_STORE });
  }

  // Enforce strict expiration even after confirmation so stale QR tokens can never be redeemed late
  if (new Date(rec.expiresAt).getTime() <= Date.now()) {
    return NextResponse.json({ status: 'expired' as QrChallengeStatus, expiresAt: rec.expiresAt }, { headers: NO_STORE });
  }

  // Only the browser that created this QR challenge may poll its status or redeem the session cookie.
  if (rec.pollSecret) {
    const providedPollSecret = extractQrPollSecret(req, challengeId);
    if (!providedPollSecret || !timingSafeStringEqual(providedPollSecret, rec.pollSecret)) {
      return NextResponse.json({ error: 'Unauthorized QR poll.' }, { status: 403, headers: NO_STORE });
    }
  }

  if (rec.status === 'confirmed' && rec.approvedUserId && !rec.consumed) {
    return withSharedLock(`qr_consume_${challengeId}`, async () => {
      const fresh = await readSetting<QrChallengeRecord | null>(keyFor(challengeId), null);
      if (!fresh || fresh.consumed || !fresh.approvedUserId || new Date(fresh.expiresAt).getTime() <= Date.now()) {
        return NextResponse.json({ status: 'expired' as QrChallengeStatus }, { headers: NO_STORE });
      }
      const db = await getSupabaseAdmin();
      const { data: userRow } = await db
        .from('users')
        .select('id,emp_code,slug,name,name_ar,email,phone,role,tier,designation,department,avatar_url,portrait_url,initials,active')
        .eq('id', fresh.approvedUserId)
        .eq('active', true)
        .maybeSingle();

      if (!userRow) {
        return NextResponse.json({ status: 'expired' as QrChallengeStatus }, { headers: NO_STORE });
      }

      const sessionUser = toSessionUser(userRow);
      // An unlock must belong to the account that is already signed in on this workstation;
      // otherwise a QR approved by someone else could swap the active session.
      if (fresh.purpose === 'unlock') {
        const current = await getCurrentSessionUser().catch(() => null);
        if (!current || current.id !== sessionUser.id || (fresh.expectedUserId && fresh.expectedUserId !== sessionUser.id)) {
          return NextResponse.json(
            { error: 'This QR belongs to a different account.', status: 'expired' as QrChallengeStatus },
            { status: 403, headers: NO_STORE },
          );
        }
      }
      await writeSetting(keyFor(challengeId), { ...fresh, consumed: true }, sessionUser.id);

      // Log OS workstation screen-time check-in or unlock (physical attendance requires verified Reception QR / Hikvision / GPS)
      await recordScreenTimeEvent(sessionUser, {
        kind: fresh.purpose === 'unlock' ? 'unlock' : 'checkin',
        method: 'qr',
        deviceLabel: fresh.deviceLabel,
      }).catch(() => {});

      await logAudit(sessionUser, 'users', sessionUser.id, fresh.purpose === 'unlock' ? 'QR_OS_UNLOCK' : 'QR_OS_SIGNIN', {
        challengeId,
        deviceLabel: fresh.deviceLabel,
        dateDubai: todayDubaiIso(),
      }).catch(() => {});

      const token = await signSessionForSessionUser(sessionUser);
      const res = NextResponse.json(
        {
          ok: true,
          status: 'confirmed' as QrChallengeStatus,
          purpose: fresh.purpose,
          user: sessionUser,
        },
        { headers: NO_STORE },
      );
      res.cookies.delete(QR_POLL_COOKIE);
      return attachSessionCookie(res, token);
    });
  }

  return NextResponse.json(
    {
      status: rec.status,
      purpose: rec.purpose,
      expiresAt: rec.expiresAt,
      approvedUserName: rec.approvedUserName,
    },
    { headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  try {
    const clientIp = extractTrustedClientIp(req);
    const rate = checkRateLimit(`qr-session:${clientIp}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many QR requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      purpose?: 'signin' | 'unlock';
      deviceLabel?: string;
      challengeId?: string;
      secretCode?: string;
      step?: 'scanned' | 'confirmed';
      matchCode?: string;
    };
    const action = body.action || 'create';

    if (action === 'create') {
      const purpose: 'signin' | 'unlock' = body.purpose === 'unlock' ? 'unlock' : 'signin';
      let expectedUserId: string | undefined;
      if (purpose === 'unlock') {
        const current = await getCurrentSessionUser().catch(() => null);
        if (!current) {
          return NextResponse.json({ error: 'Sign in required to create an unlock QR.' }, { status: 401, headers: NO_STORE });
        }
        expectedUserId = current.id;
      }
      const challengeId = `qr_${crypto.randomBytes(12).toString('hex')}`;
      const secretCode = crypto.randomBytes(16).toString('hex');
      const pollSecret = crypto.randomBytes(16).toString('hex');
      const matchCode = String(crypto.randomInt(0, 10_000)).padStart(4, '0');
      const now = Date.now();
      const expiresAt = new Date(now + TTL_SECONDS * 1000).toISOString();
      const deviceLabel = String(body.deviceLabel || 'Betterway Desktop OS').slice(0, 80);
      const approveUrl = `${getOrigin(req)}/os/qr-approve?c=${encodeURIComponent(challengeId)}&k=${encodeURIComponent(secretCode)}`;

      const qrDataUrl = await QRCode.toDataURL(approveUrl, {
        width: 240,
        margin: 1,
        color: {
          dark: '#095E4A',
          light: '#FFFFFF',
        },
      });

      const rec: QrChallengeRecord = {
        challengeId,
        secretCode,
        pollSecret,
        matchCode,
        expectedUserId,
        purpose,
        status: 'pending',
        deviceLabel,
        createdAt: new Date(now).toISOString(),
        expiresAt,
      };
      await writeSetting(keyFor(challengeId), rec, 'SYSTEM-QR');
      await pruneExpiredQrChallenges();

      const res = NextResponse.json(
        {
          ok: true,
          challengeId,
          pollSecret,
          matchCode,
          purpose,
          status: 'pending' as QrChallengeStatus,
          qrDataUrl,
          approveUrl,
          expiresAt,
          ttlSeconds: TTL_SECONDS,
        },
        { headers: NO_STORE },
      );
      res.cookies.set(QR_POLL_COOKIE, `${challengeId}:${pollSecret}`, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/api/v1/auth/qr-session',
        maxAge: TTL_SECONDS,
      });
      return res;
    }

    if (action === 'approve') {
      const user = await getCurrentSessionUser();
      if (!user) {
        return NextResponse.json({ error: 'Sign in on your mobile device first to approve a QR check-in.' }, { status: 401 });
      }
      const challengeId = String(body.challengeId || '').trim();
      const secretCode = String(body.secretCode || '').trim();
      const step: 'scanned' | 'confirmed' = body.step === 'scanned' ? 'scanned' : 'confirmed';
      if (!challengeId || !CHALLENGE_ID_RE.test(challengeId)) {
        return NextResponse.json({ error: 'Invalid challengeId.' }, { status: 400 });
      }
      return withSharedLock(`qr_consume_${challengeId}`, async () => {
        const rec = await readSetting<QrChallengeRecord | null>(keyFor(challengeId), null);
        if (!rec) return NextResponse.json({ error: 'QR session not found or expired.' }, { status: 404 });
        if (rec.consumed || new Date(rec.expiresAt).getTime() <= Date.now()) {
          return NextResponse.json({ error: 'QR code expired. Refresh and scan again.' }, { status: 410 });
        }
        if (!secretCode || !timingSafeStringEqual(secretCode, rec.secretCode)) {
          return NextResponse.json({ error: 'Invalid QR verification code.' }, { status: 403 });
        }
        if (rec.expectedUserId && rec.expectedUserId !== user.id) {
          return NextResponse.json({ error: 'This unlock QR belongs to a different signed-in staff account.' }, { status: 403 });
        }

        if (step === 'confirmed' && rec.purpose === 'signin' && rec.matchCode) {
          const typed = String(body.matchCode || '').trim();
          if (!typed || !timingSafeStringEqual(typed, rec.matchCode)) {
            return NextResponse.json({ error: 'Type the 4-digit code shown on the computer screen to approve this sign-in.' }, { status: 400 });
          }
        }

        // Once approved, the QR is final: no second scan, no downgrade to "scanned", and no second account may take it over.
        if (rec.status === 'confirmed') {
          return NextResponse.json({ error: 'This QR was already approved.' }, { status: 409 });
        }
        if (rec.approvedUserId && rec.approvedUserId !== user.id) {
          return NextResponse.json({ error: 'This QR is already being approved by another account.' }, { status: 409 });
        }

        const updated: QrChallengeRecord = {
          ...rec,
          status: step,
          approvedUserId: user.id,
          approvedUserName: user.name,
          approvedUserEmail: user.email,
        };
        await writeSetting(keyFor(challengeId), updated, user.id);

        return NextResponse.json({
          ok: true,
          status: updated.status,
          purpose: updated.purpose,
          approvedBy: user.name,
        });
      });
    }

    return NextResponse.json({ error: 'Unknown QR session action.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Unable to process QR session.' }, { status: 500 });
  }
}
