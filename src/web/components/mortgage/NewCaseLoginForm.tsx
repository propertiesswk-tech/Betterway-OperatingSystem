import React, { useEffect, useId, useMemo, useState } from 'react';
import { Check, Plus, RotateCcw, UserPlus, Users, X } from 'lucide-react';
import { UAE_BANKS } from '@shared/mortgage/banks';
import { CARD_LIMIT_FACTOR } from '@shared/mortgage/eligibility';
import {
  applicantOwnerLabel,
  buildApplicantChecklist,
  coApplicantNumber,
  EMPLOYMENT_PROFILE_OPTIONS,
  employmentForResidency,
  MAX_CO_APPLICANTS,
  RESIDENCY_OPTIONS,
  residencyLabel,
  residencyValue,
} from '@shared/mortgage/workflow';
import { apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { CorporateActionButton } from '../motion/CorporatePrimitives21';

// Choices as in the phone app's enquiry form (and the leads record in src/shared/entities/crm.ts).
const SOURCES = [
  'WhatsApp',
  'Inbound Call',
  'Referral',
  'Walk-in',
  'Existing Client',
  'Partner Agency Referral',
  'Developer Referral',
  'Bank RM Referral',
  'betterwaymortgages.ae',
  'Website Calculator',
  'Google Ads',
  'Meta Ads',
  'Instagram',
  'LinkedIn',
  'Cold Call',
  'Other',
];
const REFERRAL_SOURCES = new Set(['Referral', 'Partner Agency Referral', 'Developer Referral', 'Bank RM Referral', 'Existing Client']);
const MARITAL = ['Single', 'Married', 'Divorced', 'Widowed'];
const AECB = ['Not checked', 'Clean', 'Late payments', 'Bounced cheque', 'Default / write-off'];
const PURPOSES = [
  'Residential Purchase (Ready)',
  'Off-Plan Mortgage',
  'Buyout / Refinance',
  'Equity Release',
  'Handover Finance (SOA)',
  'Commercial Mortgage',
  'Non-Resident Purchase',
  'Islamic Home Finance',
  'Building / Plot Finance',
];
const PROPERTY_STATUS = ['Not yet identified', 'Ready', 'Off-plan', 'Under construction'];
const EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Umm Al Quwain', 'Fujairah'];
const PROPERTY_TYPES = ['Apartment', 'Villa', 'Townhouse', 'Plot', 'Commercial'];
const CONSENT: Array<[string, string]> = [
  ['Opted in', 'Agreed'],
  ['Opted out', 'Refused'],
  ['Unknown', 'Not asked'],
];
const MAX_BANKS = 5;

/** An enquiry (lead) a case can be opened from; the fields the phone app's enquiry form saves. */
export type LeadForCase = Record<string, unknown> & { id: number };

interface CoApplicantDraft {
  fullName: string;
  relationshipToMain: string;
  phone: string;
  residency: string;
  monthlyIncomeAed: string;
  existingEmisAed: string;
}

const EMPTY = {
  name: '',
  phone: '',
  whatsapp: '',
  email: '',
  nationality: '',
  dob: '',
  residency: 'expat_resident',
  marital: '',
  dependents: '',
  source: '',
  referredBy: '',
  referrerPhone: '',
  partnerRef: '',
  consent: 'Unknown',
  employment: 'salaried',
  employer: '',
  jobTitle: '',
  yearsInJob: '',
  income: '',
  otherIncome: '',
  salaryBank: '',
  personalLoan: '',
  carLoan: '',
  mortgageEmi: '',
  otherEmi: '',
  cardLimits: '',
  aecb: '',
  liabilitiesNotes: '',
  purpose: '',
  propertyStatus: '',
  emirate: 'Dubai',
  propertyType: '',
  community: '',
  project: '',
  price: '',
  loan: '',
  downPayment: '',
  tenure: '25',
  firstProperty: 'Yes',
  clientNote: '',
  staffNote: '',
};
type Form = typeof EMPTY;

const num = (s: string): number | undefined => {
  const n = Number(String(s).replace(/,/g, '').trim());
  return String(s).trim() && Number.isFinite(n) ? n : undefined;
};
const text = (s: string): string | undefined => s.trim() || undefined;
/** What the server shows instead of a value hidden on this account (masked fields). */
const HIDDEN = '••••';
const str = (v: unknown): string => (v === null || v === undefined || v === HIDDEN ? '' : String(v));
const amount = (v: unknown): string => (Number(v) > 0 ? String(Math.round(Number(v))) : '');
const pickFrom = (options: readonly string[], v: unknown): string => {
  const s = str(v).trim().toLowerCase();
  return options.find((o) => o.toLowerCase() === s) ?? '';
};

/** Banks named in a free-text "preferred banks" note ("ENBD, ADCB"). */
function banksFromText(raw: unknown): string[] {
  const parts = str(raw)
    .split(/[,/;|]+/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const hit = UAE_BANKS.find((b) => b.name.toLowerCase() === p || b.short.toLowerCase() === p || b.name.toLowerCase().includes(p));
    if (hit && !out.includes(hit.name)) out.push(hit.name);
  }
  return out.slice(0, MAX_BANKS);
}

function formFromLead(l: LeadForCase): { form: Form; coApplicants: CoApplicantDraft[]; banks: string[]; phoneHidden: boolean } {
  const residency = residencyValue(str(l.residency));
  const employment = EMPLOYMENT_PROFILE_OPTIONS.some((o) => o.value === l.employment_type)
    ? employmentForResidency(str(l.employment_type), residency)
    : employmentForResidency('salaried', residency);
  const name = str(l.company || l.contact_name).trim();
  const coName = str(l.contact_name).trim();
  const coApplicants: CoApplicantDraft[] =
    coName && coName.toLowerCase() !== name.toLowerCase()
      ? [
          {
            fullName: coName,
            relationshipToMain: str(l.co_borrower_relation),
            phone: '',
            residency: '',
            monthlyIncomeAed: amount(l.co_borrower_income_aed),
            existingEmisAed: amount(l.co_borrower_emi_aed),
          },
        ]
      : [];
  return {
    form: {
      ...EMPTY,
      name,
      phone: str(l.phone),
      whatsapp: str(l.whatsapp),
      email: str(l.email),
      nationality: str(l.nationality),
      dob: /^\d{4}-\d{2}-\d{2}/.test(str(l.date_of_birth)) ? str(l.date_of_birth).slice(0, 10) : '',
      residency,
      marital: pickFrom(MARITAL, l.marital_status),
      dependents: Number(l.dependents) > 0 ? String(l.dependents) : '',
      source: pickFrom(SOURCES, l.source),
      referredBy: str(l.referred_by),
      referrerPhone: str(l.referrer_phone),
      partnerRef: str(l.partner_ref),
      consent: ['Opted in', 'Opted out'].includes(str(l.marketing_consent)) ? str(l.marketing_consent) : 'Unknown',
      employment,
      employer: str(l.employer_name),
      jobTitle: str(l.job_title),
      yearsInJob: Number(l.years_in_job) > 0 ? String(l.years_in_job) : '',
      income: amount(l.monthly_income_aed),
      otherIncome: amount(l.other_income_aed),
      salaryBank: str(l.salary_bank),
      personalLoan: amount(l.personal_loan_emi_aed),
      carLoan: amount(l.car_loan_emi_aed),
      mortgageEmi: amount(l.existing_mortgage_emi_aed),
      otherEmi: amount(l.other_emi_aed),
      cardLimits: amount(l.credit_card_limits_aed),
      aecb: pickFrom(AECB, l.aecb_status),
      liabilitiesNotes: str(l.liabilities_notes),
      purpose: pickFrom(PURPOSES, l.interest),
      propertyStatus: pickFrom(PROPERTY_STATUS, l.property_status),
      emirate: pickFrom(EMIRATES, l.emirate) || 'Dubai',
      propertyType: pickFrom(PROPERTY_TYPES, l.property_type),
      community: str(l.target_community),
      project: str(l.project_building),
      price: amount(l.property_value_aed),
      loan: amount(l.est_value),
      downPayment: amount(l.down_payment_aed),
      tenure: Number(l.tenure_years) > 0 ? String(Math.min(25, Number(l.tenure_years))) : '25',
      firstProperty: str(l.first_property) === 'No' ? 'No' : 'Yes',
    },
    coApplicants,
    banks: banksFromText(l.preferred_banks),
    phoneHidden: l.phone === HIDDEN,
  };
}

const inputCls =
  'h-9 w-full px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] focus:outline-none focus:ring-2 focus:ring-[#0E6954]/30';

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-semibold text-[11.5px]">
        {label}
        {required && <span className="text-rose-600"> *</span>}
      </label>
      {children(id)}
      {hint && <div className="text-[10.5px] opacity-65">{hint}</div>}
    </div>
  );
}

