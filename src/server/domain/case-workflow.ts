/**
 * Mortgage Application workflow helpers shared by the coordinator desk, the client portal and the bank mail webhook:
 *  - who works a case (advisor who logged it, coordinator, team manager) and how they are notified
 *  - one tracked record per bank applied to, with a status that only moves forward on its own
 *    and a timeline of every event for that bank
 *  - bank document requests that can be closed when the paper arrives
 *  - a stage SLA sweep for the scheduler
 */
import crypto from 'node:crypto'
import { q } from '../db'
import { nowIso, safeJson } from '../util'
import { notify } from '../notify'
import { UAE_BANKS } from '../../shared/mortgage/banks'
import { PIPELINE_STAGES } from '../../shared/mortgage/workflow'
import { caseGroupEvent } from './case-groups'

// ------------------------------------------------------------------ links & people

/** Web link that opens the case on the coordinator desk (the only screen that shows one case). */
export function caseLoginLink(row: { ref_id?: string | null; permanent_ref?: string | null }): string {
  const ref = String(row.permanent_ref || row.ref_id || '').trim()
  return ref ? `/coordinator?ref=${encodeURIComponent(ref)}` : '/coordinator'
}

/** Staff on a case: the advisor who logged it, the coordinator who works it, and their team manager. */
export function caseParticipantIds(row: Record<string, any>): number[] {
  const ids = [row.created_by_user_id, row.operations_manager_id, row.team_manager_user_id]
    .map(v => Number(v))
    .filter(v => Number.isInteger(v) && v > 0)
  return [...new Set(ids)]
}

/**
 * Tell everyone on the case what happened, except the person who did it.
 * `dedupe` makes repeats (webhook retries, scheduler re-runs) land once per person.
 */
export function notifyCaseParticipants(
  row: Record<string, any>,
  actorUserId: number | null | undefined,
  title: string,
  body: string,
  opts: { kind?: string; dedupe?: string; extraUserIds?: Array<number | null | undefined> } = {},
): number {
  const link = caseLoginLink(row)
  const ids = new Set(caseParticipantIds(row))
  for (const extra of opts.extraUserIds ?? []) {
    const n = Number(extra)
    if (Number.isInteger(n) && n > 0) ids.add(n)
  }
  let sent = 0
  for (const uid of ids) {
    if (actorUserId && uid === Number(actorUserId)) continue
    notify(uid, title, body, link, opts.kind ?? 'info', opts.dedupe ? `${opts.dedupe}:${uid}` : undefined)
    sent++
  }
  caseGroupEvent([row.permanent_ref, row.ref_id], [title, body].filter(Boolean).join(': '), actorUserId ? { id: actorUserId } : null, [...ids], opts.dedupe)
  return sent
}

// ------------------------------------------------------------------ banks

/** Canonical bank statuses, in the order a file moves through one bank. */
export const BANK_STATUS_FLOW = [
  'Prepared',
  'Emailed to Bank',
  'Underwriting',
  'Bank Revert — Docs Requested',
  'Pre-Approved',
  'Valuation',
  'FOL Issued',
  'Disbursed',
] as const
/** End states: the file is closed at this bank. */
export const BANK_STATUS_CLOSED = ['Declined', 'Withdrawn', 'Client Moved to Another Bank'] as const
export const BANK_STATUSES: readonly string[] = [...BANK_STATUS_FLOW, ...BANK_STATUS_CLOSED]

const STATUS_ALIASES: Record<string, string> = {
  submitted: 'Emailed to Bank',
  'submitted to bank': 'Emailed to Bank',
  emailed: 'Emailed to Bank',
  applied: 'Emailed to Bank',
  'in underwriting': 'Underwriting',
  'credit review': 'Underwriting',
  'docs requested': 'Bank Revert — Docs Requested',
  'additional docs requested': 'Bank Revert — Docs Requested',
  'bank revert': 'Bank Revert — Docs Requested',
  'pre approved': 'Pre-Approved',
  preapproved: 'Pre-Approved',
  aip: 'Pre-Approved',
  'aip issued': 'Pre-Approved',
  'valuation scheduled': 'Valuation',
  'valuation done': 'Valuation',
  fol: 'FOL Issued',
  'fol issued': 'FOL Issued',
  'final offer': 'FOL Issued',
  disbursal: 'Disbursed',
  rejected: 'Declined',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  'client withdrew': 'Withdrawn',
  'moved to another bank': 'Client Moved to Another Bank',
}

