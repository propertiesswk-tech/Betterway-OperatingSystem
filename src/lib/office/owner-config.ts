import { readableOr } from '@/lib/color-contrast';
import { SAFE_HEX_COLOR_RE } from '@/lib/security/guards';

/**
 * Server-safe sanitization and validation for Owner & Admin published company UI config.
 * Supports 200+ granular design tokens (themes, colors, typography, 21st.dev card/button/canvas FX,
 * inputs, tables, badges, sidebar, topbar, KPI tiles, sticky note themes, motion, and menu visibility).
 */

export const VALID_FONT_FAMILIES = [
  'jakarta',
  'switzer',
  'plex',
  'system',
  'serif',
  'editorial-serif',
  'palatino',
  'garamond',
  'humanist',
  'swiss',
  'geometric',
  'rounded',
  'condensed',
  'high-contrast',
  'mono',
  'code-mono',
  'arabic',
  'arabic-classic',
] as const;
export type FontFamilyId = (typeof VALID_FONT_FAMILIES)[number];

export const VALID_FONT_STYLES = ['normal', 'bold-clarity', 'italic-headings', 'uppercase-labels', 'editorial-smallcaps'] as const;
export type FontStyleId = (typeof VALID_FONT_STYLES)[number];

export const VALID_LETTER_SPACINGS = ['tighter', 'tight', 'normal', 'relaxed', 'wide'] as const;
export type LetterSpacingId = (typeof VALID_LETTER_SPACINGS)[number];

export const VALID_LINE_HEIGHTS = ['compact', 'normal', 'relaxed', 'airy'] as const;
export type LineHeightId = (typeof VALID_LINE_HEIGHTS)[number];

export const VALID_NUMERIC_STYLES = ['tabular-mono', 'lining-proportional', 'bold-figures'] as const;
export type NumericStyleId = (typeof VALID_NUMERIC_STYLES)[number];

export const VALID_DENSITIES = ['tight', 'compact', 'balanced', 'spacious', 'executive'] as const;
export type DensityId = (typeof VALID_DENSITIES)[number];

export const VALID_CANVAS_PATTERNS = [
  'none',
  'dot-grid',
  'architect-grid',
  'diagonal-lines',
  'radial-aura',
  'top-spotlight',
  'mesh-silk',
  'crosshatch',
  'paper-grain',
  'beams-subtle',
] as const;
export type CanvasPatternId = (typeof VALID_CANVAS_PATTERNS)[number];

export const VALID_CARD_STYLES = [
  'sovereign-clean',
  '21st-glass-frost',
  '21st-bento-elevated',
  '21st-spotlight-border',
  '21st-shimmer-top',
  '21st-gradient-rim',
  'swiss-hairline',
  'executive-bevel',
  'paper-stacked',
  'minimal-flat',
] as const;
export type CardStyleId = (typeof VALID_CARD_STYLES)[number];

export const VALID_CARD_BORDER_STYLES = ['solid', 'dashed', 'double'] as const;
export type CardBorderStyleId = (typeof VALID_CARD_BORDER_STYLES)[number];

export const VALID_CARD_SHADOWS = ['none', 'subtle', 'medium', 'elevated', 'dramatic', '21st-layered-glow'] as const;
export type CardShadowId = (typeof VALID_CARD_SHADOWS)[number];

export const VALID_CARD_BLURS = ['none', 'sm', 'md', 'lg'] as const;
export type CardBlurId = (typeof VALID_CARD_BLURS)[number];

export const VALID_CARD_HOVERS = ['none', 'lift-2px', 'lift-4px', 'border-accent', '21st-glow-rim', 'scale-subtle'] as const;
export type CardHoverId = (typeof VALID_CARD_HOVERS)[number];

export const VALID_BUTTON_STYLES = [
  'solid-matte',
  '21st-shimmer-beam',
  '21st-magnetic-pill',
  '21st-gradient-border',
  'soft-tinted',
  'outline-crisp',
  'executive-3d',
  'minimal-ghost',
] as const;
export type ButtonStyleId = (typeof VALID_BUTTON_STYLES)[number];

