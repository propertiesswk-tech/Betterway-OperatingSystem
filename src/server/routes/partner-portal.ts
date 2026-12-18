import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { verifyPassword } from '../auth'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { forbidden, fromCents, notFound, nowIso } from '../util'
import { extractProxyClientIp } from '../app'
import { idOf } from './helpers'
import {
  attachPartnerCookie,
  checkDbLockout,
  clearDbLockout,
  clearPartnerCookie,
  extractRawBody,
  getPartnerSession,
  resolveIntakeClientIp,
  signPartnerToken,
  verifyWebsiteSignature,
} from '../lib/website-security'
import {
  buildPartnerDashboard,
  canManagePartners,
  createPartnerPayoutRequest,
  createPartnerReferralForAgency,
  decidePartnerAgency,
  registerPartnerAgency,
  sanitizePartnerPublic,
} from '../domain/partner-portal'

const registerPartnerSchema = z.object({
  partnerType: z.enum(['agent', 'affiliate']).optional(),
  contactName: z.string().trim().min(2).max(120),
  agencyName: z.string().trim().max(160).optional().or(z.literal('')),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(7).max(40),
  // The website asks agents for their BRN and makes the agency ORN optional; the domain requires a RERA or licence reference for agents.
  reraOrn: z.string().trim().max(60).optional().or(z.literal('')),
  reraBrn: z.string().trim().max(60).optional().or(z.literal('')),
  tradeLicense: z.string().trim().max(80).optional().or(z.literal('')),
  corporateBankName: z.string().trim().max(120).optional().or(z.literal('')),
  corporateIban: z
    .string()
    .trim()
    .max(34)
    .optional()
    .or(z.literal(''))
    .refine(
      v => !v || /^AE\d{21}$/i.test(v.replace(/\s+/g, '')),
      'Corporate IBAN must be a valid 23-character UAE IBAN starting with AE',
    ),
  password: z.string().min(8).max(128),
  agreement: z.literal(true),
  preferredSplitPct: z.coerce.number().min(0).max(50).optional(),
  notes: z.string().max(1000).optional(),
  introducerSource: z.string().trim().max(40).optional(),
  affiliateDeclaration: z.boolean().optional(),
}).superRefine((v, ctx) => {
  if (v.partnerType !== 'affiliate' && (v.agencyName ?? '').length < 2) {
    ctx.addIssue({ code: 'custom', path: ['agencyName'], message: 'Agency name is required' })
  }
})

const partnerAuthSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(4).max(128),
})

const partnerReferralSchema = z.object({
  clientName: z.string().trim().min(2).max(120),
  clientPhone: z.string().trim().min(7).max(40),
  clientEmail: z.string().trim().email().max(160).optional().or(z.literal('')),
  propertyPriceAed: z.coerce.number().min(0).max(500_000_000).optional(),
  propertyCommunity: z.string().trim().max(120).optional(),
  note: z.string().trim().max(800).optional(),
  clientConsent: z.literal(true),
})

const partnerDecisionSchema = z.object({
  action: z.enum(['approve', 'suspend', 'reject', 'reactivate', 'enable_portal', 'disable_portal']),
  note: z.string().max(500).optional(),
})

const partnerPayoutSchema = z.object({
  caseRefId: z.string().trim().max(40).optional(),
  referralId: z.coerce.number().int().positive().optional(),
  amountAed: z.coerce.number().positive().max(10_000_000),
  vatAmountAed: z.coerce.number().min(0).max(1_000_000).optional(),
  payeeAccountType: z.string().trim().max(30).optional(),
  destinationIban: z.string().trim().max(40).optional(),
  ornVerified: z.boolean().optional(),
  bankLetterVerified: z.boolean().optional(),
  note: z.string().max(400).optional(),
})

