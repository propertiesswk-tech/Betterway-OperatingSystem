import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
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
  SlidersHorizontal,
  Sun,
  User,
  X,
} from 'lucide-react';
import { BwLogo } from './BwBrand';
import { StaffPhoto } from './ui/staff-photo';
import { LogoAmbientBackground } from './motion/LogoAmbientBackground';
import { DIFC_EASE } from './motion/CorporatePrimitives21';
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
import { useUiCustomiser } from '../context/UiCustomiserContext';
import { useT } from '../lib/i18n';
import { fmtDubaiClock } from '../lib/format';
import { openGuideOverlay } from '../lib/guide';
import { prefetchRoute } from '../lib/prefetch';
import { NAV_LAYOUT_EVENT } from '../lib/navLayout';
import {
  findActiveSidebarFolder,
  findNav,
  getQuickCreateItems,
  navSections,
  type SidebarFolderId,
  type SidebarFolderSection,
} from '../bw/nav';
import { PENDING_DECISIONS_EVENT, fetchPendingDecisions } from '../lib/ownerDecisions';
import { apiGet } from '../lib/api';

const SIDEBAR_FOLDERS_STORAGE_KEY = 'bwos:sidebar-folders:v1';

const WORKFLOW_STEPS = [
  { key: 'ENQUIRY', label: 'Enquiry', path: '/e/leads' },
  { key: 'PRE_APPROVAL', label: 'Eligibility & Pre-Approval', path: '/mortgage-desk' },
  { key: 'PROPERTY_VALUATION', label: 'Case Login & Valuation', path: '/coordinator' },
  { key: 'FOL_PROCESSING', label: 'FOL & Bank Signing', path: '/pipeline' },
  { key: 'DLD_TRANSFER', label: 'DLD & Disbursal', path: '/sales' },
];

type FolderOpenMap = Partial<Record<SidebarFolderId, boolean>>;

function readStoredFolders(): FolderOpenMap | null {
  try {
    const raw = localStorage.getItem(SIDEBAR_FOLDERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as FolderOpenMap;
    }
  } catch {
    // ignore storage read errors
  }
  return null;
}