export const VALID_BUTTON_SHAPES = ['sharp', 'rounded', 'soft', 'pill'] as const;
export type ButtonShapeId = (typeof VALID_BUTTON_SHAPES)[number];

export const VALID_INPUT_STYLES = [
  'crisp-white',
  'filled-stone',
  'underline-editorial',
  'thick-border',
  '21st-ring-focus',
  'pill-modern',
] as const;
export type InputStyleId = (typeof VALID_INPUT_STYLES)[number];

export const VALID_TABLE_STYLES = [
  'banking-clean',
  'zebra-striped',
  'bordered-ledger',
  'floating-rows',
  'compact-terminal',
  'executive-spacious',
] as const;
export type TableStyleId = (typeof VALID_TABLE_STYLES)[number];

export const VALID_BADGE_STYLES = ['soft-pill', 'solid-bold', 'outlined-dot', 'square-tag', '21st-glass-chip'] as const;
export type BadgeStyleId = (typeof VALID_BADGE_STYLES)[number];

export const VALID_SIDEBAR_STYLES = [
  'alabaster-rail',
  'midnight-navy',
  'pure-white',
  '21st-frosted-glass',
  'emerald-vault',
  'compact-minimal',
] as const;
export type SidebarStyleId = (typeof VALID_SIDEBAR_STYLES)[number];

export const VALID_SIDEBAR_WIDTHS = ['narrow', 'standard', 'wide'] as const;
export type SidebarWidthId = (typeof VALID_SIDEBAR_WIDTHS)[number];

export const VALID_TOPBAR_STYLES = [
  'clean-white',
  'midnight-navy',
  '21st-frosted-blur',
  'gold-accent-line',
  'transparent-float',
] as const;
export type TopbarStyleId = (typeof VALID_TOPBAR_STYLES)[number];

export const VALID_KPI_TEMPLATES = [
  'sovereign-4-tint',
  'pure-white-minimal',
  '21st-bento-gradient',
  'midnight-executive',
  'left-accent-bar',
  'top-gold-rule',
] as const;
export type KpiTemplateId = (typeof VALID_KPI_TEMPLATES)[number];

export const VALID_STICKY_THEMES = [
  'classic-postit',
  '21st-frosted-pastel',
  'executive-linen',
  'kraft-editorial',
  'glass-pinned',
  'crisp-bordered',
] as const;
export type StickyThemeId = (typeof VALID_STICKY_THEMES)[number];

export const VALID_STICKY_PINS = ['tilted-tape', 'straight-clean', 'pinned-dot'] as const;
export type StickyPinId = (typeof VALID_STICKY_PINS)[number];

export const VALID_HIGHLIGHT_STYLES = [
  'emerald-glow',
  'gold-ring',
  'spotlight',
  'high-contrast',
  '21st-border-beam',
  '21st-aurora-top',
  '21st-kinetic-underline',
] as const;
export type HighlightStyleId = (typeof VALID_HIGHLIGHT_STYLES)[number];

export const VALID_MOTION_SPEEDS = ['instant', 'snappy', 'smooth', 'calm'] as const;
export type MotionSpeedId = (typeof VALID_MOTION_SPEEDS)[number];

