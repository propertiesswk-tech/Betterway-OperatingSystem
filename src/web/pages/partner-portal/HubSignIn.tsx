import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileText,
  Handshake,
  Home,
  KeyRound,
  Lock,
  Mail,
  MessageSquareText,
  Newspaper,
  Phone,
  Radio,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { BwLogo } from '../../components/BwBrand';
import { apiGet, apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import {
  AnimatedTabRail,
  BorderBeam,
  CorporateActionButton,
  DIFC_EASE,
  InteractiveField,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { LogoAmbientBackground } from '../../components/motion/LogoAmbientBackground';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '../../../shared/corporate-footer';
import { useLightPage } from '../../components/portal/live';
import { AskForm, ClientSignIn, MortgageApplyForm } from '../hub/ClientForms';
import type { ClientApplication } from '../hub/types';
import type { PartnerSession } from './types';

interface NewsItem {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  topic: string;
}

interface RatesSnapshot {
  eibor?: { '1m'?: number | null; '3m'?: number | null; '6m'?: number | null; effectiveDate?: string };
  cbuaeBaseRate?: number | null;
  bestFixedPct?: number | null;
}

/** Same values Betterway OS accepts for affiliates (no RERA card). */
const AFFILIATE_SOURCES: Array<[string, string]> = [
  ['financial_adviser', 'Financial adviser or wealth manager'],
  ['accountant', 'Accountant, auditor or business setup'],
  ['corporate_hr', 'HR, relocation or corporate relations'],
  ['property_services', 'Property management, interiors or developer services'],
  ['community', 'Community, network or content creator'],
  ['past_client', 'Past Betterway client, friend or family'],
  ['other', 'Something else'],
];

/** Standing UAE mortgage rules shown when live headlines cannot be reached. Facts, not news. */
const ESSENTIALS: NewsItem[] = [
  { topic: 'Rules', source: 'CBUAE', publishedAt: null, url: 'https://www.centralbank.ae', title: 'UAE nationals: up to 85% LTV on a first home up to AED 5M' },
  { topic: 'Rules', source: 'CBUAE', publishedAt: null, url: 'https://www.centralbank.ae', title: 'Expatriates: up to 80% LTV on a first home up to AED 5M; 70% above AED 5M' },
  { topic: 'Rules', source: 'CBUAE', publishedAt: null, url: 'https://www.centralbank.ae', title: 'Total monthly debt repayments are capped at 50% of income (DBR)' },
  { topic: 'Costs', source: 'DLD', publishedAt: null, url: 'https://dubailand.gov.ae', title: 'Dubai Land Department transfer fee: 4% of the purchase price' },
  { topic: 'Costs', source: 'DLD', publishedAt: null, url: 'https://dubailand.gov.ae', title: 'Mortgage registration: 0.25% of the loan amount plus admin fee' },
  { topic: 'Rules', source: 'CBUAE', publishedAt: null, url: 'https://www.centralbank.ae', title: 'Maximum mortgage tenor in the UAE is 25 years' },
];

const fieldClass =
  'w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-[#F6F4EF] border border-[rgba(7,14,26,0.14)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6954]/35 focus:border-[#0E6954] transition-colors';

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 60) return `${mins || 1}m ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function pct(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(2)}%` : '—';
}

