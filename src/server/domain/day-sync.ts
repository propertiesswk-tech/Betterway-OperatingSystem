// The day that fills itself. Everything a member of staff does in the system (calls and call reports, follow-ups,
// leads, cases, tasks, visits, files and other records) becomes a line of their daily work, ticks off what was planned
// and goes into their daily report; what is still open goes into the plan of the next working day.
//
// It reads the records themselves, so it does not matter on which page or phone the work was done. Each line carries
// the key of its record: it is written once, one the person removed stays away, and what a person typed is never changed.
import { OUTCOME_LABEL, phoneKey } from '../../shared/calling-lists'
import { NEXT_STEP } from '../../shared/staff-follow-up'
import { getDubaiTimeParts, getDutyScheduleForDate } from '../../shared/uae-company-standards'
import { currentDb, q, tx } from '../db'
import { createRecord, getDef, SYSTEM_CTX } from '../engine'
import { CLOSED_LEAD_STATUSES, dubaiDayRange, fulfils, insertPlanItem, inWords, leftOfNumbers, listDailyWork, listPlan, nextWorkDate, norm, systemCounts, tickNumbers, digits, type WorkInput, type WorkKind } from '../routes/staff-day'
import { claimDailyJob, releaseDailyJob } from '../scheduler'
import { loadSettings } from '../settings'
import { addDays, nowIso, safeJson, todayStr } from '../util'
import { NO_CALLS } from './call-scope'
import { taskDetails } from './task-details'
import { isAuto, recordLine, waiting, type AutoSource } from './work-sources'
import { extractPermanentRef } from '../../shared/permanent-ref'

type Row = Record<string, any>
type Person = { id: number; name: string }

const marks = (list: unknown[]) => list.map(() => '?').join(',')
const cut = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
/** A number that can be dialled; a protected client has only a reference here. */
const dialled = (v: unknown) => (/^[+\d][\d\s()-]{6,}$/.test(String(v ?? '').trim()) ? String(v).trim() : '')

