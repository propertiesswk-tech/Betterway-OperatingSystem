import type { FastifyPluginAsync } from 'fastify'
import { q, qi } from '../db'
import {
  assertFastTrackAccess,
  createOwnerApproval,
  createRecord,
  decideDualOwnerApproval,
  deleteRecord,
  filterFastTrackForActor,
  getDef,
  nextSeq,
  updateRecord,
} from '../engine'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { getSetting, setSettings } from '../settings'
import { bad, forbidden, fromCents, notFound, nowIso, r2, todayStr, toCents } from '../util'
import { listPendingOwnerDecisions } from './owner-home'
import { body, idOf, logAudit, reqCtx } from './helpers'
import { alertDecisionOutcome } from '../domain/task-alerts'

function syncPairedOwnerApproval(
  refTable: string,
  refId: number,
  user: any,
  decision: 'APPROVED' | 'REJECTED',
  note: string,
) {
  const paired = q.get<{ id: number }>(
    `SELECT id FROM owner_approvals WHERE reference_table = ? AND reference_id = ? AND status IN ('PENDING','OWNER_1_APPROVED') LIMIT 1`,
    refTable,
    String(refId),
  )
  if (paired) {
    return decideDualOwnerApproval(paired.id, user, decision, note)
  }
  return null
}

function applyMasterChangeRequest(row: any, decision: 'APPROVED' | 'REJECTED', req: any, note: string) {
  const approved = decision === 'APPROVED'
  if (approved) {
    const def = getDef(row.entity)
    let payload: any = {}
    try {
      payload = JSON.parse(row.payload_json || '{}')
    } catch {
      payload = {}
    }
    const after = payload.after ?? payload
    const ctx = { ...reqCtx(req), auditReason: `Master Log #${row.id} approved` }
    if (row.action === 'create') {
      createRecord(def, after, ctx)
    } else if (row.action === 'update' && row.record_id) {
      updateRecord(def, Number(row.record_id), after, ctx)
    } else if ((row.action === 'deactivate' || row.action === 'delete') && row.record_id) {
      deleteRecord(def, Number(row.record_id), ctx)
    }
  }
  const status = approved ? 'Approved' : 'Rejected'
  q.run(
    `UPDATE master_change_requests SET status = ?, decided_by = ?, decided_by_name = ?, decision_note = ?, decided_at = ?, updated_at = ? WHERE id = ?`,
    status,
    req.user!.id,
    req.user!.name,
    note,
    nowIso(),
    nowIso(),
    row.id,
  )
  return status
}

export function applyRecycleBinApprovalOutcome(
  binId: number,
  approval: {
    status?: string
    owner_1_id?: number | null
    owner_1_at?: string | null
    owner_2_id?: number | null
    owner_2_at?: string | null
  },
  req: any,
  note: string,
): string {
  const bin = q.get<any>(`SELECT * FROM recycle_bin_requests WHERE id = ? AND deleted_at IS NULL`, binId)
  if (!bin) throw notFound('Delete bin approval request not found')
  const now = nowIso()

  if (approval.status === 'OWNER_1_APPROVED') {
    q.run(
      `UPDATE recycle_bin_requests
       SET status = 'Owner 1 Approved',
           owner_1_id = COALESCE(?, owner_1_id),
           owner_1_at = COALESCE(?, owner_1_at),
           decision_notes = ?,
           updated_at = ?
       WHERE id = ?`,
      approval.owner_1_id ?? req.user!.id,
      approval.owner_1_at ?? now,
      note,
      now,
      bin.id,
    )
    return 'Owner 1 Approved'
  }

  if (approval.status === 'APPROVED') {
    const def = getDef(String(bin.entity_key))
    const targetId = Number(bin.record_id)
    const targetRow = q.get<{ id: number; deleted_at: string | null }>(
      `SELECT id, deleted_at FROM ${qi(def.key)} WHERE id = ?`,
      targetId,
    )
    if (targetRow && !targetRow.deleted_at) {
      deleteRecord(def, targetId, {
        ...reqCtx(req),
        auditReason: note || bin.reason || `2-of-2 Co-Owner deletion #${bin.id}`,
      })
    }
    q.run(
      `UPDATE recycle_bin_requests
       SET status = 'Approved & Permanently Deleted',
           owner_1_id = COALESCE(?, owner_1_id),
           owner_1_at = COALESCE(?, owner_1_at),
           owner_2_id = COALESCE(?, owner_2_id),
           owner_2_at = COALESCE(?, owner_2_at),
           decided_by = ?,
           decided_at = ?,
           decision_notes = ?,
           updated_at = ?
       WHERE id = ?`,
      approval.owner_1_id ?? null,
      approval.owner_1_at ?? null,
      approval.owner_2_id ?? req.user!.id,
      approval.owner_2_at ?? now,
      req.user!.id,
      now,
      note,
      now,
      bin.id,
    )
    return 'Approved & Permanently Deleted'
  }

  if (approval.status === 'REJECTED') {
    q.run(
      `UPDATE recycle_bin_requests
       SET status = 'Restored (Deletion Rejected)',
           decided_by = ?,
           decided_at = ?,
           decision_notes = ?,
           updated_at = ?
       WHERE id = ?`,
      req.user!.id,
      now,
      note,
      now,
      bin.id,
    )
    return 'Restored (Deletion Rejected)'
  }

  return String(bin.status || 'Pending Owner Approval')
}

