import type { FastifyPluginAsync } from 'fastify'
import { checkInBoard } from '../domain/check-in'
import { visitBoard } from '../domain/field-visits'
import { q, tableExists } from '../db'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { statutoryDates } from '../../shared/compliance-dates'
import { getSetting } from '../settings'
import { getDef } from '../engine'
import { daysBetween, forbidden, fromCents, todayStr } from '../util'

export interface OwnerDecisionItem {
  kind: 'owner_approval' | 'seal' | 'withdrawal' | 'delete' | 'master_log' | 'payout'
  id: number
  approval_id: number | null
  kind_label: string
  approval_mode: '1_OF_2' | '2_OF_2'
  status: string
  title: string
  detail: string
  requested_by: string | null
  requested_at: string | null
  amount_aed: number | null
  open_link: string
}

const safeAll = <T = any>(table: string, sql: string, ...args: unknown[]): T[] => {
  try {
    return tableExists(table) ? q.all<T>(sql, ...args) : []
  } catch {
    return []
  }
}

const safeVal = (sql: string, ...args: unknown[]): number => {
  try {
    return Number(q.val<number>(sql, ...args) ?? 0)
  } catch {
    return 0
  }
}

const entityLabel = (key: string) => {
  try {
    return getDef(key).label
  } catch {
    return String(key).replace(/_/g, ' ')
  }
}

/** Where the company stands on the UAE e-invoicing dates (Ministerial Decision 244 of 2025, as amended). */
export function getUaeEinvoicingReadiness(today = todayStr()) {
  const steps = statutoryDates(today, {
    licenceExpiry: '',
    vatRegistered: false,
    vatFrequency: '',
    yearEnd: '',
    revenueOver50m: Boolean(getSetting('einv_revenue_over_50m')),
  }).filter(d => d.code.startsWith('e-invoice'))
  const provider = String(getSetting('einv_asp_name') || '').trim()
  const appoint = steps.find(s => s.code === 'e-invoice-1')
  const goLive = steps.find(s => s.code === 'e-invoice-2')
  const day = (iso?: string) =>
    iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''
  const next = !provider && appoint ? appoint : goLive
  const days = next ? daysBetween(today, next.nextDate) : null
  return {
    title: 'UAE e-invoicing',
    providerName: provider,
    appointBy: appoint?.nextDate ?? null,
    goLive: goLive?.nextDate ?? null,
    daysLeft: days,
    level: days === null ? 'info' : days < 0 ? 'overdue' : days <= 120 ? 'warn' : 'info',
    message: !goLive
      ? 'E-invoicing is mandatory now. Tax invoices to businesses must go through your accredited provider.'
      : provider
        ? `${provider} is your accredited provider. E-invoicing is mandatory from ${day(goLive.nextDate)}.`
        : `Appoint an accredited e-invoicing provider by ${day(appoint?.nextDate)}. E-invoicing is mandatory from ${day(goLive.nextDate)}. ${appoint?.basis ?? ''}`.trim(),
  }
}

