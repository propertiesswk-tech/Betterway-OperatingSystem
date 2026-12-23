// Groups for one case (or one topic): people, updates and follow-ups. A follow-up is an ordinary task linked to the
// group, so it is also in My Work, in the phone app and in HR's follow-up list. What happens on the case itself
// (stage, bank answer, papers) is written into its group by `caseGroupEvent`.
import type { SessionUser } from '../auth'
import { q, tx } from '../db'
import { canAccessCaseLoginRow } from '../engine'
import { pingEntityChange } from '../lib/live-data'
import { notify } from '../notify'
import { loadSettings } from '../settings'
import { bad, conflict, forbidden, notFound, nowIso, safeJson, todayStr } from '../util'
import { roleOf } from '../routes/staff-day'
import { attendancePolicy } from './attendance-month'
import { waiting } from './staff-follow-up'
import { alertTaskAssigned, isDoneStatus } from './task-alerts'
import { taskAssignBlockReason } from './task-hierarchy'
import { ledUserIds } from './teams'
import { teamPeople } from './team-builder'
import { findPipelineStageDef } from '../../shared/mortgage/workflow'
import { NEXT_STEP } from '../../shared/staff-follow-up'
import { getDubaiTimeParts, getDutyScheduleForDate } from '../../shared/uae-company-standards'
import { type CaseChoice, type CaseGroup, type CaseGroupRow, type GroupCase, type GroupFollowUp, type GroupPerson } from '../../shared/case-groups'

type Row = Record<string, any>
const SHOWN = 300
const link = (id: number) => `/case-groups?group=${id}`
const seesAll = (u: SessionUser) => ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN'].includes(roleOf(u) ?? '')
const upper = (v: unknown) => String(v ?? '').trim().toUpperCase()
const marks = (a: unknown[]) => a.map(() => '?').join(',')

// ------------------------------------------------------------------ the case of a group
// A case can be in two places under one reference: the pipeline (mortgage_cases) and the file for the bank (case_logins).
interface CaseRows { ref: string; login?: Row; deal?: Row }
const LOGIN = `id, ref_id, permanent_ref, created_by_user_id, team_manager_user_id, operations_manager_id, pipeline_stage, stage_history_json, main_applicant_json, bank_logins_json, created_at, updated_at`
const DEAL = `id, case_no, permanent_ref, client_name, stage, advisor_id, team_manager_id, ops_manager_id, created_by, updated_at`
const loginRef = (c: Row) => upper(c.permanent_ref || c.ref_id)
const dealRef = (c: Row) => upper(c.permanent_ref || c.case_no)

function caseRows(refs: string[]): Map<string, CaseRows> {
  const out = new Map<string, CaseRows>()
  const wanted = [...new Set(refs.filter(Boolean))]
  if (!wanted.length) return out
  const at = (ref: string) => out.get(ref) ?? out.set(ref, { ref }).get(ref)!
  for (const c of q.all<Row>(`SELECT ${LOGIN} FROM case_logins WHERE deleted_at IS NULL AND (upper(permanent_ref) IN (${marks(wanted)}) OR upper(ref_id) IN (${marks(wanted)})) ORDER BY id`, ...wanted, ...wanted)) at(wanted.includes(loginRef(c)) ? loginRef(c) : upper(c.ref_id)).login = c
  for (const c of q.all<Row>(`SELECT ${DEAL} FROM mortgage_cases WHERE deleted_at IS NULL AND (upper(permanent_ref) IN (${marks(wanted)}) OR upper(case_no) IN (${marks(wanted)})) ORDER BY id`, ...wanted, ...wanted)) at(wanted.includes(dealRef(c)) ? dealRef(c) : upper(c.case_no)).deal = c
  return out
}

