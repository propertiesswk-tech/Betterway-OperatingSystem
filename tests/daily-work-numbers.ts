// Daily work with its details and with people's own numbers: 40 calls in one line, a number to reach in the plan that
// fills by itself, finished tasks with what they were about, and work of yesterday that somebody forgot.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayNumbers2026!'
process.env.BW_SESSION_SECRET = 'bw-daily-numbers-session-secret-2026-abc'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-numbers-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { fillPlan } = await import('../src/server/domain/day-sync')
const { insertPlanItem, nextWorkDate } = await import('../src/server/routes/staff-day')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')
const { addDays, nowIso, todayStr } = await import('../src/server/util')

const testDb = isPg ? openPg(`bw_test_numbers_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'n.db'))

try {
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
      const user = JSON.parse(res.body).user
      return { id: Number(user.id), name: user.name, headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      return { status: res.statusCode, json: JSON.parse(res.body || '{}') as Row, body: res.body }
    }
    const ok = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await call(who, method, url, payload)
      assert.ok(res.status < 300, `${method} ${url}: ${res.status} ${res.body}`)
      return res.json
    }
    const byRole = (role: string) => login(BW_STAFF_ACCOUNTS.find(s => s.role === role)!.email)
    const [owner, manager, a1, a2] = [await byRole('OWNER'), await byRole('TEAM_MANAGER'), await login('advisor1@betterwaymortgages.ae'), await login('advisor2@betterwaymortgages.ae')]
    const today = todayStr()
    const yesterday = addDays(today, -1)
    const day = (who = a1, date = '') => ok(who, 'GET', `/api/v1/daily-work${date ? `?date=${date}` : ''}`)
    const log = (payload: Row, who = a1) => ok(who, 'POST', '/api/v1/daily-work', payload)
    const plan = async (id: number) => ((await day()).plan as Row[]).find(p => p.id === String(id))!

    // ---- One line for many: the number, the result and the notes stay together ----
    const calls = (await log({ kind: 'CALL', qty: 40, title: 'Morning round', outcome: '6 interested', notes: 'Most asked about rates' })).entry
    assert.deepEqual([calls.qty, calls.title, calls.outcome, calls.notes], [40, 'Morning round', '6 interested', 'Most asked about rates'])
    const bare = (await log({ kind: 'OTHER', qty: 3 })).entry
    assert.deepEqual([bare.qty, bare.title], [3, 'Other work'], 'a number alone is enough, for every kind of work')
    const single = (await log({ kind: 'VISIT', company: 'First Bank' })).entry
    assert.deepEqual([single.qty, single.title], [1, 'First Bank'])
    assert.deepEqual((await day()).counts.byKind, { CALL: 40, OTHER: 3, VISIT: 1 })
    for (const qty of [0, -4, 1.5, 1000, 'many']) assert.equal((await call(a1, 'POST', '/api/v1/daily-work', { kind: 'CALL', title: 'x', qty })).status, 400, `not ${qty}`)
    assert.equal((await call(a1, 'POST', '/api/v1/daily-work', { kind: 'CALL' })).status, 400, 'neither words nor a number')

    // ---- The counter takes a typed number ----
    assert.equal((await ok(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'BANK', qty: 12 })).qty, 12)
    assert.equal((await ok(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'BANK', delta: 1 })).qty, 13)
    assert.equal((await ok(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'BANK', qty: 5 })).qty, 5, 'the number itself, not one more')
    assert.equal((await day()).counts.byKind.BANK, 5)
    await ok(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'BANK', qty: 0 })
    assert.equal((await day()).counts.byKind.BANK, undefined)
    assert.equal((await call(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'BANK', qty: 1000 })).status, 400)

    // ---- A number in the plan fills by itself ----
    const tomorrow = nextWorkDate()
    const planned = (await ok(a1, 'POST', '/api/v1/day-plan', { date: tomorrow, kind: 'CALL', qty: 40 })).item
    assert.deepEqual([planned.qty, planned.doneQty, planned.title, planned.state], [40, 0, 'Calls', 'planned'])
    assert.equal((await call(a1, 'POST', '/api/v1/day-plan', { date: tomorrow, kind: 'CALL' })).status, 400)
    await ok(a1, 'DELETE', `/api/v1/day-plan/${planned.id}`)

    const target = insertPlanItem(a2, today, 'FOLLOW_UP', { qty: 5 })!
    const thing = insertPlanItem(a2, today, 'FOLLOW_UP', { title: 'Call Mr Test', contactName: 'Mr Test' })!
    const of = async (id: number) => ((await day(a2)).plan as Row[]).find(p => p.id === String(id))!
    await log({ kind: 'FOLLOW_UP', contactName: 'Mr Test', outcome: 'Agreed' }, a2)
    assert.deepEqual([(await of(thing)).state, (await of(target)).doneQty, (await of(target)).state], ['done', 1, 'due'], 'one follow-up ticks the client and counts for the number')
    await ok(a2, 'POST', '/api/v1/daily-work/quick', { kind: 'FOLLOW_UP', qty: 3 })
    assert.deepEqual([(await of(target)).doneQty, (await of(target)).state], [4, 'due'])
    const last = (await log({ kind: 'FOLLOW_UP', planItemId: target, qty: 2, outcome: 'Both later' }, a2)).entry
    assert.deepEqual([(await of(target)).doneQty >= 5, (await of(target)).state], [true, 'done'])
    await ok(a2, 'DELETE', `/api/v1/daily-work/${last.id}`)
    assert.deepEqual([(await of(target)).doneQty, (await of(target)).state], [4, 'due'], 'open again when a line is taken back')
    // A follow-up made in the system counts as well.
    createRecord(getDef('activities'), { type: 'Call', subject: 'Second client', contact_name: 'Second client', outcome: 'Connected', status: 'Done', owner_id: a2.id, start_at: nowIso() }, SYSTEM_CTX)
    assert.equal((await of(target)).state, 'done', 'the system counts too')

    // Two numbers of the same kind: the first is filled first, nothing counts twice.
    const [first, second] = [insertPlanItem(a1, today, 'CALL', { title: 'New leads', qty: 30 })!, insertPlanItem(a1, today, 'CALL', { title: 'Old list', qty: 20 })!]
    await log({ kind: 'CALL', planItemId: second, qty: 4 })
    assert.deepEqual([(await plan(first)).doneQty, (await plan(first)).state, (await plan(second)).doneQty, (await plan(second)).state], [30, 'done', 14, 'due'])
    // In the evening only what is missing goes on to the next day.
    fillPlan([a1])
    const next = async () => ((await ok(a1, 'GET', `/api/v1/day-plan?date=${tomorrow}`)).items as Row[]).filter(p => p.title === 'Old list')
    assert.deepEqual((await next()).map(p => p.qty), [6])
    await log({ kind: 'CALL', qty: 2 })
    fillPlan([a1])
    assert.deepEqual((await next()).map(p => p.qty), [4])
    await log({ kind: 'CALL', qty: 4 })
    fillPlan([a1])
    assert.deepEqual(await next(), [], 'reached: nothing is left')
    const report = (await ok(a1, 'GET', '/api/v1/daily-report')).report
    assert.equal(report.calls, 50)
    assert.match(report.summary, /40 × Morning round: 6 interested/)

    // ---- A finished task says what it was about ----
    const lead = createRecord(getDef('leads'), { company: 'Sara Test', contact_name: 'Sara Test', phone: '+971501234500', source: 'Website', owner_id: a1.id }, SYSTEM_CTX)
    const foreign = createRecord(getDef('leads'), { company: 'Other Test', contact_name: 'Other Test', phone: '+971509990011', source: 'Website', owner_id: a2.id }, SYSTEM_CTX)
    const give = (title: string, leadId: number, description = '') =>
      q.insert(`INSERT INTO tasks(title, description, status, priority, due_date, assignee_id, link_entity, link_id, created_by, created_at, updated_at) VALUES (?, ?, 'Todo', 'High', ?, ?, 'leads', ?, ?, ?, ?)`, title, description, today, a1.id, leadId, manager.id, nowIso(), nowIso())
    const task = give('Send the comparison', Number(lead.id), 'Three banks, five years fixed')
    const strange = give('Ask a colleague', Number(foreign.id))
    const keep = insertPlanItem(a1, today, 'OTHER', { title: 'Prepare the file', contactName: 'Sara Test' })!
    await ok(a1, 'POST', `/api/home/tasks/${task}/followups`, { note: 'Sent by e-mail at noon' })
    await ok(a1, 'PATCH', `/api/v1/tasks/${task}`, { status: 'Done' })
    await ok(a1, 'PATCH', `/api/v1/tasks/${strange}`, { status: 'Done' })
    const work = (await day()).entries as Row[]
    const line = work.find(e => e.title === 'Finished task: Send the comparison')!
    assert.deepEqual([line.source, line.contactName, line.contactPhone, line.caseRef], ['task', 'Sara Test', '+971501234500', lead.permanent_ref || lead.lead_no])
    for (const part of ['Three banks, five years fixed', 'Sent by e-mail at noon', `Given by ${manager.name}`, 'Due ']) assert.ok(line.notes.includes(part), part)
    const other = work.find(e => e.title === 'Finished task: Ask a colleague')!
    assert.deepEqual([other.contactName, other.contactPhone], ['Other Test', ''], 'the number of a lead of somebody else is not shown')
    assert.equal((await plan(keep)).state, 'due', 'a task about a client does not finish other work for the same client')

    // An opened case as well.
    const added = await ok(a1, 'POST', '/api/e/mortgage_cases', { client_name: 'Sara Test', lead_id: lead.id, advisor_id: a1.id, property_value_aed: 1500000, loan_amount_aed: 1200000, stage: '01_ENQUIRY' })
    const opened = ((await day()).entries as Row[]).find(e => e.source === 'case')!
    assert.deepEqual([opened.contactName, opened.contactPhone], ['Sara Test', '+971501234500'], JSON.stringify(added))

    // My Work: open and finished, both with details.
    const mine = (await ok(a1, 'GET', '/api/home/tasks')).tasks as Row[]
    assert.deepEqual(mine.find(t => Number(t.id) === task)!.details, { client: 'Sara Test', phone: '+971501234500', ref: line.caseRef, givenBy: manager.name, lastNote: 'Sent by e-mail at noon' })

    // ---- The app's list: many finished tasks never push an open one off it, the newest finished one stands first ----
    for (let i = 0; i < 230; i++) q.insert(`INSERT INTO tasks(title, status, due_date, assignee_id, created_by, created_at, updated_at) VALUES (?, 'Done', '2026-01-05', ?, ?, ?, ?)`, `Old ${i}`, a1.id, a1.id, '2026-01-05T08:00:00.000Z', '2026-01-05T08:00:00.000Z')
    const open = give('Still to do', Number(lead.id))
    const list = (await ok(a1, 'GET', '/api/v1/tasks?scope=mine')).tasks as Row[]
    assert.equal(list[0]!.id, String(open))
    assert.ok(['Send the comparison', 'Ask a colleague'].includes(list.find(t => t.status === 'Done')!.title))
    assert.equal(list[0]!.contactName, 'Sara Test')
    // "Whole team" in the app asks for "all".
    const boss = q.insert(`INSERT INTO tasks(title, status, due_date, assignee_id, created_by, created_at, updated_at) VALUES ('Private of the Owner', 'Todo', ?, ?, ?, ?, ?)`, today, owner.id, owner.id, nowIso(), nowIso())
    const team = async (who: Who) => ((await ok(who, 'GET', '/api/v1/tasks?scope=all')).tasks as Row[]).map(t => String(t.id))
    assert.ok((await team(owner)).includes(String(open)) && (await team(owner)).includes(String(boss)))
    assert.ok(!(await team(manager)).includes(String(boss)), 'nobody else reads the tasks of an Owner')
    assert.ok(!(await team(a2)).includes(String(open)), 'an advisor sees only their own')

    // ---- Work of yesterday that was not written down ----
    const before = await day(a1, yesterday)
    assert.deepEqual([before.canLog, before.canAdd], [false, true])
    assert.deepEqual([(await day()).canLog, (await day()).canAdd, (await day(a1, addDays(today, -2))).canAdd], [true, true, false])
    const forgot = (await log({ kind: 'MEETING', title: 'Met the developer', qty: 1, date: yesterday })).entry
    assert.equal(forgot.date, yesterday)
    assert.deepEqual(((await day(a1, yesterday)).entries as Row[]).map(e => e.title), ['Met the developer'])
    assert.ok(!((await day()).entries as Row[]).some(e => e.title === 'Met the developer'))
    assert.equal((await call(a1, 'POST', '/api/v1/daily-work', { kind: 'CALL', title: 'x', date: addDays(today, -2) })).status, 400)
    assert.equal((await call(a1, 'POST', '/api/v1/daily-work', { kind: 'CALL', title: 'x', date: addDays(today, 1) })).status, 400)
    await ok(a1, 'DELETE', `/api/v1/daily-work/${forgot.id}`)
    const old = q.insert(`INSERT INTO daily_work_entries(user_id, user_name, work_date, kind, title, source, created_at, updated_at) VALUES (?, ?, ?, 'CALL', 'Written yesterday', 'manual', ?, ?)`, a1.id, a1.name, yesterday, `${yesterday}T08:00:00.000Z`, `${yesterday}T08:00:00.000Z`)
    assert.equal((await call(a1, 'DELETE', `/api/v1/daily-work/${old}`)).status, 403, 'what was written yesterday stays')
    await app.close()
  })
  console.log('PASS: numbers with details, numbers in the plan, finished tasks and work of yesterday.')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