/** "28 Dec 2026" for a stored date. */
const dayWords = (v: unknown) => new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const activeStaff = () => q.all<Person>(`SELECT id, name FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)

// ----------------------------------------------------------------------------- today's work

interface Line {
  key: string
  source: AutoSource
  kind: WorkKind
  at: string
  title: string
  contactName?: string
  contactPhone?: string
  caseRef?: string
  outcome?: string
  notes?: string
  qty?: number
  /** The start of the key of the plan item this finishes. */
  plan?: string
}

/** Records whose changes are somebody's work, and what kind of work that is. Settings, sign-ins and the like are not. */
const RECORD_KIND: Record<string, WorkKind> = {
  leads: 'ENQUIRY', parties: 'ENQUIRY', contacts: 'ENQUIRY', opportunities: 'ENQUIRY',
  partner_agencies: 'B2B', partner_referrals: 'B2B', partner_payouts: 'B2B', agent_payouts: 'B2B',
  bank_submissions: 'BANK', bank_consultations: 'BANK', case_valuations: 'BANK', fol_records: 'BANK', developer_nocs: 'BANK', dld_mortgage_filings: 'BANK', manager_cheques: 'BANK', bank_forms: 'BANK', banks: 'BANK', bank_products: 'BANK', apl_projects: 'BANK',
  attachments: 'DOCS', statement_analyses: 'DOCS', generated_docs: 'DOCS', company_staff_vault_docs: 'DOCS', mortgage_proposals: 'DOCS', quotations: 'DOCS', client_mandates: 'DOCS', contracts: 'DOCS', esign_requests: 'DOCS', hr_documents: 'DOCS',
  case_logins: 'OTHER', mortgage_cases: 'OTHER', calling_lists: 'OTHER', assign_work: 'OTHER', case_groups: 'OTHER', deal_withdrawals: 'OTHER', rate_reset_schedules: 'OTHER', kyc_checks: 'OTHER', aml_reports: 'OTHER', compliance_cases: 'OTHER', compliance_items: 'OTHER', compliance_filings: 'OTHER',
  invoices: 'OTHER', custom_invoices: 'OTHER', bills: 'OTHER', receipts: 'OTHER', payments: 'OTHER', bank_transactions: 'OTHER', agent_commissions: 'OTHER', commission_payments: 'OTHER', payslips: 'OTHER',
  employees: 'OTHER', hr_lifecycle_cases: 'OTHER', immigration_cases: 'OTHER', employee_warnings: 'OTHER', tickets: 'OTHER', claims: 'OTHER', procurement_requests: 'OTHER', qa_reviews: 'OTHER',
  campaigns: 'OTHER', social_campaigns: 'OTHER', social_submissions: 'OTHER', social_staff_posts: 'OTHER', website_offers: 'OTHER', website_banners: 'OTHER', projects: 'OTHER', work_items: 'OTHER', shift_handovers: 'OTHER', knowledge_articles: 'OTHER',
}
const RECORD_WORDS: Record<string, string> = {
  'case_logins:update': 'Worked on case', 'case_logins:upload': 'Added a paper to case', 'case_logins:bank-mail': 'Wrote to the bank about case',
  'calling_lists:upload': 'Uploaded calling list', 'calling_lists:assign': 'Gave out numbers of', 'assign_work:assign': 'Gave out work:', 'assign_work:take-back': 'Took work back:',
  'statement_analyses:upload': 'Read bank statement', 'attachments:upload': 'Uploaded',
}
/** Looking at a record, printing it or taking it away is not a piece of work done. */
const NOT_WORK = /^(view|read|open|reveal|export|print|download|delete|restore|comment|log|security)/i

/** More of the same than this in one day (an import of leads, a folder of files) becomes one line with a number. */
const MANY = 25

function gather(ids: number[], date: string): Map<number, { lines: Line[]; calls: Row[]; reports: Row[] }> {
  const out = new Map(ids.map(id => [id, { lines: [] as Line[], calls: [] as Row[], reports: [] as Row[] }]))
  const [start, end] = dubaiDayRange(date)
  const who = marks(ids)
  const add = (user: unknown, line: Line) => out.get(Number(user))?.lines.push(line)
  const day = (sql: string, ...rest: unknown[]) => q.all<Row>(sql, ...ids, start, end, ...rest)

  for (const c of day(`SELECT id, user_id, direction, destination, caller_id, contact_name, lead_id, is_vault_masked, vault_ref, duration_sec, answered_at, started_at, notes FROM pbx_calls WHERE user_id IN (${who}) AND started_at >= ? AND started_at <= ? AND (direction = 'out' OR answered_at IS NOT NULL) ORDER BY id`)) out.get(Number(c.user_id))?.calls.push(c)
  for (const r of day(`SELECT r.id, r.user_id, r.cold_call_id, r.outcome, r.remarks, r.callback_at, r.created_at, c.full_name, c.phone, c.list_name FROM cold_call_reports r LEFT JOIN cold_calls c ON c.id = r.cold_call_id WHERE r.user_id IN (${who}) AND r.created_at >= ? AND r.created_at <= ? ORDER BY r.id`)) out.get(Number(r.user_id))?.reports.push(r)

  // Follow-ups and meetings written on a client. A planned one counts on the day it is marked done.
  const done = new Map<number, string>()
  for (const a of day(`SELECT record_id, at FROM audit_log WHERE user_id IN (${who}) AND at >= ? AND at <= ? AND entity = 'activities' AND action = 'update' AND changes LIKE '%"status":[%"Done"]%'`)) done.set(Number(a.record_id), String(a.at))
  const acts = day(`SELECT * FROM activities WHERE owner_id IN (${who}) AND created_at >= ? AND created_at <= ? AND deleted_at IS NULL AND COALESCE(status,'Done') = 'Done' ORDER BY id`)
  const later = [...done.keys()].filter(id => !acts.some(a => Number(a.id) === id))
  if (later.length) acts.push(...q.all<Row>(`SELECT * FROM activities WHERE id IN (${marks(later)}) AND deleted_at IS NULL AND status = 'Done'`, ...later))
  for (const a of acts) {
    const name = cut(a.contact_name || a.subject || 'Client', 140)
    add(a.owner_id, { key: `act:${a.id}`, source: 'activity', kind: 'FOLLOW_UP', at: done.get(Number(a.id)) ?? String(a.created_at), title: `${a.type || 'Call'} follow-up · ${name}`, contactName: name, contactPhone: dialled(a.phone), outcome: a.outcome, notes: a.notes, plan: a.link_entity === 'leads' ? `lead:${a.link_id}` : undefined })
  }

  for (const l of day(`SELECT id, created_by, company, contact_name, phone, permanent_ref, lead_no, source, created_at FROM leads WHERE created_by IN (${who}) AND created_at >= ? AND created_at <= ? AND deleted_at IS NULL ORDER BY id`)) {
    const name = cut(l.company || l.contact_name || 'Client', 140)
    add(l.created_by, { key: `lead:${l.id}`, source: 'lead', kind: 'ENQUIRY', at: l.created_at, title: `New lead: ${name}`, contactName: name, contactPhone: dialled(l.phone), caseRef: l.permanent_ref || l.lead_no, notes: l.source ? `Source: ${l.source}` : '' })
  }
  const filledFromCase = new Set<string>()
  const openedCase = new Set<string>()
  for (const c of day(`SELECT id, created_by_user_id, ref_id, permanent_ref, main_applicant_json, source_lead_id, created_at FROM case_logins WHERE created_by_user_id IN (${who}) AND created_at >= ? AND created_at <= ? AND deleted_at IS NULL ORDER BY id`)) {
    const main = safeJson<Row>(c.main_applicant_json, {})
    const name = cut(main.fullName || 'Client', 140)
    openedCase.add(`${c.created_by_user_id}:${c.permanent_ref || c.ref_id}`)
    if (c.source_lead_id) filledFromCase.add(`${c.created_by_user_id}:${c.source_lead_id}`)
    add(c.created_by_user_id, { key: `case:${c.id}`, source: 'case', kind: 'LOGIN', at: c.created_at, title: `Opened case ${c.permanent_ref || c.ref_id} · ${name}`, contactName: name, contactPhone: dialled(main.phone), caseRef: c.permanent_ref || c.ref_id })
  }
  const finished = day(`SELECT id, assignee_id, title, description, due_date, created_by, link_entity, link_id, link_label, updated_at FROM tasks WHERE assignee_id IN (${who}) AND updated_at >= ? AND updated_at <= ? AND deleted_at IS NULL AND status = 'Done' ORDER BY id`)
  const about = taskDetails(finished)
  for (const t of finished) {
    const d = about.get(Number(t.id))!
    add(t.assignee_id, {
      key: `task:${t.id}`, source: 'task', kind: 'OTHER', at: t.updated_at, title: `Finished task: ${cut(t.title || 'Task', 140)}`, contactName: d.client, contactPhone: dialled(d.phone), caseRef: d.ref, plan: `task:${t.id}`,
      notes: [cut(t.description, 400), d.lastNote && `Last note: ${d.lastNote}`, d.givenBy && `Given by ${d.givenBy}`, t.due_date && `Due ${dayWords(t.due_date)}`].filter(Boolean).join(' · '),
    })
  }
  for (const v of q.all<Row>(`SELECT id, user_id, assigned_location, notes, started_at, created_at, ended_at FROM field_sessions WHERE user_id IN (${who}) AND duty_date = ? AND deleted_at IS NULL AND status <> 'Scheduled' ORDER BY id`, ...ids, date)) {
    const place = cut(v.assigned_location || 'Bank or client', 140)
    add(v.user_id, { key: `visit:${v.id}`, source: 'visit', kind: 'VISIT', at: v.created_at, title: `Visit: ${place}`, notes: v.notes === v.assigned_location ? '' : v.notes, outcome: v.ended_at ? 'Finished' : '' })
  }

  // Every other record they worked on: one line for each record and kind of work, however many times it was saved.
  const entities = Object.keys(RECORD_KIND)
  const seen = new Set<string>()
  const newLeads = new Set([...out].flatMap(([u, d]) => d.lines.filter(l => l.source === 'lead').map(l => `${u}:${l.key.slice(5)}`)))
  for (const r of day(`SELECT user_id, at, entity, record_id, record_label, action, changes FROM audit_log WHERE user_id IN (${who}) AND at >= ? AND at <= ? AND entity IN (${marks(entities)}) ORDER BY id`, ...entities)) {
    if (NOT_WORK.test(String(r.action))) continue
    const owner = `${r.user_id}:${r.record_id}`
    if (r.entity === 'leads' && (r.action === 'create' || newLeads.has(owner) || filledFromCase.has(owner))) continue
    // The line "Opened case" above says it already.
    if (r.entity === 'mortgage_cases' && r.action === 'create' && openedCase.has(`${r.user_id}:${extractPermanentRef(r.record_label)}`)) continue
    let kind = RECORD_KIND[String(r.entity)]!
    if (r.entity === 'case_logins') {
      const what = safeJson<Row>(r.changes, {})
      kind = r.action === 'bank-mail' || what.bank ? 'BANK' : r.action === 'upload' || what.doc || what.bankDocRequest ? 'DOCS' : 'OTHER'
    }
    const label = cut(r.record_label, 120)
    const key = `rec:${r.entity}:${Number(r.record_id) || label}:${kind}:${date}`
    if (seen.has(`${r.user_id}|${key}`)) continue
    seen.add(`${r.user_id}|${key}`)
    const isCase = r.entity === 'case_logins' || r.entity === 'mortgage_cases'
    add(r.user_id, { key, source: 'record', kind, at: r.at, title: `${r.entity === 'case_logins' && r.action === 'update' && kind !== 'OTHER' ? (kind === 'BANK' ? 'Bank work on case' : 'Papers of case') : RECORD_WORDS[`${r.entity}:${r.action}`] ?? recordLine(r)}${label ? ` ${label}` : ''}`, caseRef: isCase ? label : '', plan: r.entity === 'case_logins' ? `case:${r.record_id}` : undefined })
  }

  for (const d of out.values())
    for (const source of ['lead', 'record'] as const) {
      const same = d.lines.filter(l => l.source === source)
      if (same.length <= MANY) continue
      const rest = new Set(same.slice(MANY))
      d.lines = d.lines.filter(l => !rest.has(l))
      const last = same.at(-1)!
      d.lines.push({ key: `more:${source}:${date}`, source, kind: source === 'lead' ? 'ENQUIRY' : 'OTHER', at: last.at, title: source === 'lead' ? `${rest.size} more new leads` : `${rest.size} more records worked on`, qty: rest.size })
    }
  return out
}

/**
 * One line for each call. Pressing "Call" and then reporting what the client said is one call; so is a call the person
 * then wrote down themselves or as a follow-up on the lead: their own words stay and the automatic line goes.
 */
function callLines(calls: Row[], reports: Row[], own: Array<{ id: number; at: string; phone: string; name: string }>): { lines: Line[]; ownedBy: Map<string, number> } {
  type Call = { line: Line; phone: string; names: string[]; reported: boolean; own: number }
  const all: Call[] = []
  const steps = [
    ...calls.map(c => ({ at: String(c.started_at), rank: 0, run: () => {
      const out = c.direction === 'out'
      const raw = out ? c.destination : c.caller_id
      const phone = Number(c.is_vault_masked) ? '' : dialled(raw)
      const name = cut(c.contact_name || (Number(c.is_vault_masked) ? c.vault_ref || 'Client (number hidden)' : raw) || 'Unknown number', 140)
      const sec = Number(c.duration_sec || 0)
      all.push({ phone: phoneKey(phone), names: [norm(name)], reported: false, own: 0, line: { key: `line:${c.id}`, source: 'call', kind: 'CALL', at: c.started_at, title: `${out ? 'Called' : 'Call from'} ${name}`, contactName: name, contactPhone: phone, notes: [sec ? `${Math.floor(sec / 60)} min ${sec % 60} sec` : '', c.notes].filter(Boolean).join(' · ') } })
    } })),
    ...reports.map(r => ({ at: String(r.created_at), rank: 1, run: () => {
      const phone = phoneKey(String(r.phone ?? ''))
      const name = cut(r.full_name || 'Prospect', 140)
      const same = all.filter(c => phone && c.phone === phone)
      // Making a lead of the number belongs to the call it came from.
      let call = same.findLast(c => !c.reported) ?? (r.outcome === 'converted' ? same.at(-1) : undefined)
      if (!call) all.push((call = { phone, names: [], reported: false, own: 0, line: { key: `report:${r.id}`, source: 'call', kind: 'CALL', at: r.created_at, title: '' } }))
      call.reported = true
      call.names.push(norm(name))
      Object.assign(call.line, {
        title: `Called ${name}`, contactName: name, contactPhone: dialled(r.phone), outcome: OUTCOME_LABEL[r.outcome] ?? r.outcome, plan: `cold:${r.cold_call_id}`,
        notes: [r.remarks, r.callback_at ? `Call back ${String(r.callback_at).replace('T', ' ').slice(0, 16)}` : '', r.list_name].filter(Boolean).join(' · '),
      })
    } })),
    ...own.map(o => ({ at: o.at, rank: 2, run: () => {
      const phone = phoneKey(o.phone)
      const call = all.findLast(c => !c.own && (phone.length >= 7 && c.phone ? c.phone === phone : !!o.name && c.names.includes(norm(o.name))))
      if (call) call.own = o.id
    } })),
  ]
  for (const s of steps.sort((a, b) => a.at.localeCompare(b.at) || a.rank - b.rank)) s.run()
  return { lines: all.filter(c => !c.own).map(c => c.line), ownedBy: new Map(all.filter(c => c.own).map(c => [c.line.key, c.own])) }
}

/** Writes down what these people did on this day. Only for today and yesterday: older days stay as they were closed. */
export function syncDayWork(userIds: number[], date = todayStr()): void {
  try {
    writeDayWork(userIds, date)
  } catch (err) {
    // The page still opens with what is written so far; the next look or the ten-minute round tries again.
    console.error('[day-sync] work of', date, err instanceof Error ? err.message : err)
  }
}

function writeDayWork(userIds: number[], date: string): void {
  const today = todayStr()
  const ids = [...new Set(userIds.map(Number))].filter(Boolean)
  if (!ids.length || date > today || date < addDays(today, -1)) return
  const names = new Map(q.all<Person>(`SELECT id, name FROM users WHERE id IN (${marks(ids)})`, ...ids).map(u => [Number(u.id), u.name]))
  const found = gather(ids, date)
  const rows = q.all<Row>(`SELECT * FROM daily_work_entries WHERE user_id IN (${marks(ids)}) AND work_date = ?`, ...ids, date)
  const plans = q.all<Row>(`SELECT * FROM daily_plan_items WHERE user_id IN (${marks(ids)}) AND plan_date = ? AND deleted_at IS NULL AND status <> 'Done' ORDER BY id`, ...ids, date)
  const numbers = new Set(q.all<Row>(`SELECT DISTINCT user_id FROM daily_plan_items WHERE user_id IN (${marks(ids)}) AND plan_date = ? AND deleted_at IS NULL AND qty > 0`, ...ids, date).map(r => Number(r.user_id)))
  tx(() => {
    for (const [userId, day] of found) {
      const mine = rows.filter(r => Number(r.user_id) === userId)
      const byKey = new Map(mine.filter(r => r.source_key).map(r => [String(r.source_key), r]))
      // A number to reach, such as 40 calls, is ticked at the end.
      const open = plans.filter(p => Number(p.user_id) === userId && !Number(p.qty))
      // The person's own lines about a call: typed ones, and follow-ups and answers given by phone.
      const typed = mine.filter(r => !r.deleted_at && !isAuto(r.source) && r.source !== 'count')
      const own = [
        ...typed.filter(r => r.kind === 'CALL' || /^Call follow-up/.test(r.title) || r.outcome === 'Phone call').map(r => ({ id: Number(r.id), at: String(r.created_at), phone: String(r.contact_phone), name: String(r.contact_name) })),
        ...day.lines.filter(l => l.source === 'activity' && l.title.startsWith('Call ') && !typed.some(r => r.source_key === l.key)).map(l => ({ id: -1, at: l.at, phone: l.contactPhone ?? '', name: l.contactName ?? '' })),
      ]
      const { lines: calls, ownedBy } = callLines(day.calls, day.reports, own)
      const lines = [...calls, ...day.lines]
      const wanted = new Set(lines.map(l => l.key))

      // A line whose record is gone, was reopened, or is told in the person's own words now.
      const stale = mine.filter(r => isAuto(r.source) && !r.deleted_at && !wanted.has(String(r.source_key)))
      const stillDone = new Set(
        stale.some(r => r.source === 'task')
          ? q.all<{ id: number }>(`SELECT id FROM tasks WHERE deleted_at IS NULL AND status = 'Done' AND assignee_id = ?`, userId).map(t => `task:${t.id}`)
          : [],
      )
      for (const r of stale) {
        if (stillDone.has(String(r.source_key))) continue
        const instead = ownedBy.get(String(r.source_key)) ?? 0
        q.run(`DELETE FROM daily_work_entries WHERE id = ?`, r.id)
        if (!r.plan_item_id) continue
        if (instead > 0) {
          q.run(`UPDATE daily_plan_items SET done_entry_id = ?, updated_at = ? WHERE id = ? AND done_entry_id = ?`, instead, nowIso(), r.plan_item_id, r.id)
          q.run(`UPDATE daily_work_entries SET plan_item_id = ? WHERE id = ? AND plan_item_id IS NULL`, r.plan_item_id, instead)
        } else q.run(`UPDATE daily_plan_items SET status = 'Planned', done_entry_id = NULL, done_at = NULL, updated_at = ? WHERE id = ? AND done_entry_id = ?`, nowIso(), r.plan_item_id, r.id)
      }

      for (const l of lines) {
        const at = String(l.at)
        const v = { title: cut(l.title, 160), contact_name: cut(l.contactName, 140), contact_phone: cut(l.contactPhone, 40), case_ref: cut(l.caseRef, 60), outcome: cut(l.outcome, 300), notes: cut(l.notes, 2000), qty: l.qty ?? 1 }
        const have = byKey.get(l.key)
        // Removed by the person, or written by the page itself with the same key.
        if (have && (have.deleted_at || !isAuto(have.source))) continue
        // Follow-ups written before lines had a key.
        if (!have && l.source === 'activity' && typed.some(r => !r.source_key && ['follow-up', 'enquiry'].includes(r.source) && norm(r.contact_name) === norm(v.contact_name))) continue
        let id = Number(have?.id ?? 0)
        if (have) {
          if (Object.entries(v).some(([k, x]) => String(have[k] ?? '') !== String(x)))
            q.run(`UPDATE daily_work_entries SET title = ?, contact_name = ?, contact_phone = ?, case_ref = ?, outcome = ?, notes = ?, qty = ?, updated_at = ? WHERE id = ?`, ...Object.values(v), nowIso(), id)
        } else {
          id = Number(
            q.val<number>(
              `INSERT INTO daily_work_entries(user_id, user_name, work_date, kind, title, contact_name, contact_phone, case_ref, outcome, notes, qty, source, source_key, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id`,
              userId, names.get(userId) ?? '', date, l.kind, ...Object.values(v), l.source, l.key, at, nowIso(),
            ) ?? 0,
          )
          if (!id) continue
        }
        if (have?.plan_item_id) continue
        const item = open.find(p => (l.plan && String(p.source_key).startsWith(`${l.plan}:`)) || (p.kind === l.kind && l.source !== 'task' && fulfils(p, { title: v.title, contactName: v.contact_name, contactPhone: v.contact_phone, caseRef: v.case_ref })))
        if (!item) continue
        open.splice(open.indexOf(item), 1)
        q.run(`UPDATE daily_plan_items SET status = 'Done', done_entry_id = ?, done_at = ?, updated_at = ? WHERE id = ?`, id, at, nowIso(), item.id)
        q.run(`UPDATE daily_work_entries SET plan_item_id = ? WHERE id = ?`, item.id, id)
      }

      // "Call the numbers waiting" is done when none is waiting any more.
      for (const p of open.filter(x => String(x.source_key).startsWith('numbers:')))
        if (!numbersWaiting(userId).some(n => String(p.source_key).startsWith(`numbers:${n.list}:`)))
          q.run(`UPDATE daily_plan_items SET status = 'Done', done_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), p.id)
      if (numbers.has(userId)) tickNumbers(userId, date)
    }
  })
}

