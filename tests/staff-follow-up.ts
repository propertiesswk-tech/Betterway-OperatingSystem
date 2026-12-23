// Following up staff: HR sees everyone except the Owners and the office admin (managers included), with each person's
// open cases, leads and tasks; questions stay open until they are answered, and only the two people and the Owners read them.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayFollowUp2026!'
process.env.BW_SESSION_SECRET = 'bw-follow-up-session-secret-2026-abc'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-follow-up-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { remindStaffQuestions } = await import('../src/server/domain/staff-follow-up')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { ownerUserIds } = await import('../src/server/notify')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')
const { addDays, todayStr } = await import('../src/server/util')

const testDb = isPg ? openPg(`bw_test_follow_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'f.db'))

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
    const today = todayStr()

    // ---- Work to follow up: a late case and a new one, a lead past its date, a late task ----
    const old = new Date(Date.now() - 9 * 86_400_000).toISOString()
    const addCase = (ref: string, stage: string, since: string, coordinator: number | null = null) =>
      Number(
        q.insert(
          `INSERT INTO case_logins(ref_id, created_by_user_id, created_by_name, created_by_role, operations_manager_id, created_date_dubai, pipeline_stage, property_details_json, main_applicant_json, stage_history_json, bank_logins_json, portal_temp_password_hash, created_at, updated_at)
           VALUES (?,?,'Advisor One','ADVISOR',?,?,?,?,?,?,?,'x',?,?)`,
          ref, a1.id, coordinator, today, stage, JSON.stringify({ requestedLoanAed: 1500000 }), JSON.stringify({ fullName: `Client ${ref}` }), JSON.stringify([{ stage, updatedAt: since }]), JSON.stringify([{ bankName: 'First Bank', status: 'Submitted' }]), since, since,
        ),
      )
    addCase('BW-LATE', '04_COLLECT_PAPERS', old, ops.id)
    addCase('BW-NEW', '04_COLLECT_PAPERS', new Date().toISOString())
    addCase('BW-DONE', '12_CLIENT_CARE', old)
    const lead = Number((createRecord(getDef('leads'), { company: 'Late Lead', phone: '+971501112233', owner_id: a1.id, status: 'Contacted', source: 'Walk-in', next_follow_up: addDays(today, -3) }, SYSTEM_CTX) as Row).id)
    createRecord(getDef('leads'), { company: 'Lost Lead', phone: '+971501112244', owner_id: a1.id, status: 'Lost', source: 'Walk-in' }, SYSTEM_CTX)
    q.insert(`INSERT INTO activities(type, outcome, notes, owner_id, link_entity, link_id, created_at, updated_at) VALUES ('Call','Interested','Wants a call after the weekend',?,'leads',?,?,?)`, a1.id, lead, old, old)
    const stamp = new Date().toISOString()
    const task = (who: number, title: string) => q.insert(`INSERT INTO tasks(title, status, due_date, assignee_id, created_by, created_at, updated_at) VALUES (?,'Todo',?,?,?,?,?)`, title, addDays(today, -2), who, owner.id, stamp, stamp)
    task(a1.id, 'Send the salary certificate')
    task(manager.id, 'Prepare the team meeting')
    task(admin.id, 'Office matter for the admin')

    // ---- HR: everyone except the Owners and the office admin ----
    const board = await call(hr, 'GET', '/api/v1/team/follow-up')
    assert.equal(board.status, 200, board.body)
    const seen = new Set<number>(board.json.people.map((p: Row) => p.id))
    for (const u of [ops, manager, it, a1, a2]) assert.ok(seen.has(u.id), 'HR follows up managers, IT and advisors')
    for (const u of [owner, admin, hr]) assert.ok(!seen.has(u.id), 'never the Owners, the office admin or HR itself')
    const owners = ownerUserIds()
    assert.ok(owners.length && owners.every(id => !seen.has(id)))
    const line = board.json.people.find((p: Row) => p.id === a1.id)
    assert.deepEqual([line.cases, line.casesLate, line.leads, line.followUpsOverdue, line.tasks, line.tasksOverdue, line.late], [2, 1, 1, 1, 1, 1, 3], JSON.stringify(line))
    assert.equal(board.json.people[0].id, a1.id, 'the person with the most late work stands first')
    assert.equal(board.json.people.find((p: Row) => p.id === ops.id).casesLate, 1, 'the coordinator is followed up on the same case')

    const pipe = await call(hr, 'GET', `/api/v1/team/person/${a1.id}/pipeline`)
    assert.equal(pipe.status, 200, pipe.body)
    assert.deepEqual(pipe.json.cases.map((c: Row) => [c.ref, c.state]), [['BW-LATE', 'late'], ['BW-NEW', 'ok']], 'late first, finished ones are not listed')
    assert.equal(pipe.json.cases[0].days, 9)
    assert.deepEqual(pipe.json.cases[0].banks, ['First Bank: Submitted'])
    assert.equal(pipe.json.cases[0].loanAed, 1500000)
    assert.equal(pipe.json.cases[0].canOpen, false, 'HR reads the state of a case, not the client file')
    assert.equal(pipe.json.leads.length, 1)
    assert.ok(pipe.json.leads[0].last.includes('Interested') && pipe.json.leads[0].state === 'late')
    assert.equal(pipe.json.tasks[0].title, 'Send the salary certificate')
    assert.ok(!pipe.body.includes('971501112233'), 'no client phone numbers')
    for (const url of [`/api/v1/team/person/${a1.id}/pipeline`, `/api/v1/team/person/${manager.id}/pipeline`, `/api/v1/team/person/${manager.id}`, `/api/v1/team/person/${ops.id}`, `/api/v1/day-plan?userId=${manager.id}`, `/api/v1/daily-work?userId=${it.id}`]) assert.equal((await call(hr, 'GET', url)).status, 200, url)
    for (const u of [...owners, admin.id]) for (const url of [`/api/v1/team/person/${u}/pipeline`, `/api/v1/team/person/${u}`, `/api/v1/daily-work?userId=${u}`]) assert.equal((await call(hr, 'GET', url)).status, 403, `HR must not open ${url}`)
    const report = await call(hr, 'GET', '/api/v1/staff-report')
    assert.ok(report.json.rows.some((r: Row) => r.userId === manager.id) && !report.json.rows.some((r: Row) => r.userId === admin.id), 'the staff report has the same people')
    const tasks = (await call(hr, 'GET', '/api/v1/tasks?scope=team')).body
    assert.ok(tasks.includes('Prepare the team meeting') && !tasks.includes('Office matter for the admin'), 'team tasks follow the same rule')
    assert.ok((await call(owner, 'GET', '/api/v1/tasks?scope=team')).body.includes('Office matter for the admin'))

    // Others: an Owner sees all, an advisor nobody else, a manager never HR or the office admin.
    assert.ok((await call(owner, 'GET', '/api/v1/team/follow-up')).json.people.some((p: Row) => p.id === admin.id))
    assert.equal((await call(a1, 'GET', '/api/v1/team/follow-up')).status, 403)
    assert.equal((await call(a1, 'GET', `/api/v1/team/person/${a2.id}/pipeline`)).status, 403)
    assert.equal((await call(a1, 'GET', `/api/v1/team/person/${a1.id}/pipeline`)).json.canAsk, false, 'everyone may see their own open work')
    assert.equal((await call(manager, 'GET', `/api/v1/team/person/${hr.id}/pipeline`)).status, 403)

    // ---- A question: asked, answered, asked again, closed ----
    const ask = (who: Who, userId: number, extra: Row = {}) => call(who, 'POST', '/api/v1/staff-questions', { userId, about: 'Mortgage case', subject: 'Client BW-LATE', question: 'What is missing on this case?', due: today, ...extra })
    assert.equal((await ask(hr, admin.id)).status, 403)
    assert.equal((await ask(hr, owner.id)).status, 403)
    assert.equal((await ask(a1, a2.id)).status, 403)
    assert.equal((await ask(hr, a1.id, { due: addDays(today, -1) })).status, 400)
    const asked = await ask(hr, a1.id)
    assert.equal(asked.status, 201, asked.body)
    const qid = asked.json.question.id
    assert.equal(alerts(a1.id, '% asks for an update: Client BW-LATE'), 1)
    assert.equal((await call(a1, 'GET', '/api/v1/staff-questions')).json.toMe.length, 1)
    assert.equal((await call(hr, 'GET', '/api/v1/staff-questions')).json.byMe.length, 1)
    assert.equal((await call(hr, 'GET', '/api/v1/team/follow-up')).json.people.find((p: Row) => p.id === a1.id).waitingAnswers, 1)
    assert.equal((await call(a2, 'GET', `/api/v1/staff-questions/${qid}`)).status, 404, 'colleagues never read it')
    assert.equal((await call(manager, 'GET', `/api/v1/staff-questions/${qid}`)).status, 404)
    assert.equal((await call(owner, 'GET', `/api/v1/staff-questions/${qid}`)).status, 200, 'the Owners read it')
    assert.equal((await call(owner, 'POST', `/api/v1/staff-questions/${qid}/messages`, { body: 'Hello' })).status, 403)
    assert.equal((await call(a1, 'POST', `/api/v1/staff-questions/${qid}/close`, {})).status, 403, 'the person asked cannot close it')
    const answer = await call(a1, 'POST', `/api/v1/staff-questions/${qid}/messages`, { body: 'The salary certificate. The client brings it tomorrow.' })
    assert.equal(answer.json.question.status, 'Answered', answer.body)
    assert.equal(alerts(hr.id, '% answered: Client BW-LATE'), 1)
    assert.equal((await call(hr, 'POST', `/api/v1/staff-questions/${qid}/messages`, { body: 'Good. Tell me when it is there.' })).json.question.status, 'Waiting')
    assert.equal((await call(hr, 'GET', `/api/v1/team/person/${a1.id}/pipeline`)).json.questions.length, 1)

    // Not answered by the day: reminded once a morning, and the one who asked is told once.
    q.run(`UPDATE staff_questions SET due_date = ? WHERE id = ?`, addDays(today, -400), qid)
    let monday = new Date(`${addDays(today, 7)}T07:00:00Z`)
    while (monday.getUTCDay() !== 1) monday = new Date(monday.getTime() + 86_400_000)
    assert.equal(remindStaffQuestions(new Date(monday.getTime() - 5 * 3_600_000)), 0, 'not before nine')
    assert.equal(remindStaffQuestions(monday), 1)
    assert.equal(remindStaffQuestions(monday), 0, 'once a day')
    assert.equal(alerts(a1.id, '%still waits for your answer'), 1)
    assert.equal(alerts(hr.id, 'No answer yet from %'), 1)
    assert.equal(remindStaffQuestions(new Date(monday.getTime() + 86_400_000)), 1)
    assert.equal(alerts(hr.id, 'No answer yet from %'), 1, 'the one who asked is told once')
    assert.equal((await call(hr, 'POST', `/api/v1/staff-questions/${qid}/close`, {})).json.question.status, 'Closed')
    assert.equal((await call(a1, 'POST', `/api/v1/staff-questions/${qid}/messages`, { body: 'Too late' })).status, 400)
    assert.equal(remindStaffQuestions(new Date(monday.getTime() + 2 * 86_400_000)), 0)

    await app.close()
  })
  console.log('PASS: HR follows up everyone except the Owners and the office admin: open cases, leads, tasks, and questions with answers.')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
