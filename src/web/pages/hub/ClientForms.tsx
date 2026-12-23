import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Hash, KeyRound, Lock, Mail, MessageSquareText, Phone, User } from 'lucide-react';
import { CorporateActionButton, InteractiveField } from '../../components/motion/CorporatePrimitives21';
import { apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { BW_COMPANY_PHONE } from '../../../shared/corporate-footer';
import type { ClientApplication } from './types';

export const fieldClass =
  'w-full h-11 rounded-xl border border-[rgba(7,14,26,0.14)] bg-white pl-10 pr-3 text-base sm:text-sm text-[#070E1A] outline-none focus:border-[#0E6954] focus:ring-2 focus:ring-[#0E6954]/20';
const plainField = fieldClass.replace('pl-10', 'pl-3');

function FormError({ children }: { children: React.ReactNode }) {
  return children ? <p role="alert" className="rounded-xl border border-[#E7B7A8] bg-[#FDF1EE] px-3 py-2 text-[12.5px] text-[#8A2A17]">{children}</p> : null;
}

type Opened = (application: ClientApplication, firstTime: boolean) => void;

/** Client signs in with the case reference and the portal password. */
export function ClientSignIn({ onOpen }: { onOpen: Opened }) {
  const [refId, setRefId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await apiPost<{ application?: ClientApplication }>('/api/v1/portal/auth', { refId: refId.trim(), password }, { skipAuth: true });
      if (res.application) onOpen(res.application, false);
    } catch (error) {
      setErr(extractErrorMessage(error, 'The reference or the password is not right. Please check both and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <InteractiveField label="Your reference number" htmlFor="client-ref" icon={<Hash className="h-4 w-4" />} required hint="It starts with BW and is in the message we sent you.">
        <input id="client-ref" required autoCapitalize="characters" autoComplete="username" value={refId} onChange={(e) => setRefId(e.target.value)} placeholder="BW-REF-2026-000123" className={fieldClass} />
      </InteractiveField>
      <InteractiveField label="Password" htmlFor="client-password" icon={<Lock className="h-4 w-4" />} required>
        <input id="client-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={fieldClass} />
      </InteractiveField>
      <FormError>{err}</FormError>
      <CorporateActionButton type="submit" variant="primary" size="lg" loading={busy} className="w-full" icon={<ArrowRight className="h-4 w-4" />}>
        Open my application
      </CorporateActionButton>
      <p className="text-[11.5px] text-[#5E6B7B]">Lost your reference or password? Your adviser can send a new one, or call {BW_COMPANY_PHONE}.</p>
    </form>
  );
}

/** A question from someone who has not applied yet. */
export function AskForm() {
  const [f, setF] = useState({ name: '', phone: '', email: '', message: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await apiPost('/api/v1/portal/ask', { ...f, eventId: crypto.randomUUID() }, { skipAuth: true });
      setSent(true);
    } catch (error) {
      setErr(extractErrorMessage(error, 'Your question was not sent. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-2 py-4 text-center" role="status">
        <MessageSquareText className="mx-auto h-9 w-9 text-[#0E6954]" />
        <h3 className="text-lg font-semibold">We have your question</h3>
        <p className="text-[13px] text-[#5E6B7B]">A mortgage adviser will call or message you, normally within the hour during working time.</p>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3.5">
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <InteractiveField label="Your name" htmlFor="ask-name" icon={<User className="h-4 w-4" />} required>
        <input id="ask-name" required minLength={2} autoComplete="name" value={f.name} onChange={set('name')} className={fieldClass} />
      </InteractiveField>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <InteractiveField label="Mobile" htmlFor="ask-phone" icon={<Phone className="h-4 w-4" />} required>
          <input id="ask-phone" type="tel" required minLength={7} autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+971 5x xxx xxxx" className={fieldClass} />
        </InteractiveField>
        <InteractiveField label="E-mail" htmlFor="ask-email" icon={<Mail className="h-4 w-4" />}>
          <input id="ask-email" type="email" autoComplete="email" value={f.email} onChange={set('email')} className={fieldClass} />
        </InteractiveField>
      </div>
      <label className="block space-y-1.5">
        <span className="block text-xs font-semibold">Your question<span className="ml-1 text-rose-600">*</span></span>
        <textarea required rows={4} maxLength={3000} value={f.message} onChange={set('message')} placeholder="For example: how much can I borrow with a salary of AED 25,000?" className={`${plainField} h-auto py-2.5`} />
      </label>
      <FormError>{err}</FormError>
      <CorporateActionButton type="submit" variant="primary" size="lg" loading={busy} className="w-full" icon={<MessageSquareText className="h-4 w-4" />}>
        Send my question
      </CorporateActionButton>
    </form>
  );
}

const STEPS = ['About you', 'Income', 'Property', 'Finish'] as const;
const TRANSACTIONS = [
  ['Resale Purchase (Secondary)', 'Buying a ready home'],
  ['Off-Plan Finance', 'Buying off-plan'],
  ['Handover Payment (SOA)', 'Paying an off-plan handover'],
  ['Buy-Out (Refinance)', 'Moving my mortgage to another bank'],
  ['Equity Refinance', 'Taking cash out of a home I own'],
  ['Non-Resident Purchase', 'Buying from outside the UAE'],
] as const;
const EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Umm Al Quwain', 'Fujairah'];
const RESIDENCY: Record<string, string> = { resident: 'expat_resident', gcc: 'expat_resident', national: 'uae_national', 'non-resident': 'non_resident' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[+\d][\d\s\-()]{6,26}$/;
const num = (v: string) => Number(String(v).replace(/[^0-9.]/g, '')) || 0;
const digits = (v: string) => (num(v) ? num(v).toLocaleString('en-US') : '');

function L({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[#5E6B7B]">{hint}</span>}
    </label>
  );
}

/** Mortgage application in four short steps. It creates the case in the OS and opens the client's portal. */
export function MortgageApplyForm({ onOpen }: { onOpen: Opened }) {
  const [q] = useState(() => new URLSearchParams(window.location.search));
  const partnerRef = (q.get('ref') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [withCo, setWithCo] = useState(false);
  const [f, setF] = useState(() => ({
    fullName: '', email: '', phone: '', nationality: '',
    residency: RESIDENCY[q.get('residency') || ''] || 'expat_resident', employmentType: q.get('residency') === 'non-resident' ? 'non_resident' : 'salaried',
    employer: '', income: digits(q.get('income') || ''), emis: '', cards: '',
    coName: '', coPhone: '', coEmail: '', coIncome: '', coRelation: 'Spouse',
    transactionType: TRANSACTIONS[0][0] as string, emirate: 'Dubai', community: '', propertyType: 'Apartment',
    price: digits(q.get('price') || ''), loan: digits(q.get('loan') || ''), years: '25',
    password: '', password2: '', website: '',
  }));
  const [ok, setOk] = useState({ creditCheck: false, shareWithBanks: false, privacyNotice: false });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const money = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: digits(e.target.value) });

  const price = num(f.price);
  const loan = num(f.loan) || Math.round(price * 0.8);
  const problem = useMemo(() => {
    if (step === 0) {
      if (f.fullName.trim().length < 3) return 'Write your full name as on your passport.';
      if (!EMAIL.test(f.email.trim())) return 'Write a valid e-mail address.';
      if (!PHONE.test(f.phone.trim())) return 'Write your mobile number with the country code.';
    }
    if (step === 1) {
      if (!num(f.income)) return 'Write your monthly income in AED.';
      if (withCo && (f.coName.trim().length < 3 || !EMAIL.test(f.coEmail.trim()) || !PHONE.test(f.coPhone.trim()))) return 'Write the name, e-mail and mobile of the person applying with you, or untick the box.';
    }
    if (step === 2) {
      if (price < 100_000) return 'Write the price of the property in AED. An estimate is fine.';
      if (loan > price) return 'The loan cannot be more than the price of the property.';
    }
    if (step === 3) {
      if (f.password.length < 8) return 'Choose a password of at least 8 characters.';
      if (f.password !== f.password2) return 'The two passwords are not the same.';
      if (!ok.creditCheck || !ok.shareWithBanks || !ok.privacyNotice) return 'Please tick the three boxes so we can work on your application.';
    }
    return null;
  }, [step, f, withCo, price, loan, ok]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return setErr(problem);
    setErr(null);
    if (step < STEPS.length - 1) return setStep(step + 1);
    setBusy(true);
    try {
      const res = await apiPost<{ application?: ClientApplication }>(
        '/api/v1/portal/apply',
        {
          applicant: {
            fullName: f.fullName.trim(), email: f.email.trim(), phone: f.phone.trim(), nationality: f.nationality.trim(), residency: f.residency,
            employmentType: f.employmentType, employerOrCompanyName: f.employer.trim(), monthlyIncomeAed: num(f.income), existingEmisAed: num(f.emis), creditCardLimitsAed: num(f.cards),
          },
          coApplicants: withCo ? [{ fullName: f.coName.trim(), relationshipToMain: f.coRelation, email: f.coEmail.trim(), phone: f.coPhone.trim(), monthlyIncomeAed: num(f.coIncome), residency: f.residency }] : [],
          property: { emirate: f.emirate, community: f.community.trim(), propertyType: f.propertyType, transactionType: f.transactionType, propertyValueAed: price, requestedLoanAed: loan, tenureYears: Math.min(25, Math.max(1, num(f.years) || 25)) },
          consent: ok,
          password: f.password,
          partnerRef: partnerRef || undefined,
          website: f.website,
        },
        { skipAuth: true },
      );
      if (res.application) onOpen(res.application, true);
    } catch (error) {
      setErr(extractErrorMessage(error, 'Your application was not sent. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3.5" data-testid="mortgage-apply">
      <ol className="grid grid-cols-4 gap-1.5" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? 'step' : undefined}>
            <span className={`block h-1.5 rounded-full ${i <= step ? 'bg-[#0E6954]' : 'bg-[#E4DFD3]'}`} />
            <span className={`mt-1 block text-[11px] ${i === step ? 'font-bold' : 'text-[#5E6B7B]'}`}>{s}</span>
          </li>
        ))}
      </ol>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      {partnerRef && step === 0 && <p className="rounded-xl border border-[#D7B158]/40 bg-[#FBF5E6] px-3 py-2 text-[12.5px]">Introduced by partner <strong>{partnerRef}</strong></p>}

      {step === 0 && (
        <>
          <L label="Full name, as on your passport"><input autoComplete="name" value={f.fullName} onChange={set('fullName')} className={plainField} /></L>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <L label="E-mail"><input type="email" autoComplete="email" value={f.email} onChange={set('email')} className={plainField} /></L>
            <L label="Mobile"><input type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+971 5x xxx xxxx" className={plainField} /></L>
            <L label="Nationality"><input autoComplete="country-name" value={f.nationality} onChange={set('nationality')} className={plainField} /></L>
            <L label="Where do you live?">
              <select value={f.residency} onChange={set('residency')} className={plainField}>
                <option value="expat_resident">UAE resident</option>
                <option value="uae_national">UAE national</option>
                <option value="non_resident">Outside the UAE</option>
              </select>
            </L>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <L label="Work">
              <select value={f.employmentType} onChange={set('employmentType')} className={plainField}>
                <option value="salaried">Salaried</option>
                <option value="self_employed_full">Own business, with audited accounts</option>
                <option value="self_employed_low_doc">Own business, bank statements only</option>
                <option value="non_resident">Employed outside the UAE</option>
              </select>
            </L>
            <L label="Employer or company"><input autoComplete="organization" value={f.employer} onChange={set('employer')} className={plainField} /></L>
            <L label="Monthly income (AED)" hint="Before any deduction"><input inputMode="numeric" value={f.income} onChange={money('income')} className={plainField} /></L>
            <L label="Loan payments per month (AED)" hint="Car, personal or other loans"><input inputMode="numeric" value={f.emis} onChange={money('emis')} placeholder="0" className={plainField} /></L>
          </div>
          <L label="Total credit card limits (AED)" hint="Banks count 5% of the limit each month, even when the card is not used."><input inputMode="numeric" value={f.cards} onChange={money('cards')} placeholder="0" className={plainField} /></L>
          <label className="flex min-h-11 items-center gap-2.5 text-[13px] font-medium"><input type="checkbox" className="h-4 w-4 accent-[#0E6954]" checked={withCo} onChange={(e) => setWithCo(e.target.checked)} /> Someone is applying with me</label>
          {withCo && (
            <div className="grid gap-3.5 rounded-2xl border border-[rgba(7,14,26,0.1)] bg-[#F6F4EF] p-3.5 sm:grid-cols-2">
              <L label="Their full name"><input value={f.coName} onChange={set('coName')} className={plainField} /></L>
              <L label="They are my">
                <select value={f.coRelation} onChange={set('coRelation')} className={plainField}>{['Spouse', 'Parent', 'Sibling', 'Child', 'Business Partner', 'Co-Investor'].map((r) => <option key={r}>{r}</option>)}</select>
              </L>
              <L label="Their e-mail"><input type="email" value={f.coEmail} onChange={set('coEmail')} className={plainField} /></L>
              <L label="Their mobile"><input type="tel" value={f.coPhone} onChange={set('coPhone')} className={plainField} /></L>
              <L label="Their monthly income (AED)"><input inputMode="numeric" value={f.coIncome} onChange={money('coIncome')} className={plainField} /></L>
            </div>
          )}
        </>
      )}
      {step === 2 && (
        <>
          <L label="What do you need?">
            <select value={f.transactionType} onChange={set('transactionType')} className={plainField}>{TRANSACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </L>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <L label="Emirate"><select value={f.emirate} onChange={set('emirate')} className={plainField}>{EMIRATES.map((x) => <option key={x}>{x}</option>)}</select></L>
            <L label="Type of property"><select value={f.propertyType} onChange={set('propertyType')} className={plainField}>{['Apartment', 'Villa', 'Townhouse', 'Penthouse', 'Land', 'Commercial'].map((x) => <option key={x}>{x}</option>)}</select></L>
          </div>
          <L label="Area or project, if you know it"><input value={f.community} onChange={set('community')} placeholder="For example Dubai Hills Estate" className={plainField} /></L>
          <div className="grid gap-3.5 sm:grid-cols-3">
            <L label="Price (AED)"><input inputMode="numeric" value={f.price} onChange={money('price')} className={plainField} /></L>
            <L label="Loan you want (AED)" hint={price ? `${Math.round((loan / price) * 100)}% of the price` : undefined}><input inputMode="numeric" value={f.loan} onChange={money('loan')} placeholder={price ? loan.toLocaleString('en-US') : ''} className={plainField} /></L>
            <L label="Years to repay" hint="Up to 25"><input inputMode="numeric" value={f.years} onChange={set('years')} className={plainField} /></L>
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <p className="text-[13px] text-[#5E6B7B]">Choose a password for your private page. There you upload documents, see every step and write to us.</p>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <InteractiveField label="Password (8 characters or more)" htmlFor="apply-pass" icon={<KeyRound className="h-4 w-4" />}><input id="apply-pass" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} className={fieldClass} /></InteractiveField>
            <InteractiveField label="The same password again" htmlFor="apply-pass2" icon={<KeyRound className="h-4 w-4" />}><input id="apply-pass2" type="password" autoComplete="new-password" value={f.password2} onChange={set('password2')} className={fieldClass} /></InteractiveField>
          </div>
          {([
            ['creditCheck', 'Banks may check my credit report (AECB) when I apply to them.'],
            ['shareWithBanks', 'Betterway may share my details with the banks I choose.'],
            ['privacyNotice', 'I have read the privacy notice.'],
          ] as const).map(([k, label]) => (
            <label key={k} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0E6954]" checked={ok[k]} onChange={(e) => setOk({ ...ok, [k]: e.target.checked })} />
              <span>{label} {k === 'privacyNotice' && <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-[#0E6954] underline">Read it</a>}</span>
            </label>
          ))}
        </>
      )}

      <FormError>{err}</FormError>
      <div className="flex gap-2">
        {step > 0 && (
          <CorporateActionButton type="button" variant="secondary" size="lg" onClick={() => { setErr(null); setStep(step - 1); }} icon={<ArrowLeft className="h-4 w-4" />}>
            Back
          </CorporateActionButton>
        )}
        <CorporateActionButton type="submit" variant="primary" size="lg" loading={busy} className="flex-1" icon={<ArrowRight className="h-4 w-4" />}>
          {step < STEPS.length - 1 ? 'Next' : 'Send my application'}
        </CorporateActionButton>
      </div>
      <p className="text-[11.5px] text-[#5E6B7B]">Free, and it does not affect your credit score. A bank checks your credit report only when we apply there with your approval.</p>
    </form>
  );
}
