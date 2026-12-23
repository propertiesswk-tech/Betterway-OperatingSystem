import crypto from 'node:crypto'
import path from 'node:path'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { storage } from '../integrations/storage'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import {
  COMPANY_VAULT_CHECKLIST,
  getDubaiTimeParts,
  STAFF_VAULT_CHECKLIST,
} from '../../shared/uae-company-standards'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { bad, forbidden, notFound, nowIso } from '../util'
import { body, logAudit, reqCtx } from './helpers'

const MAX_VAULT_UPLOAD_BYTES = 25 * 1024 * 1024 // 25 MB
const SAFE_VAULT_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,120}$/
const VALID_SCOPES = new Set(['company', 'staff'])
const VALID_STATUSES = new Set(['pending', 'uploaded', 'verified', 'expired', 'rejected'])
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const VAULT_EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

const VAULT_MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
}

const STANDARD_COMPANY_KEYS = new Set(COMPANY_VAULT_CHECKLIST.map(s => s.docKey))
const STANDARD_STAFF_KEYS = new Set(STAFF_VAULT_CHECKLIST.map(s => s.docKey))

function canManageCompanyVault(user: {
  id?: number | string | null
  role?: string | null
  bw_role?: string | null
  email?: string | null
  party_id?: number | null
  dbVerified?: boolean | null
  active?: boolean | number | null
} | null): boolean {
  if (!user || user.party_id) return false
  if (isOwnerBwUser(user)) return true
  return userHasRbacPermission(user, [
    'governance.company_staff_vault',
    'governance.hr_360_dossiers',
    'governance.admin_console',
  ])
}

function validateMagicBytes(ext: string, buf: Buffer): boolean {
  if (ext === '.pdf') {
    return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-'
  }
  if (ext === '.png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    )
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  }
  if (ext === '.webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    )
  }
  if (ext === '.docx' || ext === '.xlsx') {
    return (
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07)
    )
  }
  return false
}

function resolveVaultFileType(origName: string, rawMime: string, buf: Buffer): { ext: string; mime: string } {
  const cleanMime = String(rawMime || '').split(';')[0]!.trim().toLowerCase()
  const rawExt = path.extname(origName || '').toLowerCase()
  let ext = ''
  let mime = ''

  if (rawExt && VAULT_EXT_TO_MIME[rawExt]) {
    if (cleanMime && cleanMime !== 'application/octet-stream' && !VAULT_MIME_TO_EXT[cleanMime]) {
      throw bad(`Unsupported MIME type "${cleanMime}". Allowed: PDF, PNG, JPG, WEBP, DOCX, XLSX.`)
    }
    ext = rawExt
    mime = VAULT_EXT_TO_MIME[rawExt]!
  } else if (cleanMime && VAULT_MIME_TO_EXT[cleanMime]) {
    ext = VAULT_MIME_TO_EXT[cleanMime]!
    mime = cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime
  } else {
    throw bad('Unsupported file format. Allowed: PDF, PNG, JPG, WEBP, DOCX, or XLSX.')
  }

  if (!validateMagicBytes(ext, buf)) {
    throw bad(`File signature mismatch for ${ext.toUpperCase()} document — upload a genuine ${ext.toUpperCase()} file.`)
  }
  return { ext, mime }
}

function sanitizeVaultFileUrl(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (!s.startsWith('/api/v1/company-vault/media/')) {
    throw bad('Vault file URL must reference an uploaded /api/v1/company-vault/media/ asset')
  }
  const file = s.slice('/api/v1/company-vault/media/'.length)
  if (!SAFE_VAULT_FILENAME_RE.test(file) || file.includes('..') || file.includes('/') || file.includes('\\')) {
    throw bad('Invalid vault media asset URL')
  }
  return `/api/v1/company-vault/media/${file}`
}

function sanitizeOptionalDate(raw: unknown, label: string): string | null {
  const s = String(raw ?? '').trim().slice(0, 10)
  if (!s) return null
  if (!ISO_DATE_RE.test(s)) {
    throw bad(`${label} must use YYYY-MM-DD format`)
  }
  return s
}

