// Following up staff: one line per person with everything open and late, one person's pipeline (cases, leads, tasks),
// and questions that stay open until they are answered. Who may see whom is decided by routes/staff-day.ts
// (`visibleStaff`, `targetUser`): HR follows up everyone except the Owners and the office admin.
import type { SessionUser } from '../auth'
import { q } from '../db'
import { canAccessCaseLoginRow } from '../engine'
import { pingEntityChange } from '../lib/live-data'
import { notify } from '../notify'
import { bad, forbidden, notFound, nowIso, safeJson, todayStr } from '../util'
import { attendanceFor, CLOSED_LEAD_STATUSES, leadVisible, roleOf, type StaffLite } from '../routes/staff-day'
import { attendancePolicy } from './attendance-month'
import type { CallScope } from './call-scope'
import { getDubaiTimeParts, getDutyScheduleForDate } from '../../shared/uae-company-standards'
import { loadSettings } from '../settings'
import { findPipelineStageDef } from '../../shared/mortgage/workflow'
import { NEXT_STEP, type AskAbout, type FollowUpPerson, type OpenCase, type OpenLead, type OpenTask, type PersonPipeline, type StaffQuestion } from '../../shared/staff-follow-up'

type Row = Record<string, any>
const owner = (u: SessionUser) => roleOf(u) === 'OWNER'
const CLOSED = CLOSED_LEAD_STATUSES.map(s => `'${s}'`).join(',')
const OPEN_CASES = `deleted_at IS NULL AND COALESCE(pipeline_stage,'') NOT IN ('11_COMMISSION','12_CLIENT_CARE')`
const LIST = 100
const hoursSince = (iso: unknown) => Math.max(0, (Date.now() - Date.parse(String(iso ?? ''))) / 3_600_000) || 0

/** How long a case has been in its stage, and whether that is longer than the stage allows. */
export function waiting(c: Row): { since: string; hours: number; late: boolean } {
  const since = String([...safeJson<Row[]>(c.stage_history_json, [])].reverse().find(h => h.stage === c.pipeline_stage)?.updatedAt || c.created_at || c.updated_at || '')
  const hours = hoursSince(since)
  const allowed = findPipelineStageDef(c.pipeline_stage).slaHours
  return { since, hours, late: allowed > 0 && hours > allowed }
}

export function followUpBoard(people: StaffLite[], calls: CallScope): FollowUpPerson[] {
  const ids = people.map(p => Number(p.id))
  if (!ids.length) return []
  const today = todayStr()
  const marks = ids.map(() => '?').join(',')
  const map = <T = number>(sql: string, ...args: unknown[]) => new Map(q.all<{ u: number; n: T }>(sql, ...args).map(r => [Number(r.u), r.n]))
  const by = (table: string, who: string, where: string, ...args: unknown[]) => map(`SELECT ${who} AS u, COUNT(*) AS n FROM ${table} WHERE ${who} IN (${marks}) AND deleted_at IS NULL AND ${where} GROUP BY ${who}`, ...ids, ...args)
  const openLead = `COALESCE(status,'New') NOT IN (${CLOSED})`
  const leads = by('leads', 'owner_id', openLead)
  const overdue = by('leads', 'owner_id', `${openLead} AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ?`, today)
  const tasks = by('tasks', 'assignee_id', `COALESCE(status,'') <> 'Done'`)
  const tasksLate = by('tasks', 'assignee_id', `COALESCE(status,'') <> 'Done' AND due_date IS NOT NULL AND due_date <> '' AND due_date < ?`, today)
  const numbers = by('cold_calls', 'assigned_to', `status = 'new'`)
  const plan = by('daily_plan_items', 'user_id', 'plan_date = ?', today)
  const planDone = by('daily_plan_items', 'user_id', `plan_date = ? AND status = 'Done'`, today)
  const asked = map(`SELECT user_id AS u, COUNT(*) AS n FROM staff_questions WHERE user_id IN (${marks}) AND status = 'Waiting' GROUP BY user_id`, ...ids)
  const last = map<string>(`SELECT user_id AS u, MAX(at) AS n FROM audit_log WHERE user_id IN (${marks}) AND action NOT LIKE 'login%' AND action NOT LIKE 'logout%' AND action NOT LIKE 'view%' GROUP BY user_id`, ...ids)
  const lastWork = map<string>(`SELECT user_id AS u, MAX(created_at) AS n FROM daily_work_entries WHERE user_id IN (${marks}) AND deleted_at IS NULL GROUP BY user_id`, ...ids)

  const cases = new Map<number, { all: number; late: number }>()
  for (const c of q.all<Row>(`SELECT id, created_by_user_id, team_manager_user_id, operations_manager_id, pipeline_stage, stage_history_json, created_at, updated_at FROM case_logins WHERE ${OPEN_CASES}`)) {
    const late = waiting(c).late
    // Counted once for each person who works on it.
    for (const id of new Set([c.created_by_user_id, c.team_manager_user_id, c.operations_manager_id].map(Number).filter(Boolean))) {
      const n = cases.get(id) ?? { all: 0, late: 0 }
      cases.set(id, { all: n.all + 1, late: n.late + (late ? 1 : 0) })
    }
  }

  return people
    .map((p): FollowUpPerson => {
      const id = Number(p.id)
      const n = (m: Map<number, unknown>) => Number(m.get(id) ?? 0)
      const day = attendanceFor(id, today)
      const c = cases.get(id) ?? { all: 0, late: 0 }
      const lastAt = [last.get(id), lastWork.get(id)].filter((x): x is string => !!x).sort().at(-1) ?? null
      return {
        id, name: p.name, designation: p.designation, checkIn: day.checkIn ?? '', dayStatus: day.status,
        cases: c.all, casesLate: c.late, leads: n(leads), followUpsOverdue: n(overdue), tasks: n(tasks), tasksOverdue: n(tasksLate), numbersToCall: calls.seesPerson(id) ? n(numbers) : null, planToday: n(plan), planDone: n(planDone),
        lastWorkAt: lastAt, waitingAnswers: n(asked), late: c.late + n(overdue) + n(tasksLate),
      }
    })
    .sort((a, b) => b.late - a.late || a.name.localeCompare(b.name))
}

