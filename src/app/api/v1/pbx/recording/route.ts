import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { zadarmaApi } from '@/lib/zadarma/client';
import { listZadarmaCdrs, resolveZadarmaCredentials } from '@/lib/zadarma/store';
import {
  buildVaultPhoneIndex,
  canUserAccessVaultLead,
  isVaultPrivilegedUser,
  matchPhoneInVaultIndex,
} from '@/lib/vault/lead-vault';

/**
 * GET /api/v1/pbx/recording?call_id=... | ?pbx_call_id=...
 * Requests a fresh playable MP3 recording URL from Cloud PBX.
 * Enforces Confidential Lead Vault authorization before releasing any recording URL.
 */
export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;

  const url = new URL(req.url);
  const callId = (url.searchParams.get('call_id') || '').trim();
  const pbxCallId = (url.searchParams.get('pbx_call_id') || '').trim();
  const stream = url.searchParams.get('stream') === '1';

  if (!callId && !pbxCallId) {
    return NextResponse.json({ error: 'call_id or pbx_call_id is required.' }, { status: 400 });
  }

  // Enforce fail-closed Lead Vault + ownership check on CDR before exposing or streaming any recording
  const privileged = isVaultPrivilegedUser(auth.user);
  const isSupervisor =
    privileged || auth.user.role === 'TEAM_MANAGER' || auth.user.role === 'OPERATIONS_MANAGER';
  if (!privileged) {
    const [cdrs, vaultIdx] = await Promise.all([listZadarmaCdrs(500), buildVaultPhoneIndex()]);
    const cdr = cdrs.find(
      // Both ids, when sent, must name the same call: otherwise an allowed id could unlock another call's recording.
      (c) => (!pbxCallId || c.pbxCallId === pbxCallId) && (!callId || c.callIdWithRec === callId),
    );
    if (!cdr) {
      return NextResponse.json(
        { error: 'FORBIDDEN: Call recording record not found or restricted.' },
        { status: 403 },
      );
    }
    const vMatch =
      (cdr.vaultId ? vaultIdx.byId.get(cdr.vaultId.toUpperCase()) ?? null : null) ||
      matchPhoneInVaultIndex(vaultIdx, cdr.remoteNumber) ||
      matchPhoneInVaultIndex(vaultIdx, cdr.callerNumber) ||
      matchPhoneInVaultIndex(vaultIdx, cdr.destinationNumber);
    if (vMatch && !canUserAccessVaultLead(vMatch, auth.user)) {
      return NextResponse.json(
        { error: 'FORBIDDEN: This call recording belongs to a restricted Vault Lead.' },
        { status: 403 },
      );
    }
    if (!isSupervisor && cdr.staffUserId !== auth.user.id && !(vMatch && canUserAccessVaultLead(vMatch, auth.user))) {
      return NextResponse.json(
        { error: 'FORBIDDEN: You can only listen to recordings of your own calls.' },
        { status: 403 },
      );
    }
  }

  const { creds } = await resolveZadarmaCredentials();
  if (!creds) {
    return NextResponse.json(
      { ok: false, error: 'Cloud PBX API credentials are not configured.' },
      { status: 503 },
    );
  }

  try {
    const rec = await zadarmaApi.requestCallRecording(creds, {
      callId: callId || undefined,
      pbxCallId: pbxCallId || undefined,
      lifetime: 3600,
    });
    const upstreamLink = rec.link || rec.links?.[0] || null;
    if (!upstreamLink || !/^https:\/\//i.test(upstreamLink)) {
      return NextResponse.json(
        { ok: false, error: 'No recording file is available for this call.' },
        { status: 404 },
      );
    }

    if (stream) {
      const range = req.headers.get('range');
      const upstreamRes = await fetch(upstreamLink, {
        cache: 'no-store',
        redirect: 'error',
        headers: range ? { Range: range } : undefined,
      });
      if ((!upstreamRes.ok && upstreamRes.status !== 206) || !upstreamRes.body) {
        return NextResponse.json(
          { ok: false, error: 'Unable to stream call recording audio.' },
          { status: 502 },
        );
      }
      const upstreamType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
      const contentType = upstreamType.startsWith('audio/') ? upstreamType : 'audio/mpeg';
      const contentLength = upstreamRes.headers.get('content-length');
      const headers: Record<string, string> = {
        'Content-Type': contentType,
        'Content-Disposition': 'inline; filename="betterway-call-recording.mp3"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes',
      };
      if (contentLength) headers['Content-Length'] = contentLength;
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) headers['Content-Range'] = contentRange;
      return new NextResponse(upstreamRes.body, { status: upstreamRes.status === 206 ? 206 : 200, headers });
    }

    // Always return a same-origin proxied URL so neither upstream hostnames nor phone digits in filenames ever reach the client.
    const qs = new URLSearchParams();
    if (callId) qs.set('call_id', callId);
    if (pbxCallId) qs.set('pbx_call_id', pbxCallId);
    qs.set('stream', '1');
    const proxiedUrl = `/api/v1/pbx/recording?${qs.toString()}`;

    return NextResponse.json(
      { ok: true, link: proxiedUrl, links: [proxiedUrl], proxied: true, expiresAt: rec.lifetime_till ?? null },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch call recording.';
    return NextResponse.json(
      { ok: false, error: msg.replace(/zadarma/gi, 'Cloud PBX') },
      { status: 400 },
    );
  }
}
