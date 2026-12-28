// A case added on All Mortgage Cases also has its application file, so it is on Mortgage Applications, in the follow-up
// lists and in the phone app: for new cases, for the ones added before, from a sheet, and after every change.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayBoard2026!'
process.env.BW_SESSION_SECRET = 'bw-board-cases-session-secret-2026-abc'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-board-cases-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { casesOnlyOnBoard, openMissingCaseFiles } = await import('../src/server/domain/board-cases')
const { loadUser } = await import('../src/server/auth')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')

const testDb = isPg ? openPg(`bw_test_board_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'b.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    type Who = { id: number; headers: Record<string, string> }
    const login = async (email: string): Promise<Who> => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const raw = res.headers['set-cookie']
      const cookie = (Array.isArray(raw) ? raw : [String(raw)]).map(l => String(l).split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      return { id: Number(JSON.parse(res.body).user?.id), headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: Who, method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) => {
      const res = await app.inject({ method: method as 'GET', url, headers: { ...who.headers, ...headers }, ...(payload ? { payload: payload as object } : {}) })
      return { status: res.statusCode, json: JSON.parse(res.body || '{}') as Row, body: res.body }
    }
    const byRole = (role: string) => login(BW_STAFF_ACCOUNTS.find(s => s.role === role)!.email)
    const [owner, admin, ops, manager, a1, a2] = [
      await byRole('OWNER'), await byRole('OFFICE_ADMIN'), await byRole('OPERATIONS_MANAGER'), await byRole('TEAM_MANAGER'),
      await login('advisor1@betterwaymortgages.ae'), await login('advisor2@betterwaymortgages.ae'),
    ]
    const files = async (who: Who) => (await call(who, 'GET', '/api/v1/case-logins')).json.caseLogins as Row[]
    const fileOf = async (who: Who, client: string) => (await files(who)).filter(f => f.mainApplicant.fullName === client)
    const add = async (who: Who, values: Row) => {
      const res = await call(who, 'POST', '/api/e/mortgage_cases', { property_value_aed: 2000000, loan_amount_aed: 1500000, stage: '01_ENQUIRY', ...values })
      assert.ok(res.status < 300, res.body)
      return (res.json.record ?? res.json) as Row
    }
    const edit = async (who: Who, id: number, values: Row) => {
      const now = (await call(who, 'GET', `/api/e/mortgage_cases/${id}`)).json
      const res = await call(who, 'PATCH', `/api/e/mortgage_cases/${id}`, { ...values, version: (now.record ?? now).version })
      assert.ok(res.status < 300, res.body)
    }
    const bell = (userId: number) => Number(q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ?`, userId) ?? 0)

    // ---- A new case, seen by everyone who works with cases ----
    const deal = await add(a1, { client_name: 'Huda Salem', advisor_id: a1.id, residency: 'UAE Resident', employment_profile: 'Salaried', assessed_income_aed: 30000, tenor_years: 25 })
    for (const [name, who] of Object.entries({ owner, admin, ops, manager, a1 })) assert.equal((await fileOf(who, 'Huda Salem')).length, 1, `${name} sees it on Mortgage Applications`)
    assert.equal((await fileOf(a2, 'Huda Salem')).length, 0, 'not the advisor of somebody else')
    const [file] = await fileOf(a1, 'Huda Salem')
    assert.deepEqual(
      [file!.permanentRef, file!.pipelineStage, Number(file!.createdByUserId), file!.propertyDetails.propertyValueAed, file!.propertyDetails.requestedLoanAed, file!.propertyDetails.ltvPct],
      [deal.permanent_ref, '01_ENQUIRY', a1.id, 2000000, 1500000, 75],
    )
    assert.ok(file!.documents.length > 5, 'with its list of papers')
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM mortgage_cases WHERE client_name = 'Huda Salem'`)), 1, 'and still one card on the board')
    const work = (await call(a1, 'GET', '/api/v1/daily-work')).json.entries as Row[]
    assert.equal(work.filter(e => /Huda Salem|Added mortgage case/.test(e.title)).length, 1, 'one line in the work of the day')

    // ---- Every change on the board goes along ----
    await edit(a1, deal.id, { client_name: 'Huda Salem Ali', loan_amount_aed: 1000000, stage: '05_SUBMIT' })
    const [moved] = await fileOf(ops, 'Huda Salem Ali')
    assert.deepEqual([moved!.pipelineStage, moved!.propertyDetails.requestedLoanAed, moved!.propertyDetails.ltvPct], ['05_SUBMIT', 1000000, 50])
    assert.equal(moved!.stageHistory.at(-1).stage, '05_SUBMIT')
    await edit(owner, deal.id, { advisor_id: a2.id })
    assert.equal((await fileOf(a2, 'Huda Salem Ali')).length, 1, 'given to another advisor')
    assert.equal((await fileOf(a1, 'Huda Salem Ali')).length, 0, 'and no longer with the first one')
    // The step-by-step page moves the card, as before.
    const step = await call(ops, 'PATCH', `/api/v1/case-logins/${moved!.id}`, { pipelineStage: '06_PRE_APPROVAL' })
    assert.equal(step.status, 200, step.body)
    assert.equal(q.val(`SELECT stage FROM mortgage_cases WHERE id = ?`, deal.id), '06_PRE_APPROVAL')
    assert.equal((await fileOf(ops, 'Huda Salem Ali'))[0]!.stageHistory.filter((h: Row) => h.stage === '06_PRE_APPROVAL').length, 1, 'written once')

    // ---- From a lead: contact only for people who may see it ----
    const lead = createRecord(getDef('leads'), { company: 'Karim Fouad', contact_name: 'Karim Fouad', phone: '+971501112233', email: 'karim@example.com', source: 'Website', owner_id: a1.id }, SYSTEM_CTX)
    const own = await add(a1, { client_name: 'Karim Fouad', advisor_id: a1.id, lead_id: lead.id })
    assert.equal((await fileOf(a1, 'Karim Fouad'))[0]!.mainApplicant.phone, '+971501112233')
    const second = await add(a1, { client_name: 'Karim Fouad', advisor_id: a1.id, lead_id: lead.id })
    assert.notEqual(second.permanent_ref, own.permanent_ref, 'a second case of the same lead has its own number')
    assert.equal((await fileOf(a1, 'Karim Fouad')).length, 2)
    const strange = createRecord(getDef('leads'), { company: 'Private Person', contact_name: 'Private Person', phone: '+971509998877', source: 'Website', owner_id: a2.id }, SYSTEM_CTX)
    const foreign = await call(a1, 'POST', '/api/e/mortgage_cases', { client_name: 'Taken Over', advisor_id: a1.id, lead_id: strange.id, property_value_aed: 100, loan_amount_aed: 50, stage: '01_ENQUIRY' })
    assert.equal(foreign.status, 201, foreign.body)
    assert.ok(!JSON.stringify(await fileOf(a1, 'Taken Over')).includes('9998877'), 'the number of a lead of somebody else does not come along')

    // ---- Deleting: an untouched file goes too, one with work in it stays ----
    assert.ok((await call(owner, 'DELETE', `/api/e/mortgage_cases/${second.id}`)).status < 300)
    assert.equal((await fileOf(owner, 'Karim Fouad')).length, 1)
    q.run(`UPDATE case_logins SET bank_logins_json = '[{"bankName":"First Bank","status":"Prepared"}]' WHERE permanent_ref = ?`, own.permanent_ref)
    assert.ok((await call(owner, 'DELETE', `/api/e/mortgage_cases/${own.id}`)).status < 300)
    assert.equal((await fileOf(owner, 'Karim Fouad')).length, 1, 'a case that is at a bank is not lost')

    // ---- Cases added before this version: opened quietly, once, with their own date ----
    const old = '2026-11-03T08:00:00.000Z'
    const insert = (ref: string | null, client: string, advisor: number | null, by = admin.id, at = old) =>
      q.insert(`INSERT INTO mortgage_cases(case_no, permanent_ref, client_name, stage, advisor_id, created_by, property_value_aed, loan_amount_aed, created_at, updated_at) VALUES (?,?,?,'04_COLLECT_PAPERS',?,?,100000000,80000000,?,?)`, ref, ref, client, advisor, by, at, at)
    insert('BW-REF-2026-QLD7AA', 'Old Client One', a1.id)
    insert('BW-REF-2026-QLD7AB', 'Old Client Two', null)
    const before = [owner, admin, ops, manager, a1].map(w => bell(w.id))
    const leadsBefore = Number(q.val(`SELECT COUNT(*) FROM leads`))
    assert.deepEqual(casesOnlyOnBoard(loadUser(ops.id)!).map(c => c.ref), ['BW-REF-2026-QLD7AB', 'BW-REF-2026-QLD7AA'], 'named as long as they are missing')
    const [opened, sameRun] = await Promise.all([openMissingCaseFiles(), openMissingCaseFiles()])
    assert.deepEqual([opened, sameRun], [2, 2], 'two people at the same moment share one run')
    assert.equal(await openMissingCaseFiles(), 0, 'nothing is opened twice')
    const [first] = await fileOf(a1, 'Old Client One')
    assert.deepEqual([first!.permanentRef, first!.pipelineStage, first!.createdDateDubai, first!.propertyDetails.propertyValueAed], ['BW-REF-2026-QLD7AA', '04_COLLECT_PAPERS', '2026-11-03', 1000000])
    assert.equal((await fileOf(manager, 'Old Client Two')).length, 1, 'one without an advisor belongs to whoever added it')
    assert.deepEqual([owner, admin, ops, manager, a1].map(w => bell(w.id)), before, 'nobody gets a message about it')
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM leads`)), leadsBefore)
    assert.equal((await call(a1, 'GET', '/api/v1/daily-work')).json.entries.filter((e: Row) => /Old Client/.test(e.title)).length, 0, 'and it is not work of today')

    // ---- No timer needed: opening Mortgage Applications is enough. Cards with a broken date or no number as well ----
    insert('BW-REF-2026-QLD7AC', 'Old Client Three', a2.id)
    insert('BW-REF-2026-QLD7AD', 'Broken Date', a2.id, admin.id, '20/12/2026')
    insert(null, 'Without Number', a2.id)
    const list = (await call(a2, 'GET', '/api/v1/case-logins')).json
    for (const name of ['Old Client Three', 'Broken Date', 'Without Number']) assert.equal(list.caseLogins.filter((f: Row) => f.mainApplicant.fullName === name).length, 1, name)
    assert.deepEqual(list.onlyOnBoard, [])
    assert.match(String(q.val(`SELECT permanent_ref FROM mortgage_cases WHERE client_name = 'Without Number'`)), /^BW-REF-/)

    // ---- Two sales managers: what one adds for an advisor is on their own list, also when the file came later ----
    const role = q.get<Row>(`SELECT role_id, password_hash FROM users WHERE id = ?`, manager.id)!
    q.insert(`INSERT INTO users(name, email, role_id, password_hash, active, created_at, updated_at) VALUES ('Second Manager', 'second@betterwaymortgages.ae', ?, ?, 1, ?, ?)`, role.role_id, role.password_hash, old, old)
    const second2 = await login('second@betterwaymortgages.ae')
    const given = await add(second2, { client_name: 'Added For Advisor', advisor_id: a1.id })
    assert.equal(Number(q.val(`SELECT team_manager_id FROM mortgage_cases WHERE id = ?`, given.id)), second2.id, 'who added it stays its manager')
    insert('BW-REF-2026-QLD7AE', 'Added Long Ago', owner.id, second2.id)
    q.run(`UPDATE mortgage_cases SET team_manager_id = ? WHERE permanent_ref = 'BW-REF-2026-QLD7AE'`, manager.id)
    insert('BW-REF-2026-QLD7AF', 'Case Of An Owner', owner.id, owner.id)
    q.run(`UPDATE mortgage_cases SET team_manager_id = ? WHERE permanent_ref = 'BW-REF-2026-QLD7AF'`, manager.id)
    for (const name of ['Added For Advisor', 'Added Long Ago', 'Old Client One', 'Old Client Three']) assert.equal((await fileOf(second2, name)).length, 1, `the second manager sees: ${name}`)
    const theirs = (await call(second2, 'GET', '/api/v1/case-logins')).json
    const ownerName = String(q.val(`SELECT name FROM users WHERE id = ?`, owner.id))
    const outside = theirs.onlyOnBoard as Row[]
    assert.deepEqual(outside.find(c => c.ref === 'BW-REF-2026-QLD7AF'), { ref: 'BW-REF-2026-QLD7AF', holder: ownerName, fault: '' }, 'a case outside their team is named, not opened')
    assert.ok(outside.every(c => c.holder && !c.fault) && !outside.some(c => c.ref === 'BW-REF-2026-QLD7AE'), JSON.stringify(outside))
    assert.equal((await fileOf(second2, 'Case Of An Owner')).length, 0)
    const closed = q.val<number>(`SELECT id FROM case_logins WHERE permanent_ref = 'BW-REF-2026-QLD7AF'`)
    assert.equal((await call(second2, 'GET', `/api/v1/case-logins/${closed}`)).status, 403)
    // The board and the list of applications hold the same cases for everyone who runs them.
    for (const [name, who] of Object.entries({ owner, admin, ops, manager })) {
      const all = (await call(who, 'GET', '/api/v1/case-logins?limit=500')).json
      assert.deepEqual(all.onlyOnBoard, [], name)
      const refs = new Set(all.caseLogins.map((f: Row) => f.permanentRef))
      const board = (await call(who, 'GET', '/api/pipeline/cases')).json.cases as Row[]
      assert.ok(board.length > 8 && board.every(c => refs.has(c.permanent_ref ?? c.case_no ?? c.case_code)), `${name}: every case of the board`)
    }
    // An advisor still sees only their own.
    assert.equal((await fileOf(a2, 'Added For Advisor')).length, 0)

    // ---- A sheet ----
    const csv = await app.inject({
      method: 'POST', url: '/api/e/mortgage_cases/import.csv',
      headers: { ...owner.headers, 'content-type': 'application/json' },
      payload: { csv: 'client_name,stage,property_value_aed,loan_amount_aed\nSheet Client A,01_ENQUIRY,1000000,800000\nSheet Client B,01_ENQUIRY,900000,700000' },
    })
    if (csv.statusCode < 300) {
      await new Promise(r => setTimeout(r, 200))
      assert.equal((await fileOf(owner, 'Sheet Client A')).length + (await fileOf(owner, 'Sheet Client B')).length, 2, 'every row of a sheet')
    } else assert.fail(`import: ${csv.statusCode} ${csv.body}`)
    await app.close()
  })
  console.log('PASS: a case added on the board has its application file: new, old, from a sheet, changed and deleted, for every manager.')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
