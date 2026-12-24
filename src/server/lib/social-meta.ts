/**
 * Route- and hostname-aware Open Graph & Twitter Card metadata for Betterway OS,
 * Private Client Portal (/portal), BetterHub Partner Portal (hub.* / /partner-portal / /hub),
 * Betterway Inside (/inside), and public staff cards (/card/:slug).
 *
 * WhatsApp's link preview crawler (WhatsApp/2.x) requires:
 *  - HTTP 200 HTML response with <meta property="og:*"> in <head>
 *  - Absolute https:// URLs for og:image and og:image:secure_url
 *  - Opaque 1200x630 PNG/JPEG under 300 KB (baseline JPEG, image/jpeg)
 */

export const SOCIAL_OG_VERSION = '20261221'
export const SOCIAL_OG_WIDTH = 1200
export const SOCIAL_OG_HEIGHT = 630
export const SOCIAL_OG_IMAGE_TYPE = 'image/jpeg'

const ALLOWED_PUBLIC_HOST_RE = /^([a-z0-9-]+\.)?betterwaymortgages\.(ae|com)$/i
const SAFE_CARD_SLUG_RE = /^[a-z0-9-]+$/i

export interface SocialMeta {
  title: string
  description: string
  url: string
  imageUrl: string
  imageAlt: string
  imageType: string
  imageWidth: number
  imageHeight: number
  siteName: string
  locale: string
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function normalizeOrigin(rawOrigin: string): string {
  try {
    return new URL(rawOrigin).origin
  } catch {
    return 'https://os.betterwaymortgages.ae'
  }
}

/**
 * Resolves a safe public https:// origin from an allowlisted Betterway host header,
 * falling back to the configured canonical PUBLIC_URL (never reflecting arbitrary untrusted hosts).
 */
export function resolveCanonicalSocialOrigin(rawHost: string | undefined, fallbackPublicUrl: string): string {
  const fallback = normalizeOrigin(fallbackPublicUrl)
  const first = String(rawHost ?? '').split(',')[0]?.trim().toLowerCase() ?? ''
  const hostname = first.replace(/:\d+$/, '')
  if (hostname && ALLOWED_PUBLIC_HOST_RE.test(hostname)) {
    return `https://${hostname}`
  }
  return fallback
}

export function resolveSocialMeta(input: {
  host?: string
  rawUrl: string
  fallbackPublicUrl: string
}): SocialMeta {
  const origin = resolveCanonicalSocialOrigin(input.host, input.fallbackPublicUrl)
  const hostname = new URL(origin).hostname.toLowerCase()
  const [rawPath = '/', rawQuery = ''] = String(input.rawUrl || '/').split('?')
  const pathname = rawPath.replace(/\/+$/, '') || '/'
  const queryParams = new URLSearchParams(rawQuery)
  const hubDoor = (queryParams.get('for') || '').trim().toLowerCase()

  const isHubHost = hostname.startsWith('hub.')
  const isPortalHost = hostname.startsWith('portal.')
  const isInsideHost = hostname.startsWith('inside.')

  // 1. Private Client Application Portal (/portal, portal.*, or hub.*?for=client)
  // Deliberately omits private query params (?ref=...) from og:url so Case Ref IDs never leak into preview metadata.
  if (
    isPortalHost ||
    pathname === '/portal' ||
    pathname.startsWith('/portal/') ||
    ((isHubHost || pathname === '/hub' || pathname.startsWith('/hub/')) && hubDoor === 'client')
  ) {
    const canonicalPath = isPortalHost ? '/' : isHubHost ? '/?for=client' : '/portal'
    return {
      title: 'Betterway Mortgages — Private Client Portal',
      description:
        'Secure single-case UAE mortgage portal — upload documents once, track pre-approval & valuation milestones live, and message your adviser directly.',
      url: `${origin}${canonicalPath}`,
      imageUrl: `${origin}/brand/og-client-portal.jpg?v=${SOCIAL_OG_VERSION}`,
      imageAlt: 'Betterway Mortgages — Private Client Portal · Single-Case Privacy',
      imageType: SOCIAL_OG_IMAGE_TYPE,
      imageWidth: SOCIAL_OG_WIDTH,
      imageHeight: SOCIAL_OG_HEIGHT,
      siteName: 'Betterway Mortgages',
      locale: 'en_AE',
    }
  }

  // 2. Partner Hub (hub.betterwaymortgages.ae, /partner-portal, or /hub)
  if (
    isHubHost ||
    pathname === '/partner-portal' ||
    pathname.startsWith('/partner-portal/') ||
    pathname === '/hub' ||
    pathname.startsWith('/hub/')
  ) {
    const canonicalPath = isHubHost ? '/' : pathname.startsWith('/hub') ? '/hub' : '/partner-portal'
    return {
      title: 'BetterHub — Betterway Mortgages Partner Portal',
      description:
        'B2B mortgage partner portal for UAE real estate agents & introducers — refer buyers, track pre-approval & valuation milestones live, and follow payouts.',
      url: `${origin}${canonicalPath}`,
      imageUrl: `${origin}/brand/og-partner-hub.jpg?v=${SOCIAL_OG_VERSION}`,
      imageAlt: 'BetterHub — Betterway Mortgages B2B Partner Portal',
      imageType: SOCIAL_OG_IMAGE_TYPE,
      imageWidth: SOCIAL_OG_WIDTH,
      imageHeight: SOCIAL_OG_HEIGHT,
      siteName: 'Betterway Mortgages',
      locale: 'en_AE',
    }
  }

  // 3. Betterway Inside (/inside or /get-inside or inside.*)
  if (
    isInsideHost ||
    pathname === '/inside' ||
    pathname.startsWith('/inside/') ||
    pathname === '/get-inside'
  ) {
    const canonicalPath = pathname === '/get-inside' ? '/get-inside' : '/inside'
    return {
      title: 'Betterway Inside — Team Messaging & Client Lines',
      description:
        'Betterway Mortgage Broker L.L.C connected messaging, client WhatsApp lines, and office phone workspace.',
      url: `${origin}${canonicalPath}`,
      imageUrl: `${origin}/brand/og-betterway-os.jpg?v=${SOCIAL_OG_VERSION}`,
      imageAlt: 'Betterway Mortgages — Betterway Inside',
      imageType: SOCIAL_OG_IMAGE_TYPE,
      imageWidth: SOCIAL_OG_WIDTH,
      imageHeight: SOCIAL_OG_HEIGHT,
      siteName: 'Betterway Mortgages',
      locale: 'en_AE',
    }
  }

  // 4. Public Staff Digital Business Card (/card/:slug)
  if (pathname.startsWith('/card/')) {
    const slug = pathname.slice('/card/'.length).split('/')[0] ?? ''
    const canonicalPath = SAFE_CARD_SLUG_RE.test(slug) ? `/card/${slug}` : '/card'
    return {
      title: 'Betterway Mortgages — Verified Advisor Card',
      description:
        'Save verified contact details for your Betterway Mortgage Broker L.L.C specialist in Dubai (DET Licence 1193921).',
      url: `${origin}${canonicalPath}`,
      imageUrl: `${origin}/brand/og-betterway-os.jpg?v=${SOCIAL_OG_VERSION}`,
      imageAlt: 'Betterway Mortgages — Verified Dubai Mortgage Advisor',
      imageType: SOCIAL_OG_IMAGE_TYPE,
      imageWidth: SOCIAL_OG_WIDTH,
      imageHeight: SOCIAL_OG_HEIGHT,
      siteName: 'Betterway Mortgages',
      locale: 'en_AE',
    }
  }

  // 5. Public App Download (/app or /get-app)
  if (pathname === '/app' || pathname === '/get-app') {
    return {
      title: 'Betterway Mortgages — Mobile App Download',
      description:
        'Install the Betterway Mortgages OS mobile app for iPhone and Android — Betterway Mortgage Broker L.L.C (Dubai DET 1193921).',
      url: `${origin}${pathname}`,
      imageUrl: `${origin}/brand/og-betterway-os.jpg?v=${SOCIAL_OG_VERSION}`,
      imageAlt: 'Betterway Mortgages — Mobile App Download',
      imageType: SOCIAL_OG_IMAGE_TYPE,
      imageWidth: SOCIAL_OG_WIDTH,
      imageHeight: SOCIAL_OG_HEIGHT,
      siteName: 'Betterway Mortgages',
      locale: 'en_AE',
    }
  }

  // 6. Default Betterway Mortgages OS Workspace
  return {
    title: 'Betterway Mortgages · Business Workspace',
    description:
      'Betterway Mortgage Broker L.L.C (Dubai DET 1193921) — private client portal, BetterHub partner portal, and UAE mortgage advisory workspace.',
    url: `${origin}/`,
    imageUrl: `${origin}/brand/og-betterway-os.jpg?v=${SOCIAL_OG_VERSION}`,
    imageAlt: 'Betterway Mortgages — Structured UAE Mortgage Advisory, Start to Keys',
    imageType: SOCIAL_OG_IMAGE_TYPE,
    imageWidth: SOCIAL_OG_WIDTH,
    imageHeight: SOCIAL_OG_HEIGHT,
    siteName: 'Betterway Mortgages',
    locale: 'en_AE',
  }
}

export function renderSocialMetaTags(meta: SocialMeta): string {
  const titleAttr = escapeHtmlAttr(meta.title)
  const descAttr = escapeHtmlAttr(meta.description)
  const urlAttr = escapeHtmlAttr(meta.url)
  const imgAttr = escapeHtmlAttr(meta.imageUrl)
  const imgAltAttr = escapeHtmlAttr(meta.imageAlt)
  const imgTypeAttr = escapeHtmlAttr(meta.imageType)
  const siteNameAttr = escapeHtmlAttr(meta.siteName)
  const localeAttr = escapeHtmlAttr(meta.locale)

  return [
    `<link rel="canonical" href="${urlAttr}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${siteNameAttr}" />`,
    `<meta property="og:locale" content="${localeAttr}" />`,
    `<meta property="og:url" content="${urlAttr}" />`,
    `<meta property="og:title" content="${titleAttr}" />`,
    `<meta property="og:description" content="${descAttr}" />`,
    `<meta property="og:image" content="${imgAttr}" />`,
    `<meta property="og:image:secure_url" content="${imgAttr}" />`,
    `<meta property="og:image:type" content="${imgTypeAttr}" />`,
    `<meta property="og:image:width" content="${meta.imageWidth}" />`,
    `<meta property="og:image:height" content="${meta.imageHeight}" />`,
    `<meta property="og:image:alt" content="${imgAltAttr}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${titleAttr}" />`,
    `<meta name="twitter:description" content="${descAttr}" />`,
    `<meta name="twitter:image" content="${imgAttr}" />`,
    `<meta name="twitter:image:alt" content="${imgAltAttr}" />`,
  ].join('\n    ')
}

export function applySocialMetaToHtml(html: string, meta: SocialMeta): string {
  const titleText = escapeHtmlText(meta.title)
  const descAttr = escapeHtmlAttr(meta.description)

  let out = html
    // Remove existing canonical, og:*, twitter:* tags so we never duplicate them
    .replace(/^\s*<link\s+rel="canonical"[^>]*>\s*\r?\n?/gim, '')
    .replace(/^\s*<meta\s+property="og:[^"]*"[^>]*>\s*\r?\n?/gim, '')
    .replace(/^\s*<meta\s+name="twitter:[^"]*"[^>]*>\s*\r?\n?/gim, '')

  if (/<title>[^<]*<\/title>/i.test(out)) {
    out = out.replace(/<title>[^<]*<\/title>/i, () => `<title>${titleText}</title>`)
  }
  if (/<meta\s+name="description"[^>]*>/i.test(out)) {
    out = out.replace(/<meta\s+name="description"[^>]*>/i, () => `<meta name="description" content="${descAttr}" />`)
  }

  const tagsBlock = renderSocialMetaTags(meta)
  return out.replace(/<\/head>/i, () => `    ${tagsBlock}\n  </head>`)
}
