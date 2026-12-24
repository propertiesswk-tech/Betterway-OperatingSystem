// Giving out work: numbers to call, leads and enquiries. The Owners, HR and the office admin give them to anyone in any
// department, or keep them; managers do the same for their own people. Whoever gets something is told at once, calls,
// and takes it forward: a number becomes a lead, an enquiry becomes a lead, and a lead becomes a mortgage application.
import type { SessionUser } from '../auth'
import { q, tx } from '../db'
import { createRecord, getDef, patchRecord, type Ctx, type Rec } from '../engine'
import { pingEntityChange } from '../lib/live-data'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { notify } from '../notify'
import { CLOSED_LEAD_STATUSES, visibleStaff } from '../routes/staff-day'
import { bad, forbidden, nowIso, todayStr } from '../util'
import { callScope } from './call-scope'
import { OUTCOME_LABEL } from '../../shared/calling-lists'
import { ENQUIRY_SOURCES, waitingLabel, type EnquirySource } from '../../shared/enquiries'
import { WORK_WORDS, type GivePerson, type GiveResult, type WorkKind, type WorkPerson, type WorkRow, type WorkShow } from '../../shared/give-out'
import { statusWord } from '../../shared/status-words'

type Row = Record<string, any>
export const GIVE_TO_ALL = 'crm.calling_lists_manage'
const PAGE = 50
const marks = (a: readonly unknown[]) => a.map(() => '?').join(',')
const LEAD_OPEN = `COALESCE(l.status, 'New') NOT IN (${CLOSED_LEAD_STATUSES.map(s => `'${s}'`).join(',')})`
const CALL_OPEN = `c.status NOT IN ('converted','dnc','not_interested')`
const ACTIVE_STAFF = `SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`

/** Everyone this person may give work to, themselves included. */
export function peopleToGive(by: SessionUser): GivePerson[] {
  const all = q
    .all<Row>(
      `SELECT u.id, u.name, u.designation, d.name AS department FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL ORDER BY u.name`,
    )
    .map(u => ({ id: Number(u.id), name: String(u.name || 'Staff'), job: String(u.designation || ''), department: String(u.department || '') }))
  if (userHasRbacPermission(by, GIVE_TO_ALL)) return all
  const mine = new Set([Number(by.id), ...(userHasRbacPermission(by, 'crm.leads_view_all') ? visibleStaff(by).map(p => p.id) : [])])
  return all.filter(p => mine.has(p.id))
}

/** Stops a hand-over this person may not make. `to` null means taking it back from whoever has it. */
export function assertMayGive(by: SessionUser, to: number | null): void {
  if (to !== null && to === Number(by.id)) return
  const gives = userHasRbacPermission(by, [GIVE_TO_ALL, 'crm.leads_view_all'])
  if (!gives) throw forbidden('The Owners, HR, the office admin and the managers decide who gets a lead or a number. Ask one of them to pass it on.')
  if (to !== null && !peopleToGive(by).some(p => p.id === to)) throw forbidden('You can give work to your own people. HR, the office admin or an Owner can give it to anyone.')
}

/** Kept on the lead: who had it, who has it now and who decided. */
function logHandOver(leadId: number, from: number | null, to: number, by: SessionUser): void {
  createRecord(
    getDef('lead_assignment_logs'),
    { lead_id: leadId, from_user_id: from, to_user_id: to, assignment_mode: from ? 'Manager Reassignment' : 'Initial Capture', approved_by: by.id, assigned_at: nowIso() },
    { user: by, system: true },
  )
}

/** A lead was saved on its own page with another person on it. */
export function leadGiven(rec: Rec, from: number | null, by: SessionUser, many = false): void {
  const to = Number(rec.owner_id)
  if (to === Number(by.id) && !from) return
  logHandOver(Number(rec.id), from, to, by)
  if (to === Number(by.id)) return
  if (many) notify(to, `${by.name} gave you leads`, WORK_WORDS.leads.todo, '/crm', 'task', `leads-given:${by.id}:${to}:${nowIso().slice(0, 16)}`)
  else notify(to, `${by.name} gave you a lead`, `${rec.company || rec.contact_name || 'Client'}${rec.phone ? ` · ${rec.phone}` : ''}. Call and take it forward.`, `/e/leads/${rec.id}`, 'task')
}

