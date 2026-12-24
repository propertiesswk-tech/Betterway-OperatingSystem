import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { SessionUser } from '../auth'
import { q, tx } from '../db'
import { createRecord, getDef } from '../engine'
import { generatePermanentRef } from '../../shared/permanent-ref'
import { clampString, dubaiDateString } from '../lib/website-security'
import { existingCaseLoginRefsSet, existingLeadRefsSet, normalizePhoneDigits } from '../domain/case-logins'
import { bad, forbidden, HttpError, notFound, nowIso, nowLocal } from '../util'
import { phoneKey } from '../../shared/calling-lists'
import { marketingBlock } from '../../shared/calling-rules'
import { logOutboundCall } from './pbx'
import { fillPhoneKeys } from './calling-lists'
import { idOf } from './helpers'
import { callScope } from '../domain/call-scope'
import { assertMayGive, GIVE_TO_ALL, leadGiven } from '../domain/give-out'
import { userHasRbacPermission } from '../lib/rbac-enforce'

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

/** Gives numbers out and removes them, always among the numbers they may see: the Owners, HR, the office admin and the managers. */
const givesNumbers = (user: SessionUser) => userHasRbacPermission(user, [GIVE_TO_ALL, 'crm.leads_view_all'])

const mayWork = (actor: SessionUser, r: Record<string, any>) => callScope(actor).sees(r)

