import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { genericError } from '@/lib/security/guards';
import { requireSession } from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { createOwnerApproval, logAudit } from '@/lib/auth/approvals';
import { generatePintAeXml, validateCorporateAccountChannel } from '@/lib/compliance/statutory';
import { clampString, sanitizeHeaderFileName } from '@/lib/security/guards';

export async function GET(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (auth.user.role !== 'OWNER' && auth.user.role !== 'OFFICE_ADMIN') {
    return NextResponse.json({ error: 'Accounts restricted to Owners & Office Admin' }, { status: 403 });
  }

  const url = new URL(req.url);
  const pintInvoiceId = url.searchParams.get('pintInvoiceId');
  const db = await getSupabaseAdmin();

  if (pintInvoiceId) {
    const [{ data: inv }, { data: trnSetting }] = await Promise.all([
      db.from('invoices').select('*').eq('id', pintInvoiceId).maybeSingle(),
      db.from('app_settings').select('value').eq('key', 'company_trn').maybeSingle(),
    ]);
    if (!inv) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    const configuredTrn = String(
      (trnSetting?.value as { trn?: string; value?: string } | null)?.trn ||
        (trnSetting?.value as { value?: string } | null)?.value ||
        (typeof trnSetting?.value === 'string' ? trnSetting.value : '') ||
        '100000000000003',
    ).trim();
    const issueDate = inv.created_at
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(String(inv.created_at)))
      : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
    const xml = generatePintAeXml({
      invoiceNo: inv.invoice_no,
      issueDate,
      sellerName: 'Betterway Mortgages LLC',
      sellerTrn: configuredTrn || '100000000000003',
      buyerName: inv.counterparty_name,
      subtotalAed: Number(inv.subtotal_aed),
      vatAmountAed: Number(inv.vat_amount_aed),
      totalAed: Number(inv.total_aed),
    });
    const safeInvFile = sanitizeHeaderFileName(`${inv.invoice_no}-PINT-AE.xml`, 'invoice-PINT-AE.xml');
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeInvFile}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  try {
    const fetchAllPages = async <T extends Record<string, unknown>>(
      table: 'invoices' | 'expenses',
      orderCol: string,
    ): Promise<T[]> => {
      const out: T[] = [];
      for (let offset = 0; offset < 25_000; offset += 1000) {
        const { data, error } = await db
          .from(table)
          .select('*')
          .order(orderCol, { ascending: false })
          .order('id', { ascending: true })
          .range(offset, offset + 999);
        if (error) throw new Error(`${table} query failed: ${error.message}`);
        if (!data || data.length === 0) break;
        out.push(...(data as T[]));
        if (data.length < 1000) break;
      }
      return out;
    };

    const [invoices, expenses, payRes, glRes, coaRes, brokersRes] = await Promise.all([
      fetchAllPages<Record<string, unknown>>('invoices', 'created_at'),
      fetchAllPages<Record<string, unknown>>('expenses', 'expense_date'),
      db.from('payout_requests').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('journal_entries').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('chart_of_accounts').select('code,name,account_type').order('code', { ascending: true }),
      db.from('rera_brokers').select('*'),
    ]);
    if (payRes.error) throw new Error(`payout_requests query failed: ${payRes.error.message}`);
    if (glRes.error) throw new Error(`journal_entries query failed: ${glRes.error.message}`);
    if (coaRes.error) throw new Error(`chart_of_accounts query failed: ${coaRes.error.message}`);
    if (brokersRes.error) throw new Error(`rera_brokers query failed: ${brokersRes.error.message}`);

    const NON_TAXABLE = new Set(['cancelled', 'canceled', 'void', 'draft', 'proforma', 'proforma invoice']);
    const activeInvoices = invoices.filter(
      (i) =>
        !NON_TAXABLE.has(String(i.status || '').trim().toLowerCase()) &&
        !String(i.invoice_type || '').toLowerCase().includes('proforma'),
    );
    const invoiceSign = (i: Record<string, unknown>): number => {
      const t = String(i.invoice_type || '').trim().toLowerCase();
      return t === 'credit note' || t === 'credit_note' || t.includes('credit note') ? -1 : 1;
    };
    const revenue = activeInvoices.reduce((s, i) => s + invoiceSign(i) * Math.abs(Number(i.subtotal_aed || 0)), 0);
    const outputVat = activeInvoices.reduce((s, i) => s + invoiceSign(i) * Math.abs(Number(i.vat_amount_aed || 0)), 0);
    const totalExp = expenses.reduce((s, e) => s + Number(e.amount_aed || 0), 0);
    const inputVat = expenses.reduce((s, e) => s + Number(e.vat_aed || 0), 0);

    return NextResponse.json({
      summary: {
        revenueAed: revenue,
        expensesAed: totalExp,
        netProfitAed: revenue - totalExp,
        outputVatAed: outputVat,
        inputVatAed: inputVat,
        netVatPayableAed: outputVat - inputVat,
      },
      invoices: invoices.slice(0, 100),
      expenses: expenses.slice(0, 100),
      payouts: payRes.data ?? [],
      journalEntries: glRes.data ?? [],
      coa: coaRes.data ?? [],
      brokers: brokersRes.data ?? [],
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: genericError(err, 'Unable to load accounting summary') },
      { status: 500 },
    );
  }
}

