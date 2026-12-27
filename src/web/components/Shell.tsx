import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Languages,
  LogOut,
  Menu,
  Moon,
  Camera,
  IdCard,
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
import { PhotoDialog } from './PhotoEditor';
import { StaffPhoto } from './ui/staff-photo';
import { LogoAmbientBackground } from './motion/LogoAmbientBackground';
import { DIFC_EASE } from './motion/CorporatePrimitives21';
import { AlarmCenter } from './AlarmCenter';
import { LiveNotifications } from './LiveNotifications';
import { useLiveReload } from '../lib/live';
import { CommandPalette } from './CommandPalette';
import { CustomiseUiDrawer } from './CustomiseUiDrawer';
import { GuideButton, GuidePanel } from './GuidePanel';
import { DemoBar } from './demo/DemoBar';
import { MobileTabBar } from './MobileTabBar';
import { NoticePanel } from './NoticePanel';
import { ActionButton, CorporateFooterBar } from '../ui/kit';
import { useMeta } from '../lib/meta';
import { useUiCustomization } from '../lib/uiCustomization';
import { useUiCustomiser } from '../context/UiCustomiserContext';
import { useT } from '../lib/i18n';
import { fmtDubaiClock } from '../lib/format';
import { prefetchRoute } from '../lib/prefetch';
import { NAV_LAYOUT_EVENT } from '../lib/navLayout';
import {
  findActiveSidebarFolder,
  getQuickCreateItems,
  navSections,
  type SidebarFolderId,
  type SidebarFolderSection,
} from '../bw/nav';
import { PENDING_DECISIONS_EVENT, fetchPendingDecisions } from '../lib/ownerDecisions';
import { BackToTop } from './paging';

/** v2: the folders were rebuilt around the pipeline, so earlier open/closed states no longer apply. */
const SIDEBAR_FOLDERS_STORAGE_KEY = 'bwos:sidebar-folders:v2';

/** Folders shown as icons when the sidebar is collapsed: the day's start and the pipeline steps. */
const COLLAPSED_RAIL_FOLDERS: readonly SidebarFolderId[] = ['my_day', 'pipeline'];

/** The Decisions desk carries the live count of approvals waiting for the Co-Owners. */
const DECISIONS_NAV_ID = 'sb-op-decisions';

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
  const { user, demo, isOwner, logout, bwRole, sessionError, refreshMeta, rbacPermissions, openEntities, entities } = useMeta();
  const { prefs, toggleTheme, updatePrefs, setDrawerOpen } = useUiCustomization();
  const {
    canEdit: canEditUi,
    canCustomise,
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
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [pendingDecisions, setPendingDecisions] = useState(0);
  const [clock, setClock] = useState(() => fmtDubaiClock());

  const qcRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => {
    return navSections(user, rbacPermissions, openEntities)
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
  }, [user, rbacPermissions, openEntities, layoutTick, isFolderHidden, getFolderLabel, isNavItemHidden, getNavItemLabel]);
  const quickCreateItems = useMemo(
    () => getQuickCreateItems(user, rbacPermissions, openEntities),
    [user, rbacPermissions, openEntities],
  );
  const activeFolderId = useMemo(() => findActiveSidebarFolder(pathname, sections), [pathname, sections]);
  const railItems = useMemo(
    () => sections.filter((folder) => COLLAPSED_RAIL_FOLDERS.includes(folder.id)).flatMap((folder) => folder.items),
    [sections],
  );

  const [openFolders, setOpenFolders] = useState<FolderOpenMap>(() => {
    const stored = readStoredFolders();
    if (stored) return stored;
    const initial: FolderOpenMap = { my_day: true, pipeline: true };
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
    setQuickCreateOpen(false);
    setUserMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setQuickCreateOpen(false);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (qcRef.current && !qcRef.current.contains(target)) setQuickCreateOpen(false);
      if (userRef.current && !userRef.current.contains(target)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    const loadCounts = () => {
      fetchPendingDecisions()
        .then((res) => {
          if (active) setPendingDecisions(res.count || res.decisions?.length || 0);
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
  useLiveReload(() => window.dispatchEvent(new Event(PENDING_DECISIONS_EVENT)), ['approvals']);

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
                        const liveCount = item.id === DECISIONS_NAV_ID && pendingDecisions > 0 ? pendingDecisions : 0;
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
                            {liveCount > 0 ? (
                              <span
                                className="relative z-10 text-[9.5px] px-1.5 py-0.2 rounded-full font-bold font-mono-num shrink-0 bg-[#070E1A] text-[#D7B158]"
                                title={`${liveCount} waiting for a decision`}
                              >
                                {liveCount}
                              </span>
                            ) : (
                              item.step && (
                                <span
                                  className={`relative z-10 text-[9.5px] px-1.5 py-0.2 rounded-full font-semibold font-mono-num shrink-0 ${
                                    active
                                      ? 'bg-white/20 text-[#ECD9A2]'
                                      : 'bg-[#0E6954]/10 text-[#0E6954] dark:bg-[#D7B158]/15 dark:text-[#D7B158]'
                                  }`}
                                  title={`Step ${item.step} of a mortgage case`}
                                >
                                  {item.step}
                                </span>
                              )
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

      {demo && <DemoBar />}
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
            aria-label="Search"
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

          <GuideButton />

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
              title="Toggle Live Inline Edit layout Mode"
              aria-label="Edit the layout"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
              <span className="hidden xl:inline">{uiEditMode ? 'Editing layout' : 'Edit layout'}</span>
            </button>
          )}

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
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setPhotoOpen(true);
                  }}
                  className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Change my photo
                </button>
                <Link
                  to="/digital-cards"
                  className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)]"
                >
                  <IdCard className="w-3.5 h-3.5" />
                  My card and posts
                </Link>
                <Link
                  to="/profile"
                  className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)]"
                >
                  <User className="w-3.5 h-3.5" />
                  My profile & password
                </Link>
                {canCustomise && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setDrawerOpen(true);
                    }}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    Colours & language
                  </button>
                )}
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
            {photoOpen && <PhotoDialog user="me" onClose={() => setPhotoOpen(false)} />}
          </div>
        </div>
      </header>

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
                  placeholder="Find a page…"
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
            {prefs.sidebarCollapsed ? (
              <div className="space-y-1">
                {railItems.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item.path);
                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      title={item.step ? `${item.step} · ${item.label}` : item.label}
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
                    if (!canCustomise) return toggleTheme();
                    setMobileMenuOpen(false);
                    setDrawerOpen(true);
                  }}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs font-semibold"
                >
                  {canCustomise ? 'Colours' : prefs.theme === 'dark' ? 'Light mode' : 'Dark mode'}
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--bwos-muted,#5E6B7B)] absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="search"
                  value={sidebarFilter}
                  onChange={(e) => setSidebarFilter(e.target.value)}
                  placeholder="Find a page…"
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
            <div className="flex-1 min-w-0 max-w-[1600px] w-full mx-auto">{children}</div>
            <CorporateFooterBar />
          </main>
          <BackToTop />
        </div>
      </div>

      <MobileTabBar onOpenMenu={() => setMobileMenuOpen(true)} />
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
      <CustomiseUiDrawer />
      <GuidePanel fieldsOf={pathname.startsWith('/e/') ? entities[pathname.split('/')[2]]?.fields : undefined} />
    </div>
  );
}
