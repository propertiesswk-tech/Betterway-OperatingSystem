// Teams by position: a leader sees the day of the positions below theirs (a Team Manager only their own team once
// positions are set), every member sees the team board and updates without client phone numbers or private notes,
// and the team follows the position when its holder changes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayTeamPositions2026!'
process.env.BW_SESSION_SECRET = 'bw-team-positions-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-team-positions-'))
const { isPg, openDatabase, openPg, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { lineManagerUserIds } = await import('../src/server/domain/task-hierarchy')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_team_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'team.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const raw = res.headers['set-cookie']
      const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
      const cookie = list.map(l => l.split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      const id = Number(JSON.parse(res.body).user?.id)
      return { id, headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: { headers: Record<string, string> }, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      let json: any = {}
      try {
        json = JSON.parse(res.body)
      } catch {
        /* not json */
      }
      return { status: res.statusCode, json, body: res.body }
    }
    const idOf = (r: { json: any }) => String(r.json.id ?? r.json.row?.id ?? r.json.record?.id)
    const staffIds = (r: { json: any }) => (r.json.staff ?? []).map((s: { userId: string }) => s.userId)

    const owner = await login('warda@betterwaymortgages.ae')
    const admin = await login('admin@betterwaymortgages.ae')
    const manager = await login('manager@betterwaymortgages.ae')
    const ops = await login('operations@betterwaymortgages.ae')
    const advisor1 = await login('advisor1@betterwaymortgages.ae')
    const advisor2 = await login('advisor2@betterwaymortgages.ae')

    // ---- 1. Before any position exists the Team Manager sees every junior, as before ----
    const before = await call(manager, 'GET', '/api/v1/team-day')
    assert.equal(before.status, 200, before.body)
    assert.ok(staffIds(before).includes(String(advisor1.id)) && staffIds(before).includes(String(advisor2.id)))
    const noTeam = await call(advisor1, 'GET', '/api/v1/my-team')
    assert.equal(noTeam.status, 200, noTeam.body)
    assert.equal(noTeam.json.team, null, 'no positions, no team')
    assert.deepEqual(noTeam.json.teams, [])

    // ---- 2. HR / Office Admin set up the positions; advisors cannot ----
    const pos = (who: typeof admin, body: Record<string, unknown>) => call(who, 'POST', '/api/e/positions', { active: true, ...body })
    assert.equal((await pos(advisor1, { code: 'X-1', title: 'Should fail' })).status, 403, 'advisors cannot edit positions')
    const lead = await pos(admin, { code: 'SALES-TM', title: 'Team Manager — Sales & Business Development', team_name: 'Sales Team', holder_user_id: manager.id })
    assert.equal(lead.status, 201, lead.body)
    const leadId = idOf(lead)
    const seat1 = await pos(admin, { code: 'SALES-ADV-1', title: 'Mortgage Advisor — Sales', reports_to_id: leadId, holder_user_id: advisor1.id })
    assert.equal(seat1.status, 201, seat1.body)
    const seat2 = await pos(admin, { code: 'SALES-ADV-2', title: 'Mortgage Advisor — Sales', reports_to_id: leadId })
    assert.equal(seat2.status, 201, seat2.body)
    const seat1Id = idOf(seat1)
    const seat2Id = idOf(seat2)

    // ---- 2b. The web form can set positions up: people and positions are picked from lists, Active starts ticked,
    //          and the list shows names, not record numbers ----
    const meta = await call(admin, 'GET', '/api/meta')
    const posFields: Array<{ name: string; type: string; ref?: string; default?: unknown }> = meta.json.entities?.positions?.fields ?? []
    const fieldOf = (name: string) => posFields.find(f => f.name === name)
    assert.equal(fieldOf('holder_user_id')?.type, 'ref')
    assert.equal(fieldOf('holder_user_id')?.ref, 'users', 'the form learns the holder is picked from people')
    assert.equal(fieldOf('reports_to_id')?.ref, 'positions')
    assert.equal(fieldOf('active')?.default, true, 'a new position starts active')
    const people = await call(admin, 'GET', '/api/e/users/lookup?limit=100')
    assert.ok(people.json.items.some((i: { id: unknown }) => String(i.id) === String(manager.id)), 'the holder list offers staff')
    const listed = await call(admin, 'GET', '/api/e/positions?limit=100')
    const seat1Row = (listed.json.rows ?? listed.json.items).find((r: { id: unknown }) => String(r.id) === seat1Id)
    assert.equal(seat1Row._labels?.reports_to_id, 'Team Manager — Sales & Business Development', 'the list names the position reported to')
    assert.ok(seat1Row._labels?.holder_user_id, 'the list names the holder')
    const webSrc = (file: string) => fs.readFileSync(path.join(process.cwd(), 'src/web/components', file), 'utf8')
    assert.match(webSrc('EntityForm.tsx'), /f\.refEntity \|\| f\.ref/, 'the form shows a picker for linked records')
    assert.match(webSrc('EntityForm.tsx'), /f\.default !== undefined/, 'the form starts new records with field defaults')
    assert.match(webSrc('EntityForm.tsx'), /SERVER_FILLED_DEFAULTS = new Set\(\['me', 'today', 'now'\]\)/, "the form leaves 'me', 'today' and 'now' for the server")
    // Sent as a word, 'me' is not a person: the server only fills it in when the field is left out.
    assert.equal((await call(admin, 'POST', '/api/e/positions', { code: 'X-2', title: 'Word as holder', holder_user_id: 'me' })).status, 400)
    assert.match(webSrc('EntityList.tsx'), /_labels/, 'the list shows linked names')
    assert.match(webSrc('RecordView.tsx'), /_labels/, 'the record page shows linked names')

    // ---- 3. The Team Manager now sees their own team only; other leaders keep seeing everyone ----
    const scoped = await call(manager, 'GET', '/api/v1/team-day')
    assert.ok(staffIds(scoped).includes(String(advisor1.id)), 'team member listed')
    assert.ok(!staffIds(scoped).includes(String(advisor2.id)), 'someone outside the team is not')
    assert.equal((await call(manager, 'GET', `/api/v1/daily-work?userId=${advisor1.id}`)).status, 200)
    assert.equal((await call(manager, 'GET', `/api/v1/daily-work?userId=${advisor2.id}`)).status, 403, 'outside the team')
    assert.ok(staffIds(await call(ops, 'GET', '/api/v1/team-day')).includes(String(advisor2.id)), 'operations still sees every junior')
    assert.ok(staffIds(await call(owner, 'GET', '/api/v1/team-day')).includes(String(advisor2.id)), 'owners still see everyone')

    // ---- 4. Every member sees the team board; the vacant seat is shown ----
    const mine = await call(advisor1, 'GET', '/api/v1/my-team')
    assert.equal(mine.status, 200, mine.body)
    assert.equal(mine.json.team.name, 'Sales Team')
    assert.equal(mine.json.team.viewerLeads, false)
    const codes = mine.json.team.positions.map((p: { positionCode: string }) => p.positionCode)
    assert.deepEqual(codes, ['SALES-TM', 'SALES-ADV-1', 'SALES-ADV-2'])
    const leaderRow = mine.json.team.positions[0]
    assert.equal(leaderRow.isLeader, true)
    assert.equal(leaderRow.userId, String(manager.id))
    assert.equal(leaderRow.canOpenDay, false, 'a member cannot open the leader\'s full day')
    assert.equal(mine.json.team.positions[2].vacant, true)
    assert.equal(mine.json.team.totals.vacant, 1)
    const myDay = await call(advisor1, 'GET', '/api/v1/my-day')
    assert.equal(myDay.json.leader, false)
    assert.deepEqual(
      { name: myDay.json.myTeam.name, size: myDay.json.myTeam.size, leads: myDay.json.myTeam.viewerLeads },
      { name: 'Sales Team', size: 3, leads: false },
    )
    const mgrDay = await call(manager, 'GET', '/api/v1/my-day')
    assert.equal(mgrDay.json.leader, true)
    assert.equal(mgrDay.json.myTeam.viewerLeads, true)

    // ---- 5. A new person takes the vacant seat: the team follows the position ----
    assert.equal((await call(admin, 'PATCH', `/api/e/positions/${seat2Id}`, { holder_user_id: advisor2.id })).status, 200)
    assert.ok(staffIds(await call(manager, 'GET', '/api/v1/team-day')).includes(String(advisor2.id)), 'new holder joins the team')

    const work = await call(advisor2, 'POST', '/api/v1/daily-work', {
      kind: 'CALL',
      title: 'Pre-approval call',
      contactName: 'Rania Haddad',
      contactPhone: '+971501112233',
      notes: 'Salary moving to ENBD next month',
    })
    assert.equal(work.status, 201, work.body)
    const enquiry = await call(advisor2, 'POST', '/api/e/leads', { company: 'Omar Saleh', phone: '+971502223344', source: 'Referral', owner_id: advisor2.id })
    assert.equal(enquiry.status, 201, enquiry.body)

    // The leader sees everything; a teammate sees the work without the phone number, notes or client name of the enquiry.
    const byLeader = await call(manager, 'GET', '/api/v1/my-team')
    assert.equal(byLeader.json.team.viewerLeads, true)
    const a2Leader = byLeader.json.team.positions.find((p: { userId: string }) => p.userId === String(advisor2.id))
    assert.equal(a2Leader.canOpenDay, true)
    const typedBy = (p: any) => p.entries.find((e: { source: string }) => e.source === 'manual')
    assert.equal(typedBy(a2Leader).contactPhone, '+971501112233')
    assert.ok(a2Leader.entries.some((e: { title: string }) => /Omar Saleh/.test(e.title)), 'the lead is in the day by itself, with its name for the leader')
    assert.equal(typedBy(a2Leader).notes, 'Salary moving to ENBD next month')
    const byPeer = await call(advisor1, 'GET', '/api/v1/my-team')
    const a2Peer = byPeer.json.team.positions.find((p: { userId: string }) => p.userId === String(advisor2.id))
    assert.equal(a2Peer.canOpenDay, false)
    assert.equal(typedBy(a2Peer).title, 'Pre-approval call')
    assert.equal(typedBy(a2Peer).contactName, 'Rania Haddad')
    assert.equal(typedBy(a2Peer).contactPhone, '', 'teammates do not see client phone numbers')
    assert.equal(typedBy(a2Peer).notes, '', 'teammates do not see private notes')
    assert.ok(!byPeer.body.includes('Omar Saleh'), 'the client of an automatic line is nowhere in a teammate\'s answer')
    assert.ok(!byPeer.body.includes('+971501112233'), 'phone number nowhere in a teammate\'s answer')
    assert.equal((await call(advisor1, 'GET', `/api/v1/daily-work?userId=${advisor2.id}`)).status, 403, 'a teammate cannot open another\'s full day')

    const leaderEnq = byLeader.json.team.updates.find((u: { type: string }) => u.type === 'enquiry')
    assert.ok(leaderEnq && /Omar Saleh/.test(leaderEnq.detail), 'leader sees who the enquiry is for')
    const peerEnq = byPeer.json.team.updates.find((u: { type: string }) => u.type === 'enquiry')
    assert.ok(peerEnq && !/Omar Saleh/.test(peerEnq.detail), 'teammates see that an enquiry was filed, not for whom')
    assert.ok(byPeer.json.team.updates.some((u: { type: string; text: string }) => u.type === 'work' && u.text === 'Pre-approval call'))
    assert.equal(byPeer.json.team.totals.workLogged, 1)
    assert.equal(byPeer.json.team.totals.enquiries, 1)

    // ---- 5b. Owners and managers by role see every team, in full, without holding a position in it ----
    const byOwner = await call(owner, 'GET', '/api/v1/my-team')
    assert.equal(byOwner.status, 200, byOwner.body)
    const ownerSales = byOwner.json.teams.find((t: { name: string }) => t.name === 'Sales Team')
    assert.ok(ownerSales, 'an owner sees the team without holding a position in it')
    assert.equal(ownerSales.viewerOversees, true)
    assert.equal(ownerSales.viewerLeads, false, 'seeing a team by role is not leading it')
    const ownerBoard = await call(owner, 'GET', `/api/v1/my-team?team=${ownerSales.id}`)
    assert.equal(ownerBoard.json.team.name, 'Sales Team')
    const a2Owner = ownerBoard.json.team.positions.find((p: { userId: string }) => p.userId === String(advisor2.id))
    assert.equal(a2Owner.canOpenDay, true)
    assert.equal(typedBy(a2Owner).contactPhone, '+971501112233', 'owners see the full day')
    assert.equal((await call(owner, 'GET', '/api/v1/my-day')).json.myTeam?.name, 'Sales Team', 'the Home shortcut opens the team for an owner')
    const opsTeams = (await call(ops, 'GET', '/api/v1/my-team')).json.teams
    assert.ok(opsTeams.some((t: { name: string }) => t.name === 'Sales Team'), 'operations sees the team by role')
    assert.equal(byOwner.json.everyone, true, 'the owner page shows everyone')
    assert.equal(mine.json.everyone, false, 'a member is not offered everyone (no refused request)')
    assert.equal((await call(owner, 'GET', '/api/v1/team-day')).json.scope, 'all', 'owners see everyone')
    assert.equal((await call(manager, 'GET', '/api/v1/team-day')).json.scope, 'team', 'a Team Manager by position sees their own team')
    const mgrTeams = (await call(manager, 'GET', '/api/v1/my-team')).json.teams
    assert.equal((await call(manager, 'GET', '/api/v1/my-team')).json.everyone, false, 'a Team Manager by position is not offered everyone')
    assert.ok(mgrTeams.length >= 1 && mgrTeams.every((t: { viewerOversees: boolean }) => !t.viewerOversees), 'a Team Manager by position is not shown other teams')

    // ---- 6. Line manager by position: a team member cannot give the leader a task ----
    assert.ok(lineManagerUserIds(advisor1.id).has(manager.id), 'leader is above the member by position')

    // ---- 7. Someone leaves the seat: the leader no longer sees them ----
    assert.equal((await call(admin, 'PATCH', `/api/e/positions/${seat1Id}`, { holder_user_id: null })).status, 200)
    assert.equal((await call(manager, 'GET', `/api/v1/daily-work?userId=${advisor1.id}`)).status, 403, 'out of the team after leaving the seat')
    assert.equal((await call(advisor1, 'GET', '/api/v1/my-team')).json.team, null)

    // ---- 8. A loop in the chart does not hang or break the board ----
    assert.equal((await call(admin, 'PATCH', `/api/e/positions/${leadId}`, { reports_to_id: seat2Id })).status, 200)
    const looped = await call(advisor2, 'GET', '/api/v1/my-team')
    assert.equal(looped.status, 200, looped.body)
    assert.ok(looped.json.teams.length >= 1)

    await app.close()
  })
  console.log('PASS: team-positions (position-based teams, Team Manager own team only, team board and updates, phone numbers hidden from teammates)')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
