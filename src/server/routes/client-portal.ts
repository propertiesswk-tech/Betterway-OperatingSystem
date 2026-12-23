import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { verifyPassword } from '../auth'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { storage } from '../integrations/storage'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import {
  attachClientPortalCookie,
  checkDbLockout,
  clampString,
  clearClientPortalCookie,
  clearDbLockout,
  getClientPortalSession,
  isHubApplyOrigin,
  MAX_CLIENT_PORTAL_FILE_BYTES,
  resolveIntakeClientIp,
  safeFileName,
  signClientPortalToken,
  validateClientPortalFile,
} from '../lib/website-security'
import {
  afterCaseDocumentUploaded,
  afterClientPortalNote,
  getCaseLoginByIdOrRef,
  loadCaseLoginChildren,
  sanitizeCaseLoginForClient,
} from '../domain/case-logins'
import { receiveOnlineApplication, receiveWebsiteLead } from '../domain/online-intake'
import { extractProxyClientIp } from '../app'

const portalAuthSchema = z.object({
  refId: z.string().trim().min(4).max(40),
  password: z.string().min(4).max(128),
})

const portalNoteSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  refId: z.string().trim().optional(),
})

const askSchema = z.object({
  name: z.string().trim().min(2, 'Write your name').max(120),
  phone: z.string().trim().min(7, 'Write a mobile number with the country code').max(40),
  email: z.string().trim().email('Write a valid e-mail').max(160).optional().or(z.literal('')),
  topic: z.string().trim().max(160).optional(),
  message: z.string().trim().min(2, 'Write your question').max(3000),
  eventId: z.string().trim().max(80).optional(),
})

