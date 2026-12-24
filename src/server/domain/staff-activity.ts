// Everything one member of staff did over a period, in one list: sign-ins, attendance, calls, follow-ups, enquiries,
// cases, tasks, visits, daily work, plans and changes to records. Who may open it is decided by the caller
// (routes/staff-day.ts `targetUser`): the person themselves, their leaders, and managers by role.
import { q } from '../db'
import type { SessionUser } from '../auth'
import { ENTITIES } from '../../shared/entities'
import { addDays, fromCents, safeJson, todayStr } from '../util'
import { DAY_CODES, type MonthDay } from '../../shared/attendance-month'
import { attendanceFor, countByKind, dubaiDayRange, dubaiInstant, listDailyWork, listPlan, nextWorkDate, workingDay, workTotal } from '../routes/staff-day'
import { attendanceMonth } from './attendance-month'
import { callScope } from './call-scope'
import { dubaiDateString } from '../lib/website-security'
import { OUTCOME_LABEL } from '../../shared/calling-lists'

type Row = Record<string, any>

export type ActivityType =
  | 'sign_in' | 'attendance' | 'call' | 'follow_up' | 'enquiry' | 'case' | 'task' | 'visit' | 'work' | 'plan' | 'leave' | 'expense' | 'reply' | 'record'

export interface ActivityEvent {
  at: string
  date: string
  type: ActivityType
  title: string
  detail: string
  /** Something a manager may want to look at: a failed sign-in, a late arrival, a planned item not done. */
  attention?: boolean
}

export const MAX_ACTIVITY_DAYS = 31
const PER_SOURCE = 600

export const WORK_KIND_LABEL: Record<string, string> = { CALL: 'calls', VISIT: 'visits', MEETING: 'meetings', BANK: 'bank work', DOCS: 'documents', LOGIN: 'bank submissions', FOLLOW_UP: 'follow-ups', ENQUIRY: 'enquiries', B2B: 'partner work', OTHER: 'other work' }

const CLOSED_LEADS = `('Converted','Lost','Cancelled','Unqualified')`

function device(ua: unknown): string {
  const s = String(ua ?? '')
  if (!s) return 'Unknown device'
  if (/betterway/i.test(s) || /okhttp|expo/i.test(s)) return 'Phone app'
  const os = /iphone|ipad/i.test(s) ? 'iPhone' : /android/i.test(s) ? 'Android phone' : /windows/i.test(s) ? 'Windows computer' : /mac os/i.test(s) ? 'Mac' : /linux/i.test(s) ? 'Linux computer' : 'Browser'
  const br = /edg\//i.test(s) ? 'Edge' : /chrome\//i.test(s) ? 'Chrome' : /firefox\//i.test(s) ? 'Firefox' : /safari\//i.test(s) ? 'Safari' : ''
  return br ? `${os}, ${br}` : os
}

/** Records with a line of their own above; their change history would say the same thing twice. */
const OWN_LINES = new Set(['activities', 'attendance', 'attendance_events', 'leads', 'field_sessions', 'leave_requests', 'expenses', 'users', 'daily_work_entries'])
const ACTION_WORDS: Record<string, string> = { create: 'Added', update: 'Changed', patch: 'Changed', delete: 'Deleted', restore: 'Restored', export: 'Exported', print: 'Printed', upload: 'Uploaded', download: 'Downloaded', reveal: 'Opened hidden details of', approve: 'Approved', reject: 'Rejected' }

function recordLine(r: Row): string {
  const label = (ENTITIES as Row)[r.entity]?.label ?? String(r.entity).replace(/_/g, ' ')
  const word = ACTION_WORDS[String(r.action)] ?? String(r.action).replace(/[_-]/g, ' ').replace(/^./, c => c.toUpperCase())
  return `${word} ${String(label).toLowerCase()}`
}

