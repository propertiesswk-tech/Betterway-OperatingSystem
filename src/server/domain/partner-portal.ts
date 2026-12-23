import { q, tx } from '../db'
import { hashPassword } from '../auth'
import { audit, createOwnerApproval, createRecord, getDef, listRecords, SYSTEM_CTX, type SessionUser } from '../engine'
import { bad, conflict, forbidden, fromCents, notFound, nowIso, toCents } from '../util'
import { notifyByEmail, notifyOwners, ownerUserIds } from '../notify'
import { resolveBwRole } from '../../shared/bw-staff-access'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { PIPELINE_STAGES, STAGE_ORDER_MAP } from '../../shared/mortgage/workflow'
import { validateCorporateAccountChannel } from '../../shared/mortgage/statutory'
import type { StageCode } from '../../shared/mortgage/types'
import { clampString, parseFiniteNumber } from '../lib/website-security'
import { upsertWebsiteLead } from './case-logins'
import { answeredElsewhere, receiveEnquiry } from './enquiries'
import { defaultPlanFor, effectiveSplitPct } from './partner-portal-insights'

const STAGE_BY_CODE = new Map(PIPELINE_STAGES.map(s => [s.code, s]))

export function canManagePartners(user: SessionUser | null | undefined): boolean {
  if (!user || user.party_id) return false
  return userHasRbacPermission(user, 'pipeline.partners_admin')
}

