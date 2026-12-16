import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Edit3,
  Eye,
  EyeOff,
  FolderOpen,
  Languages,
  Layers,
  Lock,
  Moon,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useUiCustomization } from '../lib/uiCustomization';
import { useT } from '../lib/i18n';
import { SIDEBAR_FOLDERS } from '../bw/nav';
import {
  LOCKED_SIDEBAR_FOLDERS,
  LOCKED_SIDEBAR_ITEM_IDS,
  useUiCustomiser,
} from '../context/UiCustomiserContext';
import { ActionButton } from '../ui/kit';

export const GLOBAL_WIDGET_BLOCKS: ReadonlyArray<{
  id: string;
  defaultTitle: string;
  defaultSubtitle: string;
  area: string;
}> = [
  {
    id: 'welcome-banner',
    defaultTitle: 'Sovereign Welcome Banner',
    defaultSubtitle: 'Daily greeting, Dubai clock & quick desk launch',
    area: 'Home & Owner Home',
  },
  {
    id: 'welcome-kpi-cases',
    defaultTitle: 'Active Mortgage Cases',
    defaultSubtitle: '12-stage live book',
    area: 'Welcome KPI Strip',
  },
  {
    id: 'welcome-kpi-logins',
    defaultTitle: 'Bank Case Logins',
    defaultSubtitle: 'Coordinator tracker',
    area: 'Welcome KPI Strip',
  },
  {
    id: 'welcome-kpi-lenders',
    defaultTitle: 'UAE Panel Lenders',
    defaultSubtitle: 'Conventional & Islamic',
    area: 'Welcome KPI Strip',
  },
  {
    id: 'welcome-kpi-studio',
    defaultTitle: 'Document Studio',
    defaultSubtitle: 'Sovereign PDF/DOCX',
    area: 'Welcome KPI Strip',
  },
  {
    id: 'welcome-eibor-marquee',
    defaultTitle: 'Live CBUAE EIBOR & Bank Rates Marquee',
    defaultSubtitle: '1M / 3M / 6M / 1Y EIBOR ticker',
    area: 'Welcome Banner',
  },
  {
    id: 'owner-pint-ae-banner',
    defaultTitle: 'UAE PINT-AE E-Invoicing Readiness',
    defaultSubtitle: 'VAT-201 & Peppol XML compliance notice',
    area: 'Owner Home',
  },
  {
    id: 'owner-today-strip',
    defaultTitle: 'Today at Betterway Mortgages',
    defaultSubtitle: 'Executive operational pulse',
    area: 'Owner Home',
  },
  {
    id: 'owner-decisions-section',
    defaultTitle: 'Decisions Requiring Co-Owner Sign-Off',
    defaultSubtitle: '2-of-2 quorum governance queue',
    area: 'Owner Home',
  },
  {
    id: 'owner-home-board',
    defaultTitle: 'Department Sticky Board & Notices',
    defaultSubtitle: 'Shared executive sticky notes',
    area: 'Owner Home',
  },
  {
    id: 'dashboard-kpis',
    defaultTitle: 'Executive Dashboard KPI Strip',
    defaultSubtitle: 'Portfolio volume & pipeline telemetry',
    area: 'Executive Dashboard',
  },
];

