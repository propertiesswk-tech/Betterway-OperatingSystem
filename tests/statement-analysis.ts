import assert from 'node:assert/strict'
import {
  analyzeStatement,
  defaultStatementPeriod,
  findAmounts,
  findDate,
  lineType,
  normalizeDigits,
  parseStatementPeriod,
  parseStatementText,
  sumMoney,
  withLineType,
  type StatementTxn,
} from '../src/shared/mortgage/statement-analysis'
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

// ================================================================ exact figures, worked out by hand

// ---- Money adds up in fils: 0.10 + 0.20 is 0.30, not 0.30000000000000004.
assert.equal(sumMoney([0.1, 0.2]), 0.3)
assert.equal(sumMoney([1000.1, 2000.2, 3000.3]), 6000.6)

// ---- The statement period, printed in different ways.
assert.deepEqual(parseStatementPeriod('Statement Period 18/06/2026 to 18/12/2026'), { from: '2026-06-18', to: '2026-12-18' })
assert.deepEqual(parseStatementPeriod('From 01-Jun-2026 To 30-Nov-2026'), { from: '2026-06-01', to: '2026-11-30' })
assert.deepEqual(parseStatementPeriod('كشف حساب للفترة من ٠١/٠٦/٢٠٢٦ إلى ٣٠/١١/٢٠٢٦'), { from: '2026-06-01', to: '2026-11-30' })
assert.deepEqual(parseStatementPeriod('01/06/2026 - 31/08/2026'), { from: '2026-06-01', to: '2026-08-31' })
assert.deepEqual(
  parseStatementPeriod('Period: 01/06/2026 - 30/06/2026\n01/06/2026 SALARY 100.00 200.00\nPeriod: 01/07/2026 - 31/07/2026'),
  { from: '2026-06-01', to: '2026-07-31' },
  'monthly statements joined into one: the whole span',
)
assert.equal(parseStatementPeriod('01/06/2026 03/06/2026 TRANSFER FROM ABC 500.00 1,500.00'), null, 'posting and value date of a line are not a period')
assert.equal(parseStatementPeriod('Opening Balance 10,000.00\n01/04/2026 SALARY 25,000.00 35,000.00'), null)
// Not printed: from the 1st of the first month to the end of the last month, never after the day it was added.
assert.deepEqual(defaultStatementPeriod(['2026-07-03', '2026-11-28']), { from: '2026-07-01', to: '2026-11-30' })
assert.deepEqual(defaultStatementPeriod(['2026-07-03', '2026-12-17'], '2026-12-22'), { from: '2026-07-01', to: '2026-12-22' })