const dealPeople = (d: Row) => [d.advisor_id, d.created_by, d.team_manager_id, d.ops_manager_id].map(Number)
const mayOpenDeal = (d: Row, u: SessionUser) => ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'].includes(roleOf(u) ?? '') || dealPeople(d).includes(Number(u.id))
const clientOf = (c: CaseRows) => String((c.login && safeJson<Row>(c.login.main_applicant_json, {}).fullName) || c.deal?.client_name || 'Client')
const stageOfCase = (c: CaseRows) => findPipelineStageDef(c.login?.pipeline_stage ?? c.deal?.stage)
const mayOpenCase = (c: CaseRows, u: SessionUser) => (!!c.login && canAccessCaseLoginRow(c.login, u)) || (!!c.deal && mayOpenDeal(c.deal, u))

function caseDto(c: CaseRows | undefined, viewer: SessionUser): GroupCase | null {
  if (!c) return null
  const stage = stageOfCase(c)
  const wait = c.login ? waiting(c.login) : null
  const banks = safeJson<Row[]>(c.login?.bank_logins_json, [])
  const openLogin = !!c.login && canAccessCaseLoginRow(c.login, viewer)
  const openDeal = !!c.deal && mayOpenDeal(c.deal, viewer)
  return {
    ref: c.ref, client: clientOf(c), stageLabel: stage.label, days: wait ? Math.floor(wait.hours / 24) : null, late: !!wait?.late, next: NEXT_STEP[stage.code] ?? '',
    banks: (Array.isArray(banks) ? banks : []).map(b => `${b.bankName || 'Bank'}: ${b.status || 'Prepared'}`),
    webPath: openLogin ? `/coordinator?case=${c.login!.id}` : openDeal ? `/e/mortgage_cases/${c.deal!.id}` : null,
    appPath: openLogin ? `/case-file/${c.login!.id}` : openDeal ? `/case/${c.deal!.id}` : null,
  }
}

/** Cases the viewer can start a group for, newest first, or the one with this reference. */
export function caseChoices(viewer: SessionUser, search: string, ref = ''): CaseChoice[] {
  const words = search.trim().toLowerCase().slice(0, 80)
  const like = `%${words.replace(/[%_\\]/g, ' ')}%`
  const found = new Set<string>()
  if (ref) found.add(upper(ref))
  else {
    for (const c of q.all<Row>(`SELECT ref_id, permanent_ref FROM case_logins WHERE deleted_at IS NULL AND (lower(COALESCE(permanent_ref,'') || ' ' || COALESCE(ref_id,'') || ' ' || COALESCE(main_applicant_json,'')) LIKE ?) ORDER BY id DESC LIMIT 400`, like)) found.add(loginRef(c))
    for (const c of q.all<Row>(`SELECT case_no, permanent_ref FROM mortgage_cases WHERE deleted_at IS NULL AND (lower(COALESCE(permanent_ref,'') || ' ' || COALESCE(case_no,'') || ' ' || COALESCE(client_name,'')) LIKE ?) ORDER BY id DESC LIMIT 400`, like)) found.add(dealRef(c))
  }
  const all = seesAll(viewer)
  const rows = [...caseRows([...found]).values()].filter(c => all || mayOpenCase(c, viewer))
  // The client's name must match, not another word of the saved form.
  const hits = (ref ? rows : rows.filter(c => `${c.ref} ${clientOf(c)}`.toLowerCase().includes(words)))
    .sort((a, b) => String(b.login?.updated_at ?? b.deal?.updated_at ?? '').localeCompare(String(a.login?.updated_at ?? a.deal?.updated_at ?? '')))
    .slice(0, 40)
  const groups = new Map(hits.length ? q.all<Row>(`SELECT * FROM case_groups WHERE status = 'Open' AND case_ref IN (${marks(hits)})`, ...hits.map(c => c.ref)).map(g => [String(g.case_ref), g]) : [])
  const staff = new Set(teamPeople([]).map(p => p.id))
  return hits.map(c => {
    const g = groups.get(c.ref)
    const people = [c.login?.created_by_user_id, c.login?.operations_manager_id, c.login?.team_manager_user_id, c.deal?.advisor_id, c.deal?.ops_manager_id, c.deal?.team_manager_id].map(Number)
    return {
      ref: c.ref, client: clientOf(c), stageLabel: stageOfCase(c).label, peopleIds: [...new Set(people)].filter(id => staff.has(id)),
      group: g ? { id: Number(g.id), title: String(g.title), leader: String(q.val<string>(`SELECT name FROM users WHERE id = ?`, g.leader_id) ?? ''), canOpen: sees(viewer, g) } : null,
    }
  })
}

