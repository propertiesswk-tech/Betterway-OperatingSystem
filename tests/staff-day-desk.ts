// Phone app staff day: who may assign tasks to whom, the full enquiry file, daily work against the next-day plan,
// the leaders' team day, follow-ups and bank logins.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayStaffDay2026!'
process.env.BW_SESSION_SECRET = 'bw-staff-day-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-staff-day-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { todayStr, addDays } = await import('../src/server/util')
const { canAssignTaskByRole } = await import('../src/shared/bw-staff-access')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_staffday_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'staff-day.db'))

// Pure rule
assert.equal(canAssignTaskByRole('ADVISOR', 'OWNER'), false)
assert.equal(canAssignTaskByRole('OWNER', 'OWNER'), false)
assert.equal(canAssignTaskByRole('ADVISOR', 'TEAM_MANAGER'), false)
assert.equal(canAssignTaskByRole('TEAM_MANAGER', 'OFFICE_ADMIN'), false)
assert.equal(canAssignTaskByRole('TEAM_MANAGER', 'OPERATIONS_MANAGER'), true)
assert.equal(canAssignTaskByRole('ADVISOR', 'ADVISOR'), true)
assert.equal(canAssignTaskByRole('OWNER', 'ADVISOR'), true)
assert.equal(canAssignTaskByRole(null, 'ADVISOR'), false)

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

    const owner = await login('warda@betterwaymortgages.ae')
    const owner2 = await login('shabib@betterwaymortgages.ae')
    const admin = await login('admin@betterwaymortgages.ae')
    const manager = await login('manager@betterwaymortgages.ae')
    const ops = await login('operations@betterwaymortgages.ae')
    const advisor = await login('advisor1@betterwaymortgages.ae')
    const advisor2 = await login('advisor2@betterwaymortgages.ae')

    // ---- 1. Task assignment: never to Owners, never to seniors ----
    const task = (who: typeof owner, to: number) => call(who, 'POST', '/api/v1/tasks', { title: 'Collect payslips', assignedTo: to })
    assert.equal((await task(advisor, owner.id)).status, 403, 'advisor -> owner must be refused')
    assert.equal((await task(advisor, manager.id)).status, 403, 'advisor -> manager must be refused')
    assert.equal((await task(manager, admin.id)).status, 403, 'manager -> office admin must be refused')
    assert.equal((await task(owner, owner2.id)).status, 403, 'owner -> other owner must be refused')
    assert.match((await task(advisor, owner.id)).json.error ?? '', /Owners/)
    assert.equal((await task(owner, owner.id)).status, 201, 'a task for yourself is fine')
    assert.equal((await task(owner, advisor.id)).status, 201, 'owner -> advisor is fine')
    assert.equal((await task(manager, ops.id)).status, 201, 'manager -> same-level manager is fine')
    assert.equal((await task(advisor, advisor2.id)).status, 201, 'advisor -> fellow advisor is fine')
    assert.equal((await task(advisor, advisor.id)).status, 201)

    // Web home board and generic records follow the same rule.
    const web = await call(advisor, 'POST', '/api/home/tasks', { title: 'Board task', assignee_id: owner.id })
    assert.equal(web.status, 403, `home board must refuse advisor -> owner: ${web.body}`)
    const generic = await call(advisor, 'POST', '/api/e/tasks', { title: 'Generic task', assignee_id: manager.id })
    assert.ok(generic.status === 403 || generic.status === 400, `generic task record must refuse advisor -> manager: ${generic.status} ${generic.body}`)

    // Line manager is senior even at the same role level.
    const advEmp = q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, advisor.id)
    const adv2Emp = q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, advisor2.id)
    if (advEmp && adv2Emp) {
      q.run(`UPDATE employees SET manager_id = ? WHERE id = ?`, adv2Emp, advEmp)
      assert.equal((await task(advisor, advisor2.id)).status, 403, 'advisor -> their line manager must be refused')
      q.run(`UPDATE employees SET manager_id = NULL WHERE id = ?`, advEmp)
    }

    const assignees = await call(advisor, 'GET', '/api/v1/tasks/assignees')
    assert.equal(assignees.status, 200, assignees.body)
    const ids = new Set(assignees.json.assignees.map((a: { id: number }) => a.id))
    assert.ok(ids.has(advisor.id) && ids.has(advisor2.id), 'advisor may assign to self and a fellow advisor')
    assert.ok(!ids.has(owner.id) && !ids.has(owner2.id) && !ids.has(manager.id) && !ids.has(admin.id), 'no owners or seniors offered')
    assert.equal(assignees.json.assignees[0].self, true, 'self listed first')
    const ownerList = await call(owner, 'GET', '/api/v1/tasks/assignees')
    assert.ok(!ownerList.json.assignees.some((a: { id: number }) => a.id === owner2.id), 'owners never offered to owners')

    // ---- 2. Full enquiry file ----
    const today = todayStr()
    const followDate = addDays(today, 2)
    const lead = await call(advisor, 'POST', '/api/e/leads', {
      company: 'Rania Haddad',
      contact_name: 'Rania Haddad',
      phone: '+971501112233',
      email: 'rania@example.ae',
      source: 'Referral',
      owner_id: advisor.id,
      nationality: 'Jordanian',
      marital_status: 'Married',
      employer_name: 'Gulf Logistics LLC',
      monthly_income_aed: 32000,
      personal_loan_emi_aed: 2500,
      car_loan_emi_aed: 1800,
      credit_card_limits_aed: 40000,
      aecb_status: 'Clean',
      property_status: 'Ready',
      emirate: 'Dubai',
      property_value_aed: 1800000,
      est_value: 1440000,
      down_payment_aed: 400000,
      next_follow_up: followDate,
      next_follow_up_note: 'Send bank comparison',
    })
    assert.equal(lead.status, 201, `enquiry create failed: ${lead.body}`)
    const leadId = Number(lead.json.id ?? lead.json.record?.id)
    assert.ok(leadId > 0, `missing lead id: ${lead.body}`)
    const saved = await call(advisor, 'GET', `/api/e/leads/${leadId}`)
    const rec = saved.json.record ?? saved.json
    assert.equal(rec.car_loan_emi_aed, 1800, 'liabilities saved in AED')
    assert.equal(rec.credit_card_limits_aed, 40000)
    assert.equal(rec.nationality, 'Jordanian')

    const detail = await call(advisor, 'GET', `/api/v1/enquiries/${leadId}`)
    assert.equal(detail.status, 200, detail.body)
    assert.equal(detail.json.enquiry.loanAed, 1440000, 'enquiry summary money in AED')
    const liab = detail.json.sections.find((s: { title: string }) => s.title === 'Liabilities')
    assert.ok(liab, `Liabilities section present: ${detail.json.sections.map((s: { title: string }) => s.title).join(', ')}`)
    assert.equal(liab.fields.find((f: { name: string }) => f.name === 'car_loan_emi_aed').value, 1800)
    const owner1 = detail.json.sections.flatMap((s: { fields: { name: string; value: unknown }[] }) => s.fields).find((f: { name: string }) => f.name === 'owner_id')
    assert.ok(owner1 && typeof owner1.value === 'string' && !/^\d+$/.test(owner1.value), 'advisor shown by name')
    assert.equal((await call(advisor2, 'GET', `/api/v1/enquiries/${leadId}`)).status, 404, 'another advisor cannot open it')
    assert.equal((await call(manager, 'GET', `/api/v1/enquiries/${leadId}`)).status, 200, 'manager can')

    // ---- 3. Follow-ups ----
    const fu = await call(advisor, 'GET', '/api/v1/follow-ups')
    assert.equal(fu.status, 200, fu.body)
    const upcoming = fu.json.upcoming.find((x: { id: string }) => x.id === String(leadId))
    assert.ok(upcoming, 'enquiry with a follow-up date appears as upcoming')
    assert.equal(upcoming.nextFollowUpNote, 'Send bank comparison')
    const fuOther = await call(advisor2, 'GET', '/api/v1/follow-ups')
    assert.ok(![...fuOther.json.upcoming, ...fuOther.json.unscheduled].some((x: { id: string }) => x.id === String(leadId)), 'another advisor does not see it')
    assert.equal((await call(advisor2, 'POST', `/api/v1/follow-ups/${leadId}`, { outcome: 'Connected' })).status, 404)

    // ---- 4. Next-day plan and daily work ----
    const tomorrow = addDays(today, 1)
    assert.equal((await call(advisor, 'POST', '/api/v1/day-plan', { date: today, kind: 'CALL', contactName: 'X' })).status, 400, 'no plan for today')
    const planItem = await call(advisor, 'POST', '/api/v1/day-plan', { date: tomorrow, kind: 'VISIT', company: 'Emaar Sales Centre' })
    assert.equal(planItem.status, 201, planItem.body)
    // Planned items can be removed before their day.
    const removable = await call(advisor, 'POST', '/api/v1/day-plan', { date: tomorrow, kind: 'CALL', contactName: 'Temp' })
    assert.equal((await call(advisor, 'DELETE', `/api/v1/day-plan/${removable.json.item.id}`)).status, 200)

    // Plans made yesterday for today: one gets done by matching work, one is left open.
    const now = new Date().toISOString()
    const mk = (kind: string, contact: string, phone: string, date = today) =>
      q.insert(
        `INSERT INTO daily_plan_items(user_id, user_name, plan_date, kind, title, contact_name, contact_phone, company, case_ref, notes, status, created_at, updated_at)
         VALUES (?, 'Advisor', ?, ?, ?, ?, ?, '', '', '', 'Planned', ?, ?)`,
        advisor.id,
        date,
        kind,
        contact,
        contact,
        phone,
        now,
        now,
      )
    const callPlan = mk('CALL', 'Omar Khan', '+971 50 222 3344')
    const openPlan = mk('VISIT', 'DAMAC office', '')
    const missedYesterday = mk('CALL', 'Old Client', '', addDays(today, -1))
    assert.equal((await call(advisor, 'DELETE', `/api/v1/day-plan/${openPlan}`)).status, 403, 'a plan cannot be removed on its day')

    const work = await call(advisor, 'POST', '/api/v1/daily-work', { kind: 'CALL', contactName: 'omar khan', contactPhone: '0502223344', outcome: 'Docs promised' })
    assert.equal(work.status, 201, work.body)
    assert.equal(work.json.planItem?.id, String(callPlan), 'work matched to the plan item by phone')
    assert.equal(work.json.planItem?.state, 'done')
    // Follow-up logging also lands in daily work.
    const logFu = await call(advisor, 'POST', `/api/v1/follow-ups/${leadId}`, {
      type: 'WhatsApp',
      outcome: 'Proposal requested',
      notes: 'Wants ENBD and ADCB',
      nextDate: addDays(today, 3),
      nextNote: 'Share proposal',
    })
    assert.equal(logFu.status, 201, logFu.body)
    assert.equal(logFu.json.followUp.status, 'Contacted')
    assert.equal(logFu.json.followUp.history[0].outcome, 'Proposal requested')
    assert.equal((await call(advisor, 'POST', `/api/v1/follow-ups/${leadId}`, { outcome: 'Connected', nextDate: addDays(today, -1) })).status, 400)

    const day = await call(advisor, 'GET', '/api/v1/daily-work')
    assert.equal(day.status, 200, day.body)
    assert.equal(day.json.canLog, true)
    assert.equal(day.json.counts.byKind.CALL, 1)
    assert.equal(day.json.counts.byKind.FOLLOW_UP, 1)
    assert.ok(day.json.counts.enquiries >= 1, 'enquiries filed today counted')
    assert.deepEqual(
      day.json.plan.map((p: { id: string; state: string }) => [p.id, p.state]).sort(),
      [[String(callPlan), 'done'], [String(openPlan), 'due']].sort(),
    )
    const beforeReason = await call(advisor, 'GET', '/api/v1/day-plan')
    assert.deepEqual(beforeReason.json.needReason.map((p: { id: string }) => p.id), [String(missedYesterday)], 'yesterday\'s open item needs a reason')
    assert.equal(beforeReason.json.date, beforeReason.json.nextWorkDate)
    assert.equal((await call(advisor, 'POST', `/api/v1/day-plan/${missedYesterday}/reason`, { reason: 'Client travelling' })).status, 200)
    assert.equal((await call(advisor, 'GET', '/api/v1/day-plan')).json.needReason.length, 0)

    // Advisors only see their own day; leaders see juniors.
    assert.equal((await call(advisor, 'GET', `/api/v1/daily-work?userId=${advisor2.id}`)).status, 403)
    assert.equal((await call(advisor, 'GET', '/api/v1/team-day')).status, 403)
    assert.equal((await call(manager, 'GET', `/api/v1/daily-work?userId=${advisor.id}`)).status, 200)
    assert.equal((await call(manager, 'GET', `/api/v1/daily-work?userId=${admin.id}`)).status, 403, 'manager cannot see a senior')
    assert.equal((await call(manager, 'GET', `/api/v1/daily-work?userId=${ops.id}`)).status, 403, 'manager does not oversee a manager at the same level')
    const mgrTeam = await call(manager, 'GET', '/api/v1/team-day')
    assert.ok(!mgrTeam.json.staff.some((s: { userId: string }) => s.userId === String(ops.id)), 'peer manager not on the team day')
    assert.ok(mgrTeam.json.staff.some((s: { userId: string }) => s.userId === String(advisor.id)))
    assert.equal(typeof mgrTeam.json.working, 'boolean')

    const teamToday = await call(owner, 'GET', '/api/v1/team-day')
    assert.equal(teamToday.status, 200, teamToday.body)
    const advRow = teamToday.json.staff.find((s: { userId: string }) => s.userId === String(advisor.id))
    assert.ok(advRow, 'owner sees the advisor')
    assert.equal(advRow.plan.done, 1)
    assert.equal(advRow.plan.notDone, 1)
    assert.ok(!teamToday.json.staff.some((s: { userId: string }) => s.userId === String(owner2.id)), 'owners are not tracked')
    const teamYesterday = await call(owner, 'GET', `/api/v1/team-day?date=${addDays(today, -1)}`)
    const advY = teamYesterday.json.staff.find((s: { userId: string }) => s.userId === String(advisor.id))
    assert.equal(advY.plan.items[0].state, 'missed', 'yesterday\'s open item is missed')
    assert.equal(advY.plan.items[0].missReason, 'Client travelling')
    assert.ok(teamYesterday.json.totals.planMissed >= 1)

    // Old phone builds' day log writes into the same table.
    const legacy = await call(advisor, 'POST', '/api/v1/day-log', { kind: 'NEW_CONTACT', contactName: 'Walk-in buyer', context: 'Met at office' })
    assert.equal(legacy.status, 201, legacy.body)
    assert.equal((await call(advisor, 'GET', '/api/v1/daily-work')).json.counts.byKind.ENQUIRY, 1)

    // ---- 5. Attendance history and bank logins ----
    const hist = await call(advisor, 'GET', '/api/v1/attendance/history?days=7')
    assert.equal(hist.status, 200, hist.body)
    assert.equal(hist.json.days.length, 7)

    const cl = await call(advisor, 'POST', '/api/v1/case-logins', {
      propertyDetails: { emirate: 'Dubai', community: 'JVC', propertyValueAed: 1800000, requestedLoanAed: 1440000 },
      mainApplicant: { fullName: 'Rania Haddad', phone: '+971501112233', monthlyIncomeAed: 32000 },
    })
    assert.equal(cl.status, 201, cl.body)
    const caseId = cl.json.caseLogin.id
    const bl = await call(advisor, 'PATCH', `/api/v1/case-logins/${caseId}`, { bankLogin: { bankName: 'Emirates NBD', status: 'Emailed to Bank', rmName: 'Sara' } })
    assert.equal(bl.status, 200, bl.body)
    const logins = await call(advisor, 'GET', '/api/v1/bank-logins')
    assert.equal(logins.status, 200, logins.body)
    const row = logins.json.logins.find((l: { caseId: string }) => l.caseId === caseId)
    assert.ok(row, 'bank login listed')
    assert.equal(row.bankName, 'Emirates NBD')
    assert.equal(row.clientName, 'Rania Haddad')
    const other = await call(advisor2, 'GET', '/api/v1/bank-logins')
    assert.ok(!other.json.logins.some((l: { caseId: string }) => l.caseId === caseId), 'another advisor does not see it')
    assert.ok((await call(owner, 'GET', '/api/v1/bank-logins')).json.logins.some((l: { caseId: string }) => l.caseId === caseId), 'owner sees it')

    // ---- 6. Home summary ----
    const myDay = await call(advisor, 'GET', '/api/v1/my-day')
    assert.equal(myDay.status, 200, myDay.body)
    assert.equal(myDay.json.attendance.week.length, 7)
    assert.equal(myDay.json.leader, false)
    assert.equal(myDay.json.team, null, 'advisors get no team totals')
    assert.ok(myDay.json.tasks.open >= 2, 'tasks assigned to the advisor counted')
    assert.ok(myDay.json.tasks.assignedByMe >= 1, 'task the advisor gave a fellow advisor counted')
    assert.equal(myDay.json.work.byKind.CALL, 1)
    assert.deepEqual(myDay.json.plan.today, { total: 2, done: 1, open: 1 })
    assert.equal(myDay.json.plan.missedWithoutReason, 0, 'yesterday\'s miss already has a reason')
    assert.equal(myDay.json.followUps.upcoming, 1)
    assert.equal(myDay.json.bankLogins.total, 1)
    assert.equal(myDay.json.cases.visible, 1)
    const leaderDay = await call(manager, 'GET', '/api/v1/my-day')
    assert.equal(leaderDay.json.leader, true)
    assert.ok(leaderDay.json.team.staff >= 1)

    // ---- 7. Live refresh: a saved record pings open phones with the area that changed, never the record ----
    const { liveDataArea, liveDataChannel } = await import('../src/server/lib/live-data')
    assert.equal(liveDataArea('/api/v1/daily-work'), 'day')
    assert.equal(liveDataArea('/api/v1/tasks/12?x=1'), 'tasks')
    assert.equal(liveDataArea('/api/e/leads'), 'leads')
    assert.equal(liveDataArea('/api/v1/case-logins/5'), 'cases')
    assert.equal(liveDataArea('/api/v1/attendance/checkin'), 'attendance')
    assert.equal(liveDataArea('/api/decisions/9/decide'), 'approvals,*', 'an Owner decision can change anything')
    assert.equal(liveDataArea('/api/v1/office/notes'), 'office')
    assert.equal(liveDataArea('/api/auth/login'), null, 'unrelated writes send nothing')
    await new Promise(r => setTimeout(r, 1_100)) // let pings from the saves above go out first
    const pings: { areas?: string }[] = []
    const off = pgPubSub.subscribe(liveDataChannel(), ev => pings.push(ev as { areas?: string }))
    await call(advisor, 'GET', '/api/v1/daily-work')
    const bad = await call(advisor, 'POST', '/api/v1/daily-work', { kind: 'NOPE' })
    assert.ok(bad.status >= 400, 'an invalid entry is refused')
    await new Promise(r => setTimeout(r, 1_100))
    assert.equal(pings.length, 0, 'reads and refused writes send no ping')
    const logged = await call(advisor, 'POST', '/api/v1/daily-work', { kind: 'DOCS', title: 'Salary certificate collected' })
    assert.equal(logged.status, 201, logged.body)
    await new Promise(r => setTimeout(r, 1_100))
    off()
    assert.equal(pings.length, 1, 'one ping per burst')
    assert.equal(pings[0]?.areas, 'day')
    assert.deepEqual(Object.keys(pings[0] ?? {}).sort(), ['areas', 'at'], 'the ping carries no record data')

    // A ping still waiting when the server shuts down is dropped. Sent later, it reopened the PostgreSQL bus
    // connections and kept the stopped process alive.
    const late: unknown[] = []
    const offLate = pgPubSub.subscribe(liveDataChannel(), ev => late.push(ev))
    const lastSave = await call(advisor, 'POST', '/api/v1/daily-work', { kind: 'CALL', title: 'Called the client back' })
    assert.equal(lastSave.status, 201, lastSave.body)
    await app.close()
    await new Promise(r => setTimeout(r, 1_100))
    offLate()
    assert.equal(late.length, 0, 'no ping after the server has closed')
  })
  console.log('PASS: staff day desk (task hierarchy, enquiry file, daily work vs plan, team day, follow-ups, bank logins)')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
