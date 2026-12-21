import assert from 'node:assert/strict'
import { analyzeStatement, findAmounts, findDate, normalizeDigits, parseStatementText } from '../src/shared/mortgage/statement-analysis'
import { matchStatementRequirements, statementHolder, type StatementRequirements } from '../src/shared/mortgage/statement-requirements'

assert.equal(normalizeDigits('١٢٬٥٠٠٫٧٥'), '12,500.75')
assert.equal(findDate('03/02/2026 POS PURCHASE')?.iso, '2026-02-03')
assert.equal(findDate('٠٥ مارس ٢٠٢٦'.replace(/./g, (c) => c) && normalizeDigits('٠٥ مارس ٢٠٢٦'))?.iso, '2026-03-05')
assert.equal(findDate('12-Jan-26 SALARY')?.iso, '2026-01-12')
assert.deepEqual(findAmounts('REF 123456789012 1,250.00 18,400.50').map((a) => a.value), [1250, 18400.5])
assert.deepEqual(findAmounts('1.250,00 18.400,50').map((a) => a.value), [1250, 18400.5])

// English statement, oldest first, one amount column + balance: debit/credit from the balance only.
const en = `Emirates Bank Statement  Account No 1234567890 AED
Opening Balance 10,000.00
01/04/2026 SALARY ACME LLC WPS 25,000.00 35,000.00
05/04/2026 DEWA BILL 1,000.00 34,000.00
10/04/2026 TRANSFER FROM OWN ACCOUNT 5,000.00 39,000.00
15/04/2026 PERSONAL LOAN EMI 3,000.00 36,000.00
02/05/2026 SALARY ACME LLC WPS 25,000.00 61,000.00
15/05/2026 PERSONAL LOAN EMI 3,000.00 58,000.00
20/05/2026 CHQ RETURNED UNPAID 2,000.00 56,000.00
01/06/2026 SALARY ACME LLC WPS 25,000.00 81,000.00
15/06/2026 PERSONAL LOAN EMI 3,000.00 78,000.00`
const p = parseStatementText(en)
assert.equal(p.openingBalance, 10000)
assert.equal(p.transactions.length, 9)
assert.equal(p.transactions[0]!.credit, 25000)
assert.equal(p.transactions[1]!.debit, 1000)
assert.ok(p.transactions[2]!.flags.includes('own_transfer') && p.transactions[2]!.excluded)
assert.ok(p.transactions[6]!.flags.includes('returned_cheque'))
const a = analyzeStatement(p.transactions, { openingBalance: p.openingBalance })
assert.equal(a.months.length, 3)
assert.equal(a.months[0]!.credits, 25000) // own transfer left out
assert.equal(a.months[0]!.creditsAll, 30000)
assert.equal(a.totalCredits, 75000)
assert.equal(a.avgMonthlyCredits, 25000)
assert.ok(a.months.every((m) => m.balanceMatches === true))
assert.equal(a.regularDebits[0]?.amount, 3000)
assert.equal(a.checks.find((c) => c.key === 'returned_cheques')!.ok, false)
// April average daily balance: 10k on no day (salary 1st) -> 35k d1-4, 34k d5-9, 39k d10-14, 36k d15-30
const aprAvg = (35000 * 4 + 34000 * 5 + 39000 * 5 + 36000 * 16) / 30
assert.equal(a.months[0]!.avgDailyBalance, Math.round(aprAvg * 100) / 100)

// Arabic statement with Arabic-Indic digits, newest first, debit/credit/balance columns.
const ar = `كشف حساب
١٥/٠٢/٢٠٢٦ سحب صراف آلي ٥٠٠٫٠٠ ٠٫٠٠ ٩٬٥٠٠٫٠٠
٠١/٠٢/٢٠٢٦ راتب شهر فبراير ٠٫٠٠ ٨٬٠٠٠٫٠٠ ١٠٬٠٠٠٫٠٠
١٠/٠١/٢٠٢٦ رسوم ١٠٠٫٠٠ ٠٫٠٠ ٢٬٠٠٠٫٠٠`
const q = parseStatementText(ar)
assert.equal(q.transactions.length, 3)
assert.equal(q.transactions[0]!.date, '2026-01-10')
assert.equal(q.transactions[1]!.credit, 8000)
assert.equal(q.transactions[2]!.debit, 500)
assert.ok(q.transactions[1]!.flags.includes('salary'))

// ---- Does the statement match the case?
const build = (rows: Array<[string, string, number]>, opening = 50000, header = 'Account holder: MR SAMPLE CLIENT NAME') => {
  let bal = opening
  const out = [header, `Opening Balance ${opening.toFixed(2)}`]
  for (const [d, desc, amt] of rows) {
    bal += amt
    out.push(`${d} ${desc} ${Math.abs(amt).toFixed(2)} ${bal.toFixed(2)}`)
  }
  return out.join('\n')
}
const months6 = ['06', '07', '08', '09', '10', '11']
const baseReq: StatementRequirements = {
  clientName: 'Sample Client Name', coBorrowerName: '', employmentProfile: 'salaried', residency: 'expat_resident',
  declaredIncomeAed: 25000, employerName: 'Acme Trading LLC', salaryBank: 'ENBD', declaredEmisAed: 0, creditCardLimitsAed: 30000,
  propertyValueAed: 1500000, loanAmountAed: 1200000, tenorYears: 25, ratePct: null, transactionType: 'Resale Purchase (Secondary)',
  downPaymentAvailableAed: 400000,
}
const today = new Date('2026-12-10T10:00:00Z')
const run = (text: string, req: Partial<StatementRequirements> = {}, bankName = 'Emirates NBD') => {
  const parsed = parseStatementText(text)
  const r = { ...baseReq, ...req }
  return matchStatementRequirements(
    [{ label: bankName, bankName, transactions: parsed.transactions, openingBalance: parsed.openingBalance, currency: parsed.currency, holder: statementHolder(text, r.clientName, r.coBorrowerName) }],
    r,
    { today },
  )
}
const status = (m: ReturnType<typeof run>, key: string) => m.checks.find((c) => c.key === key)?.status

