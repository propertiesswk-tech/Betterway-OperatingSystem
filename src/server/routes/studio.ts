import type { FastifyPluginAsync } from 'fastify'
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import sanitizeHtml from 'sanitize-html'
import { q } from '../db'
import { createRecord, filterCaseLoginsForActor, getDef } from '../engine'
import {
  DEFAULT_LETTERHEAD_PRESETS,
  DOCUMENT_STUDIO_CATEGORIES,
  DOCUMENT_STUDIO_TEMPLATES,
  type LetterheadAddressPreset,
} from '../../shared/mortgage/document-studio-templates'
import { BW_COMPANY_NAME, corporateFooterDetails } from '../../shared/corporate-footer'
import { canAccessDocumentTemplates, isOwnerBwUser, resolveBwRole, type BwAccessUser } from '../../shared/bw-staff-access'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { renderHtmlPdf, type DocumentCustomization } from '../lib/pdf-chromium'
import { publicSettings } from '../settings'
import { bad, forbidden, notFound, nowIso, safeJson, todayStr } from '../util'
import { readCoApplicants } from '../../shared/mortgage/workflow'
import { body, idOf, logAudit, reqCtx } from './helpers'

function fillTemplateText(template: string, fields: Record<string, string | number | undefined>): string {
  let out = String(template || '')
  for (const [k, v] of Object.entries(fields)) {
    const val = String(v ?? '').trim()
    if (!val) continue
    out = out.replace(new RegExp(`\\[${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`, 'g'), val)
    out = out.replace(new RegExp(`\\{\\{\\s*${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'g'), val)
  }
  return out
}

export function cleanDocumentHtml(raw: string): string {
  return sanitizeHtml(String(raw || ''), {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'h3', 'section', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'img']),
    allowedAttributes: {
      '*': ['style', 'class', 'data-section'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
    },
  })
}

export function applySectionCustomization(rawBody: string, customization?: DocumentCustomization): string {
  let out = String(rawBody || '')
  const hidden = new Set((customization?.hiddenSections ?? []).map(s => String(s).trim()).filter(Boolean))
  const overrides = customization?.sectionOverrides ?? {}

  for (const [secKey, replacement] of Object.entries(overrides)) {
    const esc = secKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(
      new RegExp(`(<section[^>]*data-section="${esc}"[^>]*>)[\\s\\S]*?(<\\/section>)`, 'gi'),
      (_m, open, close) => `${open}${replacement}${close}`,
    )
    out = out.replace(
      new RegExp(`(\\[${esc}\\])[\\s\\S]*?(?=\\n\\[|$)`, 'gi'),
      (_m, header) => `${header}\n${replacement}`,
    )
  }

  for (const secKey of hidden) {
    const esc = secKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`<section[^>]*data-section="${esc}"[^>]*>[\\s\\S]*?<\\/section>`, 'gi'), '')
    out = out.replace(new RegExp(`\\[${esc}\\][\\s\\S]*?(?=\\n\\[|$)`, 'gi'), '')
  }

  return out.trim()
}

export function buildPrintableHtml(title: string, bodyContent: string, customization?: DocumentCustomization): string {
  const show = customization?.show ?? {}
  const details = corporateFooterDetails(publicSettings())
  const ov = customization?.letterhead
  const name = (ov?.companyName ?? '').trim() || details.name || BW_COMPANY_NAME
  const customizedBody = applySectionCustomization(bodyContent, customization)
  const safeBody = cleanDocumentHtml(customizedBody).replace(/\n/g, '<br/>')

  const logoHtml =
    show.headerLogo === false
      ? ''
      : `<div style="display:inline-block;padding:4px 10px;border:1px solid #D7B158;background:#070E1A;color:#D7B158;font-weight:700;font-size:11px;letter-spacing:1.2px;margin-bottom:6px">BETTERWAY</div>`

  const headerHtml =
    show.header === false
      ? ''
      : `<div style="border-bottom:2px solid #C69F42;padding-bottom:10px;margin-bottom:16px">
           ${logoHtml}
           <div style="font-size:18px;font-weight:700;color:#0A1424">${name}</div>
           ${show.headerAddress === false ? '' : `<div style="font-size:11px;color:#516075">${ov?.addressLine1 || details.addressLine1}, ${ov?.addressLine2 ?? details.addressLine2}</div>`}
           ${show.headerContact === false ? '' : `<div style="font-size:11px;color:#0E6954">${ov?.phone || details.phone} | ${ov?.email || details.email} | ${ov?.website || details.primaryWebsite}</div>`}
         </div>`

  const watermarkHtml =
    show.watermark === false
      ? ''
      : `<div style="position:fixed;top:42%;left:18%;transform:rotate(-28deg);font-size:32px;font-weight:700;color:rgba(14,105,84,0.06);pointer-events:none;z-index:0">BETTERWAY MORTGAGE BROKER L.L.C</div>`

  const sealAndSigHtml =
    show.seal || show.signature
      ? `<div style="display:flex;justify-content:space-between;margin-top:28px;padding-top:12px;border-top:1px solid #DEDAD0">
           ${show.signature ? `<div><div style="font-size:10px;color:#516075;text-transform:uppercase">Authorised Signatory</div><div style="margin-top:22px;border-top:1px solid #0A1424;width:170px;font-size:10px;color:#0A1424">${name}</div></div>` : '<div></div>'}
           ${show.seal ? `<div style="border:2px solid #0E6954;padding:8px 14px;border-radius:6px;text-align:center"><div style="font-size:10px;font-weight:700;color:#0E6954">CORPORATE SEAL</div><div style="font-size:9px;color:#516075">DET ${details.detLicence} · DUL ${details.dulNumber}</div></div>` : ''}
         </div>`
      : ''

  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title></head>
  <body style="font-family:'IBM Plex Sans',Arial,sans-serif;color:#0B1320;line-height:1.5;font-size:12px">
    ${watermarkHtml}
    ${headerHtml}
    <h1 style="font-size:16px;color:#0E6954;margin:0 0 12px 0">${title.replace(/</g, '&lt;')}</h1>
    <div style="position:relative;z-index:1">${safeBody}</div>
    ${sealAndSigHtml}
  </body>
</html>`
}

export const studioRoutes: FastifyPluginAsync = async app => {
  app.get('/api/studio', async req => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Document Studio requires active staff access')
    const dbTemplates = q.all<any>(
      `SELECT id, code, title, category, category_id, stage_tag, audience, kind, orientation, letterhead, active, is_system, content
       FROM doc_templates WHERE deleted_at IS NULL AND COALESCE(active, 1) = 1 ORDER BY code ASC`,
    )
    const builtInCodes = new Set(DOCUMENT_STUDIO_TEMPLATES.map(t => t.code.toUpperCase()))
    const customDbTemplates = dbTemplates
      .filter(t => !builtInCodes.has(String(t.code || '').toUpperCase()))
      .map(t => ({
        id: `custom-${t.id}`,
        dbId: t.id,
        code: String(t.code || `BW-CUST-${t.id}`),
        title: String(t.title || 'Custom Template'),
        category: String(t.category || 'Company Ops, DSA & Finance'),
        categoryId: String(t.category_id || 'company_ops_dsa'),
        stageTag: String(t.stage_tag || 'Custom Template'),
        audience: String(t.audience || 'Client'),
        status: 'Active',
        isCustom: true,
        body_template: String(t.content || ''),
      }))
    const templates = [
      ...DOCUMENT_STUDIO_TEMPLATES.map(t => ({
        ...t,
        isCustom: false,
        body_template: t.body_template,
      })),
      ...customDbTemplates,
    ]
    const lhRow = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'studio_letterhead_config')
    const savedLh = safeJson<{
      presets?: LetterheadAddressPreset[]
      defaultPreset?: string
      visualStyle?: string
    }>(lhRow?.value, {})
    const recentDocs = q.all(
      `SELECT id, doc_no, title, category, status, doc_date, created_at FROM generated_docs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 40`,
    )
    return {
      ok: true,
      count: templates.length,
      templates,
      categories: DOCUMENT_STUDIO_CATEGORIES,
      letterheadPresets: Array.isArray(savedLh.presets) && savedLh.presets.length === 4 ? savedLh.presets : DEFAULT_LETTERHEAD_PRESETS,
      letterheadConfig: {
        defaultPreset: savedLh.defaultPreset || 'executive-difc',
        visualStyle: savedLh.visualStyle || 'emerald-gold',
        presets: Array.isArray(savedLh.presets) && savedLh.presets.length === 4 ? savedLh.presets : DEFAULT_LETTERHEAD_PRESETS,
      },
      recentDocs,
    }
  })

  app.get('/api/office/letterhead', async req => {
    if (req.user?.party_id) throw forbidden('Staff access required')
    const lhRow = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'studio_letterhead_config')
    const saved = safeJson<{
      presets?: LetterheadAddressPreset[]
      defaultPreset?: string
      visualStyle?: string
      studioDefaults?: Record<string, unknown>
    }>(lhRow?.value, {})
    return {
      ok: true,
      defaultPreset: saved.defaultPreset || 'executive-difc',
      visualStyle: saved.visualStyle || 'emerald-gold',
      presets: Array.isArray(saved.presets) && saved.presets.length === 4 ? saved.presets : DEFAULT_LETTERHEAD_PRESETS,
      studioDefaults: saved.studioDefaults && typeof saved.studioDefaults === 'object' ? saved.studioDefaults : null,
    }
  })

  app.put('/api/office/letterhead', async req => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Document Studio clearance required')
    const b = body<{
      defaultPreset?: string
      visualStyle?: string
      presets?: LetterheadAddressPreset[]
      studioDefaults?: Record<string, unknown> | null
    }>(req)
    const allowedPresets = new Set(['executive-difc', 'sovereign-minimal', 'banking-formal', 'arabic-bilingual'])
    const allowedStyles = new Set(['emerald-gold', 'midnight-navy', 'clean-alabaster'])
    const existingRow = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'studio_letterhead_config')
    const prev = safeJson<{
      presets?: LetterheadAddressPreset[]
      defaultPreset?: string
      visualStyle?: string
      studioDefaults?: Record<string, unknown>
    }>(existingRow?.value, {})
    const nextConfig = {
      defaultPreset: b.defaultPreset && allowedPresets.has(b.defaultPreset) ? b.defaultPreset : prev.defaultPreset || 'executive-difc',
      visualStyle: b.visualStyle && allowedStyles.has(b.visualStyle) ? b.visualStyle : prev.visualStyle || 'emerald-gold',
      presets:
        Array.isArray(b.presets) && b.presets.length === 4
          ? b.presets.map((p, i) => ({
              id: String(p.id || DEFAULT_LETTERHEAD_PRESETS[i]?.id || `preset-${i + 1}`).slice(0, 40),
              label: String(p.label || DEFAULT_LETTERHEAD_PRESETS[i]?.label || `Preset ${i + 1}`).slice(0, 80),
              address: String(p.address || '').slice(0, 240),
              phone: String(p.phone || '').slice(0, 40),
            }))
          : prev.presets && prev.presets.length === 4
            ? prev.presets
            : DEFAULT_LETTERHEAD_PRESETS,
      studioDefaults:
        b.studioDefaults === null
          ? undefined
          : b.studioDefaults && typeof b.studioDefaults === 'object'
            ? b.studioDefaults
            : prev.studioDefaults,
    }
    q.run(
      `INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      'studio_letterhead_config',
      JSON.stringify(nextConfig),
    )
    logAudit(reqCtx(req), 'settings', 0, 'studio_letterhead_update', { defaultPreset: nextConfig.defaultPreset, visualStyle: nextConfig.visualStyle })
    return { ok: true, ...nextConfig }
  })

  // Workspace-wide UI Customisation (Sidebar folders/items, Page sections/KPIs, FormCustomiser, CustomSectionBlocks, CustomColumns)
  const LOCKED_NAV_ITEM_IDS = new Set([
    'sb-pin-owner',
    'sb-op-decisions',
    'sb-ts-customise',
    'sb-ts-company-settings',
    'sb-ts-roles',
  ])

  const canPublishUi = (user: BwAccessUser) =>
    (isOwnerBwUser(user) || resolveBwRole(user) === 'OFFICE_ADMIN') && userHasRbacPermission(user, 'tools.ui_customise')

  app.get('/api/office/ui-customisation', async req => {
    if (!req.user || req.user.party_id) throw forbidden('Staff access required')
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'ui_customisation_v1')
    const config = safeJson<Record<string, unknown>>(row?.value, {})
    return { ok: true, config, canEdit: canPublishUi(req.user) }
  })

  app.put('/api/office/ui-customisation', async req => {
    if (!req.user || req.user.party_id) throw forbidden('Staff access required')
    if (!canPublishUi(req.user)) {
      throw forbidden('Only Co-Owners or Office Admin can publish workspace UI customisations')
    }
    const raw = body<{ config?: Record<string, unknown> } & Record<string, unknown>>(req)
    const src = (raw.config && typeof raw.config === 'object' ? raw.config : raw) as Record<string, unknown>

    const strArr = (v: unknown, max = 300) =>
      Array.isArray(v)
        ? Array.from(new Set(v.map(x => String(x || '').trim().slice(0, 120)).filter(Boolean))).slice(0, max)
        : []
    const strMap = (v: unknown, maxVal = 240): Record<string, string> => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
      const out: Record<string, string> = {}
      let count = 0
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (count >= 400) break
        const cleanK = String(k || '').trim().slice(0, 120)
        const cleanV = String(val ?? '').trim().slice(0, maxVal)
        if (cleanK && cleanV) {
          out[cleanK] = cleanV
          count++
        }
      }
      return out
    }

    const sanitized = {
      hiddenFolders: strArr(src.hiddenFolders, 40).filter(id => id !== 'my_day' && id !== 'settings'),
      renamedFolders: strMap(src.renamedFolders, 80),
      hiddenNavItems: strArr(src.hiddenNavItems, 300).filter(id => !LOCKED_NAV_ITEM_IDS.has(id)),
      renamedNavItems: strMap(src.renamedNavItems, 80),
      hiddenBlocks: strArr(src.hiddenBlocks, 300),
      blockTitles: strMap(src.blockTitles, 160),
      blockSubtitles: strMap(src.blockSubtitles, 240),
      showEiborTicker: src.showEiborTicker !== false,
      showPintAeBanner: src.showPintAeBanner !== false,
      formLayouts: src.formLayouts && typeof src.formLayouts === 'object' && !Array.isArray(src.formLayouts) ? src.formLayouts : {},
      customSections: src.customSections && typeof src.customSections === 'object' && !Array.isArray(src.customSections) ? src.customSections : {},
      customColumns: src.customColumns && typeof src.customColumns === 'object' && !Array.isArray(src.customColumns) ? src.customColumns : {},
      customColumnValues:
        src.customColumnValues && typeof src.customColumnValues === 'object' && !Array.isArray(src.customColumnValues)
          ? src.customColumnValues
          : {},
    }

    const serialized = JSON.stringify(sanitized)
    if (serialized.length > 512_000) {
      throw bad('UI customisation payload exceeds maximum allowed size')
    }

    q.run(
      `INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      'ui_customisation_v1',
      serialized,
    )
    logAudit(reqCtx(req), 'settings', 0, 'ui_customisation_update', {
      hiddenFolders: sanitized.hiddenFolders.length,
      hiddenNavItems: sanitized.hiddenNavItems.length,
      hiddenBlocks: sanitized.hiddenBlocks.length,
    })
    return { ok: true, config: sanitized, canEdit: true }
  })

  app.post('/api/studio/templates', async (req, reply) => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Document Studio clearance required')
    const b = body<{
      code?: string
      title?: string
      category?: string
      categoryId?: string
      stageTag?: string
      audience?: string
      body_template?: string
      content?: string
    }>(req)
    const title = String(b.title ?? '').trim()
    const content = String(b.body_template ?? b.content ?? '').trim()
    if (!title || !content) throw bad('Template title and body text are required')
    const code = String(b.code || `BW-CUSTOM-${Date.now().toString().slice(-5)}`)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, '-')
      .slice(0, 40)
    const rec = createRecord(
      getDef('doc_templates'),
      {
        code,
        title: title.slice(0, 180),
        category: String(b.category || 'Company Ops, DSA & Finance'),
        category_id: String(b.categoryId || 'company_ops_dsa'),
        stage_tag: String(b.stageTag || 'Custom Template').slice(0, 60),
        audience: String(b.audience || 'Client').slice(0, 40),
        kind: 'Document',
        orientation: 'Portrait',
        letterhead: true,
        active: true,
        is_system: false,
        content,
      },
      reqCtx(req),
    )
    reply.code(201)
    return {
      ok: true,
      template: {
        id: `custom-${rec.id}`,
        dbId: rec.id,
        code: rec.code,
        title: rec.title,
        category: rec.category,
        categoryId: rec.category_id || 'company_ops_dsa',
        stageTag: rec.stage_tag || 'Custom Template',
        audience: rec.audience || 'Client',
        status: 'Active',
        isCustom: true,
        body_template: rec.content,
      },
    }
  })

  app.get('/api/studio/autofill-sources', async req => {
    if (req.user?.party_id) throw forbidden('Staff access required')
    const actor = req.user!
    const rawLogins = q.all<Record<string, any>>(
      `SELECT * FROM case_logins WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`,
    )
    const scopedLogins = filterCaseLoginsForActor(rawLogins, actor).map(cl => {
      const main = safeJson<Record<string, any>>(cl.main_applicant_json, {})
      const prop = safeJson<Record<string, any>>(cl.property_details_json, {})
      return {
        kind: 'case_login' as const,
        id: cl.id,
        ref: String(cl.permanent_ref || cl.ref_id || `BW-REF-${new Date().getFullYear()}-${String(cl.id).padStart(6, '0')}`),
        clientName: String(main.fullName || ''),
        coBorrowerName: readCoApplicants(cl.co_borrower_json).map(c => String(c.fullName)).join(', '),
        email: String(main.workEmail || main.email || ''),
        phone: String(main.phone || ''),
        property: [prop.community, prop.projectOrBuilding, prop.emirate].filter(Boolean).join(' — '),
        propertyValueAed: Number(prop.propertyValueAed || 0),
        loanAmountAed: Number(prop.requestedLoanAed || 0),
        bankName: Array.isArray(prop.preferredBanks) && prop.preferredBanks[0] ? String(prop.preferredBanks[0]) : 'Emirates NBD',
        advisorName: String(cl.created_by_name || actor.name),
        stage: String(cl.pipeline_stage || 'CASE_LOGIN'),
      }
    })

    const role = resolveBwRole(actor)
    const isLeadership = isOwnerBwUser(actor) || role === 'OFFICE_ADMIN' || role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER'
    const rawLeads = isLeadership
      ? q.all<Record<string, any>>(
          `SELECT id, lead_no, permanent_ref, company, contact_name, email, phone, target_community, property_value_aed, status
           FROM leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 60`,
        )
      : q.all<Record<string, any>>(
          `SELECT id, lead_no, permanent_ref, company, contact_name, email, phone, target_community, property_value_aed, status
           FROM leads WHERE deleted_at IS NULL AND (owner_id = ? OR created_by = ?) ORDER BY id DESC LIMIT 60`,
          actor.id,
          actor.id,
        )
    const leads = rawLeads.map(l => ({
      kind: 'lead' as const,
      id: l.id,
      ref: String(l.permanent_ref || l.lead_no || `BW-REF-${new Date().getFullYear()}-${String(l.id).padStart(6, '0')}`),
      clientName: String(l.contact_name || l.company || ''),
      coBorrowerName: '',
      email: String(l.email || ''),
      phone: String(l.phone || ''),
      property: String(l.target_community || 'Dubai, UAE'),
      propertyValueAed: Math.round(Number(l.property_value_aed || 0) / 100),
      loanAmountAed: Math.round((Number(l.property_value_aed || 0) / 100) * 0.8),
      bankName: 'Emirates NBD',
      advisorName: actor.name,
      stage: String(l.status || 'New'),
    }))

    return { ok: true, caseLogins: scopedLogins, leads }
  })

  app.post('/api/studio/generate', async (req, reply) => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Document Studio requires active staff access')
    const b = body<{
      templateCode?: string
      title?: string
      fields?: Record<string, string | number>
      bodyText?: string
      orientation?: 'Portrait' | 'Landscape'
      letterhead?: boolean
      includeSeal?: boolean
      includeSignature?: boolean
      partyId?: number
      mortgageCaseId?: number
      footerText?: string
    }>(req)

    const tpl = DOCUMENT_STUDIO_TEMPLATES.find(t => t.code === b.templateCode || t.id === b.templateCode)
    const rawBody = b.bodyText || (tpl ? fillTemplateText(tpl.body_template, b.fields ?? {}) : '')
    if (!rawBody.trim()) throw bad('Template code or document body is required')

    const title = String(b.title || tpl?.title || 'Betterway Mortgage Document').trim()
    const rec = createRecord(
      getDef('generated_docs'),
      {
        title,
        category: tpl?.category || 'Company Ops, DSA & Finance',
        status: 'Draft',
        party_id: b.partyId ? Number(b.partyId) : undefined,
        mortgage_case_id: b.mortgageCaseId ? Number(b.mortgageCaseId) : undefined,
        orientation: b.orientation || 'Portrait',
        letterhead: b.letterhead !== false,
        include_seal: Boolean(b.includeSeal),
        include_signature: Boolean(b.includeSignature),
        page_numbers: true,
        footer_text: b.footerText || '',
        doc_date: todayStr(),
        content: rawBody,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, document: rec }
  })

  app.post('/api/studio/render-pdf', async (req, reply) => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Document Studio requires active staff access')
    const b = body<{
      title?: string
      referenceCode?: string
      content?: string
      landscape?: boolean
      footerText?: string
      customization?: DocumentCustomization
    }>(req)
    const title = String(b.title || 'Betterway Mortgage Document').trim()
    const html = buildPrintableHtml(title, String(b.content || title), b.customization)
    const pdfBuf = await renderHtmlPdf(html, {
      title,
      referenceCode: b.referenceCode,
      landscape: b.landscape,
      footerText: b.footerText,
      customization: b.customization,
    })
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="betterway-document.pdf"`)
    return pdfBuf
  })

  app.get('/api/studio/docs/:id/pdf', async (req, reply) => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const doc = q.get<any>(`SELECT * FROM generated_docs WHERE id = ? AND deleted_at IS NULL`, id)
    if (!doc) throw notFound('Generated document not found')

    const rawCust = (req.query as any)?.customization ? safeJson<DocumentCustomization>(String((req.query as any).customization), {}) : {}
    const customization: DocumentCustomization = {
      ...rawCust,
      show: {
        header: doc.letterhead !== 0,
        seal: Boolean(doc.include_seal),
        signature: Boolean(doc.include_signature),
        pageNumbers: doc.page_numbers !== 0,
        ...(rawCust.show ?? {}),
      },
    }

    const html = buildPrintableHtml(doc.title, doc.content || doc.title, customization)
    const pdfBuf = await renderHtmlPdf(html, {
      title: doc.title,
      referenceCode: doc.doc_no,
      landscape: doc.orientation === 'Landscape',
      pageNumbers: customization.show?.pageNumbers,
      footerText: doc.footer_text || undefined,
      customization,
    })
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="${doc.doc_no || `doc-${doc.id}`}.pdf"`)
    return pdfBuf
  })

  app.post('/api/studio/render-docx', async (req, reply) => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Staff access required')
    const b = body<{ title?: string; content?: string; customization?: DocumentCustomization }>(req)
    const title = String(b.title || 'Betterway Mortgage Document').trim()
    const details = corporateFooterDetails(publicSettings())
    const showHeader = b.customization?.show?.header !== false
    const customizedText = applySectionCustomization(String(b.content || ''), b.customization)

    const paragraphs: Paragraph[] = []
    if (showHeader) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: details.name, bold: true, size: 26, color: '0A1424' })],
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: `${details.addressLine1}, ${details.addressLine2} · ${details.phone} · ${details.primaryWebsite}`,
              size: 18,
              color: '516075',
            }),
          ],
        }),
      )
    }
    paragraphs.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 }))
    for (const line of customizedText.split(/\r?\n/)) {
      paragraphs.push(new Paragraph({ children: [new TextRun({ text: line, size: 22 })] }))
    }
    if (b.customization?.show?.footer !== false) {
      paragraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `${details.name} · DET ${details.detLicence} · DUL ${details.dulNumber}`,
              italics: true,
              size: 16,
              color: '516075',
            }),
          ],
        }),
      )
    }

    const docxDoc = new Document({ sections: [{ children: paragraphs }] })
    const buf = await Packer.toBuffer(docxDoc)
    reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .header('content-disposition', `attachment; filename="betterway-document.docx"`)
    return buf
  })

  app.get('/api/studio/docs/:id/docx', async (req, reply) => {
    if (!canAccessDocumentTemplates(req.user)) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const doc = q.get<any>(`SELECT * FROM generated_docs WHERE id = ? AND deleted_at IS NULL`, id)
    if (!doc) throw notFound('Generated document not found')
    const details = corporateFooterDetails(publicSettings())
    const paragraphs: Paragraph[] = []
    if (doc.letterhead !== 0) {
      paragraphs.push(new Paragraph({ children: [new TextRun({ text: details.name, bold: true, size: 26 })] }))
    }
    paragraphs.push(
      new Paragraph({ text: doc.title, heading: HeadingLevel.HEADING_1 }),
      ...String(doc.content || '')
        .split(/\r?\n/)
        .map(line => new Paragraph({ children: [new TextRun({ text: line, size: 22 })] })),
    )
    const buf = await Packer.toBuffer(new Document({ sections: [{ children: paragraphs }] }))
    reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .header('content-disposition', `attachment; filename="${doc.doc_no || `doc-${doc.id}`}.docx"`)
    return buf
  })
}
