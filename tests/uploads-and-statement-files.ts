// Files of any size in pieces, and statements in other formats and languages, through the API.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySmokePass2026!'
process.env.BW_SESSION_SECRET = 'bw-smoke-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-uploads-'))
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { setAiOmniFetchForTests } = await import('../src/server/integrations/ai-omni-router')
const { buildApp, COOKIE } = await import('../src/server/app')
const { CHUNK_BYTES, purgeAbandonedUploads } = await import('../src/server/lib/uploads')
const XLSX = await import('@e965/xlsx')
const { createCanvas } = await import('@napi-rs/canvas')

setLocalStorageRootForTests(uploadsDir)
const testDb = isPg ? openPg(`bw_test_uploads_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'db.sqlite'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const signIn = async (email: string) => {
      const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(login.statusCode, 200, login.body)
      const cookie = ([] as string[]).concat(login.headers['set-cookie'] as any).map((l) => l.split(';')[0]!).find((l) => l.startsWith(`${COOKIE}=`))!
      return { cookie, 'x-bw-client': 'web' }
    }
    const headers = await signIn('warda@betterwaymortgages.ae')
    const other = await signIn('hr@betterwaymortgages.ae').catch(() => null)
    const send = async (method: any, url: string, payload?: any, h: Record<string, string> = headers) => {
      const res = await app.inject({ method, url, headers: h, payload })
      return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? JSON.parse(res.body) : res.rawPayload }
    }
    const upload = async (purpose: string, target: object, fileName: string, mime: string, bytes: Buffer) => {
      const start = await send('POST', '/api/v1/uploads', { purpose, target, fileName, mime, size: bytes.length })
      assert.equal(start.status, 201, JSON.stringify(start.body))
      const { id, chunkSize, chunkCount } = start.body.upload
      // Out of order, and one piece twice, as happens on a poor connection.
      for (const i of [...Array(chunkCount).keys()].reverse().concat(0)) {
        const res = await send('PUT', `/api/v1/uploads/${id}/chunks/${i}`, bytes.subarray(i * chunkSize, (i + 1) * chunkSize), { ...headers, 'content-type': 'application/octet-stream' })
        assert.equal(res.status, 200, JSON.stringify(res.body))
      }
      const done = await send('POST', `/api/v1/uploads/${id}/complete`, {})
      assert.equal(done.status, 200, JSON.stringify(done.body))
      return { id, ...done.body }
    }
    const readDone = async (sid: number, caseId: number) => {
      for (let i = 0; i < 400; i++) {
        const s = await send('GET', `/api/pipeline/statements/${sid}/status`)
        if (!['queued', 'reading'].includes(s.body.status)) break
        await new Promise((r) => setTimeout(r, 100))
      }
      return (await send('GET', `/api/pipeline/cases/${caseId}/statements`)).body.statements.find((s: any) => s.id === sid)
    }
    const caseId = (await send('POST', '/api/e/mortgage_cases', { client_name: 'Reader Client', property_value_aed: 2000000, loan_amount_aed: 1500000, stage: '04_COLLECT_PAPERS' })).body.id

    // ---- a 60 MB file on a case, in pieces: the same bytes come back.
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), crypto.randomBytes(60 * 1024 * 1024)])
    const up = await upload('record-file', { type: 'case', id: caseId, category: 'Scan' }, 'big scan.pdf', 'application/pdf', big)
    assert.equal(up.file.sizeBytes, big.length)
    const back = await send('GET', up.file.url)
    assert.equal(crypto.createHash('sha256').update(back.body).digest('hex'), crypto.createHash('sha256').update(big).digest('hex'), 'the file comes back byte for byte')
    assert.equal((await send('DELETE', up.file.url)).status, 200)
    const left = fs.readdirSync(uploadsDir, { recursive: true }).filter((f) => String(f).includes('uploads-parts') && fs.statSync(path.join(uploadsDir, String(f))).isFile())
    assert.deepEqual(left, [], 'removing the file removes its pieces')

    // ---- what is refused.
    const start = (await send('POST', '/api/v1/uploads', { purpose: 'record-file', target: { type: 'case', id: caseId }, fileName: 'a.pdf', mime: 'application/pdf', size: CHUNK_BYTES + 10 })).body.upload
    assert.equal(start.chunkCount, 2)
    const octet = { ...headers, 'content-type': 'application/octet-stream' }
    assert.equal((await send('PUT', `/api/v1/uploads/${start.id}/chunks/1`, Buffer.alloc(9), octet)).status, 400, 'a cut piece is refused')
    assert.equal((await send('PUT', `/api/v1/uploads/${start.id}/chunks/7`, Buffer.alloc(9), octet)).status, 400)
    assert.equal((await send('POST', `/api/v1/uploads/${start.id}/complete`, {})).status, 409, 'not finished while pieces are missing')
    assert.equal((await send('PUT', `/api/v1/uploads/${start.id}/chunks/1`, Buffer.alloc(10), octet)).status, 200)
    assert.deepEqual((await send('GET', `/api/v1/uploads/${start.id}`)).body.upload.received, [1], 'an interrupted upload knows what it has')
    if (other) assert.equal((await send('GET', `/api/v1/uploads/${start.id}`, undefined, other)).status, 404, 'an upload is its own user\'s only')
    assert.equal((await send('POST', '/api/v1/uploads', { purpose: 'record-file', target: { type: 'case', id: caseId }, fileName: 'a.exe', mime: '', size: 5 })).status, 400)
    assert.equal((await send('POST', '/api/v1/uploads', { purpose: 'record-file', target: { type: 'case', id: 999999 }, fileName: 'a.pdf', mime: '', size: 5 })).status, 404)
    assert.equal((await send('POST', '/api/v1/uploads', { purpose: 'nothing', fileName: 'a.pdf', size: 5 })).status, 400)
    q.run(`UPDATE uploads SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`, start.id)
    await purgeAbandonedUploads()
    assert.equal((await send('GET', `/api/v1/uploads/${start.id}`)).status, 404)

    // ---- an Arabic Excel statement with the credit column before the debit column.
    const sheet = XLSX.utils.aoa_to_sheet([
      ['كشف حساب'],
      ['التاريخ', 'البيان', 'دائن', 'مدين', 'الرصيد'],
      ['01/01/2026', 'رصيد افتتاحي', '', '', 10000],
      ['05/01/2026', 'راتب شركة النور', 25000, '', 35000],
      ['10/01/2026', 'سحب نقدي', '', 1500.25, 33499.75],
      ['05/02/2026', 'راتب شركة النور', 25000, '', 58499.75],
      ['20/02/2026', 'رسوم', '', 52.5, 58447.25],
    ])
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'S')
    const xlsx = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    const st = await upload('statement', { caseId, bankName: 'ADIB' }, 'كشف.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsx)
    const ar = await readDone(st.statement.id, caseId)
    assert.equal(ar.status, 'ready', JSON.stringify(ar.warnings))
    assert.equal(ar.language, 'ar')
    assert.equal(ar.fileName, 'كشف.xlsx')
    assert.deepEqual(ar.transactions.map((t: any) => [t.date, t.credit, t.debit, t.balance]), [
      ['2026-01-05', 25000, 0, 35000], ['2026-01-10', 0, 1500.25, 33499.75], ['2026-02-05', 25000, 0, 58499.75], ['2026-02-20', 0, 52.5, 58447.25],
    ])
    assert.equal(ar.transactions[0].description, 'راتب شركة النور', 'the original stays as printed')
    assert.match(ar.transactions[0].descriptionEn, /salary/i, 'with an English version')
    assert.equal(ar.verified, 4)
    // Editing a line keeps the original, the English and the printed line.
    const put = await send('PUT', `/api/pipeline/statements/${ar.id}`, { transactions: ar.transactions.map((t: any, i: number) => (i ? t : { ...t, excluded: true })) })
    assert.deepEqual([put.body.statement.transactions[0].descriptionEn, put.body.statement.transactions[0].raw], [ar.transactions[0].descriptionEn, ar.transactions[0].raw])
    const doc = await send('GET', `/api/pipeline/statements/${ar.id}/document`)
    assert.match(doc.body.text, /راتب شركة النور/)

    // A fuller translation, only when asked and set up.
    assert.equal((await send('POST', `/api/pipeline/statements/${ar.id}/translate`, {})).status, 400, 'no provider set up')

    // ---- another currency: nothing in AED until the rate is entered, then converted at it.
    const eur = (await send('PUT', `/api/pipeline/statements/${ar.id}`, { currency: 'EUR' })).body.statement
    assert.equal(eur.summary.avgMonthlyCreditsAed, 0)
    const rated = (await send('PUT', `/api/pipeline/statements/${ar.id}`, { currency: 'EUR', fxRate: 4 })).body.statement
    assert.equal(rated.fxRate, 4)
    assert.equal(rated.summary.avgMonthlyCreditsAed, rated.summary.avgMonthlyCredits * 4)
    assert.equal((await send('PUT', `/api/pipeline/statements/${ar.id}`, { currency: 'AED' })).body.statement.fxRate, null)

    // ---- one request, as the phone app sends it: CSV, and a photo.
    const form = async (name: string, mime: string, bytes: Buffer) => {
      const fd = new FormData()
      fd.append('bankName', 'Any')
      fd.append('file', new Blob([new Uint8Array(bytes)], { type: mime }), name)
      const req = new Request('http://x', { method: 'POST', body: fd })
      return send('POST', `/api/pipeline/cases/${caseId}/statements`, Buffer.from(await req.arrayBuffer()), { ...headers, 'content-type': req.headers.get('content-type')! })
    }
    const csv = await form('konto.csv', 'text/csv', Buffer.from('Buchungstag;Verwendungszweck;Betrag;Saldo\n02.01.2026;Gehalt Muster GmbH;3.000,00;4.000,00\n05.01.2026;Miete;-1.200,50;2.799,50\n'))
    assert.equal(csv.status, 201)
    assert.deepEqual(csv.body.statement.transactions.map((t: any) => [t.credit, t.debit, t.balance]), [[3000, 0, 4000], [0, 1200.5, 2799.5]])
    assert.equal(csv.body.statement.language, 'de')

    const canvas = createCanvas(1500, 900)
    const g = canvas.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 1500, 900)
    g.fillStyle = '#000'
    g.font = '30px sans-serif'
    const rows = [['Date', 'Description', 'Credit', 'Debit', 'Balance'], ['01/03/2026', 'Salary Transfer', '12,500.00', '', '14,500.00'], ['04/03/2026', 'Card Purchase', '', '310.75', '14,189.25'], ['09/03/2026', 'Cash Deposit', '2,000.00', '', '16,189.25']]
    rows.forEach((r, i) => r.forEach((c, j) => g.fillText(c, [40, 300, 750, 980, 1220][j]!, 120 + i * 80)))
    const photo = await form('statement.png', 'image/png', canvas.toBuffer('image/png'))
    const read = await readDone(photo.body.statement.id, caseId)
    assert.deepEqual(read.transactions.map((t: any) => [t.date, t.credit, t.debit, t.balance]), [['2026-03-01', 12500, 0, 14500], ['2026-03-04', 0, 310.75, 14189.25], ['2026-03-09', 2000, 0, 16189.25]])
    assert.equal(read.method, 'ocr')

    // ---- a file nobody can read is still kept, says so, and does not disturb the figures.
    const before = (await send('GET', '/api/pipeline/cto-status')).body.cases[caseId].statements
    const junk = await form('statement.pdf', 'application/pdf', Buffer.concat([Buffer.from([1, 2, 3, 0, 4]), crypto.randomBytes(500)]))
    assert.equal(junk.status, 201)
    assert.equal(junk.body.statement.status, 'failed')
    assert.ok(junk.body.statement.attachmentUrl && junk.body.statement.warnings.length)
    assert.equal((await send('GET', '/api/pipeline/cto-status')).body.cases[caseId].statements, before)
    assert.equal((await send('POST', `/api/pipeline/statements/${junk.body.statement.id}/reread`, { language: 'xx' })).status, 400)
    assert.equal((await form('virus.exe', '', Buffer.from('MZ'))).status, 400)

    setAiOmniFetchForTests(null)
    await app.close()
  })
  console.log('uploads-and-statement-files: OK')
} finally {
  if (isPg) (testDb as any).dropSchema?.()
  try { testDb.close() } catch { /* closed */ }
  await pgPubSub.close().catch(() => {})
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
process.exit(0)
