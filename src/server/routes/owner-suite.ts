import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import {
  assertFastTrackAccess,
  audit,
  createOwnerApproval,
  decideDualOwnerApproval,
  filterFastTrackForActor,
  nextSeq,
} from '../engine'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { getSetting, setSettings } from '../settings'
import { bad, forbidden, notFound, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { listPendingOwnerDecisions } from './owner-home'
import { body, idOf, logAudit, reqCtx } from './helpers'

export const ownerSuiteRoutes: FastifyPluginAsync = async app => {
  const handleListDecisions = async (req: any) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Executive Decisions are restricted to Betterway Co-Owners')
    const decisions = listPendingOwnerDecisions()
    return { ok: true, count: decisions.length, decisions }
  }

  app.get('/api/decisions', handleListDecisions)
  app.get('/api/owner-suite/decisions', handleListDecisions)

  const handleDecide = async (req: any) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can approve or reject executive decisions')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ decision?: 'APPROVED' | 'REJECTED'; note?: string; kind?: string }>(req)
    const decision = b.decision === 'REJECTED' ? 'REJECTED' : b.decision === 'APPROVED' ? 'APPROVED' : null
    if (!decision) throw bad('decision must be APPROVED or REJECTED')

    if (!b.kind || b.kind === 'owner_approval') {
      const updated = decideDualOwnerApproval(id, req.user!, decision, b.note || '')
      return { ok: true, approval: updated }
    }

    if (b.kind === 'seal') {
      const status = decision === 'APPROVED' ? 'Approved' : 'Rejected'
      q.run(
        `UPDATE document_seal_approvals SET status = ?, decided_by_user_id = ?, decided_by_name = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
        status,
        req.user!.id,
        req.user!.name,
        b.note || '',
        nowIso(),
        id,
      )
      logAudit(reqCtx(req), 'document_seal_approvals', id, status.toLowerCase())
      return { ok: true, status }
    }

    if (b.kind === 'master_log') {
      const status = decision === 'APPROVED' ? 'Approved' : 'Rejected'
      q.run(
        `UPDATE master_change_requests SET status = ?, decided_by = ?, decided_by_name = ?, decision_note = ?, decided_at = ?, updated_at = ? WHERE id = ?`,
        status,
        req.user!.id,
        req.user!.name,
        b.note || '',
        nowIso(),
        nowIso(),
        id,
      )
      logAudit(reqCtx(req), 'master_change_requests', id, status.toLowerCase())
      return { ok: true, status }
    }

    const updated = decideDualOwnerApproval(id, req.user!, decision, b.note || '')
    return { ok: true, approval: updated }
  }

  app.post('/api/decisions/:id/decide', handleDecide)
  app.post('/api/owner-suite/decisions/:id/decide', handleDecide)

  app.get('/api/owner-suite/summary', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Owner Suite is restricted to Betterway Co-Owners')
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

  // Isolated Fast-Track Owner Deals (Partner A private_to_owner_id isolation)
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
    const refCode = `FT-26-${String(nextSeq('privacy_fast_track_jobs')).padStart(4, '0')}`
    const privateToOwnerId = b.private === true ? req.user!.id : b.private_to_owner_id ? Number(b.private_to_owner_id) : null
    const id = q.insert(
      `INSERT INTO privacy_fast_track_jobs(ref_code, created_by_owner_id, private_to_owner_id, client_name, client_phone, client_email, property_label, community, developer_name, deal_type, deal_value_aed, loan_amount_aed, expected_cash_aed, urgency, stage_12, target_cash_date, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      refCode,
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
    createOwnerApproval({
      approvalKind: 'DOCUMENT_SEAL',
      referenceTable: 'document_seal_approvals',
      referenceId: String(id),
      title: `Seal Request: ${docTitle}`,
      summary: reason,
      requestedBy: user.id,
    })
    reply.code(201)
    return { ok: true, id }
  })

  app.post('/api/seal-approvals/:id/decide', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can approve or reject seal requests')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ status?: 'Approved' | 'Rejected'; note?: string }>(req)
    const status = b.status === 'Rejected' ? 'Rejected' : 'Approved'
    q.run(
      `UPDATE document_seal_approvals SET status = ?, decided_by_user_id = ?, decided_by_name = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
      status,
      req.user!.id,
      req.user!.name,
      b.note || '',
      nowIso(),
      id,
    )
    return { ok: true, status }
  })

  app.get('/api/owner-suite/closing-dossiers', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Closing forensic dossiers are restricted to Co-Owners')
    const rows = q.all(`SELECT * FROM closing_forensic_dossiers WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
    return { ok: true, dossiers: rows }
  })

  app.post('/api/owner-suite/closing-dossiers', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may open closing forensic dossiers')
    const b = body<Record<string, any>>(req)
    const title = String(b.title ?? '').trim()
    const clientName = String(b.client_name ?? '').trim()
    if (!title || !clientName) throw bad('title and client_name are required')
    const dossierNo = `CFD-26-${String(nextSeq('closing_forensic_dossiers')).padStart(4, '0')}`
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
    const b = body<Record<string, any>>(req)
    const id = q.insert(
      `INSERT INTO closing_cheque_ledger(dossier_id, cheque_no, bank_name, payee_name, payer_name, purpose, amount_aed, cheque_date, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      dossierId,
      b.cheque_no || '',
      b.bank_name || '',
      b.payee_name || '',
      b.payer_name || '',
      b.purpose || 'Bank Disbursal Cheque',
      Number(b.amount_aed || 0),
      b.cheque_date || todayStr(),
      b.status || 'Prepared',
      req.user!.id,
      nowIso(),
      nowIso(),
    )
    reply.code(201)
    return { ok: true, id }
  })
}