// ---- A statement that starts and ends mid-month (18 Jun – 18 Dec): the part months are shown, not averaged.
const mid = parseStatementText(`Statement Period 18/06/2026 to 18/12/2026
Opening Balance 1,000.00
25/06/2026 SALARY ACME TRADING LLC 10,000.00 11,000.00
25/07/2026 SALARY ACME TRADING LLC 10,000.00 21,000.00
25/08/2026 SALARY ACME TRADING LLC 10,000.00 31,000.00
25/09/2026 SALARY ACME TRADING LLC 10,000.00 41,000.00
25/10/2026 SALARY ACME TRADING LLC 10,000.00 51,000.00
25/11/2026 SALARY ACME TRADING LLC 10,000.00 61,000.00
10/12/2026 DEWA 1,000.00 60,000.00`)
assert.deepEqual(mid.period, { from: '2026-06-18', to: '2026-12-18' })
const ma = analyzeStatement(mid.transactions, { openingBalance: mid.openingBalance, period: mid.period, window: 6, today })
assert.deepEqual(
  ma.months.map((m) => [m.label, m.daysCovered, m.partial, m.inAverage]),
  [["Jun'26", 13, true, false], ["Jul'26", 31, false, true], ["Aug'26", 31, false, true], ["Sep'26", 30, false, true], ["Oct'26", 31, false, true], ["Nov'26", 30, false, true], ["Dec'26", 18, true, false]],
)
assert.equal(ma.totalCredits, 60000)
assert.equal(ma.averageMonths, 5)
assert.equal(ma.averageCredits, 50000)
assert.equal(ma.avgMonthlyCredits, 10000, 'not 60,000 ÷ 7 = 8,571.43: the part months are left out')
// Daily balances only inside the period: June is 18–30 (7 days at 1,000, 6 at 11,000) ÷ 13.
assert.equal(ma.months[0]!.avgDailyBalance, 5615.38) // 73,000 ÷ 13
assert.equal(ma.months[1]!.avgDailyBalance, 13258.06) // (24 × 11,000 + 7 × 21,000) ÷ 31 = 411,000 ÷ 31
assert.equal(ma.months[3]!.avgDailyBalance, 33000) // (24 × 31,000 + 6 × 41,000) ÷ 30
assert.equal(ma.months[6]!.avgDailyBalance, 60500) // (9 × 61,000 + 9 × 60,000) ÷ 18, not ÷ 31
assert.equal(ma.avgBalance, 33154.84) // (13,258.06 + 23,258.06 + 33,000 + 43,258.06 + 53,000) ÷ 5
assert.equal(ma.balanceKnown, true)
assert.equal(ma.closingBalance, 60000)
assert.equal(ma.lineIssues.length, 0)
assert.ok(ma.months.every((m) => m.balanceMatches === true))
assert.ok(ma.notes.some((n) => /Part months Jun'26 \(13 of 30 days\), Dec'26 \(18 of 31 days\)/.test(n)), ma.notes.join(' | '))
const midMatch = matchStatementRequirements(
  [{ label: 'ENBD', bankName: 'ENBD', transactions: mid.transactions, openingBalance: mid.openingBalance, currency: 'AED', holder: 'client', period: mid.period }],
  { ...baseReq, declaredIncomeAed: 10000, employerName: 'Acme Trading LLC' },
  { today },
)
assert.equal(midMatch.checks.find((c) => c.key === 'months_covered')!.status, 'fail', 'five full months: the part months do not count')
assert.match(midMatch.checks.find((c) => c.key === 'months_covered')!.found, /Jul'26 – Nov'26 \(5 full months\); part months Jun'26 13\/30 days, Dec'26 18\/31 days/)
assert.equal(midMatch.salaryByMonth.find((m) => m.month === '2026-12')!.notYetDue, true, 'the statement ends on the 18th, salary comes on the 25th')
assert.equal(status(midMatch, 'salary_each_month'), 'pass')
assert.equal(midMatch.averageSalaryAed, 10000)
assert.match(midMatch.checks.find((c) => c.key === 'statement_recent')!.found, /18 Dec 2026/)

// ---- Every line is checked against the printed balance; the opening balance is worked back when not printed.
const T = (id: string, date: string, credit: number, debit: number, balance: number | null, description = 'LINE'): StatementTxn => ({ id, date, description, credit, debit, balance, flags: [], excluded: false })
const misread = analyzeStatement(
  [T('a', '2026-07-01', 100, 0, null), T('b', '2026-07-02', 0, 50, 1050), T('c', '2026-07-03', 200, 0, 1300), T('d', '2026-07-04', 0, 100, 1200)],
  { period: { from: '2026-07-01', to: '2026-07-31' }, today },
)
assert.equal(misread.openingBalance, 1000, '1,050 − (100 − 50)')
assert.equal(misread.lineIssues.length, 1)
assert.deepEqual(misread.lineIssues[0], { id: 'c', date: '2026-07-03', description: 'LINE', expected: 1250, printed: 1300, difference: 50 })
assert.equal(misread.checks.find((c) => c.key === 'balance_match')!.ok, false)
assert.match(misread.checks.find((c) => c.key === 'balance_match')!.detail, /= 1,250\.00, statement shows 1,300\.00/)
// A one-fils difference is a difference (it used to pass anything under AED 1).
const fils = analyzeStatement([T('a', '2026-07-01', 100, 0, 1100.01)], { openingBalance: 1000, period: { from: '2026-07-01', to: '2026-07-31' }, today })
assert.equal(fils.lineIssues.length, 1)
assert.equal(fils.months[0]!.balanceMatches, false)
// The running balance is checked in the order the bank printed the lines (here sorted by another date column).
const bankOrder = analyzeStatement([T('a', '2026-07-02', 100, 0, 1100), T('b', '2026-07-01', 0, 50, 1050)], { openingBalance: 1000, period: { from: '2026-07-01', to: '2026-07-31' }, today })
assert.equal(bankOrder.lineIssues.length, 0)
// Exact cents: 0.10 + 0.20 + 0.30 counted credits are 0.60.
const cents = analyzeStatement([T('a', '2026-07-01', 0.1, 0, 0.1), T('b', '2026-07-02', 0.2, 0, 0.3), T('c', '2026-07-03', 0.3, 0, 0.6)], { openingBalance: 0, period: { from: '2026-07-01', to: '2026-07-31' }, today })
assert.equal(cents.months[0]!.credits, 0.6)
assert.equal(cents.lineIssues.length, 0)
// No balance known for some days: no average balance is shown rather than a wrong one.
const noBal = analyzeStatement([T('a', '2026-07-10', 500, 0, null)], { period: { from: '2026-07-01', to: '2026-07-31' }, today })
assert.equal(noBal.months[0]!.avgDailyBalance, null)
assert.equal(noBal.balanceKnown, false)

