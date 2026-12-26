/**
 * One month of attendance per person: a code for every day, the hours, and the salary deduction that would follow.
 *
 * Working days come from the office hours in Company Settings (Sunday off by default). An absent day or an approved
 * unpaid leave day costs one day of pay, a half day costs half. Paid leave, public holidays, remote and field days cost
 * nothing. Late arrivals are listed and cost nothing unless "N late days = 1 day of pay" is set. Working days before the
 * person joined are not paid. The money follows shared/salary.ts, and Pay Salaries (domain/salaries.ts) reads these rows,
 * so the sheet, the payslip and the bank file always agree. Once a salary is approved, this month keeps the salary, the
 * working days and the late rule it was approved with, whatever changes later.
 */
import { q } from '../db'
import { getSetting } from '../settings'
import { fromCents, r2, safeJson, todayStr } from '../util'
import { workingDay } from '../routes/staff-day'
import { isExemptFromOperationalTracking } from '../../shared/bw-staff-access'
import { loadUser } from '../auth'
import { lateArrivals, waitingCheckIns } from './late-arrivals'
import type { AttendancePolicy, DayCode, MonthDay, MonthRow } from '../../shared/attendance-month'
import { salaryOf, type SalaryLine, type SalaryParts } from '../../shared/salary'

type Row = Record<string, any>

export const attendancePolicy = (): AttendancePolicy => {
  const raw = getSetting<any>('attendance_policy')
  const p = (typeof raw === 'string' ? safeJson<Row>(raw, {}) : raw) ?? {}
  return {
    latesPerDay: Math.max(0, Math.trunc(Number(p.latesPerDay)) || 0),
    holidays: Array.isArray(p.holidays) ? p.holidays.filter((d: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))) : [],
  }
}

/** "09:58" in Dubai time from a stored check-in (local "2026-12-01T09:58" or a UTC instant). */
export function clock24(s: unknown): string {
  const v = String(s ?? '').trim()
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(v) && v.includes('T')) {
    const d = new Date(v)
    if (!Number.isNaN(d.getTime())) return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  }
  return /(\d{2}:\d{2})/.exec(v.includes('T') ? v.split('T')[1]! : v)?.[1] ?? ''
}

