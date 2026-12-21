// Bank application forms library. Each form is downloaded from the bank's website and re-checked every day:
// when the file on the bank's site changes, the new copy is stored as the next version.
// Staff can also upload a bank's form, or add a bank web address to track (a PDF, or a forms page whose
// mortgage / home finance PDFs are then tracked one by one).
import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { q } from '../db'
import { openStored, storage } from '../integrations/storage'
import { bad, HttpError, notFound, nowIso } from '../util'
import { body, logAudit, reqCtx } from './helpers'

const MAX_FORM_BYTES = 30 * 1024 * 1024
const FETCH_TIMEOUT_MS = 60_000
const UA = 'Mozilla/5.0 (compatible; BetterwayOS-FormsCheck/1.0)'
const MORTGAGE_LINK_RE = /mortgage|home[\s_-]?(finance|loan)|hf[_-]|property[\s_-]?finance|ijara/i

/** Verified starting points. Staff add more banks from the Bank Forms page. */
export const BANK_FORM_SEED: Array<{ bankCode: string; bankName: string; title?: string; url: string; page?: boolean }> = [
  {
    bankCode: 'cbd',
    bankName: 'Commercial Bank of Dubai',
    title: 'Mortgage Application e-Form',
    url: 'https://www.cbd.ae/docs/default-source/downloadcenter/mortgage-application---e-form-(sep18).pdf',
  },
  { bankCode: 'emirates-islamic', bankName: 'Emirates Islamic', url: 'https://www.emiratesislamic.ae/en/Personal-Banking/personal-banking-forms', page: true },
  {
    bankCode: 'emirates-nbd',
    bankName: 'Emirates NBD',
    title: 'Loan Application Form (incl. Mortgage)',
    url: 'https://www.emiratesnbd.com/-/media/enbd/files/others/form-center/retail-banking/loan-forms/loan_application_form_consolidated.pdf',
  },
  { bankCode: 'adcb', bankName: 'ADCB', title: 'Mortgage Loan Application', url: 'https://www.adcb.com/Images/Mortgage_Loan_Application_tcm9-84121.pdf' },
  // HSBC download centre: Home Loan AIP form and KFS.
  { bankCode: 'hsbc', bankName: 'HSBC', url: 'https://www.hsbc.ae/help/download-centre/', page: true },
  { bankCode: 'ajman', bankName: 'Ajman Bank', title: 'Home Finance Application Form', url: 'https://www.ajmanbank.ae/site/files/New_Home_Finance_Application_form_compressed.pdf' },
  // DIB applies online; its forms page carries the home finance service forms.
  { bankCode: 'dib', bankName: 'Dubai Islamic Bank', url: 'https://www.dib.ae/dib-forms', page: true },
  // Standard Chartered blocks automated downloads; the check shows "Check failed" and staff upload a copy.
  { bankCode: 'standard-chartered', bankName: 'Standard Chartered', title: 'Home Finance Declaration Form (EN)', url: 'https://av.sc.com/ae/content/docs/ae-home-finance-declaration-form-english-new.pdf' },
  { bankCode: 'standard-chartered', bankName: 'Standard Chartered', title: 'Home Finance Declaration Form (AR)', url: 'https://av.sc.com/ae/content/docs/ae-home-finance-declaration-form-arabic-new.pdf' },
]

function staff(req: FastifyRequest) {
  const user = req.user
  if (!user) throw new HttpError(401, 'Authentication required')
  if (user.party_id) throw new HttpError(403, 'Staff only')
  return user
}

function dto(r: Record<string, any>) {
  return {
    id: Number(r.id),
    bankCode: String(r.bank_code),
    bankName: String(r.bank_name || ''),
    title: String(r.title || ''),
    formType: String(r.form_type || 'application'),
    sourceUrl: String(r.source_url || ''),
    fileName: String(r.file_name || ''),
    size: Number(r.size || 0),
    version: Number(r.version || 0),
    checkStatus: String(r.check_status || 'pending'),
    checkNote: String(r.check_note || ''),
    lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
    lastChangedAt: r.last_changed_at ? String(r.last_changed_at) : null,
    fileUrl: r.stored_name ? `/api/bank-forms/${r.id}/file` : '',
  }
}

const titleFromUrl = (url: string) =>
  decodeURIComponent(url.split('?')[0]!.split('/').pop() || 'Form')
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .slice(0, 160) || 'Form'

function safeUrl(raw: unknown): string {
  try {
    const u = new URL(String(raw ?? '').trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('x')
    // Only public bank websites: never internal or loopback hosts.
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(u.hostname) || !u.hostname.includes('.')) throw new Error('x')
    return u.toString()
  } catch {
    throw bad('Enter the full web address of the bank form (https://…)')
  }
}