// ---- The latest 12 full months of 14, and a USD statement at the peg.
const long: StatementTxn[] = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(2025, 9 + i, 5))
  return T(`m${i}`, d.toISOString().slice(0, 10), (i + 1) * 1000, 0, null)
})
const la = analyzeStatement(long, { openingBalance: 0, period: { from: '2025-10-01', to: '2026-11-30' }, window: 12, currency: 'USD', today })
assert.equal(la.months.length, 14)
assert.equal(la.averageMonths, 12)
assert.equal(la.averageCredits, 102000) // 3,000 + … + 14,000
assert.equal(la.avgMonthlyCredits, 8500)
assert.equal(la.avgMonthlyCreditsAed, 31216.25) // 8,500 × 3.6725
assert.deepEqual(la.months.filter((m) => !m.inAverage).map((m) => m.label), ["Oct'25", "Nov'25"])

// ---- Line types: what the analyst picks decides the CTO and the checks.
const sal = T('s', '2026-07-01', 5000, 0, null, 'TRANSFER FROM OWN ACCOUNT')
assert.equal(lineType({ credit: 5000, flags: ['own_transfer'] }), 'own_transfer')
assert.equal(lineType({ credit: 5000, flags: [] }), 'income')
assert.equal(lineType({ credit: 0, flags: ['debt_payment', 'reviewed'] }), 'debt')
const asOwn = withLineType(sal, 'own_transfer')
assert.equal(asOwn.excluded, true)
assert.deepEqual(asOwn.flags, ['own_transfer', 'reviewed'])
const asSalary = withLineType(asOwn, 'salary')
assert.equal(asSalary.excluded, false)
assert.deepEqual(asSalary.flags, ['salary', 'reviewed'])
assert.deepEqual(withLineType(T('d', '2026-07-01', 0, 900, null), 'debt').flags, ['debt_payment', 'reviewed'])

// A debit typed as a loan payment counts as a debt even before it repeats; one typed as a payment does not.
const rows6 = months6.flatMap((m) => [[`01/${m}/2026`, 'SALARY ACME TRADING LLC WPS', 25000], [`10/${m}/2026`, 'DEWA', -900]] as Array<[string, string, number]>)
const typed = parseStatementText(build([...rows6, ['20/11/2026', 'TRANSFER TO JOHN', -2500]]))
const typedTxns = typed.transactions.map((t) => (/JOHN/.test(t.description) ? withLineType(t, 'debt') : t))
const typedMatch = matchStatementRequirements(
  [{ label: 'ENBD', bankName: 'ENBD', transactions: typedTxns, openingBalance: typed.openingBalance, currency: 'AED', holder: 'client', period: typed.period }],
  baseReq,
  { today },
)
assert.equal(status(typedMatch, 'existing_debts'), 'check')
assert.match(typedMatch.checks.find((c) => c.key === 'existing_debts')!.found, /AED 2,500/)
// "PERSONAL LOAN EMI" typed as a plain payment is not counted as a debt.
const emi = parseStatementText(build([...rows6, ...months6.map((m) => [`05/${m}/2026`, 'PERSONAL LOAN EMI', -3000] as [string, string, number])]))
const emiMatch = (txns: StatementTxn[]) =>
  matchStatementRequirements([{ label: 'ENBD', bankName: 'ENBD', transactions: txns, openingBalance: emi.openingBalance, currency: 'AED', holder: 'client', period: emi.period }], baseReq, { today })
