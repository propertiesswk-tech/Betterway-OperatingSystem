// A mortgage case is kept in two places under one reference: the card on All Mortgage Cases (`mortgage_cases`) and
// the application file (`case_logins`) that Mortgage Applications, Client Documents, the follow-up lists and the
// phone apps read. The step-by-step form always made both. A case added on the board, from a lead or from a sheet made
// only the card, so it was missing everywhere else. Here such a case gets its file, and the file follows the card.
import { loadUser, type SessionUser } from '../auth'
import { currentDb, q, tx } from '../db'
import { can, canAccessCaseLoginRow, collectExistingPermanentRefs, getDef, getRecord, MASK, SYSTEM_CTX, type Ctx, type Rec } from '../engine'
import { pingEntityChange } from '../lib/live-data'
import { generatePermanentRef } from '../../shared/permanent-ref'
import { nowIso, safeJson } from '../util'
import { createCaseLoginRecord, resolveDeskUserByRole } from './case-logins'
import { getCaseLoginScope } from '../../shared/bw-staff-access'
import { findPipelineStageDef } from '../../shared/mortgage/workflow'

type Row = Record<string, any>

/** Card field → field of the file. */
const APPLICANT: Record<string, string> = {
  client_name: 'fullName', residency: 'residency', employment_profile: 'employmentType', assessed_income_aed: 'monthlyIncomeAed',
}
const PROPERTY: Record<string, string> = {
  property_type: 'propertyType', transaction_type: 'transactionType', property_value_aed: 'propertyValueAed', loan_amount_aed: 'requestedLoanAed',
  tenor_years: 'tenureYears', is_first_home: 'isFirstHome', is_off_plan: 'isOffPlan',
}
const PEOPLE: Record<string, string> = { team_manager_id: 'team_manager_user_id', ops_manager_id: 'operations_manager_id' }

const refsOf = (rec: Row): string[] => [...new Set([rec.case_no, rec.permanent_ref].map(r => String(r ?? '').trim().toUpperCase()).filter(Boolean))]

function fileOf(refs: string[]): Row | undefined {
  const marks = refs.map(() => '?').join(',')
  return q.get<Row>(
    `SELECT * FROM case_logins WHERE upper(ref_id) IN (${marks}) OR upper(permanent_ref) IN (${marks}) ORDER BY CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END, id LIMIT 1`,
    ...refs, ...refs,
  )
}

/** The oldest other card with the same reference. Only cards from before December 2026 can share one. */
function twinOf(rec: Row): number | null {
  const refs = refsOf(rec)
  const marks = refs.map(() => '?').join(',')
  return q.val<number>(
    `SELECT MIN(id) FROM mortgage_cases WHERE id <> ? AND deleted_at IS NULL AND (upper(case_no) IN (${marks}) OR upper(permanent_ref) IN (${marks}))`,
    rec.id, ...refs, ...refs,
  ) ?? null
}

/** The person the case belongs to: its advisor, else whoever added it, else the team manager. */
function holderOf(rec: Row): { id: number; name: string; role: string } | null {
  for (const id of [rec.advisor_id, rec.created_by, resolveDeskUserByRole('TEAM_MANAGER')?.id, resolveDeskUserByRole('OWNER')?.id]) {
    const u = id ? q.get<Row>(`SELECT u.id, u.name, r.name AS role FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.party_id IS NULL`, Number(id)) : undefined
    if (u) return { id: Number(u.id), name: String(u.name), role: String(u.role || 'ADVISOR') }
  }
  return null
}

