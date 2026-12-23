import { q } from '../db'

/**
 * How many minutes late each person came, by "employee|date". Only the first check-in of a day counts: somebody who
 * comes back from a visit and checks in again is not late again.
 */
export function lateArrivals(from: string, to: string, employeeId?: number): Map<string, number> {
  const rows = q.all<{ employee_id: number; work_date: string; late: number }>(
    `SELECT employee_id, work_date, late FROM (
       SELECT employee_id, work_date, COALESCE(late_minutes, 0) AS late, ROW_NUMBER() OVER (PARTITION BY employee_id, work_date ORDER BY id) AS place
       FROM attendance_events
       WHERE deleted_at IS NULL AND check_in_at IS NOT NULL AND COALESCE(qr_token_ref, '') NOT LIKE 'CHECK_OUT%' AND work_date >= ? AND work_date <= ?${employeeId ? ' AND employee_id = ?' : ''}
     ) arrivals WHERE place = 1`,
    from, to, ...(employeeId ? [employeeId] : []),
  )
  return new Map(rows.map(r => [`${r.employee_id}|${r.work_date}`, Number(r.late)]))
}
