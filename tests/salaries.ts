// Pay Salaries: one figure for each person and month on the attendance sheet, the salary list, the payslip, the bank
// file, the Excel sheet, the master workbook and the company statement; who may pay whom; nothing is paid twice.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'

type Row = Record<string, any>
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySalaries2026!'
process.env.BW_SESSION_SECRET = 'bw-salaries-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-salaries-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')
const { setSettings } = await import('../src/server/settings')
const { loadUser } = await import('../src/server/auth')
const { buildMasterBackupWorkbook } = await import('../src/server/domain/master-workbook')
const { BW_STAFF_ACCOUNTS } = await import('../src/shared/bw-staff-access')
const { salaryOf, bankSplit, nextPeriod } = await import('../src/shared/salary')
const { nowIso, todayStr } = await import('../src/server/util')

// ---- The calculation on its own ----
const parts = { basicAed: 6000, housingAed: 2000, transportAed: 1000, otherAed: 0 }
assert.deepEqual(salaryOf(parts, 26, 2.5, [{ amountAed: 500 }, { amountAed: -300 }]), { gross: 9000, dayPay: 346.15, attendance: 865.38, additions: 500, deductions: 300, net: 8334.62 })
assert.equal(salaryOf(parts, 26, 40).net, 0, 'days never cost more than the salary')
assert.deepEqual(bankSplit(salaryOf(parts, 26, 0, [{ amountAed: 10000 }, { amountAed: -9500 }])), { fixed: 0, variable: 9500 }, 'the two amounts in the bank file always add up to the pay')

