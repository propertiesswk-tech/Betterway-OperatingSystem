import { z } from 'zod'
import { MAX_CO_APPLICANTS } from '../../shared/mortgage/workflow'
import { bad } from '../util'
import { createCaseLoginRecord, resolveDeskUserByRole, upsertWebsiteLead } from './case-logins'
import { receiveEnquiry } from './enquiries'

const intakeLeadSchema = z
  .object({
    eventId: z.string().trim().max(80).optional(),
    contactName: z.string().trim().min(2).max(120).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    contactPhone: z.string().trim().max(40).optional(),
    phone: z.string().trim().max(40).optional(),
    contactEmail: z.string().trim().email().max(160).optional().or(z.literal('')),
    email: z.string().trim().email().max(160).optional().or(z.literal('')),
    formId: z.string().trim().max(80).optional(),
    source: z.string().trim().max(80).optional(),
    sourcePage: z.string().trim().max(160).optional(),
    goal: z.string().trim().max(80).optional(),
    residency: z.string().trim().max(40).optional(),
    employmentType: z.string().trim().max(40).optional(),
    community: z.string().trim().max(120).optional(),
    propertyPriceAed: z.coerce.number().min(0).max(500_000_000).optional(),
    propertyValueAed: z.coerce.number().min(0).max(500_000_000).optional(),
    targetLoanAed: z.coerce.number().min(0).max(500_000_000).optional(),
    loanAmountAed: z.coerce.number().min(0).max(500_000_000).optional(),
    monthlyIncomeAed: z.coerce.number().min(0).max(50_000_000).optional(),
    partnerRef: z.string().trim().max(40).optional(),
    advisorHint: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(3000).optional(),
    topic: z.string().trim().max(160).optional().catch(undefined),
    message: z.string().trim().max(3000).optional().catch(undefined),
    slot: z.string().trim().max(120).optional().catch(undefined),
    marketingConsent: z.enum(['Opted in', 'Opted out', 'Unknown']).optional(),
  })
  .passthrough()

/** A person applying with the main applicant. */
const coApplicantSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  relationshipToMain: z.string().trim().max(60).optional().or(z.literal('')).transform(v => v || undefined),
  email: z.string().trim().email().max(160).optional().or(z.literal('')).transform(v => v || undefined),
  workEmail: z.string().trim().email().max(160).optional().or(z.literal('')).transform(v => v || undefined),
  phone: z.string().trim().max(40).optional().or(z.literal('')).transform(v => v || undefined),
  residency: z.string().trim().max(40).optional(),
  employmentType: z.string().trim().max(40).optional(),
  monthlyIncomeAed: z.coerce.number().min(0).max(50_000_000).optional(),
})

const intakeApplicationSchema = z.object({
  applicant: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().min(7).max(40),
    nationality: z.string().trim().max(80).optional(),
    residency: z.string().trim().min(2).max(40).default('expat_resident'),
    employmentType: z.string().trim().min(2).max(40).default('salaried'),
    employerOrCompanyName: z.string().trim().max(160).optional(),
    monthlyIncomeAed: z.coerce.number().positive().max(50_000_000),
    existingEmisAed: z.coerce.number().min(0).max(50_000_000).optional(),
    creditCardLimitsAed: z.coerce.number().min(0).max(50_000_000).optional(),
  }),
  property: z.object({
    emirate: z.string().trim().min(2).max(60).default('Dubai'),
    community: z.string().trim().max(120).optional(),
    projectOrBuilding: z.string().trim().max(140).optional(),
    propertyType: z.string().trim().max(40).optional(),
    transactionType: z.string().trim().max(80).optional(),
    propertyValueAed: z.coerce.number().positive().max(500_000_000),
    requestedLoanAed: z.coerce.number().min(0).max(500_000_000),
    expectedRentAed: z.coerce.number().min(0).max(50_000_000).optional(),
    isFirstHome: z.boolean().optional(),
    isOffPlan: z.boolean().optional(),
    tenureYears: z.coerce.number().int().min(1).max(25).optional(),
  }),
  coApplicants: z.array(coApplicantSchema).max(MAX_CO_APPLICANTS).optional(),
  /** One co-applicant, as older clients send it; ignored when coApplicants is sent. */
  coBorrower: coApplicantSchema.nullish(),
  consent: z.object({
    creditCheck: z.literal(true),
    shareWithBanks: z.literal(true),
    privacyNotice: z.literal(true),
  }),
  password: z.string().min(8).max(128).optional(),
  partnerRef: z.string().trim().max(40).optional(),
  sourcePage: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
})

