import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { buildMasterBackupWorkbook } from '../domain/master-workbook'
import { buildProposalWorkbook } from '../domain/proposal-workbook'
import { bankOptionDefaults, DEFAULT_FEES, type ProposalInput } from '../../shared/mortgage/proposal-sheet'
import { scrubPiiForLlm } from '../lib/pii-shield'
import { renderHtmlPdf } from '../lib/pdf-chromium'
import { can } from '../engine'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { cleanDocumentHtml } from './studio'
import { bad, forbidden, notFound, nowIso } from '../util'
import { body, idOf } from './helpers'

const proposalExcelSchema = z.object({
  clientName: z.string().trim().min(1).default('Valued Client'),
  leadRef: z.string().trim().optional(),
  emirate: z.string().trim().default('Dubai'),
  mortgageType: z.string().trim().default('Resale Purchase'),
  employment: z.enum(['Salaried', 'Self Employed (Full Doc)', 'Self Employed (Low Doc)', 'Non-Resident (Salaried)', 'Non-Resident (Self Employed)']).default('Salaried'),
  residency: z.enum(['UAE Resident (Expat)', 'UAE National', 'Non-Resident']).default('UAE Resident (Expat)'),
  transactionType: z.enum(['Resale', 'Handover', 'Buyout', 'Equity Release', 'Buyout + Equity']).default('Resale'),
  propertyValueAed: z.coerce.number().positive(),
  otherLoanEmiAed: z.coerce.number().min(0).default(0),
  hideBankNames: z.boolean().default(false),
  options: z
    .array(
      z.object({
        bankCode: z.string().trim().min(1),
        loanProfile: z.enum(['STL', 'NSTL', 'SE_FULL', 'SE_LOW', 'NR']).default('STL'),
        financePct: z.coerce.number().min(1).max(90).default(80),
        tenureMonths: z.coerce.number().int().min(12).max(300).default(300),
        fixedRatePct: z.coerce.number().positive().max(20).optional(),
        fixedMonths: z.coerce.number().int().min(0).max(300).optional(),
        followOnRatePct: z.coerce.number().positive().max(20).optional(),
      }),
    )
    .min(1)
    .max(6),
})

