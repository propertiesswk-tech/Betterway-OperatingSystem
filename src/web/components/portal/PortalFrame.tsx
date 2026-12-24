import React, { useState } from 'react';
import { LogOut, Menu, X, type LucideIcon } from 'lucide-react';
import { BwLogo } from '../BwBrand';
import { LogoAmbientBackground } from '../motion/LogoAmbientBackground';
import { CorporateFooterBar } from '../../ui/kit';
import { GuideButton, GuidePanel } from '../GuidePanel';
import { useLightPage } from './live';
import { BackToTop } from '../paging';

export interface PortalNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}
export interface PortalNavGroup {
  title: string;
  items: PortalNavItem[];
}

/** The frame of the Partner Hub and the client portal: the same top bar, side menu and page area as Betterway OS. */
export function PortalFrame({
  badge,
  who,
  note,
  nav,
  current,
  onGo,
  onSignOut,
  menuTop,
  topAction,
  guide,
  children,
}: {
  badge: string;
  who: string;
  note: string;
  nav: PortalNavGroup[];
  current: string;
  onGo: (id: string) => void;
  onSignOut: () => void;
  menuTop?: React.ReactNode;
  topAction?: React.ReactNode;
  /** Where the words of the guide are: /hub/partner or /hub/client. */
  guide: string;
  children: React.ReactNode;
}) {
  useLightPage();
  const [open, setOpen] = useState(false);
  const go = (id: string) => {
    setOpen(false);
    onGo(id);
  };

  const menu = (
    <>
      <div className="space-y-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] p-3">
        <p className="truncate text-[13px] font-bold text-[var(--bwos-ink,#070E1A)]">{who}</p>
        <p className="truncate text-[11px] text-[var(--bwos-muted,#5E6B7B)]">{note}</p>
        {menuTop}
      </div>
      <nav aria-label={badge} className="flex-1 space-y-3 overflow-y-auto p-2.5">
        {nav.map((g) => (
          <div key={g.title}>
            <p className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--bwos-muted,#5E6B7B)]">{g.title}</p>
            <div className="bw-sidebar-subrail space-y-0.5 py-0.5">
              {g.items.map(({ id, label, icon: Icon, count }) => {
                const active = id === current;
                return (
                  <button key={id} type="button" onClick={() => go(id)} aria-current={active ? 'page' : undefined} className={`bw-sidebar-item w-full min-h-11 text-left cursor-pointer md:min-h-0 ${active ? 'is-active' : ''}`}>
                    {active && <span className="bw-sidebar-active-pill" aria-hidden="true" />}
                    <Icon className={`relative z-10 h-3.5 w-3.5 shrink-0 ${active ? 'text-[#ECD9A2]' : 'text-[#0E6954]'}`} />
                    <span className="relative z-10 flex-1 truncate">{label}</span>
                    {count ? <span className="relative z-10 rounded-full bg-[#070E1A] px-1.5 text-[10px] font-bold text-[#D7B158]">{count}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] p-2.5">
        <button type="button" onClick={onSignOut} className="bw-sidebar-item w-full min-h-11 text-left cursor-pointer md:min-h-0">
          <LogOut className="h-3.5 w-3.5 shrink-0 text-[#0E6954]" /> Sign out
        </button>
      </div>
    </>
  );

  return (
    <div className="bwos-app min-h-screen w-full overflow-x-hidden bg-[var(--bw-bg,#f1efe9)] text-[var(--bw-ink,#0b1320)] flex flex-col" data-testid="portal-frame">
      <LogoAmbientBackground variant="os" opacity={0.03} />
      <header className="bwos-top justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <button type="button" onClick={() => setOpen(true)} className="rounded-xl p-2 hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer md:hidden" aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          <BwLogo variant="nav" style={{ height: 24 }} />
          <span className="hidden rounded-full bg-[#0E6954]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0E6954] sm:inline">{badge}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 text-[11px] font-semibold text-[#0E6954] sm:inline-flex" title="This page updates by itself">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
          </span>
          <GuideButton />
          {topAction}
        </div>
      </header>
      <div className="bwos-body relative z-10 flex !flex-row flex-1 min-w-0">
        <aside className="hidden w-68 shrink-0 flex-col border-r border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]/90 backdrop-blur-md md:flex">{menu}</aside>
        {open && (
          <div className="fixed inset-0 z-50 flex bg-slate-950/60 md:hidden" onClick={() => setOpen(false)}>
            <aside className="flex h-full w-72 max-w-[86vw] flex-col bg-[var(--bwos-surface,#FFFFFF)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-3">
                <BwLogo variant="nav" style={{ height: 22 }} />
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5" aria-label="Close menu">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {menu}
            </aside>
          </div>
        )}
        <div className="bwos-main-col">
          <main className="bwos-main flex-1 min-w-0 flex flex-col">
            <div className="mx-auto w-full min-w-0 max-w-[1600px] flex-1">{children}</div>
            <CorporateFooterBar />
          </main>
          <BackToTop />
        </div>
      </div>
      <GuidePanel path={`${guide}/${current}`} />
    </div>
  );
}
