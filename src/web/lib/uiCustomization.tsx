import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiPut } from './api';

export type ThemeMode = 'light' | 'dark';
export type DensityMode = 'comfortable' | 'compact';

export interface UiPreferences {
  theme: ThemeMode;
  density: DensityMode;
  sidebarCollapsed: boolean;
  showClock: boolean;
  showWorkflowRibbon: boolean;
  blindModeDefault: boolean;
  fontScale: 'normal' | 'large';
  uppercaseHeadings: boolean;
  hideWatermark: boolean;
  hiddenCards: string[];
  accentPreset: 'sovereign-difc' | 'emerald-clean' | 'midnight-executive';
}

const UI_PREFS_KEY = 'bwos_ui_prefs_v1';

export const DEFAULT_UI_PREFS: UiPreferences = {
  theme: 'light',
  density: 'comfortable',
  sidebarCollapsed: false,
  showClock: true,
  showWorkflowRibbon: true,
  blindModeDefault: false,
  fontScale: 'normal',
  uppercaseHeadings: false,
  hideWatermark: false,
  hiddenCards: [],
  accentPreset: 'sovereign-difc',
};

function loadStoredPrefs(): UiPreferences {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return { ...DEFAULT_UI_PREFS };
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      ...DEFAULT_UI_PREFS,
      ...parsed,
      hiddenCards: Array.isArray(parsed.hiddenCards) ? parsed.hiddenCards : [],
    };
  } catch {
    return { ...DEFAULT_UI_PREFS };
  }
}

function hasCustomOverrides(prefs: UiPreferences): boolean {
  return (
    prefs.density !== DEFAULT_UI_PREFS.density ||
    prefs.fontScale !== DEFAULT_UI_PREFS.fontScale ||
    prefs.uppercaseHeadings !== DEFAULT_UI_PREFS.uppercaseHeadings ||
    prefs.hideWatermark !== DEFAULT_UI_PREFS.hideWatermark ||
    prefs.accentPreset !== DEFAULT_UI_PREFS.accentPreset
  );
}

export function applyThemeToDocument(theme: ThemeMode, prefs?: UiPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  if (prefs) {
    root.setAttribute('data-density', prefs.density);
    root.setAttribute('data-font-scale', prefs.fontScale);
    root.setAttribute('data-accent', prefs.accentPreset);
    if (hasCustomOverrides(prefs)) {
      root.dataset.uiCustomized = '1';
      root.style.setProperty('--bwos-ui-font-size', prefs.fontScale === 'large' ? '16px' : '15px');
      root.dataset.uiUppercaseHeadings = prefs.uppercaseHeadings ? '1' : '0';
      root.dataset.uiWatermark = prefs.hideWatermark ? '0' : '1';
    } else {
      delete root.dataset.uiCustomized;
      root.style.removeProperty('--bwos-ui-font-size');
      delete root.dataset.uiUppercaseHeadings;
      delete root.dataset.uiWatermark;
    }
  }
}

interface UiCustomizationContextValue {
  prefs: UiPreferences;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  updatePrefs: (patch: Partial<UiPreferences>, persistServer?: boolean) => void;
  toggleTheme: () => void;
  toggleCardVisibility: (cardId: string) => void;
  isCardHidden: (cardId: string) => boolean;
  resetPrefs: () => void;
  hydrateFromServer: (serverPrefs: Partial<UiPreferences> | null | undefined) => void;
}

const UiCustomizationContext = createContext<UiCustomizationContextValue | null>(null);

export function UiCustomizationProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<UiPreferences>(() => {
    const initial = loadStoredPrefs();
    applyThemeToDocument(initial.theme, initial);
    return initial;
  });
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    applyThemeToDocument(prefs.theme, prefs);
    try {
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs]);

  const persistRemote = useCallback((next: UiPreferences) => {
    apiPut('/api/auth/ui-preferences', { preferences: next }).catch(() => undefined);
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<UiPreferences>, persistServer = true) => {
      setPrefs((prev) => {
        const next: UiPreferences = { ...prev, ...patch };
        if (persistServer) persistRemote(next);
        return next;
      });
    },
    [persistRemote],
  );

  const toggleTheme = useCallback(() => {
    setPrefs((prev) => {
      const nextTheme: ThemeMode = prev.theme === 'dark' ? 'light' : 'dark';
      const next: UiPreferences = { ...prev, theme: nextTheme };
      persistRemote(next);
      return next;
    });
  }, [persistRemote]);

  const toggleCardVisibility = useCallback(
    (cardId: string) => {
      setPrefs((prev) => {
        const exists = prev.hiddenCards.includes(cardId);
        const hiddenCards = exists
          ? prev.hiddenCards.filter((c) => c !== cardId)
          : [...prev.hiddenCards, cardId];
        const next: UiPreferences = { ...prev, hiddenCards };
        persistRemote(next);
        return next;
      });
    },
    [persistRemote],
  );

  const isCardHidden = useCallback((cardId: string) => prefs.hiddenCards.includes(cardId), [prefs.hiddenCards]);

  const resetPrefs = useCallback(() => {
    const next = { ...DEFAULT_UI_PREFS };
    setPrefs(next);
    persistRemote(next);
  }, [persistRemote]);

  const hydrateFromServer = useCallback((serverPrefs: Partial<UiPreferences> | null | undefined) => {
    if (!serverPrefs || typeof serverPrefs !== 'object') return;
    setPrefs((prev) => ({
      ...prev,
      ...serverPrefs,
      hiddenCards: Array.isArray(serverPrefs.hiddenCards) ? serverPrefs.hiddenCards : prev.hiddenCards,
    }));
  }, []);

  const value = useMemo<UiCustomizationContextValue>(
    () => ({
      prefs,
      drawerOpen,
      setDrawerOpen,
      updatePrefs,
      toggleTheme,
      toggleCardVisibility,
      isCardHidden,
      resetPrefs,
      hydrateFromServer,
    }),
    [prefs, drawerOpen, updatePrefs, toggleTheme, toggleCardVisibility, isCardHidden, resetPrefs, hydrateFromServer],
  );

  return <UiCustomizationContext.Provider value={value}>{children}</UiCustomizationContext.Provider>;
}

export function useUiCustomization(): UiCustomizationContextValue {
  const ctx = useContext(UiCustomizationContext);
  if (!ctx) {
    throw new Error('useUiCustomization must be used inside UiCustomizationProvider');
  }
  return ctx;
}
