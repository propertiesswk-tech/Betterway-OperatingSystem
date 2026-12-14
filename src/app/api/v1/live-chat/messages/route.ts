import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { ingestDailyEnquiry } from '@/lib/pipeline/service';
import { readWebsiteLiveChatSession, storeWebsiteLiveChatMessage } from '@/lib/cms/website-forms';
import {
  checkRateLimit,
  clampString,
  extractTrustedClientIp,
  timingSafeStringEqual,
} from '@/lib/security/guards';

const MAX_BODY_BYTES = 16 * 1024;

/**
 * Public HMAC-verified website live-chat receiver matching
 * BETTERWAYMORTGAGES/src/app/api/os/live-chat/route.ts -> `${osBase}/api/v1/live-chat/messages`.
 * Persists every visitor chat permanently in DB and auto-logs a CRM lead when contactPhone is supplied.
 */
export async function POST(req: Request) {
  try {
    const clientIp = extractTrustedClientIp(req);
    const rate = checkRateLimit(`live-chat:${clientIp}`, 40, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded. Please retry shortly.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
      );
    }

    const rawText = await req.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }

    const secret = process.env.BW_INTAKE_HMAC_SECRET?.trim();
    const sigHeader = req.headers.get('x-betterway-signature');
    if (process.env.NODE_ENV === 'production' && !secret) {
      return NextResponse.json({ error: 'LIVE_CHAT_UNCONFIGURED: Webhook signing secret not provisioned.' }, { status: 503 });
    }
    if (secret) {
      if (!sigHeader) {
        return NextResponse.json({ error: 'Missing x-betterway-signature HMAC header' }, { status: 401 });
      }
      const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawText).digest('hex')}`;
      if (!timingSafeStringEqual(sigHeader, expected)) {
        return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
      }
    }

    const b = JSON.parse(rawText || '{}') as Record<string, unknown>;
    const message = clampString(b.message ?? '', 1200);
    const contactName = clampString(b.contactName ?? b.name ?? 'Website Live Chat Visitor', 120) || 'Website Live Chat Visitor';
    const contactPhone = clampString(b.contactPhone ?? b.phone ?? '', 40);
    const sessionId = clampString(b.sessionId ?? '', 64) || `bw_chat_${Date.now().toString(36)}`;
    const locale = clampString(b.locale ?? 'en', 12) || 'en';
    const page = clampString(b.page ?? '/', 160) || '/';

    if (!message && !contactPhone) {
      return NextResponse.json({ error: 'Message or contactPhone is required.' }, { status: 400 });
    }

    const existingSession = await readWebsiteLiveChatSession(sessionId).catch(() => null);
    let leadId: string | undefined = existingSession?.leadId;
    if (!leadId && contactPhone && contactPhone.length >= 7) {
      const lead = await ingestDailyEnquiry({
        contactName,
        contactPhone,
        sourceChannel: 'Website Live Chat',
        sourcePage: page,
        notes: `[Live Chat ${sessionId}] ${message}`.slice(0, 1500),
        dedupeWindowMinutes: 1440,
      }).catch(() => null);
      leadId = lead?.id;
    }

    const session = await storeWebsiteLiveChatMessage({
      sessionId,
      visitorName: contactName,
      visitorPhone: contactPhone || undefined,
      locale,
      page,
      message: message || `Shared phone number: ${contactPhone}`,
      leadId,
    });

    return NextResponse.json({
      ok: true,
      syncedToOs: true,
      sessionId: session.sessionId,
      referenceCode: session.referenceCode,
      leadId: session.leadId,
      reply:
        'Thank you for messaging Betterway Mortgages Dubai. Your message has been logged with our Oud Metha advisory desk — an advisor will respond shortly.',
    });
  } catch (err) {
    if (err instanceof SyntaxError) return NextResponse.json({ error: 'Invalid live chat payload.' }, { status: 400 });
    return NextResponse.json({ error: 'Live chat is temporarily unavailable. Please retry.' }, { status: 503 });
  }
}