/** Some bank sites (e.g. CBD) send more header bytes than fetch accepts; read those with a larger header limit. */
function getLargeHeaders(url: string, redirects = 5): Promise<{ status: number; type: string; buf: Buffer }> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http
    const req = lib.get(url, { headers: { 'user-agent': UA }, maxHeaderSize: 128 * 1024, timeout: FETCH_TIMEOUT_MS }, res => {
      const status = res.statusCode || 0
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume()
        resolve(getLargeHeaders(new URL(res.headers.location, url).toString(), redirects - 1))
        return
      }
      const type = String(res.headers['content-type'] || '').split(';')[0]!.trim().toLowerCase()
      const chunks: Buffer[] = []
      let total = 0
      res.on('data', (c: Buffer) => {
        total += c.length
        if (total > MAX_FORM_BYTES) req.destroy(new Error('File is larger than 30 MB'))
        else chunks.push(c)
      })
      res.on('end', () => resolve({ status, type, buf: status < 400 ? Buffer.concat(chunks) : Buffer.alloc(0) }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('The bank website did not answer in time')))
    req.on('error', reject)
  })
}

async function fetchLimited(url: string): Promise<{ status: number; type: string; buf: Buffer }> {
  try {
    return await fetchSmall(url)
  } catch (err) {
    if ((err as { cause?: { code?: string } })?.cause?.code === 'UND_ERR_HEADERS_OVERFLOW') return getLargeHeaders(url)
    throw err
  }
}

async function fetchSmall(url: string): Promise<{ status: number; type: string; buf: Buffer }> {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/pdf,text/html;q=0.9,*/*;q=0.5' }, redirect: 'follow', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  const type = String(res.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase()
  if (!res.ok || !res.body) return { status: res.status, type, buf: Buffer.alloc(0) }
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.length
    if (total > MAX_FORM_BYTES) throw new Error('File is larger than 30 MB')
    chunks.push(Buffer.from(chunk))
  }
  return { status: res.status, type, buf: Buffer.concat(chunks) }
}

const isPdf = (buf: Buffer) => buf.subarray(0, 5).toString('latin1') === '%PDF-'

/** Mortgage / home finance PDF links on a bank's forms page. */
export function mortgagePdfLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>()
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    const href = m[1]!.replace(/&amp;/g, '&')
    if (!/\.pdf(\?|$)/i.test(href) || !MORTGAGE_LINK_RE.test(href)) continue
    try {
      out.add(new URL(href, baseUrl).toString())
    } catch {
      /* bad link on the page */
    }
  }
  return [...out].slice(0, 20)
}

async function storeVersion(form: Record<string, any>, buf: Buffer, fileName: string, mime: string, source: 'web' | 'upload', userId: number | null) {
  const sha = crypto.createHash('sha256').update(buf).digest('hex')
  const version = Number(form.version || 0) + 1
  const key = `bank-forms/${form.bank_code}/${form.id}/v${version}-${fileName.replace(/[^a-z0-9._-]/gi, '_').slice(-80)}`
  const stored = await storage.putObject(key, buf, mime)
  const now = nowIso()
  q.insert(
    `INSERT INTO bank_form_versions(form_id, version, stored_name, file_name, mime, size, sha256, source, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    form.id, version, stored.key, fileName, mime, buf.byteLength, sha, source, userId, now,
  )
  q.run(
    `UPDATE bank_forms SET stored_name = ?, file_name = ?, mime = ?, size = ?, sha256 = ?, version = ?, check_status = ?, check_note = ?, last_checked_at = ?, last_changed_at = ?, updated_at = ? WHERE id = ?`,
    stored.key, fileName, mime, buf.byteLength, sha, version,
    version === 1 ? 'downloaded' : 'updated',
    version === 1 ? (source === 'upload' ? 'Uploaded' : 'Downloaded from the bank website') : source === 'upload' ? 'New copy uploaded' : 'The bank changed this form; the new copy is stored',
    now, now, now, form.id,
  )
}

/** Download one tracked form and store it again when the bank's copy changed. */
export async function checkBankForm(formId: number): Promise<string> {
  const form = q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ? AND deleted_at IS NULL`, formId)
  if (!form?.source_url) return 'skipped'
  const now = nowIso()
  const fail = (note: string) => {
    q.run(`UPDATE bank_forms SET check_status = 'error', check_note = ?, last_checked_at = ?, updated_at = ? WHERE id = ?`, note.slice(0, 300), now, now, formId)
    return 'error'
  }
  try {
    const r = await fetchLimited(String(form.source_url))
    if (r.status >= 400 || !r.buf.length) return fail(`The bank website answered ${r.status}. The form may have moved: check the bank's site and update the address.`)
    if (!isPdf(r.buf)) return fail('The address no longer gives a PDF. The form may have moved.')
    const sha = crypto.createHash('sha256').update(r.buf).digest('hex')
    // Compare with the last copy taken from the web, so an uploaded copy is not replaced every day.
    const lastWeb = q.get<{ sha256: string }>(`SELECT sha256 FROM bank_form_versions WHERE form_id = ? AND source = 'web' ORDER BY version DESC LIMIT 1`, formId)
    if (lastWeb?.sha256 === sha) {
      q.run(`UPDATE bank_forms SET check_status = 'current', check_note = 'Same as the bank website', last_checked_at = ?, updated_at = ? WHERE id = ?`, now, now, formId)
      return 'current'
    }
    await storeVersion(form, r.buf, `${titleFromUrl(String(form.source_url))}.pdf`, 'application/pdf', 'web', null)
    return lastWeb ? 'updated' : 'downloaded'
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  }
}

