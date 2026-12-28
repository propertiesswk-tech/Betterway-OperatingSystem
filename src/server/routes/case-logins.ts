import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { MAX_CO_APPLICANTS } from '../../shared/mortgage/workflow'
import { q } from '../db'
import { assertCaseLoginAccess, filterCaseLoginsForActor, MASK } from '../engine'
import { storage } from '../integrations/storage'
import { mailConfigured, sendMail } from '../integrations/mailer'
import { docMatchesRequest } from '../domain/case-workflow'
import { casesOnlyOnBoard, openMissingCaseFiles } from '../domain/board-cases'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import { assertCookieCsrfIfBrowser, logAudit, reqCtx } from './helpers'
import { leadVisible } from './staff-day'
import { MAX_RECORD_FILE_BYTES } from './record-files'
import {
  clampString,
  getBankMailWebhookSecret,
  isProdEnv,
  safeFileName,
  timingSafeStringEqual,
} from '../lib/website-security'
import {
  afterCaseDocumentUploaded,
  analyzeBankMailDeterministic,
  appendOutboundBankMail,
  createCaseLoginRecord,
  recordOutboundDelivery,
  getCaseLoginByIdOrRef,
  ingestBankMailWebhook,
  loadCaseLoginChildren,
  sanitizeCaseLoginForStaff,
  updateCaseLoginStaff,
  updateLeadFromCase,
} from '../domain/case-logins'
import type { StageCode } from '../../shared/mortgage/types'

/** A person applying with the main applicant. */
const coApplicantSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  relationshipToMain: z.string().trim().max(60).optional().or(z.literal('')).transform(v => v || undefined),
  workEmail: z.string().trim().email().max(160).optional().or(z.literal('')).transform(v => v || undefined),
  email: z.string().trim().email().max(160).optional().or(z.literal('')).transform(v => v || undefined),
  phone: z.string().trim().max(40).optional().or(z.literal('')).transform(v => v || undefined),
  residency: z.string().trim().max(40).optional(),
  employmentType: z.string().trim().max(40).optional(),
  monthlyIncomeAed: z.coerce.number().min(0).max(50_000_000).optional(),
  employerOrCompanyName: z.string().trim().max(160).optional(),
  existingEmisAed: z.coerce.number().min(0).max(50_000_000).optional(),
})

const aed = () => z.coerce.number().min(0).max(50_000_000).optional()
const text = (max: number) => z.string().trim().max(max).optional()

const createCaseLoginSchema = z.object({
  propertyDetails: z.object({
    emirate: z.string().trim().min(2).max(60).default('Dubai'),
    community: z.string().trim().max(120).optional(),
    projectOrBuilding: z.string().trim().max(140).optional(),
    propertyType: z.string().trim().max(40).optional(),
    transactionType: z.string().trim().max(80).optional(),
    propertyValueAed: z.coerce.number().positive().max(500_000_000),
    requestedLoanAed: z.coerce.number().min(0).max(500_000_000),
    isFirstHome: z.boolean().optional(),
    isOffPlan: z.boolean().optional(),
    tenureYears: z.coerce.number().int().min(1).max(25).optional(),
    preferredBanks: z.array(z.string().trim().max(80)).max(5).optional(),
    propertyStatus: text(40),
    downPaymentAed: z.coerce.number().min(0).max(500_000_000).optional(),
  }),
  // Step by step as the phone app's enquiry: client details, employment and income, liabilities.
  mainApplicant: z.object({
    fullName: z.string().trim().min(2).max(120),
    workEmail: z.string().trim().email().max(160).optional(),
    email: z.string().trim().email().max(160).optional(),
    // May be left out when the case is opened from an enquiry whose number is hidden on this account.
    phone: z.string().trim().max(40).default(''),
    whatsapp: text(40),
    nationality: text(60),
    dateOfBirth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth: YYYY-MM-DD').optional(),
    maritalStatus: text(20),
    dependents: z.coerce.number().int().min(0).max(20).optional(),
    residency: z.string().trim().max(40).optional(),
    employmentType: z.string().trim().max(40).optional(),
    employerOrCompanyName: z.string().trim().max(160).optional(),
    jobTitle: text(100),
    yearsInJob: z.coerce.number().min(0).max(60).optional(),
    monthlyIncomeAed: aed(),
    otherIncomeAed: aed(),
    salaryBank: text(80),
    personalLoanEmiAed: aed(),
    carLoanEmiAed: aed(),
    existingMortgageEmiAed: aed(),
    otherEmiAed: aed(),
    creditCardLimitsAed: aed(),
    existingEmisAed: aed(),
    aecbStatus: text(40),
    liabilitiesNotes: text(2000),
  }),
  coApplicants: z.array(coApplicantSchema).max(MAX_CO_APPLICANTS).optional(),
  /** One co-applicant, as older clients send it; ignored when coApplicants is sent. */
  coBorrower: coApplicantSchema.nullish(),
  sourceLeadId: z.coerce.number().int().positive().nullish(),
  preferredRefId: z.string().trim().max(40).optional(),
  permanentRef: z.string().trim().max(40).optional(),
  leadChannel: z.string().trim().max(60).optional(),
  partnerRef: z.string().trim().max(40).optional(),
  referredBy: text(140),
  referrerPhone: text(40),
  marketingConsent: z.enum(['Opted in', 'Opted out', 'Unknown']).optional(),
  pipelineStage: z.string().trim().max(40).optional(),
  initialClientNote: z.string().trim().max(2000).optional(),
  internalStaffNote: z.string().trim().max(2000).optional(),
  clientProvidedPassword: z.string().min(8).max(128).optional(),
})

