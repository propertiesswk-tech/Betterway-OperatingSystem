import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Check, Edit3, Eye, EyeOff, RotateCcw, Save, SlidersHorizontal, X } from 'lucide-react';
import { isOwnerBwUser, resolveBwRole } from '@shared/bw-staff-access';
import { useLiveReload } from '../lib/live';
import { apiGet, apiPut } from '../lib/api';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';

export interface FormCustomField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'textarea' | 'select';
  section: string;
  options?: string[];
}

export interface FormLayoutConfig {
  hidden: string[];
  renamed: Record<string, string>;
  fields: FormCustomField[];
}

export interface CustomSectionBlockItem {
  id: string;
  title: string;
  kind: 'note' | 'checklist' | 'kv' | 'table' | 'kpi';
  body?: string;
  items?: Array<{ label: string; value: string; checked?: boolean }>;
  headers?: string[];
  rows?: string[][];
  hidden?: boolean;
}

export interface CustomColumnDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select';
  options?: string[];
  hidden?: boolean;
}

export interface WorkspaceUiCustomisation {
  hiddenFolders: string[];
  renamedFolders: Record<string, string>;
  hiddenNavItems: string[];
  renamedNavItems: Record<string, string>;
  hiddenBlocks: string[];
  blockTitles: Record<string, string>;
  blockSubtitles: Record<string, string>;
  showEiborTicker: boolean;
  showPintAeBanner: boolean;
  formLayouts: Record<string, FormLayoutConfig>;
  customSections: Record<string, CustomSectionBlockItem[]>;
  customColumns: Record<string, CustomColumnDef[]>;
  customColumnValues: Record<string, Record<string, Record<string, string>>>;
}

/** Folders and desks an owner cannot hide, so the way back to settings is never lost. */
export const LOCKED_SIDEBAR_FOLDERS = new Set<string>(['my_day', 'settings']);
export const LOCKED_SIDEBAR_ITEM_IDS = new Set<string>([
  'sb-pin-owner',
  'sb-op-decisions',
  'sb-ts-customise',
  'sb-ts-company-settings',
  'sb-ts-roles',
]);

export const DEFAULT_WORKSPACE_UI_CUSTOMISATION: WorkspaceUiCustomisation = {
  hiddenFolders: [],
  renamedFolders: {},
  hiddenNavItems: [],
  renamedNavItems: {},
  hiddenBlocks: [],
  blockTitles: {},
  blockSubtitles: {},
  showEiborTicker: true,
  showPintAeBanner: true,
  formLayouts: {},
  customSections: {},
  customColumns: {},
  customColumnValues: {},
};

const STORAGE_KEY = 'bwos_workspace_ui_custom_v1';

function normalizeConfig(raw: Partial<WorkspaceUiCustomisation> | null | undefined): WorkspaceUiCustomisation {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WORKSPACE_UI_CUSTOMISATION };
  return {
    hiddenFolders: Array.isArray(raw.hiddenFolders)
      ? raw.hiddenFolders.filter((id) => !LOCKED_SIDEBAR_FOLDERS.has(id))
      : [],
    renamedFolders: raw.renamedFolders && typeof raw.renamedFolders === 'object' ? { ...raw.renamedFolders } : {},
    hiddenNavItems: Array.isArray(raw.hiddenNavItems)
      ? raw.hiddenNavItems.filter((id) => !LOCKED_SIDEBAR_ITEM_IDS.has(id))
      : [],
    renamedNavItems: raw.renamedNavItems && typeof raw.renamedNavItems === 'object' ? { ...raw.renamedNavItems } : {},
    hiddenBlocks: Array.isArray(raw.hiddenBlocks) ? [...raw.hiddenBlocks] : [],
    blockTitles: raw.blockTitles && typeof raw.blockTitles === 'object' ? { ...raw.blockTitles } : {},
    blockSubtitles: raw.blockSubtitles && typeof raw.blockSubtitles === 'object' ? { ...raw.blockSubtitles } : {},
    showEiborTicker: raw.showEiborTicker !== false,
    showPintAeBanner: raw.showPintAeBanner !== false,
    formLayouts: raw.formLayouts && typeof raw.formLayouts === 'object' ? { ...raw.formLayouts } : {},
    customSections: raw.customSections && typeof raw.customSections === 'object' ? { ...raw.customSections } : {},
    customColumns: raw.customColumns && typeof raw.customColumns === 'object' ? { ...raw.customColumns } : {},
    customColumnValues:
      raw.customColumnValues && typeof raw.customColumnValues === 'object' ? { ...raw.customColumnValues } : {},
  };
}

