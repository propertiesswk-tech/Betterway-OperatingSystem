// A staff member's day in the phone app: daily work, the next-day plan it is checked against,
// follow-ups on their enquiries and the bank logins on their cases. Leaders (Owners, Office Admin and the managers)
// also see each junior's day: attendance, work logged and which planned items were not done. Teams follow positions
// (domain/teams.ts): whoever holds a position sees the day of everyone holding a position below it, and everyone in a
// team sees the team's board and updates on /api/v1/my-team.
import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { loadUser, type SessionUser } from '../auth'
import { currentDb, q, tx } from '../db'
import { createRecord, filterCaseLoginsForActor, getDef, maskRecs, rowToApi } from '../engine'
import { dubaiDateString } from '../lib/website-security'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { loadSettings } from '../settings'
import { addDays, bad, forbidden, fromCents, notFound, nowIso, nowLocal, safeJson, todayStr } from '../util'
import { idOf, reqCtx } from './helpers'
import { BW_ROLE_SENIORITY, isOwnerBwUser, resolveBwRole, type BwRole } from '../../shared/bw-staff-access'
import { getDutyScheduleForDate } from '../../shared/uae-company-standards'
import { answeredElsewhere } from '../domain/enquiries'
import { lateArrivals, waitingCheckIns } from '../domain/late-arrivals'
import { callScope, dayScope, hideCallPlans, hideCallWork, type CallScope } from '../domain/call-scope'
import { closeDay, fillPlan, reportOfDay, syncDayWork } from '../domain/day-sync'
import { countedApart, isAuto } from '../domain/work-sources'
import { allTeams, ledUserIds, positionLineManagerUserIds, teamsForUser, type TeamInfo, type TeamMember } from '../domain/teams'

type Row = Record<string, any>

// ----------------------------------------------------------------------------- kinds
export const WORK_KINDS = ['CALL', 'VISIT', 'MEETING', 'BANK', 'DOCS', 'LOGIN', 'FOLLOW_UP', 'ENQUIRY', 'B2B', 'OTHER'] as const
export type WorkKind = (typeof WORK_KINDS)[number]
const LEGACY_KINDS: Record<string, WorkKind> = {
  BRIEFING: 'OTHER',
  PRESENTATION: 'MEETING',
  B2B_TIEUP: 'B2B',
  DOCS_COLLECTED: 'DOCS',
  NEW_CONTACT: 'ENQUIRY',
}

export function normalizeWorkKind(raw: unknown): WorkKind {
  const k = String(raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if ((WORK_KINDS as readonly string[]).includes(k)) return k as WorkKind
  if (LEGACY_KINDS[k]) return LEGACY_KINDS[k]!
  throw bad('Choose what kind of work this was')
}

/** The name of a number without any words to it: 40 *Calls*. The pages leave it out next to the number. */
export const KIND_WORDS: Record<WorkKind, string> = { CALL: 'Calls', VISIT: 'Visits', MEETING: 'Meetings', BANK: 'Bank work', DOCS: 'Documents', LOGIN: 'Bank submissions', FOLLOW_UP: 'Follow-ups', ENQUIRY: 'Enquiries', B2B: 'Partner work', OTHER: 'Other work' }
/** A line as plain text, with its number when it has one: "40 × Calls to new leads". */
export const inWords = (x: { title: string; qty?: number }) => (Number(x.qty) > 1 ? `${x.qty} × ${x.title}` : x.title)

// ----------------------------------------------------------------------------- who sees whom
const TEAM_VIEW_ROLES = new Set<BwRole>(['OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER'])
const LEAD_TEAM_ROLES = new Set<BwRole>(['OFFICE_ADMIN', 'HR_MANAGER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'])

export function roleOf(user: SessionUser): BwRole | null {
  return user.isOwner || isOwnerBwUser(user) ? 'OWNER' : resolveBwRole(user)
}

/** Owners, Office Admin and the managers see their juniors' day by role. */
export function roleSeesTeamDay(user: SessionUser): boolean {
  const role = roleOf(user)
  return role === 'OWNER' || (!!role && TEAM_VIEW_ROLES.has(role))
}

/**
 * Sees every junior's day by role. A Team Manager who leads a team by position sees that team only,
 * as on the team day and in visibleStaff.
 */
export function seesStaffByRole(user: SessionUser, led = ledUserIds(user.id)): boolean {
  return roleSeesTeamDay(user) && !(roleOf(user) === 'TEAM_MANAGER' && led.size > 0)
}

/**
 * The teams on My Team: the viewer's own teams by position first (the one they lead first), then, for those who
 * see staff by role, every other team in the chart.
 */
function teamsForViewer(viewer: SessionUser): TeamInfo[] {
  const own = teamsForUser(viewer.id)
  if (!seesStaffByRole(viewer)) return own
  const ids = new Set(own.map(t => t.id))
  return [...own, ...allTeams().filter(t => !ids.has(t.id) && t.members.length).map(t => ({ ...t, viewerOversees: true }))]
}

/** Leaders by role, and anyone holding a position that has positions below it, see their people's day. */
export function canSeeTeamDay(user: SessionUser): boolean {
  return roleSeesTeamDay(user) || ledUserIds(user.id).size > 0
}

/** Owners, Office Admin, HR, Team and Operations managers see every lead (as on /api/v1/leads). */
function canSeeAllLeads(user: SessionUser): boolean {
  const role = roleOf(user)
  return role === 'OWNER' || (!!role && LEAD_TEAM_ROLES.has(role))
}

export interface StaffLite {
  id: number
  name: string
  designation: string
  role: BwRole | null
}

/**
 * Staff whose day this viewer may see: themselves, the people holding positions below theirs, and (for leaders by
 * role) everyone junior to them; a manager does not oversee another manager at the same level, and Owners see all
 * staff. HR follows up everyone except the Owners and the office admin, the managers included. A Team Manager who
 * leads a team by position sees that team only. The Owners' own days are never listed.
 */
export function visibleStaff(viewer: SessionUser): StaffLite[] {
  const rows = q.all<{ id: number; name: string; designation: string | null }>(
    `SELECT id, name, designation FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY name ASC`,
  )
  const viewerRole = roleOf(viewer)
  const viewerRank = viewerRole ? BW_ROLE_SENIORITY[viewerRole] : 0
  const led = ledUserIds(viewer.id)
  const bosses = positionLineManagerUserIds(viewer.id)
  const byRole = seesStaffByRole(viewer, led)
  const out: StaffLite[] = []
  for (const r of rows) {
    if (Number(r.id) === Number(viewer.id)) {
      out.push({ id: Number(r.id), name: r.name, designation: r.designation || '', role: viewerRole })
      continue
    }
    const inTeam = led.has(Number(r.id))
    if (!inTeam && !byRole) continue
    const u = loadUser(Number(r.id))
    const role = u ? (u.isOwner ? 'OWNER' : resolveBwRole(u)) : null
    if (!role || role === 'OWNER') continue
    // Somebody who leads a group with their own manager in it does not see the manager's day.
    if (inTeam && !byRole && BW_ROLE_SENIORITY[role] > viewerRank && bosses.has(Number(r.id))) continue
    if (viewerRole === 'HR_MANAGER') {
      if (role === 'OFFICE_ADMIN') continue
    } else if (!inTeam && viewerRole !== 'OWNER' && BW_ROLE_SENIORITY[role] >= viewerRank) continue
    out.push({ id: Number(r.id), name: r.name, designation: r.designation || '', role })
  }
  return out
}

/** The user whose day is asked for: the viewer, or a junior the viewer may see. */
export function targetUser(viewer: SessionUser, requested: unknown): StaffLite {
  const id = Number(requested)
  if (!requested || !Number.isInteger(id) || id === Number(viewer.id)) {
    return { id: viewer.id, name: viewer.name, designation: '', role: roleOf(viewer) }
  }
  if (!canSeeTeamDay(viewer)) throw forbidden('You can only see your own day')
  const found = visibleStaff(viewer).find(s => s.id === id)
  if (!found) throw forbidden('You cannot see this person\'s day')
  return found
}

export function staffOnly(req: FastifyRequest): SessionUser {
  const user = req.user
  if (!user) throw forbidden('Sign in first')
  if (user.party_id) throw forbidden('Staff only')
  return user
}

// ----------------------------------------------------------------------------- dates
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export function cleanDate(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim().slice(0, 10)
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(s)) ? s : fallback
}

/** Dubai day as an ISO (UTC) range, for created_at columns stored in UTC. */
export function dubaiDayRange(date: string): [string, string] {
  const start = new Date(`${date}T00:00:00+04:00`).toISOString()
  const end = new Date(`${date}T23:59:59.999+04:00`).toISOString()
  return [start, end]
}

/** Whether the office works on this date (weekly day off, from the duty settings). */
export function workingDay(date: string): boolean {
  return getDutyScheduleForDate(new Date(`${date}T09:00:00+04:00`), loadSettings()).isWorkingDay
}

