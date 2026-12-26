import { q } from '../db'
import { createRecord, getDef, SYSTEM_CTX } from '../engine'
import { nowIso, todayStr } from '../util'

/** The staff file of a signed-in person. It is made on the first day when HR has not added one yet. */
export function resolveOrEnsureEmployeeForUser(user: {
  id: number
  name: string
  email: string
  emp_code?: string | null
  designation?: string | null
}): { id: number; emp_no: string; name: string } {
  const byUser = q.get<{ id: number; emp_no: string; name: string }>(
    `SELECT id, COALESCE(emp_no, '') AS emp_no, name FROM employees WHERE user_id = ? AND deleted_at IS NULL LIMIT 1`,
    user.id,
  )
  if (byUser) return byUser

  const emailLower = String(user.email || '').trim().toLowerCase()
  const empCodeUpper = String(user.emp_code || '').trim().toUpperCase()
  const matched = q.get<{ id: number; emp_no: string; name: string }>(
    `SELECT id, COALESCE(emp_no, '') AS emp_no, name
     FROM employees
     WHERE deleted_at IS NULL
       AND (
         (? <> '' AND lower(COALESCE(email, '')) = ?)
         OR (? <> '' AND upper(COALESCE(emp_no, '')) = ?)
       )
     ORDER BY id ASC LIMIT 1`,
    emailLower,
    emailLower,
    empCodeUpper,
    empCodeUpper,
  )
  if (matched) {
    q.run(`UPDATE employees SET user_id = ?, updated_at = ? WHERE id = ?`, user.id, nowIso(), matched.id)
    return matched
  }

  const created = createRecord(
    getDef('employees'),
    {
      name: user.name || emailLower.split('@')[0] || 'Betterway Staff',
      user_id: user.id,
      email: emailLower || undefined,
      designation: user.designation || 'Mortgage Advisory',
      status: 'Active',
      join_date: todayStr(),
    },
    SYSTEM_CTX,
  )
  return {
    id: Number(created.id),
    emp_no: String(created.emp_no || user.emp_code || `BW-${created.id}`),
    name: String(created.name || user.name),
  }
}