function NewsBulletin() {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [live, setLive] = useState(false);
  const [rates, setRates] = useState<RatesSnapshot | null>(null);
  const [topic, setTopic] = useState('All');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    const load = () => {
      apiGet<{ items?: NewsItem[]; live?: boolean }>('/api/v1/partner-portal/news', { skipAuth: true })
        .then(r => {
          if (!alive) return;
          const list = Array.isArray(r?.items) ? r.items : [];
          setLive(Boolean(r?.live) && list.length > 0);
          setItems(list.length ? list : ESSENTIALS);
        })
        .catch(() => alive && setItems(ESSENTIALS));
      apiGet<RatesSnapshot>('/api/v1/public/rates', { skipAuth: true })
        .then(r => alive && setRates(r))
        .catch(() => undefined);
    };
    load();
    const refresh = window.setInterval(load, 10 * 60 * 1000);
    const clock = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      alive = false;
      window.clearInterval(refresh);
      window.clearInterval(clock);
    };
  }, []);

  const topics = useMemo(() => ['All', ...Array.from(new Set((items ?? []).map(i => i.topic)))], [items]);
  const shown = (items ?? []).filter(i => topic === 'All' || i.topic === topic);
  const dubaiTime = now.toLocaleTimeString('en-AE', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });

  return (
    <section aria-label="Dubai mortgage and property bulletin" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />}
            <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${live ? 'bg-emerald-400' : 'bg-[#D7B158]'}`} />
          </span>
          <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D7B158]">
            {live ? 'Live bulletin · Dubai mortgages & property' : 'Market essentials · UAE mortgages'}
          </h2>
        </div>
        <span className="font-mono-num text-[11px] text-slate-400">Dubai {dubaiTime}</span>
      </div>

      {/* Rate strip */}
      <div className="mt-3 grid grid-cols-4 gap-2">
        {[
          ['1M EIBOR', pct(rates?.eibor?.['1m'])],
          ['3M EIBOR', pct(rates?.eibor?.['3m'])],
          ['6M EIBOR', pct(rates?.eibor?.['6m'])],
          ['Best fixed', pct(rates?.bestFixedPct)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-white/12 bg-white/[0.06] px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">{k}</div>
            <div className="font-mono-num text-[15px] font-bold text-white">{v}</div>
          </div>
        ))}
      </div>

      {topics.length > 2 && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter headlines">
          {topics.map(t => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={topic === t}
              onClick={() => setTopic(t)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                topic === t ? 'border-[#D7B158] bg-[#D7B158]/15 text-[#F5E8C2]' : 'border-white/15 text-slate-300 hover:border-white/30'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      <ol className="mt-3 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 [scrollbar-width:thin]" aria-live="polite">
        {items === null &&
          Array.from({ length: 5 }).map((_, i) => <li key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.05]" />)}
        {shown.map((n, i) => (
          <motion.li
            key={`${n.url}-${i}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: Math.min(i, 8) * 0.03, ease: DIFC_EASE }}
          >
            <a
              href={n.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex gap-3 rounded-xl border border-transparent px-3 py-2.5 transition-colors hover:border-white/12 hover:bg-white/[0.06]"
            >
              <Newspaper className="mt-0.5 h-4 w-4 shrink-0 text-[#D7B158]/80" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium leading-snug text-white group-hover:text-[#F5E8C2]">{n.title}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className="rounded bg-white/10 px-1.5 py-px text-[10px] uppercase tracking-wide text-slate-300">{n.topic}</span>
                  {n.source}
                  {n.publishedAt && <span>· {timeAgo(n.publishedAt)}</span>}
                </span>
              </span>
              <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
            </a>
          </motion.li>
        ))}
      </ol>
      <p className="mt-2 text-[10.5px] text-slate-500">
        {live ? 'Headlines from public news sources, refreshed every 30 minutes. Opens the publisher’s site.' : 'Live headlines are reconnecting. Showing standing CBUAE and DLD rules.'}
      </p>
    </section>
  );
}