/** A Team Manager who added the case for somebody else stays its manager. */
const managerWhoAdded = (rec: Row): number | null =>
  q.val<number>(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'TEAM_MANAGER' AND u.active = 1 AND u.deleted_at IS NULL`, Number(rec.created_by) || 0) ?? null

/** Phone and e-mail of the client or lead chosen on the card, only when `reader` may open that record and see them. */
function contactOf(rec: Row, reader: SessionUser | null): { phone: string; email: string } {
  const out = { phone: '', email: '' }
  if (!reader) return out
  for (const [entity, id] of [['parties', rec.party_id], ['leads', rec.lead_id]] as const) {
    if (!id) continue
    try {
      const r = getRecord(getDef(entity), Number(id), { user: reader }, { children: false })
      for (const k of ['phone', 'email'] as const) if (!out[k] && r[k] && r[k] !== MASK) out[k] = String(r[k])
    } catch {
      /* not theirs to open: the file stays without it */
    }
  }
  return out
}

const nameOf = (table: 'communities' | 'banks' | 'partner_agencies' | 'apl_projects', id: unknown): string =>
  id ? String(q.val<string>(`SELECT name FROM ${table} WHERE id = ?`, Number(id)) ?? '') : ''

/**
 * Opens the file of a case that is on the board and has none. `quiet` tells nobody and leaves the lead alone, for
 * sheets and for cases that were added before.
 */
function openFile(rec: Row, by: SessionUser | null, quiet: boolean): boolean {
  const refs = refsOf(rec)
  if (!refs.length) return false
  const file = fileOf(refs)
  if (file && !file.deleted_at) return false
  if (file) {
    // Deleted and opened again under the same reference.
    q.run(`UPDATE case_logins SET deleted_at = NULL WHERE id = ?`, file.id)
    writeFile(file, rec, null, by)
    return true
  }
  const holder = holderOf(rec)
  if (!holder) return false
  const contact = contactOf(rec, by ?? loadUser(Number(rec.created_by || rec.advisor_id || 0)))
  const pick = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([from, to]) => [to, rec[from] ?? undefined]))
  const community = rec.community_id ? q.get<Row>(`SELECT name, emirate FROM communities WHERE id = ?`, Number(rec.community_id)) : undefined
  tx(() => {
    const { row } = createCaseLoginRecord({
      actorUserId: holder.id,
      actorName: holder.name,
      actorRole: holder.role,
      teamManagerUserId: rec.team_manager_id ?? managerWhoAdded(rec),
      sourceLeadId: rec.lead_id ?? null,
      leadChannel: rec.lead_id ? (q.val<string>(`SELECT source FROM leads WHERE id = ?`, Number(rec.lead_id)) ?? undefined) : undefined,
      pipelineStage: findPipelineStageDef(rec.stage).code,
      propertyDetails: {
        ...pick(PROPERTY), emirate: community?.emirate, community: community?.name,
        projectOrBuilding: nameOf('apl_projects', rec.apl_project_id), preferredBanks: [nameOf('banks', rec.bank_id)],
      },
      mainApplicant: { ...pick(APPLICANT), phone: contact.phone, email: contact.email, workEmail: contact.email },
      coApplicants: String(rec.co_borrower_name ?? '').split(',').map(n => ({ fullName: n.trim() })).filter(c => c.fullName),
      // Shown to staff only. The partner's own page stays as it is.
      referral: { referredBy: nameOf('partner_agencies', rec.partner_agency_id) },
      internalStaffNote: String(rec.notes ?? '').trim() || undefined,
      boardCase: { ref: refs[0]!, openedAt: Number.isNaN(Date.parse(String(rec.created_at))) ? nowIso() : String(rec.created_at), openedBy: by?.id ?? null, coordinatorUserId: rec.ops_manager_id ?? null, quiet },
    })
    // The same two people on the card, so the case is also under their My Cases.
    q.run(
      `UPDATE mortgage_cases SET team_manager_id = COALESCE(team_manager_id, ?), ops_manager_id = COALESCE(ops_manager_id, ?) WHERE id = ?`,
      row.team_manager_user_id, row.operations_manager_id, rec.id,
    )
  })
  return true
}

/** Carries what changed on the card (all of it without `old`) into the file. Papers, banks and e-mails are only there. */
function writeFile(file: Row, rec: Row, old: Row | null, by: SessionUser | null): void {
  const changed = (f: string) => (old ? String(old[f] ?? '') !== String(rec[f] ?? '') : rec[f] !== null && rec[f] !== undefined)
  const now = nowIso()
  const set: Record<string, unknown> = {}
  const main = safeJson<Row>(file.main_applicant_json, {})
  const property = safeJson<Row>(file.property_details_json, {})
  for (const [f, to] of Object.entries(APPLICANT)) if (changed(f)) set.main_applicant_json = main[to] = rec[f]
  for (const [f, to] of Object.entries(PROPERTY)) if (changed(f)) set.property_details_json = property[to] = rec[f]
  if (changed('community_id')) set.property_details_json = property.community = nameOf('communities', rec.community_id) || 'To be confirmed'
  if ((changed('party_id') || changed('lead_id')) && (!main.phone || !main.email)) {
    const contact = contactOf(rec, by)
    if (!main.phone && contact.phone) set.main_applicant_json = main.phone = contact.phone
    if (!main.email && contact.email) set.main_applicant_json = main.email = main.workEmail = contact.email
  }
  if ('main_applicant_json' in set) set.main_applicant_json = JSON.stringify(main)
  if ('property_details_json' in set) {
    const value = Number(property.propertyValueAed) || 0
    property.ltvPct = value > 0 ? Math.round(((Number(property.requestedLoanAed) || 0) / value) * 100) : 0
    set.property_details_json = JSON.stringify(property)
  }
  for (const [f, to] of Object.entries(PEOPLE)) if (changed(f)) set[to] = rec[f] ?? null
  if (changed('advisor_id')) {
    const holder = holderOf(rec)
    if (holder) Object.assign(set, { created_by_user_id: holder.id, created_by_name: holder.name, created_by_role: holder.role })
  }
  const stage = findPipelineStageDef(rec.stage).code
  if (changed('stage') && stage !== file.pipeline_stage) {
    set.pipeline_stage = stage
    set.stage_history_json = JSON.stringify([
      ...safeJson<Row[]>(file.stage_history_json, []),
      { stage, updatedAt: now, updatedBy: by?.name ?? 'Betterway OS', note: 'Changed on All Mortgage Cases' },
    ])
  }
  const cols = Object.keys(set)
  if (cols.length) q.run(`UPDATE case_logins SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...cols.map(c => set[c]), now, file.id)
}

