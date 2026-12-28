import { AI_ADMIN_ENTITIES, AI_ADMIN_ROLES, RESTRICTED_HR_PII_ENTITIES } from '../shared/entity-access'
import { onPg, db, q, qi, tx, currentDb, inDemo, type Row } from './db'
import { config } from './config'
import { ENTITIES } from '../shared/entities'
import { recordTitle, optValue, type EntityDef, type FieldDef, type Action } from '../shared/types'
import {
  bad,
  conflict,
  forbidden,
  fromCents,
  nowIso,
  nowLocal,
  notFound,
  safeJson,
  todayStr,
  toCents,
  HttpError,
  clamp,
} from './util'
import { getSetting } from './settings'
import { pingEntityChange } from './lib/live-data'
import {
  canAccessDocumentTemplates,
  canViewEmployeeRecords,
  getCaseLoginScope,
  isOwnerBwUser,
  ownCasesOnly,
  ownLeadsOnly,
  resolveBwRole,
  type BwAccessUser,
} from '../shared/bw-staff-access'
import {
  hashPassword,
  revokeOtherSessions,
  validatePasswordStrength,
  type Perms,
  type SessionUser,
} from './auth'
import { generatePermanentRef, normalizePermanentRef } from '../shared/permanent-ref'
import { identityOf, spreadIdentity } from './lib/staff-identity'

export type { Perms, SessionUser }

export interface Ctx {
  user: SessionUser | null
  ip?: string
  system?: boolean
  auditReason?: string
  recycleBin?: boolean
  /** One of many rows saved together, such as a file import: people get one notice, not one for each row. */
  many?: boolean
  after?: (() => void)[]
}
export const SYSTEM_CTX: Ctx = { user: null, system: true }

export type Rec = Record<string, any>

// ------------------------------------------------------------------ extensible hooks & post-commit callbacks
export interface HookArgs {
  def: EntityDef
  rec: Rec
  old: Rec | null
  children: Record<string, Rec[]>
  isNew: boolean
  ctx: Ctx
}
export interface DeleteArgs {
  def: EntityDef
  rec: Rec
  ctx: Ctx
}
export interface Hooks {
  tokens?: (rec: Rec) => Record<string, string>
  numberDate?: (rec: Rec) => string
  beforeSave?: (a: HookArgs) => void
  afterSave?: (a: HookArgs) => void
  beforeDelete?: (a: DeleteArgs) => void
  /** The record is really gone now. `beforeDelete` also runs when a deletion is only asked for. */
  afterDelete?: (a: DeleteArgs) => void
}

const hookRegistry = new Map<string, Hooks>()
export function registerEntityHooks(entityKey: string, hooks: Hooks): void {
  hookRegistry.set(entityKey, hooks)
}

interface EngineCallbacks {
  syncWorkQueues?: (entityKey: string, rec: Rec) => void
  runAutomations?: (entityKey: string, event: 'created' | 'updated', rec: Rec, old: Rec | null, diff?: Record<string, [any, any]>) => void
  emitWebhooks?: (event: string, payload: unknown) => void
  emitChange?: (entity: string, module: string, id: number, op: 'create' | 'update' | 'delete') => void
  notifyLeadership?: (title: string, body: string, link: string, kind: string) => void
  /** A lead is being saved with another person on it: whether this user may give it to them. */
  mayGiveLead?: (by: SessionUser, toUserId: number | null) => void
  /** A lead now belongs to another person. */
  leadGiven?: (rec: Rec, fromUserId: number | null, by: SessionUser, many: boolean) => void
  /** Which calling numbers this user may reach (domain/call-scope.ts). */
  callRows?: (user: SessionUser) => { sql: string; args: any[] } | null
  /** The step of a mortgage case was changed on its record. */
  caseMoved?: (rec: Rec, by: SessionUser | null) => void
  /** A card on All Mortgage Cases was added, changed or deleted: its application file goes along (domain/board-cases.ts). */
  caseOpened?: (rec: Rec, ctx: Ctx) => void
  caseChanged?: (rec: Rec, old: Rec, by: SessionUser | null) => void
  caseDeleted?: (rec: Rec) => void
  /** The people whose day this user may open (My Team), themselves included. */
  teamOf?: (user: SessionUser) => number[]
}
let engineCallbacks: EngineCallbacks = {}
export function registerEngineCallbacks(cb: EngineCallbacks): void {
  engineCallbacks = { ...engineCallbacks, ...cb }
}

const IMMUTABLE_ENTITIES = new Set(['audit_events', 'supervisor_access_logs', 'location_access_logs', 'lead_assignment_logs'])

// Built-in core hooks for users (scrypt hashing + pv session revocation on password update)
registerEntityHooks('users', {
  beforeSave({ rec, isNew, ctx }) {
    rec.work_capacity_points ??= 40
    if (rec.password) {
      if (!ctx.system) validatePasswordStrength(String(rec.password))
      rec.password_hash = hashPassword(String(rec.password))
      rec.must_change_password = rec.must_change_password ?? false
      rec.failed_logins = 0
      rec.locked_until = null
      rec.__pwChanged = true
    } else if (isNew) {
      throw bad('Set an initial password for the new user')
    }
    delete rec.password
  },
  afterSave({ rec, old }) {
    if (rec.__pwChanged || (old && old.password_hash && rec.password_hash && old.password_hash !== rec.password_hash)) {
      revokeOtherSessions(rec.id)
    }
    if (old) spreadIdentity('users', rec.id, identityOf('users', rec), identityOf('users', old))
  },
})

// A name, job title or number changed in the staff file or on the business card changes in the other places too.
for (const place of ['employees', 'digital_cards'] as const) {
  registerEntityHooks(place, {
    afterSave({ rec, old }) {
      if (old) spreadIdentity(place, Number(rec.user_id) || null, identityOf(place, rec), identityOf(place, old))
    },
  })
}

export function collectExistingPermanentRefs(): Set<string> {
  const refs = new Set<string>()
  const queries = [
    `SELECT lead_no AS ref FROM leads WHERE lead_no IS NOT NULL`,
    `SELECT permanent_ref AS ref FROM leads WHERE permanent_ref IS NOT NULL`,
    `SELECT ref_id AS ref FROM case_logins WHERE ref_id IS NOT NULL`,
    `SELECT permanent_ref AS ref FROM case_logins WHERE permanent_ref IS NOT NULL`,
    `SELECT case_no AS ref FROM mortgage_cases WHERE case_no IS NOT NULL`,
    `SELECT permanent_ref AS ref FROM mortgage_cases WHERE permanent_ref IS NOT NULL`,
    `SELECT permanent_ref AS ref FROM cold_calls WHERE permanent_ref IS NOT NULL`,
  ]
  for (const sql of queries) {
    try {
      for (const row of q.all<{ ref: string | null }>(sql)) {
        if (row.ref) refs.add(String(row.ref).trim().toUpperCase())
      }
    } catch {
      /* table may not exist yet during early boot */
    }
  }
  return refs
}

// Canonical Permanent Reference Number (BW-REF-YYYY-XXXXXX) lifecycle hooks
registerEntityHooks('leads', {
  beforeSave({ rec, old, isNew, ctx }) {
    // Someone who works on their own leads adds one for themselves.
    if (isNew && !rec.owner_id && ctx.user && !ctx.system && ownLeadsOnly(ctx.user)) rec.owner_id = ctx.user.id
    const to = Number(rec.owner_id) || null
    if (ctx.user && !ctx.system && to !== (Number(old?.owner_id) || null) && to !== Number(ctx.user.id)) engineCallbacks.mayGiveLead?.(ctx.user, to)
    const explicit = normalizePermanentRef(rec.permanent_ref) || normalizePermanentRef(rec.lead_no)
    if (explicit) {
      rec.permanent_ref = explicit
      if (isNew || !rec.lead_no) rec.lead_no = explicit
    } else if (isNew && !rec.lead_no) {
      const minted = generatePermanentRef(undefined, collectExistingPermanentRefs(), 'BW-REF')
      rec.lead_no = minted
      rec.permanent_ref = minted
    } else if (rec.lead_no && !rec.permanent_ref) {
      rec.permanent_ref = String(rec.lead_no).trim().toUpperCase()
    }
  },
  afterSave({ rec, old, ctx }) {
    const by = ctx.user
    const from = Number(old?.owner_id) || null
    if (!by || ctx.system || !rec.owner_id || Number(rec.owner_id) === from) return
    const run = () => engineCallbacks.leadGiven?.(rec, from, by, ctx.many === true)
    if (ctx.after) ctx.after.push(run)
    else run()
  },
})

registerEntityHooks('mortgage_cases', {
  beforeSave({ rec, isNew }) {
    let ref = normalizePermanentRef(rec.permanent_ref) || normalizePermanentRef(rec.case_no)
    if (!ref && rec.lead_id) {
      try {
        const lead = q.get<{ permanent_ref: string | null; lead_no: string | null }>(
          `SELECT permanent_ref, lead_no FROM leads WHERE id = ? AND deleted_at IS NULL`,
          Number(rec.lead_id),
        )
        ref = normalizePermanentRef(lead?.permanent_ref) || normalizePermanentRef(lead?.lead_no)
      } catch {
        /* ignore */
      }
    }
    // A second case of the same client has its own reference, as on the step-by-step form: one reference is one case.
    if (ref && isNew && q.val<number>(`SELECT 1 FROM mortgage_cases WHERE deleted_at IS NULL AND (upper(case_no) = ? OR upper(permanent_ref) = ?) LIMIT 1`, ref, ref)) {
      ref = null
      rec.case_no = rec.permanent_ref = null
    }
    if (ref) {
      rec.permanent_ref = ref
      if (isNew || !rec.case_no) rec.case_no = ref
    } else if (isNew && !rec.case_no) {
      const minted = generatePermanentRef(undefined, collectExistingPermanentRefs(), 'BW-REF')
      rec.case_no = minted
      rec.permanent_ref = minted
    } else if (rec.case_no && !rec.permanent_ref) {
      rec.permanent_ref = String(rec.case_no).trim().toUpperCase()
    }
    if (Number(rec.property_value_aed) > 0 && Number(rec.loan_amount_aed) > 0 && !rec.ltv_pct) {
      rec.ltv_pct = Math.round((Number(rec.loan_amount_aed) / Number(rec.property_value_aed)) * 10000) / 100
    }
  },
  afterSave({ rec, old, isNew, ctx }) {
    const run = () => {
      if (isNew || !old) return engineCallbacks.caseOpened?.(rec, ctx)
      engineCallbacks.caseChanged?.(rec, old, ctx.user)
      if (String(old.stage) !== String(rec.stage)) engineCallbacks.caseMoved?.(rec, ctx.user)
    }
    if (ctx.after) ctx.after.push(run)
    else run()
  },
  afterDelete: ({ rec }) => engineCallbacks.caseDeleted?.(rec),
})