export interface CompanyUiConfigSanitized {
  presetId: string;
  // 14 Granular Colors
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
  // Canvas & Ambient
  canvasPattern: CanvasPatternId;
  ambientMotion: boolean;
  cardMotionEnabled: boolean;
  showLiveWorkspacePopup: boolean;
  // Typography
  fontFamily: FontFamilyId;
  headingFontFamily: FontFamilyId;
  fontSizePct: number;
  headingWeight: number;
  bodyWeight: number;
  fontStyle: FontStyleId;
  letterSpacing: LetterSpacingId;
  lineHeight: LineHeightId;
  numericStyle: NumericStyleId;
  // Cards & Containers
  cardStyle: CardStyleId;
  cardRadiusPx: number;
  cardBorderWidthPx: number;
  cardBorderStyle: CardBorderStyleId;
  cardShadow: CardShadowId;
  cardBlur: CardBlurId;
  cardHoverEffect: CardHoverId;
  density: DensityId;
  // Buttons, Inputs, Tables & Badges
  buttonStyle: ButtonStyleId;
  buttonShape: ButtonShapeId;
  inputStyle: InputStyleId;
  inputRadiusPx: number;
  tableStyle: TableStyleId;
  badgeStyle: BadgeStyleId;
  // Shell, Templates & Sticky Notes
  sidebarStyle: SidebarStyleId;
  sidebarWidth: SidebarWidthId;
  topbarStyle: TopbarStyleId;
  kpiTemplate: KpiTemplateId;
  stickyTheme: StickyThemeId;
  stickyPinStyle: StickyPinId;
  // Highlights & Motion
  highlightEnabled: boolean;
  highlightStyle: HighlightStyleId;
  motionSpeed: MotionSpeedId;
  // Pins, Dock & Menu
  pinnedAppKeys: string[];
  appOrder: string[];
  pinnedShortcuts: Array<{ id: string; label: string; href: string; accent?: 'emerald' | 'gold' | 'navy' }>;
  dockMode: 'floating' | 'hidden';
  dockPos: { x: number; y: number };
  hiddenNav: string[];
  updatedAt?: string;
}

const VALID_ACCENTS = new Set(['emerald', 'gold', 'navy']);

const DEFAULTS: CompanyUiConfigSanitized = {
  presetId: 'sovereign-difc',
  bgColor: '#f1efe9',
  useCustomBgSolid: false,
  cardBgColor: '#ffffff',
  heroBgColor: '#070e1a',
  sidebarBgColor: '#fbfaf7',
  topbarBgColor: '#ffffff',
  textColor: '#0b1320',
  mutedColor: '#516075',
  highlightColor: '#0e6954',
  goldColor: '#d7b158',
  borderColor: '#dedad0',
  buttonBgColor: '#070e1a',
  buttonTextColor: '#ffffff',
  tableHeaderBgColor: '#f7f8fa',
  inputBgColor: '#ffffff',
  canvasPattern: 'none',
  ambientMotion: false,
  cardMotionEnabled: false,
  showLiveWorkspacePopup: false,
  fontFamily: 'jakarta',
  headingFontFamily: 'jakarta',
  fontSizePct: 100,
  headingWeight: 800,
  bodyWeight: 400,
  fontStyle: 'normal',
  letterSpacing: 'normal',
  lineHeight: 'normal',
  numericStyle: 'tabular-mono',
  cardStyle: 'sovereign-clean',
  cardRadiusPx: 18,
  cardBorderWidthPx: 1,
  cardBorderStyle: 'solid',
  cardShadow: 'subtle',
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
  appOrder: [],
  pinnedShortcuts: [],
  dockMode: 'hidden',
  dockPos: { x: 24, y: 82 },
  hiddenNav: [],
};

function safeHex(val: unknown, fallback: string): string {
  const s = String(val ?? '').trim();
  return SAFE_HEX_COLOR_RE.test(s) ? s : fallback;
}

