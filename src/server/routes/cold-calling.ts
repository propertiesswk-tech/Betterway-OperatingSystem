import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q, tx } from '../db'
import { createRecord, getDef } from '../engine'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { generatePermanentRef } from '../../shared/permanent-ref'
import { clampString, dubaiDateString } from '../lib/website-security'
import { existingCaseLoginRefsSet, existingLeadRefsSet, normalizePhoneDigits } from '../domain/case-logins'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import { idOf } from './helpers'

export const COLD_CALL_STATUS_VALUES = [
  'new',
  'called',
  'no_answer',
  'callback',
  'follow_up',
  'interested',
  'not_interested',
  'dnc',
  'converted',
] as const

export type ColdCallStatusValue = (typeof COLD_CALL_STATUS_VALUES)[number]

const STATUS_ALIASES: Record<string, ColdCallStatusValue> = {
  new: 'new',
  called: 'called',
  no_answer: 'no_answer',
  'no answer': 'no_answer',
  callback: 'callback',
  'callback later': 'callback',
  follow_up: 'follow_up',
  'follow-up required': 'follow_up',
  'follow up': 'follow_up',
  interested: 'interested',
  'interested - lead generated': 'converted',
  not_interested: 'not_interested',
  'not interested': 'not_interested',
  dnc: 'dnc',
  'not interested / dnc': 'dnc',
  cancelled: 'not_interested',
  converted: 'converted',
}

function normalizeStatus(raw: unknown, fallback: ColdCallStatusValue = 'new'): ColdCallStatusValue {
  const key = String(raw ?? '').trim().toLowerCase()
  return STATUS_ALIASES[key] ?? fallback
}

export function formatUaePhone(raw: string): string {
  const trimmed = String(raw || '').trim()
  const digits = normalizePhoneDigits(trimmed)
  if (digits.startsWith('9715') && digits.length === 12) {
    return `+971 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`
  }
  if (digits.startsWith('971') && digits.length >= 11) {
    return `+${digits}`
  }
  if (trimmed.startsWith('+')) return trimmed
  return digits ? `+${digits}` : trimmed
}

function phoneDedupeKey(raw: string): string {
  const digits = normalizePhoneDigits(raw)
  if (digits.length >= 9) return digits.slice(-9)
  return digits
}

function canSeeAllColdCalls(user: any): boolean {
  if (!user) return false
  if (isOwnerBwUser(user)) return true
  const role = resolveBwRole(user)
  return role === 'OFFICE_ADMIN' || role === 'TEAM_MANAGER' || role === 'OPERATIONS_MANAGER'
}

function rowToColdCallApi(r: Record<string, any>, nowIsoStr: string, todayDubai: string) {
  const status = normalizeStatus(r.status, 'new')
  const callbackAt = r.callback_at ? String(r.callback_at) : (r.follow_up_date ? `${r.follow_up_date}T${r.follow_up_time || '11:00'}:00` : null)
  const isClosed = status === 'converted' || status === 'dnc' || status === 'not_interested'
  const callbackDatePart = callbackAt ? callbackAt.slice(0, 10) : null
  const isOverdue = Boolean(!isClosed && callbackAt && (callbackAt < nowIsoStr && (callbackDatePart ? callbackDatePart <= todayDubai : true)))
  const isTodayFollowUp = Boolean(!isClosed && callbackDatePart === todayDubai)

  return {
    id: Number(r.id),
    list_name: String(r.list_name || 'General Outbound'),
    full_name: String(r.full_name || r.contact_name || 'Prospect'),
    phone: String(r.phone || ''),
    email: r.email ? String(r.email) : '',
    company: r.company ? String(r.company) : '',
    nationality: r.nationality ? String(r.nationality) : '',
    monthly_salary_aed: Number(r.monthly_salary_aed || 0),
    property_interest: r.property_interest ? String(r.property_interest) : '',
    loan_amount_aed: Number(r.loan_amount_aed || 0),
    status,
    attempt_count: Number(r.attempt_count ?? r.attempts ?? 0),
    particular_remarks: String(r.particular_remarks ?? r.remarks ?? ''),
    callback_at: callbackAt,
    callback_condition: r.callback_condition ? String(r.callback_condition) : '',
    callback_notes: String(r.callback_notes ?? r.follow_up_notes ?? ''),
    last_called_at: r.last_called_at ? String(r.last_called_at) : null,
    assigned_to: r.assigned_to != null ? Number(r.assigned_to) : (r.owner_id != null ? Number(r.owner_id) : null),
    assigned_to_name: r.assigned_to_name ? String(r.assigned_to_name) : null,
    converted_lead_id: r.converted_lead_id != null ? Number(r.converted_lead_id) : (r.lead_id != null ? Number(r.lead_id) : null),
    permanent_ref: r.permanent_ref ? String(r.permanent_ref) : null,
    created_by: r.created_by != null ? Number(r.created_by) : null,
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
    is_overdue: isOverdue,
    is_today_followup: isTodayFollowUp,
  }
}