registerEntityHooks('mortgage_proposals', {
  beforeSave({ rec }) {
    let ref = normalizePermanentRef(rec.lead_ref)
    if (!ref && rec.mortgage_case_id) {
      try {
        const mc = q.get<{ permanent_ref: string | null; case_no: string | null }>(
          `SELECT permanent_ref, case_no FROM mortgage_cases WHERE id = ? AND deleted_at IS NULL`,
          Number(rec.mortgage_case_id),
        )
        ref = normalizePermanentRef(mc?.permanent_ref) || normalizePermanentRef(mc?.case_no)
      } catch {
        /* ignore */
      }
    }
    if (!ref && rec.lead_id) {
      try {
        const lead = q.get<{ permanent_ref: string | null; lead_no: string | null }>(
          `SELECT permanent_ref, lead_no FROM leads WHERE id = ? AND deleted_at IS NULL`,
          Number(rec.lead_id),
        )
        ref = normalizePermanentRef(lead?.permanent_ref) || normalizePermanentRef(lead?.lead_no)
      } catch {
        /* ignore */
      }
    }
    if (ref) {
      rec.lead_ref = ref
      if (!rec.lead_id) {
        try {
          const matchedLeadId = q.val<number>(
            `SELECT id FROM leads WHERE (upper(lead_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL LIMIT 1`,
            ref,
            ref,
          )
          if (matchedLeadId) rec.lead_id = matchedLeadId
        } catch {
          /* ignore */
        }
      }
    }
  },
})

const DOWNSTREAM_REF_ENTITIES = [
  'bank_submissions',
  'client_mandates',
  'case_valuations',
  'fol_records',
  'developer_nocs',
  'dld_mortgage_filings',
  'manager_cheques',
  'rate_reset_schedules',
  'deal_withdrawals',
  'agent_commissions',
  'invoices',
  'receipts',
  'custom_invoices',
] as const

for (const entityKey of DOWNSTREAM_REF_ENTITIES) {
  registerEntityHooks(entityKey, {
    beforeSave({ rec }) {
      const normalized = normalizePermanentRef(rec.permanent_ref)
      if (normalized) {
        rec.permanent_ref = normalized
        return
      }
      if (rec.mortgage_case_id) {
        try {
          const mc = q.get<{ permanent_ref: string | null; case_no: string | null }>(
            `SELECT permanent_ref, case_no FROM mortgage_cases WHERE id = ? AND deleted_at IS NULL`,
            Number(rec.mortgage_case_id),
          )
          const inherited = normalizePermanentRef(mc?.permanent_ref) || normalizePermanentRef(mc?.case_no) || mc?.case_no || null
          if (inherited) rec.permanent_ref = inherited
        } catch {
          /* ignore */
        }
      }
    },
  })
}

export function hooksFor(key: string): Hooks {
  const base = hookRegistry.get(key) ?? {}
  return {
    ...base,
    beforeDelete(a: DeleteArgs) {
      if (IMMUTABLE_ENTITIES.has(key)) {
        throw bad(`${a.def.label} records are immutable audit logs and cannot be deleted`)
      }
      if (key === 'compliance_cases' && a.rec.legal_hold) {
        throw bad('Cannot delete a compliance case while Legal Hold is active')
      }
      base.beforeDelete?.(a)
    },
  }
}

// ------------------------------------------------------------------ permissions
export function can(user: SessionUser | null, module: string, action: Action): boolean {
  if (!user) return false
  if (String(user.email || '').trim().toLowerCase() === config.demo.email && !inDemo()) return false
  const p = user.permissions
  if (module === 'ai' && user.party_id) return false
  if (p === '*') return true
  if (p && typeof p === 'object') {
    const m = p[module]
    if (m && (m.includes('*') || m.includes(action))) return true
  }
  return false
}

export function assertCan(ctx: Ctx, module: string, action: Action) {
  if (ctx.system) return
  if (!can(ctx.user, module, action)) throw forbidden(`You do not have ${action} access to ${module}`)
}

const SCOPE: Record<string, string> = {
  mortgage_cases: 'party_id',
  invoices: 'party_id',
  quotations: 'customer_id',
  receipts: 'party_id',
  parties: 'id',
  tickets: 'customer_id',
  contracts: 'party_id',
  client_mandates: 'party_id',
}

// ------------------------------------------------------------------ NON-OVERRIDABLE SECURITY GUARDS

const DUAL_OWNER_KINDS = new Set(['DELETE_PURGE', 'PAYOUT_RELEASE', 'OWNER_WITHDRAWAL', 'delete_bin_requests', 'payout_requests'])
const DUAL_OWNER_TABLES = new Set(['delete_bin_requests', 'recycle_bin_requests', 'payout_requests'])

