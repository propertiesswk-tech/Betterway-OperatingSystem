// What invoices, bills, quotes, receipts and payments add up to. The lines are the source: totals, VAT, what is paid
// and what is still open are worked out here on every save, so nobody types a total and no report shows an old one.
import { q, tx } from '../db'
import { registerEntityHooks, type HookArgs, type Rec } from '../engine'
import { bad, fromCents, nowIso, r2, toCents } from '../util'

type Doc = 'invoices' | 'bills'

const PREFIX: Record<string, string> = { 'Tax Invoice': 'INV', 'Proforma Invoice': 'PRO', 'Debit Note': 'DN', 'Credit Note': 'CN' }

/** How an invoice counts in the company's figures: a credit note takes away, a proforma is only an offer. */
export const INVOICE_SIGN = `CASE COALESCE(doc_type, '') WHEN 'Credit Note' THEN -1 WHEN 'Proforma Invoice' THEN 0 ELSE 1 END`

function vatRate(line: Rec): number {
  if (line.vat_code_id) return Number(q.val(`SELECT rate FROM vat_codes WHERE id = ?`, line.vat_code_id) ?? 0)
  if (line.vat_pct !== undefined && line.vat_pct !== null && line.vat_pct !== '') return Number(line.vat_pct) || 0
  if (!line.charge_code_id) return 0
  return Number(q.val(`SELECT v.rate FROM charge_codes c JOIN vat_codes v ON v.id = c.vat_code_id WHERE c.id = ?`, line.charge_code_id) ?? 0)
}

/** Fills the amounts of each line and gives back their sums. */
function addUp(lines: Rec[], currency: string): { subtotal: number; vat: number; cost: number } {
  let subtotal = 0
  let vat = 0
  let cost = 0
  for (const l of lines) {
    const qty = l.qty === undefined || l.qty === null || l.qty === '' ? 1 : Number(l.qty) || 0
    const exchange = l.line_ccy && l.line_ccy !== currency ? Number(l.line_roe) || 1 : 1
    const pct = vatRate(l)
    l.vat_pct = pct
    l.amount = r2(qty * (Number(l.rate) || 0) * exchange)
    l.vat_amount = r2((l.amount * pct) / 100)
    l.line_total = r2(l.amount + l.vat_amount)
    l.cost_amount = r2(qty * (Number(l.cost_rate) || 0))
    subtotal += l.amount
    vat += l.vat_amount
    cost += l.cost_amount
  }
  return { subtotal: r2(subtotal), vat: r2(vat), cost: r2(cost) }
}

const linesOf = ({ children, old }: HookArgs): Rec[] => children.lines ?? (old?.children?.lines as Rec[] | undefined) ?? []

function total(rec: Rec, sums: { subtotal: number; vat: number }): void {
  const exact = r2(sums.subtotal + sums.vat)
  const whole = rec.round_total === 'Round total to whole amount' ? Math.round(exact) : exact
  rec.subtotal = sums.subtotal
  rec.vat_total = sums.vat
  rec.rounding = r2(whole - exact)
  rec.total = whole
  rec.base_total = r2(whole * (Number(rec.ex_rate) || 1))
}

function beforeDocument(a: HookArgs): void {
  const { rec, old } = a
  total(rec, addUp(linesOf(a), String(rec.currency || 'AED')))
  if (rec.status === 'Void' && old?.status !== 'Void' && !String(rec.void_reason ?? '').trim()) throw bad('Write why it is void')
  const paid = Number(old?.paid_amount ?? 0)
  // Marked as paid by hand, without a receipt: then all of it is paid.
  rec.paid_amount = rec.status === 'Paid' && old?.status !== 'Paid' && paid < rec.total ? rec.total : paid
  rec.balance = rec.status === 'Void' ? 0 : r2(rec.total - rec.paid_amount)
}

const PAID_BY: Record<Doc, { header: string; lines: string; headerId: string; docId: string }> = {
  invoices: { header: 'receipts', lines: 'receipt_allocations', headerId: 'receipt_id', docId: 'invoice_id' },
  bills: { header: 'payments', lines: 'payment_allocations', headerId: 'payment_id', docId: 'bill_id' },
}