// ----------------------------------------------------------------------------- the next plan

const PLAN_MAX = 100
const numbersWaiting = (userId: number) =>
  q.all<{ list: string; n: number }>(`SELECT COALESCE(list_name,'') AS list, COUNT(*) AS n FROM cold_calls WHERE deleted_at IS NULL AND assigned_to = ? AND status = 'new' GROUP BY COALESCE(list_name,'') ORDER BY COUNT(*) DESC LIMIT 10`, userId)

type Pending = { key: string; kind: WorkKind; item: Partial<Omit<WorkInput, 'kind'>> }

/** Everything this person still has to do by `date`, from the records themselves. */
function pendingFor(userId: number, date: string, lateCases: Row[]): Pending[] {
  const out: Pending[] = []
  const put = (key: string, kind: WorkKind, item: Pending['item']) => out.push({ key: `${key}:${date}`, kind, item })
  for (const l of q.all<Row>(
    `SELECT id, company, contact_name, phone, permanent_ref, lead_no, next_follow_up, next_follow_up_note FROM leads
     WHERE deleted_at IS NULL AND owner_id = ? AND COALESCE(status, 'New') NOT IN (${marks(CLOSED_LEAD_STATUSES)}) AND next_follow_up IS NOT NULL AND next_follow_up <> '' AND next_follow_up <= ?
     ORDER BY next_follow_up, id LIMIT 60`,
    userId, ...CLOSED_LEAD_STATUSES, date,
  )) {
    const name = cut(l.company || l.contact_name || 'Client', 140)
    put(`lead:${l.id}`, 'FOLLOW_UP', { title: `Follow up ${name}`, contactName: name, contactPhone: String(l.phone || ''), caseRef: String(l.permanent_ref || l.lead_no || ''), notes: `Follow-up due ${String(l.next_follow_up).slice(0, 10)}${l.next_follow_up_note ? `: ${l.next_follow_up_note}` : ''}` })
  }
  for (const c of q.all<Row>(`SELECT id, full_name, phone, callback_at, callback_notes FROM cold_calls WHERE deleted_at IS NULL AND assigned_to = ? AND status IN ('callback','follow_up') AND callback_at IS NOT NULL AND callback_at <> '' AND callback_at <= ? ORDER BY callback_at, id LIMIT 60`, userId, `${date}T23:59`)) {
    put(`cold:${c.id}`, 'CALL', { title: `Call back ${c.full_name || 'prospect'}`, contactName: String(c.full_name || 'Prospect'), contactPhone: String(c.phone || ''), notes: String(c.callback_notes || `Call back asked for ${String(c.callback_at).replace('T', ' ').slice(0, 16)}`) })
  }
  for (const e of q.all<Row>(`SELECT id, contact_name, contact_phone, last_message FROM enquiry_threads WHERE assigned_to = ? AND status <> 'Closed' AND waiting_since IS NOT NULL ORDER BY waiting_since, id LIMIT 30`, userId)) {
    put(`enq:${e.id}`, 'ENQUIRY', { title: `Answer ${e.contact_name || 'the visitor'}`, contactName: String(e.contact_name || ''), contactPhone: String(e.contact_phone || ''), notes: cut(e.last_message, 200) })
  }
  const tasks = q.all<Row>(`SELECT id, title, description, due_date, assignee_id, created_by, link_entity, link_id, link_label FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done' AND (due_date IS NULL OR due_date = '' OR due_date <= ?) ORDER BY CASE WHEN due_date IS NULL OR due_date = '' THEN 1 ELSE 0 END, due_date, id LIMIT 30`, userId, date)
  const about = taskDetails(tasks)
  for (const t of tasks) {
    const d = about.get(Number(t.id))!
    put(`task:${t.id}`, 'OTHER', { title: cut(t.title || 'Task', 160), notes: [t.due_date ? `Task due ${String(t.due_date).slice(0, 10)}` : 'Open task', d.client, d.ref, cut(t.description, 200), d.givenBy && `Given by ${d.givenBy}`].filter(Boolean).join(' · ') })
  }
  // The coordinator moves a case on; until there is one, whoever opened it does.
  for (const c of lateCases.filter(x => Number(x.operations_manager_id || x.created_by_user_id) === userId).slice(0, 20)) {
    const name = cut(safeJson<Row>(c.main_applicant_json, {}).fullName || 'Client', 140)
    put(`case:${c.id}`, 'OTHER', { title: `Case ${c.permanent_ref || c.ref_id} · ${name}`, contactName: name, caseRef: String(c.permanent_ref || c.ref_id), notes: `${NEXT_STEP[c.pipeline_stage] ?? 'Move the case on'}. Waiting ${Math.floor(waiting(c).hours / 24)} days.` })
  }
  for (const n of numbersWaiting(userId)) put(`numbers:${n.list}`, 'CALL', { title: cut(`Call the numbers waiting${n.list ? ` on “${n.list}”` : ''}`, 160), notes: `${n.n} not called yet` })
  return out
}

