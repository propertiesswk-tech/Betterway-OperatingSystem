'use client';

import {
  BETTERWAY_OS_LOCKED_BASELINE,
  BETTERWAY_SOVEREIGN_TOKENS,
  LOCKED_BASE_VERSION,
  UI_BASELINE_LOCKED,
  canCustomiseUiRole,
} from '@/lib/domain/brand-baseline';
import type {
  BadgeStyleId,
  ButtonShapeId,
  ButtonStyleId,
  CanvasPatternId,
  CardBlurId,
  CardBorderStyleId,
  CardHoverId,
  CardShadowId,
  CardStyleId,
  DensityId,
  FontFamilyId,
  FontStyleId,
  HighlightStyleId,
  InputStyleId,
  KpiTemplateId,
  LetterSpacingId,
  LineHeightId,
  MotionSpeedId,
  NumericStyleId,
  SidebarStyleId,
  SidebarWidthId,
  StickyPinId,
  StickyThemeId,
  TableStyleId,
  TopbarStyleId,
} from '@/lib/office/owner-config';

import { relativeLuminance } from '@/lib/color-contrast';
export { BETTERWAY_OS_LOCKED_BASELINE, LOCKED_BASE_VERSION, UI_BASELINE_LOCKED, canCustomiseUiRole };

export type FontFamilyChoice = FontFamilyId;
export type FontStyleChoice = FontStyleId;
export type HighlightStyleChoice = HighlightStyleId;
export type DensityChoice = DensityId;
export type DockModeChoice = 'floating' | 'hidden';

export interface PinnedShortcutItem {
  id: string;
  label: string;
  href: string;
  accent?: 'emerald' | 'gold' | 'navy';
}

export interface UiCustomConfig {
  presetId: string;
  // 14 Granular Live Colour Tokens
  bgColor: string;
  useCustomBgSolid: boolean;
  cardBgColor: string;
  heroBgColor: string;
  sidebarBgColor: string;
  topbarBgColor: string;
  textColor: string;
  mutedColor: string;
  highlightColor: string;
  goldColor: string;
  borderColor: string;
  buttonBgColor: string;
  buttonTextColor: string;
  tableHeaderBgColor: string;
  inputBgColor: string;
  // 21st.dev Canvas Pattern & Ambient
  canvasPattern: CanvasPatternId;
  ambientMotion?: boolean;
  cardMotionEnabled?: boolean;
  showLiveWorkspacePopup?: boolean;
  // Typography (18 body + 18 heading stacks)
  fontFamily: FontFamilyChoice;
  headingFontFamily: FontFamilyChoice;
  fontSizePct: number; // 85 .. 125
  headingWeight: number; // 500 .. 900
  bodyWeight: number; // 400 .. 600
  fontStyle: FontStyleChoice;
  letterSpacing: LetterSpacingId;
  lineHeight: LineHeightId;
  numericStyle: NumericStyleId;
  // Cards & 21st.dev Containers
  cardStyle: CardStyleId;
  cardRadiusPx: number; // 0 .. 32
  cardBorderWidthPx: number; // 0 .. 3
  cardBorderStyle: CardBorderStyleId;
  cardShadow: CardShadowId;
  cardBlur: CardBlurId;
  cardHoverEffect: CardHoverId;
  density: DensityChoice;
  // Buttons, Inputs, Tables & Badges
  buttonStyle: ButtonStyleId;
  buttonShape: ButtonShapeId;
  inputStyle: InputStyleId;
  inputRadiusPx: number;
  tableStyle: TableStyleId;
  badgeStyle: BadgeStyleId;
  // Shell, Templates & Sticky Note Global Styles
  sidebarStyle: SidebarStyleId;
  sidebarWidth: SidebarWidthId;
  topbarStyle: TopbarStyleId;
  kpiTemplate: KpiTemplateId;
  stickyTheme: StickyThemeId;
  stickyPinStyle: StickyPinId;
  // Highlights & Motion
  highlightEnabled: boolean;
  highlightStyle: HighlightStyleChoice;
  motionSpeed: MotionSpeedId;
  // Layout & Navigation
  pinnedAppKeys: string[];
  appOrder: string[];
  pinnedShortcuts: PinnedShortcutItem[];
  dockMode: DockModeChoice;
  dockPos: { x: number; y: number };
  hiddenNav: string[];
}

export const ALL_QUICK_SHORTCUTS: PinnedShortcutItem[] = [
  { id: 'sc-place', label: "Warda's / Shabib's Place", href: '/os/place', accent: 'gold' },
  { id: 'sc-corner', label: "Warda's / Shabib's Corner", href: '/os/corner', accent: 'navy' },
  { id: 'sc-proposal', label: '3-Bank Proposal Maker', href: '/os/mortgage-desk?tab=proposal', accent: 'emerald' },
  { id: 'sc-calcs', label: '12 UAE Calculators', href: '/os/calculators', accent: 'emerald' },
  { id: 'sc-coord', label: 'Coordinator & Logins', href: '/os/coordinator', accent: 'navy' },
  { id: 'sc-pipeline', label: '12-Step Pipeline', href: '/os/pipeline', accent: 'emerald' },
  { id: 'sc-excel', label: 'Full 15-Sheet Excel', href: '/api/v1/utilities/master-backup-excel', accent: 'gold' },
  { id: 'sc-qr', label: 'Oud Metha QR Check-In', href: '/os/employees', accent: 'navy' },
  { id: 'sc-inside', label: 'Betterway Inside', href: '/inside', accent: 'emerald' },
  { id: 'sc-meet', label: 'Video & Team Meetings', href: '/os/meetings', accent: 'emerald' },
  { id: 'sc-gps', label: 'Field GPS + SOS', href: '/os/field-gps', accent: 'emerald' },
  { id: 'sc-crm', label: 'Daily Leads (CRM)', href: '/os/crm', accent: 'navy' },
];

export const DEFAULT_APP_ORDER: string[] = [
  'place',
  'corner',
  'command-center',
  'dashboard',
  'master-log',
  'pipeline',
  'coordinator',
  'crm',
  'mortgage-desk',
  'calculators',
  'sales',
  'vault',
  'accounts',
  'compliance',
  'website-studio',
  'employees',
  'inside',
  'sip-calls',
  'field-gps',
  'ai',
  'utilities',
  'settings',
];