/** What was reported on a number, kept call by call. */
function addReport(actor: any, r: Record<string, any>, outcome: string, remarks: string, callbackAt: string | null): void {
  const now = nowIso()
  q.run(
    `INSERT INTO cold_call_reports(cold_call_id, list_id, user_id, user_name, outcome, remarks, callback_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    r.id, r.list_id ?? null, actor.id, String(actor.name || ''), outcome, remarks.slice(0, 2000), callbackAt, now,
  )
  q.run(`UPDATE cold_calls SET last_report_at = ? WHERE id = ?`, now, r.id)
}

/** One number with the other columns of its row in the uploaded file and every report on it, newest first. */
export function callHistory(row: Record<string, any>) {
  const reports = q.all<Record<string, any>>(`SELECT id, user_name, outcome, remarks, callback_at, created_at FROM cold_call_reports WHERE cold_call_id = ? ORDER BY id DESC LIMIT 200`, row.id)
  let details: Array<{ label: string; value: string }> = []
  if (row.list_id && row.source_json) {
    const cells = JSON.parse(String(row.source_json)) as string[]
    const names = JSON.parse(String(q.get<{ columns_json: string }>(`SELECT columns_json FROM calling_lists WHERE id = ?`, row.list_id)?.columns_json || '[]')) as string[]
    details = cells.map((value, i) => ({ label: names[i] || `Column ${i + 1}`, value })).filter(d => d.value)
  }
  return {
    row: rowToColdCallApi(row, dubaiDateString()),
    details,
    reports: reports.map(r => ({ id: Number(r.id), by: String(r.user_name), outcome: String(r.outcome), remarks: String(r.remarks), callbackAt: r.callback_at ?? null, at: String(r.created_at) })),
  }
}

function rowToColdCallApi(r: Record<string, any>, todayDubai: string) {
  const status = normalizeStatus(r.status, 'new')
  const callbackAt = r.callback_at ? String(r.callback_at) : (r.follow_up_date ? `${r.follow_up_date}T${r.follow_up_time || '11:00'}:00` : null)
  const isClosed = status === 'converted' || status === 'dnc' || status === 'not_interested'
  const callbackDatePart = callbackAt ? callbackAt.slice(0, 10) : null
  // Callback times are Dubai time, as entered.
  const isOverdue = Boolean(!isClosed && callbackAt && callbackAt < nowLocal())
  const isTodayFollowUp = Boolean(!isClosed && callbackDatePart === todayDubai)

  return {
    id: Number(r.id),
    list_id: r.list_id != null ? Number(r.list_id) : null,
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

const PAGE_ROWS = 200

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

    const listId = Number(qObj.listId) || 0
    const size = Math.min(PAGE_ROWS, Math.max(1, Math.floor(Number(qObj.size)) || PAGE_ROWS))
    const page = Math.max(1, Math.floor(Number(qObj.page)) || 1)

    const todayDubai = dubaiDateString()
    const nowDubai = nowLocal()
    const OPEN = `c.status NOT IN ('converted','dnc','not_interested')`
    const scope = callScope(actor)
    const allowed = scope.where('c')
    const base = [`c.deleted_at IS NULL`, allowed.sql]
    const baseArgs: unknown[] = [...allowed.args]
    // The person's own list or that of their team, always within what they may see.
    const HOLDER = 'COALESCE(c.assigned_to, c.owner_id)'
    if (qObj.whose === 'mine') {
      base.push(`(${HOLDER} = ? OR (${HOLDER} IS NULL AND c.list_id IS NULL AND c.created_by = ?))`)
      baseArgs.push(actor.id, actor.id)
    } else if (qObj.whose === 'team') {
      base.push(`${HOLDER} <> ?`)
      baseArgs.push(actor.id)
    }
    const seen = base.join(' AND ')
    const sum = (cond: string) => `SUM(CASE WHEN ${cond} THEN 1 ELSE 0 END)`
    const FOLLOW = `${OPEN} AND (COALESCE(c.callback_at,'') <> '' OR c.status IN ('callback','follow_up'))`
    const s = q.get<Record<string, any>>(
      `SELECT COUNT(*) AS total, ${sum(`${OPEN} AND COALESCE(c.callback_at,'') <> '' AND c.callback_at < ?`)} AS overdue, ${sum(`${OPEN} AND SUBSTR(c.callback_at,1,10) = ?`)} AS today,
              ${sum(`c.status = 'interested'`)} AS interested, ${sum(`c.status = 'converted'`)} AS converted, ${sum(`c.status = 'new'`)} AS fresh, ${sum(FOLLOW)} AS follow
         FROM cold_calls c WHERE ${seen}`,
      nowDubai, todayDubai, ...baseArgs,
    )!
    const summary = {
      total: Number(s.total || 0),
      overdueCallbacks: Number(s.overdue || 0),
      todayFollowUps: Number(s.today || 0),
      interested: Number(s.interested || 0),
      converted: Number(s.converted || 0),
      newCount: Number(s.fresh || 0),
      followUpTotal: Number(s.follow || 0),
    }
    const listNames = q.all<{ list_name: string }>(`SELECT DISTINCT c.list_name FROM cold_calls c WHERE ${seen} AND COALESCE(c.list_name,'') <> '' ORDER BY c.list_name`, ...baseArgs).map(r => String(r.list_name))

    const where = [...base]
    const args = [...baseArgs]
    let order = 'c.id DESC'
    if (view === 'followups') {
      where.push(FOLLOW)
      order = `CASE WHEN COALESCE(c.callback_at,'') = '' THEN 1 ELSE 0 END, c.callback_at, c.id`
    } else if (view === 'overdue') {
      where.push(`${OPEN} AND COALESCE(c.callback_at,'') <> '' AND c.callback_at < ?`)
      args.push(nowDubai)
      order = 'c.callback_at, c.id'
    } else if (view === 'converted') where.push(`c.status = 'converted'`)
    if (statusFilter && statusFilter !== 'all') {
      where.push('c.status = ?')
      args.push(normalizeStatus(statusFilter, statusFilter as ColdCallStatusValue))
      // Numbers waiting for a call are worked in the order they were added.
      if (statusFilter === 'new') order = 'c.id'
    }
    if (listId) {
      // A bulk list is worked from its first row down.
      where.push('c.list_id = ?')
      args.push(listId)
      if (view === 'all') order = `CASE WHEN c.status = 'new' THEN 0 ELSE 1 END, c.id`
    }
    if (listNameFilter && listNameFilter !== 'ALL') {
      where.push('LOWER(c.list_name) = LOWER(?)')
      args.push(listNameFilter)
    }
    if (assignedToFilter && /^\d+$/.test(assignedToFilter)) {
      where.push('COALESCE(c.assigned_to, c.owner_id) = ?')
      args.push(Number(assignedToFilter))
    }
    if (searchQ) {
      const like = `%${searchQ.replace(/[\\%_]/g, m => `\\${m}`)}%`
      const digits = searchQ.replace(/\D/g, '')
      where.push(
        `(${['full_name', 'phone', 'company', 'email', 'list_name', 'property_interest', 'particular_remarks', 'callback_condition', 'permanent_ref'].map(f => `LOWER(COALESCE(c.${f},'')) LIKE ? ESCAPE '\\'`).join(' OR ')}${digits.length >= 4 ? ' OR c.phone_key LIKE ?' : ''})`,
      )
      args.push(...Array(9).fill(like))
      if (digits.length >= 4) args.push(`%${digits.slice(-9)}%`)
    }
    const filter = where.join(' AND ')
    const total = Number(q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM cold_calls c WHERE ${filter}`, ...args)?.n ?? 0)
    const rows = q
      .all<Record<string, any>>(
        `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = COALESCE(c.assigned_to, c.owner_id)
         WHERE ${filter} ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`,
        ...args,
      )
      .map(r => rowToColdCallApi(r, todayDubai))

    return { ok: true, todayDubai, summary, listNames, rows, total, page, size, pages: Math.max(1, Math.ceil(total / size)), seesOthers: scope.others }
  })

  // Every report on one number, newest first, with the other columns of its row in the uploaded file.
  app.get('/api/v1/cold-calling/:id/reports', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const row = q.get<Record<string, any>>(`SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ? AND c.deleted_at IS NULL`, idOf((req.params as { id: string }).id))
    if (!row || !mayWork(actor, row)) throw notFound('Cold call record not found')
    return { ok: true, ...callHistory(row) }
  })

  app.post('/api/v1/cold-calling', async (req, reply) => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const parsed = createColdCallSchema.parse(req.body ?? {})
    const formattedPhone = formatUaePhone(parsed.phone)
    const dedupeKey = phoneKey(formattedPhone)
    if (dedupeKey.length < 7) throw bad('Please enter a valid phone number (at least 7 digits)')

    if (!parsed.allowDuplicate) {
      await fillPhoneKeys()
      const dup = q.get<Record<string, any>>(
        `SELECT id, full_name, contact_name, assigned_to, owner_id, created_by, list_id FROM cold_calls WHERE deleted_at IS NULL AND phone_key = ? ORDER BY id LIMIT 1`,
        dedupeKey,
      )
      if (dup) {
        throw new HttpError(409, `Phone number ${formattedPhone} already exists in Cold Calling sheet`, mayWork(actor, dup) ? {
          existingId: dup.id,
          existingName: dup.full_name || dup.contact_name || 'Prospect',
        } : undefined)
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
    assertMayGive(actor, assignedTo)

    const id = q.insert(
      `INSERT INTO cold_calls(
         list_name, full_name, contact_name, phone, email, company, nationality,
         monthly_salary_aed, property_interest, loan_amount_aed, status,
         attempt_count, attempts, particular_remarks, remarks,
         callback_at, callback_condition, callback_notes, follow_up_notes,
         assigned_to, owner_id, created_by, updated_by, version, created_at, updated_at, phone_key
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
      dedupeKey,
    )

    const row = q.get<Record<string, any>>(
      `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
      id,
    )!
    return reply.code(201).send({ ok: true, row: rowToColdCallApi(row, todayDubai) })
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

    await fillPhoneKeys()
    const stats = tx(() => {
      const existingKeys = new Set<string>()
      const isKnown = (key: string) => existingKeys.has(key) || q.get(`SELECT 1 AS x FROM cold_calls WHERE deleted_at IS NULL AND phone_key = ? LIMIT 1`, key) != null

      let imported = 0
      let skippedDuplicates = 0
      const insertedIds: number[] = []

      for (const item of incoming) {
        const key = phoneKey(item.phone)
        if (key.length < 7) continue
        if (isKnown(key)) {
          skippedDuplicates++
          continue
        }
        existingKeys.add(key)

        const id = q.insert(
          `INSERT INTO cold_calls(
             list_name, full_name, contact_name, phone, email, company, nationality,
             monthly_salary_aed, property_interest, loan_amount_aed, status,
             attempt_count, attempts, particular_remarks, remarks,
             assigned_to, owner_id, created_by, updated_by, version, created_at, updated_at, phone_key
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
          key,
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
          .map(r => rowToColdCallApi(r, todayDubai))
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

    if (!mayWork(actor, existing)) throw forbidden('You do not have access to edit this cold call record')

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
    if (parsed.phone !== undefined) {
      push('phone', formatUaePhone(parsed.phone))
      push('phone_key', phoneKey(parsed.phone))
    }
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
      if (existing.list_id != null && !givesNumbers(actor)) throw forbidden('Numbers of a calling list are assigned by a manager')
      if ((parsed.assigned_to ?? null) !== (existing.assigned_to == null ? null : Number(existing.assigned_to))) assertMayGive(actor, parsed.assigned_to ?? null)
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
    if (parsed.incrementAttempt || (parsed.status !== undefined && normalizeStatus(parsed.status, 'called') !== normalizeStatus(existing.status)) || (parsed.particular_remarks && parsed.particular_remarks !== existing.particular_remarks)) {
      const after = q.get<Record<string, any>>(`SELECT status, callback_at FROM cold_calls WHERE id = ?`, id)!
      addReport(actor, existing, String(after.status), parsed.particular_remarks ?? parsed.callback_notes ?? '', after.callback_at ? String(after.callback_at) : null)
    }

    const updated = q.get<Record<string, any>>(
      `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
      id,
    )!
    return { ok: true, row: rowToColdCallApi(updated, todayDubai) }
  })

  // Asked before every call or message to a number on this desk: the UAE marketing rules are checked here, then the phone dials.
  app.post('/api/v1/cold-calling/:id/start', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const row = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND deleted_at IS NULL`, idOf((req.params as { id: string }).id))
    if (!row) throw notFound('Cold call record not found')
    if (!mayWork(actor, row)) throw forbidden('This number is assigned to someone else')
    const channel = (req.body as { channel?: string } | null)?.channel === 'message' ? ('message' as const) : ('call' as const)
    const key = String(row.phone_key || phoneKey(String(row.phone || '')))
    if (!key) throw bad('This row has no phone number')
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()
    const reason = marketingBlock({
      channel,
      status: normalizeStatus(row.status, 'new'),
      doNotContact: Boolean(q.val(`SELECT id FROM cold_calls WHERE phone_key = ? AND status = 'dnc' LIMIT 1`, key)),
      recentCalls: q
        .all<{ started_at: string }>(
          `SELECT started_at FROM pbx_calls WHERE direction = 'out' AND started_at >= ? AND destination IN (SELECT phone FROM cold_calls WHERE phone_key = ?)`,
          weekAgo,
          key,
        )
        .map(r => new Date(r.started_at)),
    })
    if (reason) throw new HttpError(409, reason)
    if (channel === 'call') logOutboundCall(actor, String(row.phone), { contactName: String(row.full_name || row.contact_name || '') })
    return { ok: true, dial: String(row.phone) }
  })

  app.post('/api/v1/cold-calling/:id/log-call', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')
    const id = idOf((req.params as { id: string }).id)
    const existing = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND deleted_at IS NULL`, id)
    if (!existing) throw notFound('Cold call record not found')

    if (!mayWork(actor, existing)) throw forbidden('This number is assigned to someone else')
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
    addReport(actor, existing, nextStatus, parsed.particular_remarks ?? parsed.callback_notes ?? '', nextCallbackAt ? String(nextCallbackAt) : null)

    const updated = q.get<Record<string, any>>(
      `SELECT c.*, u.name AS assigned_to_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = ?`,
      id,
    )!
    return { ok: true, row: rowToColdCallApi(updated, todayDubai) }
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

      if (!mayWork(actor, existing)) throw forbidden('This number is assigned to someone else')

      if (existing.converted_lead_id && existing.permanent_ref) {
        const mapped = rowToColdCallApi(existing, todayDubai)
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
          marketing_consent: 'Unknown',
          owner_id: existing.assigned_to ?? existing.owner_id ?? actor.id,
          interest: 'Residential Purchase (Ready)',
          target_community: community,
          property_value_aed: propVal,
          est_value: loan,
          monthly_income_aed: salary,
          remarks,
          notes: `Converted from Cold Calling batch "${existing.list_name || 'Outbound'}" (#${existing.id})`,
        },
        // The lead goes to whoever has the number, also when somebody else saves it.
        { user: actor, system: true },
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

      addReport(actor, existing, 'converted', remarks, null)

      return {
        alreadyConverted: false,
        permanentRef,
        leadId: Number(lead.id),
        lead,
        coldCall: rowToColdCallApi(updated, todayDubai),
      }
    })

    if (outcome.lead && Number(outcome.lead.owner_id) !== Number(actor.id)) leadGiven(outcome.lead, null, actor)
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

    if (existing.list_id != null && !givesNumbers(actor)) throw forbidden('Numbers of a calling list are removed by a manager')
    const canDelete =
      mayWork(actor, existing) &&
      (givesNumbers(actor) || Number(existing.created_by) === Number(actor.id) || Number(existing.assigned_to) === Number(actor.id))
    if (!canDelete) {
      throw forbidden('Only the person who has this number, a manager, HR, the office admin or an Owner can delete it')
    }

    const now = nowIso()
    q.run(`UPDATE cold_calls SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?`, now, actor.id, now, id)
    return { ok: true, id }
  })
}