export function monthDates(period: string): string[] {
  const [y, m] = period.split('-').map(Number) as [number, number]
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`)
}

const hoursOf = (a: Row | undefined, cin: string, cout: string): number => {
  if (Number(a?.hours) > 0) return r2(Number(a!.hours))
  if (!cin || !cout) return 0
  const min = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
  return r2(Math.max(0, min(cout) - min(cin)) / 60)
}

/** The monthly salary on the staff file. */
export const salaryParts = (e: Row): SalaryParts => ({ basicAed: fromCents(e.basic_salary ?? 0), housingAed: fromCents(e.housing_allowance ?? 0), transportAed: fromCents(e.transport_allowance ?? 0), otherAed: fromCents(e.other_allowance ?? 0) })
export const ON_PAY = ['Active', 'On leave', 'Probation']
export const slipLines = (slip: Row | undefined): SalaryLine[] => (typeof slip?.lines === 'string' ? safeJson<SalaryLine[]>(slip.lines, []) : (slip?.lines ?? []))

/** `everyone` also lists the people whose attendance is not kept (Owners and office admin), for the salaries. */
export function attendanceMonth(period: string, opts: { today?: string; employeeIds?: Set<number>; userIds?: Set<number>; everyone?: boolean } = {}): MonthRow[] {
  const today = opts.today ?? todayStr()
  const dates = monthDates(period)
  const first = dates[0]!
  const last = dates.at(-1)!
  const policy = attendancePolicy()
  const holidays = new Set(policy.holidays)
  const off = new Set(dates.filter(d => !workingDay(d)))
  const workingDays = Math.max(1, dates.length - off.size)
  // Before the office started using check-in nobody was "absent".
  const started = q.val<string>(`SELECT MIN(att_date) FROM attendance WHERE deleted_at IS NULL AND check_in IS NOT NULL`) ?? '9999-12-31'
  const slips = new Map(q.all<Row>(`SELECT * FROM payslips WHERE deleted_at IS NULL AND period = ?`, period).map(s => [Number(s.employee_id), s]))
  // What a later salary already put right, by the payslip it corrects.
  const corrected = new Map<number, number>()
  for (const s of q.all<Row>(`SELECT lines FROM payslips WHERE deleted_at IS NULL AND lines LIKE '%attendance-correction%'`))
    for (const l of slipLines(s)) if (l.source === 'attendance-correction' && l.refId) corrected.set(l.refId, r2((corrected.get(l.refId) ?? 0) - l.amountAed))
  const isFixed = (e: Row) => ['Approved', 'Paid'].includes(String(slips.get(Number(e.id))?.status))
  const att = new Map(q.all<Row>(`SELECT * FROM attendance WHERE deleted_at IS NULL AND att_date >= ? AND att_date <= ? ORDER BY id`, first, last).map(a => [`${a.employee_id}|${a.att_date}`, a]))
  const worked = new Set([...att.values()].map(a => Number(a.employee_id)))
  const staff = q
    .all<Row>(`SELECT * FROM employees WHERE deleted_at IS NULL ORDER BY name`)
    // On pay now (and here in this month: joined by then, or with attendance in it), or left during this month (their last salary), or this month is already approved for them.
    .filter(e => isFixed(e) || ((String(e.join_date || '') <= `${last}~` || worked.has(Number(e.id))) && (e.last_day ? String(e.last_day) >= first : ON_PAY.includes(String(e.status || 'Active')))))
    .filter(e => (!opts.employeeIds || opts.employeeIds.has(Number(e.id))) && (!opts.userIds || opts.userIds.has(Number(e.user_id))))
  const lates = lateArrivals(first, last)
  const waits = waitingCheckIns(first, last)
  const leave = q.all<Row>(`SELECT employee_id, type, from_date, to_date FROM leave_requests WHERE status = 'Approved' AND deleted_at IS NULL AND from_date <= ? AND to_date >= ?`, last, first)

  return staff
    .map(e => ({ e, notTracked: isExemptFromOperationalTracking(e.user_id ? loadUser(Number(e.user_id)) : null) }))
    .filter(x => opts.everyone || !x.notTracked)
    .map(({ e, notTracked }) => {
      const joined = String(e.join_date || '').slice(0, 10)
      const left = String(e.last_day || '').slice(0, 10)
      const employed = (date: string) => date >= joined && (!left || date <= left)
      const days = dates.map((date): MonthDay => {
        const key = `${e.id}|${date}`
        const a = att.get(key)
        const cin = clock24(a?.check_in)
        const cout = clock24(a?.check_out)
        const day: MonthDay = { date, code: '', in: cin, out: cout, lateMinutes: 0, hours: hoursOf(a, cin, cout) }
        const away = leave.find(l => Number(l.employee_id) === Number(e.id) && l.from_date <= date && l.to_date >= date)
        const status = String(a?.status ?? '')
        const isOff = off.has(date)
        if (!a && !employed(date)) return day
        if (notTracked) return isOff ? { ...day, code: 'O' } : day
        if (status === 'Half day') day.code = 'H'
        else if (status === 'Absent') day.code = 'A'
        else if (status === 'Public holiday') day.code = 'PH'
        else if (status === 'On leave') day.code = away?.type === 'Unpaid' ? 'U' : 'V'
        else if (a && (cin || status === 'Remote' || status === 'Field Bank Visit')) {
          const late = isOff || status === 'Remote' || status === 'Field Bank Visit' || Number(a.client_variable_hours) ? 0 : (lates.get(key) ?? 0)
          day.lateMinutes = late
          day.code = status === 'Remote' ? 'R' : status === 'Field Bank Visit' ? 'F' : late > 0 || status === 'Late' ? 'L' : 'P'
        } else if (!a && waits.has(key)) {
          day.code = 'W'
          day.in = waits.get(key)!
        } else if (isOff) day.code = 'O'
        else if (holidays.has(date)) day.code = 'PH'
        else if (away) day.code = away.type === 'Unpaid' ? 'U' : 'V'
        else if (a) day.code = 'P' // entered by hand without a time
        else if (date < today && date >= started) day.code = 'A'
        // The weekly day off never costs pay, even inside a leave.
        if (isOff && ['A', 'U', 'V', 'H'].includes(day.code)) day.code = 'O'
        return day
      })
      const n = (...codes: DayCode[]) => days.filter(d => codes.includes(d.code)).length
      const noRecord = !notTracked && !days.some(d => d.in)
      const marked = days.filter(d => d.code === 'A' && att.has(`${e.id}|${d.date}`)).length
      const late = n('L')
      const notEmployed = days.filter(d => !employed(d.date) && !d.code && !off.has(d.date)).length
      const slip = slips.get(Number(e.id))
      const fixed = isFixed(e) ? slip : undefined
      const lateRule = fixed ? Number(fixed.late_rule || 0) : policy.latesPerDay
      const daysNow = notEmployed + (noRecord ? marked : n('A')) + n('U') + n('H') * 0.5 + (lateRule ? Math.floor(late / lateRule) : 0)
      const monthDays = Number(fixed?.working_days) || workingDays
      const parts = fixed ? { basicAed: fromCents(fixed.basic), housingAed: fromCents(fixed.housing), transportAed: fromCents(fixed.transport), otherAed: fromCents(fixed.other_pay) } : salaryParts(e)
      const deductionDays = fixed ? Number(fixed.unpaid_days || 0) : daysNow
      const pay = salaryOf(parts, monthDays, deductionDays, slipLines(slip))
      const changed = fixed ? r2(salaryOf(parts, monthDays, daysNow).attendance - pay.attendance - (corrected.get(Number(fixed.id)) ?? 0)) : 0
      return {
        employeeId: Number(e.id), userId: e.user_id ? Number(e.user_id) : null, name: String(e.name || ''), empNo: String(e.emp_no || ''), designation: String(e.designation || ''),
        days, present: n('P', 'L', 'F', 'R', 'H'), late, lateMinutes: days.reduce((s, d) => s + d.lateMinutes, 0), half: n('H'), absent: n('A'), paidLeave: n('V'), unpaidLeave: n('U'), notEmployed, notTracked, workingDays: monthDays,
        hours: r2(days.reduce((s, d) => s + d.hours, 0)), noRecord, gross: pay.gross, dayPay: pay.dayPay, deductionDays, deduction: pay.attendance,
        added: pay.additions, takenOff: pay.deductions, net: pay.net, payStatus: fixed ? (fixed.status as 'Approved' | 'Paid') : 'To check', changedAed: changed,
      }
    })
}