export function activityOf(userId: number, from: string, to: string, opts: { showNetwork: boolean; viewer: SessionUser }) {
  const today = todayStr()
  const [start] = dubaiDayRange(from)
  const [, end] = dubaiDayRange(to)
  const events: ActivityEvent[] = []
  const calls = callScope(opts.viewer)
  const self = Number(opts.viewer.id) === Number(userId)
  const add = (at: unknown, type: ActivityType, title: string, detail: unknown = '', attention = false) => {
    const iso = String(at ?? '')
    const t = Date.parse(iso)
    if (!Number.isFinite(t)) return
    events.push({ at: new Date(t).toISOString(), date: dubaiDateString(new Date(t)), type, title, detail: String(detail ?? '').replace(/\s+/g, ' ').trim().slice(0, 400), ...(attention ? { attention } : {}) })
  }
  const between = (table: string, col: string, who: string, extra = '') =>
    q.all<Row>(`SELECT * FROM ${table} WHERE ${who} = ? AND ${col} >= ? AND ${col} <= ? ${extra} ORDER BY id DESC LIMIT ${PER_SOURCE}`, userId, start, end)
  const empId = Number(q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT 1`, userId) ?? 0)

  // Sign-ins
  const logins = between('login_events', 'at', 'user_id')
  for (const l of logins) {
    const where = opts.showNetwork && l.ip ? ` · network address ${l.ip}` : ''
    add(l.at, 'sign_in', Number(l.success) ? 'Signed in' : 'Sign-in failed', `${device(l.user_agent)}${where}${!Number(l.success) && l.reason ? ` · ${l.reason}` : ''}`, !Number(l.success))
  }

  // Calls: reports on calling numbers, and calls through the office line
  const reports = q.all<Row>(
    `SELECT r.*, c.full_name, c.phone, c.list_name, c.assigned_to, c.owner_id, c.created_by, c.list_id AS call_list_id FROM cold_call_reports r LEFT JOIN cold_calls c ON c.id = r.cold_call_id
     WHERE r.user_id = ? AND r.created_at >= ? AND r.created_at <= ? ORDER BY r.id DESC LIMIT ${PER_SOURCE}`,
    userId, start, end,
  )
  for (const r of reports) {
    const outcome = (OUTCOME_LABEL as Record<string, string>)[r.outcome] ?? r.outcome
    // That a call was made counts for the person; whom they called is shown only to those who may see the number.
    if (!self && !calls.sees({ ...r, list_id: r.call_list_id })) {
      add(r.created_at, 'call', `Called a number: ${outcome}`)
      continue
    }
    add(r.created_at, 'call', `Called ${r.full_name || 'a prospect'}: ${outcome}`, [r.phone, r.remarks, r.callback_at ? `Call back ${String(r.callback_at).replace('T', ' ').slice(0, 16)}` : '', r.list_name].filter(Boolean).join(' · '))
  }
  const lineCalls = between('pbx_calls', 'started_at', 'user_id')
  const hiddenPhones = new Set<string>()
  if (!self && !calls.all && lineCalls.length) {
    const phones = [...new Set(lineCalls.map(c => String(c.direction === 'out' ? c.destination : c.caller_id)).filter(Boolean))]
    if (phones.length)
      for (const c of q.all<Row>(`SELECT phone, assigned_to, owner_id, created_by, list_id FROM cold_calls WHERE phone IN (${phones.map(() => '?').join(',')})`, ...phones)) if (!calls.sees(c)) hiddenPhones.add(String(c.phone))
  }
  for (const c of lineCalls) {
    const sec = Number(c.duration_sec || 0)
    if (hiddenPhones.has(String(c.direction === 'out' ? c.destination : c.caller_id))) {
      add(c.started_at, 'call', `Office line: ${c.direction === 'out' ? 'called' : 'call from'} a number of a calling list`, c.answered_at ? `${Math.floor(sec / 60)} min ${sec % 60} sec` : 'Not answered')
      continue
    }
    const who = c.contact_name || (Number(c.is_vault_masked) ? c.vault_ref || 'Client (number hidden)' : c.direction === 'out' ? c.destination : c.caller_id) || 'Unknown number'
    add(c.started_at, 'call', `${c.direction === 'out' ? 'Office line: called' : 'Office line: call from'} ${who}`, `${c.answered_at ? `${Math.floor(sec / 60)} min ${sec % 60} sec` : 'Not answered'}${c.notes ? ` · ${c.notes}` : ''}`)
  }

  // Follow-ups and meetings
  const acts = between('activities', 'created_at', 'owner_id', 'AND deleted_at IS NULL')
  for (const a of acts) {
    add(a.created_at, 'follow_up', `${a.type || 'Follow-up'} with ${a.contact_name || a.subject || 'a client'}${a.outcome ? `: ${a.outcome}` : ''}`, [a.notes, a.followup_date ? `Next follow-up ${a.followup_date}` : ''].filter(Boolean).join(' · '))
  }

  // Enquiries, cases, tasks
  const leads = between('leads', 'created_at', 'created_by', 'AND deleted_at IS NULL')
  for (const l of leads) add(l.created_at, 'enquiry', `New lead added: ${l.company || l.contact_name || 'Client'}`, [l.permanent_ref || l.lead_no, l.source, l.status].filter(Boolean).join(' · '))
  const cases = between('case_logins', 'created_at', 'created_by_user_id', 'AND deleted_at IS NULL')
  for (const c of cases) add(c.created_at, 'case', `Opened mortgage case ${c.permanent_ref || c.ref_id}`, safeJson<Row>(c.main_applicant_json, {}).fullName)
  const tasksDone = q.all<Row>(
    `SELECT id, title, updated_at FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status = 'Done' AND updated_at >= ? AND updated_at <= ? ORDER BY id DESC LIMIT ${PER_SOURCE}`,
    userId, start, end,
  )
  for (const t of tasksDone) add(t.updated_at, 'task', `Finished task: ${t.title || 'Task'}`)

  // Answers to website, partner and client enquiries
  const replies = q.all<Row>(
    `SELECT m.*, t.contact_name FROM enquiry_messages m JOIN enquiry_threads t ON t.id = m.thread_id
     WHERE m.author_id = ? AND m.direction = 'out' AND m.source <> 'follow-up' AND m.created_at >= ? AND m.created_at <= ? ORDER BY m.id DESC LIMIT ${PER_SOURCE}`,
    userId, start, end,
  )
  for (const r of replies) add(r.created_at, 'reply', `Answered ${r.contact_name || 'an enquiry'}`, r.body)

  // Visits, leave, expenses
  const visits = between('field_sessions', 'created_at', 'user_id', 'AND deleted_at IS NULL')
  for (const v of visits) add(v.started_at || v.created_at, 'visit', `Visit: ${v.assigned_location || 'bank or client'}`, [v.status, v.ended_at ? 'Finished' : ''].filter(Boolean).join(' · '))
  if (empId) {
    for (const l of q.all<Row>(`SELECT * FROM leave_requests WHERE employee_id = ? AND deleted_at IS NULL AND created_at >= ? AND created_at <= ? ORDER BY id DESC LIMIT 60`, empId, start, end)) {
      add(l.created_at, 'leave', `Asked for ${String(l.type || '').toLowerCase()} leave`, `${l.from_date} to ${l.to_date} · ${l.status}${l.reason ? ` · ${l.reason}` : ''}`)
    }
  }
  for (const x of between('expenses', 'created_at', 'created_by', 'AND deleted_at IS NULL')) {
    add(x.created_at, 'expense', `Expense: AED ${fromCents(x.amount).toLocaleString('en-US')} for ${x.category}`, [x.description, x.status].filter(Boolean).join(' · '))
  }

  // Everything else changed in the system
  const changes = q.all<Row>(
    `SELECT id, at, entity, record_label, action FROM audit_log WHERE user_id = ? AND at >= ? AND at <= ? ORDER BY id DESC LIMIT ${PER_SOURCE}`,
    userId, start, end,
  )
  for (const c of changes) if (!OWN_LINES.has(c.entity) && !/^(login|logout|view|read|open)/i.test(String(c.action))) add(c.at, 'record', recordLine(c), c.entity === 'cold_calls' && !self && !calls.all ? '' : c.record_label)

  // Day by day: attendance, work and the plan it is checked against
  const days = []
  const byDate = (type: ActivityType, date: string) => events.filter(e => e.type === type && e.date === date).length
  for (let date = to; date >= from; date = addDays(date, -1)) {
    const attendance = attendanceFor(userId, date)
    const work = listDailyWork(userId, date)
    const plan = listPlan(userId, date, today)
    const working = workingDay(date)
    if (attendance.checkIn) add(dubaiInstant(date, attendance.checkIn), 'attendance', `Checked in at ${attendance.checkIn}`, attendance.lateMinutes ? `${attendance.lateMinutes} minutes late` : attendance.status, attendance.lateMinutes > 0)
    if (attendance.checkOut) add(dubaiInstant(date, attendance.checkOut), 'attendance', `Checked out at ${attendance.checkOut}`, attendance.dailyClose ? 'Daily report sent' : '')
    for (const w of work) {
      // A follow-up is already listed with its outcome.
      if (w.source === 'follow-up') continue
      add(w.createdAt, 'work', w.source === 'count' ? `Counted: ${w.qty} × ${WORK_KIND_LABEL[w.kind] ?? w.kind}` : w.title, [[w.contactName, w.company, w.caseRef].filter(v => v && v !== w.title).join(' · '), w.contactPhone, w.outcome, w.notes].filter(Boolean).join(' · '))
    }
    for (const p of plan) {
      if (p.state === 'missed') add(dubaiInstant(date, '23:59'), 'plan', `Planned, not done: ${p.title}`, p.missReason ? `Reason: ${p.missReason}` : 'No reason given', true)
    }
    // Counted or typed by the person; those reported on a lead are in the list already.
    const typed = countByKind(work.filter(w => w.source !== 'follow-up'))
    days.push({
      date, working, attendance, missed: working && date < today && !attendance.checkIn,
      signIns: byDate('sign_in', date), calls: byDate('call', date) + (typed.CALL ?? 0), followUps: byDate('follow_up', date) + (typed.FOLLOW_UP ?? 0), enquiries: byDate('enquiry', date), cases: byDate('case', date), tasksDone: byDate('task', date),
      work: workTotal(work), workByKind: countByKind(work), planTotal: plan.length, planDone: plan.filter(p => p.state === 'done').length, planItems: plan,
    })
  }

  // What is planned next
  const next = nextWorkDate(today)
  const nextPlan = { date: next, items: listPlan(userId, next, today) }
  const count = (sql: string, ...args: unknown[]) => Number(q.val<number>(sql, ...args) ?? 0)
  const open = {
    followUpsOverdue: count(`SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND owner_id = ? AND COALESCE(status,'New') NOT IN ${CLOSED_LEADS} AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ?`, userId, today),
    leadsOpen: count(`SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND owner_id = ? AND COALESCE(status,'New') NOT IN ${CLOSED_LEADS}`, userId),
    numbersToCall: self || calls.seesPerson(userId) ? count(`SELECT COUNT(*) FROM cold_calls WHERE deleted_at IS NULL AND assigned_to = ? AND status = 'new'`, userId) : null,
    tasksOpen: count(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done'`, userId),
    tasksOverdue: count(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done' AND due_date IS NOT NULL AND due_date <> '' AND due_date < ?`, userId, today),
  }

  const connected = reports.filter(r => !['no_answer', 'new'].includes(String(r.outcome))).length + lineCalls.filter(c => c.answered_at).length
  const past = days.filter(d => d.date < today)
  // Missed and late days are the ones of the attendance sheet: not before the person joined, not on a public holiday or leave.
  const sheet = new Map<string, MonthDay>()
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7))
    for (const d of attendanceMonth(m, { today, userIds: new Set([userId]) })[0]?.days ?? []) if (d.date >= from && d.date <= to) sheet.set(d.date, d)
  const late = [...sheet.values()].filter(d => d.code === 'L')
  if (sheet.size)
    for (const d of days) {
      const code = sheet.get(d.date)?.code ?? ''
      d.missed = code === 'A'
      if (d.date < today && d.working && !d.attendance.checkIn && !d.missed) d.attendance.status = code ? DAY_CODES[code].label : 'Not kept on this day'
    }
  const totals = {
    workingDays: days.filter(d => (sheet.size && d.date < today ? !['', 'O', 'PH', 'V', 'U'].includes(sheet.get(d.date)?.code ?? '') : d.working)).length,
    daysIn: days.filter(d => d.attendance.checkIn).length,
    daysLate: late.length,
    lateMinutes: late.reduce((n, d) => n + d.lateMinutes, 0),
    signIns: logins.filter(l => Number(l.success)).length,
    signInsFailed: logins.filter(l => !Number(l.success)).length,
    calls: days.reduce((n, d) => n + d.calls, 0),
    callsConnected: connected,
    followUps: days.reduce((n, d) => n + d.followUps, 0),
    enquiries: leads.length,
    cases: cases.length,
    tasksDone: tasksDone.length,
    replies: replies.length,
    visits: visits.length,
    workLogged: days.reduce((n, d) => n + d.work, 0),
    planned: days.reduce((n, d) => n + d.planTotal, 0),
    planDone: days.reduce((n, d) => n + d.planDone, 0),
    planMissed: past.reduce((n, d) => n + d.planTotal - d.planDone, 0),
    recordChanges: events.filter(e => e.type === 'record').length,
  }

  // Plain facts worth a look; what they mean is for the manager to judge.
  const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const quiet = past.filter(d => d.working && d.attendance.checkIn && !d.work && !d.calls && !d.followUps && !d.enquiries && !d.cases && !d.tasksDone)
  const away = [...sheet.values()].filter(d => d.code === 'A')
  const noReason = past.flatMap(d => d.planItems).filter(p => p.state === 'missed' && !p.missReason).length
  const points: string[] = []
  if (away.length) points.push(`No check-in on ${s(away.length, 'working day')}`)
  if (totals.daysLate) points.push(`Late on ${s(totals.daysLate, 'day')} (${totals.lateMinutes} minutes in total)`)
  if (quiet.length) points.push(`Checked in but recorded no work on ${s(quiet.length, 'day')}`)
  if (totals.planMissed) points.push(`${s(totals.planMissed, 'planned item')} not done${noReason ? `, ${noReason} without a reason` : ''}`)
  if (open.followUpsOverdue) points.push(`${s(open.followUpsOverdue, 'follow-up')} past the date`)
  if (open.tasksOverdue) points.push(`${s(open.tasksOverdue, 'task')} past the date`)
  if (totals.signInsFailed >= 3) points.push(`${s(totals.signInsFailed, 'failed sign-in')}`)
  if (to >= today && !nextPlan.items.length) points.push('No plan written yet for the next working day')

  events.sort((a, b) => b.at.localeCompare(a.at))
  return { from, to, today, totals, open, points, days, nextPlan, events: events.slice(0, 1500), eventsCut: events.length > 1500 }
}