function resolveActorNumericId(actor: SessionUser | BwAccessUser | null | undefined): number | null {
  if (!actor) return null
  if (typeof actor.id === 'number' && Number.isInteger(actor.id) && actor.id > 0) return actor.id
  const cleanId = typeof actor.id === 'string' && /^\d+$/.test(actor.id) ? Number(actor.id) : null
  if (cleanId) return cleanId
  const email = String(actor.email || '').trim().toLowerCase()
  if (email) {
    try {
      const id = q.val<number>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL LIMIT 1`, email)
      if (id) return Number(id)
    } catch {
      /* ignore when called outside DB context */
    }
  }
  return null
}

function resolveActorIdentitySet(actor: SessionUser | BwAccessUser | null | undefined): Set<string> {
  const ids = new Set<string>()
  if (!actor) return ids
  if (actor.id !== undefined && actor.id !== null && String(actor.id) !== '') ids.add(String(actor.id))
  const numId = resolveActorNumericId(actor)
  if (numId !== null) ids.add(String(numId))
  return ids
}

export interface CreateOwnerApprovalInput {
  approvalKind: string
  referenceTable: string
  referenceId: string | number
  title: string
  summary?: string
  amountAed?: number
  requestedBy: number
}

export function requiresDualOwnerApproval(approvalKind: string, referenceTable: string): boolean {
  return (
    DUAL_OWNER_KINDS.has(String(approvalKind || '').trim()) ||
    DUAL_OWNER_TABLES.has(String(referenceTable || '').trim())
  )
}

export function createOwnerApproval(input: CreateOwnerApprovalInput): Row {
  const dual = requiresDualOwnerApproval(input.approvalKind, input.referenceTable)
  const mode = dual ? '2_OF_2' : '1_OF_2'
  const refIdStr = String(input.referenceId)
  const now = nowIso()

  const existingOpen = q.get<Row>(
    `SELECT * FROM owner_approvals
     WHERE approval_kind = ? AND reference_table = ? AND reference_id = ? AND status IN ('PENDING', 'OWNER_1_APPROVED')
     ORDER BY id DESC LIMIT 1`,
    input.approvalKind,
    input.referenceTable,
    refIdStr,
  )
  if (existingOpen) return existingOpen

  const id = q.insert(
    `INSERT INTO owner_approvals(
       approval_kind, approval_mode, requires_dual_owner, reference_table, reference_id,
       title, summary, amount_aed, requested_by, status, created_at, updated_at
     ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    input.approvalKind,
    mode,
    dual ? 1 : 0,
    input.referenceTable,
    refIdStr,
    input.title,
    input.summary ?? '',
    Number(input.amountAed ?? 0),
    input.requestedBy,
    'PENDING',
    now,
    now,
  )
  return q.get<Row>(`SELECT * FROM owner_approvals WHERE id = ?`, id)!
}

/**
 * Non-overridable 2-of-2 Dual-Owner quorum for `delete_bin_requests` (`recycle_bin_requests`) and `payout_requests`
 * (`PENDING` -> `OWNER_1_APPROVED` -> `APPROVED`; same Co-Owner cannot approve twice -> 409),
 * and 1-of-2 Owner sign-off for standard operational/website/master approvals.
 */
export function decideDualOwnerApproval(
  approvalId: number | string,
  actor: SessionUser | BwAccessUser | null | undefined,
  decision: 'APPROVED' | 'REJECTED' | 'approve' | 'reject',
  note = '',
): Row {
  if (!isOwnerBwUser(actor)) {
    throw forbidden('Only Co-Owners may decide owner approvals')
  }
  const actorId = resolveActorNumericId(actor)
  if (!actorId) throw forbidden('Authenticated Owner user ID is required')

  const normalized =
    String(decision).toUpperCase() === 'REJECTED' || String(decision).toLowerCase() === 'reject'
      ? 'REJECTED'
      : 'APPROVED'
  const numericApprovalId = Number(approvalId)
  if (!Number.isInteger(numericApprovalId) || numericApprovalId <= 0) {
    throw bad('Invalid approval ID')
  }

  return tx(() => {
    const existing = q.get<Row>(`SELECT * FROM owner_approvals WHERE id = ?`, numericApprovalId)
    if (!existing) throw notFound('Owner approval record not found')
    if (existing.status === 'APPROVED' || existing.status === 'REJECTED') {
      throw conflict(`Approval already finalized (${existing.status})`)
    }

    const now = nowIso()
    const cleanNote = String(note || '').trim().slice(0, 2000)

    if (normalized === 'REJECTED') {
      const res = q.run(
        `UPDATE owner_approvals
         SET status = 'REJECTED', rejected_by = ?, rejected_at = ?, rejection_note = ?, updated_at = ?
         WHERE id = ? AND status IN ('PENDING', 'OWNER_1_APPROVED')`,
        actorId,
        now,
        cleanNote,
        now,
        numericApprovalId,
      )
      if (!res.changes) throw conflict('Approval state changed concurrently; refresh and retry')
      q.run(
        `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        now,
        actorId,
        actor?.name ?? 'Owner',
        'owner_approvals',
        numericApprovalId,
        existing.title,
        'REJECTED',
        JSON.stringify({ note: cleanNote, kind: existing.approval_kind }),
        null,
      )
      return q.get<Row>(`SELECT * FROM owner_approvals WHERE id = ?`, numericApprovalId)!
    }

    const isDual =
      Boolean(existing.requires_dual_owner) ||
      existing.approval_mode === '2_OF_2' ||
      requiresDualOwnerApproval(existing.approval_kind, existing.reference_table)

    if (!isDual) {
      const res = q.run(
        `UPDATE owner_approvals
         SET status = 'APPROVED', owner_1_id = ?, owner_1_at = ?, owner_1_note = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING'`,
        actorId,
        now,
        cleanNote,
        now,
        numericApprovalId,
      )
      if (!res.changes) throw conflict('Approval state changed concurrently; refresh and retry')
      q.run(
        `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        now,
        actorId,
        actor?.name ?? 'Owner',
        'owner_approvals',
        numericApprovalId,
        existing.title,
        'APPROVED_1_OF_2',
        JSON.stringify({ note: cleanNote, kind: existing.approval_kind }),
        null,
      )
      return q.get<Row>(`SELECT * FROM owner_approvals WHERE id = ?`, numericApprovalId)!
    }

    // Strict 2-of-2 Co-Owner Quorum
    if (!existing.owner_1_id) {
      const res = q.run(
        `UPDATE owner_approvals
         SET status = 'OWNER_1_APPROVED', owner_1_id = ?, owner_1_at = ?, owner_1_note = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING' AND owner_1_id IS NULL`,
        actorId,
        now,
        cleanNote,
        now,
        numericApprovalId,
      )
      if (!res.changes) throw conflict('Approval state changed concurrently; refresh and retry')
      q.run(
        `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        now,
        actorId,
        actor?.name ?? 'Owner',
        'owner_approvals',
        numericApprovalId,
        existing.title,
        'OWNER_1_APPROVED',
        JSON.stringify({ note: cleanNote, kind: existing.approval_kind }),
        null,
      )
      return q.get<Row>(`SELECT * FROM owner_approvals WHERE id = ?`, numericApprovalId)!
    }

    if (Number(existing.owner_1_id) === actorId) {
      throw conflict(
        'DUPLICATE_OWNER_APPROVAL: 2-of-2 approval requires the second distinct Co-Owner to approve',
      )
    }
    if (existing.status !== 'OWNER_1_APPROVED') {
      throw conflict('Approval must be in OWNER_1_APPROVED state for 2nd Co-Owner sign-off')
    }

    const res = q.run(
      `UPDATE owner_approvals
       SET status = 'APPROVED', owner_2_id = ?, owner_2_at = ?, owner_2_note = ?, updated_at = ?
       WHERE id = ? AND status = 'OWNER_1_APPROVED' AND owner_1_id <> ?`,
      actorId,
      now,
      cleanNote,
      now,
      numericApprovalId,
      actorId,
    )
    if (!res.changes) throw conflict('Approval state changed concurrently; refresh and retry')

    q.run(
      `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      now,
      actorId,
      actor?.name ?? 'Owner',
      'owner_approvals',
      numericApprovalId,
      existing.title,
      'APPROVED_2_OF_2',
      JSON.stringify({ note: cleanNote, kind: existing.approval_kind }),
      null,
    )
    return q.get<Row>(`SELECT * FROM owner_approvals WHERE id = ?`, numericApprovalId)!
  })
}

/**
 * Non-overridable guard for `privacy_fast_track_*` tables (`OWNER_PRIVATE_LOCK`).
 */
export function assertFastTrackAccess(
  row: { private_to_owner_id?: number | string | null } | null | undefined,
  actor: SessionUser | BwAccessUser | null | undefined,
): void {
  if (!isOwnerBwUser(actor)) {
    throw forbidden('OWNER_ONLY: Privacy Fast Track is strictly locked to Co-Owners')
  }
  if (!row) throw notFound('Fast-Track record not found')
  const lockOwner = row.private_to_owner_id
  if (lockOwner !== null && lockOwner !== undefined && String(lockOwner) !== '') {
    const actorIds = resolveActorIdentitySet(actor)
    if (!actorIds.has(String(lockOwner))) {
      throw forbidden('OWNER_PRIVATE_LOCK: This Fast-Track record is private to the creating Co-Owner')
    }
  }
}

export function filterFastTrackForActor<T extends { private_to_owner_id?: number | string | null }>(
  rows: T[],
  actor: SessionUser | BwAccessUser | null | undefined,
): T[] {
  if (!isOwnerBwUser(actor)) return []
  const actorIds = resolveActorIdentitySet(actor)
  return rows.filter(r => {
    const lockOwner = r.private_to_owner_id
    if (lockOwner === null || lockOwner === undefined || String(lockOwner) === '') return true
    return actorIds.has(String(lockOwner))
  })
}

/**
 * Non-overridable row-level scoping for `case_logins` (cannot be relaxed via `/admin/roles`).
 */
/**
 * What a Team Manager reaches besides the files with their own name on them: the files of the people in My Team, and
 * of the cases they added on All Mortgage Cases, whoever the advisor is. Kept with the signed-in user of one request.
 */
const managerReach = new WeakMap<object, { people: Set<string>; refs: Set<string> }>()
function managerReachOf(actor: SessionUser | BwAccessUser): { people: Set<string>; refs: Set<string> } {
  let reach = managerReach.get(actor)
  if (!reach) {
    const id = resolveActorNumericId(actor)
    reach = {
      people: new Set((engineCallbacks.teamOf?.(actor as SessionUser) ?? []).map(String)),
      refs: new Set(
        id === null
          ? []
          : q
              .all<{ case_no: string | null; permanent_ref: string | null }>(`SELECT case_no, permanent_ref FROM mortgage_cases WHERE created_by = ? AND deleted_at IS NULL`, id)
              .flatMap(c => [c.case_no, c.permanent_ref])
              .filter(Boolean)
              .map(r => String(r).trim().toUpperCase()),
      ),
    }
    managerReach.set(actor, reach)
  }
  return reach
}

export function canAccessCaseLoginRow(
  row:
    | {
        ref_id?: string | null
        permanent_ref?: string | null
        created_by_user_id?: number | string | null
        team_manager_user_id?: number | string | null
        operations_manager_id?: number | string | null
      }
    | null
    | undefined,
  actor: SessionUser | BwAccessUser | null | undefined,
): boolean {
  if (!row || !actor) return false
  const scope = getCaseLoginScope(actor)
  if (scope === 'OWNER_ALL_COMPANY' || scope === 'OPERATIONS_TEAM_DESK') return true
  const actorIds = resolveActorIdentitySet(actor)
  // The coordinator assigned to this case can always open it.
  if (row.operations_manager_id !== null && row.operations_manager_id !== undefined && actorIds.has(String(row.operations_manager_id))) {
    return true
  }
  if (scope === 'TEAM_MANAGER_DESK') {
    if (row.team_manager_user_id === null || row.team_manager_user_id === undefined || String(row.team_manager_user_id) === '') {
      return true
    }
    if (actorIds.has(String(row.team_manager_user_id)) || actorIds.has(String(row.created_by_user_id ?? ''))) return true
    const { people, refs } = managerReachOf(actor)
    return people.has(String(row.created_by_user_id ?? '')) || [row.ref_id, row.permanent_ref].some(r => !!r && refs.has(String(r).trim().toUpperCase()))
  }
  return actorIds.has(String(row.created_by_user_id ?? ''))
}

export function assertCaseLoginAccess(
  row:
    | { created_by_user_id?: number | string | null; team_manager_user_id?: number | string | null; operations_manager_id?: number | string | null }
    | null
    | undefined,
  actor: SessionUser | BwAccessUser | null | undefined,
): void {
  if (!row) throw notFound('Mortgage Application not found')
  if (!canAccessCaseLoginRow(row, actor)) {
    throw forbidden('CASE_LOGIN_ISOLATED: Only the Mortgage Application creator, Team Manager desk, Operations desk, or Co-Owners may access this file')
  }
}

export function filterCaseLoginsForActor<
  T extends {
    created_by_user_id?: number | string | null
    team_manager_user_id?: number | string | null
    operations_manager_id?: number | string | null
  },
>(rows: T[], actor: SessionUser | BwAccessUser | null | undefined): T[] {
  return rows.filter(r => canAccessCaseLoginRow(r, actor))
}

// ------------------------------------------------------------------ custom fields
const cfCaches = new WeakMap<object, Record<string, FieldDef[]>>()
export function invalidateCustomFields() {
  cfCaches.delete(currentDb())
}
export function customFieldsFor(entity: string): FieldDef[] {
  let cfCache = cfCaches.get(currentDb())
  if (!cfCache) {
    cfCache = {}
    cfCaches.set(currentDb(), cfCache)
    for (const r of q.all(`SELECT * FROM custom_fields WHERE deleted_at IS NULL ORDER BY sort, id`)) {
      const allowed = ['number', 'money', 'percent', 'bool', 'date', 'datetime', 'select', 'textarea', 'phone', 'email', 'url']
      const type = (allowed.includes(r.type) ? r.type : 'text') as FieldDef['type']
      const f: FieldDef = {
        name: r.name,
        label: r.label,
        type,
        required: !!r.required,
        section: String(r.section || '').trim() || 'Custom fields',
        list: !!r.show_in_list,
        help: r.help || undefined,
      }
      if (type === 'select') {
        f.options = String(r.options ?? '')
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean)
      }
      ;(cfCache[r.entity] ??= []).push(f)
    }
  }
  return cfCache[entity] ?? []
}

export function getDef(key: string): EntityDef {
  const d = ENTITIES[key]
  if (!d) throw notFound(`Unknown record type "${key}"`)
  return d
}

// ------------------------------------------------------------------ conversion
const stored = (def: EntityDef) => def.fields.filter(f => !f.virtual)

function toDb(f: FieldDef, v: any): any {
  if (v === undefined || v === null || v === '') return null
  switch (f.type) {
    case 'money':
      return toCents(v)
    case 'bool':
      return v ? 1 : 0
    case 'json':
      return JSON.stringify(v)
    case 'int':
    case 'ref':
      return Math.trunc(Number(v))
    case 'number':
    case 'percent':
      return Number(v)
    default:
      return String(v)
  }
}

function fromDb(f: FieldDef, v: any): any {
  if (v === null || v === undefined) return null
  switch (f.type) {
    case 'money':
      return fromCents(v)
    case 'bool':
      return !!v
    case 'json':
      return safeJson(v, null)
    default:
      return v
  }
}

export function rowToApi(def: EntityDef, row: Row, light = false): Rec {
  const out: Rec = { id: row.id }
  for (const f of def.fields) {
    if (f.secret || f.writeOnly || f.virtual || (light && f.heavy)) continue
    out[f.name] = fromDb(f, row[f.name])
  }
  out.version = row.version
  out.created_at = row.created_at
  out.updated_at = row.updated_at
  out.created_by = row.created_by
  out.updated_by = row.updated_by
  if (def.customFields) out.custom = safeJson(row.custom, {})
  return out
}

// ------------------------------------------------------------------ validation
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const STRICT_SELECT_FIELDS: Record<string, ReadonlySet<string>> = {
  automation_rules: new Set(['trigger', 'action', 'operator']),
  ai_agents: new Set(['autonomy', 'schedule']),
  accounts: new Set(['type']),
  vat_codes: new Set(['category']),
  dld_mortgage_filings: new Set(['status']),
  aml_reports: new Set(['status']),
  invoices: new Set(['status', 'doc_type', 'invoice_type']),
  bills: new Set(['status']),
  journal_entries: new Set(['status']),
}

function coerceIn(f: FieldDef, v: any, entityKey?: string): any {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  switch (f.type) {
    case 'text':
    case 'textarea':
    case 'phone':
      return String(v).trim().slice(0, f.maxLength ?? (f.type === 'textarea' ? 20000 : 1000))
    case 'email': {
      const s = String(v).trim().toLowerCase()
      if (!EMAIL.test(s)) throw bad(`${f.label}: invalid e-mail address`)
      return s
    }
    case 'url': {
      const s = String(v).trim()
      if (!/^(?:https?:\/\/[^\s]+|\/(?![\/\\])[^\s]*)$/i.test(s)) {
        throw bad(`${f.label}: must start with http://, https://, or a site-relative path (/…)`)
      }
      return s
    }
    case 'int': {
      const n = Number(v)
      if (!Number.isFinite(n) || !Number.isInteger(n)) throw bad(`${f.label}: must be a whole number`)
      return n
    }
    case 'number':
    case 'percent':
    case 'money': {
      const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v)
      if (!Number.isFinite(n)) throw bad(`${f.label}: must be a number`)
      if (f.min !== undefined && n < f.min) throw bad(`${f.label}: minimum ${f.min}`)
      if (f.max !== undefined && n > f.max) throw bad(`${f.label}: maximum ${f.max}`)
      return n
    }
    case 'date': {
      const s = String(v).slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw bad(`${f.label}: invalid date`)
      return s
    }
    case 'datetime': {
      const s = String(v).replace(' ', 'T')
      if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/.test(s) || isNaN(Date.parse(s.slice(0, 10)))) {
        throw bad(`${f.label}: invalid date/time`)
      }
      return s.length === 10 ? s + 'T00:00' : s.slice(0, 16)
    }
    case 'bool':
      return v === true || v === 1 || v === '1' || v === 'true' || v === 'on' || v === 'yes' || v === 'Yes'
    case 'select': {
      const s = String(v).trim().slice(0, f.maxLength ?? 200)
      if (!s) return null
      const strict = Boolean(entityKey && STRICT_SELECT_FIELDS[entityKey]?.has(f.name))
      if (strict) {
        const ok = (f.options ?? []).map(optValue)
        if (!ok.includes(s)) throw bad(`${f.label}: "${s}" is not a valid option`)
      }
      return s
    }
    case 'ref': {
      const n = Number(v)
      if (!Number.isInteger(n) || n <= 0) throw bad(`${f.label}: invalid reference`)
      return n
    }
    case 'json':
      return v
  }
}

