import { BW_ROLE_PERMISSIONS, type BwRole } from './bw-staff-access'
import { ENTITIES } from './entities'
import {
  canAccessPermission,
  ENTITY_PERMISSIONS,
  MODULE_TO_RBAC_PERMS,
  RBAC_PERMISSION_MAP,
  resolveEffectiveRbac,
  type RbacUserOverrideMap,
} from './rbac-matrix'

type RoleOverrides = Record<string, Record<string, boolean>> | null | undefined

/**
 * True when an Owner explicitly granted this role or person a permission that unlocks `module`.
 * A role's default permissions do not count: those only open modules listed in `BW_ROLE_PERMISSIONS`.
 */
export function hasExplicitModuleGrant(
  role: BwRole,
  module: string,
  roleOverrides?: RoleOverrides,
  userOverrides?: RbacUserOverrideMap | null,
): boolean {
  if (role === 'OWNER') return false
  const roleOv = roleOverrides?.[role] ?? {}
  const userOv = userOverrides ?? {}
  return (MODULE_TO_RBAC_PERMS[module] ?? []).some(key => {
    const def = RBAC_PERMISSION_MAP[key]
    if (!def || def.ownerLocked) return false
    return userOv[key] ?? roleOv[key] ?? false
  })
}

/**
 * Record types whose `/e/<entity>` page really loads for this role and these Owner overrides:
 * the server needs both the entity's RBAC permission and view access to its module.
 * For the signed-in person the browser uses the list `/api/meta` returns, which is the same rule.
 */
export function resolveOpenEntities(
  role: BwRole,
  roleOverrides?: RoleOverrides,
  userOverrides?: RbacUserOverrideMap | null,
): ReadonlySet<string> {
  const effective = resolveEffectiveRbac(role, roleOverrides, userOverrides)
  const modules = BW_ROLE_PERMISSIONS[role]
  const canViewModule = (module: string) =>
    modules === '*' ||
    Boolean(modules[module]?.includes('view')) ||
    hasExplicitModuleGrant(role, module, roleOverrides, userOverrides)
  return new Set(
    Object.entries(ENTITIES)
      .filter(([key, def]) => canViewModule(def.module) && canAccessPermission(effective, ENTITY_PERMISSIONS[key], role === 'OWNER'))
      .map(([key]) => key),
  )
}