/** Map free-typed status text onto the canonical list (unknown text is kept as typed). */
export function normalizeBankStatus(raw: string | null | undefined): string {
  const t = String(raw ?? '').trim()
  if (!t) return 'Prepared'
  const exact = BANK_STATUSES.find(s => s.toLowerCase() === t.toLowerCase())
  if (exact) return exact
  const key = t.toLowerCase().replace(/[—–-]/g, ' ').replace(/\s+/g, ' ').trim()
  return STATUS_ALIASES[key] ?? t
}

function statusRank(status: string): number {
  const i = (BANK_STATUS_FLOW as readonly string[]).indexOf(status)
  return i
}

function normBankText(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** One key per bank, so "Emirates NBD", "ENBD" and "emirates nbd bank" are the same bank. */
export function canonicalBankKey(name: string | null | undefined): string {
  const n = normBankText(String(name ?? '').replace(/\b(bank|pjsc|p\.j\.s\.c|psc|uae|ltd)\b/gi, ''))
  if (!n) return ''
  for (const b of UAE_BANKS) {
    const full = normBankText(b.name.replace(/\b(bank|pjsc|uae)\b/gi, ''))
    const short = normBankText(b.short)
    if (n === full || n === short) return short
  }
  return n
}

export function emailDomain(email: string | null | undefined): string {
  const m = String(email ?? '').toLowerCase().match(/@([a-z0-9.-]+)$/)
  if (!m) return ''
  return m[1]!.replace(/^(mail|email|mortgage|mortgages|home|homeloans)\./, '')
}

/** Find the tracked bank for a name or a sender address (bank RM / underwriting email domain). */
export function findBankLogin(
  bankLogins: Array<Record<string, any>>,
  probe: { bankName?: string | null; email?: string | null },
): Record<string, any> | undefined {
  const key = canonicalBankKey(probe.bankName)
  if (key) {
    const byName = bankLogins.find(b => canonicalBankKey(b.bankName) === key)
    if (byName) return byName
  }
  const dom = emailDomain(probe.email)
  if (dom && !/(gmail|outlook|hotmail|yahoo|icloud)\./.test(dom)) {
    return bankLogins.find(b => [b.rmEmail, b.bankEmail].some(e => e && emailDomain(e) === dom))
  }
  return undefined
}

export interface BankHistoryEntry {
  at: string
  by: string
  event: string
  fromStatus?: string
  toStatus?: string
  note?: string
}

export function pushBankHistory(bl: Record<string, any>, entry: BankHistoryEntry): void {
  const hist = Array.isArray(bl.history) ? (bl.history as BankHistoryEntry[]) : []
  hist.unshift(entry)
  bl.history = hist.slice(0, 60)
}

/**
 * Set a bank's status and log it on that bank's timeline.
 * `auto` (bank mail): never moves a bank backwards, so a document request after pre-approval keeps
 * "Pre-Approved" and is recorded as the latest event instead. A decline always applies.
 * Manual (coordinator): applies as chosen, and the change is logged.
 */
export function applyBankStatus(
  bl: Record<string, any>,
  nextRaw: string,
  meta: { by: string; event: string; note?: string; auto?: boolean; at?: string },
): { changed: boolean; from: string; to: string } {
  const at = meta.at ?? nowIso()
  const from = normalizeBankStatus(bl.status)
  const next = normalizeBankStatus(nextRaw)
  let to = next
  if (meta.auto && !(BANK_STATUS_CLOSED as readonly string[]).includes(next)) {
    const curRank = statusRank(from)
    const nextRank = statusRank(next)
    const fromClosed = (BANK_STATUS_CLOSED as readonly string[]).includes(from)
    if (!fromClosed && curRank >= 0 && nextRank >= 0 && nextRank < curRank) to = from
  }
  bl.status = to
  bl.lastEvent = meta.event
  bl.lastEventAt = at
  bl.updatedAt = at
  pushBankHistory(bl, {
    at,
    by: meta.by,
    event: meta.event,
    ...(to !== from ? { fromStatus: from, toStatus: to } : {}),
    ...(meta.note ? { note: meta.note.slice(0, 400) } : {}),
  })
  return { changed: to !== from, from, to }
}

export function newBankLogin(bankName: string, fields: Record<string, any>, at = nowIso()): Record<string, any> {
  return {
    id: `bl-${crypto.randomUUID().slice(0, 8)}`,
    bankName,
    status: 'Prepared',
    appliedAt: at,
    history: [],
    ...fields,
  }
}

// ------------------------------------------------------------------ bank document requests

export const DOC_REQUEST_STATUSES = ['PENDING', 'RECEIVED', 'SENT_TO_BANK', 'WAIVED'] as const
export type DocRequestStatus = (typeof DOC_REQUEST_STATUSES)[number]

function docWords(v: string): string[] {
  return String(v)
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !['last', 'months', 'month', 'copy', 'the', 'and', 'of'].includes(w))
}

