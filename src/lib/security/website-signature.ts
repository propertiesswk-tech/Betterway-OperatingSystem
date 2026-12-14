import crypto from 'node:crypto';
import { timingSafeStringEqual } from '@/lib/security/guards';

/**
 * Verifies the `x-betterway-signature: sha256=<hex>` header the public website adds to every server-to-server call
 * (BW_INTAKE_HMAC_SECRET is shared by both apps). Fails closed in production when the secret is missing.
 */
export function verifyWebsiteSignature(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader?: string | null,
): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.BW_INTAKE_HMAC_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      return { ok: false, status: 503, error: 'INTAKE_UNCONFIGURED: Webhook signing secret not provisioned.' };
    }
    return { ok: true };
  }
  if (!signatureHeader) return { ok: false, status: 401, error: 'Missing x-betterway-signature HMAC header' };
  const tsRaw = timestampHeader?.trim() || '';
  // Turn this on only after the website sends x-betterway-timestamp; it stops a captured request being replayed later.
  if (!tsRaw && process.env.BW_REQUIRE_SIGNATURE_TIMESTAMP === 'true') {
    return { ok: false, status: 401, error: 'Missing x-betterway-timestamp header' };
  }
  if (tsRaw) {
    const tsNum = Number(tsRaw);
    const tsMs = Number.isFinite(tsNum) ? (tsNum < 1e12 ? tsNum * 1000 : tsNum) : Date.parse(tsRaw);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60_000) {
      return { ok: false, status: 401, error: 'Stale or invalid x-betterway-timestamp header' };
    }
    const expectedTs = `sha256=${crypto.createHmac('sha256', secret).update(`${tsRaw}.${rawBody}`).digest('hex')}`;
    if (timingSafeStringEqual(signatureHeader, expectedTs)) return { ok: true };
  }
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  if (!timingSafeStringEqual(signatureHeader, expected)) return { ok: false, status: 401, error: 'Invalid HMAC signature' };
  return { ok: true };
}