function addTracked(bankCode: string, bankName: string, url: string, title: string, userId: number | null): number {
  // Same file under a new version query (e.g. ?sfvrsn=…_2) is the same form: follow the bank's newest link.
  const path = url.split('?')[0]!
  const existing = q.get<{ id: number }>(`SELECT id FROM bank_forms WHERE source_url = ? OR source_url LIKE ? ORDER BY id LIMIT 1`, url, `${path}?%`)
  // A removed form stays removed on the daily check; tracking it again by hand brings it back.
  if (existing) {
    q.run(`UPDATE bank_forms SET source_url = ? WHERE id = ?`, url, existing.id)
    return Number(existing.id)
  }
  const now = nowIso()
  return q.insert(
    `INSERT INTO bank_forms(bank_code, bank_name, title, source_url, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    bankCode, bankName, title || titleFromUrl(url), url, userId, now, now,
  )
}

/** A forms page: every mortgage / home finance PDF on it becomes a tracked form. */
async function discoverFromPage(bankCode: string, bankName: string, pageUrl: string, userId: number | null): Promise<number[]> {
  const r = await fetchLimited(pageUrl)
  if (r.status >= 400) throw new Error(`The page answered ${r.status}`)
  if (isPdf(r.buf)) return [addTracked(bankCode, bankName, pageUrl, '', userId)]
  return mortgagePdfLinks(r.buf.toString('utf8'), pageUrl).map(u => addTracked(bankCode, bankName, u, '', userId))
}

/** Daily: look for new forms on the known pages, then re-download every tracked form. */
export async function runBankFormsCheck(): Promise<{ checked: number; updated: number; errors: number }> {
  for (const s of BANK_FORM_SEED) {
    try {
      if (s.page) await discoverFromPage(s.bankCode, s.bankName, s.url, null)
      else addTracked(s.bankCode, s.bankName, s.url, s.title || '', null)
    } catch (err) {
      console.warn('[bank-forms] page check failed', s.url, err instanceof Error ? err.message : err)
    }
  }
  const rows = q.all<{ id: number }>(`SELECT id FROM bank_forms WHERE deleted_at IS NULL AND source_url <> '' ORDER BY id`)
  let updated = 0
  let errors = 0
  for (const r of rows) {
    const res = await checkBankForm(Number(r.id))
    if (res === 'updated' || res === 'downloaded') updated++
    if (res === 'error') errors++
  }
  return { checked: rows.length, updated, errors }
}

function formFor(req: FastifyRequest) {
  const id = Number((req.params as { id: string }).id)
  const row = Number.isInteger(id) && id > 0 ? q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ? AND deleted_at IS NULL`, id) : undefined
  if (!row) throw notFound('Form not found')
  return row
}

