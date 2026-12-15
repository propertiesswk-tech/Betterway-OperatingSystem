import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { createRecord, getDef } from '../engine'
import { isOwnerBwUser, BW_STAFF_ACCOUNTS } from '../../shared/bw-staff-access'
import { BW_COMPANY_NAME, BW_COMPANY_PHONE, BW_COMPANY_PRIMARY_WEBSITE, BW_DET_LICENCE, BW_DUL_NUMBER } from '../../shared/corporate-footer'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { getSetting, setSettings } from '../settings'
import { forbidden, nowIso } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

export const websiteRoutes: FastifyPluginAsync = async app => {
  app.get('/api/public/website/cms', async () => {
    const offers = q.all(
      `SELECT id, slug, title, bank_name, segment, rate_pct, fixed_years, max_ltv_pct, min_salary_aed, highlights, sort_order
       FROM website_offers WHERE deleted_at IS NULL AND published = 1 AND status = 'Published' ORDER BY sort_order ASC, id DESC`,
    )
    const banners = q.all(
      `SELECT id, code, title, subtitle, cta_label, cta_href, image_url, placement, sort_order
       FROM website_banners WHERE deleted_at IS NULL AND active = 1 ORDER BY sort_order ASC`,
    )
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    return {
      ok: true,
      site: 'betterwaymortgages.ae',
      offers,
      banners,
      eibor: snap.eibor,
      asOfDate: snap.eibor.asOfDate,
    }
  })

  app.get('/api/website/offers', async req => {
    need(req, 'website', 'view')
    const offers = q.all(`SELECT * FROM website_offers WHERE deleted_at IS NULL ORDER BY sort_order ASC, id DESC`)
    return { ok: true, offers }
  })

  app.post('/api/website/offers', async (req, reply) => {
    need(req, 'website', 'create')
    const b = body<Record<string, any>>(req)
    const rec = createRecord(
      getDef('website_offers'),
      {
        ...b,
        status: isOwnerBwUser(req.user) ? b.status || 'Published' : 'Pending Owner Approval',
        published: isOwnerBwUser(req.user) ? b.published !== false : false,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, offer: rec }
  })

  app.post('/api/website/offers/:id/publish', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may publish live website offers')
    const id = idOf((req.params as { id: string }).id)
    q.run(`UPDATE website_offers SET status = 'Published', published = 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL`, nowIso(), id)
    return { ok: true }
  })

  app.get('/api/website/banners', async req => {
    need(req, 'website', 'view')
    const banners = q.all(`SELECT * FROM website_banners WHERE deleted_at IS NULL ORDER BY sort_order ASC`)
    return { ok: true, banners }
  })

  app.post('/api/website/banners', async (req, reply) => {
    need(req, 'website', 'create')
    const rec = createRecord(getDef('website_banners'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, banner: rec }
  })

  app.get('/api/website/campaigns', async req => {
    need(req, 'campaigns', 'view')
    const campaigns = q.all(`SELECT * FROM social_campaigns WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
    return { ok: true, campaigns }
  })

  app.post('/api/website/campaigns', async (req, reply) => {
    need(req, 'campaigns', 'create')
    const rec = createRecord(getDef('social_campaigns'), body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, campaign: rec }
  })

  app.get('/api/website/case-studies', async req => {
    need(req, 'ai', 'view')
    const studies = q.all(`SELECT * FROM case_study_scenarios WHERE deleted_at IS NULL ORDER BY code ASC`)
    return { ok: true, studies }
  })

  app.get('/api/website/studio-overview', async req => {
    need(req, 'website', 'view')
    const banners = q.all(`SELECT * FROM website_banners WHERE deleted_at IS NULL ORDER BY sort_order ASC, id DESC`)
    const offers = q.all(`SELECT * FROM website_offers WHERE deleted_at IS NULL ORDER BY sort_order ASC, id DESC`)
    const campaigns = q.all(`SELECT * FROM social_campaigns WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 60`)
    const intakeLeads = q.all(
      `SELECT id, lead_no, permanent_ref, company, contact_name, phone, email, source, status, created_at
       FROM leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 40`,
    )
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    const studioSettings = getSetting('website_studio_settings') || {
      whatsappNumber: BW_COMPANY_PHONE,
      whatsappGreeting: 'Hello Betterway Mortgage Advisory! I would like a free CBUAE mortgage pre-approval check.',
      instagramUrl: 'https://instagram.com/betterwaymortgages',
      linkedinUrl: 'https://linkedin.com/company/betterway-mortgages',
      youtubeUrl: 'https://youtube.com/@betterwaymortgages',
      seoTitle: 'Betterway Mortgage Broker L.L.C — UAE Home Finance & Zero Client Broker Fee',
      seoDescription: 'Compare 24 UAE banks with CBUAE-aligned eligibility, fixed & variable mortgage rates, and AED 0 client broker fee. DET Licence 1193921 · DUL CC5804.',
      seoKeywords: 'Dubai mortgage broker, UAE home loan, CBUAE LTV, EIBOR rates, Betterway Mortgages',
      publicTeamSlugs: BW_STAFF_ACCOUNTS.filter(s => s.role !== 'OFFICE_ADMIN').map(s => s.slug),
      announcementBar: 'CBUAE Live EIBOR Synced · AED 0 Client Broker Fee Across 24 UAE Banks',
      updatedAt: nowIso(),
    }
    const hmacConfigured = Boolean(process.env.WEBSITE_HMAC_SECRET || process.env.BW_WEBSITE_HMAC_SECRET || getSetting('lead_webhook_secret'))
    return {
      ok: true,
      site: BW_COMPANY_PRIMARY_WEBSITE,
      company: BW_COMPANY_NAME,
      detLicence: BW_DET_LICENCE,
      dulNumber: BW_DUL_NUMBER,
      banners,
      offers,
      campaigns,
      intakeLeads,
      eibor: snap.eibor,
      studioSettings,
      teamRoster: BW_STAFF_ACCOUNTS.filter(s => s.role !== 'OFFICE_ADMIN').map(s => ({
        slug: s.slug,
        name: s.name,
        designation: s.designation,
        department: s.department,
        email: s.email,
        phone: s.phone,
        portraitUrl: s.portraitUrl,
      })),
      integrationStatus: {
        cmsEndpoint: '/api/v1/public/website/content',
        ratesEndpoint: '/api/v1/public/rates',
        leadIntakeEndpoint: '/api/v1/intake/lead',
        applicationIntakeEndpoint: '/api/v1/intake/application',
        vcardBaseEndpoint: '/api/v1/public/vcard/:slug',
        hmacConfigured,
        publishedOffersCount: offers.filter((o: any) => o.published || o.status === 'Published').length,
        activeBannersCount: banners.filter((b: any) => b.active !== 0).length,
      },
    }
  })

  app.put('/api/website/studio-settings', async req => {
    need(req, 'website', 'edit')
    const b = body<Record<string, unknown>>(req)
    const current = (getSetting('website_studio_settings') as Record<string, unknown> | null) || {}
    const merged = {
      ...current,
      ...b,
      updatedBy: req.user!.name,
      updatedAt: nowIso(),
    }
    setSettings({ website_studio_settings: merged })
    logAudit(reqCtx(req), 'settings', 0, 'website_studio_settings_update')
    return { ok: true, studioSettings: merged }
  })
}
