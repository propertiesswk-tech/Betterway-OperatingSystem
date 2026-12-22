import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import type { SessionUser } from '../auth'
import { q } from '../db'
import { assertEntityView, can, getDef, getRecord } from '../engine'
import type { EntityDef } from '../../shared/types'
import { openStored, removeStored, storage } from '../integrations/storage'
import { bad, forbidden, notFound, nowIso } from '../util'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { isFileOnVisibleClientLine } from './chat'
import { idOf, logAudit, need, reqCtx } from './helpers'
import { registerUploadPurpose } from '../lib/uploads'
import { BLOCKED_MIME_RE, BLOCKED_NAME_RE, insertAttachment, resolveRecord, typeOfLink } from './record-files'

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

export interface AttachmentAccessRow {
  id: number
  link_entity: string | null
  link_id: number | null
  created_by: number | null
}

const isOwner = (user: SessionUser) => !user.party_id && (user.isOwner || isOwnerBwUser(user))

function defOf(entity: string): EntityDef | null {
  try {
    return getDef(entity)
  } catch {
    return null
  }
}

/**
 * Whether this person may open a stored attachment. The record it belongs to decides, by the same rules as the
 * record's own screens; the person who added a file and the Owners can always open it.
 * - Task, enquiry, mortgage case, case file and Owner approval files: as in the phone app (`resolveRecord`),
 *   or as the record's web screen allows.
 * - Files of any other record: whoever can open that record (module permission, advisor and client row scoping,
 *   HR restrictions). Files linked to a record type but no record: whoever can view that kind of record.
 * - Files with no record (chat attachments): the members of a chat where the file was shared; files on client
 *   WhatsApp lines are open to whoever can open that line.
 * Client and partner portal logins only ever open files they added themselves.
 */
export function canOpenAttachment(user: SessionUser, row: AttachmentAccessRow): boolean {
  if (isOwner(user)) return true
  if (row.created_by != null && Number(row.created_by) === Number(user.id)) return true
  if (user.party_id) return false

  const entity = String(row.link_entity || '').trim()
  const linkId = Number(row.link_id || 0)
  const ctx = { user }

  const type = typeOfLink(entity)
  if (type && linkId) {
    const rawId = type === 'approval' ? `${entity.slice('decision_'.length)}:${linkId}` : linkId
    try {
      resolveRecord(user, type, rawId)
      return true
    } catch {
      /* the record's web screen may still allow it, below */
    }
  }

  if (entity && entity !== 'attachments') {
    const def = defOf(entity)
    if (!def) return false
    try {
      if (linkId) getRecord(def, linkId, ctx, { children: false })
      else assertEntityView(def, ctx)
      return true
    } catch {
      return false
    }
  }

  const sharedInChat = q.get(
    `SELECT 1 AS ok FROM chat_messages m JOIN chat_members c ON c.thread_id = m.thread_id AND c.user_id = ?
     WHERE m.file_stored = ? AND m.deleted_at IS NULL LIMIT 1`,
    user.id,
    String(row.id),
  )
  if (sharedInChat) return true
  return isFileOnVisibleClientLine(user, Number(row.id))
}

// Any size, in pieces: the same rules as the one-request upload below.
registerUploadPurpose('document', {
  check(user, target, file) {
    if (BLOCKED_NAME_RE.test(file.fileName) || BLOCKED_MIME_RE.test(file.mime)) throw bad('Web pages, SVG, scripts and installers cannot be uploaded')
    const entity = String(target.entity || 'attachments').trim()
    if (entity === 'attachments') return
    const def = getDef(entity)
    if (!can(user, def.module, 'edit')) throw forbidden(`You do not have edit access to ${def.module}`)
    const recordId = Number(target.recordId || 0)
    if (recordId > 0) getRecord(def, recordId, { user }, { children: false })
  },
  finish(req, user, target, file) {
    const entity = String(target.entity || 'attachments').trim()
    const recordId = Number(target.recordId || 0)
    const id = insertAttachment(user, { ...file, category: String(target.category || 'General').trim().slice(0, 80), linkEntity: entity, linkId: recordId || null })
    logAudit(reqCtx(req), 'attachments', id, 'upload', { entity, recordId, filename: file.fileName }, file.fileName)
    return { id, filename: file.fileName, mimeType: file.mime, sizeBytes: file.size }
  },
})