/** True when an uploaded checklist document is the paper a bank asked for (e.g. "Salary Certificate"). */
export function docMatchesRequest(uploadedDocName: string, requestedDocName: string): boolean {
  const a = docWords(uploadedDocName)
  const b = docWords(requestedDocName)
  if (!a.length || !b.length) return false
  const hits = b.filter(w => a.includes(w)).length
  return hits >= Math.min(2, b.length)
}

/** Mark pending bank requests for this document as received. Returns the requests it closed. */
export function resolveDocRequestsForUpload(
  docReqs: Array<Record<string, any>>,
  uploadedDocName: string,
  by: string,
  at = nowIso(),
): Array<Record<string, any>> {
  const closed: Array<Record<string, any>> = []
  for (const r of docReqs) {
    if (r.status !== 'PENDING') continue
    if (!docMatchesRequest(uploadedDocName, String(r.docName ?? ''))) continue
    r.status = 'RECEIVED'
    r.resolvedAt = at
    r.resolvedBy = by
    closed.push(r)
  }
  return closed
}

/**
 * After a staff or client upload: close matching bank requests on the case, log it on each bank's
 * timeline, and save. Returns the closed requests so the caller can mention them in its notification.
 */
export function closeBankDocRequestsOnUpload(caseLoginId: number, uploadedDocName: string, by: string): Array<Record<string, any>> {
  const row = q.get<Record<string, any>>(
    `SELECT id, bank_doc_requests_json, bank_logins_json FROM case_logins WHERE id = ?`,
    caseLoginId,
  )
  if (!row) return []
  const docReqs = safeJson<Array<Record<string, any>>>(row.bank_doc_requests_json, [])
  const now = nowIso()
  const closed = resolveDocRequestsForUpload(docReqs, uploadedDocName, by, now)
  if (!closed.length) return []
  const bankLogins = safeJson<Array<Record<string, any>>>(row.bank_logins_json, [])
  for (const r of closed) {
    const bl = findBankLogin(bankLogins, { bankName: r.bankName })
    if (bl) pushBankHistory(bl, { at: now, by, event: `Requested document received: ${r.docName}` })
  }
  q.run(
    `UPDATE case_logins SET bank_doc_requests_json = ?, bank_logins_json = ?, updated_at = ? WHERE id = ?`,
    JSON.stringify(docReqs),
    JSON.stringify(bankLogins),
    now,
    caseLoginId,
  )
  return closed
}

// ------------------------------------------------------------------ SLA sweep (scheduler)

const SLA_BY_STAGE = new Map(PIPELINE_STAGES.map(s => [s.code, s]))

/**
 * Hourly: remind the case team when a case has sat in its stage past the stage SLA, or a bank
 * document request is still open after 48 hours. One reminder per case, stage and day.
 */
