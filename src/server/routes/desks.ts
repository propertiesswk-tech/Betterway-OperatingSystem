import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { ENTITIES } from '../../shared/entities'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { departmentForRole, resolvePermittedSidebarFolders } from '../../shared/rbac-matrix'
import { SIDEBAR_CATALOG_ITEMS } from '../../shared/sidebar-catalog'
import type { EntityDef } from '../../shared/types'
import { q } from '../db'
import { can, canViewEntity } from '../engine'
import { canUserAccessEntityRbac, getUserEffectiveRbac } from '../lib/rbac-enforce'
import { forbidden, notFound, safeJson } from '../util'
import { readLayout } from './layout'

/**
 * The desk list for the phone app: exactly the OS sidebar for this person, from the same catalogue and the same
 * fixed access rules, minus the desks and folders hidden under Customise UI. The app never keeps a list of its own.
 */
type User = NonNullable<FastifyRequest['user']>

interface UiConfig {
  hiddenFolders?: string[]
  hiddenNavItems?: string[]
  renamedFolders?: Record<string, string>
  renamedNavItems?: Record<string, string>
}

const uiConfig = (): UiConfig => {
  const raw = safeJson(q.val<string>(`SELECT value FROM settings WHERE key = 'ui_customisation_v1'`) ?? '{}', {})
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as UiConfig) : {}
}

const canOpen = (user: User, def: EntityDef) => !def.child && canViewEntity(def, { user }) && canUserAccessEntityRbac(user, def.key)

/** Accounts and roles are changed under Staff Accounts, where sign-in and approval rules apply. */
const READ_ONLY_HERE = new Set(['users', 'roles', 'api_keys', 'webhooks'])

const rights = (user: User, def: EntityDef) => {
  const open = !def.readonlyApi && !READ_ONLY_HERE.has(def.key)
  return { create: open && can(user, def.module, 'create'), edit: open && can(user, def.module, 'edit') }
}

export const desksRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/v1/desks', async (req) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const role = resolveBwRole(user)
    const owner = isOwnerBwUser(user)
    const ui = uiConfig()
    const layout = readLayout()
    const hiddenFolders = new Set([...(ui.hiddenFolders ?? []), ...layout.hidden_sections])
    const hiddenItems = new Set([...(ui.hiddenNavItems ?? []), ...layout.hidden_items])
    const open = new Set(Object.values(ENTITIES).filter((d) => canOpen(user, d)).map((d) => d.key))
    const about = new Map(SIDEBAR_CATALOG_ITEMS.map((i) => [i.id, i.description ?? '']))
    const folders = resolvePermittedSidebarFolders(getUserEffectiveRbac(user), owner, open)
      .filter((f) => !hiddenFolders.has(f.id))
      .map((f) => ({
        id: f.id,
        title: ui.renamedFolders?.[f.id] || f.title,
        desks: f.desks
          .filter((d) => !hiddenItems.has(d.id) && !hiddenItems.has(d.path))
          .map((d) => ({ ...d, label: ui.renamedNavItems?.[d.id] || d.label, description: about.get(d.id) ?? '' })),
      }))
      .filter((f) => f.desks.length)
    const department = departmentForRole(role)
    return { ok: true, role, department: department ? { id: department.id, name: department.label } : null, folders, records: [...open].map((key) => ({ key, plural: ENTITIES[key]!.plural })) }
  })

  /** One record type's fields, so the app draws the same list and form as the OS. */
  app.get('/api/v1/desks/:entity', async (req) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const def = ENTITIES[(req.params as { entity: string }).entity]
    if (!def) throw notFound('Unknown desk')
    if (!canOpen(user, def)) throw forbidden("This desk is not part of your department's access")
    return {
      ok: true,
      desk: {
        key: def.key,
        label: def.label,
        plural: def.plural,
        description: def.description ?? '',
        title: def.title,
        statusField: def.statusField ?? null,
        ...rights(user, def),
        fields: def.fields
          .filter((f) => !f.secret && !f.writeOnly && !f.virtual && !f.hidden)
          .map((f) => ({
            name: f.name,
            label: f.label,
            type: f.type,
            required: Boolean(f.required),
            readonly: Boolean(f.readonly || f.computed),
            list: Boolean(f.list),
            section: f.section ?? '',
            help: f.help ?? '',
            ref: f.ref ?? null,
            default: f.default ?? null,
            options: (f.options ?? []).map((o) => (typeof o === 'string' ? { value: o, label: o } : { value: o.value, label: o.label ?? o.value })),
          })),
      },
    }
  })

  /** Desks hidden in the OS that are also tabs in the app. */
  app.get('/api/v1/office/ui-config', async (req) => {
    if (req.user!.party_id) throw forbidden('Staff only')
    const hidden = new Set(uiConfig().hiddenNavItems ?? [])
    const hiddenNav = [...(hidden.has('sb-mw-pipeline') ? ['app:pipeline'] : []), ...(hidden.has('sb-op-team-hr') ? ['app:team'] : [])]
    return { ok: true, config: { hiddenNav } }
  })
}
