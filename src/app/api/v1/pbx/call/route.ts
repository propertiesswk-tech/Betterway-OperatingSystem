import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { logAudit } from '@/lib/auth/approvals';
import { checkRateLimit, clampString } from '@/lib/security/guards';
import { zadarmaApi } from '@/lib/zadarma/client';
import {
  matchPhoneInBetterwayCrm,
  normalizePhoneE164,
  resolveStaffZadarmaExtension,
  resolveZadarmaCredentials,
  upsertZadarmaCdr,
} from '@/lib/zadarma/store';
import { appendExternalLineMessage } from '@/lib/comms/external-lines';
import {
  appendVaultLeadActivity,
  buildHardMaskedVaultName,
  canUserAccessVaultLead,
  findVaultLeadByIdOrToken,
  findVaultLeadByPhone,
  isVaultPrivilegedUser,
  VAULT_HARD_MASK_PHONE,
  type VaultLeadRecord,
} from '@/lib/vault/lead-vault';

/**
 * POST /api/v1/pbx/call
 * Places a real outbound call via Cloud PBX Click-to-Call Callback using the signed-in staff
 * member's assigned PBX extension (`from = ext`, `sip = ext`).
 *
 * HARDCODED LEAD VAULT BLIND DIALING:
 *  - Accepts `{ vaultId }` (or `to: 'vault:VLT-...'`) so the browser NEVER receives or sends
 *    a Vault Lead's real phone number.
 *  - Verifies Owner/Admin OR explicit staff share access before resolving the real phone number
 *    strictly in server RAM.
 *  - NEVER returns real phone digits in the HTTP response to non-Owner / non-Admin staff.
 */
