import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { audit, createRecord, getDef } from '../engine'
import { generatePintAeXml } from '../../shared/mortgage/statutory'
import { getSetting, setSettings } from '../settings'
import { INVOICE_SIGN } from '../domain/money-records'
import { bad, forbidden, fromCents, nowIso, parseCsv, r2, safeJson, todayStr, toCents } from '../util'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { extractProxyClientIp } from '../app'
import { getUaeEinvoicingReadiness } from './owner-home'
import { salariesPaidAed } from '../domain/salaries'
import { importLegacyOfficePapers } from './office-records'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

export const financeRoutes: FastifyPluginAsync = async app => {
  app.get('/api/finance/statements', async req => {
    need(req, 'finance', 'view')
    const invoiceTotals = q.get<{ sub: number; vat: number; tot: number }>(
      `SELECT COALESCE(SUM(subtotal * ${INVOICE_SIGN}),0) AS sub, COALESCE(SUM(vat_total * ${INVOICE_SIGN}),0) AS vat, COALESCE(SUM(total * ${INVOICE_SIGN}),0) AS tot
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
    const salariesAed = salariesPaidAed()
    const operatingCostsAed = r2(fromCents(Number(billTotals?.sub ?? 0)) + fromCents(Number(expenseTotals?.net ?? 0)) + salariesAed)
    const netProfitAed = r2(revenueAed - operatingCostsAed)

    return {
      ok: true,
      pnl: {
        revenuePreVatAed: revenueAed,
        operatingCostsPreVatAed: operatingCostsAed,
        salariesPaidAed: salariesAed,
        netProfitAed,
      },
      cashflow: {
        collectedAed: fromCents(receiptsTotal),
        disbursedAed: r2(fromCents(paymentsTotal) + salariesAed),
        netCashflowAed: r2(fromCents(receiptsTotal - paymentsTotal) - salariesAed),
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
      `SELECT COALESCE(SUM(subtotal * ${INVOICE_SIGN}),0) AS sub, COALESCE(SUM(vat_total * ${INVOICE_SIGN}),0) AS vat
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
    const trn = String(getSetting('company_trn') || '').trim()
    if (!/^\d{15}$/.test(trn)) throw bad('Add the company Tax Registration Number (15 digits) under Invoice Designer first')
    const xml = generatePintAeXml({
      invoiceNo: String(inv.invoice_no || `INV-${inv.id}`),
      issueDate: String(inv.invoice_date || todayStr()),
      sellerName: String(getSetting('company_name') || 'Betterway Mortgage Broker L.L.C'),
      sellerTrn: trn,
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

  const EXPENSE_CATEGORIES = new Set([
    'Travel',
    'Fuel',
    'Client Meeting',
    'Meals',
    'Communication',
    'Office supplies',
    'Marketing',
    'Training',
    'Other',
  ])

  const normalizeExpenseCategory = (raw: unknown): string => {
    const s = String(raw || '').trim()
    if (EXPENSE_CATEGORIES.has(s)) return s
    const up = s.toUpperCase()
    if (up.includes('TRAVEL') || up.includes('VALUATION')) return 'Travel'
    if (up.includes('FUEL') || up.includes('PARKING')) return 'Fuel'
    if (up.includes('CLIENT') || up.includes('MEETING') || up.includes('HOSPITALITY')) return 'Client Meeting'
    if (up.includes('MEAL') || up.includes('FOOD')) return 'Meals'
    if (up.includes('COMM') || up.includes('PHONE') || up.includes('SIM')) return 'Communication'
    if (up.includes('OFFICE') || up.includes('SUPPL') || up.includes('DESK')) return 'Office supplies'
    if (up.includes('MARKETING') || up.includes('PORTAL')) return 'Marketing'
    if (up.includes('TRAIN')) return 'Training'
    return 'Other'
  }

  const parseExpenseMeta = (notesRaw: unknown) => {
    const raw = String(notesRaw || '')
    const marker = '__BW_META__:'
    const idx = raw.indexOf(marker)
    if (idx === -1) return { plainNotes: raw, meta: {} as Record<string, any> }
    const plainNotes = raw.slice(0, idx).trim()
    const meta = safeJson<Record<string, any>>(raw.slice(idx + marker.length).trim(), {})
    return { plainNotes, meta }
  }

  const encodeExpenseMeta = (plainNotes: string, meta: Record<string, any>) => {
    const clean = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    if (Object.keys(clean).length === 0) return plainNotes
    return `${plainNotes ? `${plainNotes}\n` : ''}__BW_META__:${JSON.stringify(clean)}`
  }

  const hydrateExpenseRow = (row: Record<string, any>) => {
    const { plainNotes, meta } = parseExpenseMeta(row.notes)
    const amountAed = fromCents(Number(row.amount || 0))
    const vatAed = fromCents(Number(row.vat_amount || 0))
    const isPetty =
      Boolean(meta.is_petty_cash) ||
      String(meta.payment_mode || '').toLowerCase().includes('petty') ||
      String(row.notes || '').toLowerCase().includes('[petty cash]')
    return {
      ...row,
      amount_aed: amountAed,
      vat_amount_aed: vatAed,
      total_aed: r2(amountAed + vatAed),
      vendor: String(meta.vendor || ''),
      payment_mode: String(meta.payment_mode || (isPetty ? 'Petty Cash' : 'Corporate Card')),
      vat_recoverable: meta.vat_recoverable !== undefined ? Boolean(meta.vat_recoverable) : vatAed > 0,
      permanent_ref: String(meta.permanent_ref || ''),
      entry_type: String(meta.entry_type || 'OUT') as 'IN' | 'OUT',
      is_petty_cash: isPetty,
      reject_reason: String(meta.reject_reason || ''),
      receipt_file_id: meta.receipt_file_id ? Number(meta.receipt_file_id) : null,
      plain_notes: plainNotes,
    }
  }

  const resolveDefaultEmployeeId = (userId: number, email?: string): number => {
    const byUser = q.get<{ id: number }>(
      `SELECT id FROM employees WHERE deleted_at IS NULL AND (user_id = ? OR lower(email) = lower(?)) LIMIT 1`,
      userId,
      email || '',
    )
    if (byUser?.id) return byUser.id
    const anyEmp = q.get<{ id: number }>(`SELECT id FROM employees WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1`)
    if (anyEmp?.id) return anyEmp.id
    const now = nowIso()
    return q.insert(
      `INSERT INTO employees(emp_no, name, email, status, created_at, updated_at, created_by) VALUES (?, ?, ?, 'Active', ?, ?, ?)`,
      `BW-EMP-${userId}`,
      'Betterway Staff',
      email || 'info@betterwaymortgages.ae',
      now,
      now,
      userId,
    )
  }

  app.get('/api/finance/expenses', async req => {
    need(req, 'finance', 'view')
    const rows = q.all<Record<string, any>>(
      `SELECT e.*, emp.name AS employee_name, u.name AS created_by_name
       FROM expenses e
       LEFT JOIN employees emp ON emp.id = e.employee_id
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.deleted_at IS NULL
       ORDER BY e.id DESC LIMIT 1000`,
    )
    return { ok: true, expenses: rows.map(hydrateExpenseRow) }
  })

  app.post('/api/finance/expenses', async (req, reply) => {
    need(req, 'finance', 'create')
    const b = body<Record<string, any>>(req)
    const rawAmount = Number(b.amount_aed ?? b.amount ?? 0)
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw bad('Amount (AED) must be greater than zero')
    const vatRecoverable = Boolean(b.vat_recoverable)
    const rawVat = b.vat_amount_aed !== undefined ? Number(b.vat_amount_aed) : vatRecoverable ? r2(rawAmount * 0.05) : 0
    const employeeId = b.employee_id ? Number(b.employee_id) : resolveDefaultEmployeeId(req.user!.id, req.user!.email)
    const paymentMode = String(b.payment_mode || 'Corporate Card')
    const isPetty = Boolean(b.is_petty_cash) || paymentMode.toLowerCase().includes('petty')
    const notesStr = encodeExpenseMeta(String(b.notes || ''), {
      vendor: String(b.vendor || '').trim(),
      payment_mode: paymentMode,
      vat_recoverable: vatRecoverable,
      permanent_ref: String(b.permanent_ref || '').trim().toUpperCase(),
      entry_type: b.entry_type === 'IN' ? 'IN' : 'OUT',
      is_petty_cash: isPetty,
      receipt_file_id: b.receipt_file_id ? Number(b.receipt_file_id) : undefined,
    })

    const rec = createRecord(
      getDef('expenses'),
      {
        employee_id: employeeId,
        expense_date: String(b.expense_date || todayStr()),
        category: normalizeExpenseCategory(b.category),
        description: String(b.description || 'Office Expense').trim(),
        amount: rawAmount,
        vat_amount: Number.isFinite(rawVat) && rawVat >= 0 ? rawVat : 0,
        mortgage_case_id: b.mortgage_case_id ? Number(b.mortgage_case_id) : undefined,
        notes: isPetty ? `[Petty Cash] ${notesStr}` : notesStr,
      },
      reqCtx(req),
    )
    q.run(`UPDATE expenses SET status = 'Submitted', updated_at = ? WHERE id = ?`, nowIso(), rec.id)
    const fresh = q.get<Record<string, any>>(`SELECT * FROM expenses WHERE id = ?`, rec.id)
    reply.code(201)
    return { ok: true, expense: fresh ? hydrateExpenseRow(fresh) : rec }
  })

  app.post('/api/finance/expenses/:id/decide', async req => {
    const role = resolveBwRole(req.user)
    if (!isOwnerBwUser(req.user) && role !== 'OFFICE_ADMIN' && role !== 'OPERATIONS_MANAGER') {
      throw forbidden('Approving, rejecting, or marking expenses paid requires Owner / Accounts clearance')
    }
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<Record<string, any>>(`SELECT * FROM expenses WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw bad('Expense record not found')
    const b = body<{ decision?: 'APPROVED' | 'REJECTED' | 'PAID'; reason?: string }>(req)
    const decision = String(b.decision || 'APPROVED').toUpperCase()
    const nextStatus = decision === 'REJECTED' ? 'Rejected' : decision === 'PAID' ? 'Paid' : 'Approved'
    const { plainNotes, meta } = parseExpenseMeta(row.notes)
    const updatedNotes = encodeExpenseMeta(plainNotes, {
      ...meta,
      ...(decision === 'REJECTED' ? { reject_reason: String(b.reason || 'Rejected by Accounts').trim() } : {}),
    })
    q.run(
      `UPDATE expenses
       SET status = ?,
           approver_id = ?,
           paid_on = CASE WHEN ? = 'Paid' THEN ? ELSE paid_on END,
           notes = ?,
           updated_at = ?
       WHERE id = ?`,
      nextStatus,
      req.user!.id,
      nextStatus,
      todayStr(),
      updatedNotes,
      nowIso(),
      id,
    )
    logAudit(reqCtx(req), 'expenses', id, `expense_${nextStatus.toLowerCase()}`, { reason: b.reason || '' })
    const fresh = q.get<Record<string, any>>(`SELECT * FROM expenses WHERE id = ?`, id)
    return { ok: true, expense: fresh ? hydrateExpenseRow(fresh) : null }
  })

  app.get('/api/finance/expense-receipts', async req => {
    need(req, 'finance', 'view')
    const receipts = q.all(
      `SELECT id, file_name, category, link_entity, link_id, size, mime, created_at
       FROM attachments
       WHERE deleted_at IS NULL AND link_entity = 'expenses'
       ORDER BY id DESC LIMIT 1000`,
    )
    return { ok: true, receipts }
  })

  app.get('/api/finance/petty-cash-config', async req => {
    need(req, 'finance', 'view')
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'petty_cash_opening_float_aed')
    const openingFloatAed = Number(row?.value ?? 10000)
    return { ok: true, openingFloatAed: Number.isFinite(openingFloatAed) ? openingFloatAed : 10000 }
  })

  app.put('/api/finance/petty-cash-config', async req => {
    need(req, 'finance', 'edit')
    const b = body<{ openingFloatAed?: number }>(req)
    const val = Number(b.openingFloatAed ?? 10000)
    if (!Number.isFinite(val) || val < 0) throw bad('Opening float must be a non-negative AED amount')
    q.run(
      `INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      'petty_cash_opening_float_aed',
      String(r2(val)),
    )
    return { ok: true, openingFloatAed: r2(val) }
  })

  app.get('/api/finance/petty-cash', async req => {
    need(req, 'finance', 'view')
    const rows = q.all<Record<string, any>>(
      `SELECT e.*, emp.name AS employee_name
       FROM expenses e
       LEFT JOIN employees emp ON emp.id = e.employee_id
       WHERE e.deleted_at IS NULL
         AND (lower(COALESCE(e.notes, '') || ' ' || COALESCE(e.description, '')) LIKE '%petty%'
              OR COALESCE(e.notes, '') LIKE '%"is_petty_cash":true%')
       ORDER BY e.expense_date ASC, e.id ASC LIMIT 1000`,
    )
    const cfgRow = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'petty_cash_opening_float_aed')
    const openingFloatAed = Number(cfgRow?.value ?? 10000) || 10000
    return { ok: true, openingFloatAed, entries: rows.map(hydrateExpenseRow) }
  })

  app.post('/api/finance/petty-cash', async (req, reply) => {
    need(req, 'finance', 'create')
    const b = body<Record<string, any>>(req)
    const rawAmount = Number(b.amount_aed ?? b.amount ?? 0)
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw bad('Petty cash amount (AED) must be positive')
    const entryType = String(b.entry_type || 'OUT').toUpperCase() === 'IN' ? 'IN' : 'OUT'
    const employeeId = b.employee_id ? Number(b.employee_id) : resolveDefaultEmployeeId(req.user!.id, req.user!.email)
    const notesStr = encodeExpenseMeta(`[Petty Cash] ${String(b.notes || '').trim()}`.trim(), {
      vendor: String(b.vendor || (entryType === 'IN' ? 'Petty Cash Float Replenishment' : '')).trim(),
      payment_mode: 'Petty Cash',
      entry_type: entryType,
      is_petty_cash: true,
      permanent_ref: String(b.permanent_ref || '').trim().toUpperCase(),
      vat_recoverable: Boolean(b.vat_recoverable),
    })
    const rec = createRecord(
      getDef('expenses'),
      {
        employee_id: employeeId,
        expense_date: String(b.expense_date || todayStr()),
        category: normalizeExpenseCategory(b.category || 'Office supplies'),
        description: String(b.description || (entryType === 'IN' ? 'Float Replenishment' : 'Petty Cash Disbursement')).trim(),
        amount: rawAmount,
        vat_amount: b.vat_recoverable ? r2(rawAmount * 0.05) : 0,
        notes: notesStr,
      },
      reqCtx(req),
    )
    q.run(`UPDATE expenses SET status = 'Paid', paid_on = ?, updated_at = ? WHERE id = ?`, todayStr(), nowIso(), rec.id)
    const fresh = q.get<Record<string, any>>(`SELECT * FROM expenses WHERE id = ?`, rec.id)
    reply.code(201)
    return { ok: true, entry: fresh ? hydrateExpenseRow(fresh) : rec }
  })

  app.get('/api/finance/custom-invoices', async req => {
    need(req, 'finance', 'view')
    importLegacyOfficePapers()
    const rows = q.all<Record<string, any>>(
      `SELECT * FROM custom_invoices WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`,
    )
    return {
      ok: true,
      invoices: rows.map(r => ({
        ...r,
        subtotal_aed: fromCents(Number(r.subtotal || 0)),
        vat_total_aed: fromCents(Number(r.vat_total || 0)),
        total_aed_num: fromCents(Number(r.total || 0)),
        data: safeJson(r.data, {}),
      })),
    }
  })

  app.post('/api/finance/custom-invoices', async (req, reply) => {
    need(req, 'finance', 'create')
    const b = body<Record<string, any>>(req)
    const company = String(b.bill_to_company || '').trim()
    if (!company) throw bad('Bill-to bank or client company is required')
    const lines = Array.isArray(b.lines) ? b.lines : []
    const subtotalAed = r2(
      lines.reduce((acc: number, l: any) => acc + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0),
    )
    const vatAed = r2(
      lines.reduce(
        (acc: number, l: any) =>
          acc + (l.vatApplicable !== false ? (Number(l.qty) || 0) * (Number(l.unitPrice) || 0) * 0.05 : 0),
        0,
      ),
    )
    const totalAed = r2(subtotalAed + vatAed)
    const validDocTypes = new Set(['Tax Invoice', 'Bank DSA Tax Invoice', 'Proforma Invoice', 'Credit Note'])
    const docType = validDocTypes.has(String(b.doc_type)) ? String(b.doc_type) : 'Tax Invoice'
    const sellerTrn = String(getSetting('company_trn') || b.companyTrn || '').replace(/\s+/g, '')
    if (docType !== 'Proforma Invoice' && !/^\d{15}$/.test(sellerTrn)) {
      throw bad('Add the company tax number (TRN, 15 digits) in the invoice settings first. A tax invoice is not valid without it.')
    }

    const rec = createRecord(
      getDef('custom_invoices'),
      {
        permanent_ref: String(b.permanent_ref || '').trim().toUpperCase(),
        doc_type: docType,
        invoice_date: String(b.invoice_date || todayStr()),
        supply_date: String(b.supply_date || b.invoice_date || todayStr()),
        due_date: String(b.due_date || todayStr()),
        currency: 'AED',
        ex_rate: 1,
        bill_to_company: company,
        bill_to_contact: String(b.bill_to_contact || '').trim(),
        bill_to_email: String(b.bill_to_email || '').trim(),
        bill_to_phone: String(b.bill_to_phone || '').trim(),
        bill_to_trn: String(b.bill_to_trn || '').trim(),
        bill_to_address: String(b.bill_to_address || '').trim(),
        status: 'Issued',
        data: {
          lines,
          amountInWords: String(b.amountInWords || ''),
          bankName: String(b.bankName || ''),
          iban: String(b.iban || ''),
          swift: String(b.swift || ''),
          companyTrn: String(b.companyTrn || ''),
          notes: String(b.notes || ''),
        },
      },
      reqCtx(req),
    )
    q.run(
      `UPDATE custom_invoices SET subtotal = ?, vat_total = ?, total = ?, total_aed = ?, updated_at = ? WHERE id = ?`,
      toCents(subtotalAed),
      toCents(vatAed),
      toCents(totalAed),
      toCents(totalAed),
      nowIso(),
      rec.id,
    )
    const fresh = q.get<Record<string, any>>(`SELECT * FROM custom_invoices WHERE id = ?`, rec.id)
    reply.code(201)
    return {
      ok: true,
      invoice: fresh
        ? {
            ...fresh,
            subtotal_aed: fromCents(Number(fresh.subtotal || 0)),
            vat_total_aed: fromCents(Number(fresh.vat_total || 0)),
            total_aed_num: fromCents(Number(fresh.total || 0)),
            data: safeJson(fresh.data, {}),
          }
        : rec,
    }
  })
}