assert.equal(status(emiMatch(emi.transactions), 'existing_debts'), 'check')
assert.equal(status(emiMatch(emi.transactions.map((t) => (/EMI/.test(t.description) ? withLineType(t, 'payment') : t))), 'existing_debts'), 'pass')
// A credit from the employer typed as other income is not salary: that month has no salary.
const notSalary = parseStatementText(build(rows6))
const nsTxns = notSalary.transactions.map((t) => (t.date === '2026-09-01' ? withLineType(t, 'income') : t))
const nsMatch = matchStatementRequirements([{ label: 'ENBD', bankName: 'ENBD', transactions: nsTxns, openingBalance: notSalary.openingBalance, currency: 'AED', holder: 'client', period: notSalary.period }], baseReq, { today })
assert.equal(nsMatch.salaryByMonth.find((m) => m.month === '2026-09')!.amount, 0)
assert.equal(status(nsMatch, 'salary_each_month'), 'check')

// ---- A salary paid a day early (31 Jul for August) belongs to August, not "two in July, none in August".
const early = parseStatementText(
  build([
    ['01/06/2026', 'SALARY ACME TRADING LLC', 25000],
    ['01/07/2026', 'SALARY ACME TRADING LLC', 25000],
    ['31/07/2026', 'SALARY ACME TRADING LLC', 25000],
    ['01/09/2026', 'SALARY ACME TRADING LLC', 25000],
    ['01/10/2026', 'SALARY ACME TRADING LLC', 25000],
    ['01/11/2026', 'SALARY ACME TRADING LLC', 25000],
    ['10/11/2026', 'DEWA', -900],
  ]),
)
const earlyMatch = matchStatementRequirements([{ label: 'ENBD', bankName: 'ENBD', transactions: early.transactions, openingBalance: early.openingBalance, currency: 'AED', holder: 'client', period: early.period }], baseReq, { today })
assert.equal(earlyMatch.salaryByMonth.find((m) => m.month === '2026-08')!.shiftedFrom, '2026-07-31')
assert.equal(earlyMatch.salaryByMonth.find((m) => m.month === '2026-07')!.amount, 25000)
assert.equal(status(earlyMatch, 'salary_each_month'), 'pass')
assert.equal(earlyMatch.averageSalaryAed, 25000)

// ---- Nothing counted twice: the same statement added twice, and money moved between the client's accounts.
const one = parseStatementText(build(rows6))
const forMatch = (label: string, p: ReturnType<typeof parseStatementText>, txns = p.transactions) => ({ label, bankName: label, transactions: txns, openingBalance: p.openingBalance, currency: 'AED', holder: 'client' as const, period: p.period })
const twice = matchStatementRequirements([forMatch('ENBD', one), forMatch('ENBD', one)], baseReq, { today })
assert.equal(status(twice, 'duplicate_statements'), 'fail')
assert.match(twice.checks.find((c) => c.key === 'duplicate_statements')!.found, /ENBD #1 and ENBD #2 share 12 lines/)
const accA = parseStatementText(build([...rows6, ['03/11/2026', 'TRANSFER TO ADCB', -5000]]))
const accB = parseStatementText(build([['15/06/2026', 'POS', -100], ['03/11/2026', 'INWARD TRANSFER', 5000], ['20/11/2026', 'POS', -100]], 2000))
const moved = matchStatementRequirements([forMatch('ENBD', accA), forMatch('ADCB', accB)], baseReq, { today })
assert.equal(status(moved, 'duplicate_statements'), 'pass')
assert.equal(status(moved, 'transfers_between_accounts'), 'check')
assert.match(moved.checks.find((c) => c.key === 'transfers_between_accounts')!.found, /AED 5,000 out of ENBD on 3 Nov 2026, into ADCB on 3 Nov 2026/)
const fixed = matchStatementRequirements(
  [forMatch('ENBD', accA), forMatch('ADCB', accB, accB.transactions.map((t) => (t.credit === 5000 ? withLineType(t, 'own_transfer') : t)))],
  baseReq,
  { today },
)
assert.equal(status(fixed, 'transfers_between_accounts'), 'pass', 'typed as own transfer: no longer counted')

console.log('statement-analysis: all checks passed')
