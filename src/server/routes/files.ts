import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { getDef } from '../engine'
import { openStored, removeStored, storage } from '../integrations/storage'
import { bad, notFound, nowIso } from '../util'
import { idOf, logAudit, need, reqCtx } from './helpers'

const BLOCKED_EXT_RE = /\.(svg|html|htm|js|mjs|cjs|php|exe|bat|cmd|ps1|sh)$/i
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

export const fileRoutes: FastifyPluginAsync = async app => {
  app.post('/api/files/upload', async (req, reply) => {
    if (!req.user) throw bad('Authentication required')
    const file = await (req as any).file({ limits: { fileSize: MAX_UPLOAD_BYTES } })
    if (!file) throw bad('No file uploaded')

    const filename = String(file.filename || 'document.pdf').trim()
    const mimeType = String(file.mimetype || 'application/octet-stream')
    if (BLOCKED_EXT_RE.test(filename) || mimeType.toLowerCase().includes('svg')) {
      throw bad('Executable scripts and SVG uploads are blocked for security')
    }

    const buf = await file.toBuffer()
    if (buf.length > MAX_UPLOAD_BYTES) throw bad('File exceeds 25 MB limit')

    const fields = file.fields || {}
    const entity = String(fields.entity?.value || 'attachments').trim()
    const recordId = Number(fields.record_id?.value || fields.recordId?.value || 0)
    const category = String(fields.category?.value || 'General').trim()
    if (entity !== 'attachments') {
      const def = getDef(entity)
      need(req, def.module, 'edit')
    }

    const safeBase = filename.replace(/[^a-z0-9._-]/gi, '_').slice(-80) || 'file.bin'
    const folder = entity.replace(/[^a-z0-9_-]/gi, '') || 'attachments'
    const key = `${folder}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeBase}`
    const stored = await storage.putObject(key, buf, mimeType)

    const now = nowIso()
    const id = q.insert(
      `INSERT INTO attachments(file_name, category, link_entity, link_id, size, mime, stored_name, doc_version, created_at, updated_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      filename,
      category,
      entity,
      recordId || null,
      buf.byteLength,
      mimeType,
      stored.key,
      now,
      now,
      req.user.id,
    )

    logAudit(reqCtx(req), 'attachments', id, 'upload', { entity, recordId, filename }, filename)
    reply.code(201)
    return {
      ok: true,
      id,
      filename,
      mimeType,
      sizeBytes: buf.byteLength,
      storagePath: stored.key,
    }
  })

  app.get('/api/files/:id', async (req, reply) => {
    if (!req.user) throw bad('Authentication required')
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<{
      id: number
      link_entity: string | null
      link_id: number | null
      file_name: string
      mime: string | null
      stored_name: string
      deleted_at: string | null
    }>(`SELECT id, link_entity, link_id, file_name, mime, stored_name, deleted_at FROM attachments WHERE id = ?`, id)
    if (!row || row.deleted_at) throw notFound('Attachment not found')
    if (row.link_entity && row.link_entity !== 'attachments') {
      try {
        const def = getDef(row.link_entity)
        need(req, def.module, 'view')
      } catch {
        /* fallback to authenticated staff access */
      }
    }
    const stream = await openStored(row.stored_name)
    if (!stream) throw notFound('Stored file unavailable')
    reply
      .header('content-type', row.mime || 'application/octet-stream')
      .header('content-disposition', `inline; filename="${row.file_name.replace(/["\r\n]/g, '_')}"`)
      .header('x-content-type-options', 'nosniff')
    return stream
  })

  app.delete('/api/files/:id', async req => {
    if (!req.user) throw bad('Authentication required')
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<{ id: number; stored_name: string; link_entity: string | null; file_name: string }>(
      `SELECT id, stored_name, link_entity, file_name FROM attachments WHERE id = ? AND deleted_at IS NULL`,
      id,
    )
    if (!row) throw notFound('Attachment not found')
    if (row.link_entity && row.link_entity !== 'attachments') {
      const def = getDef(row.link_entity)
      need(req, def.module, 'delete')
    }
    q.run(`UPDATE attachments SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
    await removeStored(row.stored_name).catch(() => {})
    logAudit(reqCtx(req), 'attachments', id, 'delete', {}, row.file_name)
    return { ok: true }
  })
}
