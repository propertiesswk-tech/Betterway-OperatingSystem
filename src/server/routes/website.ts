import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { createRecord, getDef } from '../engine'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { forbidden, nowIso } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, need, reqCtx } from './helpers'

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
}
