// Live Dubai property & UAE mortgage headlines for the partner hub sign-in page.
// Pulled from public Google News RSS searches, cached in memory, never blocks a request for long.

import { isDemoWorkspace } from '../db'
import { outsideFetch } from './net-guard'

export interface NewsItem {
  title: string
  url: string
  source: string
  publishedAt: string | null
  topic: string
}

export interface NewsFeed {
  items: NewsItem[]
  fetchedAt: string
  live: boolean
}

const FEEDS: Array<{ topic: string; q: string }> = [
  { topic: 'Mortgages', q: 'UAE mortgage OR "home loan" Dubai' },
  { topic: 'Property', q: 'Dubai property market' },
  { topic: 'Rates', q: 'EIBOR OR "UAE central bank" interest rate' },
  { topic: 'Regulation', q: 'Dubai Land Department OR RERA Dubai' },
]

const TTL_MS = 30 * 60 * 1000
// A failed fetch (e.g. a cold instance timing out) is retried soon instead of waiting a full TTL.
const EMPTY_RETRY_MS = 2 * 60 * 1000
const FETCH_TIMEOUT_MS = 4500
let cache: NewsFeed | null = null
let inflight: Promise<NewsFeed> | null = null

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'))
  return m ? decodeEntities(m[1]) : ''
}

/** Parses RSS 2.0 items. Only https links are kept; titles are plain text. */
export function parseRss(xml: string, topic: string): NewsItem[] {
  const out: NewsItem[] = []
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = m[1]
    let title = tag(block, 'title')
    const url = tag(block, 'link')
    let source = tag(block, 'source')
    if (!title || !/^https:\/\//i.test(url)) continue
    // Google News appends " - Source" to titles.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3))
    else if (!source) {
      const dash = title.lastIndexOf(' - ')
      if (dash > 20) {
        source = title.slice(dash + 3)
        title = title.slice(0, dash)
      }
    }
    const pub = Date.parse(tag(block, 'pubDate'))
    out.push({
      title: title.slice(0, 220),
      url,
      source: (source || 'News').slice(0, 60),
      publishedAt: Number.isFinite(pub) ? new Date(pub).toISOString() : null,
      topic,
    })
  }
  return out
}

const RELEVANT = /mortgag|propert|real estate|home|housing|eibor|interest rate|base rate|central bank|dld|land department|rera|loan|villa|apartment|rent|off-plan|developer|realty|transaction|lender|bank/i

/** Keeps only headlines about property, mortgages, rates or regulation. */
export function isRelevant(item: NewsItem): boolean {
  return RELEVANT.test(item.title)
}

/** Newest first, one copy of each headline, at most `limit`. */
export function mergeNews(lists: NewsItem[][], limit = 24): NewsItem[] {
  const seen = new Set<string>()
  const all = lists.flat().filter(isRelevant).filter(i => {
    const k = i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  all.sort((a, b) => (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0))
  return all.slice(0, limit)
}

async function fetchFeed(topic: string, q: string): Promise<NewsItem[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:14d`)}&hl=en-AE&gl=AE&ceid=AE:en`
  const res = await outsideFetch(url, {
    headers: { Accept: 'application/rss+xml, application/xml', 'User-Agent': 'BetterwayHub/1.0 (+news bulletin)' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) return []
  return parseRss((await res.text()).slice(0, 600_000), topic).slice(0, 10)
}

async function refresh(): Promise<NewsFeed> {
  const results = await Promise.allSettled(FEEDS.map(f => fetchFeed(f.topic, f.q)))
  const items = mergeNews(results.map(r => (r.status === 'fulfilled' ? r.value : [])))
  const feed: NewsFeed = { items, fetchedAt: new Date().toISOString(), live: items.length > 0 }
  // Keep the last good bulletin when a refresh comes back empty.
  cache = feed.live || !cache ? feed : { ...cache, fetchedAt: feed.fetchedAt }
  return cache
}

/** Cached bulletin; refreshes in the background once stale. */
export async function getDubaiNews(): Promise<NewsFeed> {
  // The demo account reads what is already here and never fetches, so it cannot empty the bulletin of the real system.
  if (isDemoWorkspace()) return cache ?? { items: [], fetchedAt: new Date().toISOString(), live: false }
  const fresh = cache && Date.now() - Date.parse(cache.fetchedAt) < (cache.live ? TTL_MS : EMPTY_RETRY_MS)
  if (fresh && cache) return cache
  if (!inflight) inflight = refresh().finally(() => (inflight = null))
  if (cache) return cache
  return inflight
}
