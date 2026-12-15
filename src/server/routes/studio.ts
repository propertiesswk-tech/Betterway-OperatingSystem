import type { FastifyPluginAsync } from 'fastify'
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import sanitizeHtml from 'sanitize-html'
import { q } from '../db'
import { createRecord, getDef } from '../engine'
import {
  DEFAULT_LETTERHEAD_PRESETS,
  DOCUMENT_STUDIO_CATEGORIES,
  DOCUMENT_STUDIO_TEMPLATES,
} from '../../shared/mortgage/document-studio-templates'
import { BW_COMPANY_NAME, corporateFooterDetails } from '../../shared/corporate-footer'
import { canAccessDocumentTemplates } from '../../shared/bw-staff-access'
import { renderHtmlPdf, type DocumentCustomization } from '../lib/pdf-chromium'
import { publicSettings } from '../settings'
import { bad, forbidden, notFound, safeJson, todayStr } from '../util'
import { body, idOf, reqCtx } from './helpers'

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
      `SELECT id, code, title, category, category_id, stage_tag, audience, kind, orientation, letterhead, active, content
       FROM doc_templates WHERE deleted_at IS NULL AND COALESCE(active, 1) = 1 ORDER BY code ASC`,
    )
    const templates =
      dbTemplates.length >= 40
        ? dbTemplates.map(t => ({ ...t, body_template: t.content }))
        : DOCUMENT_STUDIO_TEMPLATES.map(t => ({
            ...t,
            body_template: t.body_template,
          }))
    const recentDocs = q.all(
      `SELECT id, doc_no, title, category, status, doc_date, created_at FROM generated_docs WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 40`,
    )
    return {
      ok: true,
      count: templates.length,
      templates,
      categories: DOCUMENT_STUDIO_CATEGORIES,
      letterheadPresets: DEFAULT_LETTERHEAD_PRESETS,
      recentDocs,
    }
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
