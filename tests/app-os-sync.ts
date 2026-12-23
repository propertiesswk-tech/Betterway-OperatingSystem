// The phone app and the OS work on the same records: what is saved on one side is read on the other, every save
// sends a live ping, and each department sees only its own desks on both sides.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySync2026!'
process.env.BW_SESSION_SECRET = 'bw-app-os-sync-session-secret-2026'
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-app-os-sync-'))
process.env.BW_STORAGE_DIR = path.join(tmpDir, 'files')

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { liveDataChannel } = await import('../src/server/lib/live-data')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { areasForEntity, areasForPath, areasMatch } = await import('../src/shared/live-areas')
const { ENTITIES } = await import('../src/shared/entities')
const { todayStr } = await import('../src/server/util')

// ---- 1. Area names ----
assert.deepEqual(areasForEntity('mortgage_cases'), ['cases', 'mortgage_cases'])
assert.deepEqual(areasForPath('/api/e/expenses/4'), ['finance', 'expenses'])
assert.deepEqual(areasForPath('/api/v1/chat'), [], 'chat has its own events')
assert.ok(areasMatch('cases,leads', ['leads']))
assert.ok(areasMatch('approvals,*', ['finance']), 'a decision reaches every screen')
assert.equal(areasMatch('cases', ['leads']), false)
for (const key of Object.keys(ENTITIES)) assert.ok(areasForEntity(key).includes(key), `${key} pings under its own name`)

