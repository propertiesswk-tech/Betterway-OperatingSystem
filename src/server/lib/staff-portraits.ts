import fs from 'node:fs'
import path from 'node:path'
import { matchPortrait } from '../../shared/portrait-match'
import { isDemoWorkspace } from '../db'

const CACHE_TTL_MS = 30_000

interface PortraitCatalog {
  expiresAt: number
  jpgSlugs: Set<string>
  webp1080Slugs: Set<string>
  thumbSlugs: Set<string>
}

let cachedCatalog: PortraitCatalog | null = null

function resolveStaffDirs(): string[] {
  const cwd = process.cwd()
  return [path.resolve(cwd, 'public', 'staff'), path.resolve(cwd, 'dist', 'web', 'staff')]
}

/** The demo account shows invented people: the photo of a real colleague never belongs to one of them. */
const NO_PORTRAITS: PortraitCatalog = { expiresAt: 0, jpgSlugs: new Set(), webp1080Slugs: new Set(), thumbSlugs: new Set() }

function loadPortraitCatalog(): PortraitCatalog {
  if (isDemoWorkspace()) return NO_PORTRAITS
  const now = Date.now()
  if (cachedCatalog && cachedCatalog.expiresAt > now) {
    return cachedCatalog
  }

  const jpgSlugs = new Set<string>()
  const webp1080Slugs = new Set<string>()
  const thumbSlugs = new Set<string>()

  for (const dir of resolveStaffDirs()) {
    if (!fs.existsSync(dir)) continue
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile()) continue
        const lower = entry.name.toLowerCase()
        if (lower.endsWith('.jpg')) {
          const slug = lower.slice(0, -4)
          if (slug) jpgSlugs.add(slug)
        } else if (lower.endsWith('-portrait-1080.webp')) {
          const slug = lower.slice(0, -'-portrait-1080.webp'.length)
          if (slug) webp1080Slugs.add(slug)
        }
      }
      const mainDir = path.join(dir, 'main')
      if (fs.existsSync(mainDir)) {
        for (const entry of fs.readdirSync(mainDir, { withFileTypes: true })) {
          if (!entry.isFile()) continue
          const lower = entry.name.toLowerCase()
          if (lower.endsWith('-sm.webp')) {
            const slug = lower.slice(0, -'-sm.webp'.length)
            if (slug) thumbSlugs.add(slug)
          }
        }
      }
    } catch {
      /* ignore transient filesystem read errors */
    }
  }

  cachedCatalog = {
    expiresAt: now + CACHE_TTL_MS,
    jpgSlugs,
    webp1080Slugs,
    thumbSlugs,
  }
  return cachedCatalog
}

export function listAvailableStaffPortraitSlugs(): string[] {
  return Array.from(loadPortraitCatalog().jpgSlugs).sort()
}

export interface ResolvedStaffPortrait {
  slug: string | null
  avatarUrl: string
  portraitUrl: string
  thumbUrl: string
}

function buildPortraitUrls(slug: string, cat: PortraitCatalog): ResolvedStaffPortrait {
  const avatarUrl = `/staff/${slug}.jpg`
  const portraitUrl = cat.webp1080Slugs.has(slug) ? `/staff/${slug}-portrait-1080.webp` : avatarUrl
  const thumbUrl = cat.thumbSlugs.has(slug) ? `/staff/main/${slug}-sm.webp` : avatarUrl
  return { slug, avatarUrl, portraitUrl, thumbUrl }
}

/**
 * Dynamically resolves a user's portrait against installed `/staff/<slug>.jpg` files at runtime
 * without hardcoding any personal staff names in source code.
 */
export function resolveServerStaffPortrait(opts: {
  explicitPhoto?: string | null
  name?: string | null
  email?: string | null
}): ResolvedStaffPortrait | null {
  const explicit = String(opts.explicitPhoto || '').trim()
  if (
    explicit &&
    (explicit.startsWith('/') ||
      explicit.startsWith('http://') ||
      explicit.startsWith('https://') ||
      explicit.startsWith('data:image/'))
  ) {
    return {
      slug: null,
      avatarUrl: explicit,
      portraitUrl: explicit,
      thumbUrl: explicit,
    }
  }

  const cat = loadPortraitCatalog()
  const slug = matchPortrait(opts.name, opts.email, cat.jpgSlugs)
  return slug ? buildPortraitUrls(slug, cat) : null
}

/** The photo on a person's business card: the one they uploaded, else the one that came with the system. */
export const cardPhoto = (c: { photo_stored?: string | null; portrait_url?: string | null; full_name?: string | null; email?: string | null }): string =>
  resolveServerStaffPortrait({ explicitPhoto: c.photo_stored || c.portrait_url, name: c.full_name, email: c.email })?.portraitUrl ?? ''