export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;

  // shortcut: per-server-instance counter, move to the shared store if calls ever run on several instances.
  const callLimit = checkRateLimit(`pbx-call:${auth.user.id}`, 30, 15 * 60 * 1000);
  if (!callLimit.allowed) {
    return NextResponse.json({ error: `Too many calls started. Try again in ${callLimit.retryAfterSec} seconds.` }, { status: 429, headers: { 'Retry-After': String(callLimit.retryAfterSec) } });
  }

  try {
    const body = (await req.json()) as {
      vaultId?: string;
      to?: string;
      contactName?: string;
      caseRef?: string;
      predicted?: boolean;
      fromExtOverride?: string;
    };

    const privileged = isVaultPrivilegedUser(auth.user);
    const rawToInput = clampString(body.to || '', 48);
    const vaultToken =
      clampString(body.vaultId || '', 60) ||
      (/^(?:vault:|VLT-)/i.test(rawToInput) ? rawToInput : '');

    let vaultLead: VaultLeadRecord | null = null;
    if (vaultToken) {
      vaultLead = await findVaultLeadByIdOrToken(vaultToken);
      if (!vaultLead) {
        return NextResponse.json({ error: 'Confidential Vault Lead not found.' }, { status: 404 });
      }
      if (!canUserAccessVaultLead(vaultLead, auth.user)) {
        return NextResponse.json(
          { error: 'FORBIDDEN: This Confidential Vault Lead has not been shared with you.' },
          { status: 403 },
        );
      }
    }

    const rawTo = vaultLead ? vaultLead.rawPhone : rawToInput;
    if (!rawTo) {
      return NextResponse.json({ error: 'Enter a destination phone number or extension.' }, { status: 400 });
    }

    // Even if a raw phone was entered directly, check whether it belongs to the Lead Vault
    if (!vaultLead && !/^(?:ext\s*)?\d{2,4}$/i.test(rawTo)) {
      let matchedVault: Awaited<ReturnType<typeof findVaultLeadByPhone>> = null;
      try {
        matchedVault = await findVaultLeadByPhone(rawTo);
      } catch {
        if (!privileged) {
          return NextResponse.json(
            { error: 'VAULT_SHIELD_UNAVAILABLE: Unable to verify Lead Vault privacy shield.' },
            { status: 503 },
          );
        }
      }
      if (matchedVault) {
        vaultLead = matchedVault;
        if (!canUserAccessVaultLead(matchedVault, auth.user)) {
          return NextResponse.json(
            { error: 'FORBIDDEN: This number is locked inside the Confidential Lead Vault.' },
            { status: 403 },
          );
        }
      }
    }

    const { creds, config } = await resolveZadarmaCredentials();
    const myExt = resolveStaffZadarmaExtension(config, auth.user.id);
    const fromExt =
      privileged && body.fromExtOverride?.trim()
        ? body.fromExtOverride.trim().replace(/[^0-9]/g, '').slice(0, 6) || myExt.ext
        : myExt.ext;

    const isInternalExt = !vaultLead && /^(?:ext\s*)?\d{2,4}$/i.test(rawTo);
    const cleanToDigits = isInternalExt
      ? rawTo.replace(/[^0-9]/g, '')
      : normalizePhoneE164(rawTo).replace(/^\+/, '');
    const displayTo = isInternalExt ? `Ext ${cleanToDigits}` : normalizePhoneE164(rawTo) || rawTo;

    if (!cleanToDigits || cleanToDigits.length < 2) {
      return NextResponse.json({ error: 'Invalid destination number.' }, { status: 400 });
    }

    if (!creds) {
      return NextResponse.json(
        {
          ok: false,
          unconfigured: true,
          error: 'Cloud PBX API credentials are not configured yet. Connect Cloud PBX in Inside Setup to place live calls.',
        },
        { status: 503 },
      );
    }

    const cbRes = await zadarmaApi.requestCallback(creds, {
      from: fromExt,
      to: cleanToDigits,
      sip: fromExt,
      predicted: Boolean(body.predicted),
    });

    const crmMatch = isInternalExt || vaultLead ? null : await matchPhoneInBetterwayCrm(displayTo).catch(() => null);
    const pbxCallId = `cb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    await upsertZadarmaCdr(
      {
        id: `PCB-${Date.now().toString(36).toUpperCase()}`,
        pbxCallId,
        direction: isInternalExt ? 'INTERNAL' : 'OUTBOUND',
        callerNumber: fromExt,
        destinationNumber: displayTo,
        remoteNumber: displayTo,
        remoteName: vaultLead
          ? vaultLead.clientName
          : clampString(body.contactName || crmMatch?.contactName || displayTo, 120),
        extension: fromExt,
        staffUserId: auth.user.id,
        staffName: auth.user.name,
        disposition: 'initiated',
        status: 'INITIATED',
        durationSec: 0,
        hasRecording: config.autoRecordDefault,
        startedAt: nowIso,
        matchedLeadId: crmMatch?.leadId,
        matchedCaseRef: vaultLead?.vaultCode || clampString(body.caseRef || crmMatch?.caseRef || '', 60) || undefined,
        vaultId: vaultLead?.id,
        vaultLocked: Boolean(vaultLead),
        source: 'CALLBACK',
      },
      auth.user.id,
    );

    if (!isInternalExt) {
      await appendExternalLineMessage({
        phone: displayTo,
        contactName: vaultLead
          ? vaultLead.clientName
          : clampString(body.contactName || crmMatch?.contactName || '', 120) || undefined,
        channel: 'PBX_CALL',
        direction: 'OUTBOUND',
        body: vaultLead
          ? `Blind PBX call initiated via Ext ${fromExt} (${vaultLead.vaultCode})`
          : `Dialed via Cloud PBX Ext ${fromExt} (Click-to-Call)`,
        senderName: auth.user.name,
        senderUserId: auth.user.id,
        externalId: `pbx_cb:${pbxCallId}`,
        status: 'queued',
        leadId: crmMatch?.leadId,
        caseRef: vaultLead?.vaultCode || clampString(body.caseRef || crmMatch?.caseRef || '', 60) || undefined,
        vaultId: vaultLead?.id,
        assignedUserId: vaultLead?.assignedTo || auth.user.id,
        callMeta: {
          pbxCallId,
          extension: fromExt,
          durationSec: 0,
          disposition: 'initiated',
          hasRecording: false,
        },
        actorId: auth.user.id,
      }).catch(() => undefined);
    }

    if (vaultLead) {
      await appendVaultLeadActivity(vaultLead.id, {
        actorId: auth.user.id,
        actorName: auth.user.name,
        action: 'BLIND_CALL',
        note: `Initiated masked Cloud PBX call via Ext ${fromExt}.`,
      }).catch(() => undefined);
    }

    await logAudit(auth.user, 'pbx_calls', pbxCallId, 'PBX_CALLBACK_PLACED', {
      fromExt,
      to: vaultLead ? vaultLead.vaultCode : displayTo,
      vaultLocked: Boolean(vaultLead),
      caseRef: vaultLead?.vaultCode || body.caseRef || crmMatch?.caseRef || null,
    });

    const maskResponse = Boolean(vaultLead && !privileged);
    const safeTargetLabel = maskResponse && vaultLead ? buildHardMaskedVaultName(vaultLead) : displayTo;

    return NextResponse.json(
      {
        ok: true,
        pbxCallId,
        fromExt,
        to: maskResponse ? VAULT_HARD_MASK_PHONE : displayTo,
        displayName: safeTargetLabel,
        vaultId: vaultLead?.id ?? null,
        masked: maskResponse,
        pbxTime: cbRes.time,
        message: maskResponse
          ? `Cloud PBX is ringing Ext ${fromExt} — answer to connect privately to ${safeTargetLabel}.`
          : `Cloud PBX is ringing Ext ${fromExt} — answer to connect to ${displayTo}.`,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Cloud PBX callback failed.';
    return NextResponse.json(
      { ok: false, error: rawMsg.replace(/zadarma/gi, 'Cloud PBX') },
      { status: 400 },
    );
  }
}