export function listPendingOwnerDecisions(): OwnerDecisionItem[] {
  const items: OwnerDecisionItem[] = []
  const representedApprovals = new Set<number>()

  for (const r of safeAll<any>('document_seal_approvals', `SELECT * FROM document_seal_approvals WHERE status = 'Pending' ORDER BY id ASC`)) {
    const paired = safeAll<{ id: number }>(
      'owner_approvals',
      `SELECT id FROM owner_approvals WHERE reference_table = 'document_seal_approvals' AND reference_id = ? AND status IN ('PENDING','OWNER_1_APPROVED') LIMIT 1`,
      String(r.id),
    )[0]
    if (paired?.id) representedApprovals.add(Number(paired.id))
    items.push({
      kind: 'seal',
      id: r.id,
      approval_id: paired?.id ?? null,
      kind_label: 'Corporate Seal & Signature',
      approval_mode: '1_OF_2',
      status: r.status,
      title: r.document_title || 'Mortgage Document',
      detail: [r.recipient_name && `Client: ${r.recipient_name}`, r.reason].filter(Boolean).join(' · '),
      requested_by: r.requester_name ?? null,
      requested_at: r.created_at ?? null,
      amount_aed: null,
      open_link: '/owner-suite#seals',
    })
  }

  for (const r of safeAll<any>(
    'recycle_bin_requests',
    `SELECT * FROM recycle_bin_requests WHERE status IN ('Pending Owner Approval', 'Owner 1 Approved', 'Pending First Owner', 'Pending Second Owner') AND deleted_at IS NULL ORDER BY id ASC`,
  )) {
    if (r.approval_id) representedApprovals.add(Number(r.approval_id))
    items.push({
      kind: 'delete',
      id: r.id,
      approval_id: r.approval_id ? Number(r.approval_id) : null,
      kind_label: 'Delete Bin (2-of-2)',
      approval_mode: '2_OF_2',
      status: r.status,
      title: `Delete ${r.record_label || `${r.entity_key} #${r.record_id}`}`,
      detail: r.reason ? `Reason: ${r.reason}` : '',
      requested_by: r.requested_by_name ?? null,
      requested_at: r.requested_at ?? r.created_at ?? null,
      amount_aed: null,
      open_link: '/recycle-bin',
    })
  }

  for (const r of safeAll<any>(
    'master_change_requests',
    `SELECT * FROM master_change_requests WHERE status = 'Pending' AND deleted_at IS NULL ORDER BY id ASC`,
  )) {
    const paired = safeAll<{ id: number }>(
      'owner_approvals',
      `SELECT id FROM owner_approvals WHERE reference_table = 'master_change_requests' AND reference_id = ? AND status IN ('PENDING','OWNER_1_APPROVED') LIMIT 1`,
      String(r.id),
    )[0]
    if (paired?.id) representedApprovals.add(Number(paired.id))
    items.push({
      kind: 'master_log',
      id: r.id,
      approval_id: paired?.id ?? null,
      kind_label: 'Master Log Change',
      approval_mode: '1_OF_2',
      status: r.status,
      title: `${r.action === 'create' ? 'Add' : r.action === 'delete' ? 'Remove' : 'Update'} ${entityLabel(r.entity)}: ${r.record_label || ''}`,
      detail: r.reason || '',
      requested_by: r.requested_by_name ?? null,
      requested_at: r.requested_at ?? r.created_at ?? null,
      amount_aed: null,
      open_link: '/master-log',
    })
  }

  for (const r of safeAll<any>(
    'deal_withdrawals',
    `SELECT w.*, p.name AS client_name FROM deal_withdrawals w LEFT JOIN parties p ON p.id = w.party_id
     WHERE w.deleted_at IS NULL AND w.status = 'Pending Owner Approval' ORDER BY w.id ASC`,
  )) {
    const paired = safeAll<{ id: number }>(
      'owner_approvals',
      `SELECT id FROM owner_approvals WHERE reference_table = 'deal_withdrawals' AND reference_id = ? AND status IN ('PENDING','OWNER_1_APPROVED') LIMIT 1`,
      String(r.id),
    )[0]
    if (paired?.id) representedApprovals.add(Number(paired.id))
    items.push({
      kind: 'withdrawal',
      id: r.id,
      approval_id: paired?.id ?? null,
      kind_label: 'Case Withdrawal / Clawback',
      approval_mode: '1_OF_2',
      status: r.status,
      title: `${r.withdrawal_no || `WDR-${r.id}`}${r.client_name ? ` · ${r.client_name}` : ''}`,
      detail: r.situation_and_reason || '',
      requested_by: null,
      requested_at: r.created_at ?? null,
      amount_aed: r.refundable_amount_to_client != null ? fromCents(r.refundable_amount_to_client) : null,
      open_link: '/withdrawals',
    })
  }

  for (const r of safeAll<any>(
    'owner_approvals',
    `SELECT * FROM owner_approvals WHERE status IN ('PENDING', 'OWNER_1_APPROVED') ORDER BY id ASC`,
  )) {
    if (representedApprovals.has(Number(r.id))) continue
    items.push({
      kind: 'owner_approval',
      id: r.id,
      approval_id: r.id,
      kind_label: r.requires_dual_owner ? 'Dual-Owner 2-of-2' : 'Owner Sign-Off (1-of-2)',
      approval_mode: r.requires_dual_owner ? '2_OF_2' : '1_OF_2',
      status: r.status,
      title: r.title,
      detail: r.summary || '',
      requested_by: r.requested_by_name ?? null,
      requested_at: r.created_at ?? null,
      amount_aed: r.amount_aed != null ? Number(r.amount_aed) : null,
      open_link: '/decisions',
    })
  }

  return items
}

export const ownerHomeRoutes: FastifyPluginAsync = async app => {
  app.get('/api/owner/home', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Owner Home is restricted to Betterway Co-Owners')

    const today = todayStr()
    const monthStart = `${today.slice(0, 7)}-01`
    const decisions = listPendingOwnerDecisions()
    const board = checkInBoard(req.user!, today)

    const counts = {
      total: decisions.length,
      ownerApprovals: decisions.filter(d => d.kind === 'owner_approval').length,
      seals: decisions.filter(d => d.kind === 'seal').length,
      deletes: decisions.filter(d => d.kind === 'delete').length,
      masterLog: decisions.filter(d => d.kind === 'master_log').length,
      withdrawals: decisions.filter(d => d.kind === 'withdrawal').length,
    }

    const eInvoicingAlert = getUaeEinvoicingReadiness(today)

    return {
      ok: true,
      pendingDecisions: decisions.length,
      counts,
      decisions,
      eInvoicingAlert,
      today: {
        date: today,
        staffTotal: safeVal(`SELECT COUNT(*) FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') IN ('Active', 'Probation')`),
        staffCheckedIn: safeVal(`SELECT COUNT(DISTINCT employee_id) FROM attendance WHERE att_date = ? AND check_in IS NOT NULL AND deleted_at IS NULL`, today),
        checkInsWaiting: board.waiting.length + visitBoard(req.user!, today).waiting.length,
        newLeadsToday: safeVal(`SELECT COUNT(*) FROM leads WHERE substr(created_at, 1, 10) = ? AND deleted_at IS NULL`, today),
        openMortgageCases: safeVal(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL AND COALESCE(stage, '') NOT IN ('12_CLIENT_CARE', 'Closed', 'Withdrawn')`),
        activeCaseLogins: safeVal(`SELECT COUNT(*) FROM case_logins WHERE deleted_at IS NULL`),
        disbursedVolumeAed: fromCents(
          safeVal(`SELECT COALESCE(SUM(loan_amount_aed), 0) FROM mortgage_cases WHERE deleted_at IS NULL AND stage IN ('10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE')`),
        ),
        collectedMonthAed: fromCents(
          safeVal(`SELECT COALESCE(SUM(amount), 0) FROM receipts WHERE deleted_at IS NULL AND status = 'Posted' AND substr(COALESCE(receipt_date, created_at), 1, 10) >= ?`, monthStart),
        ),
        overdueTasks: safeVal(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND COALESCE(status, '') <> 'Done' AND due_date IS NOT NULL AND due_date < ?`, today),
      },
    }
  })
}