// ------------------------------------------------------------------ groups
const memberIds = (id: number) => q.all<{ u: number }>(`SELECT user_id AS u FROM case_group_members WHERE group_id = ? ORDER BY joined_at, user_id`, id).map(r => Number(r.u))

/** Its people; Owners, HR and the Office Admin; and whoever leads one of its people. */
function sees(viewer: SessionUser, g: Row, led = ledUserIds(viewer.id)): boolean {
  if (seesAll(viewer) || Number(g.created_by) === Number(viewer.id)) return true
  return memberIds(Number(g.id)).some(id => id === Number(viewer.id) || led.has(id))
}
const manages = (viewer: SessionUser, g: Row) => seesAll(viewer) || [g.leader_id, g.created_by].map(Number).includes(Number(viewer.id))

function load(viewer: SessionUser, id: number): Row {
  const g = q.get<Row>(`SELECT * FROM case_groups WHERE id = ?`, id)
  if (!g || !sees(viewer, g)) throw notFound('Group not found')
  return g
}
function loadOpen(viewer: SessionUser, id: number): Row {
  const g = load(viewer, id)
  if (g.status !== 'Open') throw bad('This group is closed. Open it again first')
  return g
}

const names = () => new Map(q.all<{ id: number; name: string; designation: string | null }>(`SELECT id, name, designation FROM users`).map(u => [Number(u.id), u]))
const TASKS = `link_entity = 'case_groups' AND deleted_at IS NULL`

function rowDto(g: Row, viewer: SessionUser, cases: Map<string, CaseRows>, who: ReturnType<typeof names>): CaseGroupRow {
  const id = Number(g.id)
  const today = todayStr()
  const people = memberIds(id)
  const n = q.get<Row>(`SELECT COUNT(*) AS open, SUM(CASE WHEN due_date IS NOT NULL AND due_date <> '' AND due_date < ? THEN 1 ELSE 0 END) AS late FROM tasks WHERE ${TASKS} AND link_id = ? AND COALESCE(status,'') <> 'Done'`, today, id)
  const last = q.get<Row>(`SELECT author_name, body, created_at FROM case_group_updates WHERE group_id = ? ORDER BY id DESC LIMIT 1`, id)
  const unread = q.val<number>(`SELECT COUNT(*) FROM case_group_updates u JOIN case_group_members m ON m.group_id = u.group_id AND m.user_id = ? WHERE u.group_id = ? AND u.id > m.last_read_id AND COALESCE(u.author_id, 0) <> ?`, viewer.id, id, viewer.id)
  return {
    id, title: String(g.title), open: g.status === 'Open', case: g.case_ref ? caseDto(cases.get(String(g.case_ref)), viewer) : null, leader: who.get(Number(g.leader_id))?.name ?? '', people: people.length,
    followUps: Number(n?.open ?? 0), late: Number(n?.late ?? 0), unread: Number(unread ?? 0), last: last ? `${last.author_name}: ${last.body}`.slice(0, 200) : '', lastAt: String(last?.created_at ?? g.created_at), mine: people.includes(Number(viewer.id)),
  }
}

export function listGroups(viewer: SessionUser): CaseGroupRow[] {
  const led = ledUserIds(viewer.id)
  const rows = q.all<Row>(`SELECT * FROM case_groups ORDER BY updated_at DESC LIMIT 1000`).filter(g => sees(viewer, g, led)).slice(0, SHOWN)
  const cases = caseRows(rows.map(g => String(g.case_ref)))
  const who = names()
  return rows.map(g => rowDto(g, viewer, cases, who)).sort((a, b) => Number(b.open) - Number(a.open) || b.lastAt.localeCompare(a.lastAt))
}

/** An Owner never gets work from others. The leader gives follow-ups to everybody else; the rest follow the task rule. */
const mayGive = (viewer: SessionUser, manage: boolean, toId: number, ownerIds: Set<number>) => toId === Number(viewer.id) || (!ownerIds.has(toId) && (manage || !taskAssignBlockReason(viewer, toId)))

