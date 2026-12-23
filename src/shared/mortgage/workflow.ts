import type { StageCode } from './types';

export interface PipelineStageDef {
  order: number;
  code: StageCode;
  label: string;
  shortLabel: string;
  labelAr: string;
  ownerDesk: string;
  slaHours: number;
  requiredEvidence: string;
  accentHex: string;
}

export const PIPELINE_STAGES: readonly PipelineStageDef[] = [
  { order: 1, code: '01_ENQUIRY', label: 'Enquiry', shortLabel: '01 Enquiry', labelAr: 'استفسار جديد', ownerDesk: 'Advisory / CRM', slaHours: 1, requiredEvidence: 'Source attributed, duplicate checked & PDPL consent logged', accentHex: '#0A1128' },
  { order: 2, code: '02_ELIGIBILITY', label: 'Eligibility & Fact-Find', shortLabel: '02 Eligibility', labelAr: 'الأهلية والتقييم', ownerDesk: 'Advisory', slaHours: 12, requiredEvidence: 'CBUAE 50% DBR stress test, LTV & age cap verified', accentHex: '#1D4ED8' },
  { order: 3, code: '03_PICK_BANKS', label: 'Pick Banks', shortLabel: '03 Pick Banks', labelAr: 'اختيار البنوك', ownerDesk: 'Advisory', slaHours: 24, requiredEvidence: '1–3 partner banks shortlisted & comparison quote sent', accentHex: '#0369A1' },
  { order: 4, code: '04_COLLECT_PAPERS', label: 'Collect Papers', shortLabel: '04 Papers', labelAr: 'جمع المستندات', ownerDesk: 'Advisory / Docs', slaHours: 48, requiredEvidence: 'All mandatory Vault documents uploaded & recency verified', accentHex: '#0F766E' },
  { order: 5, code: '05_SUBMIT', label: 'Submit to Bank', shortLabel: '05 Submit', labelAr: 'التقديم للبنك', ownerDesk: 'Operations', slaHours: 24, requiredEvidence: 'Bank application submitted & lender reference logged', accentHex: '#0D8A6A' },
  { order: 6, code: '06_PRE_APPROVAL', label: 'Get Pre-Approval', shortLabel: '06 Pre-Approval', labelAr: 'الموافقة المبدئية', ownerDesk: 'Operations', slaHours: 96, requiredEvidence: 'Written Pre-Approval (AIP) uploaded & expiry date set', accentHex: '#059669' },
  { order: 7, code: '07_VALUATION', label: 'Property Valuation', shortLabel: '07 Valuation', labelAr: 'تقييم العقار', ownerDesk: 'Eligibility & Bank Offers', slaHours: 72, requiredEvidence: 'Bank valuation booked, inspected & valuation value logged', accentHex: '#B45309' },
  { order: 8, code: '08_FOL', label: 'Final Offer (FOL)', shortLabel: '08 FOL', labelAr: 'العرض النهائي', ownerDesk: 'Operations', slaHours: 72, requiredEvidence: 'Final Offer Letter signed, Joint KFS & Takaful confirmed', accentHex: '#C2410C' },
  { order: 9, code: '09_DEVELOPER_NOC', label: 'Developer NOC', shortLabel: '09 Dev NOC', labelAr: 'عدم ممانعة المطور', ownerDesk: 'Operations', slaHours: 96, requiredEvidence: 'Developer SOA settled / e-NOC issued (or Liability Letter)', accentHex: '#7C3AED' },
  { order: 10, code: '10_DISBURSAL', label: 'Transfer & Disbursal', shortLabel: '10 Disbursal', labelAr: 'التحويل والصرف', ownerDesk: 'Operations', slaHours: 48, requiredEvidence: 'DLD Trustee transfer completed & bank disbursal confirmed', accentHex: '#15803D' },
  { order: 11, code: '11_COMMISSION', label: 'Commission & Payout', shortLabel: '11 Commission', labelAr: 'العمولة والتسوية', ownerDesk: 'Accounts / Finance', slaHours: 72, requiredEvidence: 'Bank DSA invoice matched, 5% VAT booked & partner payout cleared', accentHex: '#D4AF37' },
  { order: 12, code: '12_CLIENT_CARE', label: 'Client Care & Rate-Reset', shortLabel: '12 Client Care', labelAr: 'رعاية العميل', ownerDesk: 'Advisory / Care', slaHours: 0, requiredEvidence: 'Handover care sent & 90-day pre-revert buyout watch scheduled', accentHex: '#0A4A3E' },
];