export const partnerPortalRoutes: FastifyPluginAsync = async app => {
  app.post('/api/v1/partner-portal/register', async (req, reply) => {
    const rawBody = extractRawBody(req)
    const sigCheck = verifyWebsiteSignature(
      rawBody,
      req.headers['x-betterway-signature'],
      req.headers['x-betterway-timestamp'],
    )
    if (!sigCheck.ok) {
      return reply.code(sigCheck.status).send({ error: sigCheck.error })
    }

    const ip = resolveIntakeClientIp(req, extractProxyClientIp)
    const rl = await checkDbRateLimit(`partner:register:${ip}`, 10, 15 * 60)
    if (!rl.allowed) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(rl.resetAt) - Date.now()) / 1000))
      reply.header('Retry-After', String(retryAfter))
      return reply.code(429).send({ error: 'Too many partner registration requests. Try again later.', retryAfterSec: retryAfter })
    }

    const parsed = registerPartnerSchema.parse(req.body ?? {})
    const partner = registerPartnerAgency({
      ...parsed,
      defaultSplitPct: parsed.preferredSplitPct,
    })
    return reply.code(201).send({
      ok: true,
      partnerId: String(partner.id),
      partnerCode: partner.partner_code,
      status: partner.status,
      partner: sanitizePartnerPublic(partner),
    })
  })

  app.post('/api/v1/partner-portal/auth', async (req, reply) => {
    const ip = resolveIntakeClientIp(req, extractProxyClientIp)
    const ipFailKey = `partner:auth:fail:ip:${ip}`
    const ipLock = checkDbLockout(ipFailKey, 15)
    if (ipLock.locked) {
      reply.header('Retry-After', String(ipLock.retryAfterSec))
      return reply.code(429).send({
        error: 'Partner portal locked after repeated failed sign-ins. Wait 15 minutes.',
        retryAfterSec: ipLock.retryAfterSec,
      })
    }

    const parsed = partnerAuthSchema.parse(req.body ?? {})
    const emailNorm = parsed.email.toLowerCase()
    const lockKey = `partner:lock:${emailNorm}:${ip}`
    const lock = checkDbLockout(lockKey, 5)
    if (lock.locked) {
      reply.header('Retry-After', String(lock.retryAfterSec))
      return reply.code(429).send({
        error: 'Partner portal locked after repeated failed sign-ins. Wait 15 minutes.',
        retryAfterSec: lock.retryAfterSec,
      })
    }

    const partner = q.get<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE lower(email) = ? AND deleted_at IS NULL LIMIT 1`,
      emailNorm,
    )
    if (!partner || !partner.portal_password_hash || !verifyPassword(parsed.password, String(partner.portal_password_hash))) {
      await checkDbRateLimit(lockKey, 5, 15 * 60)
      await checkDbRateLimit(ipFailKey, 15, 15 * 60)
      return reply.code(401).send({ error: 'Invalid partner email or password' })
    }

    if (partner.status !== 'Approved' || !partner.portal_enabled) {
      return reply.code(403).send({
        error: 'Partner agency is awaiting approval or portal access is currently paused',
        status: partner.status,
      })
    }

    clearDbLockout(lockKey)
    q.run(`UPDATE partner_agencies SET updated_at = ? WHERE id = ?`, nowIso(), partner.id)
    const fresh = q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ?`, partner.id)!

    const token = signPartnerToken(fresh.id, fresh.partner_code)
    attachPartnerCookie(req, reply, token)

    return reply.code(200).send({
      ok: true,
      authenticated: true,
      ...buildPartnerDashboard(fresh),
    })
  })

  app.get('/api/v1/partner-portal/me', async (req, reply) => {
    const sess = getPartnerSession(req)
    if (!sess) {
      return reply.code(401).send({ ok: false, authenticated: false, error: 'Partner portal authentication required' })
    }
    const partner = q.get<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`,
      Number(sess.partnerId),
    )
    if (!partner || partner.status !== 'Approved' || !partner.portal_enabled) {
      clearPartnerCookie(req, reply)
      return reply.code(403).send({ error: 'Partner portal access revoked or awaiting approval' })
    }
    return reply.code(200).send({
      ok: true,
      authenticated: true,
      ...buildPartnerDashboard(partner),
    })
  })

  app.post('/api/v1/partner-portal/referrals', async (req, reply) => {
    const sess = getPartnerSession(req)
    if (!sess) {
      return reply.code(401).send({ error: 'Partner portal authentication required' })
    }
    const partner = q.get<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`,
      Number(sess.partnerId),
    )
    if (!partner || partner.status !== 'Approved' || !partner.portal_enabled) {
      return reply.code(403).send({ error: 'Partner portal access is not active' })
    }

    const rl = await checkDbRateLimit(`partner:referral:${partner.id}`, 30, 15 * 60)
    if (!rl.allowed) {
      return reply.code(429).send({ error: 'Referral rate limit reached. Please wait a few minutes.' })
    }

    const parsed = partnerReferralSchema.parse(req.body ?? {})
    const result = createPartnerReferralForAgency(partner, parsed)
    return reply.code(201).send({ ok: true, ...result })
  })

  app.post('/api/v1/partner-portal/logout', async (req, reply) => {
    clearPartnerCookie(req, reply)
    return reply.code(200).send({ ok: true, authenticated: false })
  })

  // ---------------- Authenticated Betterway Staff Partner Administration ----------------
  app.get('/api/v1/partners', async req => {
    if (!canManagePartners(req.user!)) {
      throw forbidden('Only Team Managers, Operations, Office Admin, or Owners can access partner directory')
    }
    const rows = q.all<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE deleted_at IS NULL ORDER BY id DESC`,
    )
    return {
      ok: true,
      partners: rows.map(sanitizePartnerPublic),
    }
  })

  app.get('/api/v1/partners/payouts', async req => {
    if (!canManagePartners(req.user!)) {
      throw forbidden('Only Team Managers, Operations, Office Admin, or Owners can view partner payouts')
    }
    const rows = q.all<Record<string, any>>(
      `SELECT p.*, a.company_name AS partner_company_name, a.partner_code
       FROM partner_payouts p
       LEFT JOIN partner_agencies a ON a.id = p.partner_agency_id
       WHERE p.deleted_at IS NULL
       ORDER BY p.id DESC LIMIT 200`,
    )
    return {
      ok: true,
      payouts: rows.map(r => ({
        id: r.id,
        payoutNo: r.payout_no,
        partnerAgencyId: r.partner_agency_id,
        partnerCode: r.partner_code || '',
        partnerCompanyName: r.partner_company_name || `Partner #${r.partner_agency_id}`,
        payeeAccountType: r.payee_account_type || 'CORPORATE',
        destinationIban: r.destination_iban || '',
        amountAed: fromCents(Number(r.amount_aed || 0)),
        vatAmountAed: fromCents(Number(r.vat_amount_aed || 0)),
        totalAed: fromCents(Number(r.total_aed || 0)),
        status: r.status || 'Pending Dual-Owner Approval',
        payoutDate: r.payout_date || null,
        bankRef: r.bank_ref || '',
        notes: r.notes || '',
        createdAt: r.created_at,
      })),
    }
  })

  const handlePartnerDecision = async (req: any) => {
    const partnerId = idOf(req.params.id)
    const parsed = partnerDecisionSchema.parse(req.body ?? {})
    const mappedAction =
      parsed.action === 'enable_portal'
        ? 'reactivate'
        : parsed.action === 'disable_portal'
          ? 'suspend'
          : parsed.action
    const updated = decidePartnerAgency(req.user!, partnerId, mappedAction, parsed.note)
    if (!updated) throw notFound('Partner agency not found')
    return {
      ok: true,
      partner: sanitizePartnerPublic(updated),
    }
  }

  app.patch('/api/v1/partners/:id', handlePartnerDecision)
  app.post('/api/v1/partners/:id', handlePartnerDecision)

  app.post('/api/v1/partners/:id/payouts', async (req, reply) => {
    const partnerId = idOf((req.params as any).id)
    const parsed = partnerPayoutSchema.parse(req.body ?? {})
    const result = createPartnerPayoutRequest(req.user!, partnerId, parsed)
    return reply.code(201).send({
      ok: true,
      payout: {
        ...result.payout,
        amountAed: fromCents(result.payout.amount_aed),
        vatAmountAed: fromCents(result.payout.vat_amount_aed),
        totalAed: fromCents(result.payout.total_aed),
      },
      approval: result.approval,
    })
  })
}
