import crypto from 'node:crypto'
import { q, tx } from '../db'
import { audit, createRecord, getDef, MASK, SYSTEM_CTX, updateRecord, type Ctx, type SessionUser } from '../engine'
import { hashPassword } from '../auth'
import { bad, conflict, notFound, nowIso, safeJson } from '../util'
import { notifyByEmail, notifyOwners } from '../notify'
import {
  applyBankStatus,
  caseLoginLink,
  caseParticipantIds,
  closeBankDocRequestsOnUpload,
  DOC_REQUEST_STATUSES,
  findBankLogin,
  newBankLogin,
  normalizeBankStatus,
  notifyCaseParticipants,
  pushBankHistory,
  stageEvidenceGaps,
} from './case-workflow'
import {
  buildApplicantChecklist,
  EMPLOYMENT_PROFILE_OPTIONS,
  MAX_CO_APPLICANTS,
  PIPELINE_STAGES,
  readCoApplicants,
  residencyValue,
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
import { pingEntityChange } from '../lib/live-data'
import { answeredElsewhere, receiveEnquiry } from './enquiries'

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
  /** The very same submission sent again (same event id), not a second enquiry. */
  repeatedEvent?: boolean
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
            repeatedEvent: true,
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
        // Consent is recorded only when the person gave it. Asking for a mortgage is not a yes to marketing.
        marketing_consent: input.marketingConsent ?? 'Unknown',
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

    // The callers put the enquiry in the enquiry inbox, which tells everyone who answers enquiries.
    const tmEmail = tm?.email || 'manager@betterwaymortgages.ae'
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
  /** Everyone applying with the main applicant; each gets the main applicant's document checklist. */
  coApplicants?: Array<Record<string, any>> | null
  /** Who referred the client, kept on the staff information sheet. */
  referral?: { referredBy?: string; referrerPhone?: string; marketingConsent?: string } | null
  onlineConsent?: Record<string, any> | null
  clientProvidedPassword?: string
  initialClientNote?: string
  internalStaffNote?: string
  /** Created by the system on someone's behalf (website application): notify the actor seat too. */
  systemCreated?: boolean
  /** A case that is on All Mortgage Cases already: its file keeps that reference and that day (domain/board-cases.ts). */
  boardCase?: { ref: string; openedAt: string; openedBy: number | null; coordinatorUserId: number | null; quiet: boolean }
}

/** What a new case was opened with, for writing back to the enquiry it came from. */
export interface CaseDetailsForLead {
  mainApplicant: Record<string, any>
  propertyDetails: Record<string, any>
  coApplicants?: Array<Record<string, any>> | null
  leadChannel?: string
  partnerRef?: string
  referral?: { referredBy?: string; referrerPhone?: string; marketingConsent?: string } | null
}

/**
 * The enquiry fields a new case fills in, from what the case was opened with: the same fields the phone
 * app's enquiry form saves. A value left empty is not sent, so it keeps what the enquiry already has.
 * Co-applicants: every name in "Co-Borrower / Contact", the first one's relationship, and their incomes
 * and EMIs added together (what the enquiry's eligibility uses).
 */
export function leadFieldsFromCase(src: CaseDetailsForLead): Record<string, unknown> {
  const m = src.mainApplicant ?? {}
  const p = src.propertyDetails ?? {}
  const cos = readCoApplicants(src.coApplicants ?? [])
  const total = (key: string) =>
    cos.some(c => Number(c[key]) > 0) ? cos.reduce((sum, c) => sum + (Number(c[key]) > 0 ? Number(c[key]) : 0), 0) : undefined
  const consent = src.referral?.marketingConsent
  return {
    company: m.fullName,
    phone: m.phone,
    whatsapp: m.whatsapp,
    email: m.email || m.workEmail,
    nationality: m.nationality,
    date_of_birth: m.dateOfBirth,
    marital_status: m.maritalStatus,
    dependents: m.dependents,
    residency: m.residency ? residencyValue(m.residency) : undefined,
    employment_type: EMPLOYMENT_PROFILE_OPTIONS.some(o => o.value === m.employmentType) ? m.employmentType : undefined,
    employer_name: m.employerOrCompanyName,
    job_title: m.jobTitle,
    years_in_job: m.yearsInJob,
    monthly_income_aed: m.monthlyIncomeAed,
    other_income_aed: m.otherIncomeAed,
    salary_bank: m.salaryBank,
    personal_loan_emi_aed: m.personalLoanEmiAed,
    car_loan_emi_aed: m.carLoanEmiAed,
    existing_mortgage_emi_aed: m.existingMortgageEmiAed,
    other_emi_aed: m.otherEmiAed,
    credit_card_limits_aed: m.creditCardLimitsAed,
    aecb_status: m.aecbStatus,
    liabilities_notes: m.liabilitiesNotes,
    source: src.leadChannel,
    partner_ref: src.partnerRef ? String(src.partnerRef).toUpperCase() : undefined,
    referred_by: src.referral?.referredBy,
    referrer_phone: src.referral?.referrerPhone,
    // "Not asked" never replaces a consent the enquiry already recorded.
    marketing_consent: consent && consent !== 'Unknown' ? consent : undefined,
    interest: p.transactionType,
    property_status: p.propertyStatus,
    emirate: p.emirate,
    property_type: p.propertyType,
    target_community: p.community,
    project_building: p.projectOrBuilding,
    property_value_aed: p.propertyValueAed,
    est_value: p.requestedLoanAed,
    down_payment_aed: p.downPaymentAed,
    tenure_years: p.tenureYears,
    first_property: typeof p.isFirstHome === 'boolean' ? (p.isFirstHome ? 'Yes' : 'No') : undefined,
    preferred_banks: Array.isArray(p.preferredBanks) && p.preferredBanks.length ? p.preferredBanks.join(', ') : undefined,
    contact_name: cos.length ? clampString(cos.map(c => String(c.fullName)).join(', '), 400) : undefined,
    co_borrower_relation: cos[0]?.relationshipToMain,
    co_borrower_income_aed: total('monthlyIncomeAed'),
    co_borrower_emi_aed: total('existingEmisAed'),
  }
}

