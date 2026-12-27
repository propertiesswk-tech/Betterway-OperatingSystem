import type { FastifyPluginAsync } from 'fastify'
import { keepPartnerPicture, partnerDesigns, savePartnerContact, savePartnerDesign, sendPartnerDesign } from './brand-kit'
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
  isProdEnv,
  resolveIntakeClientIp,
  signPartnerToken,
  verifyWebsiteSignature,
  isHubApplyOrigin,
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
import {
  buildPartnerInsights,
  buildReferAndEarn,
  canCustomisePartners,
  defaultPlanFor,
  listPartnerClients,
  listPartnerPayouts,
  listPartnerResources,
  listPartnerUpdates,
  partnerPulse,
  partnerClientLink,
  partnerContact,
  partnerTermsForStaff,
  requestPartnerCaseUpdate,
  resolvePartnerTerms,
  updatePartnerTerms,
  type InsightPeriod,
} from '../domain/partner-portal-insights'
import { PARTNER_FEATURE_KEYS, PARTNER_PAYOUT_MODELS, type PartnerFeatureKey } from '../../shared/partner-features'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { getDubaiNews } from '../lib/dubai-news'
import { receiveEnquiry, threadMessages } from '../domain/enquiries'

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
  invitedBy: z.string().trim().max(20).optional().or(z.literal('')),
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

const updateRequestSchema = z.object({
  message: z.string().trim().max(500).optional(),
})

const nullableNumber = (min: number, max: number) => z.union([z.coerce.number().min(min).max(max), z.null()]).optional()

const partnerTermsSchema = z.object({
  planId: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
  accountManagerId: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
  features: z
    .record(z.string(), z.union([z.boolean(), z.null()]))
    .refine(v => Object.keys(v).every(k => (PARTNER_FEATURE_KEYS as string[]).includes(k)), 'Unknown feature')
    .optional(),
  custom: z
    .object({
      payoutModel: z.union([z.enum(PARTNER_PAYOUT_MODELS), z.null()]).optional(),
      splitPct: nullableNumber(0, 100),
      loanPct: nullableNumber(0, 5),
      flatFeeAed: nullableNumber(0, 1_000_000),
      payoutDays: nullableNumber(1, 180),
    })
    .optional(),
})

/** The signed-in, approved partner for a portal request, or null after sending the error. */
function activePartner(req: FastifyRequest, reply: FastifyReply): Record<string, any> | null {
  const sess = getPartnerSession(req)
  if (!sess) {
    reply.code(401).send({ ok: false, authenticated: false, error: 'Partner portal authentication required' })
    return null
  }
  const partner = q.get<Record<string, any>>(
    `SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`,
    Number(sess.partnerId),
  )
  if (!partner || partner.status !== 'Approved' || !partner.portal_enabled) {
    clearPartnerCookie(req, reply)
    reply.code(403).send({ error: 'Partner portal access revoked or awaiting approval' })
    return null
  }
  return partner
}

/** Sends 403 and returns false when the partner's plan does not include the feature. */
function requireFeature(partner: Record<string, any>, reply: FastifyReply, feature: PartnerFeatureKey): boolean {
  if (resolvePartnerTerms(partner).features[feature]) return true
  reply.code(403).send({ error: 'This section is not part of your plan. Ask your Betterway contact to switch it on.' })
  return false
}

/** Plan, features and contact details the portal shell needs on every page. */
function portalContext(partner: Record<string, any>) {
  const eff = resolvePartnerTerms(partner)
  return {
    plan: eff.plan,
    terms: eff.terms,
    features: eff.features,
    contact: partnerContact(partner),
    clientLink: eff.features.client_link ? partnerClientLink(partner) : null,
  }
}

function registrationReply(reply: FastifyReply, partner: Record<string, any>) {
  return reply.code(201).send({
    ok: true,
    partnerId: String(partner.id),
    partnerCode: partner.partner_code,
    status: partner.status,
    partner: sanitizePartnerPublic(partner),
  })
}