export function personPipeline(person: StaffLite, viewer: SessionUser): PersonPipeline {
  const id = Number(person.id)
  const today = todayStr()
  const names = new Map(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))

  const cases = q
    .all<Row>(
      `SELECT id, ref_id, permanent_ref, created_by_user_id, created_by_name, team_manager_user_id, operations_manager_id, pipeline_stage, stage_history_json, main_applicant_json, property_details_json, bank_logins_json, created_at, updated_at
       FROM case_logins WHERE ${OPEN_CASES} AND (created_by_user_id = ? OR team_manager_user_id = ? OR operations_manager_id = ?) ORDER BY id DESC`,
      id, id, id,
    )
    .map((c): OpenCase => {
      const w = waiting(c)
      const stage = findPipelineStageDef(c.pipeline_stage)
      const banks = safeJson<Row[]>(c.bank_logins_json, [])
      return {
        id: Number(c.id), ref: String(c.permanent_ref || c.ref_id), client: String(safeJson<Row>(c.main_applicant_json, {}).fullName || 'Client'), stage: stage.code, stageLabel: stage.label,
        since: w.since, days: Math.floor(w.hours / 24), state: w.late ? 'late' : 'ok', next: NEXT_STEP[stage.code] ?? '',
        part: Number(c.operations_manager_id) === id ? 'Handles the bank work' : Number(c.created_by_user_id) === id ? 'Opened by them' : `Team case of ${c.created_by_name || 'the team'}`,
        banks: (Array.isArray(banks) ? banks : []).map(b => `${b.bankName || 'Bank'}: ${b.status || 'Prepared'}`), loanAed: Number(safeJson<Row>(c.property_details_json, {}).requestedLoanAed || 0), canOpen: canAccessCaseLoginRow(c, viewer),
      }
    })
    .sort((a, b) => Number(b.state === 'late') - Number(a.state === 'late') || b.days - a.days)

  const leadCount = Number(q.val<number>(`SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND owner_id = ? AND COALESCE(status,'New') NOT IN (${CLOSED})`, id) ?? 0)
  // The ones past their date first, then those without a date, then the next ones.
  const leadRows = q.all<Row>(
    `SELECT id, company, contact_name, permanent_ref, lead_no, status, next_follow_up, owner_id, created_by, created_at FROM leads WHERE deleted_at IS NULL AND owner_id = ? AND COALESCE(status,'New') NOT IN (${CLOSED})
     ORDER BY CASE WHEN next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ? THEN 0 WHEN next_follow_up IS NULL OR next_follow_up = '' THEN 1 ELSE 2 END, next_follow_up, id DESC LIMIT ${LIST}`,
    id, today,
  )
  const lastAct = new Map<number, Row>()
  if (leadRows.length)
    for (const a of q.all<Row>(`SELECT link_id, type, outcome, notes, created_at FROM activities WHERE deleted_at IS NULL AND link_entity = 'leads' AND link_id IN (${leadRows.map(() => '?').join(',')}) ORDER BY id`, ...leadRows.map(l => l.id))) lastAct.set(Number(a.link_id), a)
  const leads = leadRows.map((l): OpenLead => {
    const a = lastAct.get(Number(l.id))
    const next = l.next_follow_up ? String(l.next_follow_up).slice(0, 10) : null
    return {
      id: Number(l.id), ref: String(l.permanent_ref || l.lead_no || ''), client: String(l.company || l.contact_name || 'Client'), status: String(l.status || 'New'), next, state: next && next < today ? 'late' : 'ok',
      last: a ? [a.type, a.outcome, a.notes].filter(Boolean).join(': ').slice(0, 240) : '', lastAt: a?.created_at ?? null, days: a ? Math.floor(hoursSince(a.created_at) / 24) : null, canOpen: leadVisible(viewer, l),
    }
  })

  const tasks = q
    .all<Row>(`SELECT id, title, due_date, created_by FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done' ORDER BY COALESCE(NULLIF(due_date,''),'9999') ASC, id DESC`, id)
    .map((t): OpenTask => ({ id: Number(t.id), title: String(t.title || 'Task'), due: t.due_date ? String(t.due_date).slice(0, 10) : null, state: t.due_date && String(t.due_date).slice(0, 10) < today ? 'late' : 'ok', from: Number(t.created_by) === id ? '' : (names.get(Number(t.created_by)) ?? '') }))

  return {
    cases: cases.slice(0, LIST), leads, tasks: tasks.slice(0, LIST), totals: { cases: cases.length, leads: leadCount, tasks: tasks.length },
    questions: id === Number(viewer.id) ? [] : questionsWhere(viewer, `user_id = ? AND (asked_by = ? OR ? = 1)`, id, viewer.id, owner(viewer) ? 1 : 0), canAsk: id !== Number(viewer.id),
  }
}

