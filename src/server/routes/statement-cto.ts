// Pipeline step after documents: read the client's bank statements for CTO (credit turnover) and average balance.
// A statement (PDF or photo, any language) is uploaded on the mortgage case, its text is read (text layer or OCR),
// every transaction is listed with debit / credit / balance, and the monthly CTO and average daily balance are worked out.
// The analyst can correct a line or leave a credit out; the figures are worked out again and saved.
import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { q } from '../db'
import { storage } from '../integrations/storage'
import { extractStatementText } from '../integrations/statement-extract'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import { body, logAudit, reqCtx } from './helpers'
import { MAX_RECORD_FILE_BYTES, resolveRecord } from './record-files'
import { analyzeStatement, parseStatementText, type StatementTxn } from '../../shared/mortgage/statement-analysis'

function staff(req: FastifyRequest) {
  const user = req.user
  if (!user) throw new HttpError(401, 'Authentication required')
  if (user.party_id) throw forbidden('Staff only')
  return user
}

const parseJson = <T>(raw: unknown, fallback: T): T => {
  try {
    return raw ? (JSON.parse(String(raw)) as T) : fallback
  } catch {
    return fallback
  }
}

function dto(r: Record<string, any>) {
  return {
    id: Number(r.id),
    caseId: Number(r.case_id),
    fileName: String(r.file_name || ''),
    bankName: String(r.bank_name || ''),
    accountHint: String(r.account_hint || ''),
    method: String(r.extract_method || ''),
    currency: String(r.currency || 'AED'),
    openingBalance: r.opening_balance == null ? null : Number(r.opening_balance),
    transactions: parseJson<StatementTxn[]>(r.transactions_json, []),
    summary: parseJson<Record<string, unknown>>(r.summary_json, {}),
    warnings: parseJson<string[]>(r.warnings_json, []),
    attachmentUrl: r.attachment_id ? `/api/v1/files/${r.attachment_id}` : '',
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  }
}

/** Short summary kept on the row so the pipeline board can show CTO status without reading every transaction. */
function summaryOf(txns: StatementTxn[], openingBalance: number | null, currency: string) {
  const a = analyzeStatement(txns, { openingBalance, currency })
  return {
    months: a.months.length,
    from: a.months[0]?.month ?? '',
    to: a.months[a.months.length - 1]?.month ?? '',
    totalCredits: a.totalCredits,
    avgMonthlyCredits: a.avgMonthlyCredits,
    avgBalance: a.avgBalance,
    avgMonthlyCreditsAed: a.avgMonthlyCreditsAed,
    avgBalanceAed: a.avgBalanceAed,
    checksFailed: a.checks.filter(c => !c.ok).map(c => c.label),
  }
}