function writeStoredFolders(next: FolderOpenMap): void {
  try {
    localStorage.setItem(SIDEBAR_FOLDERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage write errors
  }
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, isOwner, logout, bwRole, sessionError, refreshMeta, rbacPermissions, hasPerm } = useMeta();
  const { prefs, toggleTheme, updatePrefs, setDrawerOpen } = useUiCustomization();
  const {
    canEdit: canEditUi,
    editMode: uiEditMode,
    toggleEditMode: toggleUiEditMode,
    isFolderHidden,
    getFolderLabel,
    isNavItemHidden,
    getNavItemLabel,
  } = useUiCustomiser();
  const { lang, toggleLang } = useT();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [navigatorCoords, setNavigatorCoords] = useState<{ top: number; left: number }>({ top: 64, left: 16 });
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [pendingDecisions, setPendingDecisions] = useState(0);
  const [dealPulse, setDealPulse] = useState<{ totalCases: number; activeLogins: number }>({
    totalCases: 0,
    activeLogins: 0,
  });
  const [clock, setClock] = useState(() => fmtDubaiClock());

  const navTriggerRef = useRef<HTMLButtonElement>(null);
  const navPopupRef = useRef<HTMLDivElement>(null);
  const qcRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => {
    return navSections(user, rbacPermissions)
      .filter((folder) => !isFolderHidden(folder.id))
      .map((folder) => ({
        ...folder,
        title: getFolderLabel(folder.id, folder.title),
        items: folder.items
          .filter((item) => !isNavItemHidden(item.id))
          .map((item) => ({
            ...item,
            label: getNavItemLabel(item.id, item.label),
          })),
      }))
      .filter((folder) => folder.items.length > 0);
  }, [user, rbacPermissions, layoutTick, isFolderHidden, getFolderLabel, isNavItemHidden, getNavItemLabel]);
  const quickCreateItems = useMemo(
    () => getQuickCreateItems(user, rbacPermissions),
    [user, rbacPermissions],
  );
  const canViewDealPulse = hasPerm(['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all']);
  const activeNav = useMemo(() => findNav(pathname), [pathname]);
  const activeFolderId = useMemo(() => findActiveSidebarFolder(pathname, sections), [pathname, sections]);

  const [openFolders, setOpenFolders] = useState<FolderOpenMap>(() => {
    const stored = readStoredFolders();
    if (stored) return stored;
    const initial: FolderOpenMap = {
      pinned: true,
      crm_leads: false,
      mortgage_workflow: false,
      operations_owner: false,
      accounts_compliance: false,
      tools_settings: false,
    };
    const active = findActiveSidebarFolder(pathname, sections);
    if (active) initial[active] = true;
    return initial;
  });

  // Ensure the active route's folder is expanded when navigating to a new route
  useEffect(() => {
    if (!activeFolderId) return;
    setOpenFolders((prev) => {
      if (prev[activeFolderId]) return prev;
      const next = { ...prev, [activeFolderId]: true };
      writeStoredFolders(next);
      return next;
    });
  }, [activeFolderId]);

  const toggleFolder = useCallback((folderId: SidebarFolderId) => {
    setOpenFolders((prev) => {
      const next = { ...prev, [folderId]: !prev[folderId] };
      writeStoredFolders(next);
      return next;
    });
  }, []);

  const allExpanded = useMemo(
    () => sections.length > 0 && sections.every((s) => Boolean(openFolders[s.id])),
    [openFolders, sections],
  );

  const toggleAllFolders = useCallback(() => {
    const targetOpen = !allExpanded;
    const next: FolderOpenMap = {};
    for (const sec of sections) {
      next[sec.id] = targetOpen;
    }
    setOpenFolders(next);
    writeStoredFolders(next);
  }, [allExpanded, sections]);

  const filteredSections = useMemo<SidebarFolderSection[]>(() => {
    const q = sidebarFilter.trim().toLowerCase();
    if (!q) return sections;
    return sections
      .map((sec) => {
        const folderMatches = sec.title.toLowerCase().includes(q);
        const matchingItems = folderMatches
          ? sec.items
          : sec.items.filter((item) =>
              `${item.label} ${item.description} ${(item.keywords || []).join(' ')}`.toLowerCase().includes(q),
            );
        return { ...sec, items: matchingItems };
      })
      .filter((sec) => sec.items.length > 0);
  }, [sections, sidebarFilter]);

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
      } else if (e.key === 'Escape') {
        setNavigatorOpen(false);
        setQuickCreateOpen(false);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const updateNavigatorCoords = useCallback(() => {
    if (!navTriggerRef.current) return;
    const rect = navTriggerRef.current.getBoundingClientRect();
    const maxW = Math.min(680, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - maxW - 12));
    setNavigatorCoords({ top: rect.bottom + 8, left });
  }, []);

  useEffect(() => {
    if (!navigatorOpen) return;
    updateNavigatorCoords();
    window.addEventListener('resize', updateNavigatorCoords);
    window.addEventListener('scroll', updateNavigatorCoords, true);
    return () => {
      window.removeEventListener('resize', updateNavigatorCoords);
      window.removeEventListener('scroll', updateNavigatorCoords, true);
    };
  }, [navigatorOpen, updateNavigatorCoords]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        navigatorOpen &&
        navPopupRef.current &&
        !navPopupRef.current.contains(target) &&
        navTriggerRef.current &&
        !navTriggerRef.current.contains(target)
      ) {
        setNavigatorOpen(false);
      }
      if (qcRef.current && !qcRef.current.contains(target)) setQuickCreateOpen(false);
      if (userRef.current && !userRef.current.contains(target)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [navigatorOpen]);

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
      if (canViewDealPulse) {
        apiGet<{ ok?: boolean; totalCases?: number; activeCaseLogins?: number }>('/api/bw-ops/dashboard')
          .then((res) => {
            if (!active) return;
            setDealPulse({
              totalCases: res?.totalCases ?? 0,
              activeLogins: res?.activeCaseLogins ?? 0,
            });
          })
          .catch(() => undefined);
      }
    };
    loadCounts();
    window.addEventListener(PENDING_DECISIONS_EVENT, loadCounts);
    return () => {
      active = false;
      window.removeEventListener(PENDING_DECISIONS_EVENT, loadCounts);
    };
  }, [isOwner, canViewDealPulse]);

  const showStepper =
    prefs.showWorkflowRibbon &&
    ['/mortgage-desk', '/coordinator', '/pipeline', '/advisor-desk', '/sales', '/e/mortgage_cases', '/e/bank_submissions'].some(
      (p) => pathname.startsWith(p),
    );

  const isNavItemActive = useCallback(
    (itemPath: string) =>
      pathname === itemPath || (itemPath !== '/home' && itemPath !== '/owner' && pathname.startsWith(`${itemPath}/`)),
    [pathname],
  );

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  function renderCollapsibleFolders(variant: 'desktop' | 'mobile') {
    const isFiltering = sidebarFilter.trim().length > 0;
    const pillLayoutId = variant === 'desktop' ? 'bw-sidebar-active-pill' : 'bw-mobile-sidebar-active-pill';

    return (
      <div className="space-y-1.5">
        {filteredSections.map((folder) => {
          const FolderIcon = folder.icon;
          const isOpen = isFiltering ? true : Boolean(openFolders[folder.id]);
          const hasActiveItem = folder.items.some((item) => isNavItemActive(item.path));

          return (
            <div key={folder.id} className="space-y-1">
              <button
                type="button"
                data-folder-id={folder.id}
                aria-expanded={isOpen}
                onClick={() => toggleFolder(folder.id)}
                className="bw-sidebar-folder-btn"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <FolderIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hasActiveItem || isOpen
                        ? 'text-[#0E6954] dark:text-[#D7B158]'
                        : 'text-[var(--bwos-muted,#5E6B7B)]'
                    }`}
                  />
                  <span className="truncate">{folder.title}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="bw-sidebar-folder-count">{folder.items.length}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-70 transition-transform duration-200 ${
                      isOpen ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </span>
              </button>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    key={`${folder.id}-panel`}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease: DIFC_EASE }}
                    className="overflow-hidden"
                  >
                    <div className="bw-sidebar-subrail space-y-0.5 py-0.5">
                      {folder.items.map((item) => {
                        const Icon = item.icon;
                        const active = isNavItemActive(item.path);
                        return (
                          <Link
                            key={item.id}
                            to={item.path}
                            onMouseEnter={() => prefetchRoute(item.path)}
                            title={item.label}
                            className={`bw-sidebar-item ${active ? 'is-active' : ''}`}
                          >
                            {active && (
                              <motion.span
                                layoutId={pillLayoutId}
                                transition={{ duration: 0.22, ease: DIFC_EASE }}
                                className="bw-sidebar-active-pill"
                                aria-hidden="true"
                              />
                            )}
                            <Icon
                              className={`w-3.5 h-3.5 shrink-0 relative z-10 ${
                                active ? 'text-[#ECD9A2]' : 'text-[#0E6954] dark:text-[#D7B158]'
                              }`}
                            />
                            <span className="truncate flex-1 relative z-10">{item.label}</span>
                            {item.badge && (
                              <span
                                className={`relative z-10 text-[9.5px] px-1.5 py-0.2 rounded-full font-semibold font-mono-num shrink-0 ${
                                  active
                                    ? 'bg-white/20 text-[#ECD9A2]'
                                    : 'bg-[#D7B158]/20 text-[#8F6B17] dark:text-[#D7B158]'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}

        {filteredSections.length === 0 && (
          <div className="px-3 py-4 text-center text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
            No folders or desks match &ldquo;{sidebarFilter}&rdquo;.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bwos-app min-h-screen w-full overflow-x-hidden bg-[var(--bw-bg,#f1efe9)] text-[var(--bw-ink,#0b1320)] flex flex-col">
      <LogoAmbientBackground variant="os" opacity={prefs.theme === 'dark' ? 0.045 : 0.03} />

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

          {/* Portaled Workspace Navigator Trigger */}
          <button
            ref={navTriggerRef}
            type="button"
            onClick={() => {
              updateNavigatorCoords();
              setNavigatorOpen((v) => !v);
            }}
            aria-expanded={navigatorOpen}
            aria-haspopup="dialog"
            className="hidden sm:inline-flex items-center gap-2 h-8 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-[var(--bwos-border,rgba(7,14,26,0.08))] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-xs font-semibold cursor-pointer transition-colors"
          >
            <span
              className={`bw-status-pulse-dot ${sessionError ? 'is-alert' : 'is-live'}`}
              title={sessionError ? 'Connection attention required' : 'Sovereign Workspace Live'}
            />
            <LayoutGrid className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
            <span className="max-w-36 truncate">{activeNav?.shortLabel || activeNav?.label || 'Workspace'}</span>
            <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform ${navigatorOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {/* Right Sovereign Action Cluster */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <AlarmCenter />

          {prefs.showClock && (
            <div
              className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-[11px] font-mono-num text-[var(--bwos-ink,#070E1A)]"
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
          {quickCreateItems.length > 0 && (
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
                  {quickCreateItems.map((q) => {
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
          )}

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

          {canEditUi && (
            <button
              type="button"
              onClick={toggleUiEditMode}
              data-testid="topbar-edit-ui-btn"
              className={`hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-[11px] font-bold border cursor-pointer transition ${
                uiEditMode
                  ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                  : 'bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-[var(--bwos-border,rgba(7,14,26,0.08))] border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[var(--bwos-ink,#070E1A)]'
              }`}
              title="Toggle Live Inline Edit UI Mode"
              aria-label="Toggle Edit UI Mode"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
              <span className="hidden xl:inline">{uiEditMode ? 'Editing UI' : 'Edit UI'}</span>
            </button>
          )}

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

      {/* Portaled Header Workspace Navigator Popup */}
      {navigatorOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={navPopupRef}
            role="dialog"
            aria-label="Betterway Workspace Navigator"
            style={{ top: `${navigatorCoords.top}px`, left: `${navigatorCoords.left}px` }}
            className="bw-workspace-popup fixed z-[80] w-[680px] max-w-[calc(100vw-24px)] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border border-[var(--bwos-border,rgba(7,14,26,0.16))] shadow-2xl p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
              <div className="flex items-center gap-2">
                <span className={`bw-status-pulse-dot ${sessionError ? 'is-alert' : 'is-live'}`} />
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">
                  Betterway Workspace Navigator
                </div>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono-num">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <span className="bw-status-pulse-dot is-live" />
                  Cases: {dealPulse.totalCases}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/12 text-amber-800 dark:text-[#D7B158] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D7B158]" />
                  Active Logins: {dealPulse.activeLogins}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[62vh] overflow-y-auto pr-1">
              {sections.map((folder) => {
                const FolderIcon = folder.icon;
                return (
                  <div key={folder.id} className="space-y-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0E6954] dark:text-[#D7B158] px-1">
                      <FolderIcon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{folder.title}</span>
                    </div>
                    {folder.items.slice(0, 6).map((item) => {
                      const Icon = item.icon;
                      const active = isNavItemActive(item.path);
                      return (
                        <Link
                          key={item.id}
                          to={item.path}
                          onMouseEnter={() => prefetchRoute(item.path)}
                          onClick={() => setNavigatorOpen(false)}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                            active
                              ? 'bg-[#0E6954] text-white font-semibold'
                              : 'hover:bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)]'
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? 'text-[#ECD9A2]' : 'text-[#0E6954] dark:text-[#D7B158]'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body,
        )}

      {/* Body Layout */}
      <div className="bwos-body relative z-10 flex !flex-row flex-1 min-w-0">
        {/* Desktop Collapsible Sub-Folder Sidebar */}
        <aside
          aria-label="Primary Workspace Sidebar"
          className={`hidden md:flex flex-col shrink-0 border-r border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]/90 backdrop-blur-md transition-all duration-200 ${
            prefs.sidebarCollapsed ? 'w-16' : 'w-68'
          }`}
        >
          {!prefs.sidebarCollapsed && (
            <div className="p-2.5 pb-1.5 space-y-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--bwos-muted,#5E6B7B)] absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="search"
                  value={sidebarFilter}
                  onChange={(e) => setSidebarFilter(e.target.value)}
                  placeholder="Filter folders & desks…"
                  aria-label="Filter sidebar folders"
                  className="w-full h-8 pl-8 pr-2.5 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-ink,#070E1A)] focus:outline-none focus:border-[#0E6954]"
                />
              </div>
              <div className="flex items-center justify-between px-0.5 text-[10px]">
                <span className="font-semibold uppercase tracking-[0.12em] text-[var(--bwos-muted,#5E6B7B)]">
                  {sections.length} {sections.length === 1 ? 'Folder' : 'Folders'}
                </span>
                <button
                  type="button"
                  onClick={toggleAllFolders}
                  className="inline-flex items-center gap-1 font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline cursor-pointer"
                >
                  {allExpanded ? (
                    <>
                      <ChevronsDownUp className="w-3 h-3" />
                      Collapse all
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown className="w-3 h-3" />
                      Expand all
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          <div className="p-2.5 flex-1 overflow-y-auto space-y-2.5">
            {isOwner && !prefs.sidebarCollapsed && pendingDecisions > 0 && (
              <Link
                to="/decisions"
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#D7B158]/16 border border-[#D7B158]/40 text-xs font-bold text-[#070E1A] dark:text-[#D7B158]"
              >
                <span>Owner Decisions</span>
                <span className="font-mono-num px-2 py-0.5 rounded-full bg-[#070E1A] text-[#D7B158] text-[10px]">
                  {pendingDecisions}
                </span>
              </Link>
            )}

            {prefs.sidebarCollapsed ? (
              <div className="space-y-1">
                {(sections[0]?.items || []).map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item.path);
                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      title={item.label}
                      className={`flex items-center justify-center p-2.5 rounded-xl transition-colors ${
                        active
                          ? 'bg-[#0E6954] text-white shadow-xs'
                          : 'text-[var(--bwos-ink,#070E1A)] hover:bg-[var(--bwos-surface-2,#F1EFE9)]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#ECD9A2]' : 'text-[#0E6954] dark:text-[#D7B158]'}`} />
                    </Link>
                  );
                })}
              </div>
            ) : (
              renderCollapsibleFolders('desktop')
            )}
          </div>
        </aside>

        {/* Mobile Collapsible Folder Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex bg-slate-950/60" onClick={() => setMobileMenuOpen(false)}>
            <aside
              className="w-72 max-w-[86vw] h-full bg-[var(--bwos-surface,#FFFFFF)] p-3.5 overflow-y-auto shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                <BwLogo variant="nav" style={{ height: 22 }} tone={prefs.theme === 'dark' ? 'dark' : 'light'} />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg"
                  aria-label="Close Menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleLang}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs font-semibold"
                >
                  {lang === 'ar' ? 'English (LTR)' : 'العربية (RTL)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setDrawerOpen(true);
                  }}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs font-semibold"
                >
                  Theme / UI
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--bwos-muted,#5E6B7B)] absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="search"
                  value={sidebarFilter}
                  onChange={(e) => setSidebarFilter(e.target.value)}
                  placeholder="Filter folders & desks…"
                  className="w-full h-8 pl-8 pr-2.5 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]"
                />
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={toggleAllFolders}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#0E6954] dark:text-[#D7B158]"
                >
                  {allExpanded ? 'Collapse all' : 'Expand all'}
                </button>
              </div>

              {renderCollapsibleFolders('mobile')}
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