/**
 * Writes what a new case was opened with back to its enquiry, so the enquiry and the case agree.
 * Only fields the enquiry has, values given, choices the enquiry offers, and never a hidden (masked)
 * value. Returns the names of the fields that changed.
 */
export function updateLeadFromCase(leadId: number, src: CaseDetailsForLead, ctx: Ctx): string[] {
  const def = getDef('leads')
  const before = q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ? AND deleted_at IS NULL`, leadId)
  if (!before) return []
  const payload: Record<string, unknown> = {}
  for (const [name, raw] of Object.entries(leadFieldsFromCase(src))) {
    if (raw === undefined || raw === null) continue
    const value = typeof raw === 'string' ? raw.trim() : raw
    if (value === '' || value === MASK || (typeof value === 'number' && !Number.isFinite(value))) continue
    const field = def.fields.find(f => f.name === name)
    if (!field || field.readonly || field.computed || field.virtual || field.secret) continue
    if (field.type === 'select' && field.options?.length) {
      const allowed = field.options.map(o => (typeof o === 'string' ? o : o.value))
      if (!allowed.includes(String(value))) continue
    }
    payload[name] = value
  }
  if (!Object.keys(payload).length) return []
  updateRecord(def, leadId, { ...payload, __reason: 'Filled in from the new case' }, ctx)
  const after = q.get<Record<string, any>>(`SELECT * FROM leads WHERE id = ?`, leadId)!
  return Object.keys(payload).filter(k => String(after[k] ?? '') !== String(before[k] ?? ''))
}

export function createCaseLoginRecord(params: CreateCaseLoginParams): {
  row: Record<string, any>
  docs: Array<Record<string, any>>
  notes: Array<Record<string, any>>
  tempPasswordIssuedOnce?: string
} {
  const tm = resolveDeskUserByRole('TEAM_MANAGER', 'manager@betterwaymortgages.ae')
  const board = params.boardCase
  const opsId = board?.coordinatorUserId ?? resolveDeskUserByRole('OPERATIONS_MANAGER', 'operations@betterwaymortgages.ae')?.id ?? null
  const now = new Date()
  const nowStr = now.toISOString()
  const openedAt = board?.openedAt ?? nowStr
  const dubaiDate = dubaiDateString(new Date(openedAt))
  const year = dubaiDate.slice(0, 4)

  // Never invent property figures: unknown value/loan stay 0 and community stays "To be confirmed",
  // so the coordinator sees what still has to be collected instead of a made-up AED 2.5M deal.
  const propVal = parseFiniteNumber(params.propertyDetails?.propertyValueAed, {
    fallback: 0,
    min: 0,
    max: 500_000_000,
  })
  const reqLoan = parseFiniteNumber(params.propertyDetails?.requestedLoanAed, {
    fallback: 0,
    min: 0,
    max: propVal > 0 ? propVal : 500_000_000,
  })
  const propertyDetails = {
    emirate: clampString(params.propertyDetails?.emirate, 60) || 'Dubai',
    community: clampString(params.propertyDetails?.community, 120) || 'To be confirmed',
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
    // Filled in on the step-by-step form; left out when not given.
    ...(clampString(params.propertyDetails?.propertyStatus, 40)
      ? { propertyStatus: clampString(params.propertyDetails?.propertyStatus, 40) }
      : {}),
    ...(Number(params.propertyDetails?.downPaymentAed) > 0
      ? { downPaymentAed: parseFiniteNumber(params.propertyDetails?.downPaymentAed, { fallback: 0, min: 0, max: 500_000_000 }) }
      : {}),
  }

  const stage = params.pipelineStage && VALID_STAGES.has(params.pipelineStage) ? params.pipelineStage : '04_COLLECT_PAPERS'
  const coApplicants = readCoApplicants(params.coApplicants ?? []).slice(0, MAX_CO_APPLICANTS)

  const providedPw = typeof params.clientProvidedPassword === 'string' && params.clientProvidedPassword.trim().length > 0
    ? params.clientProvidedPassword.trim()
    : null
  const oneTimeTemp = providedPw ? undefined : generateTempPassword()
  const portalPasswordHash = providedPw ? hashPassword(providedPw) : null
  // NEVER store plaintext temp password anywhere in the DB.
  const portalTempPasswordHash = providedPw ? portalPasswordHash! : hashPassword(oneTimeTemp!)

  const result = tx(() => {
    const existingRefs = existingCaseLoginRefsSet()
    let resolvedRef = normalizePermanentRef(board?.ref) || normalizePermanentRef(params.preferredRefId) || normalizePermanentRef(params.permanentRef)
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
      board?.ref ??
      (resolvedRef && !existingRefs.has(resolvedRef.toUpperCase())
        ? resolvedRef.toUpperCase()
        : generatePermanentRef('BW-REF', year, allUsedRefs))

    const stageHistory = [
      {
        stage,
        updatedAt: nowStr,
        updatedBy: params.actorName,
        note: board ? `Mortgage Application ${refId} opened from All Mortgage Cases` : `Mortgage Application ${refId} opened`,
      },
    ]
    const infoSheet = {
      caseRefId: refId,
      preparedBy: params.actorName,
      preparedAt: nowStr,
      updatedAt: nowStr,
      onlineConsent: params.onlineConsent ?? null,
      ...(params.referral?.referredBy ? { referredBy: clampString(params.referral.referredBy, 140) } : {}),
      ...(params.referral?.referrerPhone ? { referrerPhone: clampString(params.referral.referrerPhone, 40) } : {}),
      ...(params.referral?.marketingConsent ? { marketingConsent: clampString(params.referral.marketingConsent, 20) } : {}),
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
      opsId,
      dubaiDate,
      resolvedLeadId,
      clampString(params.leadChannel ?? 'Direct', 60) || 'Direct',
      clampString(params.partnerRef ?? '', 40).toUpperCase() || null,
      stage,
      'CASE_LOGIN_OPENED',
      JSON.stringify(propertyDetails),
      JSON.stringify(params.mainApplicant),
      coApplicants.length ? JSON.stringify(coApplicants) : null,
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
      openedAt,
      nowStr,
    )

    const mainProfile = String(params.mainApplicant?.employmentType || 'salaried')
    const checklist = buildApplicantChecklist(mainProfile, coApplicants, params.mainApplicant?.residency)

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
    // Nobody has given the client a password for a case that comes from the board, so there is nobody to welcome yet.
    if (!board)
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

    if (resolvedLeadId && !board?.quiet) {
      q.run(
        `UPDATE leads SET status = 'Case Logged In', permanent_ref = COALESCE(permanent_ref, ?), updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
        refId,
        nowStr,
        resolvedLeadId,
      )
    }

    // Keep 12-step Mortgage Cases (`mortgage_cases`) synced with exact permanent ref
    try {
      const existingMc = q.get<{ id: number }>(
        `SELECT id FROM mortgage_cases WHERE (upper(case_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL LIMIT 1`,
        refId,
        refId,
      )
      if (!existingMc) {
        const resVal = String(params.mainApplicant?.residency || '').toLowerCase()
        const empVal = String(params.mainApplicant?.employmentType || '').toLowerCase()
        const normResidency = empVal.startsWith('non_resident') ? 'non_resident' : residencyValue(resVal)
        const normEmp = EMPLOYMENT_PROFILE_OPTIONS.some(o => o.value === empVal)
          ? empVal
          : empVal.includes('low')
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
            co_borrower_name: coApplicants.length
              ? clampString(coApplicants.map(c => clampString(c.fullName, 120)).join(', '), 800)
              : null,
            has_co_borrower: coApplicants.length > 0,
            advisor_id: params.actorUserId,
            team_manager_id: params.teamManagerUserId ?? tm?.id ?? null,
            ops_manager_id: opsId,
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
            notes: `Synced with Mortgage Application ${refId}`,
          },
          SYSTEM_CTX,
        )
      }
    } catch (err) {
      // Non-fatal, but never silent: a case missing from the 12-step pipeline must be visible in logs.
      console.error(`[case-logins] mortgage_cases sync failed for ${refId}:`, err instanceof Error ? err.message : err)
    }

    const row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, id)!
    const docs = q.all<Record<string, any>>(`SELECT * FROM case_login_documents WHERE case_login_id = ? ORDER BY id ASC`, id)
    const notes = q.all<Record<string, any>>(`SELECT * FROM case_login_notes WHERE case_login_id = ? ORDER BY id ASC`, id)
    return { row, docs, notes, tempPasswordIssuedOnce: oneTimeTemp }
  })

  if (board?.quiet) return result
  const loanText = reqLoan > 0 ? `AED ${reqLoan.toLocaleString('en-US')}` : 'loan amount to be confirmed'
  // Coordinator (operations) takes over for review and pre-approval; advisor and team manager stay informed.
  notifyCaseParticipants(
    result.row,
    board ? board.openedBy : params.systemCreated ? null : params.actorUserId,
    `New Mortgage Application · ${result.row.ref_id}`,
    `${params.mainApplicant.fullName ?? 'Client'} (${propertyDetails.community}, ${loanText}) logged by ${params.actorName}. Coordinator: review documents and start bank submissions.`,
    { kind: 'approval', dedupe: `case-login-opened:${result.row.id}` },
  )
  if (!result.row.operations_manager_id) {
    notifyByEmail(
      'operations@betterwaymortgages.ae',
      `New Mortgage Application · ${result.row.ref_id}`,
      `${params.mainApplicant.fullName ?? 'Client'} (${propertyDetails.community}, ${loanText}) has no coordinator assigned.`,
      caseLoginLink(result.row),
      'approval',
      `case-login-opened-ops:${result.row.id}`,
    )
  }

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
  const coApplicants = readCoApplicants(row.co_borrower_json)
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
    coApplicants,
    coBorrower: coApplicants[0] ?? null,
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
  const coApplicants = readCoApplicants(row.co_borrower_json)
  return {
    id: String(row.id),
    refId: row.ref_id,
    permanentRef: row.permanent_ref || row.ref_id,
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name,
    createdByRole: row.created_by_role,
    teamManagerUserId: row.team_manager_user_id,
    operationsManagerId: row.operations_manager_id,
    /** The coordinator who takes the case from review to disbursal (the operations desk owner of this case). */
    coordinatorUserId: row.operations_manager_id,
    coordinatorName: row.operations_manager_id
      ? (q.get<{ name: string }>(`SELECT name FROM users WHERE id = ?`, row.operations_manager_id)?.name ?? null)
      : null,
    createdDateDubai: row.created_date_dubai,
    sourceLeadId: row.source_lead_id,
    leadChannel: row.lead_channel,
    partnerRef: row.partner_ref,
    pipelineStage: row.pipeline_stage,
    corporateStage: row.corporate_stage,
    propertyDetails: safeJson(row.property_details_json, {}),
    mainApplicant: safeJson(row.main_applicant_json, {}),
    coApplicants,
    /** First co-applicant, for phone app builds that know only one. */
    coBorrower: coApplicants[0] ?? null,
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

/**
 * A negating or conditional word up to three words before a phrase ("has not yet been pre-approved",
 * "once disbursed", "if approved"). Punctuation ends the look-back, so an earlier sentence never counts.
 */
const NEGATING_CONTEXT =
  /\b(?:not|no|never|yet\s+to|pending|awaiting|await|once|until|upon|prior\s+to|if|when|whether)\b(?:\s+[\w-]+){0,3}\s*$/i
/** Future or negated wording inside the phrase itself ("AIP will be issued", "AIP not issued"). */
const NEGATING_INSIDE = /\b(?:not|yet\s+to|pending|will|shall|would|could|can|to\s+be|once)\b/i

/** True when `re` matches somewhere that is neither negated, conditional nor future tense. */
function positiveMatch(text: string, re: RegExp): boolean {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
  let m: RegExpExecArray | null
  while ((m = g.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 40), m.index)
    if (!NEGATING_CONTEXT.test(before) && !NEGATING_INSIDE.test(m[0])) return true
    if (m[0].length === 0) g.lastIndex++
  }
  return false
}

