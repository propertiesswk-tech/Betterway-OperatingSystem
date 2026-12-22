import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { ENTITIES } from '../../shared/entities'
import { canViewEntity } from '../engine'
import { canUserAccessEntityRbac } from '../lib/rbac-enforce'
import { nowIso } from '../util'

export const syncRoutes: FastifyPluginAsync = async app => {
  app.get('/api/sync/changes', async req => {
    const user = req.user!
    const query = (req.query ?? {}) as { since?: string; limit?: string }
    const since = query.since ? String(query.since).trim() : ''
    const limit = Math.min(200, Math.max(10, Number(query.limit || 80)))

    // Only record types this person can open, and never who changed what.
    const open = Object.entries(ENTITIES)
      .filter(([key, def]) => canViewEntity(def, { user }) && canUserAccessEntityRbac(user, key))
      .map(([key]) => key)
    const marks = open.map(() => '?').join(',')
    const changes = open.length
      ? q.all<{ id: number; at: string; entity: string; action: string }>(
          `SELECT id, at, entity, action FROM audit_log WHERE entity IN (${marks})${since ? ' AND at >= ?' : ''} ORDER BY id DESC LIMIT ?`,
          ...open,
          ...(since ? [since] : []),
          limit,
        )
      : []

    const unreadNotifications =
      q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL`, user.id) ?? 0

    return {
      ok: true,
      serverTime: nowIso(),
      cursor: changes[0]?.at ?? since ?? nowIso(),
      changes,
      unreadNotifications,
    }
  })
}
