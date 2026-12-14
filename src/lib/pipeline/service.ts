import { findVaultLeadByPhone } from '@/lib/vault/lead-vault';
import { pushNotification } from '@/lib/notifications/notify-push';
import crypto from 'node:crypto';
import type { SessionUser, StageCode } from '@/lib/domain/types';
import { getCapabilitiesForRole } from '@/lib/auth/rbac';
import { getChecklistForProfile, PIPELINE_STAGES, STAGE_ORDER_MAP, type BorrowerProfileType } from '@/lib/domain/workflow';
import { calculateCbuaeEligibility } from '@/lib/domain/cbuae-math';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/auth/approvals';
import { clampString, isAllowedUploadFileName, parseFiniteNumber } from '@/lib/security/guards';

export function assertPipelineScope(user: SessionUser) {
  const caps = getCapabilitiesForRole(user.role);
  if (caps.pipelineScope === 'NONE') {
    throw new Error('FORBIDDEN: Your role does not have access to client CRM, pipeline, or document vaults.');
  }
  return caps.pipelineScope;
}

export async function assertCaseAccess(caseId: string, user: SessionUser) {
  const scope = assertPipelineScope(user);
  const db = await getSupabaseAdmin();
  const { data: existing, error } = await db
    .from('mortgage_cases')
    .select('*')
    .eq('id', caseId)
    .eq('deleted_soft', false)
    .maybeSingle();
  if (error || !existing) {
    throw new Error('NOT_FOUND: Mortgage case not found.');
  }
  if (scope === 'OWN' && existing.advisor_id !== user.id) {
    throw new Error('FORBIDDEN: Advisors may only access their own assigned mortgage cases.');
  }
  return existing;
}

export function todayDubaiIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
}

function normalizePhoneDigits(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return digits;
  return digits.length > 9 ? digits.slice(-9) : digits;
}