function defaultValue(f: FieldDef, ctx: Ctx): any {
  const d = f.default
  if (d === undefined || d === null) return f.type === 'bool' ? false : undefined
  if (d === 'today') return todayStr()
  if (d === 'now') return nowLocal()
  if (d === 'me') return ctx.user?.id
  return d
}

// ------------------------------------------------------------------ labels
export function titleCols(def: EntityDef): string[] {
  const names = new Set<string>(def.title)
  if (def.titleFmt) for (const m of def.titleFmt.matchAll(/\{(\w+)\}/g)) names.add(m[1])
  return [...names].filter(n => def.fields.some(f => f.name === n))
}

export function labelsFor(entityKey: string, ids: number[], depth = 0): Map<number, string> {
  const out = new Map<number, string>()
  if (depth > 3) return out
  const uniq = [...new Set(ids.filter(n => Number.isInteger(n) && n > 0))]
  if (!uniq.length) return out
  const def = ENTITIES[entityKey]
  if (!def) return out
  const cols = titleCols(def)
  const sel = ['id', ...cols].map(qi).join(',')
  const nestedIds: Record<string, number[]> = {}
  const rows: Row[] = []
  for (let i = 0; i < uniq.length; i += 400) {
    const chunk = uniq.slice(i, i + 400)
    rows.push(...q.all(`SELECT ${sel}, deleted_at FROM ${qi(entityKey)} WHERE id IN (${chunk.map(() => '?').join(',')})`, ...chunk))
  }
  for (const r of rows) {
    for (const c of cols) {
      const f = def.fields.find(x => x.name === c)!
      if (f.type === 'ref' && r[c]) (nestedIds[f.ref!] ??= []).push(r[c])
    }
  }
  const nested: Record<string, Map<number, string>> = {}
  for (const [k, v] of Object.entries(nestedIds)) nested[k] = labelsFor(k, v, depth + 1)
  for (const r of rows) {
    const lab: Record<string, string> = {}
    for (const c of cols) {
      const f = def.fields.find(x => x.name === c)!
      if (f.type === 'ref') lab[c] = nested[f.ref!]?.get(r[c]) ?? ''
    }
    const rec: Rec = {}
    for (const c of cols) rec[c] = fromDb(def.fields.find(x => x.name === c)!, r[c])
    rec.id = r.id
    const t = recordTitle(def, rec, lab)
    out.set(r.id, r.deleted_at ? `${t} (deleted)` : t)
  }
  return out
}

export function attachLabels(def: EntityDef, recs: Rec[]) {
  const refs = def.fields.filter(f => f.type === 'ref' && !f.secret)
  const byEntity: Record<string, number[]> = {}
  for (const r of recs) {
    for (const f of refs) if (r[f.name]) (byEntity[f.ref!] ??= []).push(r[f.name])
  }
  const maps: Record<string, Map<number, string>> = {}
  for (const [k, ids] of Object.entries(byEntity)) maps[k] = labelsFor(k, ids)
  for (const r of recs) {
    const lab: Record<string, string> = {}
    for (const f of refs) if (r[f.name]) lab[f.name] = maps[f.ref!]?.get(r[f.name]) ?? `#${r[f.name]}`
    r._labels = lab
    r._title = recordTitle(def, r, lab)
  }
}

// ------------------------------------------------------------------ numbering
export function nextSeq(key: string): number {
  q.run(`INSERT INTO sequences(key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = sequences.value + 1`, key)
  return q.val<number>(`SELECT value FROM sequences WHERE key = ?`, key)!
}

export function formatNumber(key: string, pattern: string, tokens: Record<string, string>, date: string): string {
  const d = date || todayStr()
  const base: Record<string, string> = {
    YYYY: d.slice(0, 4),
    YY: d.slice(2, 4),
    MM: d.slice(5, 7),
    DD: d.slice(8, 10),
    ...tokens,
  }
  let pad = 4
  const withoutSeq = pattern
    .replace(/\{seq:(\d+)\}/, (_m, n) => {
      pad = Number(n)
      return '\u0000'
    })
    .replace(/\{(\w+)\}/g, (_m, t) => base[t] ?? '')
  const seq = nextSeq(`${key}|${onPg() ? withoutSeq.replace('\u0000', '{seq}') : withoutSeq}`)
  return withoutSeq.replace('\u0000', String(seq).padStart(pad, '0'))
}

// ------------------------------------------------------------------ filters & row-level isolation
export interface Filter {
  field: string
  op: string
  value?: any
}
export interface ListParams {
  q?: string
  page?: number
  pageSize?: number
  sort?: string
  dir?: string
  filters?: Filter[]
  ids?: number[]
  includeDeleted?: boolean
}

const likeEsc = (s: string) => s.replace(/[\\%_]/g, m => '\\' + m)
const searchCol = (name: string) => `CAST(${qi(name)} AS TEXT)`

function branchScope(def: EntityDef, ctx: Ctx): number | null {
  const u = ctx.user
  if (ctx.system || !u || u.party_id || !u.branch_id || !def.fields.some(f => f.name === 'branch_id')) return null
  const roles = String(getSetting('branch_scoped_roles') || '')
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(Boolean)
  return roles.includes(u.role_name.toLowerCase()) ? u.branch_id : null
}

export const MASK = '••••'
export function maskedFieldsFor(def: EntityDef, ctx: Ctx): string[] {
  const u = ctx.user
  if (ctx.system || !u || u.permissions === '*' || can(u, 'admin', 'edit')) return []
  return String(getSetting('masked_fields') || '')
    .split(',')
    .map(x => x.trim().split('.'))
    .filter(x => x[0] === def.key && x[1])
    .map(x => x[1])
}
export function maskRecs(def: EntityDef, recs: Rec[], ctx: Ctx): Rec[] {
  const f = maskedFieldsFor(def, ctx)
  if (f.length) {
    for (const r of recs) {
      for (const n of f) {
        if (r[n] !== null && r[n] !== undefined && r[n] !== '') r[n] = MASK
      }
    }
  }
  return recs
}

