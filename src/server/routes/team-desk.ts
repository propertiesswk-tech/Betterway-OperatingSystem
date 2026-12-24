// My Team: one person's full activity record, reports to the Owners about it, teams made in one go, and the leads and
// numbers given to a manager's own people.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { SessionUser } from '../auth'
import { q } from '../db'
import { createRecord, getDef, maskRecs } from '../engine'
import { notify, notifyOwners, ownerUserIds } from '../notify'
import { addDays, bad, forbidden, fromCents, notFound, nowIso, safeJson, toCsv, todayStr } from '../util'
import { pingEntityChange } from '../lib/live-data'
import { callScope } from '../domain/call-scope'
import { activityOf, MAX_ACTIVITY_DAYS } from '../domain/staff-activity'
import { alertTaskAssigned } from '../domain/task-alerts'
import { staffReport } from '../domain/staff-report'
import { changeTeam, endTeam, roleMayEditTeams, saveTeam, teamPeople } from '../domain/team-builder'
import { allTeams, positionLineManagerUserIds } from '../domain/teams'
import { CLOSED_LEAD_STATUSES, canSeeTeamDay, cleanDate, roleOf, staffOnly, targetUser, visibleStaff } from './staff-day'
import { idOf, logAudit, reqCtx } from './helpers'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { WARNING_LEVELS } from '../../shared/entities/people'
import { REPORT_CONCERNS, REPORT_DECISIONS, type ReportDecision, type ReportStatus } from '../../shared/staff-reports'
import { OUTCOME_LABEL } from '../../shared/calling-lists'

type Row = Record<string, any>
const isOwner = (u: SessionUser) => u.isOwner || isOwnerBwUser(u)
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const WARNING_CATEGORY: Record<string, string> = {
  'Attendance and lateness': 'Attendance & punctuality',
  Conduct: 'Conduct & behaviour',
  'Client complaint': 'Client complaint',
}

function range(qs: Record<string, unknown>) {
  const today = todayStr()
  const to = cleanDate(qs.to, today)
  let from = cleanDate(qs.from, to)
  if (from > to) from = to
  if (from < addDays(to, 1 - MAX_ACTIVITY_DAYS)) from = addDays(to, 1 - MAX_ACTIVITY_DAYS)
  return { from, to: to > today ? today : to, today }
}

function reportDto(r: Row, notes: Row[], viewer: SessionUser) {
  return {
    id: Number(r.id), userId: Number(r.user_id), name: String(r.user_name), from: String(r.from_date), to: String(r.to_date),
    concern: String(r.concern), details: String(r.details), snapshot: safeJson<Row>(r.snapshot_json, {}), status: r.status as ReportStatus,
    reportedBy: String(r.reported_by_name), reportedById: Number(r.reported_by), at: String(r.created_at),
    decision: String(r.decision || ''), decisionNote: String(r.decision_note || ''), decidedBy: String(r.decided_by_name || ''), decidedAt: r.decided_at ?? null, warningId: r.warning_id ? Number(r.warning_id) : null,
    notes: notes.map(n => ({ id: Number(n.id), author: String(n.author_name), body: String(n.body), at: String(n.created_at) })),
    canDecide: isOwner(viewer) && (r.status === 'Sent to Owners' || r.status === 'More information asked'),
    canReply: Number(r.reported_by) === Number(viewer.id) && r.status !== 'Closed' && r.status !== 'Action taken',
  }
}

/** The Owners see every report; a manager sees the ones they sent. The person it is about is never shown it here. */
function loadReport(viewer: SessionUser, id: number): Row {
  const r = q.get<Row>(`SELECT * FROM staff_activity_reports WHERE id = ?`, id)
  if (!r || (!isOwner(viewer) && Number(r.reported_by) !== Number(viewer.id))) throw notFound('Report not found')
  return r
}
const reportNotes = (id: number) => q.all<Row>(`SELECT * FROM staff_activity_report_notes WHERE report_id = ? ORDER BY id`, id)
const reportLink = (id: number) => `/my-team?report=${id}`

