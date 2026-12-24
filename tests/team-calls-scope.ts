// Whose calls a manager or team leader sees: their own and those of the teams they lead, never the uploaded sheet, in
// lists, counts, search, downloads and actions. Being a member of a team is not leading it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type Row = Record<string, any>

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayScope2026!'
process.env.BW_SESSION_SECRET = 'bw-team-calls-session-secret-2026-abc'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-team-calls-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { todayStr } = await import('../src/server/util')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')

const testDb = isPg ? openPg(`bw_test_scope_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'a.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    type Who = { id: number; headers: Record<string, string> }
    const login = async (email: string): Promise<Who> => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] as any).map(l => l.split(';')[0]!).find(c => c.startsWith(`${COOKIE}=`))!
      return { id: Number(JSON.parse(res.body).user.id), headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      let json: Row = {}
      try { json = JSON.parse(res.body) } catch { /* a CSV file */ }
      return { status: res.statusCode, json, body: res.body }
    }
    const byRole = (role: string) => login(BW_STAFF_ACCOUNTS.find(s => s.role === role)!.email)
    const [owner, admin, hr, ops, manager, it, a1, a2] = [
      await byRole('OWNER'), await byRole('OFFICE_ADMIN'), await byRole('HR_MANAGER'), await byRole('OPERATIONS_MANAGER'), await byRole('TEAM_MANAGER'), await byRole('IT_MARKETING'),
      await login('advisor1@betterwaymortgages.ae'), await login('advisor2@betterwaymortgages.ae'),
    ]
    const team = async (name: string, leader: Who, members: Who[]) => {
      const r = await call(admin, 'POST', '/api/v1/teams', { name, leaderId: leader.id, memberIds: members.map(m => m.id) })
      assert.equal(r.status, 200, r.body)
      return String(r.json.team.id)
    }

    // One uploaded sheet: a number for each person, and two nobody has yet. Every name holds "Sheetrow".
    const now = new Date().toISOString()
    const listId = Number(q.insert(`INSERT INTO calling_lists(name, file_name, stored_name, status, imported, dncr_checked_at, created_by, created_at, updated_at) VALUES ('Creek owners', 'c.xlsx', 'x', 'ready', 8, ?, ?, ?, ?)`, now, hr.id, now, now))
    let seq = 0
    const number = (name: string, to: Who | null, extra: Row = {}) => {
      const phone = `+97155222${String(++seq).padStart(4, '0')}`
      const r: Row = { list_name: 'Creek owners', full_name: `${name} Sheetrow`, contact_name: `${name} Sheetrow`, phone, phone_key: phone.slice(-9), list_id: listId, status: 'new', attempt_count: 0, attempts: 0, version: 1, assigned_to: to?.id ?? null, owner_id: to?.id ?? null, created_by: hr.id, created_at: now, updated_at: now, ...extra }
      return Number(q.insert(`INSERT INTO cold_calls(${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r)))
    }
    const free = [number('Free One', null), number('Free Two', null)]
    const of = { manager: number('Mia', manager), ops: number('Ola', ops), a1: number('Ann', a1), a2: number('Bob', a2), it: number('Ivy', it), hr: number('Hal', hr) }
    const people = { manager, ops, a1, a2, it, hr }
    const everything = [...free, ...Object.values(of)].sort((x, y) => x - y)

    /** Every screen and download that shows numbers must agree on the same rows, totals and search results. */
    const check = async (who: Who, want: number[], label: string) => {
      const ids = (rows: Row[]) => rows.map(r => Number(r.id)).sort((x, y) => x - y)
      const expected = [...want].sort((x, y) => x - y)
      for (const query of ['', '?q=sheetrow', `?listId=${listId}`]) {
        const r = (await call(who, 'GET', `/api/v1/cold-calling${query}`)).json
        assert.deepEqual([ids(r.rows), r.total, r.summary.total, r.summary.newCount], [expected, want.length, want.length, want.length], `${label}: call sheet ${query}`)
      }
      for (const query of ['?pageSize=100', '?limit=100', '?pageSize=100&q=sheetrow']) {
        const r = (await call(who, 'GET', `/api/e/cold_calls${query}`)).json
        assert.deepEqual([ids(r.rows), r.total], [expected, want.length], `${label}: records ${query}`)
      }
      // "My numbers" and "My team's numbers" split the same rows, on every page of the list, and never show another one.
      const own = expected.filter(id => id === Object.entries(of).find(([k]) => people[k as keyof typeof of].id === who.id)?.[1])
      const given = expected.filter(id => !own.includes(id) && !free.includes(id))
      for (const [whose, rows] of [['mine', own], ['team', given]] as const) {
        const seen: Row[] = []
        for (let page = 1; page <= Math.max(1, rows.length); page++) {
          const r = (await call(who, 'GET', `/api/v1/cold-calling?whose=${whose}&size=1&page=${page}`)).json
          assert.deepEqual([r.total, r.summary.total, r.pages, r.size, r.seesOthers], [rows.length, rows.length, Math.max(1, rows.length), 1, want.length > 1], `${label}: ${whose}, page ${page}`)
          seen.push(...r.rows)
        }
        assert.deepEqual(ids(seen), rows, `${label}: ${whose}`)
      }
      const looked = await call(who, 'GET', '/api/e/cold_calls/lookup?limit=100&q=sheetrow')
      assert.deepEqual(ids(looked.json.items), expected, `${label}: lookup`)
      const csv = await call(who, 'GET', '/api/e/cold_calls/export.csv')
      if (csv.status === 200) assert.equal((csv.body.match(/Sheetrow/g) ?? []).length, want.length, `${label}: download`)
      else assert.equal(csv.status, 403)
      for (const id of everything) {
        const seen = want.includes(id)
        assert.equal((await call(who, 'GET', `/api/v1/cold-calling/${id}/reports`)).status, seen ? 200 : 404, `${label}: number ${id}`)
        assert.equal((await call(who, 'GET', `/api/e/cold_calls/${id}`)).status, seen ? 200 : 404, `${label}: record ${id}`)
        assert.equal((await call(who, 'GET', `/api/panel/cold_calls/${id}`)).status, seen ? 200 : 404, `${label}: side panel ${id}`)
      }
    }
    const board = async (who: Who, query: string) => (await call(who, 'GET', `/api/v1/assign-work?kind=numbers&${query}`)).json
    const boardIds = async (who: Who, query: string) => (await board(who, query)).rows.map((r: Row) => Number(r.id)).sort((x: number, y: number) => x - y)

    // ---- The office sees the whole sheet; a manager without a team sees only their own ----
    for (const who of [owner, admin, hr]) await check(who, everything, 'office')
    assert.deepEqual([(await board(hr, 'show=none')).nobody.numbers, (await boardIds(hr, 'show=all')).length], [2, everything.length])
    await check(manager, [of.manager], 'manager without a team')
    await check(ops, [of.ops], 'operations without a team')
    await check(a1, [of.a1], 'advisor')
    for (const who of [manager, ops]) {
      const none = await board(who, 'show=none')
      assert.deepEqual([none.total, none.nobody.numbers, none.rows], [0, 0, []], 'numbers nobody has are not shown, nor how many')
      const other = none.people.find((p: Row) => p.id === a1.id)
      if (other) assert.equal(other.numbers, null, 'nor how many somebody outside their teams has')
    }

    // ---- The Bulk Sheets themselves stay closed ----
    await team('Creek Team', manager, [a1])
    for (const url of ['', '/people', `/${listId}`, `/${listId}/rows`, `/${listId}/rows?q=sheetrow`, `/${listId}/rows/${of.a1}`, `/${listId}/export.csv`, `/${listId}/rejects.csv`])
      assert.equal((await call(manager, 'GET', `/api/v1/calling-lists${url}`)).status, 403, `Bulk Sheets ${url}`)

    // ---- Leading: own numbers and the team's ----
    await check(manager, [of.manager, of.a1], 'leader')
    assert.deepEqual(await boardIds(manager, 'show=all'), [of.manager, of.a1].sort((x, y) => x - y))
    assert.deepEqual(await boardIds(manager, `show=all&person=${a2.id}`), [])
    assert.equal((await board(manager, 'show=all&q=sheetrow')).total, 2)
    assert.equal((await board(manager, 'show=none')).nobody.numbers, 0)

    // ---- In several teams, leading only one: the team led counts, the one they are only a member of does not ----
    const second = await team('Harbour Team', it, [a1, a2])
    const third = await team('Marina Team', a1, [ops])
    await check(it, [of.it, of.a1, of.a2], 'leader of the second team')
    assert.equal((await call(hr, 'GET', '/api/v1/teams')).json.people.find((p: Row) => p.id === a1.id).inTeams.length, 2)
    await check(a2, [of.a2], 'member only')
    await check(manager, [of.manager, of.a1], 'a team that one of their people leads elsewhere is not theirs')
    await check(a1, [of.a1, of.ops], 'an advisor who leads a team')
    assert.equal((await call(hr, 'DELETE', `/api/v1/teams/${third}`)).status, 200)
    await team('Palm Team', a1, [a2, manager])
    await check(a1, [of.a1, of.a2], 'member of two teams who leads a third')
    assert.ok(!(await call(a1, 'GET', '/api/v1/cold-calling')).json.rows.some((r: Row) => r.id === of.it || r.id === of.manager), 'their own leaders’ numbers stay hidden, also of the one who is a member of the team they lead')

    // ---- Actions follow the same rule ----
    for (const id of [free[0]!, of.ops]) {
      assert.equal((await call(manager, 'POST', `/api/v1/cold-calling/${id}/log-call`, { status: 'dnc' })).status, 403)
      assert.equal((await call(manager, 'POST', `/api/v1/cold-calling/${id}/start`, {})).status, 403)
      assert.equal((await call(manager, 'PATCH', `/api/v1/cold-calling/${id}`, { assigned_to: manager.id })).status, 403)
      assert.equal((await call(manager, 'POST', `/api/v1/cold-calling/${id}/convert`, {})).status, 403)
      assert.equal((await call(manager, 'DELETE', `/api/v1/cold-calling/${id}`)).status, 403)
      assert.equal((await call(manager, 'PUT', `/api/e/cold_calls/${id}`, { assigned_to: manager.id })).status, 404)
      assert.equal((await call(manager, 'POST', '/api/v1/assign-work', { kind: 'numbers', ids: [id], userIds: [manager.id] })).json.changed, 0, 'a guessed id gives nothing')
    }
    assert.equal((await call(manager, 'POST', '/api/v1/assign-work', { kind: 'numbers', ids: [of.a1], userIds: [manager.id] })).json.changed, 1, 'within the team a leader still moves numbers')
    assert.equal((await call(manager, 'POST', '/api/v1/assign-work', { kind: 'numbers', ids: [of.a1], userIds: [a1.id] })).json.changed, 1)
    // Adding a number that is already on the sheet says so, without saying whose it is.
    const phoneOf = (id: number) => String(q.val(`SELECT phone FROM cold_calls WHERE id = ?`, id))
    const dup = await call(manager, 'POST', '/api/v1/cold-calling', { phone: phoneOf(free[0]!), full_name: 'Guess' })
    assert.ok(dup.status === 409 && !dup.body.includes('Sheetrow') && !dup.body.includes('existingId'), dup.body)

    // ---- The pages about staff: counts, and whom somebody called ----
    const today = todayStr()
    for (const [who, id] of [[a2, of.a2], [a1, of.a1]] as const) assert.equal((await call(who, 'POST', `/api/v1/cold-calling/${id}/log-call`, { status: 'no_answer', particular_remarks: 'Secret remark' })).status, 200)
    q.run(`UPDATE cold_calls SET status = 'new' WHERE id IN (?, ?)`, of.a1, of.a2)
    const lead = (await call(manager, 'GET', '/api/v1/team-leads?kind=numbers')).json
    assert.deepEqual(lead.rows.map((r: Row) => r.personId).sort(), [manager.id, a1.id].sort(), 'Team Leads: the teams they lead')
    // Operations looks after staff by role, but leads nobody: the leads and the days stay, the numbers do not.
    const byRoleOnly = (await call(ops, 'GET', '/api/v1/team-leads?kind=numbers')).json
    assert.deepEqual([byRoleOnly.rows.map((r: Row) => r.id), byRoleOnly.total, byRoleOnly.summary.filter((p: Row) => p.id !== ops.id && (p.numbers || p.callsShown))], [[of.ops], 1, []])
    assert.equal((await call(ops, 'GET', `/api/v1/team-leads?kind=numbers&person=${a1.id}&q=sheetrow`)).json.total, 0)
    const activity = async (who: Who, of: Who) => (await call(who, 'GET', `/api/v1/team/person/${of.id}?from=${today}&to=${today}`))
    const hidden = await activity(ops, a2)
    assert.equal(hidden.status, 200, hidden.body)
    assert.ok(!hidden.body.includes('Sheetrow') && !hidden.body.includes('Secret remark') && !hidden.body.includes(phoneOf(of.a2)), 'whom they called is hidden')
    assert.ok(hidden.body.includes('Called a number'), 'that they called is not')
    assert.equal(hidden.json.open.numbersToCall, null)
    const shown = await activity(it, a2)
    assert.ok(shown.body.includes('Bob Sheetrow') && shown.json.open.numbersToCall === 1, 'their leader sees it')
    const reportOf = async (who: Who, person: Who) => (await call(who, 'GET', `/api/v1/staff-report?from=${today}&to=${today}`)).json.rows.find((r: Row) => r.userId === person.id)?.numbersToCall
    assert.deepEqual([await reportOf(ops, a1), await reportOf(manager, a1), await reportOf(hr, a1)], [null, 1, 1])
    const follow = (await call(ops, 'GET', '/api/v1/team/follow-up')).json.people.find((p: Row) => p.id === a1.id)
    assert.equal(follow.numbersToCall, null)

    // ---- The day that fills itself: the same rule in daily work, plans, team day, team boards, old phones and the report ----
    const { fillPlan, syncEveryonesDay } = await import('../src/server/domain/day-sync')
    const { nextWorkDate } = await import('../src/server/routes/staff-day')
    const planned = nextWorkDate(today)
    const waiting = number('Zed', a2, { status: 'callback', callback_at: `${today}T10:00`, callback_notes: 'Secret remark', list_name: 'Creek owners' })
    {
      const at = new Date().toISOString()
      q.insert(`INSERT INTO pbx_calls(pbx_call_id, user_id, direction, destination, contact_name, started_at, answered_at, duration_sec, created_at, updated_at) VALUES ('scope-1', ?, 'out', ?, 'Zed Sheetrow', ?, ?, 61, ?, ?)`, a2.id, phoneOf(waiting), at, at, at, at)
    }
    fillPlan([{ id: a2.id, name: 'Advisor' }], planned)
    q.run(`INSERT INTO daily_plan_items(user_id, user_name, plan_date, kind, title, contact_name, contact_phone, notes, status, source_key, created_at, updated_at) SELECT user_id, user_name, ?, kind, title, contact_name, contact_phone, notes, status, source_key || ':today', created_at, updated_at FROM daily_plan_items WHERE user_id = ? AND plan_date = ? AND source_key LIKE 'cold:%'`, today, a2.id, planned)
    const pages = [`/api/v1/daily-work?userId=${a2.id}`, `/api/v1/day-plan?userId=${a2.id}&date=${planned}`, '/api/v1/team-day', `/api/v1/team/person/${a2.id}?from=${today}&to=${today}`]
    const secrets = ['Sheetrow', 'Secret remark', 'Creek owners', phoneOf(of.a2), phoneOf(waiting)]
    for (const url of [...pages, '/api/v1/day-log']) {
      const r = await call(ops, 'GET', url)
      assert.equal(r.status, 200, r.body)
      for (const s of secrets) assert.ok(!r.body.includes(s), `operations reads "${s}" on ${url}`)
    }
    const opsWork = (await call(ops, 'GET', pages[0]!)).json
    assert.equal(opsWork.entries.filter((e: Row) => e.title === 'Called a number').length, 2, 'that they called stays, with the result')
    assert.ok(opsWork.entries.some((e: Row) => e.outcome === 'No answer'))
    const opsPlan = (await call(ops, 'GET', pages[1]!)).json.items.map((p: Row) => p.title)
    assert.ok(opsPlan.includes('Call back a number') && opsPlan.includes('Call the numbers waiting'), opsPlan.join())
    for (const who of [a2, it, owner, hr]) {
      const work = await call(who, 'GET', who === a2 ? '/api/v1/daily-work' : pages[0]!)
      assert.ok(work.body.includes('Bob Sheetrow') && work.body.includes('Secret remark') && work.body.includes('Zed Sheetrow'), 'the person, their leader and the office see whom')
      const plan = await call(who, 'GET', `/api/v1/day-plan?date=${planned}${who === a2 ? '' : `&userId=${a2.id}`}`)
      assert.ok(plan.body.includes('Call back Zed Sheetrow') && plan.body.includes('Creek owners'))
    }
    // A number that goes to somebody else is hidden from the old leader from then on, though the line was written before.
    q.run(`UPDATE cold_calls SET assigned_to = ?, owner_id = ? WHERE id = ?`, hr.id, hr.id, of.a2)
    assert.ok(!(await call(it, 'GET', pages[0]!)).body.includes('Bob Sheetrow'))
    q.run(`UPDATE cold_calls SET assigned_to = ?, owner_id = ? WHERE id = ?`, a2.id, a2.id, of.a2)
    // The written report is one text for everyone who may read it.
    const own2 = (await call(a2, 'GET', '/api/v1/daily-report')).json.report
    assert.ok(own2.calls === 2 && /Called a number/.test(own2.summary) && !secrets.some(s => JSON.stringify(own2).includes(s)), JSON.stringify(own2))
    syncEveryonesDay(new Date(`${today}T19:30:00+04:00`), true)
    const reports = q.all<Row>(`SELECT outcomes_narrative, next_day_priorities FROM daily_reports`)
    assert.ok(reports.length > 0 && !secrets.some(s => JSON.stringify(reports).includes(s)), 'nor in the saved reports')

    // ---- Leaving the team, or the lead, ends it at once ----
    assert.equal((await call(hr, 'PATCH', `/api/v1/teams/${second}`, { remove: [a2.id] })).status, 200)
    await check(it, [of.it, of.a1], 'one person left the team')
    assert.equal((await call(hr, 'DELETE', `/api/v1/teams/${second}`)).status, 200)
    await check(it, [of.it], 'no team any more')

    // A former uploader who now leads: the sheet's rows carry their name, and stay hidden. A number they typed in is theirs until given.
    q.run(`UPDATE cold_calls SET created_by = ? WHERE list_id = ?`, manager.id, listId)
    assert.ok(!(await call(manager, 'GET', '/api/v1/cold-calling')).json.rows.some((r: Row) => free.includes(r.id)))
    const own = number('Typed', null, { list_id: null, created_by: manager.id })
    const has = async () => (await call(manager, 'GET', '/api/v1/cold-calling')).json.rows.some((r: Row) => r.id === own)
    assert.equal(await has(), true)
    q.run(`UPDATE cold_calls SET assigned_to = ?, owner_id = ? WHERE id = ?`, ops.id, ops.id, own)
    assert.equal(await has(), false)

    await app.close()
  })
  console.log('PASS: managers and team leaders see only their own calls and those of the teams they lead.')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