export const STAGE_ORDER_MAP: Record<StageCode, number> = Object.fromEntries(
  PIPELINE_STAGES.map((s) => [s.code, s.order]),
) as Record<StageCode, number>;

const LEGACY_STAGE_ALIASES: Record<string, StageCode> = {
  '03_PROPOSAL_SENT': '03_PICK_BANKS',
  '09_NOC_TRUSTEE': '09_DEVELOPER_NOC',
  'ENQUIRY': '01_ENQUIRY',
  'ELIGIBILITY': '02_ELIGIBILITY',
  'PICK_BANKS': '03_PICK_BANKS',
  'PROPOSAL_SENT': '03_PICK_BANKS',
  'COLLECT_PAPERS': '04_COLLECT_PAPERS',
  'SUBMIT': '05_SUBMIT',
  'PRE_APPROVAL': '06_PRE_APPROVAL',
  'VALUATION': '07_VALUATION',
  'FOL': '08_FOL',
  'DEVELOPER_NOC': '09_DEVELOPER_NOC',
  'NOC_TRUSTEE': '09_DEVELOPER_NOC',
  'DISBURSAL': '10_DISBURSAL',
  'COMMISSION': '11_COMMISSION',
  'CLIENT_CARE': '12_CLIENT_CARE',
};

export function normalizePipelineStageCode(raw: unknown): StageCode {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '01_ENQUIRY';
  if (Object.prototype.hasOwnProperty.call(STAGE_ORDER_MAP, clean)) {
    return clean as StageCode;
  }
  return LEGACY_STAGE_ALIASES[clean] ?? '01_ENQUIRY';
}

export function isValidPipelineStageInput(raw: unknown): boolean {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return false;
  return (
    Object.prototype.hasOwnProperty.call(STAGE_ORDER_MAP, clean) ||
    Object.prototype.hasOwnProperty.call(LEGACY_STAGE_ALIASES, clean)
  );
}

export function findPipelineStageDef(raw: unknown): PipelineStageDef {
  const code = normalizePipelineStageCode(raw);
  return PIPELINE_STAGES.find((s) => s.code === code) ?? PIPELINE_STAGES[0]!;
}

export const MORTGAGE_TYPES = [
  'Resale Purchase (Secondary)',
  'Handover Payment (SOA)',
  'Equity Refinance',
  'Buy-Out (Refinance)',
  'Buy-Out + Equity',
  'Off-Plan Finance',
  'Non-Resident Purchase',
] as const;

export const ENQUIRY_CHANNELS = [
  'Cold Calling',
  'Website',
  'Online Chat',
  'WhatsApp',
  'Bayut',
  'Property Finder',
  'Referral',
  'Phone Call',
  'Walk-in (Oud Metha)',
  'Social Media',
  'Brokerage Partner Relay',
] as const;

export type BorrowerProfileType =
  | 'salaried'
  | 'self_employed_full'
  | 'self_employed_low_doc'
  | 'non_resident'
  | 'non_resident_self_employed';

export interface CoreDocRequirement {
  category: string;
  name: string;
  mandatory: boolean;
  recencyDays: number;
  profiles: BorrowerProfileType[];
}

