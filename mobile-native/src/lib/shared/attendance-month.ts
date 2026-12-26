/** The monthly attendance sheet, as the OS and the app read it. */
import type { SalaryStatus } from './salary'

export type DayCode = 'P' | 'L' | 'F' | 'R' | 'H' | 'A' | 'V' | 'U' | 'O' | 'PH' | 'W' | ''

export const DAY_CODES: Record<Exclude<DayCode, ''>, { label: string; costs: string }> = {
  P: { label: 'Present', costs: 'Full pay' },
  L: { label: 'Late', costs: 'Full pay, unless the late rule is on' },
  F: { label: 'Bank or client visit', costs: 'Full pay' },
  R: { label: 'Working from home', costs: 'Full pay' },
  H: { label: 'Half day', costs: 'Half a day of pay' },
  A: { label: 'Absent', costs: 'One day of pay' },
  V: { label: 'Paid leave', costs: 'Full pay' },
  U: { label: 'Unpaid leave', costs: 'One day of pay' },
  O: { label: 'Weekly day off', costs: 'Full pay' },
  PH: { label: 'Public holiday', costs: 'Full pay' },
  W: { label: 'Check-in waits for approval', costs: 'Full pay until somebody decides' },
}

/** What a day can be corrected to, as stored on the attendance record. */
export const DAY_MARKS = ['Present', 'Half day', 'Remote', 'Field Bank Visit', 'On leave', 'Absent'] as const

export interface MonthDay {
  date: string
  code: DayCode
  in: string
  out: string
  lateMinutes: number
  hours: number
}

export interface MonthRow {
  employeeId: number
  userId: number | null
  name: string
  empNo: string
  designation: string
  days: MonthDay[]
  present: number
  late: number
  lateMinutes: number
  half: number
  absent: number
  paidLeave: number
  unpaidLeave: number
  /** Working days before the person joined or after their last day: not paid. */
  notEmployed: number
  hours: number
  /** No check-in at all this month: absences are not charged until HR confirms, because the person may not use check-in. */
  noRecord: boolean
  /** Attendance is not kept for the Owners and the office admin: nothing is taken off for days. */
  notTracked: boolean
  workingDays: number
  gross: number
  dayPay: number
  deductionDays: number
  deduction: number
  /** Overtime, bonus or commission added, and advances or fines taken off, on Pay Salaries. */
  added: number
  takenOff: number
  /** What the person is paid: the same amount as on the payslip and in the bank file. */
  net: number
  payStatus: SalaryStatus
  /** The attendance changed after the salary was approved: more (above zero) or less to take off. */
  changedAed: number
}

export interface AttendancePolicy {
  latesPerDay: number
  holidays: string[]
}