export function oneGroup(viewer: SessionUser, id: number): CaseGroup {
  const g = load(viewer, id)
  const who = names()
  const row = rowDto(g, viewer, caseRows([String(g.case_ref)]), who)
  const manage = manages(viewer, g)
  const owners = ownerSet()
  const today = todayStr()
  const updates = q.all<Row>(`SELECT * FROM case_group_updates WHERE group_id = ? ORDER BY id DESC LIMIT ${SHOWN}`, id)
  if (updates[0]) q.run(`UPDATE case_group_members SET last_read_id = ? WHERE group_id = ? AND user_id = ? AND last_read_id < ?`, updates[0].id, id, viewer.id, updates[0].id)
  return {
    ...row, unread: 0, canManage: manage,
    people: memberIds(id)
      .map((u): GroupPerson => ({ id: u, name: who.get(u)?.name ?? 'Former member', designation: String(who.get(u)?.designation ?? ''), leader: u === Number(g.leader_id), canGive: mayGive(viewer, manage, u, owners) }))
      .sort((a, b) => Number(b.leader) - Number(a.leader) || a.name.localeCompare(b.name)),
    updates: updates.map(u => ({ id: Number(u.id), kind: u.kind, authorId: u.author_id ? Number(u.author_id) : null, author: String(u.author_name), body: String(u.body), at: String(u.created_at) })),
    followUpList: q
      .all<Row>(`SELECT id, title, assignee_id, created_by, due_date, status FROM tasks WHERE ${TASKS} AND link_id = ? ORDER BY CASE WHEN status = 'Done' THEN 1 ELSE 0 END, CASE WHEN status = 'Done' THEN '' ELSE COALESCE(NULLIF(due_date,''),'9999') END, id DESC LIMIT ${SHOWN}`, id)
      .map((t): GroupFollowUp => {
        const done = isDoneStatus(t.status)
        const due = t.due_date ? String(t.due_date).slice(0, 10) : null
        return { id: Number(t.id), title: String(t.title), toId: Number(t.assignee_id), to: who.get(Number(t.assignee_id))?.name ?? '', by: who.get(Number(t.created_by))?.name ?? '', due, done, late: !done && !!due && due < today, canChange: row.open && (manage || [t.assignee_id, t.created_by].map(Number).includes(Number(viewer.id))) }
      }),
  }
}

const ownerSet = () => new Set(teamPeople([]).filter(p => p.isOwner).map(p => p.id))

function say(id: number, kind: 'update' | 'event', by: { id: number; name: string } | null, body: string): void {
  const now = nowIso()
  q.insert(`INSERT INTO case_group_updates(group_id, kind, author_id, author_name, body, created_at) VALUES (?,?,?,?,?,?)`, id, kind, by?.id ?? null, by?.name ?? 'System', body, now)
  q.run(`UPDATE case_groups SET updated_at = ? WHERE id = ?`, now, id)
}
const changed = (op: 'create' | 'update' = 'update') => pingEntityChange('case_groups', op)
const nameList = (ids: number[], who = names()) => ids.map(id => who.get(id)?.name ?? '').filter(Boolean).join(', ')

function join(g: Row, ids: number[], actor: SessionUser): void {
  const now = nowIso()
  for (const u of ids) q.run(`INSERT INTO case_group_members(group_id, user_id, joined_at) VALUES (?,?,?) ON CONFLICT DO NOTHING`, g.id, u, now)
  for (const u of ids) if (u !== Number(actor.id)) notify(u, `You are in the group ${g.title}`, Number(g.leader_id) === u ? 'You lead it. Open it to write the first update and give follow-ups.' : `${names().get(Number(g.leader_id))?.name ?? 'A colleague'} leads it. Open it to see the updates and follow-ups.`, link(Number(g.id)), 'group')
}

function checkPeople(ids: number[]): void {
  const staff = new Set(teamPeople([]).map(p => p.id))
  if (ids.some(id => !staff.has(id))) throw bad('One of the people chosen is no longer on the staff list')
}

