// Files on a record in the phone app: a task, an enquiry, a mortgage case, a case file or an Owner decision.
// Anyone who may open the record may see its files and add more; files open in their own format (inline).
// Files are stored in `attachments` against the record, so the web OS lists the same files.
import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import type { SessionUser } from '../auth'
import { q } from '../db'
import { assertCaseLoginAccess, can } from '../engine'
import { getCaseLoginByIdOrRef } from '../domain/case-logins'
import { openStored, removeStored, storage } from '../integrations/storage'
import { registerUploadPurpose } from '../lib/uploads'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import { logAudit, reqCtx } from './helpers'
import { leadVisible } from './staff-day'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'

export const RECORD_TYPES = ['task', 'enquiry', 'case', 'case_file', 'approval'] as const
export type RecordType = (typeof RECORD_TYPES)[number]

const LINK_ENTITY: Record<Exclude<RecordType, 'approval'>, string> = {
  task: 'tasks',
  enquiry: 'leads',
  case: 'mortgage_cases',
  case_file: 'case_logins',
}
// Owner decisions come from several queues; each queue's id is only unique within it.
const DECISION_KINDS = new Set(['owner_approval', 'seal', 'withdrawal', 'delete', 'master_log', 'payout'])

/** Executables, scripts and markup are refused: they could run in a browser that opens them inline. */
export const BLOCKED_NAME_RE = /\.(svg|svgz|html?|xhtml|xml|js|mjs|cjs|php|exe|msi|apk|bat|cmd|ps1|sh|jar|dll|scr)$/i
// Exact types only: Word, Excel and PowerPoint types contain "openxmlformats", which must stay allowed.
export const BLOCKED_MIME_RE =
  /^(image\/svg\+xml|text\/html|application\/xhtml\+xml|text\/xml|application\/xml|text\/javascript|text\/ecmascript|application\/(x-)?javascript|application\/ecmascript|application\/x-msdownload|application\/x-sh|application\/x-msi|application\/java-archive|application\/vnd\.android\.package-archive)$/i
export const MAX_RECORD_FILE_BYTES = 25 * 1024 * 1024

const TASK_ALL_ROLES = new Set(['TEAM_MANAGER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN', 'HR_MANAGER'])
const CASE_ALL_ROLES = new Set(['OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'])

interface RecordRef {
  type: RecordType
  linkEntity: string
  linkId: number
  /** Set for a case file: its checklist documents are listed with the other files. */
  caseLoginId?: number
}

function staffOnly(req: FastifyRequest): SessionUser {
  const user = req.user
  if (!user) throw new HttpError(401, 'Authentication required')
  if (user.party_id) throw forbidden('Staff only')
  return user
}

function asType(raw: unknown): RecordType {
  const t = String(raw ?? '').trim() as RecordType
  if (!RECORD_TYPES.includes(t)) throw bad('Unknown record type')
  return t
}

const positiveId = (raw: unknown): number => {
  const n = Number(String(raw ?? '').trim())
  return Number.isInteger(n) && n > 0 ? n : 0
}

/**
 * The record a file belongs to, if this user may open it. Same rules as the screens that show the record;
 * a record the user may not open answers "not found", so its existence is not revealed.
 */
