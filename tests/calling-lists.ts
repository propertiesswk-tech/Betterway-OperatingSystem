// Bulk calling lists: any file, any columns, any size; assigning; reporting on each number; who may see what.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySmokePass2026!'
process.env.BW_SESSION_SECRET = 'bw-smoke-session-secret-2026'

const { callablePhone, findColumns } = await import('../src/shared/calling-lists')

// ---- numbers, however a spreadsheet holds them.
for (const [raw, want] of [
  ['0501234567', '+971501234567'], ['501234567', '+971501234567'], ['+971 50 123 4567', '+971501234567'], ['00971-50-1234567', '+971501234567'], ['971501234567.0', '+971501234567'],
  ['+971 (0)50 123 4567', '+971501234567'], ['٠٥٠١٢٣٤٥٦٧', '+971501234567'], ['04 332 1234', '+97143321234'], ['+44 7911 123456', '+447911123456'], ['0501234567 / 0559876543', '+971501234567'],
  ['12', null], ['2026-01-05', null], ['Villa 501234567 Palm', null], ['', null], ['97150123456', null], ['784-1990-1234567-1', null], ['2026-01-05 11:00', null],
] as const) assert.equal(callablePhone(raw), want, `number "${raw}"`)

// ---- columns, wherever they are and whatever they are called.
const messy = findColumns([['Leads export'], [], ['S.No', 'Project', 'Emirates ID', 'Owner Name', 'Mobile 1', 'Mobile 2', 'Email'], ['1', 'Marina', '784199012345671', 'A Person', '0501111111', '', 'a@b.ae'], ['2', 'JVC', '784199012345672', 'B Person', '', '0502222222', '']])
assert.equal(messy.skip, 3)
assert.deepEqual([messy.mapping.phone, messy.mapping.name, messy.mapping.interest, messy.mapping.email], [[4, 5], [3], [1], [6]])
const bare = findColumns([['Omar Ali', '0501111111', 'x'], ['Sara Noor', '0502222222', 'y']])
assert.deepEqual([bare.skip, bare.mapping.phone, bare.mapping.name], [0, [1], [0]])
const arabic = findColumns([['الاسم', 'رقم الهاتف', 'الجنسية'], ['أحمد', '٠٥٠١٢٣٤٥٦٧', 'مصر']])
assert.deepEqual([arabic.mapping.name, arabic.mapping.phone, arabic.mapping.nationality], [[0], [1], [2]])
const split = findColumns([['First Name', 'Last Name', 'Phone'], ['A', 'B', '0501111111']])
assert.deepEqual(split.mapping.name, [0, 1])

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-calling-'))
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { userHasRbacPermission } = await import('../src/server/lib/rbac-enforce')
const { loadUser } = await import('../src/server/auth')
const XLSX = await import('@e965/xlsx')
/** Text as Arabic Windows saves it. */
const win1256 = (text: string) => {
  const table = new Map(Array.from({ length: 256 }, (_, b) => [new TextDecoder('windows-1256').decode(new Uint8Array([b])), b]))
  return Buffer.from([...text].map((c) => table.get(c)!))
}