function loadLocalConfig(): WorkspaceUiCustomisation {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSPACE_UI_CUSTOMISATION };
    return normalizeConfig(JSON.parse(raw) as Partial<WorkspaceUiCustomisation>);
  } catch {
    return { ...DEFAULT_WORKSPACE_UI_CUSTOMISATION };
  }
}

function saveLocalConfig(cfg: WorkspaceUiCustomisation): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export interface UiCustomiserContextValue {
  config: WorkspaceUiCustomisation;
  /** May publish changes for all staff (Owners and Office Admin). */
  canEdit: boolean;
  /** May use Change the Layout and its editors at all. */
  canCustomise: boolean;
  editMode: boolean;
  setEditMode: (next: boolean) => void;
  toggleEditMode: () => void;
  dirty: boolean;
  saving: boolean;
  updateConfig: (
    updater:
      | Partial<WorkspaceUiCustomisation>
      | ((prev: WorkspaceUiCustomisation) => WorkspaceUiCustomisation),
  ) => void;
  saveToServer: (overrideConfig?: WorkspaceUiCustomisation) => Promise<boolean>;
  resetAll: () => Promise<void>;
  isFolderHidden: (folderId: string) => boolean;
  getFolderLabel: (folderId: string, fallback: string) => string;
  toggleFolderHidden: (folderId: string) => void;
  renameFolder: (folderId: string, label: string) => void;
  isNavItemHidden: (itemId: string) => boolean;
  getNavItemLabel: (itemId: string, fallback: string) => string;
  toggleNavItemHidden: (itemId: string) => void;
  renameNavItem: (itemId: string, label: string) => void;
  isBlockHidden: (blockId: string) => boolean;
  getBlockTitle: (blockId: string, fallback: string) => string;
  getBlockSubtitle: (blockId: string, fallback: string) => string;
  toggleBlockHidden: (blockId: string) => void;
  setBlockText: (blockId: string, title: string, subtitle?: string) => void;
  getFormLayout: (scope: string) => FormLayoutConfig;
  saveFormLayout: (scope: string, layout: FormLayoutConfig) => Promise<void>;
  getCustomSections: (scope: string) => CustomSectionBlockItem[];
  saveCustomSections: (scope: string, blocks: CustomSectionBlockItem[]) => Promise<void>;
  getCustomColumns: (scope: string) => CustomColumnDef[];
  saveCustomColumns: (scope: string, cols: CustomColumnDef[]) => Promise<void>;
  getCustomColumnValue: (scope: string, rowId: string, colKey: string) => string;
  setCustomColumnValue: (scope: string, rowId: string, colKey: string, val: string) => void;
}

const UiCustomiserContext = createContext<UiCustomiserContextValue | null>(null);

