import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { audit, createRecord, getDef } from '../engine'
import { generatePintAeXml } from '../../shared/mortgage/statutory'
import { getSetting, setSettings } from '../settings'
import { bad, fromCents, nowIso, parseCsv, r2, todayStr, toCents } from '../util'
import { extractProxyClientIp } from '../app'
import { getUaeEinvoicingReadiness } from './owner-home'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

export const financeRoutes: FastifyPluginAsync = async app => {
  app.get('/api/finance/statements', async req => {
    need(req, 'finance', 'view')
    const invoiceTotals = q.get<{ sub: number; vat: number; tot: number }>(
      `SELECT COALESCE(SUM(subtotal),0) AS sub, COALESCE(SUM(vat_total),0) AS vat, COALESCE(SUM(total),0) AS tot
       FROM invoices WHERE deleted_at IS NULL AND COALESCE(status,'') <> 'Void'`,
    )
    const billTotals = q.get<{ sub: number; vat: number; tot: number }>(
      `SELECT COALESCE(SUM(subtotal),0) AS sub, COALESCE(SUM(vat_total),0) AS vat, COALESCE(SUM(total),0) AS tot
       FROM bills WHERE deleted_at IS NULL AND COALESCE(status,'') <> 'Void'`,
    )
    const expenseTotals = q.get<{ net: number; vat: number }>(
      `SELECT COALESCE(SUM(amount),0) AS net, COALESCE(SUM(vat_amount),0) AS vat
       FROM expenses WHERE deleted_at IS NULL`,
    )
    const receiptsTotal = q.val<number>(`SELECT COALESCE(SUM(amount),0) FROM receipts WHERE deleted_at IS NULL AND status = 'Posted'`) ?? 0
    const paymentsTotal = q.val<number>(`SELECT COALESCE(SUM(amount),0) FROM payments WHERE deleted_at IS NULL AND status = 'Posted'`) ?? 0

    const revenueAed = fromCents(Number(invoiceTotals?.sub ?? 0))
    const operatingCostsAed = r2(fromCents(Number(billTotals?.sub ?? 0)) + fromCents(Number(expenseTotals?.net ?? 0)))
    const netProfitAed = r2(revenueAed - operatingCostsAed)

    return {
      ok: true,
      pnl: {
        revenuePreVatAed: revenueAed,
        operatingCostsPreVatAed: operatingCostsAed,
        netProfitAed,
      },
      cashflow: {
        collectedAed: fromCents(receiptsTotal),
        disbursedAed: fromCents(paymentsTotal),
        netCashflowAed: r2(fromCents(receiptsTotal - paymentsTotal)),
      },
      invoicesTotalAed: fromCents(Number(invoiceTotals?.tot ?? 0)),
      billsTotalAed: fromCents(Number(billTotals?.tot ?? 0)),
      expensesTotalAed: r2(fromCents(Number(expenseTotals?.net ?? 0)) + fromCents(Number(expenseTotals?.vat ?? 0))),
    }
  })

  app.get('/api/finance/vat201', async req => {
    need(req, 'finance', 'view')
    const query = (req.query ?? {}) as { from?: string; to?: string }
    const from = query.from || `${todayStr().slice(0, 7)}-01`
    const to = query.to || todayStr()

    const out = q.get<{ sub: number; vat: number }>(
      `SELECT COALESCE(SUM(subtotal),0) AS sub, COALESCE(SUM(vat_total),0) AS vat
       FROM invoices WHERE deleted_at IS NULL AND COALESCE(status,'') <> 'Void' AND invoice_date >= ? AND invoice_date <= ?`,
      from,
      to,
    )
    const inBills = q.get<{ sub: number; vat: number }>(
      `SELECT COALESCE(SUM(subtotal),0) AS sub, COALESCE(SUM(vat_total),0) AS vat
       FROM bills WHERE deleted_at IS NULL AND COALESCE(status,'') <> 'Void' AND bill_date >= ? AND bill_date <= ?`,
      from,
      to,
    )
    const inExp = q.get<{ sub: number; vat: number }>(
      `SELECT COALESCE(SUM(amount),0) AS sub, COALESCE(SUM(vat_amount),0) AS vat
       FROM expenses WHERE deleted_at IS NULL AND expense_date >= ? AND expense_date <= ?`,
      from,
      to,
    )

    const standardSuppliesAed = fromCents(Number(out?.sub ?? 0))
    const outputVatAed = fromCents(Number(out?.vat ?? 0))
    const recoverableInputsAed = r2(fromCents(Number(inBills?.sub ?? 0)) + fromCents(Number(inExp?.sub ?? 0)))
    const inputVatAed = r2(fromCents(Number(inBills?.vat ?? 0)) + fromCents(Number(inExp?.vat ?? 0)))
    const netVatDueAed = r2(outputVatAed - inputVatAed)

    return {
      ok: true,
      period: { from, to },
      trn: getSetting('company_trn') || '',
      boxes: {
        box1_standardRatedSuppliesAed: standardSuppliesAed,
        box1_outputVat5PctAed: outputVatAed,
        box9_standardRatedExpensesAed: recoverableInputsAed,
        box9_recoverableInputVatAed: inputVatAed,
        box12_totalDueTaxAed: outputVatAed,
        box13_totalRecoverableTaxAed: inputVatAed,
        box14_netVatPayableAed: netVatDueAed,
      },
    }
  })

  app.get('/api/finance/pint-ae', async req => {
    need(req, 'finance', 'view')
    const readiness = getUaeEinvoicingReadiness(todayStr())
    const invoices = q.all(
      `SELECT id, invoice_no, invoice_date, subtotal, vat_total, total, status FROM invoices WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`,
    )
    return { ok: true, readiness, invoices }
  })

  app.post('/api/finance/pint-ae/:invoiceId/xml', async (req, reply) => {
    need(req, 'finance', 'view')
    const invoiceId = idOf((req.params as { invoiceId: string }).invoiceId)
    const inv = q.get<any>(`SELECT * FROM invoices WHERE id = ? AND deleted_at IS NULL`, invoiceId)
    if (!inv) throw bad('Invoice not found')
    const xml = generatePintAeXml({
      invoiceNo: String(inv.invoice_no || `INV-${inv.id}`),
      issueDate: String(inv.invoice_date || todayStr()),
      sellerName: String(getSetting('company_name') || 'Betterway Mortgage Broker L.L.C'),
      sellerTrn: String(getSetting('company_trn') || '100000000000003'),
      buyerName: String(inv.reference || 'Partner Lending Bank'),
      subtotalAed: fromCents(Number(inv.subtotal || 0)),
      vatAmountAed: fromCents(Number(inv.vat_total || 0)),
      totalAed: fromCents(Number(inv.total || 0)),
    })
    reply.header('content-type', 'application/xml; charset=utf-8')
    return xml
  })

  app.get('/api/finance/invoice-designer', async req => {
    need(req, 'finance', 'view')
    return {
      ok: true,
      companyName: getSetting('company_name'),
      companyTrn: getSetting('company_trn'),
      bankName: getSetting('company_bank_name'),
      iban: getSetting('company_iban'),
      swift: getSetting('company_swift'),
      footerNote: getSetting('invoice_footer_note'),
    }
  })

  app.put('/api/finance/invoice-designer', async req => {
    need(req, 'finance', 'edit')
    const b = body<Record<string, any>>(req)
    setSettings({
      ...(b.companyTrn !== undefined ? { company_trn: String(b.companyTrn) } : {}),
      ...(b.bankName !== undefined ? { company_bank_name: String(b.bankName) } : {}),
      ...(b.iban !== undefined ? { company_iban: String(b.iban) } : {}),
      ...(b.swift !== undefined ? { company_swift: String(b.swift) } : {}),
      ...(b.footerNote !== undefined ? { invoice_footer_note: String(b.footerNote) } : {}),
    })
    logAudit(reqCtx(req), 'settings', 0, 'invoice_designer_update')
    return { ok: true }
  })

  app.post('/api/finance/bank-import', async (req, reply) => {
    need(req, 'finance', 'create')
    const b = body<{ bank_account_id?: number; csv?: string }>(req)
    const csv = String(b.csv ?? '')
    if (!csv.trim()) throw bad('Bank CSV statement is required')
    const rows = parseCsv(csv)
    if (rows.length < 2) throw bad('CSV must contain header + transactions')
    const now = nowIso()
    let imported = 0
    for (const r of rows.slice(1, 501)) {
      const date = String(r[0] || todayStr()).slice(0, 10)
      const desc = String(r[1] || 'Bank Transaction').slice(0, 200)
      const amt = Number(String(r[2] || '0').replace(/[^0-9.-]/g, ''))
      if (!Number.isFinite(amt)) continue
      q.insert(
        `INSERT INTO bank_transactions(bank_account_id, txn_date, description, debit, credit, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Unreconciled', ?, ?, ?)`,
        b.bank_account_id ? Number(b.bank_account_id) : 1,
        date,
        desc,
        amt < 0 ? toCents(Math.abs(amt)) : 0,
        amt >= 0 ? toCents(amt) : 0,
        req.user!.id,
        now,
        now,
      )
      imported += 1
    }
    reply.code(201)
    return { ok: true, imported }
  })

  app.get('/api/finance/expenses', async req => {
    need(req, 'finance', 'view')
    const expenses = q.all(`SELECT * FROM expenses WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
    return { ok: true, expenses }
  })

  app.post('/api/finance/expenses', async (req, reply) => {
    need(req, 'finance', 'create')
    const rec = createRecord(getDef('expenses'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, expense: rec }
  })

  app.get('/api/finance/petty-cash', async req => {
    need(req, 'finance', 'view')
    const rows = q.all(
      `SELECT * FROM expenses WHERE deleted_at IS NULL AND lower(COALESCE(notes, '') || ' ' || COALESCE(description, '')) LIKE '%petty%'
       ORDER BY id DESC LIMIT 200`,
    )
    return { ok: true, entries: rows }
  })

  app.post('/api/finance/petty-cash', async (req, reply) => {
    need(req, 'finance', 'create')
    const b = body<Record<string, any>>(req)
    const rec = createRecord(
      getDef('expenses'),
      {
        ...b,
        notes: `[Petty Cash] ${b.notes || ''}`.trim(),
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, entry: rec }
  })
}