const testDb = isPg ? openPg(`bw_test_sal_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'sal.db'))
try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    type Who = { id: number; headers: Record<string, string> }
    const login = async (email: string): Promise<Who> => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, res.body)
      const raw = res.headers['set-cookie']
      const cookie = (Array.isArray(raw) ? raw : [String(raw)]).map(l => String(l).split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      return { id: Number(JSON.parse(res.body).user.id), headers: { cookie, 'x-bw-client': 'web' } }
    }
    const call = async (who: Who, method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as 'GET', url, headers: who.headers, ...(payload ? { payload: payload as object } : {}) })
      let json: any = {}
      try { json = JSON.parse(res.body) } catch { /* a file */ }
      return { status: res.statusCode, json, body: res.body }
    }
    const byRole = (role: string) => BW_STAFF_ACCOUNTS.find(s => s.role === role)!.email
    const owner = await login('warda@betterwaymortgages.ae')
    const admin = await login('admin@betterwaymortgages.ae')
    const hr = await login(byRole('HR_MANAGER'))
    const manager = await login('manager@betterwaymortgages.ae')
    const a1 = await login('advisor1@betterwaymortgages.ae')
    const a2 = await login('advisor2@betterwaymortgages.ae')

    const today = todayStr()
    const month = nextPeriod(today.slice(0, 7), -1)
    const dates = Array.from({ length: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
    const work = dates.filter(d => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0)
    const emp = (u: Who) => Number(q.val(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, u.id))
    // Only these people are on the payroll in this test.
    q.run(`UPDATE employees SET basic_salary = 0, housing_allowance = 0, transport_allowance = 0, other_allowance = 0`)
    const setPay = (u: Who, basic: number, housing: number, transport: number, other = 0) =>
      q.run(`UPDATE employees SET basic_salary = ?, housing_allowance = ?, transport_allowance = ?, other_allowance = ?, join_date = '2020-01-01', status = 'Active' WHERE id = ?`, basic * 100, housing * 100, transport * 100, other * 100, emp(u))
    setPay(a1, 6000, 2000, 1000)
    setPay(a2, 5000, 1000, 0, 777)
    setPay(manager, 12000, 4000, 2000)
    setPay(hr, 9000, 0, 0)
    setPay(admin, 8000, 0, 0)
    setPay(owner, 30000, 0, 0)
    const attend = (u: Who, date: string, status = 'Present', checkIn: string | null = `${date}T09:00`) =>
      q.insert(`INSERT INTO attendance(employee_id, att_date, status, check_in, version, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)`, emp(u), date, status, checkIn, nowIso(), nowIso())
    // Advisor 1: two days absent and one half day. Advisor 2 never checks in. The manager joined after six working days.
    for (const [i, d] of work.entries()) {
      if (i === 3 || i === 4) continue
      attend(a1, d, i === 5 ? 'Half day' : 'Present')
      attend(hr, d)
      if (i >= 6) attend(manager, d)
    }
    q.run(`DELETE FROM attendance WHERE employee_id = ?`, emp(hr))
    q.run(`UPDATE employees SET join_date = ? WHERE id = ?`, work[6], emp(manager))

    const list = async (u: Who, m = month) => (await call(u, 'GET', `/api/v1/salaries?month=${m}`)).json as Row
    const row = async (u: Who, who: Who, m = month): Promise<Row> => (await list(u, m)).rows.find((r: Row) => r.employeeId === emp(who))
    const sheet = async (u: Who, who: Who): Promise<Row> => (await call(u, 'GET', `/api/v1/attendance/month?month=${month}`)).json.rows.find((r: Row) => r.employeeId === emp(who))
    const act = (u: Who, what: string, body: Row, m = month) => call(u, 'POST', `/api/v1/salaries/${m}/${what}`, body)
    const lines = (u: Who, who: Who, body: Row, m = month) => call(u, 'PUT', `/api/v1/salaries/${m}/${emp(who)}`, body)
    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

    // ---- 1. The figures follow the attendance sheet ----
    const first = await list(hr)
    assert.equal(first.canPay, true)
    const mine = await row(hr, a1)
    assert.equal(mine.gross, 9000)
    assert.equal(mine.workingDays, work.length)
    assert.equal(mine.daysNotPaid, 2.5, mine.daysWhy)
    assert.equal(mine.daysWhy, '2 absent, 1 half day')
    assert.equal(mine.net, r2(9000 - r2((9000 / work.length) * 2.5)))
    const silent = await row(hr, a2)
    assert.equal(silent.net, 6777, 'someone who never checks in loses nothing until HR marks the days')
    assert.ok(silent.check.some((c: string) => c.startsWith('No check-in')))
    const joined = await row(hr, manager)
    assert.deepEqual([joined.daysNotPaid, joined.net], [6, r2(18000 - r2((18000 / work.length) * 6))], 'days before joining are not paid')
    assert.equal((await row(hr, admin)).net, 8000, 'attendance is not kept for the office admin, so nothing is taken off')
    for (const who of [a1, a2, manager]) {
      const s = await sheet(hr, who)
      const r = await row(hr, who)
      assert.deepEqual([s.gross, s.deduction, s.added, s.takenOff, s.net], [r.gross, r.attendance, r.additions, r.deductions, r.net], 'the sheet shows what is paid')
    }

    // ---- 2. Who sees and who pays ----
    assert.equal((await call(a1, 'GET', `/api/v1/salaries?month=${month}`)).status, 403)
    assert.equal((await call(manager, 'GET', `/api/v1/salaries?month=${month}`)).status, 403)
    assert.equal((await list(admin)).canPay, false, 'the office admin looks, HR and the Owners pay')
    assert.equal((await act(admin, 'approve', { employeeIds: [emp(a1)] })).status, 403)
    assert.equal((await act(hr, 'approve', { employeeIds: [emp(hr)] })).status, 403, 'HR never pays their own salary')
    assert.equal((await act(hr, 'approve', { employeeIds: [emp(owner)] })).status, 403, 'HR never pays an Owner')
    assert.equal((await act(hr, 'approve', { employeeIds: [emp(a1), emp(hr)] })).status, 403)
    assert.equal((await row(hr, a1)).status, 'To check', 'nothing is approved when one person in the list is not allowed')

    // ---- 3. Added and taken off ----
    assert.equal((await lines(hr, a1, { lines: [{ label: 'Overtime', amountAed: 450.5 }, { label: 'Salary advance', amountAed: -1000 }], method: 'Bank salary file (WPS)', note: 'Two Saturdays' })).status, 200)
    const changed = await row(hr, a1)
    assert.equal(changed.net, r2(mine.net + 450.5 - 1000))
    assert.equal((await sheet(hr, a1)).net, changed.net)
    assert.equal((await sheet(a1, a1)).net, mine.net, 'the person does not see what HR is still preparing')
    assert.equal((await sheet(manager, a1))?.net ?? 0, 0, 'a manager sees no salary')
    await lines(hr, a2, { lines: [{ label: 'Loan repayment', amountAed: -9000 }] })
    assert.equal((await act(hr, 'approve', { employeeIds: [emp(a2)] })).status, 400, 'a salary is never below zero')
    await lines(hr, a2, { lines: [] })

    // An approved commission goes into a salary once, and only an Owner puts it there.
    const commission = (share: number) =>
      q.insert(`INSERT INTO agent_commissions(commission_no, advisor_id, status, gross_commission, advisor_share, version, created_at, updated_at) VALUES (?, ?, 'Approved', ?, ?, 1, ?, ?)`, `COM-T${share}`, a2.id, share * 200, share * 100, nowIso(), nowIso())
    const com = Number(commission(2500))
    assert.deepEqual((await row(hr, a2)).commissions, [])
    assert.equal((await row(owner, a2)).commissions[0].amountAed, 2500)
    await lines(hr, a2, { lines: [], commissionIds: [com] })
    assert.equal((await row(hr, a2)).net, 6777)
    assert.equal((await lines(owner, a2, { lines: [], commissionIds: [com] })).status, 200)
    assert.equal((await row(hr, a2)).net, 9277)
    await lines(hr, a2, { lines: [{ label: 'Bonus', amountAed: 100 }] })
    assert.equal((await row(hr, a2)).net, 9377, 'HR changes their own lines and the commission stays')

    // ---- 4. Approve, change attendance, approve again ----
    assert.equal((await act(hr, 'pay', { employeeIds: [emp(a1)], paidOn: today })).status, 400, 'approve before paying')
    const three = [emp(a1), emp(a2), emp(manager)]
    const approved = await act(hr, 'approve', { employeeIds: three })
    assert.equal(approved.json.approved, 3, approved.body)
    assert.equal((await act(hr, 'approve', { employeeIds: [emp(a1)] })).status, 409)
    assert.equal((await lines(hr, a1, { lines: [] })).status, 409, 'an approved salary cannot be changed')
    q.run(`UPDATE employees SET basic_salary = 999900 WHERE id = ?`, emp(a1))
    assert.equal((await row(hr, a1)).net, changed.net, 'a new salary on the staff file does not change an approved month')
    assert.equal((await sheet(hr, a1)).net, changed.net)
    q.run(`UPDATE employees SET basic_salary = 600000 WHERE id = ?`, emp(a1))
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND title LIKE 'Salaries of % approved'`, owner.id)), 1, 'the Owners are told')
    assert.equal((await call(hr, 'POST', '/api/v1/attendance/month/mark', { date: work[3], employeeId: emp(a1), status: 'Present', reason: 'Was at the bank' })).status, 200)
    assert.equal((await act(hr, 'pay', { employeeIds: [emp(a1)], paidOn: today })).status, 409, 'an amount that no longer fits the sheet is not paid')
    assert.equal((await act(hr, 'reopen', { employeeId: emp(a1) })).status, 200)
    const again = await row(hr, a1)
    assert.deepEqual([again.status, again.daysNotPaid], ['To check', 1.5])
    await act(hr, 'approve', { employeeIds: [emp(a1)] })

    // ---- 5. The bank file has the amounts on the payslips ----
    setSettings({ wps_employer_id: '1234567890123', hr_wps_bank_routing: '026100101' })
    const noBank = await call(hr, 'GET', `/api/v1/salaries/${month}/bank-file`)
    assert.equal(noBank.status, 400)
    assert.match(noBank.body, /IBAN/)
    for (const [i, w] of [a1, a2, manager].entries()) q.run(`UPDATE employees SET mol_person_id = ?, bank_routing_code = '033100000', bank_iban = 'AE070331234567890123456' WHERE id = ?`, `1000000000000${i}`, emp(w))
    const file = await call(hr, 'GET', `/api/v1/salaries/${month}/bank-file`)
    assert.equal(file.status, 200, file.body)
    assert.equal((await call(hr, 'GET', `/api/hr/wps/sif?month=${month}`)).body.split('\n')[0], file.body.split('\n')[0], 'the old address gives the same file')
    const money = file.body.trim().split('\n').filter(l => l.startsWith('EDR')).map(l => l.split(','))
    assert.equal(money.length, 3)
    for (const w of [a1, a2, manager]) {
      const r = await row(hr, w)
      const e = money.find(m => m[1] === String(q.val(`SELECT mol_person_id FROM employees WHERE id = ?`, emp(w))))!
      assert.equal(r2(Number(e[7]) + Number(e[8])), r.net, 'the bank pays what the payslip says')
      assert.equal(Number(e[9]), Math.round(r.daysNotPaid))
      assert.equal(Number(e[6]) + Number(e[9]), dates.length)
    }
    const listed = (await list(hr)).rows.filter((r: Row) => three.includes(r.employeeId))
    const total = r2(listed.reduce((s: number, r: Row) => s + r.net, 0))
    assert.ok(file.body.includes(`,${total.toFixed(2)},AED`), 'the file total')

    // ---- 6. Paid once, with a payslip ----
    const statement = async () => (await call(owner, 'GET', '/api/finance/statements')).json
    const before = await statement()
    assert.equal((await act(hr, 'pay', { employeeIds: three, paidOn: '2999-01-01' })).status, 400)
    const [one, two] = await Promise.all([act(hr, 'pay', { employeeIds: three, paidOn: today, reference: 'BATCH-1' }), act(owner, 'pay', { employeeIds: three, paidOn: today, reference: 'BATCH-2' })])
    assert.deepEqual([one.status, two.status].sort(), [200, 409], 'two people pay at once: only one counts')
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM hr_documents WHERE kind = 'Payslip'`)), 3)
    assert.equal(String(q.val(`SELECT status FROM agent_commissions WHERE id = ?`, com)), 'Paid')
    const paid = await row(hr, a2)
    const slips = (await call(a2, 'GET', '/api/hr-desk/me')).json.documents.filter((d: Row) => d.kind === 'Payslip')
    assert.deepEqual([slips.length, slips[0].amountAed], [1, paid.net])
    const slip = (await call(a2, 'GET', `/api/hr-desk/me/documents/${slips[0].id}`)).json.document
    assert.deepEqual(slip.csvExport.rows.at(-1), ['Paid to you', paid.net])
    assert.equal(r2(slip.csvExport.rows.slice(0, -1).reduce((s: number, r: Row) => s + r[1], 0)), paid.net, 'the lines on the payslip add up')
    assert.equal((await call(a1, 'GET', `/api/hr-desk/me/documents/${slips[0].id}`)).status, 404, 'nobody opens the payslip of someone else')
    assert.equal((await call(hr, 'POST', `/api/hr-desk/documents/${slips[0].id}/cancel`, { reason: 'mistake' })).status, 400, 'a payslip follows the payment')
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND title LIKE 'Your salary for %'`, a2.id)), 1)
    const after = await statement()
    assert.equal(r2(after.pnl.operatingCostsPreVatAed - before.pnl.operatingCostsPreVatAed), total, 'the company statement counts the salaries once')
    assert.equal(r2(before.cashflow.netCashflowAed - after.cashflow.netCashflowAed), total)
    assert.equal((await sheet(a1, a1)).net, (await row(hr, a1)).net, 'the person sees the paid amount on their own sheet')
    const csv = (await call(hr, 'GET', `/api/v1/salaries/${month}/sheet`)).body
    assert.ok(csv.includes(`,${paid.net},Paid,`), csv)
    const book = new ExcelJS.Workbook()
    await book.xlsx.load((await buildMasterBackupWorkbook(loadUser(owner.id)!)).buffer as any)
    const lines17: unknown[][] = []
    book.getWorksheet('17_Expenses_HR_Payroll')!.eachRow(r => lines17.push((r.values as unknown[]).slice(1)))
    assert.ok(lines17.some(r => r[0] === 'Salary paid' && r[1] === month && Number(r[3]) === paid.net), 'the workbook has the paid amount')
    assert.ok(lines17.some(r => r[0] === 'Monthly salary' && Number(r[3]) === 6777), 'the workbook has the whole monthly salary')

    // ---- 7. Attendance corrected after paying: the difference goes into the next open month ----
    assert.equal((await call(hr, 'POST', '/api/v1/attendance/month/mark', { date: work[4], employeeId: emp(a1), status: 'Present' })).status, 200)
    const late = await row(hr, a1)
    assert.equal(late.status, 'Paid')
    assert.equal(late.changedAed, r2(r2((9000 / work.length) * 0.5) - r2((9000 / work.length) * 1.5)))
    assert.equal((await sheet(hr, a1)).net, late.net, 'the sheet keeps the paid amount and shows the difference')
    const carried = await act(hr, 'carry', { employeeId: emp(a1) })
    assert.equal(carried.json.to, nextPeriod(month), carried.body)
    assert.equal((await row(hr, a1)).changedAed, 0)
    assert.equal((await act(hr, 'carry', { employeeId: emp(a1) })).status, 400, 'only once')
    assert.equal((await row(hr, a1, nextPeriod(month))).lines[0].amountAed, r2(-late.changedAed))

    // ---- 8. A payment recorded by mistake ----
    assert.equal((await act(hr, 'reopen', { employeeId: emp(a2), reason: 'wrong person' })).status, 403, 'only an Owner takes a payment back')
    assert.equal((await act(owner, 'reopen', { employeeId: emp(a2) })).status, 400, 'with a reason')
    assert.equal((await act(owner, 'reopen', { employeeId: emp(a2), reason: 'Bank returned it' })).status, 200)
    assert.equal(String(q.val(`SELECT status FROM agent_commissions WHERE id = ?`, com)), 'Approved')
    assert.equal((await call(a2, 'GET', '/api/hr-desk/me')).json.documents.filter((d: Row) => d.kind === 'Payslip').length, 0)
    assert.equal((await act(owner, 'reopen', { employeeId: emp(a1), reason: 'Bank returned it' })).status, 200)
    assert.deepEqual((await row(hr, a1, nextPeriod(month))).lines, [], 'the correction leaves the next month again, because this month is open')

    // ---- 9. Someone who leaves is paid up to the last day; HR and the Owner are paid by an Owner ----
    q.run(`UPDATE employees SET status = 'Resigned', last_day = ? WHERE id = ?`, work[9], emp(a2))
    const leaver = await row(hr, a2)
    assert.equal(leaver.daysNotPaid, work.length - 10)
    assert.ok(!(await row(hr, a2, nextPeriod(month))), 'not on the list of the next month')
    assert.equal((await act(owner, 'approve', { employeeIds: [emp(hr), emp(owner)] })).json.approved, 2)
    assert.equal((await act(owner, 'pay', { employeeIds: [emp(hr), emp(owner)], paidOn: today })).json.paid, 2)
    const pages = await call(hr, 'GET', '/api/e/payslips')
    assert.ok([200, 404].includes(pages.status))
    assert.ok((await call(hr, 'POST', '/api/e/payslips', { employee_id: emp(a1), period: month, basic: 1 })).status >= 400, 'a payslip is never typed in by hand')
    await app.close()
  })
  console.log('salaries: all checks passed')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