function saveNew(user: { id: number }, caseId: number, fields: { fileName: string; attachmentId: number | null; method: string; text: string; bankName: string }) {
  const parsed = parseStatementText(fields.text)
  const now = nowIso()
  const id = q.insert(
    `INSERT INTO statement_analyses(case_id, attachment_id, file_name, bank_name, account_hint, extract_method, currency, opening_balance, raw_text, transactions_json, summary_json, warnings_json, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    caseId,
    fields.attachmentId,
    fields.fileName.slice(0, 180),
    fields.bankName.slice(0, 80),
    parsed.accountHint,
    fields.method,
    parsed.currency,
    parsed.openingBalance,
    fields.text.slice(0, 400_000),
    JSON.stringify(parsed.transactions),
    JSON.stringify(summaryOf(parsed.transactions, parsed.openingBalance, parsed.currency)),
    JSON.stringify(parsed.warnings),
    user.id,
    now,
    now,
  )
  return dto(q.get<Record<string, any>>(`SELECT * FROM statement_analyses WHERE id = ?`, id)!)
}

function rowFor(req: FastifyRequest) {
  const user = staff(req)
  const sid = Number((req.params as { sid: string }).sid)
  const row = Number.isInteger(sid) && sid > 0 ? q.get<Record<string, any>>(`SELECT * FROM statement_analyses WHERE id = ? AND deleted_at IS NULL`, sid) : undefined
  if (!row) throw notFound('Statement not found')
  try {
    resolveRecord(user, 'case', row.case_id)
  } catch {
    throw notFound('Statement not found')
  }
  return { user, row }
}

export const statementCtoRoutes: FastifyPluginAsync = async app => {
  app.get('/api/pipeline/cases/:id/statements', async req => {
    const user = staff(req)
    const ref = resolveRecord(user, 'case', (req.params as { id: string }).id)
    const rows = q.all<Record<string, any>>(`SELECT * FROM statement_analyses WHERE case_id = ? AND deleted_at IS NULL ORDER BY id`, ref.linkId)
    return { ok: true, statements: rows.map(dto) }
  })

  // CTO status of every case the user can see, for the pipeline board.
  app.get('/api/pipeline/cto-status', async req => {
    const user = staff(req)
    const rows = q.all<Record<string, any>>(`SELECT id, case_id, summary_json FROM statement_analyses WHERE deleted_at IS NULL ORDER BY id`)
    const out: Record<string, { statements: number; avgMonthlyCreditsAed: number; avgBalanceAed: number; checksFailed: number }> = {}
    const allowed = new Map<number, boolean>()
    for (const r of rows) {
      const cid = Number(r.case_id)
      if (!allowed.has(cid)) {
        try {
          resolveRecord(user, 'case', cid)
          allowed.set(cid, true)
        } catch {
          allowed.set(cid, false)
        }
      }
      if (!allowed.get(cid)) continue
      const s = parseJson<Record<string, any>>(r.summary_json, {})
      const cur = out[cid] ?? { statements: 0, avgMonthlyCreditsAed: 0, avgBalanceAed: 0, checksFailed: 0 }
      // Several accounts: turnover and balances add up across them.
      cur.statements += 1
      cur.avgMonthlyCreditsAed += Number(s.avgMonthlyCreditsAed || 0)
      cur.avgBalanceAed += Number(s.avgBalanceAed || 0)
      cur.checksFailed += Array.isArray(s.checksFailed) ? s.checksFailed.length : 0
      out[cid] = cur
    }
    return { ok: true, cases: out }
  })

  // Upload a statement (PDF or photo). Multipart fields: optional bankName, then the file.
  app.post('/api/pipeline/cases/:id/statements', async (req, reply) => {
    const user = staff(req)
    const ref = resolveRecord(user, 'case', (req.params as { id: string }).id)
    if (!req.isMultipart()) throw bad('Send the statement as multipart form data')
    const fields: Record<string, string> = {}
    let fileName = ''
    let mime = 'application/octet-stream'
    let buf: Buffer | null = null
    for await (const part of req.parts()) {
      if (part.type === 'field') {
        fields[part.fieldname] = String(part.value ?? '').trim()
        continue
      }
      if (buf) {
        part.file.resume()
        continue
      }
      fileName = String(part.filename || 'statement').slice(0, 180)
      mime = String(part.mimetype || 'application/octet-stream').split(';')[0]!.trim().toLowerCase()
      if (!/^(application\/pdf|image\/(png|jpe?g|webp|bmp|tiff))$/.test(mime) && !/\.(pdf|png|jpe?g|webp|bmp|tiff?)$/i.test(fileName)) {
        part.file.resume()
        throw bad('Upload the statement as a PDF or a photo (JPG / PNG).')
      }
      const chunks: Buffer[] = []
      let total = 0
      for await (const chunk of part.file) {
        total += chunk.length
        if (total > MAX_RECORD_FILE_BYTES) {
          part.file.resume()
          throw new HttpError(413, 'File is larger than 25 MB')
        }
        chunks.push(chunk)
      }
      buf = Buffer.concat(chunks)
    }
    if (!buf?.length) throw bad('Choose a statement to upload')

    let extracted
    try {
      extracted = await extractStatementText(buf, mime, fileName)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/password/i.test(msg)) throw bad('This PDF is password protected. Ask the client for an unlocked copy, or paste the text instead.')
      throw bad(`Could not read the statement: ${msg}`)
    }

    // The original is kept with the case's other files.
    const key = `record-files/mortgage_cases/${ref.linkId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${fileName.replace(/[^a-z0-9._-]/gi, '_').slice(-80)}`
    const stored = await storage.putObject(key, buf, mime)
    const now = nowIso()
    const attachmentId = q.insert(
      `INSERT INTO attachments(file_name, category, link_entity, link_id, size, mime, stored_name, doc_version, created_at, updated_at, created_by)
       VALUES (?, 'Bank Statement (CTO)', 'mortgage_cases', ?, ?, ?, ?, 1, ?, ?, ?)`,
      fileName,
      ref.linkId,
      buf.byteLength,
      mime,
      stored.key,
      now,
      now,
      user.id,
    )
    const saved = saveNew(user, ref.linkId, { fileName, attachmentId, method: extracted.method, text: extracted.text, bankName: fields.bankName || '' })
    logAudit(reqCtx(req), 'statement_analyses', saved.id, 'upload', { caseId: ref.linkId, method: extracted.method, transactions: saved.transactions.length }, fileName)
    reply.code(201)
    return { ok: true, statement: saved }
  })

  // Paste statement text (copied from net banking or a statement the OCR could not read).
  app.post('/api/pipeline/cases/:id/statements/text', async (req, reply) => {
    const user = staff(req)
    const ref = resolveRecord(user, 'case', (req.params as { id: string }).id)
    const b = body<{ text?: string; bankName?: string; label?: string }>(req)
    const text = String(b.text ?? '').trim()
    if (text.length < 20) throw bad('Paste the statement lines (date, description, amounts)')
    const saved = saveNew(user, ref.linkId, { fileName: String(b.label || 'Pasted statement'), attachmentId: null, method: 'pasted', text, bankName: String(b.bankName || '') })
    logAudit(reqCtx(req), 'statement_analyses', saved.id, 'paste', { caseId: ref.linkId, transactions: saved.transactions.length })
    reply.code(201)
    return { ok: true, statement: saved }
  })

  // Analyst corrections: edited lines, credits left out or added back, opening balance, currency, bank name.
  app.put('/api/pipeline/statements/:sid', async req => {
    const { row } = rowFor(req)
    const b = body<{ transactions?: StatementTxn[]; openingBalance?: number | null; currency?: string; bankName?: string }>(req)
    const txns = Array.isArray(b.transactions) ? b.transactions : parseJson<StatementTxn[]>(row.transactions_json, [])
    if (txns.length > 20_000) throw bad('Too many transactions')
    const clean: StatementTxn[] = txns.map((t, i) => ({
      id: String(t.id || `t${i + 1}`).slice(0, 20),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(t.date)) ? String(t.date) : '',
      description: String(t.description ?? '').slice(0, 300),
      debit: Math.max(0, Number(t.debit) || 0),
      credit: Math.max(0, Number(t.credit) || 0),
      balance: t.balance == null || t.balance === ('' as unknown) ? null : Number(t.balance),
      flags: Array.isArray(t.flags) ? t.flags.filter(f => typeof f === 'string').slice(0, 8) : [],
      excluded: Boolean(t.excluded),
    })).filter(t => t.date)
    const currency = b.currency === 'USD' ? 'USD' : b.currency === 'AED' ? 'AED' : String(row.currency || 'AED')
    const opening = b.openingBalance === undefined ? (row.opening_balance == null ? null : Number(row.opening_balance)) : b.openingBalance == null ? null : Number(b.openingBalance)
    q.run(
      `UPDATE statement_analyses SET transactions_json = ?, summary_json = ?, currency = ?, opening_balance = ?, bank_name = ?, updated_at = ? WHERE id = ?`,
      JSON.stringify(clean),
      JSON.stringify(summaryOf(clean, opening, currency)),
      currency,
      opening,
      String(b.bankName ?? row.bank_name ?? '').slice(0, 80),
      nowIso(),
      row.id,
    )
    logAudit(reqCtx(req), 'statement_analyses', Number(row.id), 'update', { transactions: clean.length })
    return { ok: true, statement: dto(q.get<Record<string, any>>(`SELECT * FROM statement_analyses WHERE id = ?`, row.id)!) }
  })

  app.delete('/api/pipeline/statements/:sid', async req => {
    const { row } = rowFor(req)
    q.run(`UPDATE statement_analyses SET deleted_at = ? WHERE id = ?`, nowIso(), row.id)
    logAudit(reqCtx(req), 'statement_analyses', Number(row.id), 'delete', { caseId: row.case_id })
    return { ok: true }
  })
}
