// The HR desk: anyone files leave, HR / Office Admin / Owners are alerted and decide it, and only they issue
// salary certificates and commission slips.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayHrDesk2026!'
process.env.BW_SESSION_SECRET = 'bw-hr-desk-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-hr-desk-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { addDays, todayStr } = await import('../src/server/util')
const shared = await import('../src/shared/hr-documents')

// ---- Dates and totals ----
assert.equal(shared.leaveDays('2026-12-30', '2027-01-02'), 4)
assert.equal(shared.leaveDaysInYear('2026-12-30', '2027-01-02', 2026), 2)
assert.equal(shared.leaveDaysInYear('2026-12-30', '2027-01-02', 2025), 0)
assert.equal(shared.isIsoDate('2026-02-30'), false)
assert.equal(shared.leaveIdFromLink('/hr-desk?leave=12'), 12)
assert.equal(shared.leaveIdFromLink('/hr-desk?leave=12&x=1'), null)

const testDb = isPg ? openPg(`bw_test_hr_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'hr.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!
    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const cookie = [res.headers['set-cookie']].flat().map(l => String(l).split(';')[0]!).find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      return { id: Number(JSON.parse(res.body).user.id), headers: { cookie, 'x-bw-client': 'web' } }
    }
    type Who = Awaited<ReturnType<typeof login>>
    const call = async (who: Who, method: 'GET' | 'POST', url: string, payload?: object) => {
      const res = await app.inject({ method, url, headers: who.headers, ...(payload ? { payload } : {}) })
      return { status: res.statusCode, json: JSON.parse(res.body || '{}'), body: res.body }
    }
    const alerts = async (who: Who, link: string) =>
      (await call(who, 'GET', '/api/notifications')).json.notifications.filter((n: { link: string }) => n.link === link)

    const owner = await login('warda@betterwaymortgages.ae')
    const admin = await login('admin@betterwaymortgages.ae')
    const hrUser = q.get<{ email: string }>(
      `SELECT u.email FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'HR_MANAGER' AND u.active = 1 AND u.deleted_at IS NULL LIMIT 1`,
    )!
    const hr = await login(hrUser.email)
    const manager = await login('manager@betterwaymortgages.ae')
    const advisor = await login('advisor1@betterwaymortgages.ae')
    const other = await login('advisor2@betterwaymortgages.ae')
    const from = addDays(todayStr(), 20)
    const to = addDays(from, 4)

    // ---- 1. An advisor asks; HR, admin and owners are alerted, others are not ----
    const filed = await call(advisor, 'POST', '/api/hr-desk/leave', { type: 'Annual', from, to, reason: 'Family visit' })
    assert.equal(filed.status, 201, filed.body)
    assert.equal(filed.json.request.days, 5)
    assert.equal(filed.json.request.canDecide, false)
    const id = filed.json.request.id
    const link = `/hr-desk?leave=${id}`
    for (const who of [hr, admin, owner]) {
      const got = await alerts(who, link)
      assert.equal(got.length, 1)
      assert.equal(got[0].kind, 'approval')
      assert.equal(got[0].read_at, null)
    }
    assert.equal((await alerts(manager, link)).length, 0)
    assert.equal((await alerts(advisor, link)).length, 0)

    // ---- 2. Bad dates and overlaps are refused ----
    const file = (b: object) => call(advisor, 'POST', '/api/hr-desk/leave', { type: 'Annual', from, to, ...b })
    assert.equal((await file({})).status, 409, 'overlap')
    assert.equal((await file({ from: to, to: from })).status, 400)
    assert.equal((await file({ from: '2026-02-30' })).status, 400)
    assert.equal((await file({ from: addDays(todayStr(), -3), to: addDays(todayStr(), -2) })).status, 400, 'past annual leave')
    assert.equal((await file({ type: 'Sick', from: addDays(todayStr(), -3), to: addDays(todayStr(), -2) })).status, 201, 'sick leave is reported after')
    const mine = await call(advisor, 'GET', '/api/hr-desk/me')
    assert.equal(mine.json.canApproveLeave, false)
    assert.equal(mine.json.canIssueDocuments, false)
    const otherMe = (await call(other, 'GET', '/api/hr-desk/me')).json.employee.id
    assert.equal((await file({ from: addDays(from, 30), to: addDays(from, 31), employeeId: otherMe })).status, 403, 'not for a colleague')

    // ---- 3. Who may look and decide ----
    assert.equal((await call(other, 'GET', `/api/hr-desk/leave/${id}`)).status, 404, 'a colleague cannot read it')
    assert.equal((await call(advisor, 'GET', '/api/hr-desk/leave')).status, 403)
    assert.equal((await call(manager, 'POST', `/api/hr-desk/leave/${id}/decide`, { decision: 'Approved' })).status, 403)
    assert.equal((await call(advisor, 'POST', `/api/hr-desk/leave/${id}/decide`, { decision: 'Approved' })).status, 403)
    assert.equal((await call(hr, 'POST', `/api/hr-desk/leave/${id}/decide`, { decision: 'Rejected' })).status, 400, 'a refusal needs a reason')
    const ok = await call(hr, 'POST', `/api/hr-desk/leave/${id}/decide`, { decision: 'Approved' })
    assert.equal(ok.status, 200, ok.body)
    assert.equal(ok.json.request.status, 'Approved')
    assert.equal((await call(owner, 'POST', `/api/hr-desk/leave/${id}/decide`, { decision: 'Rejected', note: 'Late' })).status, 409, 'decided once')
    assert.ok((await alerts(admin, link))[0].read_at, 'the request stops waiting for the others')
    assert.equal((await alerts(advisor, link)).length, 1, 'the person is told')
    const after = await call(advisor, 'GET', '/api/hr-desk/me')
    if (from.slice(0, 4) === to.slice(0, 4) && from.slice(0, 4) === todayStr().slice(0, 4)) assert.equal(after.json.balance.taken, 5)
    assert.equal((await call(advisor, 'POST', `/api/hr-desk/leave/${id}/cancel`)).status, 409)

    // ---- 4. HR cannot approve their own leave; an owner can. HR may enter leave for staff ----
    const hrLeave = await call(hr, 'POST', '/api/hr-desk/leave', { type: 'Annual', from, to })
    assert.equal(hrLeave.status, 201, hrLeave.body)
    assert.equal((await call(hr, 'POST', `/api/hr-desk/leave/${hrLeave.json.request.id}/decide`, { decision: 'Approved' })).status, 403)
    const seen = await call(owner, 'GET', `/api/hr-desk/leave/${hrLeave.json.request.id}`)
    assert.equal(seen.json.alsoAway.length, 1, 'the approver sees who else is away')
    assert.equal((await call(owner, 'POST', `/api/hr-desk/leave/${hrLeave.json.request.id}/decide`, { decision: 'Approved' })).status, 200)
    assert.equal((await call(hr, 'POST', '/api/hr-desk/leave', { type: 'Annual', from, to, employeeId: otherMe })).status, 201)

    // ---- 5. Salary certificate: HR, admin and owners only ----
    const employeeId = mine.json.employee.id
    const cert = { kind: 'Salary certificate', employeeId, designation: 'Mortgage Advisor', joinDate: '2025-03-01', nationality: 'Testland', basicAed: 6000, housingAed: 2500, addressedTo: 'Test Bank' }
    assert.equal((await call(advisor, 'POST', '/api/hr-desk/documents', cert)).status, 403)
    assert.equal((await call(manager, 'GET', '/api/hr-desk/staff')).status, 403, 'salaries stay with HR')
    assert.equal((await call(hr, 'POST', '/api/hr-desk/documents', { ...cert, basicAed: 0 })).status, 400)
    const issued = await call(hr, 'POST', '/api/hr-desk/documents', { ...cert, saveToFile: true })
    assert.equal(issued.status, 201, issued.body)
    const doc = issued.json.document
    assert.match(doc.referenceCode, /^HRD-\d{7}$/)
    assert.match(doc.executiveSummary, /AED 8,500\.00/)
    assert.equal(doc.subtitle, 'Test Bank')
    assert.ok(!doc.sections[0].kv.some((r: { label: string }) => r.label === 'Passport number'), 'a missing detail is left out, not made up')
    for (const who of [admin, owner]) assert.equal((await call(who, 'POST', '/api/hr-desk/documents', cert)).status, 201)
    const file2 = (await call(hr, 'GET', '/api/hr-desk/staff')).json.staff.find((s: { id: number }) => s.id === employeeId)
    assert.equal(file2.basicAed, 6000)
    assert.equal(file2.nationality, 'Testland')
    assert.deepEqual((await call(advisor, 'GET', `/api/hr-desk/me/documents/${issued.json.id}`)).json.document, doc, 'the person opens the copy that was issued')
    assert.equal((await call(other, 'GET', `/api/hr-desk/me/documents/${issued.json.id}`)).status, 404)
    const hrEmployee = (await call(hr, 'GET', '/api/hr-desk/me')).json.employee.id
    assert.equal((await call(hr, 'POST', '/api/hr-desk/documents', { ...cert, employeeId: hrEmployee })).status, 403, 'not for oneself')

    // ---- 6. Commission slip: amounts come from the records ----
    const kase = await call(owner, 'POST', '/api/e/mortgage_cases', { client_name: 'Slip Client', borrower_phone: '+971500000001', borrower_email: 'slip@example.ae', property_value_aed: 2000000, loan_amount_aed: 1600000 })
    assert.equal(kase.status, 201, kase.body)
    const com = await call(owner, 'POST', '/api/commissions', { loanAmountAed: 1600000, bankDsaPct: 1, advisorSplitPct: 50, advisor_id: advisor.id, mortgage_case_id: kase.json.id })
    assert.equal(com.status, 201, com.body)
    const period = { from: addDays(todayStr(), -5), to: todayStr() }
    const lines = (await call(hr, 'GET', `/api/hr-desk/commissions?employeeId=${employeeId}&from=${period.from}&to=${period.to}`)).json.lines
    assert.equal(lines.length, 1)
    assert.equal(lines[0].amountAed, 8000)
    const slip = { kind: 'Commission slip', employeeId, ...period, lineKeys: [lines[0].key], adjustments: [{ label: 'Bonus', amountAed: 500 }, { label: 'Advance', amountAed: -1000 }] }
    assert.equal((await call(advisor, 'POST', '/api/hr-desk/documents', slip)).status, 403)
    assert.equal((await call(hr, 'POST', '/api/hr-desk/documents', { ...slip, lineKeys: ['ledger:999'] })).status, 409, 'an unknown line is refused')
    const slipDoc = await call(hr, 'POST', '/api/hr-desk/documents', slip)
    assert.equal(slipDoc.status, 201, slipDoc.body)
    assert.match(slipDoc.json.document.executiveSummary, /Net commission: AED 7,500\.00/)

    // ---- 7. The register; cancelling hides the staff copy; nobody edits it through the records API ----
    const list = (await call(hr, 'GET', '/api/hr-desk/documents')).json.documents
    assert.equal(list.length, 4)
    assert.equal(list[0].amountAed, 7500)
    assert.equal((await call(hr, 'POST', `/api/hr-desk/documents/${issued.json.id}/cancel`, { reason: 'Wrong bank' })).status, 200)
    assert.equal((await call(hr, 'POST', `/api/hr-desk/documents/${issued.json.id}/cancel`, { reason: 'Wrong bank' })).status, 409)
    assert.equal((await call(advisor, 'GET', `/api/hr-desk/me/documents/${issued.json.id}`)).status, 404)
    assert.equal((await call(hr, 'POST', '/api/e/hr_documents', { kind: 'Salary certificate', employee_id: employeeId })).status, 403)
    assert.equal((await call(advisor, 'GET', '/api/e/hr_documents')).status, 403)

    await app.close()
  })
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
console.log('hr-desk: leave filing, alerts, decisions, salary certificates and commission slips OK')
