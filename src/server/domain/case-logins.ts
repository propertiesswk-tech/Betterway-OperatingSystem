import crypto from 'node:crypto'
import { q, tx } from '../db'
import { audit, createRecord, getDef, SYSTEM_CTX, type SessionUser } from '../engine'
import { hashPassword } from '../auth'
import { bad, conflict, notFound, nowIso, safeJson } from '../util'
import { notifyByEmail, notifyOwners } from '../notify'
import {
  buildDualApplicantChecklist,
  PIPELINE_STAGES,
  STAGE_ORDER_MAP,
} from '../../shared/mortgage/workflow'
import type { StageCode } from '../../shared/mortgage/types'
import {
  clampString,
  dubaiDateString,
  generatePermanentRef,
  generateTempPassword,
  parseFiniteNumber,
} from '../lib/website-security'
import { extractPermanentRef, normalizePermanentRef } from '../../shared/permanent-ref'
import { normalizeBwEmail, type BwRole } from '../../shared/bw-staff-access'

const VALID_STAGES = new Set<string>(PIPELINE_STAGES.map(s => s.code))

export function resolveDeskUser(email: string): { id: number; name: string; email: string } | null {
  const clean = normalizeBwEmail(email)
  if (!clean) return null
  const row = q.get<{ id: number; name: string; email: string }>(
    `SELECT id, name, email FROM users WHERE lower(email) = ? AND active = 1 AND deleted_at IS NULL LIMIT 1`,
    clean,
  )
  return row ?? null
}

export function resolveDeskUserByRole(
  role: BwRole,
  fallbackEmail?: string,
): { id: number; name: string; email: string } | null {
  const byRole = q.get<{ id: number; name: string; email: string }>(
    `SELECT u.id, u.name, u.email
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE r.name = ? AND u.active = 1 AND u.deleted_at IS NULL AND u.party_id IS NULL
     ORDER BY u.id ASC LIMIT 1`,
    role,
  )
  if (byRole) return byRole
  return fallbackEmail ? resolveDeskUser(fallbackEmail) : null
}

export function normalizePhoneDigits(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.startsWith('00')) return digits.slice(2)
  if (digits.startsWith('05') && digits.length === 10) return '971' + digits.slice(1)
  return digits
}

export function existingLeadRefsSet(): Set<string> {
  const rows = q.all<{ lead_no: string | null }>(`SELECT lead_no FROM leads WHERE lead_no IS NOT NULL`)
  return new Set(rows.map(r => String(r.lead_no || '').toUpperCase()))
}

export function existingCaseLoginRefsSet(): Set<string> {
  const rows = q.all<{ ref_id: string | null }>(`SELECT ref_id FROM case_logins WHERE ref_id IS NOT NULL`)
  return new Set(rows.map(r => String(r.ref_id || '').toUpperCase()))
}

export interface UpsertWebsiteLeadInput {
  eventId?: string
  contactName: string
  contactPhone: string
  contactEmail?: string
  source?: string
  sourcePage?: string
  goal?: string
  residency?: string
  employmentType?: string
  community?: string
  propertyPriceAed?: number
  targetLoanAed?: number
  monthlyIncomeAed?: number
  partnerRef?: string
  advisorHint?: string
  notes?: string
  marketingConsent?: 'Opted in' | 'Opted out' | 'Unknown'
  payloadJson?: string
}

