import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api } from './api';
import { useAuth } from './auth';
import { onLive } from './live';
import { secure } from './secure';

const K_OWNER_UI = 'bw.owner.uiConfig';
const HEX6 = /^#[0-9a-f]{6}$/i;

export interface OwnerUiConfig {
  bgColor: string;
  cardBgColor: string;
  heroBgColor: string;
  highlightColor: string;
  goldColor: string;
  cardRadiusPx: number;
  hiddenNav: string[];
}

export const DEFAULT_OWNER_UI_CONFIG: OwnerUiConfig = {
  bgColor: '#f1efe9',
  cardBgColor: '#ffffff',
  heroBgColor: '#070e1a',
  highlightColor: '#0e6954',
  goldColor: '#d7b158',
  cardRadiusPx: 18,
  hiddenNav: [],
};

function sanitizeOwnerUi(raw: unknown): OwnerUiConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_OWNER_UI_CONFIG;
  const o = raw as Record<string, unknown>;
  const hex = (v: unknown, fb: string) => (typeof v === 'string' && HEX6.test(v.trim()) ? v.trim() : fb);
  const r = Number(o.cardRadiusPx);
  const hiddenNav = Array.isArray(o.hiddenNav)
    ? Array.from(new Set(o.hiddenNav.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120)))
    : [];
  return {
    bgColor: hex(o.bgColor, DEFAULT_OWNER_UI_CONFIG.bgColor),
    cardBgColor: hex(o.cardBgColor, DEFAULT_OWNER_UI_CONFIG.cardBgColor),
    heroBgColor: hex(o.heroBgColor, DEFAULT_OWNER_UI_CONFIG.heroBgColor),
    highlightColor: hex(o.highlightColor, DEFAULT_OWNER_UI_CONFIG.highlightColor),
    goldColor: hex(o.goldColor, DEFAULT_OWNER_UI_CONFIG.goldColor),
    cardRadiusPx: Number.isFinite(r) ? Math.max(10, Math.min(28, Math.round(r))) : DEFAULT_OWNER_UI_CONFIG.cardRadiusPx,
    hiddenNav,
  };
}

interface OwnerConfigContextValue {
  config: OwnerUiConfig;
  refreshConfig: () => Promise<void>;
  /** Hard-enforces Owner hiddenNav locks for all non-Owner staff across mobile tabs & screens. */
  isNavHidden: (keys: string | string[]) => boolean;
}

const OwnerConfigContext = createContext<OwnerConfigContextValue>({
  config: DEFAULT_OWNER_UI_CONFIG,
  refreshConfig: async () => {},
  isNavHidden: () => false,
});

export function OwnerConfigProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const [config, setConfig] = useState<OwnerUiConfig>(DEFAULT_OWNER_UI_CONFIG);

  const refreshConfig = useCallback(async () => {
    if (status !== 'signedIn') return;
    try {
      const res = await api<{ config?: unknown }>('/office/ui-config');
      if (res?.config) {
        const clean = sanitizeOwnerUi(res.config);
        setConfig(clean);
        await secure.set(K_OWNER_UI, JSON.stringify(clean)).catch(() => {});
      }
    } catch {
      /* offline — keep cached owner config */
    }
  }, [status]);

  // Restore cached Owner config immediately on boot, then sync live from server when signed in.
  useEffect(() => {
    secure
      .get(K_OWNER_UI)
      .then((raw) => {
        if (raw) setConfig(sanitizeOwnerUi(JSON.parse(raw)));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status !== 'signedIn') return;
    let cancelled = false;
    api<{ config?: unknown }>('/office/ui-config')
      .then((res) => {
        if (cancelled || !res?.config) return;
        const clean = sanitizeOwnerUi(res.config);
        setConfig(clean);
        void secure.set(K_OWNER_UI, JSON.stringify(clean)).catch(() => {});
      })
      .catch(() => {
        /* offline — keep cached owner config */
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  // Re-sync Owner workspace settings whenever the app returns to foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && status === 'signedIn') void refreshConfig();
    });
    return () => sub.remove();
  }, [status, refreshConfig]);

  // A desk hidden or shown under Change the Layout changes the tabs at once.
  useEffect(
    () =>
      onLive((e) => {
        if (e.event === 'data' && e.areas?.split(',').some((a) => a === 'settings' || a === '*')) void refreshConfig();
      }),
    [refreshConfig],
  );

  const isNavHidden = useCallback(
    (keys: string | string[]) => {
      if (user?.isOwner) return false;
      const list = Array.isArray(keys) ? keys : [keys];
      return list.some((k) => config.hiddenNav.includes(k));
    },
    [user?.isOwner, config.hiddenNav],
  );

  const value = useMemo(
    () => ({ config, refreshConfig, isNavHidden }),
    [config, refreshConfig, isNavHidden],
  );

  return <OwnerConfigContext.Provider value={value}>{children}</OwnerConfigContext.Provider>;
}

export function useOwnerConfig(): OwnerConfigContextValue {
  return useContext(OwnerConfigContext);
}
