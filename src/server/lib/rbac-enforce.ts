import {
  isOwnerBwUser,
  resolveBwRole,
  type BwAccessUser,
  type BwRole,
} from '../../shared/bw-staff-access'
import {
  canAccessPermission,
  ENTITY_PERMISSIONS,
  RBAC_PERMISSION_MAP,
  resolveEffectiveRbac,
  type RbacPermRequirement,
  type RbacUserOverrideMap,
} from '../../shared/rbac-matrix'
import { hasExplicitModuleGrant } from '../../shared/entity-access'
import { getSetting, setSettings } from '../settings'
import { forbidden } from '../util'

export type RoleOverridesMap = Record<string, Record<string, boolean>>
export type AllUserOverridesMap = Record<string, RbacUserOverrideMap>

function isPlainRecord(v: unknown): v is Record<string, any> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

export function getRoleRbacOverrides(): RoleOverridesMap {
  const raw = getSetting('rbac_matrix_overrides')
  if (!isPlainRecord(raw)) return {}
  const out: RoleOverridesMap = {}
  for (const [roleKey, perms] of Object.entries(raw)) {
    if (!isPlainRecord(perms)) continue
    const cleanPerms: Record<string, boolean> = {}
    for (const [pk, pv] of Object.entries(perms)) {
      if (pk in RBAC_PERMISSION_MAP && typeof pv === 'boolean') {
        cleanPerms[pk] = pv
      }
    }
    if (Object.keys(cleanPerms).length > 0) out[roleKey] = cleanPerms
  }
  return out
}

export function getAllUserRbacOverrides(): AllUserOverridesMap {
  const raw = getSetting('rbac_user_overrides')
  if (!isPlainRecord(raw)) return {}
  const out: AllUserOverridesMap = {}
  for (const [uid, perms] of Object.entries(raw)) {
    if (!isPlainRecord(perms)) continue
    const cleanPerms: RbacUserOverrideMap = {}
    for (const [pk, pv] of Object.entries(perms)) {
      if (pk in RBAC_PERMISSION_MAP && typeof pv === 'boolean') {
        cleanPerms[pk] = pv
      }
    }
    if (Object.keys(cleanPerms).length > 0) out[String(uid)] = cleanPerms
  }
  return out
}

export function getUserRbacOverrides(userId: number | string | null | undefined): RbacUserOverrideMap {
  if (userId === null || userId === undefined || userId === '') return {}
  return getAllUserRbacOverrides()[String(userId)] ?? {}
}

export function saveUserRbacOverrides(
  userId: number | string,
  targetRole: BwRole,
  patch: Record<string, boolean | null | undefined>,
): RbacUserOverrideMap {
  const uid = String(userId)
  const all = getAllUserRbacOverrides()
  const current: RbacUserOverrideMap = { ...(all[uid] ?? {}) }

  for (const [key, val] of Object.entries(patch)) {
    const def = RBAC_PERMISSION_MAP[key]
    if (!def) continue
    if (targetRole === 'OWNER' || def.ownerLocked) {
      delete current[key]
      continue
    }
    if (val === null || val === undefined) {
      delete current[key]
    } else if (typeof val === 'boolean') {
      current[key] = val
    }
  }

  if (Object.keys(current).length === 0) {
    delete all[uid]
  } else {
    all[uid] = current
  }
  setSettings({ rbac_user_overrides: all })
  return current
}

export function resetUserRbacOverrides(userId: number | string): void {
  const uid = String(userId)
  const all = getAllUserRbacOverrides()
  if (uid in all) {
    delete all[uid]
    setSettings({ rbac_user_overrides: all })
  }
}

export function isExternalInsideCollaborator(user: BwAccessUser | null | undefined): boolean {
  if (!user || !user.party_id || user.id === undefined || user.id === null) return false
  const ov = getUserRbacOverrides(user.id)
  return ov['tools.meetings_pbx_inside'] === true
}

export function getUserEffectiveRbac(user: BwAccessUser | null | undefined): Record<string, boolean> {
  if (!user) return resolveEffectiveRbac(null)
  if (user.party_id) {
    const base = resolveEffectiveRbac(null)
    if (isExternalInsideCollaborator(user)) {
      base['tools.meetings_pbx_inside'] = true
    }
    return base
  }
  const role = resolveBwRole(user)
  if (!role) return resolveEffectiveRbac(null)
  if (role === 'OWNER') return resolveEffectiveRbac('OWNER')
  const roleOverrides = getRoleRbacOverrides()
  const userOverrides = user.id !== undefined && user.id !== null ? getUserRbacOverrides(user.id) : undefined
  return resolveEffectiveRbac(role, roleOverrides, userOverrides)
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
    throw forbidden('Access restricted by Owner permission policy')
  }
}

