import { BW_ROLE_PERMISSIONS, DOCUMENT_TEMPLATE_ROLES, EMPLOYEE_RECORD_ROLES, type BwRole } from './bw-staff-access'
import { ENTITIES } from './entities'
import { canAccessPermission, ENTITY_PERMISSIONS, resolveEffectiveRbac } from './rbac-matrix'

export const RESTRICTED_HR_PII_ENTITIES = new Set([
  'employees',
  'payslips',
  'hr_documents',
  'employee_warnings',
  'immigration_cases',
  'hr_lifecycle_cases',
])

export const AI_ADMIN_ENTITIES = new Set(['ai_agents', 'ai_runs', 'ai_actions', 'voice_calls'])

export const AI_ADMIN_ROLES: ReadonlySet<string> = new Set(['OWNER', 'OFFICE_ADMIN', 'IT_MARKETING'])

/** Records with a rule of their own on top of the module right; the server applies the same ones. */
function passesSpecialRules(key: string, role: BwRole): boolean {
  if (RESTRICTED_HR_PII_ENTITIES.has(key) && !EMPLOYEE_RECORD_ROLES.has(role)) return false
  if (key === 'doc_templates' && !DOCUMENT_TEMPLATE_ROLES.has(role)) return false
  return !AI_ADMIN_ENTITIES.has(key) || AI_ADMIN_ROLES.has(role)
}

/**
 * Record types whose `/e/<entity>` page really loads for this role: the server needs both the entity's
 * RBAC permission and view access to its module.
 * For the signed-in person the browser uses the list `/api/meta` returns, which is the same rule.
 */
export function resolveOpenEntities(role: BwRole): ReadonlySet<string> {
  const effective = resolveEffectiveRbac(role)
  const modules = BW_ROLE_PERMISSIONS[role]
  return new Set(
    Object.entries(ENTITIES)
      .filter(
        ([key, def]) =>
          (modules === '*' || Boolean(modules[def.module]?.includes('view'))) &&
          passesSpecialRules(key, role) &&
          canAccessPermission(effective, ENTITY_PERMISSIONS[key], role === 'OWNER'),
      )
      .map(([key]) => key),
  )
}
