// Who may give a task to whom.
// Nobody assigns a task to a Co-Owner, nor to anyone senior to them: a more senior role, or anyone above them
// in their reporting line (employees.manager_id, or a position above theirs). A task for yourself is always allowed.
// Every path that creates or reassigns a task (phone app, web home board, generic records) checks this.
import { q } from '../db'
import { loadUser } from '../auth'
import { forbidden } from '../util'
import { canAssignTaskByRole, isOwnerBwUser, resolveBwRole, type BwAccessUser, type BwRole } from '../../shared/bw-staff-access'
import { ledUserIds, positionLineManagerUserIds } from './teams'

type Actor = BwAccessUser & { id: number; isOwner?: boolean | null }

function actorRole(actor: Actor): BwRole | null {
  if (actor.isOwner === true || isOwnerBwUser(actor)) return 'OWNER'
  return resolveBwRole(actor)
}

/**
 * User ids above this user in their reporting line (employees.manager_id chain and positions above theirs), without
 * the people this user leads in another team: those get tasks from them there.
 */
export function lineManagerUserIds(userId: number): Set<number> {
  const out = positionLineManagerUserIds(userId)
  let emp = q.get<{ id: number; manager_id: number | null }>(
    `SELECT id, manager_id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT 1`,
    userId,
  )
  const seen = new Set<number>()
  while (emp?.manager_id && !seen.has(Number(emp.manager_id)) && seen.size < 12) {
    seen.add(Number(emp.manager_id))
    const mgr = q.get<{ id: number; user_id: number | null; manager_id: number | null }>(
      `SELECT id, user_id, manager_id FROM employees WHERE id = ? AND deleted_at IS NULL`,
      Number(emp.manager_id),
    )
    if (!mgr) break
    if (mgr.user_id) out.add(Number(mgr.user_id))
    emp = mgr
  }
  for (const id of ledUserIds(userId)) out.delete(id)
  return out
}

/** Why `actor` may not give a task to `assigneeId`, or null when they may. */
export function taskAssignBlockReason(actor: Actor, assigneeId: unknown, managers?: Set<number>): string | null {
  const targetId = Number(assigneeId)
  if (!Number.isInteger(targetId) || targetId <= 0 || targetId === Number(actor.id)) return null
  const target = loadUser(targetId)
  if (!target || target.party_id) return 'That person is not an active staff member'
  const targetRole = target.isOwner ? 'OWNER' : resolveBwRole(target)
  if (targetRole === 'OWNER') return 'Tasks cannot be assigned to the Owners'
  if (!canAssignTaskByRole(actorRole(actor), targetRole)) {
    return `You cannot assign tasks to ${target.name}: they are senior to you`
  }
  if ((managers ?? lineManagerUserIds(Number(actor.id))).has(targetId)) {
    return `You cannot assign tasks to ${target.name}: they are your line manager`
  }
  return null
}

/** Throws 403 when `actor` may not give a task to `assigneeId`. */
export function assertCanAssignTask(actor: Actor, assigneeId: unknown): void {
  const reason = taskAssignBlockReason(actor, assigneeId)
  if (reason) throw forbidden(reason)
}

export interface AssignableStaff {
  id: number
  name: string
  designation: string
  role: string
  self: boolean
}

/** Active staff the actor may give a task to, themselves first. */
export function assignableStaff(actor: Actor): AssignableStaff[] {
  const managers = lineManagerUserIds(Number(actor.id))
  const rows = q.all<{ id: number; name: string; designation: string | null }>(
    `SELECT id, name, designation FROM users
     WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL
     ORDER BY name ASC`,
  )
  const out: AssignableStaff[] = []
  for (const r of rows) {
    const self = Number(r.id) === Number(actor.id)
    if (!self && taskAssignBlockReason(actor, r.id, managers)) continue
    const u = self ? null : loadUser(Number(r.id))
    out.push({
      id: Number(r.id),
      name: String(r.name || 'Staff'),
      designation: String(r.designation || ''),
      role: self ? String(actorRole(actor) || '') : String(u?.bw_role || ''),
      self,
    })
  }
  return out.sort((a, b) => Number(b.self) - Number(a.self))
}
