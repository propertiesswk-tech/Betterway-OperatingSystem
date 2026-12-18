import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calculator,
  ChevronRight,
  FolderOpen,
  Gift,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PlayCircle,
  Send,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost } from '../lib/api';
import { ApiHttpError, extractErrorMessage } from '../lib/http-messages';
import { WEBSITE_URL } from '../../shared/entities/website';
import type { PartnerFeatureKey } from '../../shared/partner-features';
import type { InsightPeriod, PartnerSession, PortalView } from './partner-portal/types';
import { Field, GoldButton, inputClass, PP } from './partner-portal/ui';
import { DashboardView } from './partner-portal/DashboardView';
import { ClientsView } from './partner-portal/ClientsView';
import { CalculatorView, PayoutsView } from './partner-portal/PayoutsView';
import { ContactCard, MyPlanView, ReferEarnView, ResourcesView, UpdatesView } from './partner-portal/ToolsViews';
import { ReferClientDialog } from './partner-portal/ReferClientDialog';

interface NavItem {
  id: PortalView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  feature?: PartnerFeatureKey;
}

const NAV: Array<{ group?: string; items: NavItem[] }> = [
  { items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }] },
  {
    group: 'Workspace',
    items: [
      { id: 'clients', label: 'Clients', icon: Users, feature: 'clients' },
      { id: 'payouts', label: 'Payouts', icon: Wallet, feature: 'payouts' },
    ],
  },
  {
    group: 'Tools',
    items: [
      { id: 'updates', label: 'Bank updates', icon: Megaphone, feature: 'bank_updates' },
      { id: 'documents', label: 'Documents centre', icon: FolderOpen, feature: 'documents' },
      { id: 'calculator', label: 'Earnings calculator', icon: Calculator, feature: 'earnings_calculator' },
      { id: 'refer-earn', label: 'Refer and earn', icon: Gift, feature: 'refer_earn' },
      { id: 'tutorials', label: 'Tutorials', icon: PlayCircle, feature: 'tutorials' },
    ],
  },
];

const VIEW_LABEL: Record<PortalView, string> = {
  dashboard: 'Dashboard',
  clients: 'Clients',
  payouts: 'Payouts',
  calculator: 'Earnings calculator',
  updates: 'Bank updates',
  documents: 'Documents centre',
  tutorials: 'Tutorials',
  'refer-earn': 'Refer and earn',
  plan: 'My plan',
};

