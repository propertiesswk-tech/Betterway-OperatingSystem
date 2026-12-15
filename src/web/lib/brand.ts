/**
 * Official Betterway Mortgages Locked Brand Identity System (v4.1.0-sovereign-difc).
 * Anchored strictly to the official sculpted emerald-gold `b` house logo assets in `public/brand/`.
 *  - Warm Alabaster Canvas:  #F1EFE9  (80% Private-Banking Surface)
 *  - Midnight Banking Navy:  #070E1A  (15% Executive Panel / Primary Authority)
 *  - Sovereign Emerald:      #0E6954  (WCAG AA Pass / Live Status / Interactive Accent)
 *  - Champagne Gold:         #D7B158  (5% Hairline / Emblem / Executive Badge)
 */
export const BRAND_VERSION = 'v4.1.0-sovereign-difc' as const

const v = (assetPath: string) => `${assetPath}?v=${BRAND_VERSION}`

export const BRAND = {
  logoLight: v('/brand/betterway-logo-horizontal-light-transparent.svg'),
  logoDark: v('/brand/betterway-logo-horizontal-dark-transparent.svg'),
  logoNavLight: v('/brand/betterway-logo-horizontal-light-transparent.svg'),
  logoNavDark: v('/brand/betterway-logo-horizontal-dark-transparent.svg'),
  logoLightSvg: v('/brand/betterway-logo-horizontal-light-transparent.svg'),
  logoDarkSvg: v('/brand/betterway-logo-horizontal-dark-transparent.svg'),
  logoLightPng: v('/brand/logo-horizontal-light.png'),
  logoDarkPng: v('/brand/logo-horizontal-dark.png'),
  icon: v('/brand/betterway-icon.svg'),
  iconDark: v('/brand/betterway-icon.svg'),
  iconSvg: v('/brand/betterway-icon.svg'),
  iconPng: v('/brand/icon-mark.png'),
  icon4k: v('/brand/betterway-icon-4k-transparent.png'),
  favicon: v('/brand/betterway-favicon.svg'),
  favicon4k: v('/brand/favicon-4k.png'),
  appIcon: v('/brand/betterway-app-icon-192.png'),
  appIcon192: v('/brand/betterway-app-icon-192.png'),
  maskable512: v('/brand/betterway-maskable-512.png'),
  insideIcon: v('/brand/betterway-app-icon-192.png'),
  insideIcon512: v('/brand/betterway-maskable-512.png'),
  insideIconSvg: v('/brand/betterway-icon.svg'),
  watermark: v('/brand/betterway-icon.svg'),
  letterheadLogo: v('/brand/logo-horizontal-light.png'),
} as const