function refSearchSubquery(f: FieldDef, op: string, value: any): { sql: string; args: any[] } | null {
  const rdef = ENTITIES[f.ref!]
  if (!rdef) return null
  const cols = [
    ...new Set([
      ...titleCols(rdef).filter(c => rdef.fields.find(x => x.name === c)?.type !== 'ref'),
      ...rdef.fields.filter(x => x.search && x.type !== 'ref').map(x => x.name),
    ]),
  ]
  if (!cols.length) return null
  const v = likeEsc(String(value))
  const pat = op === 'starts' ? `${v}%` : op === 'ends' ? `%${v}` : op === 'eq' ? v : `%${v}%`
  return {
    sql: `${qi(f.name)} IN (SELECT id FROM ${qi(rdef.key)} WHERE ${cols.map(c => `${searchCol(c)} LIKE ? ESCAPE '\\'`).join(' OR ')})`,
    args: cols.map(() => pat),
  }
}

/**
 * Which rows of an entity a person who works on their own leads and cases may reach: those, their clients, and what
 * hangs off them (mandates, bank submissions, proposals, valuations, messages…). Null when the entity is not limited,
 * or for the people who see all of it. HR gives leads and numbers out and sees them all, but only their own cases.
 * Used for lists, single records, edits and the side panel alike.
 */
export function ownRowsClause(def: EntityDef, ctx: Ctx): { sql: string; args: any[] } | null {
  if (ctx.system || !ctx.user || ctx.user.party_id) return null
  // As on the Cold Calling desk; managers too are limited here. Without the rule nothing is shown.
  if (def.key === 'cold_calls') return engineCallbacks.callRows ? engineCallbacks.callRows(ctx.user) : { sql: '1=0', args: [] }
  if (!ownCasesOnly(ctx.user)) return null
  if (!ownLeadsOnly(ctx.user) && !['mortgage', 'proposals', 'cases', 'disbursal'].includes(def.module)) return null
  const uid = ctx.user.id ?? 0
  const has = (name: string) => def.fields.some(f => f.name === name)
  const myLeads = `SELECT id FROM leads WHERE owner_id = ? OR created_by = ?`
  const myCases = `SELECT id FROM mortgage_cases WHERE advisor_id = ? OR created_by = ?`
  const myParties = `SELECT id FROM parties WHERE advisor_id = ? OR created_by = ?
    UNION SELECT party_id FROM mortgage_cases WHERE party_id IS NOT NULL AND (advisor_id = ? OR created_by = ?)
    UNION SELECT converted_party_id FROM leads WHERE converted_party_id IS NOT NULL AND (owner_id = ? OR created_by = ?)`
  switch (def.key) {
    case 'leads':
    case 'opportunities':
      return { sql: `(owner_id = ? OR created_by = ?)`, args: [uid, uid] }
    case 'mortgage_cases':
      return { sql: `(advisor_id = ? OR created_by = ?)`, args: [uid, uid] }
    case 'agent_commissions':
      return { sql: `(advisor_id = ? OR employee_id IN (SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL))`, args: [uid, uid] }
    case 'parties':
      return { sql: `(id IN (${myParties}))`, args: Array(6).fill(uid) }
    case 'quotation_lines':
      return { sql: `(quote_id IN (SELECT id FROM quotations WHERE salesperson_id = ? OR created_by = ?))`, args: [uid, uid] }
    case 'wps_batches':
      return { sql: `1=0`, args: [] }
    case 'attendance_events':
    case 'field_sessions':
    case 'daily_reports':
    case 'agent_targets':
      return { sql: `(user_id = ? OR created_by = ?)`, args: [uid, uid] }
  }
  // Everything else that points at a client: reachable when it is their own work or belongs to their own client.
  if (!['crm', 'mortgage', 'proposals', 'cases', 'disbursal'].includes(def.module)) return null
  const links: [string, string, number][] = [
    ['mortgage_case_id', myCases, 2],
    ['lead_id', myLeads, 2],
    ['party_id', myParties, 6],
    ['customer_id', myParties, 6],
  ]
  const present = links.filter(([col]) => has(col))
  if (!present.length) return null
  const people = ['advisor_id', 'owner_id', 'salesperson_id', 'assigned_user_id'].filter(has)
  return {
    sql: `(${['created_by', ...people].map(c => `${qi(c)} = ?`).join(' OR ')} OR ${present.map(([c, sub]) => `${qi(c)} IN (${sub})`).join(' OR ')})`,
    args: [...['created_by', ...people].map(() => uid), ...present.flatMap(([, , n]) => Array(n).fill(uid))],
  }
}

function buildWhere(def: EntityDef, p: ListParams, ctx: Ctx): { where: string; args: any[] } {
  const cl: string[] = []
  const args: any[] = []
  if (!p.includeDeleted) cl.push('deleted_at IS NULL')
  if (p.ids?.length) {
    const safeIds = p.ids.slice(0, 500)
    cl.push(`id IN (${safeIds.map(() => '?').join(',')})`)
    args.push(...safeIds)
  }
  const bs = branchScope(def, ctx)
  if (bs) {
    cl.push('(branch_id = ? OR branch_id IS NULL)')
    args.push(bs)
  }
  const scope = ctx.user?.party_id && !ctx.system ? SCOPE[def.key] : undefined
  if (ctx.user?.party_id && !ctx.system) {
    if (!scope) {
      cl.push('1=0')
    } else {
      const cols = scope.split('|')
      cl.push('(' + cols.map(c => `${qi(c)} = ?`).join(' OR ') + ')')
      args.push(...cols.map(() => ctx.user!.party_id))
    }
  }
  if (!ctx.system && def.key === 'work_items') {
    const sources = Object.values(ENTITIES)
      .filter(e => can(ctx.user, e.module, 'view') && !(RESTRICTED_HR_PII_ENTITIES.has(e.key) && !canViewEmployeeRecords(ctx.user)))
      .map(e => e.key)
    if (!sources.length) cl.push('1=0')
    else {
      cl.push(`source_entity IN (${sources.map(() => '?').join(',')})`)
      args.push(...sources)
    }
  }
  if (!ctx.system && def.key === 'attachments' && !canViewEmployeeRecords(ctx.user)) {
    const hrEntities = [...RESTRICTED_HR_PII_ENTITIES]
    cl.push(`(link_entity IS NULL OR link_entity = '' OR link_entity NOT IN (${hrEntities.map(() => '?').join(',')}))`)
    args.push(...hrEntities)
  }
  if (!ctx.system && def.key === 'attachments' && ctx.user && !isOwnerBwUser(ctx.user)) {
    // File names say a lot (a client's passport, a private chat): list only files the person added themselves
    // and files on kinds of record they may open.
    const kinds = Object.values(ENTITIES).filter(e => e.key !== 'attachments' && can(ctx.user, e.module, 'view')).map(e => e.key)
    cl.push(`(created_by = ?${kinds.length ? ` OR link_entity IN (${kinds.map(() => '?').join(',')})` : ''})`)
    args.push(ctx.user.id ?? 0, ...kinds)
  }
  if (!ctx.system && def.key === 'shift_handovers' && !can(ctx.user, 'admin', 'view')) {
    cl.push('(from_user_id=? OR to_user_id=?)')
    args.push(ctx.user?.id ?? 0, ctx.user?.id ?? 0)
  }
  const own = ownRowsClause(def, ctx)
  if (own) {
    cl.push(own.sql)
    args.push(...own.args)
  }
  const masked = new Set(maskedFieldsFor(def, ctx))
  if (p.q && p.q.trim()) {
    const cols = [
      ...new Set([
        ...def.fields.filter(f => f.search && f.type !== 'ref').map(f => f.name),
        ...titleCols(def).filter(c => def.fields.find(x => x.name === c)?.type !== 'ref'),
      ]),
    ].filter(c => !masked.has(c))
    const term = `%${likeEsc(p.q.trim())}%`
    if (cols.length) {
      cl.push('(' + cols.map(c => `${searchCol(c)} LIKE ? ESCAPE '\\'`).join(' OR ') + ')')
      args.push(...cols.map(() => term))
    }
  }
  for (const flt of (p.filters ?? []).slice(0, 30)) {
    if (masked.has(flt.field)) continue
    const f = def.fields.find(x => x.name === flt.field && !x.secret)
    const sys = ['id', 'created_at', 'updated_at'].includes(flt.field)
    if (!f && !sys) continue
    const col = qi(flt.field)
    const type = f?.type ?? 'text'
    const raw = flt.value
    const val = (v: any) => (f ? toDb(f, v) : v)
    switch (flt.op) {
      case 'null':
        cl.push(`(${col} IS NULL OR CAST(${col} AS TEXT) = '')`)
        break
      case 'notnull':
        cl.push(`(${col} IS NOT NULL AND CAST(${col} AS TEXT) <> '')`)
        break
      case 'eq':
      case '=':
      case undefined as any:
        if (raw === undefined || raw === '') break
        if (type === 'ref' && typeof raw === 'string' && !/^\d+$/.test(raw)) {
          const s = refSearchSubquery(f!, 'eq', raw)
          if (s) {
            cl.push(s.sql)
            args.push(...s.args)
          }
        } else {
          cl.push(`${col} = ?`)
          args.push(val(raw))
        }
        break
      case 'ne':
        if (raw === undefined || raw === '') break
        cl.push(`(${col} IS NULL OR ${col} <> ?)`)
        args.push(val(raw))
        break
      case 'contains':
      case 'starts':
      case 'ends': {
        if (raw === undefined || raw === '') break
        if (type === 'ref' && f) {
          const s = refSearchSubquery(f, flt.op, raw)
          if (s) {
            cl.push(s.sql)
            args.push(...s.args)
          }
          break
        }
        const v = likeEsc(String(raw))
        cl.push(`CAST(${col} AS TEXT) LIKE ? ESCAPE '\\'`)
        args.push(flt.op === 'starts' ? `${v}%` : flt.op === 'ends' ? `%${v}` : `%${v}%`)
        break
      }
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte': {
        if (raw === undefined || raw === '') break
        const opMap: Record<string, string> = { gt: '>', gte: '>=', lt: '<', lte: '<=' }
        cl.push(`${col} ${opMap[flt.op]} ?`)
        args.push(val(raw))
        break
      }
      case 'in': {
        const arr = (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map(x => String(x).trim()).filter(Boolean)
        if (!arr.length) break
        cl.push(`${col} IN (${arr.map(() => '?').join(',')})`)
        args.push(...arr.map(x => val(x)))
        break
      }
      case 'between': {
        const [a, b] = Array.isArray(raw) ? raw : String(raw ?? '').split('..')
        if (a) {
          cl.push(`${col} >= ?`)
          args.push(val(a))
        }
        if (b) {
          cl.push(`${col} <= ?`)
          args.push(val(b))
        }
        break
      }
    }
  }
  return { where: cl.length ? 'WHERE ' + cl.join(' AND ') : '', args }
}