export function resolveRecord(user: SessionUser, type: RecordType, rawId: unknown): RecordRef {
  const owner = user.isOwner || isOwnerBwUser(user)
  const role = resolveBwRole(user) || ''
  const missing = notFound('Record not found')

  if (type === 'approval') {
    // "<kind>:<id>", e.g. "payout:12". Owner decisions are for the Owners only.
    const [kind, id] = String(rawId ?? '').split(':')
    const linkId = positiveId(id)
    if (!owner || !kind || !DECISION_KINDS.has(kind) || !linkId) throw missing
    return { type, linkEntity: `decision_${kind}`, linkId }
  }

  if (type === 'case_file') {
    const row = getCaseLoginByIdOrRef(String(rawId ?? ''))
    if (!row) throw missing
    try {
      assertCaseLoginAccess(row, user)
    } catch {
      throw missing
    }
    return { type, linkEntity: LINK_ENTITY.case_file, linkId: Number(row.id), caseLoginId: Number(row.id) }
  }

  const linkId = positiveId(rawId)
  if (!linkId) throw missing

  if (type === 'task') {
    const row = q.get<{ assignee_id: number | null; created_by: number | null }>(
      `SELECT assignee_id, created_by FROM tasks WHERE id = ? AND deleted_at IS NULL`,
      linkId,
    )
    if (!row) throw missing
    const mine = Number(row.assignee_id) === Number(user.id) || Number(row.created_by) === Number(user.id)
    if (!owner && !TASK_ALL_ROLES.has(role) && !mine) throw missing
    return { type, linkEntity: LINK_ENTITY.task, linkId }
  }

  if (type === 'enquiry') {
    const row = q.get<Record<string, any>>(`SELECT id, owner_id, created_by FROM leads WHERE id = ? AND deleted_at IS NULL`, linkId)
    if (!row || !leadVisible(user, row)) throw missing
    return { type, linkEntity: LINK_ENTITY.enquiry, linkId }
  }

  // Mortgage case: as on the phone's pipeline list.
  const row = q.get<Record<string, any>>(
    `SELECT id, advisor_id, team_manager_id, ops_manager_id, created_by FROM mortgage_cases WHERE id = ? AND deleted_at IS NULL`,
    linkId,
  )
  if (!row || (!owner && !can(user, 'mortgage', 'view'))) throw missing
  const mine = [row.advisor_id, row.team_manager_id, row.ops_manager_id, row.created_by].some(v => Number(v) === Number(user.id))
  if (!owner && !CASE_ALL_ROLES.has(role) && !mine) throw missing
  return { type, linkEntity: LINK_ENTITY.case, linkId }
}

/** Which record a stored attachment belongs to, as a type the phone understands. */
export function typeOfLink(linkEntity: string | null): RecordType | null {
  if (!linkEntity) return null
  if (linkEntity.startsWith('decision_')) return 'approval'
  const hit = (Object.entries(LINK_ENTITY) as [RecordType, string][]).find(([, e]) => e === linkEntity)
  return hit ? hit[0] : null
}

export interface RecordFileDto {
  id: string
  name: string
  mimeType: string
  sizeBytes: number
  category: string
  uploadedAt: string
  uploadedBy: string
  /** Path to open the file with the session (inline, in its own format). */
  url: string
  /** A checklist document of a case file; replaced from the checklist, not deleted here. */
  checklist?: boolean
  canDelete: boolean
}

function userNames(): Map<number, string> {
  return new Map(q.all<{ id: number; name: string }>(`SELECT id, name FROM users`).map(u => [Number(u.id), u.name]))
}

function attachmentDto(r: Record<string, any>, names: Map<number, string>, user: SessionUser): RecordFileDto {
  const owner = user.isOwner || isOwnerBwUser(user)
  return {
    id: String(r.id),
    name: String(r.file_name || 'file'),
    mimeType: String(r.mime || 'application/octet-stream'),
    sizeBytes: Number(r.size || 0),
    category: String(r.category || 'General'),
    uploadedAt: String(r.created_at || ''),
    uploadedBy: names.get(Number(r.created_by)) || '',
    url: `/api/v1/files/${r.id}`,
    canDelete: owner || Number(r.created_by) === Number(user.id),
  }
}

export function listRecordFiles(user: SessionUser, ref: RecordRef): RecordFileDto[] {
  const names = userNames()
  const files = q
    .all<Record<string, any>>(
      `SELECT id, file_name, mime, size, category, created_at, created_by FROM attachments
       WHERE link_entity = ? AND link_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 200`,
      ref.linkEntity,
      ref.linkId,
    )
    .map(r => attachmentDto(r, names, user))
  if (ref.caseLoginId) {
    const docs = q.all<Record<string, any>>(
      `SELECT id, doc_name, file_name, mime_type, file_size_bytes, uploaded_by, uploaded_at, updated_at FROM case_login_documents
       WHERE case_login_id = ? AND storage_path IS NOT NULL AND storage_path <> '' ORDER BY id ASC`,
      ref.caseLoginId,
    )
    for (const d of docs) {
      files.push({
        id: `doc-${d.id}`,
        name: String(d.file_name || d.doc_name || 'document'),
        mimeType: String(d.mime_type || 'application/octet-stream'),
        sizeBytes: Number(d.file_size_bytes || 0),
        category: String(d.doc_name || 'Document'),
        uploadedAt: String(d.uploaded_at || d.updated_at || ''),
        uploadedBy: String(d.uploaded_by || ''),
        url: `/api/v1/case-logins/${ref.caseLoginId}/documents/${d.id}/file`,
        checklist: true,
        canDelete: false,
      })
    }
  }
  return files
}

