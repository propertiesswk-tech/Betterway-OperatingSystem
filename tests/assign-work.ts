// Calling and leads for every department: who may give numbers, leads and enquiries to whom, what each person then sees,
// the notice they get, and how a number or an enquiry is taken forward.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayAssign2026!'
process.env.BW_SESSION_SECRET = 'bw-assign-work-session-secret-2026-abc'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-assign-work-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { receiveEnquiry } = await import('../src/server/domain/enquiries')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')
const { byDepartment } = await import('../src/shared/give-out')

const testDb = isPg ? openPg(`bw_test_assign_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'a.db'))

try {
  // The list to choose from: the person themselves first, then department by department.
  const person = (id: number, name: string, department: string) => ({ id, name, department, job: '' })
  assert.deepEqual(
    byDepartment([person(1, 'Ann', 'Sales'), person(2, 'Bo', ''), person(3, 'Cy', 'HR'), person(4, 'Di', 'Sales')], 4).map(g => [g.department, g.people.map(p => p.id)]),
    [['Me', [4]], ['HR', [3]], ['Sales', [1]], ['Other staff', [2]]],
  )

  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    type Who = { id: number; name: string; headers: Record<string, string> }
    const login = async (email: string): Promise<Who> => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const raw = res.headers['set-cookie']
      const cookie = (Array.isArray(raw) ? raw : [String(raw)]).map(l => String(l).split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      const id = Number(JSON.parse(res.body).user?.id)
      return { id, name: String(q.val<string>(`SELECT name FROM users WHERE id = ?`, id)), headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      return { status: res.statusCode, json: JSON.parse(res.body || '{}') as Row, body: res.body }
    }
    const byRole = (role: string) => login(BW_STAFF_ACCOUNTS.find(s => s.role === role)!.email)
    const alerts = (userId: number, title: string) => Number(q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND title LIKE ?`, userId, title) ?? 0)
    const [owner, admin, hr, ops, manager, it, a1, a2] = [
      await byRole('OWNER'), await byRole('OFFICE_ADMIN'), await byRole('HR_MANAGER'), await byRole('OPERATIONS_MANAGER'), await byRole('TEAM_MANAGER'), await byRole('IT_MARKETING'),
      await login('advisor1@betterwaymortgages.ae'), await login('advisor2@betterwaymortgages.ae'),
    ]
    const everyone = [owner, admin, hr, ops, manager, it, a1, a2]
    const staff = Number(q.val<number>(`SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`))
    const give = (who: Who, kind: string, ids: number[], userIds: number[], extra: Row = {}) => call(who, 'POST', '/api/v1/assign-work', { kind, ids, userIds, ...extra })
    const board = async (who: Who, query: string) => (await call(who, 'GET', `/api/v1/assign-work?${query}`)).json
    const lead = (name: string, phone: string, extra: Row = {}) => Number(createRecord(getDef('leads'), { company: name, contact_name: name, phone, source: 'Walk-in', status: 'New', ...extra }, SYSTEM_CTX).id)
    const ownerOf = (id: number) => Number(q.val<number>(`SELECT owner_id FROM leads WHERE id = ?`, id)) || null

    // ---- Every department has the call sheet, the leads and its own enquiries ----
    for (const who of everyone) {
      for (const url of ['/api/v1/cold-calling', '/api/e/leads', '/api/v1/leads', '/api/v1/enquiry-desk', '/api/v1/follow-ups', '/api/advisor-desk/today']) {
        const res = await call(who, 'GET', url)
        assert.equal(res.status, 200, `${who.name} ${url}: ${res.body.slice(0, 200)}`)
      }
      const mine = await call(who, 'POST', '/api/e/leads', { company: `Client of ${who.id}`, contact_name: 'x', phone: `+97150100${String(who.id).padStart(4, '0')}`, source: 'Walk-in', owner_id: who.id })
      assert.ok([200, 201].includes(mine.status), `${who.name} adds a lead: ${mine.body.slice(0, 200)}`)
    }

    // ---- Who may give work, and to whom ----
    for (const who of [owner, admin, hr]) assert.equal((await call(who, 'GET', '/api/v1/assign-work/people')).json.people.length, staff, 'everyone, in every department')
    const ofManager = (await call(manager, 'GET', '/api/v1/assign-work/people')).json.people.map((p: Row) => p.id) as number[]
    assert.ok(ofManager.includes(manager.id) && ofManager.includes(a1.id), 'a manager: their own people and themselves')
    for (const who of [owner, admin, hr, it]) assert.ok(!ofManager.includes(who.id), 'a manager does not give work to other departments')
    for (const who of [a1, it]) {
      assert.equal((await call(who, 'GET', '/api/v1/assign-work')).status, 403)
      assert.equal((await give(who, 'leads', [1], [a2.id])).status, 403)
    }

    // ---- Leads ----
    const [l1, l2, l3, l4] = [lead('Nadia Karim', '+971501112201'), lead('Paul West', '+971501112202'), lead('Rosa Lind', '+971501112203'), lead('Hana Ito', '+971501112204')]
    const nobody = await board(hr, 'kind=leads&show=none')
    assert.deepEqual(nobody.rows.map((r: Row) => r.id).sort(), [l1, l2, l3, l4].sort())
    assert.equal(nobody.nobody.leads, 4)
    assert.equal((await board(hr, 'kind=leads&show=none&q=karim')).rows.length, 1)
    assert.equal((await board(hr, 'kind=leads&show=none&q=0501112202')).rows[0].name, 'Paul West', 'a phone number is found however it is written')

    const shared = await give(hr, 'leads', [l1, l2, l3], [it.id, a1.id, hr.id])
    assert.equal(shared.status, 200, shared.body)
    assert.deepEqual([shared.json.changed, shared.json.given.map((g: Row) => g.count)], [3, [1, 1, 1]], 'shared evenly, one for HR too')
    assert.deepEqual([ownerOf(l1), ownerOf(l2), ownerOf(l3)], [it.id, a1.id, hr.id])
    assert.deepEqual([alerts(it.id, `${hr.name} gave you a lead`), alerts(a1.id, `${hr.name} gave you a lead`), alerts(hr.id, `${hr.name} gave you%`)], [1, 1, 0], 'told once; nobody is told about their own choice')
    assert.equal(q.val(`SELECT COUNT(*) FROM lead_assignment_logs WHERE lead_id = ? AND to_user_id = ? AND approved_by = ?`, l1, it.id, hr.id), 1, 'who gave it is kept')

    // The person who got it sees it and works on it; a colleague who works on their own leads does not.
    const seen = async (who: Who, id: number) => (await call(who, 'GET', `/api/e/leads/${id}`)).status
    assert.deepEqual([await seen(it, l1), await seen(a1, l1), await seen(a1, l2), await seen(it, l2), await seen(hr, l2), await seen(manager, l1)], [200, 404, 200, 404, 200, 200])
    assert.ok(!(await call(it, 'GET', '/api/v1/leads')).json.leads.some((l: Row) => Number(l.id) === l2))
    assert.equal((await call(it, 'POST', `/api/v1/follow-ups/${l1}`, { type: 'Call', outcome: 'Connected', notes: 'Wants two bedrooms' })).status, 201, 'marketing follows it up')
    assert.equal(q.val(`SELECT status FROM leads WHERE id = ?`, l1), 'Contacted')

    // On the lead's own page: only the people who give work out may put another name on it.
    const take = await call(a1, 'PUT', `/api/e/leads/${l2}`, { owner_id: a2.id })
    assert.equal(take.status, 403, take.body)
    assert.equal((await call(a1, 'PUT', `/api/e/leads/${l2}`, { remarks: 'Called twice' })).status, 200)
    assert.equal((await call(admin, 'PUT', `/api/e/leads/${l2}`, { owner_id: ops.id })).status, 200)
    assert.deepEqual([ownerOf(l2), alerts(ops.id, `${admin.name} gave you a lead`)], [ops.id, 1])
    assert.equal((await call(manager, 'PUT', `/api/e/leads/${l3}`, { owner_id: it.id })).status, 403, 'a manager gives to their own people')
    // An import of many rows is one notice.
    const csv = ['company,contact_name,phone,source,owner_id', ...[1, 2, 3].map(i => `Import ${i},Import ${i},+97150222330${i},Walk-in,${a2.id}`)].join('\n')
    assert.equal((await call(owner, 'POST', '/api/e/leads/import.csv', { csv })).status, 200)
    assert.equal(alerts(a2.id, `${owner.name} gave you%`), 1)

    // A manager moves work only between their own people; a closed lead stays where it is.
    assert.deepEqual((await give(manager, 'leads', [l3], [a1.id])).json, { ok: true, changed: 0, given: [], left: 1 }, 'a lead HR kept is not the manager’s to give')
    assert.equal((await give(manager, 'leads', [l4], [a1.id])).json.changed, 1, 'a lead nobody has is')
    assert.equal((await give(manager, 'leads', [l4], [hr.id])).status, 403)
    q.run(`UPDATE leads SET status = 'Lost' WHERE id = ?`, l4)
    assert.equal((await give(owner, 'leads', [l4], [a2.id])).json.changed, 0)
    assert.equal((await give(owner, 'leads', [l3], [])).json.changed, 1, 'taken back')
    assert.equal(ownerOf(l3), null)

    // ---- Numbers ----
    const now = new Date().toISOString()
    const listId = Number(q.insert(`INSERT INTO calling_lists(name, file_name, stored_name, status, created_by, created_at, updated_at) VALUES ('Marina owners', 'm.xlsx', 'x', 'ready', ?, ?, ?)`, hr.id, now, now))
    const number = (name: string, phone: string, list: number | null, status = 'new') =>
      Number(q.insert(`INSERT INTO cold_calls(list_name, full_name, contact_name, phone, phone_key, list_id, status, attempt_count, attempts, version, created_at, updated_at) VALUES ('Marina owners', ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)`, name, name, phone, phone.replace(/\D/g, ''), list, status, now, now))
    const [n1, n2, n3, n4] = [number('Ali One', '+971551110001', listId), number('Bea Two', '+971551110002', listId), number('Cem Three', '+971551110003', null), number('Dana Four', '+971551110004', null, 'dnc')]
    assert.equal((await board(owner, 'kind=numbers&show=none')).total, 3, 'a person who asked not to be called is not given out')
    assert.equal((await board(owner, 'kind=numbers&show=none&q=Bea')).rows[0].dncr, true)
    const refused = await give(owner, 'numbers', [n1, n2], [hr.id, it.id])
    assert.ok(refused.status === 400 && refused.body.includes('Do Not Call Registry'), refused.body)
    assert.equal((await give(owner, 'numbers', [n1, n2, n4], [hr.id, it.id], { dncrChecked: true })).json.changed, 2)
    assert.equal((await give(owner, 'numbers', [n3], [owner.id])).json.changed, 1, 'an Owner keeps one')
    assert.equal(alerts(it.id, `${owner.name} gave you a number to call`), 1)
    const sheet = (await call(it, 'GET', '/api/v1/cold-calling')).json.rows as Row[]
    assert.deepEqual(sheet.map(r => r.id), [n2], 'marketing sees only their own numbers')
    assert.equal((await call(it, 'GET', `/api/v1/cold-calling/${n1}/reports`)).status, 404)
    assert.equal((await call(it, 'GET', `/api/v1/cold-calling/${n2}/reports`)).json.row.assigned_to_name, it.name)
    assert.equal((await call(it, 'POST', `/api/v1/cold-calling/${n2}/log-call`, { status: 'interested', particular_remarks: 'Buying in spring' })).status, 200)

    // Taken back, a number is gone from their sheet and from everyone else's until somebody gets it.
    const n5 = number('Eve Five', '+971551110005', null)
    const callable = async (who: Who) => ((await call(who, 'GET', '/api/v1/cold-calling')).json.rows as Row[]).some(r => r.id === n5)
    assert.deepEqual([await callable(it), await callable(a1)], [false, false], 'a number nobody has is on nobody’s sheet')
    await give(hr, 'numbers', [n5], [a1.id])
    assert.deepEqual([await callable(a1), await callable(a2)], [true, false])
    await give(hr, 'numbers', [n5], [])
    assert.deepEqual([await callable(a1), (await call(a1, 'GET', `/api/v1/cold-calling/${n5}/reports`)).status, (await board(hr, 'kind=numbers&show=none')).rows.map((r: Row) => r.id)], [false, 404, [n5]])

    // The number becomes a lead of the person who called, also when somebody else presses the button.
    const made = await call(it, 'POST', `/api/v1/cold-calling/${n2}/convert`, {})
    assert.equal(made.status, 201, made.body)
    assert.deepEqual([ownerOf(made.json.leadId), await seen(it, made.json.leadId)], [it.id, 200])
    assert.equal((await call(ops, 'POST', `/api/v1/cold-calling/${n1}/convert`, {})).status, 403, 'a manager does not work on a number outside the teams they lead')
    const forHr = await call(admin, 'POST', `/api/v1/cold-calling/${n1}/convert`, {})
    assert.equal(forHr.status, 201, forHr.body)
    assert.deepEqual([ownerOf(forHr.json.leadId), alerts(hr.id, `${admin.name} gave you a lead`)], [hr.id, 1])
    assert.equal((await call(it, 'POST', '/api/v1/cold-calling', { phone: '+971551119999', full_name: 'New Person', assigned_to: a1.id })).status, 403, 'nobody puts numbers on a colleague')

    // ---- Enquiries ----
    const l5 = lead('Omar Web', '+971501112205', { owner_id: manager.id })
    const { threadId } = receiveEnquiry({ key: `lead:${l5}`, source: 'website_form', name: 'Omar Web', phone: '+971501112205', leadId: l5, message: 'Please call me about a villa' })
    assert.equal(alerts(hr.id, 'New website enquiry'), 1, 'HR answers enquiries too')
    assert.deepEqual([(await call(a1, 'GET', '/api/v1/enquiry-desk')).json.threads.length, (await call(a1, 'GET', `/api/v1/enquiry-desk/${threadId}`)).status], [0, 404], 'not theirs yet')
    assert.equal((await give(hr, 'enquiries', [threadId], [a1.id])).json.changed, 1)
    const inbox = (await call(a1, 'GET', '/api/v1/enquiry-desk')).json
    assert.deepEqual([inbox.all, inbox.threads.length, inbox.counts.waiting, inbox.people.length], [false, 1, 1, 1])
    assert.equal(ownerOf(l5), a1.id, 'the lead nobody contacted yet goes with the enquiry')
    const opened = (await call(a1, 'GET', `/api/v1/enquiry-desk/${threadId}`)).json
    assert.equal(opened.lead.open, true)
    assert.equal((await call(a1, 'POST', `/api/v1/enquiry-desk/${threadId}/assign`, { userId: a2.id })).status, 403)
    assert.equal((await call(a1, 'POST', `/api/v1/enquiry-desk/${threadId}/reply`, { way: 'Phone call', message: 'Viewing on Sunday' })).status, 200)
    // Handed on after the first call, the lead stays with the person who made it.
    assert.equal((await call(owner, 'POST', `/api/v1/enquiry-desk/${threadId}/assign`, { userId: it.id })).status, 200)
    assert.equal(ownerOf(l5), a1.id)
    assert.equal((await call(a1, 'GET', `/api/v1/enquiry-desk/${threadId}`)).status, 404)

    // A chat becomes a lead of whoever is chosen, without a choice of whoever has the enquiry.
    const chat = receiveEnquiry({ key: 'chat:visitor-session-0001', source: 'website_chat', name: 'Visitor', message: 'Hi' }).threadId
    await give(admin, 'enquiries', [chat], [a2.id])
    const fromChat = await call(a2, 'POST', `/api/v1/enquiry-desk/${chat}/lead`, { name: 'Vera Chat', phone: '+971501112299' })
    assert.equal(fromChat.status, 200, fromChat.body)
    assert.deepEqual([ownerOf(fromChat.json.leadId), fromChat.json.owner], [a2.id, a2.name])
    const chat2 = receiveEnquiry({ key: 'chat:visitor-session-0002', source: 'website_chat', name: 'Visitor', message: 'Hello' }).threadId
    assert.equal((await call(it, 'POST', `/api/v1/enquiry-desk/${chat2}/lead`, { name: 'Wes Chat', phone: '+971501112298', userId: a2.id })).status, 403, 'marketing answers enquiries but does not give leads to other people')
    assert.equal(ownerOf((await call(hr, 'POST', `/api/v1/enquiry-desk/${chat2}/lead`, { name: 'Wes Chat', phone: '+971501112298', userId: ops.id })).json.leadId), ops.id)

    // ---- Taking it forward: their own case, and nobody else's ----
    const kase = await call(it, 'POST', '/api/v1/case-logins', { sourceLeadId: made.json.leadId, mainApplicant: { fullName: 'Bea Two', phone: '+971551110002' }, propertyDetails: { community: 'Dubai Marina', propertyValueAed: 1200000, requestedLoanAed: 900000 } })
    assert.ok([200, 201].includes(kase.status), kase.body.slice(0, 300))
    assert.equal((await call(it, 'GET', '/api/v1/case-logins')).json.caseLogins.length, 1)
    assert.equal((await call(hr, 'GET', '/api/v1/case-logins')).json.caseLogins.length, 0, 'HR opens only their own cases')
    const deal = createRecord(getDef('mortgage_cases'), { client_name: 'Someone', advisor_id: a1.id, property_value_aed: 1000000, loan_amount_aed: 700000, stage: '05_SUBMIT' }, SYSTEM_CTX)
    assert.deepEqual([(await call(hr, 'GET', `/api/e/mortgage_cases/${deal.id}`)).status, (await call(it, 'GET', `/api/e/mortgage_cases/${deal.id}`)).status, (await call(a1, 'GET', `/api/e/mortgage_cases/${deal.id}`)).status], [404, 404, 200])
    // HR keeps seeing everyone's staff records.
    assert.equal((await call(hr, 'GET', '/api/e/employees')).status, 200)

    // What each person already has is shown while choosing.
    const load = (await board(owner, 'kind=leads&show=all')).people.find((p: Row) => p.id === it.id)
    assert.ok(load.leads >= 2 && load.enquiries === 1, JSON.stringify(load))

    await app.close()
  })
  console.log('PASS: numbers, leads and enquiries given to every department, seen by whoever has them, and taken forward.')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