/** Why the file of a card could not be opened the last time, for each database. */
const faults = new WeakMap<object, Map<number, string>>()

// A fault here never loses the case that was just saved: it is written to the log, and the hourly check opens the file.
function guarded(rec: Row, work: () => void): void {
  const known = faults.get(currentDb()) ?? new Map<number, string>()
  faults.set(currentDb(), known)
  try {
    work()
    known.delete(Number(rec.id))
  } catch (err) {
    known.set(Number(rec.id), String(err instanceof Error ? err.message : err).slice(0, 160))
    console.error(`[board-cases] file of case ${rec.id} (${refsOf(rec)[0] ?? 'no reference'}):`, err instanceof Error ? err.message : err)
  }
}

export function boardCaseOpened(rec: Rec, ctx: Ctx): void {
  // A sheet with many rows is one step in the database: its files are opened after it, a few at a time.
  if (ctx.many) setTimeout(() => void openMissingCaseFiles().catch(() => {}), 0)
  else guarded(rec, () => openFile(getRecord(getDef('mortgage_cases'), Number(rec.id), SYSTEM_CTX, { children: false }), ctx.user, false))
}

export function boardCaseChanged(rec: Rec, old: Rec, by: SessionUser | null): void {
  guarded(rec, () => {
    const file = refsOf(rec).length ? fileOf(refsOf(rec)) : undefined
    const twin = file ? twinOf(rec) : null
    // Of two cards with one reference, the file is the first one's.
    if (file && !file.deleted_at && !(twin && twin < Number(rec.id))) writeFile(file, rec, old, by)
  })
}