export const DEFAULT_UI_CONFIG: UiCustomConfig = {
  presetId: 'sovereign-difc',
  bgColor: BETTERWAY_SOVEREIGN_TOKENS.canvasAlabaster,
  useCustomBgSolid: false,
  cardBgColor: BETTERWAY_SOVEREIGN_TOKENS.cardPureWhite,
  heroBgColor: BETTERWAY_SOVEREIGN_TOKENS.midnightNavy,
  sidebarBgColor: BETTERWAY_SOVEREIGN_TOKENS.canvasPaper,
  topbarBgColor: BETTERWAY_SOVEREIGN_TOKENS.cardPureWhite,
  textColor: BETTERWAY_SOVEREIGN_TOKENS.inkPrimary,
  mutedColor: BETTERWAY_SOVEREIGN_TOKENS.inkMuted,
  highlightColor: BETTERWAY_SOVEREIGN_TOKENS.emeraldAccessible,
  goldColor: BETTERWAY_SOVEREIGN_TOKENS.sovereignGold,
  borderColor: BETTERWAY_SOVEREIGN_TOKENS.hairlineLight,
  buttonBgColor: BETTERWAY_SOVEREIGN_TOKENS.midnightNavy,
  buttonTextColor: '#ffffff',
  tableHeaderBgColor: BETTERWAY_SOVEREIGN_TOKENS.stoneSurface,
  inputBgColor: '#ffffff',
  canvasPattern: 'none',
  ambientMotion: true,
  cardMotionEnabled: false,
  showLiveWorkspacePopup: false,
  fontFamily: 'plex',
  headingFontFamily: 'switzer',
  fontSizePct: 100,
  headingWeight: 700,
  bodyWeight: 400,
  fontStyle: 'normal',
  letterSpacing: 'normal',
  lineHeight: 'normal',
  numericStyle: 'tabular-mono',
  cardStyle: 'sovereign-clean',
  cardRadiusPx: 18,
  cardBorderWidthPx: 1,
  cardBorderStyle: 'solid',
  cardShadow: 'medium',
  cardBlur: 'none',
  cardHoverEffect: 'none',
  density: 'balanced',
  buttonStyle: 'solid-matte',
  buttonShape: 'rounded',
  inputStyle: 'crisp-white',
  inputRadiusPx: 10,
  tableStyle: 'banking-clean',
  badgeStyle: 'soft-pill',
  sidebarStyle: 'alabaster-rail',
  sidebarWidth: 'standard',
  topbarStyle: 'clean-white',
  kpiTemplate: 'sovereign-4-tint',
  stickyTheme: 'classic-postit',
  stickyPinStyle: 'tilted-tape',
  highlightEnabled: false,
  highlightStyle: 'gold-ring',
  motionSpeed: 'snappy',
  pinnedAppKeys: ['place', 'corner', 'mortgage-desk', 'coordinator'],
  appOrder: DEFAULT_APP_ORDER,
  pinnedShortcuts: [
    ALL_QUICK_SHORTCUTS.find((s) => s.id === 'sc-proposal')!,
    ALL_QUICK_SHORTCUTS.find((s) => s.id === 'sc-pipeline')!,
    ALL_QUICK_SHORTCUTS.find((s) => s.id === 'sc-coord')!,
    ALL_QUICK_SHORTCUTS.find((s) => s.id === 'sc-excel')!,
  ],
  dockMode: 'hidden',
  dockPos: { x: 24, y: 82 },
  hiddenNav: [],
};

export interface UiPreset {
  id: string;
  name: string;
  category: 'Sovereign' | '21st.dev' | 'Private Bank' | 'Executive Dark' | 'Editorial Light';
  swatch: [string, string, string];
  patch: Partial<UiCustomConfig>;
}

