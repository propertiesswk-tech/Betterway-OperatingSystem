import {
  isOwnerBwUser,
  resolveBwRole,
  type BwAccessUser,
} from '../../shared/bw-staff-access'
import {
  canAccessPermission,
  ENTITY_PERMISSIONS,
  ENTITY_WRITE_PERMISSIONS,
  resolveEffectiveRbac,
  type RbacPermRequirement,
} from '../../shared/rbac-matrix'
import { getSetting, setSettings } from '../settings'
import { forbidden } from '../util'

const INSIDE_GRANTS = 'inside_collaborators'

function insideCollaboratorIds(): string[] {
  const raw = getSetting(INSIDE_GRANTS)
  const listed = Array.isArray(raw) ? raw.map(String) : []
  // Collaborators invited before this list existed are recorded under the old per-user settings.
  const legacy = getSetting('rbac_user_overrides')
  const old =
    legacy && typeof legacy === 'object' && !Array.isArray(legacy)
      ? Object.entries(legacy as Record<string, any>).filter(([, v]) => v?.['tools.meetings_pbx_inside'] === true).map(([id]) => id)
      : []
  return [...new Set([...listed, ...old])]
}

/** Lets an outside contact (never staff) use Betterway Inside chat and calls, and nothing else. */
export function grantInsideCollaborator(userId: number | string): void {
  const ids = insideCollaboratorIds()
  if (!ids.includes(String(userId))) setSettings({ [INSIDE_GRANTS]: [...ids, String(userId)] })
}

export function isExternalInsideCollaborator(user: BwAccessUser | null | undefined): boolean {
  if (!user || !user.party_id || user.id === undefined || user.id === null) return false
  return insideCollaboratorIds().includes(String(user.id))
}

/** Staff access comes only from the role, as fixed in `shared/rbac-matrix.ts`. */
export function getUserEffectiveRbac(user: BwAccessUser | null | undefined): Record<string, boolean> {
  if (!user) return resolveEffectiveRbac(null)
  if (user.party_id) {
    const base = resolveEffectiveRbac(null)
    if (isExternalInsideCollaborator(user)) base['tools.meetings_pbx_inside'] = true
    return base
  }
  return resolveEffectiveRbac(resolveBwRole(user))
}

export function userHasRbacPermission(
  user: BwAccessUser | null | undefined,
  permKey: RbacPermRequirement | null | undefined,
): boolean {
  if (!permKey) return true
  if (!user) return false
  if (user.party_id) {
    if (!isExternalInsideCollaborator(user)) return false
    const effective = getUserEffectiveRbac(user)
    return canAccessPermission(effective, permKey, false)
  }
  if (isOwnerBwUser(user)) return true
  const effective = getUserEffectiveRbac(user)
  return canAccessPermission(effective, permKey, false)
}

export function assertRbacPermission(
  user: BwAccessUser | null | undefined,
  permKey: RbacPermRequirement,
): void {
  if (!userHasRbacPermission(user, permKey)) {
    throw forbidden('Your role does not include this page. Ask an Owner or the office admin if you need it')
  }
}

/**
 * Checks whether an entity key is permitted by the user's live RBAC policy.
 */
export function canUserAccessEntityRbac(
  user: BwAccessUser | null | undefined,
  entityKey: string,
): boolean {
  if (!user || user.party_id) return false
  if (isOwnerBwUser(user)) return true
  const reqPerm = ENTITY_PERMISSIONS[entityKey]
  if (!reqPerm) return true
  return userHasRbacPermission(user, reqPerm)
}

function matchPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/**
 * Resolves the required RBAC permission key(s) for ANY authenticated Betterway OS API request.
 * Returning `null` skips the RBAC preHandler gate (for public routes, auth/profile/meta/personal
 * notifications, or endpoints whose own handler applies self-scoped/webhook rules).
 */