export async function ingestDailyEnquiry(input: {
  contactName: string;
  contactPhone: string;
  contactEmail?: string;
  residency?: string;
  borrowerProfile?: BorrowerProfileType;
  goal?: string;
  propertyPriceAed?: number;
  downPaymentPct?: number;
  monthlyIncomeAed?: number;
  community?: string;
  sourceChannel?: string;
  sourcePage?: string;
  campaignUtm?: string;
  referrerName?: string;
  partnerAgency?: string;
  partnerBrn?: string;
  assignedTo?: string;
  notes?: string;
  preferredReferenceCode?: string;
  dedupeWindowMinutes?: number;
}) {
  // Central trust-boundary validation: every caller (public intake, CRM, sales, WhatsApp) passes through here.
  const contactName = clampString(input.contactName, 160);
  const contactPhone = clampString(input.contactPhone, 40);
  if (!contactName || !contactPhone) throw new Error('Contact name and phone are required.');
  const VALID_PROFILES: readonly BorrowerProfileType[] = [
    'salaried',
    'self_employed_full',
    'self_employed_low_doc',
    'non_resident',
    'non_resident_self_employed',
  ];
  const borrowerProfile = VALID_PROFILES.includes(input.borrowerProfile as BorrowerProfileType)
    ? (input.borrowerProfile as BorrowerProfileType)
    : 'salaried';
  const db = await getSupabaseAdmin();

  // Same phone within 30 days (open leads) is one client, whichever channel it came from, unless the caller sets its own window.
  const dedupeMinutes = Number(input.dedupeWindowMinutes ?? 30 * 24 * 60);
  if (dedupeMinutes > 0) {
    const targetDigits = normalizePhoneDigits(contactPhone);
    if (targetDigits.length >= 7) {
      const sinceIso = new Date(Date.now() - dedupeMinutes * 60_000).toISOString();
      const { data: recentLeads } = await db
        .from('leads')
        .select('*')
        .eq('deleted_soft', false)
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false })
        .limit(1000);
      const match = (recentLeads ?? []).find(
        (r: { status?: string; contact_phone?: string }) =>
          r.status !== 'Lost' &&
          r.status !== 'Cancelled' &&
          normalizePhoneDigits(String(r.contact_phone || '')) === targetDigits,
      );
      if (match) {
        const incomingNote = clampString(input.notes, 1000);
        const existingNotes = String(match.notes || '');
        const mergedNotes =
          incomingNote && !existingNotes.includes(incomingNote)
            ? clampString(existingNotes ? `${existingNotes}\n${incomingNote}` : incomingNote, 2000)
            : existingNotes;
        const { data: refreshed } = await db
          .from('leads')
          .update({
            notes: mergedNotes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', match.id)
          .select('*')
          .single();
        return refreshed ?? match;
      }
    }
  }

  const cleanedPreferred = clampString(input.preferredReferenceCode ?? '', 40)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  const referenceCode =
    cleanedPreferred.length >= 6
      ? cleanedPreferred
      : `BW-ENQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  // No invented figures: an enquiry with no price/income stays at 0 ("not given") until the advisor records it.
  const price = parseFiniteNumber(input.propertyPriceAed, { fallback: 0, min: 0, max: 500_000_000 });
  const downPaymentPct = parseFiniteNumber(input.downPaymentPct, { fallback: 20, min: 0, max: 100 });
  const monthlyIncome = parseFiniteNumber(input.monthlyIncomeAed, { fallback: 0, min: 0, max: 50_000_000 });
  const loanEst = Math.round(price * (1 - downPaymentPct / 100));

  // Auto-route advisor using Master Log lead_routing_rules if not explicitly assigned
  let assignedTo = input.assignedTo ? clampString(input.assignedTo, 40) : undefined;
  if (!assignedTo) {
    const { data: rules } = await db
      .from('lead_routing_rules')
      .select('*')
      .eq('active', true)
      .order('priority', { ascending: true });
    const match = (rules ?? []).find(
      (r) =>
        (r.source_channel === 'ALL' || r.source_channel === (input.sourceChannel || 'Website')) &&
        loanEst >= Number(r.min_loan_aed || 0),
    );
    assignedTo = match?.target_user_id || (loanEst >= 5_000_000 ? 'USR-03' : 'USR-07');
  }

  let notes = clampString(input.notes, 2000);
  const vaulted = await findVaultLeadByPhone(contactPhone).catch(() => null);
  if (vaulted) notes = clampString(`[Already in Lead Vault ${vaulted.vaultCode}] ${notes}`.trim(), 2000);

  const isSwk = String(input.partnerAgency || '').toLowerCase().includes('swk');
  const { data, error } = await db
    .from('leads')
    .insert({
      reference_code: referenceCode,
      received_date_dubai: todayDubaiIso(),
      contact_name: contactName,
      contact_phone: contactPhone,
      contact_email: clampString(input.contactEmail, 160),
      residency: clampString(input.residency, 60) || 'Expat resident',
      borrower_profile: borrowerProfile,
      goal: clampString(input.goal, 120) || 'Resale Purchase (Secondary)',
      property_price_aed: price,
      down_payment_pct: downPaymentPct,
      monthly_income_aed: monthlyIncome,
      community: clampString(input.community, 120),
      source_channel: clampString(input.sourceChannel, 60) || 'Website',
      source_page: clampString(input.sourcePage, 160) || '/contact',
      campaign_utm: clampString(input.campaignUtm, 120),
      referrer_name: clampString(input.referrerName, 120),
      partner_agency: clampString(input.partnerAgency, 120),
      partner_brn: clampString(input.partnerBrn, 60),
      is_swk_relay: isSwk,
      assigned_to: assignedTo,
      notes,
    })
    .select('*')
    .single();

  if (error || !data) throw new Error(`Failed to log daily enquiry: ${error?.message}`);

  // Alert assigned advisor for 5-minute SLA
  await db.from('notifications').insert({
    recipient_user_id: assignedTo!,
    severity: 'warning',
    title: `New Enquiry ${referenceCode} (5m SLA)`,
    body: `${contactName} via ${clampString(input.sourceChannel, 60) || 'Website'} · ${price > 0 ? `AED ${price.toLocaleString()}` : 'price not given'}`,
    href: '/os/crm',
  });
  await pushNotification([assignedTo!], {
    title: `New enquiry ${referenceCode}`,
    body: `${contactName} · call within 5 minutes`,
    href: '/os/crm',
    severity: 'warning',
  });

  return data;
}

export async function createMortgageCaseWithVault(
  input: {
    leadId?: string;
    borrowerName: string;
    borrowerPhone: string;
    borrowerEmail?: string;
    residencyStatus?: 'uae_national' | 'expat_resident' | 'non_resident';
    borrowerProfile?: BorrowerProfileType;
    mortgageType?: string;
    emirate?: string;
    community?: string;
    projectName?: string;
    unitDoor?: string;
    developer?: string;
    propertyPriceAed: number;
    requestedLoanAed: number;
    monthlyIncomeAed: number;
    existingEmisAed?: number;
    cardLimitsAed?: number;
    borrowerAge?: number;
    isFirstHome?: boolean;
    isOffPlan?: boolean;
    primaryBankKey?: string;
    advisorId?: string;
    partnerAgency?: string;
    referrerName?: string;
  },
  actor: SessionUser,
) {
  const scope = assertPipelineScope(actor);
  const db = await getSupabaseAdmin();

  let resolvedPhone = String(input.borrowerPhone || '').trim();
  if (input.leadId) {
    const [{ data: srcLead }, { data: existingCase }] = await Promise.all([
      db
        .from('leads')
        .select('contact_phone,assigned_to,status')
        .eq('id', input.leadId)
        .eq('deleted_soft', false)
        .maybeSingle(),
      db
        .from('mortgage_cases')
        .select('id,case_code')
        .eq('lead_id', input.leadId)
        .eq('deleted_soft', false)
        .maybeSingle(),
    ]);
    if (!srcLead) {
      throw new Error('NOT_FOUND: Source lead not found.');
    }
    if (existingCase) {
      throw new Error(`CONFLICT: Lead is already converted to Mortgage Case ${existingCase.case_code}.`);
    }
    if (scope === 'OWN' && srcLead.assigned_to !== actor.id) {
      throw new Error('FORBIDDEN: Advisors can only convert their own assigned leads.');
    }
    if (!resolvedPhone || resolvedPhone.includes('•') || resolvedPhone.includes('*')) {
      resolvedPhone = srcLead.contact_phone;
    }
  }

  const propertyPriceAed = parseFiniteNumber(input.propertyPriceAed, { fallback: 0, min: 100_000, max: 500_000_000 });
  const requestedLoanAed = parseFiniteNumber(input.requestedLoanAed, { fallback: 0, min: 50_000, max: 400_000_000 });
  const monthlyIncomeAed = parseFiniteNumber(input.monthlyIncomeAed, { fallback: 0, min: 1_000, max: 50_000_000 });
  const assignedAdvisorId = scope === 'OWN' ? actor.id : input.advisorId || actor.id;

  const profile: BorrowerProfileType = input.borrowerProfile || 'salaried';
  const residency = input.residencyStatus || (profile === 'non_resident' || profile === 'non_resident_self_employed' ? 'non_resident' : 'expat_resident');
  const borrowerAge = Math.round(parseFiniteNumber(input.borrowerAge, { fallback: 35, min: 1, max: 95 }));
  const mortgageTypeClean = clampString(input.mortgageType || 'Resale Purchase (Secondary)', 80);
  const isFirstHome = input.isFirstHome ?? true;
  const isOffPlan =
    input.isOffPlan ??
    (mortgageTypeClean === 'Off-Plan Finance' || mortgageTypeClean.toLowerCase().includes('off-plan'));

  const math = calculateCbuaeEligibility({
    propertyPriceAed,
    monthlyIncomeAed,
    existingEmisAed: parseFiniteNumber(input.existingEmisAed, { fallback: 0, min: 0, max: 5_000_000 }),
    creditCardLimitsAed: parseFiniteNumber(input.cardLimitsAed, { fallback: 0, min: 0, max: 20_000_000 }),
    residency,
    borrowerProfile: profile,
    ageYears: borrowerAge,
    isFirstHome,
    isOffPlan,
    requestedLoanAed,
  });

  const dubaiYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()).slice(0, 4);
  const caseCode = `BW-${dubaiYear}-M${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const { data: mortgageCase, error } = await db
    .from('mortgage_cases')
    .insert({
      case_code: caseCode,
      lead_id: input.leadId || null,
      borrower_name: clampString(input.borrowerName, 160),
      borrower_phone: clampString(resolvedPhone, 40),
      borrower_email: clampString(input.borrowerEmail, 160),
      residency_status: residency,
      borrower_profile: profile,
      mortgage_type: mortgageTypeClean,
      stage_code: '01_ENQUIRY',
      emirate: clampString(input.emirate || 'Dubai', 40),
      community: clampString(input.community, 120),
      project_name: clampString(input.projectName, 140),
      unit_door: clampString(input.unitDoor, 60),
      developer: clampString(input.developer, 120),
      property_price_aed: propertyPriceAed,
      requested_loan_aed: requestedLoanAed,
      monthly_income_aed: monthlyIncomeAed,
      existing_emis_aed: parseFiniteNumber(input.existingEmisAed, { fallback: 0, min: 0, max: 5_000_000 }),
      card_limits_aed: parseFiniteNumber(input.cardLimitsAed, { fallback: 0, min: 0, max: 20_000_000 }),
      borrower_age: borrowerAge,
      ltv_pct: math.actualLtvPct,
      dbr_pct: math.stressedDbrPct,
      primary_bank_key: clampString(input.primaryBankKey || 'emirates-nbd', 40),
      partner_agency: clampString(input.partnerAgency, 120),
      referrer_name: clampString(input.referrerName, 120),
      is_swk_relay: String(input.partnerAgency || '').toLowerCase().includes('swk'),
      advisor_id: assignedAdvisorId,
      operations_id: 'USR-04', // Elton Frank — Operations Manager
    })
    .select('*')
    .single();

  if (error || !mortgageCase) throw new Error(`Case creation failed: ${error?.message}`);

  // Auto-spawn complete Per-Client Document Vault checklist (Passport, EID, Visa, Payslips, Salary Cert, 6m Bank, AECB, Form F, Oqood, Title Deed, Developer SOA/NOC, Bank App, Info Sheet)
  const checklist = getChecklistForProfile(profile);
  const { data: docs, error: docErr } = await db
    .from('case_documents')
    .insert(
      checklist.map((item) => ({
        case_id: mortgageCase.id,
        doc_category: item.category,
        doc_name: item.name,
        mandatory: item.mandatory,
        recency_days: item.recencyDays,
        status: 'Pending',
      })),
    )
    .select('*');

  if (docErr) throw new Error(`Vault checklist spawn failed: ${docErr.message}`);

  if (input.leadId) {
    await db.from('leads').update({ status: 'Converted', updated_at: new Date().toISOString() }).eq('id', input.leadId);
  }

  await logAudit(actor, 'mortgage_cases', mortgageCase.id, 'CASE_CREATED', {
    caseCode,
    docsSpawned: (docs ?? []).length,
  });

  return { mortgageCase, documents: docs ?? [] };
}

export async function advanceMortgageStage(
  caseId: string,
  nextStage: StageCode,
  evidenceNote: string,
  actor: SessionUser,
  opts?: { allowRollback?: boolean },
) {
  if (!evidenceNote.trim()) {
    throw new Error('Mandatory stage exit evidence note is required before advancing stage.');
  }
  const stageDef = PIPELINE_STAGES.find((s) => s.code === nextStage);
  if (!stageDef) throw new Error(`Invalid stage code: ${nextStage}`);

  const existing = await assertCaseAccess(caseId, actor);
  const currentOrder = STAGE_ORDER_MAP[existing.stage_code as StageCode] ?? 0;
  const nextOrder = STAGE_ORDER_MAP[nextStage] ?? 0;
  if (nextStage === existing.stage_code) {
    throw new Error(`CONFLICT: Case is already at stage ${nextStage}.`);
  }
  if (nextOrder < currentOrder && !(actor.role === 'OWNER' && opts?.allowRollback === true)) {
    throw new Error(
      `BAD_REQUEST: Stage cannot move backward (${existing.stage_code} -> ${nextStage}) without Owner rollback override.`,
    );
  }

  if (nextOrder - currentOrder > 1 && actor.role !== 'OWNER') {
    throw new Error(
      `BAD_REQUEST: Stages move one step at a time (${existing.stage_code} -> ${nextStage}). Only an Owner can skip a stage.`,
    );
  }

  const db = await getSupabaseAdmin();

  const prevLog = Array.isArray(existing.stage_evidence_log) ? existing.stage_evidence_log : [];
  const nextLog = [
    ...prevLog,
    {
      from: existing.stage_code,
      to: nextStage,
      evidence: evidenceNote.trim(),
      actorId: actor.id,
      actorName: actor.name,
      at: new Date().toISOString(),
    },
  ];

  const { data: updated, error } = await db
    .from('mortgage_cases')
    .update({
      stage_code: nextStage,
      next_action: stageDef.requiredEvidence,
      stage_evidence_log: nextLog,
      updated_at: new Date().toISOString(),
    })
    .eq('id', caseId)
    .eq('stage_code', existing.stage_code)
    .select('*')
    .maybeSingle();
  if (error) throw new Error(error.message || 'Stage update failed');
  if (!updated) {
    throw new Error('CONFLICT: Case stage was updated concurrently by another user. Refresh and try again.');
  }

  await logAudit(actor, 'mortgage_cases', caseId, 'STAGE_ADVANCED', {
    from: existing.stage_code,
    to: nextStage,
    evidence: evidenceNote,
  });

  return updated;
}

export async function createCaseVaultUploadUrl(docId: string, fileName: string, actor: SessionUser) {
  const scope = assertPipelineScope(actor);
  const db = await getSupabaseAdmin();
  const { data: doc, error } = await db
    .from('case_documents')
    .select('id,case_id,doc_name,storage_path,status,mortgage_cases(case_code,advisor_id)')
    .eq('id', docId)
    .single();
  if (error || !doc) throw new Error('Vault document slot not found.');

  const mc = (doc.mortgage_cases as unknown as { case_code: string; advisor_id: string } | null);
  if (scope === 'OWN' && mc?.advisor_id !== actor.id) {
    throw new Error('FORBIDDEN: Advisors may only upload documents for their own assigned cases.');
  }
  if (String(doc.status || '') === 'Verified' && actor.role !== 'OWNER') {
    throw new Error('CONFLICT: Verified vault documents cannot be overwritten without Owner authorization.');
  }

  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!isAllowedUploadFileName(safeName)) {
    throw new Error('UNSUPPORTED_FILE_TYPE: Only PDF, JPG, PNG, WEBP, Excel, CSV, Word, or TXT files are permitted in the vault.');
  }
  const storagePath = `${mc?.case_code || doc.case_id}/${doc.id}-${Date.now()}-${safeName}`;
  const { data: signed, error: signErr } = await db.storage.from('client-vault').createSignedUploadUrl(storagePath);
  if (signErr || !signed) throw new Error(`Storage signed URL error: ${signErr?.message}`);

  // Do NOT delete previousPath or prematurely mark status='Uploaded' before the client PUT actually succeeds.
  await db
    .from('case_documents')
    .update({
      storage_path: storagePath,
      file_name: safeName,
      uploaded_by: actor.name,
      document_date: todayDubaiIso(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', docId);

  const vaultId = `VLT-${String(doc.id).replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
  await db.from('master_vault_index').upsert(
    {
      id: vaultId,
      code: vaultId.slice(0, 24),
      file_name: safeName,
      bucket: 'client-vault',
      storage_path: storagePath,
      entity_type: 'case_document',
      entity_id: doc.case_id,
      uploaded_by: actor.id,
      verified: false,
    },
    { onConflict: 'id' },
  );

  await logAudit(actor, 'case_documents', doc.id, 'VAULT_UPLOAD_URL_SIGNED', {
    caseId: doc.case_id,
    fileName: safeName,
  });

  return { signedUrl: signed.signedUrl, token: signed.token, storagePath };
}

export async function bookPropertyValuation(
  input: {
    caseId: string;
    bankKey: string;
    valuationCompany: string;
    accessContact: string;
    bookedDate: string;
    feeAed?: number;
    notes?: string;
  },
  actor: SessionUser,
) {
  await assertCaseAccess(input.caseId, actor);
  const bankKey = clampString(input.bankKey, 40);
  const valuationCompany = clampString(input.valuationCompany, 120);
  const accessContact = clampString(input.accessContact, 200);
  const bookedDate = clampString(input.bookedDate, 40);
  const notes = clampString(input.notes, 2000);
  if (!valuationCompany || !bookedDate || Number.isNaN(Date.parse(bookedDate))) {
    throw new Error('Valuation company and a valid booked date are required.');
  }
  const db = await getSupabaseAdmin();
  const { data: existingVal } = await db
    .from('case_valuations')
    .select('id,status,booked_date')
    .eq('case_id', input.caseId)
    .eq('bank_key', bankKey)
    .in('status', ['Booked', 'Scheduled', 'In Progress'])
    .maybeSingle();
  if (existingVal) {
    throw new Error(
      `CONFLICT: An active valuation (${existingVal.booked_date || existingVal.status}) is already booked for ${bankKey} on this case.`,
    );
  }

  const { data: val, error } = await db
    .from('case_valuations')
    .insert({
      case_id: input.caseId,
      bank_key: bankKey,
      valuation_company: valuationCompany,
      access_contact: accessContact,
      booked_date: bookedDate,
      fee_aed: parseFiniteNumber(input.feeAed, { fallback: 3150, min: 0, max: 100_000 }),
      status: 'Booked',
      notes,
    })
    .select('*')
    .single();
  if (error || !val) throw new Error(`Valuation booking failed: ${error?.message}`);

  await db.from('calendar_events').insert({
    title: `Valuation: ${valuationCompany}`,
    event_type: 'Valuation',
    starts_at: bookedDate,
    location: accessContact,
    assigned_to: actor.id,
    case_id: input.caseId,
    status: 'Scheduled',
    notes: clampString(`[VAL:${val.id}] ${notes}`.trim(), 2000),
  });

  await logAudit(actor, 'case_valuations', val.id, 'VALUATION_BOOKED', {
    caseId: input.caseId,
    company: valuationCompany,
  });

  return val;
}