/** Puts an enquiry with a person. A lead nobody has contacted yet goes with it, so they can take it forward. */
export function giveEnquiry(t: Row, to: { id: number; name: string } | null, by: SessionUser): void {
  q.run(
    `UPDATE enquiry_threads SET assigned_to = ?, assigned_name = ?, status = ?, closed_at = NULL, closed_by = '', updated_at = ? WHERE id = ?`,
    to?.id ?? null, to?.name ?? '', to ? 'In progress' : 'New', nowIso(), t.id,
  )
  if (!to || !t.lead_id) return
  const lead = q.get<Row>(`SELECT id, owner_id, status FROM leads WHERE id = ? AND deleted_at IS NULL`, t.lead_id)
  if (!lead || String(lead.status || 'New') !== 'New' || Number(lead.owner_id) === Number(to.id)) return
  patchRecord(getDef('leads'), Number(lead.id), { owner_id: to.id }, { user: by, system: true })
  logHandOver(Number(lead.id), Number(lead.owner_id) || null, Number(to.id), by)
}

// ---------------------------------------------------------------------------- the page

/**
 * Rows this person may give out: nobody's, and those of the people they give work to. Numbers to call are stricter:
 * a manager reaches only their own and those of the teams they lead, never what still waits on an uploaded sheet.
 */
function reach(by: SessionUser, kind: WorkKind, people: GivePerson[]): { sql: string; args: number[] } {
  if (kind === 'numbers') return callScope(by).where('c')
  const col = FROM[kind].owner
  if (userHasRbacPermission(by, GIVE_TO_ALL)) return { sql: '1=1', args: [] }
  const ids = people.map(p => p.id)
  return { sql: `(${col} IS NULL OR ${col} IN (${marks(ids)}))`, args: ids }
}

const FROM: Record<WorkKind, { table: string; as: string; owner: string; open: string; fresh: string }> = {
  numbers: { table: 'cold_calls', as: 'c', owner: 'c.assigned_to', open: `c.deleted_at IS NULL AND ${CALL_OPEN}`, fresh: `c.status = 'new'` },
  leads: { table: 'leads', as: 'l', owner: 'l.owner_id', open: `l.deleted_at IS NULL AND ${LEAD_OPEN}`, fresh: `COALESCE(l.status, 'New') = 'New'` },
  enquiries: { table: 'enquiry_threads', as: 't', owner: 't.assigned_to', open: `t.status <> 'Closed'`, fresh: 't.waiting_since IS NOT NULL' },
}
/** Nobody has it, or whoever had it no longer works here. */
const NOBODY = (owner: string) => `(${owner} IS NULL OR ${owner} NOT IN (${ACTIVE_STAFF}))`

export function workToGive(by: SessionUser, f: { kind: WorkKind; show: WorkShow; person: number; q: string; page: number }) {
  const people = peopleToGive(by)
  const names = new Map(people.map(p => [p.id, p.name]))
  const src = FROM[f.kind]
  const mine = reach(by, f.kind, people)
  const where = [src.open, mine.sql]
  const args: unknown[] = [...mine.args]
  if (f.show === 'none') where.push(NOBODY(src.owner))
  if (f.show === 'fresh') where.push(src.fresh)
  if (f.person && f.show !== 'none') {
    where.push(`${src.owner} = ?`)
    args.push(f.person)
  }
  const text = f.q.trim().toLowerCase().slice(0, 80).replace(/[%_\\]/g, ' ').trim()
  if (text) {
    const like = `%${text}%`
    const digits = text.replace(/\D/g, '')
    const phone = digits.length >= 4 ? `%${digits.slice(-9)}%` : like
    const cols = {
      numbers: [`lower(COALESCE(c.full_name, ''))`, `lower(COALESCE(c.list_name, ''))`, `COALESCE(c.phone_key, '')`],
      leads: [`lower(COALESCE(l.company, ''))`, `lower(COALESCE(l.lead_no, ''))`, `replace(COALESCE(l.phone, ''), ' ', '')`],
      enquiries: [`lower(t.contact_name)`, `lower(t.last_message)`, `replace(t.contact_phone, ' ', '')`],
    }[f.kind]
    where.push(`(${cols.map(c => `${c} LIKE ?`).join(' OR ')})`)
    args.push(like, like, phone)
  }
  const cond = where.join(' AND ')
  const total = Number(q.val<number>(`SELECT COUNT(*) FROM ${src.table} ${src.as} WHERE ${cond}`, ...args) ?? 0)
  const order = f.kind === 'numbers' ? 'c.id' : f.kind === 'leads' ? 'l.id DESC' : 'CASE WHEN t.waiting_since IS NULL THEN 1 ELSE 0 END, t.last_message_at DESC'
  const found = q.all<Row>(`SELECT ${src.as}.* FROM ${src.table} ${src.as} WHERE ${cond} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`, ...args)
  const unchecked = f.kind === 'numbers' ? new Set(q.all<{ id: number }>(`SELECT id FROM calling_lists WHERE dncr_checked_at IS NULL`).map(r => Number(r.id))) : new Set<number>()
  const who = (id: unknown) => (id == null ? '' : names.get(Number(id)) ?? '')
  const rows: WorkRow[] = found.map(r => {
    if (f.kind === 'numbers') {
      return {
        id: Number(r.id), name: String(r.full_name || r.contact_name || 'Prospect'), phone: String(r.phone || ''), detail: [r.list_name, r.company, r.property_interest].filter(Boolean).join(' · '),
        status: OUTCOME_LABEL[String(r.status)] ?? String(r.status), fresh: r.status === 'new', person: who(r.assigned_to), at: String(r.assigned_at || r.created_at || ''), dncr: r.list_id != null && unchecked.has(Number(r.list_id)),
      }
    }
    if (f.kind === 'leads') {
      return {
        id: Number(r.id), name: String(r.company || r.contact_name || 'Client'), phone: String(r.phone || ''), detail: [r.lead_no, r.source, r.interest].filter(Boolean).join(' · '),
        status: statusWord(String(r.status || 'New')), fresh: String(r.status || 'New') === 'New', person: who(r.owner_id), at: String(r.created_at || ''), dncr: false,
      }
    }
    return {
      id: Number(r.id), name: String(r.contact_name || 'Visitor'), phone: String(r.contact_phone || ''), detail: `${ENQUIRY_SOURCES[r.source as EnquirySource]?.label ?? 'Enquiry'} · ${String(r.last_message || '').slice(0, 140)}`,
      status: r.waiting_since ? waitingLabel(String(r.waiting_since)) : 'Answered', fresh: !!r.waiting_since, person: who(r.assigned_to), at: String(r.last_message_at || ''), dncr: false,
    }
  })
  return { rows, total, page: f.page, pages: Math.max(1, Math.ceil(total / PAGE)), nobody: nobodyHas(by, people), people: withLoad(people, by), me: Number(by.id), all: userHasRbacPermission(by, GIVE_TO_ALL) }
}

