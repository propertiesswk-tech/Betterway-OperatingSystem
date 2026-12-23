import React, { useEffect, useState } from 'react';
import {
  Columns,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Languages,
  Layers,
  Lock,
  Moon,
  Palette,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {
  BW_COMPANY_NAME,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';
import { apiGet, apiPut } from '../../lib/api';
import { useUiCustomization } from '../../lib/uiCustomization';
import { useT } from '../../lib/i18n';
import { useToast } from '../../lib/toast';
import { SIDEBAR_FOLDERS } from '../../bw/nav';
import {
  LOCKED_SIDEBAR_FOLDERS,
  LOCKED_SIDEBAR_ITEM_IDS,
  useUiCustomiser,
} from '../../context/UiCustomiserContext';
import { GLOBAL_WIDGET_BLOCKS } from '../../components/CustomiseUiDrawer';
import { FormCustomiser } from '../../components/office/FormCustomiser';
import { CustomSectionBlocks } from '../../components/office/CustomSectionBlocks';
import { CustomColumnsManager } from '../../components/office/CustomColumns';
import {
  DEFAULT_DISCLAIMER_TEXT,
  LETTERHEAD_PRESETS,
  LETTERHEAD_STYLES,
  type LetterheadPreset,
  type LetterheadVisualStyle,
} from '../../components/studio/CorporateLetterheadShell';
import {
  DEFAULT_STUDIO_VISIBILITY,
  DocumentPreviewStudio,
  loadStudioPresetLocal,
  saveStudioPresetLocal,
  STUDIO_VISIBILITY_META,
  type StudioDocumentPayload,
  type StudioSavedPreset,
  type StudioVisibilityFlags,
} from '../../components/studio/DocumentPreviewStudio';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

type StudioPageTab = 'theme' | 'sidebar' | 'forms' | 'blocks' | 'pdf';

const FORM_SCOPES: ReadonlyArray<{
  scope: string;
  title: string;
  description: string;
  builtIns: Array<{ key: string; label: string }>;
}> = [
  {
    scope: 'mortgage-desk-profile',
    title: 'Eligibility & Bank Offers — Borrower & Property Profile',
    description: 'Controls fields displayed across Eligibility, 2–3 Bank Proposal & Credit Desk.',
    builtIns: [
      { key: 'clientName', label: 'Client Full Name' },
      { key: 'residency', label: 'Residency Status' },
      { key: 'loanProfile', label: 'Employment & Bank Profile' },
      { key: 'propertyType', label: 'Property Type' },
      { key: 'propertyValue', label: 'Property Value (AED)' },
      { key: 'monthlyIncome', label: 'Monthly Income (AED)' },
      { key: 'existingEmis', label: 'Existing Monthly EMIs (AED)' },
      { key: 'creditCardLimits', label: 'Total Credit Card Limits (AED)' },
    ],
  },
  {
    scope: 'entity:leads',
    title: 'Borrower Leads Form',
    description: 'Toggle optional fields, rename labels, and add custom columns to Borrower Leads.',
    builtIns: [
      { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' },
      { key: 'source', label: 'Lead Source' },
      { key: 'target_community', label: 'Target Community' },
      { key: 'property_value_aed', label: 'Property Value (AED)' },
      { key: 'monthly_income_aed', label: 'Monthly Income (AED)' },
      { key: 'notes', label: 'Advisor Notes' },
    ],
  },
  {
    scope: 'entity:mortgage_cases',
    title: 'Mortgage Cases Form',
    description: 'Customise origination file fields & custom underwriting metadata.',
    builtIns: [
      { key: 'client_name', label: 'Borrower Name' },
      { key: 'property_value_aed', label: 'Property Value (AED)' },
      { key: 'loan_amount_aed', label: 'Loan Amount (AED)' },
      { key: 'tenure_years', label: 'Tenure (Years)' },
      { key: 'notes', label: 'Underwriting Notes' },
    ],
  },
];

export function CustomiseUiPage() {
  const { prefs, updatePrefs, resetPrefs, setDrawerOpen } = useUiCustomization();
  const { lang, setLang } = useT();
  const toast = useToast();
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

  const [tab, setTab] = useState<StudioPageTab>('theme');
  const [pdfPreset, setPdfPreset] = useState<LetterheadPreset>('executive-difc');
  const [pdfStyle, setPdfStyle] = useState<LetterheadVisualStyle>('emerald-gold');
  const [pdfVis, setPdfVis] = useState<StudioVisibilityFlags>({ ...DEFAULT_STUDIO_VISIBILITY });
  const [pdfDisclaimer, setPdfDisclaimer] = useState(DEFAULT_DISCLAIMER_TEXT);
  const [pdfFooter, setPdfFooter] = useState(
    `${BW_COMPANY_NAME} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER} · ${BW_FEE_POLICY}`,
  );
  const [savingPdf, setSavingPdf] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<StudioDocumentPayload | null>(null);

  useEffect(() => {
    const local = loadStudioPresetLocal();
    setPdfPreset(local.preset);
    setPdfStyle(local.visualStyle);
    setPdfVis(local.visibility);
    if (local.disclaimerText) setPdfDisclaimer(local.disclaimerText);
    if (local.footerNote) setPdfFooter(local.footerNote);

    apiGet<{
      ok?: boolean;
      defaultPreset?: LetterheadPreset;
      visualStyle?: LetterheadVisualStyle;
      studioDefaults?: Partial<StudioSavedPreset> | null;
    }>('/api/office/letterhead')
      .then((res) => {
        if (!res?.ok) return;
        if (res.defaultPreset) setPdfPreset(res.defaultPreset);
        if (res.visualStyle) setPdfStyle(res.visualStyle);
        if (res.studioDefaults?.visibility) {
          setPdfVis({ ...DEFAULT_STUDIO_VISIBILITY, ...res.studioDefaults.visibility });
        }
        if (res.studioDefaults?.disclaimerText) setPdfDisclaimer(res.studioDefaults.disclaimerText);
        if (res.studioDefaults?.footerNote) setPdfFooter(res.studioDefaults.footerNote);
      })
      .catch(() => undefined);
  }, []);

  const savePdfDefaults = async () => {
    setSavingPdf(true);
    const payload: StudioSavedPreset = {
      preset: pdfPreset,
      visualStyle: pdfStyle,
      visibility: pdfVis,
      disclaimerText: pdfDisclaimer,
      footerNote: pdfFooter,
    };
    saveStudioPresetLocal(payload);
    try {
      await apiPut('/api/office/letterhead', {
        defaultPreset: pdfPreset,
        visualStyle: pdfStyle,
        studioDefaults: payload,
      });
      toast.success('PDF & Letterhead defaults published across Betterway OS');
    } catch {
      toast.success('PDF & Letterhead defaults saved locally');
    } finally {
      setSavingPdf(false);
    }
  };

  const openSamplePdfPreview = () => {
    saveStudioPresetLocal({
      preset: pdfPreset,
      visualStyle: pdfStyle,
      visibility: pdfVis,
      disclaimerText: pdfDisclaimer,
      footerNote: pdfFooter,
    });
    setPreviewDoc({
      title: 'Official 3-Bank Mortgage Comparison Proposal — Sample Preview',
      subtitle: 'Resale · AED 3,000,000 Property Value · 80% LTV · 25 Years',
      docCategory: 'PDF CUSTOMISATION TEST PREVIEW',
      referenceCode: `BW-REF-${new Date().getFullYear()}-SAMPLE`,
      clientName: 'Tariq Al Hashimi',
      clientPhone: '+971 50 555 0148',
      clientEmail: 'tariq.hashimi@example.ae',
      advisorName: 'Betterway Advisory Desk',
      advisorTitle: 'Senior CBUAE Mortgage Advisor',
      advisorEmail: 'advisory@betterwaymortgages.ae',
      executiveSummary:
        'Test every single show/hide toggle, inline cell editor, custom row/column, KPI tile, signature block, and export directly inside Document Preview Studio.',
      disclaimerText: pdfDisclaimer,
      footerNote: pdfFooter,
      showSignatureBlock: pdfVis.showSignatureBlock,
      blindModeSupported: true,
      bankAliases: {
        'Emirates NBD': 'Bank Option A',
        'Dubai Islamic Bank': 'Bank Option B',
        'Abu Dhabi Islamic Bank': 'Bank Option C',
      },
      metrics: [
        { label: 'Emirates NBD ★', value: 'AED 12,650/mo', hint: '3.99% fixed · 3Y' },
        { label: 'Dubai Islamic Bank', value: 'AED 12,920/mo', hint: '4.19% fixed · 3Y' },
        { label: 'Abu Dhabi Islamic Bank', value: 'AED 13,040/mo', hint: '4.25% fixed · 3Y' },
      ],
      sections: [
        {
          id: 'sample-matrix',
          title: 'Executive 3-Bank Side-by-Side Comparison Matrix',
          type: 'table',
          headers: ['Parameter', 'Emirates NBD', 'Dubai Islamic Bank', 'Abu Dhabi Islamic Bank'],
          rows: [
            ['Loan Amount (80% LTV)', 'AED 2,400,000', 'AED 2,400,000', 'AED 2,400,000'],
            ['Fixed Rate & Period', '3.99% (3Y)', '4.19% (3Y)', '4.25% (3Y)'],
            ['Monthly EMI (Fixed)', 'AED 12,650', 'AED 12,920', 'AED 13,040'],
            ['Upfront Cash Required', 'AED 758,400', 'AED 760,900', 'AED 761,200'],
          ],
        },
      ],
    });
  };

  return (
    <div className="space-y-5" data-testid="customise-ui-page">
      <PageHeader
        eyebrow="Sovereign Workspace Customisation Studio"
        title="Change the Layout, Sidebar, Forms, Columns & PDFs"
        subtitle="Full per-element Edit / Hide / Unhide control across Betterway OS navigation, KPIs, forms, tables, and A4 PDF letterheads."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <ActionButton
                variant={editMode ? 'primary' : 'gold'}
                size="sm"
                icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                onClick={() => setEditMode(!editMode)}
              >
                {editMode ? 'Edit UI Mode: ON' : 'Live Edit UI Mode'}
              </ActionButton>
            )}
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<Palette className="w-3.5 h-3.5" />}
              onClick={() => setDrawerOpen(true)}
            >
              Quick Drawer
            </ActionButton>
            {canEdit && (
              <ActionButton
                variant="primary"
                size="sm"
                loading={saving}
                icon={<Save className="w-3.5 h-3.5" />}
                onClick={() => void saveToServer()}
              >
                {dirty ? 'Save Workspace' : 'Saved'}
              </ActionButton>
            )}
            <ActionButton
              variant="ghost"
              size="sm"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => {
                resetPrefs();
                void resetAll();
              }}
            >
              Reset All
            </ActionButton>
          </div>
        }
      />

      {/* 5-Tab Studio Navigation */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-xs font-bold">
        {(
          [
            { id: 'theme', label: 'Theme & Widgets', icon: Palette },
            { id: 'sidebar', label: 'Sidebar & Menu', icon: FolderOpen },
            { id: 'forms', label: 'Forms & Fields', icon: Settings2 },
            { id: 'blocks', label: 'Sections & Columns', icon: Columns },
            { id: 'pdf', label: 'PDF & Letterhead', icon: FileText },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition ${
                active
                  ? 'bg-[#070E1A] text-[#D7B158]'
                  : 'text-[var(--bwos-muted,#5E6B7B)] hover:bg-[var(--bwos-surface-2,#F6F4EF)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: THEME, ERGONOMICS & PAGE WIDGETS */}
      {tab === 'theme' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <SectionCard title="Light or dark">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => updatePrefs({ theme: 'light' })}
                  className={`p-4 rounded-2xl border text-left cursor-pointer ${
                    prefs.theme === 'light'
                      ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  <Sun className="w-5 h-5 text-[#D7B158] mb-2" />
                  Alabaster Light (#F1EFE9)
                </button>
                <button
                  type="button"
                  onClick={() => updatePrefs({ theme: 'dark' })}
                  className={`p-4 rounded-2xl border text-left cursor-pointer ${
                    prefs.theme === 'dark'
                      ? 'border-[#D7B158] bg-[#070E1A] text-white font-bold'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  <Moon className="w-5 h-5 text-[#D7B158] mb-2" />
                  Midnight Navy Dark (#070E1A)
                </button>
              </div>
            </SectionCard>

            <SectionCard title="Language, Density & Live Global Strips">
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                      lang === 'en'
                        ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <Languages className="w-4 h-4 text-[#0E6954]" /> English (LTR)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('ar')}
                    className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                      lang === 'ar'
                        ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                    }`}
                  >
                    <Languages className="w-4 h-4 text-[#0E6954]" /> العربية (RTL)
                  </button>
                </div>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Show Live CBUAE EIBOR Ticker Strip</span>
                  <input
                    type="checkbox"
                    checked={config.showEiborTicker}
                    onChange={(e) => updateConfig({ showEiborTicker: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
                  <span>Show the UAE e-invoicing notice</span>
                  <input
                    type="checkbox"
                    checked={config.showPintAeBanner}
                    onChange={(e) => updateConfig({ showPintAeBanner: e.target.checked })}
                    className="accent-[#0E6954]"
                  />
                </label>
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="Page Sections, Welcome Banner & KPI Cards (Edit / Hide / Unhide)"
            subtitle="Rename headings or hide/unhide individual KPI cards and dashboard widgets across Home, Owner Home & Dashboard."
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {GLOBAL_WIDGET_BLOCKS.map((blk) => {
                const hidden = isBlockHidden(blk.id);
                const title = getBlockTitle(blk.id, blk.defaultTitle);
                return (
                  <div
                    key={blk.id}
                    className={`p-3 rounded-xl border space-y-2 ${
                      hidden
                        ? 'bg-black/5 border-transparent opacity-60'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954]">{blk.area}</span>
                      <button
                        type="button"
                        onClick={() => toggleBlockHidden(blk.id)}
                        className="inline-flex items-center gap-1 font-bold text-[11px] cursor-pointer"
                      >
                        {hidden ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-slate-400" /> Hidden
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-[#0E6954]" /> Visible
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Edit3 className="w-3.5 h-3.5 opacity-60 shrink-0" />
                      <input
                        value={title}
                        onChange={(e) => setBlockText(blk.id, e.target.value)}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] font-semibold"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* TAB 2: SIDEBAR FOLDERS & MENU ITEMS */}
      {tab === 'sidebar' && (
        <SectionCard
          title="Sidebar Folders & Menu Items (Edit / Hide / Unhide)"
          subtitle="Rename any of the 6 sidebar folders or individual desk items, and toggle visibility. Core governance items remain locked."
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {SIDEBAR_FOLDERS.map((folder) => {
              const lockedFolder = LOCKED_SIDEBAR_FOLDERS.has(folder.id);
              const hiddenFolder = isFolderHidden(folder.id);
              return (
                <div
                  key={folder.id}
                  className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-2 pb-2 border-b border-black/10">
                    <button
                      type="button"
                      disabled={lockedFolder}
                      onClick={() => toggleFolderHidden(folder.id)}
                      className="p-1.5 rounded-lg bg-white border border-black/10 disabled:opacity-45 cursor-pointer"
                      title={lockedFolder ? 'Locked core folder' : hiddenFolder ? 'Unhide folder' : 'Hide folder'}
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
                      value={getFolderLabel(folder.id, folder.title)}
                      onChange={(e) => renameFolder(folder.id, e.target.value)}
                      className={`flex-1 h-8 px-2.5 rounded-lg bg-white dark:bg-[#070E1A] border border-black/10 font-bold ${
                        hiddenFolder ? 'line-through opacity-55' : ''
                      }`}
                    />
                    <span className="text-[10px] font-mono opacity-70">{folder.items.length}</span>
                  </div>

                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {folder.items.map((item) => {
                      const locked = LOCKED_SIDEBAR_ITEM_IDS.has(item.id);
                      const hidden = isNavItemHidden(item.id);
                      return (
                        <div key={item.id} className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => toggleNavItemHidden(item.id)}
                            className="p-1 rounded hover:bg-black/5 disabled:opacity-45 cursor-pointer"
                            title={locked ? 'Core governance route locked' : hidden ? 'Unhide item' : 'Hide item'}
                          >
                            {locked ? (
                              <Lock className="w-3.5 h-3.5 text-[#D7B158]" />
                            ) : hidden ? (
                              <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                            ) : (
                              <Eye className="w-3.5 h-3.5 text-[#0E6954]" />
                            )}
                          </button>
                          <input
                            value={getNavItemLabel(item.id, item.label)}
                            onChange={(e) => renameNavItem(item.id, e.target.value)}
                            className={`flex-1 h-7 px-2 rounded-lg bg-white dark:bg-[#070E1A] border border-black/10 text-[11.5px] ${
                              hidden ? 'line-through opacity-50' : ''
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* TAB 3: FORMS & FIELDS CUSTOMISER */}
      {tab === 'forms' && (
        <SectionCard
          title="Form Field Visibility, Label Renaming & Custom Fields"
          subtitle="Configure which built-in fields appear, rename field labels, and add custom fields across Eligibility, Bank Offers & CRM forms."
        >
          <div className="space-y-3 text-xs">
            {FORM_SCOPES.map((fs) => (
              <div
                key={fs.scope}
                className="p-4 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm">{fs.title}</div>
                  <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] mt-0.5">{fs.description}</div>
                </div>
                <FormCustomiser
                  form={fs.scope}
                  title={fs.title}
                  builtIns={fs.builtIns}
                  allowAllStaff
                  buttonLabel="Configure Fields"
                />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* TAB 4: CUSTOM SECTIONS & CUSTOM TABLE COLUMNS */}
      {tab === 'blocks' && (
        <div className="space-y-5">
          <SectionCard
            title="Custom Table Columns Manager"
            subtitle="Add editable custom columns to key Betterway OS operational grids."
          >
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <CustomColumnsManager
                scope="mortgage-desk-eligibility"
                title="24-Bank Eligibility Grid Custom Columns"
                allowAllStaff
              />
              <CustomColumnsManager
                scope="entity:leads"
                title="Borrower Leads Table Custom Columns"
                allowAllStaff
              />
              <CustomColumnsManager
                scope="entity:mortgage_cases"
                title="Mortgage Cases Table Custom Columns"
                allowAllStaff
              />
            </div>
          </SectionCard>

          <SectionCard
            title="Custom Workspace Section Blocks (Owner Home & Eligibility & Bank Offers)"
            subtitle="Build persistent notes, checklists, KPI strips, and editable data tables shown on Owner Home and Eligibility & Bank Offers."
          >
            <div className="space-y-6">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#0E6954] mb-2">
                  Owner Home Custom Blocks
                </div>
                <CustomSectionBlocks scope="owner-home" allowAllStaff />
              </div>
              <div className="pt-4 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                <div className="text-xs font-bold uppercase tracking-wider text-[#0E6954] mb-2">
                  Eligibility & Bank Offers Custom Blocks
                </div>
                <CustomSectionBlocks scope="mortgage-desk" allowAllStaff />
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* TAB 5: PDF & LETTERHEAD DEFAULTS STUDIO */}
      {tab === 'pdf' && (
        <SectionCard
          title="Default PDF, Proposal & Corporate Letterhead Configuration"
          subtitle="Set workspace defaults for all 18 Document Preview Studio visibility toggles, 4 letterhead presets, 3 styles, disclaimer, and statutory footer."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <ActionButton
                variant="secondary"
                size="sm"
                icon={<Layers className="w-3.5 h-3.5" />}
                onClick={openSamplePdfPreview}
              >
                Open Live Test Preview
              </ActionButton>
              <ActionButton
                variant="primary"
                size="sm"
                loading={savingPdf}
                icon={<Save className="w-3.5 h-3.5" />}
                onClick={() => void savePdfDefaults()}
              >
                Save PDF Defaults
              </ActionButton>
            </div>
          }
        >
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                  Default Letterhead Preset (4)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {LETTERHEAD_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPdfPreset(p.id)}
                      className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                        pdfPreset === p.id
                          ? 'bg-[#070E1A] text-white border-[#D7B158]'
                          : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                      }`}
                    >
                      <div className="font-bold">{p.label}</div>
                      <div className="text-[10px] opacity-75 mt-0.5">{p.tagline}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                  Default Visual Style (3)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {LETTERHEAD_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setPdfStyle(st.id)}
                      className={`p-2.5 rounded-xl border font-semibold flex items-center gap-2 cursor-pointer ${
                        pdfStyle === st.id
                          ? 'border-[#0E6954] bg-[#EDF7F4] text-[#0A4A3E]'
                          : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: st.swatch }}
                      />
                      <span className="truncate">{st.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px] mb-2">
                Default PDF Element Visibility Toggles ({STUDIO_VISIBILITY_META.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {STUDIO_VISIBILITY_META.map((item) => {
                  const on = pdfVis[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setPdfVis((prev) => ({ ...prev, [item.key]: !on }))}
                      className={`px-3 py-2 rounded-xl border flex items-center justify-between text-left cursor-pointer ${
                        on
                          ? 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[#0E6954]/30 font-semibold'
                          : 'bg-black/5 border-transparent opacity-55 line-through'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {on ? <Eye className="w-3.5 h-3.5 text-[#0E6954] shrink-0" /> : <EyeOff className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold mb-1">Default Regulatory Disclaimer</label>
                <textarea
                  rows={3}
                  value={pdfDisclaimer}
                  onChange={(e) => setPdfDisclaimer(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Default Statutory Footer Note</label>
                <textarea
                  rows={3}
                  value={pdfFooter}
                  onChange={(e) => setPdfFooter(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      <DocumentPreviewStudio
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        document={previewDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </div>
  );
}
