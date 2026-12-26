import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { MAX_CO_APPLICANTS } from '../../shared/mortgage/workflow'
import { config } from '../config'
import { isPg, q } from '../db'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { cardPhoto } from '../lib/staff-portraits'
import { bad, notFound, nowIso, safeJson } from '../util'
import { extractProxyClientIp } from '../app'
import { safePublicBaseUrl } from './helpers'
import { latestMobileAppRelease, needsNewAppFile } from './app-download'
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '../../shared/corporate-footer'
import { BW_STAFF_ACCOUNTS, seesSystemDetails } from '../../shared/bw-staff-access'
import { assertV1BaseModelIntegrity } from '../../shared/v1-base-lock'
import { UAE_BANKS } from '../../shared/mortgage/banks'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { getLatestLiveRatesSnapshot, syncLiveEiborIfStale } from '../../shared/mortgage/live-eibor-engine'
import { buildPublicRatesResponse, latestDbEiborSnapshot } from '../domain/live-rates-db'
import {
  attachClientPortalCookie,
  clampString,
  extractRawBody,
  getCloudflareEdgeSecret,
  resolveIntakeClientIp,
  signClientPortalToken,
  verifyWebsiteSignature,
} from '../lib/website-security'
import {
  createCaseLoginRecord,
  resolveDeskUser,
  resolveDeskUserByRole,
  sanitizeCaseLoginForClient,
  upsertWebsiteLead,
} from '../domain/case-logins'
import { receiveOnlineApplication, receiveWebsiteLead } from '../domain/online-intake'