/**
 * Checks whether an Owner explicitly granted a non-ownerLocked RBAC override (at role or user level)
 * that unlocks `module` for `user`. Used by `engine.can()` so per-user Owner grants work end-to-end
 * without ever relaxing security when no Owner override exists!
 */
export function hasExplicitOwnerOverrideForModule(
  user: BwAccessUser | null | undefined,
  module: string,
): boolean {
  if (!user || user.party_id) return false
  const role = resolveBwRole(user)
  if (!role || role === 'OWNER') return false
  return hasExplicitModuleGrant(role, module, getRoleRbacOverrides(), getUserRbacOverrides(user.id))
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
    matchPrefix(pathOnly, '/api/v1/portal') ||
    matchPrefix(pathOnly, '/api/v1/partner-portal') ||
    matchPrefix(pathOnly, '/api/demo') ||
    matchPrefix(pathOnly, '/api/app') ||
    pathOnly === '/api/v1/attendance/hikvision' ||
    pathOnly === '/api/v1/attendance/checkin' ||
    pathOnly === '/api/v1/attendance/qr-terminal' ||
    pathOnly === '/api/v1/rates/cron-sync' ||
    pathOnly === '/api/v1/case-logins/bank-mail-webhook' ||
    matchPrefix(pathOnly, '/api/push') ||
    matchPrefix(pathOnly, '/api/notifications') ||
    matchPrefix(pathOnly, '/api/v1/notifications') ||
    matchPrefix(pathOnly, '/api/home') ||
    matchPrefix(pathOnly, '/api/work') ||
    matchPrefix(pathOnly, '/api/layout') ||
    matchPrefix(pathOnly, '/api/sync') ||
    matchPrefix(pathOnly, '/api/files') ||
    // Record files check the record's own access rules (task, enquiry, case, case file, Owner decision).
    matchPrefix(pathOnly, '/api/v1/files') ||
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
    pathOnly === '/api/v1/attendance/history' ||
    pathOnly === '/api/v1/my-day' ||
    matchPrefix(pathOnly, '/api/v1/mobile') ||
    pathOnly === '/api/v1/bootstrap' ||
    pathOnly === '/api/v1/dashboard' ||
    matchPrefix(pathOnly, '/api/v1/tasks') ||
    pathOnly === '/api/v1/offline-sync' ||
    pathOnly === '/api/reception-qr/punch' ||
    pathOnly === '/api/inside/bootstrap' ||
    pathOnly === '/api/inside/live-ack' ||
    pathOnly === '/api/inside/stream' ||
    pathOnly === '/api/inside/update-status' ||
    pathOnly === '/api/inside/summary' ||
    pathOnly === '/api/utilities/search' ||
    pathOnly === '/api/v1/utilities/search' ||
    pathOnly === '/api/bw-ops/dashboard' ||
    (pathOnly === '/api/v1/office/commissions' && method === 'GET') ||
    (pathOnly === '/api/v1/office/warnings' && method === 'GET') ||
    (pathOnly === '/api/v1/onboarding-kits' && method === 'GET') ||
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

  // 3. Social Media Hub & Campaign Management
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

  // 6. Mortgage Desk & 3-Bank Proposals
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

  // 7. Case Logins & Permanent Ref Timeline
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

  // 9. Owner Suite, Decisions, Fast-Track & Seals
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

  // 12. Document Studio (40 Corporate Templates)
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

  // 14. HR, Team Dossiers, Company & Staff Vault, WPS, Reception QR, Field GPS & Digital Cards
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
  if (matchPrefix(pathOnly, '/api/admin') || pathOnly === '/api/settings') {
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

  // 18. Utilities (Excel, Word Studio, Translator, OCR)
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

  // 20. Automations & Custom Lists
  if (matchPrefix(pathOnly, '/api/automations')) {
    return ['governance.admin_console', 'crm.routing_rules_manage']
  }
  if (matchPrefix(pathOnly, '/api/lists')) {
    return ['crm.leads_create_edit', 'tools.document_word_pdf_studio']
  }

  // 21. Generic Entity Ledger CRUD (/api/e/:entity...)
  if (pathOnly.startsWith('/api/e/')) {
    const entityKey = pathOnly.slice('/api/e/'.length).split('/')[0] ?? ''
    if (entityKey && ENTITY_PERMISSIONS[entityKey]) {
      return ENTITY_PERMISSIONS[entityKey]!
    }
  }

  return null
}