export function CustomiseUiDrawer() {
  const { prefs, drawerOpen, setDrawerOpen, updatePrefs, resetPrefs } = useUiCustomization();
  const { lang, setLang } = useT();
  const {
    config,
    canEdit,
    editMode,
    setEditMode,
    dirty,
    saving,
    updateConfig,
    saveToServer,
    resetAll,
    isFolderHidden,
    getFolderLabel,
    toggleFolderHidden,
    renameFolder,
    isNavItemHidden,
    getNavItemLabel,
    toggleNavItemHidden,
    renameNavItem,
    isBlockHidden,
    getBlockTitle,
    toggleBlockHidden,
    setBlockText,
  } = useUiCustomiser();

  const [tab, setTab] = useState<'theme' | 'sidebar' | 'widgets'>('theme');
  const [expandedFolder, setExpandedFolder] = useState<string>('pinned');

  if (!drawerOpen) return null;

  const handleResetEverything = async () => {
    resetPrefs();
    await resetAll();
  };

  const drawerEl = (
    <div
      className="fixed inset-0 z-[110] flex justify-end bg-slate-950/55 backdrop-blur-xs"
      onClick={() => setDrawerOpen(false)}
    >
      <aside
        className="w-full max-w-md h-full bg-[var(--bwos-surface,#FFFFFF)] border-l border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        aria-label="Customise Betterway UI"
        data-testid="customise-ui-drawer"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#070E1A] text-white border-b border-[#D7B158]/30 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D7B158]">
              Workspace UI Customiser
            </div>
            <h2 className="text-base font-bold">Customise Sovereign UI</h2>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close Customise Drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <div className="grid grid-cols-3 gap-1 p-2 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setTab('theme')}
            className={`py-1.5 px-2 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'theme' ? 'bg-[#070E1A] text-[#D7B158]' : 'text-[var(--bwos-muted,#5E6B7B)]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" /> Theme & Mode
          </button>
          <button
            type="button"
            onClick={() => setTab('sidebar')}
            className={`py-1.5 px-2 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'sidebar' ? 'bg-[#070E1A] text-[#D7B158]' : 'text-[var(--bwos-muted,#5E6B7B)]'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" /> Sidebar
          </button>
          <button
            type="button"
            onClick={() => setTab('widgets')}
            className={`py-1.5 px-2 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'widgets' ? 'bg-[#070E1A] text-[#D7B158]' : 'text-[var(--bwos-muted,#5E6B7B)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Widgets
          </button>
        </div>

        <div className="p-4 space-y-5 overflow-y-auto flex-1 text-xs">
          {/* Live Edit UI Mode Banner (Owner / Admin) */}
          {canEdit && (
            <div className="rounded-xl border border-[#D7B158]/60 bg-[#FAF5E8] dark:bg-[#070E1A] p-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-bold text-[#070E1A] dark:text-[#ECD9A2] flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
                  Live Inline &ldquo;Edit UI&rdquo; Mode
                </div>
                <div className="text-[10.5px] text-[#5B4D2A] dark:text-slate-300 mt-0.5">
                  Frames editable cards & sections with instant Rename &amp; Hide overlays.
                </div>
              </div>
              <button
                type="button"
                data-testid="drawer-edit-ui-toggle"
                onClick={() => {
                  const next = !editMode;
                  setEditMode(next);
                  if (next) setDrawerOpen(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                  editMode
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/60'
                }`}
              >
                {editMode ? 'ON' : 'Turn ON'}
              </button>
            </div>
          )}

          {/* TAB 1: THEME, ERGONOMICS & GLOBAL TOGGLES */}
          {tab === 'theme' && (
            <>
              <div>
                <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">Appearance Mode</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updatePrefs({ theme: 'light' })}
                    className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                      prefs.theme === 'light'
                        ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <Sun className="w-4 h-4 text-[#D7B158]" />
                    <div>
                      <div>Alabaster Light</div>
                      <div className="text-[10px] opacity-70">#F1EFE9 + Emerald</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePrefs({ theme: 'dark' })}
                    className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                      prefs.theme === 'dark'
                        ? 'border-[#D7B158] bg-[#070E1A] text-white font-bold'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <Moon className="w-4 h-4 text-[#D7B158]" />
                    <div>
                      <div>Midnight Navy</div>
                      <div className="text-[10px] opacity-70">#070E1A + Gold</div>
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">Language & Direction</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${
                      lang === 'en' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <Languages className="w-4 h-4" />
                    English (LTR)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('ar')}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${
                      lang === 'ar' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <Languages className="w-4 h-4" />
                    العربية (RTL)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="font-semibold mb-1.5">Density</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['comfortable', 'compact'] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => updatePrefs({ density: d })}
                        className={`p-2 rounded-xl border capitalize cursor-pointer text-[11px] ${
                          prefs.density === d
                            ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                            : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-semibold mb-1.5">Typography</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['normal', 'large'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => updatePrefs({ fontScale: sz })}
                        className={`p-2 rounded-xl border capitalize cursor-pointer text-[11px] ${
                          prefs.fontScale === sz
                            ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                            : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <div className="font-semibold mb-2">DIFC Accent Preset</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'sovereign-difc', label: 'DIFC Gold' },
                      { id: 'emerald-clean', label: 'Emerald' },
                      { id: 'midnight-executive', label: 'Midnight' },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => updatePrefs({ accentPreset: preset.id })}
                      className={`p-2 rounded-xl border text-[11px] cursor-pointer ${
                        prefs.accentPreset === preset.id
                          ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                          : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Show Live EIBOR Ticker Strip</span>
                  <input
                    type="checkbox"
                    checked={config.showEiborTicker}
                    onChange={(e) => updateConfig({ showEiborTicker: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Show UAE PINT-AE Readiness Banner</span>
                  <input
                    type="checkbox"
                    checked={config.showPintAeBanner}
                    onChange={(e) => updateConfig({ showPintAeBanner: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Show Dubai Clock in Top Bar</span>
                  <input
                    type="checkbox"
                    checked={prefs.showClock}
                    onChange={(e) => updatePrefs({ showClock: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Show Mortgage Stage Stepper</span>
                  <input
                    type="checkbox"
                    checked={prefs.showWorkflowRibbon}
                    onChange={(e) => updatePrefs({ showWorkflowRibbon: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Default Blind-Bank Mode in Proposals</span>
                  <input
                    type="checkbox"
                    checked={prefs.blindModeDefault}
                    onChange={(e) => updatePrefs({ blindModeDefault: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Hide Ambient Logo Watermark</span>
                  <input
                    type="checkbox"
                    checked={prefs.hideWatermark}
                    onChange={(e) => updatePrefs({ hideWatermark: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
              </div>
            </>
          )}

          {/* TAB 2: EDIT / HIDE / UNHIDE SIDEBAR FOLDERS & MENU ITEMS */}
          {tab === 'sidebar' && (
            <div className="space-y-3">
              <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                Rename any folder or desk label and hide/unhide items across the sidebar &amp; workspace navigator. Core Owner governance items stay locked so nobody can be locked out.
              </p>
              {SIDEBAR_FOLDERS.map((folder) => {
                const lockedFolder = LOCKED_SIDEBAR_FOLDERS.has(folder.id);
                const hiddenFolder = isFolderHidden(folder.id);
                const isExpanded = expandedFolder === folder.id;
                const currentFolderLabel = getFolderLabel(folder.id, folder.title);
                return (
                  <div
                    key={folder.id}
                    className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)] p-2.5 space-y-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={lockedFolder}
                        onClick={() => toggleFolderHidden(folder.id)}
                        title={lockedFolder ? 'Core folder locked' : hiddenFolder ? 'Unhide folder' : 'Hide folder'}
                        className="p-1 rounded-lg bg-white border border-black/10 disabled:opacity-45 cursor-pointer"
                      >
                        {lockedFolder ? (
                          <Lock className="w-3.5 h-3.5 text-[#D7B158]" />
                        ) : hiddenFolder ? (
                          <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-[#0E6954]" />
                        )}
                      </button>
                      <input
                        value={currentFolderLabel}
                        onChange={(e) => renameFolder(folder.id, e.target.value)}
                        aria-label={`Rename folder ${folder.title}`}
                        className={`flex-1 h-7 px-2 rounded-lg bg-white dark:bg-[#070E1A] border border-black/10 font-bold text-xs ${
                          hiddenFolder ? 'line-through opacity-55' : ''
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setExpandedFolder(isExpanded ? '' : folder.id)}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-[#070E1A] border border-black/10 text-[10.5px] font-bold cursor-pointer"
                      >
                        {isExpanded ? 'Hide' : `${folder.items.length} items`}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="space-y-1.5 pt-1.5 border-t border-black/8 pl-2">
                        {folder.items.map((item) => {
                          const lockedItem = LOCKED_SIDEBAR_ITEM_IDS.has(item.id);
                          const hiddenItem = isNavItemHidden(item.id);
                          const currentLabel = getNavItemLabel(item.id, item.label);
                          return (
                            <div key={item.id} className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={lockedItem}
                                onClick={() => toggleNavItemHidden(item.id)}
                                title={lockedItem ? 'Core route locked' : hiddenItem ? 'Unhide item' : 'Hide item'}
                                className="p-1 rounded hover:bg-black/5 disabled:opacity-45 cursor-pointer"
                              >
                                {lockedItem ? (
                                  <Lock className="w-3 h-3 text-[#D7B158]" />
                                ) : hiddenItem ? (
                                  <EyeOff className="w-3 h-3 text-slate-400" />
                                ) : (
                                  <Eye className="w-3 h-3 text-[#0E6954]" />
                                )}
                              </button>
                              <input
                                value={currentLabel}
                                onChange={(e) => renameNavItem(item.id, e.target.value)}
                                aria-label={`Rename menu item ${item.label}`}
                                className={`flex-1 h-7 px-2 rounded bg-white dark:bg-[#070E1A] border border-black/10 text-[11px] ${
                                  hiddenItem ? 'line-through opacity-50' : ''
                                }`}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 3: EDIT / HIDE / UNHIDE PAGE SECTIONS & KPI WIDGETS */}
          {tab === 'widgets' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                Toggle visibility or rename headings of Welcome Banner, KPI cards, and executive dashboard sections across the workspace.
              </p>
              {GLOBAL_WIDGET_BLOCKS.map((blk) => {
                const hidden = isBlockHidden(blk.id);
                const label = getBlockTitle(blk.id, blk.defaultTitle);
                return (
                  <div
                    key={blk.id}
                    className={`rounded-xl border p-2.5 space-y-1.5 ${
                      hidden
                        ? 'bg-black/5 border-transparent opacity-60'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954]">
                        {blk.area}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleBlockHidden(blk.id)}
                        className="inline-flex items-center gap-1 text-[10.5px] font-bold cursor-pointer"
                      >
                        {hidden ? (
                          <>
                            <EyeOff className="w-3 h-3 text-slate-500" /> Hidden
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3 text-[#0E6954]" /> Visible
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Edit3 className="w-3 h-3 text-[var(--bwos-muted,#5E6B7B)] shrink-0" />
                      <input
                        value={label}
                        onChange={(e) => setBlockText(blk.id, e.target.value)}
                        aria-label={`Custom title for ${blk.defaultTitle}`}
                        className="flex-1 h-7 px-2 rounded-lg bg-white dark:bg-[#070E1A] border border-black/10 text-[11px] font-semibold"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-3.5 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] flex flex-wrap items-center justify-between gap-2 bg-[var(--bwos-surface-2,#F6F4EF)]">
          <ActionButton
            variant="ghost"
            size="sm"
            icon={<RotateCcw className="w-3.5 h-3.5" />}
            onClick={() => void handleResetEverything()}
          >
            Reset All
          </ActionButton>
          <div className="flex items-center gap-2">
            {canEdit && (
              <ActionButton
                variant="gold"
                size="sm"
                loading={saving}
                icon={<Save className="w-3.5 h-3.5" />}
                onClick={() => void saveToServer()}
              >
                {dirty ? 'Save Workspace' : 'Saved'}
              </ActionButton>
            )}
            <ActionButton variant="primary" size="sm" onClick={() => setDrawerOpen(false)}>
              Done
            </ActionButton>
          </div>
        </div>
      </aside>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(drawerEl, document.body) : drawerEl;
}