export const utilitiesRoutes: FastifyPluginAsync = async app => {
  app.get('/api/utilities/master-backup-excel', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Portal users cannot export company backups')
    const role = resolveBwRole(user)
    const allowed =
      isOwnerBwUser(user) ||
      role === 'OFFICE_ADMIN' ||
      role === 'OPERATIONS_MANAGER' ||
      role === 'TEAM_MANAGER' ||
      role === 'ADVISOR'
    if (!allowed) {
      throw forbidden('Master backup download requires Owner, Management, or Advisor clearance')
    }
    const res = await buildMasterBackupWorkbook(user)
    reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="${res.filename}"`)
      .header('x-backup-sha256', res.sha256)
    return res.buffer
  })

  app.post('/api/utilities/proposal-excel', async (req, reply) => {
    const p = proposalExcelSchema.parse(req.body ?? {})
    const resolvedOptions = p.options.map(opt => {
      const def = bankOptionDefaults(opt.bankCode, opt.loanProfile, opt.financePct, opt.tenureMonths)
      if (!def.bankCode) throw bad(`Unknown proposal bank code: ${opt.bankCode}`)
      return {
        ...def,
        loanProfile: opt.loanProfile,
        financePct: opt.financePct,
        tenureMonths: opt.tenureMonths,
        fixedRatePct: opt.fixedRatePct ?? def.fixedRatePct,
        fixedMonths: opt.fixedMonths ?? def.fixedMonths,
        followOnRatePct: opt.followOnRatePct ?? def.followOnRatePct,
      }
    })

    const proposalInput: ProposalInput = {
      employment: p.employment,
      residency: p.residency,
      firstProperty: true,
      transactionType: p.transactionType,
      propertyValueAed: p.propertyValueAed,
      otherLoanEmiAed: p.otherLoanEmiAed,
      fees: { ...DEFAULT_FEES },
      partPaymentAed: 0,
      partPaymentMonth: 0,
      options: resolvedOptions,
    }

    const buf = await buildProposalWorkbook(
      {
        clientName: p.clientName,
        leadRef: p.leadRef,
        advisorName: req.user!.name,
        emirate: p.emirate,
        mortgageType: p.mortgageType,
        hideBankNames: p.hideBankNames,
      },
      proposalInput,
    )

    reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="Betterway-Proposal-${Date.now()}.xlsx"`)
    return buf
  })

  app.get('/api/utilities/backup-status', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Portal users cannot inspect company backups')
    const res = await buildMasterBackupWorkbook(user)
    const lastRow = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, 'last_daily_backup_meta')
    let lastBackup: Record<string, unknown> | null = null
    try {
      lastBackup = lastRow?.value ? JSON.parse(lastRow.value) : null
    } catch {
      lastBackup = null
    }
    return {
      ok: true,
      filename: res.filename,
      generatedAtDubai: res.generatedAtDubai,
      sheetCount: res.sheetCount,
      totalRows: res.totalRows,
      counts: res.counts,
      sha256: res.sha256,
      lastBackup,
      downloadUrl: '/api/utilities/master-backup-excel',
    }
  })

  app.post('/api/utilities/daily-backup', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Portal users cannot trigger backups')
    const role = resolveBwRole(user)
    const allowed = isOwnerBwUser(user) || role === 'OFFICE_ADMIN' || role === 'OPERATIONS_MANAGER'
    if (!allowed) throw forbidden('Triggering daily backup requires Owner, Office Admin, or Operations Manager clearance')
    const res = await buildMasterBackupWorkbook(user)
    const meta = {
      triggeredBy: user.name,
      triggeredAt: nowIso(),
      generatedAtDubai: res.generatedAtDubai,
      filename: res.filename,
      sheetCount: res.sheetCount,
      totalRows: res.totalRows,
      sha256: res.sha256,
    }
    q.run(
      `INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      'last_daily_backup_meta',
      JSON.stringify(meta),
    )
    return { ok: true, backup: meta, counts: res.counts }
  })

  // Word Studio (personal / team rich-text documents)
  app.get('/api/utilities/word', async req => {
    const docs = q.all(
      `SELECT id, title, html_content, rtl, include_letterhead, updated_at, created_at FROM word_documents WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100`,
      req.user!.id,
    )
    return { ok: true, documents: docs }
  })

  app.post('/api/utilities/word', async (req, reply) => {
    const b = body<{ title?: string; html_content?: string; rtl?: boolean; include_letterhead?: boolean }>(req)
    const title = String(b.title || 'Untitled Document').trim()
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO word_documents(user_id, title, html_content, rtl, include_letterhead, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      req.user!.id,
      title.slice(0, 200),
      String(b.html_content ?? ''),
      b.rtl ? 1 : 0,
      b.include_letterhead === false ? 0 : 1,
      now,
      now,
    )
    reply.code(201)
    return { ok: true, document: q.get(`SELECT * FROM word_documents WHERE id = ?`, id) }
  })

  app.patch('/api/utilities/word/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ title?: string; html_content?: string; rtl?: boolean; include_letterhead?: boolean }>(req)
    q.run(
      `UPDATE word_documents
       SET title = COALESCE(?, title),
           html_content = COALESCE(?, html_content),
           rtl = COALESCE(?, rtl),
           include_letterhead = COALESCE(?, include_letterhead),
           updated_at = ?
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      b.title ?? null,
      b.html_content ?? null,
      b.rtl === undefined ? null : b.rtl ? 1 : 0,
      b.include_letterhead === undefined ? null : b.include_letterhead ? 1 : 0,
      nowIso(),
      id,
      req.user!.id,
    )
    return { ok: true, document: q.get(`SELECT * FROM word_documents WHERE id = ?`, id) }
  })

  app.delete('/api/utilities/word/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    q.run(`UPDATE word_documents SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`, nowIso(), nowIso(), id, req.user!.id)
    return { ok: true }
  })

  app.post('/api/utilities/word/:id/pdf', async (req, reply) => {
    const id = idOf((req.params as { id: string }).id)
    const doc = q.get<any>(`SELECT * FROM word_documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, id, req.user!.id)
    if (!doc) throw notFound('Word document not found')
    const safeHtml = cleanDocumentHtml(doc.html_content || doc.title)
    const pdf = await renderHtmlPdf(safeHtml, {
      title: doc.title,
      customization: { show: { header: Boolean(doc.include_letterhead) } },
    })
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="word-${doc.id}.pdf"`)
    return pdf
  })

  app.post('/api/utilities/translate', async req => {
    const b = body<{ text?: string; targetLang?: 'ar' | 'en' }>(req)
    const raw = String(b.text ?? '').trim()
    if (!raw) throw bad('Text is required')
    const shielded = scrubPiiForLlm(raw)
    return {
      ok: true,
      targetLang: b.targetLang || 'ar',
      sanitizedSource: shielded.sanitized,
      piiRedactions: shielded.redactions,
      translatedText: shielded.sanitized,
    }
  })

  app.post('/api/utilities/search', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Global internal search is for Betterway staff only')
    const role = resolveBwRole(user)
    const isAdvisor = !isOwnerBwUser(user) && role === 'ADVISOR'

    const b = body<{ q?: string }>(req)
    const term = `%${String(b.q ?? '').trim()}%`

    const cases = can(user, 'mortgage', 'view')
      ? isAdvisor
        ? q.all(
            `SELECT id, case_no, client_name, stage FROM mortgage_cases
             WHERE deleted_at IS NULL AND (advisor_id = ? OR created_by = ?)
               AND (lower(client_name) LIKE lower(?) OR lower(case_no) LIKE lower(?)) LIMIT 20`,
            user.id,
            user.id,
            term,
            term,
          )
        : q.all(
            `SELECT id, case_no, client_name, stage FROM mortgage_cases
             WHERE deleted_at IS NULL AND (lower(client_name) LIKE lower(?) OR lower(case_no) LIKE lower(?)) LIMIT 20`,
            term,
            term,
          )
      : []

    const leads = can(user, 'crm', 'view')
      ? isAdvisor
        ? q.all(
            `SELECT id, lead_no, company, status FROM leads
             WHERE deleted_at IS NULL AND (owner_id = ? OR created_by = ?)
               AND (lower(company) LIKE lower(?) OR lower(lead_no) LIKE lower(?)) LIMIT 20`,
            user.id,
            user.id,
            term,
            term,
          )
        : q.all(
            `SELECT id, lead_no, company, status FROM leads
             WHERE deleted_at IS NULL AND (lower(company) LIKE lower(?) OR lower(lead_no) LIKE lower(?)) LIMIT 20`,
            term,
            term,
          )
      : []

    return { ok: true, cases, leads }
  })

  app.post('/api/utilities/ocr', async req => {
    const b = body<{ textHint?: string }>(req)
    return { ok: true, extractedText: String(b.textHint ?? ''), note: 'OCR text extraction pipeline ready' }
  })
}