/** Complete per-client Document Vault core checklist covering all user-specified + CBUAE/Betterway docs. */
export const CORE_DOCUMENT_CHECKLIST: readonly CoreDocRequirement[] = [
  { category: 'Identity', name: 'Passport Copy (Color — All Pages)', mandatory: true, recencyDays: 365, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Identity', name: 'Emirates ID (Front & Back)', mandatory: true, recencyDays: 365, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc'] },
  { category: 'Identity', name: 'UAE Residency Visa Page', mandatory: true, recencyDays: 365, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc'] },
  { category: 'Income', name: 'Latest Salary Certificate (Addressed to Bank)', mandatory: true, recencyDays: 30, profiles: ['salaried', 'non_resident'] },
  { category: 'Income', name: 'Last 6 Months Payslips', mandatory: true, recencyDays: 30, profiles: ['salaried', 'non_resident'] },
  { category: 'Banking', name: 'Last 6 Months Bank Statements (Salary / Personal Credits)', mandatory: true, recencyDays: 30, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Credit', name: 'AECB Credit Report (or Home Country Bureau)', mandatory: true, recencyDays: 30, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Bank Forms', name: 'Signed Bank Application Form', mandatory: true, recencyDays: 60, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Bank Forms', name: 'Signed Information Sheet & CBUAE KFS', mandatory: true, recencyDays: 60, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Property', name: 'Property Form F (MOU / Sale Contract)', mandatory: true, recencyDays: 90, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Property', name: 'Oqood (Off-Plan / Handover Registration)', mandatory: false, recencyDays: 365, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Property', name: 'Title Deed (Ready Property / Buyout / Equity)', mandatory: false, recencyDays: 365, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Property', name: 'Developer Statement of Account (SOA) & NOC', mandatory: true, recencyDays: 30, profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc', 'non_resident', 'non_resident_self_employed'] },
  { category: 'Business', name: 'Trade License (Min 2 Years), MOA & Share Certificate', mandatory: true, recencyDays: 365, profiles: ['self_employed_full', 'self_employed_low_doc', 'non_resident_self_employed'] },
  { category: 'Business', name: 'Last 4 Quarters UAE VAT Returns & Office Tenancy Contract', mandatory: true, recencyDays: 90, profiles: ['self_employed_full', 'self_employed_low_doc'] },
  { category: 'Business', name: '2 Years Audited Financials & 12m Corporate Bank Statements', mandatory: true, recencyDays: 365, profiles: ['self_employed_full', 'non_resident_self_employed'] },
  { category: 'Business', name: 'Bank Pre-Approval Fee Cheque (AED 1,050) & Active Website Proof', mandatory: true, recencyDays: 30, profiles: ['self_employed_low_doc'] },
  { category: 'International', name: 'Home Country National ID, Utility Bill & HR Verification Email', mandatory: true, recencyDays: 90, profiles: ['non_resident', 'non_resident_self_employed'] },
];

export function normalizeBorrowerProfileForChecklist(profile: string): BorrowerProfileType {
  if (profile === 'non_resident_self_employed') return 'non_resident_self_employed';
  if (profile === 'self_employed_low_doc') return 'self_employed_low_doc';
  if (profile === 'self_employed_full' || profile === 'self_employed') return 'self_employed_full';
  if (profile === 'non_resident' || profile === 'non_resident_salaried') return 'non_resident';
  return 'salaried';
}

/** Employment types a case is filed under (the values leads and the deals board use), in form order. */
export const EMPLOYMENT_PROFILE_OPTIONS = [
  { value: 'salaried', label: 'Salaried' },
  { value: 'self_employed_full', label: 'Self-employed (full documents)' },
  { value: 'self_employed_low_doc', label: 'Self-employed (low-doc)' },
  { value: 'non_resident_salaried', label: 'Non-resident, salaried' },
  { value: 'non_resident_self_employed', label: 'Non-resident, self-employed' },
] as const;

/** The label for a saved employment type; older free-text values are shown as saved. */
export function employmentProfileLabel(raw: string | null | undefined): string {
  return EMPLOYMENT_PROFILE_OPTIONS.find((o) => o.value === raw)?.label ?? (raw || 'Salaried');
}

