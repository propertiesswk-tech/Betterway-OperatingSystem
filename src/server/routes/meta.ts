import type { FastifyPluginAsync } from 'fastify'
import { ENTITIES, MODULE_DEFS } from '../../shared/entities'
import { PIPELINE_STAGES } from '../../shared/mortgage/workflow'
import { assertV1BaseModelIntegrity } from '../../shared/v1-base-lock'
import { can } from '../engine'
import { publicSettings } from '../settings'

export const metaRoutes: FastifyPluginAsync = async app => {
  app.get('/api/meta', async req => {
    const user = req.user!
    const visibleEntities: Record<string, any> = {}
    for (const [key, def] of Object.entries(ENTITIES)) {
      if (can(user, def.module, 'view')) {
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
      modules: MODULE_DEFS,
      entities: visibleEntities,
      pipelineStages: PIPELINE_STAGES,
      settings: publicSettings(),
      v1BaseModel: assertV1BaseModelIntegrity(),
    }
  })
}
