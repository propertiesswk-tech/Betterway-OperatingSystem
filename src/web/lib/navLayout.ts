import { apiGet, apiPut } from './api';

export interface NavLayoutConfig {
  pinnedIds: string[];
  hiddenIds: string[];
  collapsedSections: string[];
  compactSidebar: boolean;
}

const STORAGE_KEY = 'bwos_nav_layout_v1';
export const NAV_LAYOUT_EVENT = 'bwos:nav-layout-changed';

const DEFAULT_LAYOUT: NavLayoutConfig = {
  pinnedIds: [
    'home',
    'advisor-desk',
    'mortgage-desk',
    'coordinator',
    'pipeline',
    'calculators',
    'academy',
    'studio',
  ],
  hiddenIds: [],
  collapsedSections: [],
  compactSidebar: false,
};

export function readNavLayout(): NavLayoutConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LAYOUT };
    const parsed = JSON.parse(raw) as Partial<NavLayoutConfig>;
    return {
      pinnedIds: Array.isArray(parsed.pinnedIds) ? parsed.pinnedIds : [...DEFAULT_LAYOUT.pinnedIds],
      hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds : [],
      collapsedSections: Array.isArray(parsed.collapsedSections) ? parsed.collapsedSections : [],
      compactSidebar: Boolean(parsed.compactSidebar),
    };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function writeNavLayout(next: NavLayoutConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NAV_LAYOUT_EVENT, { detail: next }));
  }
}

export function togglePinnedApp(appId: string): NavLayoutConfig {
  const cur = readNavLayout();
  const exists = cur.pinnedIds.includes(appId);
  const next: NavLayoutConfig = {
    ...cur,
    pinnedIds: exists ? cur.pinnedIds.filter((id) => id !== appId) : [...cur.pinnedIds, appId],
  };
  writeNavLayout(next);
  return next;
}

export function toggleHiddenApp(appId: string): NavLayoutConfig {
  const cur = readNavLayout();
  const exists = cur.hiddenIds.includes(appId);
  const next: NavLayoutConfig = {
    ...cur,
    hiddenIds: exists ? cur.hiddenIds.filter((id) => id !== appId) : [...cur.hiddenIds, appId],
  };
  writeNavLayout(next);
  return next;
}

export async function syncNavLayoutFromServer(): Promise<NavLayoutConfig> {
  try {
    const res = await apiGet<{ ok?: boolean; layout?: Partial<NavLayoutConfig> }>('/api/layout');
    if (res?.layout) {
      const merged: NavLayoutConfig = {
        ...DEFAULT_LAYOUT,
        ...readNavLayout(),
        ...res.layout,
      };
      writeNavLayout(merged);
      return merged;
    }
  } catch {
    // fallback to local layout
  }
  return readNavLayout();
}

export async function saveNavLayoutToServer(layout: NavLayoutConfig): Promise<void> {
  writeNavLayout(layout);
  try {
    await apiPut('/api/layout', { layout });
  } catch {
    // keep local layout even if offline
  }
}