export const teamDeskRoutes: FastifyPluginAsync = async app => {
  // ---------------------------------------------------------------- one person's activity
  app.get('/api/v1/team/person/:id', async req => {
    const viewer = staffOnly(req)
    const person = targetUser(viewer, (req.params as { id: string }).id)
    const { from, to } = range((req.query ?? {}) as Row)
    const role = roleOf(viewer)
    const showNetwork = role === 'OWNER' || role === 'OFFICE_ADMIN' || role === 'IT_MARKETING'
    const designation = person.designation || String(q.val<string>(`SELECT designation FROM users WHERE id = ?`, person.id) ?? '')
    const self = Number(person.id) === Number(viewer.id)
    if (!self) logAudit(reqCtx(req), 'users', Number(person.id), 'view-activity', { from, to }, person.name)
    return {
      ok: true,
      person: { id: Number(person.id), name: person.name, designation, role: person.role },
      self,
      canReport: !self,
      concerns: REPORT_CONCERNS,
      ...activityOf(Number(person.id), from, to, { showNetwork, viewer }),
    }
  })

  // ---------------------------------------------------------------- the staff report: one line per person
  app.get('/api/v1/staff-report', async (req, reply) => {
    const viewer = staffOnly(req)
    const qs = (req.query ?? {}) as Row
    const { from, to, today } = range({ from: qs.from, to: qs.to })
    const people = visibleStaff(viewer)
    const rows = staffReport(people, from, to, callScope(viewer))
    if (qs.format === 'csv') {
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="staff-report-${from}-to-${to}.csv"`)
      return toCsv(
        ['Name', 'Designation', 'Days in', 'Days late', 'Late minutes', 'Days not in', 'Calls', 'Follow-ups', 'New leads', 'New cases', 'Tasks finished', 'Work recorded', 'Planned', 'Plan done', 'Follow-ups past the date', 'Numbers still to call', 'Planned for the next working day'],
        rows.map(r => [r.name, r.designation, r.daysIn, r.daysLate, r.lateMinutes, r.daysMissing, r.calls, r.followUps, r.enquiries, r.cases, r.tasksDone, r.work, r.planned, r.planDone, r.followUpsOverdue, r.numbersToCall, r.nextPlan]),
      )
    }
    return { ok: true, from, to, today, team: canSeeTeamDay(viewer), rows }
  })

  // ---------------------------------------------------------------- reports to the Owners
  app.get('/api/v1/staff-reports', async req => {
    const user = staffOnly(req)
    const rows = isOwner(user)
      ? q.all<Row>(`SELECT * FROM staff_activity_reports ORDER BY id DESC LIMIT 200`)
      : q.all<Row>(`SELECT * FROM staff_activity_reports WHERE reported_by = ? ORDER BY id DESC LIMIT 200`, user.id)
    const notes = new Map<number, Row[]>()
    if (rows.length) {
      for (const n of q.all<Row>(`SELECT * FROM staff_activity_report_notes WHERE report_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`, ...rows.map(r => r.id))) {
        notes.set(Number(n.report_id), [...(notes.get(Number(n.report_id)) ?? []), n])
      }
    }
    return { ok: true, owner: isOwner(user), decisions: REPORT_DECISIONS, warningLevels: WARNING_LEVELS, reports: rows.map(r => reportDto(r, notes.get(Number(r.id)) ?? [], user)) }
  })

  app.post('/api/v1/staff-reports', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = staffOnly(req)
    const b = z
      .object({ userId: z.coerce.number().int().positive(), from: DATE, to: DATE, concern: z.enum(REPORT_CONCERNS), details: z.string().trim().min(5, 'Write what you want the Owners to know').max(4000) })
      .parse(req.body)
    if (b.userId === Number(user.id)) throw bad('You cannot report yourself')
    const person = targetUser(user, b.userId)
    const { from, to } = range({ from: b.from, to: b.to })
    const a = activityOf(b.userId, from, to, { showNetwork: false, viewer: user })
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO staff_activity_reports(user_id, user_name, reported_by, reported_by_name, from_date, to_date, concern, details, snapshot_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      b.userId, person.name, user.id, user.name, from, to, b.concern, b.details, JSON.stringify({ totals: a.totals, open: a.open, points: a.points }), now, now,
    )
    logAudit(reqCtx(req), 'users', b.userId, 'report-to-owners', { reportId: id, concern: b.concern, from, to }, person.name)
    if (!isOwner(user)) notifyOwners(`${user.name} reports on ${person.name}: ${b.concern}`, b.details.slice(0, 240), reportLink(id), 'approval', `staff-report:${id}`)
    pingEntityChange('staff_activity_reports', 'create')
    reply.code(201)
    return { ok: true, report: reportDto(loadReport(user, id), [], user) }
  })

  app.post('/api/v1/staff-reports/:id/notes', async req => {
    const user = staffOnly(req)
    const r = loadReport(user, idOf((req.params as { id: string }).id))
    const { body } = z.object({ body: z.string().trim().min(2).max(4000) }).parse(req.body)
    const mine = Number(r.reported_by) === Number(user.id)
    if (['Closed', 'Action taken'].includes(r.status)) throw bad('This report is already closed')
    const now = nowIso()
    q.insert(`INSERT INTO staff_activity_report_notes(report_id, author_id, author_name, body, created_at) VALUES (?,?,?,?,?)`, r.id, user.id, user.name, body, now)
    q.run(`UPDATE staff_activity_reports SET status = ?, updated_at = ? WHERE id = ?`, mine && !isOwner(user) ? 'Sent to Owners' : r.status, now, r.id)
    if (isOwner(user) && !mine) notify(Number(r.reported_by), `${user.name} wrote on your report about ${r.user_name}`, body.slice(0, 240), reportLink(r.id), 'owner')
    else notifyOwners(`${user.name} added to the report on ${r.user_name}`, body.slice(0, 240), reportLink(r.id), 'approval')
    pingEntityChange('staff_activity_reports', 'update')
    return { ok: true, report: reportDto(loadReport(user, r.id), reportNotes(r.id), user) }
  })

  app.post('/api/v1/staff-reports/:id/decide', async req => {
    const user = staffOnly(req)
    if (!isOwner(user)) throw forbidden('Only the Owners decide on a report')
    const r = loadReport(user, idOf((req.params as { id: string }).id))
    if (['Closed', 'Action taken'].includes(r.status)) throw bad(`This report was already decided by ${r.decided_by_name}`)
    const b = z
      .object({
        decision: z.enum(Object.keys(REPORT_DECISIONS) as [ReportDecision, ...ReportDecision[]]),
        note: z.string().trim().max(4000).default(''),
        level: z.enum(WARNING_LEVELS).default('First written warning'),
        improvement: z.string().trim().max(3000).default(''),
        reviewDate: DATE.nullish().or(z.literal('').transform(() => null)),
      })
      .parse(req.body)
    if (b.decision !== 'No action' && b.note.length < 3) throw bad(b.decision === 'Ask for more information' ? 'Write what you want to know' : 'Write a short note')
    const now = nowIso()
    // Two Owners deciding at the same moment: the first one counts.
    const status: ReportStatus = b.decision === 'Ask for more information' ? 'More information asked' : b.decision === 'No action' ? 'Closed' : 'Action taken'
    const claimed = q.run(
      `UPDATE staff_activity_reports SET status = ?, decision = ?, decision_note = ?, decided_by = ?, decided_by_name = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = ? AND updated_at = ?`,
      status, b.decision, b.note, user.id, user.name, now, now, r.id, r.status, r.updated_at,
    )
    if (!claimed.changes) throw bad('This report changed a moment ago. Open it again.')
    const ctx = { ...reqCtx(req), system: true }

    if (b.decision === 'Ask for more information') {
      q.insert(`INSERT INTO staff_activity_report_notes(report_id, author_id, author_name, body, created_at) VALUES (?,?,?,?,?)`, r.id, user.id, user.name, b.note, now)
    } else if (b.decision === 'Speak to the person') {
      // The manager who reported it speaks to them; when an Owner wrote the report, the person's own leader does.
      const leaders = [...positionLineManagerUserIds(Number(r.user_id))].filter(id => !ownerUserIds().includes(id))
      const assignee = ownerUserIds().includes(Number(r.reported_by)) ? (leaders[0] ?? Number(user.id)) : Number(r.reported_by)
      const task = createRecord(
        getDef('tasks'),
        { title: `Speak to ${r.user_name} about: ${r.concern}`, description: `${b.note}\n\nFrom the activity report for ${r.from_date} to ${r.to_date}.`, assignee_id: assignee, due_date: addDays(todayStr(), 1), priority: 'High', status: 'To do' },
        ctx,
      )
      alertTaskAssigned(q.get<Row>(`SELECT * FROM tasks WHERE id = ?`, task.id)!, user)
    } else if (b.decision === 'Written warning') {
      const emp = q.get<Row>(`SELECT id, designation FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, r.user_id)
      const w = createRecord(
        getDef('employee_warnings'),
        {
          ...(emp ? { employee_id: emp.id, designation: emp.designation || '' } : {}),
          employee_name: r.user_name, level: b.level, category: WARNING_CATEGORY[r.concern] ?? 'Performance & targets', incident_date: r.to_date, issue_date: todayStr(),
          subject: r.concern, description: b.note, expected_improvement: b.improvement, review_date: b.reviewDate || null, issued_by_name: user.name, status: 'Issued',
        },
        ctx,
      )
      q.run(`UPDATE staff_activity_reports SET warning_id = ? WHERE id = ?`, w.id, r.id)
      notify(Number(r.user_id), `${b.level} from ${user.name}`, `${r.concern}. Open it, read it and confirm you have read it.`, '/warnings', 'owner', `warning:${w.id}`)
    } else if (b.decision === 'Say well done') {
      notify(Number(r.user_id), `Well done, from ${user.name}`, b.note, '/my-team', 'owner')
    }
    if (Number(r.reported_by) !== Number(user.id)) {
      notify(Number(r.reported_by), `Your report on ${r.user_name}: ${b.decision}`, b.note.slice(0, 240) || `Decided by ${user.name}`, reportLink(r.id), 'owner')
    }
    logAudit(reqCtx(req), 'users', Number(r.user_id), 'report-decision', { reportId: r.id, decision: b.decision }, r.user_name)
    pingEntityChange('staff_activity_reports', 'update')
    return { ok: true, report: reportDto(loadReport(user, r.id), reportNotes(r.id), user) }
  })

  // ---------------------------------------------------------------- teams in one go
  const teamEditor = (req: FastifyRequest) => {
    const user = staffOnly(req)
    if (!roleMayEditTeams(user)) throw forbidden('Only the Owners, HR and the office admin make and change teams')
    return user
  }
  const teamRow = (t: ReturnType<typeof allTeams>[number]) => ({
    id: t.id, name: t.name, leaderId: t.leader.userId ? Number(t.leader.userId) : null, leaderName: t.leader.name, leaderTitle: t.leader.designation || t.leader.positionTitle,
    memberIds: t.members.filter(m => m.depth === 1 && m.userId).map(m => Number(m.userId)),
    members: t.members.filter(m => m.userId).map(m => ({ id: Number(m.userId), name: m.name, title: m.designation || m.positionTitle, depth: m.depth })),
    vacant: t.members.filter(m => !m.userId).map(m => m.positionTitle),
  })
  app.get('/api/v1/teams', async req => {
    teamEditor(req)
    const teams = allTeams()
    return { ok: true, people: teamPeople(teams), teams: teams.map(teamRow) }
  })
  app.post('/api/v1/teams', async req => {
    teamEditor(req)
    const b = z
      .object({ id: z.coerce.number().int().positive().nullish(), name: z.string().trim().min(2, 'Give the team a name').max(80), leaderId: z.coerce.number().int().positive(), memberIds: z.array(z.coerce.number().int().positive()).max(200) })
      .parse(req.body)
    const team = saveTeam(b, reqCtx(req))
    return { ok: true, team: teamRow(team) }
  })
  // One tap on the team: add or take out people, change the leader or the name. Only what is sent changes. With `from`,
  // the people added leave that team; without it they are in both.
  app.patch('/api/v1/teams/:id', async req => {
    teamEditor(req)
    const ids = z.array(z.coerce.number().int().positive()).max(200).optional()
    const b = z
      .object({ add: ids, remove: ids, from: z.coerce.number().int().positive().optional(), leaderId: z.coerce.number().int().positive().optional(), name: z.string().trim().min(2, 'Give the team a name').max(80).optional() })
      .parse(req.body)
    return { ok: true, team: teamRow(changeTeam(idOf((req.params as { id: string }).id), b, reqCtx(req))) }
  })
  app.delete('/api/v1/teams/:id', async req => {
    teamEditor(req)
    endTeam(idOf((req.params as { id: string }).id), reqCtx(req))
    return { ok: true }
  })

  // ---------------------------------------------------------------- leads and numbers given to the manager's people
  app.get('/api/v1/team-leads', async req => {
    const viewer = staffOnly(req)
    if (!canSeeTeamDay(viewer)) throw forbidden('Team leads are for people who lead a team')
    const qs = (req.query ?? {}) as Row
    const people = visibleStaff(viewer)
    const chosen = Number(qs.person) || 0
    if (chosen && !people.some(p => Number(p.id) === chosen)) throw forbidden('This person is not in your team')
    // `others`: their people without the manager's own leads and numbers.
    const ids = chosen ? [chosen] : people.map(p => Number(p.id)).filter(id => qs.person !== 'others' || id !== Number(viewer.id))
    const marks = ids.map(() => '?').join(',') || 'NULL'
    const names = new Map(people.map(p => [Number(p.id), p.name]))
    const kind = qs.kind === 'numbers' ? 'numbers' : 'leads'
    const state = ['new', 'contacted', 'overdue'].includes(String(qs.state)) ? String(qs.state) : 'all'
    const text = String(qs.q ?? '').trim().toLowerCase().slice(0, 80)
    const like = `%${text.replace(/[%_]/g, '')}%`
    const digits = text.replace(/\D/g, '')
    const page = Math.max(1, Math.trunc(Number(qs.page)) || 1)
    const size = 50
    const today = todayStr()
    const closed = CLOSED_LEAD_STATUSES.map(s => `'${s}'`).join(',')

    // Numbers to call only of the viewer and the teams they lead; a manager without a team in the chart has none here.
    const calls = callScope(viewer)
    const callIds = ids.filter(id => calls.seesPerson(id))
    const callMarks = callIds.map(() => '?').join(',') || 'NULL'

    const byPerson = new Map(ids.map(id => [id, { id, name: names.get(id) ?? '', leads: 0, leadsNew: 0, overdue: 0, numbers: 0, numbersNew: 0, callsShown: calls.seesPerson(id) }]))
    for (const r of q.all<Row>(
      `SELECT owner_id, COUNT(*) AS n, SUM(CASE WHEN COALESCE(status,'New') = 'New' THEN 1 ELSE 0 END) AS fresh,
              SUM(CASE WHEN COALESCE(status,'New') NOT IN (${closed}) AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ? THEN 1 ELSE 0 END) AS late
       FROM leads WHERE deleted_at IS NULL AND owner_id IN (${marks}) GROUP BY owner_id`, today, ...ids)) {
      Object.assign(byPerson.get(Number(r.owner_id))!, { leads: Number(r.n), leadsNew: Number(r.fresh), overdue: Number(r.late) })
    }
    for (const r of q.all<Row>(`SELECT assigned_to, COUNT(*) AS n, SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS fresh FROM cold_calls WHERE deleted_at IS NULL AND assigned_to IN (${callMarks}) GROUP BY assigned_to`, ...callIds)) {
      Object.assign(byPerson.get(Number(r.assigned_to))!, { numbers: Number(r.n), numbersNew: Number(r.fresh) })
    }

    let total = 0
    let rows: Row[]
    if (kind === 'leads') {
      const where = [`deleted_at IS NULL`, `owner_id IN (${marks})`]
      const args: unknown[] = [...ids]
      if (state === 'new') where.push(`COALESCE(status,'New') = 'New'`)
      if (state === 'contacted') where.push(`COALESCE(status,'New') <> 'New'`)
      if (state === 'overdue') { where.push(`COALESCE(status,'New') NOT IN (${closed}) AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up < ?`); args.push(today) }
      if (text) { where.push(`(lower(COALESCE(company,'')) LIKE ? OR lower(COALESCE(lead_no,'')) LIKE ? OR COALESCE(phone,'') LIKE ?)`); args.push(like, like, digits.length >= 4 ? `%${digits.slice(-9)}%` : like) }
      total = Number(q.val<number>(`SELECT COUNT(*) FROM leads WHERE ${where.join(' AND ')}`, ...args) ?? 0)
      rows = q.all<Row>(`SELECT * FROM leads WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, ...args)
      maskRecs(getDef('leads'), rows, reqCtx(req))
      rows = rows.map(l => {
        const last = q.get<Row>(`SELECT type, outcome, notes, created_at FROM activities WHERE deleted_at IS NULL AND link_entity = 'leads' AND link_id = ? ORDER BY id DESC LIMIT 1`, l.id)
        return {
          id: Number(l.id), ref: String(l.permanent_ref || l.lead_no || ''), name: String(l.company || l.contact_name || 'Client'), phone: String(l.phone || ''), person: names.get(Number(l.owner_id)) ?? '', personId: Number(l.owner_id),
          status: String(l.status || 'New'), source: String(l.source || ''), detail: [l.interest, l.est_value ? `Loan AED ${fromCents(l.est_value).toLocaleString('en-US')}` : ''].filter(Boolean).join(' · '),
          last: last ? `${last.type}: ${last.outcome || ''}${last.notes ? ` · ${last.notes}` : ''}` : '', lastAt: last?.created_at ?? null, next: l.next_follow_up ? String(l.next_follow_up).slice(0, 10) : null, late: !!l.next_follow_up && String(l.next_follow_up).slice(0, 10) < today && !CLOSED_LEAD_STATUSES.includes(String(l.status)), givenAt: String(l.created_at),
        }
      })
    } else {
      const where = [`deleted_at IS NULL`, `assigned_to IN (${callMarks})`]
      const args: unknown[] = [...callIds]
      if (state === 'new') where.push(`status = 'new'`)
      if (state === 'contacted') where.push(`status <> 'new'`)
      if (state === 'overdue') { where.push(`callback_at IS NOT NULL AND callback_at <> '' AND callback_at < ? AND status IN ('callback','follow_up','interested')`); args.push(today) }
      if (text) { where.push(`(lower(COALESCE(full_name,'')) LIKE ? OR lower(COALESCE(list_name,'')) LIKE ? OR phone_key LIKE ?)`); args.push(like, like, digits.length >= 4 ? `%${digits.slice(-9)}%` : like) }
      total = Number(q.val<number>(`SELECT COUNT(*) FROM cold_calls WHERE ${where.join(' AND ')}`, ...args) ?? 0)
      rows = q.all<Row>(`SELECT * FROM cold_calls WHERE ${where.join(' AND ')} ORDER BY COALESCE(last_report_at, '') DESC, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, ...args).map(c => {
        const last = q.get<Row>(`SELECT * FROM cold_call_reports WHERE cold_call_id = ? ORDER BY id DESC LIMIT 1`, c.id)
        return {
          id: Number(c.id), ref: String(c.permanent_ref || ''), name: String(c.full_name || c.contact_name || 'Prospect'), phone: String(c.phone || ''), person: names.get(Number(c.assigned_to)) ?? '', personId: Number(c.assigned_to),
          status: (OUTCOME_LABEL as Record<string, string>)[c.status] ?? String(c.status), source: String(c.list_name || ''), detail: [c.company, c.property_interest].filter(Boolean).join(' · '),
          last: last?.remarks || '', lastAt: last?.created_at ?? null, next: c.callback_at ? String(c.callback_at).slice(0, 10) : null, late: !!c.callback_at && String(c.callback_at).slice(0, 10) < today, givenAt: String(c.assigned_at || c.created_at),
        }
      })
    }
    return { ok: true, kind, state, page, pages: Math.max(1, Math.ceil(total / size)), total, rows, people: people.map(p => ({ id: Number(p.id), name: p.name })), summary: [...byPerson.values()].filter(p => p.leads || p.numbers) }
  })
}
