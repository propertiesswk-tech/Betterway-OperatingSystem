import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  HelpCircle,
  Languages,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Sun,
  User,
  X,
} from 'lucide-react';
import { BwLogo } from './BwBrand';
import { StaffPhoto } from './ui/staff-photo';
import { LogoAmbientBackground } from './os/LogoAmbientBackground';
import { AlarmCenter } from './AlarmCenter';
import { LiveNotifications } from './LiveNotifications';
import { CommandPalette } from './CommandPalette';
import { CustomiseUiDrawer } from './CustomiseUiDrawer';
import { GuideOverlay } from './GuideOverlay';
import { MobileTabBar } from './MobileTabBar';
import { NoticePanel } from './NoticePanel';
import { ActionButton, CorporateFooterBar } from '../ui/kit';
import { useMeta } from '../lib/meta';
import { useUiCustomization } from '../lib/uiCustomization';
import { useT } from '../lib/i18n';
import { fmtDubaiClock } from '../lib/format';
import { openGuideOverlay } from '../lib/guide';
import { prefetchRoute } from '../lib/prefetch';
import { NAV_LAYOUT_EVENT } from '../lib/navLayout';
import { findNav, launcherApps, navSections, QUICK_CREATE } from '../bw/nav';
import { PENDING_DECISIONS_EVENT, fetchPendingDecisions } from '../lib/ownerDecisions';
import { apiGet } from '../lib/api';

