// Pipeline step after documents: read the client's bank statements for CTO (credit turnover) and average balance.
// A statement (PDF or photo, any language) is uploaded on the mortgage case, its text is read (text layer or OCR),
// every transaction is listed with debit / credit / balance, and the monthly CTO and average daily balance are worked out.
// The analyst can correct, add or remove a line, set its type, correct the statement period, and correct the client's
// figures the statements are checked against (kept per case); the figures are worked out again and saved.
import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { q } from '../db'
import { storage } from '../integrations/storage'
import { extractStatementText } from '../integrations/statement-extract'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import { body, logAudit, reqCtx } from './helpers'
import { MAX_RECORD_FILE_BYTES, resolveRecord } from './record-files'
import {
  analyzeStatement,
  defaultStatementPeriod,
  parseStatementPeriod,
  parseStatementText,
  TXN_FLAGS,
  type StatementPeriod,
  type StatementTxn,
  type TxnFlag,
} from '../../shared/mortgage/statement-analysis'
import { matchStatementRequirements, statementHolder, type StatementRequirements } from '../../shared/mortgage/statement-requirements'
import { getDef, rowToApi } from '../engine'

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

const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/** Text searched for the account holder's name: the first pages, where banks print it. */
const NAME_TEXT_CHARS = 20_000

/**
 * What a case needs its statements to show: the loan from the case, and what the client declared on the
 * enquiry it came from (income, employer, salary bank, EMIs, card limits, funds available).
 */