export function startGroup(viewer: SessionUser, input: { title: string; ref: string; leaderId: number; memberIds: number[]; note: string }): CaseGroup {
  const ref = upper(input.ref)
  if (ref) {
    const choice = caseChoices(viewer, '', ref)[0]
    if (!choice) throw notFound('Case not found, or it is not one of yours')
    if (choice.group) throw conflict(`This case has a group already: ${choice.group.title}${choice.group.canOpen ? '' : `. Ask ${choice.group.leader} to add you`}`)
  } else if (!seesAll(viewer) && !['TEAM_MANAGER', 'OPERATIONS_MANAGER', 'IT_MARKETING'].includes(roleOf(viewer) ?? '') && !ledUserIds(viewer.id).size) {
    throw forbidden('Choose the case this group is for')
  }
  const people = [...new Set([input.leaderId, ...input.memberIds])]
  checkPeople(people)
  if (people.length < 2) throw bad('Choose at least one more person')
  const now = nowIso()
  const id = tx(() => {
    const id = Number(q.insert(`INSERT INTO case_groups(title, case_ref, leader_id, created_by, status, created_at, updated_at) VALUES (?,?,?,?,'Open',?,?)`, input.title, ref, input.leaderId, viewer.id, now, now))
    say(id, 'event', viewer, `Started the group with ${nameList(people)}`)
    if (input.note) say(id, 'update', viewer, input.note)
    return id
  })
  join({ id, title: input.title, leader_id: input.leaderId }, people, viewer)
  changed('create')
  return oneGroup(viewer, id)
}

export function changeGroup(viewer: SessionUser, id: number, c: { title?: string; leaderId?: number; add?: number[]; remove?: number[]; open?: boolean }): CaseGroup {
  const g = load(viewer, id)
  if (!manages(viewer, g)) throw forbidden('The leader of the group, HR, the Office Admin or an Owner changes it')
  if (g.status !== 'Open' && c.open !== true) throw bad('This group is closed. Open it again first')
  if (c.open === true && g.status !== 'Open' && g.case_ref && q.val(`SELECT id FROM case_groups WHERE case_ref = ? AND status = 'Open'`, g.case_ref)) throw conflict('This case has another open group')
  const now = memberIds(id)
  const leaderId = c.leaderId ?? Number(g.leader_id)
  const add = [...new Set([...(c.add ?? []), leaderId])].filter(u => !now.includes(u))
  const out = [...new Set(c.remove ?? [])].filter(u => now.includes(u))
  checkPeople(add)
  if (out.includes(leaderId)) throw bad('Choose another leader first')
  tx(() => {
    const who = names()
    if (c.title && c.title !== g.title) {
      q.run(`UPDATE case_groups SET title = ? WHERE id = ?`, c.title, id)
      say(id, 'event', viewer, `Changed the name to ${c.title}`)
    }
    if (leaderId !== Number(g.leader_id)) {
      q.run(`UPDATE case_groups SET leader_id = ? WHERE id = ?`, leaderId, id)
      say(id, 'event', viewer, `Made ${nameList([leaderId], who)} the leader`)
    }
    if (c.add?.some(u => add.includes(u))) say(id, 'event', viewer, `Added ${nameList(add, who)}`)
    for (const u of out) {
      q.run(`DELETE FROM case_group_members WHERE group_id = ? AND user_id = ?`, id, u)
      // Their open follow-ups of this group go to the leader, so nothing is left with somebody who cannot see it.
      const moved = q.run(`UPDATE tasks SET assignee_id = ?, updated_at = ? WHERE ${TASKS} AND link_id = ? AND assignee_id = ? AND COALESCE(status,'') <> 'Done'`, leaderId, nowIso(), id, u).changes
      say(id, 'event', viewer, `Took ${nameList([u], who)} out${moved ? `. ${moved} open follow-up${moved === 1 ? '' : 's'} went to ${nameList([leaderId], who)}` : ''}`)
    }
    if (c.open !== undefined && c.open !== (g.status === 'Open')) {
      q.run(`UPDATE case_groups SET status = ? WHERE id = ?`, c.open ? 'Open' : 'Closed', id)
      say(id, 'event', viewer, c.open ? 'Opened the group again' : 'Closed the group')
    }
  })
  join({ id, title: c.title ?? g.title, leader_id: leaderId }, add, viewer)
  if (leaderId !== Number(g.leader_id) && !add.includes(leaderId) && leaderId !== Number(viewer.id)) notify(leaderId, `You lead the group ${c.title ?? g.title}`, `${viewer.name} made you the leader.`, link(id), 'group')
  changed()
  if (out.length) pingEntityChange('tasks', 'update')
  return oneGroup(viewer, id)
}