/** 24 Curated World-Class Theme Presets (Sovereign DIFC, 21st.dev Glass/Bento/Spotlight, Private Banking & Dark Vault). */
const ALL_UI_PRESETS: UiPreset[] = [
  {
    id: 'sovereign-difc',
    name: 'Sovereign DIFC (Default)',
    category: 'Sovereign',
    swatch: ['#f1efe9', '#070e1a', '#d7b158'],
    patch: {
      bgColor: '#f1efe9', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#070e1a',
      sidebarBgColor: '#fbfaf7', topbarBgColor: '#ffffff', textColor: '#0b1320', mutedColor: '#516075',
      highlightColor: '#0e6954', goldColor: '#d7b158', borderColor: '#dedad0', buttonBgColor: '#070e1a',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#f7f8fa', inputBgColor: '#ffffff',
      canvasPattern: 'none', cardStyle: 'sovereign-clean', cardRadiusPx: 18, cardHoverEffect: 'none',
      cardMotionEnabled: false, buttonStyle: 'solid-matte',
      sidebarStyle: 'alabaster-rail', topbarStyle: 'clean-white', kpiTemplate: 'sovereign-4-tint',
    },
  },
  {
    id: '21st-bento-ivory',
    name: '21st.dev Bento Ivory',
    category: '21st.dev',
    swatch: ['#f7f7f5', '#111827', '#0e6954'],
    patch: {
      bgColor: '#f7f7f5', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#111827',
      sidebarBgColor: '#ffffff', topbarBgColor: '#ffffff', textColor: '#0f172a', mutedColor: '#64748b',
      highlightColor: '#0e6954', goldColor: '#c9a244', borderColor: '#e5e7eb', buttonBgColor: '#111827',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#f8fafc', inputBgColor: '#ffffff',
      canvasPattern: 'dot-grid', cardStyle: '21st-bento-elevated', cardRadiusPx: 22, cardShadow: 'elevated',
      cardHoverEffect: 'lift-4px', buttonStyle: '21st-shimmer-beam', buttonShape: 'pill', kpiTemplate: '21st-bento-gradient',
    },
  },
  {
    id: '21st-spotlight-glass',
    name: '21st.dev Spotlight Glass',
    category: '21st.dev',
    swatch: ['#eef2f6', '#0c1524', '#179373'],
    patch: {
      bgColor: '#eef2f6', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#0c1524',
      sidebarBgColor: '#f8fafc', topbarBgColor: '#ffffff', textColor: '#0f172a', mutedColor: '#475569',
      highlightColor: '#179373', goldColor: '#c59b38', borderColor: '#cbd5e1', buttonBgColor: '#0c1524',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#f1f5f9', inputBgColor: '#ffffff',
      canvasPattern: 'top-spotlight', cardStyle: '21st-spotlight-border', cardBlur: 'md', cardRadiusPx: 20,
      cardHoverEffect: '21st-glow-rim', buttonStyle: '21st-gradient-border', topbarStyle: '21st-frosted-blur',
      highlightEnabled: true, highlightStyle: '21st-border-beam',
    },
  },
  {
    id: '21st-linear-slate',
    name: '21st.dev Linear Graphite',
    category: '21st.dev',
    swatch: ['#0b0d12', '#141821', '#d7b158'],
    patch: {
      bgColor: '#0b0d12', useCustomBgSolid: true, cardBgColor: '#131722', heroBgColor: '#07090e',
      sidebarBgColor: '#0e1118', topbarBgColor: '#0e1118', textColor: '#f1f5f9', mutedColor: '#94a3b8',
      highlightColor: '#179373', goldColor: '#d7b158', borderColor: '#222938', buttonBgColor: '#179373',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#181e2c', inputBgColor: '#0f131d',
      canvasPattern: 'architect-grid', cardStyle: '21st-shimmer-top', cardRadiusPx: 16, cardShadow: '21st-layered-glow',
      buttonStyle: '21st-shimmer-beam', sidebarStyle: 'midnight-navy', topbarStyle: 'midnight-navy',
      kpiTemplate: 'midnight-executive',
    },
  },
  {
    id: '21st-vercel-mono',
    name: '21st.dev Swiss Monochrome',
    category: '21st.dev',
    swatch: ['#fafafa', '#09090b', '#18181b'],
    patch: {
      bgColor: '#fafafa', useCustomBgSolid: true, cardBgColor: '#ffffff', heroBgColor: '#09090b',
      sidebarBgColor: '#ffffff', topbarBgColor: '#ffffff', textColor: '#09090b', mutedColor: '#71717a',
      highlightColor: '#18181b', goldColor: '#a17a26', borderColor: '#e4e4e7', buttonBgColor: '#09090b',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#f4f4f5', inputBgColor: '#ffffff',
      canvasPattern: 'dot-grid', cardStyle: 'swiss-hairline', cardRadiusPx: 12, cardShadow: 'none',
      buttonStyle: 'outline-crisp', buttonShape: 'rounded', kpiTemplate: 'pure-white-minimal',
    },
  },
  {
    id: '21st-aurora-emerald',
    name: '21st.dev Emerald Mesh',
    category: '21st.dev',
    swatch: ['#edf7f4', '#07382f', '#0e6954'],
    patch: {
      bgColor: '#edf7f4', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#07382f',
      sidebarBgColor: '#f5fbf9', topbarBgColor: '#ffffff', textColor: '#08261f', mutedColor: '#48685f',
      highlightColor: '#0e6954', goldColor: '#c69f42', borderColor: '#cce2da', buttonBgColor: '#0e6954',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#e8f4f0', inputBgColor: '#ffffff',
      canvasPattern: 'mesh-silk', cardStyle: '21st-glass-frost', cardBlur: 'md', cardRadiusPx: 22,
      buttonStyle: '21st-magnetic-pill', buttonShape: 'pill', highlightEnabled: true, highlightStyle: '21st-aurora-top',
    },
  },
  {
    id: 'editorial-alabaster',
    name: 'Editorial Alabaster',
    category: 'Sovereign',
    swatch: ['#fbfaf7', '#021125', '#0e6954'],
    patch: {
      bgColor: '#fbfaf7', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#021125',
      sidebarBgColor: '#f4f2ec', topbarBgColor: '#ffffff', textColor: '#0b1320', mutedColor: '#516075',
      highlightColor: '#0e6954', goldColor: '#d7b04e', borderColor: '#dedad0', buttonBgColor: '#021125',
      buttonTextColor: '#ffffff', cardStyle: 'sovereign-clean', cardRadiusPx: 18,
    },
  },
  {
    id: 'difc-stone-navy',
    name: 'DIFC Stone & Navy',
    category: 'Sovereign',
    swatch: ['#f7f8fa', '#0c1524', '#8a6518'],
    patch: {
      bgColor: '#f7f8fa', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#0c1524',
      sidebarBgColor: '#0c1524', topbarBgColor: '#ffffff', textColor: '#0b1320', mutedColor: '#516075',
      highlightColor: '#0e6954', goldColor: '#8a6518', borderColor: '#e2e6ec', buttonBgColor: '#0c1524',
      buttonTextColor: '#ffffff', sidebarStyle: 'midnight-navy', topbarStyle: 'gold-accent-line',
    },
  },
  {
    id: 'paper-white-swiss',
    name: 'Swiss Paper White',
    category: 'Editorial Light',
    swatch: ['#ffffff', '#070e1a', '#0e6954'],
    patch: {
      bgColor: '#ffffff', useCustomBgSolid: true, cardBgColor: '#ffffff', heroBgColor: '#070e1a',
      sidebarBgColor: '#f9fafb', topbarBgColor: '#ffffff', textColor: '#0b1320', mutedColor: '#525f72',
      highlightColor: '#0e6954', goldColor: '#8a6518', borderColor: '#e3e6ea', buttonBgColor: '#070e1a',
      buttonTextColor: '#ffffff', cardStyle: 'swiss-hairline', cardRadiusPx: 10,
    },
  },
  {
    id: 'mayfair-limestone',
    name: 'Mayfair Limestone Gold',
    category: 'Private Bank',
    swatch: ['#f4f2ed', '#1a2130', '#8a6518'],
    patch: {
      bgColor: '#f4f2ed', useCustomBgSolid: true, cardBgColor: '#fffefb', heroBgColor: '#1a2130',
      sidebarBgColor: '#eeeae0', topbarBgColor: '#fffefb', textColor: '#1a1d24', mutedColor: '#635d52',
      highlightColor: '#8a6518', goldColor: '#c9a244', borderColor: '#dcd6c8', buttonBgColor: '#1a2130',
      buttonTextColor: '#f5e8c2', headingFontFamily: 'editorial-serif', cardStyle: 'executive-bevel',
    },
  },
  {
    id: 'midnight-sovereign',
    name: 'Midnight Sovereign Vault',
    category: 'Executive Dark',
    swatch: ['#070e1a', '#0c1524', '#d7b158'],
    patch: {
      bgColor: '#070e1a', useCustomBgSolid: true, cardBgColor: '#0c1524', heroBgColor: '#021125',
      sidebarBgColor: '#050b14', topbarBgColor: '#070e1a', textColor: '#f4f6f9', mutedColor: '#98a6bb',
      highlightColor: '#179373', goldColor: '#d7b158', borderColor: '#1d2d45', buttonBgColor: '#d7b158',
      buttonTextColor: '#070e1a', tableHeaderBgColor: '#101c2f', inputBgColor: '#0a1322',
      sidebarStyle: 'midnight-navy', topbarStyle: 'midnight-navy', kpiTemplate: 'midnight-executive',
    },
  },
  {
    id: 'burj-obsidian-gold',
    name: 'Burj Obsidian & Gold',
    category: 'Executive Dark',
    swatch: ['#090b0f', '#12151c', '#d4af37'],
    patch: {
      bgColor: '#090b0f', useCustomBgSolid: true, cardBgColor: '#12151c', heroBgColor: '#050608',
      sidebarBgColor: '#0c0e14', topbarBgColor: '#0c0e14', textColor: '#f8fafc', mutedColor: '#94a3b8',
      highlightColor: '#d4af37', goldColor: '#d4af37', borderColor: '#262b36', buttonBgColor: '#d4af37',
      buttonTextColor: '#090b0f', tableHeaderBgColor: '#171b24', inputBgColor: '#0f1218',
      canvasPattern: 'radial-aura', cardStyle: '21st-gradient-rim', sidebarStyle: 'midnight-navy', topbarStyle: 'midnight-navy',
    },
  },
  {
    id: 'emerald-private-bank',
    name: 'Emerald Private Bank',
    category: 'Private Bank',
    swatch: ['#f0f5f3', '#09382c', '#0e6954'],
    patch: {
      bgColor: '#f0f5f3', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#09382c',
      sidebarBgColor: '#09382c', topbarBgColor: '#ffffff', textColor: '#0b221c', mutedColor: '#4c6860',
      highlightColor: '#0e6954', goldColor: '#c59d40', borderColor: '#cfe0d9', buttonBgColor: '#09382c',
      buttonTextColor: '#ffffff', sidebarStyle: 'emerald-vault', kpiTemplate: 'left-accent-bar',
    },
  },
  {
    id: 'dubai-marina-dusk',
    name: 'Dubai Marina Dusk',
    category: 'Executive Dark',
    swatch: ['#0c1726', '#132338', '#38a18c'],
    patch: {
      bgColor: '#0c1726', useCustomBgSolid: true, cardBgColor: '#132338', heroBgColor: '#08101c',
      sidebarBgColor: '#0a1422', topbarBgColor: '#0d192a', textColor: '#edf2f7', mutedColor: '#93abc6',
      highlightColor: '#38a18c', goldColor: '#d7b158', borderColor: '#213654', buttonBgColor: '#38a18c',
      buttonTextColor: '#08101c', tableHeaderBgColor: '#172a42', inputBgColor: '#0e1b2d',
      canvasPattern: 'beams-subtle', cardStyle: '21st-glass-frost', sidebarStyle: 'midnight-navy', topbarStyle: 'midnight-navy',
    },
  },
  {
    id: 'abu-dhabi-pearl',
    name: 'Abu Dhabi Pearl',
    category: 'Private Bank',
    swatch: ['#f6f4ef', '#1b2a41', '#b68d32'],
    patch: {
      bgColor: '#f6f4ef', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#1b2a41',
      sidebarBgColor: '#fcfbf8', topbarBgColor: '#ffffff', textColor: '#162030', mutedColor: '#616d7e',
      highlightColor: '#1b2a41', goldColor: '#b68d32', borderColor: '#e3ded2', buttonBgColor: '#1b2a41',
      buttonTextColor: '#ffffff', kpiTemplate: 'top-gold-rule', cardStyle: 'paper-stacked',
    },
  },
  {
    id: 'nordic-frost-minimal',
    name: 'Nordic Frost Minimal',
    category: 'Editorial Light',
    swatch: ['#f1f5f9', '#1e293b', '#0f766e'],
    patch: {
      bgColor: '#f1f5f9', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#1e293b',
      sidebarBgColor: '#f8fafc', topbarBgColor: '#ffffff', textColor: '#0f172a', mutedColor: '#64748b',
      highlightColor: '#0f766e', goldColor: '#b48a34', borderColor: '#dbe2ea', buttonBgColor: '#1e293b',
      buttonTextColor: '#ffffff', canvasPattern: 'architect-grid', cardStyle: '21st-bento-elevated',
    },
  },
  {
    id: 'warm-sand-atelier',
    name: 'Warm Sand Atelier',
    category: 'Editorial Light',
    swatch: ['#f5efe6', '#2c2218', '#9b6b2f'],
    patch: {
      bgColor: '#f5efe6', useCustomBgSolid: true, cardBgColor: '#fffdf9', heroBgColor: '#2c2218',
      sidebarBgColor: '#efe7da', topbarBgColor: '#fffdf9', textColor: '#241b12', mutedColor: '#756452',
      highlightColor: '#9b6b2f', goldColor: '#c49642', borderColor: '#e2d7c6', buttonBgColor: '#2c2218',
      buttonTextColor: '#fffdf9', headingFontFamily: 'palatino', cardStyle: 'executive-bevel',
    },
  },
  {
    id: 'royal-forest-brass',
    name: 'Royal Forest & Brass',
    category: 'Private Bank',
    swatch: ['#ecefe9', '#143326', '#b88c32'],
    patch: {
      bgColor: '#ecefe9', useCustomBgSolid: false, cardBgColor: '#fafbf8', heroBgColor: '#143326',
      sidebarBgColor: '#143326', topbarBgColor: '#fafbf8', textColor: '#13241c', mutedColor: '#56685e',
      highlightColor: '#1c5d43', goldColor: '#b88c32', borderColor: '#d4dcd1', buttonBgColor: '#143326',
      buttonTextColor: '#f3e5c0', sidebarStyle: 'emerald-vault', headingFontFamily: 'serif',
    },
  },
  {
    id: 'platinum-slate-pro',
    name: 'Platinum Slate Terminal',
    category: 'Editorial Light',
    swatch: ['#eceff3', '#162032', '#1d4ed8'],
    patch: {
      bgColor: '#eceff3', useCustomBgSolid: true, cardBgColor: '#ffffff', heroBgColor: '#162032',
      sidebarBgColor: '#f7f9fc', topbarBgColor: '#ffffff', textColor: '#111827', mutedColor: '#4b5563',
      highlightColor: '#1d4ed8', goldColor: '#b58b2e', borderColor: '#d1d9e4', buttonBgColor: '#162032',
      buttonTextColor: '#ffffff', tableStyle: 'compact-terminal', density: 'compact', cardRadiusPx: 12,
    },
  },
  {
    id: 'sapphire-boardroom',
    name: 'Sapphire Boardroom',
    category: 'Private Bank',
    swatch: ['#eff3f9', '#0f2347', '#b58d34'],
    patch: {
      bgColor: '#eff3f9', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#0f2347',
      sidebarBgColor: '#0f2347', topbarBgColor: '#ffffff', textColor: '#0d1b33', mutedColor: '#4d5f7a',
      highlightColor: '#1e428a', goldColor: '#b58d34', borderColor: '#d3ddeb', buttonBgColor: '#0f2347',
      buttonTextColor: '#ffffff', sidebarStyle: 'midnight-navy', topbarStyle: 'gold-accent-line',
    },
  },
  {
    id: 'rosewood-executive',
    name: 'Rosewood & Champagne',
    category: 'Private Bank',
    swatch: ['#f7f2f0', '#2b141a', '#9c6b30'],
    patch: {
      bgColor: '#f7f2f0', useCustomBgSolid: false, cardBgColor: '#ffffff', heroBgColor: '#2b141a',
      sidebarBgColor: '#fbf7f5', topbarBgColor: '#ffffff', textColor: '#231317', mutedColor: '#6d575c',
      highlightColor: '#7c2d3f', goldColor: '#c09340', borderColor: '#e4d6d2', buttonBgColor: '#2b141a',
      buttonTextColor: '#ffffff', headingFontFamily: 'editorial-serif',
    },
  },
  {
    id: 'espresso-vault-dark',
    name: 'Espresso Private Vault',
    category: 'Executive Dark',
    swatch: ['#15110e', '#211b16', '#d4a957'],
    patch: {
      bgColor: '#15110e', useCustomBgSolid: true, cardBgColor: '#211b16', heroBgColor: '#0d0a08',
      sidebarBgColor: '#191410', topbarBgColor: '#191410', textColor: '#f5efe6', mutedColor: '#b3a392',
      highlightColor: '#d4a957', goldColor: '#d4a957', borderColor: '#362c24', buttonBgColor: '#d4a957',
      buttonTextColor: '#15110e', tableHeaderBgColor: '#2a221c', inputBgColor: '#1b1612',
      sidebarStyle: 'midnight-navy', topbarStyle: 'midnight-navy', kpiTemplate: 'midnight-executive',
    },
  },
  {
    id: 'emerald-night-21st',
    name: '21st.dev Forest Noir',
    category: 'Executive Dark',
    swatch: ['#061310', '#0c201b', '#179373'],
    patch: {
      bgColor: '#061310', useCustomBgSolid: true, cardBgColor: '#0c201b', heroBgColor: '#040d0b',
      sidebarBgColor: '#081814', topbarBgColor: '#081814', textColor: '#ecfdf5', mutedColor: '#8fb5a8',
      highlightColor: '#179373', goldColor: '#d7b158', borderColor: '#193b32', buttonBgColor: '#179373',
      buttonTextColor: '#ffffff', tableHeaderBgColor: '#102922', inputBgColor: '#091a15',
      canvasPattern: 'dot-grid', cardStyle: '21st-spotlight-border', buttonStyle: '21st-shimmer-beam',
      sidebarStyle: 'emerald-vault', topbarStyle: 'midnight-navy',
    },
  },
  {
    id: 'desert-mirage-gold',
    name: 'Desert Mirage Gold',
    category: 'Sovereign',
    swatch: ['#f3ede0', '#181c24', '#b08424'],
    patch: {
      bgColor: '#f3ede0', useCustomBgSolid: false, cardBgColor: '#fffdf7', heroBgColor: '#181c24',
      sidebarBgColor: '#faf6ec', topbarBgColor: '#fffdf7', textColor: '#1a1916', mutedColor: '#696254',
      highlightColor: '#0e6954', goldColor: '#b08424', borderColor: '#e2d7be', buttonBgColor: '#b08424',
      buttonTextColor: '#ffffff', canvasPattern: 'paper-grain', kpiTemplate: 'top-gold-rule',
    },
  },
];