const WORKFLOW_STEPS = [
  { key: 'ENQUIRY', label: 'Enquiry', path: '/e/leads' },
  { key: 'PRE_APPROVAL', label: 'Eligibility & Pre-Approval', path: '/mortgage-desk' },
  { key: 'PROPERTY_VALUATION', label: 'Case Login & Valuation', path: '/coordinator' },
  { key: 'FOL_PROCESSING', label: 'FOL & Bank Signing', path: '/pipeline' },
  { key: 'DLD_TRANSFER', label: 'DLD & Disbursal', path: '/sales' },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, isOwner, logout, bwRole, sessionError, refreshMeta } = useMeta();
  const { prefs, toggleTheme, updatePrefs, setDrawerOpen } = useUiCustomization();
  const { lang, toggleLang } = useT();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);
  const [pendingDecisions, setPendingDecisions] = useState(0);
  const [dealPulse, setDealPulse] = useState<{ totalCases: number; activeLogins: number }>({
    totalCases: 0,
    activeLogins: 0,
  });
  const [clock, setClock] = useState(() => fmtDubaiClock());

  const navPopupRef = useRef<HTMLDivElement>(null);
  const qcRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setInterval(() => setClock(fmtDubaiClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onLayout = () => setLayoutTick((t) => t + 1);
    window.addEventListener(NAV_LAYOUT_EVENT, onLayout);
    return () => window.removeEventListener(NAV_LAYOUT_EVENT, onLayout);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setNavigatorOpen(false);
    setQuickCreateOpen(false);
    setUserMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (navPopupRef.current && !navPopupRef.current.contains(target)) setNavigatorOpen(false);
      if (qcRef.current && !qcRef.current.contains(target)) setQuickCreateOpen(false);
      if (userRef.current && !userRef.current.contains(target)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    let active = true;
    const loadCounts = async () => {
      if (isOwner) {
        fetchPendingDecisions()
          .then((res) => {
            if (active) setPendingDecisions(res.count || res.decisions?.length || 0);
          })
          .catch(() => undefined);
      }
      apiGet<{ ok?: boolean; totalCases?: number; activeCaseLogins?: number }>(
        '/api/bw-ops/dashboard',
      )
        .then((res) => {
          if (!active) return;
          setDealPulse({
            totalCases: res?.totalCases ?? 0,
            activeLogins: res?.activeCaseLogins ?? 0,
          });
        })
        .catch(() => undefined);
    };
    loadCounts();
    window.addEventListener(PENDING_DECISIONS_EVENT, loadCounts);
    return () => {
      active = false;
      window.removeEventListener(PENDING_DECISIONS_EVENT, loadCounts);
    };
  }, [isOwner]);

  const sections = useMemo(() => navSections(user), [user, layoutTick]);
  const categories = useMemo(() => launcherApps(user), [user, layoutTick]);
  const activeNav = useMemo(() => findNav(pathname), [pathname]);

  const showStepper =
    prefs.showWorkflowRibbon &&
    ['/mortgage-desk', '/coordinator', '/pipeline', '/advisor-desk', '/sales', '/e/mortgage_cases', '/e/bank_submissions'].some((p) =>
      pathname.startsWith(p),
    );

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="bwos-app min-h-screen w-full overflow-x-hidden bg-[var(--bw-bg,#f1efe9)] text-[var(--bw-ink,#0b1320)] flex flex-col">
      <LogoAmbientBackground opacity={prefs.theme === 'dark' ? 0.05 : 0.035} />

      {/* 58px Top Sovereign Bar */}
      <header className="bwos-top justify-between">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer shrink-0"
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })}
            className="hidden md:inline-flex p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer shrink-0"
            aria-label="Toggle Sidebar"
            title={prefs.sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          >
            {prefs.sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>

          <Link to={isOwner ? '/owner' : '/home'} className="bwos-top-brand">
            <BwLogo variant="nav" style={{ height: 24 }} tone={prefs.theme === 'dark' ? 'dark' : 'light'} />
          </Link>

          {/* Workspace Navigator Popup */}
          <div className="relative hidden sm:block" ref={navPopupRef}>
            <button
              type="button"
              onClick={() => setNavigatorOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-[var(--bwos-border,rgba(7,14,26,0.08))] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-xs font-semibold cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
              <span>{activeNav?.shortLabel || activeNav?.label || 'Workspace'}</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-60" />
            </button>

            {navigatorOpen && (
              <div className="absolute left-0 mt-2 w-[620px] max-w-[92vw] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-4 z-50">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">
                    Betterway Workspace Navigator
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Cases: {dealPulse.totalCases}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-800 dark:text-[#D7B158] font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D7B158]" />
                      Active Logins: {dealPulse.activeLogins}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto">
                  {categories.map((cat) => (
                    <div key={cat.id} className="space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954] dark:text-[#D7B158]">
                        {cat.title}
                      </div>
                      {cat.items.slice(0, 5).map((item) => {
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.id}
                            to={item.path}
                            onMouseEnter={() => prefetchRoute(item.path)}
                            className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bwos-surface-2,#F6F4EF)] text-xs transition-colors"
                          >
                            <Icon className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158] shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Sovereign Action Cluster */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <AlarmCenter />

          {prefs.showClock && (
            <div
              className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[11px] font-mono text-[var(--bwos-ink,#070E1A)]"
              title="Dubai GST Time"
            >
              <Clock className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
              <span>{clock.time}</span>
              <span className="opacity-55">GST</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-[var(--bwos-border,rgba(7,14,26,0.08))] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-xs cursor-pointer"
            title="Jump Search (Ctrl+K)"
            aria-label="Search Workspace"
          >
            <Search className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
            <span className="hidden lg:inline text-[var(--bwos-muted,#5E6B7B)]">Search</span>
            <kbd className="hidden xl:inline text-[10px] px-1.5 py-0.2 rounded bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
              Ctrl+K
            </kbd>
          </button>

          {/* Quick Create */}
          <div className="relative" ref={qcRef}>
            <button
              type="button"
              onClick={() => setQuickCreateOpen((v) => !v)}
              className="h-8 px-2 sm:px-2.5 rounded-xl bg-[#0E6954] hover:bg-[#0b5645] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              aria-label="Quick Create"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New</span>
            </button>
            {quickCreateOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-2 z-50">
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">
                  Quick Create
                </div>
                {QUICK_CREATE.map((q) => {
                  const Icon = q.icon;
                  return (
                    <Link
                      key={q.id}
                      to={q.path}
                      className="flex items-start gap-2.5 p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)] transition-colors"
                    >
                      <Icon className="w-4 h-4 text-[#0E6954] dark:text-[#D7B158] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{q.label}</div>
                        <div className="text-[10px] text-[var(--bwos-muted,#5E6B7B)]">{q.subtitle}</div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <LiveNotifications />

          <button
            type="button"
            onClick={toggleLang}
            className="hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] text-[11px] font-bold cursor-pointer"
            title="Toggle English / Arabic RTL"
            aria-label="Toggle Language"
          >
            <Languages className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
            <span>{lang === 'ar' ? 'EN' : 'AR'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer"
            title={prefs.theme === 'dark' ? 'Switch to Alabaster Light' : 'Switch to Midnight Navy Dark'}
            aria-label="Toggle Light or Dark Theme"
          >
            {prefs.theme === 'dark' ? <Sun className="w-4 h-4 text-[#D7B158]" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={openGuideOverlay}
            className="hidden md:inline-flex p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer"
            title="Desk Guide"
            aria-label="Open Guide"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="hidden md:inline-flex p-2 rounded-xl hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer"
            title="Customise UI"
            aria-label="Customise UI"
          >
            <Palette className="w-4 h-4" />
          </button>

          {/* Profile Menu */}
          <div className="relative" ref={userRef}>
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              className="flex items-center gap-2 pl-1 pr-1.5 py-1 rounded-full hover:bg-[var(--bwos-surface-2,#EAE6DC)] cursor-pointer"
              aria-label="Account Menu"
            >
              <StaffPhoto name={user?.name} email={user?.email} photo={user?.avatar_url ?? undefined} size={28} />
              <span className="hidden lg:inline text-xs font-semibold max-w-28 truncate">
                {user?.name?.split(' ')[0] || 'Account'}
              </span>
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-2 z-50 text-xs">
                <div className="px-3 py-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] mb-1">
                  <div className="font-bold truncate">{user?.name}</div>
                  <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] truncate">{user?.email}</div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#0E6954] dark:text-[#D7B158] mt-0.5">
                    {bwRole || user?.role}
                  </div>
                </div>
                <Link
                  to="/profile"
                  className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)]"
                >
                  <User className="w-3.5 h-3.5" />
                  Profile, 2FA & Sessions
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setDrawerOpen(true);
                  }}
                  className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  Customise Theme & RTL
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-500/10 cursor-pointer mt-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body Layout */}
      <div className="bwos-body relative z-10 flex !flex-row flex-1 min-w-0">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden md:flex flex-col shrink-0 border-r border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]/85 transition-all duration-200 ${
            prefs.sidebarCollapsed ? 'w-16' : 'w-64'
          }`}
        >
          <div className="p-2.5 flex-1 overflow-y-auto space-y-4">
            {isOwner && !prefs.sidebarCollapsed && pendingDecisions > 0 && (
              <Link
                to="/decisions"
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#D7B158]/16 border border-[#D7B158]/40 text-xs font-bold text-[#070E1A] dark:text-[#D7B158]"
              >
                <span>Owner Decisions</span>
                <span className="px-2 py-0.5 rounded-full bg-[#070E1A] text-[#D7B158] text-[10px]">
                  {pendingDecisions}
                </span>
              </Link>
            )}

            {sections.map((sec) => (
              <div key={sec.id}>
                {!prefs.sidebarCollapsed && (
                  <div className="px-2.5 mb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--bwos-muted,#5E6B7B)] truncate">
                    {sec.title}
                  </div>
                )}
                <div className="space-y-0.5">
                  {sec.items.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.path || (item.path !== '/home' && pathname.startsWith(`${item.path}/`));
                    return (
                      <Link
                        key={item.id}
                        to={item.path}
                        onMouseEnter={() => prefetchRoute(item.path)}
                        title={item.label}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                          active
                            ? 'bg-[#0E6954] text-white font-semibold shadow-xs'
                            : 'text-[var(--bwos-ink,#070E1A)] hover:bg-[var(--bwos-surface-2,#F1EFE9)]'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#0E6954] dark:text-[#D7B158]'}`} />
                        {!prefs.sidebarCollapsed && (
                          <>
                            <span className="truncate flex-1">{item.label}</span>
                            {item.badge && (
                              <span
                                className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold ${
                                  active ? 'bg-white/20 text-white' : 'bg-[#D7B158]/20 text-[#8F6B17] dark:text-[#D7B158]'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex bg-slate-950/60" onClick={() => setMobileMenuOpen(false)}>
            <aside
              className="w-72 max-w-[85vw] h-full bg-[var(--bwos-surface,#FFFFFF)] p-4 overflow-y-auto shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                <BwLogo variant="nav" style={{ height: 24 }} tone={prefs.theme === 'dark' ? 'dark' : 'light'} />
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5 rounded-lg">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleLang}
                  className="flex-1 py-2 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs font-semibold"
                >
                  {lang === 'ar' ? 'English (LTR)' : 'العربية (RTL)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setDrawerOpen(true);
                  }}
                  className="flex-1 py-2 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs font-semibold"
                >
                  Theme / UI
                </button>
              </div>
              {sections.map((sec) => (
                <div key={sec.id}>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)] mb-1">
                    {sec.title}
                  </div>
                  <div className="space-y-0.5">
                    {sec.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.id}
                          to={item.path}
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs hover:bg-[var(--bwos-surface-2,#F6F4EF)]"
                        >
                          <Icon className="w-4 h-4 text-[#0E6954] dark:text-[#D7B158] shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </aside>
          </div>
        )}

        {/* Main Scroll Area */}
        <div className="bwos-main-col">
          <main className="bwos-main flex-1 min-w-0 flex flex-col">
            {sessionError && (
              <div className="mb-4">
                <NoticePanel
                  tone="warn"
                  title="Connection hiccup — session preserved"
                  message={sessionError}
                  action={
                    <ActionButton size="sm" variant="secondary" onClick={() => void refreshMeta()}>
                      Reconnect
                    </ActionButton>
                  }
                />
              </div>
            )}
            {showStepper && (
            <div className="mb-4 overflow-x-auto pb-1">
              <div className="inline-flex min-w-full items-center gap-1.5 p-2 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] text-xs">
                {WORKFLOW_STEPS.map((st, idx) => {
                  const active = pathname.startsWith(st.path);
                  return (
                    <React.Fragment key={st.key}>
                      {idx > 0 && <ChevronRight className="w-3.5 h-3.5 opacity-40 shrink-0" />}
                      <Link
                        to={st.path}
                        className={`px-2.5 py-1 rounded-xl whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-[#0E6954] text-white font-semibold'
                            : 'text-[var(--bwos-muted,#5E6B7B)] hover:text-[var(--bwos-ink,#070E1A)]'
                        }`}
                      >
                        {idx + 1}. {st.label}
                      </Link>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          )}

            <div className="flex-1 min-w-0 max-w-[1600px] w-full mx-auto">{children}</div>
            <CorporateFooterBar />
          </main>
        </div>
      </div>

      <MobileTabBar onOpenMenu={() => setMobileMenuOpen(true)} />
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
      <CustomiseUiDrawer />
      <GuideOverlay />
    </div>
  );
}