const patchCaseLoginSchema = z.object({
  pipelineStage: z.string().trim().max(40).optional(),
  stageNote: z.string().trim().max(400).optional(),
  allowStageRollback: z.boolean().optional(),
  addNote: z
    .object({
      message: z.string().trim().min(1).max(2000),
      clientVisible: z.boolean().optional(),
    })
    .optional(),
  documentUpdate: z
    .object({
      docId: z.string().trim().min(1).max(60),
      status: z.enum(['pending', 'uploaded', 'verified', 'rejected']),
      notes: z.string().trim().max(400).optional(),
    })
    .optional(),
  bankLogin: z
    .object({
      bankName: z.string().trim().min(2).max(80),
      status: z.string().trim().min(2).max(60),
      bankPortalRef: z.string().trim().max(80).optional(),
      appliedAt: z.string().trim().max(40).optional(),
      rmName: z.string().trim().max(100).optional(),
      rmEmail: z.string().trim().max(160).optional(),
      rmPhone: z.string().trim().max(40).optional(),
      folAmountAed: z.coerce.number().min(0).max(500_000_000).optional(),
      folDate: z.string().trim().max(40).optional(),
      notes: z.string().trim().max(400).optional(),
    })
    .optional(),
  bankDocRequest: z
    .object({
      id: z.string().trim().min(1).max(40),
      status: z.enum(['PENDING', 'RECEIVED', 'SENT_TO_BANK', 'WAIVED']),
      note: z.string().trim().max(400).optional(),
    })
    .optional(),
  coordinatorUserId: z.coerce.number().int().positive().nullable().optional(),
})

const bankMailWebhookSchema = z.object({
  caseRefId: z.string().trim().max(40).optional(),
  bankName: z.string().trim().max(80).optional(),
  fromName: z.string().trim().max(120).optional(),
  fromEmail: z.string().trim().email().max(160),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20000),
  messageId: z.string().trim().max(160).optional(),
  externalMessageId: z.string().trim().max(160).optional(),
  attachments: z.array(z.string().trim().max(200)).max(20).optional(),
})

function verifyBankMailSecret(req: any): { ok: true } | { ok: false; status: number; error: string } {
  const configured = getBankMailWebhookSecret()
  const hdrSecret = String(req.headers['x-webhook-secret'] ?? req.headers['x-betterway-webhook-secret'] ?? '').trim()
  const authHdr = String(req.headers.authorization ?? '').trim()
  const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : ''
  const provided = hdrSecret || bearer

  if (provided) {
    if (!configured) {
      return isProdEnv()
        ? { ok: false, status: 503, error: 'Bank mail webhook secret is not configured' }
        : { ok: false, status: 401, error: 'Invalid bank mail webhook secret' }
    }
    if (!timingSafeStringEqual(provided, configured)) {
      return { ok: false, status: 401, error: 'Invalid webhook secret' }
    }
    return { ok: true }
  }

  if (
    req.user &&
    (req.user.isOwner ||
      (req.user.bw_role ?? req.user.role_name) === 'OPERATIONS_MANAGER' ||
      (req.user.bw_role ?? req.user.role_name) === 'TEAM_MANAGER')
  ) {
    assertCookieCsrfIfBrowser(req)
    return { ok: true }
  }
  return { ok: false, status: 401, error: 'Missing X-Webhook-Secret header' }
}