/** Puts what is still open into these people's plan for `date`, and takes out what has been done since. Returns how much was added. */
export function fillPlan(people: Person[], date = nextWorkDate()): Map<number, number> {
  const today = todayStr()
  const added = new Map<number, number>()
  if (!people.length || date <= today) return added
  const lateCases = q
    .all<Row>(`SELECT id, ref_id, permanent_ref, created_by_user_id, operations_manager_id, pipeline_stage, stage_history_json, main_applicant_json, created_at, updated_at FROM case_logins WHERE deleted_at IS NULL AND COALESCE(pipeline_stage,'') NOT IN ('11_COMMISSION','12_CLIENT_CARE') ORDER BY id`)
    .filter(c => waiting(c).late)
  for (const person of people) {
    const id = Number(person.id)
    tx(() => {
      const left = pendingFor(id, date, lateCases)
      // Written in a plan by the person and not done. The last days too, in case nobody was here to move it.
      const from = addDays(today, -3)
      const planned = q.all<Row>(`SELECT * FROM daily_plan_items WHERE deleted_at IS NULL AND user_id = ? AND plan_date <= ? AND plan_date >= ? ORDER BY plan_date, id`, id, today, from)
      const worked = q.all<Row>(`SELECT * FROM daily_work_entries WHERE deleted_at IS NULL AND user_id = ? AND work_date <= ? AND work_date > ?`, id, today, from)
      const about = (p: Row, x: Row) => x.kind === p.kind && fulfils(p, { title: x.title, contactName: x.contact_name, contactPhone: x.contact_phone, company: x.company, caseRef: x.case_ref })
      const undone = planned.filter(
        p =>
          p.status !== 'Done' && !p.miss_reason && /^(plan:|$)/.test(String(p.source_key ?? '')) &&
          // Planned again or done on a later day: that is where it goes on.
          !planned.some(x => x.plan_date > p.plan_date && about(p, x)) && !worked.some(x => x.work_date > p.plan_date && about(p, x)),
      )
      // Of a number, only what is missing: 9 calls when 31 of 40 are made.
      const missing = new Map([...new Set(undone.filter(p => Number(p.qty)).map(p => String(p.plan_date)))].flatMap(d => [...leftOfNumbers(id, d)]))
      const carried: Pending[] = undone.map(p => ({ key: `plan:${p.id}`, kind: p.kind, item: { title: p.title, contactName: p.contact_name, contactPhone: p.contact_phone, company: p.company, caseRef: p.case_ref, notes: p.notes, qty: missing.get(Number(p.id)) } }))
      const wanted = new Map([...carried, ...left].map(p => [p.key, p]))

      const have = q.all<Row>(`SELECT * FROM daily_plan_items WHERE user_id = ? AND plan_date = ? AND status <> 'Done'`, id, date)
      const live = have.filter(p => !p.deleted_at)
      for (const p of [...live]) {
        const now = p.source_key ? wanted.get(String(p.source_key)) : undefined
        if (now) {
          if (String(now.item.notes ?? '') !== String(p.notes ?? '') || (now.item.qty ?? 0) !== Number(p.qty)) q.run(`UPDATE daily_plan_items SET notes = ?, qty = ?, updated_at = ? WHERE id = ?`, String(now.item.notes ?? ''), now.item.qty ?? 0, nowIso(), p.id)
        } else if (p.source_key) {
          // Done since it was put here. An item of an earlier day goes only when that one is really done.
          const origin = /^plan:(\d+)$/.exec(String(p.source_key))?.[1]
          if (origin && q.val<string>(`SELECT status FROM daily_plan_items WHERE id = ?`, Number(origin)) !== 'Done') continue
          q.run(`DELETE FROM daily_plan_items WHERE id = ?`, p.id)
          live.splice(live.indexOf(p), 1)
        }
      }
      const keys = new Set(have.map(p => String(p.source_key)))
      const phones = new Set(live.map(p => digits(p.contact_phone)).filter(p => p.length >= 7))
      const titles = new Set(live.map(p => `${p.kind}|${norm(p.contact_name || p.title)}`))
      let n = 0
      for (const p of wanted.values()) {
        const phone = digits(p.item.contactPhone)
        const title = `${p.kind}|${norm(p.item.contactName || p.item.title)}`
        if (live.length + n >= PLAN_MAX || keys.has(p.key) || (phone.length >= 7 && phones.has(phone)) || titles.has(title)) continue
        if (!insertPlanItem(person, date, p.kind, p.item, p.key)) continue
        if (phone.length >= 7) phones.add(phone)
        titles.add(title)
        n++
      }
      added.set(id, n)
    })
  }
  return added
}