const createColdCallSchema = z.object({
  list_name: z.string().trim().max(120).optional(),
  listName: z.string().trim().max(120).optional(),
  full_name: z.string().trim().max(140).optional(),
  fullName: z.string().trim().max(140).optional(),
  phone: z.string().trim().min(6).max(40),
  email: z.string().trim().max(160).optional(),
  company: z.string().trim().max(140).optional(),
  nationality: z.string().trim().max(80).optional(),
  monthly_salary_aed: z.coerce.number().min(0).max(50_000_000).optional(),
  monthlySalaryAed: z.coerce.number().min(0).max(50_000_000).optional(),
  property_interest: z.string().trim().max(160).optional(),
  propertyInterest: z.string().trim().max(160).optional(),
  loan_amount_aed: z.coerce.number().min(0).max(500_000_000).optional(),
  loanAmountAed: z.coerce.number().min(0).max(500_000_000).optional(),
  status: z.string().trim().max(40).optional(),
  particular_remarks: z.string().trim().max(2000).optional(),
  particularRemarks: z.string().trim().max(2000).optional(),
  callback_at: z.string().trim().max(60).nullish(),
  callbackAt: z.string().trim().max(60).nullish(),
  callback_condition: z.string().trim().max(200).optional(),
  callbackCondition: z.string().trim().max(200).optional(),
  callback_notes: z.string().trim().max(2000).optional(),
  callbackNotes: z.string().trim().max(2000).optional(),
  assigned_to: z.coerce.number().int().positive().nullish(),
  allowDuplicate: z.boolean().optional(),
})

const bulkImportSchema = z.object({
  listName: z.string().trim().min(1).max(120).default('Dubai Outbound Batch'),
  rawText: z.string().max(1_000_000).optional(),
  rows: z
    .array(
      z.object({
        phone: z.string().trim().min(6).max(40),
        full_name: z.string().trim().max(140).optional(),
        fullName: z.string().trim().max(140).optional(),
        email: z.string().trim().max(160).optional(),
        company: z.string().trim().max(140).optional(),
        nationality: z.string().trim().max(80).optional(),
        monthly_salary_aed: z.coerce.number().min(0).max(50_000_000).optional(),
        property_interest: z.string().trim().max(160).optional(),
        loan_amount_aed: z.coerce.number().min(0).max(500_000_000).optional(),
        particular_remarks: z.string().trim().max(2000).optional(),
      }),
    )
    .max(1000)
    .optional(),
})

const patchColdCallSchema = z.object({
  list_name: z.string().trim().max(120).optional(),
  full_name: z.string().trim().max(140).optional(),
  phone: z.string().trim().min(6).max(40).optional(),
  email: z.string().trim().max(160).optional(),
  company: z.string().trim().max(140).optional(),
  nationality: z.string().trim().max(80).optional(),
  monthly_salary_aed: z.coerce.number().min(0).max(50_000_000).optional(),
  property_interest: z.string().trim().max(160).optional(),
  loan_amount_aed: z.coerce.number().min(0).max(500_000_000).optional(),
  status: z.string().trim().max(40).optional(),
  particular_remarks: z.string().trim().max(2000).optional(),
  callback_at: z.string().trim().max(60).nullish(),
  callback_condition: z.string().trim().max(200).optional(),
  callback_notes: z.string().trim().max(2000).optional(),
  assigned_to: z.coerce.number().int().positive().nullish(),
  incrementAttempt: z.boolean().optional(),
})

