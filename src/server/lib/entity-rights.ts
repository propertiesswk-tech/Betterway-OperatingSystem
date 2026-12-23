import type { SessionUser } from '../auth'
import { ENTITY_WRITE_PERMISSIONS } from '../../shared/rbac-matrix'
import type { EntityDef } from '../../shared/types'
import { can } from '../engine'
import { userHasRbacPermission } from './rbac-enforce'

export interface EntityRights {
  create: boolean
  edit: boolean
  delete: boolean
  export: boolean
}

/** Accounts, roles and keys are changed on their own screens, where sign-in and approval rules apply. */
const OWN_SCREEN = new Set(['users', 'roles', 'api_keys', 'webhooks'])

/** What this person may do with one record type. The lists show only these buttons; the server checks again. */
export function entityRights(user: SessionUser, def: EntityDef): EntityRights {
  const writable = !def.readonlyApi && !def.child && userHasRbacPermission(user, ENTITY_WRITE_PERMISSIONS[def.key])
  const onList = writable && !OWN_SCREEN.has(def.key)
  return {
    create: onList && can(user, def.module, 'create'),
    edit: onList && can(user, def.module, 'edit'),
    delete: onList && !def.noDelete && can(user, def.module, 'delete'),
    export: can(user, def.module, 'export'),
  }
}
