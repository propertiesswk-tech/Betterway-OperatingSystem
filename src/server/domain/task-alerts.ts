// Live alerts for tasks and owner notes.
// Every path that creates or changes a task (home board, mobile API, generic records) calls these,
// so the assignee gets a pop-up the moment work is given to them, and the creator when it is done.
import { q } from '../db'
import { callScope } from './call-scope'
import { assertMayGive, leadGiven } from './give-out'
import { registerEngineCallbacks, registerEntityHooks, type Rec } from '../engine'
import { notify, notifyLeadership } from '../notify'
import { bad, forbidden, notFound } from '../util'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { findPipelineStageDef } from '../../shared/mortgage/workflow'
import { boardCaseChanged, boardCaseDeleted, boardCaseOpened } from './board-cases'
import { caseGroupEvent, followUpDone } from './case-groups'
import { assertCanAssignTask } from './task-hierarchy'
import { visibleStaff } from '../routes/staff-day'

type Actor = Parameters<typeof isOwnerBwUser>[0] & { id: number; name?: string | null; isOwner?: boolean }

const DONE_STATUSES = new Set(['done', 'completed', 'closed'])
const TEAM_LEADS = new Set(['TEAM_MANAGER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN', 'HR_MANAGER'])

export const isDoneStatus = (status: unknown): boolean => DONE_STATUSES.has(String(status ?? '').trim().toLowerCase())

function actorIsOwner(actor: Actor | null | undefined): boolean {
  return !!actor && (actor.isOwner === true || isOwnerBwUser(actor))
}

/** Owners, team leads, the assignee and the creator may change a task; anyone else gets 403. */
export function assertCanChangeTask(taskId: number, user: Actor): Rec {
  const task = q.get<Rec>(`SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL`, taskId)
  if (!task) throw notFound('Task not found')
  const mine = Number(task.assignee_id) === Number(user.id) || Number(task.created_by) === Number(user.id)
  if (mine || actorIsOwner(user) || TEAM_LEADS.has(resolveBwRole(user) || '')) return task
  throw forbidden('Only the assignee, the creator or a manager can change this task')
}

