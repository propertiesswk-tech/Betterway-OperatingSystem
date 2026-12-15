/**
 * Sovereign DIFC Palette for Betterway Inside:
 * Locked corporate light theme matching Betterway OS v5 (#F1EFE9 alabaster canvas,
 * #FFFFFF crisp cards, #070E1A Sovereign Midnight ink, #0E6954 Sovereign Emerald brand,
 * #D7B158 Champagne Gold highlights).
 */
export const Brand = {
  alabaster: '#F1EFE9',
  white: '#FFFFFF',
  midnight: '#070E1A',
  emerald: '#0E6954',
  emeraldDeep: '#0A5140',
  gold: '#D7B158',
  goldSoft: '#FAF3E1',
} as const;

const light = {
  scheme: 'light' as 'light' | 'dark',
  bg: '#F1EFE9',
  surface: '#FFFFFF',
  surfaceAlt: '#E7E4DC',
  border: '#DCD7CB',
  text: '#070E1A',
  textMuted: '#475569',
  textFaint: '#737D8C',
  brand: '#0E6954',
  brandSoft: '#E3F2EE',
  onBrand: '#FFFFFF',
  accent: '#D7B158',
  accentInk: '#8A6B1F',
  panel: '#070E1A',
  header: '#FFFFFF',
  onHeader: '#070E1A',
  onHeaderMuted: '#475569',
  headerButton: '#F1EFE9',
  headerButtonPressed: '#E2DDD1',
  bubbleOut: '#0E6954',
  bubbleOutText: '#FFFFFF',
  bubbleIn: '#FFFFFF',
  bubbleInText: '#070E1A',
  chatBg: '#EAE6DD',
  success: '#0E6954',
  warning: '#B45309',
  danger: '#DC2626',
  whatsapp: '#15803D',
};

const dark: typeof light = {
  scheme: 'dark',
  bg: '#070E1A',
  surface: '#0C1524',
  surfaceAlt: '#132036',
  border: '#1F304D',
  text: '#F5F3EE',
  textMuted: '#A7B4C7',
  textFaint: '#73849C',
  brand: '#179373',
  brandSoft: '#10342B',
  onBrand: '#070E1A',
  accent: '#D7B158',
  accentInk: '#E8CC82',
  panel: '#050A14',
  header: '#0C1524',
  onHeader: '#FFFFFF',
  onHeaderMuted: '#A7B4C7',
  headerButton: 'rgba(255,255,255,0.08)',
  headerButtonPressed: 'rgba(255,255,255,0.18)',
  bubbleOut: '#0E6954',
  bubbleOutText: '#FFFFFF',
  bubbleIn: '#132036',
  bubbleInText: '#F5F3EE',
  chatBg: '#091221',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  whatsapp: '#22C55E',
};

export type Theme = typeof light;

/** Dark palette retained for future parity; Betterway Inside ships locked in Sovereign DIFC light mode. */
export const darkTheme = dark;

export function useTheme(): Theme {
  return light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;

export const FONT_FILES = {
  PlusJakartaSans_400Regular: require('@/../assets/fonts/PlusJakartaSans_400Regular.ttf'),
  PlusJakartaSans_500Medium: require('@/../assets/fonts/PlusJakartaSans_500Medium.ttf'),
  PlusJakartaSans_600SemiBold: require('@/../assets/fonts/PlusJakartaSans_600SemiBold.ttf'),
  PlusJakartaSans_700Bold: require('@/../assets/fonts/PlusJakartaSans_700Bold.ttf'),
  PlusJakartaSans_800ExtraBold: require('@/../assets/fonts/PlusJakartaSans_800ExtraBold.ttf'),
};

export const font = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  heavy: 'PlusJakartaSans_800ExtraBold',
} as const;