function vcardEscape(val: unknown): string {
  return String(val ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .trim()
}

export const websiteCompatRoutes: FastifyPluginAsync = async app => {
  app.get('/api/health', async req => {
    let dbOk = false
    try {
      const one = q.val<number>(`SELECT 1`)
      dbOk = one === 1
    } catch {
      dbOk = false
    }
    const now = nowIso()
    // Strangers and monitors learn only whether it works; what it runs on is for the Owners and the IT role.
    return {
      ok: dbOk,
      status: dbOk ? 'operational' : 'degraded',
      time: now,
      ...(seesSystemDetails(req.user)
        ? {
            service: 'betterway-os',
            version: '5.0.0',
            originLocked: Boolean(getCloudflareEdgeSecret()),
            db: isPg ? 'postgres' : 'sqlite',
            v1BaseModel: assertV1BaseModelIntegrity(),
          }
        : {}),
    }
  })

  app.post('/api/v1/intake/leads', async (req, reply) => {
    const rawBody = extractRawBody(req)
    const sig = verifyWebsiteSignature(rawBody, req.headers['x-betterway-signature'], req.headers['x-betterway-timestamp'])
    if (!sig.ok) {
      return reply.code(sig.status).send({ error: sig.error })
    }

    const clientIp = resolveIntakeClientIp(req, extractProxyClientIp)
    const rl = await checkDbRateLimit(`intake:leads:${clientIp}`, 30, 15 * 60)
    if (!rl.allowed) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(rl.resetAt) - Date.now()) / 1000))
      reply.header('Retry-After', String(retryAfter))
      return reply.code(429).send({ error: 'Too many enquiries submitted. Please wait a few minutes.', retryAfterSec: retryAfter })
    }

    const res = receiveWebsiteLead(req.body ?? {}, { payload: rawBody })

    return reply.code(res.duplicate ? 200 : 201).send({
      ok: true,
      duplicate: res.duplicate,
      referenceCode: res.referenceCode,
      leadId: res.lead.id,
      assignedAdvisor: res.assignedAdvisor,
    })
  })

  app.post('/api/v1/intake/applications', async (req, reply) => {
    const rawBody = extractRawBody(req)
    const sig = verifyWebsiteSignature(rawBody, req.headers['x-betterway-signature'], req.headers['x-betterway-timestamp'])
    if (!sig.ok) {
      return reply.code(sig.status).send({ error: sig.error })
    }

    // Strict 5 applications per 15 minutes per visitor IP (verified via signed relay or trusted proxy)
    const clientIp = resolveIntakeClientIp(req, extractProxyClientIp)
    const rl = await checkDbRateLimit(`intake:apps:${clientIp}`, 5, 15 * 60)
    if (!rl.allowed) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(rl.resetAt) - Date.now()) / 1000))
      reply.header('Retry-After', String(retryAfter))
      return reply.code(429).send({
        error: 'Rate limit exceeded: maximum 5 mortgage applications per 15 minutes from this IP.',
        retryAfterSec: retryAfter,
      })
    }

    const { created, leadReferenceCode } = receiveOnlineApplication(req.body ?? {}, { clientIp, consentedAt: nowIso() })

    const portalToken = signClientPortalToken({
      caseLoginId: created.row.id,
      refId: created.row.ref_id,
    })
    attachClientPortalCookie(req, reply, portalToken)

    return reply.code(201).send({
      ok: true,
      caseLoginId: String(created.row.id),
      refId: created.row.ref_id,
      leadReferenceCode,
      pipelineStage: created.row.pipeline_stage,
      tempPassword: created.tempPasswordIssuedOnce,
      portalUrl: '/portal',
      clientPortal: sanitizeCaseLoginForClient(created.row, created.docs, created.notes),
    })
  })

  app.get('/api/v1/public/rates', async (_req, reply) => {
    let snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    try {
      const fromEngine = await Promise.race([
        syncLiveEiborIfStale({ force: false }),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 1200)),
      ])
      if (fromEngine?.snapshot) snap = fromEngine.snapshot
      else snap = latestDbEiborSnapshot(await getLatestLiveRatesSnapshot())
    } catch {
      snap = latestDbEiborSnapshot(snap)
    }

    reply.header('Cache-Control', 'public, max-age=60, s-maxage=300')
    return buildPublicRatesResponse(snap)
  })

  app.get('/api/v1/public/cms', async (_req, reply) => {
    const cards = q.all<Record<string, any>>(
      `SELECT c.slug, c.full_name, c.name_ar, c.designation, c.department, c.email, c.phone, c.linkedin_url, c.portrait_url, c.bio, c.vcard_enabled, u.photo_stored
       FROM digital_cards c LEFT JOIN users u ON u.id = c.user_id WHERE c.deleted_at IS NULL AND c.active = 1 ORDER BY c.id ASC`,
    )
    const offers = q.all<Record<string, any>>(
      `SELECT slug, title, bank_name, segment, rate_pct, fixed_years, max_ltv_pct, min_salary_aed, highlights, sort_order
       FROM website_offers
       WHERE deleted_at IS NULL AND published = 1 AND status = 'Published'
       ORDER BY sort_order ASC, id DESC`,
    )
    const banners = q.all<Record<string, any>>(
      `SELECT code, title, subtitle, cta_label, cta_href, image_url, placement, sort_order
       FROM website_banners
       WHERE deleted_at IS NULL AND active = 1
       ORDER BY sort_order ASC, id DESC`,
    )

    const team = cards.length
      ? cards.map(c => ({
          slug: c.slug,
          name: c.full_name,
          nameAr: c.name_ar || '',
          designation: c.designation,
          department: c.department || '',
          email: c.email || '',
          phone: c.phone || '',
          linkedinUrl: c.linkedin_url || '',
          portraitUrl: cardPhoto(c),
          bio: c.bio || '',
          vcardUrl: c.vcard_enabled ? `/api/v1/public/vcard/${encodeURIComponent(c.slug)}` : undefined,
        }))
      : BW_STAFF_ACCOUNTS.map(t => ({
          slug: t.slug,
          name: t.name,
          nameAr: t.nameAr,
          designation: t.designation,
          department: t.department,
          email: t.email,
          phone: t.phone,
          linkedinUrl: t.linkedin,
          portraitUrl: t.portraitUrl,
          bio: t.bio,
          vcardUrl: `/api/v1/public/vcard/${encodeURIComponent(t.slug)}`,
        }))

    reply.header('Cache-Control', 'public, max-age=120, s-maxage=300')
    return {
      ok: true,
      brand: {
        name: BW_COMPANY_NAME,
        legalEntity: BW_COMPANY_NAME,
        website: `https://${BW_COMPANY_PRIMARY_WEBSITE}`,
        email: BW_COMPANY_EMAIL,
        officePhone: BW_COMPANY_PHONE,
        address: BW_COMPANY_ADDRESS,
        tagline: BW_FEE_POLICY,
        licenseNo: BW_DET_LICENCE,
        dulNo: BW_DUL_NUMBER,
      },
      team,
      offers: offers.map(o => ({
        slug: o.slug,
        title: o.title,
        bankName: o.bank_name,
        segment: o.segment,
        ratePct: Number(o.rate_pct ?? 0),
        fixedYears: Number(o.fixed_years ?? 3),
        maxLtvPct: Number(o.max_ltv_pct ?? 80),
        minSalaryAed: Number(o.min_salary_aed ?? 0),
        highlights: o.highlights || '',
      })),
      banners: banners.map(b => ({
        code: b.code,
        title: b.title,
        subtitle: b.subtitle || '',
        ctaLabel: b.cta_label || 'Check CBUAE Eligibility',
        ctaHref: b.cta_href || '/calculators',
        imageUrl: b.image_url || '',
        placement: b.placement || 'Hero',
      })),
      partnerBanksCount: UAE_BANKS.length,
    }
  })

  /** One person's public card. A card that was switched off or deleted stays closed, also for the starting accounts. */
  const publicCard = (slug: string): Record<string, any> => {
    const row = q.get<Record<string, any>>(
      `SELECT c.slug, c.full_name, c.name_ar, c.designation, c.email, c.phone, c.linkedin_url, c.portrait_url, c.active, c.vcard_enabled, c.deleted_at, u.photo_stored
       FROM digital_cards c LEFT JOIN users u ON u.id = c.user_id WHERE lower(c.slug) = ? ORDER BY CASE WHEN c.deleted_at IS NULL THEN 0 ELSE 1 END, c.id DESC LIMIT 1`,
      slug,
    )
    if (row) {
      if (row.deleted_at || !Number(row.active) || !Number(row.vcard_enabled)) throw notFound('Digital business card not found')
      return row
    }
    const prof = BW_STAFF_ACCOUNTS.find(t => t.slug.toLowerCase() === slug)
    if (!prof) throw notFound('Digital business card not found')
    return { slug: prof.slug, full_name: prof.name, designation: prof.designation, email: prof.email, phone: prof.phone, linkedin_url: prof.linkedin, portrait_url: prof.portraitUrl }
  }

  app.get('/api/v1/public/card/:slug', async req => {
    const slug = clampString((req.params as any).slug, 80).toLowerCase()
    if (!slug) throw notFound('Digital business card not found')
    const card = publicCard(slug)
    return {
      ok: true,
      card: {
        slug: card.slug,
        name: card.full_name || '',
        title: card.designation || '',
        email: card.email || '',
        phone: card.phone || '',
        photo: cardPhoto(card),
        nameAr: card.name_ar || '',
        linkedin: card.linkedin_url || '',
      },
    }
  })

  app.get('/api/v1/public/vcard/:slug', async (req, reply) => {
    const slug = clampString((req.params as any).slug, 80).toLowerCase()
    if (!slug) throw notFound('Staff profile not found')

    const card = publicCard(slug)

    const parts = String(card.full_name || 'Betterway Advisor').trim().split(/\s+/)
    const first = parts[0] || ''
    const last = parts.slice(1).join(' ')
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${vcardEscape(card.full_name)}`,
      `N:${vcardEscape(last)};${vcardEscape(first)};;;`,
      `ORG:${vcardEscape(BW_COMPANY_NAME)}`,
      `TITLE:${vcardEscape(card.designation)}`,
      card.phone ? `TEL;TYPE=CELL,VOICE:${vcardEscape(card.phone)}` : '',
      card.email ? `EMAIL;TYPE=INTERNET,WORK:${vcardEscape(card.email)}` : '',
      `URL:https://${BW_COMPANY_PRIMARY_WEBSITE}`,
      `ADR;TYPE=WORK:;;${vcardEscape(BW_COMPANY_ADDRESS)};Dubai;;UAE`,
      'END:VCARD',
      '',
    ]
      .filter(Boolean)
      .join('\r\n')

    const cleanFileSlug = slug.replace(/[^a-z0-9_-]/g, '') || 'betterway-advisor'
    reply.header('Content-Type', 'text/vcard; charset=utf-8')
    reply.header('Content-Disposition', `attachment; filename="${cleanFileSlug}.vcf"`)
    return reply.send(vcf)
  })

  app.get('/api/v1/mobile/update-status', async req => {
    const qObj = (req.query ?? {}) as Record<string, unknown>
    const rawBuild = req.headers['x-bw-app-build'] ?? qObj.build ?? '0'
    const myBuild = Number.parseInt(String(rawBuild), 10)
    const normalizedBuild = Number.isFinite(myBuild) && myBuild > 0 ? myBuild : 0
    // Latest build = the published release (as on the download page). BW_MOBILE_LATEST_BUILD can raise it,
    // never lower it, so a stale setting cannot hide a newer build from installed phones.
    const latest = await latestMobileAppRelease()
    const envBuild = Number(process.env.BW_MOBILE_LATEST_BUILD || process.env.MOBILE_LATEST_BUILD || 0)
    const envWins = Number.isFinite(envBuild) && envBuild > latest.build
    const latestBuild = envWins ? envBuild : latest.build
    const minSupportedBuild = Number(process.env.BW_MOBILE_MIN_BUILD || 49)
    const latestVersion = String((envWins && process.env.BW_MOBILE_LATEST_VERSION) || latest.version)
    const currentVersion = clampString(req.headers['x-bw-app-version'] ?? qObj.version ?? '', 40)
    const forceUpdate = normalizedBuild > 0 && normalizedBuild < minSupportedBuild
    const updateRequired = forceUpdate || normalizedBuild <= 0 || needsNewAppFile(req, normalizedBuild, latestBuild, envWins ? undefined : latest.runtimeVersion)

    if (req.user?.id && normalizedBuild > 0) {
      try {
        q.run(`UPDATE users SET updated_at = ? WHERE id = ?`, nowIso(), req.user.id)
      } catch {
        /* ignore */
      }
    }

    let baseUrl = 'http://127.0.0.1:4000'
    try {
      baseUrl = safePublicBaseUrl()
    } catch {
      baseUrl = config.websiteUrl || 'https://betterwaymortgages.ae'
    }

    return {
      ok: true,
      myBuild: normalizedBuild,
      latestBuild,
      minSupportedBuild,
      latestVersion,
      currentVersion: currentVersion || undefined,
      updateRequired,
      needsUpdate: updateRequired,
      forceUpdate,
      downloadUrl: `${baseUrl}/api/public/app/apk`,
      releaseNotes: latest.notes,
    }
  })
}