export function runCaseLoginSlaSweep(now = new Date()): { stageAlerts: number; docAlerts: number } {
  const rows = q.all<Record<string, any>>(
    `SELECT * FROM case_logins WHERE deleted_at IS NULL AND pipeline_stage NOT IN ('11_COMMISSION','12_CLIENT_CARE')`,
  )
  const day = now.toISOString().slice(0, 10)
  let stageAlerts = 0
  let docAlerts = 0
  for (const row of rows) {
    const stage = SLA_BY_STAGE.get(row.pipeline_stage)
    const history = safeJson<Array<Record<string, any>>>(row.stage_history_json, [])
    const enteredAt =
      [...history].reverse().find(h => h.stage === row.pipeline_stage)?.updatedAt || row.updated_at || row.created_at
    if (stage && stage.slaHours > 0 && enteredAt) {
      const hours = (now.getTime() - new Date(enteredAt).getTime()) / 3_600_000
      if (Number.isFinite(hours) && hours > stage.slaHours) {
        notifyCaseParticipants(
          row,
          null,
          `SLA overdue · ${row.ref_id} · ${stage.label}`,
          `In "${stage.label}" for ${Math.floor(hours)}h (SLA ${stage.slaHours}h). Needed to move on: ${stage.requiredEvidence}.`,
          { kind: 'approval', dedupe: `case-sla:${row.id}:${row.pipeline_stage}:${day}` },
        )
        stageAlerts++
      }
    }
    const docReqs = safeJson<Array<Record<string, any>>>(row.bank_doc_requests_json, [])
    const stale = docReqs.filter(
      r => r.status === 'PENDING' && r.requestedAt && now.getTime() - new Date(r.requestedAt).getTime() > 48 * 3_600_000,
    )
    if (stale.length) {
      const byBank = new Map<string, string[]>()
      for (const r of stale) {
        const k = String(r.bankName || 'Bank')
        byBank.set(k, [...(byBank.get(k) ?? []), String(r.docName)])
      }
      const summary = [...byBank.entries()].map(([b, docs]) => `${b}: ${docs.join(', ')}`).join(' · ')
      notifyCaseParticipants(row, null, `Bank documents still pending · ${row.ref_id}`, summary, {
        kind: 'approval',
        dedupe: `case-docreq:${row.id}:${day}`,
      })
      docAlerts++
    }
  }
  return { stageAlerts, docAlerts }
}

const uploadedDoc = (d: Record<string, any>) => /^(uploaded|verified)$/i.test(String(d.status ?? '')) || !!d.file_name
const docMatching = (docs: Array<Record<string, any>>, re: RegExp) => docs.some(d => uploadedDoc(d) && re.test(String(d.doc_name ?? d.name ?? '')))

/**
 * What a stage normally needs that the case does not show yet. Used as a warning, not a block:
 * the coordinator can still move the case (a bank may confirm by phone before the letter arrives).
 */
export function stageEvidenceGaps(
  stage: string,
  docs: Array<Record<string, any>>,
  bankLogins: Array<Record<string, any>>,
): string[] {
  const order = Number(String(stage).slice(0, 2)) || 0
  const best = Math.max(-1, ...bankLogins.map(b => statusRank(normalizeBankStatus(b.status))))
  const reached = (status: (typeof BANK_STATUS_FLOW)[number]) => best >= statusRank(status)
  const gaps: string[] = []
  if (order >= 5) {
    const pending = docs.filter(d => Number(d.mandatory) === 1 && /^(pending|rejected)$/i.test(String(d.status ?? 'pending')))
    if (pending.length) gaps.push(`${pending.length} mandatory document${pending.length > 1 ? 's' : ''} still pending or rejected`)
    if (!reached('Emailed to Bank')) gaps.push('No bank shows the file as submitted')
  }
  if (order >= 6 && !reached('Pre-Approved') && !docMatching(docs, /pre[- ]?approval|\baip\b|approval in principle/i)) {
    gaps.push('No pre-approval (AIP) recorded: no bank at Pre-Approved and no AIP uploaded')
  }
  if (order >= 7 && !reached('Valuation') && !docMatching(docs, /valuation/i)) gaps.push('No valuation recorded')
  if (order >= 8 && !reached('FOL Issued') && !docMatching(docs, /final offer|\bfol\b|offer letter/i)) gaps.push('No final offer letter (FOL) recorded')
  if ((order === 9 || order === 10) && !docMatching(docs, /\bnoc\b|no objection|liability letter|\bsoa\b/i)) {
    gaps.push('No developer NOC or liability letter uploaded')
  }
  if (order >= 11 && !reached('Disbursed')) gaps.push('No bank shows the loan as disbursed')
  return gaps
}
