import assert from 'node:assert/strict'
import { analyzeStatement, findAmounts, findDate, normalizeDigits, parseStatementText } from '../src/shared/mortgage/statement-analysis'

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

console.log('statement-analysis: all checks passed')
