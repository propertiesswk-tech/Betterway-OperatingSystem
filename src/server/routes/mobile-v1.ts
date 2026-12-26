import crypto from 'node:crypto'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import QRCode from 'qrcode'
import { extractProxyClientIp } from '../app'
import { q } from '../db'
import { loadCaseLoginChildren } from '../domain/case-logins'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import {
  can,
  createRecord,
  filterCaseLoginsForActor,
  getDef,
  getRecord,
  listRecords,
  SYSTEM_CTX,
} from '../engine'
import { caseGroupEvent } from '../domain/case-groups'
import { alertStickyNote, alertTaskAssigned, alertTaskStatus, assertCanChangeTask } from '../domain/task-alerts'
import { assertCanAssignTask, assignableStaff } from '../domain/task-hierarchy'
import { callScope, hideCallWork } from '../domain/call-scope'
import { closeDay } from '../domain/day-sync'
import { importLegacyDayLog, logDailyWork, visibleStaff } from './staff-day'
import { endFieldVisit, pingFieldVisit, seesAllVisits, sosFieldVisit, startFieldVisit } from './field-gps'
import { storage } from '../integrations/storage'
import { pgPubSub } from '../lib/pg-pubsub'
import { staffPhotosById } from '../lib/staff-identity'
import { dubaiDateString, timingSafeStringEqual } from '../lib/website-security'
import { liveScope } from '../notify'
import { resolveRecord, taskFileCounts } from './record-files'
import { decryptSecret, hmacWithAppSecret, loadSettings } from '../settings'
import { bad, forbidden, fromCents, notFound, nowIso, nowLocal, safeJson, todayStr } from '../util'

function readKvJson<T>(key: string, fallback: T): T {
  const raw = q.val<string>(`SELECT value FROM settings WHERE key = ?`, key)
  if (!raw) return fallback
  return safeJson(raw, fallback) as T
}

