// A group for one case: who can start, see and change it, its updates and follow-ups, what the case itself writes
// into it, reminders, and what stays closed to people outside.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayGroups2026!'
process.env.BW_SESSION_SECRET = 'bw-case-groups-session-secret-2026-abc'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-case-groups-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { remindGroupFollowUps } = await import('../src/server/domain/case-groups')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { ownerUserIds } = await import('../src/server/notify')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')
const { addDays, todayStr } = await import('../src/server/util')

const testDb = isPg ? openPg(`bw_test_groups_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'g.db'))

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

    const login1 = (ref: string, by: number, name: string) =>
      Number(
        q.insert(
          `INSERT INTO case_logins(ref_id, permanent_ref, created_by_user_id, created_by_name, created_by_role, operations_manager_id, created_date_dubai, pipeline_stage, property_details_json, main_applicant_json, stage_history_json, bank_logins_json, portal_temp_password_hash, created_at, updated_at)
           VALUES (?,?,?,'Advisor','ADVISOR',?,?,'05_SUBMIT','{}',?,?,?,'x',?,?)`,
          ref, ref, by, ops.id, today, JSON.stringify({ fullName: name }), JSON.stringify([{ stage: '05_SUBMIT', updatedAt: new Date().toISOString() }]), JSON.stringify([{ bankName: 'First Bank', status: 'Underwriting' }]), new Date().toISOString(), new Date().toISOString(),
        ),
      )
    const fileId = login1('BW-REF-2026-MBD4AK', a1.id, 'Omar Hassan')
    login1('BW-REF-2026-MBD4AM', a2.id, 'Lina Noor')
    const deal = createRecord(getDef('mortgage_cases'), { client_name: 'Omar Hassan', permanent_ref: 'BW-REF-2026-MBD4AK', advisor_id: a1.id, property_value_aed: 1000000, loan_amount_aed: 700000, stage: '05_SUBMIT' }, SYSTEM_CTX)
    const cases = async (who: Who, search = '', ref = '') => (await call(who, 'GET', `/api/v1/case-groups/cases?q=${encodeURIComponent(search)}&ref=${ref}`)).json.cases as Row[]
    const open = (who: Who, id: number) => call(who, 'GET', `/api/v1/case-groups/${id}`)
    const list = async (who: Who) => (await call(who, 'GET', '/api/v1/case-groups')).json.groups as Row[]
    const lines = (g: Row) => (g.updates as Row[]).map(u => `${u.author}: ${u.body}`)

    // ---- Choosing the case: one line for a case that is in the pipeline and in the bank file ----
    const [mine] = await cases(a1, 'omar')
    assert.deepEqual([mine!.ref, mine!.client, mine!.group], ['BW-REF-2026-MBD4AK', 'Omar Hassan', null])
    assert.ok(mine!.peopleIds.includes(a1.id) && mine!.peopleIds.includes(ops.id), 'the people on the case are offered first')
    assert.deepEqual((await cases(a1)).map(c => c.ref), ['BW-REF-2026-MBD4AK'], 'an advisor starts groups for their own cases')
    assert.equal((await cases(hr)).length, 2, 'HR for every case')
    assert.equal((await cases(a1, 'fullname')).length, 0, 'the search looks at names and references, not at the saved form')

    // ---- Starting it ----
    const make = (who: Who, payload: Row) => call(who, 'POST', '/api/v1/case-groups', payload)
    const base = { title: 'Omar Hassan', ref: 'bw-ref-2026-mbd4ak', leaderId: a1.id, memberIds: [ops.id, it.id], note: 'The bank wants a new salary letter' }
    assert.equal((await make(a2, base)).status, 404, 'not for a case of somebody else')
    assert.equal((await make(a1, { ...base, ref: '' })).status, 403, 'an advisor chooses a case')
    assert.equal((await make(a1, { ...base, memberIds: [] })).status, 400, 'a group is more than one person')
    const made = await make(a1, base)
    assert.equal(made.status, 201, made.body)
    const gid = made.json.group.id as number
    assert.deepEqual([made.json.group.case.client, made.json.group.leader, made.json.group.people.length, made.json.group.canManage], ['Omar Hassan', made.json.group.people[0].name, 3, true])
    assert.equal(alerts(it.id, 'You are in the group Omar Hassan'), 1)
    assert.equal(alerts(a1.id, 'You are in the group%'), 0, 'nobody is told what they did themselves')
    const twice = await make(ops, base)
    assert.equal(twice.status, 409, 'one open group for one case')
    assert.deepEqual((await cases(ops, 'omar'))[0]!.group, { id: gid, title: 'Omar Hassan', leader: made.json.group.leader, canOpen: true })
    const topic = await make(hr, { title: 'Eid campaign', leaderId: it.id, memberIds: [a2.id] })
    assert.equal(topic.status, 201, topic.body)
    assert.equal(topic.json.group.case, null, 'HR, managers and Owners can also make a group for a topic')

    // ---- Who sees it ----
    assert.equal((await open(a2, gid)).status, 404, 'not for people outside')
    assert.equal((await list(a2)).length, 1)
    for (const who of [owner, hr, admin, ops, it]) assert.equal((await open(who, gid)).status, 200)
    assert.deepEqual([(await open(it, gid)).json.group.case.webPath, (await open(hr, gid)).json.group.case.webPath], [null, null], 'being in the group does not open the client file')
    assert.equal((await open(a1, gid)).json.group.case.webPath, `/coordinator?case=${fileId}`)

    // ---- Updates ----
    const write = (who: Who, body: string) => call(who, 'POST', `/api/v1/case-groups/${gid}/updates`, { body })
    assert.equal((await write(ops, 'Salary letter received')).status, 200)
    assert.equal((await write(a2, 'Hello')).status, 404)
    assert.equal((await write(ops, '  ')).status, 400)
    assert.equal(alerts(a1.id, '% in Omar Hassan'), 1)
    assert.equal((await list(it)).find(g => g.id === gid)!.unread, 1, 'new since this person opened the group')
    await write(ops, 'Sent it to the bank')
    assert.equal((await list(it)).find(g => g.id === gid)!.unread, 2)
    await open(it, gid)
    assert.equal((await list(it)).find(g => g.id === gid)!.unread, 0)

    // ---- Follow-ups are tasks with a person and a day ----
    const give = (who: Who, assigneeId: number, title = 'Call the bank', due = today) => call(who, 'POST', `/api/v1/case-groups/${gid}/follow-ups`, { title, assigneeId, due })
    assert.equal((await give(a1, a2.id)).status, 400, 'only to people of the group')
    assert.equal((await give(a1, ops.id, 'Call the bank', addDays(today, -1))).status, 400)
    const gave = await give(a1, ops.id)
    assert.equal(gave.status, 201, gave.body)
    assert.equal((await give(ops, a1.id, 'Ask the client for the passport', addDays(today, 2))).status, 201)
    assert.equal(alerts(ops.id, 'Task assigned by%'), 1)
    const f = gave.json.group.followUpList[0]
    assert.deepEqual([f.title, f.toId, f.done, f.late], ['Call the bank', ops.id, false, false])
    const task = async (who: Who) => ((await call(who, 'GET', '/api/v1/tasks')).json.tasks as Row[]).find(t => Number(t.id) === f.id)
    assert.deepEqual([(await task(ops))!.group_id, (await task(ops))!.group_title], [String(gid), 'Omar Hassan'], 'it is in the task list of that person too')
    assert.equal((await call(it, 'PATCH', `/api/v1/case-groups/${gid}/follow-ups/${f.id}`, { done: true })).status, 403)
    assert.equal((await call(ops, 'PATCH', `/api/v1/tasks/${f.id}`, { status: 'Done' })).status, 200)
    const after = (await open(a1, gid)).json.group
    assert.equal(after.followUpList.find((x: Row) => x.id === f.id).done, true, 'done in the task list is done in the group')
    assert.ok(lines(after)[0]!.endsWith('Finished a follow-up: Call the bank'))
    assert.equal((await call(a1, 'PATCH', `/api/v1/case-groups/${gid}/follow-ups/${f.id}`, { done: false })).json.group.followUps, 2)
    const sneak = { title: 'Sneak in', link_entity: 'case_groups', link_id: gid }
    assert.equal((await call(a2, 'POST', '/api/home/tasks', sneak)).status, 400, 'a task made elsewhere does not reach into a group')
    assert.equal((await call(owner, 'POST', '/api/e/tasks', sneak)).status, 400)
    // An Owner in the group gets no work from others.
    await call(a1, 'PATCH', `/api/v1/case-groups/${gid}`, { add: [owner.id] })
    assert.equal((await give(a1, owner.id)).status, 403)
    assert.equal((await give(it, ops.id)).status, 201)
    assert.equal((await give(owner, owner.id, 'Speak to the bank manager', today)).status, 201)

    // ---- The case writes into its group ----
    const moved = await call(ops, 'POST', `/api/v1/pipeline/cases/${deal.id}/advance`, { nextStage: '06_PRE_APPROVAL', evidenceNote: 'Pre-approval letter received from the bank, ref 8841' })
    assert.equal(moved.status, 200, moved.body)
    assert.ok(lines((await open(a1, gid)).json.group).some(l => l.includes('The case is now at:') && l.includes('8841')))
    assert.equal(alerts(it.id, 'News in Omar Hassan'), 1)
    assert.equal(alerts(ops.id, 'News in Omar Hassan'), 0)
    const before = lines((await open(a1, gid)).json.group).length
    assert.equal((await call(ops, 'PATCH', `/api/v1/case-logins/${fileId}`, { pipelineStage: '07_VALUATION', stageNote: 'Valuation booked for Sunday' })).status, 200)
    const now = lines((await open(a1, gid)).json.group)
    assert.ok(now.length > before, `the bank file writes into the group too: ${now[0]}`)

    // ---- Reminders: on the day once, then every working morning; the leader hears once ----
    q.run(`UPDATE tasks SET due_date = ? WHERE id = ?`, '2026-03-02', f.id)
    const at = (d: string, h: number) => new Date(`${d}T${String(h - 4).padStart(2, '0')}:05:00Z`)
    q.run(`UPDATE tasks SET due_date = '2027-01-01' WHERE link_entity = 'case_groups' AND id <> ?`, f.id)
    assert.equal(remindGroupFollowUps(at('2026-03-03', 8)), 0, 'not before nine')
    assert.equal(remindGroupFollowUps(at('2026-03-02', 10)), 1)
    assert.equal(alerts(ops.id, 'Today: Call the bank'), 1)
    assert.equal(remindGroupFollowUps(at('2026-03-03', 10)), 1)
    assert.equal(remindGroupFollowUps(at('2026-03-03', 11)), 0)
    assert.equal(remindGroupFollowUps(at('2026-03-04', 10)), 1)
    assert.deepEqual([alerts(ops.id, 'Late: Call the bank'), alerts(a1.id, 'Late in Omar Hassan%')], [2, 1])
    assert.equal((await list(a1)).find(g => g.id === gid)!.late, 1)

    // ---- Changing it ----
    const change = (who: Who, payload: Row) => call(who, 'PATCH', `/api/v1/case-groups/${gid}`, payload)
    assert.equal((await change(it, { title: 'Mine' })).status, 403)
    assert.equal((await change(a1, { remove: [a1.id] })).status, 400, 'another leader first')
    const swap = await change(hr, { leaderId: it.id, add: [a2.id], title: 'Omar Hassan, urgent' })
    assert.equal(swap.status, 200, swap.body)
    assert.equal(swap.json.group.people[0].id, it.id)
    assert.equal(alerts(it.id, 'You lead the group Omar Hassan, urgent'), 1)
    assert.equal((await open(a2, gid)).status, 200, 'somebody added later sees it')
    const out = await change(it, { remove: [ops.id] })
    assert.ok(lines(out.json.group)[0]!.includes('open follow-ups went to') || lines(out.json.group)[0]!.includes('open follow-up went to'), lines(out.json.group)[0])
    assert.equal(out.json.group.followUpList.find((x: Row) => x.id === f.id).toId, it.id)
    assert.equal((await open(ops, gid)).status, 404)

    // ---- Closing ----
    assert.equal((await change(it, { open: false })).json.group.open, false)
    assert.equal((await write(it, 'One more')).status, 400)
    assert.equal(remindGroupFollowUps(at('2026-03-05', 10)), 0, 'a closed group reminds nobody')
    const next = await make(a1, base)
    assert.equal(next.status, 201, 'a new group can start after the old one is closed')
    assert.equal((await change(it, { open: true })).status, 409)

    await app.close()
  })
  console.log('PASS: a group for one case: people, updates, follow-ups, news from the case, reminders, and closed to people outside.')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