setLocalStorageRootForTests(uploadsDir)
const testDb = isPg ? openPg(`bw_test_calling_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'db.sqlite'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const signIn = async (email: string) => {
      const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(login.statusCode, 200, `${email}: ${login.body}`)
      const cookie = ([] as string[]).concat(login.headers['set-cookie'] as any).map((l) => l.split(';')[0]!).find((l) => l.startsWith(`${COOKIE}=`))!
      return { cookie, 'x-bw-client': 'web' }
    }
    const byRole = (role: string) => q.all<{ id: number; email: string; name: string }>(`SELECT u.id, u.email, u.name FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = ? AND u.active = 1 AND u.deleted_at IS NULL ORDER BY u.id`, role)
    const [adv1, adv2] = byRole('ADVISOR')
    assert.ok(adv1 && adv2, 'two advisers are seeded')
    const as = {
      owner: await signIn(byRole('OWNER')[0]!.email), admin: await signIn(byRole('OFFICE_ADMIN')[0]!.email), hr: await signIn(byRole('HR_MANAGER')[0]!.email), manager: await signIn(byRole('TEAM_MANAGER')[0]!.email),
      adv1: await signIn(adv1.email), adv2: await signIn(adv2.email), it: await signIn(byRole('IT_MARKETING')[0]!.email),
    }
    const call = async (who: Record<string, string>, method: any, url: string, payload?: any) => {
      const res = await app.inject({ method, url, headers: Buffer.isBuffer(payload) ? { ...who, 'content-type': 'application/octet-stream' } : who, payload })
      return { status: res.statusCode, text: res.body, body: res.headers['content-type']?.toString().includes('json') ? JSON.parse(res.body) : null }
    }
    const upload = async (who: Record<string, string>, fileName: string, bytes: Buffer, name = '') => {
      const start = await call(who, 'POST', '/api/v1/uploads', { purpose: 'calling-list', target: { name }, fileName, mime: '', size: bytes.length })
      if (start.status !== 201) return { status: start.status, list: null as any }
      const { id, chunkSize, chunkCount } = start.body.upload
      for (let i = 0; i < chunkCount; i++) assert.equal((await call(who, 'PUT', `/api/v1/uploads/${id}/chunks/${i}`, bytes.subarray(i * chunkSize, (i + 1) * chunkSize))).status, 200)
      const done = await call(who, 'POST', `/api/v1/uploads/${id}/complete`, {})
      assert.equal(done.status, 200, done.text)
      return { status: 201, list: await settled(done.body.listId) }
    }
    const settled = async (id: number) => {
      for (;;) {
        const r = (await call(as.owner, 'GET', `/api/v1/calling-lists/${id}`)).body
        if (!['queued', 'importing'].includes(r.list.status)) return r.list
        await new Promise((r2) => setTimeout(r2, 50))
      }
    }

    // ---- who may: Owner, office admin and HR; not managers (they see their team's numbers under Team Leads), advisers or IT.
    for (const [who, ok] of [['owner', true], ['admin', true], ['hr', true], ['manager', false], ['adv1', false], ['it', false]] as const) {
      assert.equal((await call(as[who], 'GET', '/api/v1/calling-lists')).status, ok ? 200 : 403, who)
      assert.equal((await upload(as[who], `${who}.csv`, Buffer.from(`Name,Phone\nP ${who},05012340${Object.keys(as).indexOf(who)}1\n`))).status, ok ? 201 : 403, `${who} upload`)
    }

    // ---- a large Excel file with many columns, titles above, two phone columns, repeats and bad rows.
    const COLS = 60
    const N = 20_000
    const head = ['S.No', 'Tower', 'Client Name', 'Mobile', 'Alt Mobile', 'Remarks', ...Array.from({ length: COLS - 6 }, (_, i) => `Extra ${i + 1}`)]
    const aoa: unknown[][] = [['DUBAI OWNERS 2026'], [], head]
    for (let i = 0; i < N; i++) {
      const mobile = i === 10 ? 'n/a' : i === 11 ? '' : 501000000 + i
      aoa.push([i + 1, `Tower ${i % 50}`, `عميل Client ${i}`, i === 12 ? '' : i === 13 ? 501000000 : mobile, i === 12 ? '+44 7911 000012' : '', i % 3 ? '' : 'Prefers evenings & weekends', ...Array.from({ length: COLS - 6 }, (_, k) => (k === COLS - 7 ? `last-${i}` : k))])
    }
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Cover sheet, nothing here']]), 'Cover')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), 'Owners')
    const xlsx = XLSX.write(book, { type: 'buffer', bookType: 'xlsx', bookSST: true, compression: true }) as Buffer
    const t0 = Date.now()
    const { list } = await upload(as.hr, 'owners.xlsx', xlsx, 'Dubai owners')
    console.log(`  ${N} rows x ${COLS} columns (${(xlsx.length / 1e6).toFixed(1)} MB) added in ${Date.now() - t0} ms`)
    assert.equal(list.status, 'ready', list.error)
    assert.deepEqual([list.name, list.totalRows, list.numbers, list.duplicates, list.invalid], ['Dubai owners', N, N - 3, 1, 2])
    assert.deepEqual(list.columns, head)
    const page1 = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/rows`)).body
    assert.deepEqual([page1.total, page1.rows.length, page1.rows[0].row, page1.rows[0].name, page1.rows[0].phone, page1.rows[0].source[COLS - 1]], [N - 3, 100, 4, 'عميل Client 0', '+971 50 100 0000', 'last-0'])
    assert.equal(page1.rows.find((r: any) => r.row === 16).phone, '+447911000012', 'the second phone column is used when the first is empty')
    const found = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/rows?q=last-19999`)).body
    assert.equal(found.total, 1, 'any column can be searched')
    const left = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/rejects.csv`)).text
    assert.match(left, /^\uFEFF?Row,Why it was left out,S\.No/)
    assert.equal(left.trim().split('\r\n').length, 4)
    assert.match(left, /14,Not a phone number that can be called/)
    assert.match(left, /17,Already in this file/)

    // ---- the same content as CSV, old Excel and an Arabic Windows file.
    const csv = await upload(as.owner, 'plain.csv', Buffer.from('sep=;\nFull name;Notes;WhatsApp number\n"Said ""the"" one; two";"line 1\nline 2";+971 55 900 0001\r\nB;;0559000002\r\n'))
    assert.equal(csv.list.numbers, 2)
    const csvRows = (await call(as.owner, 'GET', `/api/v1/calling-lists/${csv.list.id}/rows`)).body.rows
    assert.deepEqual([csvRows[0].name, csvRows[0].source[1], csvRows[1].phone], ['Said "the" one; two', 'line 1\nline 2', '+971 55 900 0002'])
    const oldBook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(oldBook, XLSX.utils.aoa_to_sheet([['Name', 'Tel'], ['Old', '0559000003']]), 'S')
    assert.equal((await upload(as.owner, 'old.xls', XLSX.write(oldBook, { type: 'buffer', bookType: 'biff8' }) as Buffer)).list.numbers, 1)
    {
      const win = await upload(as.owner, 'win.csv', win1256('الاسم,الهاتف\nمحمد علي حسن,0559000004\nفاطمة سالم,0559000005\n'))
      assert.equal((await call(as.owner, 'GET', `/api/v1/calling-lists/${win.list.id}/rows`)).body.rows[0].name, 'محمد علي حسن')
    }
    // Numbers already on a list are not added again, whatever list they are on.
    const again = await upload(as.owner, 'again.csv', Buffer.from('Name,Phone\nX,00971501000001\nY,0559000099\n'))
    assert.deepEqual([again.list.numbers, again.list.duplicates], [1, 1])

    // ---- a file whose phone column cannot be told: choose it by hand.
    const odd = await upload(as.owner, 'odd.csv', Buffer.from('Ref,Policy\nA,0559000201\nB,zzz\nC,zzz\nD,zzz\n'))
    assert.equal(odd.list.status, 'failed')
    assert.deepEqual(odd.list.columns, ['Ref', 'Policy'])
    assert.equal((await call(as.owner, 'POST', `/api/v1/calling-lists/${odd.list.id}/reimport`, { mapping: { name: [0] } })).status, 400)
    assert.equal((await call(as.owner, 'POST', `/api/v1/calling-lists/${odd.list.id}/reimport`, { mapping: { phone: [1], name: [0] } })).status, 200)
    const fixed = await settled(odd.list.id)
    assert.deepEqual([fixed.status, fixed.numbers, fixed.invalid], ['ready', 1, 3])
    assert.equal((await upload(as.owner, 'broken.xlsx', Buffer.from('PK\x03\x04 broken'))).list.status, 'failed')

    // ---- before assigning, an adviser sees none of it, on any screen.
    const sheet = async (who: Record<string, string>, qs = '') => (await call(who, 'GET', `/api/v1/cold-calling?${qs}`)).body
    assert.equal((await sheet(as.adv1, `listId=${list.id}`)).total, 0)
    assert.equal((await call(as.adv1, 'GET', '/api/e/cold_calls?pageSize=5')).body.total ?? 0, 0)
    const someId = page1.rows[0].id
    assert.equal((await call(as.adv1, 'GET', `/api/v1/cold-calling/${someId}/reports`)).status, 404)
    assert.equal((await call(as.adv1, 'POST', `/api/v1/cold-calling/${someId}/log-call`, { status: 'dnc' })).status, 403)
    assert.equal((await call(as.adv1, 'GET', `/api/e/cold_calls/${someId}`)).status, 404)

    // ---- assign: some each, evenly shared, ticked rows, and moved between people.
    const assign = (who: Record<string, string>, payload: object) => call(who, 'POST', `/api/v1/calling-lists/${list.id}/assign`, payload)
    const people = (await call(as.hr, 'GET', '/api/v1/calling-lists/people')).body.people
    assert.ok(people.some((p: any) => p.id === adv1.id) && people.every((p: any) => userHasRbacPermission(loadUser(p.id), 'crm.cold_calling_desk')))
    assert.equal((await assign(as.adv1, { userIds: [adv1.id] })).status, 403)
    assert.equal((await assign(as.hr, { userIds: [byRole('IT_MARKETING')[0]!.id] })).status, 400, 'only people who can call')
    assert.equal((await assign(as.hr, { userIds: [] })).status, 400)
    assert.equal((await assign(as.hr, { userIds: [adv1.id], count: 1 })).status, 400, 'the Do Not Call Registry check is confirmed first')
    const first = (await assign(as.hr, { userIds: [adv1.id, adv2.id], count: 101, dncrChecked: true })).body
    assert.ok(first.list.dncrCheckedAt, 'and is asked once for each list')
    assert.deepEqual(first.given.map((g: any) => [g.id, g.numbers]), [[adv1.id, 50], [adv2.id, 51]])
    assert.equal(first.list.assigned, 101)
    const mine = await sheet(as.adv1, `listId=${list.id}`)
    assert.deepEqual([mine.total, mine.rows[0].id], [50, someId], 'the file\'s own order')
    assert.equal((await sheet(as.adv2, `listId=${list.id}`)).total, 51)
    assert.ok(q.get(`SELECT id FROM notifications WHERE user_id = ? AND title LIKE '50 numbers%'`, adv1.id), 'the caller is told')
    const ticked = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/rows?assigned=none`)).body.rows.slice(0, 3).map((r: any) => r.id)
    assert.equal((await assign(as.hr, { userIds: [adv1.id], ids: ticked })).body.changed, 3)
    assert.equal((await assign(as.owner, { userIds: [adv2.id], from: adv1.id, count: 10 })).body.changed, 10)
    assert.equal((await assign(as.owner, { userIds: [], from: adv2.id, count: 5 })).body.list.assigned, 99)

    // ---- the person calls and reports; the number's history and the list show it.
    const todo = (await sheet(as.adv1, `listId=${list.id}`)).rows
    const target = todo[0]
    assert.equal((await call(as.adv1, 'POST', `/api/v1/cold-calling/${target.id}/log-call`, { status: 'no_answer' })).status, 200)
    assert.equal((await call(as.adv1, 'POST', `/api/v1/cold-calling/${target.id}/log-call`, { status: 'callback', particular_remarks: 'Call after six', callback_at: '2026-01-05T18:00' })).status, 200)
    const hist = (await call(as.adv1, 'GET', `/api/v1/cold-calling/${target.id}/reports`)).body
    assert.deepEqual(hist.reports.map((r: any) => [r.outcome, r.remarks, r.by]), [['callback', 'Call after six', adv1.name], ['no_answer', '', adv1.name]])
    assert.ok(hist.details.some((d: any) => d.label === 'Tower'), 'the caller sees the row of the file')
    assert.equal((await call(as.adv2, 'POST', `/api/v1/cold-calling/${target.id}/log-call`, { status: 'interested' })).status, 403, 'not someone else\'s number')
    assert.equal((await call(as.adv1, 'PATCH', `/api/v1/cold-calling/${target.id}`, { assigned_to: adv2.id })).status, 403, 'only a manager reassigns')
    assert.equal((await call(as.adv1, 'DELETE', `/api/v1/cold-calling/${target.id}`)).status, 403)
    assert.equal((await sheet(as.adv1, 'view=overdue')).rows[0].id, target.id)
    const conv = await call(as.adv1, 'POST', `/api/v1/cold-calling/${todo[1].id}/convert`, {})
    assert.equal(conv.status, 201, conv.text)
    assert.equal((await call(as.adv1, 'POST', `/api/v1/cold-calling/${todo[2].id}/log-call`, { status: 'dnc' })).status, 200)
    const seen = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}`)).body
    assert.deepEqual([seen.list.called, seen.list.converted, seen.outcomes.callback], [3, 1, 1])
    assert.deepEqual(seen.people.find((p: any) => p.id === adv1.id).called, 3)
    const reported = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/rows?status=reported`)).body.rows
    assert.equal(reported.find((r: any) => r.id === target.id).remarks, 'Call after six')
    assert.equal((await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/rows/${target.id}`)).body.reports.length, 2, 'HR reads the reports without the calling desk')
    // Moving a person's numbers leaves the reported ones with them.
    const left1 = (await sheet(as.adv1, `listId=${list.id}`)).total
    assert.equal((await assign(as.hr, { userIds: [adv2.id], from: adv1.id })).body.changed, left1 - 3)
    assert.equal((await call(as.hr, 'POST', `/api/v1/calling-lists/${list.id}/reimport`, {})).status, 409, 'columns are fixed once calls are reported')

    const out = (await call(as.hr, 'GET', `/api/v1/calling-lists/${list.id}/export.csv`)).text.trim().split('\r\n')
    assert.equal(out.length, N - 3 + 1, 'every number is in the download')
    assert.ok(out.some((l) => l.includes('Call back later') && l.includes('Call after six') && l.includes(adv1.name)))

    // ---- removing a list takes its numbers off the sheets; a person who asked not to be called stays blocked.
    assert.equal((await call(as.owner, 'DELETE', `/api/v1/calling-lists/${list.id}`)).status, 200)
    assert.equal((await sheet(as.adv2, `listId=${list.id}`)).total, 0)
    const dncPhone = todo[2].phone
    const back = await upload(as.owner, 'back.csv', Buffer.from(`Name,Phone\nX,${dncPhone}\nY,${todo[5].phone}\n`))
    assert.deepEqual([back.list.numbers, back.list.duplicates], [1, 1])
    assert.match((await call(as.owner, 'GET', `/api/v1/calling-lists/${back.list.id}/rejects.csv`)).text, /Asked not to be called/)

    await app.close()
  })
  console.log('calling-lists: OK')
} finally {
  if (isPg) (testDb as any).dropSchema?.()
  try { testDb.close() } catch { /* closed */ }
  await pgPubSub.close().catch(() => {})
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
process.exit(0)