function writeKvJson(key: string, val: unknown): void {
  q.run(
    `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    JSON.stringify(val),
    nowIso(),
  )
}
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import {
  CORE_DOCUMENT_CHECKLIST,
  findPipelineStageDef,
  isValidPipelineStageInput,
  normalizeBorrowerProfileForChecklist,
  normalizePipelineStageCode,
  PIPELINE_STAGES,
  STAGE_ORDER_MAP,
} from '../../shared/mortgage/workflow'
import { evaluateDubaiArrival, getDutyScheduleForDate, isWithinDubaiDutyHours } from '../../shared/uae-company-standards'
import {
  appendExternalWhatsAppMessage,
  getExternalWhatsAppThreadForUser,
  listExternalWhatsAppThreadsForUser,
} from './chat'
import { BW_COMPANY_ADDRESS } from '../../shared/corporate-footer'
import type { SessionUser } from '../auth'
import { body, idOf, logAudit, need, reqCtx } from './helpers'
import { logOutboundCall } from './pbx'

const DEFAULT_HQ_LAT = 25.2358
const DEFAULT_HQ_LNG = 55.3117
const DEFAULT_HQ_RADIUS_M = 600
const OFFICE_WIFI_SUBNET_PREFIX = '10.255.254.'

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

function formatDubaiHHMM(d = new Date()): string {
  try {
    return (
      d.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Dubai',
      }) + ' GST'
    )
  } catch {
    return nowIso().slice(11, 16) + ' GST'
  }
}

function maskPhone(raw: unknown): string {
  const s = String(raw || '').trim()
  if (!s) return ''
  const digits = s.replace(/\D/g, '')
  if (digits.length <= 4) return s
  return `••• ${digits.slice(-4)}`
}

function getHeadOfficeBranchConfig() {
  const row = q.get<Record<string, any>>(
    `SELECT * FROM branches WHERE deleted_at IS NULL AND COALESCE(active, 1) = 1 ORDER BY COALESCE(is_head_office, 0) DESC, id ASC LIMIT 1`,
  )
  const lat = Number(row?.gps_lat)
  const lng = Number(row?.gps_lng)
  const rad = Number(row?.geofence_radius_m)
  return {
    code: String(row?.code || 'HQ'),
    name: String(row?.name || 'Betterway Mortgages head office'),
    address: String(row?.address || BW_COMPANY_ADDRESS),
    wifi_ssid: String(row?.wifi_ssid || 'Betterway_Mortgage'),
    wifi_public_ips: String(row?.wifi_public_ips || ''),
    latitude: Number.isFinite(lat) && lat !== 0 ? lat : DEFAULT_HQ_LAT,
    longitude: Number.isFinite(lng) && lng !== 0 ? lng : DEFAULT_HQ_LNG,
    geofence_radius_m: Number.isFinite(rad) && rad >= 150 ? rad : DEFAULT_HQ_RADIUS_M,
    geofenceRadiusM: Number.isFinite(rad) && rad >= 150 ? rad : DEFAULT_HQ_RADIUS_M,
    geofence_lock_enabled: false,
  }
}

function isOfficeWifiConnection(req: FastifyRequest, localIpRaw?: unknown, branchPublicIps?: string): boolean {
  const clientIp = (extractProxyClientIp(req) || String(req.ip || '')).replace(/^::ffff:/i, '').trim()
  const allowedList = String(branchPublicIps || '')
    .split(/[\s,;]+/)
    .map(s => s.trim())
    .filter(Boolean)
  // With the office's internet address on file, only that address counts: a phone can claim any Wi-Fi address.
  if (allowedList.length) return allowedList.includes(clientIp)
  return clientIp.startsWith(OFFICE_WIFI_SUBNET_PREFIX) || String(localIpRaw || '').trim().startsWith(OFFICE_WIFI_SUBNET_PREFIX)
}

export function resolveOrEnsureEmployeeForUser(user: {
  id: number
  name: string
  email: string
  emp_code?: string | null
  designation?: string | null
}): { id: number; emp_no: string; name: string } {
  const byUser = q.get<{ id: number; emp_no: string; name: string }>(
    `SELECT id, COALESCE(emp_no, '') AS emp_no, name FROM employees WHERE user_id = ? AND deleted_at IS NULL LIMIT 1`,
    user.id,
  )
  if (byUser) return byUser

  const emailLower = String(user.email || '').trim().toLowerCase()
  const empCodeUpper = String(user.emp_code || '').trim().toUpperCase()
  const matched = q.get<{ id: number; emp_no: string; name: string }>(
    `SELECT id, COALESCE(emp_no, '') AS emp_no, name
     FROM employees
     WHERE deleted_at IS NULL
       AND (
         (? <> '' AND lower(COALESCE(email, '')) = ?)
         OR (? <> '' AND upper(COALESCE(emp_no, '')) = ?)
       )
     ORDER BY id ASC LIMIT 1`,
    emailLower,
    emailLower,
    empCodeUpper,
    empCodeUpper,
  )
  if (matched) {
    q.run(`UPDATE employees SET user_id = ?, updated_at = ? WHERE id = ?`, user.id, nowIso(), matched.id)
    return matched
  }

  const created = createRecord(
    getDef('employees'),
    {
      name: user.name || emailLower.split('@')[0] || 'Betterway Staff',
      user_id: user.id,
      email: emailLower || undefined,
      designation: user.designation || 'Mortgage Advisory',
      status: 'Active',
      join_date: todayStr(),
    },
    SYSTEM_CTX,
  )
  return {
    id: Number(created.id),
    emp_no: String(created.emp_no || user.emp_code || `BW-${created.id}`),
    name: String(created.name || user.name),
  }
}

interface StageEvidenceEntry {
  from: string
  to: string
  evidence: string
  actorId?: string
  actorName: string
  at: string
  slaHours?: number
}

function readCaseStageEvidenceLog(caseId: number): StageEvidenceEntry[] {
  const raw = readKvJson<unknown>(`case_stage_log:${caseId}`, [])
  if (Array.isArray(raw)) return raw as StageEvidenceEntry[]
  return []
}

function appendCaseStageEvidenceLog(caseId: number, entry: StageEvidenceEntry): StageEvidenceEntry[] {
  const prev = readCaseStageEvidenceLog(caseId)
  const next = [...prev.slice(-99), entry]
  writeKvJson(`case_stage_log:${caseId}`, next)
  return next
}

export function normalizeMortgageCaseDto(rawCase: Record<string, any>): Record<string, any> {
  const idNum = Number(rawCase.id)
  const idStr = String(rawCase.id)
  const stageCode = normalizePipelineStageCode(rawCase.stage_code || rawCase.stage)
  const stageDef = findPipelineStageDef(stageCode)
  const labels = (rawCase._labels && typeof rawCase._labels === 'object' ? rawCase._labels : {}) as Record<string, string>

  // Resolve borrower contact fields from linked party or lead when available
  let phone = String(rawCase.borrower_phone || '')
  let email = String(rawCase.borrower_email || '')
  let nationality = String(rawCase.nationality || '')
  if ((!phone || !email) && rawCase.party_id) {
    const party = q.get<{ phone: string | null; email: string | null }>(
      `SELECT phone, email FROM parties WHERE id = ? AND deleted_at IS NULL`,
      Number(rawCase.party_id),
    )
    if (party) {
      if (!phone && party.phone) phone = party.phone
      if (!email && party.email) email = party.email
    }
  }
  // The case's own income, else what the client declared on the enquiry (stored in fils), so the
  // phone's case screen and its Eligibility button start from the client's real income.
  const caseIncome = Number(rawCase.assessed_income_aed) > 0 ? Number(rawCase.assessed_income_aed) : Number(rawCase.monthly_income_aed) || 0
  let leadIncome = 0
  if ((!phone || !email || !caseIncome) && rawCase.lead_id) {
    const lead = q.get<{ phone: string | null; email: string | null; target_community: string | null; monthly_income_aed: number | null }>(
      `SELECT phone, email, target_community, monthly_income_aed FROM leads WHERE id = ? AND deleted_at IS NULL`,
      Number(rawCase.lead_id),
    )
    if (lead) {
      if (!phone && lead.phone) phone = lead.phone
      if (!email && lead.email) email = lead.email
      leadIncome = fromCents(lead.monthly_income_aed)
    }
  }

  let communityName = String(rawCase.community || labels.community_id || '')
  let emirateName = String(rawCase.emirate || 'Dubai')
  if (!communityName && rawCase.community_id) {
    const comm = q.get<{ name: string | null; emirate: string | null }>(
      `SELECT name, emirate FROM communities WHERE id = ?`,
      Number(rawCase.community_id),
    )
    if (comm) {
      communityName = comm.name || ''
      if (comm.emirate) emirateName = comm.emirate
    }
  }

  const propPrice = Number(rawCase.property_value_aed ?? rawCase.property_price_aed ?? 0) || 0
  const loanAmt = Number(rawCase.loan_amount_aed ?? rawCase.requested_loan_aed ?? 0) || 0
  const incomeAmt = caseIncome > 0 ? caseIncome : leadIncome
  const computedLtv = propPrice > 0 && loanAmt > 0 ? Math.round((loanAmt / propPrice) * 10000) / 100 : 0
  const ltvPct = Number(rawCase.ltv_pct || computedLtv) || 0
  const dbrPct = Number(rawCase.dbr_pct || 0) || 0
  const caseCode = String(rawCase.case_no || rawCase.permanent_ref || rawCase.case_code || `BW-CASE-${idStr}`)
  const profileRaw = String(rawCase.employment_profile || rawCase.borrower_profile || 'salaried')

  const bankSubs = q
    .all<Record<string, any>>(
      `SELECT id, bank_name, status, rate_pct, loan_amount_aed, bank_portal_ref
       FROM bank_submissions
       WHERE mortgage_case_id = ? AND deleted_at IS NULL
       ORDER BY id DESC LIMIT 12`,
      idNum,
    )
    .map(bs => ({
      id: String(bs.id),
      bank_name: bs.bank_name || 'Partner Bank',
      status: bs.status || 'Prepared',
      rate_pct: bs.rate_pct ?? null,
      loan_amount_aed: fromCents(Number(bs.loan_amount_aed || 0)),
      bank_portal_ref: bs.bank_portal_ref || null,
    }))

  const uploadedDocs = q.all<{ id: number; file_name: string; category: string | null }>(
    `SELECT id, file_name, category FROM attachments WHERE link_entity = 'mortgage_cases' AND link_id = ? AND deleted_at IS NULL ORDER BY id DESC`,
    idNum,
  )
  const loginRow = q.get<{ id: number }>(
    `SELECT id FROM case_logins
     WHERE deleted_at IS NULL AND (upper(COALESCE(ref_id, '')) = ? OR upper(COALESCE(permanent_ref, '')) = ?)
     ORDER BY id DESC LIMIT 1`,
    caseCode.toUpperCase(),
    caseCode.toUpperCase(),
  )
  const loginDocs: Array<Record<string, any>> = loginRow ? (loadCaseLoginChildren(loginRow.id).docs ?? []) : []

  const normProfile = normalizeBorrowerProfileForChecklist(profileRaw)
  const checklist = CORE_DOCUMENT_CHECKLIST.filter(d => d.profiles.includes(normProfile))
  const caseDocuments = checklist.map((reqDoc, idx) => {
    const lowerReq = reqDoc.name.toLowerCase()
    const matchedLogin = loginDocs.find(ld =>
      String(ld.name || ld.doc_name || ld.label || '')
        .toLowerCase()
        .includes(lowerReq.slice(0, 14)),
    )
    const matchedAtt = uploadedDocs.find(ud =>
      `${ud.file_name} ${ud.category || ''}`.toLowerCase().includes(reqDoc.category.toLowerCase()),
    )
    const status = matchedLogin?.status || (matchedAtt ? 'Received' : stageDef.order >= 5 && reqDoc.mandatory ? 'Verified' : 'Pending')
    return {
      id: `${idStr}-doc-${idx + 1}`,
      doc_name: reqDoc.name,
      category: reqDoc.category,
      status,
      mandatory: reqDoc.mandatory,
    }
  })

  if (!nationality) nationality = rawCase.residency === 'uae_national' ? 'UAE' : 'UAE Resident'

  return {
    ...rawCase,
    id: idStr,
    numeric_id: idNum,
    case_code: caseCode,
    case_no: caseCode,
    permanent_ref: String(rawCase.permanent_ref || caseCode),
    borrower_name: String(rawCase.client_name || rawCase.borrower_name || 'Mortgage Applicant'),
    client_name: String(rawCase.client_name || rawCase.borrower_name || 'Mortgage Applicant'),
    borrower_phone: phone,
    borrower_email: email,
    nationality,
    residency_status: String(rawCase.residency || 'expat_resident'),
    borrower_profile: profileRaw,
    mortgage_type: String(rawCase.transaction_type || rawCase.mortgage_type || 'Resale Purchase (Secondary)'),
    stage: stageCode,
    stage_code: stageCode,
    stage_order: stageDef.order,
    stage_label: stageDef.label,
    sla_hours: stageDef.slaHours,
    owner_desk: stageDef.ownerDesk,
    emirate: emirateName,
    community: communityName || 'Dubai',
    project_name: String(rawCase.project_name || labels.apl_project_id || ''),
    developer: String(rawCase.developer || ''),
    property_price_aed: propPrice,
    property_value_aed: propPrice,
    requested_loan_aed: loanAmt,
    loan_amount_aed: loanAmt,
    monthly_income_aed: incomeAmt,
    assessed_income_aed: incomeAmt,
    ltv_pct: ltvPct,
    dbr_pct: dbrPct,
    advisor_id: String(rawCase.advisor_id ?? rawCase.created_by ?? ''),
    next_action: stageDef.requiredEvidence,
    updated_at: String(rawCase.updated_at || rawCase.created_at || nowIso()),
    created_at: String(rawCase.created_at || nowIso()),
    stage_evidence_log: readCaseStageEvidenceLog(idNum),
    bank_submissions: bankSubs,
    case_documents: caseDocuments,
  }
}

export function normalizeLeadDto(rawLead: Record<string, any>): Record<string, any> {
  const idStr = String(rawLead.id)
  const ref = String(rawLead.permanent_ref || rawLead.lead_no || `BW-LEAD-${idStr}`)
  const phone = String(rawLead.phone || rawLead.contact_phone || '')
  const propPrice = Number(rawLead.property_value_aed ?? rawLead.est_value ?? 0) || 0
  const createdIso = String(rawLead.created_at || nowIso())
  return {
    ...rawLead,
    id: idStr,
    reference_code: ref,
    lead_no: ref,
    permanent_ref: ref,
    contact_name: String(rawLead.company || rawLead.contact_name || 'Mortgage Enquiry'),
    contact_phone: phone,
    contact_phone_masked: maskPhone(phone),
    source_channel: String(rawLead.source || 'Website'),
    status: String(rawLead.status || 'New'),
    property_price_aed: propPrice,
    received_date_dubai: createdIso.slice(0, 10),
    assigned_to: rawLead.owner_id ? String(rawLead.owner_id) : null,
    created_at: createdIso,
  }
}

function normalizeTaskDto(t: Record<string, any>, userNameById: Map<number, string>, fileCounts?: Map<number, number>): Record<string, any> {
  const assigneeId = t.assignee_id ? Number(t.assignee_id) : null
  const creatorId = t.created_by ? Number(t.created_by) : null
  return {
    ...t,
    id: String(t.id),
    title: String(t.title || 'Task'),
    description: String(t.description || t.notes || ''),
    priority: (t.priority || 'Normal') as string,
    status: (t.status || 'Todo') as string,
    due_date: String(t.due_date || todayStr()),
    dueDate: String(t.due_date || todayStr()),
    assigned_to: assigneeId ? String(assigneeId) : '',
    created_by: creatorId ? String(creatorId) : '',
    fromId: creatorId ? String(creatorId) : undefined,
    fromName: creatorId ? userNameById.get(creatorId) : undefined,
    toId: assigneeId ? String(assigneeId) : undefined,
    toName: assigneeId ? userNameById.get(assigneeId) : undefined,
    case_id: t.link_entity === 'mortgage_cases' && t.link_id ? String(t.link_id) : null,
    group_id: t.link_entity === 'case_groups' && t.link_id ? String(t.link_id) : null,
    group_title: t.link_entity === 'case_groups' ? String(t.link_label || '') : '',
    completed_at: t.status === 'Done' ? t.updated_at || nowIso() : null,
    attachmentCount: fileCounts?.get(Number(t.id)) ?? 0,
  }
}

function ensureChannelThread(channelKey: string, actorUserId: number): number {
  const clean = String(channelKey || 'general').trim()
  const existing = q.get<{ id: number }>(`SELECT id FROM chat_threads WHERE system_key = ? LIMIT 1`, clean)
  if (existing) {
    q.run(
      `INSERT INTO chat_members(thread_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING`,
      existing.id,
      actorUserId,
      nowIso(),
    )
    return existing.id
  }

  const dmMatch = /^dm:(\d+):(\d+)$/.exec(clean)
  const now = nowIso()
  if (dmMatch) {
    const u1 = Number(dmMatch[1])
    const u2 = Number(dmMatch[2])
    const existingDm = q.get<{ id: number }>(
      `SELECT t.id
       FROM chat_threads t
       INNER JOIN chat_members m1 ON m1.thread_id = t.id AND m1.user_id = ?
       INNER JOIN chat_members m2 ON m2.thread_id = t.id AND m2.user_id = ?
       WHERE t.kind = 'dm' AND (SELECT COUNT(*) FROM chat_members cm WHERE cm.thread_id = t.id) = 2
       ORDER BY t.id ASC LIMIT 1`,
      u1,
      u2,
    )
    if (existingDm) {
      q.run(`UPDATE chat_threads SET system_key = COALESCE(system_key, ?) WHERE id = ?`, clean, existingDm.id)
      return existingDm.id
    }
    const peerId = u1 === actorUserId ? u2 : u1
    const peerName = q.val<string>(`SELECT name FROM users WHERE id = ?`, peerId) || 'Direct Chat'
    const tid = q.insert(
      `INSERT INTO chat_threads(title, kind, description, system_key, created_by, created_at) VALUES (?, 'dm', '', ?, ?, ?)`,
      peerName,
      clean,
      actorUserId,
      now,
    )
    for (const uid of new Set([u1, u2])) {
      if (uid > 0) {
        q.run(
          `INSERT INTO chat_members(thread_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING`,
          tid,
          uid,
          now,
        )
      }
    }
    return tid
  }

  const labelMap: Record<string, string> = {
    general: 'General Desk',
    'urgent-alerts': 'Urgent Alerts & SOS',
    'bank-desk': 'Bank RM Updates',
    'pre-approvals': 'Pre-Approvals Desk',
    progression: 'Valuations & FOL',
    disbursals: 'Disbursals & Payouts',
    'attendance-checkin': 'Attendance & Duty Log',
    'owners-private': 'Owners Private',
  }
  const tid = q.insert(
    `INSERT INTO chat_threads(title, kind, description, system_key, created_by, created_at) VALUES (?, 'channel', '', ?, ?, ?)`,
    labelMap[clean] || clean,
    clean,
    actorUserId,
    now,
  )
  const staffIds =
    clean === 'owners-private'
      ? q
          .all<{ id: number }>(
            `SELECT u.id FROM users u LEFT JOIN roles r ON r.id = u.role_id
             WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL AND lower(COALESCE(r.name, '')) LIKE '%owner%'`,
          )
          .map(r => r.id)
      : q
          .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)
          .map(r => r.id)
  for (const uid of new Set([actorUserId, ...staffIds])) {
    q.run(
      `INSERT INTO chat_members(thread_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING`,
      tid,
      uid,
      now,
    )
  }
  return tid
}

const typingMemory = new Map<string, Map<number, { name: string; expiresAt: number }>>()

const BADGE_SCANNERS = new Set(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'OPERATIONS_MANAGER'])

/** The person a scanned staff badge belongs to. Badges are signed, valid for one day, and read by reception only. */
function badgeHolder(scanner: SessionUser, code: string): SessionUser {
  if (!isOwnerBwUser(scanner) && !BADGE_SCANNERS.has(String(resolveBwRole(scanner)))) {
    throw forbidden('Show your badge at reception. The Office Admin or HR scans it.')
  }
  const [, empCode = '', day = '', sig = ''] = code.split(':')
  const holder = q.get<SessionUser>(
    `SELECT u.* FROM users u LEFT JOIN employees e ON e.user_id = u.id AND e.deleted_at IS NULL
     WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL AND (upper(e.emp_no) = ? OR upper(u.emp_code) = ?) ORDER BY u.id LIMIT 1`,
    empCode.toUpperCase(),
    empCode.toUpperCase(),
  )
  if (!holder || day !== dubaiDateString(new Date())) throw bad('This badge has expired. Ask the person to open today’s badge.')
  const expected = hmacWithAppSecret(`bw_badge:${holder.id}:${empCode}:${day}`).slice(0, 20)
  if (!timingSafeStringEqual(sig, expected)) throw bad('This badge is not valid. Ask the person to open today’s badge.')
  return holder
}

export interface AttendancePunch {
  action?: 'wifi_checkin' | 'gps_checkin' | 'remote_checkin' | 'checkout' | 'daily_close' | string
  qrToken?: string
  localIp?: string
  latitude?: number
  longitude?: number
  lat?: number
  lng?: number
  checkin_mode?: string
  notes?: string
  callsMade?: number
  enquiriesLogged?: number
  casesProgressed?: number
  summaryToday?: string
  planTomorrow?: string
}

/** Records a check-in, a check-out or the daily close. Used by the phone app and by the reception screen. */
export async function recordAttendance(req: FastifyRequest, reply: FastifyReply, b: AttendancePunch) {
  const me = req.user!
  if (me.party_id) throw forbidden('Staff only')
  if (!b.action && !b.qrToken) throw bad('Choose how you are checking in, or scan the reception code.')
  // A badge is shown by one person and scanned by reception, so the attendance belongs to the badge, not to the scanner.
  const badge = /^BW-BADGE:/i.test(String(b.qrToken ?? '').trim()) ? badgeHolder(me, String(b.qrToken).trim()) : null
  const user = badge ?? me
  const emp = resolveOrEnsureEmployeeForUser(user)
  const nowDate = new Date()
  const now = nowIso()
  const localStamp = nowLocal(nowDate)
  const workDate = dubaiDateString(nowDate)
  const dubaiTimeStr = formatDubaiHHMM(nowDate)
  const dutySettings = loadSettings()
  const schedule = getDutyScheduleForDate(nowDate, dutySettings)
  const arrival = evaluateDubaiArrival(nowDate, dutySettings)
  const withinHours = isWithinDubaiDutyHours(nowDate, dutySettings)
  const branch = getHeadOfficeBranchConfig()
  const clientIp = extractProxyClientIp(req) || String(req.ip || '127.0.0.1')

  // Action A: Daily Close Summary
  if (b.action === 'daily_close') {
    // What the system recorded today stands where the person left the number empty; what they typed is kept.
    const known = closeDay(user, workDate)
    const payload = {
      userId: user.id,
      userName: user.name,
      workDate,
      submittedAt: now,
      callsMade: Number(b.callsMade || known?.calls || 0),
      enquiriesLogged: Number(b.enquiriesLogged || known?.enquiries || 0),
      casesProgressed: Number(b.casesProgressed || known?.casesProgressed || 0),
      summaryToday: String(b.summaryToday || '').trim().slice(0, 2000),
      planTomorrow: String(b.planTomorrow || '').trim().slice(0, 2000),
    }
    writeKvJson(`daily_close:${workDate}:${user.id}`, payload)
    // Once more, so the report carries what was just written.
    closeDay(user, workDate)
    q.run(
      `UPDATE attendance SET daily_report_verified = 1, updated_at = ? WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL`,
      now,
      emp.id,
      workDate,
    )
    return {
      ok: true,
      eventKind: 'DAILY_CLOSE',
      dubaiTimeStr,
      lateMinutes: 0,
      schedule,
    }
  }

  const attRow = q.get<Record<string, any>>(
    `SELECT * FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
    emp.id,
    workDate,
  )

  // Action B: Check Out
  if (b.action === 'checkout') {
    let attendanceId = attRow?.id as number | undefined
    if (attRow) {
      q.run(`UPDATE attendance SET check_out = ?, updated_at = ? WHERE id = ?`, localStamp, now, attRow.id)
    } else {
      const created = createRecord(
        getDef('attendance'),
        {
          employee_id: emp.id,
          att_date: workDate,
          check_out: localStamp,
          status: 'Present',
          checkin_mode: 'Office Reception QR',
          note: `Mobile check-out · ${schedule.shiftName}`,
        },
        { ...reqCtx(req), system: true },
      )
      attendanceId = Number(created.id)
    }

    createRecord(
      getDef('attendance_events'),
      {
        employee_id: emp.id,
        user_id: user.id,
        work_date: workDate,
        shift_name: schedule.shiftName,
        grace_minutes: schedule.graceMinutes,
        terminal_type: 'Office Reception QR',
        qr_token_ref: `CHECK_OUT:${user.id}:${Date.now()}`,
        check_in_at: attRow?.check_in || null,
        check_out_at: now,
        duty_status: 'On Duty',
        late_minutes: 0,
        client_ip: clientIp,
        notes: `Checked out at ${dubaiTimeStr}`,
      },
      SYSTEM_CTX,
    )
    closeDay(user, workDate)

    return {
      ok: true,
      eventKind: 'CHECK_OUT',
      dubaiTimeStr,
      lateMinutes: 0,
      attendanceId,
      schedule,
    }
  }

  // Action C: Validate QR Token when scanned (Rotating Kiosk QR, Printed Wall Poster URL, or Staff Badge)
  const lat = b.latitude ?? b.lat
  const lng = b.longitude ?? b.lng
  const hasCoords = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
  const distMeters = hasCoords
    ? haversineMeters(Number(lat), Number(lng), branch.latitude, branch.longitude)
    : null
  const wifiOk = isOfficeWifiConnection(req, b.localIp, branch.wifi_public_ips)

  const farAway =
    !wifiOk && distMeters !== null && distMeters > branch.geofenceRadiusM + 200
      ? `You are about ${distMeters >= 1000 ? `${(distMeters / 1000).toFixed(1)} km` : `${distMeters} m`} from the office. Join the ${branch.wifi_ssid} Wi-Fi, come to reception, or check in for field duty.`
      : ''
  let where = ''
  let checkinMode: 'Office Reception QR' | 'Hikvision Biometric' | 'Field Visit Live GPS' | 'Manager Override' =
    'Office Reception QR'
  let terminalType: 'Office Reception QR' | 'Hikvision Biometric' | 'Live GPS Field Check-In' | 'Manager Correction' =
    'Office Reception QR'
  let qrRef = `CHECK_IN:${user.id}:${Date.now()}`

  if (b.qrToken) {
    const rawQr = String(b.qrToken).trim()
    const dotParts = rawQr.split('.')
    const isPosterUrl =
      /\/reception-qr(?:[/?#]|$)/i.test(rawQr) || /^BW-POSTER:/i.test(rawQr)
    const isBadgeQr = /^BW-BADGE:/i.test(rawQr)

    if (dotParts.length === 3 && /^\d+$/.test(dotParts[0]!)) {
      const [bucketStr, nonce, sig] = dotParts as [string, string, string]
      const bucket = Number(bucketStr)
      const currentBucket = Math.floor(Date.now() / 20_000)
      if (!Number.isInteger(bucket) || Math.abs(currentBucket - bucket) > 3) {
        throw bad('This code has expired. Scan the code on the reception screen again.')
      }
      const expected = hmacWithAppSecret(`rec_qr:${bucket}:${nonce}`).slice(0, 24)
      if (!timingSafeStringEqual(sig, expected)) {
        throw bad('This is not a valid reception code. Scan the reception screen again.')
      }
      if (farAway) throw bad(farAway)
      const nonceHash = crypto.createHash('sha256').update(`${user.id}:${nonce}`).digest('hex')
      const used = q.get(`SELECT nonce_hash FROM qr_used_nonces WHERE nonce_hash = ?`, nonceHash)
      if (!used) {
        q.run(
          `INSERT INTO qr_used_nonces(nonce_hash, user_id, window_id, used_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
          nonceHash,
          user.id,
          bucket,
          now,
          new Date(Date.now() + 180_000).toISOString(),
        )
      }
      qrRef = `CHECK_IN:KIOSK_QR:${bucket}`
    } else if (isPosterUrl) {
      // The printed poster never changes, so the phone must also show that it is at the office.
      if (farAway) throw bad(farAway)
      if (!wifiOk && distMeters === null) throw bad(`Turn on location, or join the ${branch.wifi_ssid} Wi-Fi, then scan the poster again.`)
      qrRef = `CHECK_IN:WALL_POSTER:${Date.now()}`
    } else if (isBadgeQr) {
      qrRef = `CHECK_IN:STAFF_BADGE:${Date.now()}`
      where = `Badge scanned at reception by ${me.name}`
    } else {
      throw bad('This is not a Betterway reception code. Scan the reception screen or the wall poster.')
    }
  } else if (b.action === 'gps_checkin' || b.action === 'remote_checkin') {
    if (b.action === 'gps_checkin' && distMeters === null) throw bad('Turn on location to check in at the office, or check in for field duty.')
    if (distMeters === null || distMeters > branch.geofenceRadiusM) {
      where = distMeters === null ? 'Away from the office, location not shared' : `Away from the office (${distMeters >= 1000 ? `${(distMeters / 1000).toFixed(1)} km` : `${distMeters} m`})`
    }
    checkinMode = 'Field Visit Live GPS'
    terminalType = 'Live GPS Field Check-In'
    qrRef = `CHECK_IN:GPS:${Date.now()}`
  } else if (b.action === 'wifi_checkin') {
    if (!wifiOk) throw bad(`Join the ${branch.wifi_ssid} Wi-Fi to check in this way, or scan the reception code.`)
    qrRef = `CHECK_IN:WIFI:${b.localIp || clientIp}:${Date.now()}`
  } else {
    throw bad('Choose how you are checking in, or scan the reception code.')
  }

  // Only the first check-in of the day counts for being late; somebody who comes back from a visit is not late again.
  const first = attRow?.check_in
    ? q.get<{ late_minutes: number }>(`SELECT late_minutes FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL ORDER BY id LIMIT 1`, emp.id, workDate)
    : undefined
  const lateMinutes = attRow?.check_in ? (attRow.status === 'Late' ? Number(first?.late_minutes ?? 0) : 0) : arrival.lateMinutes
  // The same scan sent twice (a slow line, two taps, two phones at reception) is one check-in.
  const last = q.get<{ check_in_at: string | null; check_out_at: string | null }>(
    `SELECT check_in_at, check_out_at FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
    emp.id,
    workDate,
  )
  const again = Boolean(attRow?.check_in && last?.check_in_at && !last.check_out_at && nowDate.getTime() - Date.parse(last.check_in_at) < 60_000)
  let rec: Record<string, any>
  if (attRow) {
    if (!attRow.check_in) {
      q.run(`UPDATE attendance SET check_in = ?, updated_at = ? WHERE id = ?`, localStamp, now, attRow.id)
    }
    rec = q.get<Record<string, any>>(`SELECT * FROM attendance WHERE id = ?`, attRow.id) ?? attRow
  } else {
    rec = createRecord(
      getDef('attendance'),
      {
        employee_id: emp.id,
        att_date: workDate,
        check_in: localStamp,
        checkin_mode: checkinMode,
        status: arrival.isLate ? 'Late' : 'Present',
        note: [b.notes || `${schedule.shiftName} (${schedule.display})`, where].filter(Boolean).join(' · ').slice(0, 500),
      },
      { ...reqCtx(req), system: true },
    )
  }

  if (!again)
    createRecord(
    getDef('attendance_events'),
    {
      employee_id: emp.id,
      user_id: user.id,
      work_date: workDate,
      shift_name: schedule.shiftName,
      grace_minutes: schedule.graceMinutes,
      terminal_type: terminalType,
      qr_token_ref: qrRef,
      check_in_at: now,
      duty_status: !attRow?.check_in && arrival.isLate ? 'Late Arrival' : 'On Duty',
      late_minutes: attRow?.check_in ? 0 : arrival.lateMinutes,
      gps_lat: hasCoords ? String(lat) : undefined,
      gps_lng: hasCoords ? String(lng) : undefined,
      client_ip: b.localIp || clientIp,
      notes: [b.notes || `Checked in at ${dubaiTimeStr} · ${schedule.display}`, where].filter(Boolean).join(' · '),
    },
    SYSTEM_CTX,
  )

  reply.code(attRow ? 200 : 201)
  return {
    ok: true,
    eventKind: 'CHECK_IN',
    personName: user.name,
    dubaiTimeStr,
    lateMinutes,
    isWithinWorkHours: withinHours,
    wifiVerified: wifiOk,
    distanceMeters: distMeters,
    attendance: rec,
    schedule,
  }
}

export const mobileV1Routes: FastifyPluginAsync = async app => {
  const loadUserNameMap = () => {
    const map = new Map<number, string>()
    for (const u of q.all<{ id: number; name: string }>(`SELECT id, name FROM users`)) {
      map.set(Number(u.id), u.name)
    }
    return map
  }

  const listScopedCases = (req: FastifyRequest) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    need(req, 'mortgage', 'view')
    const role = resolveBwRole(user)
    const isLeadership =
      isOwnerBwUser(user) ||
      role === 'OFFICE_ADMIN' ||
      role === 'TEAM_MANAGER' ||
      role === 'OPERATIONS_MANAGER'
    const res = listRecords(getDef('mortgage_cases'), { pageSize: 2000 }, reqCtx(req))
    const scoped = isLeadership
      ? res.rows
      : res.rows.filter(
          c =>
            Number(c.advisor_id) === Number(user.id) ||
            Number(c.team_manager_id) === Number(user.id) ||
            Number(c.ops_manager_id) === Number(user.id) ||
            Number(c.created_by) === Number(user.id),
        )
    return scoped.map(normalizeMortgageCaseDto)
  }

  // ---------------------------------------------------------------------------
  // 1. BOOTSTRAP & DASHBOARD
  // ---------------------------------------------------------------------------
  app.get('/api/v1/bootstrap', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff mobile companion is for Betterway staff only')
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
    const unreadNotifications =
      q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL`, user.id) ?? 0
    const openTasks =
      q.val<number>(
        `SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND COALESCE(status,'') <> 'Done'`,
        user.id,
      ) ?? 0
    return {
      ok: true,
      user,
      isOwner: isOwnerBwUser(user),
      eibor: snap.eibor,
      unreadNotifications,
      openTasks,
      // The photo of each colleague, by account number, for the round pictures in the app.
      photos: staffPhotosById(),
      serverTime: nowIso(),
    }
  })

  app.get('/api/v1/dashboard', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff mobile companion is for Betterway staff only')
    const today = todayStr()
    const cases = can(user, 'mortgage', 'view') ? listScopedCases(req).slice(0, 40) : []
    const rawLogins = q.all<any>(`SELECT * FROM case_logins WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 30`)
    const myLogins = filterCaseLoginsForActor(rawLogins, user)
    return {
      ok: true,
      today,
      cases,
      caseLoginsCount: myLogins.length,
    }
  })

  // ---------------------------------------------------------------------------
  // 2. 12-STAGE MORTGAGE PIPELINE & WORKFLOW ENGINE
  // ---------------------------------------------------------------------------
  app.get('/api/v1/cases', async req => {
    const cases = listScopedCases(req)
    return { ok: true, cases, stages: PIPELINE_STAGES }
  })

  app.get('/api/v1/pipeline/cases', async req => {
    const cases = listScopedCases(req)
    return { ok: true, cases, stages: PIPELINE_STAGES }
  })

  app.get('/api/pipeline/cases', async req => {
    const cases = listScopedCases(req)
    return { ok: true, cases, stages: PIPELINE_STAGES }
  })

  const handlePipelineStageAdvance = async (req: FastifyRequest) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    need(req, 'mortgage', 'edit')

    const caseId = idOf((req.params as { id: string }).id)
    const existing = q.get<Record<string, any>>(
      `SELECT * FROM mortgage_cases WHERE id = ? AND deleted_at IS NULL`,
      caseId,
    )
    if (!existing) throw notFound('Mortgage case not found')

    const role = resolveBwRole(user)
    const isLeadership =
      isOwnerBwUser(user) ||
      role === 'OFFICE_ADMIN' ||
      role === 'TEAM_MANAGER' ||
      role === 'OPERATIONS_MANAGER'
    if (
      !isLeadership &&
      Number(existing.advisor_id) !== Number(user.id) &&
      Number(existing.created_by) !== Number(user.id)
    ) {
      throw forbidden('You can only advance mortgage cases assigned to your desk')
    }

    const b = body<{
      nextStage?: string
      stage_code?: string
      stage?: string
      evidenceNote?: string
      evidence?: string
      note?: string
      exceptionApproved?: boolean
      declineReason?: string
    }>(req)

    const rawTarget = b.nextStage ?? b.stage_code ?? b.stage
    if (!isValidPipelineStageInput(rawTarget)) {
      throw bad(`Invalid pipeline stage code "${String(rawTarget ?? '')}"`)
    }

    const currentStage = normalizePipelineStageCode(existing.stage)
    const targetStage = normalizePipelineStageCode(rawTarget)
    const currentOrder = STAGE_ORDER_MAP[currentStage] ?? 1
    const targetOrder = STAGE_ORDER_MAP[targetStage] ?? 1
    const targetDef = findPipelineStageDef(targetStage)

    const evidenceText = String(b.evidenceNote ?? b.evidence ?? b.note ?? '').trim()
    if (targetOrder > currentOrder && evidenceText.length < 4) {
      throw bad(
        `Exit evidence is required to advance to ${targetDef.shortLabel} (Required: ${targetDef.requiredEvidence})`,
      )
    }
    if (targetOrder < currentOrder && evidenceText.length < 3) {
      throw bad('Provide a short reason note when returning a file to an earlier pipeline stage')
    }

    // CBUAE 50% Stressed DBR Compliance Guard when advancing past 02_ELIGIBILITY
    const dbrPct = Number(existing.dbr_pct || 0)
    if (
      currentOrder <= 2 &&
      targetOrder >= 3 &&
      dbrPct > 50 &&
      !b.exceptionApproved &&
      !/exception|override|co-borrower|liability settled/i.test(evidenceText)
    ) {
      throw bad(
        `CBUAE 50% DBR Cap Exceeded (${dbrPct.toFixed(1)}%). Reduce liabilities/loan amount or document a Credit Exception before advancing past Eligibility.`,
      )
    }

    const today = todayStr()
    const now = nowIso()
    let submittedDate = existing.submitted_date || null
    let preapprovalDate = existing.preapproval_date || null
    let valuationDate = existing.valuation_date || null
    let folDate = existing.fol_date || null
    let disbursedDate = existing.disbursed_date || null
    let bankStatus = existing.bank_status || 'Prepared'

    if (targetOrder >= 5 && !submittedDate) submittedDate = today
    if (targetOrder >= 6 && !preapprovalDate) preapprovalDate = today
    if (targetOrder >= 7 && !valuationDate) valuationDate = today
    if (targetOrder >= 8 && !folDate) folDate = today
    if (targetOrder >= 10 && !disbursedDate) disbursedDate = today

    if (targetStage === '05_SUBMIT') bankStatus = 'Emailed to Bank'
    else if (targetStage === '06_PRE_APPROVAL') bankStatus = 'Pre-Approved'
    else if (targetStage === '07_VALUATION') bankStatus = 'Valuation'
    else if (targetStage === '08_FOL') bankStatus = 'FOL Issued'
    else if (targetStage === '10_DISBURSAL' || targetStage === '11_COMMISSION' || targetStage === '12_CLIENT_CARE') {
      bankStatus = 'Disbursed'
    }

    q.run(
      `UPDATE mortgage_cases
       SET stage = ?,
           bank_status = ?,
           submitted_date = ?,
           preapproval_date = ?,
           valuation_date = ?,
           fol_date = ?,
           disbursed_date = ?,
           decline_reason = COALESCE(?, decline_reason),
           updated_at = ?,
           updated_by = ?
       WHERE id = ?`,
      targetStage,
      bankStatus,
      submittedDate,
      preapprovalDate,
      valuationDate,
      folDate,
      disbursedDate,
      b.declineReason ? String(b.declineReason).slice(0, 1000) : null,
      now,
      user.id,
      caseId,
    )

    const logNote = evidenceText || `Moved ${currentStage} -> ${targetStage}`
    appendCaseStageEvidenceLog(caseId, {
      from: currentStage,
      to: targetStage,
      evidence: logNote,
      actorId: String(user.id),
      actorName: user.name,
      at: now,
      slaHours: targetDef.slaHours,
    })

    q.insert(
      `INSERT INTO comments(entity, record_id, user_id, body, created_at) VALUES ('mortgage_cases', ?, ?, ?, ?)`,
      caseId,
      user.id,
      `[Stage ${currentStage} → ${targetStage}] ${logNote}`.slice(0, 3800),
      now,
    )

    // Keep linked Mortgage Applications & Partner Referrals synchronized with canonical stage
    const refCode = String(existing.permanent_ref || existing.case_no || '').trim().toUpperCase()
    if (refCode) {
      try {
        q.run(
          `UPDATE case_logins SET pipeline_stage = ?, updated_at = ? WHERE deleted_at IS NULL AND (upper(COALESCE(ref_id, '')) = ? OR upper(COALESCE(permanent_ref, '')) = ?)`,
          targetStage,
          now,
          refCode,
          refCode,
        )
      } catch {
        /* ignore if no case_logins match */
      }
    }
    try {
      q.run(
        `UPDATE partner_referrals SET pipeline_stage = ?, status = CASE WHEN ? = '10_DISBURSAL' THEN 'Disbursed' ELSE status END, updated_at = ? WHERE mortgage_case_id = ? AND deleted_at IS NULL`,
        targetStage,
        targetStage,
        now,
        caseId,
      )
    } catch {
      /* ignore */
    }

    logAudit(
      reqCtx(req),
      'mortgage_cases',
      caseId,
      'stage_advance',
      { stage: [currentStage, targetStage], evidence: logNote },
      refCode || String(caseId),
    )
    if (targetStage !== currentStage) caseGroupEvent([refCode], `The case is now at: ${targetDef.label}. ${logNote}`, user)

    const freshRecord = getRecord(getDef('mortgage_cases'), caseId, reqCtx(req))
    const dto = normalizeMortgageCaseDto(freshRecord)
    return {
      ok: true,
      case: dto,
      mortgageCase: dto,
      previousStage: currentStage,
      stage: targetStage,
    }
  }

  app.post('/api/v1/pipeline/cases/:id/advance', handlePipelineStageAdvance)
  app.post('/api/pipeline/cases/:id/advance', handlePipelineStageAdvance)

  app.post('/api/pipeline/leads/:id/convert', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    need(req, 'mortgage', 'create')
    const leadId = idOf((req.params as { id: string }).id)
    const leadRec = getRecord(getDef('leads'), leadId, reqCtx(req))
    if (!leadRec) throw notFound('Lead not found')

    const existingCase = q.get<{ id: number }>(
      `SELECT id FROM mortgage_cases WHERE lead_id = ? AND deleted_at IS NULL LIMIT 1`,
      leadId,
    )
    if (existingCase) {
      const dto = normalizeMortgageCaseDto(getRecord(getDef('mortgage_cases'), existingCase.id, reqCtx(req)))
      return { ok: true, deduplicated: true, case: dto, mortgageCase: dto }
    }

    const propVal = Number(leadRec.property_value_aed || leadRec.est_value || 1_500_000) || 1_500_000
    const loanVal = Number(leadRec.est_value || Math.round(propVal * 0.8)) || Math.round(propVal * 0.8)
    const created = createRecord(
      getDef('mortgage_cases'),
      {
        lead_id: leadId,
        permanent_ref: leadRec.permanent_ref || leadRec.lead_no,
        client_name: leadRec.company || leadRec.contact_name || 'Mortgage Applicant',
        co_borrower_name: leadRec.contact_name || undefined,
        advisor_id: leadRec.owner_id || user.id,
        residency: leadRec.residency || 'expat_resident',
        employment_profile: leadRec.employment_type || 'salaried',
        property_value_aed: propVal,
        loan_amount_aed: loanVal,
        assessed_income_aed: Number(leadRec.monthly_income_aed || 0) || undefined,
        stage: '01_ENQUIRY',
      },
      reqCtx(req),
    )

    q.run(`UPDATE leads SET status = 'Converted', updated_at = ? WHERE id = ?`, nowIso(), leadId)
    const dto = normalizeMortgageCaseDto(created)
    reply.code(201)
    return { ok: true, case: dto, mortgageCase: dto }
  })

  // ---------------------------------------------------------------------------
  // 3. LEADS & TASKS
  // ---------------------------------------------------------------------------
  app.get('/api/v1/leads', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    need(req, 'crm', 'view')
    // Only their own and the ones given to them, unless the person sees every lead (ownRowsClause).
    const names = loadUserNameMap()
    const leads = listRecords(getDef('leads'), { pageSize: 150 }, reqCtx(req)).rows.map((r): Record<string, any> => ({ ...normalizeLeadDto(r), assigned_to_name: names.get(Number(r.owner_id)) ?? null }))
    const today = todayStr()
    const todayCount = leads.filter(l => String(l.received_date_dubai) === today).length
    return { ok: true, leads, todayCount }
  })

  app.get('/api/v1/tasks', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const names = loadUserNameMap()
    const qScope = String((req.query as any)?.scope || '')
    const isSup = isOwnerBwUser(user) || ['TEAM_MANAGER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN', 'HR_MANAGER'].includes(resolveBwRole(user) || '')
    // HR follows up everyone except the Owners and the office admin.
    const staff = resolveBwRole(user) === 'HR_MANAGER' && !isOwnerBwUser(user) ? visibleStaff(user).map(p => Number(p.id)) : null
    const followed = staff ? `AND (assignee_id IS NULL OR created_by = ? OR assignee_id IN (${staff.map(() => '?').join(', ')}))` : ''
    const rows =
      qScope === 'team' && isSup
        ? q.all<any>(
            `SELECT * FROM tasks WHERE deleted_at IS NULL ${followed} ORDER BY COALESCE(due_date,'9999-12-31') ASC, id DESC LIMIT 150`,
            ...(staff ? [user.id, ...staff] : []),
          )
        : q.all<any>(
            `SELECT * FROM tasks WHERE deleted_at IS NULL AND (assignee_id = ? OR created_by = ?) ORDER BY COALESCE(due_date,'9999-12-31') ASC, id DESC LIMIT 120`,
            user.id,
            user.id,
          )
    const counts = taskFileCounts(rows.map(r => Number(r.id)))
    return { ok: true, tasks: rows.map(r => normalizeTaskDto(r, names, counts)) }
  })

  // One task, for its detail screen: whoever it is assigned to or from, managers and Owners.
  app.get('/api/v1/tasks/:id', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const ref = resolveRecord(user, 'task', (req.params as { id: string }).id)
    const row = q.get<any>(`SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL`, ref.linkId)
    if (!row) throw notFound('Task not found')
    return { ok: true, task: normalizeTaskDto(row, loadUserNameMap(), taskFileCounts([ref.linkId])) }
  })

  // People this user may give a task to: never the Owners, never anyone senior to them.
  app.get('/api/v1/tasks/assignees', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    return { ok: true, assignees: assignableStaff(user) }
  })

  app.post('/api/v1/tasks', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{
      title?: string
      description?: string
      priority?: string
      dueDate?: string
      due_date?: string
      assignedTo?: string | number
      assignee_id?: number
      caseId?: string | number
    }>(req)
    const title = String(b.title ?? '').trim()
    if (!title) throw bad('Task title is required')
    const assigneeId = Number(b.assignedTo ?? b.assignee_id ?? user.id) || user.id
    assertCanAssignTask(user, assigneeId)
    const caseId = b.caseId && Number(b.caseId) > 0 ? Number(b.caseId) : null
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO tasks(title, description, status, priority, due_date, assignee_id, link_entity, link_id, created_by, created_at, updated_at)
       VALUES (?, ?, 'Todo', ?, ?, ?, ?, ?, ?, ?, ?)`,
      title.slice(0, 200),
      String(b.description ?? '').slice(0, 4000) || null,
      b.priority || 'Normal',
      b.dueDate || b.due_date || todayStr(),
      assigneeId,
      caseId ? 'mortgage_cases' : null,
      caseId,
      user.id,
      now,
      now,
    )
    const names = loadUserNameMap()
    const row = q.get<any>(`SELECT * FROM tasks WHERE id = ?`, id)
    if (row) alertTaskAssigned(row, user)
    reply.code(201)
    return { ok: true, task: normalizeTaskDto(row, names) }
  })

  app.patch('/api/v1/tasks/:id', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const id = idOf((req.params as { id: string }).id)
    const before = assertCanChangeTask(id, user)
    const b = body<{ status?: string; priority?: string; title?: string; due_date?: string; dueDate?: string }>(req)
    q.run(
      `UPDATE tasks
       SET status = COALESCE(?, status),
           priority = COALESCE(?, priority),
           title = COALESCE(?, title),
           due_date = COALESCE(?, due_date),
           updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      b.status ?? null,
      b.priority ?? null,
      b.title ?? null,
      b.dueDate ?? b.due_date ?? null,
      nowIso(),
      id,
    )
    const names = loadUserNameMap()
    const row = q.get<any>(`SELECT * FROM tasks WHERE id = ?`, id)
    if (!row) throw notFound('Task not found')
    alertTaskStatus(row, before.status, user)
    return { ok: true, task: normalizeTaskDto(row, names) }
  })

  // ---------------------------------------------------------------------------
  // 4. ZERO-GLITCH ATTENDANCE CHECK-IN, CHECK-OUT, DAILY CLOSE & SIGNED QR BADGE
  // ---------------------------------------------------------------------------
  app.get('/api/v1/attendance/checkin', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const emp = resolveOrEnsureEmployeeForUser(user)
    const nowDate = new Date()
    const workDate = dubaiDateString(nowDate)
    const dutySettings = loadSettings()
    const schedule = getDutyScheduleForDate(nowDate, dutySettings)
    const branch = getHeadOfficeBranchConfig()
    const queryLocalIp = (req.query as any)?.localIp
    const onOfficeWifiIp = isOfficeWifiConnection(req, queryLocalIp, branch.wifi_public_ips)

    const attRow = q.get<Record<string, any>>(
      `SELECT * FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
      emp.id,
      workDate,
    )
    const rawEvents = q.all<Record<string, any>>(
      `SELECT * FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL ORDER BY id ASC`,
      emp.id,
      workDate,
    )

    const events = rawEvents.map(ev => {
      const ref = String(ev.qr_token_ref || '')
      const isOut = Boolean(ev.check_out_at) || ref.startsWith('CHECK_OUT:')
      const ts = String(ev.check_out_at || ev.check_in_at || ev.created_at || nowIso())
      const parsed = Date.parse(ts)
      return {
        id: String(ev.id),
        event_kind: isOut ? 'CHECK_OUT' : 'CHECK_IN',
        dubai_time_str: Number.isFinite(parsed) ? formatDubaiHHMM(new Date(parsed)) : formatDubaiHHMM(),
        terminal_type: ev.terminal_type || 'Office Reception QR',
        late_minutes: Number(ev.late_minutes || 0),
        duty_status: ev.duty_status || 'On Duty',
      }
    })

    const checkedInToday = Boolean(attRow?.check_in) || events.some(e => e.event_kind === 'CHECK_IN')
    // Somebody who checked out for a visit and came back is on duty again.
    const checkedOutToday = events.length ? events.at(-1)!.event_kind === 'CHECK_OUT' : Boolean(attRow?.check_out)
    const dailyCloseSubmitted = Boolean(readKvJson<unknown>(`daily_close:${workDate}:${user.id}`, null)) || Boolean(attRow?.daily_report_verified)

    return {
      ok: true,
      today: workDate,
      branch,
      schedule,
      onOfficeWifiIp,
      checkedInToday,
      checkedOutToday,
      dailyCloseSubmitted,
      attendance: attRow ?? null,
      events,
    }
  })

  app.get('/api/v1/attendance/qr-terminal', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const emp = resolveOrEnsureEmployeeForUser(user)
    const dutySettings = loadSettings()
    const schedule = getDutyScheduleForDate(new Date(), dutySettings)
    const dayBucket = dubaiDateString(new Date())
    const empCode = emp.emp_no || user.emp_code || `BW-${user.id}`
    const sig = hmacWithAppSecret(`bw_badge:${user.id}:${empCode}:${dayBucket}`).slice(0, 20)
    const badgeCode = `BW-BADGE:${empCode}:${dayBucket}:${sig}`
    const staffBadgeQrDataUrl = await QRCode.toDataURL(badgeCode, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 420,
      color: {
        dark: '#070E1A',
        light: '#FFFFFF',
      },
    })
    return {
      ok: true,
      badgeCode,
      empCode,
      employeeName: emp.name,
      schedule,
      staffBadgeQrDataUrl,
    }
  })

  app.post('/api/v1/attendance/checkin', async (req, reply) => recordAttendance(req, reply, body<AttendancePunch>(req)))

  // ---------------------------------------------------------------------------
  // 5. NOTIFICATIONS, CHAT BRIDGE, OFFICE SUITE, FIELD GPS & UTILITIES (/api/v1/*)
  // ---------------------------------------------------------------------------
  app.get('/api/v1/notifications', async req => {
    const rows = q.all<any>(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 120`,
      req.user!.id,
    )
    const notifications = rows.map(r => ({
      id: String(r.id),
      severity: r.kind === 'sos' || r.kind === 'critical' ? 'critical' : r.kind === 'warn' ? 'warning' : 'info',
      kind: r.kind || 'info',
      title: r.title,
      body: r.body || '',
      href: r.link || '/notifications',
      is_read: Boolean(r.read_at),
      created_at: r.created_at,
    }))
    return { ok: true, notifications }
  })

  app.post('/api/v1/notifications', async req => {
    const b = body<{ id?: string | number }>(req)
    const now = nowIso()
    if (b.id) {
      q.run(`UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?`, now, Number(b.id), req.user!.id)
    } else {
      q.run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, now, req.user!.id)
    }
    return { ok: true }
  })

  // Mobile-native channel chat bridge -> backed directly by chat_threads & chat_messages!
  app.get('/api/v1/chat', async req => {
    const user = req.user!
    const query = (req.query ?? {}) as { summary?: string; channel?: string }
    if (query.summary === '1') {
      const defaults = [
        'general',
        'urgent-alerts',
        'bank-desk',
        'pre-approvals',
        'progression',
        'disbursals',
        'attendance-checkin',
        ...(isOwnerBwUser(user) ? ['owners-private'] : []),
      ]
      for (const ch of defaults) ensureChannelThread(ch, user.id)

      const memberThreads = q.all<any>(
        `SELECT t.id, t.system_key, t.kind, cm.last_read_id, cm.muted
         FROM chat_threads t
         INNER JOIN chat_members cm ON cm.thread_id = t.id AND cm.user_id = ?
         LIMIT 200`,
        user.id,
      )
      const channels: Record<string, any> = {}
      let totalUnread = 0

      for (const mt of memberThreads) {
        let chKey = mt.system_key as string | null
        if (!chKey && mt.kind === 'dm') {
          const mIds = q
            .all<{ user_id: number }>(`SELECT user_id FROM chat_members WHERE thread_id = ? ORDER BY user_id ASC`, mt.id)
            .map(r => String(r.user_id))
          if (mIds.length === 2) {
            const sorted = [...mIds].sort()
            chKey = `dm:${sorted[0]}:${sorted[1]}`
          }
        }
        if (!chKey) continue
        const last = q.get<any>(
          `SELECT m.*, u.name AS sender_name FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id
           WHERE m.thread_id = ? AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1`,
          mt.id,
        )
        const count = q.val<number>(`SELECT COUNT(*) FROM chat_messages WHERE thread_id = ? AND deleted_at IS NULL`, mt.id) ?? 0
        const unread =
          q.val<number>(
            `SELECT COUNT(*) FROM chat_messages WHERE thread_id = ? AND deleted_at IS NULL AND user_id <> ? AND id > ?`,
            mt.id,
            user.id,
            Number(mt.last_read_id || 0),
          ) ?? 0
        if (!mt.muted) totalUnread += unread
        if (last) {
          channels[chKey] = {
            id: chKey,
            sender_id: String(last.user_id),
            sender_name: last.sender_name || 'Colleague',
            body: last.body || '',
            message_kind: 'TEXT',
            created_at: last.created_at,
            count,
            unread,
            muted: Boolean(mt.muted),
          }
        }
      }
      return { ok: true, channels, totalUnread }
    }

    const channel = String(query.channel || 'general')
    const tid = ensureChannelThread(channel, user.id)
    const member = q.get<{ muted: number | null }>(`SELECT muted FROM chat_members WHERE thread_id = ? AND user_id = ?`, tid, user.id)
    const peers = q.all<{ user_id: number; last_read_id: number | null; last_delivered_id: number | null }>(
      `SELECT user_id, last_read_id, last_delivered_id FROM chat_members WHERE thread_id = ? AND user_id <> ?`,
      tid,
      user.id,
    )
    const rows = q
      .all<any>(
        `SELECT m.*, u.name AS sender_name
         FROM chat_messages m
         LEFT JOIN users u ON u.id = m.user_id
         WHERE m.thread_id = ? AND m.deleted_at IS NULL
         ORDER BY m.id DESC LIMIT 100`,
        tid,
      )
      .reverse()

    const replyIds = [...new Set(rows.map(r => Number(r.reply_to_id || 0)).filter(n => n > 0))]
    const replyLookup = new Map<number, { id: string; senderName: string; excerpt: string }>()
    if (replyIds.length) {
      const ph = replyIds.map(() => '?').join(',')
      for (const rr of q.all<any>(
        `SELECT m.id, m.body, u.name AS sender_name FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.id IN (${ph})`,
        ...replyIds,
      )) {
        replyLookup.set(Number(rr.id), {
          id: String(rr.id),
          senderName: rr.sender_name || 'Colleague',
          excerpt: String(rr.body || '').slice(0, 240),
        })
      }
    }

    const msgIds = rows.map(r => Number(r.id))
    const reactionsLookup = new Map<number, Record<string, string[]>>()
    if (msgIds.length) {
      const ph = msgIds.map(() => '?').join(',')
      for (const rx of q.all<{ message_id: number; user_id: number; emoji: string }>(
        `SELECT message_id, user_id, emoji FROM chat_reactions WHERE message_id IN (${ph})`,
        ...msgIds,
      )) {
        const obj = reactionsLookup.get(Number(rx.message_id)) ?? {}
        obj[rx.emoji] = [...(obj[rx.emoji] ?? []), String(rx.user_id)]
        reactionsLookup.set(Number(rx.message_id), obj)
      }
    }

    const messages = rows.map(m => {
      const fileId = m.file_stored && /^\d+$/.test(String(m.file_stored)) ? String(m.file_stored) : null
      const attachments = fileId
        ? [
            {
              id: fileId,
              name: m.file_name || 'attachment',
              mimeType: m.file_mime || 'application/octet-stream',
              sizeBytes: Number(m.file_size || 0),
              downloadUrl: `/api/files/${fileId}`,
            },
          ]
        : undefined
      const replyTo = m.reply_to_id ? replyLookup.get(Number(m.reply_to_id)) : undefined
      const reactions = reactionsLookup.get(Number(m.id))
      return {
        id: String(m.id),
        channel,
        sender_id: String(m.user_id),
        sender_name: m.sender_name || 'Colleague',
        sender_role: 'ADVISOR',
        message_kind: 'TEXT',
        body: m.body || '',
        created_at: m.created_at,
        metadata: replyTo || attachments || reactions ? { replyTo, attachments, reactions } : null,
      }
    })

    const maxReadMsgId = Math.max(0, ...peers.map(p => Number(p.last_read_id || 0)))
    const maxDelivMsgId = Math.max(maxReadMsgId, ...peers.map(p => Number(p.last_delivered_id || 0)))
    const peerReadAt = rows.find(r => Number(r.id) === maxReadMsgId)?.created_at ?? null
    const peerDeliveredAt = rows.find(r => Number(r.id) === maxDelivMsgId)?.created_at ?? null

    const chTyping = typingMemory.get(`${liveScope()}:${channel}`)
    const nowMs = Date.now()
    const typing: string[] = []
    if (chTyping) {
      for (const [uid, info] of chTyping.entries()) {
        if (info.expiresAt <= nowMs) chTyping.delete(uid)
        else if (uid !== user.id) typing.push(info.name)
      }
    }

    return {
      ok: true,
      messages,
      peerReadAt,
      peerDeliveredAt,
      muted: Boolean(member?.muted),
      typing,
      activeCall: null,
    }
  })

  app.post('/api/v1/chat', async (req, reply) => {
    const user = req.user!
    const b = body<{
      channel?: string
      body?: string
      action?: string
      messageId?: string | number
      emoji?: string
      metadata?: {
        replyTo?: { id: string; senderName: string; excerpt: string }
        attachments?: Array<{ id: string; name: string; mimeType?: string; sizeBytes?: number }>
      }
    }>(req)

    if (b.action === 'react' && b.messageId) {
      const mid = Number(b.messageId)
      const emoji = String(b.emoji || '👍').slice(0, 12)
      const existing = q.get<{ emoji: string }>(
        `SELECT emoji FROM chat_reactions WHERE message_id = ? AND user_id = ?`,
        mid,
        user.id,
      )
      if (existing?.emoji === emoji) {
        q.run(`DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ?`, mid, user.id)
      } else {
        q.run(
          `INSERT INTO chat_reactions(message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji`,
          mid,
          user.id,
          emoji,
          nowIso(),
        )
      }
      return { ok: true }
    }

    const channel = String(b.channel || 'general')
    const tid = ensureChannelThread(channel, user.id)
    const text = String(b.body ?? '').trim()
    const firstAtt = b.metadata?.attachments?.[0]
    if (!text && !firstAtt) throw bad('Message text is required')

    const replyToId = b.metadata?.replyTo?.id && /^\d+$/.test(String(b.metadata.replyTo.id))
      ? Number(b.metadata.replyTo.id)
      : null
    const now = nowIso()
    const mid = q.insert(
      `INSERT INTO chat_messages(thread_id, user_id, kind, body, reply_to_id, file_stored, file_name, file_mime, file_size, created_at)
       VALUES (?, ?, 'text', ?, ?, ?, ?, ?, ?, ?)`,
      tid,
      user.id,
      (text || `📎 ${firstAtt?.name || 'Attachment'}`).slice(0, 4000),
      replyToId,
      firstAtt?.id ? String(firstAtt.id) : null,
      firstAtt?.name || null,
      firstAtt?.mimeType || null,
      firstAtt?.sizeBytes || null,
      now,
    )
    q.run(`UPDATE chat_members SET last_read_id = ?, last_delivered_id = ? WHERE thread_id = ? AND user_id = ?`, mid, mid, tid, user.id)

    const members = q.all<{ user_id: number }>(`SELECT user_id FROM chat_members WHERE thread_id = ?`, tid)
    for (const m of members) {
      void pgPubSub.publish(`chat:${liveScope()}:${m.user_id}`, {
        type: 'message',
        channel,
        threadId: tid,
        messageId: mid,
        userId: user.id,
        senderName: user.name,
        body: text,
        createdAt: now,
      })
    }

    reply.code(201)
    return {
      ok: true,
      message: {
        id: String(mid),
        channel,
        sender_id: String(user.id),
        sender_name: user.name,
        sender_role: resolveBwRole(user) || 'ADVISOR',
        message_kind: 'TEXT',
        body: text || `📎 ${firstAtt?.name || 'Attachment'}`,
        created_at: now,
        metadata: b.metadata ?? null,
      },
    }
  })

  app.post('/api/v1/chat/state', async req => {
    const user = req.user!
    const b = body<{ channel?: string; read?: boolean; delivered?: boolean; typing?: boolean; muted?: boolean }>(req)
    const channel = String(b.channel || 'general')
    const tid = ensureChannelThread(channel, user.id)
    const maxId = q.val<number>(`SELECT MAX(id) FROM chat_messages WHERE thread_id = ?`, tid) ?? 0

    if (b.read) {
      q.run(`UPDATE chat_members SET last_read_id = ?, last_delivered_id = ? WHERE thread_id = ? AND user_id = ?`, maxId, maxId, tid, user.id)
    } else if (b.delivered) {
      q.run(
        `UPDATE chat_members SET last_delivered_id = CASE WHEN COALESCE(last_delivered_id, 0) < ? THEN ? ELSE last_delivered_id END WHERE thread_id = ? AND user_id = ?`,
        maxId,
        maxId,
        tid,
        user.id,
      )
    }
    if (b.muted !== undefined) {
      q.run(`UPDATE chat_members SET muted = ? WHERE thread_id = ? AND user_id = ?`, b.muted ? 1 : 0, tid, user.id)
    }
    if (b.typing !== undefined) {
      let chMap = typingMemory.get(`${liveScope()}:${channel}`)
      if (!chMap) {
        chMap = new Map()
        typingMemory.set(`${liveScope()}:${channel}`, chMap)
      }
      if (b.typing) chMap.set(user.id, { name: user.name, expiresAt: Date.now() + 7_000 })
      else chMap.delete(user.id)
    }
    return { ok: true }
  })

  // Office Board & Collections (/api/v1/office/*)
  app.get('/api/v1/office/board', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const today = todayStr()
    const monthPrefix = today.slice(0, 7)
    const names = loadUserNameMap()

    const depts = q.all<{ id: number; code: string; name: string }>(
      `SELECT id, code, name FROM departments WHERE deleted_at IS NULL AND COALESCE(active, 1) = 1 ORDER BY id ASC`,
    )
    const staffUsers = q.all<any>(
      `SELECT id, name, designation, department_id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY id ASC`,
    )
    const allTasks = q.all<any>(`SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 300`)
    const disbursedCases = q.all<{ advisor_id: number | null; disbursed_date: string | null; loan_amount_aed: number | null }>(
      `SELECT advisor_id, disbursed_date, loan_amount_aed FROM mortgage_cases WHERE deleted_at IS NULL AND stage IN ('10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE')`,
    )

    const buildStaffStats = (u: any) => {
      const uid = Number(u.id)
      const myTasks = allTasks.filter(t => Number(t.assignee_id) === uid)
      const dailyTasks = myTasks.filter(t => t.status !== 'Done').length
      const completedToday = myTasks.filter(t => t.status === 'Done' && String(t.updated_at || '').startsWith(today)).length
      const openOverdue = myTasks.filter(t => t.status !== 'Done' && t.due_date && String(t.due_date) < today).length
      const myClosings = disbursedCases.filter(c => Number(c.advisor_id) === uid)
      const closingsToday = myClosings.filter(c => String(c.disbursed_date || '') === today).length
      const monthRows = myClosings.filter(c => String(c.disbursed_date || '').startsWith(monthPrefix))
      return {
        id: String(uid),
        name: u.name,
        designation: u.designation || 'Mortgage Advisory',
        dailyTasks,
        completedToday,
        openOverdue,
        closingsToday,
        closingsMonth: monthRows.length,
        closingsMonthAmount: monthRows.reduce((s, r) => s + fromCents(Number(r.loan_amount_aed || 0)), 0),
      }
    }

    const deptList = (depts.length ? depts : [{ id: 0, code: 'ADVISORY', name: 'Mortgage Advisory & Operations' }]).map(d => {
      const members = depts.length
        ? staffUsers.filter(u => Number(u.department_id || 0) === Number(d.id))
        : staffUsers
      const staff = members.map(buildStaffStats)
      return {
        key: String(d.code || d.id),
        label: d.name,
        staff,
        totals: {
          dailyTasks: staff.reduce((s, x) => s + x.dailyTasks, 0),
          completedToday: staff.reduce((s, x) => s + x.completedToday, 0),
          closingsToday: staff.reduce((s, x) => s + x.closingsToday, 0),
          closingsMonth: staff.reduce((s, x) => s + x.closingsMonth, 0),
        },
      }
    })

    const unassigned = depts.length ? staffUsers.filter(u => !u.department_id) : []
    if (unassigned.length) {
      const staff = unassigned.map(buildStaffStats)
      deptList.push({
        key: 'EXECUTIVE',
        label: 'Executive & General Desk',
        staff,
        totals: {
          dailyTasks: staff.reduce((s, x) => s + x.dailyTasks, 0),
          completedToday: staff.reduce((s, x) => s + x.completedToday, 0),
          closingsToday: staff.reduce((s, x) => s + x.closingsToday, 0),
          closingsMonth: staff.reduce((s, x) => s + x.closingsMonth, 0),
        },
      })
    }

    return {
      ok: true,
      date: today,
      departments: deptList,
      tasks: allTasks.slice(0, 120).map(t => normalizeTaskDto(t, names)),
    }
  })

  // Day Log (/api/v1/day-log): kept for phones on older builds; reads and writes the daily work table.
  app.get('/api/v1/day-log', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    importLegacyDayLog()
    const today = todayStr()
    const role = resolveBwRole(user)
    const isTeam = isOwnerBwUser(user) || role === 'TEAM_MANAGER' || role === 'OPERATIONS_MANAGER' || role === 'OFFICE_ADMIN'
    const rows = isTeam
      ? q.all<Record<string, any>>(`SELECT * FROM daily_work_entries WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
      : q.all<Record<string, any>>(
          `SELECT * FROM daily_work_entries WHERE deleted_at IS NULL AND user_id = ? ORDER BY id DESC LIMIT 100`,
          user.id,
        )
    // Calls of others to numbers of the calling lists are shown without the client, as everywhere.
    const others = new Map(hideCallWork(rows.filter(r => Number(r.user_id) !== Number(user.id)), callScope(user)).map(r => [Number(r.id), r]))
    const entries = rows.map(r => others.get(Number(r.id)) ?? r).map(r => ({
      id: String(r.id),
      userId: String(r.user_id),
      userName: r.user_name || '',
      date: r.work_date,
      kind: r.kind,
      title: r.title || '',
      contactName: r.contact_name || '',
      contactPhone: r.contact_phone || '',
      company: r.company || '',
      caseRef: r.case_ref || '',
      context: r.notes || '',
      createdAt: r.created_at,
    }))
    return { ok: true, entries, team: isTeam, today }
  })

  app.post('/api/v1/day-log', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<Record<string, any>>(req)
    const { entry } = logDailyWork(user, {
      kind: b.kind || 'CALL',
      title: b.title,
      contactName: b.contactName,
      contactPhone: b.contactPhone,
      company: b.company,
      caseRef: b.caseRef,
      notes: b.context,
    })
    reply.code(201)
    return { ok: true, entry: { ...entry, context: entry.notes } }
  })

  // Field visits and field reports in the app: the same visits the OS Field Visits page shows.
  const fieldAll = seesAllVisits

  app.get('/api/v1/field-gps', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const rows = q.all<any>(
      `SELECT f.*, u.name AS staff_name FROM field_sessions f LEFT JOIN users u ON u.id = f.user_id
       WHERE f.deleted_at IS NULL${fieldAll(user) ? '' : ' AND f.user_id = ?'} ORDER BY f.id DESC LIMIT 60`,
      ...(fieldAll(user) ? [] : [user.id]),
    )
    // null when the visit has no location; the apps then offer no map for it.
    const point = (v: unknown) => (v == null || v === '' ? null : Number(v))
    const visits = rows.map(r => {
      const status = String(r.status || '')
      return {
        id: String(r.id),
        user_id: String(r.user_id),
        user_name: r.staff_name || 'Advisor',
        purpose: r.notes || 'Field Visit',
        destination_label: r.assigned_location || 'Dubai',
        status: status.startsWith('SOS') ? 'SOS' : status.startsWith('Active') || status === 'ACTIVE' ? 'ACTIVE' : 'COMPLETED',
        start_lat: point(r.last_lat),
        start_lng: point(r.last_lng),
        last_lat: point(r.last_lat),
        last_lng: point(r.last_lng),
        outcome_notes: r.notes || '',
        started_at: r.started_at || r.created_at || nowIso(),
        ended_at: r.ended_at || null,
      }
    })
    return { ok: true, visits }
  })

  app.post('/api/v1/field-gps', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{
      action?: 'waypoint' | 'end' | 'sos'
      visitId?: string | number
      purpose?: string
      destinationLabel?: string
      lat?: number
      lng?: number
      accuracyM?: number
      outcomeNotes?: string
      reason?: string
    }>(req)
    if (!b.action) {
      const visit = startFieldVisit(
        user,
        { assigned_location: b.destinationLabel || b.purpose || 'Dubai', purpose: b.purpose || 'Client Meeting', lat: b.lat, lng: b.lng, accuracy_m: b.accuracyM },
        reqCtx(req),
      )
      reply.code(201)
      return { ok: true, visit }
    }
    const vid = idOf(b.visitId)
    if (b.action === 'waypoint') pingFieldVisit(user, vid, { lat: b.lat, lng: b.lng, accuracy_m: b.accuracyM })
    if (b.action === 'end') endFieldVisit(user, vid, b.outcomeNotes)
    if (b.action === 'sos') sosFieldVisit(user, vid, b.reason)
    return { ok: true }
  })

  const FIELD_REPORTS = 'mobile_field_reports_v1'
  const fieldReports = (): Array<Record<string, any>> => {
    const raw = readKvJson<unknown>(FIELD_REPORTS, [])
    return Array.isArray(raw) ? (raw as Array<Record<string, any>>) : []
  }
  const canSeeReport = (user: NonNullable<FastifyRequest['user']>, r: Record<string, any>) => fieldAll(user) || Number(r.userId) === Number(user.id)

  app.get('/api/v1/field-reports', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const reports = fieldReports()
      .filter(r => canSeeReport(user, r))
      .slice(0, 100)
      .map(r => ({ ...r, photos: (r.photos ?? []).map((p: any) => ({ name: p.name, caption: p.caption, saved: Boolean(p.key) })) }))
    return { ok: true, reports }
  })

  app.get('/api/v1/field-reports/:id/photos/:n', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const { id, n } = req.params as { id: string; n: string }
    const report = fieldReports().find(r => r.id === id)
    const photo = report && canSeeReport(user, report) ? report.photos?.[Number(n)] : null
    if (!photo?.key) throw notFound('Photo not found')
    const buf = await storage.getObject(photo.key)
    if (!buf) throw notFound('Photo not found')
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, no-store').send(buf)
  })

  app.post('/api/v1/field-reports', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const { photos: sent, id: _id, userId: _u, userName: _n, createdAt: _c, ...details } = body<Record<string, any>>(req)
    const id = `fr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
    const photos: Array<{ name: string; caption: string; key: string }> = []
    for (const p of (Array.isArray(sent) ? sent : []).slice(0, 6)) {
      const m = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(p?.dataUrl ?? ''))
      if (!m) continue
      const stored = await storage.putObject(`field-reports/${id}/${photos.length + 1}.jpg`, Buffer.from(m[1]!, 'base64'), 'image/jpeg')
      photos.push({ name: String(p.name || 'photo.jpg').slice(0, 120), caption: String(p.caption || '').slice(0, 200), key: stored.key })
    }
    const report = { ...details, id, userId: user.id, userName: user.name, createdAt: nowIso(), photosCount: photos.length, photos }
    writeKvJson(FIELD_REPORTS, [report, ...fieldReports()].slice(0, 250))
    reply.code(201)
    return { ok: true, report: { ...report, photos: photos.map(({ name, caption }) => ({ name, caption, saved: true })) } }
  })

  // Inside Lead Vault (/api/v1/inside/lead-vault)
  app.get('/api/v1/inside/lead-vault', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const rows = isOwnerBwUser(user)
      ? q.all<any>(`SELECT * FROM crm_vault_leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
      : q.all<any>(`SELECT * FROM crm_vault_leads WHERE deleted_at IS NULL AND assigned_user_id = ? ORDER BY id DESC LIMIT 100`, user.id)
    const shared = (r: any) => r.share_mode === 'unmasked' && Number(r.assigned_user_id) === Number(user.id)
    const leads = rows.map(r => ({
      id: String(r.id),
      vaultCode: r.vault_ref || `BW-V-${r.id}`,
      masked: r.share_mode !== 'unmasked',
      unmasked: r.share_mode === 'unmasked',
      displayName: (shared(r) && decryptSecret(r.client_name_enc)) || r.vault_ref || `Vault Lead #${r.id}`,
      phoneDisplay: shared(r) ? decryptSecret(r.phone_enc) : r.phone_last4 ? `••• ${r.phone_last4}` : 'Masked',
      community: r.community_area || 'Dubai',
      propertyType: 'Residential',
      borrowerProfile: r.mortgage_purpose || 'Salaried',
      loanRangeLabel: r.loan_band || 'Standard Facility',
      stage: r.status || 'New',
      advisorBrief: r.advisor_brief || r.agent_notes || '',
      activityLog: [],
    }))
    return { ok: true, leads }
  })

  // Write a Letter & Global Search (/api/v1/utilities/*)
  app.get('/api/v1/utilities/word-studio', async req => {
    need(req, 'documents', 'view')
    const docs = q
      .all<any>(`SELECT * FROM word_documents WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 60`)
      .map(d => ({
        id: String(d.id),
        doc_code: d.doc_no || `DOC-${d.id}`,
        title: d.title || 'Letter',
        template_category: d.category || 'Corporate',
        locale: d.language === 'Arabic' ? 'ar' : 'en',
        body_text: d.body_html || '',
        seal_status: d.status || 'Draft',
        created_at: d.created_at || nowIso(),
      }))
    const templates = [
      {
        id: 'tpl-mandate-cover',
        code: 'BW-TPL-01',
        title: 'Mortgage Advisory Cover & Bank Login Letter',
        category: 'Bank Desk',
        locale: 'en',
        body_template:
          'Dear Mortgage Underwriting Team,\n\nPlease find enclosed the complete CBUAE-verified mortgage application package and supporting KYC documentation for our client.\n\nKind regards,\nBetterway Mortgage Broker L.L.C',
      },
      {
        id: 'tpl-liability-req',
        code: 'BW-TPL-02',
        title: 'Liability Letter & Buyout Settlement Request',
        category: 'Operations',
        locale: 'en',
        body_template:
          'To Whom It May Concern,\n\nKindly issue an updated Liability Letter addressed to the incoming financing bank for the referenced mortgage facility.\n\nSincerely,\nBetterway Mortgage Broker L.L.C',
      },
    ]
    return { ok: true, docs, templates }
  })

  app.post('/api/v1/utilities/word-studio', async (req, reply) => {
    need(req, 'documents', 'create')
    const b = body<{ title?: string; bodyText?: string; locale?: string }>(req)
    const rec = createRecord(
      getDef('word_documents'),
      {
        title: String(b.title || 'Untitled Letter').slice(0, 200),
        category: 'Corporate Letter',
        language: b.locale === 'ar' ? 'Arabic' : 'English',
        body_html: String(b.bodyText || ''),
        status: 'Draft',
      },
      reqCtx(req),
    )
    reply.code(201)
    return {
      ok: true,
      doc: {
        id: String(rec.id),
        doc_code: rec.doc_no || `DOC-${rec.id}`,
        title: rec.title,
        template_category: rec.category || 'Corporate',
        locale: b.locale === 'ar' ? 'ar' : 'en',
        body_text: rec.body_html || '',
        seal_status: rec.status || 'Draft',
        created_at: rec.created_at || nowIso(),
      },
    }
  })

  app.get('/api/v1/utilities/search', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const term = String((req.query as any)?.q || '').trim()
    if (term.length < 2) return { ok: true, results: [] }
    const like = `%${term.toLowerCase()}%`
    const role = resolveBwRole(user)
    const isLead = isOwnerBwUser(user) || role === 'OFFICE_ADMIN' || role === 'TEAM_MANAGER' || role === 'OPERATIONS_MANAGER'

    const results: Array<{ type: string; title: string; subtitle: string; href: string }> = []
    const caseRows = isLead
      ? q.all<any>(
          `SELECT id, case_no, client_name, stage FROM mortgage_cases WHERE deleted_at IS NULL AND (lower(COALESCE(case_no,'')) LIKE ? OR lower(COALESCE(client_name,'')) LIKE ?) LIMIT 15`,
          like,
          like,
        )
      : q.all<any>(
          `SELECT id, case_no, client_name, stage FROM mortgage_cases WHERE deleted_at IS NULL AND advisor_id = ? AND (lower(COALESCE(case_no,'')) LIKE ? OR lower(COALESCE(client_name,'')) LIKE ?) LIMIT 15`,
          user.id,
          like,
          like,
        )
    for (const c of caseRows) {
      results.push({
        type: 'Case',
        title: `${c.case_no || `Case #${c.id}`} · ${c.client_name || 'Applicant'}`,
        subtitle: `Stage: ${normalizePipelineStageCode(c.stage)}`,
        href: `/e/mortgage_cases/${c.id}`,
      })
    }

    const leadRows = isLead || role === 'HR_MANAGER'
      ? q.all<any>(
          `SELECT id, lead_no, company, status, target_community FROM leads WHERE deleted_at IS NULL AND (lower(COALESCE(lead_no,'')) LIKE ? OR lower(COALESCE(company,'')) LIKE ? OR lower(COALESCE(target_community,'')) LIKE ?) LIMIT 15`,
          like,
          like,
          like,
        )
      : q.all<any>(
          `SELECT id, lead_no, company, status, target_community FROM leads WHERE deleted_at IS NULL AND owner_id = ? AND (lower(COALESCE(lead_no,'')) LIKE ? OR lower(COALESCE(company,'')) LIKE ? OR lower(COALESCE(target_community,'')) LIKE ?) LIMIT 15`,
          user.id,
          like,
          like,
          like,
        )
    for (const l of leadRows) {
      results.push({
        type: 'Enquiry',
        title: `${l.lead_no || `Lead #${l.id}`} · ${l.company || 'Borrower'}`,
        subtitle: [l.status, l.target_community].filter(Boolean).join(' · '),
        href: `/e/leads/${l.id}`,
      })
    }

    for (const b of q.all<any>(
      `SELECT id, name, short_name FROM banks WHERE deleted_at IS NULL AND (lower(COALESCE(name,'')) LIKE ? OR lower(COALESCE(short_name,'')) LIKE ?) LIMIT 8`,
      like,
      like,
    )) {
      results.push({
        type: 'Bank',
        title: b.name,
        subtitle: b.short_name || 'UAE Partner Lender',
        href: `/e/banks/${b.id}`,
      })
    }

    return { ok: true, results }
  })

  // PBX Calls & External WhatsApp Lines (/api/v1/pbx/* & /api/v1/external-lines)
  app.get('/api/v1/pbx/calls', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const rows = isOwnerBwUser(user)
      ? q.all<any>(`SELECT * FROM pbx_calls ORDER BY id DESC LIMIT 60`)
      : q.all<any>(`SELECT * FROM pbx_calls WHERE user_id = ? ORDER BY id DESC LIMIT 60`, user.id)
    const calls = rows.map(r => ({
      id: String(r.id),
      direction: r.direction === 'in' ? 'INBOUND' : 'OUTBOUND',
      callerNumber: r.caller_id || '',
      destinationNumber: r.destination || '',
      matchedContactName: r.contact_name || r.destination || 'Call',
      startedAt: r.created_at,
      durationSec: Number(r.duration || 0),
      disposition: r.event_state || 'COMPLETED',
    }))
    return { ok: true, calls }
  })

  app.post('/api/v1/pbx/call', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{ to?: string; vaultId?: string; contactName?: string }>(req)
    const vaultId = Number(String(b.vaultId ?? '').replace(/^vault:/i, '')) || 0
    if (vaultId) {
      const lead = q.get<{ id: number; vault_ref: string; phone_enc: string | null; assigned_user_id: number | null; share_mode: string }>(
        `SELECT id, vault_ref, phone_enc, assigned_user_id, share_mode FROM crm_vault_leads WHERE id = ? AND deleted_at IS NULL`,
        vaultId,
      )
      const owner = isOwnerBwUser(user)
      if (!lead || (!owner && Number(lead.assigned_user_id) !== Number(user.id))) throw notFound('Vault lead not found')
      if (!owner && lead.share_mode !== 'unmasked') throw forbidden("This client's number is protected. Ask a Co-Owner to place the call or to share the number with you.")
      const phone = decryptSecret(String(lead.phone_enc || ''))
      if (!phone) throw bad('No phone number is saved for this client')
      q.insert(
        `INSERT INTO crm_vault_logs(vault_lead_id, user_id, user_name, channel, status, summary, created_at)
         VALUES (?, ?, ?, 'Call', 'Dialled', 'Number opened to call from the phone app', ?)`,
        lead.id,
        user.id,
        user.name,
        nowIso(),
      )
      const logged = logOutboundCall(user, lead.vault_ref, { contactName: lead.vault_ref })
      return { ok: true, id: logged.id, dial: phone, message: 'Call logged. Opening your phone.' }
    }
    const dest = String(b.to || '').trim()
    const logged = logOutboundCall(user, dest, { contactName: b.contactName || dest })
    return { ok: true, id: logged.id, dial: dest, message: 'Call logged. Opening your phone.' }
  })

  app.get('/api/v1/external-lines', async req => {
    const user = req.user!
    const phone = (req.query as any)?.phone
    if (phone) {
      const thread = getExternalWhatsAppThreadForUser(user, String(phone))
      return { ok: true, thread }
    }
    const threads = listExternalWhatsAppThreadsForUser(user)
    return { ok: true, threads }
  })

  app.post('/api/v1/external-lines', async (req, reply) => {
    const user = req.user!
    const b = body<{ mode?: 'WHATSAPP' | 'INTERNAL_NOTE'; phone?: string; text?: string }>(req)
    if (!b.phone) throw bad('Target phone or vault key is required')
    const res = await appendExternalWhatsAppMessage(user, b.phone, {
      mode: b.mode,
      text: b.text,
    })
    reply.code(201)
    return { ok: true, thread: res.thread, message: res.message }
  })

  // Offline Sync Queue
  app.post('/api/v1/offline-sync', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const b = body<{
      items?: Array<{ idempotencyKey: string; actionType: string; payload: Record<string, any>; queuedAt?: string }>
    }>(req)
    const items = Array.isArray(b.items) ? b.items.slice(0, 100) : []
    const results: Array<{ idempotencyKey: string; status: string }> = []
    for (const item of items) {
      const key = String(item.idempotencyKey || '').trim()
      if (!key) continue
      const existing = q.get<{ result_json: string }>(
        `SELECT result_json FROM offline_sync_queue_log WHERE idempotency_key = ?`,
        key,
      )
      if (existing) {
        results.push({ idempotencyKey: key, status: 'deduplicated' })
        continue
      }
      const now = nowIso()
      q.run(
        `INSERT INTO offline_sync_queue_log(idempotency_key, user_id, device_id, action_type, payload_json, result_json, queued_at, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        key,
        user.id,
        req.sessionDeviceId || null,
        String(item.actionType || 'unknown').slice(0, 80),
        JSON.stringify(item.payload ?? {}),
        JSON.stringify({ ok: true }),
        item.queuedAt || now,
        now,
      )
      results.push({ idempotencyKey: key, status: 'synced' })
    }
    return { ok: true, results }
  })
}