export function UiCustomiserProvider({ children }: { children: React.ReactNode }) {
  const { user, authenticated, hasPerm } = useMeta();
  const canCustomise = hasPerm('tools.ui_customise');
  const toast = useToast();
  const [config, setConfig] = useState<WorkspaceUiCustomisation>(() => loadLocalConfig());
  const [editMode, setEditMode] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverCanEdit, setServerCanEdit] = useState<boolean | null>(null);

  const canEdit = useMemo(() => {
    if (serverCanEdit !== null) return serverCanEdit;
    if (!user) return false;
    const role = resolveBwRole(user);
    return isOwnerBwUser(user) || role === 'OFFICE_ADMIN';
  }, [user, serverCanEdit]);

  // Someone else's saved change shows here at once, unless this person has unsaved changes of their own.
  const [refreshTick, setRefreshTick] = useState(0);
  useLiveReload(() => {
    if (!dirty) setRefreshTick((n) => n + 1);
  }, ['settings']);

  // Hydrate from server once staff user is authenticated
  useEffect(() => {
    if (!authenticated || !user || (user as { party_id?: unknown }).party_id) return;
    let active = true;
    apiGet<{ ok?: boolean; config?: Partial<WorkspaceUiCustomisation>; canEdit?: boolean }>(
      '/api/office/ui-customisation',
    )
      .then((res) => {
        if (!active || !res?.ok) return;
        if (typeof res.canEdit === 'boolean') setServerCanEdit(res.canEdit);
        // Without Change the Layout, changes this browser kept earlier are dropped: the person could not undo them.
        if (!canCustomise || (res.config && Object.keys(res.config).length > 0)) {
          const normalized = normalizeConfig(res.config);
          setConfig(normalized);
          saveLocalConfig(normalized);
          setDirty(false);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authenticated, user, canCustomise, refreshTick]);

  useEffect(() => {
    if (!canEdit && editMode) setEditMode(false);
  }, [canEdit, editMode]);

  const updateConfig = useCallback(
    (
      updater:
        | Partial<WorkspaceUiCustomisation>
        | ((prev: WorkspaceUiCustomisation) => WorkspaceUiCustomisation),
    ) => {
      setConfig((prev) => {
        const next = normalizeConfig(
          typeof updater === 'function' ? updater(prev) : { ...prev, ...updater },
        );
        saveLocalConfig(next);
        return next;
      });
      setDirty(true);
    },
    [],
  );

  const saveToServer = useCallback(
    async (overrideConfig?: WorkspaceUiCustomisation): Promise<boolean> => {
      const target = normalizeConfig(overrideConfig ?? config);
      saveLocalConfig(target);
      if (!canEdit) {
        setDirty(false);
        toast.success('UI customisations saved for this workspace');
        return true;
      }
      setSaving(true);
      try {
        const res = await apiPut<{ ok?: boolean; config?: Partial<WorkspaceUiCustomisation> }>(
          '/api/office/ui-customisation',
          { config: target },
        );
        if (res?.config) {
          const synced = normalizeConfig(res.config);
          setConfig(synced);
          saveLocalConfig(synced);
        }
        setDirty(false);
        toast.success('Workspace UI customisations saved for all staff');
        return true;
      } catch {
        toast.warn('Saved on this device only. An Owner or Admin can save it for everyone.');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [config, canEdit, toast],
  );

  const resetAll = useCallback(async () => {
    const fresh = { ...DEFAULT_WORKSPACE_UI_CUSTOMISATION };
    setConfig(fresh);
    saveLocalConfig(fresh);
    setDirty(false);
    if (canEdit) {
      try {
        await apiPut('/api/office/ui-customisation', { config: fresh });
      } catch (err) {
        // Only this device is back to the standard look; everybody else still has the old one.
        setDirty(true);
        toast.error(err);
        return;
      }
    }
    toast.success('All UI customisations restored to Betterway defaults');
  }, [canEdit, toast]);

  const isFolderHidden = useCallback(
    (folderId: string) =>
      !LOCKED_SIDEBAR_FOLDERS.has(folderId) && config.hiddenFolders.includes(folderId),
    [config.hiddenFolders],
  );

  const getFolderLabel = useCallback(
    (folderId: string, fallback: string) => config.renamedFolders[folderId]?.trim() || fallback,
    [config.renamedFolders],
  );

  const toggleFolderHidden = useCallback(
    (folderId: string) => {
      if (LOCKED_SIDEBAR_FOLDERS.has(folderId)) return;
      updateConfig((prev) => ({
        ...prev,
        hiddenFolders: prev.hiddenFolders.includes(folderId)
          ? prev.hiddenFolders.filter((x) => x !== folderId)
          : [...prev.hiddenFolders, folderId],
      }));
    },
    [updateConfig],
  );

  const renameFolder = useCallback(
    (folderId: string, label: string) => {
      updateConfig((prev) => {
        const next = { ...prev.renamedFolders };
        if (label.trim()) next[folderId] = label.trim();
        else delete next[folderId];
        return { ...prev, renamedFolders: next };
      });
    },
    [updateConfig],
  );

  const isNavItemHidden = useCallback(
    (itemId: string) =>
      !LOCKED_SIDEBAR_ITEM_IDS.has(itemId) && config.hiddenNavItems.includes(itemId),
    [config.hiddenNavItems],
  );

  const getNavItemLabel = useCallback(
    (itemId: string, fallback: string) => config.renamedNavItems[itemId]?.trim() || fallback,
    [config.renamedNavItems],
  );

  const toggleNavItemHidden = useCallback(
    (itemId: string) => {
      if (LOCKED_SIDEBAR_ITEM_IDS.has(itemId)) return;
      updateConfig((prev) => ({
        ...prev,
        hiddenNavItems: prev.hiddenNavItems.includes(itemId)
          ? prev.hiddenNavItems.filter((x) => x !== itemId)
          : [...prev.hiddenNavItems, itemId],
      }));
    },
    [updateConfig],
  );

  const renameNavItem = useCallback(
    (itemId: string, label: string) => {
      updateConfig((prev) => {
        const next = { ...prev.renamedNavItems };
        if (label.trim()) next[itemId] = label.trim();
        else delete next[itemId];
        return { ...prev, renamedNavItems: next };
      });
    },
    [updateConfig],
  );

  const isBlockHidden = useCallback(
    (blockId: string) => config.hiddenBlocks.includes(blockId),
    [config.hiddenBlocks],
  );

  const getBlockTitle = useCallback(
    (blockId: string, fallback: string) => config.blockTitles[blockId]?.trim() || fallback,
    [config.blockTitles],
  );

  const getBlockSubtitle = useCallback(
    (blockId: string, fallback: string) => config.blockSubtitles[blockId]?.trim() || fallback,
    [config.blockSubtitles],
  );

  const toggleBlockHidden = useCallback(
    (blockId: string) => {
      updateConfig((prev) => ({
        ...prev,
        hiddenBlocks: prev.hiddenBlocks.includes(blockId)
          ? prev.hiddenBlocks.filter((x) => x !== blockId)
          : [...prev.hiddenBlocks, blockId],
      }));
    },
    [updateConfig],
  );

  const setBlockText = useCallback(
    (blockId: string, title: string, subtitle?: string) => {
      updateConfig((prev) => {
        const blockTitles = { ...prev.blockTitles };
        const blockSubtitles = { ...prev.blockSubtitles };
        if (title.trim()) blockTitles[blockId] = title.trim();
        else delete blockTitles[blockId];
        if (subtitle !== undefined) {
          if (subtitle.trim()) blockSubtitles[blockId] = subtitle.trim();
          else delete blockSubtitles[blockId];
        }
        return { ...prev, blockTitles, blockSubtitles };
      });
    },
    [updateConfig],
  );

  const getFormLayout = useCallback(
    (scope: string): FormLayoutConfig => {
      const found = config.formLayouts[scope];
      if (!found) return { hidden: [], renamed: {}, fields: [] };
      return {
        hidden: Array.isArray(found.hidden) ? found.hidden : [],
        renamed: found.renamed && typeof found.renamed === 'object' ? found.renamed : {},
        fields: Array.isArray(found.fields) ? found.fields : [],
      };
    },
    [config.formLayouts],
  );

  const saveFormLayout = useCallback(
    async (scope: string, layout: FormLayoutConfig) => {
      const nextConfig: WorkspaceUiCustomisation = {
        ...config,
        formLayouts: { ...config.formLayouts, [scope]: layout },
      };
      setConfig(nextConfig);
      await saveToServer(nextConfig);
    },
    [config, saveToServer],
  );

  const getCustomSections = useCallback(
    (scope: string): CustomSectionBlockItem[] => {
      const list = config.customSections[scope];
      return Array.isArray(list) ? list : [];
    },
    [config.customSections],
  );

  const saveCustomSections = useCallback(
    async (scope: string, blocks: CustomSectionBlockItem[]) => {
      const nextConfig: WorkspaceUiCustomisation = {
        ...config,
        customSections: { ...config.customSections, [scope]: blocks },
      };
      setConfig(nextConfig);
      await saveToServer(nextConfig);
    },
    [config, saveToServer],
  );

  const getCustomColumns = useCallback(
    (scope: string): CustomColumnDef[] => {
      const list = config.customColumns[scope];
      return Array.isArray(list) ? list : [];
    },
    [config.customColumns],
  );

  const saveCustomColumns = useCallback(
    async (scope: string, cols: CustomColumnDef[]) => {
      const nextConfig: WorkspaceUiCustomisation = {
        ...config,
        customColumns: { ...config.customColumns, [scope]: cols },
      };
      setConfig(nextConfig);
      await saveToServer(nextConfig);
    },
    [config, saveToServer],
  );

  const getCustomColumnValue = useCallback(
    (scope: string, rowId: string, colKey: string) =>
      config.customColumnValues[scope]?.[rowId]?.[colKey] ?? '',
    [config.customColumnValues],
  );

  const setCustomColumnValue = useCallback(
    (scope: string, rowId: string, colKey: string, val: string) => {
      updateConfig((prev) => ({
        ...prev,
        customColumnValues: {
          ...prev.customColumnValues,
          [scope]: {
            ...(prev.customColumnValues[scope] ?? {}),
            [rowId]: {
              ...(prev.customColumnValues[scope]?.[rowId] ?? {}),
              [colKey]: val,
            },
          },
        },
      }));
    },
    [updateConfig],
  );

  const toggleEditMode = useCallback(() => {
    if (!canEdit) return;
    setEditMode((v) => !v);
  }, [canEdit]);

  const value = useMemo<UiCustomiserContextValue>(
    () => ({
      config,
      canEdit,
      canCustomise,
      editMode,
      setEditMode,
      toggleEditMode,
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
      getBlockSubtitle,
      toggleBlockHidden,
      setBlockText,
      getFormLayout,
      saveFormLayout,
      getCustomSections,
      saveCustomSections,
      getCustomColumns,
      saveCustomColumns,
      getCustomColumnValue,
      setCustomColumnValue,
    }),
    [
      config,
      canEdit,
      canCustomise,
      editMode,
      toggleEditMode,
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
      getBlockSubtitle,
      toggleBlockHidden,
      setBlockText,
      getFormLayout,
      saveFormLayout,
      getCustomSections,
      saveCustomSections,
      getCustomColumns,
      saveCustomColumns,
      getCustomColumnValue,
      setCustomColumnValue,
    ],
  );

  return (
    <UiCustomiserContext.Provider value={value}>
      {children}

      {/* Floating Live Edit UI Mode Bar */}
      {editMode && canEdit && (
        <div
          data-testid="edit-ui-floating-bar"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] max-w-[calc(100vw-24px)] rounded-2xl bg-[#070E1A]/95 text-white border border-[#D7B158] shadow-2xl px-3.5 py-2.5 flex flex-wrap items-center gap-2.5 text-xs backdrop-blur-md"
        >
          <span className="inline-flex items-center gap-1.5 font-bold text-[#D7B158]">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Editing the layout
          </span>
          <span className="hidden sm:inline text-white/75 text-[11px]">
            Click any gold-framed card or section to rename or hide
          </span>
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveToServer()}
              className="h-7 px-3 rounded-lg bg-[#0E6954] hover:bg-[#0b5645] text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving…' : dirty ? 'Save for everyone' : 'Saved'}
            </button>
            <button
              type="button"
              onClick={() => void resetAll()}
              className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white/90 font-semibold inline-flex items-center gap-1 cursor-pointer"
              title="Reset all UI customisations to defaults"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
            <button
              type="button"
              onClick={() => setEditMode(false)}
              className="h-7 px-3 rounded-lg bg-[#D7B158] hover:bg-[#c8a044] text-[#070E1A] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" /> Done Editing
            </button>
          </div>
        </div>
      )}
    </UiCustomiserContext.Provider>
  );
}

export function useUiCustomiser(): UiCustomiserContextValue {
  const ctx = useContext(UiCustomiserContext);
  if (!ctx) {
    throw new Error('useUiCustomiser must be used inside UiCustomiserProvider');
  }
  return ctx;
}

export function EditableUiBlock({
  id,
  defaultTitle,
  defaultSubtitle = '',
  className = '',
  children,
}: {
  id: string;
  defaultTitle: string;
  defaultSubtitle?: string;
  className?: string;
  children:
    | React.ReactNode
    | ((resolved: { title: string; subtitle: string; editMode: boolean }) => React.ReactNode);
}) {
  const {
    editMode,
    isBlockHidden,
    getBlockTitle,
    getBlockSubtitle,
    toggleBlockHidden,
    setBlockText,
  } = useUiCustomiser();
  const [editing, setEditing] = useState(false);
  const title = getBlockTitle(id, defaultTitle);
  const subtitle = getBlockSubtitle(id, defaultSubtitle);
  const hidden = isBlockHidden(id);

  const [draftTitle, setDraftTitle] = useState(title);
  const [draftSub, setDraftSub] = useState(subtitle);

  useEffect(() => {
    setDraftTitle(title);
    setDraftSub(subtitle);
  }, [title, subtitle]);

  if (hidden && !editMode) return null;

  if (hidden && editMode) {
    return (
      <div
        data-editable-block={id}
        className={`rounded-xl border border-dashed border-[#D7B158] bg-[#FAF5E8]/70 dark:bg-[#070E1A]/60 px-3.5 py-2 flex items-center justify-between gap-2 text-xs ${className}`}
      >
        <span className="text-[var(--bwos-muted,#5E6B7B)] line-through truncate">
          Hidden UI Block: <strong>{title}</strong>
        </span>
        <button
          type="button"
          onClick={() => toggleBlockHidden(id)}
          className="px-2.5 py-1 rounded-lg bg-[#0E6954] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Eye className="w-3 h-3" /> Unhide
        </button>
      </div>
    );
  }

  const content = typeof children === 'function' ? children({ title, subtitle, editMode }) : children;

  if (!editMode) {
    return <div className={className}>{content}</div>;
  }

  return (
    <div
      data-editable-block={id}
      className={`relative rounded-2xl border-2 border-dashed border-[#D7B158]/80 p-1 transition-all ${className}`}
    >
      {/* Floating champagne-gold control chip */}
      <div className="absolute -top-3 right-2.5 z-20 flex items-center gap-1 rounded-full bg-[#070E1A] text-[#ECD9A2] border border-[#D7B158] px-2 py-0.5 text-[10px] font-bold shadow-md">
        <span className="max-w-[130px] truncate">{title}</span>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setEditing((v) => !v);
          }}
          title={`Edit label for ${title}`}
          className="p-0.5 rounded hover:bg-white/15 cursor-pointer"
        >
          <Edit3 className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleBlockHidden(id);
          }}
          title={`Hide ${title}`}
          className="p-0.5 rounded hover:bg-rose-500/30 text-rose-300 cursor-pointer"
        >
          <EyeOff className="w-3 h-3" />
        </button>
      </div>

      {editing && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mb-2 mt-2 mx-1 p-2.5 rounded-xl bg-[#FAF5E8] border border-[#D7B158] text-[#070E1A] text-xs space-y-2"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#5B4D2A] mb-0.5">
                Custom Heading / Label
              </label>
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg bg-white border border-[#D7B158]/60 text-xs font-semibold"
              />
            </div>
            {defaultSubtitle !== undefined && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#5B4D2A] mb-0.5">
                  Custom Subtitle / Hint
                </label>
                <input
                  value={draftSub}
                  onChange={(e) => setDraftSub(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-[#D7B158]/60 text-xs"
                />
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-7 px-2.5 rounded-lg bg-white border border-black/15 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" /> Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setBlockText(id, draftTitle, draftSub);
                setEditing(false);
              }}
              className="h-7 px-3 rounded-lg bg-[#0E6954] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3 h-3" /> Apply
            </button>
          </div>
        </div>
      )}

      {content}
    </div>
  );
}