export const partnerPortalRoutes: FastifyPluginAsync = async app => {
  // Live Dubai property / mortgage headlines for the hub sign-in page (public, cached).
  app.get('/api/v1/partner-portal/news', async (_req, reply) => {
    const feed = await getDubaiNews()
    reply.header('Cache-Control', 'public, max-age=300')
    return { ok: true, ...feed }
  })

  // Partner application made on hub.betterwaymortgages.ae itself. Same rules as /register, which the
  // website signs; here the browser origin is checked instead and the rate limit is tighter.
  app.post('/api/v1/partner-portal/apply', async (req, reply) => {
    if (!isHubApplyOrigin(String(req.headers.origin ?? ''))) {
      return reply.code(403).send({ error: 'Apply from hub.betterwaymortgages.ae.' })
    }
    const ip = resolveIntakeClientIp(req, extractProxyClientIp)
    const rl = await checkDbRateLimit(`partner:apply:${ip}`, 5, 60 * 60)
    if (!rl.allowed) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(rl.resetAt) - Date.now()) / 1000))
      reply.header('Retry-After', String(retryAfter))
      return reply.code(429).send({ error: 'Too many applications from this connection. Try again later.', retryAfterSec: retryAfter })
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    // Honeypot: real people never fill this hidden field.
    if (typeof body.website === 'string' && body.website.trim()) {
      return reply.code(201).send({ ok: true, status: 'Pending' })
    }
    const parsed = registerPartnerSchema.parse(body)
    const partner = registerPartnerAgency({ ...parsed, defaultSplitPct: parsed.preferredSplitPct })
    return registrationReply(reply, partner)
  })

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
    return registrationReply(reply, partner)
  })

  app.post('/api/v1/partner-portal/auth', async (req, reply) => {
    // The website signs out through /auth with { action: 'logout' }.
    if ((req.body as Record<string, unknown> | undefined)?.action === 'logout') {
      clearPartnerCookie(req, reply)
      return reply.code(200).send({ ok: true, authenticated: false })
    }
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

    // The same account tried from many addresses is locked too.
    const accountKey = `partner:lock:${emailNorm}`
    const accountLock = checkDbLockout(accountKey, 30)
    if (accountLock.locked) {
      reply.header('Retry-After', String(accountLock.retryAfterSec))
      return reply.code(429).send({ error: 'Partner portal locked after repeated failed sign-ins. Please wait and try again.', retryAfterSec: accountLock.retryAfterSec })
    }

    const partner = q.get<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE lower(email) = ? AND deleted_at IS NULL LIMIT 1`,
      emailNorm,
    )
    // An unknown email takes as long as a wrong password.
    if (!verifyPassword(parsed.password, partner?.portal_password_hash || null) || !partner) {
      await checkDbRateLimit(lockKey, 5, 15 * 60)
      await checkDbRateLimit(accountKey, 30, 60 * 60)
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
    clearDbLockout(accountKey)
    q.run(`UPDATE partner_agencies SET updated_at = ? WHERE id = ?`, nowIso(), partner.id)
    const fresh = q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ?`, partner.id)!

    const token = signPartnerToken(fresh.id, fresh.partner_code)
    attachPartnerCookie(req, reply, token)

    return reply.code(200).send({
      ok: true,
      authenticated: true,
      ...buildPartnerDashboard(fresh),
      ...portalContext(fresh),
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
      ...portalContext(partner),
    })
  })

  app.get('/api/v1/partner-portal/dashboard', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner) return reply
    const raw = String((req.query as Record<string, unknown>)?.period || 'ytd')
    const period: InsightPeriod = raw === '12m' || raw === 'all' ? raw : 'ytd'
    return reply.code(200).send({ ok: true, ...buildPartnerInsights(partner, period) })
  })

  app.get('/api/v1/partner-portal/clients', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'clients')) return reply
    return reply.code(200).send({ ok: true, ...listPartnerClients(partner) })
  })

  app.post('/api/v1/partner-portal/clients/:ref/update-request', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner) return reply
    const rl = await checkDbRateLimit(`partner:update-request:${partner.id}`, 20, 60 * 60)
    if (!rl.allowed) return reply.code(429).send({ error: 'You have sent many requests. Please try again in an hour.' })
    const parsed = updateRequestSchema.parse(req.body ?? {})
    const ref = String((req.params as Record<string, unknown>).ref || '').slice(0, 60)
    return reply.code(200).send(requestPartnerCaseUpdate(partner, ref, parsed.message))
  })

  app.get('/api/v1/partner-portal/pulse', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner) return reply
    reply.header('cache-control', 'no-store')
    return reply.send({ ok: true, ...partnerPulse(partner) })
  })

  // Messages between the partner and our team. Answers are written in the OS enquiry inbox.
  app.get('/api/v1/partner-portal/messages', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner) return reply
    const after = Math.max(0, Math.trunc(Number((req.query as Record<string, unknown>)?.after)) || 0)
    const id = q.val<number>(`SELECT id FROM enquiry_threads WHERE thread_key = ?`, `partner:${partner.id}`)
    reply.header('cache-control', 'no-store')
    return reply.send({
      ok: true,
      messages: id
        ? threadMessages(Number(id), { after, notes: false }).map(m => ({ id: m.id, from: m.direction === 'in' ? 'partner' : 'team', author: m.author, body: m.body, at: m.at }))
        : [],
    })
  })

  app.post('/api/v1/partner-portal/messages', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner) return reply
    const rl = await checkDbRateLimit(`partner:messages:${partner.id}`, 40, 10 * 60)
    if (!rl.allowed) return reply.code(429).send({ error: 'You have sent many messages. Please try again in a few minutes.' })
    const { message } = z.object({ message: z.string().trim().min(1, 'Write your message').max(4000) }).parse(req.body ?? {})
    const { messageId } = receiveEnquiry({
      key: `partner:${partner.id}`, source: 'partner_message', subject: String(partner.company_name || ''), name: partner.contact_name || partner.company_name,
      phone: partner.phone, email: partner.email, partnerId: Number(partner.id), message,
    })
    return reply.code(201).send({ ok: true, id: messageId })
  })

  app.get('/api/v1/partner-portal/payouts', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'payouts')) return reply
    return reply.code(200).send({ ok: true, ...listPartnerPayouts(partner) })
  })

  app.get('/api/v1/partner-portal/updates', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'bank_updates')) return reply
    return reply.code(200).send({ ok: true, ...listPartnerUpdates(partner) })
  })

  app.get('/api/v1/partner-portal/resources', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner) return reply
    const tutorials = String((req.query as Record<string, unknown>)?.kind || '') === 'tutorials'
    if (!requireFeature(partner, reply, tutorials ? 'tutorials' : 'documents')) return reply
    return reply.code(200).send({ ok: true, ...listPartnerResources(partner, tutorials ? 'Tutorials' : 'Documents centre') })
  })

  /** Cards and posts with the partner's name, their own words and the details they want on them. */
  const partnerPerson = (partner: Record<string, any>) => {
    const pub = sanitizePartnerPublic(partner) as Record<string, any>
    const name = String(pub.contactName || pub.companyName || 'Partner')
    return {
      name,
      company: pub.companyName && pub.companyName !== name ? String(pub.companyName) : '',
      phone: String(pub.phone || ''),
      email: String(pub.email || ''),
      link: portalContext(partner).clientLink ?? undefined,
    }
  }
  app.get('/api/v1/partner-portal/designs', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'digital_assets')) return reply
    return reply.code(200).send({ ok: true, ...partnerDesigns(Number(partner.id), partnerPerson(partner)) })
  })
  app.get('/api/v1/partner-portal/designs/:design', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'digital_assets')) return reply
    return sendPartnerDesign(req, reply, Number(partner.id), partnerPerson(partner))
  })
  app.put('/api/v1/partner-portal/designs/contact', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'digital_assets')) return reply
    return reply.code(200).send({ ok: true, contact: savePartnerContact(Number(partner.id), req.body) })
  })
  app.put('/api/v1/partner-portal/designs/:design', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'digital_assets')) return reply
    const edits = await savePartnerDesign(Number(partner.id), (req.params as { design: string }).design, (req.body as { edits?: unknown })?.edits ?? {})
    return reply.code(200).send({ ok: true, edits })
  })
  app.delete('/api/v1/partner-portal/designs/:design', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'digital_assets')) return reply
    await savePartnerDesign(Number(partner.id), (req.params as { design: string }).design, null)
    return reply.code(200).send({ ok: true, edits: {} })
  })
  app.post('/api/v1/partner-portal/designs/:design/picture', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'digital_assets')) return reply
    return reply.code(200).send({ ok: true, picture: await keepPartnerPicture(req, Number(partner.id), (req.params as { design: string }).design) })
  })

  app.get('/api/v1/partner-portal/refer-earn', async (req, reply) => {
    const partner = activePartner(req, reply)
    if (!partner || !requireFeature(partner, reply, 'refer_earn')) return reply
    return reply.code(200).send({ ok: true, ...buildReferAndEarn(partner) })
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
      `SELECT a.*, p.name AS plan_name FROM partner_agencies a
       LEFT JOIN partner_plans p ON p.id = a.plan_id
       WHERE a.deleted_at IS NULL ORDER BY a.id DESC`,
    )
    // Pending partners show the plan they will get on approval.
    const approvalPlans = new Map<string, string | null>()
    const approvalPlanName = (type: unknown): string | null => {
      const key = String(type ?? '')
      if (!approvalPlans.has(key)) approvalPlans.set(key, defaultPlanFor(key)?.name ?? null)
      return approvalPlans.get(key) ?? null
    }
    return {
      ok: true,
      partners: rows.map(r => ({
        ...sanitizePartnerPublic(r),
        planName: r.plan_name || null,
        approvalPlanName: r.status === 'Pending Approval' && !r.plan_id ? approvalPlanName(r.partner_type) : null,
      })),
    }
  })

  app.get('/api/v1/partners/plans', async req => {
    if (!canCustomisePartners(req.user!)) {
      throw forbidden('Only partner administrators can view partner plans')
    }
    const plans = q.all<Record<string, any>>(`SELECT * FROM partner_plans WHERE deleted_at IS NULL ORDER BY id ASC`)
    const counts = q.all<{ plan_id: number; n: number }>(
      `SELECT plan_id, COUNT(*) AS n FROM partner_agencies WHERE plan_id IS NOT NULL AND deleted_at IS NULL GROUP BY plan_id`,
    )
    const countMap = new Map(counts.map(c => [Number(c.plan_id), Number(c.n)]))
    return {
      ok: true,
      plans: plans.map(p => ({
        id: p.id,
        name: p.name,
        audience: p.audience,
        status: p.status,
        defaultForNew: Boolean(p.default_for_new),
        description: p.description || '',
        partners: countMap.get(Number(p.id)) ?? 0,
        terms: {
          payoutModel: p.payout_model,
          splitPct: Number(p.split_pct ?? 0),
          loanPct: Number(p.loan_pct ?? 0),
          flatFeeAed: fromCents(p.flat_fee_aed),
          payoutDays: Number(p.payout_days ?? 30),
          boostAfterCases: Number(p.boost_after_cases ?? 0),
          boostSplitPct: Number(p.boost_split_pct ?? 0),
          inviteBonusAed: fromCents(p.invite_bonus_aed),
        },
        features: Object.fromEntries(PARTNER_FEATURE_KEYS.map(k => [k, p[`feature_${k}`] === null || p[`feature_${k}`] === undefined ? null : Boolean(p[`feature_${k}`])])),
      })),
    }
  })

  app.get('/api/v1/partners/staff-contacts', async req => {
    if (!canCustomisePartners(req.user!)) {
      throw forbidden('Only partner administrators can assign partner contacts')
    }
    const rows = q.all<Record<string, any>>(
      `SELECT id, name, designation FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY name ASC`,
    )
    return { ok: true, contacts: rows.map(r => ({ id: r.id, name: r.name, title: r.designation || '' })) }
  })

  app.get('/api/v1/partners/:id/terms', async req => {
    if (!canCustomisePartners(req.user!)) {
      throw forbidden('Only partner administrators can view partner terms')
    }
    const partnerId = idOf((req.params as any).id)
    const row = q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, partnerId)
    if (!row) throw notFound('Partner not found')
    return { ok: true, partner: sanitizePartnerPublic(row), ...partnerTermsForStaff(row) }
  })

  app.put('/api/v1/partners/:id/terms', async req => {
    const partnerId = idOf((req.params as any).id)
    const parsed = partnerTermsSchema.parse(req.body ?? {})
    const result = updatePartnerTerms(req.user!, partnerId, parsed as any)
    return { ok: true, changed: result.changed, partner: sanitizePartnerPublic(result.partner), ...partnerTermsForStaff(result.partner) }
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
       ORDER BY p.id DESC LIMIT 1000`,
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
