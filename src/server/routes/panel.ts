import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { getDef } from '../engine'
import { bad, forbidden, nowIso } from '../util'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

export const panelRoutes: FastifyPluginAsync = async app => {
  app.get('/api/panel/:entity/:id', async req => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const id = idOf(rawId)

    const comments = q.all(
      `SELECT c.*, u.name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.entity = ? AND c.record_id = ? AND c.deleted_at IS NULL ORDER BY c.id DESC LIMIT 200`,
      entity,
      id,
    )
    const tags = q
      .all<{ tag: string }>(`SELECT tag FROM record_tags WHERE entity = ? AND record_id = ? ORDER BY tag`, entity, id)
      .map(r => r.tag)
    const links = q.all(
      `SELECT * FROM record_links WHERE (entity = ? AND record_id = ?) OR (to_entity = ? AND to_id = ?) ORDER BY id DESC LIMIT 100`,
      entity,
      id,
      entity,
      id,
    )
    const likes = q.val<number>(`SELECT COUNT(*) FROM record_likes WHERE entity = ? AND record_id = ?`, entity, id) ?? 0
    const likedByMe =
      (q.val<number>(
        `SELECT COUNT(*) FROM record_likes WHERE entity = ? AND record_id = ? AND user_id = ?`,
        entity,
        id,
        req.user!.id,
      ) ?? 0) > 0
    const history = q.all(
      `SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.entity = ? AND a.record_id = ? ORDER BY a.id DESC LIMIT 80`,
      entity,
      id,
    )

    return { ok: true, comments, tags, links, likes, likedByMe, history }
  })

  app.post('/api/panel/:entity/:id/comments', async (req, reply) => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const id = idOf(rawId)
    const b = body<{ body?: string }>(req)
    const text = String(b.body ?? '').trim()
    if (!text) throw bad('Comment text is required')
    const now = nowIso()
    const cid = q.insert(
      `INSERT INTO comments(entity, record_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)`,
      entity,
      id,
      req.user!.id,
      text.slice(0, 4000),
      now,
    )
    logAudit(reqCtx(req), entity, id, 'comment')
    reply.code(201)
    return { ok: true, id: cid, body: text, created_at: now }
  })

  app.delete('/api/panel/:entity/:id/comments/:cid', async req => {
    const { entity, id: rawId, cid } = req.params as { entity: string; id: string; cid: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const id = idOf(rawId)
    const commentId = idOf(cid)
    const cur = q.get<{ user_id: number }>(`SELECT user_id FROM comments WHERE id = ? AND entity = ? AND record_id = ?`, commentId, entity, id)
    if (!cur) throw bad('Comment not found')
    if (Number(cur.user_id) !== Number(req.user!.id) && !req.user!.isOwner) {
      throw forbidden('You can only delete your own comments')
    }
    q.run(`UPDATE comments SET deleted_at = ? WHERE id = ?`, nowIso(), commentId)
    return { ok: true }
  })

  app.post('/api/panel/:entity/:id/tags', async req => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'edit')
    const id = idOf(rawId)
    const tag = String(body<{ tag?: string }>(req).tag ?? '').trim().slice(0, 40)
    if (!tag) throw bad('Tag is required')
    q.run(
      `INSERT INTO record_tags(entity, record_id, tag, created_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(entity, record_id, tag) DO NOTHING`,
      entity,
      id,
      tag,
      req.user!.id,
      nowIso(),
    )
    return { ok: true, tag }
  })

  app.delete('/api/panel/:entity/:id/tags/:tag', async req => {
    const { entity, id: rawId, tag } = req.params as { entity: string; id: string; tag: string }
    const def = getDef(entity)
    need(req, def.module, 'edit')
    q.run(`DELETE FROM record_tags WHERE entity = ? AND record_id = ? AND tag = ?`, entity, idOf(rawId), decodeURIComponent(tag))
    return { ok: true }
  })

  app.post('/api/panel/:entity/:id/links', async (req, reply) => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'edit')
    const id = idOf(rawId)
    const b = body<{ to_entity?: string; to_id?: unknown; relation?: string; note?: string }>(req)
    const toEntity = String(b.to_entity ?? '').trim()
    getDef(toEntity)
    const toId = idOf(b.to_id)
    const note = String(b.note ?? b.relation ?? 'related').slice(0, 200)
    const now = nowIso()
    const lid = q.insert(
      `INSERT INTO record_links(entity, record_id, to_entity, to_id, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(entity, record_id, to_entity, to_id) DO UPDATE SET note = excluded.note`,
      entity,
      id,
      toEntity,
      toId,
      note,
      req.user!.id,
      now,
    )
    reply.code(201)
    return { ok: true, id: lid }
  })

  app.post('/api/panel/:entity/:id/like', async req => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const id = idOf(rawId)
    const exists = q.val<number>(
      `SELECT COUNT(*) FROM record_likes WHERE entity = ? AND record_id = ? AND user_id = ?`,
      entity,
      id,
      req.user!.id,
    )
    if (exists) {
      q.run(`DELETE FROM record_likes WHERE entity = ? AND record_id = ? AND user_id = ?`, entity, id, req.user!.id)
    } else {
      q.run(
        `INSERT INTO record_likes(entity, record_id, user_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        entity,
        id,
        req.user!.id,
        nowIso(),
      )
    }
    const likes = q.val<number>(`SELECT COUNT(*) FROM record_likes WHERE entity = ? AND record_id = ?`, entity, id) ?? 0
    return { ok: true, liked: !exists, likes }
  })
}