export function upsertWebsiteLead(input: UpsertWebsiteLeadInput): {
  duplicate: boolean
  lead: Record<string, any>
  referenceCode: string
  assignedAdvisor: { id: number | null; name: string; designation: string; email: string }
} {
  const contactName = clampString(input.contactName, 120)
  const contactPhone = clampString(input.contactPhone, 40)
  const contactEmail = clampString(input.contactEmail ?? '', 160).toLowerCase()
  const eventId = clampString(input.eventId ?? '', 80)

  return tx(() => {
    if (eventId) {
      const ev = q.get<{ lead_id: number | null }>(
        `SELECT lead_id FROM lead_source_events WHERE event_key = ?`,
        eventId,
      )
      if (ev?.lead_id) {
        const existing = q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ? AND deleted_at IS NULL`, ev.lead_id)
        if (existing) {
          const adv = existing.owner_id
            ? q.get<{ id: number; name: string; email: string; designation: string }>(
                `SELECT id, name, email, designation FROM users WHERE id = ?`,
                existing.owner_id,
              )
            : null
          return {
            duplicate: true,
            lead: existing,
            referenceCode: existing.lead_no,
            assignedAdvisor: adv
              ? { id: adv.id, name: adv.name, designation: adv.designation || 'Mortgage Advisor', email: adv.email }
              : { id: null, name: 'Betterway Advisory Desk', designation: 'Mortgage Advisor', email: 'info@betterwaymortgages.ae' },
          }
        }
      }
    }

    const phoneDigits = normalizePhoneDigits(contactPhone)
    const activeLeads = q.all<Record<string, any>>(
      `SELECT * FROM leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1000`,
    )
    const matched = activeLeads.find(l => {
      const lDigits = normalizePhoneDigits(String(l.phone || ''))
      const phoneMatch = phoneDigits.length >= 7 && lDigits.length >= 7 && (lDigits === phoneDigits || lDigits.slice(-9) === phoneDigits.slice(-9))
      const emailMatch = Boolean(contactEmail && l.email && String(l.email).trim().toLowerCase() === contactEmail)
      return phoneMatch || emailMatch
    })

    if (matched) {
      if (eventId) {
        q.run(
          `INSERT INTO lead_source_events(event_key, source, lead_id, new_lead, payload_json, received_at)
           VALUES (?,?,?,0,?,?) ON CONFLICT(event_key) DO NOTHING`,
          eventId,
          clampString(input.source ?? 'betterwaymortgages.ae', 64),
          matched.id,
          input.payloadJson ?? '{}',
          nowIso(),
        )
      }
      const adv = matched.owner_id
        ? q.get<{ id: number; name: string; email: string; designation: string }>(
            `SELECT id, name, email, designation FROM users WHERE id = ?`,
            matched.owner_id,
          )
        : null
      return {
        duplicate: true,
        lead: matched,
        referenceCode: matched.lead_no,
        assignedAdvisor: adv
          ? { id: adv.id, name: adv.name, designation: adv.designation || 'Mortgage Advisor', email: adv.email }
          : { id: null, name: 'Betterway Advisory Desk', designation: 'Mortgage Advisor', email: 'info@betterwaymortgages.ae' },
      }
    }

    // Resolve advisor (hint or active Sales Team Manager)
    let assignee = input.advisorHint
      ? q.get<{ id: number; name: string; email: string; designation: string }>(
          `SELECT id, name, email, designation FROM users
           WHERE active = 1 AND deleted_at IS NULL AND party_id IS NULL
             AND (lower(email) = ? OR lower(name) LIKE ?)
           LIMIT 1`,
          normalizeBwEmail(input.advisorHint),
          `%${input.advisorHint.trim().toLowerCase()}%`,
        )
      : undefined
    const tm = resolveDeskUserByRole('TEAM_MANAGER', 'manager@betterwaymortgages.ae')
    if (!assignee && tm) {
      assignee = { ...tm, designation: 'Sales Team Manager' }
    }

    const year = dubaiDateString().slice(0, 4)
    const refCode = generatePermanentRef('BW-REF', year, existingLeadRefsSet())
    const lead = createRecord(
      getDef('leads'),
      {
        lead_no: refCode,
        permanent_ref: refCode,
        company: contactName,
        phone: contactPhone,
        email: contactEmail || null,
        status: 'New',
        source: clampString(input.source ?? 'betterwaymortgages.ae', 80) || 'betterwaymortgages.ae',
        marketing_consent: input.marketingConsent ?? 'Opted in',
        owner_id: assignee?.id ?? null,
        interest: clampString(input.goal ?? 'Residential Purchase (Ready)', 80),
        residency: clampString(input.residency ?? 'expat_resident', 40),
        employment_type: clampString(input.employmentType ?? 'salaried', 40),
        target_community: clampString(input.community ?? '', 120),
        property_value_aed: parseFiniteNumber(input.propertyPriceAed, { fallback: 0, min: 0, max: 500_000_000 }),
        est_value: parseFiniteNumber(input.targetLoanAed, { fallback: 0, min: 0, max: 500_000_000 }),
        monthly_income_aed: parseFiniteNumber(input.monthlyIncomeAed, { fallback: 0, min: 0, max: 50_000_000 }),
        partner_ref: clampString(input.partnerRef ?? '', 40).toUpperCase() || null,
        remarks: clampString(input.notes ?? '', 3000),
        notes: input.sourcePage ? `Source page: ${clampString(input.sourcePage, 160)}` : '',
      },
      SYSTEM_CTX,
    )

    if (eventId) {
      q.run(
        `INSERT INTO lead_source_events(event_key, source, lead_id, new_lead, payload_json, received_at)
         VALUES (?,?,?,1,?,?) ON CONFLICT(event_key) DO NOTHING`,
        eventId,
        clampString(input.source ?? 'betterwaymortgages.ae', 64),
        lead.id,
        input.payloadJson ?? '{}',
        nowIso(),
      )
    }

    const tmEmail = tm?.email || 'manager@betterwaymortgages.ae'
    notifyByEmail(
      tmEmail,
      `New Website Lead · ${refCode}`,
      `${contactName} (${contactPhone}) via ${input.source ?? 'betterwaymortgages.ae'}`,
      `/e/leads/${lead.id}`,
      'info',
      `lead-intake:${lead.id}`,
    )
    if (assignee && assignee.email.toLowerCase() !== tmEmail.toLowerCase()) {
      notifyByEmail(
        assignee.email,
        `Assigned Website Lead · ${refCode}`,
        `${contactName} (${contactPhone})`,
        `/e/leads/${lead.id}`,
        'info',
        `lead-assigned:${lead.id}`,
      )
    }

    return {
      duplicate: false,
      lead,
      referenceCode: refCode,
      assignedAdvisor: assignee
        ? { id: assignee.id, name: assignee.name, designation: assignee.designation || 'Mortgage Advisor', email: assignee.email }
        : { id: null, name: 'Betterway Advisory Desk', designation: 'Mortgage Advisor', email: 'info@betterwaymortgages.ae' },
    }
  })
}

export interface CreateCaseLoginParams {
  actorUserId: number
  actorName: string
  actorRole: string
  teamManagerUserId?: number | null
  sourceLeadId?: number | null
  preferredRefId?: string | null
  permanentRef?: string | null
  leadChannel?: string
  partnerRef?: string
  pipelineStage?: StageCode
  propertyDetails: Record<string, any>
  mainApplicant: Record<string, any>
  coBorrower?: Record<string, any> | null
  onlineConsent?: Record<string, any> | null
  clientProvidedPassword?: string
  initialClientNote?: string
  internalStaffNote?: string
}

export function createCaseLoginRecord(params: CreateCaseLoginParams): {
  row: Record<string, any>
  docs: Array<Record<string, any>>
  notes: Array<Record<string, any>>
  tempPasswordIssuedOnce?: string
} {
  const tm = resolveDeskUserByRole('TEAM_MANAGER', 'manager@betterwaymortgages.ae')
  const ops = resolveDeskUserByRole('OPERATIONS_MANAGER', 'operations@betterwaymortgages.ae')
  const now = new Date()
  const nowStr = now.toISOString()
  const dubaiDate = dubaiDateString(now)
  const year = dubaiDate.slice(0, 4)

  const propVal = parseFiniteNumber(params.propertyDetails?.propertyValueAed, {
    fallback: 2_500_000,
    min: 100_000,
    max: 500_000_000,
  })
  const reqLoan = parseFiniteNumber(params.propertyDetails?.requestedLoanAed, {
    fallback: Math.round(propVal * 0.8),
    min: 0,
    max: propVal,
  })
  const propertyDetails = {
    emirate: clampString(params.propertyDetails?.emirate, 60) || 'Dubai',
    community: clampString(params.propertyDetails?.community, 120) || 'Dubai Hills Estate',
    projectOrBuilding: clampString(params.propertyDetails?.projectOrBuilding, 140),
    propertyType: clampString(params.propertyDetails?.propertyType, 40) || 'Apartment',
    transactionType: clampString(params.propertyDetails?.transactionType, 60) || 'Resale Purchase (Secondary)',
    isFirstHome: params.propertyDetails?.isFirstHome !== false,
    isOffPlan: Boolean(params.propertyDetails?.isOffPlan),
    propertyValueAed: propVal,
    requestedLoanAed: reqLoan,
    ltvPct: propVal > 0 ? Math.round((reqLoan / propVal) * 100) : 0,
    tenureYears: parseFiniteNumber(params.propertyDetails?.tenureYears, { fallback: 25, min: 1, max: 25 }),
    preferredBanks: Array.isArray(params.propertyDetails?.preferredBanks)
      ? params.propertyDetails.preferredBanks.map((b: unknown) => clampString(b, 80)).filter(Boolean).slice(0, 5)
      : [],
  }

  const stage = params.pipelineStage && VALID_STAGES.has(params.pipelineStage) ? params.pipelineStage : '04_COLLECT_PAPERS'
  const coBorrower = params.coBorrower && Object.keys(params.coBorrower).length > 0 ? params.coBorrower : null

  const providedPw = typeof params.clientProvidedPassword === 'string' && params.clientProvidedPassword.trim().length > 0
    ? params.clientProvidedPassword.trim()
    : null
  const oneTimeTemp = providedPw ? undefined : generateTempPassword()
  const portalPasswordHash = providedPw ? hashPassword(providedPw) : null
  // NEVER store plaintext temp password anywhere in the DB.
  const portalTempPasswordHash = providedPw ? portalPasswordHash! : hashPassword(oneTimeTemp!)

  const result = tx(() => {
    const existingRefs = existingCaseLoginRefsSet()
    let resolvedRef = normalizePermanentRef(params.preferredRefId) || normalizePermanentRef(params.permanentRef)
    let resolvedLeadId = params.sourceLeadId ?? null

    if (!resolvedRef && resolvedLeadId) {
      const srcLead = q.get<{ lead_no: string | null; permanent_ref: string | null }>(
        `SELECT lead_no, permanent_ref FROM leads WHERE id = ? AND deleted_at IS NULL`,
        resolvedLeadId,
      )
      resolvedRef = normalizePermanentRef(srcLead?.permanent_ref) || normalizePermanentRef(srcLead?.lead_no)
    } else if (resolvedRef && !resolvedLeadId) {
      const matchedLead = q.get<{ id: number }>(
        `SELECT id FROM leads WHERE (upper(lead_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL LIMIT 1`,
        resolvedRef,
        resolvedRef,
      )
      if (matchedLead) resolvedLeadId = matchedLead.id
    }

    const allUsedRefs = new Set<string>([...existingRefs, ...existingLeadRefsSet()])
    const refId =
      resolvedRef && !existingRefs.has(resolvedRef.toUpperCase())
        ? resolvedRef.toUpperCase()
        : generatePermanentRef('BW-REF', year, allUsedRefs)

    const stageHistory = [
      {
        stage,
        updatedAt: nowStr,
        updatedBy: params.actorName,
        note: `Case Login ${refId} opened`,
      },
    ]
    const infoSheet = {
      caseRefId: refId,
      preparedBy: params.actorName,
      preparedAt: nowStr,
      updatedAt: nowStr,
      onlineConsent: params.onlineConsent ?? null,
    }
    const opsHandoff = {
      status: 'ALERTED_TO_OPS',
      lastAlertedAt: nowStr,
      lastAlertedBy: params.actorName,
      alertCount: 1,
      unreadByOps: true,
      opsReviewStatus: 'PENDING',
    }

    const id = q.insert(
      `INSERT INTO case_logins(
         ref_id, permanent_ref, created_by_user_id, created_by_name, created_by_role,
         team_manager_user_id, operations_manager_id, created_date_dubai,
         source_lead_id, lead_channel, partner_ref, pipeline_stage, corporate_stage,
         property_details_json, main_applicant_json, co_borrower_json, stage_history_json,
         information_sheet_json, ops_handoff_json, bank_logins_json, bank_mail_thread_json,
         bank_doc_requests_json, handoff_alerts_json,
         portal_temp_password_hash, portal_password_hash, portal_enabled, portal_activated, portal_activated_at,
         created_at, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      refId,
      refId,
      params.actorUserId,
      params.actorName,
      params.actorRole,
      params.teamManagerUserId ?? tm?.id ?? null,
      ops?.id ?? null,
      dubaiDate,
      resolvedLeadId,
      clampString(params.leadChannel ?? 'Direct', 60) || 'Direct',
      clampString(params.partnerRef ?? '', 40).toUpperCase() || null,
      stage,
      'CASE_LOGIN_OPENED',
      JSON.stringify(propertyDetails),
      JSON.stringify(params.mainApplicant),
      coBorrower ? JSON.stringify(coBorrower) : null,
      JSON.stringify(stageHistory),
      JSON.stringify(infoSheet),
      JSON.stringify(opsHandoff),
      '[]',
      '[]',
      '[]',
      '[]',
      portalTempPasswordHash,
      portalPasswordHash,
      1,
      providedPw ? 1 : 0,
      providedPw ? nowStr : null,
      nowStr,
      nowStr,
    )

    const mainProfile = String(params.mainApplicant?.employmentType || 'salaried')
    const coProfile = coBorrower ? String(coBorrower.employmentType || mainProfile) : null
    const checklist = buildDualApplicantChecklist(mainProfile, coProfile)

    checklist.forEach((item, idx) => {
      const docKey = `${refId}-doc-${String(idx + 1).padStart(2, '0')}`
      q.run(
        `INSERT INTO case_login_documents(
           case_login_id, doc_key, owner_role, category, doc_name, mandatory, status, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?)`,
        id,
        docKey,
        item.owner,
        item.category,
        item.name,
        item.mandatory ? 1 : 0,
        'pending',
        nowStr,
        nowStr,
      )
    })

    const firstName = String(params.mainApplicant?.fullName || 'Client').trim().split(/\s+/)[0] || 'Client'
    const welcomeMessage =
      params.initialClientNote ||
      `Welcome ${firstName}. Your Betterway Mortgages Client Portal (${refId}) is open. Upload your documents below; your advisor will contact you within one working day.`
    q.run(
      `INSERT INTO case_login_notes(case_login_id, author_type, author_user_id, author_name, message, created_at)
       VALUES (?,?,?,?,?,?)`,
      id,
      'client_visible',
      params.actorUserId,
      params.actorName,
      welcomeMessage,
      nowStr,
    )

    if (params.internalStaffNote) {
      q.run(
        `INSERT INTO case_login_notes(case_login_id, author_type, author_user_id, author_name, message, created_at)
         VALUES (?,?,?,?,?,?)`,
        id,
        'staff',
        params.actorUserId,
        params.actorName,
        params.internalStaffNote,
        nowStr,
      )
    }

    if (resolvedLeadId) {
      q.run(
        `UPDATE leads SET status = 'Case Logged In', permanent_ref = COALESCE(permanent_ref, ?), updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
        refId,
        nowStr,
        resolvedLeadId,
      )
    }

    // Keep 12-Step Mortgage Pipeline (`mortgage_cases`) synced with exact permanent ref
    try {
      const existingMc = q.get<{ id: number }>(
        `SELECT id FROM mortgage_cases WHERE (upper(case_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL LIMIT 1`,
        refId,
        refId,
      )
      if (!existingMc) {
        const resVal = String(params.mainApplicant?.residency || '').toLowerCase()
        const normResidency = resVal.includes('national')
          ? 'uae_national'
          : resVal.includes('non')
            ? 'non_resident'
            : 'expat_resident'
        const empVal = String(params.mainApplicant?.employmentType || '').toLowerCase()
        const normEmp = empVal.includes('low')
          ? 'self_employed_low_doc'
          : empVal.includes('self')
            ? 'self_employed_full'
            : 'salaried'
        const validPropTypes = new Set(['Apartment', 'Villa', 'Townhouse', 'Commercial', 'Land'])
        const propType = validPropTypes.has(propertyDetails.propertyType) ? propertyDetails.propertyType : 'Apartment'
        createRecord(
          getDef('mortgage_cases'),
          {
            case_no: refId,
            permanent_ref: refId,
            lead_id: resolvedLeadId,
            client_name: clampString(params.mainApplicant?.fullName, 120) || 'Borrower',
            co_borrower_name: coBorrower ? clampString(coBorrower.fullName, 120) : null,
            has_co_borrower: Boolean(coBorrower),
            advisor_id: params.actorUserId,
            team_manager_id: params.teamManagerUserId ?? tm?.id ?? null,
            ops_manager_id: ops?.id ?? null,
            property_type: propType,
            residency: normResidency,
            employment_profile: normEmp,
            is_first_home: propertyDetails.isFirstHome,
            is_off_plan: propertyDetails.isOffPlan,
            property_value_aed: propertyDetails.propertyValueAed,
            loan_amount_aed: propertyDetails.requestedLoanAed,
            ltv_pct: propertyDetails.ltvPct,
            assessed_income_aed: parseFiniteNumber(params.mainApplicant?.monthlyIncomeAed, { fallback: 0, min: 0, max: 50_000_000 }),
            tenor_years: propertyDetails.tenureYears,
            stage,
            bank_status: 'Prepared',
            notes: `Synced with Case Login ${refId}`,
          },
          SYSTEM_CTX,
        )
      }
    } catch {
      /* non-fatal pipeline sync */
    }

    const row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, id)!
    const docs = q.all<Record<string, any>>(`SELECT * FROM case_login_documents WHERE case_login_id = ? ORDER BY id ASC`, id)
    const notes = q.all<Record<string, any>>(`SELECT * FROM case_login_notes WHERE case_login_id = ? ORDER BY id ASC`, id)
    return { row, docs, notes, tempPasswordIssuedOnce: oneTimeTemp }
  })

  notifyByEmail(
    ops?.email || 'operations@betterwaymortgages.ae',
    `Case Login Opened · ${result.row.ref_id}`,
    `${params.mainApplicant.fullName ?? 'Client'} (${propertyDetails.community}, AED ${reqLoan.toLocaleString('en-US')})`,
    `/case-logins/${result.row.id}`,
    'info',
    `case-login-opened:${result.row.id}`,
  )
  notifyByEmail(
    tm?.email || 'manager@betterwaymortgages.ae',
    `Case Login Active · ${result.row.ref_id}`,
    `${params.mainApplicant.fullName ?? 'Client'} assigned to advisory desk`,
    `/case-logins/${result.row.id}`,
    'info',
    `case-login-tm:${result.row.id}`,
  )

  return result
}

export function getCaseLoginByIdOrRef(idOrRef: string | number): Record<string, any> | null {
  const clean = String(idOrRef || '').trim()
  if (!clean) return null
  if (/^\d+$/.test(clean)) {
    return q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ? AND deleted_at IS NULL`, Number(clean)) ?? null
  }
  const upper = clean.toUpperCase()
  return (
    q.get<Record<string, any>>(
      `SELECT * FROM case_logins WHERE (upper(ref_id) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL`,
      upper,
      upper,
    ) ?? null
  )
}

export function loadCaseLoginChildren(caseLoginId: number): {
  docs: Array<Record<string, any>>
  notes: Array<Record<string, any>>
} {
  const docs = q.all<Record<string, any>>(
    `SELECT * FROM case_login_documents WHERE case_login_id = ? ORDER BY id ASC`,
    caseLoginId,
  )
  const notes = q.all<Record<string, any>>(
    `SELECT * FROM case_login_notes WHERE case_login_id = ? ORDER BY id ASC`,
    caseLoginId,
  )
  return { docs, notes }
}

/**
 * STRICT CLIENT PORTAL SANITIZER:
 * Exposes ONLY client-safe stage, documents (without storage_path), client-visible notes, and bank application bank/status/date.
 * ZERO staff internal notes, ZERO storage paths, ZERO password hashes, ZERO internal rates or other clients.
 */
export function sanitizeCaseLoginForClient(
  row: Record<string, any>,
  docs: Array<Record<string, any>>,
  notes: Array<Record<string, any>>,
) {
  const stageHistory = safeJson<Array<{ stage: string; updatedAt: string }>>(row.stage_history_json, []).map(s => ({
    stage: s.stage,
    updatedAt: s.updatedAt,
  }))
  const propertyDetails = safeJson<Record<string, any>>(row.property_details_json, {})
  const mainApplicant = safeJson<Record<string, any>>(row.main_applicant_json, {})
  const coBorrower = row.co_borrower_json ? safeJson<Record<string, any> | null>(row.co_borrower_json, null) : null
  const bankLogins = safeJson<Array<Record<string, any>>>(row.bank_logins_json, [])

  return {
    id: String(row.id),
    refId: row.ref_id,
    permanentRef: row.permanent_ref || row.ref_id,
    createdDateDubai: row.created_date_dubai,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    advisorName: row.created_by_name,
    pipelineStage: row.pipeline_stage,
    stageHistory,
    propertyDetails,
    mainApplicant,
    coBorrower,
    documents: docs.map(d => ({
      id: String(d.id),
      docKey: d.doc_key ?? undefined,
      owner: d.owner_role,
      category: d.category,
      name: d.doc_name,
      mandatory: Boolean(d.mandatory),
      status: d.status,
      fileName: d.file_name ?? undefined,
      fileSizeBytes: d.file_size_bytes ?? undefined,
      mimeType: d.mime_type ?? undefined,
      uploadedAt: d.uploaded_at ?? undefined,
      uploadedBy: d.uploaded_by ?? undefined,
    })),
    notes: notes
      .filter(n => n.author_type === 'client' || n.author_type === 'client_visible')
      .map(n => ({
        id: String(n.id),
        authorType: n.author_type === 'client' ? 'client' : 'staff',
        authorName: n.author_name,
        message: n.message,
        createdAt: n.created_at,
      })),
    bankApplications: bankLogins.map(b => ({
      bankName: String(b.bankName || ''),
      status: String(b.status || 'Prepared'),
      appliedAt: String(b.appliedAt || b.submittedAt || ''),
    })),
    portalActivated: Boolean(row.portal_activated),
    portalActivatedAt: row.portal_activated_at ?? undefined,
    isolationPolicy: 'STRICT_SINGLE_APPLICATION_BY_REF_ID',
  }
}

export function sanitizeCaseLoginForStaff(
  row: Record<string, any>,
  docs: Array<Record<string, any>>,
  notes: Array<Record<string, any>>,
) {
  return {
    id: String(row.id),
    refId: row.ref_id,
    permanentRef: row.permanent_ref || row.ref_id,
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name,
    createdByRole: row.created_by_role,
    teamManagerUserId: row.team_manager_user_id,
    operationsManagerId: row.operations_manager_id,
    createdDateDubai: row.created_date_dubai,
    sourceLeadId: row.source_lead_id,
    leadChannel: row.lead_channel,
    partnerRef: row.partner_ref,
    pipelineStage: row.pipeline_stage,
    corporateStage: row.corporate_stage,
    propertyDetails: safeJson(row.property_details_json, {}),
    mainApplicant: safeJson(row.main_applicant_json, {}),
    coBorrower: row.co_borrower_json ? safeJson(row.co_borrower_json, null) : null,
    stageHistory: safeJson(row.stage_history_json, []),
    informationSheet: safeJson(row.information_sheet_json, null),
    opsHandoff: safeJson(row.ops_handoff_json, null),
    bankLogins: safeJson(row.bank_logins_json, []),
    bankMailThread: safeJson(row.bank_mail_thread_json, []),
    bankAdditionalDocRequests: safeJson(row.bank_doc_requests_json, []),
    handoffAlerts: safeJson(row.handoff_alerts_json, []),
    documents: docs.map(d => ({
      id: String(d.id),
      docKey: d.doc_key,
      owner: d.owner_role,
      category: d.category,
      name: d.doc_name,
      mandatory: Boolean(d.mandatory),
      status: d.status,
      fileName: d.file_name ?? undefined,
      fileSizeBytes: d.file_size_bytes ?? undefined,
      mimeType: d.mime_type ?? undefined,
      hasFile: Boolean(d.storage_path),
      uploadedAt: d.uploaded_at ?? undefined,
      uploadedBy: d.uploaded_by ?? undefined,
      notes: d.notes ?? undefined,
    })),
    notes: notes.map(n => ({
      id: String(n.id),
      authorType: n.author_type,
      authorUserId: n.author_user_id,
      authorName: n.author_name,
      message: n.message,
      createdAt: n.created_at,
    })),
    clientPortal: {
      refId: row.ref_id,
      activated: Boolean(row.portal_activated),
      activatedAt: row.portal_activated_at ?? undefined,
      lastLoginAt: row.portal_last_login_at ?? undefined,
      portalUrl: '/portal',
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export type BankMailIntent =
  | 'DISBURSAL_CONFIRMED'
  | 'FOL_ISSUED'
  | 'VALUATION_SCHEDULED'
  | 'PRE_APPROVAL_ISSUED'
  | 'ADDITIONAL_DOCS_REQUESTED'
  | 'DECLINED_OR_RISK'
  | 'CLARIFICATION_NEEDED'

const DOC_EXTRACTION_RULES: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Salary Certificate', pattern: /salary\s+cert(?:ificate)?/i },
  { label: 'Last 6 Months Payslips', pattern: /payslip|pay\s*slip/i },
  { label: 'Last 6 Months Bank Statements', pattern: /bank\s+statement/i },
  { label: 'AECB Credit Report', pattern: /\baecb\b|credit\s+(?:report|bureau)/i },
  { label: 'Passport Copy', pattern: /\bpassport\b/i },
  { label: 'Emirates ID', pattern: /emirates\s*id|\beid\b/i },
  { label: 'Trade License & MOA', pattern: /trade\s+licen[cs]e|\bmoa\b/i },
  { label: 'VAT Returns', pattern: /\bvat\s+return/i },
  { label: 'Audited Financials', pattern: /audited\s+financial/i },
  { label: 'Form F / MOU', pattern: /form\s*f|\bmou\b|sale\s+contract/i },
  { label: 'Title Deed / Oqood', pattern: /title\s+deed|\boqood\b/i },
  { label: 'Developer SOA / NOC', pattern: /\bsoa\b|statement\s+of\s+account|\bnoc\b/i },
]

export function analyzeBankMailDeterministic(input: {
  subject: string
  body: string
  bankName?: string
  caseRefId?: string
}): {
  intent: BankMailIntent
  requestedDocuments: string[]
  targetStage?: StageCode
  targetBankStatus?: string
  urgency: 'LOW' | 'MEDIUM' | 'HIGH'
  summary: string
} {
  const combined = `${input.subject}\n${input.body}`
  const requestedDocuments = DOC_EXTRACTION_RULES.filter(r => r.pattern.test(combined)).map(r => r.label)

  let intent: BankMailIntent = 'CLARIFICATION_NEEDED'
  let targetStage: StageCode | undefined
  let targetBankStatus: string | undefined
  let urgency: 'LOW' | 'MEDIUM' | 'HIGH' = 'MEDIUM'

  if (/disburs(?:ed|al)|manager['’]?s?\s+cheque\s+issued|trustee\s+completed/i.test(combined)) {
    intent = 'DISBURSAL_CONFIRMED'
    targetStage = '10_DISBURSAL'
    targetBankStatus = 'Disbursed'
    urgency = 'HIGH'
  } else if (/\bfol\b|final\s+offer\s+letter/i.test(combined)) {
    intent = 'FOL_ISSUED'
    targetStage = '08_FOL'
    targetBankStatus = 'FOL Issued'
    urgency = 'HIGH'
  } else if (/valuation\s+(?:scheduled|booked|report|completed)|panel\s+valuer/i.test(combined)) {
    intent = 'VALUATION_SCHEDULED'
    targetStage = '07_VALUATION'
    targetBankStatus = 'Valuation'
    urgency = 'MEDIUM'
  } else if (/pre[-\s]?approv|aip\s+(?:issued|approved)|approval\s+in\s+principle/i.test(combined)) {
    intent = 'PRE_APPROVAL_ISSUED'
    targetStage = '06_PRE_APPROVAL'
    targetBankStatus = 'Pre-Approved'
    urgency = 'HIGH'
  } else if (/\bdeclined\b|\brejected\b|unable\s+to\s+proceed|policy\s+exception\s+declined/i.test(combined)) {
    intent = 'DECLINED_OR_RISK'
    targetBankStatus = 'Declined'
    urgency = 'HIGH'
  } else if (
    requestedDocuments.length > 0 ||
    /additional\s+doc|please\s+provide|kindly\s+submit|pending\s+document|revert/i.test(combined)
  ) {
    intent = 'ADDITIONAL_DOCS_REQUESTED'
    targetBankStatus = 'Bank Revert — Docs Requested'
    urgency = 'HIGH'
  }

  const bankLabel = input.bankName || 'Partner Bank'
  const summary =
    requestedDocuments.length > 0
      ? `${bankLabel} (${intent}): requested ${requestedDocuments.join(', ')}`
      : `${bankLabel} (${intent}): ${clampString(input.subject || input.body, 140)}`

  return { intent, requestedDocuments, targetStage, targetBankStatus, urgency, summary }
}

export function ingestBankMailWebhook(input: {
  caseRefId?: string
  bankName?: string
  fromName?: string
  fromEmail: string
  subject: string
  body: string
  attachments?: string[]
  externalMessageId?: string
}): {
  deduplicated: boolean
  caseLogin: Record<string, any>
  analysis: ReturnType<typeof analyzeBankMailDeterministic>
} {
  const refFromText =
    extractPermanentRef(input.caseRefId) ||
    extractPermanentRef(`${input.subject} ${input.body}`) ||
    (input.caseRefId ? input.caseRefId.trim().toUpperCase() : null)

  if (!refFromText) {
    throw bad('Could not match permanent case reference (BW-REF-YYYY-XXXXXX or BW-LGN-YYYY-XXXXXX) in webhook payload.')
  }

  return tx(() => {
    const row = getCaseLoginByIdOrRef(refFromText)
    if (!row) throw notFound(`Case Login ${refFromText} not found.`)

    const now = nowIso()
    const thread = safeJson<Array<Record<string, any>>>(row.bank_mail_thread_json, [])
    const docReqs = safeJson<Array<Record<string, any>>>(row.bank_doc_requests_json, [])
    const bankLogins = safeJson<Array<Record<string, any>>>(row.bank_logins_json, [])
    const handoffAlerts = safeJson<Array<Record<string, any>>>(row.handoff_alerts_json, [])

    const dup = thread.find(
      m =>
        (input.externalMessageId && m.externalMessageId === input.externalMessageId) ||
        (String(m.fromEmail || '').toLowerCase() === input.fromEmail.toLowerCase() &&
          String(m.subject || '').trim() === input.subject.trim() &&
          String(m.body || '').trim() === input.body.trim()),
    )
    if (dup) {
      return { deduplicated: true, caseLogin: row, analysis: dup.analysis }
    }

    const analysis = analyzeBankMailDeterministic({
      subject: input.subject,
      body: input.body,
      bankName: input.bankName,
      caseRefId: row.ref_id,
    })

    const msgId = `bmail-${crypto.randomUUID().slice(0, 10)}`
    const msg = {
      id: msgId,
      direction: 'INBOUND_FROM_BANK',
      bankName: input.bankName || 'Partner Bank',
      fromName: input.fromName || input.bankName || 'Bank Underwriting',
      fromEmail: input.fromEmail,
      subject: input.subject,
      body: input.body,
      attachments: input.attachments ?? [],
      externalMessageId: input.externalMessageId,
      sentAt: now,
      analysis,
    }
    thread.unshift(msg)

    for (const docName of analysis.requestedDocuments) {
      if (!docReqs.some(r => r.docName === docName && r.status === 'PENDING')) {
        docReqs.push({
          id: `breq-${crypto.randomUUID().slice(0, 8)}`,
          bankName: input.bankName || 'Partner Bank',
          mailMessageId: msgId,
          docName,
          requestedAt: now,
          status: 'PENDING',
        })
      }
    }

    if (input.bankName) {
      const existingBl = bankLogins.find(b => String(b.bankName || '').toLowerCase() === input.bankName!.toLowerCase())
      if (existingBl) {
        if (analysis.targetBankStatus) existingBl.status = analysis.targetBankStatus
        existingBl.updatedAt = now
      } else {
        bankLogins.push({
          id: `bl-${crypto.randomUUID().slice(0, 8)}`,
          bankName: input.bankName,
          bankEmail: input.fromEmail,
          status: analysis.targetBankStatus || 'Underwriting',
          appliedAt: now,
        })
      }
    }

    let nextPipelineStage = row.pipeline_stage
    const stageHistory = safeJson<Array<Record<string, any>>>(row.stage_history_json, [])
    if (analysis.targetStage) {
      const curOrd = STAGE_ORDER_MAP[row.pipeline_stage as StageCode] ?? 0
      const tgtOrd = STAGE_ORDER_MAP[analysis.targetStage] ?? 0
      if (tgtOrd > curOrd) {
        nextPipelineStage = analysis.targetStage
        stageHistory.push({
          stage: analysis.targetStage,
          updatedAt: now,
          updatedBy: input.bankName || 'Bank Mail Webhook',
          note: analysis.summary,
        })
      }
    }

    const nextCorporateStage =
      analysis.intent === 'ADDITIONAL_DOCS_REQUESTED'
        ? 'BANK_REVERT_DOCS_REQUESTED'
        : analysis.targetStage
          ? 'BANK_APPROVED_STAGE'
          : row.corporate_stage

    handoffAlerts.unshift({
      id: `ha-${crypto.randomUUID().slice(0, 8)}`,
      eventType: 'BANK_MAIL_WEBHOOK',
      title: `${row.ref_id} · ${analysis.intent}`,
      summary: analysis.summary,
      createdAt: now,
    })

    q.run(
      `UPDATE case_logins
       SET pipeline_stage = ?, corporate_stage = ?, stage_history_json = ?,
           bank_logins_json = ?, bank_mail_thread_json = ?, bank_doc_requests_json = ?,
           handoff_alerts_json = ?, updated_at = ?
       WHERE id = ?`,
      nextPipelineStage,
      nextCorporateStage,
      JSON.stringify(stageHistory),
      JSON.stringify(bankLogins),
      JSON.stringify(thread.slice(0, 100)),
      JSON.stringify(docReqs),
      JSON.stringify(handoffAlerts.slice(0, 80)),
      now,
      row.id,
    )

    if (nextPipelineStage !== row.pipeline_stage) {
      try {
        q.run(
          `UPDATE mortgage_cases SET stage = ?, bank_status = COALESCE(?, bank_status), updated_at = ? WHERE (upper(case_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL`,
          nextPipelineStage,
          analysis.targetBankStatus ?? null,
          now,
          String(row.ref_id).toUpperCase(),
          String(row.permanent_ref || row.ref_id).toUpperCase(),
        )
      } catch {
        /* ignore */
      }
    }

    const tmDesk = resolveDeskUserByRole('TEAM_MANAGER', 'manager@betterwaymortgages.ae')
    const opsDesk = resolveDeskUserByRole('OPERATIONS_MANAGER', 'operations@betterwaymortgages.ae')
    notifyByEmail(
      tmDesk?.email || 'manager@betterwaymortgages.ae',
      `Bank Mail (${row.ref_id}) · ${analysis.intent}`,
      analysis.summary,
      `/case-logins/${row.id}`,
      'info',
      `bank-mail-tm:${msgId}`,
    )
    notifyByEmail(
      opsDesk?.email || 'operations@betterwaymortgages.ae',
      `Bank Mail (${row.ref_id}) · ${analysis.intent}`,
      analysis.summary,
      `/case-logins/${row.id}`,
      'info',
      `bank-mail-ops:${msgId}`,
    )
    notifyOwners(
      `Owner Briefing · ${row.ref_id} (${analysis.intent})`,
      analysis.summary,
      `/case-logins/${row.id}`,
      'audit',
      `bank-mail-owner:${msgId}`,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, row.id)!
    return { deduplicated: false, caseLogin: updated, analysis }
  })
}

export function updateCaseLoginStaff(
  caseId: number,
  actor: SessionUser,
  patch: {
    pipelineStage?: string
    stageNote?: string
    allowStageRollback?: boolean
    addNote?: { message: string; clientVisible?: boolean }
    documentUpdate?: { docId: string; status: string; notes?: string }
    bankLogin?: {
      bankName: string
      status: string
      bankPortalRef?: string
      appliedAt?: string
      rmName?: string
      rmEmail?: string
      rmPhone?: string
      folAmountAed?: number
      folDate?: string
      notes?: string
    }
  },
): { row: Record<string, any>; docs: Array<Record<string, any>>; notes: Array<Record<string, any>> } {
  return tx(() => {
    const row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ? AND deleted_at IS NULL`, caseId)
    if (!row) throw notFound('Case Login not found')

    const now = nowIso()
    let stage = row.pipeline_stage
    const stageHistory = safeJson<Array<Record<string, any>>>(row.stage_history_json, [])
    const bankLogins = safeJson<Array<Record<string, any>>>(row.bank_logins_json, [])

    if (patch.pipelineStage && patch.pipelineStage !== row.pipeline_stage) {
      if (!VALID_STAGES.has(patch.pipelineStage)) throw bad('Invalid pipeline stage')
      const curOrd = STAGE_ORDER_MAP[row.pipeline_stage as StageCode] ?? 0
      const nextOrd = STAGE_ORDER_MAP[patch.pipelineStage as StageCode] ?? 0
      if (nextOrd < curOrd && !(actor.isOwner && patch.allowStageRollback === true)) {
        throw bad(`Cannot regress pipeline stage (${row.pipeline_stage} -> ${patch.pipelineStage}) without Owner rollback`)
      }
      stage = patch.pipelineStage
      stageHistory.push({
        stage,
        updatedAt: now,
        updatedBy: actor.name,
        note: clampString(patch.stageNote ?? '', 400) || `Stage updated to ${stage}`,
      })
    }

    if (patch.documentUpdate?.docId) {
      const targetDoc = /^\d+$/.test(patch.documentUpdate.docId)
        ? q.get<Record<string, any>>(
            `SELECT * FROM case_login_documents WHERE id = ? AND case_login_id = ?`,
            Number(patch.documentUpdate.docId),
            caseId,
          )
        : q.get<Record<string, any>>(
            `SELECT * FROM case_login_documents WHERE doc_key = ? AND case_login_id = ?`,
            patch.documentUpdate.docId,
            caseId,
          )
      if (!targetDoc) throw notFound('Document checklist item not found')
      const validStatuses = new Set(['pending', 'uploaded', 'verified', 'rejected'])
      if (!validStatuses.has(patch.documentUpdate.status)) throw bad('Invalid document status')
      q.run(
        `UPDATE case_login_documents SET status = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`,
        patch.documentUpdate.status,
        patch.documentUpdate.notes !== undefined ? clampString(patch.documentUpdate.notes, 400) : null,
        now,
        targetDoc.id,
      )
    }

    if (patch.addNote?.message) {
      const msg = clampString(patch.addNote.message, 2000)
      if (!msg) throw bad('Note message is required')
      q.run(
        `INSERT INTO case_login_notes(case_login_id, author_type, author_user_id, author_name, message, created_at)
         VALUES (?,?,?,?,?,?)`,
        caseId,
        patch.addNote.clientVisible ? 'client_visible' : 'staff',
        actor.id,
        actor.name,
        msg,
        now,
      )
    }

    if (patch.bankLogin?.bankName) {
      const bankName = clampString(patch.bankLogin.bankName, 80)
      const existing = bankLogins.find(b => String(b.bankName || '').toLowerCase() === bankName.toLowerCase())
      if (existing) {
        existing.status = clampString(patch.bankLogin.status || existing.status, 60)
        if (patch.bankLogin.bankPortalRef !== undefined) existing.bankPortalRef = clampString(patch.bankLogin.bankPortalRef, 80)
        if (patch.bankLogin.rmName !== undefined) existing.rmName = clampString(patch.bankLogin.rmName, 100)
        if (patch.bankLogin.rmEmail !== undefined) existing.rmEmail = clampString(patch.bankLogin.rmEmail, 160)
        if (patch.bankLogin.rmPhone !== undefined) existing.rmPhone = clampString(patch.bankLogin.rmPhone, 40)
        if (patch.bankLogin.folAmountAed !== undefined) existing.folAmountAed = Number(patch.bankLogin.folAmountAed) || 0
        if (patch.bankLogin.folDate !== undefined) existing.folDate = clampString(patch.bankLogin.folDate, 40)
        if (patch.bankLogin.notes !== undefined) existing.notes = clampString(patch.bankLogin.notes, 400)
        existing.updatedAt = now
      } else {
        bankLogins.push({
          id: `bl-${crypto.randomUUID().slice(0, 8)}`,
          bankName,
          status: clampString(patch.bankLogin.status || 'Emailed to Bank', 60),
          bankPortalRef: patch.bankLogin.bankPortalRef ? clampString(patch.bankLogin.bankPortalRef, 80) : undefined,
          rmName: patch.bankLogin.rmName ? clampString(patch.bankLogin.rmName, 100) : undefined,
          rmEmail: patch.bankLogin.rmEmail ? clampString(patch.bankLogin.rmEmail, 160) : undefined,
          rmPhone: patch.bankLogin.rmPhone ? clampString(patch.bankLogin.rmPhone, 40) : undefined,
          folAmountAed: patch.bankLogin.folAmountAed ? Number(patch.bankLogin.folAmountAed) : undefined,
          folDate: patch.bankLogin.folDate ? clampString(patch.bankLogin.folDate, 40) : undefined,
          notes: patch.bankLogin.notes ? clampString(patch.bankLogin.notes, 400) : undefined,
          appliedAt: patch.bankLogin.appliedAt || now,
        })
      }
    }

    q.run(
      `UPDATE case_logins
       SET pipeline_stage = ?, stage_history_json = ?, bank_logins_json = ?, updated_at = ?
       WHERE id = ?`,
      stage,
      JSON.stringify(stageHistory),
      JSON.stringify(bankLogins),
      now,
      caseId,
    )

    if (stage !== row.pipeline_stage) {
      try {
        q.run(
          `UPDATE mortgage_cases SET stage = ?, updated_at = ? WHERE (upper(case_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL`,
          stage,
          now,
          String(row.ref_id).toUpperCase(),
          String(row.permanent_ref || row.ref_id).toUpperCase(),
        )
      } catch {
        /* ignore */
      }
    }

    audit(
      { user: actor },
      { key: 'case_logins', label: 'Case Login' } as any,
      caseId,
      'update',
      { stage, doc: patch.documentUpdate?.docId },
      row.ref_id,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, caseId)!
    const { docs, notes } = loadCaseLoginChildren(caseId)
    return { row: updated, docs, notes }
  })
}

export function appendOutboundBankMail(
  caseId: number,
  actor: SessionUser,
  input: {
    bankName: string
    toEmail?: string
    subject: string
    body: string
    attachments?: string[]
  },
): { row: Record<string, any>; docs: Array<Record<string, any>>; notes: Array<Record<string, any>>; message: Record<string, any> } {
  return tx(() => {
    const row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ? AND deleted_at IS NULL`, caseId)
    if (!row) throw notFound('Case Login not found')

    const now = nowIso()
    const refTag = `[${String(row.ref_id).toUpperCase()}]`
    const rawSubj = clampString(input.subject, 260) || `Mortgage Application Submission`
    const stampedSubject = rawSubj.toUpperCase().includes(String(row.ref_id).toUpperCase())
      ? rawSubj
      : `${refTag} ${rawSubj}`

    const thread = safeJson<Array<Record<string, any>>>(row.bank_mail_thread_json, [])
    const bankLogins = safeJson<Array<Record<string, any>>>(row.bank_logins_json, [])
    const bankName = clampString(input.bankName, 80) || 'Partner Bank'

    const message = {
      id: `bmail-${crypto.randomUUID().slice(0, 10)}`,
      direction: 'OUTBOUND_TO_BANK',
      bankName,
      fromName: actor.name,
      fromEmail: actor.email,
      toEmail: clampString(input.toEmail ?? '', 160),
      subject: stampedSubject,
      body: clampString(input.body, 20000),
      attachments: input.attachments ?? [],
      sentAt: now,
    }
    thread.unshift(message)

    const existingBl = bankLogins.find(b => String(b.bankName || '').toLowerCase() === bankName.toLowerCase())
    if (existingBl) {
      existingBl.updatedAt = now
      if (input.toEmail && !existingBl.rmEmail) existingBl.rmEmail = clampString(input.toEmail, 160)
    } else {
      bankLogins.push({
        id: `bl-${crypto.randomUUID().slice(0, 8)}`,
        bankName,
        rmEmail: input.toEmail ? clampString(input.toEmail, 160) : undefined,
        status: 'Emailed to Bank',
        appliedAt: now,
      })
    }

    q.run(
      `UPDATE case_logins SET bank_mail_thread_json = ?, bank_logins_json = ?, updated_at = ? WHERE id = ?`,
      JSON.stringify(thread.slice(0, 100)),
      JSON.stringify(bankLogins),
      now,
      caseId,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, caseId)!
    const { docs, notes } = loadCaseLoginChildren(caseId)
    return { row: updated, docs, notes, message }
  })
}
