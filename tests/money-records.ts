// Totals, VAT and what is paid are worked out from the lines, on every save, and the company's figures follow.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-money-'))
process.env.DATA_DIR = tmpDir

const { openDatabase, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { createSession } = await import('../src/server/auth')
const { buildApp } = await import('../src/server/app')
const { fillMissingTotals } = await import('../src/server/domain/money-records')

const db = openDatabase(path.join(tmpDir, 'money.db'))
await runInDb(db, async () => {
  syncSchema()
  await seedReference()
  const app = await buildApp(db)
  const owner = q.get<{ id: number }>(`SELECT id FROM users WHERE emp_code = 'BW-001'`)!
  const headers = { authorization: `Bearer ${createSession(owner.id, '127.0.0.1', 'test').token}`, 'x-bw-client': 'native' }
  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, want = method === 'POST' ? 201 : 200) => {
    const r = await app.inject({ method, url, headers, payload })
    assert.equal(r.statusCode, want, `${method} ${url}: ${r.body}`)
    return r.json()
  }
  const vat5 = q.val<number>(`SELECT id FROM vat_codes WHERE rate = 5 ORDER BY id LIMIT 1`)
  const bank = (await call('POST', '/api/e/parties', { name: 'A Bank', status: 'Active' })).id
  const today = new Date().toISOString().slice(0, 10)

  // An invoice of two lines, one of them without VAT.
  const inv = await call('POST', '/api/e/invoices', { party_id: bank, status: 'Posted', invoice_date: today, children: { lines: [{ description: 'Commission', qty: 1, rate: 34_000, vat_code_id: vat5 }, { description: 'Passed on', qty: 2, rate: 100.55, vat_pct: 0 }] } })
  assert.match(inv.invoice_no, /^INV\d{7}$/)
  assert.deepEqual([inv.subtotal, inv.vat_total, inv.total, inv.balance, inv.paid_amount], [34_201.1, 1_700, 35_901.1, 35_901.1, 0])

  // Changing something else keeps the totals; changing a line changes them.
  const kept = await call('PUT', `/api/e/invoices/${inv.id}`, { version: inv.version, notes: 'Sent by mail' })
  assert.equal(kept.total, 35_901.1)
  const lines = (await call('GET', `/api/e/invoices/${inv.id}`)).children.lines as { id: number }[]
  const less = await call('PUT', `/api/e/invoices/${inv.id}`, { version: kept.version, children: { lines: [{ ...lines[0], rate: 30_000 }] } })
  assert.equal(less.total, 31_500)

  // A part, then the rest. A receipt can be voided again, and no more can be allocated than was received.
  const receipt = (amount: number, more: object = {}) => ({ party_id: bank, receipt_date: today, bank_account_id: 1, amount, children: { allocations: [{ invoice_id: inv.id, amount }] }, ...more })
  const now = async () => {
    const r = await call('GET', `/api/e/invoices/${inv.id}`)
    return [r.status, r.paid_amount, r.balance]
  }
  await call('POST', '/api/e/receipts', { ...receipt(500), children: { allocations: [{ invoice_id: inv.id, amount: 900 }] } }, 400)
  await call('POST', '/api/e/receipts', receipt(10_000))
  assert.deepEqual(await now(), ['Partially paid', 10_000, 21_500])
  const rest = await call('POST', '/api/e/receipts', receipt(21_500))
  assert.deepEqual(await now(), ['Paid', 31_500, 0])
  await call('PUT', `/api/e/receipts/${rest.id}`, { version: rest.version, status: 'Void' })
  assert.deepEqual(await now(), ['Partially paid', 10_000, 21_500])

  // A credit note takes away, a proforma does not count, a void needs a reason and then counts nothing.
  await call('POST', '/api/e/invoices', { party_id: bank, doc_type: 'Credit Note', status: 'Posted', invoice_date: today, credit_reason: 'Agreed', children: { lines: [{ description: 'Less', qty: 1, rate: 1_000, vat_code_id: vat5 }] } })
  await call('POST', '/api/e/invoices', { party_id: bank, doc_type: 'Proforma Invoice', invoice_date: today, children: { lines: [{ description: 'Offer', qty: 1, rate: 9_000, vat_code_id: vat5 }] } })
  const wrong = await call('POST', '/api/e/invoices', { party_id: bank, invoice_date: today, children: { lines: [{ description: 'Wrong', qty: 1, rate: 7_000, vat_code_id: vat5 }] } })
  await call('PUT', `/api/e/invoices/${wrong.id}`, { version: wrong.version, status: 'Void' }, 400)
  assert.equal((await call('PUT', `/api/e/invoices/${wrong.id}`, { version: wrong.version, status: 'Void', void_reason: 'Wrong bank' })).balance, 0)

  // A bill and its payment.
  const bill = await call('POST', '/api/e/bills', { vendor_id: bank, vendor_invoice_no: 'V-1', bill_date: today, children: { lines: [{ description: 'Rent', qty: 1, rate: 2_000, vat_code_id: vat5 }] } })
  assert.equal(bill.total, 2_100)
  await call('POST', '/api/e/payments', { vendor_id: bank, payment_date: today, bank_account_id: 1, amount: 2_100, children: { allocations: [{ bill_id: bill.id, amount: 2_100 }] } })
  assert.equal((await call('GET', `/api/e/bills/${bill.id}`)).status, 'Paid')

  const fin = await call('GET', '/api/finance/statements')
  assert.equal(fin.pnl.revenuePreVatAed, 29_000)
  assert.equal(fin.cashflow.collectedAed, 10_000)
  assert.equal(fin.cashflow.disbursedAed, 2_100)
  const vat = await call('GET', `/api/finance/vat201?from=${today}&to=${today}`)
  assert.deepEqual([vat.boxes.box1_outputVat5PctAed, vat.boxes.box13_totalRecoverableTaxAed, vat.boxes.box14_netVatPayableAed], [1_450, 100, 1_350])

  // A quote counts its margin.
  const quote = await call('POST', '/api/e/quotations', { customer_id: bank, mode: 'Refinance Advisory', children: { lines: [{ description: 'Advice', qty: 1, rate: 7_500, cost_rate: 1_500, vat_code_id: vat5 }] } })
  assert.deepEqual([quote.total, quote.margin, quote.margin_pct], [7_875, 6_000, 80])

  // Older records without totals get them once, when the server starts.
  q.run(`UPDATE invoices SET subtotal = NULL, vat_total = NULL, total = NULL, balance = NULL WHERE id = ?`, inv.id)
  assert.equal(fillMissingTotals(), 1)
  assert.deepEqual(await now(), ['Partially paid', 10_000, 21_500])
  assert.equal(fillMissingTotals(), 0)

  // The fast way for the Owners: saves, counts and can be opened.
  const fast = await call('POST', '/api/owner-suite/fast-track-invoice', { bankName: 'A Bank', loanAmountAed: 1_000_000, dsaRatePct: 1 })
  assert.equal(q.val(`SELECT status FROM invoices WHERE id = ?`, fast.invoice.id), 'Posted')
  assert.equal((await call('POST', '/api/privacy-fast-track', { client_name: 'Someone', property_label: 'A villa' })).job.created_by, owner.id)
  await app.close()
  console.log('money-records: totals, VAT, receipts, payments, credit notes, voids and the figures agree')
})
db.close()
fs.rmSync(tmpDir, { recursive: true, force: true })
process.exit(0)
