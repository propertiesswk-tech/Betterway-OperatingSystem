import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { getCapabilitiesForRole } from '@/lib/auth/rbac';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { assertCaseAccess, createCaseVaultUploadUrl } from '@/lib/pipeline/service';
import { logAudit } from '@/lib/auth/approvals';
import { clampString, sanitizeHeaderFileName } from '@/lib/security/guards';
import {
  buildHardMaskedVaultName,
  buildVaultPhoneIndex,
  canUserAccessVaultLead,
  isVaultPrivilegedUser,
  matchPhoneInVaultIndex,
  redactVaultSecretsFromText,
  type VaultLeadRecord,
} from '@/lib/vault/lead-vault';

const DOC_VERIFY_ROLES = new Set(['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN']);

export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const caps = getCapabilitiesForRole(auth.user.role);
  if (caps.pipelineScope === 'NONE') {
    return NextResponse.json({ error: 'FORBIDDEN: Client Document Vault is restricted from your role.' }, { status: 403 });
  }
  const url = new URL(req.url);
  const caseId = url.searchParams.get('caseId');
  const db = await getSupabaseAdmin();

  if (caseId) {
    try {
      await assertCaseAccess(caseId, auth.user);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Forbidden';
      return NextResponse.json({ error: msg }, { status: msg.startsWith('NOT_FOUND') ? 404 : 403 });
    }
  }

  const vaultPrivileged = isVaultPrivilegedUser(auth.user);
  let vaultIndex: Awaited<ReturnType<typeof buildVaultPhoneIndex>> | null = null;
  if (!vaultPrivileged) {
    try {
      vaultIndex = await buildVaultPhoneIndex();
    } catch {
      return NextResponse.json(
        { error: 'VAULT_SHIELD_UNAVAILABLE: Unable to verify Confidential Vault access.' },
        { status: 503 },
      );
    }
  }

  let caseQ = db
    .from('mortgage_cases')
    .select('id,case_code,borrower_name,borrower_phone,borrower_profile,stage_code,community,advisor_id')
    .eq('deleted_soft', false)
    .order('updated_at', { ascending: false });
  if (caps.pipelineScope === 'OWN') caseQ = caseQ.eq('advisor_id', auth.user.id);
  const { data: rawCases } = await caseQ.limit(100);

  const vaultMatchByCaseId = new Map<string, VaultLeadRecord>();
  const safeCases: Array<Record<string, unknown>> = [];
  for (const row of (rawCases ?? []) as Array<Record<string, unknown>>) {
    const { borrower_phone: rawPhone, ...rest } = row;
    if (!vaultPrivileged && vaultIndex) {
      const hit = matchPhoneInVaultIndex(vaultIndex, typeof rawPhone === 'string' ? rawPhone : null);
      if (hit) {
        if (!canUserAccessVaultLead(hit, auth.user)) {
          if (caseId && String(row.id) === caseId) {
            return NextResponse.json({ error: 'Case not found.' }, { status: 404 });
          }
          continue;
        }
        vaultMatchByCaseId.set(String(row.id), hit);
        safeCases.push({
          ...rest,
          borrower_name: buildHardMaskedVaultName(hit),
          community: redactVaultSecretsFromText(String(row.community ?? ''), hit),
          vaultLocked: true,
        });
        continue;
      }
    }
    safeCases.push(rest);
  }

  // If caller asked for a specific caseId outside the top 100 list, check its Vault status directly
  if (caseId && !vaultPrivileged && vaultIndex && !safeCases.some((c) => String(c.id) === caseId)) {
    const { data: singleCase } = await db
      .from('mortgage_cases')
      .select('id,borrower_phone')
      .eq('id', caseId)
      .maybeSingle();
    const hit = matchPhoneInVaultIndex(vaultIndex, singleCase?.borrower_phone ?? null);
    if (hit) {
      if (!canUserAccessVaultLead(hit, auth.user)) {
        return NextResponse.json({ error: 'Case not found.' }, { status: 404 });
      }
      vaultMatchByCaseId.set(caseId, hit);
    }
  }

  const selectedId = caseId || (safeCases[0]?.id ? String(safeCases[0].id) : null);
  let documents: Array<Record<string, unknown>> = [];
  if (selectedId) {
    const { data: docs } = await db
      .from('case_documents')
      .select('*')
      .eq('case_id', selectedId)
      .order('doc_category', { ascending: true });
    const vaultHit = vaultMatchByCaseId.get(selectedId) ?? null;
    documents = ((docs ?? []) as Array<Record<string, unknown>>).map((d) => {
      if (!vaultHit) return d;
      return {
        ...d,
        file_name: redactVaultSecretsFromText(String(d.file_name ?? ''), vaultHit),
        notes: redactVaultSecretsFromText(String(d.notes ?? ''), vaultHit),
      };
    });
  }

  return NextResponse.json({ cases: safeCases, selectedCaseId: selectedId, documents });
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (getCapabilitiesForRole(auth.user.role).pipelineScope === 'NONE') {
    return NextResponse.json({ error: 'FORBIDDEN: Vault actions are restricted from your role.' }, { status: 403 });
  }
  try {
    const body = (await req.json()) as {
      action: 'upload_url' | 'verify' | 'download_url';
      docId: string;
      fileName?: string;
      status?: 'Verified' | 'Rejected';
      notes?: string;
    };
    const db = await getSupabaseAdmin();
    if (body.action === 'upload_url') {
      const signed = await createCaseVaultUploadUrl(body.docId, body.fileName || 'document.pdf', auth.user);
      return NextResponse.json({ ok: true, ...signed });
    }

    const { data: docRow } = await db
      .from('case_documents')
      .select('id,case_id,storage_path,file_name,doc_name')
      .eq('id', body.docId)
      .maybeSingle();
    if (!docRow) return NextResponse.json({ error: 'Document slot not found' }, { status: 404 });
    await assertCaseAccess(docRow.case_id, auth.user);

    // Same Lead Vault rule as the listing above: a case whose phone is in the confidential vault stays hidden from others.
    if (!isVaultPrivilegedUser(auth.user)) {
      let idx: Awaited<ReturnType<typeof buildVaultPhoneIndex>>;
      try {
        idx = await buildVaultPhoneIndex();
      } catch {
        return NextResponse.json(
          { error: 'VAULT_SHIELD_UNAVAILABLE: Unable to verify Confidential Vault access.' },
          { status: 503 },
        );
      }
      const { data: caseRow } = await db
        .from('mortgage_cases')
        .select('borrower_phone')
        .eq('id', docRow.case_id)
        .maybeSingle();
      const hit = matchPhoneInVaultIndex(idx, caseRow?.borrower_phone ?? null);
      if (hit && !canUserAccessVaultLead(hit, auth.user)) {
        return NextResponse.json({ error: 'Document slot not found' }, { status: 404 });
      }
    }

    if (body.action === 'download_url') {
      if (!docRow.storage_path) return NextResponse.json({ error: 'No file uploaded yet' }, { status: 404 });
      const safeFileName = sanitizeHeaderFileName(
        String(docRow.file_name || docRow.doc_name || 'document'),
        'document',
      );
      const { data: signed, error } = await db.storage
        .from('client-vault')
        .createSignedUrl(docRow.storage_path, 300, { download: safeFileName });
      if (error || !signed) throw new Error(error?.message || 'Unable to sign download');
      await logAudit(auth.user, 'case_documents', docRow.id, 'VAULT_DOWNLOAD_URL_SIGNED', { caseId: docRow.case_id });
      return NextResponse.json({ ok: true, signedUrl: signed.signedUrl });
    }
    if (!DOC_VERIFY_ROLES.has(auth.user.role)) {
      return NextResponse.json(
        { error: 'FORBIDDEN: Only Owners, Operations Manager, or Office Admin can verify or reject KYC documents.' },
        { status: 403 },
      );
    }
    const nextStatus = body.status === 'Rejected' ? 'Rejected' : 'Verified';
    if (nextStatus === 'Verified' && !docRow.storage_path) {
      return NextResponse.json(
        { error: 'Cannot verify an empty document slot before a file is uploaded.' },
        { status: 400 },
      );
    }
    const { data: updated, error } = await db
      .from('case_documents')
      .update({
        status: nextStatus,
        verified_by: auth.user.id,
        verified_at: new Date().toISOString(),
        notes: clampString(body.notes, 1000),
      })
      .eq('id', body.docId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    const vaultId = `VLT-${String(docRow.id).replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
    await db
      .from('master_vault_index')
      .update({ verified: nextStatus === 'Verified' })
      .eq('id', vaultId)
      .then(() => undefined, () => undefined);
    await logAudit(auth.user, 'case_documents', docRow.id, `VAULT_DOC_${nextStatus.toUpperCase()}`, {
      caseId: docRow.case_id,
    });
    return NextResponse.json({ ok: true, document: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Vault action failed';
    const status = msg.startsWith('FORBIDDEN') ? 403 : msg.startsWith('CONFLICT') ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
