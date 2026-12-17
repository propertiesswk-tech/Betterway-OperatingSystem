import { useMemo } from 'react';

import { DEFAULT_OWNER_UI_CONFIG, useOwnerConfig } from '@/lib/owner-config';

// Locked Sovereign DIFC Corporate Palette — Midnight Navy, Sovereign Emerald, Warm Alabaster & Champagne Gold.
export const Brand = {
  navy: '#070E1A',
  navySurface: '#0F3F32',
  teal: '#0E6954',
  emerald: '#179373',
  emeraldBright: '#1BA37E',
  emeraldDeep: '#094A3B',
  mint: '#8ADBC4',
  gold: '#D7B158',
  goldGleam: '#E9D7A3',
  goldDeep: '#8A6518',
  alabaster: '#F1EFE9',
  mistStart: '#DFEFEA',
  mistMid: '#EDF5F2',
  mistEnd: '#F7F6F1',
  cardBorder: '#E6EBE8',
};

function isDarkHex(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

// High-contrast Sovereign DIFC light corporate surfaces.
const light = {
  scheme: 'light' as 'light' | 'dark',
  bg: '#F1EFE9',
  surface: '#FFFFFF',
  surfaceAlt: '#ECE9E1',
  border: '#E2E7E4',
  text: '#070E1A',
  textMuted: '#47534F',
  textFaint: '#5F6B66',
  primary: '#070E1A',
  primaryText: '#FFFFFF',
  brand: '#0E6954',
  accent: '#8A6518',
  gold: '#D7B158',
  success: '#0E6954',
  warning: '#9A5B08',
  danger: '#B91C1C',
  alertAccent: '#E11D48',
  alertBg: '#FFF1F2',
  alertBorder: '#FDA4AF',
  info: '#0E6954',
  hero: '#070E1A',
  heroText: '#FFFFFF',
  heroMuted: '#C8D3CF',
  cardRadius: 22,
};

const dark: typeof light = {
  scheme: 'dark',
  bg: '#070E1A',
  surface: '#0C1524',
  surfaceAlt: '#132033',
  border: '#243247',
  text: '#FFFFFF',
  textMuted: '#B5C0BC',
  textFaint: '#8E9A95',
  primary: '#FFFFFF',
  primaryText: '#070E1A',
  brand: '#179373',
  accent: Brand.goldGleam,
  gold: Brand.goldGleam,
  success: '#5FD3AB',
  warning: '#F5B041',
  danger: '#F87171',
  alertAccent: '#F43F5E',
  alertBg: '#2B0B17',
  alertBorder: '#BE123C',
  info: '#5FD3AB',
  hero: '#070E1A',
  heroText: '#FFFFFF',
  heroMuted: '#B5C0BC',
  cardRadius: 22,
};

export type Theme = typeof light;

/**
 * Betterway OS Mobile always uses the locked Sovereign DIFC light corporate look,
 * regardless of the handset's system dark-mode setting, so every screen stays consistent
 * across Android devices and mirrors Betterway OS Web and Betterway Inside.
 */
export function useTheme(): Theme {
  const scheme = 'light' as Theme['scheme'];
  const { config } = useOwnerConfig();

  return useMemo(() => {
    const base = scheme === 'dark' ? dark : light;
    const ownerHero =
      config.heroBgColor && config.heroBgColor !== DEFAULT_OWNER_UI_CONFIG.heroBgColor && isDarkHex(config.heroBgColor);
    const ownerRadius = config.cardRadiusPx && config.cardRadiusPx !== DEFAULT_OWNER_UI_CONFIG.cardRadiusPx;
    return {
      ...base,
      brand: config.highlightColor || base.brand,
      hero: ownerHero ? config.heroBgColor : base.hero,
      gold: config.goldColor || base.gold,
      cardRadius: ownerRadius ? config.cardRadiusPx : base.cardRadius,
    };
  }, [scheme, config]);
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;
export const radius = { sm: 8, md: 12, lg: 22, xl: 26, pill: 999 } as const;

/** Plus Jakarta Sans, the Betterway OS UI font, one family per weight. */
export const FONT_FILES = {
  PlusJakartaSans_400Regular: require('@/../assets/fonts/PlusJakartaSans_400Regular.ttf'),
  PlusJakartaSans_500Medium: require('@/../assets/fonts/PlusJakartaSans_500Medium.ttf'),
  PlusJakartaSans_600SemiBold: require('@/../assets/fonts/PlusJakartaSans_600SemiBold.ttf'),
  PlusJakartaSans_700Bold: require('@/../assets/fonts/PlusJakartaSans_700Bold.ttf'),
  PlusJakartaSans_800ExtraBold: require('@/../assets/fonts/PlusJakartaSans_800ExtraBold.ttf'),
};

export function fontFor(weight: string | number | undefined): string {
  const w = Number(weight ?? 400) || 400;
  if (w >= 800) return 'PlusJakartaSans_800ExtraBold';
  if (w >= 700) return 'PlusJakartaSans_700Bold';
  if (w >= 600) return 'PlusJakartaSans_600SemiBold';
  if (w >= 500) return 'PlusJakartaSans_500Medium';
  return 'PlusJakartaSans_400Regular';
}