export const caseLoginRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/case-logins', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const qObj = (req.query ?? {}) as Record<string, unknown>
    const stageFilter = String(qObj.stage ?? '').trim()
    const want = Math.min(500, Math.max(1, Number(qObj.limit) || 200))
    // Every case of the board belongs on this list. One without a file gets it now, without waiting for the hourly check.
    await openMissingCaseFiles().catch(err => req.log.error(err, 'open missing case files'))
    // Filter by access while reading, newest first, so a user's own cases are found however old they are
    // (reading only the newest 200 company-wide used to hide older cases from advisors).
    const BATCH = 500
    let visible: Record<string, any>[] = []
    let cursor = Number.MAX_SAFE_INTEGER
    for (let page = 0; page < 400 && visible.length < want; page++) {
      const batch = stageFilter
        ? q.all<Record<string, any>>(
            `SELECT * FROM case_logins WHERE deleted_at IS NULL AND pipeline_stage = ? AND id < ? ORDER BY id DESC LIMIT ${BATCH}`,
            stageFilter,
            cursor,
          )
        : q.all<Record<string, any>>(
            `SELECT * FROM case_logins WHERE deleted_at IS NULL AND id < ? ORDER BY id DESC LIMIT ${BATCH}`,
            cursor,
          )
      if (!batch.length) break
      visible.push(...filterCaseLoginsForActor(batch, actor))
      cursor = Number(batch[batch.length - 1]!.id)
      if (batch.length < BATCH) break
    }
    visible = visible.slice(0, want)
    return {
      ok: true,
      count: visible.length,
      onlyOnBoard: stageFilter ? [] : casesOnlyOnBoard(actor),
      caseLogins: visible.map(r => {
        const ch = loadCaseLoginChildren(r.id)
        return sanitizeCaseLoginForStaff(r, ch.docs, ch.notes)
      }),
    }
  })

  app.post('/api/v1/case-logins', async (req, reply) => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const parsed = createCaseLoginSchema.parse(req.body ?? {})
    // The enquiry the form was filled in from, if this person may open it.
    const sourceLead = parsed.sourceLeadId
      ? q.get<Record<string, any>>(`SELECT id, owner_id, created_by, phone FROM leads WHERE id = ? AND deleted_at IS NULL`, parsed.sourceLeadId)
      : undefined
    const sourceLeadOpen = Boolean(sourceLead && leadVisible(actor, sourceLead))
    if (parsed.mainApplicant.phone.length < 6 || parsed.mainApplicant.phone === MASK) {
      const leadPhone = sourceLeadOpen ? String(sourceLead!.phone ?? '').trim() : ''
      if (leadPhone.replace(/\D/g, '').length < 6) throw bad("Enter the client's UAE mobile")
      parsed.mainApplicant.phone = leadPhone
    }
    const created = createCaseLoginRecord({
      actorUserId: actor.id,
      actorName: actor.name,
      actorRole: actor.bw_role ?? actor.role_name,
      sourceLeadId: parsed.sourceLeadId ?? null,
      preferredRefId: parsed.preferredRefId ?? null,
      permanentRef: parsed.permanentRef ?? null,
      leadChannel: parsed.leadChannel || 'Direct Advisor Login',
      partnerRef: parsed.partnerRef,
      referral: { referredBy: parsed.referredBy, referrerPhone: parsed.referrerPhone, marketingConsent: parsed.marketingConsent },
      pipelineStage: (parsed.pipelineStage as StageCode) || '04_COLLECT_PAPERS',
      propertyDetails: parsed.propertyDetails,
      mainApplicant: {
        ...parsed.mainApplicant,
        workEmail: parsed.mainApplicant.workEmail || parsed.mainApplicant.email || '',
      },
      coApplicants: (parsed.coApplicants?.length ? parsed.coApplicants : parsed.coBorrower ? [parsed.coBorrower] : []).map(c => ({
        ...c,
        workEmail: c.workEmail || c.email || '',
      })),
      clientProvidedPassword: parsed.clientProvidedPassword,
      initialClientNote: parsed.initialClientNote,
      internalStaffNote: parsed.internalStaffNote,
    })

    // Opened from an enquiry: the enquiry gets the details entered, so the two agree (phone app and web).
    let leadUpdated: { id: number; ref: string; fields: string[] } | null = null
    const linkedLeadId = Number(created.row.source_lead_id || 0)
    if (sourceLeadOpen && linkedLeadId === Number(parsed.sourceLeadId)) {
      try {
        const fields = updateLeadFromCase(
          linkedLeadId,
          {
            mainApplicant: parsed.mainApplicant,
            propertyDetails: parsed.propertyDetails,
            coApplicants: created.row.co_borrower_json,
            leadChannel: parsed.leadChannel,
            partnerRef: parsed.partnerRef,
            referral: { referredBy: parsed.referredBy, referrerPhone: parsed.referrerPhone, marketingConsent: parsed.marketingConsent },
          },
          { ...reqCtx(req), system: true },
        )
        const ref = q.get<{ permanent_ref: string | null; lead_no: string | null }>(`SELECT permanent_ref, lead_no FROM leads WHERE id = ?`, linkedLeadId)
        leadUpdated = { id: linkedLeadId, ref: String(ref?.permanent_ref || ref?.lead_no || ''), fields }
      } catch (err) {
        // The case is open either way; a value the enquiry refuses is left as it was.
        req.log.warn({ err, leadId: linkedLeadId }, 'case login: enquiry not updated from the new case')
      }
    }

    return reply.code(201).send({
      ok: true,
      caseLogin: sanitizeCaseLoginForStaff(created.row, created.docs, created.notes),
      tempPassword: created.tempPasswordIssuedOnce,
      leadUpdated,
    })
  })

  app.get('/api/v1/case-logins/:id', async req => {
    const actor = req.user!
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Mortgage Application not found')
    assertCaseLoginAccess(row, actor)
    const { docs, notes } = loadCaseLoginChildren(row.id)
    return {
      ok: true,
      caseLogin: sanitizeCaseLoginForStaff(row, docs, notes),
    }
  })

  app.patch('/api/v1/case-logins/:id', async req => {
    const actor = req.user!
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Mortgage Application not found')
    assertCaseLoginAccess(row, actor)

    const parsed = patchCaseLoginSchema.parse(req.body ?? {})
    if (parsed.coordinatorUserId !== undefined) {
      const role = actor.bw_role ?? actor.role_name
      if (!(actor.isOwner || role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER' || role === 'OFFICE_ADMIN')) {
        throw forbidden('Only Owners, the Operations desk or the Team Manager can assign a coordinator')
      }
    }
    const updated = updateCaseLoginStaff(row.id, actor, parsed)
    return {
      ok: true,
      caseLogin: sanitizeCaseLoginForStaff(updated.row, updated.docs, updated.notes),
      warnings: updated.warnings,
    }
  })

  app.post('/api/v1/case-logins/:id/documents', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Mortgage Application not found')
    assertCaseLoginAccess(row, actor)

    let docId = ''
    let noteText = ''
    let fileName = ''
    let mimeType = 'application/pdf'
    let fileBuffer: Buffer | null = null

    if (req.isMultipart()) {
      for await (const part of req.parts()) {
        if (part.type === 'field') {
          const val = String(part.value ?? '').trim()
          if (part.fieldname === 'docId' || part.fieldname === 'docKey') docId = val
          else if (part.fieldname === 'notes') noteText = clampString(val, 400)
        } else if (part.type === 'file' && !fileBuffer) {
          fileName = part.filename || 'document.pdf'
          mimeType = part.mimetype || 'application/octet-stream'
          const chunks: Buffer[] = []
          let totalBytes = 0
          for await (const chunk of part.file) {
            totalBytes += chunk.length
            if (totalBytes > MAX_RECORD_FILE_BYTES) {
              part.file.resume()
              throw new HttpError(413, 'Document is larger than 25 MB')
            }
            chunks.push(chunk)
          }
          fileBuffer = Buffer.concat(chunks)
        }
      }
    } else {
      const b = (req.body ?? {}) as Record<string, any>
      docId = String(b.docId ?? b.docKey ?? '').trim()
      noteText = clampString(b.notes ?? '', 400)
      fileName = String(b.fileName ?? 'document.pdf').trim()
      mimeType = String(b.mimeType ?? 'application/pdf').trim()
      if (typeof b.base64 === 'string' && b.base64.trim()) {
        const raw = b.base64.includes(',') ? b.base64.split(',').pop()! : b.base64
        fileBuffer = Buffer.from(raw, 'base64')
        if (fileBuffer.byteLength > MAX_RECORD_FILE_BYTES) {
          throw new HttpError(413, 'Document is larger than 25 MB')
        }
      }
    }

    if (!docId) throw bad('docId is required')
    if (!fileBuffer || fileBuffer.byteLength === 0) throw bad('A non-empty document file is required')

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
    if (!docRow) throw notFound('Checklist document item not found for this case')

    const cleanName = safeFileName(fileName, 'document.pdf')
    const cleanMime = String(mimeType || 'application/pdf').split(';')[0]!.trim().toLowerCase()
    const storageKey = `case-logins/${row.id}/${docRow.id}/${Date.now()}-${cleanName}`
    const putRes = await storage.putObject(storageKey, fileBuffer, cleanMime)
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
      putRes.key,
      actor.name,
      now,
      noteText || null,
      now,
      docRow.id,
      row.id,
    )
    q.run(`UPDATE case_logins SET updated_at = ? WHERE id = ?`, now, row.id)
    afterCaseDocumentUploaded(row.id, String(docRow.doc_name || cleanName), { userId: actor.id, name: actor.name, viaPortal: false })
    logAudit(reqCtx(req), 'case_logins', Number(row.id), 'upload', { document: String(docRow.doc_name || cleanName) }, String(row.ref_id))

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, row.id)!
    const { docs, notes } = loadCaseLoginChildren(row.id)
    return { ok: true, caseLogin: sanitizeCaseLoginForStaff(updated, docs, notes) }
  })

  app.post('/api/v1/case-logins/:id/bank-mail', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Mortgage Application not found')
    assertCaseLoginAccess(row, actor)

    const b = (req.body ?? {}) as {
      direction?: 'OUTBOUND_TO_BANK' | 'INBOUND_FROM_BANK'
      bankName?: string
      toEmail?: string
      fromEmail?: string
      fromName?: string
      subject?: string
      body?: string
      save?: boolean
      attachments?: string[]
    }

    const direction = b.direction === 'INBOUND_FROM_BANK' ? 'INBOUND_FROM_BANK' : 'OUTBOUND_TO_BANK'
    const mailBody = String(b.body ?? '').trim()
    const subject = String(b.subject ?? '').trim()
    if (!mailBody) throw bad('Email body is required')

    if (direction === 'OUTBOUND_TO_BANK') {
      const res = appendOutboundBankMail(row.id, actor, {
        bankName: b.bankName || 'Partner Bank',
        toEmail: b.toEmail,
        subject: subject || `Mortgage Submission — ${row.ref_id}`,
        body: mailBody,
        attachments: b.attachments,
      })
      logAudit(reqCtx(req), 'case_logins', Number(row.id), 'bank-mail', { bank: b.bankName || 'Partner Bank' }, String(row.ref_id))
      // Send it for real when SMTP is set up; otherwise it stays logged and the coordinator uses "Open in Mail".
      let delivery: { sent: boolean; error?: string } = { sent: false, error: 'SMTP is not set up: email logged only' }
      if (mailConfigured() && b.toEmail) {
        const wanted = (b.attachments ?? []).map(a => String(a))
        const attachments: Array<{ filename: string; content: Buffer; contentType?: string }> = []
        let bytes = 0
        if (wanted.length) {
          const docRows = q.all<Record<string, any>>(
            `SELECT doc_name, file_name, mime_type, storage_path FROM case_login_documents WHERE case_login_id = ? AND storage_path IS NOT NULL`,
            row.id,
          )
          for (const d of docRows) {
            if (!wanted.some(w => docMatchesRequest(String(d.doc_name), w) || w === d.file_name)) continue
            const content = await storage.getObject(String(d.storage_path)).catch(() => null)
            if (!content || bytes + content.length > 20 * 1024 * 1024) continue
            bytes += content.length
            attachments.push({ filename: safeFileName(String(d.file_name || d.doc_name)), content, contentType: d.mime_type || undefined })
          }
        }
        delivery = await sendMail({
          to: b.toEmail,
          subject: String(res.message.subject),
          text: mailBody,
          replyTo: actor.email,
          fromName: `${actor.name} (Betterway)`,
          attachments,
        })
        recordOutboundDelivery(row.id, String(res.message.id), delivery)
      }
      const fresh = getCaseLoginByIdOrRef(String(row.id)) ?? res.row
      const children = loadCaseLoginChildren(row.id)
      return {
        ok: true,
        direction,
        message: res.message,
        delivery,
        caseLogin: sanitizeCaseLoginForStaff(fresh, children.docs, children.notes),
      }
    }

    // Inbound bank revert analyzer
    const analysis = analyzeBankMailDeterministic({
      subject: subject || `Bank Revert — ${row.ref_id}`,
      body: mailBody,
      bankName: b.bankName || 'Partner Bank',
      caseRefId: row.ref_id,
    })

    if (b.save === false) {
      return { ok: true, direction, analysis }
    }

    const ingested = ingestBankMailWebhook({
      caseRefId: row.ref_id,
      bankName: b.bankName || 'Partner Bank',
      fromName: b.fromName || b.bankName || 'Bank Underwriting',
      fromEmail: b.fromEmail && b.fromEmail.includes('@') ? b.fromEmail : 'underwriting@partnerbank.ae',
      subject: subject || `[${row.ref_id}] Bank Revert`,
      body: mailBody,
      attachments: b.attachments,
    })
    const ch = loadCaseLoginChildren(ingested.caseLogin.id)
    return {
      ok: true,
      direction,
      deduplicated: ingested.deduplicated,
      analysis: ingested.analysis,
      caseLogin: sanitizeCaseLoginForStaff(ingested.caseLogin, ch.docs, ch.notes),
    }
  })

  app.get('/api/v1/case-logins/:id/documents/:docId/file', async (req, reply) => {
    const actor = req.user!
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Mortgage Application not found')
    assertCaseLoginAccess(row, actor)

    const rawDocId = String((req.params as any).docId ?? '').trim()
    if (!rawDocId) throw bad('Document ID is required')

    const docRow = /^\d+$/.test(rawDocId)
      ? q.get<Record<string, any>>(
          `SELECT * FROM case_login_documents WHERE id = ? AND case_login_id = ?`,
          Number(rawDocId),
          row.id,
        )
      : q.get<Record<string, any>>(
          `SELECT * FROM case_login_documents WHERE doc_key = ? AND case_login_id = ?`,
          rawDocId,
          row.id,
        )
    if (!docRow || !docRow.storage_path) {
      throw notFound('Uploaded document file not found')
    }

    const bytes = await storage.getObject(String(docRow.storage_path))
    if (!bytes) {
      throw notFound('Document file content missing from storage')
    }

    const mime = String(docRow.mime_type || 'application/octet-stream')
    const fname = safeFileName(String(docRow.file_name || docRow.doc_name || 'document.pdf'))
    reply.header('Content-Type', mime)
    reply.header('Content-Disposition', `inline; filename="${fname}"`)
    reply.header('Cache-Control', 'private, no-store')
    return reply.send(bytes)
  })

  app.post('/api/v1/case-logins/bank-mail-webhook', async (req, reply) => {
    const authCheck = verifyBankMailSecret(req)
    if (!authCheck.ok) {
      return reply.code(authCheck.status).send({ error: authCheck.error })
    }

    const parsed = bankMailWebhookSchema.parse(req.body ?? {})
    const result = ingestBankMailWebhook({
      caseRefId: parsed.caseRefId,
      bankName: parsed.bankName,
      fromName: parsed.fromName,
      fromEmail: parsed.fromEmail,
      subject: parsed.subject,
      body: parsed.body,
      externalMessageId: parsed.externalMessageId ?? parsed.messageId,
      attachments: parsed.attachments,
    })

    return reply.code(result.deduplicated ? 200 : 201).send({
      ok: true,
      deduplicated: result.deduplicated,
      caseRefId: result.caseLogin.ref_id,
      caseLoginId: String(result.caseLogin.id),
      pipelineStage: result.caseLogin.pipeline_stage,
      analysis: result.analysis,
    })
  })
}