function pick<T extends string>(val: unknown, valid: readonly T[], fallback: T): T {
  const s = String(val ?? '');
  return (valid as readonly string[]).includes(s) ? (s as T) : fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

export function sanitizeCompanyUiConfig(raw: Record<string, unknown> | null | undefined): CompanyUiConfigSanitized | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const seenShortcutIds = new Set<string>();
  const shortcuts = Array.isArray(raw.pinnedShortcuts)
    ? raw.pinnedShortcuts
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
        .map((item) => ({
          id: String(item.id ?? '').slice(0, 60),
          label: String(item.label ?? '').slice(0, 80),
          href: String(item.href ?? '').slice(0, 200),
          accent: VALID_ACCENTS.has(String(item.accent)) ? (String(item.accent) as 'emerald' | 'gold' | 'navy') : undefined,
        }))
        .filter((s) => {
          if (!s.id || !s.label || !s.href.startsWith('/') || s.href.startsWith('//')) return false;
          if (seenShortcutIds.has(s.id)) return false;
          seenShortcutIds.add(s.id);
          return true;
        })
        .slice(0, 16)
    : [];

  const dockPosRaw = raw.dockPos as { x?: unknown; y?: unknown } | undefined;

  // Colours that cannot be read together (for example white text on a white page) fall back to the default pair.
  const bgColor = safeHex(raw.bgColor, DEFAULTS.bgColor);
  const cardBgColor = safeHex(raw.cardBgColor, DEFAULTS.cardBgColor);
  const textColor = readableOr(safeHex(raw.textColor, DEFAULTS.textColor), cardBgColor, DEFAULTS.textColor);
  const buttonBgColor = safeHex(raw.buttonBgColor, DEFAULTS.buttonBgColor);
  const buttonTextColor = readableOr(safeHex(raw.buttonTextColor, DEFAULTS.buttonTextColor), buttonBgColor, DEFAULTS.buttonTextColor);

  return {
    presetId: String(raw.presetId ?? DEFAULTS.presetId).replace(/[^a-z0-9_-]/gi, '').slice(0, 48) || DEFAULTS.presetId,
    bgColor,
    useCustomBgSolid: Boolean(raw.useCustomBgSolid),
    cardBgColor,
    heroBgColor: safeHex(raw.heroBgColor, DEFAULTS.heroBgColor),
    sidebarBgColor: safeHex(raw.sidebarBgColor, DEFAULTS.sidebarBgColor),
    topbarBgColor: safeHex(raw.topbarBgColor, DEFAULTS.topbarBgColor),
    textColor,
    mutedColor: safeHex(raw.mutedColor, DEFAULTS.mutedColor),
    highlightColor: safeHex(raw.highlightColor, DEFAULTS.highlightColor),
    goldColor: safeHex(raw.goldColor, DEFAULTS.goldColor),
    borderColor: safeHex(raw.borderColor, DEFAULTS.borderColor),
    buttonBgColor,
    buttonTextColor,
    tableHeaderBgColor: safeHex(raw.tableHeaderBgColor, DEFAULTS.tableHeaderBgColor),
    inputBgColor: safeHex(raw.inputBgColor, DEFAULTS.inputBgColor),
    canvasPattern: pick(raw.canvasPattern, VALID_CANVAS_PATTERNS, DEFAULTS.canvasPattern),
    ambientMotion: Boolean(raw.ambientMotion),
    cardMotionEnabled: Boolean(raw.cardMotionEnabled),
    showLiveWorkspacePopup: Boolean(raw.showLiveWorkspacePopup),
    fontFamily: pick(raw.fontFamily, VALID_FONT_FAMILIES, DEFAULTS.fontFamily),
    headingFontFamily: pick(raw.headingFontFamily, VALID_FONT_FAMILIES, DEFAULTS.headingFontFamily),
    fontSizePct: clampInt(raw.fontSizePct, 85, 125, DEFAULTS.fontSizePct),
    headingWeight: clampInt(raw.headingWeight, 500, 900, DEFAULTS.headingWeight),
    bodyWeight: clampInt(raw.bodyWeight, 400, 600, DEFAULTS.bodyWeight),
    fontStyle: pick(raw.fontStyle, VALID_FONT_STYLES, DEFAULTS.fontStyle),
    letterSpacing: pick(raw.letterSpacing, VALID_LETTER_SPACINGS, DEFAULTS.letterSpacing),
    lineHeight: pick(raw.lineHeight, VALID_LINE_HEIGHTS, DEFAULTS.lineHeight),
    numericStyle: pick(raw.numericStyle, VALID_NUMERIC_STYLES, DEFAULTS.numericStyle),
    cardStyle: pick(raw.cardStyle, VALID_CARD_STYLES, DEFAULTS.cardStyle),
    cardRadiusPx: clampInt(raw.cardRadiusPx, 0, 32, DEFAULTS.cardRadiusPx),
    cardBorderWidthPx: clampInt(raw.cardBorderWidthPx, 0, 3, DEFAULTS.cardBorderWidthPx),
    cardBorderStyle: pick(raw.cardBorderStyle, VALID_CARD_BORDER_STYLES, DEFAULTS.cardBorderStyle),
    cardShadow: pick(raw.cardShadow, VALID_CARD_SHADOWS, DEFAULTS.cardShadow),
    cardBlur: pick(raw.cardBlur, VALID_CARD_BLURS, DEFAULTS.cardBlur),
    cardHoverEffect: pick(raw.cardHoverEffect, VALID_CARD_HOVERS, DEFAULTS.cardHoverEffect),
    density: pick(raw.density, VALID_DENSITIES, DEFAULTS.density),
    buttonStyle: pick(raw.buttonStyle, VALID_BUTTON_STYLES, DEFAULTS.buttonStyle),
    buttonShape: pick(raw.buttonShape, VALID_BUTTON_SHAPES, DEFAULTS.buttonShape),
    inputStyle: pick(raw.inputStyle, VALID_INPUT_STYLES, DEFAULTS.inputStyle),
    inputRadiusPx: clampInt(raw.inputRadiusPx, 0, 28, DEFAULTS.inputRadiusPx),
    tableStyle: pick(raw.tableStyle, VALID_TABLE_STYLES, DEFAULTS.tableStyle),
    badgeStyle: pick(raw.badgeStyle, VALID_BADGE_STYLES, DEFAULTS.badgeStyle),
    sidebarStyle: pick(raw.sidebarStyle, VALID_SIDEBAR_STYLES, DEFAULTS.sidebarStyle),
    sidebarWidth: pick(raw.sidebarWidth, VALID_SIDEBAR_WIDTHS, DEFAULTS.sidebarWidth),
    topbarStyle: pick(raw.topbarStyle, VALID_TOPBAR_STYLES, DEFAULTS.topbarStyle),
    kpiTemplate: pick(raw.kpiTemplate, VALID_KPI_TEMPLATES, DEFAULTS.kpiTemplate),
    stickyTheme: pick(raw.stickyTheme, VALID_STICKY_THEMES, DEFAULTS.stickyTheme),
    stickyPinStyle: pick(raw.stickyPinStyle, VALID_STICKY_PINS, DEFAULTS.stickyPinStyle),
    highlightEnabled: Boolean(raw.highlightEnabled),
    highlightStyle: pick(raw.highlightStyle, VALID_HIGHLIGHT_STYLES, DEFAULTS.highlightStyle),
    motionSpeed: pick(raw.motionSpeed, VALID_MOTION_SPEEDS, DEFAULTS.motionSpeed),
    pinnedAppKeys: Array.isArray(raw.pinnedAppKeys)
      ? Array.from(
          new Set(raw.pinnedAppKeys.filter((k): k is string => typeof k === 'string').map((k) => k.trim().slice(0, 60)).filter(Boolean)),
        ).slice(0, 24)
      : DEFAULTS.pinnedAppKeys,
    appOrder: Array.isArray(raw.appOrder)
      ? Array.from(
          new Set(raw.appOrder.filter((k): k is string => typeof k === 'string').map((k) => k.trim().slice(0, 60)).filter(Boolean)),
        ).slice(0, 40)
      : DEFAULTS.appOrder,
    pinnedShortcuts: shortcuts,
    dockMode: raw.dockMode === 'floating' ? 'floating' : 'hidden',
    dockPos: {
      x: clampInt(dockPosRaw?.x, 0, 90, DEFAULTS.dockPos.x),
      y: clampInt(dockPosRaw?.y, 0, 92, DEFAULTS.dockPos.y),
    },
    hiddenNav: Array.isArray(raw.hiddenNav)
      ? Array.from(
          new Set(
            raw.hiddenNav
              .filter((k): k is string => typeof k === 'string')
              .map((k) => k.trim().slice(0, 120))
              .filter((k) => k.startsWith('/os') || k.startsWith('app:')),
          ),
        ).slice(0, 300)
      : [],
    updatedAt: new Date().toISOString(),
  };
}