const logCallSchema = z.object({
  status: z.string().trim().max(40).optional(),
  particular_remarks: z.string().trim().max(2000).optional(),
  callback_at: z.string().trim().max(60).nullish(),
  callback_condition: z.string().trim().max(200).optional(),
  callback_notes: z.string().trim().max(2000).optional(),
})

const convertColdCallSchema = z.object({
  full_name: z.string().trim().max(140).optional(),
  email: z.string().trim().max(160).optional(),
  property_interest: z.string().trim().max(160).optional(),
  target_community: z.string().trim().max(120).optional(),
  property_value_aed: z.coerce.number().min(0).max(500_000_000).optional(),
  loan_amount_aed: z.coerce.number().min(0).max(500_000_000).optional(),
  monthly_salary_aed: z.coerce.number().min(0).max(50_000_000).optional(),
  particular_remarks: z.string().trim().max(2000).optional(),
})

interface ParsedBulkRow {
  phone: string
  full_name: string
  email: string
  company: string
  nationality: string
  monthly_salary_aed: number
  property_interest: string
  loan_amount_aed: number
  particular_remarks: string
}

function looksLikePhone(s: string): boolean {
  const digits = s.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15 && !/[a-zA-Z]{3,}/.test(s)
}

function parseNumericAed(s: string): number {
  const cleaned = s.replace(/aed|dhs|,/gi, '').trim()
  if (/^\d+(\.\d+)?k$/i.test(cleaned)) return Math.round(parseFloat(cleaned) * 1000)
  if (/^\d+(\.\d+)?m$/i.test(cleaned)) return Math.round(parseFloat(cleaned) * 1_000_000)
  const n = Number(cleaned)
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0
}

function parseBulkLines(rawText: string): ParsedBulkRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
  const out: ParsedBulkRow[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    // Skip obvious CSV header row
    if (i === 0 && /\b(phone|mobile|number)\b/i.test(line) && /\b(name|client|salary|remark|company)\b/i.test(line)) {
      continue
    }

    const parts = line.includes('\t')
      ? line.split('\t').map(s => s.trim())
      : line.includes('|')
        ? line.split('|').map(s => s.trim())
        : line.includes(',')
          ? line.split(',').map(s => s.trim().replace(/^"|"$/g, ''))
          : line.includes(' - ')
            ? line.split(' - ').map(s => s.trim())
            : [line]

    const phoneIdx = parts.findIndex(looksLikePhone)
    if (phoneIdx === -1) continue

    const rawPhone = parts[phoneIdx]!
    const rest = parts.filter((_, idx) => idx !== phoneIdx).filter(Boolean)

    let fullName = ''
    let email = ''
    let company = ''
    let salary = 0
    let loan = 0
    const remarkParts: string[] = []

    for (const token of rest) {
      if (!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token)) {
        email = token.toLowerCase()
      } else if (!salary && /^(?:aed\s*)?\d[\d,.]*[km]?$/i.test(token)) {
        const val = parseNumericAed(token)
        if (val > 0 && val <= 300_000) salary = val
        else if (val > 300_000) loan = val
      } else if (!fullName && token.length <= 80 && !/\d{4,}/.test(token)) {
        fullName = token
      } else {
        remarkParts.push(token)
      }
    }

    out.push({
      phone: formatUaePhone(rawPhone),
      full_name: clampString(fullName || 'Prospect', 140),
      email: clampString(email, 160),
      company: clampString(company, 140),
      nationality: '',
      monthly_salary_aed: salary,
      property_interest: '',
      loan_amount_aed: loan,
      particular_remarks: clampString(remarkParts.join(' · '), 2000),
    })
  }
  return out
}