/** Only light presets are offered: dark ones cannot be seen or read on bright screens and are not part of the light-only product. */
export const UI_PRESETS: UiPreset[] = ALL_UI_PRESETS.filter(
  (p) => p.category !== 'Executive Dark' && relativeLuminance(String(p.patch.bgColor ?? '#ffffff')) > 0.5,
);

export const FONT_FAMILY_OPTIONS: Array<{ id: FontFamilyChoice; label: string; sample: string; stack: string }> = [
  { id: 'jakarta', label: 'Plus Jakarta Sans (Default)', sample: 'AED 4,250,000 · Dubai Hills', stack: "'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, -apple-system, sans-serif" },
  { id: 'switzer', label: 'Switzer Swiss Neo-Grotesque', sample: 'AED 4,250,000 · DIFC Desk', stack: "'Switzer', 'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif" },
  { id: 'plex', label: 'IBM Plex Sans Corporate', sample: 'AED 4,250,000 · CBUAE 50%', stack: "'IBM Plex Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif" },
  { id: 'system', label: 'Native OS Inter / SF Pro', sample: 'AED 4,250,000 · Clean UI', stack: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
  { id: 'serif', label: 'Georgia Banking Serif', sample: 'Betterway Private Advisory', stack: "Georgia, 'Cambria', 'Times New Roman', serif" },
  { id: 'editorial-serif', label: 'Editorial Didot / Baskerville', sample: 'Sovereign Wealth & Mortgage', stack: "'Baskerville', 'Didot', 'Bodoni MT', Georgia, serif" },
  { id: 'palatino', label: 'Palatino Heritage Serif', sample: 'Executive Boardroom Ledger', stack: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif" },
  { id: 'garamond', label: 'Legal Garamond Classic', sample: 'Final Offer Letter · FOL', stack: "Garamond, 'EB Garamond', 'Hoefler Text', Georgia, serif" },
  { id: 'humanist', label: 'Optima / Gill Humanist', sample: 'Dubai Land Department', stack: "Optima, 'Candara', 'Gill Sans', 'Segoe UI', sans-serif" },
  { id: 'swiss', label: 'Helvetica Neue Institutional', sample: 'Precision Financial Grid', stack: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
  { id: 'geometric', label: 'Avenir / Century Geometric', sample: 'Modern Architecture UI', stack: "'Avenir Next', Avenir, 'Century Gothic', 'Segoe UI', sans-serif" },
  { id: 'rounded', label: 'Soft Rounded Modern', sample: 'Friendly Client Portal', stack: "ui-rounded, 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', 'Quicksand', system-ui, sans-serif" },
  { id: 'condensed', label: 'Condensed Trading Terminal', sample: 'EIBOR 4.412% · LTV 80%', stack: "'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', sans-serif" },
  { id: 'high-contrast', label: 'High-Contrast Executive', sample: 'Warda & Shabib Command', stack: "'Didot', 'Playfair Display', Georgia, serif" },
  { id: 'mono', label: 'IBM Plex Mono Ledger', sample: 'BW-LGN-2026-4101 · 3.99%', stack: "'IBM Plex Mono', ui-monospace, 'Cascadia Code', monospace" },
  { id: 'code-mono', label: 'Terminal Monospace Pro', sample: 'DBR 38.4% · PASS 25Y', stack: "ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace" },
  { id: 'arabic', label: 'IBM Plex Sans Arabic (Bilingual)', sample: 'بترواي للتمويل العقاري · Dubai', stack: "'IBM Plex Sans Arabic', 'IBM Plex Sans', system-ui, sans-serif" },
  { id: 'arabic-classic', label: 'Arabic Executive Pairing', sample: 'دبي · التمويل العقاري', stack: "'IBM Plex Sans Arabic', 'Tahoma', 'Segoe UI', sans-serif" },
];

export const CANVAS_PATTERN_OPTIONS: Array<{ id: CanvasPatternId; label: string; desc: string }> = [
  { id: 'none', label: 'Clean Solid', desc: 'Pure architectural matte surface' },
  { id: 'dot-grid', label: '21st.dev Dot Matrix', desc: 'Crisp micro-dot canvas grid' },
  { id: 'architect-grid', label: '21st.dev Blueprint Grid', desc: 'Fine 28px architectural lines' },
  { id: 'diagonal-lines', label: 'Swiss Hatch Lines', desc: '45° luxury stationery texture' },
  { id: 'radial-aura', label: '21st.dev Radial Aura', desc: 'Soft emerald & gold top bloom' },
  { id: 'top-spotlight', label: '21st.dev Top Spotlight', desc: 'Conical executive header beam' },
  { id: 'mesh-silk', label: '21st.dev Silk Mesh', desc: 'Multi-point sovereign satin' },
  { id: 'crosshatch', label: 'Private Bank Crosshatch', desc: 'Subtle engraved banknote weave' },
  { id: 'paper-grain', label: 'Editorial Paper Weave', desc: 'Warm tactile linen canvas' },
  { id: 'beams-subtle', label: '21st.dev Vertical Beams', desc: 'Architectural light shafts' },
];

export const CARD_STYLE_OPTIONS: Array<{ id: CardStyleId; label: string; badge: string }> = [
  { id: 'sovereign-clean', label: 'Sovereign DIFC Clean', badge: 'Default' },
  { id: '21st-glass-frost', label: '21st.dev Frosted Glass', badge: '21st.dev' },
  { id: '21st-bento-elevated', label: '21st.dev Bento Elevated', badge: '21st.dev' },
  { id: '21st-spotlight-border', label: '21st.dev Spotlight Rim', badge: '21st.dev' },
  { id: '21st-shimmer-top', label: '21st.dev Top Beam Rule', badge: '21st.dev' },
  { id: '21st-gradient-rim', label: '21st.dev Gold-Emerald Rim', badge: '21st.dev' },
  { id: 'swiss-hairline', label: 'Swiss Hairline Sharp', badge: 'Minimal' },
  { id: 'executive-bevel', label: 'Executive Double Bevel', badge: 'Banking' },
  { id: 'paper-stacked', label: 'Layered Paper Stack', badge: 'Editorial' },
  { id: 'minimal-flat', label: 'Flat Zero-Shadow', badge: 'Clean' },
];

export const BUTTON_STYLE_OPTIONS: Array<{ id: ButtonStyleId; label: string; tag: string }> = [
  { id: 'solid-matte', label: 'Solid Matte Banking', tag: 'Default' },
  { id: '21st-shimmer-beam', label: '21st.dev Shimmer Beam', tag: '21st.dev' },
  { id: '21st-magnetic-pill', label: '21st.dev Magnetic Pill', tag: '21st.dev' },
  { id: '21st-gradient-border', label: '21st.dev Gradient Border', tag: '21st.dev' },
  { id: 'soft-tinted', label: 'Soft Tinted Surface', tag: 'Soft' },
  { id: 'outline-crisp', label: 'Crisp Architectural Outline', tag: 'Swiss' },
  { id: 'executive-3d', label: 'Executive Tactile Press', tag: '3D' },
  { id: 'minimal-ghost', label: 'Minimal Ghost Link', tag: 'Clean' },
];

export const INPUT_STYLE_OPTIONS: Array<{ id: InputStyleId; label: string }> = [
  { id: 'crisp-white', label: 'Crisp Pure White' },
  { id: 'filled-stone', label: 'Filled Warm Stone' },
  { id: 'underline-editorial', label: 'Editorial Bottom Rule' },
  { id: 'thick-border', label: 'Bold 2px Focus Frame' },
  { id: '21st-ring-focus', label: '21st.dev Luminous Ring' },
  { id: 'pill-modern', label: 'Pill Rounded Modern' },
];

export const TABLE_STYLE_OPTIONS: Array<{ id: TableStyleId; label: string }> = [
  { id: 'banking-clean', label: 'Private Bank Clean' },
  { id: 'zebra-striped', label: 'Zebra Ledger Rows' },
  { id: 'bordered-ledger', label: 'Full Excel Cell Grid' },
  { id: 'floating-rows', label: '21st.dev Floating Rows' },
  { id: 'compact-terminal', label: 'Bloomberg Dense' },
  { id: 'executive-spacious', label: 'Executive Airy' },
];

export const BADGE_STYLE_OPTIONS: Array<{ id: BadgeStyleId; label: string }> = [
  { id: 'soft-pill', label: 'Soft Tinted Pill' },
  { id: 'solid-bold', label: 'Solid High-Contrast' },
  { id: 'outlined-dot', label: 'Outlined Status Dot' },
  { id: 'square-tag', label: 'Architectural Square' },
  { id: '21st-glass-chip', label: '21st.dev Frosted Chip' },
];

export const SIDEBAR_STYLE_OPTIONS: Array<{ id: SidebarStyleId; label: string }> = [
  { id: 'alabaster-rail', label: 'Alabaster Paper Rail' },
  { id: 'midnight-navy', label: 'Midnight Navy Authority' },
  { id: 'pure-white', label: 'Pure White Minimal' },
  { id: '21st-frosted-glass', label: '21st.dev Frosted Glass' },
  { id: 'emerald-vault', label: 'Deep Emerald Vault' },
  { id: 'compact-minimal', label: 'Borderless Minimal' },
];

export const TOPBAR_STYLE_OPTIONS: Array<{ id: TopbarStyleId; label: string }> = [
  { id: 'clean-white', label: 'Crisp White Bar' },
  { id: 'midnight-navy', label: 'Midnight Navy Header' },
  { id: '21st-frosted-blur', label: '21st.dev Glass Blur' },
  { id: 'gold-accent-line', label: 'Gold Hairline Crown' },
  { id: 'transparent-float', label: 'Floating Detachable' },
];

export const KPI_TEMPLATE_OPTIONS: Array<{ id: KpiTemplateId; label: string }> = [
  { id: 'sovereign-4-tint', label: 'Sovereign 4-Surface' },
  { id: 'pure-white-minimal', label: 'Pure White Minimal' },
  { id: '21st-bento-gradient', label: '21st.dev Bento Sheen' },
  { id: 'midnight-executive', label: 'Midnight Navy Tiles' },
  { id: 'left-accent-bar', label: 'Emerald Left Pillar' },
  { id: 'top-gold-rule', label: 'Gold Top Crown Rule' },
];

export const STICKY_THEME_OPTIONS: Array<{ id: StickyThemeId; label: string }> = [
  { id: 'classic-postit', label: 'Classic Paper Sticky' },
  { id: '21st-frosted-pastel', label: '21st.dev Frosted Pastel' },
  { id: 'executive-linen', label: 'Executive Linen Card' },
  { id: 'kraft-editorial', label: 'Editorial Kraft Pad' },
  { id: 'glass-pinned', label: 'Glass Pinned Note' },
  { id: 'crisp-bordered', label: 'Crisp Framed Block' },
];

const STORAGE_KEY = 'bw_customise_ui_v9_clean';
const LEGACY_STORAGE_KEY = 'bw_customise_ui_v8_studio';

const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const BANNED_NEON_RGB_HEXES = new Set([
  '34f0bc',
  '22e2ad',
  '34dfac',
  'e1b84c',
  'fbf6e6',
  'fbe8a4',
  '0284c7',
  '6d28d9',
]);

function safeHex(val: unknown, fallback: string): string {
  const s = String(val ?? '').trim();
  if (!SAFE_HEX_RE.test(s)) return fallback;
  if (BANNED_NEON_RGB_HEXES.has(s.slice(1).toLowerCase())) return fallback;
  return s;
}

function pickStr<T extends string>(val: unknown, fallback: T, maxLen = 40): T {
  if (typeof val !== 'string') return fallback;
  const clean = val.trim();
  if (!clean || clean.length > maxLen || !/^[A-Za-z0-9_-]+$/.test(clean)) return fallback;
  return clean as T;
}

function sanitizeShortcuts(raw: unknown): PinnedShortcutItem[] {
  if (!Array.isArray(raw)) return DEFAULT_UI_CONFIG.pinnedShortcuts;
  const clean: PinnedShortcutItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<PinnedShortcutItem>;
    if (typeof rec.id !== 'string' || typeof rec.label !== 'string' || typeof rec.href !== 'string') continue;
    const href = rec.href.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/\\')) continue;
    const accent = rec.accent === 'emerald' || rec.accent === 'gold' || rec.accent === 'navy' ? rec.accent : undefined;
    clean.push({
      id: rec.id.slice(0, 60),
      label: rec.label.slice(0, 80),
      href: href.slice(0, 240),
      ...(accent ? { accent } : {}),
    });
    if (clean.length >= 16) break;
  }
  return clean.length > 0 ? clean : DEFAULT_UI_CONFIG.pinnedShortcuts;
}

export function sanitizeUiConfig(raw: Partial<UiCustomConfig>): UiCustomConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fontSize = Number(src.fontSizePct ?? DEFAULT_UI_CONFIG.fontSizePct);
  const radius = Number(src.cardRadiusPx ?? DEFAULT_UI_CONFIG.cardRadiusPx);
  const borderW = Number(src.cardBorderWidthPx ?? DEFAULT_UI_CONFIG.cardBorderWidthPx);
  const inputRad = Number(src.inputRadiusPx ?? DEFAULT_UI_CONFIG.inputRadiusPx);
  const headW = Number(src.headingWeight ?? DEFAULT_UI_CONFIG.headingWeight);
  const bodyW = Number(src.bodyWeight ?? DEFAULT_UI_CONFIG.bodyWeight);

  return {
    presetId: pickStr(src.presetId, DEFAULT_UI_CONFIG.presetId, 48),
    bgColor: safeHex(src.bgColor, DEFAULT_UI_CONFIG.bgColor),
    useCustomBgSolid: Boolean(src.useCustomBgSolid ?? DEFAULT_UI_CONFIG.useCustomBgSolid),
    cardBgColor: safeHex(src.cardBgColor, DEFAULT_UI_CONFIG.cardBgColor),
    heroBgColor: safeHex(src.heroBgColor, DEFAULT_UI_CONFIG.heroBgColor),
    sidebarBgColor: safeHex(src.sidebarBgColor, DEFAULT_UI_CONFIG.sidebarBgColor),
    topbarBgColor: safeHex(src.topbarBgColor, DEFAULT_UI_CONFIG.topbarBgColor),
    textColor: safeHex(src.textColor, DEFAULT_UI_CONFIG.textColor),
    mutedColor: safeHex(src.mutedColor, DEFAULT_UI_CONFIG.mutedColor),
    highlightColor: safeHex(src.highlightColor, DEFAULT_UI_CONFIG.highlightColor),
    goldColor: safeHex(src.goldColor, DEFAULT_UI_CONFIG.goldColor),
    borderColor: safeHex(src.borderColor, DEFAULT_UI_CONFIG.borderColor),
    buttonBgColor: safeHex(src.buttonBgColor, DEFAULT_UI_CONFIG.buttonBgColor),
    buttonTextColor: safeHex(src.buttonTextColor, DEFAULT_UI_CONFIG.buttonTextColor),
    tableHeaderBgColor: safeHex(src.tableHeaderBgColor, DEFAULT_UI_CONFIG.tableHeaderBgColor),
    inputBgColor: safeHex(src.inputBgColor, DEFAULT_UI_CONFIG.inputBgColor),
    canvasPattern: pickStr(src.canvasPattern, DEFAULT_UI_CONFIG.canvasPattern),
    ambientMotion: Boolean(src.ambientMotion ?? DEFAULT_UI_CONFIG.ambientMotion),
    cardMotionEnabled: Boolean(src.cardMotionEnabled ?? DEFAULT_UI_CONFIG.cardMotionEnabled),
    showLiveWorkspacePopup: Boolean(src.showLiveWorkspacePopup ?? DEFAULT_UI_CONFIG.showLiveWorkspacePopup),
    fontFamily: pickStr(src.fontFamily, DEFAULT_UI_CONFIG.fontFamily),
    headingFontFamily: pickStr(src.headingFontFamily, DEFAULT_UI_CONFIG.headingFontFamily),
    fontSizePct: Number.isFinite(fontSize) ? Math.min(125, Math.max(85, Math.round(fontSize))) : DEFAULT_UI_CONFIG.fontSizePct,
    headingWeight: Number.isFinite(headW) ? Math.min(900, Math.max(500, Math.round(headW / 100) * 100)) : DEFAULT_UI_CONFIG.headingWeight,
    bodyWeight: Number.isFinite(bodyW) ? Math.min(600, Math.max(400, Math.round(bodyW / 100) * 100)) : DEFAULT_UI_CONFIG.bodyWeight,
    fontStyle: pickStr(src.fontStyle, DEFAULT_UI_CONFIG.fontStyle),
    letterSpacing: pickStr(src.letterSpacing, DEFAULT_UI_CONFIG.letterSpacing),
    lineHeight: pickStr(src.lineHeight, DEFAULT_UI_CONFIG.lineHeight),
    numericStyle: pickStr(src.numericStyle, DEFAULT_UI_CONFIG.numericStyle),
    cardStyle: pickStr(src.cardStyle, DEFAULT_UI_CONFIG.cardStyle),
    cardRadiusPx: Number.isFinite(radius) ? Math.min(32, Math.max(0, Math.round(radius))) : DEFAULT_UI_CONFIG.cardRadiusPx,
    cardBorderWidthPx: Number.isFinite(borderW) ? Math.min(3, Math.max(0, Math.round(borderW))) : DEFAULT_UI_CONFIG.cardBorderWidthPx,
    cardBorderStyle: pickStr(src.cardBorderStyle, DEFAULT_UI_CONFIG.cardBorderStyle),
    cardShadow: pickStr(src.cardShadow, DEFAULT_UI_CONFIG.cardShadow),
    cardBlur: pickStr(src.cardBlur, DEFAULT_UI_CONFIG.cardBlur),
    cardHoverEffect: pickStr(src.cardHoverEffect, DEFAULT_UI_CONFIG.cardHoverEffect),
    density: pickStr(src.density, DEFAULT_UI_CONFIG.density),
    buttonStyle: pickStr(src.buttonStyle, DEFAULT_UI_CONFIG.buttonStyle),
    buttonShape: pickStr(src.buttonShape, DEFAULT_UI_CONFIG.buttonShape),
    inputStyle: pickStr(src.inputStyle, DEFAULT_UI_CONFIG.inputStyle),
    inputRadiusPx: Number.isFinite(inputRad) ? Math.min(28, Math.max(0, Math.round(inputRad))) : DEFAULT_UI_CONFIG.inputRadiusPx,
    tableStyle: pickStr(src.tableStyle, DEFAULT_UI_CONFIG.tableStyle),
    badgeStyle: pickStr(src.badgeStyle, DEFAULT_UI_CONFIG.badgeStyle),
    sidebarStyle: pickStr(src.sidebarStyle, DEFAULT_UI_CONFIG.sidebarStyle),
    sidebarWidth: pickStr(src.sidebarWidth, DEFAULT_UI_CONFIG.sidebarWidth),
    topbarStyle: pickStr(src.topbarStyle, DEFAULT_UI_CONFIG.topbarStyle),
    kpiTemplate: pickStr(src.kpiTemplate, DEFAULT_UI_CONFIG.kpiTemplate),
    stickyTheme: pickStr(src.stickyTheme, DEFAULT_UI_CONFIG.stickyTheme),
    stickyPinStyle: pickStr(src.stickyPinStyle, DEFAULT_UI_CONFIG.stickyPinStyle),
    highlightEnabled: Boolean(src.highlightEnabled ?? DEFAULT_UI_CONFIG.highlightEnabled),
    highlightStyle: pickStr(src.highlightStyle, DEFAULT_UI_CONFIG.highlightStyle),
    motionSpeed: pickStr(src.motionSpeed, DEFAULT_UI_CONFIG.motionSpeed),
    pinnedAppKeys: Array.isArray(src.pinnedAppKeys) ? src.pinnedAppKeys.filter((k): k is string => typeof k === 'string').slice(0, 24) : DEFAULT_UI_CONFIG.pinnedAppKeys,
    appOrder: Array.isArray(src.appOrder) && src.appOrder.length > 0 ? src.appOrder.filter((k): k is string => typeof k === 'string') : DEFAULT_UI_CONFIG.appOrder,
    pinnedShortcuts: sanitizeShortcuts(src.pinnedShortcuts),
    dockMode: src.dockMode === 'floating' ? 'floating' : 'hidden',
    hiddenNav: Array.isArray(src.hiddenNav) ? src.hiddenNav.filter((k): k is string => typeof k === 'string').slice(0, 300) : [],
    dockPos:
      src.dockPos && typeof src.dockPos.x === 'number' && typeof src.dockPos.y === 'number' && Number.isFinite(src.dockPos.x) && Number.isFinite(src.dockPos.y)
        ? { x: Math.min(90, Math.max(0, src.dockPos.x)), y: Math.min(92, Math.max(0, src.dockPos.y)) }
        : DEFAULT_UI_CONFIG.dockPos,
  };
}

export function loadUiCustomConfig(): UiCustomConfig {
  if (typeof window === 'undefined') return DEFAULT_UI_CONFIG;
  try {
    const current = window.localStorage.getItem(STORAGE_KEY);
    if (current) {
      return sanitizeUiConfig(JSON.parse(current) as Partial<UiCustomConfig>);
    }
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<UiCustomConfig>;
      // Migrate default sovereign-difc config to calm static cards (effects remain selectable in Customise UI)
      if (!parsed.presetId || parsed.presetId === 'sovereign-difc') {
        parsed.cardHoverEffect = 'none';
        parsed.cardMotionEnabled = false;
      }
      return sanitizeUiConfig(parsed);
    }
    return DEFAULT_UI_CONFIG;
  } catch {
    return DEFAULT_UI_CONFIG;
  }
}