// ----------------------------------------------------------------------------- the daily report

export interface DayReport {
  calls: number
  followUps: number
  enquiries: number
  casesProgressed: number
  tasksDone: number
  /** What was done, and what is planned next, ready to read. */
  summary: string
  plan: string
}

const GROUPS: Array<[WorkKind, string]> = [['CALL', 'Calls'], ['FOLLOW_UP', 'Follow-ups'], ['ENQUIRY', 'Leads and enquiries'], ['LOGIN', 'Cases and bank submissions'], ['BANK', 'Bank work'], ['DOCS', 'Documents'], ['MEETING', 'Meetings'], ['VISIT', 'Visits'], ['B2B', 'Partner work'], ['OTHER', 'Other work']]

/**
 * The day in numbers and words, from the lines of daily work: the automatic ones and the ones the person wrote. Managers
 * who may not see the calling lists read it too, so it never names a number of a list.
 */
export function reportOfDay(userId: number, date: string): DayReport {
  const work = listDailyWork(userId, date, NO_CALLS).reverse()
  const sum = (list: typeof work) => list.reduce((n, e) => n + e.qty, 0)
  const counts = systemCounts(userId, date)
  const parts: string[] = []
  for (const [kind, label] of GROUPS) {
    const list = work.filter(e => e.kind === kind)
    if (!list.length) continue
    const lines = [...new Set(list.filter(e => e.source !== 'count').map(e => cut([inWords(e), e.outcome].filter(Boolean).join(': '), 90)))]
    const shown = lines.slice(0, 5).join('; ')
    parts.push(`${label}: ${sum(list)}${shown ? ` (${shown}${lines.length > 5 ? `; and ${lines.length - 5} more` : ''})` : ''}`)
  }
  const plan = listPlan(userId, nextWorkDate(date), undefined, NO_CALLS).filter(p => p.state !== 'done')
  const byPhone = work.filter(e => e.kind !== 'CALL' && (/^Call follow-up/.test(e.title) || e.outcome === 'Phone call'))
  return {
    calls: sum(work.filter(e => e.kind === 'CALL')) + byPhone.length,
    followUps: sum(work.filter(e => e.kind === 'FOLLOW_UP')),
    enquiries: counts.enquiries,
    casesProgressed: new Set(work.filter(e => e.source === 'case' || (e.source === 'record' && e.caseRef)).map(e => norm(e.caseRef))).size,
    tasksDone: counts.tasksDone,
    summary: parts.join('\n').slice(0, 2000),
    plan: [...new Set(plan.map(p => cut(inWords(p), 120)))].slice(0, 25).join('\n').slice(0, 2000),
  }
}