function assertSpecialEntityAccess(def: EntityDef, ctx: Ctx) {
  if (ctx.system) return
  if (RESTRICTED_HR_PII_ENTITIES.has(def.key) && !canViewEmployeeRecords(ctx.user)) {
    throw forbidden(
      'Access restricted: HR, payroll, salary, and staff visa records are only accessible to Co-Owners, Office Admin, Operations Manager, and HR.',
    )
  }
  if (def.key === 'doc_templates' && !canAccessDocumentTemplates(ctx.user)) {
    throw forbidden('Access restricted: Document templates are restricted to Co-Owners, Office Admin, and HR.')
  }
  if (AI_ADMIN_ENTITIES.has(def.key)) {
    if (!ctx.user || ctx.user.party_id || !AI_ADMIN_ROLES.has(resolveBwRole(ctx.user) ?? '')) {
      throw forbidden('Access restricted: AI employee governance and voice logs require executive or IT leadership privileges.')
    }
  }
}

/** The checks before reading any record of an entity: module permission plus the HR, AI and template restrictions. */
export function assertEntityView(def: EntityDef, ctx: Ctx) {
  assertSpecialEntityAccess(def, ctx)
  assertCan(ctx, def.module, 'view')
}

/** True when this person can really open the entity's list, by the same checks. */
export function canViewEntity(def: EntityDef, ctx: Ctx): boolean {
  try {
    assertEntityView(def, ctx)
    return true
  } catch {
    return false
  }
}

// ------------------------------------------------------------------ read
export function listRecords(def: EntityDef, p: ListParams, ctx: Ctx, opts: { lookup?: boolean } = {}) {
  assertSpecialEntityAccess(def, ctx)
  if (!opts.lookup) assertCan(ctx, def.module, 'view')
  const { where, args } = buildWhere(def, p, ctx)
  const masked = new Set(maskedFieldsFor(def, ctx))
  const page = Math.max(1, Math.trunc(p.page ?? 1))
  const maxPage = ctx.system ? 100000 : 2000
  const pageSize = clamp(Math.trunc(p.pageSize ?? 25), 1, maxPage)
  const requestedSort = p.sort && !masked.has(p.sort) ? p.sort : undefined
  const sortField =
    def.fields.find(f => f.name === requestedSort && !f.secret && !f.virtual)?.name ??
    (['id', 'created_at', 'updated_at'].includes(requestedSort ?? '') ? requestedSort : undefined) ??
    def.defaultSort?.field ??
    'id'
  const dir = (p.dir ?? (requestedSort ? 'asc' : def.defaultSort?.dir ?? 'desc')).toLowerCase() === 'asc' ? 'ASC' : 'DESC'
  const total = q.val<number>(`SELECT COUNT(*) FROM ${qi(def.key)} ${where}`, ...args) ?? 0
  const rows = q.all(
    `SELECT * FROM ${qi(def.key)} ${where} ORDER BY ${qi(sortField)} ${dir}, id DESC LIMIT ? OFFSET ?`,
    ...args,
    pageSize,
    (page - 1) * pageSize,
  )
  const recs = rows.map(r => rowToApi(def, r, true))
  attachLabels(def, recs)
  if (!ctx.system) maskRecs(def, recs, ctx)
  return { rows: recs, total, page, pageSize }
}

export function getRecord(
  def: EntityDef,
  id: number,
  ctx: Ctx,
  opts: { children?: boolean | Record<string, boolean | object>; includeDeleted?: boolean; unmask?: boolean } = {},
): Rec {
  assertSpecialEntityAccess(def, ctx)
  assertCan(ctx, def.module, 'view')
  const row = q.get(`SELECT * FROM ${qi(def.key)} WHERE id = ?`, id)
  if (!row || (row.deleted_at && !opts.includeDeleted)) throw notFound()
  const bs = branchScope(def, ctx)
  if (bs && row.branch_id && row.branch_id !== bs) throw notFound()
  const scope = ctx.user?.party_id && !ctx.system ? SCOPE[def.key] : undefined
  if (ctx.user?.party_id && !ctx.system && (!scope || !scope.split('|').some(c => row[c] === ctx.user!.party_id))) {
    throw notFound()
  }
  if (!ctx.system && def.key === 'attachments' && row.link_entity && RESTRICTED_HR_PII_ENTITIES.has(String(row.link_entity)) && !canViewEmployeeRecords(ctx.user)) {
    throw forbidden('Access restricted: HR, payroll, salary, and staff visa records are restricted.')
  }
  if (!ctx.system && def.key === 'shift_handovers' && !can(ctx.user, 'admin', 'view') && row.from_user_id !== ctx.user?.id && row.to_user_id !== ctx.user?.id) {
    throw notFound()
  }
  const own = ownRowsClause(def, ctx)
  if (own && !q.val<number>(`SELECT 1 FROM ${qi(def.key)} WHERE id = ? AND ${own.sql}`, id, ...own.args)) throw notFound()
  const rec = rowToApi(def, row)
  attachLabels(def, [rec])
  if (['bills', 'payments', 'quotations'].includes(def.key)) {
    rec._approval =
      q.get(
        `SELECT r.*, u.name AS requested_by_name FROM approval_requests r LEFT JOIN users u ON u.id = r.requested_by WHERE r.entity = ? AND r.record_id = ? AND r.status = 'Pending'`,
        def.key,
        id,
      ) ?? null
  }
  if (opts.children !== false && def.children?.length) rec.children = loadChildren(def, id)
  if (!ctx.system && !opts.unmask) maskRecs(def, [rec], ctx)
  return rec
}

export function loadChildren(def: EntityDef, id: number): Record<string, Rec[]> {
  const out: Record<string, Rec[]> = {}
  for (const c of def.children ?? []) {
    const cdef = ENTITIES[c.entity]
    const rows = q.all(
      `SELECT * FROM ${qi(c.entity)} WHERE ${qi(c.fk)} = ? AND deleted_at IS NULL ORDER BY ${cdef.fields.some(f => f.name === 'seq') ? 'seq,' : ''} id`,
      id,
    )
    const recs = rows.map(r => rowToApi(cdef, r))
    attachLabels(cdef, recs)
    out[c.key] = recs
  }
  return out
}

export function findOne(entity: string, where: string, ...args: any[]): Rec | null {
  const def = getDef(entity)
  const row = q.get(`SELECT * FROM ${qi(entity)} WHERE deleted_at IS NULL AND (${where}) LIMIT 1`, ...args)
  return row ? rowToApi(def, row) : null
}

// ------------------------------------------------------------------ write
function assertRefs(def: EntityDef, rec: Rec, old?: Rec | null) {
  for (const f of def.fields) {
    if (f.type !== 'ref' || !rec[f.name]) continue
    const unchanged = old != null && old[f.name] != null && Number(old[f.name]) === Number(rec[f.name])
    const ok = unchanged
      ? q.val<number>(`SELECT 1 FROM ${qi(f.ref!)} WHERE id = ?`, rec[f.name])
      : q.val<number>(`SELECT 1 FROM ${qi(f.ref!)} WHERE id = ? AND deleted_at IS NULL`, rec[f.name])
    if (!ok) throw bad(`${f.label}: referenced record no longer exists`)
  }
}

function assertUnique(def: EntityDef, rec: Rec, id: number | null) {
  for (const f of def.fields) {
    if (!f.unique || rec[f.name] === null || rec[f.name] === undefined || rec[f.name] === '') continue
    const dup = q.val<number>(
      `SELECT id FROM ${qi(def.key)} WHERE ${qi(f.name)} = ? AND deleted_at IS NULL AND id <> ? LIMIT 1`,
      toDb(f, rec[f.name]),
      id ?? 0,
    )
    if (dup) throw conflict(`${f.label} "${rec[f.name]}" already exists`)
  }
}

function applyPayload(def: EntityDef, base: Rec, payload: Rec, isNew: boolean, ctx: Ctx) {
  const out: Rec = { ...base }
  const masked = new Set(isNew ? [] : maskedFieldsFor(def, ctx))
  for (const f of def.fields) {
    if (f.secret) continue
    const writable = !f.readonly && !f.computed && !f.virtual
    if (f.virtual) {
      if (payload[f.name] !== undefined) out[f.name] = payload[f.name]
      continue
    }
    if (!writable && !ctx.system) continue
    if (payload[f.name] !== undefined) {
      if (masked.has(f.name) && payload[f.name] === MASK) continue
      out[f.name] = coerceIn(f, payload[f.name], def.key)
    }
  }
  if (isNew) {
    for (const f of def.fields) {
      if (out[f.name] === undefined || (out[f.name] === null && !f.computed && f.default !== undefined && payload[f.name] === undefined)) {
        const d = defaultValue(f, ctx)
        if (d !== undefined && !f.virtual) out[f.name] = coerceIn(f, d, def.key)
      }
    }
  }
  return out
}

