import type { FastifyPluginAsync } from 'fastify'
import { ENTITIES, MODULE_DEFS } from '../../shared/entities'
import { PIPELINE_STAGES } from '../../shared/mortgage/workflow'
import { assertV1BaseModelIntegrity } from '../../shared/v1-base-lock'
import { canViewEntity } from '../engine'
import { canUserAccessEntityRbac, getUserEffectiveRbac } from '../lib/rbac-enforce'
import { listAvailableStaffPortraitSlugs } from '../lib/staff-portraits'
import { publicSettings } from '../settings'

export const metaRoutes: FastifyPluginAsync = async app => {
  app.get('/api/meta', async req => {
    const user = req.user!
    const rbacPermissions = getUserEffectiveRbac(user)
    const visibleEntities: Record<string, any> = {}
    for (const [key, def] of Object.entries(ENTITIES)) {
      if (canViewEntity(def, { user }) && canUserAccessEntityRbac(user, key)) {
        visibleEntities[key] = def
      }
    }
    return {
      ok: true,
      user,
      role: user.role_name,
      bw_role: user.bw_role,
      isOwner: user.isOwner,
      permissions: user.permissions,
      rbacPermissions,
      modules: MODULE_DEFS,
      entities: visibleEntities,
      pipelineStages: PIPELINE_STAGES,
      settings: publicSettings(),
      staffPortraitSlugs: listAvailableStaffPortraitSlugs(),
      v1BaseModel: assertV1BaseModelIntegrity(),
    }
  })
}