/** The next working day after `today` (skips the weekly day off). */
export function nextWorkDate(today = todayStr()): string {
  const settings = loadSettings()
  let d = addDays(today, 1)
  for (let i = 0; i < 7; i++) {
    if (getDutyScheduleForDate(new Date(`${d}T09:00:00+04:00`), settings).isWorkingDay) return d
    d = addDays(d, 1)
  }
  return addDays(today, 1)
}

export const PLAN_HORIZON_DAYS = 14

// ----------------------------------------------------------------------------- DTOs
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
export const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-9)
export const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

function entryDto(r: Record<string, any>) {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    userName: r.user_name || '',
    date: r.work_date,
    kind: r.kind,
    title: r.title || '',
    contactName: r.contact_name || '',
    contactPhone: r.contact_phone || '',
    company: r.company || '',
    caseRef: r.case_ref || '',
    outcome: r.outcome || '',
    notes: r.notes || '',
    planItemId: r.plan_item_id ? String(r.plan_item_id) : null,
    source: r.source || 'manual',
    /** More than 1 when the line stands for several of the same, such as "25 calls". */
    qty: Math.max(1, Number(r.qty) || 1),
    createdAt: r.created_at,
  }
}

export type PlanState = 'done' | 'missed' | 'due' | 'planned'

export function planDto(r: Record<string, any>, today: string, doneQty = 0) {
  const done = r.status === 'Done'
  const state: PlanState = done ? 'done' : r.plan_date < today ? 'missed' : r.plan_date === today ? 'due' : 'planned'
  return {
    id: String(r.id),
    userId: String(r.user_id),
    userName: r.user_name || '',
    date: r.plan_date,
    kind: r.kind,
    title: r.title || '',
    contactName: r.contact_name || '',
    contactPhone: r.contact_phone || '',
    company: r.company || '',
    caseRef: r.case_ref || '',
    notes: r.notes || '',
    /** The number to reach, such as 40 calls, and how many are done. 0: one single thing to do. */
    qty: Number(r.qty) || 0,
    doneQty,
    status: r.status,
    state,
    doneEntryId: r.done_entry_id ? String(r.done_entry_id) : null,
    doneAt: r.done_at || null,
    missReason: r.miss_reason || '',
    /** Put in the plan by the system (what was left over, or falls due), not written by the person. */
    auto: Boolean(r.source_key),
    createdAt: r.created_at,
  }
}

export function hasContent(e: { title?: string; contactName?: string; contactPhone?: string; company?: string; caseRef?: string; notes?: string }) {
  return [e.title, e.contactName, e.contactPhone, e.company, e.caseRef, e.notes].some(v => String(v ?? '').trim())
}

// ----------------------------------------------------------------------------- daily work
export interface WorkInput {
  kind: unknown
  title?: string
  contactName?: string
  contactPhone?: string
  company?: string
  caseRef?: string
  outcome?: string
  notes?: string
  /** How many of the same: 40 calls. */
  qty?: number
  planItemId?: string | number | null
  /** The day it was done: today, or yesterday when somebody forgot to write it. */
  date?: string
}

/** Null when an item with this key is in the plan already, or was there and the person removed it. */
export function insertPlanItem(user: { id: number; name: string }, date: string, kind: WorkKind, item: Partial<Omit<WorkInput, 'kind'>>, sourceKey = ''): number | null {
  const now = nowIso()
  const v = (x: unknown) => String(x ?? '')
  const id = q.val<number>(
    `INSERT INTO daily_plan_items(user_id, user_name, plan_date, kind, title, contact_name, contact_phone, company, case_ref, notes, qty, status, source_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Planned', ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id`,
    user.id, user.name, date, kind, item.title || item.contactName || item.company || item.caseRef || KIND_WORDS[kind],
    v(item.contactName), v(item.contactPhone), v(item.company), v(item.caseRef), v(item.notes), item.qty ?? 0, sourceKey, now, now,
  )
  return id ? Number(id) : null
}

/** The day a plan is written for: tomorrow or later, within the plan horizon. */
function planDay(date: string): string {
  const today = todayStr()
  if (date <= today) throw bad('Plan for tomorrow or a later day. Log today\'s work under Daily work.')
  if (date > addDays(today, PLAN_HORIZON_DAYS)) throw bad(`Plan at most ${PLAN_HORIZON_DAYS} days ahead`)
  return date
}

/** An open plan item for this user on `date` that this work fulfils (same kind and same client, case or title). */
function matchPlanItem(userId: number, date: string, kind: WorkKind, e: Omit<WorkInput, 'kind'>): number | null {
  const open = q.all<Record<string, any>>(
    `SELECT * FROM daily_plan_items
     WHERE deleted_at IS NULL AND user_id = ? AND plan_date = ? AND kind = ? AND qty = 0 AND status <> 'Done'
     ORDER BY id ASC`,
    userId,
    date,
    kind,
  )
  const hit = open.find(p => fulfils(p, e))
  return hit ? Number(hit.id) : null
}

/** Whether this work is about the client, case or title of the plan item. */
export function fulfils(p: Record<string, any>, e: Omit<WorkInput, 'kind'>): boolean {
  if (e.caseRef && p.case_ref && norm(e.caseRef) === norm(p.case_ref)) return true
  const d = digits(e.contactPhone)
  if (d.length >= 7 && d === digits(p.contact_phone)) return true
  if (e.contactName && p.contact_name && norm(e.contactName) === norm(p.contact_name)) return true
  if (e.company && p.company && norm(e.company) === norm(p.company)) return true
  return Boolean(e.title && p.title && norm(e.title) === norm(p.title))
}

/** Of each number in a plan, how many are done: what was recorded on that line, then the rest of that kind, in the order of the plan. */
function doneOfNumbers(plans: Row[], entries: Row[]): Map<number, number> {
  const numbers = plans.filter(p => Number(p.qty) > 0)
  const out = new Map<number, number>(numbers.map(p => [Number(p.id), 0]))
  const free: Record<string, number> = {}
  for (const e of entries) {
    const n = Math.max(1, Number(e.qty) || 1)
    const line = Number(e.plan_item_id)
    if (out.has(line)) out.set(line, out.get(line)! + n)
    else free[e.kind] = (free[e.kind] ?? 0) + n
  }
  for (const p of numbers) {
    const id = Number(p.id)
    const more = Math.min(free[p.kind] ?? 0, Math.max(0, Number(p.qty) - out.get(id)!))
    free[p.kind] = (free[p.kind] ?? 0) - more
    out.set(id, out.get(id)! + more)
  }
  return out
}

const workRows = (userId: number, date: string) => q.all<Row>(`SELECT kind, qty, plan_item_id FROM daily_work_entries WHERE deleted_at IS NULL AND user_id = ? AND work_date = ?`, userId, date)

/** What is still to do of each number in this day's plan. */
export function leftOfNumbers(userId: number, date: string): Map<number, number> {
  const plans = q.all<Row>(`SELECT id, kind, qty FROM daily_plan_items WHERE deleted_at IS NULL AND user_id = ? AND plan_date = ? AND qty > 0 ORDER BY id`, userId, date)
  const reached = plans.length ? doneOfNumbers(plans, workRows(userId, date)) : new Map<number, number>()
  return new Map(plans.map(p => [Number(p.id), Math.max(0, Number(p.qty) - reached.get(Number(p.id))!)]))
}

/** A number in the plan is done when it is reached, whoever counted: the system, the counter or the person's own line. */
export function tickNumbers(userId: number, date: string): void {
  const left = leftOfNumbers(userId, date)
  if (!left.size) return
  for (const p of q.all<Row>(`SELECT id, status FROM daily_plan_items WHERE id IN (${[...left.keys()].map(() => '?').join(',')})`, ...left.keys())) {
    const done = !left.get(Number(p.id))
    if (done === (p.status === 'Done')) continue
    q.run(`UPDATE daily_plan_items SET status = ?, done_at = ?, updated_at = ? WHERE id = ?`, done ? 'Done' : 'Planned', done ? nowIso() : null, nowIso(), p.id)
  }
}