/** Residency of an applicant (the values leads and the deals board use), in form order. */
export const RESIDENCY_OPTIONS = [
  { value: 'expat_resident', label: 'UAE resident (expat)' },
  { value: 'uae_national', label: 'UAE national' },
  { value: 'non_resident', label: 'Non-resident' },
] as const;

export type ResidencyValue = (typeof RESIDENCY_OPTIONS)[number]['value'];

/**
 * The residency a saved value means. Older cases saved free text such as "UAE Resident (Expat)" or
 * "Non-Resident"; anything not recognised is a UAE resident (expat), the usual case.
 */
export function residencyValue(raw: string | null | undefined): ResidencyValue {
  const v = String(raw ?? '').trim().toLowerCase();
  // "national" as its own word ("UAE National", "uae_national"), not inside "international".
  if (v === 'uae_national' || /(^|[\s_(-])national/.test(v) || v.includes('emirati')) return 'uae_national';
  if (v === 'non_resident' || /^non[\s_-]?res/.test(v) || v.includes('non-resident') || v.includes('non resident')) return 'non_resident';
  return 'expat_resident';
}

export function residencyLabel(raw: string | null | undefined): string {
  const value = residencyValue(raw);
  return RESIDENCY_OPTIONS.find((o) => o.value === value)!.label;
}

/**
 * The employment type that fits a residency: a non-resident is filed as non-resident salaried or
 * self-employed, a UAE resident or national as salaried or self-employed. Keeps the two choices agreeing.
 */
export function employmentForResidency(employment: string, residency: string): string {
  const nonResident = residencyValue(residency) === 'non_resident';
  const selfEmployed = employment.includes('self_employed');
  if (nonResident) return selfEmployed ? 'non_resident_self_employed' : 'non_resident_salaried';
  if (employment === 'non_resident_salaried') return 'salaried';
  if (employment === 'non_resident_self_employed') return 'self_employed_full';
  return employment || 'salaried';
}

/** The document profile for an employment type and residency. A non-resident always gets the non-resident set. */
export function checklistProfileFor(employment: string, residency?: string | null): BorrowerProfileType {
  if (residency && residencyValue(residency) === 'non_resident') {
    return employment.includes('self_employed') ? 'non_resident_self_employed' : 'non_resident';
  }
  return normalizeBorrowerProfileForChecklist(employment);
}

/** A UAE national has no residency visa; banks ask for the family book instead. */
export const UAE_NATIONAL_VISA_DOC = 'UAE Residency Visa Page';
export const UAE_NATIONAL_FAMILY_BOOK: CoreDocRequirement = {
  category: 'Identity',
  name: 'Family Book (Khulasat Al Qaid)',
  mandatory: false,
  recencyDays: 365,
  profiles: ['salaried', 'self_employed_full', 'self_employed_low_doc'],
};

export function getChecklistForProfile(profile: BorrowerProfileType): CoreDocRequirement[] {
  return CORE_DOCUMENT_CHECKLIST.filter((d) => d.profiles.includes(profile));
}

/** Most co-applicants one Mortgage Application takes, besides the main applicant. */
export const MAX_CO_APPLICANTS = 5;

/**
 * Document owner for co-applicant n (1, 2…). Co-applicant 1 is 'co_borrower', the name cases and the
 * website used before more than one was allowed; the next are 'co_borrower_2', 'co_borrower_3'…
 */
export function coApplicantOwnerRole(n: number): string {
  return n <= 1 ? 'co_borrower' : `co_borrower_${n}`;
}

/** The co-applicant number a document owner names, or null for the main applicant and the property. */
export function coApplicantNumber(owner: string): number | null {
  if (owner === 'co_borrower') return 1;
  const m = /^co_borrower_(\d+)$/.exec(owner);
  return m ? Number(m[1]) : null;
}

/** "Main applicant", "Co-applicant 2" or "Property", for a document owner. */
export function applicantOwnerLabel(owner: string): string {
  if (owner === 'main_applicant') return 'Main applicant';
  if (owner === 'property') return 'Property';
  const n = coApplicantNumber(owner);
  return n ? `Co-applicant ${n}` : owner.replace(/_/g, ' ');
}

/** Co-applicants saved on a Mortgage Application: a list, or the one co-borrower object older cases kept. */
export function readCoApplicants(saved: unknown): Array<Record<string, any>> {
  let value = saved;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  const list: unknown[] = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
  return list.filter(
    (c): c is Record<string, any> => Boolean(c) && typeof c === 'object' && String((c as any).fullName ?? '').trim().length > 0,
  );
}

export interface DualChecklistEntry {
  /** 'main_applicant', 'property', or a co-applicant (see coApplicantOwnerRole). */
  owner: string;
  category: string;
  name: string;
  mandatory: boolean;
  recencyDays: number;
}

/**
 * Document checklist for a Mortgage Application: the main applicant's documents for their employment and
 * residency, the same documents again for every co-applicant (each applicant gives the bank the full
 * set), then the property documents once.
 *
 * `coApplicants` is a count, or the co-applicants themselves: a co-applicant who is a UAE national is
 * not asked for a residency visa (the family book instead), as for a main applicant who is one.
 * A co-applicant with no residency of their own takes the main applicant's.
 */
export function buildApplicantChecklist(
  mainProfileRaw: string,
  coApplicants: number | ReadonlyArray<{ residency?: string | null }> = 0,
  mainResidency?: string | null,
): DualChecklistEntry[] {
  const profile = checklistProfileFor(mainProfileRaw, mainResidency);
  const personal = getChecklistForProfile(profile)
    .filter((d) => d.category !== 'Property')
    .map((d) => ({ category: d.category, name: d.name, mandatory: d.mandatory, recencyDays: d.recencyDays }));
  personal.push({
    category: 'Employment Verification',
    name: 'Official Work Email Confirmation / HR Verification Contact',
    mandatory: true,
    recencyDays: 30,
  });

  const forPerson = (residency: string | null | undefined) => {
    if (residencyValue(residency) !== 'uae_national' || !personal.some((d) => d.name === UAE_NATIONAL_VISA_DOC)) return personal;
    const { category, name, mandatory, recencyDays } = UAE_NATIONAL_FAMILY_BOOK;
    return personal.map((d) => (d.name === UAE_NATIONAL_VISA_DOC ? { category, name, mandatory, recencyDays } : d));
  };

  const list = typeof coApplicants === 'number' ? Array.from({ length: Math.max(0, Math.floor(coApplicants)) }, () => ({})) : [...coApplicants];
  const people: Array<{ owner: string; residency: string | null | undefined }> = [
    { owner: 'main_applicant', residency: mainResidency },
    ...list.slice(0, MAX_CO_APPLICANTS).map((c: { residency?: string | null }, i) => ({
      owner: coApplicantOwnerRole(i + 1),
      residency: c.residency || mainResidency,
    })),
  ];
  const propertyDocs: DualChecklistEntry[] = CORE_DOCUMENT_CHECKLIST.filter((d) => d.category === 'Property').map((d) => ({
    owner: 'property',
    category: d.category,
    name: d.name,
    mandatory: d.mandatory,
    recencyDays: d.recencyDays,
  }));

  return [...people.flatMap((p) => forPerson(p.residency).map((d) => ({ owner: p.owner, ...d }))), ...propertyDocs];
}

export const FORBIDDEN_PAYMENT_TERMS = [
  'personal',
  'advisor account',
  'agent personal',
  'cash in hand',
  'cash-in-hand',
  'personal iban',
  'private account',
  'individual account',
] as const;

export const LEGAL_UAE_PAYMENT_CHANNELS = [
  'Betterway Mortgages LLC Corporate Bank Account (AED)',
  'Lending Bank Direct DSA Settlement Wire (SWIFT/UAEFTS)',
  'DLD Trustee / Developer Escrow Account',
  "Manager's Cheque (Payable to Seller / Bank / DLD)",
  'Licensed UAE Exchange House (CBUAE Regulated)',
] as const;