export const coldCallingRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/cold-calling', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const qObj = (req.query ?? {}) as Record<string, unknown>
    const statusFilter = String(qObj.status ?? '').trim().toLowerCase()
    const listNameFilter = String(qObj.listName ?? qObj.list_name ?? '').trim()
    const assignedToFilter = String(qObj.assignedTo ?? qObj.assigned_to ?? '').trim()
    const searchQ = String(qObj.q ?? '').trim().toLowerCase()
    const view = String(qObj.view ?? 'all').trim().toLowerCase()

    const seeAll = canSeeAllColdCalls(actor)
    const rawRows = seeAll
      ? q.all<Record<string, any>>(
          `SELECT c.*, u.name AS assigned_to_name
           FROM cold_calls c
           LEFT JOIN users u ON u.id = COALESCE(c.assigned_to, c.owner_id)
           WHERE c.deleted_at IS NULL
           ORDER BY c.id DESC
           LIMIT 1000`,
        )
      : q.all<Record<string, any>>(
          `SELECT c.*, u.name AS assigned_to_name
           FROM cold_calls c
           LEFT JOIN users u ON u.id = COALESCE(c.assigned_to, c.owner_id)
           WHERE c.deleted_at IS NULL
             AND (c.assigned_to = ? OR c.owner_id = ? OR c.created_by = ? OR (c.assigned_to IS NULL AND c.owner_id IS NULL))
           ORDER BY c.id DESC
           LIMIT 1000`,
          actor.id,
          actor.id,
          actor.id,
        )

    const now = nowIso()
    const todayDubai = dubaiDateString()
    const allMapped = rawRows.map(r => rowToColdCallApi(r, now, todayDubai))

    const listNames = Array.from(new Set(allMapped.map(r => r.list_name).filter(Boolean))).sort()

    const summary = {
      total: allMapped.length,
      overdueCallbacks: allMapped.filter(r => r.is_overdue).length,
      todayFollowUps: allMapped.filter(r => r.is_today_followup).length,
      interested: allMapped.filter(r => r.status === 'interested').length,
      converted: allMapped.filter(r => r.status === 'converted').length,
      newCount: allMapped.filter(r => r.status === 'new').length,
      followUpTotal: allMapped.filter(
        r =>
          r.status !== 'converted' &&
          r.status !== 'dnc' &&
          r.status !== 'not_interested' &&
          (r.callback_at || r.status === 'callback' || r.status === 'follow_up'),
      ).length,
    }

    let filtered = allMapped
    if (view === 'followups') {
      filtered = filtered.filter(
        r =>
          r.status !== 'converted' &&
          r.status !== 'dnc' &&
          r.status !== 'not_interested' &&
          (Boolean(r.callback_at) || r.status === 'callback' || r.status === 'follow_up'),
      )
      filtered.sort((a, b) => {
        if (a.is_overdue !== b.is_overdue) return a.is_overdue ? -1 : 1
        return String(a.callback_at || '9999').localeCompare(String(b.callback_at || '9999'))
      })
    } else if (view === 'overdue') {
      filtered = filtered.filter(r => r.is_overdue)
    } else if (view === 'converted') {
      filtered = filtered.filter(r => r.status === 'converted')
    }

    if (statusFilter && statusFilter !== 'all') {
      const targetStatus = normalizeStatus(statusFilter, statusFilter as ColdCallStatusValue)
      filtered = filtered.filter(r => r.status === targetStatus)
    }
    if (listNameFilter && listNameFilter !== 'ALL') {
      filtered = filtered.filter(r => r.list_name.toLowerCase() === listNameFilter.toLowerCase())
    }
    if (assignedToFilter && /^\d+$/.test(assignedToFilter)) {
      const uid = Number(assignedToFilter)
      filtered = filtered.filter(r => r.assigned_to === uid)
    }
    if (searchQ) {
      filtered = filtered.filter(r =>
        [
          r.full_name,
          r.phone,
          r.company,
          r.email,
          r.list_name,
          r.property_interest,
          r.particular_remarks,
          r.callback_condition,
          r.permanent_ref || '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(searchQ),
      )
    }

    return {
      ok: true,
      todayDubai,
      summary,
      listNames,
      rows: filtered,
    }
  })

  app.post('/api/v1/cold-calling', async (req, reply) => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const parsed = createColdCallSchema.parse(req.body ?? {})
    const formattedPhone = formatUaePhone(parsed.phone)
    const dedupeKey = phoneDedupeKey(formattedPhone)
    if (dedupeKey.length < 7) throw bad('Please enter a valid phone number (at least 7 digits)')

    if (!parsed.allowDuplicate) {
      const existingRows = q.all<{ id: number; phone: string; full_name: string | null; contact_name: string | null }>(
        `SELECT id, phone, full_name, contact_name FROM cold_calls WHERE deleted_at IS NULL`,
      )
      const dup = existingRows.find(r => phoneDedupeKey(String(r.phone || '')) === dedupeKey)
      if (dup) {
        throw new HttpError(409, `Phone number ${formattedPhone} already exists in Cold Calling sheet`, {
          existingId: dup.id,
          existingName: dup.full_name || dup.contact_name || 'Prospect',
        })
      }
    }

    const now = nowIso()
    const todayDubai = dubaiDateString()
    const listName = clampString(parsed.list_name || parsed.listName || 'Dubai Outbound', 120)
    const fullName = clampString(parsed.full_name || parsed.fullName || 'Prospect', 140)
    const status = normalizeStatus(parsed.status, 'new')
    const remarks = clampString(parsed.particular_remarks || parsed.particularRemarks || '', 2000)
    const callbackAt = parsed.callback_at || parsed.callbackAt || null
    const callbackCond = clampString(parsed.callback_condition || parsed.callbackCondition || '', 200)
    const callbackNotes = clampString(parsed.callback_notes || parsed.callbackNotes || '', 2000)
    const salary = parsed.monthly_salary_aed ?? parsed.monthlySalaryAed ?? 0
    const loan = parsed.loan_amount_aed ?? parsed.loanAmountAed ?? 0
    const propInterest = clampString(parsed.property_interest || parsed.propertyInterest || '', 160)
    const assignedTo = parsed.assigned_to ?? actor.id

    const id = q.insert(
      `INSERT INTO cold_calls(
         list_name, full_name, contact_name, phone, email, company, nationality,
         monthly_salary_aed, property_interest, loan_amount_aed, status,
         attempt_count, attempts, particular_remarks, remarks,
         callback_at, callback_condition, callback_notes, follow_up_notes,
         assigned_to, owner_id, created_by, updated_by, version, created_at, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      listName,
      fullName,
      fullName,
      formattedPhone,
      clampString(parsed.email || '', 160).toLowerCase(),
      clampString(parsed.company || '', 140),
      clampString(parsed.nationality || '', 80),
      salary,
      propInterest,
      loan,
      status,
      0,
      0,
      remarks,
      remarks,
      callbackAt,
      callbackCond,
      callbackNotes,
      callbackNotes,
      assignedTo,
      assignedTo,
      actor.id,
      actor.id,
      1,
      now,
      now,
    )

    const row = q.get<Record<string, any>>(
      `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
      id,
    )!
    return reply.code(201).send({ ok: true, row: rowToColdCallApi(row, now, todayDubai) })
  })

  app.post('/api/v1/cold-calling/bulk', async (req, reply) => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const parsed = bulkImportSchema.parse(req.body ?? {})
    const listName = clampString(parsed.listName || 'Dubai Outbound Batch', 120)

    const incoming: ParsedBulkRow[] = []
    if (Array.isArray(parsed.rows) && parsed.rows.length > 0) {
      for (const r of parsed.rows) {
        incoming.push({
          phone: formatUaePhone(r.phone),
          full_name: clampString(r.full_name || r.fullName || 'Prospect', 140),
          email: clampString(r.email || '', 160).toLowerCase(),
          company: clampString(r.company || '', 140),
          nationality: clampString(r.nationality || '', 80),
          monthly_salary_aed: Number(r.monthly_salary_aed || 0),
          property_interest: clampString(r.property_interest || '', 160),
          loan_amount_aed: Number(r.loan_amount_aed || 0),
          particular_remarks: clampString(r.particular_remarks || '', 2000),
        })
      }
    } else if (parsed.rawText && parsed.rawText.trim()) {
      incoming.push(...parseBulkLines(parsed.rawText))
    }

    if (incoming.length === 0) {
      throw bad('No valid phone numbers found in bulk import payload')
    }

    const now = nowIso()
    const todayDubai = dubaiDateString()

    const stats = tx(() => {
      const existingKeys = new Set(
        q
          .all<{ phone: string }>(`SELECT phone FROM cold_calls WHERE deleted_at IS NULL`)
          .map(r => phoneDedupeKey(String(r.phone || '')))
          .filter(k => k.length >= 7),
      )

      let imported = 0
      let skippedDuplicates = 0
      const insertedIds: number[] = []

      for (const item of incoming) {
        const key = phoneDedupeKey(item.phone)
        if (key.length < 7) continue
        if (existingKeys.has(key)) {
          skippedDuplicates++
          continue
        }
        existingKeys.add(key)

        const id = q.insert(
          `INSERT INTO cold_calls(
             list_name, full_name, contact_name, phone, email, company, nationality,
             monthly_salary_aed, property_interest, loan_amount_aed, status,
             attempt_count, attempts, particular_remarks, remarks,
             assigned_to, owner_id, created_by, updated_by, version, created_at, updated_at
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          listName,
          item.full_name,
          item.full_name,
          item.phone,
          item.email,
          item.company,
          item.nationality,
          item.monthly_salary_aed,
          item.property_interest,
          item.loan_amount_aed,
          'new',
          0,
          0,
          item.particular_remarks,
          item.particular_remarks,
          actor.id,
          actor.id,
          actor.id,
          actor.id,
          1,
          now,
          now,
        )
        insertedIds.push(id)
        imported++
      }

      return { imported, skippedDuplicates, total: incoming.length, insertedIds }
    })

    const rows = stats.insertedIds.length
      ? q
          .all<Record<string, any>>(
            `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id IN (${stats.insertedIds.map(() => '?').join(',')}) ORDER BY c.id DESC`,
            ...stats.insertedIds,
          )
          .map(r => rowToColdCallApi(r, now, todayDubai))
      : []

    return reply.code(201).send({
      ok: true,
      listName,
      imported: stats.imported,
      skippedDuplicates: stats.skippedDuplicates,
      total: stats.total,
      rows,
    })
  })

  app.patch('/api/v1/cold-calling/:id', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const existing = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND deleted_at IS NULL`, id)
    if (!existing) throw notFound('Cold call record not found')

    if (
      !canSeeAllColdCalls(actor) &&
      existing.assigned_to != null &&
      Number(existing.assigned_to) !== Number(actor.id) &&
      Number(existing.created_by) !== Number(actor.id)
    ) {
      throw forbidden('You do not have access to edit this cold call record')
    }

    const parsed = patchColdCallSchema.parse(req.body ?? {})
    const now = nowIso()
    const todayDubai = dubaiDateString()

    const sets: string[] = []
    const vals: any[] = []

    const push = (col: string, val: any) => {
      sets.push(`${col} = ?`)
      vals.push(val)
    }

    if (parsed.list_name !== undefined) push('list_name', parsed.list_name)
    if (parsed.full_name !== undefined) {
      push('full_name', parsed.full_name)
      push('contact_name', parsed.full_name)
    }
    if (parsed.phone !== undefined) push('phone', formatUaePhone(parsed.phone))
    if (parsed.email !== undefined) push('email', parsed.email.toLowerCase())
    if (parsed.company !== undefined) push('company', parsed.company)
    if (parsed.nationality !== undefined) push('nationality', parsed.nationality)
    if (parsed.monthly_salary_aed !== undefined) push('monthly_salary_aed', parsed.monthly_salary_aed)
    if (parsed.property_interest !== undefined) push('property_interest', parsed.property_interest)
    if (parsed.loan_amount_aed !== undefined) push('loan_amount_aed', parsed.loan_amount_aed)
    if (parsed.status !== undefined) push('status', normalizeStatus(parsed.status, 'called'))
    if (parsed.particular_remarks !== undefined) {
      push('particular_remarks', parsed.particular_remarks)
      push('remarks', parsed.particular_remarks)
    }
    if (parsed.callback_at !== undefined) {
      push('callback_at', parsed.callback_at || null)
      if (parsed.callback_at && parsed.status === undefined && existing.status === 'new') {
        push('status', 'callback')
      }
    }
    if (parsed.callback_condition !== undefined) push('callback_condition', parsed.callback_condition)
    if (parsed.callback_notes !== undefined) {
      push('callback_notes', parsed.callback_notes)
      push('follow_up_notes', parsed.callback_notes)
    }
    if (parsed.assigned_to !== undefined) {
      push('assigned_to', parsed.assigned_to ?? null)
      push('owner_id', parsed.assigned_to ?? null)
    }
    if (parsed.incrementAttempt) {
      const nextAttempts = Number(existing.attempt_count ?? existing.attempts ?? 0) + 1
      push('attempt_count', nextAttempts)
      push('attempts', nextAttempts)
      push('last_called_at', now)
    }

    push('updated_by', actor.id)
    push('updated_at', now)

    q.run(`UPDATE cold_calls SET ${sets.join(', ')}, version = version + 1 WHERE id = ?`, ...vals, id)

    const updated = q.get<Record<string, any>>(
      `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
      id,
    )!
    return { ok: true, row: rowToColdCallApi(updated, now, todayDubai) }
  })

  app.post('/api/v1/cold-calling/:id/log-call', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const existing = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND deleted_at IS NULL`, id)
    if (!existing) throw notFound('Cold call record not found')

    const parsed = logCallSchema.parse(req.body ?? {})
    const now = nowIso()
    const todayDubai = dubaiDateString()
    const nextAttempts = Number(existing.attempt_count ?? existing.attempts ?? 0) + 1
    const nextStatus = parsed.status
      ? normalizeStatus(parsed.status, 'called')
      : existing.status === 'new' || existing.status === 'New'
        ? 'called'
        : normalizeStatus(existing.status, 'called')

    const nextRemarks =
      parsed.particular_remarks !== undefined
        ? parsed.particular_remarks
        : String(existing.particular_remarks ?? existing.remarks ?? '')
    const nextCallbackAt = parsed.callback_at !== undefined ? parsed.callback_at : existing.callback_at
    const nextCallbackCond =
      parsed.callback_condition !== undefined ? parsed.callback_condition : existing.callback_condition
    const nextCallbackNotes =
      parsed.callback_notes !== undefined ? parsed.callback_notes : existing.callback_notes

    q.run(
      `UPDATE cold_calls
       SET attempt_count = ?, attempts = ?, last_called_at = ?, status = ?,
           particular_remarks = ?, remarks = ?, callback_at = ?, callback_condition = ?,
           callback_notes = ?, follow_up_notes = ?, updated_by = ?, updated_at = ?, version = version + 1
       WHERE id = ?`,
      nextAttempts,
      nextAttempts,
      now,
      nextStatus,
      nextRemarks,
      nextRemarks,
      nextCallbackAt ?? null,
      nextCallbackCond ?? '',
      nextCallbackNotes ?? '',
      nextCallbackNotes ?? '',
      actor.id,
      now,
      id,
    )

    const updated = q.get<Record<string, any>>(
      `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
      id,
    )!
    return { ok: true, row: rowToColdCallApi(updated, now, todayDubai) }
  })

  app.post('/api/v1/cold-calling/:id/convert', async (req, reply) => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const parsed = convertColdCallSchema.parse(req.body ?? {})
    const now = nowIso()
    const todayDubai = dubaiDateString()
    const year = todayDubai.slice(0, 4)

    const outcome = tx(() => {
      const existing = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND deleted_at IS NULL`, id)
      if (!existing) throw notFound('Cold call record not found')

      if (existing.converted_lead_id && existing.permanent_ref) {
        const mapped = rowToColdCallApi(existing, now, todayDubai)
        return {
          alreadyConverted: true,
          permanentRef: String(existing.permanent_ref),
          leadId: Number(existing.converted_lead_id),
          coldCall: mapped,
        }
      }

      const usedRefs = new Set<string>([
        ...existingLeadRefsSet(),
        ...existingCaseLoginRefsSet(),
        ...q
          .all<{ permanent_ref: string | null }>(`SELECT permanent_ref FROM cold_calls WHERE permanent_ref IS NOT NULL`)
          .map(r => String(r.permanent_ref || '').toUpperCase()),
      ])

      const permanentRef = generatePermanentRef(year, usedRefs, 'BW-REF')
      const fullName = clampString(parsed.full_name || existing.full_name || existing.contact_name || 'Prospect', 140)
      const email = clampString(parsed.email || existing.email || '', 160).toLowerCase()
      const salary = parsed.monthly_salary_aed ?? Number(existing.monthly_salary_aed || 0)
      const loan = parsed.loan_amount_aed ?? Number(existing.loan_amount_aed || 0)
      const propVal = parsed.property_value_aed ?? (loan > 0 ? Math.round(loan / 0.8) : 0)
      const propInterest = clampString(parsed.property_interest || existing.property_interest || '', 120)
      const community = clampString(parsed.target_community || propInterest || '', 120)
      const remarks = clampString(parsed.particular_remarks || existing.particular_remarks || existing.remarks || '', 2000)

      const lead = createRecord(
        getDef('leads'),
        {
          lead_no: permanentRef,
          permanent_ref: permanentRef,
          company: fullName,
          contact_name: fullName,
          phone: String(existing.phone || ''),
          email: email || null,
          status: 'Qualified',
          source: 'Cold Call',
          marketing_consent: 'Opted in',
          owner_id: existing.assigned_to ?? existing.owner_id ?? actor.id,
          interest: 'Residential Purchase (Ready)',
          target_community: community,
          property_value_aed: propVal,
          est_value: loan,
          monthly_income_aed: salary,
          remarks,
          notes: `Converted from Cold Calling batch "${existing.list_name || 'Outbound'}" (#${existing.id})`,
        },
        { user: actor },
      )

      q.run(
        `UPDATE cold_calls
         SET status = 'converted',
             converted_lead_id = ?,
             lead_id = ?,
             permanent_ref = ?,
             full_name = ?,
             contact_name = ?,
             email = ?,
             monthly_salary_aed = ?,
             loan_amount_aed = ?,
             particular_remarks = ?,
             remarks = ?,
             updated_by = ?,
             updated_at = ?,
             version = version + 1
         WHERE id = ?`,
        lead.id,
        lead.id,
        permanentRef,
        fullName,
        fullName,
        email,
        salary,
        loan,
        remarks,
        remarks,
        actor.id,
        now,
        id,
      )

      const updated = q.get<Record<string, any>>(
        `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
        id,
      )!

      return {
        alreadyConverted: false,
        permanentRef,
        leadId: Number(lead.id),
        lead,
        coldCall: rowToColdCallApi(updated, now, todayDubai),
      }
    })

    return reply.code(outcome.alreadyConverted ? 200 : 201).send({
      ok: true,
      ...outcome,
    })
  })

  app.delete('/api/v1/cold-calling/:id', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const existing = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND deleted_at IS NULL`, id)
    if (!existing) throw notFound('Cold call record not found')

    const canDelete =
      canSeeAllColdCalls(actor) ||
      Number(existing.created_by) === Number(actor.id) ||
      Number(existing.assigned_to) === Number(actor.id)
    if (!canDelete) {
      throw forbidden('Only the record owner, Team Manager, Operations Manager, Office Admin, or Co-Owner can delete this entry')
    }

    const now = nowIso()
    q.run(`UPDATE cold_calls SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?`, now, actor.id, now, id)
    return { ok: true, id }
  })
}