export function resolveRequiredApiPermission(
  rawMethod: string,
  rawUrlPath: string,
): RbacPermRequirement | null {
  const method = String(rawMethod || 'GET').toUpperCase()
  const pathOnly = (String(rawUrlPath || '/').split('?')[0] ?? '/').replace(/\/+$/, '') || '/'

  if (!pathOnly.startsWith('/api')) return null

  // 1. Public, Auth, Meta, Webhooks, Portals, & Core Personal Endpoints
  if (
    pathOnly === '/api/health' ||
    pathOnly === '/api/live' ||
    pathOnly === '/api/meta' ||
    matchPrefix(pathOnly, '/api/auth') ||
    matchPrefix(pathOnly, '/api/v1/auth') ||
    matchPrefix(pathOnly, '/api/public') ||
    matchPrefix(pathOnly, '/api/v1/public') ||
    matchPrefix(pathOnly, '/api/v1/intake') ||
    matchPrefix(pathOnly, '/api/v1/live-chat') ||
    matchPrefix(pathOnly, '/api/v1/portal') ||
    matchPrefix(pathOnly, '/api/v1/partner-portal') ||
    matchPrefix(pathOnly, '/api/demo') ||
    matchPrefix(pathOnly, '/api/app') ||
    pathOnly === '/api/v1/attendance/hikvision' ||
    pathOnly === '/api/v1/attendance/checkin' ||
    pathOnly === '/api/v1/attendance/qr-terminal' ||
    // The photo of a check-in, its approval and the office internet: each checks who is asking.
    pathOnly === '/api/v1/attendance/photo-task' ||
    matchPrefix(pathOnly, '/api/v1/attendance/photo') ||
    matchPrefix(pathOnly, '/api/v1/attendance/approvals') ||
    pathOnly === '/api/v1/attendance/office-network' ||
    // One visit and its check, and a call for help, which nobody is ever refused.
    /^\/api\/field-gps\/(\d+(\/(review|sos))?|sos)$/.test(pathOnly) ||
    pathOnly === '/api/v1/rates/cron-sync' ||
    pathOnly === '/api/v1/case-logins/bank-mail-webhook' ||
    matchPrefix(pathOnly, '/api/push') ||
    matchPrefix(pathOnly, '/api/notifications') ||
    matchPrefix(pathOnly, '/api/v1/notifications') ||
    matchPrefix(pathOnly, '/api/home') ||
    matchPrefix(pathOnly, '/api/work') ||
    // Own work dates for all staff; the handler adds company deadlines only for compliance access.
    pathOnly === '/api/compliance/calendar' ||
    matchPrefix(pathOnly, '/api/layout') ||
    // The desk list and each desk's fields check the person's own access.
    matchPrefix(pathOnly, '/api/v1/desks') ||
    pathOnly === '/api/v1/office/ui-config' ||
    (pathOnly === '/api/v1/field-reports' && method === 'GET') ||
    matchPrefix(pathOnly, '/api/sync') ||
    matchPrefix(pathOnly, '/api/files') ||
    // Record files check the record's own access rules (task, enquiry, case, case file, Owner decision).
    matchPrefix(pathOnly, '/api/v1/files') ||
    // Uploads in pieces: each purpose checks who may upload (lib/uploads.ts).
    matchPrefix(pathOnly, '/api/v1/uploads') ||
    matchPrefix(pathOnly, '/api/panel') ||
    pathOnly === '/api/office/ui-customisation' ||
    pathOnly === '/api/office/letterhead' ||
    pathOnly === '/api/v1/office/board' ||
    matchPrefix(pathOnly, '/api/v1/office/notes') ||
    matchPrefix(pathOnly, '/api/v1/day-log') ||
    matchPrefix(pathOnly, '/api/v1/daily-work') ||
    matchPrefix(pathOnly, '/api/v1/day-plan') ||
    pathOnly === '/api/v1/team-day' ||
    pathOnly === '/api/v1/my-team' ||
    // Each of these checks who is asking: the person's leaders, HR, the approvers, or the person themselves.
    matchPrefix(pathOnly, '/api/v1/team') ||
    matchPrefix(pathOnly, '/api/v1/teams') ||
    matchPrefix(pathOnly, '/api/v1/team-leads') ||
    matchPrefix(pathOnly, '/api/v1/staff-reports') ||
    matchPrefix(pathOnly, '/api/v1/staff-questions') ||
    pathOnly === '/api/v1/staff-report' ||
    matchPrefix(pathOnly, '/api/v1/expenses') ||
    matchPrefix(pathOnly, '/api/v1/attendance/month') ||
    pathOnly === '/api/v1/attendance/policy' ||
    pathOnly === '/api/v1/attendance/history' ||
    pathOnly === '/api/v1/my-day' ||
    matchPrefix(pathOnly, '/api/v1/mobile') ||
    pathOnly === '/api/v1/bootstrap' ||
    pathOnly === '/api/v1/dashboard' ||
    matchPrefix(pathOnly, '/api/v1/tasks') ||
    pathOnly === '/api/v1/offline-sync' ||
    pathOnly === '/api/inside/bootstrap' ||
    pathOnly === '/api/inside/live-ack' ||
    pathOnly === '/api/inside/stream' ||
    pathOnly === '/api/inside/update-status' ||
    pathOnly === '/api/inside/summary' ||
    pathOnly === '/api/utilities/search' ||
    pathOnly === '/api/v1/utilities/search' ||
    pathOnly === '/api/bw-ops/dashboard' ||
    (pathOnly === '/api/v1/office/commissions' && method === 'GET') ||
    (pathOnly === '/api/v1/office/warnings' && (method === 'GET' || method === 'PATCH')) ||
    // Everyone reads their own warnings; the handler shows all of them only to HR, Office Admin and Owners.
    (pathOnly === '/api/warnings' && method === 'GET') ||
    (pathOnly === '/api/v1/onboarding-kits' && method === 'GET') ||
    // Everyone sees and saves the business cards and posts and changes their own; the handler refuses clients,
    // partners and changes to somebody else's card.
    matchPrefix(pathOnly, '/api/v1/brand-kit') ||
    // Everyone changes their own photo; HR, the Office Admin and the Owners also others. The handler decides.
    matchPrefix(pathOnly, '/api/v1/staff-photo') ||
    (pathOnly === '/api/team' && method === 'GET') ||
    (pathOnly === '/api/v1/rates/live' && method === 'GET') ||
    (pathOnly === '/api/integrations/ai-omni' && method === 'GET')
  ) {
    return null
  }

  // 2. Cold Calling Desk
  if (matchPrefix(pathOnly, '/api/v1/cold-calling')) {
    return 'crm.cold_calling_desk'
  }

  if (matchPrefix(pathOnly, '/api/v1/calling-lists')) {
    return 'crm.calling_lists_manage'
  }

  // Without the enquiries permission a person gets only the ones given to them.
  if (matchPrefix(pathOnly, '/api/v1/enquiry-desk')) {
    return ['crm.enquiries_desk', 'crm.leads_create_edit']
  }

  if (matchPrefix(pathOnly, '/api/v1/assign-work')) {
    return ['crm.calling_lists_manage', 'crm.leads_view_all']
  }

  // 3. Social Media & Campaign Management
  if (matchPrefix(pathOnly, '/api/v1/social-media')) {
    if (
      (matchPrefix(pathOnly, '/api/v1/social-media/campaigns') &&
        !pathOnly.endsWith('/mark-posted') &&
        method !== 'GET') ||
      (matchPrefix(pathOnly, '/api/v1/social-media/submissions') && pathOnly.endsWith('/review'))
    ) {
      return 'tools.social_media_manage'
    }
    return 'tools.social_media_hub'
  }

  // 4. Team Meetings
  if (matchPrefix(pathOnly, '/api/v1/meetings')) {
    return 'tools.meetings_pbx_inside'
  }

  // 5. Live Rates Admin (sync, publish, overrides, drafts, template)
  if (matchPrefix(pathOnly, '/api/v1/rates')) {
    return 'mortgage.live_rates_edit'
  }

  // 6. Eligibility, Bank Offers & 3-Bank Proposals
  if (matchPrefix(pathOnly, '/api/mortgage-desk/valuations')) {
    return ['pipeline.valuation_manage', 'pipeline.stage_advance']
  }
  if (matchPrefix(pathOnly, '/api/mortgage-desk/proposal') || matchPrefix(pathOnly, '/api/v1/proposals')) {
    return 'mortgage.proposal_generate'
  }
  if (matchPrefix(pathOnly, '/api/mortgage-desk')) {
    return ['mortgage.eligibility_run', 'mortgage.proposal_generate']
  }
  if (matchPrefix(pathOnly, '/api/advisor-desk')) {
    return ['mortgage.eligibility_run', 'crm.cold_calling_desk']
  }

  // 7. Mortgage Applications & Permanent Ref Timeline
  if (matchPrefix(pathOnly, '/api/v1/case-logins')) {
    return ['cases.login_create', 'cases.login_view_all']
  }
  if (matchPrefix(pathOnly, '/api/v1/permanent-ref')) {
    return ['crm.leads_create_edit', 'crm.leads_view_all', 'cases.login_create', 'cases.login_view_all']
  }
  if (
    matchPrefix(pathOnly, '/api/v1/cases') ||
    matchPrefix(pathOnly, '/api/v1/pipeline') ||
    matchPrefix(pathOnly, '/api/pipeline')
  ) {
    return ['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all']
  }
  if (matchPrefix(pathOnly, '/api/v1/leads') || matchPrefix(pathOnly, '/api/v1/follow-ups') || matchPrefix(pathOnly, '/api/v1/enquiries')) {
    return ['crm.leads_create_edit', 'crm.leads_view_all']
  }
  if (pathOnly === '/api/v1/bank-logins') {
    return ['cases.login_create', 'cases.login_view_all']
  }
  if (pathOnly === '/api/v1/inside/lead-vault') {
    return ['cases.crm_vault_assign', 'crm.phone_unmask_direct', 'crm.leads_create_edit']
  }
  if (matchPrefix(pathOnly, '/api/v1/office/commissions')) {
    return 'finance.commissions_50_50'
  }
  if (matchPrefix(pathOnly, '/api/v1/office/invoices')) {
    return 'finance.vat_invoice_issue'
  }
  if (matchPrefix(pathOnly, '/api/v1/office/warnings')) {
    return ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb']
  }
  if (matchPrefix(pathOnly, '/api/v1/field-gps') || matchPrefix(pathOnly, '/api/v1/field-reports')) {
    return ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk']
  }
  if (matchPrefix(pathOnly, '/api/v1/utilities')) {
    return 'tools.document_word_pdf_studio'
  }

  // 8. CRM Vault & Lead Routing Rules
  if (matchPrefix(pathOnly, '/api/crm-vault/leads')) {
    if (pathOnly.endsWith('/reveal')) return 'crm.phone_unmask_direct'
    if (pathOnly.endsWith('/assign')) return 'cases.crm_vault_assign'
    return ['cases.crm_vault_assign', 'crm.phone_unmask_direct', 'crm.leads_create_edit']
  }
  if (matchPrefix(pathOnly, '/api/crm/routing-rules')) {
    return 'crm.routing_rules_manage'
  }

  // 9. Company Overview, Decisions, Fast-Track & Seals
  if (
    matchPrefix(pathOnly, '/api/owner') ||
    matchPrefix(pathOnly, '/api/owner-suite') ||
    matchPrefix(pathOnly, '/api/privacy-fast-track')
  ) {
    return 'governance.owner_suite'
  }
  if (matchPrefix(pathOnly, '/api/decisions')) {
    return 'governance.quorum_2of2'
  }
  if (matchPrefix(pathOnly, '/api/seal-approvals')) {
    if (pathOnly.endsWith('/decide')) return 'governance.quorum_2of2'
    return ['tools.document_studio_templates', 'tools.document_word_pdf_studio']
  }
  if (matchPrefix(pathOnly, '/api/bw-ops')) {
    if (pathOnly.endsWith('/decide')) return 'governance.quorum_2of2'
    if (matchPrefix(pathOnly, '/api/bw-ops/recycle-bin')) return ['governance.quorum_2of2', 'pipeline.fol_dld_manage']
    if (matchPrefix(pathOnly, '/api/bw-ops/master-log')) return 'governance.admin_console'
    if (matchPrefix(pathOnly, '/api/bw-ops/withdrawals')) return ['governance.quorum_2of2', 'pipeline.withdrawals_request']
    if (matchPrefix(pathOnly, '/api/bw-ops/command-center')) return ['governance.field_gps_monitor', 'cases.login_view_all']
    if (matchPrefix(pathOnly, '/api/bw-ops/market-pulse')) return ['mortgage.calculators_access', 'mortgage.eligibility_run']
  }

  // 10. Partner Real Estate Agencies Administration
  if (matchPrefix(pathOnly, '/api/v1/partners')) {
    return 'pipeline.partners_admin'
  }

  // 11. Website CMS Studio
  if (matchPrefix(pathOnly, '/api/website')) {
    return 'tools.website_cms_studio'
  }

  // 12. Letters & Templates (40 Corporate Templates)
  if (matchPrefix(pathOnly, '/api/studio')) {
    return 'tools.document_studio_templates'
  }

  // 13. Finance, VAT, Expenses, Commissions & Compliance
  if (matchPrefix(pathOnly, '/api/finance/vat201')) {
    return 'finance.vat201_consolidated'
  }
  if (matchPrefix(pathOnly, '/api/finance/bank-import')) {
    return 'finance.bank_reconciliation'
  }
  if (
    matchPrefix(pathOnly, '/api/finance/expenses') ||
    matchPrefix(pathOnly, '/api/finance/expense-receipts') ||
    matchPrefix(pathOnly, '/api/finance/petty-cash')
  ) {
    return 'finance.expenses_cashbook'
  }
  if (
    matchPrefix(pathOnly, '/api/finance/pint-ae') ||
    matchPrefix(pathOnly, '/api/finance/invoice-designer') ||
    matchPrefix(pathOnly, '/api/finance/custom-invoices')
  ) {
    return 'finance.vat_invoice_issue'
  }
  if (matchPrefix(pathOnly, '/api/finance')) {
    return 'finance.statements_view'
  }
  if (matchPrefix(pathOnly, '/api/commissions')) {
    return 'finance.commissions_50_50'
  }
  if (matchPrefix(pathOnly, '/api/compliance')) {
    return ['finance.statements_view', 'governance.admin_console']
  }

  // 14. HR, Team Dossiers, Company & Staff Documents, WPS, Reception QR, Field GPS & Digital Cards
  if (matchPrefix(pathOnly, '/api/v1/company-vault')) {
    return ['governance.company_staff_vault', 'governance.hr_360_dossiers', 'governance.admin_console']
  }
  if (matchPrefix(pathOnly, '/api/hr-desk')) {
    // Own leave and own documents are open to every member of staff (the route checks whose record it is).
    if (
      matchPrefix(pathOnly, '/api/hr-desk/me') ||
      (pathOnly === '/api/hr-desk/leave' && method === 'POST') ||
      /^\/api\/hr-desk\/leave\/\d+(\/cancel)?$/.test(pathOnly)
    ) {
      return null
    }
    if (matchPrefix(pathOnly, '/api/hr-desk/leave')) return 'governance.hr_360_dossiers'
    return 'governance.wps_payroll_eosb'
  }
  if (matchPrefix(pathOnly, '/api/team/dossiers')) {
    return 'governance.hr_360_dossiers'
  }
  if (matchPrefix(pathOnly, '/api/v1/salaries')) {
    return method === 'GET' ? 'governance.wps_payroll_eosb' : 'governance.salaries_pay'
  }
  if (matchPrefix(pathOnly, '/api/hr/wps') || matchPrefix(pathOnly, '/api/hr/eosb')) {
    return 'governance.wps_payroll_eosb'
  }
  if (pathOnly === '/api/reception-qr/token') {
    return ['governance.hr_360_dossiers', 'governance.admin_console']
  }
  if (matchPrefix(pathOnly, '/api/warnings')) {
    return ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb']
  }
  if (pathOnly === '/api/field-gps/stream') {
    return 'governance.field_gps_monitor'
  }
  if (matchPrefix(pathOnly, '/api/field-gps')) {
    return ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk']
  }
  if (matchPrefix(pathOnly, '/api/digital-cards')) {
    return ['crm.leads_create_edit', 'governance.hr_360_dossiers', 'tools.website_cms_studio']
  }

  // 15. Admin Governance, RBAC Matrix, Per-User Overrides & Staff Provisioning
  if (matchPrefix(pathOnly, '/api/admin/rbac/users')) {
    return 'governance.rbac_audit_manage'
  }
  if (matchPrefix(pathOnly, '/api/admin/rbac')) {
    return method === 'GET' ? 'governance.admin_console' : 'governance.rbac_audit_manage'
  }
  if (matchPrefix(pathOnly, '/api/admin/backup')) {
    return 'tools.master_backup_export'
  }
  if (matchPrefix(pathOnly, '/api/admin/integrations')) {
    return 'tools.integrations_manage'
  }
  if (
    (matchPrefix(pathOnly, '/api/admin/staff') ||
      matchPrefix(pathOnly, '/api/admin/users') ||
      matchPrefix(pathOnly, '/api/admin/roles')) &&
    method !== 'GET'
  ) {
    return 'governance.rbac_audit_manage'
  }
  if (matchPrefix(pathOnly, '/api/admin') || matchPrefix(pathOnly, '/api/demo-account') || pathOnly === '/api/settings') {
    return 'governance.admin_console'
  }

  // 16. Integrations (Google Workspace & AI Omni mutations)
  if (matchPrefix(pathOnly, '/api/integrations')) {
    return 'tools.integrations_manage'
  }

  // 17. Betterway AI Copilot & Academy
  if (matchPrefix(pathOnly, '/api/ai') || matchPrefix(pathOnly, '/api/omni-ai')) {
    return 'tools.ai_copilot'
  }
  if (matchPrefix(pathOnly, '/api/academy')) {
    return 'tools.academy_access'
  }

  // 18. Utilities (Excel, Write a Letter, Translator, OCR)
  if (
    pathOnly === '/api/utilities/master-backup-excel' ||
    pathOnly === '/api/utilities/backup-status' ||
    pathOnly === '/api/utilities/daily-backup'
  ) {
    return ['tools.master_backup_export', 'mortgage.proposal_generate']
  }
  if (pathOnly === '/api/utilities/proposal-excel') {
    return 'mortgage.proposal_generate'
  }
  if (matchPrefix(pathOnly, '/api/utilities')) {
    return 'tools.document_word_pdf_studio'
  }

  // 19. Chat, PBX, Calls, Inside Calls/Vault
  if (
    matchPrefix(pathOnly, '/api/chat') ||
    matchPrefix(pathOnly, '/api/v1/chat') ||
    matchPrefix(pathOnly, '/api/pbx') ||
    matchPrefix(pathOnly, '/api/v1/pbx') ||
    matchPrefix(pathOnly, '/api/v1/external-lines') ||
    matchPrefix(pathOnly, '/api/v1/calls') ||
    pathOnly === '/api/inside/calls' ||
    pathOnly === '/api/inside/vault'
  ) {
    return 'tools.meetings_pbx_inside'
  }

  // 20. Automations & My Lists
  if (matchPrefix(pathOnly, '/api/automations')) {
    return 'governance.admin_console'
  }
  if (matchPrefix(pathOnly, '/api/lists')) {
    return ['crm.leads_create_edit', 'tools.document_word_pdf_studio']
  }

  // 21. Generic Entity Ledger CRUD (/api/e/:entity...)
  if (pathOnly.startsWith('/api/e/')) {
    const entityKey = pathOnly.slice('/api/e/'.length).split('/')[0] ?? ''
    if (method !== 'GET' && ENTITY_WRITE_PERMISSIONS[entityKey]) return ENTITY_WRITE_PERMISSIONS[entityKey]!
    if (entityKey && ENTITY_PERMISSIONS[entityKey]) {
      return ENTITY_PERMISSIONS[entityKey]!
    }
  }

  return null
}