/** Log work for today. `sourceKey` names the record it was reported on, so it is not written a second time. Ticks off the plan item it fulfils (the one chosen, or a matching one). */
export function logDailyWork(user: { id: number; name: string }, input: WorkInput, source = 'manual', sourceKey = '') {
  const kind = normalizeWorkKind(input.kind)
  const e = {
    title: str(input.title, 160),
    contactName: str(input.contactName, 140),
    contactPhone: str(input.contactPhone, 40),
    company: str(input.company, 140),
    caseRef: str(input.caseRef, 60),
    outcome: str(input.outcome, 300),
    notes: str(input.notes, 2000),
  }
  const qty = Math.trunc(Number(input.qty)) || 0
  if (!hasContent(e) && !qty) throw bad('Add who or what this work was about, or how many')
  const today = todayStr()
  const date = input.date || today
  if (date !== today && date !== addDays(today, -1)) throw bad('Work can be added for today and for yesterday')
  const now = nowIso()

  let planId: number | null = null
  // A number in the plan is ticked off when it is reached, not by one line.
  let number = false
  if (input.planItemId) {
    const p = q.get<Record<string, any>>(
      `SELECT * FROM daily_plan_items WHERE id = ? AND deleted_at IS NULL`,
      idOf(input.planItemId),
    )
    if (!p || Number(p.user_id) !== Number(user.id)) throw notFound('That plan item is not yours')
    if (p.status === 'Done' && !Number(p.qty)) throw bad('That plan item is already done')
    if (String(p.plan_date) > date) throw bad('That plan item is for a later day')
    number = Number(p.qty) > 0
    planId = Number(p.id)
  } else {
    planId = matchPlanItem(user.id, date, kind, e)
  }
  const title = e.title || e.contactName || e.company || e.caseRef || KIND_WORDS[kind]
  return tx(() => {
    const id = q.insert(
      `INSERT INTO daily_work_entries(user_id, user_name, work_date, kind, title, contact_name, contact_phone, company, case_ref, outcome, notes, qty, plan_item_id, source, source_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      user.id,
      user.name,
      date,
      kind,
      title,
      e.contactName,
      e.contactPhone,
      e.company,
      e.caseRef,
      e.outcome,
      e.notes,
      qty || 1,
      planId,
      source,
      sourceKey,
      now,
      now,
    )
    if (planId && !number) {
      q.run(
        `UPDATE daily_plan_items SET status = 'Done', done_entry_id = ?, done_at = ?, updated_at = ? WHERE id = ?`,
        id,
        now,
        now,
        planId,
      )
    }
    tickNumbers(user.id, date)
    const entry = entryDto(q.get<Record<string, any>>(`SELECT * FROM daily_work_entries WHERE id = ?`, id)!)
    const plan = planId ? planDto(q.get<Record<string, any>>(`SELECT * FROM daily_plan_items WHERE id = ?`, planId)!, today) : null
    return { entry, planItem: plan }
  })
}

/** `calls` is the scope of a viewer who is not the person (domain/call-scope.ts `dayScope`). */
export function listDailyWork(userId: number, date: string, calls?: CallScope) {
  return hideCallWork(
    q.all<Record<string, any>>(
      `SELECT * FROM daily_work_entries WHERE deleted_at IS NULL AND user_id = ? AND work_date = ? ORDER BY created_at DESC, id DESC LIMIT 600`,
      userId,
      date,
    ),
    calls,
  ).map(entryDto)
}

export function listPlan(userId: number, date: string, today = todayStr(), calls?: CallScope) {
  const rows = q.all<Row>(`SELECT * FROM daily_plan_items WHERE deleted_at IS NULL AND user_id = ? AND plan_date = ? ORDER BY id ASC LIMIT 200`, userId, date)
  const reached = rows.some(r => Number(r.qty) > 0) ? doneOfNumbers(rows, workRows(userId, date)) : undefined
  return hideCallPlans(rows, calls).map(r => planDto(r, today, reached?.get(Number(r.id))))
}

/** Work recorded elsewhere in the system on that day: enquiries filed, case logins opened, tasks finished. */
export function systemCounts(userId: number, date: string) {
  const [start, end] = dubaiDayRange(date)
  const enquiries =
    q.val<number>(
      `SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND created_by = ? AND created_at >= ? AND created_at <= ?`,
      userId,
      start,
      end,
    ) ?? 0
  const caseLogins =
    q.val<number>(
      `SELECT COUNT(*) FROM case_logins WHERE deleted_at IS NULL AND created_by_user_id = ? AND created_date_dubai = ?`,
      userId,
      date,
    ) ?? 0
  const tasksDone =
    q.val<number>(
      `SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status = 'Done' AND updated_at >= ? AND updated_at <= ?`,
      userId,
      start,
      end,
    ) ?? 0
  return { enquiries: Number(enquiries), caseLogins: Number(caseLogins), tasksDone: Number(tasksDone) }
}

/** New leads, opened cases and finished tasks are left out: `systemCounts` gives those. */
export function countByKind(entries: Array<{ kind: string; qty?: number; source?: string }>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const e of entries) if (!countedApart(e.source)) out[e.kind] = (out[e.kind] ?? 0) + (e.qty ?? 1)
  return out
}

/** How much work these entries stand for: one each, or the count for a counted entry. */
export const workTotal = (entries: Array<{ qty?: number; source?: string }>): number => entries.reduce((n, e) => n + (countedApart(e.source) ? 0 : e.qty ?? 1), 0)

const MAX_LINES = 100

/** One written line as an entry: "Ahmed 050 123 4567 interested, 2 bed in JVC" gives the client, the phone, the result and the note. */
export function parseWorkLine(line: string): { contactName: string; contactPhone: string; outcome: string; notes: string } {
  const phone = /\+?\d[\d\s-]{6,16}\d/.exec(line)?.[0].trim() ?? ''
  const outcome = [/not interested/i, /no answer/i, /call ?back/i, /interested/i, /documents? (?:sent|received)/i, /meeting (?:booked|done)/i].map(r => r.exec(line)?.[0]).find(Boolean) ?? ''
  const at = phone ? line.indexOf(phone) : -1
  const [before, after] = at >= 0 ? [line.slice(0, at), line.slice(at + phone.length)] : [line.split(/[,;:–]/)[0]!, line.split(/[,;:–]/).slice(1).join(',')]
  const clean = (v: string) => v.replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '')
  return { contactName: clean(before), contactPhone: phone, outcome: outcome ? outcome[0]!.toUpperCase() + outcome.slice(1).toLowerCase() : '', notes: clean(after) }
}

// Entries from the old phone day log (kept in settings) move into daily_work_entries once.
const legacyChecked = new WeakSet<object>()
export function importLegacyDayLog(): void {
  if (legacyChecked.has(currentDb())) return
  legacyChecked.add(currentDb())
  const raw = q.val<string>(`SELECT value FROM settings WHERE key = 'mobile_day_log_v1'`)
  const rows = safeJson<Array<Record<string, any>>>(raw ?? '[]', [])
  if (!Array.isArray(rows) || !rows.length) return
  const token = crypto.randomUUID()
  tx(() => {
    q.run(
      `INSERT INTO settings(key, value, updated_at) VALUES ('daily_work_legacy_imported', ?, ?) ON CONFLICT(key) DO NOTHING`,
      JSON.stringify(token),
      nowIso(),
    )
    // Another server instance already imported them.
    if (q.val<string>(`SELECT value FROM settings WHERE key = 'daily_work_legacy_imported'`) !== JSON.stringify(token)) return
    for (const e of [...rows].reverse()) {
      let kind: WorkKind = 'OTHER'
      try {
        kind = normalizeWorkKind(e.kind)
      } catch {
        /* unknown old kind */
      }
      const userId = Number(e.userId)
      if (!userId) continue
      const at = String(e.createdAt || nowIso())
      q.insert(
        `INSERT INTO daily_work_entries(user_id, user_name, work_date, kind, title, contact_name, contact_phone, company, case_ref, outcome, notes, plan_item_id, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, NULL, 'day-log', ?, ?)`,
        userId,
        str(e.userName, 120),
        cleanDate(e.date, dubaiDateString(new Date(at))),
        kind,
        str(e.title, 160) || kind,
        str(e.contactName, 140),
        str(e.contactPhone, 40),
        str(e.company, 140),
        str(e.caseRef, 60),
        str(e.context, 2000),
        at,
        at,
      )
    }
  })
}

// ----------------------------------------------------------------------------- attendance
function hhmm(v: unknown): string | null {
  const s = String(v ?? '')
  const m = /T?(\d{2}:\d{2})/.exec(s.length > 10 ? s.slice(10) : s)
  return m ? m[1]! : null
}

function employeeIdFor(userId: number): number | null {
  const id = q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT 1`, userId)
  return id ? Number(id) : null
}

export function attendanceFor(userId: number, date: string) {
  const empId = employeeIdFor(userId)
  const att = empId
    ? q.get<Record<string, any>>(
        `SELECT * FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
        empId,
        date,
      )
    : undefined
  const late = empId ? (lateArrivals(date, date, Number(empId)).get(`${empId}|${date}`) ?? 0) : 0
  const closeRaw = q.val<string>(`SELECT value FROM settings WHERE key = ?`, `daily_close:${date}:${userId}`)
  const waitingSince = empId && !att?.check_in ? (waitingCheckIns(date, date, Number(empId)).get(`${empId}|${date}`) ?? null) : null
  return {
    checkIn: hhmm(att?.check_in),
    checkOut: hhmm(att?.check_out),
    status: waitingSince ? 'Waiting for approval' : att ? String(att.status || (att.check_in ? 'Present' : '')) : 'Not checked in',
    /** A check-in at this time that nobody has approved yet. */
    waitingSince,
    lateMinutes: late,
    dailyClose: Boolean(closeRaw) || Boolean(att?.daily_report_verified),
  }
}

// ----------------------------------------------------------------------------- follow-ups
export const CLOSED_LEAD_STATUSES = ['Converted', 'Lost', 'Cancelled', 'Unqualified']
const FOLLOW_UP_TYPES = ['Call', 'WhatsApp', 'Meeting', 'E-mail', 'Video call', 'Bank Visit'] as const
const FOLLOW_UP_OUTCOMES = [
  'Connected',
  'No answer',
  'Voicemail',
  'Callback requested',
  'Proposal requested',
  'Not interested',
  'Follow-up needed',
] as const
const LEAD_STATUSES = [
  'New',
  'Contacted',
  'Qualified',
  'Eligibility Assessed',
  'Proposal Sent',
  'Case Logged In',
  'Converted',
  'Unqualified',
  'Lost',
  'Cancelled',
]

export function leadVisible(user: SessionUser, lead: Record<string, any>): boolean {
  if (canSeeAllLeads(user)) return true
  return Number(lead.owner_id) === Number(user.id) || Number(lead.created_by) === Number(user.id)
}

function followUpDto(l: Record<string, any>, names: Map<number, string>, history: Array<Record<string, any>>) {
  return {
    id: String(l.id),
    ref: String(l.permanent_ref || l.lead_no || `BW-LEAD-${l.id}`),
    name: String(l.company || l.contact_name || 'Enquiry'),
    phone: String(l.phone || ''),
    whatsapp: String(l.whatsapp || ''),
    email: String(l.email || ''),
    source: String(l.source || ''),
    status: String(l.status || 'New'),
    interest: String(l.interest || ''),
    propertyValueAed: fromCents(l.property_value_aed),
    loanAed: fromCents(l.est_value),
    incomeAed: fromCents(l.monthly_income_aed),
    nextFollowUp: l.next_follow_up ? String(l.next_follow_up).slice(0, 10) : null,
    nextFollowUpNote: String(l.next_follow_up_note || ''),
    remarks: String(l.remarks || ''),
    ownerId: l.owner_id ? String(l.owner_id) : null,
    ownerName: l.owner_id ? names.get(Number(l.owner_id)) || '' : '',
    createdAt: l.created_at,
    history: history.map(a => ({
      id: String(a.id),
      at: a.start_at || a.created_at,
      type: a.type || 'Call',
      outcome: a.outcome || '',
      notes: a.notes || '',
      by: a.owner_id ? names.get(Number(a.owner_id)) || '' : '',
      nextDate: a.followup_date || null,
    })),
  }
}

const followUpSchema = z.object({
  type: z.enum(FOLLOW_UP_TYPES).default('Call'),
  outcome: z.enum(FOLLOW_UP_OUTCOMES),
  notes: z.string().trim().max(2000).optional(),
  nextDate: z
    .string()
    .trim()
    .regex(DATE_RE)
    .nullish()
    .or(z.literal('').transform(() => null)),
  nextNote: z.string().trim().max(200).optional(),
  status: z.string().trim().max(40).optional(),
})

// ----------------------------------------------------------------------------- routes
const howMany = z.coerce.number().int('Write a whole number').min(1, 'Write 1 or more').max(999, 'Write up to 999').optional()
const workSchema = z.object({
  kind: z.string().trim().min(1).max(40),
  title: z.string().max(400).optional(),
  contactName: z.string().max(400).optional(),
  contactPhone: z.string().max(80).optional(),
  company: z.string().max(400).optional(),
  caseRef: z.string().max(120).optional(),
  outcome: z.string().max(600).optional(),
  notes: z.string().max(4000).optional(),
  context: z.string().max(4000).optional(),
  qty: howMany,
  date: z.string().trim().regex(DATE_RE).optional(),
  planItemId: z.union([z.string(), z.number()]).nullish(),
})

const planSchema = z.object({
  date: z.string().trim().regex(DATE_RE),
  kind: z.string().trim().min(1).max(40),
  title: z.string().max(400).optional(),
  contactName: z.string().max(400).optional(),
  contactPhone: z.string().max(80).optional(),
  company: z.string().max(400).optional(),
  caseRef: z.string().max(120).optional(),
  notes: z.string().max(4000).optional(),
  qty: howMany,
})


// ----------------------------------------------------------------------------- team day, bank logins, my day
function teamDay(viewer: SessionUser, date: string) {
  const today = todayStr()
  const staff = visibleStaff(viewer).filter(s => s.id !== viewer.id || roleOf(viewer) !== 'OWNER')
  syncDayWork(staff.map(s => s.id), date)
  const scope = callScope(viewer)
  const rows = staff.map(s => {
    const calls = dayScope(viewer, s.id, scope)
    const entries = listDailyWork(s.id, date, calls)
    const plan = listPlan(s.id, date, today, calls)
    const open = plan.filter(p => p.state !== 'done')
    return {
      userId: String(s.id),
      name: s.name,
      designation: s.designation,
      attendance: attendanceFor(s.id, date),
      work: { total: workTotal(entries), byKind: countByKind(entries), ...systemCounts(s.id, date) },
      plan: {
        total: plan.length,
        done: plan.length - open.length,
        notDone: open.length,
        items: open,
      },
    }
  })
  const isPast = date < today
  return {
    today,
    date,
    working: getDutyScheduleForDate(new Date(`${date}T09:00:00+04:00`), loadSettings()).isWorkingDay,
    /** 'all': every junior by role; 'team': only the people this viewer leads by position. */
    scope: seesStaffByRole(viewer) ? ('all' as const) : ('team' as const),
    staff: rows,
    totals: {
      staff: rows.length,
      checkedIn: rows.filter(r => r.attendance.checkIn).length,
      late: rows.filter(r => r.attendance.lateMinutes > 0 || /late/i.test(r.attendance.status)).length,
      planned: rows.reduce((n, r) => n + r.plan.total, 0),
      planDone: rows.reduce((n, r) => n + r.plan.done, 0),
      // On a past day every open item was missed; today they are still pending.
      planMissed: isPast ? rows.reduce((n, r) => n + r.plan.notDone, 0) : 0,
      planPending: isPast ? 0 : rows.reduce((n, r) => n + r.plan.notDone, 0),
      workLogged: rows.reduce((n, r) => n + r.work.total, 0),
    },
  }
}

// ----------------------------------------------------------------------------- my team (positions)
type WorkDto = ReturnType<typeof entryDto>
type PlanDto = ReturnType<typeof planDto>

const KIND_WORD: Record<string, string> = { CALL: 'Call', VISIT: 'Visit', MEETING: 'Meeting', BANK: 'Bank work', DOCS: 'Documents', LOGIN: 'Bank submission', FOLLOW_UP: 'Follow-up', ENQUIRY: 'Lead or enquiry', B2B: 'Partner work', OTHER: 'Other work' }
/** The system's own lines name clients the person never chose to show, so a teammate sees only what kind of work it was. */
const unnamed = (kind: string) => ({ title: KIND_WORD[kind] ?? 'Work', contactName: '', company: '', caseRef: '' })
/** What a teammate who does not lead this person sees of their work: no client phone numbers or private notes. */
function teamSafeEntry(e: WorkDto): WorkDto {
  return { ...e, contactPhone: '', notes: '', ...(isAuto(e.source) ? unnamed(e.kind) : {}) }
}
function teamSafePlan(p: PlanDto): PlanDto {
  return { ...p, contactPhone: '', notes: '', ...(p.auto ? unnamed(p.kind) : {}) }
}

interface TeamUpdate {
  at: string
  userId: string
  name: string
  positionTitle: string
  type: 'check_in' | 'check_out' | 'work' | 'reason' | 'enquiry' | 'case_login' | 'task_done'
  kind: string | null
  text: string
  detail: string
}

/** The time `hh:mm` on a Dubai date, as an ISO instant. */
export function dubaiInstant(date: string, hm: string): string {
  return new Date(`${date}T${hm}:00+04:00`).toISOString()
}

function teamUpdates(
  people: Array<{ userId: number; name: string; positionTitle: string; full: boolean; entries: WorkDto[]; plan: PlanDto[]; attendance: ReturnType<typeof attendanceFor> }>,
  date: string,
): TeamUpdate[] {
  const [start, end] = dubaiDayRange(date)
  const out: TeamUpdate[] = []
  for (const p of people) {
    const base = { userId: String(p.userId), name: p.name, positionTitle: p.positionTitle }
    if (p.attendance.checkIn) {
      const late = p.attendance.lateMinutes > 0 ? ` (${p.attendance.lateMinutes} min late)` : ''
      out.push({ ...base, at: dubaiInstant(date, p.attendance.checkIn), type: 'check_in', kind: null, text: `Checked in at ${p.attendance.checkIn}${late}`, detail: '' })
    }
    if (p.attendance.checkOut) {
      out.push({ ...base, at: dubaiInstant(date, p.attendance.checkOut), type: 'check_out', kind: null, text: `Checked out at ${p.attendance.checkOut}`, detail: '' })
    }
    for (const e of p.full ? p.entries : p.entries.map(teamSafeEntry)) {
      // Shown below from the lead, the case or the task itself.
      if (countedApart(e.source)) continue
      const who = [e.contactName, e.company, e.caseRef].filter(Boolean).join(' · ')
      out.push({
        ...base,
        at: e.createdAt,
        type: 'work',
        kind: e.kind,
        text: e.source === 'count' ? `${e.qty} counted` : inWords(e),
        detail: [who && who !== e.title ? who : '', e.outcome, e.planItemId ? 'From the plan' : ''].filter(Boolean).join(' — '),
      })
    }
    for (const item of p.full ? p.plan : p.plan.map(teamSafePlan)) {
      if (item.state === 'done' || !item.missReason) continue
      // A reason is given after the day, so it is shown at the end of that day.
      out.push({ ...base, at: dubaiInstant(date, '23:59'), type: 'reason', kind: item.kind, text: `Not done: ${inWords(item)}`, detail: `Reason: ${item.missReason}` })
    }
    const leads = q.all<{ lead_no: string | null; company: string | null; created_at: string }>(
      `SELECT lead_no, company, created_at FROM leads WHERE deleted_at IS NULL AND created_by = ? AND created_at >= ? AND created_at <= ? ORDER BY id DESC LIMIT 50`,
      p.userId,
      start,
      end,
    )
    for (const l of leads) {
      out.push({ ...base, at: l.created_at, type: 'enquiry', kind: 'ENQUIRY', text: 'Added a new lead', detail: [l.lead_no, p.full ? l.company : ''].filter(Boolean).join(' · ') })
    }
    const cases = q.all<{ ref_id: string; created_at: string }>(
      `SELECT ref_id, created_at FROM case_logins WHERE deleted_at IS NULL AND created_by_user_id = ? AND created_date_dubai = ? ORDER BY id DESC LIMIT 50`,
      p.userId,
      date,
    )
    for (const c of cases) out.push({ ...base, at: c.created_at, type: 'case_login', kind: 'LOGIN', text: 'Opened a mortgage case', detail: c.ref_id })
    const tasks = q.all<{ title: string | null; updated_at: string }>(
      `SELECT title, updated_at FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status = 'Done' AND updated_at >= ? AND updated_at <= ? ORDER BY id DESC LIMIT 50`,
      p.userId,
      start,
      end,
    )
    for (const t of tasks) out.push({ ...base, at: t.updated_at, type: 'task_done', kind: null, text: `Finished a task: ${t.title || 'Task'}`, detail: '' })
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 150)
}

/**
 * One team's board for a date: each position, who holds it, their attendance, work and plan, and the team's updates.
 * The viewer sees full detail for themselves and anyone whose day they may open (people below them, or everyone for
 * Owners and leaders by role); teammates see each other's work without client phone numbers or private notes.
 */
function teamBoard(viewer: SessionUser, team: TeamInfo, date: string) {
  const today = todayStr()
  const fullFor = new Set(visibleStaff(viewer).map(s => s.id))
  const positions: TeamMember[] = [team.leader, ...team.members]
  const people: Parameters<typeof teamUpdates>[0] = []
  syncDayWork(positions.map(m => Number(m.userId)).filter(Boolean), date)
  const scope = callScope(viewer)
  const rows = positions.map(m => {
    const base = {
      positionId: m.positionId,
      positionCode: m.positionCode,
      positionTitle: m.positionTitle,
      depth: m.depth,
      isLeader: m.isLeader,
      userId: m.userId,
      name: m.name,
      designation: m.designation,
      vacant: !m.userId,
      self: !!m.userId && Number(m.userId) === Number(viewer.id),
    }
    if (!m.userId) return { ...base, canOpenDay: false, attendance: null, work: null, plan: null, entries: [], planItems: [] }
    const uid = Number(m.userId)
    const full = fullFor.has(uid)
    const calls = dayScope(viewer, uid, scope)
    const entries = listDailyWork(uid, date, calls)
    const plan = listPlan(uid, date, today, calls)
    const attendance = attendanceFor(uid, date)
    const open = plan.filter(p => p.state !== 'done')
    people.push({ userId: uid, name: m.name, positionTitle: m.positionTitle, full, entries, plan, attendance })
    return {
      ...base,
      canOpenDay: full,
      attendance,
      work: { total: workTotal(entries), byKind: countByKind(entries), ...systemCounts(uid, date) },
      plan: { total: plan.length, done: plan.length - open.length, notDone: open.length },
      entries: full ? entries : entries.map(teamSafeEntry),
      planItems: full ? plan : plan.map(teamSafePlan),
    }
  })
  const filled = rows.filter(r => !r.vacant)
  const isPast = date < today
  return {
    id: team.id,
    name: team.name,
    viewerLeads: team.viewerLeads,
    viewerOversees: !!team.viewerOversees,
    positions: rows,
    totals: {
      positions: rows.length,
      people: filled.length,
      vacant: rows.length - filled.length,
      checkedIn: filled.filter(r => r.attendance?.checkIn).length,
      late: filled.filter(r => (r.attendance?.lateMinutes ?? 0) > 0).length,
      planned: filled.reduce((n, r) => n + (r.plan?.total ?? 0), 0),
      planDone: filled.reduce((n, r) => n + (r.plan?.done ?? 0), 0),
      planMissed: isPast ? filled.reduce((n, r) => n + (r.plan?.notDone ?? 0), 0) : 0,
      planPending: isPast ? 0 : filled.reduce((n, r) => n + (r.plan?.notDone ?? 0), 0),
      workLogged: filled.reduce((n, r) => n + (r.work?.total ?? 0), 0),
      enquiries: filled.reduce((n, r) => n + (r.work?.enquiries ?? 0), 0),
      caseLogins: filled.reduce((n, r) => n + (r.work?.caseLogins ?? 0), 0),
    },
    updates: teamUpdates(people, date),
  }
}

function teamSummary(team: TeamInfo) {
  return {
    id: team.id,
    name: team.name,
    viewerLeads: team.viewerLeads,
    viewerOversees: !!team.viewerOversees,
    leaderTitle: team.leader.positionTitle,
    leaderName: team.leader.name,
    size: 1 + team.members.length,
  }
}

/** Case logins this person may see, newest first (same row rules as the case-login screens). */
function visibleCases(user: SessionUser, max = 300): Record<string, any>[] {
  const BATCH = 500
  const visible: Record<string, any>[] = []
  let cursor = Number.MAX_SAFE_INTEGER
  for (let page = 0; page < 50 && visible.length < max; page++) {
    const batch = q.all<Record<string, any>>(
      `SELECT id, ref_id, permanent_ref, created_by_user_id, created_by_name, team_manager_user_id, operations_manager_id,
              created_date_dubai, pipeline_stage, property_details_json, main_applicant_json, bank_logins_json, updated_at
       FROM case_logins WHERE deleted_at IS NULL AND id < ? ORDER BY id DESC LIMIT ${BATCH}`,
      cursor,
    )
    if (!batch.length) break
    visible.push(...filterCaseLoginsForActor(batch, user))
    cursor = Number(batch[batch.length - 1]!.id)
    if (batch.length < BATCH) break
  }
  return visible.slice(0, max)
}

const CLOSED_BANK_STATUSES = new Set(['Disbursed', 'Declined', 'Withdrawn', 'Client Moved to Another Bank'])

function bankLoginsFor(user: SessionUser) {
  const visible = visibleCases(user)
  const names = new Map<number, string>(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))
  const logins: Array<Record<string, any>> = []
  const withoutBank: Array<Record<string, any>> = []
  for (const r of visible) {
    const applicant = safeJson<Record<string, any>>(r.main_applicant_json, {})
    const property = safeJson<Record<string, any>>(r.property_details_json, {})
    const banks = safeJson<Array<Record<string, any>>>(r.bank_logins_json, [])
    const base = {
      caseId: String(r.id),
      refId: String(r.permanent_ref || r.ref_id),
      clientName: String(applicant.fullName || 'Client'),
      pipelineStage: String(r.pipeline_stage || ''),
      createdByName: String(r.created_by_name || ''),
      coordinatorName: r.operations_manager_id ? names.get(Number(r.operations_manager_id)) || '' : '',
      loanAed: Number(property.requestedLoanAed || 0),
      propertyValueAed: Number(property.propertyValueAed || 0),
    }
    if (!Array.isArray(banks) || !banks.length) {
      withoutBank.push({ ...base, createdDateDubai: r.created_date_dubai, updatedAt: r.updated_at })
      continue
    }
    for (const bl of banks) {
      const hist = Array.isArray(bl.history) ? bl.history : []
      logins.push({
        ...base,
        id: `${r.id}:${bl.id || bl.bankName}`,
        bankName: String(bl.bankName || 'Bank'),
        status: String(bl.status || 'Prepared'),
        bankPortalRef: bl.bankPortalRef || '',
        appliedAt: bl.appliedAt || null,
        rmName: bl.rmName || '',
        rmPhone: bl.rmPhone || '',
        rmEmail: bl.rmEmail || '',
        folAmountAed: Number(bl.folAmountAed || 0) || null,
        folDate: bl.folDate || null,
        notes: bl.notes || '',
        updatedAt: bl.updatedAt || bl.appliedAt || r.updated_at,
        history: hist
          .slice(-5)
          .reverse()
          .map((h: Record<string, any>) => ({
            at: h.at || null,
            by: h.by || '',
            event: h.event || '',
            toStatus: h.toStatus || '',
          })),
      })
    }
  }
  logins.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  const byStatus: Record<string, number> = {}
  for (const l of logins) byStatus[l.status] = (byStatus[l.status] ?? 0) + 1
  return { logins, withoutBank, byStatus, casesVisible: visible.length }
}

function myDay(user: SessionUser) {
  const today = todayStr()
  const settings = loadSettings()
  const isWorking = (date: string) => getDutyScheduleForDate(new Date(`${date}T09:00:00+04:00`), settings).isWorkingDay
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, -i)
    return { date, working: isWorking(date), ...attendanceFor(user.id, date) }
  })

  const taskCount = (where: string, ...args: unknown[]) =>
    Number(q.val<number>(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND ${where}`, ...args) ?? 0)
  const tasks = {
    open: taskCount(`assignee_id = ? AND COALESCE(status, '') <> 'Done'`, user.id),
    overdue: taskCount(`assignee_id = ? AND COALESCE(status, '') <> 'Done' AND due_date IS NOT NULL AND due_date <> '' AND due_date < ?`, user.id, today),
    dueToday: taskCount(`assignee_id = ? AND COALESCE(status, '') <> 'Done' AND due_date = ?`, user.id, today),
    assignedByMe: taskCount(`created_by = ? AND assignee_id IS NOT NULL AND assignee_id <> ? AND COALESCE(status, '') <> 'Done'`, user.id, user.id),
  }

  syncDayWork([user.id], today)
  const entries = listDailyWork(user.id, today)
  const todayPlan = listPlan(user.id, today, today)
  const next = nextWorkDate(today)
  const planCount = (where: string, ...args: unknown[]) =>
    Number(q.val<number>(`SELECT COUNT(*) FROM daily_plan_items WHERE deleted_at IS NULL AND user_id = ? AND ${where}`, user.id, ...args) ?? 0)

  const canLeads = userHasRbacPermission(user, ['crm.leads_create_edit', 'crm.leads_view_all'])
  const canCases = userHasRbacPermission(user, ['cases.login_create', 'cases.login_view_all'])

  let enquiries: { open: number; filedToday: number } | null = null
  let followUps: { overdue: number; dueToday: number; upcoming: number; unscheduled: number } | null = null
  if (canLeads) {
    const closed = CLOSED_LEAD_STATUSES.map(() => '?').join(', ')
    const mine = `deleted_at IS NULL AND COALESCE(status, 'New') NOT IN (${closed}) AND (owner_id = ? OR created_by = ?)`
    const lc = (extra: string, ...args: unknown[]) =>
      Number(q.val<number>(`SELECT COUNT(*) FROM leads WHERE ${mine} ${extra}`, ...CLOSED_LEAD_STATUSES, user.id, user.id, ...args) ?? 0)
    const has = `AND next_follow_up IS NOT NULL AND next_follow_up <> ''`
    enquiries = { open: lc(''), filedToday: systemCounts(user.id, today).enquiries }
    followUps = {
      overdue: lc(`${has} AND next_follow_up < ?`, today),
      dueToday: lc(`${has} AND next_follow_up = ?`, today),
      upcoming: lc(`${has} AND next_follow_up > ?`, today),
      unscheduled: lc(`AND (next_follow_up IS NULL OR next_follow_up = '')`),
    }
  }

  let cases: { visible: number; byStage: Record<string, number> } | null = null
  let bankLogins: { total: number; active: number; byStatus: Record<string, number>; withoutBank: number } | null = null
  if (canCases) {
    const bl = bankLoginsFor(user)
    const byStage: Record<string, number> = {}
    const seen = new Set<string>()
    for (const l of [...bl.logins, ...bl.withoutBank]) {
      if (seen.has(l.caseId)) continue
      seen.add(l.caseId)
      const stage = l.pipelineStage || 'NEW'
      byStage[stage] = (byStage[stage] ?? 0) + 1
    }
    cases = { visible: bl.casesVisible, byStage }
    bankLogins = {
      total: bl.logins.length,
      active: bl.logins.filter(l => !CLOSED_BANK_STATUSES.has(l.status)).length,
      byStatus: bl.byStatus,
      withoutBank: bl.withoutBank.length,
    }
  }

  return {
    today,
    working: isWorking(today),
    leader: canSeeTeamDay(user),
    attendance: { today: week[0]!, week },
    tasks,
    enquiries,
    cases,
    work: { total: workTotal(entries), byKind: countByKind(entries), ...systemCounts(user.id, today) },
    plan: {
      today: {
        total: todayPlan.length,
        done: todayPlan.filter(p => p.state === 'done').length,
        open: todayPlan.filter(p => p.state !== 'done').length,
      },
      next: { date: next, count: planCount('plan_date = ?', next) },
      // Earlier days' items that were never done and still have no reason given.
      missedWithoutReason: planCount(
        `plan_date < ? AND plan_date >= ? AND COALESCE(status, '') <> 'Done' AND source_key = '' AND (miss_reason IS NULL OR miss_reason = '')`,
        today,
        addDays(today, -14),
      ),
    },
    followUps,
    bankLogins,
    team: canSeeTeamDay(user) ? teamDay(user, today).totals : null,
    // The team this person is in by position (the one they lead first), for the Home shortcut.
    myTeam: (() => {
      const first = teamsForViewer(user)[0]
      return first ? teamSummary(first) : null
    })(),
  }
}

export const staffDayRoutes: FastifyPluginAsync = async app => {
  // ---- Daily work: what this person did today (or a past day, read-only) ----
  app.get('/api/v1/daily-work', async req => {
    const viewer = staffOnly(req)
    importLegacyDayLog()
    const qs = (req.query ?? {}) as Record<string, unknown>
    const today = todayStr()
    const date = cleanDate(qs.date, today)
    const who = targetUser(viewer, qs.userId)
    syncDayWork([who.id], date)
    const calls = dayScope(viewer, who.id)
    const entries = listDailyWork(who.id, date, calls)
    const plan = listPlan(who.id, date, today, calls)
    return {
      ok: true,
      today,
      date,
      user: { id: String(who.id), name: who.name },
      self: who.id === viewer.id,
      canLog: who.id === viewer.id && date === today,
      /** Work that was done can be written for yesterday too. Apart from `canLog`, which older phone apps read as "today". */
      canAdd: who.id === viewer.id && (date === today || date === addDays(today, -1)),
      entries,
      plan,
      counts: { byKind: countByKind(entries), ...systemCounts(who.id, date) },
      team: canSeeTeamDay(viewer),
      staff: canSeeTeamDay(viewer) ? visibleStaff(viewer).map(s => ({ id: String(s.id), name: s.name })) : [],
    }
  })

  app.post('/api/v1/daily-work', async (req, reply) => {
    const user = staffOnly(req)
    const b = workSchema.parse(req.body ?? {})
    const res = logDailyWork(user, { ...b, notes: b.notes ?? b.context })
    // The report of yesterday was written in the evening.
    if (b.date && b.date !== todayStr()) closeDay(user, b.date)
    reply.code(201)
    return { ok: true, ...res }
  })

  app.delete('/api/v1/daily-work/:id', async req => {
    const user = staffOnly(req)
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<Record<string, any>>(`SELECT * FROM daily_work_entries WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row || Number(row.user_id) !== Number(user.id)) throw notFound('Entry not found')
    // Also what was written today about yesterday.
    if (row.work_date !== todayStr() && dubaiDateString(new Date(row.created_at)) !== todayStr()) throw forbidden('Only today\'s entries can be removed')
    const now = nowIso()
    tx(() => {
      q.run(`UPDATE daily_work_entries SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, id)
      if (row.plan_item_id) {
        q.run(
          `UPDATE daily_plan_items SET status = 'Planned', done_entry_id = NULL, done_at = NULL, updated_at = ? WHERE id = ? AND done_entry_id = ?`,
          now,
          row.plan_item_id,
          id,
        )
      }
      tickNumbers(user.id, row.work_date)
    })
    return { ok: true }
  })

  // One tap: 5 more calls today, or the number itself. Kept as one counted entry per kind of work; back to 0 removes it.
  app.post('/api/v1/daily-work/quick', async req => {
    const user = staffOnly(req)
    const b = z.object({ kind: z.string().trim().min(1).max(40), delta: z.coerce.number().int().min(-500).max(500).default(0), qty: z.coerce.number().int('Write a whole number').min(0).max(999, 'Write up to 999').optional() }).parse(req.body ?? {})
    const kind = normalizeWorkKind(b.kind)
    const today = todayStr()
    const now = nowIso()
    const qty = tx(() => {
      const row = q.get<{ id: number; qty: number }>(`SELECT id, qty FROM daily_work_entries WHERE deleted_at IS NULL AND user_id = ? AND work_date = ? AND kind = ? AND source = 'count' ORDER BY id LIMIT 1`, user.id, today, kind)
      const next = b.qty ?? Math.min(999, Math.max(0, Number(row?.qty ?? 0) + b.delta))
      if (row && !next) q.run(`UPDATE daily_work_entries SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, row.id)
      else if (row) q.run(`UPDATE daily_work_entries SET qty = ?, updated_at = ? WHERE id = ?`, next, now, row.id)
      else if (next) q.insert(`INSERT INTO daily_work_entries(user_id, user_name, work_date, kind, title, source, qty, created_at, updated_at) VALUES (?, ?, ?, ?, 'Counted', 'count', ?, ?, ?)`, user.id, user.name, today, kind, next, now, now)
      tickNumbers(user.id, today)
      return next
    })
    return { ok: true, kind, qty }
  })

  // Many entries in one go, one client per line, for today's work or for a day's plan.
  app.post('/api/v1/daily-work/lines', async req => {
    const user = staffOnly(req)
    const b = z.object({ target: z.enum(['work', 'plan']), kind: z.string().trim().min(1).max(40), date: z.string().regex(DATE_RE).optional(), text: z.string().trim().min(2, 'Write at least one line').max(12_000) }).parse(req.body ?? {})
    const kind = normalizeWorkKind(b.kind)
    const lines = b.text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    if (lines.length > MAX_LINES) throw bad(`Add up to ${MAX_LINES} lines at a time. You have ${lines.length}.`)
    const date = b.target === 'plan' ? planDay(b.date ?? nextWorkDate()) : todayStr()
    tx(() => {
      for (const line of lines) {
        const p = parseWorkLine(line)
        const item = { ...p, contactName: str(p.contactName, 140), contactPhone: str(p.contactPhone, 40), title: str(p.contactName || line, 160), notes: str(p.notes, 2000) }
        if (b.target === 'plan') insertPlanItem(user, date, kind, item)
        else logDailyWork(user, { kind, ...item }, 'lines')
      }
    })
    return { ok: true, added: lines.length, date }
  })

  // The next working day's plan in one tap: everything still open. The system does the same by itself in the evening.
  app.post('/api/v1/day-plan/fill', async req => {
    const user = staffOnly(req)
    const today = todayStr()
    const date = planDay(cleanDate((req.body as { date?: string } | undefined)?.date, nextWorkDate(today)))
    return { ok: true, added: fillPlan([user], date).get(Number(user.id)) ?? 0, date }
  })

  // The person's report of today as the system has it. The phone's "Close the day" starts from this.
  app.get('/api/v1/daily-report', async req => {
    const user = staffOnly(req)
    const today = todayStr()
    syncDayWork([user.id], today)
    fillPlan([user], nextWorkDate(today))
    return { ok: true, today, report: reportOfDay(user.id, today) }
  })

  // ---- Next-day plan ----
  app.get('/api/v1/day-plan', async req => {
    const viewer = staffOnly(req)
    const qs = (req.query ?? {}) as Record<string, unknown>
    const today = todayStr()
    const next = nextWorkDate(today)
    const date = cleanDate(qs.date, next)
    const who = targetUser(viewer, qs.userId)
    const self = who.id === viewer.id
    const horizon = addDays(today, PLAN_HORIZON_DAYS)
    const upcoming = q.all<{ plan_date: string; n: number }>(
      `SELECT plan_date, COUNT(*) AS n FROM daily_plan_items
       WHERE deleted_at IS NULL AND user_id = ? AND plan_date > ? AND plan_date <= ?
       GROUP BY plan_date ORDER BY plan_date ASC`,
      who.id,
      today,
      horizon,
    )
    return {
      ok: true,
      today,
      date,
      nextWorkDate: next,
      minDate: addDays(today, 1),
      maxDate: horizon,
      user: { id: String(who.id), name: who.name },
      self,
      canEdit: self && date > today && date <= horizon,
      items: listPlan(who.id, date, today, dayScope(viewer, who.id)),
      upcoming: upcoming.map(u => ({ date: u.plan_date, count: Number(u.n) })),
      // Earlier planned items that were not done and still have no reason (last 14 days).
      needReason: q
        .all<Record<string, any>>(
          `SELECT * FROM daily_plan_items
           WHERE deleted_at IS NULL AND user_id = ? AND plan_date < ? AND plan_date >= ?
             AND COALESCE(status, '') <> 'Done' AND source_key = '' AND (miss_reason IS NULL OR miss_reason = '')
           ORDER BY plan_date DESC, id ASC LIMIT 50`,
          who.id,
          today,
          addDays(today, -14),
        )
        .map(r => planDto(r, today)),
    }
  })

  app.post('/api/v1/day-plan', async (req, reply) => {
    const user = staffOnly(req)
    const b = planSchema.parse(req.body ?? {})
    const today = todayStr()
    planDay(b.date)
    const kind = normalizeWorkKind(b.kind)
    const item = {
      title: str(b.title, 160),
      contactName: str(b.contactName, 140),
      contactPhone: str(b.contactPhone, 40),
      company: str(b.company, 140),
      caseRef: str(b.caseRef, 60),
      notes: str(b.notes, 2000),
      qty: b.qty,
    }
    if (!hasContent(item) && !item.qty) throw bad('Add who or what you plan to do, or how many')
    const id = insertPlanItem(user, b.date, kind, item)!
    reply.code(201)
    return { ok: true, item: planDto(q.get<Record<string, any>>(`SELECT * FROM daily_plan_items WHERE id = ?`, id)!, today) }
  })

  // A plan can change until its day starts; after that it stands, so a missed item cannot be hidden.
  app.delete('/api/v1/day-plan/:id', async req => {
    const user = staffOnly(req)
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<Record<string, any>>(`SELECT * FROM daily_plan_items WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row || Number(row.user_id) !== Number(user.id)) throw notFound('Plan item not found')
    if (String(row.plan_date) <= todayStr()) throw forbidden('A plan cannot be removed once its day has started')
    q.run(`UPDATE daily_plan_items SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
    return { ok: true }
  })

  // Say why a planned item was not done (shown to the manager next to it).
  app.post('/api/v1/day-plan/:id/reason', async req => {
    const user = staffOnly(req)
    const id = idOf((req.params as { id: string }).id)
    const reason = str((req.body as { reason?: string } | undefined)?.reason, 300)
    if (!reason) throw bad('Write the reason')
    const row = q.get<Record<string, any>>(`SELECT * FROM daily_plan_items WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row || Number(row.user_id) !== Number(user.id)) throw notFound('Plan item not found')
    if (row.status === 'Done') throw bad('This item is done')
    if (String(row.plan_date) > todayStr()) throw bad('Its day has not come yet')
    q.run(`UPDATE daily_plan_items SET miss_reason = ?, updated_at = ? WHERE id = ?`, reason, nowIso(), id)
    return { ok: true, item: planDto(q.get<Record<string, any>>(`SELECT * FROM daily_plan_items WHERE id = ?`, id)!, todayStr()) }
  })

  // ---- Team day (leaders): attendance, work logged and plan vs done, per person, for one date ----
  app.get('/api/v1/team-day', async req => {
    const viewer = staffOnly(req)
    if (!canSeeTeamDay(viewer)) throw forbidden('Only Owners, managers and team leaders see the team\'s day')
    importLegacyDayLog()
    const qs = (req.query ?? {}) as Record<string, unknown>
    return { ok: true, ...teamDay(viewer, cleanDate(qs.date, todayStr())) }
  })

  // ---- My team (positions): the team board and its updates, for every member of the team ----
  app.get('/api/v1/my-team', async req => {
    const viewer = staffOnly(req)
    importLegacyDayLog()
    const qs = (req.query ?? {}) as Record<string, unknown>
    const today = todayStr()
    const asked = cleanDate(qs.date, today)
    const date = asked > today ? today : asked
    const working = getDutyScheduleForDate(new Date(`${date}T09:00:00+04:00`), loadSettings()).isWorkingDay
    const teams = teamsForViewer(viewer)
    const chosen = teams.find(t => t.id === String(qs.team ?? '')) ?? teams[0]
    return {
      ok: true,
      today,
      date,
      working,
      // Sees every junior's day (/api/v1/team-day with scope 'all'), so the page can show "Everyone today".
      everyone: seesStaffByRole(viewer),
      teams: teams.map(teamSummary),
      team: chosen ? teamBoard(viewer, chosen, date) : null,
    }
  })

  // ---- Attendance history (own) ----
  app.get('/api/v1/attendance/history', async req => {
    const user = staffOnly(req)
    const qs = (req.query ?? {}) as Record<string, unknown>
    const days = Math.min(31, Math.max(1, Number(qs.days) || 7))
    const today = todayStr()
    const out = []
    for (let i = 0; i < days; i++) {
      const date = addDays(today, -i)
      const working = getDutyScheduleForDate(new Date(`${date}T09:00:00+04:00`), loadSettings()).isWorkingDay
      out.push({ date, working, ...attendanceFor(user.id, date) })
    }
    return { ok: true, today, days: out }
  })

  // ---- Follow-ups on enquiries ----
  app.get('/api/v1/follow-ups', async req => {
    const user = staffOnly(req)
    const qs = (req.query ?? {}) as Record<string, unknown>
    const team = qs.scope === 'team' && canSeeAllLeads(user)
    const closed = CLOSED_LEAD_STATUSES.map(() => '?').join(', ')
    const scopeSql = team ? '' : 'AND (owner_id = ? OR created_by = ?)'
    const scopeArgs = team ? [] : [user.id, user.id]
    const scheduled = q.all<Record<string, any>>(
      `SELECT * FROM leads
       WHERE deleted_at IS NULL AND COALESCE(status, 'New') NOT IN (${closed}) ${scopeSql}
         AND next_follow_up IS NOT NULL AND next_follow_up <> ''
       ORDER BY next_follow_up ASC, id DESC LIMIT 300`,
      ...CLOSED_LEAD_STATUSES,
      ...scopeArgs,
    )
    const unscheduled = q.all<Record<string, any>>(
      `SELECT * FROM leads
       WHERE deleted_at IS NULL AND COALESCE(status, 'New') NOT IN (${closed}) ${scopeSql}
         AND (next_follow_up IS NULL OR next_follow_up = '')
       ORDER BY id DESC LIMIT 40`,
      ...CLOSED_LEAD_STATUSES,
      ...scopeArgs,
    )
    maskRecs(getDef('leads'), [...scheduled, ...unscheduled], reqCtx(req))
    const all = [...scheduled, ...unscheduled]
    const names = new Map<number, string>(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))
    const history = new Map<number, Array<Record<string, any>>>()
    if (all.length) {
      const ids = all.map(l => Number(l.id))
      const acts = q.all<Record<string, any>>(
        `SELECT id, type, outcome, notes, owner_id, start_at, created_at, followup_date, link_id FROM activities
         WHERE deleted_at IS NULL AND link_entity = 'leads' AND link_id IN (${ids.map(() => '?').join(', ')})
         ORDER BY id DESC LIMIT 1500`,
        ...ids,
      )
      for (const a of acts) {
        const list = history.get(Number(a.link_id)) ?? []
        if (list.length < 6) list.push(a)
        history.set(Number(a.link_id), list)
      }
    }
    const today = todayStr()
    const items = scheduled.map(l => followUpDto(l, names, history.get(Number(l.id)) ?? []))
    return {
      ok: true,
      today,
      team,
      canTeam: canSeeAllLeads(user),
      overdue: items.filter(i => i.nextFollowUp! < today),
      dueToday: items.filter(i => i.nextFollowUp === today),
      upcoming: items.filter(i => i.nextFollowUp! > today),
      unscheduled: unscheduled.map(l => followUpDto(l, names, history.get(Number(l.id)) ?? [])),
      types: FOLLOW_UP_TYPES,
      outcomes: FOLLOW_UP_OUTCOMES,
      statuses: LEAD_STATUSES,
    }
  })

  // ---- One enquiry's full file, section by section (own enquiries; leaders see all) ----
  app.get('/api/v1/enquiries/:id', async req => {
    const user = staffOnly(req)
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row || !leadVisible(user, row)) throw notFound('Enquiry not found')
    const def = getDef('leads')
    const [rec] = maskRecs(def, [rowToApi(def, row)], reqCtx(req))
    const names = new Map<number, string>(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))
    const sections: Array<{ title: string; fields: Array<{ name: string; label: string; type: string; value: unknown }> }> = []
    let current = { title: 'Enquiry', fields: [] as Array<{ name: string; label: string; type: string; value: unknown }> }
    for (const f of def.fields) {
      if (f.section && f.section !== current.title) {
        if (current.fields.length) sections.push(current)
        current = { title: f.section, fields: [] }
      }
      if (f.hidden || f.secret || f.writeOnly || f.virtual || f.type === 'json') continue
      const raw = rec![f.name]
      if (raw === null || raw === undefined || raw === '') continue
      let value: unknown = raw
      if (f.type === 'ref') value = f.ref === 'users' ? names.get(Number(raw)) || String(raw) : String(raw)
      else if (f.options?.length) {
        const opt = f.options.find(o => (typeof o === 'string' ? o : o.value) === raw)
        value = opt && typeof opt !== 'string' ? opt.label || opt.value : raw
      }
      current.fields.push({ name: f.name, label: f.label, type: f.type, value })
    }
    if (current.fields.length) sections.push(current)
    const acts = q.all<Record<string, any>>(
      `SELECT id, type, outcome, notes, owner_id, start_at, created_at, followup_date, link_id FROM activities
       WHERE deleted_at IS NULL AND link_entity = 'leads' AND link_id = ? ORDER BY id DESC LIMIT 30`,
      id,
    )
    // followUpDto reads stored values (money in cents), so it gets the masked raw row, not the converted record.
    const [raw] = maskRecs(def, [{ ...row }], reqCtx(req))
    return {
      ok: true,
      enquiry: followUpDto(raw!, names, acts),
      sections,
      types: FOLLOW_UP_TYPES,
      outcomes: FOLLOW_UP_OUTCOMES,
      statuses: LEAD_STATUSES,
    }
  })

  // Record a follow-up: saved on the enquiry's activity history, sets the next date, and counts in today's daily work.
  app.post('/api/v1/follow-ups/:leadId', async (req, reply) => {
    const user = staffOnly(req)
    const leadId = idOf((req.params as { leadId: string }).leadId)
    const b = followUpSchema.parse(req.body ?? {})
    const lead = q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ? AND deleted_at IS NULL`, leadId)
    if (!lead || !leadVisible(user, lead)) throw notFound('Enquiry not found')
    const today = todayStr()
    if (b.nextDate && b.nextDate < today) throw bad('The next follow-up date cannot be in the past')
    const status =
      b.status && LEAD_STATUSES.includes(b.status) ? b.status : String(lead.status || 'New') === 'New' ? 'Contacted' : String(lead.status)
    const name = String(lead.company || lead.contact_name || 'Enquiry')
    const ref = String(lead.permanent_ref || lead.lead_no || '')
    const act = createRecord(
      getDef('activities'),
      {
        type: b.type,
        subject: `Follow-up: ${name}`.slice(0, 200),
        contact_name: name,
        phone: lead.phone || undefined,
        direction: 'Outbound',
        status: 'Done',
        outcome: b.outcome,
        start_at: nowLocal(),
        owner_id: user.id,
        followup_date: b.nextDate || undefined,
        link_entity: 'leads',
        link_id: leadId,
        notes: b.notes || '',
      },
      { ...reqCtx(req), system: true },
    )
    q.run(
      `UPDATE leads SET next_follow_up = ?, next_follow_up_note = ?, status = ?, updated_at = ? WHERE id = ?`,
      b.nextDate || null,
      b.nextDate ? str(b.nextNote, 200) : '',
      status,
      nowIso(),
      leadId,
    )
    logDailyWork(
      user,
      {
        kind: 'FOLLOW_UP',
        title: `${b.type} follow-up · ${name}`,
        contactName: name,
        contactPhone: String(lead.phone || ''),
        caseRef: ref,
        outcome: b.outcome,
        notes: b.notes || '',
      },
      'follow-up',
      `act:${act.id}`,
    )
    // The person may have written from the website or through a partner: they have been answered now.
    answeredElsewhere({ leadId }, user, `${b.type}: ${b.outcome}${b.notes ? `. ${b.notes}` : ''}`, 'follow-up')
    const fresh = q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ?`, leadId)!
    maskRecs(getDef('leads'), [fresh], reqCtx(req))
    const names = new Map<number, string>(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))
    const acts = q.all<Record<string, any>>(
      `SELECT id, type, outcome, notes, owner_id, start_at, created_at, followup_date, link_id FROM activities
       WHERE deleted_at IS NULL AND link_entity = 'leads' AND link_id = ? ORDER BY id DESC LIMIT 6`,
      leadId,
    )
    reply.code(201)
    return { ok: true, followUp: followUpDto(fresh, names, acts) }
  })

  // ---- Bank logins in detail, across the cases this person may see ----
  app.get('/api/v1/bank-logins', async req => {
    const user = staffOnly(req)
    return { ok: true, ...bankLoginsFor(user) }
  })

  // ---- One call for the phone's home: today at a glance, section by section ----
  app.get('/api/v1/my-day', async req => {
    const user = staffOnly(req)
    importLegacyDayLog()
    return { ok: true, ...myDay(user) }
  })
}