const testDb = isPg ? openPg(`bw_test_sync_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'sync.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!
    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const cookie = [res.headers['set-cookie']].flat().map((l) => String(l).split(';')[0]!).find((c) => c.startsWith(`${COOKIE}=`)) ?? ''
      const user = JSON.parse(res.body).user
      return { id: Number(user.id), name: String(user.name), headers: { cookie, 'x-bw-client': 'web' } }
    }
    type Who = Awaited<ReturnType<typeof login>>
    const call = async (who: Who, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object) => {
      const res = await app.inject({ method, url, headers: who.headers, ...(payload ? { payload } : {}) })
      let json: any = {}
      try {
        json = JSON.parse(res.body || '{}')
      } catch {
        /* a file */
      }
      return { status: res.statusCode, json, body: res.body }
    }
    const ok = async (...args: Parameters<typeof call>) => {
      const r = await call(...args)
      assert.ok(r.status < 300, `${args[1]} ${args[2]} → ${r.status} ${r.body}`)
      return r.json
    }

    const hrEmail = q.val<string>(
      `SELECT u.email FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'HR_MANAGER' AND u.active = 1 AND u.deleted_at IS NULL LIMIT 1`,
    )!
    const owner = await login('warda@betterwaymortgages.ae')
    const admin = await login('admin@betterwaymortgages.ae')
    const hr = await login(hrEmail)
    const manager = await login('manager@betterwaymortgages.ae')
    const advisor = await login('advisor1@betterwaymortgages.ae')
    const other = await login('advisor2@betterwaymortgages.ae')

    // ---- 2. Notes and warnings saved by older app versions move over once, and the old copy stays ----
    const oldNote = { id: 'note-old', kind: 'note', title: 'Kept from the old app', body: '', color: 'green', audience: 'me', createdBy: String(advisor.id), createdByName: advisor.name, createdAt: '2026-11-01T08:00:00.000Z' }
    q.run(`INSERT INTO settings(key, value, updated_at) VALUES ('office_mobile:notes', ?, ?)`, JSON.stringify([oldNote]), '2026-11-01')
    const count = async () => (await ok(advisor, 'GET', '/api/home/notes')).notes.filter((n: any) => n.title === oldNote.title).length
    assert.equal(await count(), 1)
    assert.equal(await count(), 1, 'moved only once')
    assert.ok(q.val<string>(`SELECT value FROM settings WHERE key = 'office_mobile:notes'`)!.includes('note-old'))

    // ---- 3. Notes, both ways ----
    const appNote = (await ok(advisor, 'POST', '/api/v1/office/notes', { record: { id: 'note-x', kind: 'note', title: 'Call the bank', body: 'Before noon', color: 'yellow', audience: 'me' } })).record
    const onOs = (await ok(advisor, 'GET', '/api/home/notes')).notes.find((n: any) => String(n.id) === appNote.id)
    assert.equal(onOs?.title, 'Call the bank')
    await ok(advisor, 'PATCH', `/api/home/notes/${appNote.id}`, { body: 'Before 11' })
    const appNotes = async (who: Who) => (await ok(who, 'GET', '/api/v1/office/notes')).rows
    assert.equal((await appNotes(advisor)).find((n: any) => n.id === appNote.id).body, 'Before 11')
    assert.equal((await appNotes(other)).some((n: any) => n.id === appNote.id), false, 'a private note stays private')
    await ok(advisor, 'PATCH', '/api/v1/office/notes', { id: appNote.id, action: 'done' })
    assert.equal((await ok(advisor, 'GET', '/api/home/notes')).notes.some((n: any) => String(n.id) === appNote.id), false, 'done in the app, gone from the OS')

    // ---- 4. A warning issued in the OS, read and acknowledged in the app ----
    assert.equal((await call(manager, 'POST', '/api/warnings', { user_id: advisor.id, employee_name: advisor.name, level: 'First written warning', category: 'Other', description: 'x' })).status, 403)
    await ok(hr, 'POST', '/api/warnings', {
      user_id: advisor.id,
      employee_name: advisor.name,
      level: 'First written warning',
      category: 'Attendance & punctuality',
      subject: 'Late three days',
      description: 'Arrived after 10:00 on three days.',
    })
    const seen = (await ok(advisor, 'GET', '/api/v1/office/warnings')).rows
    assert.equal(seen.length, 1)
    assert.equal(seen[0].subject, 'Late three days')
    assert.equal(seen[0].employeeId, String(advisor.id))
    assert.equal((await ok(other, 'GET', '/api/v1/office/warnings')).rows.length, 0, 'colleagues never see it')
    await ok(advisor, 'PATCH', '/api/v1/office/warnings', { id: seen[0].id, action: 'acknowledge', response: 'Understood' })
    const osWarning = (await ok(hr, 'GET', '/api/warnings')).warnings.find((w: any) => String(w.id) === seen[0].id)
    assert.ok(osWarning.acknowledged_at)
    assert.equal(osWarning.employee_response, 'Understood')
    assert.equal((await call(advisor, 'POST', '/api/v1/office/warnings', { record: { employeeName: 'X', subject: 'x', details: 'x' } })).status, 403)

    // ---- 5. An invoice written in the app is the OS invoice, with the OS number and the right totals ----
    const party = { name: '', company: 'Emirates Test Bank', trn: '100000000000003', address: 'Dubai', contactPerson: '', phone: '', email: '' }
    const line = { id: 'ln-1', description: 'Commission', qty: 1, rate: 1000, vatPct: 5 }
    const draft = { id: 'inv-x', kind: 'Tax Invoice', number: '', issueDate: todayStr(), supplyDate: todayStr(), dueDate: todayStr(), currency: 'AED', status: 'Draft', seller: party, client: party, lines: [line] }
    const inv = (await ok(admin, 'POST', '/api/v1/office/invoices', { record: draft })).record
    assert.ok(inv.number, 'the OS gives the number')
    const osInv = (await ok(owner, 'GET', '/api/finance/custom-invoices')).invoices.find((i: any) => String(i.id) === inv.id)
    assert.ok(osInv, 'the invoice designer lists it')
    assert.equal(q.val<number>(`SELECT total FROM custom_invoices WHERE id = ?`, Number(inv.id)), 105_000)
    const again = (await ok(admin, 'POST', '/api/v1/office/invoices', { record: { ...inv, lines: [{ ...line, rate: 2000 }] } })).record
    assert.equal(again.id, inv.id, 'saved again, not copied')
    assert.equal(again.number, inv.number)
    assert.equal(q.val<number>(`SELECT total FROM custom_invoices WHERE id = ?`, Number(inv.id)), 210_000)
    assert.equal((await call(advisor, 'GET', '/api/v1/office/invoices')).status, 403)

    // ---- 6. Commissions: case commissions are read-only here; outside agents' payouts are one shared list ----
    const comId = q.insert(
      `INSERT INTO agent_commissions(commission_no, advisor_id, advisor_name, advisor_share, gross_commission, status, created_at, updated_at) VALUES ('C-1', ?, ?, 250000, 500000, 'Pending', ?, ?)`,
      advisor.id,
      advisor.name,
      '2026-12-01',
      '2026-12-01',
    )
    const coms = async (who: Who) => (await ok(who, 'GET', '/api/v1/office/commissions')).rows
    const mine = (await coms(advisor)).find((c: any) => c.recordId === comId)
    assert.equal(mine.commissionAmount, 2500)
    assert.equal((await coms(other)).length, 0)
    assert.equal((await call(admin, 'POST', '/api/v1/office/commissions', { record: mine })).status, 400, 'changed in its own desk')
    assert.equal((await call(admin, 'POST', `/api/commissions/${comId}/approve`)).status, 403, 'owners approve')
    await ok(owner, 'POST', `/api/commissions/${comId}/approve`)
    assert.equal((await coms(advisor)).find((c: any) => c.recordId === comId).approved, true)
    const payout = (await ok(admin, 'POST', '/api/v1/office/commissions', { record: { agentName: 'Outside Agent', commissionAmount: 100, vatPct: 5, payments: [] } })).record
    assert.ok((await coms(owner)).some((c: any) => c.id === payout.id && c.source === 'payout'))
    assert.equal((await call(advisor, 'POST', '/api/v1/office/commissions', { record: { agentName: 'Me' } })).status, 403)
    await ok(admin, 'DELETE', `/api/v1/office/commissions?id=${payout.id}`)
    assert.equal((await coms(owner)).some((c: any) => c.id === payout.id), false)

    // ---- 7. Field visits and reports ----
    const visit = (await ok(advisor, 'POST', '/api/v1/field-gps', { purpose: 'Client meeting', destinationLabel: 'Business Bay', lat: 25.18, lng: 55.27, accuracyM: 12 })).visit
    const osVisits = (await ok(manager, 'GET', '/api/field-gps/sessions')).sessions ?? []
    assert.ok(osVisits.some((v: any) => Number(v.user_id) === advisor.id), 'the OS map shows a visit started in the app')
    const visitId = visit.id ?? q.val<number>(`SELECT MAX(id) FROM field_sessions`)
    assert.ok((await call(other, 'POST', '/api/v1/field-gps', { action: 'end', visitId })).status >= 400, 'only the person themselves ends it')
    await ok(advisor, 'POST', '/api/v1/field-gps', { action: 'end', visitId, outcomeNotes: 'Signed' })
    assert.equal((await ok(advisor, 'GET', '/api/v1/field-gps')).visits.find((v: any) => v.id === String(visitId)).status, 'COMPLETED')
    const pixel = 'data:image/jpeg;base64,/9j/2wBDAP8='
    await ok(advisor, 'POST', '/api/v1/field-reports', { reportType: 'Site visit', buildingOrProject: 'Test Tower', photos: [{ name: 'a.jpg', caption: 'Door', dataUrl: pixel }] })
    const report = (await ok(manager, 'GET', '/api/v1/field-reports')).reports[0]
    assert.equal(report.buildingOrProject, 'Test Tower')
    assert.equal(report.photos[0].saved, true)
    assert.equal((await call(manager, 'GET', `/api/v1/field-reports/${report.id}/photos/0`)).status, 200)
    assert.equal((await call(other, 'GET', `/api/v1/field-reports/${report.id}/photos/0`)).status, 404)

    // ---- 8. The app's desk list is the OS sidebar for that department ----
    const desks = async (who: Who) => {
      const r = await ok(who, 'GET', '/api/v1/desks')
      return { ...r, paths: r.folders.flatMap((f: any) => f.desks.map((d: any) => d.path)) as string[] }
    }
    const [dOwner, dAdmin, dHr, dManager, dAdvisor] = [await desks(owner), await desks(admin), await desks(hr), await desks(manager), await desks(advisor)]
    assert.equal(dAdvisor.department.id, 'sales')
    assert.equal(dManager.department.id, 'sales')
    assert.equal(dHr.department.id, 'hr')
    assert.equal(dAdmin.department.id, 'administration')
    assert.ok(dOwner.paths.includes('/owner-suite') && dOwner.paths.includes('/admin/roles'))
    for (const p of ['/admin/users', '/admin/roles', '/owner-suite', '/hr-desk/none']) assert.equal(dAdvisor.paths.includes(p), false, `advisors do not see ${p}`)
    assert.equal(dAdvisor.records.some((r: any) => r.key === 'bills'), false)
    assert.equal((await call(advisor, 'GET', '/api/v1/desks/bills')).status, 403)
    assert.equal((await call(advisor, 'GET', '/api/v1/desks/nothing')).status, 404)
    // Every record type the app is told it can open really opens, for each department.
    for (const [who, d] of [[owner, dOwner], [admin, dAdmin], [hr, dHr], [manager, dManager], [advisor, dAdvisor]] as const) {
      for (const { key } of d.records) {
        assert.equal((await call(who, 'GET', `/api/e/${key}?pageSize=1`)).status, 200, `${d.role} lists ${key}`)
        const { desk } = await ok(who, 'GET', `/api/v1/desks/${key}`)
        assert.equal(desk.fields.some((f: any) => /^password|secret/i.test(f.name)), false, `${key} sends no secret field`)
      }
    }
    // A record made with the app's form reads back the same in the OS, amounts included.
    const exp = (await ok(admin, 'GET', '/api/v1/desks/expenses')).desk
    const sample = (f: any) =>
      f.type === 'select' ? f.options[0].value : f.type === 'date' ? todayStr() : ['money', 'number', 'int', 'percent'].includes(f.type) ? 12.5 : f.type === 'ref' ? 1 : 'Taxi'
    const values = Object.fromEntries(exp.fields.filter((f: any) => !f.readonly && (f.required || f.name === 'amount')).map((f: any) => [f.name, sample(f)]))
    const made = await call(admin, 'POST', '/api/e/expenses', values)
    assert.ok(made.status < 300, made.body)
    assert.equal(Number((await ok(owner, 'GET', `/api/e/expenses/${made.json.id ?? made.json.row.id}`)).row?.amount ?? (await ok(owner, 'GET', `/api/e/expenses/${made.json.id ?? made.json.row.id}`)).amount), 12.5)
    // A desk hidden under Change the Layout leaves the app too.
    const pathToHide = dAdvisor.folders.flatMap((f: any) => f.desks).find((x: any) => x.path === '/pipeline')
    await ok(owner, 'PUT', '/api/office/ui-customisation', { config: { hiddenNavItems: [pathToHide.id] } })
    assert.equal((await desks(advisor)).paths.includes('/pipeline'), false)
    assert.deepEqual((await ok(advisor, 'GET', '/api/v1/office/ui-config')).config.hiddenNav, ['app:pipeline'])
    await ok(owner, 'PUT', '/api/office/ui-customisation', { config: { hiddenNavItems: [] } })

    // ---- 9. Every one of these saves pings the open pages and phones ----
    await new Promise((r) => setTimeout(r, 1_000))
    const pings: string[] = []
    const off = pgPubSub.subscribe(liveDataChannel(), (ev) => pings.push(String((ev as { areas?: string }).areas)))
    const pinged = async (area: string, save: () => Promise<unknown>) => {
      pings.length = 0
      await save()
      await new Promise((r) => setTimeout(r, 1_000))
      assert.ok(pings.some((p) => areasMatch(p, [area])), `${area} was pinged (got ${pings.join(' | ') || 'nothing'})`)
    }
    await pinged('office', () => ok(admin, 'POST', '/api/home/notes', { body: 'From the OS' }))
    await pinged('finance', () => ok(admin, 'POST', '/api/v1/office/invoices', { record: { ...inv, notes: 'Edited in the app' } }))
    await pinged('field', () => ok(advisor, 'POST', '/api/v1/field-gps', { purpose: 'Visit', lat: 25.1, lng: 55.2 }))
    await pinged('settings', () => ok(owner, 'PUT', '/api/office/ui-customisation', { config: {} }))
    off()

    await app.close()
  })
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
console.log('app-os-sync: notes, warnings, invoices, commissions, field work, desks and live pings match on both sides')
