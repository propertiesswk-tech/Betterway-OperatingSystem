/**
 * One month of attendance per person: a code for every day, the hours, and the salary deduction that would follow.
 *
 * Working days come from the office hours in Company Settings (Sunday off by default). An absent day or an approved
 * unpaid leave day costs one day of pay, a half day costs half. Paid leave, public holidays, remote and field days cost
 * nothing. Late arrivals are listed and cost nothing unless "N late days = 1 day of pay" is set.
 * One day of pay = gross salary / working days in the month. The deduction is a proposal: HR applies it on the payslip.
 */
import { q } from '../db'
import { getSetting } from '../settings'
import { fromCents, r2, safeJson, todayStr } from '../util'
import { workingDay } from '../routes/staff-day'
import { isExemptFromOperationalTracking } from '../../shared/bw-staff-access'
import { loadUser } from '../auth'
import type { AttendancePolicy, DayCode, MonthDay, MonthRow } from '../../shared/attendance-month'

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

export function attendanceMonth(period: string, opts: { today?: string; employeeIds?: Set<number>; userIds?: Set<number> } = {}): MonthRow[] {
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
  const staff = q
    .all<Row>(`SELECT * FROM employees WHERE deleted_at IS NULL AND COALESCE(status,'Active') IN ('Active','On leave','Probation') ORDER BY name`)
    .filter(e => (!opts.employeeIds || opts.employeeIds.has(Number(e.id))) && (!opts.userIds || opts.userIds.has(Number(e.user_id))))
  const att = new Map(q.all<Row>(`SELECT * FROM attendance WHERE deleted_at IS NULL AND att_date >= ? AND att_date <= ? ORDER BY id`, first, last).map(a => [`${a.employee_id}|${a.att_date}`, a]))
  const lates = new Map(
    q.all<Row>(`SELECT employee_id, work_date, MAX(COALESCE(late_minutes,0)) AS late FROM attendance_events WHERE deleted_at IS NULL AND work_date >= ? AND work_date <= ? GROUP BY employee_id, work_date`, first, last)
      .map(r => [`${r.employee_id}|${r.work_date}`, Number(r.late)]),
  )
  const leave = q.all<Row>(`SELECT employee_id, type, from_date, to_date FROM leave_requests WHERE status = 'Approved' AND deleted_at IS NULL AND from_date <= ? AND to_date >= ?`, last, first)

  return staff
    .filter(e => {
      const u = e.user_id ? loadUser(Number(e.user_id)) : null
      return !isExemptFromOperationalTracking(u)
    })
    .map(e => {
      const days = dates.map((date): MonthDay => {
        const key = `${e.id}|${date}`
        const a = att.get(key)
        const cin = clock24(a?.check_in)
        const cout = clock24(a?.check_out)
        const day: MonthDay = { date, code: '', in: cin, out: cout, lateMinutes: 0, hours: hoursOf(a, cin, cout) }
        const away = leave.find(l => Number(l.employee_id) === Number(e.id) && l.from_date <= date && l.to_date >= date)
        const status = String(a?.status ?? '')
        const isOff = off.has(date)
        if (status === 'Half day') day.code = 'H'
        else if (status === 'Absent') day.code = 'A'
        else if (status === 'Public holiday') day.code = 'PH'
        else if (status === 'On leave') day.code = away?.type === 'Unpaid' ? 'U' : 'V'
        else if (a && (cin || status === 'Remote' || status === 'Field Bank Visit')) {
          const late = isOff || status === 'Remote' || status === 'Field Bank Visit' || Number(a.client_variable_hours) ? 0 : (lates.get(key) ?? 0)
          day.lateMinutes = late
          day.code = status === 'Remote' ? 'R' : status === 'Field Bank Visit' ? 'F' : late > 0 || status === 'Late' ? 'L' : 'P'
        } else if (isOff) day.code = 'O'
        else if (holidays.has(date)) day.code = 'PH'
        else if (away) day.code = away.type === 'Unpaid' ? 'U' : 'V'
        else if (a) day.code = 'P' // entered by hand without a time
        else if (date < today && date >= started && (!e.join_date || date >= String(e.join_date).slice(0, 10))) day.code = 'A'
        // The weekly day off never costs pay, even inside a leave.
        if (isOff && ['A', 'U', 'V', 'H'].includes(day.code)) day.code = 'O'
        return day
      })
      const n = (...codes: DayCode[]) => days.filter(d => codes.includes(d.code)).length
      const noRecord = !days.some(d => d.in)
      const marked = days.filter(d => d.code === 'A' && att.has(`${e.id}|${d.date}`)).length
      const late = n('L')
      const gross = r2(['basic_salary', 'housing_allowance', 'transport_allowance', 'other_allowance'].reduce((s, k) => s + fromCents(e[k] ?? 0), 0))
      const deductionDays = (noRecord ? marked : n('A')) + n('U') + n('H') * 0.5 + (policy.latesPerDay ? Math.floor(late / policy.latesPerDay) : 0)
      const deduction = Math.min(gross, r2((gross / workingDays) * deductionDays))
      return {
        employeeId: Number(e.id), userId: e.user_id ? Number(e.user_id) : null, name: String(e.name || ''), empNo: String(e.emp_no || ''), designation: String(e.designation || ''),
        days, present: n('P', 'L', 'F', 'R', 'H'), late, lateMinutes: days.reduce((s, d) => s + d.lateMinutes, 0), half: n('H'), absent: n('A'), paidLeave: n('V'), unpaidLeave: n('U'),
        hours: r2(days.reduce((s, d) => s + d.hours, 0)), noRecord, gross, dayPay: r2(gross / workingDays), deductionDays, deduction, net: r2(gross - deduction),
      }
    })
}