export function baseRequirementsForCase(caseId: number): StatementRequirements {
  // Through rowToApi so money comes back in dirhams (it is stored in fils).
  const caseRow = q.get<Record<string, any>>(`SELECT * FROM mortgage_cases WHERE id = ?`, caseId)
  const c: Record<string, any> = caseRow ? rowToApi(getDef('mortgage_cases'), caseRow) : {}
  const leadRow = c.lead_id ? q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ?`, c.lead_id) : undefined
  const lead: Record<string, any> = leadRow ? rowToApi(getDef('leads'), leadRow) : {}
  const profile = String(c.employment_profile || lead.employment_type || 'salaried')
  const leadIncome = num(lead.monthly_income_aed)
  const assessed = num(c.assessed_income_aed)
  // Salaried: the base salary the client declared. Self-employed: the income assessed on the case, else the declared one.
  const declaredIncome = /self_employed/.test(profile) ? (assessed && assessed > 0 ? assessed : leadIncome) : leadIncome && leadIncome > 0 ? leadIncome : assessed
  const emis = [lead.personal_loan_emi_aed, lead.car_loan_emi_aed, lead.existing_mortgage_emi_aed, lead.other_emi_aed].map(num)
  return {
    clientName: String(c.client_name || lead.company || ''),
    coBorrowerName: String(c.co_borrower_name || ''),
    employmentProfile: profile,
    residency: String(c.residency || lead.residency || 'expat_resident'),
    declaredIncomeAed: declaredIncome && declaredIncome > 0 ? declaredIncome : null,
    employerName: String(lead.employer_name || ''),
    salaryBank: String(lead.salary_bank || ''),
    declaredEmisAed: emis.some(v => v != null) ? emis.reduce<number>((s, v) => s + (v ?? 0), 0) : null,
    creditCardLimitsAed: num(lead.credit_card_limits_aed) ?? 0,
    propertyValueAed: num(c.property_value_aed) ?? 0,
    loanAmountAed: num(c.loan_amount_aed) ?? 0,
    tenorYears: num(c.tenor_years) ?? num(lead.tenure_years) ?? 25,
    ratePct: num(c.rate_pct),
    transactionType: String(c.transaction_type || ''),
    downPaymentAvailableAed: num(lead.down_payment_aed),
  }
}

// ---- The client's figures, as corrected by the analyst for this case's statement check.

const NULLABLE_NUMBERS = ['declaredIncomeAed', 'declaredEmisAed', 'ratePct', 'downPaymentAvailableAed'] as const
const NUMBERS = ['creditCardLimitsAed', 'propertyValueAed', 'loanAmountAed', 'tenorYears'] as const
const PROFILES = new Set(['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident_salaried', 'non_resident_self_employed'])
const RESIDENCIES = new Set(['expat_resident', 'uae_national', 'non_resident'])
export type StatementInputs = Partial<StatementRequirements>

function cleanInputs(raw: unknown): StatementInputs {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: Record<string, unknown> = {}
  const number = (k: string, v: unknown, max: number) => {
    const n = Number(v)
    if (!Number.isFinite(n) || n < 0 || n > max) throw bad(`${k} must be a number from 0 to ${max.toLocaleString('en-US')}`)
    return Math.round(n * 100) / 100
  }
  for (const k of NULLABLE_NUMBERS) if (k in src) out[k] = src[k] == null || src[k] === '' ? null : number(k, src[k], k === 'ratePct' ? 30 : 1e10)
  for (const k of NUMBERS) if (k in src) out[k] = src[k] == null || src[k] === '' ? (k === 'tenorYears' ? 25 : 0) : number(k, src[k], k === 'tenorYears' ? 35 : 1e10)
  if ('employmentProfile' in src) {
    if (!PROFILES.has(String(src.employmentProfile))) throw bad('Unknown employment profile')
    out.employmentProfile = String(src.employmentProfile)
  }
  if ('residency' in src) {
    if (!RESIDENCIES.has(String(src.residency))) throw bad('Unknown residency')
    out.residency = String(src.residency)
  }
  for (const k of ['employerName', 'salaryBank'] as const) if (k in src) out[k] = String(src[k] ?? '').trim().slice(0, 120)
  return out as StatementInputs
}

function savedInputs(caseId: number): { inputs: StatementInputs; updatedAt: string } {
  const row = q.get<{ inputs_json: string; updated_at: string }>(`SELECT inputs_json, updated_at FROM statement_case_inputs WHERE case_id = ?`, caseId)
  if (!row) return { inputs: {}, updatedAt: '' }
  let inputs: StatementInputs = {}
  try {
    inputs = cleanInputs(parseJson(row.inputs_json, {}))
  } catch {
    inputs = {}
  }
  return { inputs, updatedAt: String(row.updated_at || '') }
}

/** What the case's statements are checked against: the case and its enquiry, with the analyst's corrections. */
export function requirementsForCase(caseId: number): StatementRequirements {
  return { ...baseRequirementsForCase(caseId), ...savedInputs(caseId).inputs }
}

function requirementsPayload(caseId: number) {
  const base = baseRequirementsForCase(caseId)
  const saved = savedInputs(caseId)
  return { requirements: { ...base, ...saved.inputs }, requirementsBase: base, inputs: saved.inputs, inputsUpdatedAt: saved.updatedAt }
}

/** Months the averages use: the latest 6 full months salaried, 12 self-employed. */
const windowFor = (req: StatementRequirements) => (/self_employed/.test(req.employmentProfile || '') ? 12 : 6)

const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)

/** The period a stored statement covers: as saved, else assumed from its lines as of the day it was added. */
function periodOf(r: Record<string, any>, txns?: StatementTxn[]): { period: StatementPeriod | null; source: string } {
  if (isIsoDate(r.period_from) && isIsoDate(r.period_to)) return { period: { from: r.period_from, to: r.period_to }, source: String(r.period_source || 'statement') }
  const list = txns ?? parseJson<StatementTxn[]>(r.transactions_json, [])
  return { period: defaultStatementPeriod(list.map(t => t.date), String(r.created_at || '').slice(0, 10) || undefined), source: 'assumed' }
}

function dto(r: Record<string, any>, req?: StatementRequirements) {
  const transactions = parseJson<StatementTxn[]>(r.transactions_json, [])
  const { period, source } = periodOf(r, transactions)
  return {
    holder: req && r.raw_text != null ? statementHolder(String(r.raw_text).slice(0, NAME_TEXT_CHARS), req.clientName, req.coBorrowerName) : null,
    id: Number(r.id),
    caseId: Number(r.case_id),
    fileName: String(r.file_name || ''),
    bankName: String(r.bank_name || ''),
    accountHint: String(r.account_hint || ''),
    method: String(r.extract_method || ''),
    currency: String(r.currency || 'AED'),
    openingBalance: r.opening_balance == null ? null : Number(r.opening_balance),
    period,
    periodSource: source,
    transactions,
    summary: parseJson<Record<string, unknown>>(r.summary_json, {}),
    warnings: parseJson<string[]>(r.warnings_json, []),
    attachmentUrl: r.attachment_id ? `/api/v1/files/${r.attachment_id}` : '',
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  }
}

/** Short summary kept on the row so the pipeline board can show CTO status without reading every transaction. */
function summaryOf(txns: StatementTxn[], openingBalance: number | null, currency: string, period: StatementPeriod | null, window: number) {
  const a = analyzeStatement(txns, { openingBalance, currency, period, window })
  return {
    months: a.months.length,
    fullMonths: a.months.filter(m => !m.partial).length,
    averageMonths: a.averageMonths,
    from: a.months[0]?.month ?? '',
    to: a.months[a.months.length - 1]?.month ?? '',
    periodFrom: a.period?.from ?? '',
    periodTo: a.period?.to ?? '',
    totalCredits: a.totalCredits,
    avgMonthlyCredits: a.avgMonthlyCredits,
    avgBalance: a.avgBalance,
    avgMonthlyCreditsAed: a.avgMonthlyCreditsAed,
    avgBalanceAed: a.avgBalanceAed,
    checksFailed: a.checks.filter(c => !c.ok).map(c => c.label),
    lineIssues: a.lineIssues.length,
  }
}

function saveNew(user: { id: number }, caseId: number, fields: { fileName: string; attachmentId: number | null; method: string; text: string; bankName: string }) {
  const parsed = parseStatementText(fields.text)
  const now = nowIso()
  const period = parsed.period ?? defaultStatementPeriod(parsed.transactions.map(t => t.date), now.slice(0, 10))
  const req = requirementsForCase(caseId)
  const id = q.insert(
    `INSERT INTO statement_analyses(case_id, attachment_id, file_name, bank_name, account_hint, extract_method, currency, opening_balance, raw_text, transactions_json, summary_json, warnings_json, created_by, created_at, updated_at, period_from, period_to, period_source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    JSON.stringify(summaryOf(parsed.transactions, parsed.openingBalance, parsed.currency, period, windowFor(req))),
    JSON.stringify(parsed.warnings),
    user.id,
    now,
    now,
    period?.from ?? null,
    period?.to ?? null,
    parsed.period ? 'statement' : 'assumed',
  )
  return dto(q.get<Record<string, any>>(`SELECT * FROM statement_analyses WHERE id = ?`, id)!, req)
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
    const payload = requirementsPayload(ref.linkId)
    return { ok: true, statements: rows.map(r => dto(r, payload.requirements)), ...payload }
  })

  // The client's figures the statements are checked against, corrected for this case. Only what differs from the
  // enquiry and the case is kept, so a later change there still shows. An empty set goes back to the enquiry's figures.
  app.put('/api/pipeline/cases/:id/statement-inputs', async req => {
    const user = staff(req)
    const ref = resolveRecord(user, 'case', (req.params as { id: string }).id)
    const b = body<{ inputs?: unknown }>(req)
    const inputs = cleanInputs(b.inputs)
    const base = baseRequirementsForCase(ref.linkId) as unknown as Record<string, unknown>
    const changed = Object.fromEntries(Object.entries(inputs).filter(([k, v]) => base[k] !== v))
    if (!Object.keys(changed).length) {
      q.run(`DELETE FROM statement_case_inputs WHERE case_id = ?`, ref.linkId)
    } else {
      q.run(
        `INSERT INTO statement_case_inputs(case_id, inputs_json, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(case_id) DO UPDATE SET inputs_json = excluded.inputs_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        ref.linkId,
        JSON.stringify(changed),
        user.id,
        nowIso(),
      )
    }
    logAudit(reqCtx(req), 'statement_case_inputs', ref.linkId, 'update', { fields: Object.keys(changed) })
    return { ok: true, ...requirementsPayload(ref.linkId) }
  })

  // CTO status of every case the user can see, for the pipeline board.
  app.get('/api/pipeline/cto-status', async req => {
    const user = staff(req)
    const rows = q.all<Record<string, any>>(
      `SELECT id, case_id, file_name, bank_name, currency, opening_balance, transactions_json, period_from, period_to, period_source, created_at,
              SUBSTR(raw_text, 1, ${NAME_TEXT_CHARS}) AS name_text
         FROM statement_analyses WHERE deleted_at IS NULL ORDER BY id`,
    )
    const out: Record<
      string,
      {
        statements: number
        avgMonthlyCreditsAed: number
        avgBalanceAed: number
        checksFailed: number
        requirementsFailed: number
        requirementsToCheck: number
        requirementsFailedLabels: string[]
      }
    > = {}
    const byCase = new Map<number, Array<Record<string, any>>>()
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
      byCase.set(cid, [...(byCase.get(cid) ?? []), r])
    }
    // Worked out again from the lines (not the saved summary), with the case's current profile and figures.
    for (const [cid, list] of byCase) {
      const req = requirementsForCase(cid)
      const window = windowFor(req)
      const cur = { statements: 0, avgMonthlyCreditsAed: 0, avgBalanceAed: 0, checksFailed: 0, requirementsFailed: 0, requirementsToCheck: 0, requirementsFailedLabels: [] as string[] }
      let ctoFils = 0
      let balFils = 0
      for (const r of list) {
        const txns = parseJson<StatementTxn[]>(r.transactions_json, [])
        const a = analyzeStatement(txns, { openingBalance: r.opening_balance == null ? null : Number(r.opening_balance), currency: String(r.currency || 'AED'), period: periodOf(r, txns).period, window })
        // Several accounts: turnover and balances add up across them.
        cur.statements += 1
        ctoFils += Math.round(a.avgMonthlyCreditsAed * 100)
        balFils += Math.round(a.avgBalanceAed * 100)
        cur.checksFailed += a.checks.filter(c => !c.ok).length
      }
      cur.avgMonthlyCreditsAed = ctoFils / 100
      cur.avgBalanceAed = balFils / 100
      out[cid] = cur
    }
    // Does each case's set of statements meet what the case needs (salary, months, DBR, funds…)?
    for (const [cid, list] of byCase) {
      const req = requirementsForCase(cid)
      const match = matchStatementRequirements(
        list.map(r => ({
          label: String(r.bank_name || r.file_name || 'Statement'),
          bankName: String(r.bank_name || ''),
          transactions: parseJson<StatementTxn[]>(r.transactions_json, []),
          openingBalance: r.opening_balance == null ? null : Number(r.opening_balance),
          currency: String(r.currency || 'AED'),
          holder: r.name_text == null ? null : statementHolder(String(r.name_text), req.clientName, req.coBorrowerName),
          period: periodOf(r).period,
        })),
        req,
      )
      const cur = out[cid]!
      cur.requirementsFailed = match.failed
      cur.requirementsToCheck = match.toCheck
      cur.requirementsFailedLabels = match.checks.filter(c => c.status === 'fail').map(c => c.label)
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

  // Analyst corrections: edited, added or removed lines, line types, credits left out or added back, the statement
  // period, opening balance, currency, bank name. period: null goes back to the period printed on the statement
  // (or assumed from the lines).
  app.put('/api/pipeline/statements/:sid', async req => {
    const { row } = rowFor(req)
    const b = body<{ transactions?: StatementTxn[]; openingBalance?: number | null; currency?: string; bankName?: string; period?: StatementPeriod | null }>(req)
    const txns = Array.isArray(b.transactions) ? b.transactions : parseJson<StatementTxn[]>(row.transactions_json, [])
    if (txns.length > 20_000) throw bad('Too many transactions')
    const money = (v: unknown) => Math.round(Math.max(0, Number(v) || 0) * 100) / 100
    const seen = new Set<string>()
    const clean: StatementTxn[] = txns
      .map((t, i) => {
        let id = String(t.id || `t${i + 1}`).slice(0, 20)
        while (seen.has(id)) id = `${id.slice(0, 14)}-${i + 1}`
        seen.add(id)
        const bal = t.balance == null || t.balance === ('' as unknown) ? null : Number(t.balance)
        return {
          id,
          date: isIsoDate(t.date) ? String(t.date) : '',
          description: String(t.description ?? '').slice(0, 300),
          debit: money(t.debit),
          credit: money(t.credit),
          balance: bal == null || !Number.isFinite(bal) ? null : Math.round(bal * 100) / 100,
          flags: Array.isArray(t.flags) ? Array.from(new Set(t.flags.filter((f): f is TxnFlag => TXN_FLAGS.includes(f as TxnFlag)))) : [],
          excluded: Boolean(t.excluded),
        }
      })
      .filter(t => t.date)
    const currency = b.currency === 'USD' ? 'USD' : b.currency === 'AED' ? 'AED' : String(row.currency || 'AED')
    const opening = b.openingBalance === undefined ? (row.opening_balance == null ? null : Number(row.opening_balance)) : b.openingBalance == null || !Number.isFinite(Number(b.openingBalance)) ? null : Math.round(Number(b.openingBalance) * 100) / 100

    let period = periodOf(row, clean)
    if (b.period === null) {
      const printed = parseStatementPeriod(String(row.raw_text || ''))
      period = printed ? { period: printed, source: 'statement' } : { period: defaultStatementPeriod(clean.map(t => t.date), String(row.created_at || '').slice(0, 10)), source: 'assumed' }
    } else if (b.period !== undefined) {
      const { from, to } = (b.period ?? {}) as StatementPeriod
      if (!isIsoDate(from) || !isIsoDate(to)) throw bad('Enter the statement period as two dates')
      if (from > to) throw bad('The statement period ends before it starts')
      if (Date.parse(to) - Date.parse(from) > 5 * 366 * 86_400_000) throw bad('The statement period is longer than 5 years')
      if (from !== period.period?.from || to !== period.period?.to) period = { period: { from, to }, source: 'edited' }
    }
    const window = windowFor(requirementsForCase(Number(row.case_id)))
    q.run(
      `UPDATE statement_analyses SET transactions_json = ?, summary_json = ?, currency = ?, opening_balance = ?, bank_name = ?, period_from = ?, period_to = ?, period_source = ?, updated_at = ? WHERE id = ?`,
      JSON.stringify(clean),
      JSON.stringify(summaryOf(clean, opening, currency, period.period, window)),
      currency,
      opening,
      String(b.bankName ?? row.bank_name ?? '').slice(0, 80),
      period.period?.from ?? null,
      period.period?.to ?? null,
      period.source,
      nowIso(),
      row.id,
    )
    logAudit(reqCtx(req), 'statement_analyses', Number(row.id), 'update', { transactions: clean.length, period: period.period, periodSource: period.source })
    return { ok: true, statement: dto(q.get<Record<string, any>>(`SELECT * FROM statement_analyses WHERE id = ?`, row.id)!, requirementsForCase(Number(row.case_id))) }
  })

  app.delete('/api/pipeline/statements/:sid', async req => {
    const { row } = rowFor(req)
    q.run(`UPDATE statement_analyses SET deleted_at = ? WHERE id = ?`, nowIso(), row.id)
    logAudit(reqCtx(req), 'statement_analyses', Number(row.id), 'delete', { caseId: row.case_id })
    return { ok: true }
  })
}