/** An enquiry from a form on the website or on the Hub: one lead, one line in the Enquiries inbox. */
export function receiveWebsiteLead(input: unknown, ctx: { payload: string; source?: 'website_form' | 'hub_form' }) {
  const parsed = intakeLeadSchema.parse(input)
  const contactName = parsed.contactName || parsed.fullName || parsed.name || ''
  const contactPhone = parsed.contactPhone || parsed.phone || ''
  const contactEmail = parsed.contactEmail || parsed.email || ''
  if (contactName.trim().length < 2) throw bad('Contact name is required')
  if (!contactPhone && !contactEmail) throw bad('Contact phone or email is required')

  const res = upsertWebsiteLead({
    eventId: parsed.eventId,
    contactName,
    contactPhone,
    contactEmail,
    source: parsed.source || (parsed.formId ? `betterwaymortgages.ae (${parsed.formId})` : 'betterwaymortgages.ae'),
    sourcePage: parsed.sourcePage,
    goal: parsed.goal,
    residency: parsed.residency,
    employmentType: parsed.employmentType,
    community: parsed.community,
    propertyPriceAed: parsed.propertyPriceAed ?? parsed.propertyValueAed,
    targetLoanAed: parsed.targetLoanAed ?? parsed.loanAmountAed,
    monthlyIncomeAed: parsed.monthlyIncomeAed,
    partnerRef: parsed.partnerRef,
    advisorHint: parsed.advisorHint,
    notes: parsed.notes,
    marketingConsent: parsed.marketingConsent,
    payloadJson: ctx.payload.slice(0, 8000),
  })
  // The same form sent twice (one event id) is one enquiry; a second enquiry from the same person is a new message.
  if (!res.repeatedEvent) {
    const aed = (n: unknown) => `AED ${Number(n).toLocaleString('en-US')}`
    receiveEnquiry({
      key: `lead:${res.lead.id}`, source: ctx.source || 'website_form', subject: parsed.topic || parsed.goal || 'Website enquiry',
      name: contactName, phone: contactPhone, email: contactEmail, page: parsed.sourcePage, leadId: Number(res.lead.id),
      message: [
        parsed.message || parsed.notes,
        parsed.goal && parsed.goal !== parsed.topic ? `Looking for: ${parsed.goal}` : '',
        parsed.propertyPriceAed ?? parsed.propertyValueAed ? `Property price: ${aed(parsed.propertyPriceAed ?? parsed.propertyValueAed)}` : '',
        parsed.targetLoanAed ?? parsed.loanAmountAed ? `Loan wanted: ${aed(parsed.targetLoanAed ?? parsed.loanAmountAed)}` : '',
        parsed.monthlyIncomeAed ? `Monthly income: ${aed(parsed.monthlyIncomeAed)}` : '',
        parsed.community ? `Area: ${parsed.community}` : '',
        parsed.slot ? `Best time: ${parsed.slot}` : '',
      ].filter(Boolean).join('\n') || 'Asked to be contacted.',
    })
  }
  return res
}

/** A full mortgage application made online: lead, mortgage case with a client portal, and the Enquiries inbox. */
export function receiveOnlineApplication(input: unknown, ctx: { clientIp: string; consentedAt: string; channel?: string }) {
  const channel = ctx.channel || 'Website Online Application'
  const parsed = intakeApplicationSchema.parse(input)
  const tm = resolveDeskUserByRole('TEAM_MANAGER', 'manager@betterwaymortgages.ae')
  const owner = resolveDeskUserByRole('OWNER', 'warda@betterwaymortgages.ae')
  const actorUserId = tm?.id ?? owner?.id ?? 1

  const leadRes = upsertWebsiteLead({
    contactName: parsed.applicant.fullName,
    contactPhone: parsed.applicant.phone,
    contactEmail: parsed.applicant.email,
    source: channel,
    sourcePage: parsed.sourcePage || '/apply',
    goal: parsed.property.transactionType,
    residency: parsed.applicant.residency,
    employmentType: parsed.applicant.employmentType,
    community: parsed.property.community,
    propertyPriceAed: parsed.property.propertyValueAed,
    targetLoanAed: parsed.property.requestedLoanAed,
    monthlyIncomeAed: parsed.applicant.monthlyIncomeAed,
    partnerRef: parsed.partnerRef,
    advisorHint: tm?.email || 'manager@betterwaymortgages.ae',
    notes: parsed.notes,
    marketingConsent: 'Unknown',
    // The portal password the client chose is never kept in readable form.
    payloadJson: JSON.stringify({ ...parsed, password: undefined }).slice(0, 8000),
  })

  const created = createCaseLoginRecord({
    actorUserId,
    actorName: tm?.name || 'Team Manager',
    actorRole: 'TEAM_MANAGER',
    teamManagerUserId: tm?.id ?? actorUserId,
    sourceLeadId: leadRes.lead.id,
    leadChannel: channel,
    systemCreated: true,
    partnerRef: parsed.partnerRef,
    pipelineStage: '02_ELIGIBILITY',
    propertyDetails: parsed.property,
    mainApplicant: {
      ...parsed.applicant,
      workEmail: parsed.applicant.email,
    },
    coApplicants: (parsed.coApplicants?.length ? parsed.coApplicants : parsed.coBorrower ? [parsed.coBorrower] : []).map(c => ({
      ...c,
      workEmail: c.workEmail || c.email || '',
    })),
    onlineConsent: {
      ...parsed.consent,
      submittedIp: ctx.clientIp,
      consentedAt: ctx.consentedAt,
    },
    clientProvidedPassword: parsed.password,
    initialClientNote: parsed.notes,
  })

  receiveEnquiry({
    key: `case:${created.row.id}`, source: 'application', subject: `Mortgage application ${created.row.permanent_ref || created.row.ref_id}`,
    name: parsed.applicant.fullName, phone: parsed.applicant.phone, email: parsed.applicant.email, page: parsed.sourcePage || '/apply',
    leadId: Number(leadRes.lead.id), caseLoginId: Number(created.row.id),
    message: [
      'Applied for a mortgage online.',
      parsed.property.propertyValueAed ? `Property price: AED ${Number(parsed.property.propertyValueAed).toLocaleString('en-US')}` : '',
      parsed.property.requestedLoanAed ? `Loan wanted: AED ${Number(parsed.property.requestedLoanAed).toLocaleString('en-US')}` : '',
      parsed.notes,
    ].filter(Boolean).join('\n'),
  })
  return { created, leadReferenceCode: leadRes.referenceCode }
}