function viewFromHash(): PortalView {
  const h = window.location.hash.replace(/^#\/?/, '') as PortalView;
  return h in VIEW_LABEL ? h : 'dashboard';
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map(s => s[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function PartnerPortalPage() {
  const [session, setSession] = useState<PartnerSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSession = useCallback(() => {
    return apiGet<PartnerSession>('/api/v1/partner-portal/me', { skipAuth: true })
      .then(res => {
        setSession(res?.authenticated && res.partner ? res : null);
      })
      .catch(err => {
        setSession(null);
        if (err instanceof ApiHttpError && err.status === 403) setNotice(extractErrorMessage(err));
      })
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    document.title = 'Partner portal · Betterway Mortgages';
    void loadSession();
  }, [loadSession]);

  if (checking) {
    return (
      <div className="grid min-h-screen place-items-center" style={{ background: PP.canvas }}>
        <div className="h-8 w-8 animate-spin rounded-full border-2" style={{ borderColor: PP.gold, borderTopColor: 'transparent' }} aria-label="Loading" />
      </div>
    );
  }

  if (!session) return <SignIn notice={notice} onSignedIn={setSession} />;

  return (
    <PortalShell
      session={session}
      onSignOut={async () => {
        await apiPost('/api/v1/partner-portal/logout', {}, { skipAuth: true }).catch(() => undefined);
        window.location.hash = '';
        setSession(null);
      }}
    />
  );
}

function SignIn({ notice, onSignedIn }: { notice: string | null; onSignedIn: (s: PartnerSession) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(notice);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await apiPost<PartnerSession>('/api/v1/partner-portal/auth', { email: email.trim(), password }, { skipAuth: true });
      onSignedIn(res);
    } catch (error) {
      setErr(extractErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]" style={{ background: PP.canvas }}>
      <aside className="relative hidden overflow-hidden p-12 lg:flex lg:flex-col" style={{ background: PP.navy }}>
        <BwLogo tone="dark" style={{ height: 34 }} />
        <div className="mt-auto max-w-md">
          <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em]" style={{ color: PP.gold }}>Betterway partner programme</p>
          <h1 className="mt-3 text-[34px] font-semibold leading-tight text-white">Refer with confidence. Follow every step. Get paid on time.</h1>
          <ul className="mt-8 space-y-4 text-[14.5px]" style={{ color: '#C2CCD9' }}>
            {[
              'A live tracker for every client, from referral to disbursal',
              'A payout clock on every disbursed loan',
              'Bank updates, client checklists and your own client link',
            ].map(t => (
              <li key={t} className="flex gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" style={{ color: PP.gold }} />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-12 text-[12px]" style={{ color: '#8592A6' }}>Betterway Mortgage Broker L.L.C · Dubai</p>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 lg:hidden">
            <BwLogo style={{ height: 30 }} />
          </div>
          <h2 className="text-[26px] font-semibold tracking-tight" style={{ color: PP.ink }}>Partner sign in</h2>
          <p className="mt-1 text-[14px]" style={{ color: PP.muted }}>For approved agents and affiliates.</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Email">
              <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Password">
              <input type="password" required minLength={4} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className={inputClass} />
            </Field>
            {err && (
              <p className="rounded-xl px-3 py-2 text-[13px]" role="alert" style={{ background: '#FDF1EE', color: '#8A2A17' }}>
                {err}
              </p>
            )}
            <GoldButton type="submit" disabled={busy} className="w-full py-3">
              {busy ? 'Signing in…' : 'Sign in'}
            </GoldButton>
          </form>
          <p className="mt-3 text-[12.5px]" style={{ color: PP.muted }}>Forgot your password? Ask your Betterway contact to reset it.</p>

          <div className="mt-10 rounded-2xl border bg-white p-5" style={{ borderColor: PP.line }}>
            <p className="text-[14px] font-semibold" style={{ color: PP.ink }}>Not a partner yet?</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <a href={`${WEBSITE_URL}/partners/register`} className="flex items-center justify-between rounded-xl border px-3 py-2.5 text-[13px] font-medium hover:border-[#D7B158]" style={{ borderColor: PP.line, color: PP.body }}>
                Apply as an agent <ChevronRight className="h-4 w-4" />
              </a>
              <a href={`${WEBSITE_URL}/partners/register?type=affiliate`} className="flex items-center justify-between rounded-xl border px-3 py-2.5 text-[13px] font-medium hover:border-[#D7B158]" style={{ borderColor: PP.line, color: PP.body }}>
                Apply as an affiliate <ChevronRight className="h-4 w-4" />
              </a>
            </div>
            <p className="mt-2 text-[12px]" style={{ color: PP.muted }}>Affiliates introduce clients without a RERA card.</p>
          </div>
        </div>
      </main>
    </div>
  );
}

function PortalShell({ session, onSignOut }: { session: PartnerSession; onSignOut: () => void }) {
  const [view, setView] = useState<PortalView>(viewFromHash);
  const [period, setPeriod] = useState<InsightPeriod>('ytd');
  const [drawer, setDrawer] = useState(false);
  const [referOpen, setReferOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const nav = useMemo(
    () => NAV.map(g => ({ ...g, items: g.items.filter(i => !i.feature || session.features[i.feature]) })).filter(g => g.items.length),
    [session.features],
  );

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (v: PortalView) => {
    window.location.hash = v === 'dashboard' ? '' : `/${v}`;
    setView(v);
    setDrawer(false);
    window.scrollTo({ top: 0 });
  };

  const allowed = view === 'dashboard' || view === 'plan' || nav.some(g => g.items.some(i => i.id === view));
  const current: PortalView = allowed ? view : 'dashboard';
  const affiliate = session.partner.partnerType === 'Affiliate';
  const openRefer = () => setReferOpen(true);

  const navButton = (active: boolean) =>
    active ? { background: 'rgba(215,177,88,0.14)', color: '#F5E8C2' } : { color: '#C2CCD9' };

  const sidebar = (
    <div className="flex h-full flex-col" style={{ background: PP.navy }}>
      <div className="flex items-center justify-between px-5 pb-4 pt-6">
        <BwLogo tone="dark" style={{ height: 26 }} />
        <button type="button" onClick={() => setDrawer(false)} className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 lg:hidden" aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="mx-4 rounded-xl p-3" style={{ background: PP.navyRaised, border: `1px solid ${PP.navyLine}` }}>
        <p className="truncate text-[13.5px] font-semibold text-white">{session.partner.companyName}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[12px]" style={{ color: '#9AA7BA' }}>
          <Award className="h-3.5 w-3.5" style={{ color: PP.gold }} />
          {affiliate ? 'Affiliate' : 'RERA agent'} · {session.partner.partnerCode}
        </p>
      </div>
      <div className="px-4 pt-4">
        <GoldButton onClick={openRefer} className="w-full">
          <Send className="h-4 w-4" /> Refer a client
        </GoldButton>
      </div>
      <nav className="mt-4 flex-1 space-y-5 overflow-y-auto px-3 pb-4" aria-label="Partner portal">
        {nav.map((g, gi) => (
          <div key={g.group ?? gi}>
            {g.group && (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: '#7D8AA0' }}>
                {g.group}
              </p>
            )}
            <ul className="space-y-0.5">
              {g.items.map(item => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => go(item.id)}
                      aria-current={current === item.id ? 'page' : undefined}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors hover:bg-white/5"
                      style={navButton(current === item.id)}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      {item.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="space-y-0.5 border-t px-3 py-3" style={{ borderColor: PP.navyLine }}>
        <button type="button" onClick={() => go('plan')} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium hover:bg-white/5" style={navButton(current === 'plan')}>
          <BookOpen className="h-[18px] w-[18px]" /> My plan
        </button>
        <button type="button" onClick={onSignOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium hover:bg-white/5" style={navButton(false)}>
          <LogOut className="h-[18px] w-[18px]" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen" style={{ background: PP.canvas, color: PP.ink }}>
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[256px] lg:block">{sidebar}</aside>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-[#070E1A]/60" onClick={() => setDrawer(false)} aria-label="Close menu" />
          <div className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-2xl">{sidebar}</div>
        </div>
      )}

      <div className="lg:pl-[256px]">
        <header className="sticky top-0 z-30 border-b backdrop-blur" style={{ borderColor: PP.line, background: 'rgba(244,242,236,0.88)' }}>
          <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button type="button" onClick={() => setDrawer(true)} className="-ml-1 rounded-lg p-1.5 hover:bg-black/5 lg:hidden" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <nav className="flex min-w-0 items-center gap-1.5 text-[13px]" aria-label="Breadcrumb" style={{ color: PP.muted }}>
              <button type="button" onClick={() => go('dashboard')} className="hover:underline">
                Home
              </button>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-medium" style={{ color: PP.ink }}>{VIEW_LABEL[current]}</span>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              {session.contact && (
                <button type="button" onClick={() => go('plan')} className="hidden items-center gap-2 rounded-full border bg-white py-1 pl-1 pr-3 text-[12.5px] sm:flex" style={{ borderColor: PP.line, color: PP.body }}>
                  <span className="grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold" style={{ background: PP.navy, color: PP.gold }}>
                    {initials(session.contact.name)}
                  </span>
                  Your contact: {session.contact.name.split(/\s+/)[0]}
                </button>
              )}
              <GoldButton onClick={openRefer} className="px-3 py-1.5 text-[13px] lg:hidden">
                <Send className="h-4 w-4" /> Refer
              </GoldButton>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {current === 'dashboard' && (
            <DashboardView key={refreshKey} session={session} period={period} onPeriod={setPeriod} onNavigate={go} onRefer={openRefer} />
          )}
          {current === 'clients' && <ClientsView session={session} onRefer={openRefer} refreshKey={refreshKey} />}
          {current === 'payouts' && <PayoutsView session={session} />}
          {current === 'calculator' && <CalculatorView terms={session.terms} />}
          {current === 'updates' && <UpdatesView />}
          {current === 'documents' && <ResourcesView kind="documents" />}
          {current === 'tutorials' && <ResourcesView kind="tutorials" />}
          {current === 'refer-earn' && <ReferEarnView />}
          {current === 'plan' && <MyPlanView session={session} />}
          {current !== 'plan' && current !== 'dashboard' && (
            <div className="mt-10 lg:hidden">
              <ContactCard session={session} />
            </div>
          )}
        </main>
      </div>

      <ReferClientDialog session={session} open={referOpen} onClose={() => setReferOpen(false)} onDone={() => setRefreshKey(k => k + 1)} />
    </div>
  );
}