function nobodyHas(by: SessionUser, people: GivePerson[]): Record<WorkKind, number> {
  const count = (kind: WorkKind) => {
    const s = FROM[kind]
    const mine = reach(by, kind, people)
    return Number(q.val<number>(`SELECT COUNT(*) FROM ${s.table} ${s.as} WHERE ${s.open} AND ${mine.sql} AND ${NOBODY(s.owner)}`, ...mine.args) ?? 0)
  }
  return { numbers: count('numbers'), leads: count('leads'), enquiries: count('enquiries') }
}

/** What each person already has, so work goes to whoever has room. */
function withLoad(people: GivePerson[], viewer: SessionUser): WorkPerson[] {
  const calls = callScope(viewer)
  const by = (sql: string, ...args: unknown[]) => new Map(q.all<{ uid: number; n: number }>(sql, ...args).map(r => [Number(r.uid), Number(r.n)]))
  const numbers = by(`SELECT c.assigned_to AS uid, COUNT(*) AS n FROM cold_calls c WHERE c.deleted_at IS NULL AND c.status = 'new' AND c.assigned_to IS NOT NULL GROUP BY c.assigned_to`)
  const leads = by(`SELECT l.owner_id AS uid, COUNT(*) AS n FROM leads l WHERE l.deleted_at IS NULL AND ${LEAD_OPEN} AND l.owner_id IS NOT NULL GROUP BY l.owner_id`)
  const late = by(
    `SELECT l.owner_id AS uid, COUNT(*) AS n FROM leads l WHERE l.deleted_at IS NULL AND ${LEAD_OPEN} AND l.owner_id IS NOT NULL AND COALESCE(l.next_follow_up, '') <> '' AND l.next_follow_up < ? GROUP BY l.owner_id`,
    todayStr(),
  )
  const enquiries = by(`SELECT t.assigned_to AS uid, COUNT(*) AS n FROM enquiry_threads t WHERE t.status <> 'Closed' AND t.assigned_to IS NOT NULL GROUP BY t.assigned_to`)
  return people.map(p => ({ ...p, numbers: calls.seesPerson(p.id) ? (numbers.get(p.id) ?? 0) : null, leads: leads.get(p.id) ?? 0, late: late.get(p.id) ?? 0, enquiries: enquiries.get(p.id) ?? 0 }))
}

const LINK: Record<WorkKind, string> = { numbers: '/cold-calling', leads: '/crm', enquiries: '/enquiries' }