assert.equal(statementHolder('Name: SAMPLE CLIENT NAME', 'Sample Client Name'), 'client')
assert.equal(statementHolder('Name: OTHER PERSON NAME', 'Sample Client Name', 'Other Person Name'), 'co_borrower')
assert.equal(statementHolder('Pasted lines only', 'Sample Client Name'), 'not_found')

// A clean salaried statement: salary from the declared employer every month, nothing to flag.
const clean = run(build(months6.flatMap((m) => [[`01/${m}/2026`, 'SALARY ACME TRADING LLC WPS', 25000], [`10/${m}/2026`, 'DEWA', -900]] as Array<[string, string, number]>)), {}, 'ENBD')
assert.equal(clean.failed, 0, JSON.stringify(clean.checks.filter((c) => c.status !== 'pass')))
assert.equal(status(clean, 'salary_each_month'), 'pass')
assert.equal(status(clean, 'salary_amount'), 'pass')
assert.equal(status(clean, 'employer_on_salary'), 'pass')
assert.equal(status(clean, 'salary_bank'), 'pass')
assert.equal(status(clean, 'account_holder'), 'pass')
assert.equal(clean.averageSalaryAed, 25000)
assert.ok(clean.dbrPct! > 0 && clean.dbrPct! <= 50, `DBR ${clean.dbrPct}`)

// Lower salary than declared, an undeclared loan EMI, a returned cheque, a large unexplained credit.
const messy = run(
  build([
    ...months6.flatMap((m, i) => [
      [`01/${m}/2026`, 'IPP TRANSFER ACME TRADING LLC', i === 3 ? 18000 : 22000],
      [`05/${m}/2026`, 'PERSONAL LOAN EMI', -3000],
      [`10/${m}/2026`, 'RENT PAYMENT LANDLORD', -6000],
    ] as Array<[string, string, number]>),
    ['20/09/2026', 'TRANSFER FROM FRIEND', 60000],
    ['25/11/2026', 'CHQ RETURNED UNPAID', -1500],
  ]),
)
assert.equal(status(messy, 'salary_each_month'), 'pass', 'salary found by the employer name, without the word salary')
assert.equal(status(messy, 'salary_amount'), 'check', 'about 15% below the declared income')
assert.equal(status(messy, 'existing_debts'), 'check', 'loan EMI not declared')
assert.ok(messy.checks.find((c) => c.key === 'existing_debts')!.found.includes('3,000'))
assert.ok(!messy.checks.find((c) => c.key === 'existing_debts')!.found.includes('landlord 6'), 'rent is not counted as a loan')
assert.equal(status(messy, 'dbr'), 'fail')
assert.equal(status(messy, 'returned_cheques'), 'fail')
assert.equal(status(messy, 'large_credits'), 'check')
assert.equal(status(messy, 'down_payment_funds'), 'check')
assert.equal(status(messy, 'salary_bank'), 'pass', 'ENBD and Emirates NBD are the same bank')

// Salary missing in two months, and a pasted statement without the client's name.
const gaps = run(
  build(['06', '07', '08', '09'].map((m) => [`01/${m}/2026`, 'SALARY ACME TRADING LLC', 25000] as [string, string, number]).concat([['15/10/2026', 'POS', -100], ['20/11/2026', 'POS', -100]]), 50000, 'Statement'),
  {},
  'ENBD',
)
assert.equal(status(gaps, 'salary_each_month'), 'fail')
assert.equal(status(gaps, 'account_holder'), 'check')

// No salary word and no employer: the repeating credit is the salary. The month not yet paid is not "missing".
const recurring = run(
  build([...months6.map((m) => [`28/${m}/2026`, 'INWARD TT GLOBEX', 30000] as [string, string, number]), ['05/12/2026', 'DEWA', -500]]),
  { employerName: '', declaredIncomeAed: 30000, salaryBank: '' },
)
assert.ok(recurring.checks.find((c) => c.key === 'salary_each_month')!.found.includes('repeats every month'))
assert.ok(recurring.salaryByMonth.some((m) => m.notYetDue), "December's salary is not due yet on the 5th")
assert.equal(status(recurring, 'salary_each_month'), 'pass')

// Self-employed: 12 months needed; turnover × 12% margin against the declared income.
const seRows = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(
  (mk) => [`10/${mk.slice(5)}/${mk.slice(0, 4)}`, 'CLIENT PAYMENT INV', 200000] as [string, string, number],
)
const se = run(build(seRows), { employmentProfile: 'self_employed_full', declaredIncomeAed: 20000, employerName: '', salaryBank: '' })
assert.equal(se.monthsRequired, 12)
assert.equal(se.statementIncomeAed, 24000, '200,000 a month × 12% margin')
assert.equal(status(se, 'turnover_supports_income'), 'pass')
assert.equal(status(se, 'months_covered'), 'pass')
assert.equal(se.checks.some((c) => c.key === 'salary_each_month'), false)
const seShort = run(build(seRows.slice(-6)), { employmentProfile: 'self_employed_full', declaredIncomeAed: 40000 })
assert.equal(status(seShort, 'months_covered'), 'fail', 'six months is not enough when self-employed')
assert.equal(status(seShort, 'turnover_supports_income'), 'fail')

console.log('statement-analysis: all checks passed')
