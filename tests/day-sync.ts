// The day that fills itself: recorded activity becomes daily work and the daily report, what is open goes into the next
// plan, nothing is written twice and nothing a person typed is changed.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayDaySync2026!'
process.env.BW_SESSION_SECRET = 'bw-day-sync-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-day-sync-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { addDays, nowIso, todayStr } = await import('../src/server/util')
const { nextWorkDate } = await import('../src/server/routes/staff-day')
const { fillPlan, syncDayWork, syncEveryonesDay } = await import('../src/server/domain/day-sync')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_daysync_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'day-sync.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, res.body)
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] as any).map(l => l.split(';')[0]!).find(c => c.startsWith(`${COOKIE}=`))!
      return { id: Number(JSON.parse(res.body).user.id), headers: { cookie, 'x-bw-client': 'web' } }
    }
    type Who = Awaited<ReturnType<typeof login>>
    const call = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      let json: any = {}
      try { json = JSON.parse(res.body) } catch { /* not json */ }
      return { status: res.statusCode, json, body: res.body }
    }
    const ok = async (who: Who, method: string, url: string, payload?: unknown) => {
      const r = await call(who, method, url, payload)
      assert.ok(r.status < 300, `${method} ${url}: ${r.status} ${r.body}`)
      return r.json
    }
    const adv = await login('advisor1@betterwaymortgages.ae')
    const ops = await login('operations@betterwaymortgages.ae')
    const today = todayStr()
    const next = nextWorkDate(today)
    const work = async (who = adv) => (await ok(who, 'GET', '/api/v1/daily-work')).entries as any[]
    const plan = async (who = adv) => (await ok(who, 'GET', `/api/v1/day-plan?date=${next}`)).items as any[]
    const person = (who: Who) => q.get<any>(`SELECT id, name FROM users WHERE id = ?`, who.id)!
    const number = (name: string, phone: string) => ok(adv, 'POST', '/api/v1/cold-calling', { full_name: name, phone, list_name: 'Marina owners' }).then(r => Number(r.row.id))
    // As the Call button does, without the check on calling hours.
    const dial = (phone: string, contactName: string) => ok(adv, 'POST', '/api/pbx/call', { to: phone, contactName })

    // ---- 1. Click to call, then the report: one call ----
    const sara = await number('Sara Client', '0501112201')
    const saraPhone = q.val<string>(`SELECT phone FROM cold_calls WHERE id = ?`, sara)!
    await dial(saraPhone, 'Sara Client')
    let list = await work()
    assert.deepEqual(list.map(e => [e.kind, e.title, e.outcome]), [['CALL', 'Called Sara Client', '']], 'the click alone is in the day')
    await ok(adv, 'POST', `/api/v1/cold-calling/${sara}/log-call`, { status: 'interested', particular_remarks: 'Two bedrooms' })
    list = await work()
    assert.equal(list.length, 1, 'the report belongs to the same call')
    assert.equal(list[0].outcome, 'Interested')
    assert.match(list[0].notes, /Two bedrooms/)
    await dial(saraPhone, 'Sara Client')
    assert.equal((await work()).length, 2, 'a second call is a second line')
    const manual = await number('Omar Report', '0501112202')
    await ok(adv, 'POST', `/api/v1/cold-calling/${manual}/log-call`, { status: 'no_answer' })
    assert.equal((await work()).filter(e => e.title === 'Called Omar Report').length, 1, 'a report without a click counts too')

    // ---- 2. What the person typed stays; the automatic line of the same call goes ----
    await dial('0501112203', 'Huda Typed')
    assert.ok((await work()).some(e => e.title === 'Called Huda Typed'))
    await ok(adv, 'POST', '/api/v1/daily-work', { kind: 'CALL', title: 'Spoke to Huda about rates', contactPhone: '+971 50 111 2203', notes: 'my own words' })
    list = (await work()).filter(e => /Huda/.test(e.title))
    assert.deepEqual(list.map(e => [e.title, e.notes, e.source]), [['Spoke to Huda about rates', 'my own words', 'manual']])
    await ok(adv, 'DELETE', `/api/v1/daily-work/${list[0].id}`)
    assert.ok((await work()).some(e => e.title === 'Called Huda Typed'), 'without their line the call is there again')
    const removed = (await work()).find(e => e.title === 'Called Huda Typed')
    await ok(adv, 'DELETE', `/api/v1/daily-work/${removed.id}`)
    assert.ok(!(await work()).some(e => /Huda/.test(e.title)), 'a removed line does not come back')

    // ---- 3. Leads, follow-ups, tasks, cases, files ----
    const lead = await ok(adv, 'POST', '/api/e/leads', { company: 'Lina Lead', phone: '+971501112204', source: 'Referral', owner_id: adv.id })
    const leadId = Number(lead.id ?? lead.record?.id)
    await dial('+971501112204', 'Lina Lead')
    await ok(adv, 'POST', `/api/v1/follow-ups/${leadId}`, { type: 'Call', outcome: 'Connected', nextDate: next })
    const lina = (await work()).filter(e => /Lina/.test(e.title)).map(e => e.source).sort()
    assert.deepEqual(lina, ['follow-up', 'lead'], 'the call is told by the follow-up, once')
    const task = await ok(adv, 'POST', '/api/v1/tasks', { title: 'Send the rate sheet', assignedTo: adv.id })
    const taskId = Number(task.task?.id ?? task.id)
    q.run(`UPDATE tasks SET status = 'Done', updated_at = ? WHERE id = ?`, nowIso(), taskId)
    assert.ok((await work()).some(e => e.title === 'Finished task: Send the rate sheet'))
    q.run(`UPDATE tasks SET status = 'To do', updated_at = ? WHERE id = ?`, nowIso(), taskId)
    assert.ok(!(await work()).some(e => /rate sheet/.test(e.title)), 'reopened: not done')
    const opened = await ok(adv, 'POST', '/api/v1/case-logins', {
      propertyDetails: { emirate: 'Dubai', community: 'JVC', propertyValueAed: 1800000, requestedLoanAed: 1440000 },
      mainApplicant: { fullName: 'Karim Case', phone: '+971501112205', monthlyIncomeAed: 32000 },
    })
    const caseId = opened.caseLogin.id
    const doc = q.get<any>(`SELECT id FROM case_login_documents WHERE case_login_id = ? ORDER BY id LIMIT 1`, caseId)!
    for (let i = 0; i < 2; i++) await ok(adv, 'POST', `/api/v1/case-logins/${caseId}/documents`, { docId: String(doc.id), fileName: 'id.pdf', base64: Buffer.from('%PDF-1.4 test').toString('base64') })
    await ok(adv, 'PATCH', `/api/v1/case-logins/${caseId}`, { bankLogin: { bankName: 'Emirates NBD', status: 'Emailed to Bank' } })
    list = await work()
    assert.ok(list.some(e => e.source === 'case' && /Karim Case/.test(e.title)))
    assert.equal(list.filter(e => e.kind === 'DOCS' && /paper to case/.test(e.title)).length, 1, 'papers of one case: one line')
    assert.equal(list.filter(e => e.kind === 'BANK').length, 1, 'work with the bank')
    const day = await ok(adv, 'GET', '/api/v1/daily-work')
    assert.equal(day.counts.enquiries, 1)
    assert.equal(day.counts.byKind.ENQUIRY, undefined, 'a new lead is not counted a second time')
    const before = list.length
    for (let i = 0; i < 3; i++) syncDayWork([adv.id])
    assert.equal((await work()).length, before, 'looking again adds nothing')

    // Another department, the same way.
    await ok(ops, 'PATCH', `/api/v1/case-logins/${caseId}`, { addNote: { message: 'Checked the papers' } })
    assert.ok((await work(ops)).some(e => /Worked on case/.test(e.title)), 'operations work is recorded for operations')
    assert.ok(!(await work()).some(e => /Worked on case/.test(e.title)), 'and not for somebody else')

    // ---- 4. A plan of today is ticked off by the call itself ----
    const planned = (kind: string, title: string, phone: string, date = today) =>
      q.insert(`INSERT INTO daily_plan_items(user_id, user_name, plan_date, kind, title, contact_name, contact_phone, status, created_at, updated_at) VALUES (?, 'A', ?, ?, ?, ?, ?, 'Planned', ?, ?)`, adv.id, date, kind, title, title, phone, nowIso(), nowIso())
    const called = planned('CALL', 'Nadia Plan', '0501112206')
    const visit = planned('VISIT', 'DAMAC office', '')
    const old = planned('VISIT', 'Bank branch', '', addDays(today, -1))
    await dial('+971501112206', 'Nadia')
    await work()
    assert.equal(q.val(`SELECT status FROM daily_plan_items WHERE id = ?`, called), 'Done')

    // ---- 5. What is left goes into the next plan, once ----
    await number('Waiting One', '0501112207')
    const back = await number('Basil Back', '0501112208')
    await ok(adv, 'POST', `/api/v1/cold-calling/${back}/log-call`, { status: 'callback', callback_at: `${next}T10:00` })
    await ok(adv, 'POST', '/api/v1/day-plan', { date: next, kind: 'MEETING', title: 'My own meeting', notes: 'typed' })
    syncEveryonesDay(new Date(`${today}T09:00:00+04:00`), true)
    assert.equal((await plan()).length, 1, 'in the morning nothing is moved')
    syncEveryonesDay(new Date(`${today}T23:00:00+04:00`), true)
    let items = await plan()
    const titles = items.map(p => p.title).sort()
    assert.deepEqual(titles, ['Bank branch', 'Call back Basil Back', 'Call the numbers waiting on “Marina owners”', 'DAMAC office', 'Follow up Lina Lead', 'My own meeting', 'Send the rate sheet'].sort())
    const own = items.find(p => p.title === 'My own meeting')
    assert.deepEqual([own.notes, own.auto], ['typed', false])
    syncEveryonesDay(new Date(`${today}T23:10:00+04:00`), true)
    assert.equal((await ok(adv, 'POST', '/api/v1/day-plan/fill', {})).added, 0)
    assert.equal((await plan()).length, 7, 'nothing twice')

    // Done afterwards: it leaves the plan. Removed by the person: it stays away.
    q.run(`UPDATE tasks SET status = 'Done', updated_at = ? WHERE id = ?`, nowIso(), taskId)
    await ok(adv, 'POST', '/api/v1/daily-work', { kind: 'VISIT', title: 'DAMAC office' })
    await ok(adv, 'DELETE', `/api/v1/day-plan/${items.find(p => p.title === 'Call back Basil Back').id}`)
    syncEveryonesDay(new Date(`${today}T23:20:00+04:00`), true)
    items = await plan()
    assert.deepEqual(items.map(p => p.title).sort(), ['Bank branch', 'Call the numbers waiting on “Marina owners”', 'Follow up Lina Lead', 'My own meeting'])
    assert.equal(q.val(`SELECT status FROM daily_plan_items WHERE id = ?`, visit), 'Done')
    assert.equal(q.val(`SELECT status FROM daily_plan_items WHERE id = ?`, old), 'Planned', 'the missed day still shows what was missed')

    // Somebody planned it again on a later day and did it there: the first one does not return.
    planned('VISIT', 'Trustee office', '', addDays(today, -2))
    q.run(`UPDATE daily_plan_items SET status = 'Done' WHERE id = ?`, planned('VISIT', 'Trustee office', '', addDays(today, -1)))
    fillPlan([person(adv)])
    assert.ok(!(await plan()).some(p => p.title === 'Trustee office'))

    // ---- 6. The daily report ----
    const reportRow = (who: Who) => q.get<any>(`SELECT * FROM daily_reports WHERE user_id = ? AND report_date = ? AND deleted_at IS NULL`, who.id, today)
    let rep = reportRow(adv)
    const filled = (await ok(adv, 'GET', '/api/v1/daily-report')).report
    assert.equal(rep.sys_calls_count, filled.calls)
    // Sara twice, Omar, Lina by follow-up, Nadia, Basil.
    assert.equal(filled.calls, 6)
    assert.equal(filled.casesProgressed, 1)
    assert.equal(filled.enquiries, 1)
    // Managers who may not see the calling lists read the report too, so it names none of their numbers.
    assert.match(rep.outcomes_narrative, /Calls: 5 .*Called a number: Interested/)
    assert.doesNotMatch(rep.outcomes_narrative, /Sara Client/)
    assert.match(rep.next_day_priorities, /Follow up Lina Lead/)
    assert.ok(reportRow(ops), 'everyone who worked has a report')
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM daily_reports WHERE user_id = ?`, adv.id)), 1)

    // Closing the day: numbers left empty are filled in, typed ones and the text are kept.
    await ok(adv, 'POST', '/api/v1/attendance/checkin', { action: 'daily_close', callsMade: 40, summaryToday: 'My own summary', planTomorrow: '' })
    const closed = JSON.parse(q.val<string>(`SELECT value FROM settings WHERE key = ?`, `daily_close:${today}:${adv.id}`)!)
    assert.deepEqual([closed.callsMade, closed.enquiriesLogged, closed.casesProgressed, closed.summaryToday], [40, 1, 1, 'My own summary'])
    assert.equal(reportRow(adv).outcomes_narrative, 'My own summary')
    // Text written on the report itself, and a report that was sent, are left alone.
    q.run(`UPDATE daily_reports SET outcomes_narrative = 'Edited by hand', updated_by = ? WHERE id = ?`, adv.id, rep.id)
    syncEveryonesDay(new Date(`${today}T23:30:00+04:00`), true)
    assert.equal(reportRow(adv).outcomes_narrative, 'Edited by hand')
    q.run(`UPDATE daily_reports SET status = 'Submitted (Frozen)' WHERE id = ?`, rep.id)
    await dial('0501112209', 'After Hours')
    syncEveryonesDay(new Date(`${today}T23:40:00+04:00`), true)
    rep = reportRow(adv)
    assert.equal(rep.sys_calls_count, 6, 'a sent report is not changed')

    // Checking out is enough: the plan is filled for operations too.
    await ok(ops, 'POST', '/api/v1/tasks', { title: 'Chase the valuation', assignedTo: ops.id })
    await ok(ops, 'POST', '/api/v1/attendance/checkin', { action: 'checkout' })
    assert.ok((await plan(ops)).some(p => p.title === 'Chase the valuation'))

    // ---- 7. An item the system added asks for no reason; the plan of the person does ----
    q.run(`UPDATE daily_plan_items SET plan_date = ? WHERE user_id = ? AND source_key LIKE 'lead:%'`, addDays(today, -1), adv.id)
    const need = (await ok(adv, 'GET', '/api/v1/day-plan')).needReason.map((p: any) => p.title)
    assert.ok(need.includes('Bank branch') && !need.includes('Follow up Lina Lead'))

    // ---- 8. A big import is one line with a number, and closed days stay closed ----
    for (let i = 0; i < 40; i++) q.insert(`INSERT INTO leads(company, status, created_by, created_at, updated_at) VALUES (?, 'New', ?, ?, ?)`, `Import ${i}`, ops.id, nowIso(), nowIso())
    list = (await work(ops)).filter(e => e.source === 'lead')
    assert.equal(list.length, 26)
    assert.equal(list.reduce((n, e) => n + e.qty, 0), 40)
    const past = addDays(today, -5)
    q.run(`INSERT INTO pbx_calls(pbx_call_id, direction, destination, user_id, started_at, created_at, updated_at) VALUES ('old', 'out', '0501112210', ?, ?, ?, ?)`, adv.id, `${past}T08:00:00.000Z`, nowIso(), nowIso())
    assert.equal((await ok(adv, 'GET', `/api/v1/daily-work?date=${past}`)).entries.length, 0)
    await app.close()
  })
  console.log('PASS: the day that fills itself (daily work, next plan, daily report)')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
