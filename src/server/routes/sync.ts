import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { nowIso } from '../util'

export const syncRoutes: FastifyPluginAsync = async app => {
  app.get('/api/sync/changes', async req => {
    const user = req.user!
    const query = (req.query ?? {}) as { since?: string; limit?: string }
    const since = query.since ? String(query.since).trim() : ''
    const limit = Math.min(200, Math.max(10, Number(query.limit || 80)))

    const changes = since
      ? q.all(
          `SELECT id, at, entity, record_id, action FROM audit_log WHERE at >= ? ORDER BY id DESC LIMIT ?`,
          since,
          limit,
        )
      : q.all(`SELECT id, at, entity, record_id, action FROM audit_log ORDER BY id DESC LIMIT ?`, limit)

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