export const fileRoutes: FastifyPluginAsync = async app => {
  app.post('/api/files/upload', async (req, reply) => {
    if (!req.user) throw bad('Authentication required')
    const file = await (req as any).file({ limits: { fileSize: MAX_UPLOAD_BYTES } })
    if (!file) throw bad('No file uploaded')

    const filename = String(file.filename || 'document.pdf').trim()
    const mimeType = String(file.mimetype || 'application/octet-stream').split(';')[0]!.trim().toLowerCase() || 'application/octet-stream'
    if (BLOCKED_NAME_RE.test(filename) || BLOCKED_MIME_RE.test(mimeType)) {
      file.file?.resume?.()
      throw bad('Web pages, SVG, scripts and installers cannot be uploaded')
    }

    // Read the file first: the web sends its fields after the file, and they are only parsed once it is read.
    const buf = await file.toBuffer()
    if (buf.length > MAX_UPLOAD_BYTES) throw bad('File exceeds 25 MB limit')

    const fields = file.fields || {}
    const entity = String(fields.entity?.value || 'attachments').trim()
    const recordId = Number(fields.record_id?.value || fields.recordId?.value || 0)
    const category = String(fields.category?.value || 'General').trim()
    if (entity !== 'attachments') {
      const def = getDef(entity)
      need(req, def.module, 'edit')
      // A file can only be added to a record the person can open.
      if (recordId > 0) getRecord(def, recordId, { user: req.user }, { children: false })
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

  // A file someone may not open answers "not found", so its existence is not revealed.
  app.get('/api/files/:id', async (req, reply) => {
    if (!req.user) throw bad('Authentication required')
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<AttachmentAccessRow & { file_name: string; mime: string | null; stored_name: string; deleted_at: string | null }>(
      `SELECT id, link_entity, link_id, created_by, file_name, mime, stored_name, deleted_at FROM attachments WHERE id = ?`,
      id,
    )
    if (!row || row.deleted_at || !canOpenAttachment(req.user, row)) throw notFound('Attachment not found')
    const stream = await openStored(row.stored_name)
    if (!stream) throw notFound('Stored file unavailable')
    const name = row.file_name.replace(/["\r\n\\]/g, '_')
    // A file stored as a web page, SVG or script is downloaded, never shown, so it cannot run on this site.
    const mime = String(row.mime || 'application/octet-stream').split(';')[0]!.trim().toLowerCase()
    const risky = BLOCKED_MIME_RE.test(mime) || BLOCKED_NAME_RE.test(row.file_name)
    reply
      .header('content-type', risky ? 'application/octet-stream' : row.mime || 'application/octet-stream')
      .header('content-disposition', `${risky ? 'attachment' : 'inline'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, no-store')
    return stream
  })

  // Removing: the person who added the file, an Owner, or someone who can open the file's record and may delete
  // that kind of record. Chat and other unlinked files: the person who added it, or an Owner.
  app.delete('/api/files/:id', async req => {
    if (!req.user) throw bad('Authentication required')
    const user = req.user
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<AttachmentAccessRow & { stored_name: string; file_name: string }>(
      `SELECT id, link_entity, link_id, created_by, stored_name, file_name FROM attachments WHERE id = ? AND deleted_at IS NULL`,
      id,
    )
    if (!row || !canOpenAttachment(user, row)) throw notFound('Attachment not found')
    const mine = row.created_by != null && Number(row.created_by) === Number(user.id)
    if (!mine && !isOwner(user)) {
      const entity = String(row.link_entity || '').trim()
      const def = entity && entity !== 'attachments' ? defOf(entity) : null
      if (!def || user.party_id || !can(user, def.module, 'delete')) {
        throw forbidden('Only the person who added this file, or an Owner, can remove it')
      }
    }
    q.run(`UPDATE attachments SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
    await removeStored(row.stored_name).catch(() => {})
    logAudit(reqCtx(req), 'attachments', id, 'delete', {}, row.file_name)
    return { ok: true }
  })
}
