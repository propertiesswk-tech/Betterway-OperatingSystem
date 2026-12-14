import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { genericError } from '@/lib/security/guards';
import { requireSession } from '@/lib/auth/session';
import { logAudit } from '@/lib/auth/approvals';
import { deleteSetting, listSettings, readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { clampString, parseFiniteNumber } from '@/lib/security/guards';
import {
  buildDemoExpenseHubState,
  canManageCompanyLedger,
  canViewAllStaffClaims,
  computeCompanyExpensesSummary,
  computePettyCashLedger,
  computeStaffClaimsSummary,
  computeVatSplit,
  dubaiTodayIso,
  round2,
  sanitizeProofAttachments,
  validateProofOrDescription,
  type CompanyExpenseRecord,
  type CompanyExpenseStatus,
  type ExpenseHubPayload,
  type PettyCashEntry,
  type PettyCashEntryType,
  type StaffClaimLedger,
  type StaffClaimStatus,
  type StaffExpenseClaim,
  type VatMode,
} from '@/lib/office/expenses-petty-cash';
import { getDemoExpenseHubPayload, isDemoSandboxUser } from '@/lib/demo/demo-sandbox';

const CLAIM_PREFIX = 'office:exp_claim:';
const COMPANY_PREFIX = 'office:cmp_expense:';
const PETTY_PREFIX = 'office:petty_cash:';
const META_KEY = 'office:exp_hub:meta';
const SAFE_ID_RE = /^[\w.:-]{1,80}$/;

const VALID_VAT_MODES = new Set<VatMode>(['NONE', 'ADD_5_PCT', 'INCLUSIVE_5_PCT']);
const VALID_CLAIM_LEDGERS = new Set<StaffClaimLedger>(['EXPENSE_CLAIM', 'PETTY_CASH']);
const VALID_CLAIM_STATUSES = new Set<StaffClaimStatus>(['Submitted', 'Approved', 'Reimbursed', 'Rejected']);
const VALID_COMPANY_STATUSES = new Set<CompanyExpenseStatus>(['Paid', 'Pending Payment', 'Approved']);
const VALID_PETTY_TYPES = new Set<PettyCashEntryType>(['TOP_UP', 'DISBURSEMENT']);

function isDemoSeedingEnabled(): boolean {
  return false;
}

function makeShortCode(prefix: string): string {
  const year = dubaiTodayIso().slice(0, 4);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}

function normalizeDate(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return dubaiTodayIso();
}

async function ensureDemoSeeded(actorId: string): Promise<void> {
  if (!isDemoSeedingEnabled()) return;
  const meta = await readSetting<{ seededDemo?: boolean } | null>(META_KEY, null);
  if (meta?.seededDemo) return;

  const [claims, company, petty] = await Promise.all([
    listSettings<StaffExpenseClaim>(CLAIM_PREFIX, 5),
    listSettings<CompanyExpenseRecord>(COMPANY_PREFIX, 5),
    listSettings<PettyCashEntry>(PETTY_PREFIX, 5),
  ]);
  if (Object.keys(claims).length > 0 || Object.keys(company).length > 0 || Object.keys(petty).length > 0) {
    await writeSetting(META_KEY, { seededDemo: true, initializedAt: new Date().toISOString() }, actorId);
    return;
  }

  const seed = buildDemoExpenseHubState();
  await Promise.all([
    ...seed.staffClaims.map((c) => writeSetting(`${CLAIM_PREFIX}${c.id}`, c, actorId)),
    ...seed.companyExpenses.map((e) => writeSetting(`${COMPANY_PREFIX}${e.id}`, e, actorId)),
    ...seed.pettyCash.map((p) => writeSetting(`${PETTY_PREFIX}${p.id}`, p, actorId)),
    writeSetting(META_KEY, { seededDemo: true, initializedAt: new Date().toISOString() }, actorId),
  ]);
}

function sortByDateDesc<T extends { date: string; createdAt: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

async function buildPayloadForUser(user: {
  id: string;
  role: string;
}): Promise<ExpenseHubPayload> {
  await ensureDemoSeeded(user.id);

  const isOwner = canViewAllStaffClaims(user.role);
  const canCompany = canManageCompanyLedger(user.role);

  const [claimsMap, companyMap, pettyMap] = await Promise.all([
    listSettings<StaffExpenseClaim>(CLAIM_PREFIX),
    canCompany ? listSettings<CompanyExpenseRecord>(COMPANY_PREFIX) : Promise.resolve({} as Record<string, CompanyExpenseRecord>),
    canCompany ? listSettings<PettyCashEntry>(PETTY_PREFIX) : Promise.resolve({} as Record<string, PettyCashEntry>),
  ]);

  const allClaims = sortByDateDesc(Object.values(claimsMap).filter((c) => Boolean(c && c.id)));
  const myClaims = allClaims.filter((c) => c.submittedById === user.id);

  const payload: ExpenseHubPayload = {
    todayDubai: dubaiTodayIso(),
    permissions: {
      canSubmitOwnClaim: true,
      canViewAllStaffClaims: isOwner,
      canDecideStaffClaims: isOwner,
      canManageCompanyLedger: canCompany,
    },
    myClaims,
    mySummary: computeStaffClaimsSummary(myClaims),
  };

  // STRICT OWNER-ONLY CONSOLIDATION: Never expose other staff members' claims to non-Owners!
  if (isOwner) {
    payload.allStaffClaims = allClaims;
    payload.allStaffSummary = computeStaffClaimsSummary(allClaims);
  }

  // Company Expense Sheet & Petty Cash Cashbook for Owners & Office Admin
  if (canCompany) {
    const companyExpenses = sortByDateDesc(Object.values(companyMap).filter((e) => Boolean(e && e.id)));
    const pettyEntries = Object.values(pettyMap).filter((p) => Boolean(p && p.id));
    const { rows: pettyCashLedger, summary: pettyCashSummary } = computePettyCashLedger(pettyEntries);

    payload.companyExpenses = companyExpenses;
    payload.companySummary = computeCompanyExpensesSummary(companyExpenses);
    payload.pettyCashLedger = pettyCashLedger;
    payload.pettyCashSummary = pettyCashSummary;
  }

  return payload;
}

export async function GET() {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json(getDemoExpenseHubPayload(), { headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const payload = await buildPayloadForUser(auth.user);
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: genericError(err, 'Unable to load expense sheet & petty cash ledger') },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json({ error: 'Demo Showcase expenses are read-only.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action ?? '').trim();
    const now = new Date().toISOString();
    const isOwner = canViewAllStaffClaims(auth.user.role);
    const canCompany = canManageCompanyLedger(auth.user.role);

    await ensureDemoSeeded(auth.user.id);

    /* ------------------------------------------------------------ 1. Staff Submit Own Claim */
    if (action === 'submit_claim') {
      const enteredAmount = parseFiniteNumber(body.amountAed, { fallback: 0, min: 0, max: 5_000_000 });
      if (enteredAmount <= 0) {
        return NextResponse.json({ error: 'Amount (AED) must be greater than zero.' }, { status: 400 });
      }
      const proofs = sanitizeProofAttachments(body.proofs);
      const description = clampString(body.description, 800);
      const proofRef = clampString(body.proofRef, 120);
      const proofCheck = validateProofOrDescription({ description, proofRef, proofs });
      if (!proofCheck.ok) {
        return NextResponse.json({ error: proofCheck.error }, { status: 400 });
      }

      const ledger: StaffClaimLedger = VALID_CLAIM_LEDGERS.has(String(body.ledger) as StaffClaimLedger)
        ? (String(body.ledger) as StaffClaimLedger)
        : 'EXPENSE_CLAIM';
      const vatMode: VatMode = VALID_VAT_MODES.has(String(body.vatMode) as VatMode)
        ? (String(body.vatMode) as VatMode)
        : 'NONE';
      const { netAed, vatAed, totalAed } = computeVatSplit(enteredAmount, vatMode);

      const id = `clm_${crypto.randomBytes(6).toString('hex')}`;
      const voucherNo = makeShortCode(ledger === 'PETTY_CASH' ? 'PC' : 'EXP');

      const record: StaffExpenseClaim = {
        id,
        voucherNo,
        date: normalizeDate(body.date),
        ledger,
        category: clampString(body.category || 'Other Staff Expense', 100),
        vendor: clampString(body.vendor || 'General Merchant', 160),
        description,
        proofRef,
        proofs,
        netAmountAed: netAed,
        vatAed,
        amountAed: totalAed,
        vatMode,
        paymentMethod: clampString(
          body.paymentMethod || (ledger === 'PETTY_CASH' ? 'Petty Cash Float' : 'Personal Cash'),
          60,
        ),
        caseRef: clampString(body.caseRef, 80),
        status: 'Submitted',
        // STRICT SERVER-OWNED AUTHORSHIP — never trust client submitter fields!
        submittedById: auth.user.id,
        submittedByName: auth.user.name,
        submittedByEmpCode: auth.user.empCode || '',
        submittedByRole: auth.user.role,
        submittedByDepartment: auth.user.department || '',
        ownerNote: '',
        decidedById: '',
        decidedByName: '',
        decidedAt: '',
        reimbursedChannel: '',
        linkedPettyCashId: '',
        createdAt: now,
        updatedAt: now,
      };

      await writeSetting(`${CLAIM_PREFIX}${id}`, record, auth.user.id);
      await logAudit(auth.user, 'staff_expense_claims', id, 'STAFF_CLAIM_SUBMITTED', {
        voucherNo,
        ledger,
        amountAed: totalAed,
        proofCount: proofs.length,
      }).catch(() => {});

      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, claim: record, data: payload }, { status: 201 });
    }

    /* ------------------------------------------------------------ 2. Staff Edit Own Submitted Claim */
    if (action === 'update_my_claim') {
      const id = String(body.id ?? '').trim();
      if (!SAFE_ID_RE.test(id)) {
        return NextResponse.json({ error: 'Valid claim id is required.' }, { status: 400 });
      }
      // Same lock as decide_claim, so an Owner's decision made meanwhile cannot be overwritten by this edit.
      const locked = await withSharedLock('expenses_petty_cash', async (): Promise<NextResponse | StaffExpenseClaim> => {
        const existing = await readSetting<StaffExpenseClaim | null>(`${CLAIM_PREFIX}${id}`, null);
        if (!existing) {
          return NextResponse.json({ error: 'Expense claim not found.' }, { status: 404 });
        }
        if (!isOwner && existing.submittedById !== auth.user.id) {
          return NextResponse.json({ error: 'FORBIDDEN: You can only edit your own expense claims.' }, { status: 403 });
        }
        if (!isOwner && existing.status !== 'Submitted') {
          return NextResponse.json(
            { error: 'FORBIDDEN: Approved or reimbursed claims are locked. Contact an Owner for adjustments.' },
            { status: 403 },
          );
        }

        const hasNewAmount = body.amountAed !== undefined;
        const vatMode: VatMode = VALID_VAT_MODES.has(String(body.vatMode ?? existing.vatMode) as VatMode)
          ? (String(body.vatMode ?? existing.vatMode) as VatMode)
          : existing.vatMode;
        const vatModeChanged = body.vatMode !== undefined && vatMode !== existing.vatMode;

        let netAed: number;
        let vatAed: number;
        let totalAed: number;

        if (!hasNewAmount && !vatModeChanged) {
          netAed = existing.netAmountAed;
          vatAed = existing.vatAed;
          totalAed = existing.amountAed;
        } else {
          const fallbackBase =
            vatMode === 'INCLUSIVE_5_PCT'
              ? existing.amountAed
              : existing.netAmountAed || existing.amountAed;
          const enteredAmount = parseFiniteNumber(hasNewAmount ? body.amountAed : fallbackBase, {
            fallback: 0,
            min: 0,
            max: 5_000_000,
          });
          if (enteredAmount <= 0) {
            return NextResponse.json({ error: 'Amount (AED) must be greater than zero.' }, { status: 400 });
          }
          const split = computeVatSplit(enteredAmount, vatMode);
          netAed = split.netAed;
          vatAed = split.vatAed;
          totalAed = split.totalAed;
        }
        const description = body.description !== undefined ? clampString(body.description, 800) : existing.description;
        const proofRef = body.proofRef !== undefined ? clampString(body.proofRef, 120) : existing.proofRef;
        const proofs = body.proofs !== undefined ? sanitizeProofAttachments(body.proofs) : existing.proofs;
        const proofCheck = validateProofOrDescription({ description, proofRef, proofs });
        if (!proofCheck.ok) {
          return NextResponse.json({ error: proofCheck.error }, { status: 400 });
        }

        const updated: StaffExpenseClaim = {
          ...existing,
          date: body.date ? normalizeDate(body.date) : existing.date,
          ledger: VALID_CLAIM_LEDGERS.has(String(body.ledger) as StaffClaimLedger)
            ? (String(body.ledger) as StaffClaimLedger)
            : existing.ledger,
          category: body.category !== undefined ? clampString(body.category, 100) : existing.category,
          vendor: body.vendor !== undefined ? clampString(body.vendor, 160) : existing.vendor,
          description,
          proofRef,
          proofs,
          netAmountAed: netAed,
          vatAed,
          amountAed: totalAed,
          vatMode,
          paymentMethod: body.paymentMethod !== undefined ? clampString(body.paymentMethod, 60) : existing.paymentMethod,
          caseRef: body.caseRef !== undefined ? clampString(body.caseRef, 80) : existing.caseRef,
          updatedAt: now,
        };

        await writeSetting(`${CLAIM_PREFIX}${id}`, updated, auth.user.id);
        if (updated.linkedPettyCashId) {
          const linkedPc = await readSetting<PettyCashEntry | null>(`${PETTY_PREFIX}${updated.linkedPettyCashId}`, null);
          if (linkedPc) {
            await writeSetting(
              `${PETTY_PREFIX}${updated.linkedPettyCashId}`,
              {
                ...linkedPc,
                date: updated.date,
                amountAed: round2(updated.amountAed),
                proofRef: updated.proofRef || updated.voucherNo,
                proofs: updated.proofs,
                description: `Petty cash reimbursement for ${updated.voucherNo} · ${updated.vendor}${updated.description ? ` — ${updated.description}` : ''}`.slice(0, 800),
                updatedAt: now,
              },
              auth.user.id,
            );
          }
        }
        return updated;
      });
      if (locked instanceof NextResponse) return locked;
      const updated = locked;
      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, claim: updated, data: payload });
    }

    /* ------------------------------------------------------------ 3. Owner-Only Claim Decision */
    if (action === 'decide_claim') {
      if (!isOwner) {
        return NextResponse.json(
          { error: 'OWNER_ONLY: Only Owners (Warda Kapadia & Shabib Siraj) can review and decide staff claims.' },
          { status: 403 },
        );
      }
      const id = String(body.id ?? '').trim();
      if (!SAFE_ID_RE.test(id)) {
        return NextResponse.json({ error: 'Valid claim id is required.' }, { status: 400 });
      }
      const nextStatus = String(body.status ?? '') as StaffClaimStatus;
      if (!VALID_CLAIM_STATUSES.has(nextStatus)) {
        return NextResponse.json({ error: 'Valid status (Submitted | Approved | Reimbursed | Rejected) is required.' }, { status: 400 });
      }

      const settleFromPettyCash = Boolean(body.settleFromPettyCash);
      const result = await withSharedLock('expenses_petty_cash', async () => {
        const existing = await readSetting<StaffExpenseClaim | null>(`${CLAIM_PREFIX}${id}`, null);
        if (!existing) return null;

        let linkedPettyCashId = existing.linkedPettyCashId || '';

        // Auto-sync a linked Petty Cash disbursement when Owner settles a claim directly from Petty Cash Float
        if (nextStatus === 'Reimbursed' && settleFromPettyCash && !linkedPettyCashId) {
          const pcId = `pc_${crypto.randomBytes(6).toString('hex')}`;
          const pcEntry: PettyCashEntry = {
            id: pcId,
            voucherNo: makeShortCode('PCV'),
            date: dubaiTodayIso(),
            entryType: 'DISBURSEMENT',
            category: 'Staff Claim Cash Settlement',
            partyName: `${existing.submittedByName} (${existing.submittedByEmpCode || existing.submittedByRole})`,
            description: `Petty cash reimbursement for ${existing.voucherNo} · ${existing.vendor}${existing.description ? ` — ${existing.description}` : ''}`.slice(0, 800),
            proofRef: existing.proofRef || existing.voucherNo,
            proofs: existing.proofs,
            amountAed: round2(existing.amountAed),
            recordedById: auth.user.id,
            recordedByName: auth.user.name,
            linkedClaimId: existing.id,
            linkedCompanyExpenseId: '',
            createdAt: now,
            updatedAt: now,
          };
          await writeSetting(`${PETTY_PREFIX}${pcId}`, pcEntry, auth.user.id);
          linkedPettyCashId = pcId;
        } else if (linkedPettyCashId && (nextStatus !== 'Reimbursed' || !settleFromPettyCash)) {
          await deleteSetting(`${PETTY_PREFIX}${linkedPettyCashId}`).catch(() => {});
          linkedPettyCashId = '';
        }

        const updated: StaffExpenseClaim = {
          ...existing,
          status: nextStatus,
          ownerNote: body.ownerNote !== undefined ? clampString(body.ownerNote, 400) : existing.ownerNote,
          decidedById: auth.user.id,
          decidedByName: auth.user.name,
          decidedAt: now,
          reimbursedChannel:
            nextStatus === 'Reimbursed'
              ? settleFromPettyCash
                ? 'Petty Cash Float'
                : clampString(body.reimbursedChannel || 'Corporate Bank Transfer / Payroll', 80)
              : '',
          linkedPettyCashId,
          updatedAt: now,
        };

        await writeSetting(`${CLAIM_PREFIX}${id}`, updated, auth.user.id);
        return { existing, updated, linkedPettyCashId };
      });
      if (!result) {
        return NextResponse.json({ error: 'Expense claim not found.' }, { status: 404 });
      }

      await logAudit(auth.user, 'staff_expense_claims', id, 'OWNER_CLAIM_DECIDED', {
        voucherNo: result.existing.voucherNo,
        status: nextStatus,
        settleFromPettyCash,
        linkedPettyCashId: result.linkedPettyCashId,
      }).catch(() => {});

      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, claim: result.updated, data: payload });
    }

    /* ------------------------------------------------------------ 4. Company Expense Sheet Add */
    if (action === 'add_company_expense') {
      if (!canCompany) {
        return NextResponse.json(
          { error: 'FORBIDDEN: Company Expense Sheet is restricted to Owners & Office Admin.' },
          { status: 403 },
        );
      }
      const enteredAmount = parseFiniteNumber(body.amountAed, { fallback: 0, min: 0, max: 50_000_000 });
      if (enteredAmount <= 0) {
        return NextResponse.json({ error: 'Company expense amount (AED) must be greater than zero.' }, { status: 400 });
      }
      const proofs = sanitizeProofAttachments(body.proofs);
      const description = clampString(body.description, 800);
      const proofRef = clampString(body.proofRef, 120);
      const proofCheck = validateProofOrDescription({ description, proofRef, proofs });
      if (!proofCheck.ok) {
        return NextResponse.json({ error: proofCheck.error }, { status: 400 });
      }

      const vatMode: VatMode = VALID_VAT_MODES.has(String(body.vatMode) as VatMode)
        ? (String(body.vatMode) as VatMode)
        : 'ADD_5_PCT';
      const { netAed, vatAed, totalAed } = computeVatSplit(enteredAmount, vatMode);
      const paymentChannel = clampString(body.paymentChannel || 'Corporate Bank Transfer', 80);
      const status: CompanyExpenseStatus = VALID_COMPANY_STATUSES.has(String(body.status) as CompanyExpenseStatus)
        ? (String(body.status) as CompanyExpenseStatus)
        : 'Paid';

      const id = `cmp_${crypto.randomBytes(6).toString('hex')}`;
      const refNo = makeShortCode('CMP');
      const date = normalizeDate(body.date);
      const vendor = clampString(body.vendor || 'Company Vendor', 160);
      const category = clampString(body.category || 'Other Company Operating Expense', 100);
      let linkedPettyCashId = '';

      if (paymentChannel === 'Petty Cash Float' && status === 'Paid') {
        const pcId = `pc_${crypto.randomBytes(6).toString('hex')}`;
        const pcEntry: PettyCashEntry = {
          id: pcId,
          voucherNo: makeShortCode('PCV'),
          date,
          entryType: 'DISBURSEMENT',
          category,
          partyName: vendor,
          description: `Company Expense ${refNo}${description ? ` — ${description}` : ''}`.slice(0, 800),
          proofRef: proofRef || clampString(body.invoiceNo, 80) || refNo,
          proofs,
          amountAed: totalAed,
          recordedById: auth.user.id,
          recordedByName: auth.user.name,
          linkedClaimId: '',
          linkedCompanyExpenseId: id,
          createdAt: now,
          updatedAt: now,
        };
        await writeSetting(`${PETTY_PREFIX}${pcId}`, pcEntry, auth.user.id);
        linkedPettyCashId = pcId;
      }

      const record: CompanyExpenseRecord = {
        id,
        refNo,
        date,
        category,
        vendor,
        invoiceNo: clampString(body.invoiceNo, 80),
        description,
        proofRef,
        proofs,
        netAmountAed: netAed,
        vatAed,
        amountAed: totalAed,
        vatMode,
        paymentChannel,
        status,
        recordedById: auth.user.id,
        recordedByName: auth.user.name,
        linkedPettyCashId,
        createdAt: now,
        updatedAt: now,
      };

      await writeSetting(`${COMPANY_PREFIX}${id}`, record, auth.user.id);
      await logAudit(auth.user, 'company_expense_sheet', id, 'COMPANY_EXPENSE_RECORDED', {
        refNo,
        amountAed: totalAed,
        paymentChannel,
        linkedPettyCashId,
      }).catch(() => {});

      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, expense: record, data: payload }, { status: 201 });
    }

    /* ------------------------------------------------------------ 5. Company Expense Status Update */
    if (action === 'update_company_expense_status') {
      if (!canCompany) {
        return NextResponse.json(
          { error: 'FORBIDDEN: Company Expense Sheet is restricted to Owners & Office Admin.' },
          { status: 403 },
        );
      }
      const id = String(body.id ?? '').trim();
      if (!SAFE_ID_RE.test(id)) {
        return NextResponse.json({ error: 'Valid expense id is required.' }, { status: 400 });
      }
      const status = String(body.status ?? '') as CompanyExpenseStatus;
      if (!VALID_COMPANY_STATUSES.has(status)) {
        return NextResponse.json({ error: 'Valid status (Paid | Pending Payment | Approved) is required.' }, { status: 400 });
      }

      const updated = await withSharedLock('expenses_petty_cash', async () => {
        const existing = await readSetting<CompanyExpenseRecord | null>(`${COMPANY_PREFIX}${id}`, null);
        if (!existing) return null;

        const nextChannel = body.paymentChannel ? clampString(body.paymentChannel, 80) : existing.paymentChannel;
        let linkedPettyCashId = existing.linkedPettyCashId || '';

        if (status === 'Paid' && nextChannel === 'Petty Cash Float' && !linkedPettyCashId) {
          const pcId = `pc_${crypto.randomBytes(6).toString('hex')}`;
          const pcEntry: PettyCashEntry = {
            id: pcId,
            voucherNo: makeShortCode('PCV'),
            date: dubaiTodayIso(),
            entryType: 'DISBURSEMENT',
            category: existing.category,
            partyName: existing.vendor,
            description: `Company Expense ${existing.refNo}${existing.description ? ` — ${existing.description}` : ''}`.slice(0, 800),
            proofRef: existing.proofRef || existing.invoiceNo || existing.refNo,
            proofs: existing.proofs,
            amountAed: round2(existing.amountAed),
            recordedById: auth.user.id,
            recordedByName: auth.user.name,
            linkedClaimId: '',
            linkedCompanyExpenseId: existing.id,
            createdAt: now,
            updatedAt: now,
          };
          await writeSetting(`${PETTY_PREFIX}${pcId}`, pcEntry, auth.user.id);
          linkedPettyCashId = pcId;
        } else if (linkedPettyCashId && (status !== 'Paid' || nextChannel !== 'Petty Cash Float')) {
          await deleteSetting(`${PETTY_PREFIX}${linkedPettyCashId}`).catch(() => {});
          linkedPettyCashId = '';
        }

        const nextRecord: CompanyExpenseRecord = {
          ...existing,
          status,
          paymentChannel: nextChannel,
          linkedPettyCashId,
          updatedAt: now,
        };
        await writeSetting(`${COMPANY_PREFIX}${id}`, nextRecord, auth.user.id);
        return nextRecord;
      });
      if (!updated) {
        return NextResponse.json({ error: 'Company expense record not found.' }, { status: 404 });
      }
      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, expense: updated, data: payload });
    }

    /* ------------------------------------------------------------ 6. Petty Cash Cashbook Entry */
    if (action === 'add_petty_cash') {
      if (!canCompany) {
        return NextResponse.json(
          { error: 'FORBIDDEN: Petty Cash Cashbook is restricted to Owners & Office Admin.' },
          { status: 403 },
        );
      }
      const amountAed = parseFiniteNumber(body.amountAed, { fallback: 0, min: 0, max: 5_000_000 });
      if (amountAed <= 0) {
        return NextResponse.json({ error: 'Petty cash amount (AED) must be greater than zero.' }, { status: 400 });
      }
      const entryType: PettyCashEntryType = VALID_PETTY_TYPES.has(String(body.entryType) as PettyCashEntryType)
        ? (String(body.entryType) as PettyCashEntryType)
        : 'DISBURSEMENT';

      const proofs = sanitizeProofAttachments(body.proofs);
      const description = clampString(body.description, 800);
      const proofRef = clampString(body.proofRef, 120);
      const proofCheck = validateProofOrDescription({ description, proofRef, proofs });
      if (!proofCheck.ok) {
        return NextResponse.json({ error: proofCheck.error }, { status: 400 });
      }

      const id = `pc_${crypto.randomBytes(6).toString('hex')}`;
      const voucherNo = makeShortCode(entryType === 'TOP_UP' ? 'PCF' : 'PCV');
      const record: PettyCashEntry = {
        id,
        voucherNo,
        date: normalizeDate(body.date),
        entryType,
        category: clampString(
          body.category || (entryType === 'TOP_UP' ? 'Opening Float / Cash Replenishment' : 'Miscellaneous Petty Cash'),
          100,
        ),
        partyName: clampString(body.partyName || (entryType === 'TOP_UP' ? 'Oud Metha HQ Petty Cash Box' : 'Office Petty Cash Vendor'), 160),
        description,
        proofRef,
        proofs,
        amountAed: round2(amountAed),
        recordedById: auth.user.id,
        recordedByName: auth.user.name,
        linkedClaimId: '',
        linkedCompanyExpenseId: '',
        createdAt: now,
        updatedAt: now,
      };

      await writeSetting(`${PETTY_PREFIX}${id}`, record, auth.user.id);
      await logAudit(auth.user, 'petty_cash_cashbook', id, `PETTY_CASH_${entryType}`, {
        voucherNo,
        amountAed: record.amountAed,
      }).catch(() => {});

      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, entry: record, data: payload }, { status: 201 });
    }

    return NextResponse.json({ error: `Unknown action "${action}".` }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Expense sheet request failed' },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json({ error: 'Demo Showcase expenses are read-only.' }, { status: 403 });
  }

  const url = new URL(req.url);
  const kind = url.searchParams.get('kind');
  const id = String(url.searchParams.get('id') ?? '').trim();

  if (!SAFE_ID_RE.test(id)) {
    return NextResponse.json({ error: 'Valid record id is required.' }, { status: 400 });
  }

  const isOwner = canViewAllStaffClaims(auth.user.role);
  const canCompany = canManageCompanyLedger(auth.user.role);

  try {
    if (kind === 'claim') {
      const existing = await readSetting<StaffExpenseClaim | null>(`${CLAIM_PREFIX}${id}`, null);
      if (!existing) return NextResponse.json({ error: 'Claim not found.' }, { status: 404 });
      if (!isOwner && existing.submittedById !== auth.user.id) {
        return NextResponse.json({ error: 'FORBIDDEN: You can only delete your own claims.' }, { status: 403 });
      }
      if (!isOwner && existing.status !== 'Submitted') {
        return NextResponse.json({ error: 'FORBIDDEN: Only submitted claims can be withdrawn by staff.' }, { status: 403 });
      }
      await deleteSetting(`${CLAIM_PREFIX}${id}`);
      if (isOwner && existing.linkedPettyCashId) {
        await deleteSetting(`${PETTY_PREFIX}${existing.linkedPettyCashId}`).catch(() => {});
      }
      await logAudit(auth.user, 'staff_expense_claims', id, 'STAFF_CLAIM_DELETED', { voucherNo: existing.voucherNo }).catch(() => {});
      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, data: payload });
    }

    if (kind === 'company_expense') {
      if (!canCompany) {
        return NextResponse.json({ error: 'FORBIDDEN: Company Expense Sheet is restricted to Owners & Office Admin.' }, { status: 403 });
      }
      const existing = await readSetting<CompanyExpenseRecord | null>(`${COMPANY_PREFIX}${id}`, null);
      if (!existing) return NextResponse.json({ error: 'Company expense not found.' }, { status: 404 });
      await deleteSetting(`${COMPANY_PREFIX}${id}`);
      if (existing.linkedPettyCashId) {
        await deleteSetting(`${PETTY_PREFIX}${existing.linkedPettyCashId}`).catch(() => {});
      }
      await logAudit(auth.user, 'company_expense_sheet', id, 'COMPANY_EXPENSE_DELETED', { refNo: existing.refNo }).catch(() => {});
      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, data: payload });
    }

    if (kind === 'petty_cash') {
      if (!canCompany) {
        return NextResponse.json({ error: 'FORBIDDEN: Petty Cash Cashbook is restricted to Owners & Office Admin.' }, { status: 403 });
      }
      const existing = await readSetting<PettyCashEntry | null>(`${PETTY_PREFIX}${id}`, null);
      if (!existing) return NextResponse.json({ error: 'Petty cash entry not found.' }, { status: 404 });
      await deleteSetting(`${PETTY_PREFIX}${id}`);
      const nowIso = new Date().toISOString();
      if (existing.linkedClaimId) {
        const claim = await readSetting<StaffExpenseClaim | null>(`${CLAIM_PREFIX}${existing.linkedClaimId}`, null);
        if (claim && claim.linkedPettyCashId === id) {
          await writeSetting(
            `${CLAIM_PREFIX}${existing.linkedClaimId}`,
            { ...claim, linkedPettyCashId: '', updatedAt: nowIso },
            auth.user.id,
          );
        }
      }
      if (existing.linkedCompanyExpenseId) {
        const exp = await readSetting<CompanyExpenseRecord | null>(`${COMPANY_PREFIX}${existing.linkedCompanyExpenseId}`, null);
        if (exp && exp.linkedPettyCashId === id) {
          await writeSetting(
            `${COMPANY_PREFIX}${existing.linkedCompanyExpenseId}`,
            { ...exp, linkedPettyCashId: '', updatedAt: nowIso },
            auth.user.id,
          );
        }
      }
      await logAudit(auth.user, 'petty_cash_cashbook', id, 'PETTY_CASH_DELETED', { voucherNo: existing.voucherNo }).catch(() => {});
      const payload = await buildPayloadForUser(auth.user);
      return NextResponse.json({ ok: true, data: payload });
    }

    return NextResponse.json({ error: 'Invalid kind parameter (claim | company_expense | petty_cash).' }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Delete failed' },
      { status: 400 },
    );
  }
}
