import crypto from 'node:crypto';
import type { SessionUser } from '@/lib/domain/types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/auth/approvals';
import { PIPELINE_STAGES } from '@/lib/domain/workflow';
import {
  clampString,
  ISO_DATE_RE,
  parseFiniteNumber,
  sanitizeSafeHtml,
} from '@/lib/security/guards';

const VALID_STAGE_CODES = new Set<string>(PIPELINE_STAGES.map((s) => s.code));
const VALID_URGENCIES = new Set(['IMMEDIATE_CASH', 'VIP_PRIVATE', 'CONFIDENTIAL']);

function assertOwner(user: SessionUser) {
  if (user.role !== 'OWNER') {
    throw new Error('OWNER_ONLY: Privacy Fast Track and Executive Ledger are strictly locked to Warda Kapadia & Shabib Siraj.');
  }
}

export async function listFastTrackJobs(owner: SessionUser) {
  assertOwner(owner);
  const db = await getSupabaseAdmin();
  const { data, error } = await db
    .from('privacy_fast_track_jobs')
    .select('*')
    .or(`private_to_owner_id.is.null,private_to_owner_id.eq.${owner.id}`)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listFastTrackInvoices(owner: SessionUser) {
  assertOwner(owner);
  const db = await getSupabaseAdmin();
  const { data, error } = await db
    .from('privacy_fast_track_invoices')
    .select('*')
    .or(`private_to_owner_id.is.null,private_to_owner_id.eq.${owner.id}`)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listFastTrackDocs(owner: SessionUser) {
  assertOwner(owner);
  const db = await getSupabaseAdmin();
  const { data, error } = await db
    .from('privacy_fast_track_docs')
    .select('*')
    .or(`private_to_owner_id.is.null,private_to_owner_id.eq.${owner.id}`)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function createFastTrackJob(
  input: {
    clientName: string;
    clientPhone?: string;
    clientEmail?: string;
    propertySummary?: string;
    communityFreeform?: string;
    developerFreeform?: string;
    propertyPriceAed?: number;
    loanAmountAed?: number;
    expectedFeeAed?: number;
    urgency?: 'IMMEDIATE_CASH' | 'VIP_PRIVATE' | 'CONFIDENTIAL';
    stageCode?: string;
    targetCashDate?: string;
    notes?: string;
    privateToMeOnly?: boolean;
  },
  owner: SessionUser,
) {
  assertOwner(owner);
  const clientName = clampString(input.clientName, 160);
  if (!clientName) throw new Error('Client name is required.');
  const urgency = input.urgency && VALID_URGENCIES.has(input.urgency) ? input.urgency : 'IMMEDIATE_CASH';
  const stageCode = input.stageCode && VALID_STAGE_CODES.has(input.stageCode) ? input.stageCode : '01_ENQUIRY';
  const targetCashDate = input.targetCashDate && ISO_DATE_RE.test(input.targetCashDate) ? input.targetCashDate : null;

  const db = await getSupabaseAdmin();
  const dubaiYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()).slice(0, 4);
  const code = `FT-${dubaiYear}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const { data, error } = await db
    .from('privacy_fast_track_jobs')
    .insert({
      job_code: code,
      created_by_owner_id: owner.id,
      private_to_owner_id: input.privateToMeOnly ? owner.id : null,
      client_name: clientName,
      client_phone: clampString(input.clientPhone, 40),
      client_email: clampString(input.clientEmail, 160),
      property_summary: clampString(input.propertySummary, 240),
      community_freeform: clampString(input.communityFreeform, 120),
      developer_freeform: clampString(input.developerFreeform, 120),
      property_price_aed: parseFiniteNumber(input.propertyPriceAed, { fallback: 0, min: 0, max: 500_000_000 }),
      loan_amount_aed: parseFiniteNumber(input.loanAmountAed, { fallback: 0, min: 0, max: 500_000_000 }),
      expected_fee_aed: parseFiniteNumber(input.expectedFeeAed, { fallback: 0, min: 0, max: 50_000_000 }),
      urgency,
      stage_code: stageCode,
      target_cash_date: targetCashDate,
      notes: clampString(input.notes, 4000),
    })
    .select('*')
    .single();

  if (error || !data) throw new Error(`Fast-Track job create failed: ${error?.message}`);
  await logAudit(owner, 'privacy_fast_track_jobs', data.id, 'FAST_TRACK_CREATED', {
    jobCode: code,
    privateToMeOnly: Boolean(input.privateToMeOnly),
  });
  return data;
}

export async function createFastTrackInvoice(
  input: {
    jobId: string;
    billToName: string;
    description: string;
    subtotalAed: number;
    vatRatePct?: number;
    dueDate?: string;
  },
  owner: SessionUser,
) {
  assertOwner(owner);
  const db = await getSupabaseAdmin();
  const { data: job } = await db
    .from('privacy_fast_track_jobs')
    .select('id,private_to_owner_id,cash_status')
    .eq('id', input.jobId)
    .single();
  if (!job) throw new Error('Fast-Track job not found.');
  if (job.private_to_owner_id && job.private_to_owner_id !== owner.id) {
    throw new Error('OWNER_ONLY: Private single-owner job.');
  }

  const vatRate = parseFiniteNumber(input.vatRatePct, { fallback: 5, min: 0, max: 25 });
  const subtotal = parseFiniteNumber(input.subtotalAed, { fallback: 0, min: 0, max: 100_000_000 });
  if (subtotal <= 0) throw new Error('Invoice subtotalAed must be greater than zero.');
  const safeBillTo = clampString(input.billToName, 160);

  const dupSince = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: dupFtInv } = await db
    .from('privacy_fast_track_invoices')
    .select('*')
    .eq('job_id', job.id)
    .eq('bill_to_name', safeBillTo)
    .eq('subtotal_aed', subtotal)
    .gte('created_at', dupSince)
    .limit(1)
    .maybeSingle();
  if (dupFtInv) {
    return dupFtInv;
  }

  const vatAmount = Number(((subtotal * vatRate) / 100).toFixed(2));
  const total = Number((subtotal + vatAmount).toFixed(2));
  const dubaiYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()).slice(0, 4);
  const invoiceNo = `FT-INV-${dubaiYear}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const safeDueDate = input.dueDate && ISO_DATE_RE.test(input.dueDate) ? input.dueDate : null;

  const { data: ibanSetting } = await db.from('app_settings').select('value').eq('key', 'corporate_ibans').maybeSingle();
  const defaultIban = (ibanSetting?.value as { whitelisted?: string[] } | undefined)?.whitelisted?.[0] || 'AE460260001015889900101';

  const { data, error } = await db
    .from('privacy_fast_track_invoices')
    .insert({
      invoice_no: invoiceNo,
      job_id: job.id,
      created_by_owner_id: owner.id,
      private_to_owner_id: job.private_to_owner_id,
      bill_to_name: safeBillTo,
      description: clampString(input.description, 500),
      subtotal_aed: subtotal,
      vat_rate_pct: vatRate,
      vat_amount_aed: vatAmount,
      total_aed: total,
      corporate_iban: defaultIban,
      status: 'Issued',
      due_date: safeDueDate,
    })
    .select('*')
    .single();

  if (error || !data) throw new Error(`Fast-Track invoice create failed: ${error?.message}`);
  if (job.cash_status !== 'COLLECTED') {
    await db.from('privacy_fast_track_jobs').update({ cash_status: 'INVOICED' }).eq('id', job.id);
  }
  await logAudit(owner, 'privacy_fast_track_invoices', data.id, 'FAST_TRACK_INVOICE_ISSUED', {
    invoiceNo,
    total,
    privateToMeOnly: Boolean(job.private_to_owner_id),
  });
  return data;
}

export async function createFastTrackDoc(
  input: {
    jobId: string;
    docTitle: string;
    docType: string;
    bodyHtml: string;
    applySeal?: boolean;
  },
  owner: SessionUser,
) {
  assertOwner(owner);
  const db = await getSupabaseAdmin();
  const { data: job } = await db.from('privacy_fast_track_jobs').select('id,private_to_owner_id').eq('id', input.jobId).single();
  if (!job) throw new Error('Fast-Track job not found.');
  if (job.private_to_owner_id && job.private_to_owner_id !== owner.id) {
    throw new Error('OWNER_PRIVATE_LOCK: Strictly locked to the creating Co-Owner.');
  }

  const safeTitle = clampString(input.docTitle, 200);
  const safeType = clampString(input.docType || 'Executive Letter', 80);
  const safeHtml = sanitizeSafeHtml(input.bodyHtml);
  if (!safeTitle || !safeHtml) throw new Error('Document title and content are required.');

  const { data, error } = await db
    .from('privacy_fast_track_docs')
    .insert({
      job_id: job.id,
      created_by_owner_id: owner.id,
      private_to_owner_id: job.private_to_owner_id,
      doc_title: safeTitle,
      doc_type: safeType,
      body_html: safeHtml,
      sealed_by: input.applySeal ? owner.id : null,
      sealed_at: input.applySeal ? new Date().toISOString() : null,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message);
  await logAudit(owner, 'privacy_fast_track_docs', data.id, 'FAST_TRACK_DOC_CREATED', {
    docTitle: safeTitle,
    privateToMeOnly: Boolean(job.private_to_owner_id),
  });
  return data;
}

/**
 * Option A Owner-Only Consolidated P&L & UAE VAT 201 summary:
 * Merges Standard Company Ledger + Segregated Owner Privacy Fast Track Invoices privately for Warda & Shabib.
 */
/** "2026-Q4" -> Dubai-calendar quarter bounds (ISO dates, end exclusive). */
export function vatQuarterBounds(quarter: string): { from: string; to: string } | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const q = Number(m[2]);
  const startMonth = (q - 1) * 3 + 1;
  const endMonth = startMonth + 3;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { from: `${y}-${pad(startMonth)}-01`, to: endMonth > 12 ? `${y + 1}-01-01` : `${y}-${pad(endMonth)}-01` };
}

/**
 * Pass `quarter` ("2026-Q4") for one VAT 201 return period; without it the whole history is summed.
 * Credit notes: rows with negative subtotal/VAT reduce output VAT automatically (no separate credit-note table exists yet).
 */
export async function getOwnerConsolidatedVatSummary(owner: SessionUser, quarter?: string) {
  assertOwner(owner);
  const bounds = quarter ? vatQuarterBounds(quarter) : null;
  if (quarter && !bounds) throw new Error('BAD_REQUEST: quarter must look like 2026-Q4.');
  const db = await getSupabaseAdmin();

  const fetchAll = async <T extends Record<string, unknown>>(
    build: () => {
      order: (c: string, o: { ascending: boolean }) => {
        range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error?: { message: string } | null }>;
      };
    },
  ): Promise<T[]> => {
    const out: T[] = [];
    for (let offset = 0; offset < 25_000; offset += 1000) {
      const { data, error } = await build().order('id', { ascending: true }).range(offset, offset + 999);
      if (error) throw new Error(`VAT ledger query failed: ${error.message}`);
      if (!data || data.length === 0) break;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  };

  const [stdInvoices, stdExpenses, ftInvoices] = await Promise.all([
    fetchAll(() => {
      const q = db.from('invoices').select('subtotal_aed,vat_amount_aed,total_aed,status,invoice_type');
      return (bounds ? q.gte('created_at', bounds.from).lt('created_at', bounds.to) : q) as typeof q;
    }),
    fetchAll(() => {
      const q = db.from('expenses').select('amount_aed,vat_aed');
      return (bounds ? q.gte('expense_date', bounds.from).lt('expense_date', bounds.to) : q) as typeof q;
    }),
    fetchAll(() =>
      db
        .from('privacy_fast_track_invoices')
        .select('subtotal_aed,vat_amount_aed,total_aed,status')
        .or(`private_to_owner_id.is.null,private_to_owner_id.eq.${owner.id}`)
        .gte('created_at', bounds?.from ?? '1970-01-01')
        .lt('created_at', bounds?.to ?? '2999-01-01'),
    ),
  ]);

  const NON_TAXABLE_STATUSES = new Set(['void', 'cancelled', 'canceled', 'draft', 'proforma', 'proforma invoice']);
  const activeStdInvoices = (stdInvoices ?? []).filter(
    (r) =>
      !NON_TAXABLE_STATUSES.has(String(r.status || '').trim().toLowerCase()) &&
      !String(r.invoice_type || '').toLowerCase().includes('proforma'),
  );
  const activeFtInvoices = (ftInvoices ?? []).filter(
    (r) => !NON_TAXABLE_STATUSES.has(String(r.status || '').trim().toLowerCase()),
  );
  // A CREDIT_NOTE invoice always reduces the totals, whether entered as a positive or a negative amount.
  const sum = (rows: Array<Record<string, unknown>> | null, key: string) =>
    (rows ?? []).reduce((acc, r) => {
      const v = Number(r[key] || 0);
      return acc + (String(r.invoice_type || '').toUpperCase() === 'CREDIT_NOTE' ? -Math.abs(v) : v);
    }, 0);

  const standardRevenueAed = sum(activeStdInvoices, 'subtotal_aed');
  const standardOutputVatAed = sum(activeStdInvoices, 'vat_amount_aed');
  const fastTrackRevenueAed = sum(activeFtInvoices, 'subtotal_aed');
  const fastTrackOutputVatAed = sum(activeFtInvoices, 'vat_amount_aed');
  const standardExpensesAed = sum(stdExpenses, 'amount_aed');
  const inputVatRecoverableAed = sum(stdExpenses, 'vat_aed');

  const consolidatedRevenueAed = standardRevenueAed + fastTrackRevenueAed;
  const consolidatedOutputVatAed = standardOutputVatAed + fastTrackOutputVatAed;
  const netFtaVatPayableAed = Number((consolidatedOutputVatAed - inputVatRecoverableAed).toFixed(2));
  const consolidatedNetProfitAed = Number((consolidatedRevenueAed - standardExpensesAed).toFixed(2));

  return {
    period: quarter ?? 'all-time',
    standardRevenueAed,
    standardOutputVatAed,
    fastTrackRevenueAed,
    fastTrackOutputVatAed,
    standardExpensesAed,
    inputVatRecoverableAed,
    consolidatedRevenueAed,
    consolidatedOutputVatAed,
    netFtaVatPayableAed,
    consolidatedNetProfitAed,
  };
}