/** Gives the ticked rows to one person, or shares them evenly between several, in order. Nobody chosen: they are taken back. */
export function giveOut(b: { kind: WorkKind; ids: number[]; userIds: number[]; dncrChecked?: boolean }, by: SessionUser, ctx: Ctx): GiveResult {
  const people = peopleToGive(by)
  const byId = new Map(people.map(p => [p.id, p]))
  const to = [...new Set(b.userIds)].map(id => {
    assertMayGive(by, id)
    const p = byId.get(id)
    if (!p) throw bad('This person no longer works here')
    return p
  })
  if (!to.length) assertMayGive(by, null)
  const ids = [...new Set(b.ids)]
  const src = FROM[b.kind]
  const mine = reach(by, b.kind, people)
  const now = nowIso()
  const given = new Map<number, Row[]>()
  const changed = tx(() => {
    const rows = q.all<Row>(`SELECT ${src.as}.* FROM ${src.table} ${src.as} WHERE ${src.open} AND ${mine.sql} AND ${src.as}.id IN (${marks(ids)}) ORDER BY ${src.as}.id`, ...mine.args, ...ids)
    if (b.kind === 'numbers' && to.length) confirmDncr(rows, b.dncrChecked === true, by, now)
    const targets = to.length ? to : [null]
    targets.forEach((p, i) => {
      for (const r of rows.slice(Math.floor((rows.length * i) / targets.length), Math.floor((rows.length * (i + 1)) / targets.length))) {
        const had = Number(r[b.kind === 'leads' ? 'owner_id' : 'assigned_to']) || null
        if (had === (p?.id ?? null)) continue
        if (b.kind === 'numbers') {
          q.run(`UPDATE cold_calls SET assigned_to = ?, owner_id = ?, assigned_by = ?, assigned_at = ?, updated_by = ?, updated_at = ?, version = version + 1 WHERE id = ?`, p?.id ?? null, p?.id ?? null, by.id, now, by.id, now, r.id)
        } else if (b.kind === 'leads') {
          patchRecord(getDef('leads'), Number(r.id), { owner_id: p?.id ?? null }, { ...ctx, user: by, system: true })
          if (p) logHandOver(Number(r.id), had, p.id, by)
        } else giveEnquiry(r, p, by)
        given.set(p?.id ?? 0, [...(given.get(p?.id ?? 0) ?? []), r])
      }
    })
    return [...given.values()].reduce((n, rows) => n + rows.length, 0)
  })
  if (!changed) return { changed: 0, given: [], left: ids.length }
  const words = WORK_WORDS[b.kind]
  for (const p of to) {
    const rows = given.get(p.id) ?? []
    if (!rows.length || p.id === Number(by.id)) continue
    const first = rows[0]!
    const name = String(first.full_name || first.company || first.contact_name || '')
    notify(
      p.id,
      rows.length === 1 ? `${by.name} gave you ${words.one}` : `${by.name} gave you ${rows.length.toLocaleString('en-US')} ${words.many}`,
      `${rows.length === 1 && name ? `${name}. ` : ''}${words.todo}`,
      b.kind === 'enquiries' && rows.length === 1 ? `/enquiries?open=${first.id}` : b.kind === 'leads' && rows.length === 1 ? `/e/leads/${first.id}` : LINK[b.kind],
      b.kind === 'enquiries' ? 'enquiry' : 'task',
    )
  }
  pingEntityChange(b.kind === 'numbers' ? 'cold_calls' : b.kind === 'leads' ? 'leads' : 'enquiry_threads', 'update')
  return { changed, given: to.map(p => ({ id: p.id, name: p.name, count: given.get(p.id)?.length ?? 0 })).filter(g => g.count), left: ids.length - changed }
}

/** Marketing calls go only to numbers checked against the national Do Not Call Registry: confirmed once for each list. */
function confirmDncr(rows: Row[], confirmed: boolean, by: SessionUser, now: string): void {
  const lists = [...new Set(rows.map(r => Number(r.list_id)).filter(Boolean))]
  if (!lists.length) return
  const open = q.all<{ id: number; name: string }>(`SELECT id, name FROM calling_lists WHERE dncr_checked_at IS NULL AND id IN (${marks(lists)})`, ...lists)
  if (!open.length) return
  if (!confirmed) throw bad(`Confirm first that “${open[0]!.name}” was checked against the Do Not Call Registry (DNCR)`)
  q.run(`UPDATE calling_lists SET dncr_checked_at = ?, dncr_checked_by = ? WHERE id IN (${marks(open)})`, now, String(by.name || ''), ...open.map(l => l.id))
}