export function writeUpdate(viewer: SessionUser, id: number, body: string): CaseGroup {
  const g = loadOpen(viewer, id)
  say(id, 'update', viewer, body)
  for (const u of memberIds(id)) if (u !== Number(viewer.id)) notify(u, `${viewer.name} in ${g.title}`, body.slice(0, 240), link(id), 'group')
  changed()
  return oneGroup(viewer, id)
}

export function giveFollowUp(viewer: SessionUser, id: number, input: { title: string; assigneeId: number; due: string }): CaseGroup {
  const g = loadOpen(viewer, id)
  const person = oneGroup(viewer, id).people.find(p => p.id === input.assigneeId)
  if (!person) throw bad('Choose somebody in this group')
  if (!person.canGive) throw forbidden(ownerSet().has(person.id) ? `${person.name} is an Owner. Write an update instead` : `Ask the leader of the group to give ${person.name} this follow-up`)
  if (input.due < todayStr()) throw bad('Choose today or a later day')
  const now = nowIso()
  const taskId = tx(() => {
    const t = q.insert(
      `INSERT INTO tasks(title, status, priority, kind, due_date, assignee_id, link_entity, link_id, link_label, created_by, created_at, updated_at) VALUES (?, 'Todo', 'Normal', 'Follow-up', ?, ?, 'case_groups', ?, ?, ?, ?, ?)`,
      input.title, input.due, input.assigneeId, id, g.title, viewer.id, now, now,
    )
    say(id, 'event', viewer, `Gave ${person.id === Number(viewer.id) ? 'themselves' : person.name} a follow-up: ${input.title}`)
    return Number(t)
  })
  alertTaskAssigned(q.get<Row>(`SELECT * FROM tasks WHERE id = ?`, taskId)!, viewer, link(id))
  changed()
  pingEntityChange('tasks', 'create')
  return oneGroup(viewer, id)
}

export function changeFollowUp(viewer: SessionUser, id: number, taskId: number, c: { done?: boolean; due?: string }): CaseGroup {
  loadOpen(viewer, id)
  const f = oneGroup(viewer, id).followUpList.find(x => x.id === taskId)
  if (!f) throw notFound('Follow-up not found')
  if (!f.canChange) throw forbidden('The person who has it, the one who gave it or the leader changes it')
  if (c.due && c.due < todayStr()) throw bad('Choose today or a later day')
  const now = nowIso()
  if (c.due && c.due !== f.due) {
    q.run(`UPDATE tasks SET due_date = ?, updated_at = ? WHERE id = ?`, c.due, now, taskId)
    say(id, 'event', viewer, `Moved the day of a follow-up: ${f.title}`)
    if (f.toId !== Number(viewer.id)) notify(f.toId, `New day for: ${f.title}`, `${viewer.name} moved it to ${c.due}.`, link(id), 'task')
  }
  if (c.done !== undefined && c.done !== f.done) {
    q.run(`UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?`, c.done ? 'Done' : 'Todo', c.done ? now : null, now, taskId)
    if (c.done) {
      const t = q.get<Row>(`SELECT created_by FROM tasks WHERE id = ?`, taskId)!
      followUpDone({ link_id: id, title: f.title }, viewer)
      if (Number(t.created_by) !== Number(viewer.id)) notify(Number(t.created_by), `Follow-up done: ${f.title}`, `${viewer.name} marked it done.`, link(id), 'task', `task:${taskId}:done`)
    } else say(id, 'event', viewer, `Opened a follow-up again: ${f.title}`)
  }
  changed()
  pingEntityChange('tasks', 'update')
  return oneGroup(viewer, id)
}