function taskLine(task: Rec): string {
  const priority = String(task.priority ?? '')
  return [
    String(task.title ?? 'Task'),
    task.due_date ? `Due ${String(task.due_date).slice(0, 10)}` : '',
    priority && !/^(normal|medium)$/i.test(priority) ? `${priority} priority` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Tell the assignee a task was given to them (no alert when people assign themselves). */
/** Task alerts open the home board on the web and the Tasks tab in the phone app. */
export const TASKS_LINK = '/home?open=tasks'

export function alertTaskAssigned(task: Rec, actor: Actor | null | undefined, link = TASKS_LINK): void {
  const assignee = Number(task.assignee_id)
  if (!assignee || !actor || assignee === Number(actor.id)) return
  const owner = actorIsOwner(actor)
  notify(
    assignee,
    owner ? `Owner task from ${actor.name || 'the owner'}` : `Task assigned by ${actor.name || 'a colleague'}`,
    taskLine(task),
    link,
    owner ? 'owner' : 'task',
    `task:${task.id}:assign:${assignee}`,
  )
}

/** Tell the creator when someone else finishes their task. */
export function alertTaskStatus(task: Rec, oldStatus: unknown, actor: Actor | null | undefined, link = TASKS_LINK): void {
  if (!actor || !isDoneStatus(task.status) || isDoneStatus(oldStatus)) return
  if (task.link_entity === 'case_groups') followUpDone(task, actor)
  const creator = Number(task.created_by)
  if (!creator || creator === Number(actor.id)) return
  notify(creator, `Task done: ${String(task.title ?? 'Task')}`, `${actor.name || 'A colleague'} marked it done.`, link, 'task', `task:${task.id}:done`)
}

/** A sticky note addressed to one person, or an owner broadcast to all staff. */
export function alertStickyNote(note: Rec, actor: Actor, link = '/home'): void {
  const text = [note.title, note.body].map((v) => String(v ?? '').trim()).filter(Boolean).join(' — ').slice(0, 240)
  const owner = actorIsOwner(actor)
  const title = owner ? `Note from ${actor.name || 'the owner'}` : `Note from ${actor.name || 'a colleague'}`
  const kind = owner ? 'owner' : 'info'
  if (Number(note.for_user_id) && Number(note.for_user_id) !== Number(actor.id)) {
    notify(Number(note.for_user_id), title, text, link, kind, `note:${note.id}:${note.for_user_id}`)
  }
  if (Number(note.broadcast) === 1 && owner) {
    const staff = q.all<{ id: number }>(
      `SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL AND id <> ?`,
      actor.id,
    )
    for (const u of staff) notify(u.id, title, text, link, 'owner', `note:${note.id}:${u.id}`)
  }
}

/** Tell whoever raised an owner approval what the owner decided. */
export function alertDecisionOutcome(approval: Rec | null | undefined, actor: Actor, note = ''): void {
  if (!approval || !approval.requested_by) return
  const requester = Number(approval.requested_by)
  if (!requester || requester === Number(actor.id)) return
  const status = String(approval.status || '')
  const who = actor.name || 'The owner'
  const title =
    status === 'REJECTED'
      ? `Rejected by ${who}: ${approval.title}`
      : status === 'OWNER_1_APPROVED'
        ? `Approved by ${who}, waiting for the second owner: ${approval.title}`
        : status === 'APPROVED'
          ? `Approved by ${who}: ${approval.title}`
          : ''
  if (!title) return
  notify(
    requester,
    title,
    String(note || approval.rejection_note || approval.owner_2_note || approval.owner_1_note || '').trim(),
    '/home',
    'owner',
    `approval:${approval.id}:${status}`,
  )
}

let registered = false
/** Hooks for tasks saved through the generic record screens, and the engine's leadership alerts. */
export function registerTaskAlerts(): void {
  if (registered) return
  registered = true
  registerEngineCallbacks({
    notifyLeadership: (title, body, link, kind) => notifyLeadership(title, body, link, kind),
    mayGiveLead: assertMayGive,
    leadGiven,
    callRows: user => {
      const calls = callScope(user)
      return calls.all ? null : calls.where()
    },
    caseMoved: (rec, by) => caseGroupEvent([rec.permanent_ref, rec.case_no], `The case is now at: ${findPipelineStageDef(rec.stage).label}`, by),
    caseOpened: boardCaseOpened,
    caseChanged: boardCaseChanged,
    caseDeleted: boardCaseDeleted,
    teamOf: user => visibleStaff(user).map(p => p.id),
  })
  registerEntityHooks('tasks', {
    // Nobody gives a task to an Owner or to someone senior to them; system jobs are exempt.
    beforeSave({ rec, old, isNew, ctx }) {
      const actor = ctx.user as Actor | null
      // A follow-up of a case group is given inside the group, where it is checked who is in it.
      if (!ctx.system && rec.link_entity === 'case_groups' && (isNew || old?.link_entity !== 'case_groups' || Number(old?.link_id) !== Number(rec.link_id))) throw bad('Give the follow-up inside the group')
      if (!actor || ctx.system || !rec.assignee_id) return
      if (isNew || Number(old?.assignee_id) !== Number(rec.assignee_id)) assertCanAssignTask(actor, rec.assignee_id)
    },
    afterSave({ rec, old, isNew, ctx }) {
      const actor = ctx.user as Actor | null
      if (!actor) return
      const link = rec.id ? `/e/tasks/${rec.id}` : TASKS_LINK
      const run = () => {
        const task = { ...rec }
        if (isNew || Number(old?.assignee_id) !== Number(rec.assignee_id)) alertTaskAssigned(task, actor, link)
        if (!isNew) alertTaskStatus(task, old?.status, actor, link)
      }
      // Send after the save commits, so a rolled-back save never alerts anyone.
      if (ctx.after) ctx.after.push(run)
      else run()
    },
  })
}
