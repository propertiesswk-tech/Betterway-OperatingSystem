// The staff report: one line per person for a period, from the same records as their activity page.
import { q } from '../db'
import { addDays, todayStr } from '../util'
import { CLOSED_LEAD_STATUSES, dubaiDayRange, nextWorkDate, workingDay } from '../routes/staff-day'

export interface StaffReportRow {
  userId: number
  name: string
  designation: string
  daysIn: number
  daysLate: number
  lateMinutes: number
  daysMissing: number
  calls: number
  followUps: number
  enquiries: number
  cases: number
  tasksDone: number
  work: number
  planned: number
  planDone: number
  followUpsOverdue: number
  numbersToCall: number
  nextPlan: number
}

const CLOSED = CLOSED_LEAD_STATUSES.map(s => `'${s}'`).join(',')

export function staffReport(people: Array<{ id: number; name: string; designation: string }>, from: string, to: string): StaffReportRow[] {
  const ids = people.map(p => Number(p.id))
  if (!ids.length) return []
  const today = todayStr()
  const [start] = dubaiDayRange(from)
  const [, end] = dubaiDayRange(to)
  const marks = ids.map(() => '?').join(',')
  const count = (sql: string, ...args: unknown[]) => new Map(q.all<{ u: number; n: number }>(sql, ...args).map(r => [Number(r.u), Number(r.n)]))
  const by = (table: string, who: string, at: string, extra = '', lo: unknown = start, hi: unknown = end) =>
    count(`SELECT ${who} AS u, COUNT(*) AS n FROM ${table} WHERE ${who} IN (${marks}) AND ${at} >= ? AND ${at} <= ? ${extra} GROUP BY ${who}`, ...ids, lo, hi)
  const alive = 'AND deleted_at IS NULL'

  const reports = by('cold_call_reports', 'user_id', 'created_at')
  const line = by('pbx_calls', 'user_id', 'started_at')
  const follow = by('activities', 'owner_id', 'created_at', alive)
  const leads = by('leads', 'created_by', 'created_at', alive)
  const cases = by('case_logins', 'created_by_user_id', 'created_at', alive)
  const tasks = by('tasks', 'assignee_id', 'updated_at', `${alive} AND status = 'Done'`)
  const work = count(`SELECT user_id AS u, SUM(qty) AS n FROM daily_work_entries WHERE user_id IN (${marks}) AND work_date >= ? AND work_date <= ? ${alive} GROUP BY user_id`, ...ids, from, to)
  // Calls and follow-ups the person counted or typed themselves; those reported on a lead are counted above.
  const typed = (kind: string) => count(`SELECT user_id AS u, SUM(qty) AS n FROM daily_work_entries WHERE user_id IN (${marks}) AND work_date >= ? AND work_date <= ? ${alive} AND kind = ? AND source <> 'follow-up' GROUP BY user_id`, ...ids, from, to, kind)
  const typedCalls = typed('CALL')
  const typedFollow = typed('FOLLOW_UP')
  const planned = by('daily_plan_items', 'user_id', 'plan_date', alive, from, to)
  const done = by('daily_plan_items', 'user_id', 'plan_date', `${alive} AND status = 'Done'`, from, to)
  const next = nextWorkDate(today)
  const nextPlan = by('daily_plan_items', 'user_id', 'plan_date', alive, next, next)
  const overdue = count(`SELECT owner_id AS u, COUNT(*) AS n FROM leads WHERE owner_id IN (${marks}) ${alive} AND COALESCE(status,'New') NOT IN (${CLOSED}) AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ? GROUP BY owner_id`, ...ids, today)
  const numbers = count(`SELECT assigned_to AS u, COUNT(*) AS n FROM cold_calls WHERE assigned_to IN (${marks}) ${alive} AND status = 'new' GROUP BY assigned_to`, ...ids)

  const inDays = new Map<number, Set<string>>()
  const awayDays = new Map<number, Set<string>>()
  for (const r of q.all<{ u: number; d: string; check_in: string | null; status: string | null }>(
    `SELECT e.user_id AS u, a.att_date AS d, a.check_in, a.status FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE e.user_id IN (${marks}) AND a.deleted_at IS NULL AND a.att_date >= ? AND a.att_date <= ?`, ...ids, from, to)) {
    const target = r.check_in || ['Remote', 'Field Bank Visit', 'Half day', 'Present', 'Late'].includes(String(r.status)) ? inDays : r.status !== 'Absent' ? awayDays : null
    if (target) target.set(Number(r.u), (target.get(Number(r.u)) ?? new Set()).add(String(r.d)))
  }
  const late = new Map<number, { days: number; minutes: number }>()
  for (const r of q.all<{ u: number; m: number }>(
    `SELECT e.user_id AS u, MAX(COALESCE(a.late_minutes,0)) AS m FROM attendance_events a JOIN employees e ON e.id = a.employee_id WHERE e.user_id IN (${marks}) AND a.deleted_at IS NULL AND a.work_date >= ? AND a.work_date <= ? GROUP BY e.user_id, a.work_date`, ...ids, from, to)) {
    if (Number(r.m) <= 0) continue
    const l = late.get(Number(r.u)) ?? { days: 0, minutes: 0 }
    late.set(Number(r.u), { days: l.days + 1, minutes: l.minutes + Number(r.m) })
  }
  for (const l of q.all<{ u: number; from_date: string; to_date: string }>(
    `SELECT e.user_id AS u, l.from_date, l.to_date FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE e.user_id IN (${marks}) AND l.deleted_at IS NULL AND l.status = 'Approved' AND l.from_date <= ? AND l.to_date >= ?`, ...ids, to, from)) {
    const set = awayDays.get(Number(l.u)) ?? new Set<string>()
    for (let d = l.from_date > from ? l.from_date : from; d <= l.to_date && d <= to; d = addDays(d, 1)) set.add(d)
    awayDays.set(Number(l.u), set)
  }
  const workDays: string[] = []
  for (let d = from; d <= to && d < today; d = addDays(d, 1)) if (workingDay(d)) workDays.push(d)

  return people.map(p => {
    const id = Number(p.id)
    const there = inDays.get(id) ?? new Set()
    const away = awayDays.get(id) ?? new Set()
    return {
      userId: id, name: p.name, designation: p.designation,
      daysIn: there.size, daysLate: late.get(id)?.days ?? 0, lateMinutes: late.get(id)?.minutes ?? 0, daysMissing: workDays.filter(d => !there.has(d) && !away.has(d)).length,
      calls: (reports.get(id) ?? 0) + (line.get(id) ?? 0) + (typedCalls.get(id) ?? 0), followUps: (follow.get(id) ?? 0) + (typedFollow.get(id) ?? 0), enquiries: leads.get(id) ?? 0, cases: cases.get(id) ?? 0, tasksDone: tasks.get(id) ?? 0,
      work: work.get(id) ?? 0, planned: planned.get(id) ?? 0, planDone: done.get(id) ?? 0,
      followUpsOverdue: overdue.get(id) ?? 0, numbersToCall: numbers.get(id) ?? 0, nextPlan: nextPlan.get(id) ?? 0,
    }
  })
}
