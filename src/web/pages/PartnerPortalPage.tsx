import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Calculator, FolderOpen, Gift, Landmark, LayoutDashboard, Megaphone, MessagesSquare, Palette, PlayCircle, Send, Users, Wallet, type LucideIcon } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { ApiHttpError, extractErrorMessage } from '../lib/http-messages';
import type { PartnerFeatureKey } from '../../shared/partner-features';
import { PortalFrame, type PortalNavGroup } from '../components/portal/PortalFrame';
import { PortalRefreshContext, readSeen, usePolling, usePortalPopups, writeSeen, type PortalPopup } from '../components/portal/live';
import type { InsightPeriod, PartnerPulse, PartnerSession, PortalView } from './partner-portal/types';
import { aed, MainButton, PP, QuietButton } from './partner-portal/ui';
import { DashboardView } from './partner-portal/DashboardView';
import { ClientsView } from './partner-portal/ClientsView';
import { CalculatorView, PayoutsView } from './partner-portal/PayoutsView';
import { MyPlanView, ReferEarnView, ResourcesView, UpdatesView } from './partner-portal/ToolsViews';
import { MessagesView } from './partner-portal/MessagesView';
import { ReferClientDialog } from './partner-portal/ReferClientDialog';
import { ClientPortal } from './hub/ClientPortal';
import type { ClientApplication } from './hub/types';
import { HubSignIn } from './partner-portal/HubSignIn';
import { DigitalAssetsView } from './partner-portal/DigitalAssetsView';
import { MortgageToolsView } from './partner-portal/MortgageToolsView';

const NAV: Array<{ title: string; items: Array<{ id: PortalView; label: string; icon: LucideIcon; feature?: PartnerFeatureKey }> }> = [
  {
    title: 'My work',
    items: [
      { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
      { id: 'clients', label: 'Clients', icon: Users, feature: 'clients' },
      { id: 'messages', label: 'Messages', icon: MessagesSquare },
      { id: 'updates', label: 'Bank updates', icon: Megaphone, feature: 'bank_updates' },
    ],
  },
  {
    title: 'My money',
    items: [
      { id: 'payouts', label: 'Payouts', icon: Wallet, feature: 'payouts' },
      { id: 'calculator', label: 'Earnings calculator', icon: Calculator, feature: 'earnings_calculator' },
      { id: 'refer-earn', label: 'Invite a partner', icon: Gift, feature: 'refer_earn' },
      { id: 'plan', label: 'My plan', icon: BookOpen },
    ],
  },
  {
    title: 'Tools',
    items: [
      { id: 'mortgage-tools', label: 'Mortgage calculators', icon: Landmark, feature: 'mortgage_tools' },
      { id: 'assets', label: 'Cards & social posts', icon: Palette, feature: 'digital_assets' },
      { id: 'documents', label: 'Documents', icon: FolderOpen, feature: 'documents' },
      { id: 'tutorials', label: 'How-to videos', icon: PlayCircle, feature: 'tutorials' },
    ],
  },
];

const VIEWS = new Set<string>(NAV.flatMap((g) => g.items.map((i) => i.id)));

function viewFromHash(): PortalView {
  const h = window.location.hash.replace(/^#\/?/, '') as PortalView;
  return VIEWS.has(h) ? h : 'dashboard';
}

type Session = { partner: PartnerSession } | { client: ClientApplication; justApplied: boolean } | null;

/**
 * Betterway Hub: one door for clients and partners. Whoever is signed in goes straight to their own portal.
 * `start` is who usually opens this address: partners on the Hub, clients on /portal.
 */
export function PartnerPortalPage({ start = 'partner' }: { start?: 'client' | 'partner' }) {
  const [session, setSession] = useState<Session>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Betterway Hub';
    const asked = new URLSearchParams(window.location.search).get('for');
    const partner = () =>
      apiGet<PartnerSession>('/api/v1/partner-portal/me', { skipAuth: true })
        .then((r): Session => (r?.authenticated && r.partner ? { partner: r } : null))
        .catch((err): Session => {
          if (err instanceof ApiHttpError && err.status === 403) setNotice(extractErrorMessage(err));
          return null;
        });
    const client = () =>
      apiGet<{ application?: ClientApplication }>('/api/v1/portal/me', { skipAuth: true })
        .then((r): Session => (r?.application ? { client: r.application, justApplied: false } : null))
        .catch((): Session => null);
    // On /portal, and from a client link, only a client session counts; everywhere else a partner comes first.
    const order = asked === 'client' || (start === 'client' && asked !== 'partner') ? [client] : asked === 'partner' ? [partner] : [partner, client];
    void (async () => {
      for (const find of order) {
        const found = await find();
        if (found) {
          setSession(found);
          break;
        }
      }
      setChecking(false);
    })();
  }, [start]);

  const signOut = useCallback(async () => {
    const path = session && 'client' in session ? '/api/v1/portal/logout' : '/api/v1/partner-portal/logout';
    await apiPost(path, {}, { skipAuth: true }).catch(() => undefined);
    window.location.hash = '';
    setSession(null);
  }, [session]);

  if (checking) {
    return (
      <div className="grid min-h-screen place-items-center" style={{ background: '#F1EFE9' }}>
        <div className="h-8 w-8 animate-spin rounded-full border-2" style={{ borderColor: PP.gold, borderTopColor: 'transparent' }} role="status" aria-label="Loading" />
      </div>
    );
  }
  if (!session) {
    return <HubSignIn notice={notice} start={start} onSignedIn={(p) => setSession({ partner: p })} onClient={(a, justApplied) => setSession({ client: a, justApplied })} />;
  }
  if ('client' in session) return <ClientPortal first={session.client} justApplied={session.justApplied} onSignOut={signOut} />;
  return <PortalShell session={session.partner} onSignOut={signOut} />;
}