function checkRequired(def: EntityDef, rec: Rec) {
  for (const f of def.fields) {
    if (!f.required || f.virtual || f.computed) continue
    const v = rec[f.name]
    if (v === null || v === undefined || v === '') throw bad(`${f.label} is required`, { field: f.name })
  }
}

function validateCustom(def: EntityDef, incoming: any, previous: Rec = {}): Rec {
  if (!def.customFields) return {}
  const defs = customFieldsFor(def.key)
  const out: Rec = { ...previous }
  if (incoming && typeof incoming === 'object') {
    for (const f of defs) {
      if (incoming[f.name] !== undefined) {
        const v = coerceIn(f, incoming[f.name])
        if (v === null) delete out[f.name]
        else out[f.name] = v
      }
    }
  }
  for (const f of defs) {
    if (f.required && (out[f.name] === undefined || out[f.name] === null || out[f.name] === '')) {
      throw bad(`${f.label} is required`)
    }
  }
  return out
}

function writeRow(
  def: EntityDef,
  rec: Rec,
  ctx: Ctx,
  id: number | null,
  customJson: string | null,
  expectedVersion?: number,
): number {
  const now = nowIso()
  const uid = ctx.user?.id ?? null
  const fields = stored(def)
  const wf = fields.filter(f => !(f.secret && rec[f.name] === undefined))
  if (id === null) {
    const cols = [...wf.map(f => f.name), 'custom', 'version', 'created_at', 'updated_at', 'created_by', 'updated_by']
    const vals = [...wf.map(f => toDb(f, rec[f.name])), customJson, 1, now, now, uid, uid]
    return q.insert(
      `INSERT INTO ${qi(def.key)} (${cols.map(qi).join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
      ...vals,
    )
  }
  const sets = [...wf.map(f => `${qi(f.name)} = ?`), 'custom = ?', 'version = version + 1', 'updated_at = ?', 'updated_by = ?']
  const vals = [...wf.map(f => toDb(f, rec[f.name])), customJson, now, uid]
  const res = db
    .prepare(`UPDATE ${qi(def.key)} SET ${sets.join(',')} WHERE id = ? ${expectedVersion ? 'AND version = ?' : ''}`)
    .run(...vals, id, ...(expectedVersion ? [expectedVersion] : []))
  if (res.changes === 0) throw conflict('This record was changed by someone else. Reload and try again.')
  return id
}

function sanitizeChildren(def: EntityDef, incoming: any, ctx: Ctx): Record<string, Rec[]> {
  const out: Record<string, Rec[]> = {}
  if (!incoming || typeof incoming !== 'object') return out
  for (const c of def.children ?? []) {
    const rows = incoming[c.key]
    if (!Array.isArray(rows)) continue
    const cdef = ENTITIES[c.entity]
    out[c.key] = rows.map((raw: Rec) => {
      const row: Rec = {}
      if (raw.id) row.id = Number(raw.id)
      for (const f of cdef.fields) {
        if (f.secret || f.virtual || raw[f.name] === undefined) continue
        if ((f.readonly || f.computed) && !ctx.system) continue
        row[f.name] = raw[f.name]
      }
      return row
    })
  }
  return out
}

function saveChildren(
  def: EntityDef,
  parentId: number,
  incoming: Record<string, Rec[]>,
  ctx: Ctx,
  changed: Record<string, [number, number]>,
) {
  for (const c of def.children ?? []) {
    const rows = incoming[c.key]
    if (!Array.isArray(rows)) continue
    const cdef = ENTITIES[c.entity]
    const existing = q
      .all(`SELECT id FROM ${qi(c.entity)} WHERE ${qi(c.fk)} = ? AND deleted_at IS NULL`, parentId)
      .map(r => r.id as number)
    const keep = new Set<number>()
    let seq = 0
    let touched = false
    for (const raw of rows) {
      seq++
      const rid = raw.id && existing.includes(Number(raw.id)) ? Number(raw.id) : null
      const base: Rec = rid ? rowToApi(cdef, q.get(`SELECT * FROM ${qi(c.entity)} WHERE id = ?`, rid)!) : {}
      const rec: Rec = { ...base }
      for (const f of cdef.fields) {
        if (f.secret || f.virtual) continue
        if (raw[f.name] !== undefined) rec[f.name] = coerceIn(f, raw[f.name], cdef.key)
      }
      rec[c.fk] = parentId
      if (cdef.fields.some(f => f.name === 'seq') && !rec.seq) rec.seq = seq
      if (!rid) {
        for (const f of cdef.fields) {
          if (rec[f.name] === undefined) {
            const d = defaultValue(f, ctx)
            if (d !== undefined) rec[f.name] = coerceIn(f, d, cdef.key)
          }
        }
      }
      checkRequired(cdef, rec)
      assertRefs(cdef, rec)
      if (rid) {
        const before = JSON.stringify(base)
        const after = JSON.stringify({ ...base, ...rec })
        if (before !== after) touched = true
        writeRow(cdef, rec, ctx, rid, null)
        keep.add(rid)
      } else {
        keep.add(writeRow(cdef, rec, ctx, null, null))
        touched = true
      }
    }
    const drop = existing.filter(i => !keep.has(i))
    for (const i of drop) q.run(`DELETE FROM ${qi(c.entity)} WHERE id = ?`, i)
    if (drop.length || touched) changed[c.key] = [existing.length, rows.length]
  }
}

export function audit(ctx: Ctx, def: EntityDef, id: number, action: string, changes: any, label: string) {
  if (def.key === 'custom_fields') invalidateCustomFields()
  q.run(
    `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip) VALUES (?,?,?,?,?,?,?,?,?)`,
    nowIso(),
    ctx.user?.id ?? null,
    ctx.user?.name ?? 'System',
    def.key,
    id,
    label,
    action,
    changes ? JSON.stringify(changes) : null,
    ctx.ip ?? null,
  )
  pingEntityChange(def.key, action)
}

function diffRecords(def: EntityDef, a: Rec, b: Rec): Record<string, [any, any]> {
  const d: Record<string, [any, any]> = {}
  for (const f of def.fields) {
    if (f.secret || f.writeOnly || f.virtual) continue
    const x = a[f.name] ?? null
    const y = b[f.name] ?? null
    if (JSON.stringify(x) !== JSON.stringify(y)) d[f.name] = [x, y]
  }
  return d
}

export function createRecord(def: EntityDef, payload: Rec, ctx: Ctx): Rec {
  assertSpecialEntityAccess(def, ctx)
  assertCan(ctx, def.module, 'create')
  if (def.readonlyApi && !ctx.system) throw forbidden('This record type is read-only')
  if (def.child && !ctx.system) throw forbidden('Edit this through its parent record')
  if (!ctx.system && ctx.user?.party_id && !SCOPE[def.key]) throw forbidden('Portal accounts cannot create this record type')
  const after: (() => void)[] = []
  const c2: Ctx = { ...ctx, after }
  const result = tx(() => {
    const rec = applyPayload(def, {}, payload, true, c2)
    if (!ctx.system && ctx.user?.party_id) {
      const scopeCols = (SCOPE[def.key] || '').split('|').filter(Boolean)
      if (scopeCols.length === 1 && scopeCols[0] !== 'id') {
        rec[scopeCols[0]] = ctx.user.party_id
      }
    }
    const children = sanitizeChildren(def, payload.children, c2)
    const h = hooksFor(def.key)
    h.beforeSave?.({ def, rec, old: null, children, isNew: true, ctx: c2 })
    checkRequired(def, rec)
    assertRefs(def, rec)
    assertUnique(def, rec, null)
    if (def.numbering && !rec[def.numbering.field]) {
      const tokens = h.tokens?.(rec) ?? {}
      rec[def.numbering.field] = formatNumber(def.key, def.numbering.pattern, tokens, h.numberDate?.(rec) ?? todayStr())
    }
    const custom = validateCustom(def, payload.custom)
    const id = writeRow(def, rec, c2, null, Object.keys(custom).length ? JSON.stringify(custom) : null)
    rec.id = id
    const ch: Record<string, [number, number]> = {}
    saveChildren(def, id, children, c2, ch)
    h.afterSave?.({ def, rec, old: null, children, isNew: true, ctx: c2 })
    const fresh = getRecord(def, id, SYSTEM_CTX)
    audit(c2, def, id, 'create', null, fresh._title)
    after.push(() => engineCallbacks.emitWebhooks?.(def.key + '.created', fresh))
    after.push(() => engineCallbacks.emitChange?.(def.key, def.module, id, 'create'))
    engineCallbacks.syncWorkQueues?.(def.key, fresh)
    engineCallbacks.runAutomations?.(def.key, 'created', fresh, null)
    return ctx.system ? fresh : maskRecs(def, [{ ...fresh }], c2)[0]
  })
  after.forEach(fn => {
    try {
      fn()
    } catch {
      /* non-fatal post-commit */
    }
  })
  return result
}

export function updateRecord(def: EntityDef, id: number, payload: Rec, ctx: Ctx): Rec {
  assertSpecialEntityAccess(def, ctx)
  assertCan(ctx, def.module, 'edit')
  if (def.readonlyApi && !ctx.system) throw forbidden('This record type is read-only')
  if (def.child && !ctx.system) throw forbidden('Edit this through its parent record')
  const after: (() => void)[] = []
  const c2: Ctx = { ...ctx, after }
  const result = tx(() => {
    const oldFull = getRecord(def, id, ctx, { children: true, unmask: true })
    const old = { ...oldFull }
    if (payload.version !== undefined && Number(payload.version) !== old.version && !ctx.system) {
      throw conflict('This record was changed by someone else. Reload and try again.')
    }
    const rec = applyPayload(def, old, payload, false, c2)
    if (!ctx.system && ctx.user?.party_id) {
      const scopeCols = (SCOPE[def.key] || '').split('|').filter(Boolean)
      for (const col of scopeCols) {
        if (col !== 'id' && old[col] === ctx.user.party_id) rec[col] = ctx.user.party_id
      }
    }
    const children = sanitizeChildren(def, payload.children, c2)
    const h = hooksFor(def.key)
    h.beforeSave?.({ def, rec, old, children, isNew: false, ctx: c2 })
    checkRequired(def, rec)
    assertRefs(def, rec, old)
    assertUnique(def, rec, id)
    const custom = def.customFields ? validateCustom(def, payload.custom, old.custom ?? {}) : {}
    const expectedVersion = !ctx.system && payload.version !== undefined ? Number(payload.version) : undefined
    writeRow(def, rec, c2, id, def.customFields && Object.keys(custom).length ? JSON.stringify(custom) : null, expectedVersion)
    const ch: Record<string, [number, number]> = {}
    saveChildren(def, id, children, c2, ch)
    h.afterSave?.({ def, rec, old, children, isNew: false, ctx: c2 })
    const fresh = getRecord(def, id, SYSTEM_CTX)
    const d = diffRecords(def, old, fresh)
    delete d.updated_at
    const changes: Rec = { ...d }
    if (Object.keys(ch).length) changes._children = ch
    const reason = String(payload?.__reason ?? ctx.auditReason ?? '').trim()
    if (reason && Object.keys(changes).length) changes._reason = reason
    if (Object.keys(changes).length) {
      audit(c2, def, id, 'update', changes, fresh._title)
      if (!ctx.system && reason) {
        after.push(() =>
          engineCallbacks.notifyLeadership?.(
            `Record Edited: ${def.label} (${fresh._title})`,
            `${ctx.user?.name ?? 'User'} (${ctx.user?.role_name ?? 'Staff'}) edited ${def.label} "${fresh._title}". Reason: ${reason}`,
            `/e/${def.key}/${id}`,
            'audit',
          ),
        )
      }
    }
    after.push(() => engineCallbacks.emitWebhooks?.(def.key + '.updated', fresh))
    after.push(() => engineCallbacks.emitChange?.(def.key, def.module, id, 'update'))
    engineCallbacks.syncWorkQueues?.(def.key, fresh)
    if (Object.keys(changes).length) engineCallbacks.runAutomations?.(def.key, 'updated', fresh, old, d)
    return ctx.system ? fresh : maskRecs(def, [{ ...fresh }], c2)[0]
  })
  after.forEach(fn => {
    try {
      fn()
    } catch {
      /* ignore */
    }
  })
  return result
}

export function patchRecord(def: EntityDef, id: number, patch: Rec, ctx: Ctx): Rec {
  return updateRecord(def, id, patch, { ...ctx, system: true, user: ctx.user })
}

function referencedBy(def: EntityDef, id: number): { entity: string; label: string; count: number }[] {
  const out: { entity: string; label: string; count: number }[] = []
  const childKeys = new Set((def.children ?? []).map(c => c.entity))
  for (const other of Object.values(ENTITIES)) {
    if (childKeys.has(other.key)) continue
    for (const f of other.fields) {
      if (f.type === 'ref' && f.ref === def.key) {
        const n = q.val<number>(`SELECT COUNT(*) FROM ${qi(other.key)} WHERE ${qi(f.name)} = ? AND deleted_at IS NULL`, id) ?? 0
        if (n) out.push({ entity: other.key, label: other.plural, count: n })
      }
    }
  }
  return out
}

export function deleteRecord(def: EntityDef, id: number, ctx: Ctx) {
  assertSpecialEntityAccess(def, ctx)
  assertCan(ctx, def.module, 'delete')
  if ((def.noDelete || def.readonlyApi || def.child) && !ctx.system) {
    throw forbidden(`${def.plural} cannot be deleted${def.noDelete ? ' — cancel or void them instead' : ''}`)
  }
  const reason = String(ctx.auditReason ?? '').trim()
  tx(() => {
    const rec = getRecord(def, id, ctx, { children: false })
    const used = referencedBy(def, id)
    if (used.length) throw conflict(`Cannot delete: used by ${used.map(u => `${u.count} ${u.label}`).join(', ')}`)
    hooksFor(def.key).beforeDelete?.({ def, rec, ctx })
    const now = nowIso()
    q.run(
      `UPDATE ${qi(def.key)} SET deleted_at = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?`,
      now,
      now,
      ctx.user?.id ?? null,
      id,
    )
    hooksFor(def.key).afterDelete?.({ def, rec, ctx })
    audit(ctx, def, id, 'delete', reason ? { _reason: reason } : null, rec._title)
    q.run(`DELETE FROM record_likes WHERE entity = ? AND record_id = ?`, def.key, id)
    if (!ctx.system && reason) {
      engineCallbacks.notifyLeadership?.(
        `Record Deleted: ${def.label} (${rec._title})`,
        `${ctx.user?.name ?? 'Owner'} deleted ${def.label} "${rec._title}". Reason: ${reason}`,
        `/admin/audit`,
        'audit',
      )
    }
  })
  engineCallbacks.emitWebhooks?.(def.key + '.deleted', { id })
  engineCallbacks.emitChange?.(def.key, def.module, id, 'delete')
}

/**
 * Routes non-Owner deletions (or explicit recycle-bin deletions) to the Pending Delete Bin (`recycle_bin_requests`)
 * backed by a mandatory 2-of-2 Dual-Owner approval in `owner_approvals`.
 */
export function requestDeleteOrExecute(
  def: EntityDef,
  id: number,
  ctx: Ctx,
  explicitReason?: string,
): {
  ok: true
  pending_owner_approval?: boolean
  queued_for_owner_approval?: boolean
  bin_request_id?: number
  approval_id?: number
  recycle_request?: Rec
  message?: string
} {
  assertSpecialEntityAccess(def, ctx)
  const isOwner = isOwnerBwUser(ctx.user)
  if (!isOwner && !ctx.system) {
    // Non-owners queue into Pending Delete Bin; allow if user has either view/edit/delete on the entity
    if (!can(ctx.user, def.module, 'delete') && !can(ctx.user, def.module, 'edit')) {
      throw forbidden(`You do not have permission to request deletion on ${def.module}`)
    }
  } else {
    assertCan(ctx, def.module, 'delete')
  }
  if ((def.noDelete || def.readonlyApi || def.child) && !ctx.system) {
    throw forbidden(`${def.plural} cannot be deleted${def.noDelete ? ' — cancel or void them instead' : ''}`)
  }

  const reason = String(explicitReason ?? ctx.auditReason ?? '').trim()
  const sendToBin = Boolean(ctx.recycleBin || (!ctx.system && !isOwner))

  if (sendToBin) {
    if (!reason || reason.length < 3) {
      throw bad('A specific reason is required to request deletion. Your request will require 2-of-2 Co-Owner approval.')
    }
    return tx(() => {
      const rec = getRecord(def, id, ctx, { children: false })
      const used = referencedBy(def, id)
      if (used.length) throw conflict(`Cannot delete: used by ${used.map(u => `${u.count} ${u.label}`).join(', ')}`)
      hooksFor(def.key).beforeDelete?.({ def, rec, ctx })
      const safeSnap: Rec = { id: rec.id, _title: rec._title }
      for (const f of def.fields) {
        if (f.secret || f.writeOnly || f.heavy || f.virtual) continue
        if (rec[f.name] !== undefined) safeSnap[f.name] = rec[f.name]
      }
      const existingPending = q.get<{ id: number; approval_id: number | null }>(
        `SELECT id, approval_id FROM recycle_bin_requests WHERE entity_key = ? AND record_id = ? AND status IN ('Pending Owner Approval', 'Owner 1 Approved') AND deleted_at IS NULL`,
        def.key,
        id,
      )
      const binDef = getDef('recycle_bin_requests')
      const requesterLabel = `${ctx.user?.name ?? 'Staff'} (${ctx.user?.role_name ?? 'User'})`
      const binRec = existingPending
        ? updateRecord(
            binDef,
            existingPending.id,
            {
              reason,
              requested_by: ctx.user?.id ?? null,
              requested_by_name: requesterLabel,
              requested_at: nowIso(),
              record_snapshot: safeSnap,
            },
            SYSTEM_CTX,
          )
        : createRecord(
            binDef,
            {
              entity_key: def.key,
              record_id: id,
              record_label: rec._title,
              reason,
              requested_by: ctx.user?.id ?? null,
              requested_by_name: requesterLabel,
              requested_at: nowIso(),
              alerted_leadership: true,
              status: 'Pending Owner Approval',
              record_snapshot: safeSnap,
            },
            SYSTEM_CTX,
          )

      const approval = createOwnerApproval({
        approvalKind: 'DELETE_PURGE',
        referenceTable: 'delete_bin_requests',
        referenceId: String(binRec.id),
        title: `Delete ${def.label}: ${rec._title}`,
        summary: reason,
        requestedBy: ctx.user?.id ?? 0,
      })
      if (Number(binRec.approval_id) !== Number(approval.id)) {
        q.run(`UPDATE recycle_bin_requests SET approval_id = ? WHERE id = ?`, approval.id, binRec.id)
        binRec.approval_id = approval.id
      }

      audit(
        ctx,
        def,
        id,
        'delete_pending_bin',
        { _reason: reason, bin_request_id: binRec.id, approval_id: approval.id, status: 'Pending Owner Approval' },
        rec._title,
      )
      engineCallbacks.notifyLeadership?.(
        `Pending Delete Request (2-of-2 Co-Owner): ${def.label} (${rec._title})`,
        `${requesterLabel} requested deletion of ${def.label} "${rec._title}". Reason: "${reason}".`,
        `/recycle-bin`,
        'approval',
      )
      return {
        ok: true as const,
        pending_owner_approval: true,
        queued_for_owner_approval: true,
        bin_request_id: binRec.id,
        approval_id: Number(approval.id),
        recycle_request: binRec,
        message: 'Sent to Delete Requests. Both Owners must agree before it is deleted for good.',
      }
    })
  }

  deleteRecord(def, id, { ...ctx, auditReason: reason || ctx.auditReason })
  return { ok: true }
}

export function insertRow(def: EntityDef, rec: Rec, ctx: Ctx = SYSTEM_CTX): number {
  for (const f of def.fields) {
    if (rec[f.name] === undefined) {
      const d = defaultValue(f, ctx)
      if (d !== undefined) rec[f.name] = d
    }
  }
  return writeRow(def, rec, ctx, null, null)
}

export { HttpError }