/**
 * Keeps the person's Daily Work Report of this day. The numbers always follow the records. The words are filled in for
 * them until they write their own, and a report that was sent or reviewed is not touched.
 */
function saveReport(person: Person, date: string): DayReport {
  const id = Number(person.id)
  const r = reportOfDay(id, date)
  const closed = safeJson<Row>(q.val<string>(`SELECT value FROM settings WHERE key = ?`, `daily_close:${date}:${id}`) ?? '{}', {})
  const words = { outcomes: String(closed.summaryToday || r.summary), next: String(closed.planTomorrow || r.plan) }
  const emp = q.get<Row>(`SELECT id, manager_id FROM employees WHERE user_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, id)
  if (!emp) return r
  const find = () => q.get<Row>(`SELECT * FROM daily_reports WHERE deleted_at IS NULL AND report_date = ? AND (user_id = ? OR employee_id = ?) ORDER BY id LIMIT 1`, date, id, emp.id)
  let row = find()
  if (!row) {
    // Nothing done and nothing written: no empty report. Two servers must not both start one.
    const job = `daily-report:${id}`
    if (!(r.summary || closed.summaryToday) || !claimDailyJob(job, date)) return r
    try {
      createRecord(getDef('daily_reports'), { employee_id: emp.id, user_id: id, report_date: date, status: 'Draft' }, SYSTEM_CTX)
    } catch (err) {
      releaseDailyJob(job, date)
      throw err
    }
    row = find()!
  }
  if (row.status !== 'Draft') return r
  const own = row.updated_by != null || row.created_by != null
  const text = (old: unknown, now: string) => (own && String(old ?? '').trim() ? String(old) : now)
  const next = [r.calls, r.tasksDone, r.casesProgressed, text(row.outcomes_narrative, words.outcomes), text(row.next_day_priorities, words.next)]
  const old = [row.sys_calls_count, row.sys_tasks_completed, row.sys_cases_progressed, row.outcomes_narrative ?? '', row.next_day_priorities ?? '']
  if (next.some((v, i) => String(v) !== String(old[i] ?? '')))
    q.run(`UPDATE daily_reports SET sys_calls_count = ?, sys_tasks_completed = ?, sys_cases_progressed = ?, outcomes_narrative = ?, next_day_priorities = ?, updated_at = ? WHERE id = ?`, ...next, nowIso(), row.id)
  return r
}

/** Somebody checks out or closes the day: the work is written down, the rest is planned and the report is kept. Never stands in the way of the check-out. */
export function closeDay(person: Person, date: string): DayReport | null {
  try {
    syncDayWork([person.id], date)
    fillPlan([person], nextWorkDate(date))
    return saveReport(person, date)
  } catch (err) {
    console.error('[day-sync] close day', person.id, err instanceof Error ? err.message : err)
    return null
  }
}

// ----------------------------------------------------------------------------- everyone, by itself

const EVERY = 10 * 60_000
const last = new WeakMap<object, number>()

/**
 * For every active member of staff, every ten minutes: the work so far. From an hour before the office closes until
 * midnight the open work also goes into the next plan and the report is kept, whether or not anyone checks out.
 */
export function syncEveryonesDay(now = new Date(), force = false): void {
  if (!force && now.getTime() - (last.get(currentDb()) ?? 0) < EVERY) return
  last.set(currentDb(), now.getTime())
  const people = activeStaff()
  const ids = people.map(p => Number(p.id))
  const { dateStr: date, minutesOfDay } = getDubaiTimeParts(now)
  // The last minutes before midnight.
  const late = minutesOfDay < 60 ? addDays(date, -1) : ''
  if (late) syncDayWork(ids, late)
  syncDayWork(ids, date)
  const end = getDutyScheduleForDate(now, loadSettings()).end ?? '18:00'
  const evening = minutesOfDay >= Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5)) - 60
  if (evening) fillPlan(people, nextWorkDate(date))
  if (!evening && !late) return
  for (const p of people) {
    try {
      saveReport(p, late || date)
    } catch (err) {
      console.error('[day-sync] report', p.id, err instanceof Error ? err.message : err)
    }
  }
}
