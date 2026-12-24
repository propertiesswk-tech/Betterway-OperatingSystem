// Amortization Sheet: the same results as the company's workbook "Amortization Betterway.xls", saved sheets that
// only their owner can open, and an Excel file whose formulas and figures agree with the page.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { amortSchedule, calcAmortSheet, defaultAmortSheet, normalizeAmortSheet, pmt } from '../src/shared/mortgage/amortization-sheet'

const near = (actual: number, expected: number, what: string, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} instead of ${expected}`)

// ---- 1. The figures stored in the workbook ----
const base = calcAmortSheet(defaultAmortSheet())
near(base.costs.loanAed, 848800, 'Calculation!E18')
near(base.costs.customerPaysAed, 230740, 'Calculation!F18')
near(base.costs.totalAed, 1096516, 'Calculation!C18')
const line = (key: string) => base.costs.lines.find(l => l.key === key)!
near(line('dld').total, 40500, 'Calculation!C10')
near(line('agent').bank!, 16400, 'Calculation!E11')
near(line('registration').total, 2122, 'Calculation!C12')
near(line('processing').total, 8488, 'Calculation!C13')
near(line('broker').total, 16976, 'Calculation!C17')

// month: total EMI, EMI, life insurance, interest, principal, balance (columns C to H)
const WORKBOOK: { interest: number; rows: Record<number, number[]> }[] = [
  {
    interest: 496132.298325131,
    rows: {
      1: [5211.696198791836, 4957.056198791835, 254.64, 3529.5933333333337, 1427.4628654585017, 847372.5371345415],
      36: [5195.598166129241, 4957.05619879183, 238.54196733741057, 3306.4567139268856, 1650.5994848649443, 793489.291639837],
      297: [4423.73932326295, 4418.47831503268, 5.26100823026249, 54.8021690652343, 4363.67614596745, 13173.0179549075],
      300: [4419.79972910821, 4418.47831503268, 1.32141407552379, 13.7647299533728, 4404.71358507931, 0],
    },
  },
  {
    interest: 490384.802675404,
    rows: {
      1: [4957.731378505639, 4858.704711838973, 99.02666666666667, 3388.1266666666666, 1470.5780451723062, 847329.4219548277],
      36: [4951.300560809371, 4858.70471183897, 92.5958489704006, 3168.100832630135, 1690.6038792088352, 791988.1015813678],
      297: [4412.16114152886, 4410.11906458031, 2.04207694855036, 54.6984896933131, 4355.42057488699, 13148.0961269732],
      300: [4410.63197562416, 4410.11906458031, 0.512911043855654, 13.738688674705, 4396.3803759056, 0],
    },
  },
  {
    interest: 538538.9298041138,
    rows: {
      1: [5461.946870190139, 5207.306870190138, 254.64, 3883.2599999999998, 1324.0468701901386, 847475.9531298098],
      36: [5446.90664761203, 5207.306870190138, 239.5997774218912, 3653.8966056838412, 1553.4102645062972, 797112.514475131],
      297: [4550.39323600377, 4544.98440332297, 5.40883268080035, 60.0981408977816, 4484.88626242519, 13544.5560069093],
      300: [4546.34336875918, 4544.98440332297, 1.35896543620953, 15.0996159578836, 4529.88478736509, 0],
    },
  },
]
WORKBOOK.forEach((expected, i) => {
  const b = base.banks[i]!
  assert.equal(b.rows.length, 300)
  near(b.totalInterestAed, expected.interest, `Bank ${i + 1} tenure interest`, 1e-5)
  near(b.firstEmiAed, expected.rows[1]![0]!, `Bank ${i + 1} EMI in "Calculation"`)
  for (const [month, figures] of Object.entries(expected.rows)) {
    const r = b.rows[Number(month) - 1]!
    ;[r.totalEmi, r.emi, r.lifeInsurance, r.interest, r.principal, r.balance].forEach((v, c) => near(v, figures[c]!, `Bank ${i + 1}, month ${month}, column ${'CDEFGH'[c]}`))
  }
})
assert.equal(base.banks[0]!.rows[35]!.ratePct, 4.99)
assert.equal(base.banks[0]!.rows[36]!.ratePct, 3.75, 'the variable rate starts in the month after the fixed period')

// ---- 2. Lump sums and edge cases ----
const b1 = defaultAmortSheet().banks[0]!
const plainRows = amortSchedule(848800, b1)
const withLump = amortSchedule(848800, { ...b1, lumpSums: { '12': 100000 } })
near(withLump[11]!.balance, plainRows[11]!.balance - 100000, 'the balance after a lump sum')
assert.equal(withLump[11]!.emi, plainRows[11]!.emi, 'the EMI of the same month stays')
near(withLump[12]!.emi, pmt(0.0499 / 12, 288, withLump[11]!.balance), 'the next EMI is worked out from the lower balance')
assert.ok(withLump[12]!.emi < plainRows[12]!.emi)
assert.equal(withLump.length, 300, 'the number of months stays')
near(withLump[299]!.balance, 0, 'the loan is paid at the end')
const paidOff = amortSchedule(848800, { ...b1, lumpSums: { '2': 9_000_000 } })
near(paidOff[1]!.lumpSum, plainRows[1]!.balance, 'a lump sum pays no more than what is owed')
assert.equal(paidOff[1]!.balance, 0)
assert.equal(paidOff[2]!.totalEmi, 0)
const noInterest = amortSchedule(120000, { ...b1, tenorMonths: 12, fixedRatePct: 0, lifeInsurancePct: 0 })
near(noInterest[0]!.emi, 10000, 'a rate of 0% divides the loan by the months')
assert.equal(noInterest.at(-1)!.balance, 0)

const cleaned = normalizeAmortSheet({ propertyValueAed: -5, bankPct: 'x', banks: [{ tenorMonths: 5000, fixedMonths: 0, lumpSums: { '3': 10, '0': 5, '999': 5, x: 5, '4': 'bad' } }], notes: ['a'] })
assert.equal(cleaned.propertyValueAed, 0)
assert.equal(cleaned.bankPct, 80)
assert.equal(cleaned.banks.length, 3)
assert.equal(cleaned.banks[0]!.tenorMonths, 360)
assert.deepEqual(cleaned.banks[0]!.lumpSums, { '3': 10 })
assert.deepEqual(normalizeAmortSheet(null), defaultAmortSheet())
assert.deepEqual(normalizeAmortSheet(defaultAmortSheet()), defaultAmortSheet())

// ---- 3. Saving, privacy and the Excel file ----
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayAmort2026!'
process.env.BW_SESSION_SECRET = 'bw-amort-session-secret-2026'
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-amort-'))
const { isPg, openDatabase, openPg, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp, COOKIE } = await import('../src/server/app')

const testDb = isPg ? openPg(`bw_test_amort_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'amort.db'))
try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, res.body)
      const raw = res.headers['set-cookie']
      const cookie = (Array.isArray(raw) ? raw : [String(raw)]).map(l => String(l).split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      return { cookie, 'x-bw-client': 'web' }
    }
    const a = await login('advisor1@betterwaymortgages.ae')
    const b = await login('advisor2@betterwaymortgages.ae')
    const call = (headers: Record<string, string>, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
      app.inject({ method, url: `/api/utilities/${url}`, headers, ...(payload ? { payload } : {}) })

    const sheet = defaultAmortSheet()
    sheet.propertyValueAed = 2_000_000
    sheet.dldBankPct = 0
    sheet.banks[0]!.name = '=Test Bank'
    sheet.banks[0]!.lumpSums = { '12': 50000 }
    assert.equal((await app.inject({ method: 'GET', url: '/api/utilities/amortization' })).statusCode, 401)
    const made = await call(a, 'POST', 'amortization', { title: 'Villa', sheet })
    assert.equal(made.statusCode, 201, made.body)
    const id = made.json().document.id
    assert.deepEqual((await call(a, 'GET', `amortization/${id}`)).json().document.sheet, sheet, 'a sheet opens as it was saved')
    sheet.bankPct = 75
    assert.equal((await call(a, 'PATCH', `amortization/${id}`, { title: 'Villa 2', sheet })).json().document.title, 'Villa 2')
    assert.equal((await call(a, 'GET', `amortization/${id}`)).json().document.sheet.bankPct, 75)
    assert.deepEqual((await call(b, 'GET', 'amortization')).json().sheets, [], 'nobody else sees it')
    assert.equal((await call(b, 'GET', `amortization/${id}`)).statusCode, 404)
    assert.equal((await call(b, 'PATCH', `amortization/${id}`, { title: 'x', sheet })).statusCode, 404)
    assert.equal((await call(b, 'DELETE', `amortization/${id}`)).statusCode, 404)

    const file = await call(a, 'POST', 'amortization-excel', { title: 'Villa', sheet })
    assert.equal(file.statusCode, 200, file.body)
    if (process.env.AMORT_XLSX_OUT) fs.writeFileSync(process.env.AMORT_XLSX_OUT, file.rawPayload)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(file.rawPayload as any)
    assert.deepEqual(wb.worksheets.map(w => w.name), ['Calculation', 'Bank 1', 'Bank 2', 'Bank 3'])
    const expected = calcAmortSheet(sheet)
    const calc = wb.getWorksheet('Calculation')!
    const ws = wb.getWorksheet('Bank 1')!
    near(Number(calc.getCell('C5').result), expected.costs.loanAed, 'loan in Excel')
    near(Number(calc.getCell('H21').result), expected.banks[0]!.totalInterestAed, 'interest in Excel')
    assert.equal(calc.getCell('D10').value, 0, 'a share of its own is a figure')
    assert.equal(calc.getCell('D11').value, 0.8)
    assert.equal(ws.getCell('D10').formula, 'IF(A10="","",-PMT(B10/12,COUNT(A10:$A$369),H9))', 'the EMI formula of the workbook')
    assert.equal(ws.getCell('I21').value, 50000)
    assert.equal(calc.getCell('B21').value, "'=Test Bank", 'a typed name never becomes a formula')

    assert.equal((await call(a, 'DELETE', `amortization/${id}`)).statusCode, 200)
    assert.deepEqual((await call(a, 'GET', 'amortization')).json().sheets, [])
    await app.close()
  })
  console.log('amortization-sheet: all checks passed')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