// ------------------------------------------------------------------ questions that wait for an answer
const link = (id: number) => `/my-team?question=${id}`

function dto(r: Row, messages: Row[], viewer: SessionUser): StaffQuestion {
  const mine = Number(r.user_id) === Number(viewer.id)
  return {
    id: Number(r.id), userId: Number(r.user_id), userName: String(r.user_name), askedById: Number(r.asked_by), askedBy: String(r.asked_by_name), about: r.about as AskAbout, subject: String(r.subject || ''), due: String(r.due_date), status: r.status,
    late: r.status === 'Waiting' && String(r.due_date) < todayStr(),
    messages: messages.map(m => ({ id: Number(m.id), authorId: Number(m.author_id), author: String(m.author_name), body: String(m.body), at: String(m.created_at) })),
    canAnswer: r.status !== 'Closed' && (mine || Number(r.asked_by) === Number(viewer.id)), canClose: r.status !== 'Closed' && !mine,
  }
}

function questionsWhere(viewer: SessionUser, where: string, ...args: unknown[]): StaffQuestion[] {
  const rows = q.all<Row>(`SELECT * FROM staff_questions WHERE ${where} ORDER BY CASE status WHEN 'Waiting' THEN 0 WHEN 'Answered' THEN 1 ELSE 2 END, id DESC LIMIT 100`, ...args)
  const messages = new Map<number, Row[]>()
  if (rows.length) for (const m of q.all<Row>(`SELECT * FROM staff_question_messages WHERE question_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`, ...rows.map(r => r.id))) messages.set(Number(m.question_id), [...(messages.get(Number(m.question_id)) ?? []), m])
  return rows.map(r => dto(r, messages.get(Number(r.id)) ?? [], viewer))
}

/** Asked of me, and asked by me. The Owners also see what HR and the managers asked. */
export const questionLists = (viewer: SessionUser) => ({
  toMe: questionsWhere(viewer, `user_id = ? AND status <> 'Closed'`, viewer.id),
  byMe: questionsWhere(viewer, owner(viewer) ? `user_id <> ?` : `asked_by = ?`, viewer.id),
})

/** Only the two people in it, and the Owners. */
function load(viewer: SessionUser, id: number): Row {
  const r = q.get<Row>(`SELECT * FROM staff_questions WHERE id = ?`, id)
  if (!r || (Number(r.user_id) !== Number(viewer.id) && Number(r.asked_by) !== Number(viewer.id) && !owner(viewer))) throw notFound('Question not found')
  return r
}
export const oneQuestion = (viewer: SessionUser, id: number): StaffQuestion => {
  load(viewer, id)
  return questionsWhere(viewer, `id = ?`, id)[0]!
}