export const clientPortalRoutes: FastifyPluginAsync = async app => {
  app.post('/api/v1/portal/auth', async (req, reply) => {
    const ip = resolveIntakeClientIp(req, extractProxyClientIp)
    const ipFailKey = `portal:auth:fail:ip:${ip}`
    const ipFailLock = checkDbLockout(ipFailKey, 15)
    if (ipFailLock.locked) {
      reply.header('Retry-After', String(ipFailLock.retryAfterSec))
      return reply.code(429).send({
        error: 'Too many failed portal sign-in attempts from this IP. Please wait 15 minutes.',
        retryAfterSec: ipFailLock.retryAfterSec,
      })
    }

    const parsed = portalAuthSchema.parse(req.body ?? {})
    const refUpper = parsed.refId.toUpperCase()
    const lockKey = `portal:lock:${refUpper}:${ip}`
    const lock = checkDbLockout(lockKey, 5)
    if (lock.locked) {
      reply.header('Retry-After', String(lock.retryAfterSec))
      return reply.code(429).send({
        error: 'Portal temporarily locked after failed attempts. Please wait 15 minutes.',
        retryAfterSec: lock.retryAfterSec,
      })
    }

    // The same file tried from many addresses is locked too.
    const accountKey = `portal:lock:${refUpper}`
    const accountLock = checkDbLockout(accountKey, 30)
    if (accountLock.locked) {
      reply.header('Retry-After', String(accountLock.retryAfterSec))
      return reply.code(429).send({ error: 'Portal temporarily locked after failed attempts. Please wait and try again.', retryAfterSec: accountLock.retryAfterSec })
    }

    // An unknown reference takes as long as a wrong password and gets the same answer; "paused" is told only to someone with the password.
    const row = getCaseLoginByIdOrRef(refUpper)
    const pwOk =
      (!row && verifyPassword(parsed.password, null)) ||
      (row?.portal_password_hash && verifyPassword(parsed.password, String(row.portal_password_hash))) ||
      (row?.portal_temp_password_hash && verifyPassword(parsed.password, String(row.portal_temp_password_hash)))
    if (!row || !pwOk) {
      await checkDbRateLimit(lockKey, 5, 15 * 60)
      await checkDbRateLimit(accountKey, 30, 60 * 60)
      await checkDbRateLimit(ipFailKey, 15, 15 * 60)
      return reply.code(401).send({ error: 'Invalid reference ID or password' })
    }

    if (row.portal_enabled === 0) {
      return reply.code(403).send({ error: 'Client portal access has been paused for this file' })
    }

    clearDbLockout(lockKey)
    clearDbLockout(accountKey)
    const now = nowIso()
    q.run(
      `UPDATE case_logins
       SET portal_activated = 1,
           portal_activated_at = COALESCE(portal_activated_at, ?),
           portal_last_login_at = ?,
           updated_at = ?
       WHERE id = ?`,
      now,
      now,
      now,
      row.id,
    )

    const token = signClientPortalToken({ caseLoginId: row.id, refId: row.ref_id })
    attachClientPortalCookie(req, reply, token)

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, row.id)!
    const { docs, notes } = loadCaseLoginChildren(row.id)
    return reply.code(200).send({
      ok: true,
      authenticated: true,
      application: sanitizeCaseLoginForClient(updated, docs, notes),
    })
  })

  /** Forms on hub.betterwaymortgages.ae itself: the browser origin is checked, and a hidden field catches robots. */
  async function hubFormAllowed(req: FastifyRequest, reply: FastifyReply, name: string, limit: number): Promise<string | null> {
    if (!isHubApplyOrigin(String(req.headers.origin ?? ''))) {
      await reply.code(403).send({ error: 'Please use the form on hub.betterwaymortgages.ae.' })
      return null
    }
    const ip = resolveIntakeClientIp(req, extractProxyClientIp)
    const rl = await checkDbRateLimit(`portal:${name}:${ip}`, limit, 15 * 60)
    if (!rl.allowed) {
      reply.header('Retry-After', String(Math.max(1, Math.ceil((Date.parse(rl.resetAt) - Date.now()) / 1000))))
      await reply.code(429).send({ error: 'This was sent several times from your connection. Please try again in 15 minutes, or call us.' })
      return null
    }
    return ip
  }
  const isRobot = (body: unknown) => Boolean(String((body as Record<string, unknown> | null)?.website ?? '').trim())

  // A client applies for a mortgage in the Hub and is signed in to their portal straight away.
  app.post('/api/v1/portal/apply', async (req, reply) => {
    const ip = await hubFormAllowed(req, reply, 'apply', 5)
    if (!ip) return reply
    if (isRobot(req.body)) return reply.code(201).send({ ok: true })
    const { created } = receiveOnlineApplication({ sourcePage: 'Betterway Hub', ...(req.body as object) }, { clientIp: ip, consentedAt: nowIso(), channel: 'Betterway Hub Application' })
    attachClientPortalCookie(req, reply, signClientPortalToken({ caseLoginId: created.row.id, refId: created.row.ref_id }))
    return reply.code(201).send({
      ok: true,
      authenticated: true,
      refId: created.row.ref_id,
      application: sanitizeCaseLoginForClient(created.row, created.docs, created.notes),
    })
  })

  // A question typed in the Hub by someone who has not applied yet.
  app.post('/api/v1/portal/ask', async (req, reply) => {
    const ip = await hubFormAllowed(req, reply, 'ask', 10)
    if (!ip) return reply
    if (isRobot(req.body)) return reply.code(201).send({ ok: true })
    const b = askSchema.parse(req.body ?? {})
    const res = receiveWebsiteLead(
      { name: b.name, phone: b.phone, email: b.email, message: b.message, topic: b.topic, source: 'Betterway Hub', sourcePage: 'Betterway Hub', eventId: b.eventId },
      { payload: JSON.stringify(b), source: 'hub_form' },
    )
    return reply.code(201).send({ ok: true, referenceCode: res.referenceCode })
  })

  app.get('/api/v1/portal/me', async (req, reply) => {
    const sess = getClientPortalSession(req)
    if (!sess) {
      return reply.code(401).send({ ok: false, authenticated: false, error: 'Client portal authentication required' })
    }

    const query = (req.query ?? {}) as Record<string, unknown>
    if (query.refId) {
      const reqRef = String(query.refId).trim().toUpperCase()
      const rowCheck = getCaseLoginByIdOrRef(sess.caseLoginId)
      const allowedRefs = new Set([
        sess.refId.toUpperCase(),
        String(rowCheck?.ref_id || '').toUpperCase(),
        String(rowCheck?.permanent_ref || '').toUpperCase(),
      ])
      if (!allowedRefs.has(reqRef)) {
        throw forbidden('Access denied to another client application')
      }
    }
    if (query.caseId && String(query.caseId).trim() !== sess.caseLoginId) {
      throw forbidden('Access denied to another client application')
    }

    const row = getCaseLoginByIdOrRef(sess.caseLoginId)
    if (!row || row.ref_id !== sess.refId) {
      clearClientPortalCookie(req, reply)
      return reply.code(401).send({ ok: false, authenticated: false, error: 'Portal session expired' })
    }
    if (row.portal_enabled === 0) {
      return reply.code(403).send({ error: 'Client portal access has been paused for this file' })
    }

    const { docs, notes } = loadCaseLoginChildren(row.id)
    return reply.code(200).send({
      ok: true,
      authenticated: true,
      application: sanitizeCaseLoginForClient(row, docs, notes),
    })
  })

  app.post('/api/v1/portal/notes', async (req, reply) => {
    const sess = getClientPortalSession(req)
    if (!sess) {
      return reply.code(401).send({ error: 'Client portal authentication required' })
    }

    const rl = await checkDbRateLimit(`portal:notes:${sess.caseLoginId}`, 25, 15 * 60)
    if (!rl.allowed) {
      return reply.code(429).send({ error: 'Too many portal notes sent. Please wait before sending another.' })
    }

    const parsed = portalNoteSchema.parse(req.body ?? {})
    if (parsed.refId && parsed.refId.toUpperCase() !== sess.refId.toUpperCase()) {
      throw forbidden('Access denied to another client application')
    }

    const row = getCaseLoginByIdOrRef(sess.caseLoginId)
    if (!row || row.ref_id !== sess.refId) {
      return reply.code(401).send({ error: 'Portal session expired' })
    }
    if (row.portal_enabled === 0) {
      return reply.code(403).send({ error: 'Client portal access has been paused' })
    }

    let authorName = 'Client'
    try {
      const ma = JSON.parse(String(row.main_applicant_json || '{}'))
      if (ma?.fullName) authorName = clampString(ma.fullName, 100)
    } catch {
      /* ignore */
    }

    const now = nowIso()
    q.run(
      `INSERT INTO case_login_notes(case_login_id, author_type, author_user_id, author_name, message, created_at)
       VALUES (?,?,?,?,?,?)`,
      row.id,
      'client',
      null,
      authorName,
      parsed.message,
      now,
    )
    q.run(`UPDATE case_logins SET updated_at = ? WHERE id = ?`, now, row.id)

    // Advisor, coordinator and team manager on this case all see the client's message.
    afterClientPortalNote(row, authorName, parsed.message)

    const { docs, notes } = loadCaseLoginChildren(row.id)
    return reply.code(200).send({
      ok: true,
      application: sanitizeCaseLoginForClient(row, docs, notes),
    })
  })

  app.post('/api/v1/portal/documents/file', async (req, reply) => {
    const sess = getClientPortalSession(req)
    if (!sess) {
      return reply.code(401).send({ error: 'Client portal authentication required' })
    }

    const rl = await checkDbRateLimit(`portal:upload:${sess.caseLoginId}`, 40, 15 * 60)
    if (!rl.allowed) {
      return reply.code(429).send({ error: 'Too many uploads. Please wait before trying again.' })
    }

    const row = getCaseLoginByIdOrRef(sess.caseLoginId)
    if (!row || row.ref_id !== sess.refId) {
      return reply.code(401).send({ error: 'Portal session expired' })
    }
    if (row.portal_enabled === 0) {
      return reply.code(403).send({ error: 'Client portal access has been paused' })
    }

    if (!req.isMultipart()) {
      throw bad('Upload must use multipart/form-data')
    }

    let docId = ''
    let refIdOverride = ''
    let noteText = ''
    let fileName = ''
    let mimeType = ''
    let fileBuffer: Buffer | null = null

    for await (const part of req.parts()) {
      if (part.type === 'field') {
        const val = String(part.value ?? '').trim()
        if (part.fieldname === 'docId' || part.fieldname === 'docKey') docId = val
        else if (part.fieldname === 'refId') refIdOverride = val
        else if (part.fieldname === 'notes') noteText = clampString(val, 400)
      } else if (part.type === 'file' && !fileBuffer) {
        fileName = part.filename || ''
        mimeType = part.mimetype || ''
        const chunks: Buffer[] = []
        let totalBytes = 0
        for await (const chunk of part.file) {
          totalBytes += chunk.length
          if (totalBytes > MAX_CLIENT_PORTAL_FILE_BYTES) {
            part.file.resume()
            throw new HttpError(413, 'Files must be 10 MB or smaller.')
          }
          chunks.push(chunk)
        }
        if (part.file.truncated) {
          throw new HttpError(413, 'Files must be 10 MB or smaller.')
        }
        fileBuffer = Buffer.concat(chunks)
      }
    }

    if (refIdOverride && refIdOverride.toUpperCase() !== sess.refId.toUpperCase()) {
      throw forbidden('Access denied to another client application')
    }
    if (!docId) throw bad('docId is required')
    if (!fileBuffer) throw bad('A document file is required')

    validateClientPortalFile(fileName, mimeType, fileBuffer)

    const docRow = /^\d+$/.test(docId)
      ? q.get<Record<string, any>>(
          `SELECT * FROM case_login_documents WHERE id = ? AND case_login_id = ?`,
          Number(docId),
          row.id,
        )
      : q.get<Record<string, any>>(
          `SELECT * FROM case_login_documents WHERE doc_key = ? AND case_login_id = ?`,
          docId,
          row.id,
        )
    if (!docRow) throw notFound('Checklist document item not found for this application')

    const cleanName = safeFileName(fileName, 'document.pdf')
    const cleanMime = String(mimeType || 'application/pdf').split(';')[0]!.trim().toLowerCase()
    const storageKey = `case-logins/${row.id}/${docRow.id}/${Date.now()}-${cleanName}`
    const putRes = await storage.putObject(storageKey, fileBuffer, cleanMime)
    const persistedStoragePath = putRes.key

    let uploaderName = 'Client'
    try {
      const ma = JSON.parse(String(row.main_applicant_json || '{}'))
      if (ma?.fullName) uploaderName = clampString(ma.fullName, 100)
    } catch {
      /* ignore */
    }

    const now = nowIso()
    q.run(
      `UPDATE case_login_documents
       SET status = 'uploaded',
           file_name = ?,
           file_size_bytes = ?,
           mime_type = ?,
           storage_path = ?,
           uploaded_by = ?,
           uploaded_at = ?,
           notes = COALESCE(?, notes),
           updated_at = ?
       WHERE id = ? AND case_login_id = ?`,
      cleanName,
      fileBuffer.byteLength,
      cleanMime,
      persistedStoragePath,
      uploaderName,
      now,
      noteText || null,
      now,
      docRow.id,
      row.id,
    )
    q.run(`UPDATE case_logins SET updated_at = ? WHERE id = ?`, now, row.id)

    // Tell the case team and close any bank request this document answers.
    afterCaseDocumentUploaded(row.id, String(docRow.doc_name || cleanName), { userId: null, name: uploaderName, viaPortal: true })

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, row.id)!
    const { docs, notes } = loadCaseLoginChildren(row.id)
    return reply.code(200).send({
      ok: true,
      application: sanitizeCaseLoginForClient(updated, docs, notes),
    })
  })

  app.post('/api/v1/portal/logout', async (req, reply) => {
    clearClientPortalCookie(req, reply)
    return reply.code(200).send({ ok: true, authenticated: false })
  })
}