/** One choice from a few, as chips (the phone app's chips). Clicking the chosen one again clears it when allowed. */
function Chips({
  label,
  required,
  options,
  value,
  onChange,
  allowClear = true,
}: {
  label: string;
  required?: boolean;
  options: ReadonlyArray<string | readonly [string, string]>;
  value: string;
  onChange: (v: string) => void;
  allowClear?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="font-semibold text-[11.5px]">
        {label}
        {required && <span className="text-rose-600"> *</span>}
      </div>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const [v, l] = typeof o === 'string' ? [o, o] : o;
          const on = value === v;
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on && allowClear ? '' : v)}
              className={`px-2.5 py-1 rounded-full border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                on
                  ? 'bg-[#0E6954] text-white border-[#0E6954]'
                  : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.14))] hover:border-[#0E6954]'
              }`}
            >
              {l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Step({
  n,
  id,
  title,
  done,
  subtitle,
  children,
}: {
  n: number;
  id: string;
  title: string;
  done: boolean;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-label={`${n}. ${title}`} className="scroll-mt-24 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-4 space-y-3">
      <div className="flex items-center gap-2.5">
        <span
          className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[12px] font-bold shrink-0 ${
            done ? 'bg-[#0E6954] text-white' : 'bg-[#D7B158]/25 text-[#6D5211]'
          }`}
        >
          {done ? <Check className="w-3.5 h-3.5" /> : n}
        </span>
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-bold leading-tight">
            {n}. {title}
          </h3>
          {subtitle && <div className="text-[11px] opacity-70">{subtitle}</div>}
        </div>
      </div>
      {children}
    </section>
  );
}

const STEPS = [
  { id: 'nc-client', title: 'Client details' },
  { id: 'nc-source', title: 'Source' },
  { id: 'nc-employment', title: 'Employment & income' },
  { id: 'nc-liabilities', title: 'Liabilities' },
  { id: 'nc-property', title: 'Property & requirement' },
  { id: 'nc-co', title: 'Co-applicants' },
  { id: 'nc-docs', title: 'Documents & notes' },
] as const;

export interface CreatedCaseLogin {
  caseLogin?: { id?: string; refId?: string };
  tempPassword?: string;
  /** The enquiry the case was opened from, now filled in with the case's details. */
  leadUpdated?: { id: number; ref: string; fields: string[] } | null;
}

/**
 * Opening a case, step by step as in the phone app: client details, source, employment and income,
 * liabilities, property, co-applicants, then the documents the case will ask for. Opened from an
 * enquiry, every step is filled in from it.
 */
export function NewCaseLoginForm({
  leads,
  initialRef,
  prefillLead,
  onCreated,
}: {
  leads: LeadForCase[];
  initialRef?: string;
  /** The enquiry the page was opened for (?ref=), filled in once it loads. */
  prefillLead?: LeadForCase | null;
  onCreated: (res: CreatedCaseLogin) => void | Promise<void>;
}) {
  const toast = useToast();
  const [f, setF] = useState<Form>(EMPTY);
  const [noLiabilities, setNoLiabilities] = useState(false);
  const [banks, setBanks] = useState<string[]>(['Emirates NBD']);
  const [coApplicants, setCoApplicants] = useState<CoApplicantDraft[]>([]);
  const [preferredRefId, setPreferredRefId] = useState((initialRef || '').trim().toUpperCase());
  const [sourceLeadId, setSourceLeadId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  /** The enquiry's number is hidden on this account; left empty, the case takes it from the enquiry. */
  const [phoneHidden, setPhoneHidden] = useState(false);

  const set = (k: keyof Form) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const input = (k: keyof Form) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k)(e.target.value) });

  function loadLead(l: LeadForCase, announce = true) {
    const next = formFromLead(l);
    setF(next.form);
    setCoApplicants(next.coApplicants);
    if (next.banks.length) setBanks(next.banks);
    const anyLiability = [next.form.personalLoan, next.form.carLoan, next.form.mortgageEmi, next.form.otherEmi, next.form.cardLimits].some(
      (v) => num(v) !== undefined,
    );
    setNoLiabilities(!anyLiability && /no loans/i.test(next.form.liabilitiesNotes));
    setSourceLeadId(l.id);
    setPhoneHidden(next.phoneHidden);
    const ref = str(l.permanent_ref || l.lead_no).toUpperCase();
    if (ref) setPreferredRefId(ref);
    if (announce) toast.success(`Filled in from enquiry ${ref || next.form.name}`);
  }

  useEffect(() => {
    if (prefillLead) loadLead(prefillLead, false);
    // Only when a different enquiry arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillLead?.id]);

  function reset() {
    setF(EMPTY);
    setNoLiabilities(false);
    setBanks(['Emirates NBD']);
    setCoApplicants([]);
    setPreferredRefId('');
    setSourceLeadId(null);
    setShowMissing(false);
    setPhoneHidden(false);
  }

  const residency = residencyValue(f.residency);
  const employmentOptions = (
    residency === 'non_resident'
      ? EMPLOYMENT_PROFILE_OPTIONS.filter((o) => o.value.startsWith('non_resident'))
      : EMPLOYMENT_PROFILE_OPTIONS.filter((o) => !o.value.startsWith('non_resident'))
  ).map((o) => [o.value, o.label] as const);

  const anyLiability = ['personalLoan', 'carLoan', 'mortgageEmi', 'otherEmi', 'cardLimits'].some((k) => num(f[k as keyof Form]) !== undefined);
  const price = num(f.price) ?? 0;
  const loan = num(f.loan) ?? 0;
  const namedCo = coApplicants.filter((c) => c.fullName.trim());

  // What each step still needs (as the phone app's enquiry form).
  const required: Array<{ step: number; label: string; ok: boolean }> = [
    { step: 1, label: 'Client name', ok: f.name.trim().length > 1 },
    { step: 1, label: 'UAE mobile', ok: f.phone.replace(/\D/g, '').length >= 7 || (phoneHidden && sourceLeadId !== null && !f.phone.trim()) },
    { step: 1, label: 'Nationality', ok: Boolean(f.nationality.trim()) },
    { step: 1, label: 'Residency', ok: Boolean(f.residency) },
    { step: 2, label: 'Source', ok: Boolean(f.source) },
    ...(REFERRAL_SOURCES.has(f.source) ? [{ step: 2, label: 'Referred by', ok: Boolean(f.referredBy.trim()) }] : []),
    { step: 3, label: 'Employment', ok: Boolean(f.employment) },
    { step: 3, label: 'Employer / company', ok: Boolean(f.employer.trim()) },
    { step: 3, label: 'Monthly income', ok: (num(f.income) ?? 0) > 0 },
    { step: 4, label: 'Liabilities (or tick "No loans or cards")', ok: noLiabilities || anyLiability },
    { step: 4, label: 'Credit history (AECB)', ok: Boolean(f.aecb) },
    { step: 5, label: 'Mortgage purpose', ok: Boolean(f.purpose) },
    { step: 5, label: 'Property status', ok: Boolean(f.propertyStatus) },
    { step: 5, label: 'Emirate', ok: Boolean(f.emirate) },
    { step: 5, label: 'Property value', ok: price > 0 },
    { step: 5, label: 'Loan amount (not more than the property value)', ok: loan > 0 && loan <= price },
    ...coApplicants.map((c, i) => ({ step: 6, label: `Co-applicant ${i + 1} name`, ok: c.fullName.trim().length > 1 })),
  ];
  const missing = required.filter((r) => !r.ok);
  const filled = required.length - missing.length;
  const stepDone = (n: number) => required.filter((r) => r.step === n).every((r) => r.ok);

  const dbr = useMemo(() => {
    const coIncome = coApplicants.reduce((s, c) => s + (num(c.monthlyIncomeAed) ?? 0), 0);
    const coEmi = coApplicants.reduce((s, c) => s + (num(c.existingEmisAed) ?? 0), 0);
    const income = (num(f.income) ?? 0) + (num(f.otherIncome) ?? 0) + coIncome;
    const emis = noLiabilities
      ? coEmi
      : (num(f.personalLoan) ?? 0) + (num(f.carLoan) ?? 0) + (num(f.mortgageEmi) ?? 0) + (num(f.otherEmi) ?? 0) + coEmi;
    const cards = noLiabilities ? 0 : (num(f.cardLimits) ?? 0) * CARD_LIMIT_FACTOR;
    const commitments = emis + cards;
    return { income, commitments, cards, pct: income > 0 ? (commitments / income) * 100 : 0, room: Math.max(0, income * 0.5 - commitments) };
  }, [f, noLiabilities, coApplicants]);

  // Every co-applicant row counts (each needs a name before the case can be created).
  const checklist = useMemo(
    () => buildApplicantChecklist(f.employment, coApplicants, f.residency),
    [f.employment, f.residency, coApplicants],
  );
  const byOwner = useMemo(() => {
    const m = new Map<string, typeof checklist>();
    for (const d of checklist) m.set(d.owner, [...(m.get(d.owner) ?? []), d]);
    return [...m.entries()];
  }, [checklist]);

  function pickResidency(v: string) {
    setF((p) => ({ ...p, residency: v, employment: employmentForResidency(p.employment, v) }));
  }

  function toggleBank(name: string) {
    setBanks((list) => (list.includes(name) ? list.filter((b) => b !== name) : list.length >= MAX_BANKS ? list : [...list, name]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (missing.length) {
      setShowMissing(true);
      toast.warn(`Still needed: ${missing.map((m) => m.label).join(', ')}`, 'Fill in the case');
      document.getElementById(STEPS[missing[0]!.step - 1]!.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (f.dob && !/^\d{4}-\d{2}-\d{2}$/.test(f.dob)) {
      toast.warn('Write the date of birth as YYYY-MM-DD, for example 1988-04-23.');
      return;
    }
    const zero = (s: string) => (noLiabilities ? 0 : num(s));
    const emiTotal = [f.personalLoan, f.carLoan, f.mortgageEmi, f.otherEmi].reduce((s, v) => s + (zero(v) ?? 0), 0);
    setBusy(true);
    try {
      const ref = preferredRefId.trim().toUpperCase() || undefined;
      const res = await apiPost<CreatedCaseLogin>('/api/v1/case-logins', {
        preferredRefId: ref,
        permanentRef: ref,
        sourceLeadId: sourceLeadId ?? undefined,
        leadChannel: f.source || undefined,
        partnerRef: text(f.partnerRef),
        referredBy: REFERRAL_SOURCES.has(f.source) ? text(f.referredBy) : undefined,
        referrerPhone: REFERRAL_SOURCES.has(f.source) ? text(f.referrerPhone) : undefined,
        marketingConsent: f.consent || undefined,
        mainApplicant: {
          fullName: f.name.trim(),
          phone: f.phone.trim(),
          whatsapp: text(f.whatsapp),
          email: text(f.email),
          nationality: text(f.nationality),
          dateOfBirth: text(f.dob),
          maritalStatus: text(f.marital),
          dependents: num(f.dependents),
          residency: residencyLabel(f.residency),
          employmentType: f.employment,
          employerOrCompanyName: text(f.employer),
          jobTitle: text(f.jobTitle),
          yearsInJob: num(f.yearsInJob),
          monthlyIncomeAed: num(f.income),
          otherIncomeAed: num(f.otherIncome),
          salaryBank: text(f.salaryBank),
          personalLoanEmiAed: zero(f.personalLoan),
          carLoanEmiAed: zero(f.carLoan),
          existingMortgageEmiAed: zero(f.mortgageEmi),
          otherEmiAed: zero(f.otherEmi),
          creditCardLimitsAed: zero(f.cardLimits),
          existingEmisAed: emiTotal,
          aecbStatus: f.aecb,
          liabilitiesNotes: text(f.liabilitiesNotes) ?? (noLiabilities ? 'No loans or credit cards' : undefined),
        },
        propertyDetails: {
          emirate: f.emirate,
          community: text(f.community),
          projectOrBuilding: text(f.project),
          propertyType: text(f.propertyType),
          transactionType: f.purpose,
          propertyStatus: f.propertyStatus,
          propertyValueAed: price,
          requestedLoanAed: loan,
          downPaymentAed: num(f.downPayment),
          tenureYears: Math.min(25, Math.max(1, Math.round(num(f.tenure) ?? 25))),
          isFirstHome: f.firstProperty !== 'No',
          isOffPlan: f.propertyStatus === 'Off-plan' || f.propertyStatus === 'Under construction' || f.purpose === 'Off-Plan Mortgage',
          preferredBanks: banks,
        },
        coApplicants: namedCo.map((c) => ({
          fullName: c.fullName.trim(),
          relationshipToMain: c.relationshipToMain.trim() || undefined,
          phone: c.phone.trim() || undefined,
          residency: c.residency ? residencyLabel(c.residency) : undefined,
          monthlyIncomeAed: num(c.monthlyIncomeAed),
          existingEmisAed: num(c.existingEmisAed),
        })),
        initialClientNote: text(f.clientNote),
        internalStaffNote: text(f.staffNote),
        pipelineStage: '04_COLLECT_PAPERS',
      });
      reset();
      await onCreated(res ?? {});
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const progressPct = Math.round((filled / required.length) * 100);

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs" aria-label="Open a new case, step by step">
      {/* Steps and progress, as the phone app's "x of y required" card. */}
      <aside className="lg:col-span-3">
        <div className="lg:sticky lg:top-20 space-y-3">
          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-3 space-y-2">
            <div className="flex items-center justify-between font-bold">
              <span data-testid="nc-progress">
                {filled} of {required.length} required
              </span>
              <span className={missing.length ? 'text-amber-700' : 'text-[#0E6954]'}>{missing.length ? `${missing.length} to go` : 'Ready'}</span>
            </div>
            <div className="h-1.5 rounded-full bg-black/10 overflow-hidden">
              <div className={`h-full ${missing.length ? 'bg-[#D7B158]' : 'bg-[#0E6954]'}`} style={{ width: `${progressPct}%` }} />
            </div>
          </div>
          <ol className="space-y-1">
            {STEPS.map((s, i) => {
              const done = stepDone(i + 1);
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-black/5"
                  >
                    <span
                      className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold ${
                        done ? 'bg-[#0E6954] text-white' : 'bg-black/10'
                      }`}
                    >
                      {done ? <Check className="w-3 h-3" /> : i + 1}
                    </span>
                    <span className="font-semibold">{s.title}</span>
                  </a>
                </li>
              );
            })}
          </ol>
          {showMissing && missing.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 p-2.5 space-y-1" role="alert">
              <div className="font-bold">Still needed</div>
              <ul className="list-disc pl-4">
                {missing.map((m) => (
                  <li key={m.label}>
                    {m.step}. {m.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>

      <div className="lg:col-span-9 space-y-3">
        {/* Start from an enquiry: fills every step in. */}
        <div className="rounded-2xl border border-[#D7B158]/50 bg-[#D7B158]/[0.07] p-3 flex flex-wrap items-end gap-2.5">
          <Field label="Start from an enquiry (fills in every step)">
            {(id) => (
              <select
                id={id}
                value=""
                onChange={(e) => {
                  const l = leads.find((x) => String(x.id) === e.target.value);
                  if (l) loadLead(l);
                }}
                className={`${inputCls} min-w-[240px]`}
              >
                <option value="">Pick an enquiry by BW-REF…</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {(str(l.permanent_ref || l.lead_no) || `L-${l.id}`) + ' — ' + (str(l.company) || 'Enquiry')}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Permanent Ref # (kept for the case)">
            {(id) => (
              <input
                id={id}
                value={preferredRefId}
                onChange={(e) => setPreferredRefId(e.target.value.toUpperCase())}
                placeholder="BW-REF-…"
                className="h-9 w-52 px-3 rounded-xl font-mono font-bold bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/50 placeholder:text-[#D7B158]/50"
              />
            )}
          </Field>
          <button
            type="button"
            onClick={reset}
            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-black/15 font-semibold cursor-pointer hover:bg-black/5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Clear form
          </button>
        </div>

        <Step n={1} id="nc-client" title="Client details" done={stepDone(1)} subtitle="The main applicant, as on their passport.">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Client full name" required>
              {(id) => <input id={id} {...input('name')} maxLength={120} autoComplete="off" className={inputCls} />}
            </Field>
            <Field label="UAE mobile" required hint={phoneHidden && !f.phone.trim() ? "Hidden on your account: the enquiry's number is used." : undefined}>
              {(id) => (
                <input
                  id={id}
                  {...input('phone')}
                  type="tel"
                  placeholder={phoneHidden ? 'From the enquiry (hidden)' : '+971 5x xxx xxxx'}
                  maxLength={40}
                  className={inputCls}
                />
              )}
            </Field>
            <Field label="WhatsApp (if different)">
              {(id) => <input id={id} {...input('whatsapp')} type="tel" maxLength={40} className={inputCls} />}
            </Field>
            <Field label="Email">
              {(id) => <input id={id} {...input('email')} type="email" maxLength={160} className={inputCls} />}
            </Field>
            <Field label="Nationality" required>
              {(id) => <input id={id} {...input('nationality')} maxLength={60} className={inputCls} />}
            </Field>
            <Field label="Date of birth">
              {(id) => <input id={id} {...input('dob')} type="date" className={inputCls} />}
            </Field>
          </div>
          <Chips
            label="Residency"
            required
            options={RESIDENCY_OPTIONS.map((o) => [o.value, o.label] as const)}
            value={residency}
            onChange={pickResidency}
            allowClear={false}
          />
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
            <Chips label="Marital status" options={MARITAL} value={f.marital} onChange={set('marital')} />
            <Field label="Dependents">
              {(id) => <input id={id} {...input('dependents')} type="number" min={0} max={20} className={`${inputCls} w-28`} />}
            </Field>
          </div>
        </Step>

        <Step n={2} id="nc-source" title="Source" done={stepDone(2)} subtitle="Where the client came from; referrals are paid from this.">
          <Chips label="Where did the enquiry come from?" required options={SOURCES} value={f.source} onChange={set('source')} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {REFERRAL_SOURCES.has(f.source) && (
              <>
                <Field label="Referred by" required>
                  {(id) => <input id={id} {...input('referredBy')} placeholder="Agent, bank RM or person" maxLength={140} className={inputCls} />}
                </Field>
                <Field label="Referrer phone">
                  {(id) => <input id={id} {...input('referrerPhone')} type="tel" maxLength={40} className={inputCls} />}
                </Field>
              </>
            )}
            <Field label="Partner referral code">
              {(id) => (
                <input
                  id={id}
                  value={f.partnerRef}
                  onChange={(e) => set('partnerRef')(e.target.value.toUpperCase())}
                  maxLength={40}
                  className={`${inputCls} font-mono`}
                />
              )}
            </Field>
          </div>
          <Chips label="Marketing messages (PDPL consent)" options={CONSENT} value={f.consent} onChange={set('consent')} allowClear={false} />
        </Step>

        <Step
          n={3}
          id="nc-employment"
          title="Employment & income"
          done={stepDone(3)}
          subtitle="Employment and residency set the documents asked from every applicant."
        >
          <Chips label="Employment" required options={employmentOptions} value={f.employment} onChange={set('employment')} allowClear={false} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Employer / company" required>
              {(id) => <input id={id} {...input('employer')} maxLength={160} className={inputCls} />}
            </Field>
            <Field label="Job title">
              {(id) => <input id={id} {...input('jobTitle')} maxLength={100} className={inputCls} />}
            </Field>
            <Field label="Years in job / business">
              {(id) => <input id={id} {...input('yearsInJob')} type="number" min={0} max={60} step="0.5" className={inputCls} />}
            </Field>
            <Field label="Monthly income (AED)" required>
              {(id) => <input id={id} {...input('income')} type="number" min={0} className={`${inputCls} font-mono`} />}
            </Field>
            <Field label="Other monthly income (AED)">
              {(id) => <input id={id} {...input('otherIncome')} type="number" min={0} className={`${inputCls} font-mono`} />}
            </Field>
            <Field label="Salary account bank">
              {(id) => <input id={id} {...input('salaryBank')} maxLength={80} className={inputCls} />}
            </Field>
          </div>
        </Step>

        <Step n={4} id="nc-liabilities" title="Liabilities" done={stepDone(4)} subtitle="Every loan and card counts toward the 50% CBUAE debt limit.">
          <button
            type="button"
            aria-pressed={noLiabilities}
            onClick={() => setNoLiabilities((v) => !v)}
            className={`px-2.5 py-1 rounded-full border text-[11.5px] font-semibold cursor-pointer ${
              noLiabilities ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.14))]'
            }`}
          >
            No loans or credit cards
          </button>
          {!noLiabilities && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Field label="Personal loan EMI / month">
                {(id) => <input id={id} {...input('personalLoan')} type="number" min={0} className={`${inputCls} font-mono`} />}
              </Field>
              <Field label="Car loan EMI / month">
                {(id) => <input id={id} {...input('carLoan')} type="number" min={0} className={`${inputCls} font-mono`} />}
              </Field>
              <Field label="Existing mortgage EMI / month">
                {(id) => <input id={id} {...input('mortgageEmi')} type="number" min={0} className={`${inputCls} font-mono`} />}
              </Field>
              <Field label="Other EMIs / month">
                {(id) => <input id={id} {...input('otherEmi')} type="number" min={0} className={`${inputCls} font-mono`} />}
              </Field>
              <Field label="Total credit card limits (AED)">
                {(id) => <input id={id} {...input('cardLimits')} type="number" min={0} className={`${inputCls} font-mono`} />}
              </Field>
            </div>
          )}
          <Chips label="Credit history (AECB)" required options={AECB} value={f.aecb} onChange={set('aecb')} />
          <Field label="Liabilities notes">
            {(id) => <textarea id={id} {...input('liabilitiesNotes')} rows={2} maxLength={2000} className={`${inputCls} h-auto py-2`} />}
          </Field>
          {dbr.income > 0 && (
            <div className="rounded-xl bg-[#0E6954]/[0.06] border border-[#0E6954]/20 p-3" data-testid="nc-dbr">
              <div className="font-bold">
                Commitments {fmtMoney(dbr.commitments)} / month · {dbr.pct.toFixed(0)}% of income
              </div>
              <div className="opacity-75">
                {dbr.cards > 0 ? `Includes cards at ${(CARD_LIMIT_FACTOR * 100).toFixed(0)}% of limits (${fmtMoney(dbr.cards)}). ` : ''}
                Room for a new mortgage payment under the 50% CBUAE cap: {fmtMoney(dbr.room)} / month.
              </div>
            </div>
          )}
        </Step>

        <Step n={5} id="nc-property" title="Property & requirement" done={stepDone(5)}>
          <Chips label="Mortgage purpose" required options={PURPOSES} value={f.purpose} onChange={set('purpose')} />
          <Chips label="Property status" required options={PROPERTY_STATUS} value={f.propertyStatus} onChange={set('propertyStatus')} />
          <Chips label="Emirate" required options={EMIRATES} value={f.emirate} onChange={set('emirate')} allowClear={false} />
          <Chips label="Property type" options={PROPERTY_TYPES} value={f.propertyType} onChange={set('propertyType')} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Community / area">
              {(id) => <input id={id} {...input('community')} maxLength={120} className={inputCls} />}
            </Field>
            <Field label="Project / building">
              {(id) => <input id={id} {...input('project')} maxLength={140} className={inputCls} />}
            </Field>
            <Field label="Property value (AED)" required>
              {(id) => <input id={id} {...input('price')} type="number" min={1} className={`${inputCls} font-mono`} />}
            </Field>
            <Field
              label="Loan amount wanted (AED)"
              required
              hint={price > 0 && loan > 0 ? `LTV ${Math.round((loan / price) * 100)}%${loan > price ? ' — more than the property value' : ''}` : undefined}
            >
              {(id) => <input id={id} {...input('loan')} type="number" min={1} className={`${inputCls} font-mono`} />}
            </Field>
            <Field label="Down payment available (AED)">
              {(id) => <input id={id} {...input('downPayment')} type="number" min={0} className={`${inputCls} font-mono`} />}
            </Field>
            <Field label="Tenure (years, max 25)">
              {(id) => <input id={id} {...input('tenure')} type="number" min={1} max={25} className={`${inputCls} font-mono`} />}
            </Field>
          </div>
          <Chips label="First property in the UAE" options={['Yes', 'No']} value={f.firstProperty} onChange={set('firstProperty')} allowClear={false} />
          <div className="space-y-1.5">
            <div className="font-semibold text-[11.5px]">
              Preferred banks <span className="font-normal opacity-70">(up to {MAX_BANKS}; {banks.length} chosen)</span>
            </div>
            <div role="group" aria-label="Preferred banks" className="flex flex-wrap gap-1.5">
              {UAE_BANKS.map((b) => {
                const on = banks.includes(b.name);
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={on}
                    title={b.name}
                    disabled={!on && banks.length >= MAX_BANKS}
                    onClick={() => toggleBank(b.name)}
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      on ? 'bg-[#070E1A] text-[#D7B158] border-[#070E1A]' : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.14))]'
                    }`}
                  >
                    {b.short}
                  </button>
                );
              })}
            </div>
          </div>
        </Step>

        <Step
          n={6}
          id="nc-co"
          title="Co-applicants (if any)"
          done={stepDone(6)}
          subtitle={`Up to ${MAX_CO_APPLICANTS}. Each one is asked for the same documents as the main applicant.`}
        >
          {coApplicants.length > 0 && (
            <div className="space-y-2.5" data-testid="co-applicant-rows">
              {coApplicants.map((co, i) => {
                const setField = (field: keyof CoApplicantDraft, value: string) =>
                  setCoApplicants((list) => list.map((x, j) => (j === i ? { ...x, [field]: value } : x)));
                return (
                  <div key={i} className="rounded-xl border border-[#0E6954]/20 bg-[#0E6954]/[0.03] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[#0E6954]">
                        <Users className="w-3.5 h-3.5" /> Co-applicant {i + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCoApplicants((list) => list.filter((_, j) => j !== i))}
                        aria-label={`Remove co-applicant ${i + 1}`}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-black/15 hover:border-rose-500 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <input
                        value={co.fullName}
                        onChange={(e) => setField('fullName', e.target.value)}
                        placeholder="Full name *"
                        aria-label={`Co-applicant ${i + 1} full name`}
                        maxLength={120}
                        className={inputCls}
                      />
                      <input
                        value={co.relationshipToMain}
                        onChange={(e) => setField('relationshipToMain', e.target.value)}
                        placeholder="Relationship (spouse, sibling…)"
                        aria-label={`Co-applicant ${i + 1} relationship`}
                        maxLength={60}
                        className={inputCls}
                      />
                      <input
                        value={co.phone}
                        onChange={(e) => setField('phone', e.target.value)}
                        placeholder="UAE mobile"
                        aria-label={`Co-applicant ${i + 1} mobile`}
                        type="tel"
                        maxLength={40}
                        className={inputCls}
                      />
                      <select
                        value={co.residency}
                        onChange={(e) => setField('residency', e.target.value)}
                        aria-label={`Co-applicant ${i + 1} residency`}
                        className={inputCls}
                      >
                        <option value="">Residency: same as main applicant</option>
                        {RESIDENCY_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={co.monthlyIncomeAed}
                        onChange={(e) => setField('monthlyIncomeAed', e.target.value)}
                        placeholder="Monthly income (AED)"
                        aria-label={`Co-applicant ${i + 1} monthly income`}
                        type="number"
                        min={0}
                        className={`${inputCls} font-mono`}
                      />
                      <input
                        value={co.existingEmisAed}
                        onChange={(e) => setField('existingEmisAed', e.target.value)}
                        placeholder="EMIs / month (AED)"
                        aria-label={`Co-applicant ${i + 1} EMIs`}
                        type="number"
                        min={0}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <button
            type="button"
            disabled={coApplicants.length >= MAX_CO_APPLICANTS}
            onClick={() =>
              setCoApplicants((list) => [
                ...list,
                { fullName: '', relationshipToMain: list.length ? '' : 'Spouse', phone: '', residency: '', monthlyIncomeAed: '', existingEmisAed: '' },
              ])
            }
            title={coApplicants.length >= MAX_CO_APPLICANTS ? `Up to ${MAX_CO_APPLICANTS} co-applicants` : undefined}
            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#0E6954]/40 text-[#0E6954] font-semibold hover:bg-[#0E6954]/5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <UserPlus className="w-3.5 h-3.5" /> Add Co-Applicant
          </button>
        </Step>

        <Step n={7} id="nc-docs" title="Documents & notes" done={stepDone(7)} subtitle="What the case will ask for, from these answers.">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="nc-doc-preview">
            {byOwner.map(([owner, docs]) => {
              const n = coApplicantNumber(owner);
              const who = owner === 'main_applicant' ? f.name.trim() : n ? coApplicants[n - 1]?.fullName.trim() : '';
              return (
                <div key={owner} className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] p-3">
                  <div className="font-bold mb-1">
                    {applicantOwnerLabel(owner)}
                    {who ? ` · ${who}` : ''} — {docs.length} documents
                  </div>
                  <ul className="space-y-0.5">
                    {docs.map((d) => (
                      <li key={d.name} className="flex items-start gap-1.5">
                        <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${d.mandatory ? 'bg-[#0E6954]' : 'bg-black/25'}`} />
                        <span>
                          {d.name}
                          {!d.mandatory && <span className="opacity-60"> (if any)</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Note for the client (shown in their portal)" hint="Left empty, the client gets the standard welcome.">
              {(id) => <textarea id={id} {...input('clientNote')} rows={3} maxLength={2000} className={`${inputCls} h-auto py-2`} />}
            </Field>
            <Field label="Internal note for the team">
              {(id) => <textarea id={id} {...input('staffNote')} rows={3} maxLength={2000} className={`${inputCls} h-auto py-2`} />}
            </Field>
          </div>
        </Step>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <span className="opacity-70">
            {checklist.length} documents · {1 + namedCo.length} applicant{namedCo.length ? 's' : ''} · stage 04 Collect papers
          </span>
          <CorporateActionButton type="submit" variant="primary" size="sm" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
            {missing.length ? `Create Mortgage Application (${missing.length} required left)` : 'Create Mortgage Application'}
          </CorporateActionButton>
        </div>
      </div>
    </form>
  );
}