function finalizeOwnerApprovalSideEffects(updated: any, req: any, note: string): string | undefined {
  if (
    updated.reference_table === 'document_seal_approvals' &&
    updated.reference_id &&
    (updated.status === 'APPROVED' || updated.status === 'REJECTED')
  ) {
    const sealStatus = updated.status === 'APPROVED' ? 'Approved' : 'Rejected'
    q.run(
      `UPDATE document_seal_approvals SET status = ?, decided_by_user_id = ?, decided_by_name = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
      sealStatus,
      req.user!.id,
      req.user!.name,
      note,
      nowIso(),
      Number(updated.reference_id),
    )
    return sealStatus
  }
  if (
    (updated.reference_table === 'delete_bin_requests' || updated.reference_table === 'recycle_bin_requests') &&
    updated.reference_id
  ) {
    return applyRecycleBinApprovalOutcome(Number(updated.reference_id), updated, req, note)
  }
  return undefined
}

export const ownerSuiteRoutes: FastifyPluginAsync = async app => {
  const handleListDecisions = async (req: any) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Executive Decisions are restricted to Betterway Co-Owners')
    const decisions = listPendingOwnerDecisions()
    return { ok: true, count: decisions.length, decisions }
  }

  app.get('/api/decisions', handleListDecisions)
  app.get('/api/owner-suite/decisions', handleListDecisions)

  const handleDecide = async (req: any) => {
    const result: any = await decideOnce(req)
    alertDecisionOutcome(result?.approval, req.user!, String((req.body as any)?.note || ''))
    return result
  }

  const decideOnce = async (req: any) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can approve or reject executive decisions')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ decision?: 'APPROVED' | 'REJECTED'; note?: string; kind?: string }>(req)
    const decision = b.decision === 'REJECTED' ? 'REJECTED' : b.decision === 'APPROVED' ? 'APPROVED' : null
    if (!decision) throw bad('decision must be APPROVED or REJECTED')
    const note = b.note || ''

    if (!b.kind || b.kind === 'owner_approval') {
      const updated = decideDualOwnerApproval(id, req.user!, decision, note)
      const status = finalizeOwnerApprovalSideEffects(updated, req, note)
      return status ? { ok: true, approval: updated, status } : { ok: true, approval: updated }
    }

    if (b.kind === 'seal') {
      const seal = q.get(`SELECT id FROM document_seal_approvals WHERE id = ?`, id)
      if (!seal) throw notFound('Seal approval request not found')
      const status = decision === 'APPROVED' ? 'Approved' : 'Rejected'
      q.run(
        `UPDATE document_seal_approvals SET status = ?, decided_by_user_id = ?, decided_by_name = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
        status,
        req.user!.id,
        req.user!.name,
        note,
        nowIso(),
        id,
      )
      const approval = syncPairedOwnerApproval('document_seal_approvals', id, req.user!, decision, note)
      logAudit(reqCtx(req), 'document_seal_approvals', id, status.toLowerCase())
      return { ok: true, status, approval }
    }

    if (b.kind === 'master_log') {
      const row = q.get<any>(`SELECT * FROM master_change_requests WHERE id = ? AND deleted_at IS NULL`, id)
      if (!row) throw notFound('Master Log change request not found')
      const status = applyMasterChangeRequest(row, decision, req, note)
      const approval = syncPairedOwnerApproval('master_change_requests', id, req.user!, decision, note)
      logAudit(reqCtx(req), 'master_change_requests', id, status.toLowerCase())
      return { ok: true, status, approval }
    }

    if (b.kind === 'delete') {
      const bin = q.get<{ id: number; approval_id: number | null }>(`SELECT id, approval_id FROM recycle_bin_requests WHERE id = ? AND deleted_at IS NULL`, id)
      if (!bin || !bin.approval_id) throw notFound('Delete bin approval request not found')
      const approval = decideDualOwnerApproval(Number(bin.approval_id), req.user!, decision, note)
      const status = applyRecycleBinApprovalOutcome(bin.id, approval, req, note)
      return { ok: true, approval, status }
    }

    if (b.kind === 'withdrawal') {
      const w = q.get(`SELECT id FROM deal_withdrawals WHERE id = ? AND deleted_at IS NULL`, id)
      if (!w) throw notFound('Withdrawal request not found')
      const nextStatus = decision === 'REJECTED' ? 'Rejected' : 'Approved by Owner'
      q.run(
        `UPDATE deal_withdrawals SET status = ?, owner_approved_by = ?, owner_approved_at = ?, updated_at = ? WHERE id = ?`,
        nextStatus,
        req.user!.id,
        nowIso(),
        nowIso(),
        id,
      )
      const approval = syncPairedOwnerApproval('deal_withdrawals', id, req.user!, decision, note)
      logAudit(reqCtx(req), 'deal_withdrawals', id, nextStatus.toLowerCase())
      return { ok: true, status: nextStatus, approval }
    }

    const updated = decideDualOwnerApproval(id, req.user!, decision, note)
    const status = finalizeOwnerApprovalSideEffects(updated, req, note)
    return status ? { ok: true, approval: updated, status } : { ok: true, approval: updated }
  }

  app.post('/api/decisions/:id/decide', handleDecide)
  app.post('/api/owner-suite/decisions/:id/decide', handleDecide)

  // Money an Owner takes out of the company. It is approved like every other two-Owner decision, under Decisions.
  app.get('/api/owner-suite/withdrawals', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Owner withdrawals are restricted to Betterway Co-Owners')
    const withdrawals = q.all(
      `SELECT a.id, a.amount_aed, a.summary AS reason, a.status, a.created_at, a.owner_1_at, a.owner_2_at, a.rejection_note, u.name AS requested_by
       FROM owner_approvals a LEFT JOIN users u ON u.id = a.requested_by
       WHERE a.approval_kind = 'OWNER_WITHDRAWAL' ORDER BY a.id DESC LIMIT 200`,
    )
    return { ok: true, withdrawals }
  })

  app.post('/api/owner-suite/withdrawals', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Owner withdrawals are restricted to Betterway Co-Owners')
    const b = body<{ amount_aed?: number; reason?: string }>(req)
    const amount = r2(Number(b.amount_aed))
    const reason = String(b.reason ?? '').trim().slice(0, 500)
    if (!(amount > 0) || amount > 1_000_000_000) throw bad('Enter the amount in AED')
    if (!reason) throw bad('Say what the withdrawal is for')
    const approval = createOwnerApproval({
      approvalKind: 'OWNER_WITHDRAWAL',
      referenceTable: 'owner_withdrawals',
      referenceId: `${req.user!.id}-${Date.now()}`,
      title: `Owner withdrawal of AED ${amount.toLocaleString('en-AE')} by ${req.user!.name}`,
      summary: reason,
      amountAed: amount,
      requestedBy: Number(req.user!.id),
    })
    logAudit(reqCtx(req), 'owner_approvals', Number(approval.id), 'withdrawal_requested')
    reply.code(201)
    return { ok: true, withdrawal: approval }
  })

  app.get('/api/owner-suite/summary', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Company Overview is restricted to Betterway Co-Owners')
    const today = todayStr()
    const cases = q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL`) ?? 0
    const logins = q.val<number>(`SELECT COUNT(*) FROM case_logins WHERE deleted_at IS NULL`) ?? 0
    const pendingDecisions = listPendingOwnerDecisions().length
    const vaultLeads = q.val<number>(`SELECT COUNT(*) FROM crm_vault_leads WHERE deleted_at IS NULL`) ?? 0
    const commissionsPending = q.val<number>(`SELECT COUNT(*) FROM agent_commissions WHERE deleted_at IS NULL AND status IN ('Pending', 'Approved')`) ?? 0
    return {
      ok: true,
      date: today,
      pendingDecisions,
      mortgageCases: cases,
      caseLogins: logins,
      vaultLeads,
      commissionsPending,
      dossiersCount: q.val<number>(`SELECT COUNT(*) FROM closing_forensic_dossiers WHERE deleted_at IS NULL`) ?? 0,
    }
  })

  app.get('/api/privacy-fast-track', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Fast-Track Workspace is restricted to Co-Owners')
    const rows = q.all<any>(`SELECT * FROM privacy_fast_track_jobs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 500`)
    const visible = filterFastTrackForActor(rows, req.user!)
    return { ok: true, jobs: visible }
  })

  app.post('/api/privacy-fast-track', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Fast-Track Workspace is restricted to Co-Owners')
    const b = body<Record<string, any>>(req)
    const clientName = String(b.client_name ?? '').trim()
    const propertyLabel = String(b.property_label ?? '').trim()
    if (!clientName || !propertyLabel) throw bad('client_name and property_label are required')
    const now = nowIso()
    const refCode = `FT-${todayStr().slice(2, 4)}-${String(nextSeq('privacy_fast_track_jobs')).padStart(4, '0')}`
    const privateToOwnerId = b.private === true ? req.user!.id : b.private_to_owner_id ? Number(b.private_to_owner_id) : null
    const id = q.insert(
      `INSERT INTO privacy_fast_track_jobs(ref_code, created_by_owner_id, created_by, private_to_owner_id, client_name, client_phone, client_email, property_label, community, developer_name, deal_type, deal_value_aed, loan_amount_aed, expected_cash_aed, urgency, stage_12, target_cash_date, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      refCode,
      req.user!.id,
      req.user!.id,
      privateToOwnerId,
      clientName,
      b.client_phone || null,
      b.client_email || null,
      propertyLabel,
      b.community || null,
      b.developer_name || null,
      b.deal_type || 'Residential Mortgage',
      Number(b.deal_value_aed || 0),
      Number(b.loan_amount_aed || 0),
      Number(b.expected_cash_aed || 0),
      b.urgency || 'IMMEDIATE_CASH',
      b.stage_12 || '05_SUBMIT',
      b.target_cash_date || null,
      b.notes || '',
      now,
      now,
    )
    reply.code(201)
    return { ok: true, job: q.get(`SELECT * FROM privacy_fast_track_jobs WHERE id = ?`, id) }
  })

  app.get('/api/privacy-fast-track/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<any>(`SELECT * FROM privacy_fast_track_jobs WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw notFound('Fast-track deal not found')
    assertFastTrackAccess(row, req.user!)
    return { ok: true, job: row }
  })

  app.patch('/api/privacy-fast-track/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<any>(`SELECT * FROM privacy_fast_track_jobs WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw notFound('Fast-track deal not found')
    assertFastTrackAccess(row, req.user!)
    const b = body<Record<string, any>>(req)
    q.run(
      `UPDATE privacy_fast_track_jobs
       SET stage_12 = COALESCE(?, stage_12),
           notes = COALESCE(?, notes),
           loan_amount_aed = COALESCE(?, loan_amount_aed),
           expected_cash_aed = COALESCE(?, expected_cash_aed),
           updated_at = ?
       WHERE id = ?`,
      b.stage_12 ?? null,
      b.notes ?? null,
      b.loan_amount_aed !== undefined ? Number(b.loan_amount_aed) : null,
      b.expected_cash_aed !== undefined ? Number(b.expected_cash_aed) : null,
      nowIso(),
      id,
    )
    return { ok: true, job: q.get(`SELECT * FROM privacy_fast_track_jobs WHERE id = ?`, id) }
  })

  app.get('/api/owner/entity-layouts', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Owner entity layouts are restricted to Co-Owners')
    return { ok: true, layouts: getSetting('owner_entity_layouts') || {} }
  })

  app.put('/api/owner/entity-layouts', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may update entity layouts')
    const b = body<Record<string, unknown>>(req)
    setSettings({ owner_entity_layouts: b.layouts ?? b })
    return { ok: true }
  })

  app.get('/api/seal-approvals', async req => {
    if (!req.user || req.user.party_id) throw forbidden('Staff only')
    const rows = isOwnerBwUser(req.user)
      ? q.all(`SELECT * FROM document_seal_approvals ORDER BY id DESC LIMIT 200`)
      : q.all(`SELECT * FROM document_seal_approvals WHERE requester_user_id = ? ORDER BY id DESC LIMIT 200`, req.user.id)
    return { ok: true, approvals: rows }
  })

  app.post('/api/seal-approvals', async (req, reply) => {
    const user = req.user!
    const b = body<Record<string, any>>(req)
    const docTitle = String(b.document_title ?? '').trim()
    const reason = String(b.reason ?? '').trim()
    if (!docTitle || !reason) throw bad('document_title and reason are required')
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO document_seal_approvals(requester_user_id, requester_name, requester_email, requester_role, source_type, source_entity, source_id, document_title, recipient_name, reason, include_seal, include_signature, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`,
      user.id,
      user.name,
      user.email,
      user.role_name,
      b.source_type || 'document_studio',
      b.source_entity || null,
      b.source_id ? Number(b.source_id) : null,
      docTitle,
      b.recipient_name || null,
      reason,
      b.include_seal === false ? 0 : 1,
      b.include_signature === false ? 0 : 1,
      now,
    )
    const approval = createOwnerApproval({
      approvalKind: 'DOCUMENT_SEAL',
      referenceTable: 'document_seal_approvals',
      referenceId: String(id),
      title: `Seal Request: ${docTitle}`,
      summary: reason,
      requestedBy: user.id,
    })
    reply.code(201)
    return { ok: true, id, approvalId: approval.id }
  })

  app.post('/api/seal-approvals/:id/decide', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can approve or reject seal requests')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ status?: 'Approved' | 'Rejected'; note?: string }>(req)
    const isReject = b.status === 'Rejected'
    const status = isReject ? 'Rejected' : 'Approved'
    const note = b.note || ''
    q.run(
      `UPDATE document_seal_approvals SET status = ?, decided_by_user_id = ?, decided_by_name = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
      status,
      req.user!.id,
      req.user!.name,
      note,
      nowIso(),
      id,
    )
    syncPairedOwnerApproval('document_seal_approvals', id, req.user!, isReject ? 'REJECTED' : 'APPROVED', note)
    return { ok: true, status }
  })

  app.get('/api/owner-suite/closing-dossiers', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Closing forensic dossiers are restricted to Co-Owners')
    const rows = q.all(`SELECT * FROM closing_forensic_dossiers WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000`)
    return { ok: true, dossiers: rows }
  })

  app.post('/api/owner-suite/closing-dossiers', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may open closing forensic dossiers')
    const b = body<Record<string, any>>(req)
    const title = String(b.title ?? '').trim()
    const clientName = String(b.client_name ?? '').trim()
    if (!title || !clientName) throw bad('title and client_name are required')
    const dossierNo = `CFD-${todayStr().slice(2, 4)}-${String(nextSeq('closing_forensic_dossiers')).padStart(4, '0')}`
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO closing_forensic_dossiers(dossier_no, track, title, mortgage_case_id, bank_id, advisor_id, community, building_or_project, client_name, property_price_aed, loan_amount_aed, dsa_commission_aed, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      dossierNo,
      b.track || 'Secondary Mortgage',
      title,
      b.mortgage_case_id ? Number(b.mortgage_case_id) : null,
      b.bank_id ? Number(b.bank_id) : null,
      b.advisor_id ? Number(b.advisor_id) : null,
      b.community || '',
      b.building_or_project || '',
      clientName,
      Number(b.property_price_aed || 0),
      Number(b.loan_amount_aed || 0),
      Number(b.dsa_commission_aed || 0),
      req.user!.id,
      now,
      now,
    )
    reply.code(201)
    return { ok: true, id, dossierNo }
  })

  app.post('/api/owner-suite/closing-dossiers/:id/cheques', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may log closing cheques')
    const dossierId = idOf((req.params as { id: string }).id)
    const dossier = q.get(`SELECT id FROM closing_forensic_dossiers WHERE id = ? AND deleted_at IS NULL`, dossierId)
    if (!dossier) throw notFound('Closing dossier not found')
    const b = body<Record<string, any>>(req)
    const id = q.insert(
      `INSERT INTO closing_cheque_ledger(dossier_id, cheque_no, bank_name, payee_name, payer_name, purpose, payment_method, amount_aed, cheque_date, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      dossierId,
      b.cheque_no || '',
      b.bank_name || '',
      b.payee_name || '',
      b.payer_name || '',
      b.purpose || 'Bank Disbursal Cheque',
      b.payment_method || 'Manager Cheque',
      Number(b.amount_aed || 0),
      b.cheque_date || todayStr(),
      b.status || 'Pending',
      b.notes || '',
      nowIso(),
    )
    reply.code(201)
    return { ok: true, id }
  })

  app.get('/api/owner-suite/day-matrix', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Executive Day Matrix is restricted to Betterway Co-Owners')
    const days: Array<{
      date: string
      coldCalls: number
      newLeads: number
      caseLogins: number
      preApprovals: number
      fols: number
      disbursals: number
      revenueAed: number
    }> = []

    const today = new Date()
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(today.getTime() - offset * 86_400_000)
      const ds = d.toISOString().slice(0, 10)
      const likePrefix = `${ds}%`
      const coldCalls = q.val<number>(`SELECT COUNT(*) FROM cold_calls WHERE deleted_at IS NULL AND created_at LIKE ?`, likePrefix) ?? 0
      const newLeads = q.val<number>(`SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND created_at LIKE ?`, likePrefix) ?? 0
      const caseLogins = q.val<number>(`SELECT COUNT(*) FROM case_logins WHERE deleted_at IS NULL AND (created_date_dubai = ? OR created_at LIKE ?)`, ds, likePrefix) ?? 0
      const preApprovals = q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL AND stage = '06_PRE_APPROVAL' AND updated_at LIKE ?`, likePrefix) ?? 0
      const fols = q.val<number>(`SELECT COUNT(*) FROM fol_records WHERE deleted_at IS NULL AND created_at LIKE ?`, likePrefix) ?? 0
      const disbursals = q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL AND stage IN ('10_DISBURSAL','11_COMMISSION','12_CLIENT_CARE') AND updated_at LIKE ?`, likePrefix) ?? 0
      const invSub = q.val<number>(`SELECT COALESCE(SUM(total),0) FROM invoices WHERE deleted_at IS NULL AND COALESCE(status,'') <> 'Void' AND invoice_date = ?`, ds) ?? 0
      days.push({
        date: ds,
        coldCalls,
        newLeads,
        caseLogins,
        preApprovals,
        fols,
        disbursals,
        revenueAed: fromCents(invSub),
      })
    }

    const nextDayPlan = getSetting('owner_next_day_plan') || {
      date: todayStr(),
      priorities: [
        'Sign off pending 2-of-2 Quorum approvals & bank DSA tax invoices',
        'Review active FOL & DLD trustee transfer dates with Operations desk',
        'Audit high-value Dubai Hills & Palm Jumeirah pre-approval packs',
      ],
      blockers: [],
      executiveNote: 'Zero client broker fee discipline enforced across all 24 UAE panel banks.',
      updatedAt: nowIso(),
    }

    const invoiceableCases = q.all<Record<string, any>>(
      `SELECT mc.id, mc.case_no, mc.permanent_ref, mc.client_name, b.name AS bank_name, mc.loan_amount_aed, mc.stage, mc.updated_at
       FROM mortgage_cases mc
       LEFT JOIN banks b ON b.id = mc.bank_id
       WHERE mc.deleted_at IS NULL ORDER BY mc.id DESC LIMIT 40`,
    )

    const activeTracks = q.all<Record<string, any>>(
      `SELECT mc.id, mc.case_no, mc.permanent_ref, mc.client_name, cm.name AS community, b.name AS bank_name, mc.loan_amount_aed, mc.stage, mc.updated_at
       FROM mortgage_cases mc
       LEFT JOIN banks b ON b.id = mc.bank_id
       LEFT JOIN communities cm ON cm.id = mc.community_id
       WHERE mc.deleted_at IS NULL ORDER BY mc.id DESC LIMIT 60`,
    )

    return {
      ok: true,
      today: todayStr(),
      days,
      nextDayPlan,
      invoiceableCases: invoiceableCases.map(c => ({
        ...c,
        loanAmountAed: fromCents(Number(c.loan_amount_aed || 0)),
      })),
      activeTracks: activeTracks.map(c => ({
        ...c,
        loanAmountAed: fromCents(Number(c.loan_amount_aed || 0)),
      })),
    }
  })

  app.put('/api/owner-suite/next-day-plan', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may update the Next-Day Executive Plan')
    const b = body<{ date?: string; priorities?: string[]; blockers?: string[]; executiveNote?: string }>(req)
    const plan = {
      date: String(b.date || todayStr()),
      priorities: Array.isArray(b.priorities) ? b.priorities.map(s => String(s).trim()).filter(Boolean).slice(0, 20) : [],
      blockers: Array.isArray(b.blockers) ? b.blockers.map(s => String(s).trim()).filter(Boolean).slice(0, 20) : [],
      executiveNote: String(b.executiveNote ?? '').slice(0, 2000),
      updatedBy: req.user!.name,
      updatedAt: nowIso(),
    }
    setSettings({ owner_next_day_plan: plan })
    logAudit(reqCtx(req), 'settings', 0, 'owner_next_day_plan')
    return { ok: true, nextDayPlan: plan }
  })

  app.post('/api/owner-suite/fast-track-invoice', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may issue fast-track 5% VAT Tax Invoices')
    const b = body<{
      permanentRef?: string
      mortgageCaseId?: number
      bankName?: string
      clientName?: string
      loanAmountAed?: number
      dsaRatePct?: number
      feeAed?: number
      notes?: string
    }>(req)

    const loanAed = Math.max(0, Number(b.loanAmountAed || 0))
    const dsaPct = Number(b.dsaRatePct ?? 0.85)
    const subtotalAed = Number(b.feeAed || 0) > 0 ? r2(Number(b.feeAed)) : r2((loanAed * dsaPct) / 100)
    if (subtotalAed <= 0) throw bad('Provide either a positive loanAmountAed or feeAed')

    const vatAed = r2(subtotalAed * 0.05)
    const totalAed = r2(subtotalAed + vatAed)
    const refStr = String(b.permanentRef || '').trim().toUpperCase() || `BW-DSA-${todayStr().slice(0, 4)}-${String(nextSeq('invoices')).padStart(5, '0')}`
    const bankLabel = String(b.bankName || 'Partner UAE Lending Bank').trim()
    const clientLabel = String(b.clientName || 'Disbursed Borrower').trim()

    const invoiceNo = `BWTX-${todayStr().slice(2, 4)}${String(nextSeq('invoices')).padStart(5, '0')}`
    const today = todayStr()
    const due = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
    const now = nowIso()

    const id = q.insert(
      `INSERT INTO invoices(
         invoice_no, invoice_type, doc_type, invoice_date, due_date, reference, permanent_ref, mortgage_case_id,
         subtotal, vat_total, total, base_total, balance, paid_amount, status, notes, created_by, created_at, updated_at
       ) VALUES (?, 'BANK_DSA', 'Tax Invoice', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Posted', ?, ?, ?, ?)`,
      invoiceNo,
      today,
      due,
      `${bankLabel} · ${clientLabel} (${refStr})`,
      refStr,
      b.mortgageCaseId ? Number(b.mortgageCaseId) : null,
      toCents(subtotalAed),
      toCents(vatAed),
      toCents(totalAed),
      toCents(totalAed),
      toCents(totalAed),
      String(b.notes || `Fast-Track 5% UAE VAT Bank DSA Tax Invoice · Loan AED ${loanAed.toLocaleString('en-US')} @ ${dsaPct}%`),
      req.user!.id,
      now,
      now,
    )
    logAudit(reqCtx(req), 'invoices', id, 'fast_track_vat_invoice', { invoiceNo, subtotalAed, vatAed, totalAed }, invoiceNo)
    reply.code(201)
    return {
      ok: true,
      invoice: {
        id,
        invoiceNo,
        invoiceDate: today,
        dueDate: due,
        permanentRef: refStr,
        bankName: bankLabel,
        clientName: clientLabel,
        subtotalAed,
        vatAed,
        totalAed,
        status: 'Posted',
      },
    }
  })
}