export function canRecordPartnerPayouts(user: SessionUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

export function sanitizePartnerPublic(row: Record<string, any>) {
  return {
    id: row.id,
    partnerCode: row.partner_code,
    partnerType: row.partner_type || 'RERA Agent',
    companyName: row.company_name,
    introducerSource: row.introducer_source || '',
    reraOrn: row.rera_orn || '',
    tradeLicense: row.trade_license || '',
    contactName: row.contact_name,
    email: row.email,
    phone: row.phone,
    corporateBankName: row.corporate_bank_name || '',
    corporateIban: row.corporate_iban || '',
    vatRegistered: Boolean(row.vat_registered),
    trn: row.trn || '',
    defaultSplitPct: Number(row.default_split_pct ?? 20),
    planId: row.plan_id ?? null,
    portalEnabled: Boolean(row.portal_enabled),
    status: row.status,
    approvedBy: row.approved_by ?? null,
    approvedAt: row.approved_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** How an affiliate (an introducer without a RERA card) meets buyers. The website form offers exactly these. */
export const AFFILIATE_SOURCES = [
  'financial_adviser',
  'accountant',
  'corporate_hr',
  'property_services',
  'community',
  'past_client',
  'other',
] as const

export function registerPartnerAgency(input: Record<string, any>): Record<string, any> {
  const affiliate = input.partnerType === 'affiliate'
  const contactName = clampString(input.contactName ?? input.contact_name, 120)
  // Affiliates may name a company; without one the record is titled by the person.
  const agencyName = clampString(input.agencyName ?? input.companyName ?? input.company_name, 140) || (affiliate ? contactName : '')
  const email = clampString(input.email, 160).toLowerCase()
  const phone = clampString(input.phone, 40)
  // Affiliates hold no RERA card, so no RERA reference is stored for them.
  const reraOrn = affiliate ? '' : clampString(input.reraOrn ?? input.rera_orn ?? input.reraBrn ?? '', 60)
  const tradeLicense = affiliate
    ? clampString(input.tradeLicense ?? input.trade_license ?? '', 60)
    : clampString(input.tradeLicense ?? input.trade_license ?? input.reraBrn ?? input.reraOrn ?? '', 60)
  const introducerSource = affiliate ? clampString(input.introducerSource ?? '', 40) : ''
  const corporateBankName = clampString(input.corporateBankName ?? input.corporate_bank_name ?? '', 100)
  const corporateIban = clampString(input.corporateIban ?? input.corporate_iban ?? '', 34).replace(/\s+/g, '').toUpperCase()
  const password = typeof input.password === 'string' ? input.password : ''

  if (contactName.length < 2) throw bad('Contact name is required')
  if (agencyName.length < 2) throw bad('Agency name is required')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw bad('Valid corporate email is required')
  if (!/^[+\d][\d\s\-()]{6,26}$/.test(phone)) throw bad('Valid phone number is required')
  if (affiliate) {
    if (!(AFFILIATE_SOURCES as readonly string[]).includes(introducerSource)) throw bad('Tell us how you meet buyers')
    if (input.affiliateDeclaration !== true) throw bad('Please confirm the affiliate declaration')
  } else if (!tradeLicense) {
    throw bad('Trade licence or RERA reference is required')
  }
  if (password.length < 8 || password.length > 128) throw bad('Password must be 8 to 128 characters')
  if (input.agreement !== true) throw bad(affiliate ? 'Please accept the affiliate terms' : 'Please accept the introducer terms')
  const inviteCode = clampString(input.invitedBy ?? '', 20).toUpperCase()

  const rec = tx(() => {
    const dup = q.get<{ id: number }>(
      `SELECT id FROM partner_agencies WHERE lower(email) = ? AND deleted_at IS NULL`,
      email,
    )
    if (dup) throw conflict('A partner agency with this email already exists')
    // Refer and earn: credit the approved partner whose invite link was used. Unknown codes are ignored.
    const inviter = inviteCode
      ? q.get<{ id: number }>(
          `SELECT id FROM partner_agencies WHERE upper(partner_code) = ? AND status = 'Approved' AND deleted_at IS NULL`,
          inviteCode,
        )
      : undefined

    const created = createRecord(
      getDef('partner_agencies'),
      {
        partner_type: affiliate ? 'Affiliate' : 'RERA Agent',
        company_name: agencyName,
        introducer_source: introducerSource,
        rera_orn: reraOrn,
        trade_license: tradeLicense,
        contact_name: contactName,
        email,
        phone,
        corporate_bank_name: corporateBankName,
        corporate_iban: corporateIban,
        vat_registered: Boolean(input.vatRegistered),
        trn: clampString(input.trn ?? '', 30),
        default_split_pct: parseFiniteNumber(input.defaultSplitPct ?? input.preferredSplitPct, {
          fallback: 20,
          min: 0,
          max: 100,
        }),
        portal_enabled: false,
        status: 'Pending Approval',
        notes: clampString(input.notes ?? '', 1000),
      },
      SYSTEM_CTX,
    )

    // `portal_password_hash` is marked `secret: true` in DSL so engine skips it; persist hash explicitly.
    q.run(
      `UPDATE partner_agencies SET portal_password_hash = ?, invited_by_partner_id = ? WHERE id = ?`,
      hashPassword(password),
      inviter?.id ?? null,
      created.id,
    )
    return q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ?`, created.id)!
  })

  const kind = affiliate ? 'Affiliate' : 'Partner'
  const manager = q.val<number>(`SELECT id FROM users WHERE lower(email) = 'manager@betterwaymortgages.ae' AND deleted_at IS NULL`)
  const told = [...ownerUserIds(), ...(manager ? [Number(manager)] : [])]
  notifyByEmail(
    'manager@betterwaymortgages.ae',
    `New ${kind} Application · ${rec.company_name}`,
    `${rec.contact_name} (${rec.partner_code}) applied for ${affiliate ? 'affiliate (no RERA card)' : 'partner'} access.`,
    `/partners/${rec.id}`,
    'approval',
    `partner-reg-tm:${rec.id}`,
  )
  notifyOwners(
    `${kind} Registration Pending · ${rec.company_name}`,
    `${rec.contact_name} (${rec.email}) applied to join the Betterway Partner Portal${affiliate ? ' as an affiliate' : ''}.`,
    `/partners/${rec.id}`,
    'approval',
    `partner-reg-owner:${rec.id}`,
  )
  receiveEnquiry({
    key: `partner-app:${rec.id}`, source: 'partner_application', subject: `${kind} request: ${rec.company_name}`,
    name: rec.contact_name, phone: rec.phone, email: rec.email, partnerId: Number(rec.id),
    message: `${rec.contact_name} from ${rec.company_name} wants to become ${affiliate ? 'an affiliate' : 'a partner'}.${input.notes ? ` ${input.notes}` : ''}`,
    alreadyTold: told,
  })

  return rec
}

export function decidePartnerAgency(
  actor: SessionUser,
  partnerId: number,
  action: 'approve' | 'reject' | 'suspend' | 'reactivate',
  note?: string,
): Record<string, any> {
  if (!canManagePartners(actor)) {
    throw forbidden('Only Owners, Team Manager, Operations Manager, or Office Admin can manage partner accounts')
  }
  return tx(() => {
    const row = q.get<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`,
      partnerId,
    )
    if (!row) throw notFound('Partner agency not found')

    const now = nowIso()
    const statusMap = {
      approve: 'Approved',
      reactivate: 'Approved',
      reject: 'Rejected',
      suspend: 'Suspended',
    } as const
    const nextStatus = statusMap[action]
    const portalEnabled = nextStatus === 'Approved' ? 1 : 0
    const nextNote = note ? clampString(note, 1000) : row.notes

    q.run(
      `UPDATE partner_agencies
       SET status = ?, portal_enabled = ?, approved_by = ?, approved_at = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      nextStatus,
      portalEnabled,
      actor.id,
      now,
      nextNote,
      now,
      partnerId,
    )
    // A newly approved partner with no plan gets the plan the owners marked for new partners of its type.
    if (action === 'approve' && !row.plan_id) {
      const plan = defaultPlanFor(row.partner_type)
      if (plan) {
        q.run(`UPDATE partner_agencies SET plan_id = ? WHERE id = ?`, plan.id, partnerId)
        audit({ user: actor }, getDef('partner_agencies'), partnerId, 'update', { plan_id: plan.id }, `${row.partner_code} plan ${plan.name} on approval`)
      }
    }
    answeredElsewhere({ key: `partner-app:${partnerId}` }, actor, `Request ${nextStatus === 'Approved' ? 'approved' : nextStatus.toLowerCase()}.${note ? ` ${note}` : ''}`, 'decision')
    return q.get<Record<string, any>>(`SELECT * FROM partner_agencies WHERE id = ?`, partnerId)!
  })
}

export function createPartnerReferralForAgency(
  partner: Record<string, any>,
  input: {
    clientName: string
    clientPhone: string
    clientEmail?: string
    propertyPriceAed?: number
    propertyCommunity?: string
    note?: string
    clientConsent: boolean
  },
) {
  const clientName = clampString(input.clientName, 120)
  const clientPhone = clampString(input.clientPhone, 40)
  const clientEmail = clampString(input.clientEmail ?? '', 160).toLowerCase()
  if (clientName.length < 2) throw bad('Client name is required')
  if (!/^[+\d][\d\s\-()]{6,26}$/.test(clientPhone)) throw bad('Valid client phone number is required')
  if (input.clientConsent !== true) throw bad('Confirm the client agreed to be contacted by Betterway')

  const leadRes = upsertWebsiteLead({
    contactName: clientName,
    contactPhone: clientPhone,
    contactEmail: clientEmail || undefined,
    source: 'Partner Agency Referral',
    sourcePage: '/partners/dashboard',
    community: input.propertyCommunity,
    propertyPriceAed: input.propertyPriceAed,
    partnerRef: partner.partner_code,
    notes: clampString(input.note ?? '', 800),
    marketingConsent: 'Unknown',
  })

  const referral = createRecord(
    getDef('partner_referrals'),
    {
      partner_agency_id: partner.id,
      lead_id: leadRes.lead.id,
      client_name: clientName,
      property_community: clampString(input.propertyCommunity ?? '', 120),
      est_loan_aed: parseFiniteNumber(input.propertyPriceAed ? Math.round(input.propertyPriceAed * 0.8) : 0, {
        fallback: 0,
        min: 0,
        max: 500_000_000,
      }),
      pipeline_stage: '01_ENQUIRY',
      agreed_split_pct: effectiveSplitPct(partner),
      status: 'Submitted',
      notes: clampString(input.note ?? '', 800),
    },
    SYSTEM_CTX,
  )

  receiveEnquiry({
    key: `lead:${leadRes.lead.id}`, source: 'partner_referral', subject: `Sent by ${partner.company_name}`,
    name: clientName, phone: clientPhone, email: clientEmail, leadId: Number(leadRes.lead.id), partnerId: Number(partner.id),
    message: [`${partner.company_name} (${partner.partner_code}) sent this client.`, input.propertyCommunity ? `Area: ${input.propertyCommunity}.` : '', input.propertyPriceAed ? `Property price: AED ${Number(input.propertyPriceAed).toLocaleString('en-US')}.` : '', input.note ?? ''].filter(Boolean).join(' '),
  })

  return {
    referenceCode: leadRes.referenceCode,
    referralNo: referral.referral_no,
    referralId: referral.id,
  }
}

export function createPartnerPayoutRequest(
  actor: SessionUser,
  partnerId: number,
  input: {
    caseRefId?: string
    referralId?: number
    amountAed: number
    vatAmountAed?: number
    payeeAccountType?: string
    destinationIban?: string
    ornVerified?: boolean
    bankLetterVerified?: boolean
    note?: string
  },
) {
  if (!canRecordPartnerPayouts(actor)) {
    throw forbidden('Only Owners or Office Admin can record partner payouts')
  }

  return tx(() => {
    const partner = q.get<Record<string, any>>(
      `SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`,
      partnerId,
    )
    if (!partner) throw notFound('Partner agency not found')

    const amountAed = parseFiniteNumber(input.amountAed, { fallback: 0, min: 1, max: 10_000_000 })
    if (amountAed <= 0) throw bad('Payout amount must be greater than AED 0')
    const vatAmountAed = parseFiniteNumber(input.vatAmountAed ?? 0, { fallback: 0, min: 0, max: 1_000_000 })
    const totalAed = amountAed + vatAmountAed

    const payeeAccountType = String(input.payeeAccountType || 'CORPORATE').trim().toUpperCase()
    const destinationIban = String(input.destinationIban || partner.corporate_iban || '')
      .replace(/\s+/g, '')
      .toUpperCase()
    const ornVerified = input.ornVerified !== undefined ? Boolean(input.ornVerified) : Boolean(partner.trade_license)
    const bankLetterVerified =
      input.bankLetterVerified !== undefined ? Boolean(input.bankLetterVerified) : Boolean(partner.corporate_iban)

    try {
      validateCorporateAccountChannel({
        payeeAccountType: payeeAccountType as 'CORPORATE' | 'PERSONAL',
        destinationIban,
        ornVerified,
        bankLetterVerified,
        channelNote: input.note,
        strictIbanChecksum: true,
      })
    } catch (err: any) {
      throw bad(err?.message || 'CORPORATE_ACCOUNT_REQUIRED: Valid UAE corporate IBAN required for partner payouts')
    }

    let referralId: number | null = input.referralId ?? null
    let mortgageCaseId: number | null = null
    if (input.caseRefId) {
      const refUpper = String(input.caseRefId).trim().toUpperCase()
      const refLead = q.get<{ id: number }>(
        `SELECT id FROM leads WHERE upper(lead_no) = ? AND upper(COALESCE(partner_ref, '')) = ? AND deleted_at IS NULL`,
        refUpper,
        String(partner.partner_code).toUpperCase(),
      )
      if (refLead) {
        const refRow = q.get<{ id: number }>(
          `SELECT id FROM partner_referrals WHERE partner_agency_id = ? AND lead_id = ? AND deleted_at IS NULL`,
          partnerId,
          refLead.id,
        )
        if (refRow) referralId = refRow.id
      } else {
        const cl = q.get<{ id: number; partner_ref: string | null }>(
          `SELECT id, partner_ref FROM case_logins WHERE upper(ref_id) = ? AND deleted_at IS NULL`,
          refUpper,
        )
        if (!cl || String(cl.partner_ref || '').toUpperCase() !== String(partner.partner_code).toUpperCase()) {
          throw bad('Case reference is not attributed to this partner agency')
        }
      }
    }

    const payout = createRecord(
      getDef('partner_payouts'),
      {
        partner_agency_id: partnerId,
        referral_id: referralId,
        mortgage_case_id: mortgageCaseId,
        payee_account_type: 'CORPORATE',
        destination_iban: destinationIban,
        orn_verified: ornVerified,
        bank_letter_verified: bankLetterVerified,
        amount_aed: amountAed,
        vat_amount_aed: vatAmountAed,
        total_aed: totalAed,
        status: 'Pending Dual-Owner Approval',
        notes: clampString(input.note ?? '', 400),
      },
      SYSTEM_CTX,
    )

    // Mandatory 2-of-2 Dual-Owner sign-off gate (`payout_requests` -> `2_OF_2`)
    const approval = createOwnerApproval({
      approvalKind: 'PAYOUT_RELEASE',
      referenceTable: 'payout_requests',
      referenceId: String(payout.id),
      title: `Partner Payout · ${partner.company_name} (${payout.payout_no})`,
      summary: `Corporate payout AED ${totalAed.toLocaleString('en-US')} to ${destinationIban}`,
      amountAed: totalAed,
      requestedBy: actor.id,
    })

    notifyOwners(
      `Dual-Owner Payout Approval Required · ${payout.payout_no}`,
      `${partner.company_name}: AED ${totalAed.toLocaleString('en-US')} awaiting 2-of-2 Co-Owner approval.`,
      `/partners/${partnerId}`,
      'approval',
      `partner-payout:${payout.id}`,
    )

    return { payout, approval }
  })
}

function stageLabelForPartner(code: string | null | undefined): { stage: string; stageOrder: number } {
  if (!code) return { stage: 'Enquiry', stageOrder: 1 }
  const def = STAGE_BY_CODE.get(code as StageCode)
  if (def) return { stage: def.label, stageOrder: def.order }
  return { stage: 'In progress', stageOrder: STAGE_ORDER_MAP[code as StageCode] ?? 1 }
}

/**
 * STRICT PARTNER DASHBOARD SANITIZER:
 * Returns ONLY agency profile, referrals with { ref, clientFirstName, stage, stageOrder, submittedAt, updatedAt },
 * and recorded payouts — ZERO client phone/email, documents, income, bank, or rate details.
 */
export function buildPartnerDashboard(partner: Record<string, any>) {
  const code = String(partner.partner_code || '').toUpperCase()
  const referralMap = new Map<
    string,
    { ref: string; clientFirstName: string; stage: string; stageOrder: number; submittedAt: string; updatedAt: string }
  >()

  const cases = q.all<Record<string, any>>(
    `SELECT ref_id, pipeline_stage, main_applicant_json, created_at, updated_at
     FROM case_logins WHERE upper(COALESCE(partner_ref, '')) = ? AND deleted_at IS NULL`,
    code,
  )
  for (const c of cases) {
    let mainName = 'Client'
    try {
      const parsed = JSON.parse(String(c.main_applicant_json || '{}'))
      mainName = String(parsed.fullName || 'Client')
    } catch {
      /* ignore */
    }
    const first = mainName.trim().split(/\s+/)[0] || 'Client'
    const st = stageLabelForPartner(c.pipeline_stage)
    referralMap.set(c.ref_id, {
      ref: c.ref_id,
      clientFirstName: first,
      stage: st.stage,
      stageOrder: st.stageOrder,
      submittedAt: c.created_at,
      updatedAt: c.updated_at,
    })
  }

  const refRows = q.all<Record<string, any>>(
    `SELECT r.referral_no, r.client_name, r.pipeline_stage, r.created_at, r.updated_at, l.lead_no
     FROM partner_referrals r
     LEFT JOIN leads l ON l.id = r.lead_id
     WHERE r.partner_agency_id = ? AND r.deleted_at IS NULL
     ORDER BY r.id DESC`,
    partner.id,
  )
  for (const r of refRows) {
    const key = r.lead_no || r.referral_no
    if (referralMap.has(key)) continue
    const first = String(r.client_name || 'Client').trim().split(/\s+/)[0] || 'Client'
    const st = stageLabelForPartner(r.pipeline_stage || '01_ENQUIRY')
    referralMap.set(key, {
      ref: key,
      clientFirstName: first,
      stage: st.stage,
      stageOrder: st.stageOrder,
      submittedAt: r.created_at,
      updatedAt: r.updated_at,
    })
  }

  const payoutRecs = q.all<Record<string, any>>(
    `SELECT id, payout_no, amount_aed, vat_amount_aed, total_aed, status, payout_date, bank_ref, created_at
     FROM partner_payouts
     WHERE partner_agency_id = ? AND deleted_at IS NULL
     ORDER BY id DESC`,
    partner.id,
  )

  return {
    partner: sanitizePartnerPublic(partner),
    referrals: Array.from(referralMap.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    payouts: payoutRecs.map(p => ({
      id: p.id,
      payoutNo: p.payout_no,
      amountAed: fromCents(p.amount_aed),
      vatAmountAed: fromCents(p.vat_amount_aed),
      totalAed: fromCents(p.total_aed || p.amount_aed),
      status: p.status,
      payoutDate: p.payout_date ?? null,
      bankRef: p.bank_ref ?? null,
      createdAt: p.created_at,
    })),
  }
}
