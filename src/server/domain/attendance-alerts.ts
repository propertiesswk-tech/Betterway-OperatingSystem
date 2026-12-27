// Attendance alerts for leaders: an hour after the office opens, who is not in or came late; and a person's third late
// arrival within seven days. Each is sent once, whoever's server does it (the notification itself is unique per day).
import { loadUser, type SessionUser } from '../auth'
import { q } from '../db'
import { notify } from '../notify'
import { loadSettings } from '../settings'
import { addDays } from '../util'
import { attendanceFor, canSeeTeamDay, visibleStaff } from '../routes/staff-day'
import { attendancePolicy } from './attendance-month'
import { lateArrivals } from './late-arrivals'
import { getDubaiTimeParts, getDutyScheduleForDate } from '../../shared/uae-company-standards'

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
let sentFor = ''

export function sendAttendanceAlerts(now = new Date()): number {
  const { dateStr: date, minutesOfDay } = getDubaiTimeParts(now)
  if (sentFor === date) return 0
  const duty = getDutyScheduleForDate(now, loadSettings())
  if (!duty.isWorkingDay || !duty.start || attendancePolicy().holidays.includes(date)) return 0
  const since = minutesOfDay - minutes(duty.start)
  if (since < 60 || since > 240) return 0
  sentFor = date
  // Before the office uses check-in at all, everybody would be "not in".
  if (!q.val(`SELECT id FROM attendance WHERE deleted_at IS NULL AND check_in IS NOT NULL AND att_date >= ? LIMIT 1`, addDays(date, -14))) return 0

  const people = q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)
    .map(r => loadUser(Number(r.id)))
    .filter((u): u is SessionUser => !!u)
  const today = new Map<number, ReturnType<typeof attendanceFor>>()
  const dayOf = (id: number) => today.get(id) ?? (today.set(id, attendanceFor(id, date)), today.get(id)!)
  const onLeave = new Set(
    q.all<{ u: number }>(`SELECT e.user_id AS u FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE l.deleted_at IS NULL AND l.status = 'Approved' AND l.from_date <= ? AND l.to_date >= ?`, date, date).map(r => Number(r.u)),
  )
  let sent = 0
  for (const leader of people) {
    if (!canSeeTeamDay(leader)) continue
    // Only people with a staff record, and not the office admin, who is not on attendance.
    const team = visibleStaff(leader).filter(p => Number(p.id) !== Number(leader.id) && p.role !== 'OFFICE_ADMIN' && q.val(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, p.id))
    if (!team.length) continue
    const waiting = team.filter(p => dayOf(Number(p.id)).waitingSince)
    const out = team.filter(p => !dayOf(Number(p.id)).checkIn && !dayOf(Number(p.id)).waitingSince && !onLeave.has(Number(p.id)) && !/leave|remote|field/i.test(dayOf(Number(p.id)).status))
    const late = team.filter(p => dayOf(Number(p.id)).lateMinutes > 0)
    if (out.length || late.length || waiting.length) {
      const list = (xs: typeof team) => xs.slice(0, 8).map(p => p.name).join(', ') + (xs.length > 8 ? ` and ${xs.length - 8} more` : '')
      notify(leader.id, `Attendance today: ${out.length} not in, ${late.length} late${waiting.length ? `, ${waiting.length} to approve` : ''}`, [out.length ? `Not in: ${list(out)}.` : '', late.length ? `Late: ${list(late)}.` : '', waiting.length ? `Waiting for approval: ${list(waiting)}.` : ''].filter(Boolean).join(' '), waiting.length && !out.length && !late.length ? '/check-ins' : '/my-team', 'info', `attendance:${date}:${leader.id}`)
      sent++
    }
    for (const p of late) {
      const empId = q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, p.id)
      const n = empId ? [...lateArrivals(addDays(date, -6), date, empId).values()].filter(m => m > 0).length : 0
      if (n === 3) notify(leader.id, `${p.name} was late 3 times in 7 days`, 'Open their activity to see the days, or report it to the Owners.', `/my-team?person=${p.id}`, 'approval', `late3:${p.id}:${date}:${leader.id}`)
    }
  }
  return sent
}
/** For tests: lets the day's alert be sent again. */
export const resetAttendanceAlerts = () => { sentFor = '' }
