// The staff report: one line per person for a period, from the same records as their activity page.
import { q } from '../db'
import { addDays, todayStr } from '../util'
import type { MonthDay } from '../../shared/attendance-month'
import { CLOSED_LEAD_STATUSES, dubaiDayRange, nextWorkDate } from '../routes/staff-day'
import { attendanceMonth } from './attendance-month'
import { COUNTED_APART_SQL, COUNTED_ELSEWHERE_SQL } from './work-sources'
import type { CallScope } from './call-scope'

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
  /** Null: in no team the viewer leads, so their numbers to call are not shown. */
  numbersToCall: number | null
  nextPlan: number
}

const CLOSED = CLOSED_LEAD_STATUSES.map(s => `'${s}'`).join(',')

export function staffReport(people: Array<{ id: number; name: string; designation: string }>, from: string, to: string, calls: CallScope): StaffReportRow[] {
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
  const work = count(`SELECT user_id AS u, SUM(qty) AS n FROM daily_work_entries WHERE user_id IN (${marks}) AND work_date >= ? AND work_date <= ? ${alive} AND source NOT IN (${COUNTED_APART_SQL}) GROUP BY user_id`, ...ids, from, to)
  // Calls and follow-ups the person counted or typed themselves; the rest is counted above from its own record.
  const typed = (kind: string) => count(`SELECT user_id AS u, SUM(qty) AS n FROM daily_work_entries WHERE user_id IN (${marks}) AND work_date >= ? AND work_date <= ? ${alive} AND kind = ? AND source NOT IN (${COUNTED_ELSEWHERE_SQL}) GROUP BY user_id`, ...ids, from, to, kind)
  const typedCalls = typed('CALL')
  const typedFollow = typed('FOLLOW_UP')
  const planned = by('daily_plan_items', 'user_id', 'plan_date', alive, from, to)
  const done = by('daily_plan_items', 'user_id', 'plan_date', `${alive} AND status = 'Done'`, from, to)
  const next = nextWorkDate(today)
  const nextPlan = by('daily_plan_items', 'user_id', 'plan_date', alive, next, next)
  const overdue = count(`SELECT owner_id AS u, COUNT(*) AS n FROM leads WHERE owner_id IN (${marks}) ${alive} AND COALESCE(status,'New') NOT IN (${CLOSED}) AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ? GROUP BY owner_id`, ...ids, today)
  const numbers = count(`SELECT assigned_to AS u, COUNT(*) AS n FROM cold_calls WHERE assigned_to IN (${marks}) ${alive} AND status = 'new' GROUP BY assigned_to`, ...ids)

  // Days in, late and missed are the ones of the attendance sheet, so both pages always say the same.
  const days = new Map<number, MonthDay[]>()
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7))
    for (const r of attendanceMonth(m, { today, userIds: new Set(ids) }))
      if (r.userId) days.set(r.userId, [...(days.get(r.userId) ?? []), ...r.days.filter(d => d.date >= from && d.date <= to)])

  return people.map(p => {
    const id = Number(p.id)
    const sheet = days.get(id) ?? []
    return {
      userId: id, name: p.name, designation: p.designation,
      daysIn: sheet.filter(d => ['P', 'L', 'F', 'R', 'H'].includes(d.code)).length, daysLate: sheet.filter(d => d.code === 'L').length, lateMinutes: sheet.reduce((n, d) => n + d.lateMinutes, 0), daysMissing: sheet.filter(d => d.code === 'A').length,
      calls: (reports.get(id) ?? 0) + (line.get(id) ?? 0) + (typedCalls.get(id) ?? 0), followUps: (follow.get(id) ?? 0) + (typedFollow.get(id) ?? 0), enquiries: leads.get(id) ?? 0, cases: cases.get(id) ?? 0, tasksDone: tasks.get(id) ?? 0,
      work: work.get(id) ?? 0, planned: planned.get(id) ?? 0, planDone: done.get(id) ?? 0,
      followUpsOverdue: overdue.get(id) ?? 0, numbersToCall: calls.seesPerson(id) ? (numbers.get(id) ?? 0) : null, nextPlan: nextPlan.get(id) ?? 0,
    }
  })
}