const DECLINE_RE =
  /\b(?:declined|rejected|regret\s+to\s+inform|unable\s+to\s+(?:proceed|approve|offer|consider|support)|cannot\s+(?:be\s+)?approv\w*|not\s+(?:been\s+)?approved|unsuccessful|does\s+not\s+meet\s+(?:our\s+)?(?:credit\s+)?(?:policy|criteria))\b/i
/** A rejected document ("salary certificate rejected") is a re-submission request, not a declined application. */
const DOC_SCOPED_DECLINE_RE =
  /\b(?:certificate|statement|statements|document|documents|payslip|payslips|passport|copy|letter|report|form|deed|license|licence)\s+(?:was\s+|is\s+|has\s+been\s+|have\s+been\s+)?(?:rejected|declined|not\s+accepted)\b/gi
const DOC_ASK_RE =
  /\b(?:please|kindly|pls)\s+(?:provide|submit|share|send|arrange|upload|resubmit|re-submit|forward|furnish)\b|\badditional\s+(?:doc|document|info|information)|\bdocuments?\s+(?:are\s+|is\s+)?(?:required|pending|missing|outstanding|awaited|needed)\b|\bpending\s+documents?\b|\bresubmi|\bre-submi|\bwe\s+(?:require|need)\b|\bfollowing\s+(?:documents?|items?)\b|\boutstanding\s+(?:documents?|items?|requirements?)\b|\b(?:upon|on|after)\s+receipt\s+of\b|\bonce\s+we\s+receive\b/i