/** What is paid of an invoice or a bill is the sum of what was allocated to it. */
function refreshPaid(doc: Doc, id: number): void {
  const p = PAID_BY[doc]
  const row = q.get<{ total: number | null; status: string }>(`SELECT total, status FROM ${doc} WHERE id = ? AND deleted_at IS NULL`, id)
  if (!row || row.status === 'Void') return
  const paid = Number(
    q.val(
      `SELECT COALESCE(SUM(l.amount), 0) FROM ${p.lines} l JOIN ${p.header} h ON h.id = l.${p.headerId}
       WHERE l.${p.docId} = ? AND l.deleted_at IS NULL AND h.deleted_at IS NULL AND COALESCE(h.status, '') NOT IN ('Void', 'Draft')`,
      id,
    ) ?? 0,
  )
  const due = Number(row.total ?? 0)
  const status = paid > 0 ? (paid >= due ? 'Paid' : 'Partially paid') : ['Paid', 'Partially paid'].includes(row.status) ? 'Posted' : row.status
  q.run(`UPDATE ${doc} SET paid_amount = ?, balance = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ?`, paid, due - paid, status, nowIso(), id)
}

function moneyRules(doc: Doc, word: string) {
  const ids = (rows: unknown) => ((rows as Rec[] | undefined) ?? []).map(r => Number(r[PAID_BY[doc].docId])).filter(Boolean)
  return {
    beforeSave({ rec, old, children }: HookArgs) {
      const rows = children.allocations ?? (old?.children?.allocations as Rec[] | undefined) ?? []
      rec.allocated = r2(rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0))
      rec.unallocated = r2((Number(rec.amount) || 0) - rec.allocated)
      if (rec.unallocated < 0) throw bad(`The ${word} together are more than the amount`)
    },
    afterSave({ old, children }: HookArgs) {
      for (const id of new Set([...ids(old?.children?.allocations), ...ids(children.allocations)])) refreshPaid(doc, id)
    },
  }
}

export function registerMoneyRules(): void {
  registerEntityHooks('invoices', { tokens: rec => ({ prefix: PREFIX[String(rec.doc_type)] ?? 'INV' }), beforeSave: beforeDocument })
  registerEntityHooks('bills', { beforeSave: beforeDocument })
  registerEntityHooks('quotations', {
    beforeSave(a) {
      const sums = addUp(linesOf(a), String(a.rec.currency || 'AED'))
      total(a.rec, sums)
      a.rec.total_cost = sums.cost
      a.rec.margin = r2(sums.subtotal - sums.cost)
      a.rec.margin_pct = sums.subtotal ? r2((a.rec.margin / sums.subtotal) * 100) : 0
    },
  })
  registerEntityHooks('receipts', moneyRules('invoices', 'invoices'))
  registerEntityHooks('payments', moneyRules('bills', 'bills'))
}

/** Invoices, bills and quotes saved before the totals were worked out have none. Once, when the server starts. */
export function fillMissingTotals(): number {
  let done = 0
  tx(() => {
    // Receipts and payments could never leave "Draft", although the money had moved.
    for (const t of ['receipts', 'payments']) q.run(`UPDATE ${t} SET status = 'Posted' WHERE status = 'Draft' AND allocated IS NULL`)
    q.run(`UPDATE invoices SET status = 'Posted', paid_amount = COALESCE(paid_amount, 0), balance = COALESCE(balance, total), base_total = COALESCE(base_total, total) WHERE status = 'Issued'`)
    for (const [table, lineTable, fk] of [['invoices', 'invoice_lines', 'invoice_id'], ['bills', 'bill_lines', 'bill_id'], ['quotations', 'quotation_lines', 'quote_id']] as const) {
      const rows = q.all<Rec>(`SELECT * FROM ${table} t WHERE t.total IS NULL AND t.deleted_at IS NULL AND EXISTS (SELECT 1 FROM ${lineTable} l WHERE l.${fk} = t.id AND l.deleted_at IS NULL) ORDER BY t.id LIMIT 5000`)
      for (const row of rows) {
        const lines = q.all<Rec>(`SELECT * FROM ${lineTable} WHERE ${fk} = ? AND deleted_at IS NULL`, row.id).map(l => ({ ...l, rate: fromCents(l.rate), cost_rate: fromCents(l.cost_rate) }) as Rec)
        const rec: Rec = { ...row }
        total(rec, addUp(lines, String(row.currency || 'AED')))
        for (const l of lines) q.run(`UPDATE ${lineTable} SET amount = ?, vat_amount = ?, vat_pct = ? WHERE id = ?`, toCents(l.amount), toCents(l.vat_amount), l.vat_pct, l.id)
        q.run(`UPDATE ${table} SET subtotal = ?, vat_total = ?, total = ? WHERE id = ?`, toCents(rec.subtotal), toCents(rec.vat_total), toCents(rec.total), row.id)
        if (table !== 'quotations') q.run(`UPDATE ${table} SET base_total = ?, paid_amount = COALESCE(paid_amount, 0), balance = ? - COALESCE(paid_amount, 0) WHERE id = ?`, toCents(rec.base_total), toCents(rec.total), row.id)
        done++
      }
    }
  })
  return done
}
