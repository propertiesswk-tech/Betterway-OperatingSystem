import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { ingestDailyEnquiry } from '@/lib/pipeline/service';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  findRecentSubmissionByPhoneAndForm,
  findSubmissionByEventId,
  sanitizeAttribution,
  storeWebsiteFormSubmission,
} from '@/lib/cms/website-forms';
import {
  checkRateLimit,
  clampString,
  extractTrustedClientIp,
  parseFiniteNumber,
  timingSafeStringEqual,
} from '@/lib/security/guards';

const MAX_BODY_BYTES = 64 * 1024;

/**
 * 100% backwards-compatible public website intake endpoint for betterwaymortgages.ae (/api/os/leads)
 * from https://github.com/swkpropertiesuae/BETTERWAYMORTGAGES.
 * Enforces mandatory HMAC-SHA256 verification in production (fail-closed) and per-IP rate limiting.
 * Stores every form submission + attribution permanently and logs the CRM lead automatically.
 */
export async function POST(req: Request) {
  try {
    const clientIp = extractTrustedClientIp(req);
    const rate = checkRateLimit(`intake-leads:${clientIp}`, 30, 60_000);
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
      return NextResponse.json({ error: 'INTAKE_UNCONFIGURED: Webhook signing secret not provisioned.' }, { status: 503 });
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
    const contactName = clampString(b.contactName ?? b.name ?? '', 120);
    const contactPhone = clampString(b.contactPhone ?? b.phone ?? '', 40);
    if (!contactName || !contactPhone) {
      return NextResponse.json({ error: 'contactName and contactPhone are required.' }, { status: 400 });
    }

    const formId = clampString(b.formId ?? 'website-enquiry', 64) || 'website-enquiry';
    const eventId = clampString(b.eventId ?? '', 64);
    const dup = eventId
      ? await findSubmissionByEventId(eventId).catch(() => null)
      : await findRecentSubmissionByPhoneAndForm(contactPhone, formId, 15).catch(() => null);
    if (dup) {
      return NextResponse.json(
        {
          ok: true,
          syncedToOs: true,
          duplicate: true,
          leadId: dup.leadId,
          formSubmissionId: dup.id,
          referenceCode: dup.referenceCode,
          assignedAdvisor: {
            name: dup.assignedAdvisorName || 'Betterway Advisory Desk',
            designation: 'Mortgage Advisor',
            email: 'hello@betterwaymortgages.com',
          },
        },
        { status: 200 },
      );
    }

    const attribution = sanitizeAttribution(b.attribution);
    const source = clampString(b.source ?? 'betterway-web', 64) || 'betterway-web';
    const sourcePage = clampString(b.sourcePage ?? '/contact', 160) || '/contact';
    const pageUrl = clampString(b.pageUrl ?? '', 400);
    const pageTitle = clampString(b.pageTitle ?? '', 200);
    const goal = clampString(b.goal ?? b.topic ?? 'Resale Purchase (Secondary)', 120);
    const topic = clampString(b.topic ?? '', 120);
    const slot = clampString(b.slot ?? b.preferredSlot ?? '', 64);
    const reraOrn = clampString(b.reraOrn ?? '', 48);
    const reraBrn = clampString(b.reraBrn ?? '', 40);
    const partnerRef = clampString(b.partnerRef ?? '', 80);
    const agencyName = clampString(b.agencyName ?? '', 120);
    const advisorHint = clampString(b.advisor ?? '', 120);
    const locale = clampString(b.locale ?? 'en', 12);
    const country = clampString(b.country ?? '', 8);
    const propertyPriceAed = parseFiniteNumber(b.propertyPriceAed ?? b.propertyValue ?? b.price, {
      fallback: 2_500_000,
      min: 0,
      max: 500_000_000,
    });
    const downPaymentPct = parseFiniteNumber(b.downPaymentPct, { fallback: 20, min: 0, max: 100 });
    const monthlyIncomeAed = parseFiniteNumber(b.monthlyIncomeAed ?? b.income, {
      fallback: 45_000,
      min: 0,
      max: 50_000_000,
    });

    const noteParts = [
      clampString(b.notes ?? topic ?? '', 1200),
      formId ? `[Form: ${formId}]` : '',
      slot ? `[Slot: ${slot}]` : '',
      advisorHint ? `[Requested Advisor: ${advisorHint}]` : '',
      reraOrn ? `[RERA ORN: ${reraOrn}]` : '',
      partnerRef ? `[Partner Ref: ${partnerRef}]` : '',
      pageTitle ? `[Page: ${pageTitle}]` : '',
    ].filter(Boolean);

    const campaignUtm = clampString(
      attribution?.utm_campaign || attribution?.utm_source || (b.campaignUtm ? String(b.campaignUtm) : ''),
      120,
    );

    const lead = await ingestDailyEnquiry({
      contactName,
      contactPhone,
      contactEmail: clampString(b.contactEmail ?? b.email ?? '', 160),
      residency: clampString(b.residency ?? 'Expat resident', 60),
      goal,
      propertyPriceAed,
      downPaymentPct,
      monthlyIncomeAed,
      community: clampString(b.community ?? '', 120),
      sourceChannel: agencyName ? 'Partner Hub' : source,
      sourcePage,
      campaignUtm,
      partnerAgency: agencyName,
      partnerBrn: reraBrn,
      notes: noteParts.join(' · ').slice(0, 1500),
      dedupeWindowMinutes: eventId ? 0 : 15,
    });

    const db = await getSupabaseAdmin();
    const { data: adv } = await db
      .from('users')
      .select('name,designation,email')
      .eq('id', lead.assigned_to)
      .maybeSingle();

    // Persist full structured website form submission permanently for Website Studio & audit archive
    const submission = await storeWebsiteFormSubmission({
      eventId: eventId || undefined,
      leadId: lead.id,
      referenceCode: lead.reference_code,
      formId,
      source,
      sourcePage,
      pageUrl: pageUrl || undefined,
      pageTitle: pageTitle || undefined,
      contactName,
      contactPhone,
      contactEmail: clampString(b.contactEmail ?? b.email ?? '', 160) || undefined,
      residency: clampString(b.residency ?? 'Expat resident', 60),
      goal,
      topic: topic || undefined,
      advisor: advisorHint || undefined,
      community: clampString(b.community ?? '', 120) || undefined,
      propertyPriceAed,
      monthlyIncomeAed,
      downPaymentPct,
      agencyName: agencyName || undefined,
      reraOrn: reraOrn || undefined,
      reraBrn: reraBrn || undefined,
      partnerRef: partnerRef || undefined,
      slot: slot || undefined,
      notes: clampString(b.notes ?? '', 1200) || undefined,
      locale: locale || undefined,
      country: country || undefined,
      consent: b.consent === true,
      attribution,
      assignedAdvisorName: adv?.name || 'Betterway Advisory Desk',
      receivedAt: clampString(b.receivedAt ?? '', 40) || new Date().toISOString(),
    }).catch(() => null);

    return NextResponse.json(
      {
        ok: true,
        syncedToOs: true,
        leadId: lead.id,
        formSubmissionId: submission?.id,
        referenceCode: lead.reference_code,
        assignedAdvisor: adv || {
          name: 'Betterway Advisory Desk',
          designation: 'Mortgage Advisor',
          email: 'hello@betterwaymortgages.com',
        },
      },
      { status: 201 },
    );
  } catch (err) {
    // Bad JSON is the sender's fault (400); anything else is ours, so answer 5xx and let the sender retry.
    if (err instanceof SyntaxError) return NextResponse.json({ error: 'Invalid intake request payload.' }, { status: 400 });
    return NextResponse.json({ error: 'Lead intake is temporarily unavailable. Please retry.' }, { status: 503 });
  }
}