type Seen = { message: number; clients: Record<string, string>; payouts: Record<string, string>; update: number };

const seenOf = (p: PartnerPulse): Seen => ({
  message: p.message?.id ?? 0,
  clients: Object.fromEntries(p.clients.map((c) => [c.ref, c.step])),
  payouts: Object.fromEntries(p.payouts.map((x) => [String(x.id), x.status])),
  update: Math.max(0, ...p.updates.map((u) => u.id)),
});

/** What to show in the middle of the screen: everything that differs from the last time the partner looked. */
function newsSince(seen: Seen, p: PartnerPulse, go: (v: PortalView) => void, reading: PortalView): PortalPopup[] {
  const out: PortalPopup[] = [];
  if (p.message && p.message.id > seen.message && reading !== 'messages') {
    out.push({ key: `message:${p.message.id}`, tone: 'emerald', icon: MessagesSquare, label: 'New message', title: `${p.message.author} answered you`, body: p.message.body, openLabel: 'Open messages', onOpen: () => go('messages') });
  }
  for (const c of p.clients) {
    const before = seen.clients[c.ref];
    if (before && before !== c.step) {
      out.push({ key: `client:${c.ref}:${c.step}`, tone: c.step === 'closed' ? 'navy' : 'gold', icon: Users, label: 'Client update', title: `${c.name}: ${c.label}`, body: `${c.next}\n${c.ref}`, openLabel: 'See client', onOpen: () => go('clients') });
    }
  }
  for (const x of p.payouts) {
    if (seen.payouts[String(x.id)] !== x.status) {
      const paid = x.status === 'Paid';
      out.push({ key: `payout:${x.id}:${x.status}`, tone: paid ? 'emerald' : 'gold', icon: Wallet, label: paid ? 'Payout sent' : 'Payout update', title: `${aed(x.totalAed)} ${paid ? 'was paid to you' : 'is being prepared'}`, body: `Payout ${x.no}`, openLabel: 'See payouts', onOpen: () => go('payouts') });
    }
  }
  const fresh = p.updates.filter((u) => u.id > seen.update);
  if (fresh.length) {
    out.push({ key: `update:${fresh[0].id}`, tone: 'navy', icon: Megaphone, label: 'Bank update', title: fresh[0].title, body: fresh.length > 1 ? `and ${fresh.length - 1} more` : undefined, openLabel: 'Read it', onOpen: () => go('updates') });
  }
  return out;
}