/** A deleted case takes its file along, unless there is work in it: papers, a bank, an e-mail or a client who signed in. */
export function boardCaseDeleted(rec: Rec): void {
  const refs = refsOf(rec)
  const file = refs.length ? fileOf(refs) : undefined
  if (!file || file.deleted_at || file.portal_activated) return
  if ([file.bank_logins_json, file.bank_mail_thread_json, file.bank_doc_requests_json].some(j => safeJson<unknown[]>(j, []).length)) return
  if (q.val<number>(`SELECT 1 FROM case_login_documents WHERE case_login_id = ? AND (storage_path IS NOT NULL OR status <> 'pending') LIMIT 1`, file.id)) return
  if (twinOf(rec)) return
  q.run(`UPDATE case_logins SET deleted_at = ? WHERE id = ?`, nowIso(), file.id)
}

const running = new WeakMap<object, Promise<number>>()
/**
 * Opens the files of all cases on the board that have none; does nothing twice. Run after the start, every hour, and
 * whenever somebody opens Mortgage Applications, so that no case waits for a timer.
 */
export function openMissingCaseFiles(): Promise<number> {
  const db = currentDb()
  const now = running.get(db)
  if (now) return now
  const job = openMissing().finally(() => running.delete(db))
  running.set(db, job)
  return job
}

async function openMissing(): Promise<number> {
  let opened = 0
  const have = new Set(q.all<Row>(`SELECT ref_id AS case_no, permanent_ref FROM case_logins WHERE deleted_at IS NULL`).flatMap(refsOf))
  const missing = q
    .all<Row>(`SELECT id, case_no, permanent_ref FROM mortgage_cases WHERE deleted_at IS NULL ORDER BY id`)
    .filter(c => !refsOf(c).some(r => have.has(r)))
  for (const c of missing) {
    guarded(c, () => {
      if (!refsOf(c).length) {
        const ref = generatePermanentRef(undefined, collectExistingPermanentRefs(), 'BW-REF')
        q.run(`UPDATE mortgage_cases SET case_no = ?, permanent_ref = ? WHERE id = ?`, ref, ref, c.id)
      }
      if (!openFile(getRecord(getDef('mortgage_cases'), Number(c.id), SYSTEM_CTX, { children: false }), null, true)) throw new Error('Nobody is named on the case')
      opened++
    })
    // Leave the server free for people in between.
    await new Promise(r => setImmediate(r))
  }
  if (opened) {
    pingEntityChange('case_logins', 'create')
    console.log(`[board-cases] opened the application file of ${opened} cases that were only on All Mortgage Cases`)
  }
  return opened
}

export interface OnlyOnBoard {
  ref: string
  /** Whose case it is, when the file exists and this person may not open it. */
  holder: string
  /** Why the file could not be made, when there is none. */
  fault: string
}

/** The cases this person sees on All Mortgage Cases and not on Mortgage Applications, with the reason. */
export function casesOnlyOnBoard(user: SessionUser): OnlyOnBoard[] {
  if (!can(user, 'mortgage', 'view')) return []
  const all = getCaseLoginScope(user) !== 'CREATOR_ONLY'
  const files = new Map<string, Row>()
  for (const f of q.all<Row>(`SELECT ref_id, permanent_ref, created_by_user_id, created_by_name, team_manager_user_id, operations_manager_id FROM case_logins WHERE deleted_at IS NULL`))
    for (const ref of refsOf({ case_no: f.ref_id, permanent_ref: f.permanent_ref })) files.set(ref, f)
  const out: OnlyOnBoard[] = []
  for (const c of q.all<Row>(`SELECT id, case_no, permanent_ref, advisor_id, team_manager_id, ops_manager_id, created_by FROM mortgage_cases WHERE deleted_at IS NULL ORDER BY id DESC`)) {
    if (!all && ![c.advisor_id, c.team_manager_id, c.ops_manager_id, c.created_by].some(id => Number(id) === Number(user.id))) continue
    const file = refsOf(c).map(r => files.get(r)).find(Boolean)
    if (file && canAccessCaseLoginRow(file, user)) continue
    out.push({ ref: refsOf(c)[0] ?? `#${c.id}`, holder: file ? String(file.created_by_name) : '', fault: file ? '' : (faults.get(currentDb())?.get(Number(c.id)) ?? 'not tried yet') })
  }
  return out
}