const say = (id: number, by: SessionUser, body: string, at: string) => q.insert(`INSERT INTO staff_question_messages(question_id, author_id, author_name, body, created_at) VALUES (?,?,?,?,?)`, id, by.id, by.name, body, at)

export function askStaff(viewer: SessionUser, person: StaffLite, input: { about: AskAbout; subject: string; question: string; due: string }): StaffQuestion {
  if (Number(person.id) === Number(viewer.id)) throw bad('You cannot ask yourself')
  if (input.due < todayStr()) throw bad('Choose today or a later day for the answer')
  const now = nowIso()
  const id = Number(
    q.insert(
      `INSERT INTO staff_questions(user_id, user_name, asked_by, asked_by_name, about, subject, due_date, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,'Waiting',?,?)`,
      person.id, person.name, viewer.id, viewer.name, input.about, input.subject, input.due, now, now,
    ),
  )
  say(id, viewer, input.question, now)
  notify(Number(person.id), `${viewer.name} asks for an update${input.subject ? `: ${input.subject}` : ''}`, input.question.slice(0, 240), link(id), owner(viewer) ? 'owner' : 'question', `question:${id}`)
  pingEntityChange('staff_questions', 'create')
  return oneQuestion(viewer, id)
}

export function writeOnQuestion(viewer: SessionUser, id: number, body: string): StaffQuestion {
  const r = load(viewer, id)
  if (r.status === 'Closed') throw bad('This question is closed')
  const mine = Number(r.user_id) === Number(viewer.id)
  if (!mine && Number(r.asked_by) !== Number(viewer.id)) throw forbidden('Only the two people in it write here')
  const now = nowIso()
  say(id, viewer, body, now)
  q.run(`UPDATE staff_questions SET status = ?, reminded_on = '', due_date = CASE WHEN due_date < ? THEN ? ELSE due_date END, updated_at = ? WHERE id = ?`, mine ? 'Answered' : 'Waiting', todayStr(), todayStr(), now, id)
  if (mine) notify(Number(r.asked_by), `${viewer.name} answered${r.subject ? `: ${r.subject}` : ''}`, body.slice(0, 240), link(id), 'answer')
  else notify(Number(r.user_id), `${viewer.name} asks again${r.subject ? `: ${r.subject}` : ''}`, body.slice(0, 240), link(id), 'question')
  pingEntityChange('staff_questions', 'update')
  return oneQuestion(viewer, id)
}

export function closeQuestion(viewer: SessionUser, id: number): StaffQuestion {
  const r = load(viewer, id)
  if (Number(r.user_id) === Number(viewer.id)) throw forbidden('The person who asked closes it')
  if (r.status !== 'Closed') {
    q.run(`UPDATE staff_questions SET status = 'Closed', updated_at = ? WHERE id = ?`, nowIso(), id)
    pingEntityChange('staff_questions', 'update')
  }
  return oneQuestion(viewer, id)
}

/** From 09:00 on a working day after the answer was due: the person is reminded, and the one who asked is told once. */
export function remindStaffQuestions(now = new Date()): number {
  const { dateStr: today, minutesOfDay } = getDubaiTimeParts(now)
  if (minutesOfDay < 9 * 60 || minutesOfDay > 18 * 60) return 0
  const rows = q.all<Row>(`SELECT * FROM staff_questions WHERE status = 'Waiting' AND due_date < ? AND reminded_on <> ? LIMIT 200`, today, today)
  if (!rows.length || !getDutyScheduleForDate(now, loadSettings()).isWorkingDay || attendancePolicy().holidays.includes(today)) return 0
  let sent = 0
  for (const r of rows) {
    // Only one server sends the reminder of the day.
    if (!q.run(`UPDATE staff_questions SET reminded_on = ? WHERE id = ? AND reminded_on = ? AND status = 'Waiting'`, today, r.id, r.reminded_on).changes) continue
    notify(Number(r.user_id), `${r.asked_by_name} still waits for your answer`, String(r.subject || r.about), link(r.id), 'question_late', `question-late:${r.id}:${today}`)
    if (!r.reminded_on) notify(Number(r.asked_by), `No answer yet from ${r.user_name}`, String(r.subject || r.about), link(r.id), 'question_late', `question-late-asker:${r.id}:${r.due_date}`)
    sent++
  }
  return sent
}