const DISBURSAL_RE =
  /\b(?:has|have|was|were|been|successfully)\s+disbursed\b|\bdisbursed\s+(?:today|on|successfully|to)\b|\bdisburs(?:al|ement)\s+(?:is\s+|has\s+been\s+|was\s+)?(?:completed|done|confirmed|processed|effected)\b|\bmanager['’]?s?\s+cheques?\s+(?:has\s+been\s+|have\s+been\s+|is\s+|are\s+)?(?:issued|ready|released)\b|\btrustee\s+(?:transfer\s+)?(?:is\s+|has\s+been\s+|was\s+)?completed\b|\btransfer\s+(?:is\s+|has\s+been\s+|was\s+)?completed\b/i
const FOL_RE =
  /\b(?:fol|final\s+offer(?:\s+letter)?|offer\s+letter)\b[^.\n]{0,40}\b(?:issued|attached|enclosed|released|approved|generated|ready|sent)\b|\b(?:issued|attached|enclosed|released|approved|generated)\b[^.\n]{0,25}\b(?:fol|final\s+offer(?:\s+letter)?)\b/i
const VALUATION_RE =
  /\bvaluation\s+(?:has\s+been\s+|is\s+|was\s+)?(?:scheduled|booked|completed|done|received|initiated|arranged|conducted)\b|\bvaluation\s+report\s+(?:is\s+|has\s+been\s+)?(?:received|attached|enclosed|completed|issued|ready)\b|\b(?:panel\s+)?valuer\s+(?:has\s+been\s+|is\s+)?(?:assigned|appointed)\b|\bvaluer\s+will\s+(?:visit|contact|inspect)\b/i
const PRE_APPROVAL_RE =
  /\b(?:pre[-\s]?approval|aip|approval\s+in\s+principle)\b[^.\n]{0,40}\b(?:issued|approved|granted|attached|enclosed|released|confirmed|sanctioned)\b|\b(?:issued|approved|granted|sanctioned)\b[^.\n]{0,20}\b(?:pre[-\s]?approval|aip|approval\s+in\s+principle)\b|\bpre[-\s]?approved\b|\bconditionally\s+approved\b|\bpre[-\s]?approval\s+letter\b[^.\n]{0,20}\b(?:attached|enclosed)\b/i

/**
 * Reads a bank reply and decides what happened at that bank.
 * Order: decline first (unless only a document was rejected), then confirmed milestones from the
 * furthest (disbursal) back to pre-approval, each needing positive wording that is not negated
 * ("not yet approved", "once disbursed"), then document requests. Documents are only recorded as
 * requested when the mail actually asks for them.
 */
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
  const asksForDocs = DOC_ASK_RE.test(combined)
  const withoutDocDeclines = combined.replace(DOC_SCOPED_DECLINE_RE, ' ')
  const docWasRejected = withoutDocDeclines !== combined

  let intent: BankMailIntent = 'CLARIFICATION_NEEDED'
  let targetStage: StageCode | undefined
  let targetBankStatus: string | undefined
  let urgency: 'LOW' | 'MEDIUM' | 'HIGH' = 'MEDIUM'

  if (positiveMatch(withoutDocDeclines, DECLINE_RE)) {
    intent = 'DECLINED_OR_RISK'
    targetBankStatus = 'Declined'
    urgency = 'HIGH'
  } else if (positiveMatch(combined, DISBURSAL_RE)) {
    intent = 'DISBURSAL_CONFIRMED'
    targetStage = '10_DISBURSAL'
    targetBankStatus = 'Disbursed'
    urgency = 'HIGH'
  } else if (positiveMatch(combined, FOL_RE)) {
    intent = 'FOL_ISSUED'
    targetStage = '08_FOL'
    targetBankStatus = 'FOL Issued'
    urgency = 'HIGH'
  } else if (positiveMatch(combined, VALUATION_RE)) {
    intent = 'VALUATION_SCHEDULED'
    targetStage = '07_VALUATION'
    targetBankStatus = 'Valuation'
    urgency = 'MEDIUM'
  } else if (positiveMatch(combined, PRE_APPROVAL_RE)) {
    intent = 'PRE_APPROVAL_ISSUED'
    targetStage = '06_PRE_APPROVAL'
    targetBankStatus = 'Pre-Approved'
    urgency = 'HIGH'
  } else if (asksForDocs || docWasRejected) {
    intent = 'ADDITIONAL_DOCS_REQUESTED'
    targetBankStatus = 'Bank Revert — Docs Requested'
    urgency = 'HIGH'
  }

  const requestedDocuments =
    asksForDocs || docWasRejected || intent === 'ADDITIONAL_DOCS_REQUESTED'
      ? DOC_EXTRACTION_RULES.filter(r => r.pattern.test(combined)).map(r => r.label)
      : []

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
    if (!row) throw notFound(`Mortgage Application ${refFromText} not found.`)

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
    // Match the bank this reply belongs to by name/alias ("ENBD" = "Emirates NBD") or by the sender's
    // email domain, so replies land on the right bank even when the name is typed differently.
    const matchedBank = findBankLogin(bankLogins, { bankName: input.bankName, email: input.fromEmail })
    const bankLabel = matchedBank?.bankName || input.bankName || 'Partner Bank'
    const msg = {
      id: msgId,
      direction: 'INBOUND_FROM_BANK',
      bankName: bankLabel,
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

    const sameBank = (a: unknown) => findBankLogin([{ bankName: String(a ?? '') }], { bankName: bankLabel }) !== undefined
    for (const docName of analysis.requestedDocuments) {
      if (!docReqs.some(r => r.docName === docName && r.status === 'PENDING' && sameBank(r.bankName))) {
        docReqs.push({
          id: `breq-${crypto.randomUUID().slice(0, 8)}`,
          bankName: bankLabel,
          mailMessageId: msgId,
          docName,
          requestedAt: now,
          status: 'PENDING',
        })
      }
    }

    let bankStatusChange: { changed: boolean; from: string; to: string } | null = null
    if (matchedBank || input.bankName) {
      const bl = matchedBank ?? newBankLogin(bankLabel, { bankEmail: input.fromEmail, status: 'Underwriting' }, now)
      if (!matchedBank) bankLogins.push(bl)
      if (!bl.bankEmail) bl.bankEmail = input.fromEmail
      bankStatusChange = applyBankStatus(bl, analysis.targetBankStatus || bl.status || 'Underwriting', {
        by: input.fromName || bankLabel,
        event: `Bank reply: ${analysis.intent.replace(/_/g, ' ').toLowerCase()}`,
        note: analysis.summary,
        auto: true,
        at: now,
      })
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
          updatedBy: bankLabel || 'Bank Mail Webhook',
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

    // The case team (advisor, coordinator, team manager) hears about every bank reply on this case.
    const statusText = bankStatusChange?.changed ? ` Status ${bankStatusChange.from} → ${bankStatusChange.to}.` : ''
    const caseTeamNotified = notifyCaseParticipants(
      row,
      null,
      `${bankLabel} replied · ${row.ref_id} · ${analysis.intent.replace(/_/g, ' ')}`,
      `${analysis.summary}.${statusText}`,
      { kind: analysis.urgency === 'HIGH' ? 'approval' : 'info', dedupe: `bank-mail:${msgId}` },
    )
    if (!caseTeamNotified || !row.operations_manager_id) {
      const opsDesk = resolveDeskUserByRole('OPERATIONS_MANAGER', 'operations@betterwaymortgages.ae')
      notifyByEmail(
        opsDesk?.email || 'operations@betterwaymortgages.ae',
        `${bankLabel} replied · ${row.ref_id} · ${analysis.intent.replace(/_/g, ' ')}`,
        analysis.summary,
        caseLoginLink(row),
        'info',
        `bank-mail-ops:${msgId}`,
      )
    }
    notifyOwners(
      `Owner Briefing · ${row.ref_id} (${analysis.intent})`,
      analysis.summary,
      caseLoginLink(row),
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
    /** Close (or re-open) one bank document request: received from client, sent to bank, or waived by the bank. */
    bankDocRequest?: { id: string; status: string; note?: string }
    /** Hand the case to a coordinator (staff user id). */
    coordinatorUserId?: number | null
  },
): { row: Record<string, any>; docs: Array<Record<string, any>>; notes: Array<Record<string, any>>; warnings: string[] } {
  // Notifications are collected inside the transaction and sent once it has committed.
  const events: Array<{ title: string; body: string; kind?: string; extraUserIds?: number[] }> = []
  const result = tx(() => {
    const row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ? AND deleted_at IS NULL`, caseId)
    if (!row) throw notFound('Mortgage Application not found')

    const now = nowIso()
    let stage = row.pipeline_stage
    const stageHistory = safeJson<Array<Record<string, any>>>(row.stage_history_json, [])
    const bankLogins = safeJson<Array<Record<string, any>>>(row.bank_logins_json, [])
    const docReqs = safeJson<Array<Record<string, any>>>(row.bank_doc_requests_json, [])
    let coordinatorId: number | null = row.operations_manager_id ?? null
    const ref = row.ref_id

    if (patch.pipelineStage && patch.pipelineStage !== row.pipeline_stage) {
      if (!VALID_STAGES.has(patch.pipelineStage)) throw bad('Invalid pipeline stage')
      const curOrd = STAGE_ORDER_MAP[row.pipeline_stage as StageCode] ?? 0
      const nextOrd = STAGE_ORDER_MAP[patch.pipelineStage as StageCode] ?? 0
      if (nextOrd < curOrd && !(actor.isOwner && patch.allowStageRollback === true)) {
        throw bad(`Cannot regress pipeline stage (${row.pipeline_stage} -> ${patch.pipelineStage}) without Owner rollback`)
      }
      stage = patch.pipelineStage
      const stageNote = clampString(patch.stageNote ?? '', 400) || `Stage updated to ${stage}`
      stageHistory.push({
        stage,
        updatedAt: now,
        updatedBy: actor.name,
        note: stageNote,
      })
      const label = PIPELINE_STAGES.find(p => p.code === stage)?.label ?? stage
      events.push({
        title: `${ref} moved to ${label}`,
        body: `${actor.name}: ${stageNote}`,
        kind: nextOrd < curOrd ? 'approval' : 'info',
      })
    }

    if (patch.coordinatorUserId !== undefined && (patch.coordinatorUserId ?? null) !== coordinatorId) {
      const nextId = patch.coordinatorUserId ?? null
      if (nextId !== null) {
        const u = q.get<{ id: number; name: string }>(
          `SELECT id, name FROM users WHERE id = ? AND active = 1 AND deleted_at IS NULL AND party_id IS NULL`,
          nextId,
        )
        if (!u) throw bad('Coordinator must be an active staff user')
        events.push({
          title: `Coordinator for ${ref}: ${u.name}`,
          body: `${actor.name} handed this case to ${u.name} for review, bank submissions and follow-up to disbursal.`,
          kind: 'approval',
          extraUserIds: coordinatorId ? [coordinatorId] : [],
        })
      } else {
        events.push({ title: `Coordinator removed · ${ref}`, body: `${actor.name} unassigned the coordinator.`, kind: 'approval' })
      }
      stageHistory.push({
        stage,
        updatedAt: now,
        updatedBy: actor.name,
        note: nextId ? `Coordinator assigned (user ${nextId})` : 'Coordinator unassigned',
      })
      coordinatorId = nextId
    }

    if (patch.bankDocRequest?.id) {
      const req = docReqs.find(r => r.id === patch.bankDocRequest!.id)
      if (!req) throw notFound('Bank document request not found')
      const nextStatus = String(patch.bankDocRequest.status || '').toUpperCase()
      if (!(DOC_REQUEST_STATUSES as readonly string[]).includes(nextStatus)) throw bad('Invalid bank document request status')
      if (req.status !== nextStatus) {
        const prev = req.status
        req.status = nextStatus
        req.resolvedAt = nextStatus === 'PENDING' ? undefined : now
        req.resolvedBy = nextStatus === 'PENDING' ? undefined : actor.name
        if (patch.bankDocRequest.note) req.note = clampString(patch.bankDocRequest.note, 400)
        const bl = findBankLogin(bankLogins, { bankName: req.bankName })
        const label =
          nextStatus === 'SENT_TO_BANK' ? 'sent to bank' : nextStatus === 'WAIVED' ? 'waived by bank' : nextStatus.toLowerCase()
        if (bl) pushBankHistory(bl, { at: now, by: actor.name, event: `Document request "${req.docName}" ${label}`, note: req.note })
        events.push({
          title: `${req.bankName} · ${req.docName} ${label} · ${ref}`,
          body: `${actor.name} changed the bank document request from ${prev} to ${nextStatus}.`,
        })
      }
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
      if (targetDoc.status !== patch.documentUpdate.status) {
        events.push({
          title: `${targetDoc.doc_name} ${patch.documentUpdate.status} · ${ref}`,
          body: `${actor.name}${patch.documentUpdate.notes ? `: ${clampString(patch.documentUpdate.notes, 160)}` : ''}`,
          kind: patch.documentUpdate.status === 'rejected' ? 'approval' : 'info',
        })
      }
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
      if (patch.addNote.clientVisible) answeredElsewhere({ caseLoginId: caseId }, actor, msg, 'case file')
      events.push({
        title: `${patch.addNote.clientVisible ? 'Client message' : 'Team note'} · ${ref}`,
        body: `${actor.name}: ${msg.slice(0, 160)}`,
      })
    }

    if (patch.bankLogin?.bankName) {
      const bankName = clampString(patch.bankLogin.bankName, 80)
      const existing = findBankLogin(bankLogins, { bankName })
      const nextStatus = normalizeBankStatus(clampString(patch.bankLogin.status || existing?.status || 'Emailed to Bank', 60))
      if (existing) {
        const change = applyBankStatus(existing, nextStatus, {
          by: actor.name,
          event: patch.bankLogin.notes ? `Updated: ${clampString(patch.bankLogin.notes, 120)}` : 'Application details updated',
          at: now,
        })
        if (change.changed) {
          events.push({
            title: `${existing.bankName}: ${change.to} · ${ref}`,
            body: `${actor.name} changed ${existing.bankName} from ${change.from} to ${change.to}.`,
            kind: change.to === 'Declined' || change.to === 'Disbursed' || change.to === 'FOL Issued' ? 'approval' : 'info',
          })
        }
        if (patch.bankLogin.bankPortalRef !== undefined) existing.bankPortalRef = clampString(patch.bankLogin.bankPortalRef, 80)
        if (patch.bankLogin.rmName !== undefined) existing.rmName = clampString(patch.bankLogin.rmName, 100)
        if (patch.bankLogin.rmEmail !== undefined) existing.rmEmail = clampString(patch.bankLogin.rmEmail, 160)
        if (patch.bankLogin.rmPhone !== undefined) existing.rmPhone = clampString(patch.bankLogin.rmPhone, 40)
        if (patch.bankLogin.folAmountAed !== undefined) existing.folAmountAed = Number(patch.bankLogin.folAmountAed) || 0
        if (patch.bankLogin.folDate !== undefined) existing.folDate = clampString(patch.bankLogin.folDate, 40)
        if (patch.bankLogin.notes !== undefined) existing.notes = clampString(patch.bankLogin.notes, 400)
        if (patch.bankLogin.appliedAt) existing.appliedAt = clampString(patch.bankLogin.appliedAt, 40)
        existing.updatedAt = now
      } else {
        events.push({
          title: `Applied to ${bankName} · ${ref}`,
          body: `${actor.name} added ${bankName} (${nextStatus}).`,
        })
        bankLogins.push({
          id: `bl-${crypto.randomUUID().slice(0, 8)}`,
          bankName,
          status: nextStatus,
          history: [{ at: now, by: actor.name, event: 'Bank application added', toStatus: nextStatus }],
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

    // Soft check: say what the new stage normally needs that the file does not show yet.
    let warnings: string[] = []
    if (stage !== row.pipeline_stage) {
      const currentDocs = q.all<Record<string, any>>(
        `SELECT doc_name, status, mandatory, file_name FROM case_login_documents WHERE case_login_id = ?`,
        caseId,
      )
      warnings = stageEvidenceGaps(stage, currentDocs, bankLogins)
      if (warnings.length) {
        const last = stageHistory[stageHistory.length - 1]
        if (last) last.evidenceMissing = warnings
        const ev = events.find(e => e.title.includes(' moved to '))
        if (ev) ev.body = `${ev.body}\nStill missing: ${warnings.join('; ')}`
      }
    }

    q.run(
      `UPDATE case_logins
       SET pipeline_stage = ?, stage_history_json = ?, bank_logins_json = ?, bank_doc_requests_json = ?,
           operations_manager_id = ?, updated_at = ?
       WHERE id = ?`,
      stage,
      JSON.stringify(stageHistory),
      JSON.stringify(bankLogins),
      JSON.stringify(docReqs),
      coordinatorId,
      now,
      caseId,
    )
    if (coordinatorId !== (row.operations_manager_id ?? null)) {
      try {
        q.run(
          `UPDATE mortgage_cases SET ops_manager_id = ?, updated_at = ? WHERE (upper(case_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL`,
          coordinatorId,
          now,
          String(row.ref_id).toUpperCase(),
          String(row.permanent_ref || row.ref_id).toUpperCase(),
        )
      } catch (err) {
        console.error(`[case-logins] coordinator sync to mortgage_cases failed for ${row.ref_id}:`, err instanceof Error ? err.message : err)
      }
    }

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
      { key: 'case_logins', label: 'Mortgage Application' } as any,
      caseId,
      'update',
      {
        stage,
        doc: patch.documentUpdate?.docId,
        bank: patch.bankLogin?.bankName,
        bankDocRequest: patch.bankDocRequest?.id,
        coordinatorUserId: patch.coordinatorUserId,
      },
      row.ref_id,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, caseId)!
    const { docs, notes } = loadCaseLoginChildren(caseId)
    return { row: updated, docs, notes, warnings }
  })

  // Everyone on the case (advisor, coordinator, team manager) is told, except the person who made the change.
  for (const e of events) {
    notifyCaseParticipants(result.row, actor.id, e.title, e.body, { kind: e.kind, extraUserIds: e.extraUserIds })
  }
  return result
}

/** Store what the mail server said about an outbound bank email on that email in the case thread. */
export function recordOutboundDelivery(
  caseId: number,
  messageId: string,
  result: { sent: boolean; messageId?: string; error?: string },
): void {
  tx(() => {
    const row = q.get<Record<string, any>>(`SELECT bank_mail_thread_json FROM case_logins WHERE id = ?`, caseId)
    if (!row) return
    const thread = safeJson<Array<Record<string, any>>>(row.bank_mail_thread_json, [])
    const msg = thread.find(m => m.id === messageId)
    if (!msg) return
    msg.delivery = result.sent ? 'sent' : 'failed'
    msg.deliveryError = result.sent ? undefined : clampString(result.error ?? 'Send failed', 300)
    msg.smtpMessageId = result.messageId
    q.run(`UPDATE case_logins SET bank_mail_thread_json = ?, updated_at = ? WHERE id = ?`, JSON.stringify(thread), nowIso(), caseId)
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
    if (!row) throw notFound('Mortgage Application not found')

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
      // 'logged' until the mail server confirms; then 'sent' or 'failed' (recordOutboundDelivery).
      delivery: 'logged',
    }
    thread.unshift(message)

    const existingBl = findBankLogin(bankLogins, { bankName, email: input.toEmail })
    const bl = existingBl ?? newBankLogin(bankName, { rmEmail: input.toEmail ? clampString(input.toEmail, 160) : undefined }, now)
    if (!existingBl) bankLogins.push(bl)
    if (input.toEmail && !bl.rmEmail) bl.rmEmail = clampString(input.toEmail, 160)
    applyBankStatus(bl, existingBl ? bl.status : 'Emailed to Bank', {
      by: actor.name,
      event: `Email to bank: ${stampedSubject.slice(0, 120)}`,
      auto: true,
      at: now,
    })
    // Bank asked for documents, we received them, and this email attaches them: mark those requests as sent.
    const docReqs = safeJson<Array<Record<string, any>>>(row.bank_doc_requests_json, [])
    const attachmentText = (input.attachments ?? []).join(' ').toLowerCase()
    for (const r of docReqs) {
      if (r.status !== 'RECEIVED' || !attachmentText) continue
      if (!findBankLogin([{ bankName: String(r.bankName ?? '') }], { bankName: bl.bankName })) continue
      const keyWords = String(r.docName ?? '')
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(w => w.length > 3 && !['last', 'months', 'copy'].includes(w))
      if (keyWords.some(w => attachmentText.includes(w))) {
        r.status = 'SENT_TO_BANK'
        r.resolvedAt = now
        r.resolvedBy = actor.name
      }
    }

    q.run(
      `UPDATE case_logins SET bank_mail_thread_json = ?, bank_logins_json = ?, bank_doc_requests_json = ?, updated_at = ? WHERE id = ?`,
      JSON.stringify(thread.slice(0, 100)),
      JSON.stringify(bankLogins),
      JSON.stringify(docReqs),
      now,
      caseId,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, caseId)!
    const { docs, notes } = loadCaseLoginChildren(caseId)
    notifyCaseParticipants(
      updated,
      actor.id,
      `Email to ${bl.bankName} logged · ${updated.ref_id}`,
      `${actor.name}: ${stampedSubject.slice(0, 140)}`,
      { dedupe: `bank-mail-out:${message.id}` },
    )
    return { row: updated, docs, notes, message }
  })
}

/** After any document upload (staff desk or client portal): close the bank requests it answers and tell the case team. */
export function afterCaseDocumentUploaded(
  caseLoginId: number,
  docName: string,
  uploadedBy: { userId: number | null; name: string; viaPortal: boolean },
): void {
  const closed = closeBankDocRequestsOnUpload(caseLoginId, docName, uploadedBy.name)
  const row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, caseLoginId)
  if (!row) return
  const closedText = closed.length
    ? ` Closes bank request${closed.length > 1 ? 's' : ''}: ${closed.map(r => `${r.bankName} – ${r.docName}`).join(', ')}.`
    : ''
  notifyCaseParticipants(
    row,
    uploadedBy.userId,
    `${uploadedBy.viaPortal ? 'Client uploaded' : 'Document uploaded'} · ${row.ref_id}`,
    `${uploadedBy.name} uploaded ${docName}.${closedText}`,
    { kind: closed.length ? 'approval' : 'info' },
  )
}

/** A client message from the portal reaches the whole case team and the enquiry inbox. */
export function afterClientPortalNote(row: Record<string, any>, authorName: string, message: string): void {
  notifyCaseParticipants(row, null, `Client message · ${row.ref_id}`, `${authorName}: ${message.slice(0, 160)}`, {
    kind: 'approval',
  })
  const main = safeJson<Record<string, any>>(row.main_applicant_json, {})
  receiveEnquiry({
    key: `case:${row.id}`, source: 'client_message', subject: `Mortgage case ${row.permanent_ref || row.ref_id}`,
    name: authorName, phone: main.phone, email: main.workEmail || main.email, caseLoginId: Number(row.id), leadId: row.source_lead_id ?? null,
    message, alreadyTold: caseParticipantIds(row),
  })
  pingEntityChange('case_logins', 'update')
}

/** An answer to the client from the enquiry inbox: shown in their portal like any message from the case team. */
export function sendClientPortalMessage(caseLoginId: number, by: { id: number; name: string }, message: string): void {
  const now = nowIso()
  q.run(
    `INSERT INTO case_login_notes(case_login_id, author_type, author_user_id, author_name, message, created_at) VALUES (?, 'client_visible', ?, ?, ?, ?)`,
    caseLoginId, by.id, by.name, message, now,
  )
  q.run(`UPDATE case_logins SET updated_at = ? WHERE id = ?`, now, caseLoginId)
  pingEntityChange('case_logins', 'update')
}