/** Records a stored file on its record. */
export function insertAttachment(user: { id: number }, f: { fileName: string; category: string; linkEntity: string | null; linkId: number | null; size: number; mime: string; stored: string }): number {
  const now = nowIso()
  return q.insert(
    `INSERT INTO attachments(file_name, category, link_entity, link_id, size, mime, stored_name, doc_version, created_at, updated_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    f.fileName, f.category, f.linkEntity, f.linkId, f.size, f.mime, f.stored, now, now, user.id,
  )
}

// Any size, in pieces: the same rules as the one-request upload below.
registerUploadPurpose('record-file', {
  check(user, target, file) {
    resolveRecord(user, asType(target.type), target.id)
    if (BLOCKED_NAME_RE.test(file.fileName) || BLOCKED_MIME_RE.test(file.mime)) throw bad('This kind of file cannot be uploaded. Use PDF, a photo, Word, Excel or another document.')
  },
  finish(req, user, target, file) {
    const ref = resolveRecord(user, asType(target.type), target.id)
    const category = String(target.category || 'General').slice(0, 80)
    const id = insertAttachment(user, { ...file, category, linkEntity: ref.linkEntity, linkId: ref.linkId })
    logAudit(reqCtx(req), 'attachments', id, 'upload', { type: ref.type, linkEntity: ref.linkEntity, linkId: ref.linkId }, file.fileName)
    const row = q.get<Record<string, any>>(`SELECT id, file_name, mime, size, category, created_at, created_by FROM attachments WHERE id = ?`, id)
    return { file: attachmentDto(row!, userNames(), user) }
  },
})

function safeStoredName(name: string): string {
  return name.replace(/[^a-z0-9._-]/gi, '_').slice(-80) || 'file.bin'
}

export const recordFileRoutes: FastifyPluginAsync = async app => {
  // List a record's files.
  app.get('/api/v1/files', async req => {
    const user = staffOnly(req)
    const qs = (req.query ?? {}) as Record<string, unknown>
    const ref = resolveRecord(user, asType(qs.type), qs.id)
    return { ok: true, files: listRecordFiles(user, ref) }
  })

  // Add one file to a record. Multipart fields: type, id, optional category, then the file.
  // The record and the file type are checked before any bytes are read.
  app.post('/api/v1/files', async (req, reply) => {
    const user = staffOnly(req)
    if (!req.isMultipart()) throw bad('Send the file as multipart form data')
    const fields: Record<string, string> = {}
    let ref: RecordRef | null = null
    let fileName = ''
    let mimeType = 'application/octet-stream'
    let buf: Buffer | null = null
    for await (const part of req.parts()) {
      if (part.type === 'field') {
        fields[part.fieldname] = String(part.value ?? '').trim()
        continue
      }
      if (buf) {
        part.file.resume()
        continue
      }
      fileName = String(part.filename || 'file').trim().slice(0, 180) || 'file'
      mimeType = String(part.mimetype || 'application/octet-stream').split(';')[0]!.trim().toLowerCase() || 'application/octet-stream'
      try {
        if (!fields.type || !fields.id) throw bad('Send type and id before the file')
        ref = resolveRecord(user, asType(fields.type), fields.id)
        if (BLOCKED_NAME_RE.test(fileName) || BLOCKED_MIME_RE.test(mimeType)) {
          throw bad('This kind of file cannot be uploaded. Use PDF, a photo, Word, Excel or another document.')
        }
      } catch (err) {
        part.file.resume()
        throw err
      }
      const chunks: Buffer[] = []
      let total = 0
      for await (const chunk of part.file) {
        total += chunk.length
        if (total > MAX_RECORD_FILE_BYTES) {
          part.file.resume()
          throw new HttpError(413, 'File is larger than 25 MB')
        }
        chunks.push(chunk)
      }
      buf = Buffer.concat(chunks)
    }
    if (!ref || !buf || !buf.length) throw bad('Choose a file to upload')
    const category = (fields.category || 'General').slice(0, 80)

    const key = `record-files/${ref.linkEntity}/${ref.linkId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeStoredName(fileName)}`
    const stored = await storage.putObject(key, buf, mimeType)
    const id = insertAttachment(user, { fileName, category, linkEntity: ref.linkEntity, linkId: ref.linkId, size: buf.byteLength, mime: mimeType, stored: stored.key })
    logAudit(reqCtx(req), 'attachments', id, 'upload', { type: ref.type, linkEntity: ref.linkEntity, linkId: ref.linkId }, fileName)
    reply.code(201)
    const row = q.get<Record<string, any>>(`SELECT id, file_name, mime, size, category, created_at, created_by FROM attachments WHERE id = ?`, id)
    return { ok: true, file: attachmentDto(row!, userNames(), user) }
  })

  const fileRow = (req: FastifyRequest) => {
    const user = staffOnly(req)
    const id = positiveId((req.params as { id: string }).id)
    const row = id
      ? q.get<Record<string, any>>(
          `SELECT id, file_name, mime, size, stored_name, link_entity, link_id, created_by FROM attachments WHERE id = ? AND deleted_at IS NULL`,
          id,
        )
      : undefined
    const type = typeOfLink(row?.link_entity ?? null)
    if (!row || !type) throw notFound('File not found')
    // Approvals keep their kind in the link: rebuild the "<kind>:<id>" the resolver expects.
    const rawId = type === 'approval' ? `${String(row.link_entity).slice('decision_'.length)}:${row.link_id}` : row.link_id
    try {
      resolveRecord(user, type, rawId)
    } catch {
      throw notFound('File not found')
    }
    return { user, row }
  }

  // Open a file in its own format (PDF, photo, Word, Excel...) with the session.
  app.get('/api/v1/files/:id', async (req, reply) => {
    const { row } = fileRow(req)
    const stream = await openStored(String(row.stored_name))
    if (!stream) throw notFound('File content is missing from storage')
    const name = String(row.file_name || 'file').replace(/["\r\n\\]/g, '_')
    reply
      .header('content-type', String(row.mime || 'application/octet-stream'))
      .header('content-disposition', `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox")
      .header('cache-control', 'private, no-store')
    return reply.send(stream)
  })

  // Remove a file: whoever added it, or an Owner.
  app.delete('/api/v1/files/:id', async req => {
    const { user, row } = fileRow(req)
    const owner = user.isOwner || isOwnerBwUser(user)
    if (!owner && Number(row.created_by) !== Number(user.id)) throw forbidden('Only the person who added this file, or an Owner, can remove it')
    const now = nowIso()
    q.run(`UPDATE attachments SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, row.id)
    await removeStored(String(row.stored_name)).catch(() => {})
    logAudit(reqCtx(req), 'attachments', row.id, 'delete', { linkEntity: row.link_entity, linkId: row.link_id }, String(row.file_name))
    return { ok: true }
  })
}

/** File counts per task, for the paperclip on task rows. */
export function taskFileCounts(taskIds: number[]): Map<number, number> {
  const ids = taskIds.filter(n => Number.isInteger(n) && n > 0)
  const out = new Map<number, number>()
  if (!ids.length) return out
  const rows = q.all<{ link_id: number; n: number }>(
    `SELECT link_id, COUNT(*) AS n FROM attachments WHERE link_entity = 'tasks' AND deleted_at IS NULL AND link_id IN (${ids.map(() => '?').join(',')}) GROUP BY link_id`,
    ...ids,
  )
  for (const r of rows) out.set(Number(r.link_id), Number(r.n))
  return out
}
