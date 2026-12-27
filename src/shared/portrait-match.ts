/**
 * Finds the photo that came with the system for a person, by name or by e-mail address. The server and the browser use
 * the same rule, so every screen shows the same face, and never the face of a colleague with the same first name.
 */
const ROLE_ADDRESSES = new Set(
  'admin administrator office manager sales operations ops hr marketing it advisor advisor1 advisor2 advisor3 owner coowner founder partner info support hello contact careers compliance finance accounts team desk'.split(' '),
)

export const portraitKey = (raw: string | null | undefined): string =>
  String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** "Sam Hill" is not "sam-stone". Without a family name, or with only its first letter, nothing speaks against it. */
function otherFamilyName(nameKey: string, photo: string): boolean {
  const family = nameKey.split('-').slice(1).filter(w => w.length > 2)
  const theirs = photo.split('-').slice(1)
  return family.length > 0 && !family.some(w => theirs.some(t => t.startsWith(w) || w.startsWith(t)))
}

export function matchPortrait(name: string | null | undefined, email: string | null | undefined, photos: ReadonlySet<string> | null): string | null {
  if (!photos?.size) return null
  const byName = portraitKey(name)
  if (byName && photos.has(byName)) return byName
  const byEmail = portraitKey(String(email || '').split('@')[0])
  if (!byEmail) return null
  if (photos.has(byEmail)) return byEmail
  if (byEmail.length < 4 || ROLE_ADDRESSES.has(byEmail)) return null
  const found = [...photos].filter(p => p.startsWith(`${byEmail}-`))
  return found.length === 1 && !otherFamilyName(byName, found[0]!) ? found[0]! : null
}