const MAX_FINANCIAL_AMOUNT_AED = 1_000_000_000;

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (auth.user.role !== 'OWNER' && auth.user.role !== 'OFFICE_ADMIN') {
    return NextResponse.json({ error: 'Accounts write restricted to Owners & Office Admin' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const db = await getSupabaseAdmin();
    const dubaiYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()).slice(0, 4);

    if (body.kind === 'payout') {
      const amountAed = Number(body.amountAed);
      if (!Number.isFinite(amountAed) || amountAed <= 0 || amountAed > MAX_FINANCIAL_AMOUNT_AED) {
        return NextResponse.json({ error: 'Payout amountAed must be a positive number up to AED 1,000,000,000.' }, { status: 400 });
      }
      if (!body.brokerId) {
        return NextResponse.json(
          { error: 'CORPORATE_ACCOUNT_GUARD: Select a registered RERA Partner Brokerage verified in Master Log before initiating payout.' },
          { status: 400 },
        );
      }
      const { data: broker, error: brokerErr } = await db
        .from('rera_brokers')
        .select('id,agency_name,orn_number,corporate_iban,corporate_bank_verified,bank_name')
        .eq('id', body.brokerId)
        .maybeSingle();
      if (brokerErr) throw new Error(brokerErr.message);
      if (!broker) {
        return NextResponse.json({ error: 'CORPORATE_ACCOUNT_GUARD: Registered RERA Partner Brokerage not found.' }, { status: 400 });
      }
      const submittedIban = String(body.destinationIban || '').replace(/\s+/g, '').toUpperCase();
      const brokerIban = String(broker.corporate_iban || '').replace(/\s+/g, '').toUpperCase();
      if (!brokerIban || submittedIban !== brokerIban) {
        return NextResponse.json(
          { error: 'CORPORATE_ACCOUNT_GUARD: Destination IBAN must match the verified corporate IBAN registered on the RERA Brokerage master record.' },
          { status: 400 },
        );
      }

      // Server-derived verification flags ONLY — never trust client-supplied ornVerified / bankLetterVerified booleans!
      validateCorporateAccountChannel({
        payeeAccountType: String(body.payeeAccountType || 'CORPORATE'),
        destinationIban: brokerIban,
        channelNote: String(body.channelNote || ''),
        ornVerified: Boolean(broker.orn_number && String(broker.orn_number).trim().length >= 3),
        bankLetterVerified: Boolean(broker.corporate_bank_verified),
        strictIbanChecksum: true,
      });

      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: dupPayouts, error: dupPayErr } = await db
        .from('payout_requests')
        .select('id,payout_code,status,amount_aed,created_at')
        .eq('broker_id', broker.id)
        .in('status', ['PENDING_DUAL_APPROVAL', 'OWNER_1_APPROVED'])
        .gte('created_at', sinceIso)
        .limit(20);
      if (dupPayErr) throw new Error(dupPayErr.message);
      const existingOpen = (dupPayouts ?? []).find((p) => Math.abs(Number(p.amount_aed || 0) - amountAed) < 0.01);
      if (existingOpen) {
        return NextResponse.json(
          {
            error: `CONFLICT: An open payout (${existingOpen.payout_code}) for this brokerage and exact AED ${amountAed.toLocaleString()} amount already exists within the last 24 hours.`,
            existingPayoutId: existingOpen.id,
          },
          { status: 409 },
        );
      }

      const code = `PAY-${dubaiYear}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const { data: payout, error } = await db
        .from('payout_requests')
        .insert({
          payout_code: code,
          broker_id: broker.id,
          payee_name: broker.agency_name,
          payee_account_type: 'CORPORATE',
          destination_iban: brokerIban,
          bank_name: broker.bank_name || body.bankName || '',
          amount_aed: amountAed,
          vat_aed: Number(((amountAed * 5) / 100).toFixed(2)),
          orn_verified: true,
          bank_letter_verified: true,
          requested_by: auth.user.id,
          status: 'PENDING_DUAL_APPROVAL',
        })
        .select('*')
        .single();
      if (error || !payout) throw new Error(error?.message || 'Payout failed');

      const approval = await createOwnerApproval({
        approvalKind: 'PAYOUT_RELEASE',
        referenceTable: 'payout_requests',
        referenceId: payout.id,
        title: `Payout ${code} · ${broker.agency_name} (${amountAed.toLocaleString()} AED)`,
        summary: `Verified ORN ${broker.orn_number} Corporate IBAN ${brokerIban}. Requires 2-of-2 Owner sign-off (Warda + Shabib).`,
        amountAed,
        requestedBy: auth.user.id,
      });
      const { error: linkErr } = await db.from('payout_requests').update({ approval_id: approval.id }).eq('id', payout.id);
      if (linkErr) throw new Error(`Failed to link payout approval: ${linkErr.message}`);
      await logAudit(auth.user, 'payout_requests', payout.id, 'PAYOUT_REQUESTED', { code, amountAed, brokerId: broker.id });
      return NextResponse.json({ ok: true, payout, approval }, { status: 201 });
    }

    if (body.kind === 'expense') {
      const amt = Number(body.amountAed);
      if (!Number.isFinite(amt) || amt <= 0 || amt > MAX_FINANCIAL_AMOUNT_AED) {
        return NextResponse.json({ error: 'Expense amountAed must be a positive number up to AED 1,000,000,000.' }, { status: 400 });
      }
      const vendorName = clampString(body.vendorName, 160);
      const description = clampString(body.description, 500);
      const dupExpSince = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const { data: dupExps, error: dupExpErr } = await db
        .from('expenses')
        .select('id,vendor_name,amount_aed,description,created_at')
        .eq('created_by', auth.user.id)
        .eq('vendor_name', vendorName)
        .gte('created_at', dupExpSince)
        .limit(5);
      if (dupExpErr) throw new Error(dupExpErr.message);
      const existingExp = (dupExps ?? []).find(
        (e) => Math.abs(Number(e.amount_aed || 0) - amt) < 0.01 && String(e.description || '') === description,
      );
      if (existingExp) {
        return NextResponse.json(
          { error: 'CONFLICT: Duplicate expense submission detected within the last 5 minutes.', existingExpenseId: existingExp.id },
          { status: 409 },
        );
      }

      const vat = body.vatApplicable === false ? 0 : Number(((amt * 5) / 100).toFixed(2));
      const { data: exp, error } = await db
        .from('expenses')
        .insert({
          vendor_name: vendorName,
          account_code: clampString(body.accountCode || '5200', 20),
          description,
          amount_aed: amt,
          vat_aed: vat,
          payment_channel: 'Betterway Mortgages LLC Corporate Bank Account (AED)',
          created_by: auth.user.id,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      await logAudit(auth.user, 'expenses', exp.id, 'EXPENSE_RECORDED', { amountAed: amt, vatAed: vat });
      return NextResponse.json({ ok: true, expense: exp }, { status: 201 });
    }

    // Standard Bank DSA / Advisory Invoice (strictly whitelisted Betterway Corporate IBAN)
    const subtotal = Number(body.subtotalAed);
    if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > MAX_FINANCIAL_AMOUNT_AED) {
      return NextResponse.json({ error: 'Invoice subtotalAed must be a positive number up to AED 1,000,000,000.' }, { status: 400 });
    }
    const counterpartyName = clampString(body.counterpartyName, 160);
    const invoiceType = clampString(body.invoiceType || 'BANK_DSA', 40);

    const dupInvSince = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: dupInvs, error: dupInvErr } = await db
      .from('invoices')
      .select('id,invoice_no,subtotal_aed')
      .eq('created_by', auth.user.id)
      .eq('counterparty_name', counterpartyName)
      .eq('invoice_type', invoiceType)
      .gte('created_at', dupInvSince)
      .limit(5);
    if (dupInvErr) throw new Error(dupInvErr.message);
    const existingInv = (dupInvs ?? []).find((i) => Math.abs(Number(i.subtotal_aed || 0) - subtotal) < 0.01);
    if (existingInv) {
      return NextResponse.json(
        { error: `CONFLICT: Duplicate invoice (${existingInv.invoice_no}) detected within the last 5 minutes.`, existingInvoiceId: existingInv.id },
        { status: 409 },
      );
    }

    const vatAmount = Number(((subtotal * 5) / 100).toFixed(2));
    const total = Number((subtotal + vatAmount).toFixed(2));
    const invoiceNo = `BW-INV-${dubaiYear}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const { data: ibanSetting, error: ibanErr } = await db.from('app_settings').select('value').eq('key', 'corporate_ibans').maybeSingle();
    if (ibanErr) throw new Error(ibanErr.message);
    const whitelistedIbans = (
      ((ibanSetting?.value as { whitelisted?: string[] } | undefined)?.whitelisted ?? ['AE460260001015889900101'])
        .map((s) => String(s).replace(/\s+/g, '').toUpperCase())
    );
    const requestedIban = String(body.receivingCorporateIban || whitelistedIbans[0] || 'AE460260001015889900101')
      .replace(/\s+/g, '')
      .toUpperCase();
    if (!whitelistedIbans.includes(requestedIban)) {
      return NextResponse.json(
        { error: 'CORPORATE_ACCOUNT_GUARD: Receiving IBAN must match a whitelisted Betterway Mortgages LLC corporate bank account.' },
        { status: 400 },
      );
    }
    validateCorporateAccountChannel({
      payeeAccountType: 'CORPORATE',
      destinationIban: requestedIban,
      channelNote: 'Betterway Corporate Bank Account',
      ornVerified: true,
      bankLetterVerified: true,
      strictIbanChecksum: true,
    });

    const { data: inv, error } = await db
      .from('invoices')
      .insert({
        invoice_no: invoiceNo,
        invoice_type: invoiceType,
        counterparty_name: counterpartyName,
        counterparty_trn: clampString(body.counterpartyTrn, 40),
        subtotal_aed: subtotal,
        vat_rate_pct: 5,
        vat_amount_aed: vatAmount,
        total_aed: total,
        receiving_corporate_iban: requestedIban,
        payment_term: clampString(body.paymentTerm || 'Net 30', 40),
        created_by: auth.user.id,
      })
      .select('*')
      .single();
    if (error || !inv) throw new Error(error?.message || 'Invoice create failed');

    const { error: jeErr } = await db.from('journal_entries').insert({
      entry_no: `JE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      description: `Invoice ${invoiceNo} — ${clampString(body.counterpartyName, 120)}`,
      debit_account_code: '1100',
      credit_account_code: '4000',
      amount_aed: total,
      vat_code: 'STD-5',
      vat_amount_aed: vatAmount,
      corporate_account_ref: requestedIban,
      created_by: auth.user.id,
    });
    if (jeErr) throw new Error(`Journal entry insert failed: ${jeErr.message}`);

    await logAudit(auth.user, 'invoices', inv.id, 'INVOICE_ISSUED', { invoiceNo, totalAed: total });
    return NextResponse.json({ ok: true, invoice: inv }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Accounting error' }, { status: 400 });
  }
}
