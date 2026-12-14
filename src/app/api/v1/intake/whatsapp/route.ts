import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { ingestDailyEnquiry } from '@/lib/pipeline/service';
import {
  checkRateLimit,
  clampString,
  extractTrustedClientIp,
  timingSafeStringEqual,
} from '@/lib/security/guards';
import {
  parseWhatsAppWebhookPayload,
  resolveWhatsAppCloudConfig,
} from '@/lib/comms/whatsapp-cloud';
import {
  appendExternalLineMessage,
  updateExternalWhatsAppStatus,
} from '@/lib/comms/external-lines';
import { findVaultLeadByPhone } from '@/lib/vault/lead-vault';

const MAX_BODY_BYTES = 128 * 1024;
const recentWaMessageIds = new Map<string, { leadId: string; referenceCode: string; seenAt: number }>();

function rememberWaMessage(wamid: string, leadId: string, referenceCode: string) {
  if (!wamid) return;
  if (recentWaMessageIds.size > 500) {
    const oldest = recentWaMessageIds.keys().next().value;
    if (oldest) recentWaMessageIds.delete(oldest);
  }
  recentWaMessageIds.set(wamid, { leadId, referenceCode, seenAt: Date.now() });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token') || '';
  const challenge = url.searchParams.get('hub.challenge') || '';
  const resolved = await resolveWhatsAppCloudConfig().catch(() => null);
  const expectedToken =
    process.env.WHATSAPP_VERIFY_TOKEN?.trim() ||
    resolved?.config.verifyToken?.trim() ||
    '';
  if (mode === 'subscribe' && expectedToken && token && timingSafeStringEqual(token, expectedToken)) {
    return new NextResponse(challenge.slice(0, 256), {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  return NextResponse.json({ error: 'Verification failed' }, { status: 403 });
}

export async function POST(req: Request) {
  try {
    const clientIp = extractTrustedClientIp(req);
    const rate = checkRateLimit(`intake-wa:${clientIp}`, 600, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
      );
    }

    const rawText = await req.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }

    const resolved = await resolveWhatsAppCloudConfig().catch(() => null);
    const secret =
      process.env.WHATSAPP_APP_SECRET?.trim() ||
      resolved?.config.appSecret?.trim() ||
      process.env.BW_INTAKE_HMAC_SECRET?.trim();
    const sigHeader = req.headers.get('x-hub-signature-256') || req.headers.get('x-betterway-signature');
    if (process.env.NODE_ENV === 'production' && !secret) {
      return NextResponse.json({ error: 'WHATSAPP_UNCONFIGURED: Webhook signing secret not provisioned.' }, { status: 503 });
    }
    if (secret) {
      if (!sigHeader) {
        return NextResponse.json({ error: 'Missing WhatsApp webhook HMAC signature' }, { status: 401 });
      }
      const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawText).digest('hex')}`;
      if (!timingSafeStringEqual(sigHeader.trim().toLowerCase(), expected)) {
        return NextResponse.json({ error: 'Invalid WhatsApp HMAC signature' }, { status: 401 });
      }
    }

    const rawJson = JSON.parse(rawText || '{}') as unknown;
    const { messages, statuses } = parseWhatsAppWebhookPayload(rawJson);

    // 1. Update delivery/read receipts for outbound WhatsApp messages sent from Betterway Inside
    for (const st of statuses) {
      if (st.recipientId && st.wamid) {
        await updateExternalWhatsAppStatus(st.recipientId, st.wamid, st.status).catch(() => undefined);
      }
    }

    if (messages.length === 0) {
      return NextResponse.json({ ok: true, statusesProcessed: statuses.length }, { status: 200 });
    }

    let firstLeadId = '';
    let firstRefCode = '';
    let wasDuplicate = false;

    for (const msg of messages) {
      const wamid = clampString(msg.wamid || '', 120);
      if (wamid) {
        const prev = recentWaMessageIds.get(wamid);
        if (prev && Date.now() - prev.seenAt < 24 * 3600_000) {
          wasDuplicate = true;
          firstLeadId = firstLeadId || prev.leadId;
          firstRefCode = firstRefCode || prev.referenceCode;
          continue;
        }
      }

      const baseNote = clampString(msg.text || 'Inbound WhatsApp message', 1400);
      const taggedNote = wamid ? `[wamid:${wamid}] ${baseNote}` : baseNote;

      // HARDCODED VAULT SHIELD: If sender is already in the Confidential Lead Vault, NEVER copy into public CRM leads!
      const vaultMatch = await findVaultLeadByPhone(msg.from).catch(() => null);

      const lead = vaultMatch
        ? null
        : await ingestDailyEnquiry({
            contactName: clampString(msg.contactName || 'WhatsApp Enquiry', 120),
            contactPhone: clampString(msg.from || '+971500000000', 40),
            sourceChannel: 'WhatsApp',
            notes: taggedNote.slice(0, 1500),
            dedupeWindowMinutes: 1440,
          }).catch(() => null);

      const leadId = lead?.id || '';
      const referenceCode = vaultMatch?.vaultCode || lead?.reference_code || '';
      if (wamid && (leadId || vaultMatch?.id)) rememberWaMessage(wamid, leadId || vaultMatch!.id, referenceCode);
      if (!firstLeadId && (leadId || vaultMatch?.id)) firstLeadId = leadId || vaultMatch!.id;
      if (!firstRefCode && referenceCode) firstRefCode = referenceCode;

      // Mirror inbound WhatsApp message live into Betterway Inside External Lines Inbox
      await appendExternalLineMessage({
        phone: msg.from,
        contactName: vaultMatch?.clientName || msg.contactName,
        channel: 'WHATSAPP',
        direction: 'INBOUND',
        body: baseNote,
        senderName: vaultMatch?.clientName || msg.contactName || msg.from,
        externalId: wamid || undefined,
        status: 'delivered',
        createdAt: msg.timestampIso,
        leadId: leadId || undefined,
        caseRef: referenceCode || undefined,
        vaultId: vaultMatch?.id,
        assignedUserId: vaultMatch?.assignedTo,
        actorId: 'SYSTEM_WHATSAPP',
      }).catch(() => undefined);
    }

    if (wasDuplicate && messages.length === 1) {
      return NextResponse.json(
        { ok: true, duplicate: true, leadId: firstLeadId, referenceCode: firstRefCode },
        { status: 200 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        leadId: firstLeadId,
        referenceCode: firstRefCode,
        messagesProcessed: messages.length,
        statusesProcessed: statuses.length,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof SyntaxError) return NextResponse.json({ error: 'WhatsApp intake failed' }, { status: 400 });
    return NextResponse.json({ error: 'WhatsApp intake is temporarily unavailable. Please retry.' }, { status: 503 });
  }
}