export const bankFormsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/bank-forms', async req => {
    staff(req)
    const rows = q.all<Record<string, any>>(`SELECT * FROM bank_forms WHERE deleted_at IS NULL ORDER BY bank_name, title`)
    return { ok: true, forms: rows.map(dto), seedBanks: BANK_FORM_SEED.map(s => s.bankCode) }
  })

  // Track a bank web address: a PDF, or a forms page whose mortgage PDFs are each tracked.
  app.post('/api/bank-forms/track', async req => {
    const user = staff(req)
    const b = body<{ bankCode?: string; bankName?: string; url?: string; title?: string }>(req)
    const url = safeUrl(b.url)
    const bankCode = String(b.bankCode || '').trim().slice(0, 60)
    if (!bankCode) throw bad('Choose the bank')
    let ids: number[]
    try {
      ids = await discoverFromPage(bankCode, String(b.bankName || bankCode).slice(0, 80), url, user.id)
    } catch (err) {
      throw bad(`Could not open that address: ${err instanceof Error ? err.message : String(err)}`)
    }
    if (!ids.length) throw bad('No mortgage or home finance PDF was found at that address. Paste the address of the PDF itself.')
    for (const id of ids) q.run(`UPDATE bank_forms SET deleted_at = NULL WHERE id = ?`, id)
    if (b.title && ids.length === 1) q.run(`UPDATE bank_forms SET title = ? WHERE id = ?`, String(b.title).slice(0, 160), ids[0])
    for (const id of ids) await checkBankForm(id)
    logAudit(reqCtx(req), 'bank_forms', ids[0]!, 'track', { url, forms: ids.length })
    return { ok: true, forms: ids.map(id => dto(q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ?`, id)!)) }
  })

  // Upload a bank's form. Multipart fields: bankCode, bankName, title, optional formId (new copy of an existing form), then the file.
  app.post('/api/bank-forms/upload', async (req, reply) => {
    const user = staff(req)
    if (!req.isMultipart()) throw bad('Send the form as multipart form data')
    const fields: Record<string, string> = {}
    let fileName = ''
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
      fileName = String(part.filename || 'form.pdf').slice(0, 180)
      const chunks: Buffer[] = []
      let total = 0
      for await (const chunk of part.file) {
        total += chunk.length
        if (total > MAX_FORM_BYTES) {
          part.file.resume()
          throw new HttpError(413, 'File is larger than 30 MB')
        }
        chunks.push(chunk)
      }
      buf = Buffer.concat(chunks)
    }
    if (!buf?.length) throw bad('Choose the form PDF')
    if (!isPdf(buf)) throw bad('Upload the bank form as a PDF')
    let form: Record<string, any> | undefined
    if (fields.formId) {
      form = q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ? AND deleted_at IS NULL`, Number(fields.formId))
      if (!form) throw notFound('Form not found')
    } else {
      if (!fields.bankCode) throw bad('Choose the bank')
      const now = nowIso()
      const id = q.insert(
        `INSERT INTO bank_forms(bank_code, bank_name, title, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
        fields.bankCode.slice(0, 60), (fields.bankName || fields.bankCode).slice(0, 80), (fields.title || titleFromUrl(fileName)).slice(0, 160), user.id, now, now,
      )
      form = q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ?`, id)!
    }
    await storeVersion(form, buf, fileName, 'application/pdf', 'upload', user.id)
    logAudit(reqCtx(req), 'bank_forms', Number(form.id), 'upload', { version: Number(form.version || 0) + 1 }, fileName)
    reply.code(201)
    return { ok: true, form: dto(q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ?`, form.id)!) }
  })

  app.post('/api/bank-forms/:id/check', async req => {
    staff(req)
    const row = formFor(req)
    const result = await checkBankForm(Number(row.id))
    return { ok: true, result, form: dto(q.get<Record<string, any>>(`SELECT * FROM bank_forms WHERE id = ?`, row.id)!) }
  })

  app.post('/api/bank-forms/check-all', async req => {
    staff(req)
    return { ok: true, ...(await runBankFormsCheck()) }
  })

  app.get('/api/bank-forms/:id/versions', async req => {
    staff(req)
    const row = formFor(req)
    const versions = q.all<Record<string, any>>(`SELECT version, file_name, size, source, created_at FROM bank_form_versions WHERE form_id = ? ORDER BY version DESC`, row.id)
    return { ok: true, versions }
  })

  // The current copy, or ?version=N.
  app.get('/api/bank-forms/:id/file', async (req, reply) => {
    staff(req)
    const row = formFor(req)
    const v = Number((req.query as { version?: string }).version)
    const ver = v > 0 ? q.get<Record<string, any>>(`SELECT * FROM bank_form_versions WHERE form_id = ? AND version = ?`, row.id, v) : row
    if (!ver?.stored_name) throw notFound('This form has not been downloaded yet')
    const stream = await openStored(String(ver.stored_name))
    if (!stream) throw notFound('File content is missing from storage')
    const name = String(ver.file_name || 'form.pdf').replace(/["\r\n\\]/g, '_')
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, no-store')
    return reply.send(stream)
  })

  app.delete('/api/bank-forms/:id', async req => {
    staff(req)
    const row = formFor(req)
    q.run(`UPDATE bank_forms SET deleted_at = ? WHERE id = ?`, nowIso(), row.id)
    logAudit(reqCtx(req), 'bank_forms', Number(row.id), 'delete', {})
    return { ok: true }
  })
}
export const addTrackedForTest = addTracked
