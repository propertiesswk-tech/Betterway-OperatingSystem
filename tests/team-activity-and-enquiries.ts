// The manager's view of one person's activity, reports to the Owners, teams made in one go, bulk sheets for the office
// only, the enquiry inbox (website, live chat, partners, clients) with its 1-hour reminder, expenses and the
// monthly attendance sheet.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

const SECRET = 'bw-enquiries-test-hmac-secret-2026-abcdef'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayTeamActivity2026!'
process.env.BW_SESSION_SECRET = 'bw-team-activity-session-secret-2026'
process.env.BW_INTAKE_HMAC_SECRET = SECRET

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-team-activity-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { remindUnansweredEnquiries } = await import('../src/server/domain/enquiries')
const { sendAttendanceAlerts } = await import('../src/server/domain/attendance-alerts')
const { hashPassword } = await import('../src/server/auth')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')
const { addDays, todayStr } = await import('../src/server/util')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_act_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'act.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    type Who = { id: number; headers: Record<string, string> }
    const cookieOf = (res: { headers: Record<string, unknown> }, name: string) => {
      const raw = res.headers['set-cookie']
      const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
      return list.map(l => String(l).split(';')[0] ?? '').find(c => c.startsWith(`${name}=`)) ?? ''
    }
    const login = async (email: string): Promise<Who> => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      return { id: Number(JSON.parse(res.body).user?.id), headers: { cookie: cookieOf(res, COOKIE), 'x-bw-client': 'web' } }
    }
    const call = async (who: { headers: Record<string, string> }, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      let json: any = {}
      try { json = JSON.parse(res.body) } catch { /* not json */ }
      return { status: res.statusCode, json, body: res.body }
    }
    const signed = async (url: string, payload: unknown) => {
      const raw = JSON.stringify(payload)
      const ts = String(Date.now())
      const sig = `sha256=${crypto.createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex')}`
      const res = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json', 'x-betterway-signature': sig, 'x-betterway-timestamp': ts }, payload: raw })
      return { status: res.statusCode, json: JSON.parse(res.body), body: res.body }
    }
    const alerts = (userId: number, title: string) => Number(q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND title LIKE ?`, userId, title) ?? 0)

    const owner = await login('warda@betterwaymortgages.ae')
    const admin = await login('admin@betterwaymortgages.ae')
    const manager = await login('manager@betterwaymortgages.ae')
    const hr = await login(BW_STAFF_ACCOUNTS.find(s => s.role === 'HR_MANAGER')!.email)
    const a1 = await login('advisor1@betterwaymortgages.ae')
    const a2 = await login('advisor2@betterwaymortgages.ae')
    const it = await login(BW_STAFF_ACCOUNTS.find(s => s.role === 'IT_MARKETING')!.email)
    const today = todayStr()
    for (const u of [manager.id, a1.id, a2.id]) {
      if (!q.val(`SELECT id FROM employees WHERE user_id = ?`, u)) createRecord(getDef('employees'), { name: `Staff ${u}`, user_id: u, status: 'Active', basic_salary: 6000, join_date: '2020-01-01' }, SYSTEM_CTX)
    }

    // ---- 1. A team in one go: leader and people; only the Owners, HR and the office admin ----
    assert.equal((await call(manager, 'GET', '/api/v1/teams')).status, 403)
    assert.equal((await call(a1, 'POST', '/api/v1/teams', { name: 'X team', leaderId: a1.id, memberIds: [a2.id] })).status, 403)
    const builder = await call(admin, 'GET', '/api/v1/teams')
    assert.equal(builder.status, 200, builder.body)
    assert.ok(builder.json.people.some((p: any) => p.id === a1.id))
    const made = await call(admin, 'POST', '/api/v1/teams', { name: 'Sales Team A', leaderId: manager.id, memberIds: [a1.id, a2.id] })
    assert.equal(made.status, 200, made.body)
    assert.deepEqual([...made.json.team.memberIds].sort(), [a1.id, a2.id].sort())
    assert.equal(alerts(manager.id, 'You lead Sales Team A'), 1)
    assert.equal(alerts(a1.id, 'You are now in Sales Team A'), 1)
    assert.equal(Number(q.val(`SELECT manager_id FROM employees WHERE user_id = ?`, a1.id)), Number(q.val(`SELECT id FROM employees WHERE user_id = ?`, manager.id)), 'the staff record follows the team')
    assert.equal((await call(admin, 'POST', '/api/v1/teams', { name: 'Owners', leaderId: a1.id, memberIds: [owner.id] })).status, 400, 'an Owner is never placed in a team')
    const smaller = await call(admin, 'POST', '/api/v1/teams', { id: made.json.team.id, name: 'Sales Team A', leaderId: manager.id, memberIds: [a1.id] })
    assert.deepEqual(smaller.json.team.memberIds, [a1.id], smaller.body)

    // One tap on a team: HR adds, takes out, changes the leader and the name; everything else in the team stays.
    const teamId = made.json.team.id
    const tap = (u: typeof hr, body: Row) => call(u, 'PATCH', `/api/v1/teams/${teamId}`, body)
    assert.equal((await tap(manager, { add: [a2.id] })).status, 403)
    assert.deepEqual([...(await tap(hr, { add: [a2.id] })).json.team.memberIds].sort(), [a1.id, a2.id].sort(), 'adding one person keeps the others')
    const newLeader = await tap(hr, { leaderId: a2.id })
    assert.equal(newLeader.json.team.leaderId, a2.id, newLeader.body)
    assert.deepEqual([...newLeader.json.team.memberIds].sort(), [a1.id, manager.id].sort(), 'the old leader stays in the team')
    const back = await tap(hr, { leaderId: manager.id, name: 'Sales Team One' })
    assert.equal(back.json.team.name, 'Sales Team One')
    assert.deepEqual([...back.json.team.memberIds].sort(), [a1.id, a2.id].sort())
    assert.equal((await tap(hr, { add: [owner.id] })).status, 400, 'an Owner is never placed in a team')
    const empty = await tap(hr, { remove: [a1.id, a2.id] })
    assert.deepEqual(empty.json.team.memberIds, [], empty.body)
    assert.ok((await call(hr, 'GET', '/api/v1/teams')).json.teams.some((t: Row) => t.id === teamId), 'a team stays when its last person leaves')
    const second = await call(hr, 'POST', '/api/v1/teams', { name: 'New Starters', leaderId: it.id, memberIds: [] })
    assert.equal(second.status, 200, second.body)
    assert.deepEqual((await call(hr, 'PATCH', `/api/v1/teams/${second.json.team.id}`, { add: [a1.id] })).json.team.memberIds, [a1.id])
    assert.deepEqual((await tap(hr, { add: [a1.id], from: Number(second.json.team.id) })).json.team.memberIds, [a1.id], 'moving takes them out of the other team in the same step')
    const teamsNow = async () => (await call(hr, 'GET', '/api/v1/teams')).json as { people: Row[]; teams: Row[] }
    const teamNow = async (id: string) => (await teamsNow()).teams.find(t => t.id === id)!
    const who = async (id: number) => (await teamsNow()).people.find(p => p.id === id)!
    const bossOf = (id: number) => Number(q.val(`SELECT m.user_id FROM employees e JOIN employees m ON m.id = e.manager_id WHERE e.user_id = ?`, id) ?? 0)
    const sees = async (u: typeof hr, id: number) => (await call(u, 'GET', `/api/v1/team/person/${id}`)).status === 200
    assert.deepEqual((await teamNow(second.json.team.id)).memberIds, [])
    assert.equal(bossOf(a1.id), manager.id)

    // One person in several teams, and leading one of them.
    const secondId = second.json.team.id as string
    const places = () => Number(q.val(`SELECT COUNT(*) FROM positions WHERE deleted_at IS NULL`))
    const placesBefore = places()
    assert.deepEqual((await call(hr, 'PATCH', `/api/v1/teams/${secondId}`, { add: [a1.id] })).json.team.memberIds, [a1.id])
    assert.deepEqual((await teamNow(teamId)).memberIds, [a1.id], 'joining a second team does not take them out of the first')
    assert.deepEqual([...(await who(a1.id)).inTeams].sort(), [teamId, secondId].sort())
    assert.equal(bossOf(a1.id), manager.id, 'the line manager stays the leader of the first team')
    assert.ok((await sees(it, a1.id)) && (await sees(manager, a1.id)), 'both leaders see their day')
    const third = (await call(admin, 'POST', '/api/v1/teams', { name: 'Eid Campaign', leaderId: a1.id, memberIds: [a2.id, manager.id] })).json.team
    assert.equal(third.leaderId, a1.id, 'a member of two teams leads a third one')
    assert.deepEqual([...third.memberIds].sort(), [a2.id, manager.id].sort(), 'with their own manager in it')
    assert.deepEqual([(await who(a1.id)).leadsTeams, [...(await who(a1.id)).inTeams].sort()], [[third.id], [teamId, secondId].sort()])
    assert.deepEqual((await teamNow(teamId)).members.map((m: Row) => m.id), [a1.id], 'the people of the third team do not appear in the first')
    assert.equal(alerts(a1.id, 'You lead Eid Campaign'), 1)
    assert.deepEqual([await sees(a1, a2.id), await sees(a1, manager.id), await sees(manager, a1.id)], [true, false, true], 'a member who leads a group does not see the day of their own manager')
    const task = (from: typeof hr, to: number) => call(from, 'POST', '/api/v1/tasks', { title: 'Call the client', assignedTo: to }).then(r => r.status < 300)
    assert.deepEqual([await task(a1, a2.id), await task(manager, a1.id), await task(a1, manager.id)], [true, true, false], 'tasks go to the people one leads, not to a more senior role')
    assert.equal((await call(manager, 'GET', '/api/v1/team-day')).status, 200)
    const twice = (await call(admin, 'POST', '/api/v1/teams', { name: 'Bank Desk', leaderId: manager.id, memberIds: [a1.id, a2.id] })).json.team
    assert.equal((await who(manager.id)).leadsTeams.length, 2, 'one leader, two teams')
    // Another leader who is already in the team; the old one stays in it, and nothing changes elsewhere.
    const swapped = (await call(hr, 'PATCH', `/api/v1/teams/${twice.id}`, { leaderId: a1.id })).json.team
    assert.deepEqual([swapped.leaderId, [...swapped.memberIds].sort()], [a1.id, [a2.id, manager.id].sort()])
    assert.deepEqual([(await teamNow(teamId)).leaderId, (await teamNow(teamId)).memberIds, (await teamNow(third.id)).leaderId], [manager.id, [a1.id], a1.id])
    // Out of one team only, then the teams end: the extra places are gone and the first team is as before.
    assert.deepEqual((await call(hr, 'PATCH', `/api/v1/teams/${secondId}`, { remove: [a1.id] })).json.team.memberIds, [])
    assert.deepEqual((await teamNow(teamId)).memberIds, [a1.id])
    for (const id of [twice.id, third.id]) assert.equal((await call(hr, 'DELETE', `/api/v1/teams/${id}`)).status, 200)
    assert.deepEqual([(await who(a1.id)).inTeams, (await who(a1.id)).leadsTeams, bossOf(a1.id)], [[teamId], [], manager.id])
    assert.ok(places() <= placesBefore + 1, `${places()} places, ${placesBefore} before: extra places do not stay behind`)
    assert.equal((await call(hr, 'DELETE', `/api/v1/teams/${second.json.team.id}`)).status, 200)
    assert.ok(!(await call(hr, 'GET', '/api/v1/teams')).json.teams.some((t: Row) => t.id === second.json.team.id), 'an ended team is gone')
    assert.equal((await tap(hr, { name: 'Sales Team A' })).status, 200)

    // ---- 2. One person's whole activity, for the people above them only ----
    assert.equal((await call(a1, 'POST', '/api/v1/daily-work', { kind: 'CALL', title: 'Called the developer', contactName: 'Mr Test', notes: 'asked for the price list' })).status, 201)
    const stamp = new Date().toISOString()
    q.insert(`INSERT INTO daily_plan_items(user_id, user_name, plan_date, kind, title, status, created_at, updated_at) VALUES (?, 'A1', ?, 'VISIT', 'Visit the bank', 'Planned', ?, ?)`, a1.id, today, stamp, stamp)
    const person = await call(manager, 'GET', `/api/v1/team/person/${a1.id}`)
    assert.equal(person.status, 200, person.body)
    const types = new Set(person.json.events.map((e: any) => e.type))
    assert.ok(types.has('sign_in') && types.has('work'), [...types].join())
    assert.equal(person.json.totals.workLogged, 1)
    assert.equal(person.json.totals.planned, 1)
    assert.equal(person.json.totals.signIns, 1)
    assert.ok(!JSON.stringify(person.json.events).includes('network address'), 'a manager is not shown network addresses')
    assert.equal((await call(manager, 'GET', `/api/v1/team/person/${a2.id}`)).status, 403, 'not in the team any more')
    assert.equal((await call(a2, 'GET', `/api/v1/team/person/${a1.id}`)).status, 403)
    assert.equal((await call(a1, 'GET', `/api/v1/team/person/${a1.id}`)).status, 200, 'everyone may open their own')
    assert.equal((await call(owner, 'GET', `/api/v1/team/person/${a2.id}?from=${addDays(today, -90)}&to=${today}`)).json.days.length, 31, 'never more than a month at once')

    // ---- 3. The manager reports to the Owners; the Owners decide; the person is not shown the report ----
    const bad = await call(manager, 'POST', '/api/v1/staff-reports', { userId: a2.id, from: today, to: today, concern: 'Conduct', details: 'Not my team' })
    assert.equal(bad.status, 403)
    const rep = await call(manager, 'POST', '/api/v1/staff-reports', { userId: a1.id, from: today, to: today, concern: 'Planned work not done', details: 'The bank visit was planned and not done.' })
    assert.equal(rep.status, 201, rep.body)
    assert.equal(rep.json.report.snapshot.totals.planned, 1)
    assert.equal(alerts(owner.id, '% reports on %'), 1)
    assert.equal((await call(a1, 'GET', '/api/v1/staff-reports')).json.reports.length, 0)
    assert.equal((await call(manager, 'POST', `/api/v1/staff-reports/${rep.json.report.id}/decide`, { decision: 'No action' })).status, 403)
    const asked = await call(owner, 'POST', `/api/v1/staff-reports/${rep.json.report.id}/decide`, { decision: 'Ask for more information', note: 'Was the bank open?' })
    assert.equal(asked.json.report.status, 'More information asked', asked.body)
    const more = await call(manager, 'POST', `/api/v1/staff-reports/${rep.json.report.id}/notes`, { body: 'Yes, until 3 pm.' })
    assert.equal(more.json.report.status, 'Sent to Owners', more.body)
    const warned = await call(owner, 'POST', `/api/v1/staff-reports/${rep.json.report.id}/decide`, { decision: 'Written warning', note: 'Planned visits must be done or moved.', improvement: 'Update the plan the same day.' })
    assert.equal(warned.json.report.status, 'Action taken', warned.body)
    const mine = await call(a1, 'GET', '/api/v1/office/warnings')
    assert.equal(mine.json.rows.length, 1, mine.body)
    assert.equal(mine.json.rows[0].details, 'Planned visits must be done or moved.')
    const webMine = await call(a1, 'GET', '/api/warnings')
    assert.equal(webMine.json.warnings.length, 1, webMine.body)
    assert.equal(webMine.json.manages, false)
    assert.ok(!('owner_notes' in webMine.json.warnings[0]), 'management notes never reach the employee')
    assert.equal((await call(a2, 'GET', '/api/warnings')).json.warnings.length, 0, 'colleagues never see it')
    assert.equal((await call(a1, 'POST', '/api/warnings', { employee_name: 'X', description: 'x' })).status, 403)
    assert.equal((await call(owner, 'POST', `/api/v1/staff-reports/${rep.json.report.id}/decide`, { decision: 'No action' })).status, 400, 'decided once')
    const talk = await call(owner, 'POST', '/api/v1/staff-reports', { userId: a1.id, from: today, to: today, concern: 'Conduct', details: 'Please speak to them.' })
    await call(owner, 'POST', `/api/v1/staff-reports/${talk.json.report.id}/decide`, { decision: 'Speak to the person', note: 'Speak about the dress code.' })
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM tasks WHERE assignee_id = ? AND title LIKE 'Speak to %'`, manager.id)), 1, 'the leader gets the task')

    // ---- 4. Bulk sheets are for the office; a manager sees the leads and numbers of their own people ----
    assert.equal((await call(manager, 'GET', '/api/v1/calling-lists')).status, 403)
    assert.equal((await call(admin, 'GET', '/api/v1/calling-lists')).status, 200)
    assert.equal((await call(hr, 'GET', '/api/v1/calling-lists')).status, 200)
    createRecord(getDef('leads'), { company: 'Lead Of A1', phone: '+971501112233', owner_id: a1.id, status: 'New', source: 'Walk-in' }, SYSTEM_CTX)
    createRecord(getDef('leads'), { company: 'Lead Of A2', phone: '+971501112244', owner_id: a2.id, status: 'New', source: 'Walk-in' }, SYSTEM_CTX)
    const tl = await call(manager, 'GET', '/api/v1/team-leads')
    assert.equal(tl.status, 200, tl.body)
    assert.deepEqual(tl.json.rows.map((r: any) => r.name), ['Lead Of A1'])
    assert.equal((await call(manager, 'GET', `/api/v1/team-leads?person=${a2.id}`)).status, 403)
    assert.equal((await call(manager, 'GET', '/api/v1/team-leads?kind=numbers&state=overdue&q=0501')).status, 200)
    assert.equal((await call(a1, 'GET', '/api/v1/team-leads')).status, 403)

    // A manager chooses only their own leads, only their team's, or all; the choice never shows more than they may see.
    const managersLead = createRecord(getDef('leads'), { company: 'Lead Of Manager', phone: '+971501112255', owner_id: manager.id, status: 'New', source: 'Walk-in' }, SYSTEM_CTX)
    const teamLeads = async (person: string | number, kind = 'leads') => {
      const r = await call(manager, 'GET', `/api/v1/team-leads?kind=${kind}&person=${person}`)
      assert.equal(r.status, 200, r.body)
      return { names: r.json.rows.map((x: any) => x.name).sort(), people: r.json.summary.map((x: any) => x.id) }
    }
    assert.deepEqual((await teamLeads('')).names, ['Lead Of A1', 'Lead Of Manager'])
    assert.deepEqual(await teamLeads(manager.id), { names: ['Lead Of Manager'], people: [manager.id] })
    assert.deepEqual(await teamLeads('others'), { names: ['Lead Of A1'], people: [a1.id] })
    assert.equal((await teamLeads('others', 'numbers')).names.length, 0)
    // The Leads page asks the record list for the leads of these people.
    const listed = async (who: typeof manager, ids: number[]) => {
      const filters = encodeURIComponent(JSON.stringify([{ field: 'owner_id', op: 'in', value: ids.join(',') }]))
      return (await call(who, 'GET', `/api/e/leads?pageSize=120&filters=${filters}`)).json.rows.map((x: any) => x.company).sort()
    }
    assert.deepEqual(await listed(manager, [manager.id]), ['Lead Of Manager'])
    assert.deepEqual(await listed(manager, [a1.id]), ['Lead Of A1'])
    assert.deepEqual(await listed(a1, [a1.id, a2.id, manager.id]), ['Lead Of A1'], 'an advisor sees only their own, whoever they ask for')
    q.run(`UPDATE leads SET deleted_at = ? WHERE id = ?`, new Date().toISOString(), managersLead.id)

    // ---- 5. Website enquiry: kept, alerted at once, alerted again after an hour, answered ----
    const form = { contactName: 'Sara Client', contactPhone: '+971551234567', contactEmail: 'sara@example.com', topic: 'Buy a home', message: 'I want to buy in Dubai Hills', eventId: 'evt-1' }
    assert.equal((await signed('/api/v1/intake/leads', form)).status, 201)
    assert.equal((await signed('/api/v1/intake/leads', form)).status, 200)
    assert.equal(alerts(manager.id, 'New website enquiry'), 1, 'the same form sent twice is one enquiry')
    assert.equal(alerts(owner.id, 'New website enquiry'), 1)
    assert.equal(alerts(a1.id, 'New website enquiry'), 0)
    assert.equal(alerts(it.id, 'New website enquiry'), 1, 'the IT and marketing team is told too')
    assert.equal((await call(a1, 'GET', '/api/v1/enquiry-desk')).json.threads.length, 0, 'an advisor sees only the enquiries given to them')
    const inbox = await call(manager, 'GET', '/api/v1/enquiry-desk?show=waiting')
    assert.equal(inbox.status, 200, inbox.body)
    assert.equal(inbox.json.threads.length, 1)
    const t1 = inbox.json.threads[0]
    assert.ok(t1.lastMessage.includes('Dubai Hills'), 'the message itself is kept')
    assert.equal(remindUnansweredEnquiries(Date.now() + 50 * 60_000), 0, 'not before the hour')
    assert.equal(remindUnansweredEnquiries(Date.now() + 61 * 60_000), 1)
    assert.equal(remindUnansweredEnquiries(Date.now() + 62 * 60_000), 0, 'once for each hour')
    assert.equal(alerts(manager.id, 'Not answered for 1 hour%'), 1)
    assert.equal(remindUnansweredEnquiries(Date.now() + 121 * 60_000), 1)
    // The same person writes again: a new message in the same conversation, not silence.
    assert.equal((await signed('/api/v1/intake/leads', { ...form, eventId: 'evt-2', message: 'Any news?' })).status, 200)
    const again = await call(manager, 'GET', `/api/v1/enquiry-desk/${t1.id}`)
    assert.equal(again.json.messages.length, 2, again.body)
    assert.equal((await call(manager, 'POST', `/api/v1/enquiry-desk/${t1.id}/reply`, { message: 'Hello' })).status, 400, 'a form has no inbox: say how you answered')
    const answered = await call(manager, 'POST', `/api/v1/enquiry-desk/${t1.id}/reply`, { way: 'Phone call', message: 'Explained the 80% loan' })
    assert.equal(answered.json.thread.waitingSince, null, answered.body)
    assert.equal(answered.json.thread.assignedTo, manager.id, 'whoever answers first takes it')
    assert.equal(remindUnansweredEnquiries(Date.now() + 500 * 60_000), 0)
    assert.equal(q.val(`SELECT status FROM leads WHERE id = ?`, t1.leadId), 'Contacted')

    // A follow-up recorded on the lead also answers the enquiry.
    await signed('/api/v1/intake/leads', { ...form, eventId: 'evt-3', message: 'One more question' })
    assert.equal((await call(manager, 'POST', `/api/v1/follow-ups/${t1.leadId}`, { type: 'Call', outcome: 'Connected' })).status, 201)
    assert.equal((await call(manager, 'GET', `/api/v1/enquiry-desk/${t1.id}`)).json.thread.waitingSince, null)

    // ---- 6. Live chat: reaches the OS, the answer reaches the visitor, and the chat can become a lead ----
    const sessionId = crypto.randomUUID()
    const unsigned = await app.inject({ method: 'POST', url: '/api/v1/live-chat/messages', payload: { sessionId, message: 'hi' } })
    assert.equal(unsigned.statusCode, 401)
    const chat = await signed('/api/v1/live-chat/messages', { sessionId, message: 'What is the rate today?', page: '/rates', locale: 'en' })
    assert.equal(chat.status, 201, chat.body)
    const ct = (await call(manager, 'GET', '/api/v1/enquiry-desk?source=website_chat')).json.threads[0]
    assert.equal(ct.replyOnline, true)
    await call(manager, 'POST', `/api/v1/enquiry-desk/${ct.id}/note`, { message: 'internal only' })
    await call(manager, 'POST', `/api/v1/enquiry-desk/${ct.id}/reply`, { message: 'From 3.99% today.' })
    const poll = await signed('/api/v1/live-chat/poll', { sessionId, after: chat.json.messageId })
    assert.deepEqual(poll.json.messages.map((m: any) => [m.from, m.body]), [['team', 'From 3.99% today.']], poll.body)
    const lead = await call(manager, 'POST', `/api/v1/enquiry-desk/${ct.id}/lead`, { name: 'Chat Visitor', phone: '+971509998877' })
    assert.equal(lead.status, 200, lead.body)
    assert.ok(lead.json.leadId > 0)

    // ---- 7. A partner writes from the Hub and reads the answer there ----
    const partner = createRecord(getDef('partner_agencies'), { company_name: 'Test Realty', contact_name: 'Omar Agent', email: 'omar@example.com', phone: '+971501230000', partner_type: 'RERA Agent', status: 'Approved', portal_enabled: true, trade_license: 'T-1' }, SYSTEM_CTX)
    q.run(`UPDATE partner_agencies SET portal_password_hash = ?, status = 'Approved', portal_enabled = 1 WHERE id = ?`, hashPassword('PartnerPass2026!'), partner.id)
    const pAuth = await app.inject({ method: 'POST', url: '/api/v1/partner-portal/auth', payload: { email: 'omar@example.com', password: 'PartnerPass2026!' } })
    assert.equal(pAuth.statusCode, 200, pAuth.body)
    const pc = (Array.isArray(pAuth.headers['set-cookie']) ? pAuth.headers['set-cookie'] : [String(pAuth.headers['set-cookie'])]).map(c => String(c).split(';')[0]).join('; ')
    const partnerWho = { headers: { cookie: pc } }
    assert.equal((await call(partnerWho, 'POST', '/api/v1/partner-portal/messages', { message: 'When is my payout?' })).status, 201)
    const pt = (await call(manager, 'GET', '/api/v1/enquiry-desk?source=partner_message')).json.threads[0]
    assert.equal(pt.name, 'Omar Agent')
    await call(manager, 'POST', `/api/v1/enquiry-desk/${pt.id}/reply`, { message: 'On Sunday.' })
    const pm = await call(partnerWho, 'GET', '/api/v1/partner-portal/messages')
    assert.deepEqual(pm.json.messages.map((m: any) => m.from), ['partner', 'team'], pm.body)
    assert.equal((await call({ headers: {} }, 'GET', '/api/v1/partner-portal/messages')).status, 401)
    const ref = await call(partnerWho, 'POST', '/api/v1/partner-portal/referrals', { clientName: 'Referred Buyer', clientPhone: '+971507770001', clientConsent: true, note: 'Ready to buy' })
    assert.equal(ref.status, 201, ref.body)
    assert.equal(alerts(manager.id, 'New client from a partner'), 1)

    // ---- 8. Expenses: spent for the company, and owed by a colleague ----
    const exp = await call(a1, 'POST', '/api/v1/expenses', { date: today, category: 'Travel', description: 'Taxi to the bank', amount: 45.5 })
    assert.equal(exp.status, 201, exp.body)
    assert.equal(alerts(owner.id, 'Expense to approve: AED 45.5'), 1)
    const own = (await call(a1, 'GET', '/api/v1/expenses')).json.company[0]
    assert.deepEqual([own.status, own.amount, own.actions], ['Waiting', 45.5, ['cancel']])
    assert.equal((await call(a2, 'GET', '/api/v1/expenses')).json.company.length, 0)
    assert.equal((await call(a1, 'POST', `/api/v1/expenses/company/${exp.json.id}/approve`, {})).status, 400, 'nobody approves their own')
    assert.equal((await call(admin, 'POST', `/api/v1/expenses/company/${exp.json.id}/approve`, {})).status, 200)
    assert.equal((await call(a1, 'POST', `/api/v1/expenses/company/${exp.json.id}/claim`, {})).status, 200)
    assert.equal((await call(owner, 'POST', `/api/v1/expenses/company/${exp.json.id}/pay`, {})).status, 200)
    assert.equal((await call(a1, 'GET', '/api/v1/expenses')).json.company[0].status, 'Paid')
    const claim = await call(a1, 'POST', '/api/v1/expenses', { date: today, category: 'Meals', description: 'Lunch', amount: 30, claimFrom: a2.id })
    assert.equal((await call(manager, 'GET', '/api/v1/expenses')).json.staff.length, 0, 'a claim between two colleagues is theirs')
    assert.equal((await call(a2, 'POST', `/api/v1/expenses/staff/${claim.json.id}/decline`, {})).status, 400, 'a refusal needs a reason')
    assert.equal((await call(a2, 'POST', `/api/v1/expenses/staff/${claim.json.id}/accept`, {})).status, 200)
    assert.equal((await call(a1, 'POST', `/api/v1/expenses/staff/${claim.json.id}/received`, {})).status, 200)

    // ---- 9. The monthly attendance sheet: pay is for HR; a person sees their own; corrections and the deduction ----
    const emp1 = Number(q.val(`SELECT id FROM employees WHERE user_id = ?`, a1.id))
    q.run(`UPDATE employees SET basic_salary = 600000, housing_allowance = 0, transport_allowance = 0, other_allowance = 0, status = 'Active', join_date = '2020-01-01' WHERE id = ?`, emp1)
    const month = '2026-03'
    for (const d of ['2026-03-02', '2026-03-03', '2026-03-04']) createRecord(getDef('attendance'), { employee_id: emp1, att_date: d, check_in: `${d}T09:25`, check_out: `${d}T18:30`, status: 'Present' }, SYSTEM_CTX)
    const mark = (status: string, date: string, who = admin) => call(who, 'POST', '/api/v1/attendance/month/mark', { date, status, employeeId: emp1, reason: 'test' })
    assert.equal((await mark('Absent', '2026-03-05', manager)).status, 403)
    assert.equal((await mark('Absent', '2026-03-05')).status, 200)
    assert.equal((await mark('Half day', '2026-03-06')).status, 200)
    assert.equal((await call(admin, 'POST', '/api/v1/attendance/month/mark', { date: '2026-03-20', status: 'Public holiday' })).status, 200)
    const sheet = await call(admin, 'GET', `/api/v1/attendance/month?month=${month}`)
    assert.equal(sheet.status, 200, sheet.body)
    const row = sheet.json.rows.find((r: any) => r.employeeId === emp1)
    const code = (d: string) => row.days.find((x: any) => x.date === d).code
    assert.deepEqual([code('2026-03-02'), code('2026-03-05'), code('2026-03-06'), code('2026-03-20'), code('2026-03-01')], ['P', 'A', 'H', 'PH', 'O'])
    assert.equal(row.gross, 6000)
    assert.ok(row.deduction > 0 && row.net === Math.round((6000 - row.deduction) * 100) / 100)
    const team = await call(manager, 'GET', `/api/v1/attendance/month?month=${month}`)
    assert.ok(team.json.rows.some((r: any) => r.employeeId === emp1 && r.gross === 0), 'a manager sees the days, not the salary')
    const self = await call(a2, 'GET', `/api/v1/attendance/month?month=${month}`)
    assert.ok(self.json.rows.every((r: any) => r.userId === a2.id))
    // The staff report and the person's record give the same days as the sheet: holidays, leave and days before joining are never "missed".
    const march = (await call(admin, 'GET', '/api/v1/staff-report?from=2026-03-01&to=2026-03-31')).json.rows.find((r: any) => r.userId === a1.id)
    assert.deepEqual([march.daysIn, march.daysLate, march.daysMissing], [row.present, row.late, row.absent])
    const record = await call(manager, 'GET', `/api/v1/team/person/${a1.id}?from=2026-03-01&to=2026-03-31`)
    assert.ok(record.json.points.includes(`No check-in on ${row.absent} working days`), JSON.stringify(record.json.points))
    q.run(`UPDATE employees SET join_date = ? WHERE id = ?`, today, emp1)
    const joined = await call(manager, 'GET', `/api/v1/team/person/${a1.id}?from=2026-03-01&to=2026-03-31`)
    assert.ok(joined.json.points.includes('No check-in on 1 working day'), `only the day marked by hand: ${JSON.stringify(joined.json.points)}`)
    q.run(`UPDATE employees SET join_date = '2020-01-01' WHERE id = ?`, emp1)
    const csv = await call(admin, 'GET', `/api/v1/attendance/month?month=${month}&format=csv`)
    assert.ok(csv.body.includes('Taken off for days (AED)') && csv.body.includes('To pay (AED)'))
    assert.equal((await call(admin, 'PUT', '/api/v1/attendance/policy', { latesPerDay: 3 })).json.policy.latesPerDay, 3)

    // ---- 10. Many lines at once, counters, the plan filled in one tap, the staff report, attendance alerts ----
    const lines = await call(a1, 'POST', '/api/v1/daily-work/lines', { target: 'work', kind: 'CALL', text: 'Ahmed 050 123 4567 interested, 2 bed in JVC\nMariam 0559876543 no answer' })
    assert.equal(lines.json.added, 2, lines.body)
    const first = q.get<any>(`SELECT * FROM daily_work_entries WHERE user_id = ? AND contact_name = 'Ahmed'`, a1.id)
    assert.deepEqual([first.contact_phone, first.outcome], ['050 123 4567', 'Interested'])
    await call(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'CALL', delta: 10 })
    assert.equal((await call(a1, 'POST', '/api/v1/daily-work/quick', { kind: 'CALL', delta: 5 })).json.qty, 15)
    assert.equal((await call(a1, 'GET', '/api/v1/daily-work')).json.counts.byKind.CALL, 18, 'one logged, two lines, fifteen counted')
    q.run(`UPDATE leads SET next_follow_up = ? WHERE company = 'Lead Of A1'`, today)
    const fill = await call(a1, 'POST', '/api/v1/day-plan/fill', {})
    assert.equal(fill.json.added, 3, `the open visit, the follow-up due and the open task: ${fill.body}`)
    assert.equal((await call(a1, 'POST', '/api/v1/day-plan/fill', {})).json.added, 0, 'nothing twice')
    const report = await call(manager, 'GET', `/api/v1/staff-report?from=${addDays(today, -6)}&to=${today}`)
    const line = report.json.rows.find((r: any) => r.userId === a1.id)
    assert.deepEqual([line.work, line.planned, line.nextPlan], [18, 1, 3], report.body)
    assert.ok(!report.json.rows.some((r: any) => r.userId === a2.id), 'only their own team')
    assert.equal((await call(a2, 'GET', '/api/v1/staff-report')).json.rows.length, 1, 'everyone else sees their own line')
    const day = '2026-03-09'
    createRecord(getDef('attendance'), { employee_id: emp1, att_date: '2026-03-06', check_in: '2026-03-06T09:20' }, { ...SYSTEM_CTX })
    assert.equal(sendAttendanceAlerts(new Date(`${day}T10:00:00+04:00`)), 0, 'not before an hour has passed')
    assert.ok(sendAttendanceAlerts(new Date(`${day}T10:35:00+04:00`)) >= 1)
    assert.equal(alerts(manager.id, 'Attendance today: 1 not in, 0 late'), 1)
    assert.equal(sendAttendanceAlerts(new Date(`${day}T10:36:00+04:00`)), 0, 'once a day')

    {
      // ---- 11. The Hub: a client applies and signs in, a visitor asks, and both portals see what changed in the OS ----
      const hub = { origin: 'https://hub.betterwaymortgages.ae', 'content-type': 'application/json' }
      const application = {
        applicant: { fullName: 'Hana Client', email: 'hana@example.com', phone: '+971501239876', monthlyIncomeAed: 30000 },
        property: { propertyValueAed: 2000000, requestedLoanAed: 1500000 },
        consent: { creditCheck: true, shareWithBanks: true, privacyNotice: true },
        password: 'HanaPortal2026!',
      }
      assert.equal((await app.inject({ method: 'POST', url: '/api/v1/portal/apply', headers: { ...hub, origin: 'https://elsewhere.example' }, payload: application })).statusCode, 403, 'only from the Hub itself')
      const robot = await app.inject({ method: 'POST', url: '/api/v1/portal/apply', headers: hub, payload: { ...application, website: 'http://spam.example' } })
      assert.deepEqual([robot.statusCode, robot.json().application], [201, undefined], 'a robot gets a polite answer and no case')
      const applied = await app.inject({ method: 'POST', url: '/api/v1/portal/apply', headers: hub, payload: application })
      assert.equal(applied.statusCode, 201, applied.body)
      const caseRef = applied.json().application.permanentRef
      assert.ok(!applied.body.includes('HanaPortal2026!'))
      assert.ok(!q.get(`SELECT 1 FROM lead_source_events WHERE payload_json LIKE '%HanaPortal2026!%'`), 'the password the client chose is never stored in readable form')
      const threadOf = async (name: string) => (await call(admin, 'GET', '/api/v1/enquiry-desk')).json.threads.find((x: any) => x.name === name)
      const hanaThread = await threadOf('Hana Client')
      assert.equal(hanaThread.source, 'application')
      const client = { headers: { cookie: String(applied.headers['set-cookie']).split(';')[0] } }
      assert.equal((await call(admin, 'POST', `/api/v1/enquiry-desk/${hanaThread.id}/reply`, { message: 'Welcome Hana, please send your passport.' })).status, 200)
      const portal = await call(client, 'GET', '/api/v1/portal/me')
      assert.equal(portal.json.application.permanentRef, caseRef)
      assert.ok(portal.json.application.notes.some((n: any) => n.authorType === 'staff' && n.message.startsWith('Welcome Hana')))
      assert.equal((await app.inject({ method: 'POST', url: '/api/v1/portal/auth', payload: { refId: caseRef, password: 'HanaPortal2026!' } })).statusCode, 200)

      const question = await app.inject({ method: 'POST', url: '/api/v1/portal/ask', headers: hub, payload: { name: 'Sami Visitor', phone: '+971507771234', message: 'How much can I borrow?' } })
      assert.equal(question.statusCode, 201, question.body)
      assert.deepEqual([(await threadOf('Sami Visitor')).source, (await threadOf('Sami Visitor')).lastMessage], ['hub_form', 'How much can I borrow?'])

      const before = (await call(partnerWho, 'GET', '/api/v1/partner-portal/pulse')).json
      const partnerThread = q.get<any>(`SELECT id FROM enquiry_threads WHERE thread_key LIKE 'partner:%'`)
      await call(admin, 'POST', `/api/v1/enquiry-desk/${partnerThread.id}/reply`, { message: 'Your payout leaves tomorrow.' })
      const after = (await call(partnerWho, 'GET', '/api/v1/partner-portal/pulse')).json
      assert.ok(after.message.id > (before.message?.id ?? 0) && after.message.body === 'Your payout leaves tomorrow.')
      assert.equal((await call({ headers: {} }, 'GET', '/api/v1/partner-portal/pulse')).status, 401)
    }

    await app.close()
  })
  console.log('team-activity-and-enquiries: all checks passed')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
