import { q } from '../db'

/** A check-in that nobody has accepted: it must not count for the day, for being late or for pay. */
export const NOT_COUNTED_SQL = `COALESCE(review_status, '') IN ('Waiting for approval', 'Not accepted')`

/**
 * How many minutes late each person came, by "employee|date". Only the first check-in of a day counts: somebody who
 * comes back from a visit and checks in again is not late again.
 */
export function lateArrivals(from: string, to: string, employeeId?: number): Map<string, number> {
  const rows = q.all<{ employee_id: number; work_date: string; late: number }>(
    `SELECT employee_id, work_date, late FROM (
       SELECT employee_id, work_date, COALESCE(late_minutes, 0) AS late, ROW_NUMBER() OVER (PARTITION BY employee_id, work_date ORDER BY id) AS place
       FROM attendance_events
       WHERE deleted_at IS NULL AND check_in_at IS NOT NULL AND COALESCE(qr_token_ref, '') NOT LIKE 'CHECK_OUT%' AND NOT (${NOT_COUNTED_SQL}) AND work_date >= ? AND work_date <= ?${employeeId ? ' AND employee_id = ?' : ''}
     ) arrivals WHERE place = 1`,
    from, to, ...(employeeId ? [employeeId] : []),
  )
  return new Map(rows.map(r => [`${r.employee_id}|${r.work_date}`, Number(r.late)]))
}

/** Check-ins that still wait for somebody: `${employeeId}|${date}` → "09:04" in Dubai. */
export function waitingCheckIns(from: string, to: string, employeeId?: number): Map<string, string> {
  return new Map(
    q
      .all<{ e: number; d: string; at: string }>(
        `SELECT employee_id AS e, work_date AS d, MIN(check_in_at) AS at FROM attendance_events
         WHERE deleted_at IS NULL AND review_status = 'Waiting for approval' AND work_date >= ? AND work_date <= ?${employeeId ? ' AND employee_id = ?' : ''} GROUP BY employee_id, work_date`,
        ...(employeeId ? [from, to, employeeId] : [from, to]),
      )
      .map(r => [`${r.e}|${r.d}`, new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Dubai' })]),
  )
}