function PortalShell({ session, onSignOut }: { session: PartnerSession; onSignOut: () => void }) {
  const [view, setView] = useState<PortalView>(viewFromHash);
  const [period, setPeriod] = useState<InsightPeriod>('ytd');
  const [referOpen, setReferOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [unread, setUnread] = useState(0);
  const popups = usePortalPopups();

  const nav = useMemo<PortalNavGroup[]>(
    () =>
      NAV.map((g) => ({ title: g.title, items: g.items.filter((i) => !i.feature || session.features[i.feature]).map((i) => ({ ...i, count: i.id === 'messages' ? unread : 0 })) })).filter((g) => g.items.length),
    [session.features, unread],
  );

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((v: PortalView) => {
    window.location.hash = v === 'dashboard' ? '' : `/${v}`;
    setView(v);
    document.querySelector('.bwos-main')?.scrollTo({ top: 0 });
  }, []);

  const current: PortalView = nav.some((g) => g.items.some((i) => i.id === view)) ? view : 'dashboard';
  useEffect(() => {
    if (current === 'messages') setUnread(0);
  }, [current]);

  // Every few seconds: did anything change in the OS? Then the lists reload and the news pops up.
  const seenKey = `bw_hub_seen_${session.partner.id}`;
  const last = useRef('');
  const reading = useRef(current);
  reading.current = current;
  const check = useCallback(async () => {
    try {
      const pulse = await apiGet<PartnerPulse>('/api/v1/partner-portal/pulse', { skipAuth: true });
      const state = JSON.stringify([pulse.message, pulse.clients, pulse.payouts, pulse.updates]);
      if (state === last.current) return;
      if (last.current) setRefresh((n) => n + 1);
      last.current = state;
      const seen = readSeen<Seen>(seenKey);
      if (seen) {
        popups.push(newsSince(seen, pulse, go, reading.current));
        if (reading.current !== 'messages' && (pulse.message?.id ?? 0) > seen.message) setUnread((n) => n + 1);
      }
      writeSeen(seenKey, seenOf(pulse));
    } catch (e) {
      // Signed out elsewhere, or access was paused: back to the sign-in page. A lost connection is simply tried again.
      if (e instanceof ApiHttpError && (e.status === 401 || e.status === 403)) onSignOut();
    }
  }, [go, onSignOut, popups.push, seenKey]);
  usePolling(() => void check());

  const openRefer = () => setReferOpen(true);
  const affiliate = session.partner.partnerType === 'Affiliate';

  return (
    <PortalRefreshContext.Provider value={refresh}>
      <PortalFrame
        guide="/hub/partner"
        badge="Partner Hub"
        who={session.partner.companyName}
        note={`${affiliate ? 'Affiliate' : 'RERA agent'} · ${session.partner.partnerCode}`}
        nav={nav}
        current={current}
        onGo={(id) => go(id as PortalView)}
        onSignOut={onSignOut}
        menuTop={
          <MainButton onClick={openRefer} className="w-full">
            <Send className="h-3.5 w-3.5" /> Refer a client
          </MainButton>
        }
        topAction={
          <>
            <QuietButton onClick={() => go('messages')} className="relative">
              <MessagesSquare className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Messages</span>
              {unread > 0 && <span className="rounded-full bg-[#0E6954] px-1.5 text-[10px] font-bold text-white">{unread}</span>}
            </QuietButton>
            <MainButton onClick={openRefer} className="md:hidden">
              <Send className="h-3.5 w-3.5" /> Refer
            </MainButton>
          </>
        }
      >
        {current === 'dashboard' && <DashboardView session={session} period={period} onPeriod={setPeriod} onNavigate={go} onRefer={openRefer} />}
        {current === 'clients' && <ClientsView session={session} onRefer={openRefer} />}
        {current === 'messages' && <MessagesView session={session} />}
        {current === 'payouts' && <PayoutsView session={session} />}
        {current === 'calculator' && <CalculatorView terms={session.terms} />}
        {current === 'assets' && <DigitalAssetsView session={session} />}
        {current === 'mortgage-tools' && <MortgageToolsView />}
        {current === 'updates' && <UpdatesView />}
        {current === 'documents' && <ResourcesView kind="documents" />}
        {current === 'tutorials' && <ResourcesView kind="tutorials" />}
        {current === 'refer-earn' && <ReferEarnView />}
        {current === 'plan' && <MyPlanView session={session} />}
      </PortalFrame>
      {popups.element}
      <ReferClientDialog session={session} open={referOpen} onClose={() => setReferOpen(false)} onDone={() => setRefresh((n) => n + 1)} />
    </PortalRefreshContext.Provider>
  );
}
