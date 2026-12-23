/** The monthly attendance sheet, as the OS and the app read it. */
export type DayCode = 'P' | 'L' | 'F' | 'R' | 'H' | 'A' | 'V' | 'U' | 'O' | 'PH' | ''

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
  hours: number
  /** No check-in at all this month: absences are not charged until HR confirms, because the person may not use check-in. */
  noRecord: boolean
  gross: number
  dayPay: number
  deductionDays: number
  deduction: number
  net: number
}

export interface AttendancePolicy {
  latesPerDay: number
  holidays: string[]
}
