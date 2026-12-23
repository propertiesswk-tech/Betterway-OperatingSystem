/**
 * One person's salary for one month. The attendance sheet, the salary page, the payslip, the bank's salary file, the
 * company statements and the phone app all use this one calculation (copied to mobile-native/src/lib/shared).
 *
 * Salary = basic + housing + transport + other allowances
 * One day of pay = salary / working days in the month
 * To pay = salary - (one day of pay x days not paid) + everything added - everything taken off
 */
import { monthlySalaryAed } from './hr-desk'

export const PAY_METHODS = ['Bank salary file (WPS)', 'Bank transfer', 'Cheque', 'Cash'] as const
export type PayMethod = (typeof PAY_METHODS)[number]
export const ADDITION_NAMES = ['Overtime', 'Bonus', 'Extra allowance', 'Correction'] as const
export const DEDUCTION_NAMES = ['Salary advance', 'Loan repayment', 'Fine', 'Correction'] as const

export type SalaryStatus = 'To check' | 'Approved' | 'Paid'

/** Something added to the salary (above zero) or taken off it (below zero). */
export interface SalaryLine {
  label: string
  amountAed: number
  source: 'manual' | 'commission' | 'attendance-correction'
  /** The commission, or the earlier payslip, this line belongs to. */
  refId?: number
}
export interface SalaryParts {
  basicAed: number
  housingAed: number
  transportAed: number
  otherAed: number
}
export interface SalaryFigures {
  gross: number
  dayPay: number
  /** Taken off for days not paid: absent, unpaid leave, half days, the late rule and days before joining. */
  attendance: number
  additions: number
  deductions: number
  net: number
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export function salaryOf(parts: SalaryParts, workingDays: number, daysNotPaid: number, lines: Array<Pick<SalaryLine, 'amountAed'>> = []): SalaryFigures {
  const gross = monthlySalaryAed(parts)
  const perDay = gross / Math.max(1, workingDays)
  const attendance = Math.min(gross, round2(perDay * daysNotPaid))
  const additions = round2(lines.reduce((s, l) => s + Math.max(0, l.amountAed), 0))
  const deductions = round2(lines.reduce((s, l) => s + Math.max(0, -l.amountAed), 0))
  return { gross, dayPay: round2(perDay), attendance, additions, deductions, net: round2(gross - attendance + additions - deductions) }
}

/** What the bank file reports: fixed pay after deductions, and what was added this month. Together they are the amount to pay. */
export function bankSplit(f: SalaryFigures): { fixed: number; variable: number } {
  const fixed = Math.max(0, round2(f.gross - f.attendance - f.deductions))
  return { fixed, variable: round2(f.net - fixed) }
}

export interface SalaryRow extends SalaryParts, SalaryFigures {
  employeeId: number
  userId: number | null
  name: string
  empNo: string
  designation: string
  joinDate: string
  status: SalaryStatus
  workingDays: number
  daysNotPaid: number
  /** Why days are not paid, in words: "2 absent, 1 half day". */
  daysWhy: string
  lines: SalaryLine[]
  method: PayMethod
  note: string
  approvedBy: string
  paidBy: string
  paidOn: string
  reference: string
  documentId: number | null
  /** Look at this before approving. */
  check: string[]
  /** Missing on the staff file for the bank's salary file. */
  bankGaps: string[]
  /** The attendance changed after the salary was approved: more (above zero) or less to take off. */
  changedAed: number
  /** Approved commission not paid yet, which an Owner can add to this salary. */
  commissions: Array<{ id: number; ref: string; client: string; amountAed: number }>
  /** The person signed in may approve and pay this one. */
  canAct: boolean
}

export interface SalaryMonth {
  month: string
  today: string
  /** The month has working days left, so later absences are not in it yet. */
  running: boolean
  canPay: boolean
  isOwner: boolean
  rows: SalaryRow[]
  totals: { people: number; gross: number; attendance: number; additions: number; deductions: number; net: number; paid: number; left: number }
}

export const salaryTotals = (rows: SalaryRow[]): SalaryMonth['totals'] => {
  const sum = (list: SalaryRow[], k: 'gross' | 'attendance' | 'additions' | 'deductions' | 'net') => round2(list.reduce((s, r) => s + r[k], 0))
  const net = sum(rows, 'net')
  const paid = sum(rows.filter((r) => r.status === 'Paid'), 'net')
  return { people: rows.length, gross: sum(rows, 'gross'), attendance: sum(rows, 'attendance'), additions: sum(rows, 'additions'), deductions: sum(rows, 'deductions'), net, paid, left: round2(net - paid) }
}

export const monthName = (period: string): string => new Date(`${period}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export function nextPeriod(period: string, by = 1): string {
  const d = new Date(`${period}-15T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + by)
  return d.toISOString().slice(0, 7)
}