function SignInForm({ onSignedIn }: { onSignedIn: (s: PartnerSession) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      onSignedIn(await apiPost<PartnerSession>('/api/v1/partner-portal/auth', { email: email.trim(), password }, { skipAuth: true }));
    } catch (error) {
      setErr(extractErrorMessage(error, 'Unable to sign in. Check your email and password.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <InteractiveField label="Email" htmlFor="hub-email" icon={<Mail className="h-4 w-4" />} required>
        <input id="hub-email" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@agency.ae" className={fieldClass} />
      </InteractiveField>
      <InteractiveField label="Password" htmlFor="hub-password" icon={<Lock className="h-4 w-4" />} required>
        <input id="hub-password" type="password" required minLength={4} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Your partner password" className={fieldClass} />
      </InteractiveField>
      {err && (
        <p role="alert" className="rounded-xl border border-[#E7B7A8] bg-[#FDF1EE] px-3 py-2 text-[12.5px] text-[#8A2A17]">
          {err}
        </p>
      )}
      <CorporateActionButton type="submit" variant="primary" size="lg" loading={busy} className="w-full" icon={<ArrowRight className="h-4 w-4" />}>
        Sign in
      </CorporateActionButton>
      <p className="text-[11.5px] text-[#5E6B7B]">Forgot your password? Your Betterway contact can reset it, or call {BW_COMPANY_PHONE}.</p>
    </form>
  );
}

function ApplyForm({ onDone }: { onDone: (email: string) => void }) {
  const [f, setF] = useState({ contactName: '', agencyName: '', email: '', phone: '', reraBrn: '', introducerSource: '', password: '', website: '' });
  const [agreement, setAgreement] = useState(false);
  const [declaration, setDeclaration] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [invitedBy] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    const code = (p.get('invite') || p.get('ref') || '').trim().toUpperCase();
    return /^[A-Z0-9-]{3,20}$/.test(code) ? code : '';
  });
  const hasRera = f.reraBrn.trim().length > 0;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (hasRera && f.agencyName.trim().length < 2) return setErr('Add your agency name with your RERA number.');
    if (!hasRera && !f.introducerSource) return setErr('Tell us how you meet buyers.');
    if (f.password.length < 8) return setErr('Choose a password of at least 8 characters.');
    if (!agreement) return setErr('Please accept the partner terms.');
    if (!hasRera && !declaration) return setErr('Please confirm the declaration.');
    setBusy(true);
    const common = { contactName: f.contactName, agencyName: f.agencyName, email: f.email.trim(), phone: f.phone, password: f.password, agreement, invitedBy, website: f.website };
    const body = hasRera
      ? { ...common, partnerType: 'agent', reraBrn: f.reraBrn.trim() }
      : { ...common, partnerType: 'affiliate', introducerSource: f.introducerSource, affiliateDeclaration: declaration };
    try {
      await apiPost('/api/v1/partner-portal/apply', body, { skipAuth: true });
      onDone(f.email.trim());
    } catch (error) {
      setErr(extractErrorMessage(error, 'We could not send your application. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3.5">
      {invitedBy && (
        <p className="rounded-xl border border-[#D7B158]/40 bg-[#FBF5E6] px-3 py-2 text-[12.5px] text-[#273449]">
          Invited by Betterway partner <span className="font-semibold">{invitedBy}</span>.
        </p>
      )}
      {/* Honeypot, hidden from people and screen readers. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <div className="grid gap-3.5 sm:grid-cols-2">
        <InteractiveField label="Full name" htmlFor="ap-name" icon={<User className="h-4 w-4" />} required>
          <input id="ap-name" required minLength={2} autoComplete="name" value={f.contactName} onChange={set('contactName')} className={fieldClass} />
        </InteractiveField>
        <InteractiveField label={hasRera ? 'Agency' : 'Company (optional)'} htmlFor="ap-agency" icon={<Building2 className="h-4 w-4" />} required={hasRera}>
          <input id="ap-agency" required={hasRera} autoComplete="organization" value={f.agencyName} onChange={set('agencyName')} className={fieldClass} />
        </InteractiveField>
        <InteractiveField label="Email" htmlFor="ap-email" icon={<Mail className="h-4 w-4" />} required>
          <input id="ap-email" type="email" required autoComplete="email" value={f.email} onChange={set('email')} className={fieldClass} />
        </InteractiveField>
        <InteractiveField label="Mobile" htmlFor="ap-phone" icon={<Phone className="h-4 w-4" />} required>
          <input id="ap-phone" type="tel" required minLength={7} inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+971 5x xxx xxxx" className={fieldClass} />
        </InteractiveField>
      </div>
      <InteractiveField label="RERA broker number (BRN), if you have one" htmlFor="ap-brn" icon={<BadgeCheck className="h-4 w-4" />} hint="No RERA card? Leave it blank and partner with us as an affiliate.">
        <input id="ap-brn" inputMode="numeric" value={f.reraBrn} onChange={set('reraBrn')} className={fieldClass} />
      </InteractiveField>
      {!hasRera && (
        <InteractiveField label="How do you meet buyers?" htmlFor="ap-source" icon={<Briefcase className="h-4 w-4" />} required>
          <select id="ap-source" required value={f.introducerSource} onChange={set('introducerSource')} className={fieldClass}>
            <option value="" disabled>
              Choose one
            </option>
            {AFFILIATE_SOURCES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </InteractiveField>
      )}
      <InteractiveField label="Choose a password (8+ characters)" htmlFor="ap-pass" icon={<KeyRound className="h-4 w-4" />} required>
        <input id="ap-pass" type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} className={fieldClass} />
      </InteractiveField>
      <label className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-[#273449]">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0E6954]" checked={agreement} onChange={e => setAgreement(e.target.checked)} />
        <span>I will introduce people only with their consent, and referral fees are paid only under a signed Betterway partner agreement.</span>
      </label>
      {!hasRera && (
        <label className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-[#273449]">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0E6954]" checked={declaration} onChange={e => setDeclaration(e.target.checked)} />
          <span>I do not work for a UAE bank or finance company, and I will only introduce people: no mortgage advice and no property negotiation.</span>
        </label>
      )}
      {err && (
        <p role="alert" className="rounded-xl border border-[#E7B7A8] bg-[#FDF1EE] px-3 py-2 text-[12.5px] text-[#8A2A17]">
          {err}
        </p>
      )}
      <CorporateActionButton type="submit" variant="primary" size="lg" loading={busy} className="w-full" icon={<UserPlus className="h-4 w-4" />}>
        Send my request
      </CorporateActionButton>
    </form>
  );
}

type Door = 'client-apply' | 'client-signin' | 'client-ask' | 'partner-signin' | 'partner-apply';

/** Which form opens first. Links from the website say it: ?for=client&do=apply, ?for=client&do=signin, ?for=partner&do=signin … */
function firstDoor(fallback: 'client' | 'partner'): Door {
  const q = new URLSearchParams(window.location.search);
  const who = q.get('for');
  const what = q.get('do') || '';
  if (who === 'client') return what === 'apply' ? 'client-apply' : what === 'ask' ? 'client-ask' : 'client-signin';
  if (who === 'partner') return what === 'apply' ? 'partner-apply' : 'partner-signin';
  // Older links: /register, ?invite=CODE and ?ref=CODE are partner invitations.
  if (/\/(register|apply)\b/.test(window.location.pathname) || q.has('invite') || q.has('ref')) return 'partner-apply';
  return fallback === 'client' ? 'client-signin' : 'partner-signin';
}

const DOORS: Record<Door, { title: string; note: string }> = {
  'client-apply': { title: 'Apply for a mortgage', note: 'About 5 minutes. No fee. You get your own page to follow every step.' },
  'client-signin': { title: 'My mortgage', note: 'See where your application is, upload documents and write to your adviser.' },
  'client-ask': { title: 'Ask a mortgage adviser', note: 'Not ready to apply? Ask first. It costs nothing.' },
  'partner-signin': { title: 'Partner sign in', note: 'For approved agents, agencies and affiliates.' },
  'partner-apply': { title: 'Become a Betterway partner', note: 'One form for RERA agents and introducers. We answer within one working day.' },
};

export function HubSignIn({
  notice,
  start = 'partner',
  onSignedIn,
  onClient,
}: {
  notice: string | null;
  /** Who usually opens this page: the Hub starts with partners, the client portal with clients. */
  start?: 'client' | 'partner';
  onSignedIn: (s: PartnerSession) => void;
  onClient: (a: ClientApplication, justApplied: boolean) => void;
}) {
  const [door, setDoor] = useState<Door>(() => firstDoor(start));
  const [appliedAs, setAppliedAs] = useState<string | null>(null);
  const client = door.startsWith('client');
  useLightPage();

  useEffect(() => {
    document.title = `${DOORS[door].title} · Betterway Hub`;
  }, [door]);

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-hidden bg-[#F1EFE9] text-[#070E1A] lg:h-screen lg:flex-row">
      <LogoAmbientBackground variant="login" />

      <div className="relative z-10 flex items-center justify-between gap-2 bg-[#070E1A] px-5 py-4 lg:hidden">
        <BwLogo variant="master" style={{ height: 28 }} tone="dark" />
        <span className="text-[11px] font-semibold text-[#D7B158]">Betterway Hub</span>
      </div>

      {/* Left: brand + live bulletin */}
      <div className="relative z-10 flex flex-col overflow-hidden order-2 border-t border-[#D7B158]/25 bg-[#070E1A] p-6 text-white sm:p-10 lg:order-1 lg:w-[49%] lg:border-t-0 lg:border-r lg:p-12">
        <img src="/images/hero-dubai-residence.webp" alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#070E1A]/95 via-[#071A24]/90 to-[#0E6954]/65" />

        <div className="relative z-10 hidden items-center justify-between gap-2 lg:flex">
          <BwLogo variant="master" style={{ height: 34 }} tone="dark" />
          <span className="rounded-full border border-[#D7B158]/40 bg-[#D7B158]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#D7B158]">
            Betterway Hub
          </span>
        </div>

        <div className="relative z-10 space-y-2 lg:mt-6">
          <h1 className="text-2xl font-bold leading-[1.14] tracking-tight sm:text-3xl">
            {client ? 'Your mortgage, from the first question to the keys.' : 'Send us your client. Follow the case. Get paid on time.'}
          </h1>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[12px] text-slate-300">
            {(client ? ['One application, many banks', 'Every step on your screen', 'No fee to apply'] : ['Follow every client live', 'See when you are paid', 'Cards and posts with your name', 'Mortgage calculators']).map(t => (
              <li key={t} className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#D7B158]" /> {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 mt-6 flex min-h-[340px] flex-1 flex-col lg:min-h-0">
          <NewsBulletin />
        </div>

        <div className="relative z-10 mt-4 space-y-0.5 border-t border-white/10 pt-4 text-[11px] text-slate-300">
          <div className="font-semibold text-white">{BW_COMPANY_NAME}</div>
          <div>
            DET Licence {BW_DET_LICENCE} • DUL {BW_DUL_NUMBER} • {BW_COMPANY_PHONE}
          </div>
          <div className="opacity-85">{BW_COMPANY_ADDRESS}</div>
        </div>
      </div>

      {/* Right: sign in / apply */}
      <div className="relative z-10 order-1 flex flex-1 flex-col items-center overflow-y-auto p-5 sm:p-10 lg:order-2 lg:justify-center">
        <div className="w-full max-w-lg space-y-5">
          <div role="radiogroup" aria-label="Who are you?" className="grid grid-cols-2 gap-2">
            {([
              ['client', 'I want a mortgage', Home],
              ['partner', 'I am an agent or partner', Handshake],
            ] as const).map(([id, label, Icon]) => {
              const on = client === (id === 'client');
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setDoor(id === 'client' ? 'client-apply' : 'partner-signin')}
                  className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-[13px] font-semibold transition-colors cursor-pointer ${on ? 'border-[#0E6954] bg-[#0E6954] text-white' : 'border-[rgba(7,14,26,0.14)] bg-white hover:border-[#0E6954]'}`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {label}
                </button>
              );
            })}
          </div>

          <div>
            <h2 className="text-2xl font-bold tracking-tight">{DOORS[door].title}</h2>
            <p className="mt-1 text-xs text-[#5E6B7B]">{DOORS[door].note}</p>
          </div>

          <AnimatedTabRail
            layoutIdPrefix={client ? 'bw-hub-client-tab' : 'bw-hub-auth-tab'}
            className={`grid w-full ${client ? 'grid-cols-3' : 'grid-cols-2'}`}
            value={door}
            onChange={next => setDoor(next)}
            tabs={
              client
                ? [
                    { id: 'client-apply', label: 'Apply', icon: <FileText className="h-3.5 w-3.5" /> },
                    { id: 'client-signin', label: 'Sign in', icon: <Lock className="h-3.5 w-3.5" /> },
                    { id: 'client-ask', label: 'Ask us', icon: <MessageSquareText className="h-3.5 w-3.5" /> },
                  ]
                : [
                    { id: 'partner-signin', label: 'Sign in', icon: <Lock className="h-3.5 w-3.5" /> },
                    { id: 'partner-apply', label: 'Register', icon: <UserPlus className="h-3.5 w-3.5" /> },
                  ]
            }
          />

          {notice && door.endsWith('signin') && (
            <p role="status" className="rounded-xl border border-[#D7B158]/40 bg-[#FBF5E6] px-3 py-2 text-[12.5px] text-[#273449]">
              {notice}
            </p>
          )}

          <BorderBeam radius="rounded-3xl">
            <SpotlightSurface lift={false} className="rounded-3xl border border-[rgba(7,14,26,0.1)] bg-white p-6 shadow-md">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={appliedAs ? 'done' : door}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: DIFC_EASE }}
                >
                  {appliedAs && !client ? (
                    <div className="space-y-3 py-2 text-center">
                      <CheckCircle2 className="mx-auto h-10 w-10 text-[#0E6954]" />
                      <h3 className="text-lg font-semibold">Application received</h3>
                      <p className="text-[13px] leading-relaxed text-[#5E6B7B]">
                        We check your details and send you the partner agreement. Once approved, sign in here with {appliedAs}.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedAs(null);
                          setDoor('partner-signin');
                        }}
                        className="text-[13px] font-semibold text-[#0E6954] hover:underline"
                      >
                        Back to sign in
                      </button>
                    </div>
                  ) : door === 'client-apply' ? (
                    <MortgageApplyForm onOpen={onClient} />
                  ) : door === 'client-signin' ? (
                    <ClientSignIn onOpen={onClient} />
                  ) : door === 'client-ask' ? (
                    <AskForm />
                  ) : door === 'partner-signin' ? (
                    <SignInForm onSignedIn={onSignedIn} />
                  ) : (
                    <ApplyForm onDone={setAppliedAs} />
                  )}
                </motion.div>
              </AnimatePresence>
            </SpotlightSurface>
          </BorderBeam>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[rgba(7,14,26,0.1)] bg-white px-4 py-3 text-[11px] text-[#5E6B7B]">
            <a href="https://betterwaymortgages.ae" className="inline-flex items-center gap-1 hover:text-[#0E6954]">
              <Radio className="h-3.5 w-3.5" /> betterwaymortgages.ae
            </a>
            <span className="inline-flex flex-wrap items-center gap-3">
              <a href="/privacy" className="inline-flex items-center gap-1 hover:text-[#0E6954]">
                <ShieldCheck className="h-3.5 w-3.5" /> Privacy
              </a>
              <a href="/legal" className="hover:text-[#0E6954]">
                Terms of use
              </a>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