function computeExpiryMeta(expiryDate: string | null, status: string, todayDubai: string): {
  daysRemaining: number | null
  expiryState: 'expired' | 'expiring_30' | 'expiring_60' | 'expiring_90' | 'valid' | 'no_expiry'
  effectiveStatus: string
} {
  if (!expiryDate || !ISO_DATE_RE.test(expiryDate)) {
    return { daysRemaining: null, expiryState: 'no_expiry', effectiveStatus: status }
  }
  const todayMs = Date.parse(`${todayDubai}T00:00:00Z`)
  const expMs = Date.parse(`${expiryDate}T00:00:00Z`)
  if (!Number.isFinite(todayMs) || !Number.isFinite(expMs)) {
    return { daysRemaining: null, expiryState: 'no_expiry', effectiveStatus: status }
  }
  const daysRemaining = Math.round((expMs - todayMs) / 86_400_000)
  if (daysRemaining < 0) {
    return {
      daysRemaining,
      expiryState: 'expired',
      effectiveStatus: status === 'rejected' ? 'rejected' : 'expired',
    }
  }
  if (daysRemaining <= 30) return { daysRemaining, expiryState: 'expiring_30', effectiveStatus: status }
  if (daysRemaining <= 60) return { daysRemaining, expiryState: 'expiring_60', effectiveStatus: status }
  if (daysRemaining <= 90) return { daysRemaining, expiryState: 'expiring_90', effectiveStatus: status }
  return { daysRemaining, expiryState: 'valid', effectiveStatus: status }
}

