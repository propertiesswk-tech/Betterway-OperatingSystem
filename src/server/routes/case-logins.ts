import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { assertCaseLoginAccess, filterCaseLoginsForActor } from '../engine'
import { storage } from '../integrations/storage'
import { bad, forbidden, notFound } from '../util'
import { assertCookieCsrfIfBrowser } from './helpers'
import {
  getBankMailWebhookSecret,
  isProdEnv,
  safeFileName,
  timingSafeStringEqual,
} from '../lib/website-security'
import {
  createCaseLoginRecord,
  getCaseLoginByIdOrRef,
  ingestBankMailWebhook,
  loadCaseLoginChildren,
  sanitizeCaseLoginForStaff,
  updateCaseLoginStaff,
} from '../domain/case-logins'
import type { StageCode } from '../../shared/mortgage/types'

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
  }),
  mainApplicant: z.object({
    fullName: z.string().trim().min(2).max(120),
    workEmail: z.string().trim().email().max(160).optional(),
    email: z.string().trim().email().max(160).optional(),
    phone: z.string().trim().min(6).max(40),
    residency: z.string().trim().max(40).optional(),
    employmentType: z.string().trim().max(40).optional(),
    employerOrCompanyName: z.string().trim().max(160).optional(),
    monthlyIncomeAed: z.coerce.number().min(0).max(50_000_000).optional(),
    existingEmisAed: z.coerce.number().min(0).max(50_000_000).optional(),
  }),
  coBorrower: z
    .object({
      fullName: z.string().trim().min(2).max(120),
      relationshipToMain: z.string().trim().max(60).optional().or(z.literal('')).transform(v => v || undefined),
      workEmail: z.string().trim().email().max(160).optional().or(z.literal('')).transform(v => v || undefined),
      email: z.string().trim().email().max(160).optional().or(z.literal('')).transform(v => v || undefined),
      phone: z.string().trim().max(40).optional().or(z.literal('')).transform(v => v || undefined),
      residency: z.string().trim().max(40).optional(),
      employmentType: z.string().trim().max(40).optional(),
      monthlyIncomeAed: z.coerce.number().min(0).max(50_000_000).optional(),
    })
    .nullish(),
  sourceLeadId: z.coerce.number().int().positive().nullish(),
  preferredRefId: z.string().trim().max(40).optional(),
  permanentRef: z.string().trim().max(40).optional(),
  leadChannel: z.string().trim().max(60).optional(),
  partnerRef: z.string().trim().max(40).optional(),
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
    })
    .optional(),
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
    const rows = stageFilter
      ? q.all<Record<string, any>>(
          `SELECT * FROM case_logins WHERE deleted_at IS NULL AND pipeline_stage = ? ORDER BY id DESC LIMIT 200`,
          stageFilter,
        )
      : q.all<Record<string, any>>(`SELECT * FROM case_logins WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)

    const visible = filterCaseLoginsForActor(rows, actor)
    return {
      ok: true,
      count: visible.length,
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
    const created = createCaseLoginRecord({
      actorUserId: actor.id,
      actorName: actor.name,
      actorRole: actor.bw_role ?? actor.role_name,
      sourceLeadId: parsed.sourceLeadId ?? null,
      preferredRefId: parsed.preferredRefId ?? null,
      permanentRef: parsed.permanentRef ?? null,
      leadChannel: parsed.leadChannel || 'Direct Advisor Login',
      partnerRef: parsed.partnerRef,
      pipelineStage: (parsed.pipelineStage as StageCode) || '04_COLLECT_PAPERS',
      propertyDetails: parsed.propertyDetails,
      mainApplicant: {
        ...parsed.mainApplicant,
        workEmail: parsed.mainApplicant.workEmail || parsed.mainApplicant.email || '',
      },
      coBorrower: parsed.coBorrower
        ? {
            ...parsed.coBorrower,
            workEmail: parsed.coBorrower.workEmail || parsed.coBorrower.email || '',
          }
        : null,
      clientProvidedPassword: parsed.clientProvidedPassword,
      initialClientNote: parsed.initialClientNote,
      internalStaffNote: parsed.internalStaffNote,
    })

    return reply.code(201).send({
      ok: true,
      caseLogin: sanitizeCaseLoginForStaff(created.row, created.docs, created.notes),
      tempPassword: created.tempPasswordIssuedOnce,
    })
  })

  app.get('/api/v1/case-logins/:id', async req => {
    const actor = req.user!
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Case Login not found')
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
    if (!row) throw notFound('Case Login not found')
    assertCaseLoginAccess(row, actor)

    const parsed = patchCaseLoginSchema.parse(req.body ?? {})
    const updated = updateCaseLoginStaff(row.id, actor, parsed)
    return {
      ok: true,
      caseLogin: sanitizeCaseLoginForStaff(updated.row, updated.docs, updated.notes),
    }
  })

  app.get('/api/v1/case-logins/:id/documents/:docId/file', async (req, reply) => {
    const actor = req.user!
    const row = getCaseLoginByIdOrRef((req.params as any).id)
    if (!row) throw notFound('Case Login not found')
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
