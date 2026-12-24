import { config } from '../config'

/**
 * The picture and text shown when a link is shared on WhatsApp, Facebook, LinkedIn or X. Those services do not run
 * the app and ignore relative picture addresses, so the tags must be complete in the page as the server sends it.
 * Everything that is not a Hub page keeps the general card in index.html. The pictures (public/brand/share-*.jpg)
 * are rendered by scripts/media/og-cards.mjs in the website repository.
 */
const CARDS = {
  hub: { title: 'Betterway Hub', description: 'One door for clients and partners: apply, sign in and follow every step.' },
  client: { title: 'Your mortgage · Betterway Hub', description: 'Apply in about 5 minutes, upload your documents and follow every step on your own page.' },
  partner: { title: 'Partners · Betterway Hub', description: 'Send us your client, follow the case live and see when you are paid.' },
} as const

/** Same choice as firstDoor() in src/web/pages/partner-portal/HubSignIn.tsx. */
export function shareCardFor(url: string, host: string): keyof typeof CARDS | null {
  const [path = '/', query = ''] = url.split('?')
  const onHubHost = /^hub\./i.test(host)
  if (!onHubHost && !/^\/(hub|portal|partner-portal)(\/|$)/.test(path)) return null
  const q = new URLSearchParams(query)
  const who = q.get('for')
  if (who === 'client' || who === 'partner') return who
  if (/^\/portal(\/|$)/.test(path)) return 'client'
  if (/^\/partner-portal(\/|$)/.test(path) || /\/(register|apply)\b/.test(path) || q.has('invite') || q.has('ref')) return 'partner'
  return 'hub'
}

export function withShareCard(html: string, url: string, host: string): string {
  const key = shareCardFor(url, host)
  if (!key) return html
  const { title, description } = CARDS[key]
  const tags = { 'og:title': title, 'og:description': description, 'og:image': `${config.hubUrl}/brand/share-${key}.jpg` }
  return Object.entries(tags).reduce(
    (out, [name, value]) => out.replace(new RegExp(`(<meta property="${name}" content=")[^"]*`), (_m, start: string) => start + value),
    html,
  )
}