/** Also called when the task is finished in My Work or in the phone app. */
export function followUpDone(task: Row, by: { id: number; name?: string | null }): void {
  if (!q.val(`SELECT id FROM case_groups WHERE id = ?`, task.link_id)) return
  say(Number(task.link_id), 'event', { id: Number(by.id), name: String(by.name || 'A colleague') }, `Finished a follow-up: ${task.title}`)
  changed()
}

/**
 * Something happened on a case: written into its open group. People of the group who are not told by the case itself
 * get a notification. `key` stops repeats of the same event.
 */
export function caseGroupEvent(refs: unknown[], text: string, by: { id?: number | null; name?: string | null } | null, told: number[] = [], key = ''): void {
  const wanted = [...new Set(refs.map(upper).filter(Boolean))]
  if (!wanted.length) return
  const g = q.get<Row>(`SELECT id, title FROM case_groups WHERE status = 'Open' AND case_ref IN (${marks(wanted)}) LIMIT 1`, ...wanted)
  if (!g) return
  const id = Number(g.id)
  if (key && !q.run(`INSERT INTO case_group_seen(group_id, event_key) VALUES (?,?) ON CONFLICT DO NOTHING`, id, key.slice(0, 200)).changes) return
  say(id, 'event', by?.id ? { id: Number(by.id), name: String(by.name || names().get(Number(by.id))?.name || 'A colleague') } : null, text.slice(0, 1000))
  for (const u of memberIds(id)) if (u !== Number(by?.id) && !told.includes(u)) notify(u, `News in ${g.title}`, text.slice(0, 240), link(id), 'group')
  changed()
}

/** On working days from 09:00: a follow-up of today is brought up once, a late one every morning; the leader hears once. */
export function remindGroupFollowUps(now = new Date()): number {
  const { dateStr: today, minutesOfDay } = getDubaiTimeParts(now)
  if (minutesOfDay < 9 * 60 || minutesOfDay > 18 * 60) return 0
  const rows = q.all<Row>(
    `SELECT t.id, t.title, t.assignee_id, t.due_date, g.id AS group_id, g.title AS group_title, g.leader_id FROM tasks t JOIN case_groups g ON g.id = t.link_id
     WHERE t.link_entity = 'case_groups' AND t.deleted_at IS NULL AND COALESCE(t.status,'') <> 'Done' AND g.status = 'Open' AND t.due_date IS NOT NULL AND t.due_date <> '' AND t.due_date <= ?
       AND NOT EXISTS (SELECT 1 FROM case_group_seen s WHERE s.group_id = g.id AND s.event_key = 'follow-up:' || t.id || ':' || ?) LIMIT 200`,
    today, today,
  )
  if (!rows.length || !getDutyScheduleForDate(now, loadSettings()).isWorkingDay || attendancePolicy().holidays.includes(today)) return 0
  let sent = 0
  for (const t of rows) {
    // Only one server sends the reminder of the day.
    if (!q.run(`INSERT INTO case_group_seen(group_id, event_key) VALUES (?,?) ON CONFLICT DO NOTHING`, t.group_id, `follow-up:${t.id}:${today}`).changes) continue
    const due = String(t.due_date).slice(0, 10)
    notify(Number(t.assignee_id), due < today ? `Late: ${t.title}` : `Today: ${t.title}`, `Follow-up in ${t.group_title}`, link(Number(t.group_id)), due < today ? 'question_late' : 'task', `group-task:${t.id}:${today}`)
    if (due < today && Number(t.leader_id) !== Number(t.assignee_id)) notify(Number(t.leader_id), `Late in ${t.group_title}: ${t.title}`, `${names().get(Number(t.assignee_id))?.name ?? 'A colleague'} has it.`, link(Number(t.group_id)), 'group', `group-task-late:${t.id}:${due}`)
    sent++
  }
  return sent
}