function formatVaultDoc(row: Record<string, any>, todayDubai: string) {
  const expiryDate = row.expiry_date ? String(row.expiry_date) : null
  const rawStatus = String(row.status || 'pending')
  const exp = computeExpiryMeta(expiryDate, rawStatus, todayDubai)
  return {
    id: Number(row.id),
    scope: String(row.scope || 'company') as 'company' | 'staff',
    staffUserId: row.staff_user_id !== null && row.staff_user_id !== undefined ? Number(row.staff_user_id) : null,
    staffName: String(row.staff_name || ''),
    docKey: String(row.doc_key || ''),
    title: String(row.title || ''),
    category: String(row.category || 'General'),
    docNumber: String(row.doc_number || ''),
    issuingAuthority: String(row.issuing_authority || ''),
    issueDate: row.issue_date ? String(row.issue_date) : null,
    expiryDate,
    status: rawStatus,
    effectiveStatus: exp.effectiveStatus,
    daysRemaining: exp.daysRemaining,
    expiryState: exp.expiryState,
    fileUrl: row.file_url ? String(row.file_url) : null,
    fileName: row.file_name ? String(row.file_name) : null,
    fileMime: row.file_mime ? String(row.file_mime) : null,
    fileSizeBytes: Number(row.file_size_bytes || 0),
    notes: String(row.notes || ''),
    verifiedBy: row.verified_by !== null && row.verified_by !== undefined ? Number(row.verified_by) : null,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    uploadedBy: row.uploaded_by !== null && row.uploaded_by !== undefined ? Number(row.uploaded_by) : null,
    uploadedByName: String(row.uploaded_by_name || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

export const companyVaultRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/company-vault/overview', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Company & Staff Document Vault is restricted to Betterway staff')
    const canManage = canManageCompanyVault(user)
    const todayDubai = getDubaiTimeParts(new Date()).dateStr

    const staffRows = canManage
      ? q.all<Record<string, any>>(
          `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.phone, COALESCE(r.name, '') AS role
             FROM users u
             LEFT JOIN roles r ON r.id = u.role_id
            WHERE u.active = 1 AND u.deleted_at IS NULL AND u.party_id IS NULL
            ORDER BY u.id ASC`,
        )
      : q.all<Record<string, any>>(
          `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.phone, COALESCE(r.name, '') AS role
             FROM users u
             LEFT JOIN roles r ON r.id = u.role_id
            WHERE u.id = ? AND u.deleted_at IS NULL AND u.party_id IS NULL
            LIMIT 1`,
          user.id,
        )

    const docRows = canManage
      ? q.all<Record<string, any>>(`SELECT * FROM company_staff_vault_docs ORDER BY id DESC`)
      : q.all<Record<string, any>>(
          `SELECT * FROM company_staff_vault_docs WHERE scope = 'staff' AND staff_user_id = ? ORDER BY id DESC`,
          user.id,
        )

    const docs = docRows.map(r => formatVaultDoc(r, todayDubai))
    const companyDocs = canManage ? docs.filter(d => d.scope === 'company') : []
    const staffDocs = docs.filter(d => d.scope === 'staff')

    const staffDocsByUser = new Map<number, typeof staffDocs>()
    for (const d of staffDocs) {
      if (d.staffUserId === null) continue
      const list = staffDocsByUser.get(d.staffUserId)
      if (list) list.push(d)
      else staffDocsByUser.set(d.staffUserId, [d])
    }

    const staffRoster = staffRows.map(u => {
      const uid = Number(u.id)
      const uDocs = staffDocsByUser.get(uid) ?? []
      const filledStandardKeys = new Set(
        uDocs
          .filter(d => STANDARD_STAFF_KEYS.has(d.docKey) && (Boolean(d.fileUrl) || d.status === 'uploaded' || d.status === 'verified'))
          .map(d => d.docKey),
      )
      const completionPct = Math.round((filledStandardKeys.size / STAFF_VAULT_CHECKLIST.length) * 100)
      const expiredCount = uDocs.filter(d => d.expiryState === 'expired').length
      const expiringSoonCount = uDocs.filter(d => d.expiryState === 'expiring_30' || d.expiryState === 'expiring_60').length
      const verifiedCount = uDocs.filter(d => d.effectiveStatus === 'verified').length
      return {
        id: uid,
        empCode: String(u.emp_code || `BW-${String(uid).padStart(3, '0')}`),
        name: String(u.name || ''),
        email: String(u.email || ''),
        designation: String(u.designation || 'Staff'),
        phone: String(u.phone || ''),
        role: String(u.role || ''),
        docCount: uDocs.length,
        completedStandardCount: filledStandardKeys.size,
        totalStandardCount: STAFF_VAULT_CHECKLIST.length,
        completionPct,
        verifiedCount,
        expiredCount,
        expiringSoonCount,
      }
    })

    const filledCompanyStandard = new Set(
      companyDocs
        .filter(d => STANDARD_COMPANY_KEYS.has(d.docKey) && (Boolean(d.fileUrl) || d.status === 'uploaded' || d.status === 'verified'))
        .map(d => d.docKey),
    )
    const companyCompletionPct = canManage
      ? Math.round((filledCompanyStandard.size / COMPANY_VAULT_CHECKLIST.length) * 100)
      : 0
    const staffCompletionPct =
      staffRoster.length > 0
        ? Math.round(staffRoster.reduce((acc, s) => acc + s.completionPct, 0) / staffRoster.length)
        : 0

    const allVisibleDocs = canManage ? docs : staffDocs
    const expiredCount = allVisibleDocs.filter(d => d.expiryState === 'expired').length
    const expiring30Count = allVisibleDocs.filter(d => d.expiryState === 'expiring_30').length
    const expiring60Count = allVisibleDocs.filter(
      d => d.expiryState === 'expiring_30' || d.expiryState === 'expiring_60',
    ).length
    const expiring90Count = allVisibleDocs.filter(
      d => d.expiryState === 'expiring_30' || d.expiryState === 'expiring_60' || d.expiryState === 'expiring_90',
    ).length
    const verifiedCount = allVisibleDocs.filter(d => d.effectiveStatus === 'verified').length
    const uploadedCount = allVisibleDocs.filter(d => d.effectiveStatus === 'uploaded').length

    const expiryRadar = allVisibleDocs
      .filter(d => d.expiryDate !== null)
      .sort((a, b) => (a.daysRemaining ?? 99999) - (b.daysRemaining ?? 99999))

    return {
      ok: true,
      canManage,
      todayDubai,
      companyChecklist: COMPANY_VAULT_CHECKLIST,
      staffChecklist: STAFF_VAULT_CHECKLIST,
      companyDocs,
      staffDocs,
      staffRoster,
      expiryRadar,
      summary: {
        totalDocs: allVisibleDocs.length,
        expiredCount,
        expiring30Count,
        expiring60Count,
        expiring90Count,
        verifiedCount,
        uploadedCount,
        companyCompletionPct,
        staffCompletionPct,
      },
    }
  })

  app.post('/api/v1/company-vault/docs', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Company & Staff Document Vault is restricted to Betterway staff')
    if (!canManageCompanyVault(user)) {
      throw forbidden('Only Owner, Office Admin, HR Manager, or Operations Manager can manage Company & Staff Documents records')
    }

    const b = body<Record<string, unknown>>(req)
    const rawScope = String(b.scope ?? 'company').trim().toLowerCase()
    if (!VALID_SCOPES.has(rawScope)) throw bad('scope must be "company" or "staff"')
    const scope = rawScope as 'company' | 'staff'

    let staffUserId: number | null = null
    let staffName = ''
    if (scope === 'staff') {
      const rawStaffId = Number(b.staff_user_id ?? b.staffUserId ?? 0)
      if (!Number.isInteger(rawStaffId) || rawStaffId <= 0) {
        throw bad('staff_user_id is required for staff vault documents')
      }
      const staffUser = q.get<{ id: number; name: string }>(
        `SELECT id, name FROM users WHERE id = ? AND deleted_at IS NULL AND party_id IS NULL`,
        rawStaffId,
      )
      if (!staffUser) throw bad('Referenced staff member not found')
      staffUserId = Number(staffUser.id)
      staffName = String(b.staff_name ?? b.staffName ?? staffUser.name ?? '').trim().slice(0, 160) || staffUser.name
    }

    const rawDocKey = String(b.doc_key ?? b.docKey ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 80)
    const docKey = rawDocKey || `custom_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
    const title = String(b.title ?? '').trim().slice(0, 180)
    if (!title) throw bad('Document title is required')

    const category = String(b.category ?? 'General').trim().slice(0, 80) || 'General'
    const docNumber = String(b.doc_number ?? b.docNumber ?? '').trim().slice(0, 120)
    const issuingAuthority = String(b.issuing_authority ?? b.issuingAuthority ?? '').trim().slice(0, 180)
    const issueDate = sanitizeOptionalDate(b.issue_date ?? b.issueDate, 'Issue date')
    const expiryDate = sanitizeOptionalDate(b.expiry_date ?? b.expiryDate, 'Expiry date')
    const fileUrl = sanitizeVaultFileUrl(b.file_url ?? b.fileUrl)
    const fileName = String(b.file_name ?? b.fileName ?? '').trim().slice(0, 220) || null
    const fileMime = String(b.file_mime ?? b.fileMime ?? '').trim().slice(0, 120) || null
    const rawSize = Number(b.file_size_bytes ?? b.fileSizeBytes ?? 0)
    const fileSizeBytes = Number.isFinite(rawSize) && rawSize > 0 ? Math.min(MAX_VAULT_UPLOAD_BYTES, Math.trunc(rawSize)) : 0
    const notes = String(b.notes ?? '').trim().slice(0, 2000)

    const rawStatus = String(b.status ?? '').trim().toLowerCase()
    const status = VALID_STATUSES.has(rawStatus) ? rawStatus : fileUrl ? 'uploaded' : 'pending'
    const now = nowIso()
    const verifiedBy: number | null = status === 'verified' ? Number(user.id) : null
    const verifiedAt: string | null = status === 'verified' ? now : null

    const isStandardSlot =
      (scope === 'company' && STANDARD_COMPANY_KEYS.has(docKey)) ||
      (scope === 'staff' && STANDARD_STAFF_KEYS.has(docKey))

    const existing =
      isStandardSlot && b.upsert !== false
        ? scope === 'company'
          ? q.get<Record<string, any>>(
              `SELECT * FROM company_staff_vault_docs WHERE scope = 'company' AND doc_key = ? ORDER BY id DESC LIMIT 1`,
              docKey,
            )
          : q.get<Record<string, any>>(
              `SELECT * FROM company_staff_vault_docs WHERE scope = 'staff' AND staff_user_id = ? AND doc_key = ? ORDER BY id DESC LIMIT 1`,
              staffUserId,
              docKey,
            )
        : undefined

    let docId: number
    if (existing) {
      docId = Number(existing.id)
      const nextFileUrl = fileUrl ?? (existing.file_url ? String(existing.file_url) : null)
      const nextFileName = fileName ?? (existing.file_name ? String(existing.file_name) : null)
      const nextFileMime = fileMime ?? (existing.file_mime ? String(existing.file_mime) : null)
      const nextFileSize = fileSizeBytes > 0 ? fileSizeBytes : Number(existing.file_size_bytes || 0)
      const nextVerifiedBy =
        status === 'verified'
          ? Number(user.id)
          : existing.verified_by !== null && existing.verified_by !== undefined
            ? Number(existing.verified_by)
            : null
      const nextVerifiedAt =
        status === 'verified' ? now : existing.verified_at ? String(existing.verified_at) : null

      q.run(
        `UPDATE company_staff_vault_docs
            SET staff_name = ?, title = ?, category = ?, doc_number = ?, issuing_authority = ?,
                issue_date = ?, expiry_date = ?, status = ?, file_url = ?, file_name = ?,
                file_mime = ?, file_size_bytes = ?, notes = ?, verified_by = ?, verified_at = ?,
                uploaded_by = ?, uploaded_by_name = ?, updated_at = ?
          WHERE id = ?`,
        staffName,
        title,
        category,
        docNumber,
        issuingAuthority,
        issueDate,
        expiryDate,
        status,
        nextFileUrl,
        nextFileName,
        nextFileMime,
        nextFileSize,
        notes,
        nextVerifiedBy,
        nextVerifiedAt,
        Number(user.id),
        String(user.name || ''),
        now,
        docId,
      )
      logAudit(reqCtx(req), 'company_staff_vault_docs', docId, 'upsert', { scope, docKey, status }, title)
    } else {
      docId = q.insert(
        `INSERT INTO company_staff_vault_docs(
           scope, staff_user_id, staff_name, doc_key, title, category, doc_number,
           issuing_authority, issue_date, expiry_date, status, file_url, file_name,
           file_mime, file_size_bytes, notes, verified_by, verified_at,
           uploaded_by, uploaded_by_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        scope,
        staffUserId,
        staffName,
        docKey,
        title,
        category,
        docNumber,
        issuingAuthority,
        issueDate,
        expiryDate,
        status,
        fileUrl,
        fileName,
        fileMime,
        fileSizeBytes,
        notes,
        verifiedBy,
        verifiedAt,
        Number(user.id),
        String(user.name || ''),
        now,
        now,
      )
      logAudit(reqCtx(req), 'company_staff_vault_docs', docId, 'create', { scope, docKey, status }, title)
    }

    const row = q.get<Record<string, any>>(`SELECT * FROM company_staff_vault_docs WHERE id = ?`, docId)!
    const todayDubai = getDubaiTimeParts(new Date()).dateStr
    reply.code(201)
    return { ok: true, doc: formatVaultDoc(row, todayDubai) }
  })

  app.patch('/api/v1/company-vault/docs/:id', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Company & Staff Document Vault is restricted to Betterway staff')
    if (!canManageCompanyVault(user)) {
      throw forbidden('Only Owner, Office Admin, HR Manager, or Operations Manager can update Company & Staff Documents records')
    }

    const id = Number((req.params as { id?: string }).id)
    if (!Number.isInteger(id) || id <= 0) throw bad('Invalid document id')
    const existing = q.get<Record<string, any>>(`SELECT * FROM company_staff_vault_docs WHERE id = ?`, id)
    if (!existing) throw notFound('Vault document not found')

    const b = body<Record<string, unknown>>(req)
    const title = b.title !== undefined ? String(b.title).trim().slice(0, 180) : String(existing.title || '')
    if (!title) throw bad('Document title cannot be empty')
    const category = b.category !== undefined ? String(b.category).trim().slice(0, 80) : String(existing.category || 'General')
    const docNumber =
      b.doc_number !== undefined || b.docNumber !== undefined
        ? String(b.doc_number ?? b.docNumber ?? '').trim().slice(0, 120)
        : String(existing.doc_number || '')
    const issuingAuthority =
      b.issuing_authority !== undefined || b.issuingAuthority !== undefined
        ? String(b.issuing_authority ?? b.issuingAuthority ?? '').trim().slice(0, 180)
        : String(existing.issuing_authority || '')
    const issueDate =
      b.issue_date !== undefined || b.issueDate !== undefined
        ? sanitizeOptionalDate(b.issue_date ?? b.issueDate, 'Issue date')
        : existing.issue_date
          ? String(existing.issue_date)
          : null
    const expiryDate =
      b.expiry_date !== undefined || b.expiryDate !== undefined
        ? sanitizeOptionalDate(b.expiry_date ?? b.expiryDate, 'Expiry date')
        : existing.expiry_date
          ? String(existing.expiry_date)
          : null
    const rawFileUrl = b.file_url !== undefined ? b.file_url : b.fileUrl
    const fileUrl =
      rawFileUrl !== undefined
        ? sanitizeVaultFileUrl(rawFileUrl)
        : existing.file_url
          ? String(existing.file_url)
          : null
    const rawFileName = b.file_name !== undefined ? b.file_name : b.fileName
    const fileName =
      rawFileName !== undefined
        ? String(rawFileName || '').trim().slice(0, 220) || null
        : existing.file_name
          ? String(existing.file_name)
          : null
    const rawFileMime = b.file_mime !== undefined ? b.file_mime : b.fileMime
    const fileMime =
      rawFileMime !== undefined
        ? String(rawFileMime || '').trim().slice(0, 120) || null
        : existing.file_mime
          ? String(existing.file_mime)
          : null
    const rawFileSize = b.file_size_bytes !== undefined ? b.file_size_bytes : b.fileSizeBytes
    const fileSizeBytes =
      rawFileSize !== undefined && Number.isFinite(Number(rawFileSize))
        ? Math.max(0, Math.min(MAX_VAULT_UPLOAD_BYTES, Math.trunc(Number(rawFileSize))))
        : Number(existing.file_size_bytes || 0)
    const notes = b.notes !== undefined ? String(b.notes || '').trim().slice(0, 2000) : String(existing.notes || '')

    const rawStatus = b.status !== undefined ? String(b.status).trim().toLowerCase() : String(existing.status || 'pending')
    if (!VALID_STATUSES.has(rawStatus)) throw bad('Invalid status value')
    const status = rawStatus
    const now = nowIso()

    let verifiedBy: number | null =
      existing.verified_by !== null && existing.verified_by !== undefined ? Number(existing.verified_by) : null
    let verifiedAt: string | null = existing.verified_at ? String(existing.verified_at) : null
    if (status === 'verified') {
      verifiedBy = Number(user.id)
      verifiedAt = now
    } else if (b.status !== undefined && status !== 'verified') {
      verifiedBy = null
      verifiedAt = null
    }

    q.run(
      `UPDATE company_staff_vault_docs
          SET title = ?, category = ?, doc_number = ?, issuing_authority = ?,
              issue_date = ?, expiry_date = ?, status = ?, file_url = ?, file_name = ?,
              file_mime = ?, file_size_bytes = ?, notes = ?, verified_by = ?, verified_at = ?,
              updated_at = ?
        WHERE id = ?`,
      title,
      category,
      docNumber,
      issuingAuthority,
      issueDate,
      expiryDate,
      status,
      fileUrl,
      fileName,
      fileMime,
      fileSizeBytes,
      notes,
      verifiedBy,
      verifiedAt,
      now,
      id,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM company_staff_vault_docs WHERE id = ?`, id)!
    logAudit(reqCtx(req), 'company_staff_vault_docs', id, 'update', { status, expiryDate }, title)
    const todayDubai = getDubaiTimeParts(new Date()).dateStr
    return { ok: true, doc: formatVaultDoc(updated, todayDubai) }
  })

  app.delete('/api/v1/company-vault/docs/:id', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Company & Staff Document Vault is restricted to Betterway staff')
    if (!canManageCompanyVault(user)) {
      throw forbidden('Only Owner, Office Admin, HR Manager, or Operations Manager can delete vault documents')
    }

    const id = Number((req.params as { id?: string }).id)
    if (!Number.isInteger(id) || id <= 0) throw bad('Invalid document id')
    const existing = q.get<Record<string, any>>(`SELECT * FROM company_staff_vault_docs WHERE id = ?`, id)
    if (!existing) throw notFound('Vault document not found')

    q.run(`DELETE FROM company_staff_vault_docs WHERE id = ?`, id)
    logAudit(
      reqCtx(req),
      'company_staff_vault_docs',
      id,
      'delete',
      { scope: existing.scope, docKey: existing.doc_key },
      String(existing.title || ''),
    )

    if (existing.file_url && String(existing.file_url).startsWith('/api/v1/company-vault/media/')) {
      const refCount =
        q.val<number>(
          `SELECT COUNT(*) FROM company_staff_vault_docs WHERE file_url = ?`,
          String(existing.file_url),
        ) ?? 0
      if (refCount === 0) {
        const base = path.basename(String(existing.file_url))
        if (SAFE_VAULT_FILENAME_RE.test(base)) {
          await storage.deleteObject(`company-vault/${base}`).catch(() => {})
        }
      }
    }

    return { ok: true, deletedId: id }
  })

  app.post(
    '/api/v1/company-vault/upload',
    { bodyLimit: 36 * 1024 * 1024 },
    async (req, reply) => {
      const user = req.user!
      if (user.party_id) throw forbidden('Company & Staff Document Vault is restricted to Betterway staff')
      if (!canManageCompanyVault(user)) {
        throw forbidden('Only Owner, Office Admin, HR Manager, or Operations Manager can upload to the Company & Staff Documents')
      }

      let buf: Buffer | null = null
      let origName = 'vault-document.pdf'
      let rawMime = ''

      const contentType = String(req.headers['content-type'] || '').toLowerCase()
      if (contentType.includes('multipart/form-data')) {
        const part = await req.file({ limits: { fileSize: MAX_VAULT_UPLOAD_BYTES } })
        if (!part) throw bad('Missing file in multipart upload')
        origName = part.filename || 'vault-document.pdf'
        rawMime = part.mimetype || ''
        buf = await part.toBuffer()
      } else {
        const b = body<{
          name?: string
          filename?: string
          mime?: string
          contentType?: string
          dataBase64?: string
          data?: string
        }>(req)
        origName = String(b.name ?? b.filename ?? 'vault-document.pdf').trim() || 'vault-document.pdf'
        let rawData = String(b.dataBase64 ?? b.data ?? '').trim()
        rawMime = String(b.mime ?? b.contentType ?? '').trim()
        const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(rawData)
        if (dataUrlMatch) {
          if (!rawMime) rawMime = dataUrlMatch[1]!
          rawData = dataUrlMatch[2]!
        }
        if (!rawData) throw bad('Missing base64 file payload (dataBase64)')
        buf = Buffer.from(rawData, 'base64')
      }

      if (!buf || buf.byteLength === 0) throw bad('Uploaded file is empty')
      if (buf.byteLength > MAX_VAULT_UPLOAD_BYTES) {
        throw bad('File exceeds the 25 MB Company & Staff Documents upload limit')
      }

      const { ext, mime } = resolveVaultFileType(origName, rawMime, buf)
      const safeBase = path
        .basename(origName, path.extname(origName))
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
      const storedName = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${safeBase ? `-${safeBase}` : ''}${ext}`

      await storage.putObject(`company-vault/${storedName}`, buf, mime)
      logAudit(
        reqCtx(req),
        'company_staff_vault_upload',
        0,
        'upload',
        { storedName, mime, sizeBytes: buf.byteLength },
        origName,
      )

      reply.code(201)
      return {
        ok: true,
        url: `/api/v1/company-vault/media/${storedName}`,
        storedName,
        name: path.basename(origName).slice(0, 200),
        mime,
        sizeBytes: buf.byteLength,
      }
    },
  )

  app.get('/api/v1/company-vault/media/:file', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Company & Staff Documents files are restricted to Betterway staff')

    const rawFile = String((req.params as { file?: string }).file ?? '')
    const base = path.basename(rawFile)
    if (
      !rawFile ||
      rawFile !== base ||
      rawFile.includes('..') ||
      rawFile.includes('/') ||
      rawFile.includes('\\') ||
      !SAFE_VAULT_FILENAME_RE.test(base)
    ) {
      throw bad('Invalid vault filename')
    }

    const ext = path.extname(base).toLowerCase()
    const mime = VAULT_EXT_TO_MIME[ext]
    if (!mime) throw bad('Unsupported vault file extension')

    const canManage = canManageCompanyVault(user)
    if (!canManage) {
      const owned = q.get<{ id: number }>(
        `SELECT id FROM company_staff_vault_docs WHERE file_url = ? AND scope = 'staff' AND staff_user_id = ? LIMIT 1`,
        `/api/v1/company-vault/media/${base}`,
        user.id,
      )
      if (!owned) {
        throw forbidden('Access restricted: you do not have clearance to view this vault file')
      }
    }

    const data = await storage.getObject(`company-vault/${base}`)
    if (!data) throw notFound('Vault document file not found')

    const downloadFlag = String(((req.query as Record<string, unknown>) || {}).download ?? '') === '1'
    reply.header('content-type', mime)
    reply.header('x-content-type-options', 'nosniff')
    reply.header('cache-control', 'private, max-age=1800')
    reply.header('content-disposition', `${downloadFlag ? 'attachment' : 'inline'}; filename="${base}"`)
    return reply.send(data)
  })
}
