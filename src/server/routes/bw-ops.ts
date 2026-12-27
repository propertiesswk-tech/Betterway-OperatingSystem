import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { audit, createRecord, decideDualOwnerApproval, getDef, patchRecord } from '../engine'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { normalizePipelineStageCode, PIPELINE_STAGES } from '../../shared/mortgage/workflow'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { bad, forbidden, fromCents, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { applyRecycleBinApprovalOutcome } from './owner-suite'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

export const bwOpsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/bw-ops/dashboard', async req => {
    need(req, 'cases', 'view')
    const cases = q.all<{ id: number; stage: string; loan_amount_aed: number }>(
      `SELECT id, stage, loan_amount_aed FROM mortgage_cases WHERE deleted_at IS NULL`,
    )
    const stageCounts: Record<string, { count: number; loanVolumeAed: number }> = {}
    for (const s of PIPELINE_STAGES) stageCounts[s.code] = { count: 0, loanVolumeAed: 0 }
    for (const c of cases) {
      const code = normalizePipelineStageCode(c.stage)
      if (!stageCounts[code]) stageCounts[code] = { count: 0, loanVolumeAed: 0 }
      stageCounts[code]!.count += 1
      stageCounts[code]!.loanVolumeAed += fromCents(Number(c.loan_amount_aed || 0))
    }

    const totalValuations = q.val<number>(`SELECT COUNT(*) FROM case_valuations WHERE deleted_at IS NULL`) ?? 0
    const pendingFol = q.val<number>(`SELECT COUNT(*) FROM fol_records WHERE deleted_at IS NULL AND status NOT IN ('Signed', 'Disbursed')`) ?? 0
    const pendingNoc = q.val<number>(`SELECT COUNT(*) FROM developer_nocs WHERE deleted_at IS NULL AND status NOT IN ('Issued', 'Collected')`) ?? 0
    const activeCaseLogins = q.val<number>(`SELECT COUNT(*) FROM case_logins WHERE deleted_at IS NULL`) ?? 0

    return {
      ok: true,
      totalCases: cases.length,
      activeCaseLogins,
      totalValuations,
      pendingFol,
      pendingNoc,
      stages: stageCounts,
    }
  })

  app.get('/api/bw-ops/command-center', async req => {
    need(req, 'cases', 'view')
    const today = todayStr()
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    const activeCases = q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL`) ?? 0
    const activeLeads = q.val<number>(`SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL AND status IN ('New', 'Contacted', 'Qualified')`) ?? 0
    const staffCheckedIn = q.val<number>(`SELECT COUNT(DISTINCT employee_id) FROM attendance WHERE att_date = ? AND check_in IS NOT NULL AND deleted_at IS NULL`, today) ?? 0
    const openTasks = q.val<number>(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND COALESCE(status, '') <> 'Done'`) ?? 0
    const overdueTasks = q.val<number>(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND COALESCE(status, '') <> 'Done' AND due_date < ?`, today) ?? 0
    const activeFieldVisits = q.val<number>(`SELECT COUNT(*) FROM field_sessions WHERE deleted_at IS NULL AND (status LIKE 'Active%' OR status LIKE 'SOS%')`) ?? 0
    const pendingApprovals = q.val<number>(`SELECT COUNT(*) FROM owner_approvals WHERE status IN ('PENDING', 'OWNER_1_APPROVED')`) ?? 0

    return {
      ok: true,
      today,
      eibor: snap.eibor,
      eiborAsOf: snap.eibor.asOfDate,
      metrics: {
        activeCases,
        activeLeads,
        staffCheckedIn,
        openTasks,
        overdueTasks,
        activeFieldVisits,
        pendingApprovals,
      },
    }
  })

  app.get('/api/bw-ops/market-pulse', async req => {
    need(req, 'cases', 'view')
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    const topCommunities = q.all(
      `SELECT id, code, name, emirate, avg_price_sqft, gross_yield_pct FROM communities WHERE deleted_at IS NULL ORDER BY COALESCE(avg_price_sqft, 0) DESC LIMIT 12`,
    )
    const partnerBanks = q.all(
      `SELECT id, code, name, short_name, bank_type, dsa_rate_pct, indicative_fixed_3y, max_ltv_resident
       FROM banks WHERE deleted_at IS NULL AND active = 1 ORDER BY name ASC LIMIT 24`,
    )
    return {
      ok: true,
      eibor: snap.eibor,
      asOfDate: snap.eibor.asOfDate,
      communities: topCommunities,
      banks: partnerBanks,
    }
  })

  // Who may open this list is decided by the access list (rbac-enforce); only Owners can decide.
  app.get('/api/bw-ops/recycle-bin', async req => {
    if (req.user!.party_id) throw forbidden('Staff only')
    const items = q.all(`SELECT * FROM recycle_bin_requests WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
    return { ok: true, items }
  })

  app.post('/api/bw-ops/recycle-bin/:id/decide', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can approve or reject 2-of-2 recycle bin deletions')
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<any>(`SELECT * FROM recycle_bin_requests WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw bad('Delete request not found')
    const b = body<{ decision?: 'APPROVED' | 'REJECTED'; note?: string }>(req)
    const decision = b.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED'

    if (row.approval_id) {
      const approval = decideDualOwnerApproval(Number(row.approval_id), req.user!, decision, b.note || '')
      const status = applyRecycleBinApprovalOutcome(row.id, approval, req, b.note || '')
      return { ok: true, approval, status }
    }

    const nextStatus = decision === 'REJECTED' ? 'Rejected' : 'Permanently Deleted'
    q.run(
      `UPDATE recycle_bin_requests SET status = ?, decided_by = ?, decided_at = ?, decision_notes = ? WHERE id = ?`,
      nextStatus,
      req.user!.id,
      nowIso(),
      b.note || '',
      id,
    )
    return { ok: true, status: nextStatus }
  })

  app.get('/api/bw-ops/withdrawals', async req => {
    need(req, 'cases', 'view')
    const rows = q.all(`SELECT * FROM deal_withdrawals WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
    return { ok: true, withdrawals: rows }
  })

  app.post('/api/bw-ops/withdrawals', async (req, reply) => {
    need(req, 'cases', 'create')
    const def = getDef('deal_withdrawals')
    const rec = createRecord(def, body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, withdrawal: rec }
  })

  app.post('/api/bw-ops/withdrawals/:id/decide', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can finalize withdrawal & clawback requests')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ decision?: 'APPROVED' | 'REJECTED'; note?: string }>(req)
    if (b.decision !== 'APPROVED' && b.decision !== 'REJECTED') throw bad('decision must be APPROVED or REJECTED')
    if (!q.get(`SELECT id FROM deal_withdrawals WHERE id = ? AND deleted_at IS NULL`, id)) throw bad('Withdrawal request not found')
    const nextStatus = b.decision === 'REJECTED' ? 'Rejected' : 'Approved by Owner'
    q.run(
      `UPDATE deal_withdrawals SET status = ?, owner_approved_by = ?, owner_approved_at = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`,
      nextStatus,
      req.user!.id,
      nowIso(),
      b.note ?? null,
      nowIso(),
      id,
    )
    logAudit(reqCtx(req), 'deal_withdrawals', id, nextStatus.toLowerCase())
    return { ok: true, status: nextStatus }
  })

  app.get('/api/bw-ops/master-log', async req => {
    need(req, 'masters', 'view')
    const rows = q.all(`SELECT * FROM master_change_requests WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
    return { ok: true, requests: rows }
  })

  app.post('/api/bw-ops/master-log/:id/decide', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can decide Master Log registry proposals')
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<any>(`SELECT * FROM master_change_requests WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw bad('Master Log request not found')
    const b = body<{ decision?: 'APPROVED' | 'REJECTED'; note?: string }>(req)
    if (b.decision !== 'APPROVED' && b.decision !== 'REJECTED') throw bad('decision must be APPROVED or REJECTED')
    const approved = b.decision === 'APPROVED'

    if (approved) {
      const def = getDef(row.entity)
      let payload: any = {}
      try {
        payload = JSON.parse(row.payload_json || '{}')
      } catch {
        payload = {}
      }
      const after = payload.after ?? payload
      const ctx = { ...reqCtx(req), auditReason: `Master Log #${id} approved` }
      if (row.action === 'create') {
        createRecord(def, after, ctx)
      } else if (row.action === 'update' && row.record_id) {
        patchRecord(def, Number(row.record_id), after, ctx)
      }
    }

    const status = approved ? 'Approved' : 'Rejected'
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
    return { ok: true, status }
  })
}