export function saveUiCustomConfig(cfg: UiCustomConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeUiConfig(cfg)));
  } catch {
    /* ignore storage quota */
  }
}

const FONT_STACK_BY_ID: Record<string, string> = Object.fromEntries(FONT_FAMILY_OPTIONS.map((f) => [f.id, f.stack]));

export function applyUiCustomConfigToDom(rawCfg: UiCustomConfig): void {
  if (typeof document === 'undefined') return;
  const cfg = sanitizeUiConfig(rawCfg);
  const root = document.documentElement;
  const bodyStack = FONT_STACK_BY_ID[cfg.fontFamily] || FONT_FAMILY_OPTIONS[0].stack;
  const headingStack = FONT_STACK_BY_ID[cfg.headingFontFamily || cfg.fontFamily] || bodyStack;

  const colourVars: Array<[string, string, string]> = [
    ['--bw-bg', cfg.bgColor, DEFAULT_UI_CONFIG.bgColor],
    ['--bw-card', cfg.cardBgColor, DEFAULT_UI_CONFIG.cardBgColor],
    ['--bw-soft', cfg.tableHeaderBgColor, DEFAULT_UI_CONFIG.tableHeaderBgColor],
    ['--bw-panel', cfg.heroBgColor, DEFAULT_UI_CONFIG.heroBgColor],
    ['--bw-obsidian-custom', cfg.heroBgColor, DEFAULT_UI_CONFIG.heroBgColor],
    ['--bw-sidebar-bg-custom', cfg.sidebarBgColor, DEFAULT_UI_CONFIG.sidebarBgColor],
    ['--bw-topbar-bg-custom', cfg.topbarBgColor, DEFAULT_UI_CONFIG.topbarBgColor],
    ['--bw-ink', cfg.textColor, DEFAULT_UI_CONFIG.textColor],
    ['--bw-body', cfg.textColor, DEFAULT_UI_CONFIG.textColor],
    ['--bw-muted', cfg.mutedColor, DEFAULT_UI_CONFIG.mutedColor],
    ['--bw-primary', cfg.highlightColor, DEFAULT_UI_CONFIG.highlightColor],
    ['--fy-a', cfg.highlightColor, DEFAULT_UI_CONFIG.highlightColor],
    ['--bw-gold', cfg.goldColor, DEFAULT_UI_CONFIG.goldColor],
    ['--bw-line', cfg.borderColor, DEFAULT_UI_CONFIG.borderColor],
    ['--bw-btn-bg-custom', cfg.buttonBgColor, DEFAULT_UI_CONFIG.buttonBgColor],
    ['--bw-btn-fg-custom', cfg.buttonTextColor, DEFAULT_UI_CONFIG.buttonTextColor],
    ['--bw-table-head-custom', cfg.tableHeaderBgColor, DEFAULT_UI_CONFIG.tableHeaderBgColor],
    ['--bw-input-bg-custom', cfg.inputBgColor, DEFAULT_UI_CONFIG.inputBgColor],
  ];

  // Never leave inline color vars on <html> (they beat .dark rules and break Dark Mode).
  const customDecl: string[] = [];
  for (const [name, value, defVal] of colourVars) {
    root.style.removeProperty(name);
    if (value !== defVal && SAFE_HEX_RE.test(value)) {
      customDecl.push(`  ${name}: ${value};`);
    }
  }

  let styleEl = document.getElementById('bw-ui-custom-vars') as HTMLStyleElement | null;
  if (customDecl.length > 0) {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'bw-ui-custom-vars';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `html:not(.dark) {\n${customDecl.join('\n')}\n}`;
  } else if (styleEl) {
    styleEl.remove();
  }

  root.style.setProperty('--font-sans', bodyStack);
  root.style.setProperty('--font-display', headingStack);
  root.style.setProperty('--bw-card-radius', `${cfg.cardRadiusPx}px`);
  root.style.setProperty('--bw-card-border-w', `${cfg.cardBorderWidthPx}px`);
  root.style.setProperty('--bw-card-border-style', cfg.cardBorderStyle);
  root.style.setProperty('--bw-input-radius', `${cfg.inputRadiusPx}px`);
  root.style.setProperty('--bw-heading-weight', String(cfg.headingWeight));
  root.style.setProperty('--bw-body-weight', String(cfg.bodyWeight));
  root.style.fontSize = `${cfg.fontSizePct}%`;

  const lsMap: Record<LetterSpacingId, string> = {
    tighter: '-0.03em',
    tight: '-0.018em',
    normal: '0em',
    relaxed: '0.015em',
    wide: '0.035em',
  };
  root.style.setProperty('--bw-letter-spacing', lsMap[cfg.letterSpacing] ?? '0em');

  const lhMap: Record<LineHeightId, string> = {
    compact: '1.35',
    normal: '1.5',
    relaxed: '1.65',
    airy: '1.8',
  };
  root.style.setProperty('--bw-line-height', lhMap[cfg.lineHeight] ?? '1.5');

  const btnRadMap: Record<ButtonShapeId, string> = {
    sharp: '4px',
    rounded: '10px',
    soft: '14px',
    pill: '9999px',
  };
  root.style.setProperty('--bw-btn-radius', btnRadMap[cfg.buttonShape] ?? '10px');

  const speedMap: Record<MotionSpeedId, string> = {
    instant: '0ms',
    snappy: '140ms',
    smooth: '240ms',
    calm: '380ms',
  };
  root.style.setProperty('--bw-motion-fast', speedMap[cfg.motionSpeed] ?? '140ms');

  root.dataset.bwCustomBg = cfg.useCustomBgSolid ? 'solid' : 'default';
  root.dataset.bwCanvasPattern = cfg.canvasPattern;
  root.dataset.bwFontStyle = cfg.fontStyle;
  root.dataset.bwNumericStyle = cfg.numericStyle;
  root.dataset.bwDensity = cfg.density;
  root.dataset.bwCardStyle = cfg.cardStyle;
  root.dataset.bwCardShadow = cfg.cardShadow;
  root.dataset.bwCardBlur = cfg.cardBlur;
  root.dataset.bwCardHover = cfg.cardHoverEffect;
  root.dataset.bwCardMotion = cfg.cardMotionEnabled ? 'on' : 'off';
  root.dataset.bwButtonStyle = cfg.buttonStyle;
  root.dataset.bwButtonShape = cfg.buttonShape;
  root.dataset.bwInputStyle = cfg.inputStyle;
  root.dataset.bwTableStyle = cfg.tableStyle;
  root.dataset.bwBadgeStyle = cfg.badgeStyle;
  root.dataset.bwSidebarStyle = cfg.sidebarStyle;
  root.dataset.bwSidebarWidth = cfg.sidebarWidth;
  root.dataset.bwTopbarStyle = cfg.topbarStyle;
  root.dataset.bwKpiTemplate = cfg.kpiTemplate;
  root.dataset.bwStickyTheme = cfg.stickyTheme;
  root.dataset.bwStickyPin = cfg.stickyPinStyle;
  root.dataset.bwHighlight = cfg.highlightEnabled ? cfg.highlightStyle : 'off';
}
