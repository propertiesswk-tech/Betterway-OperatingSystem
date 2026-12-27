/**
 * A person's name, job title, number and photo are kept in three places: the account, the staff file and the
 * business card. Whoever changes one of them, the others follow here, so every screen shows the same person.
 */
import { q } from '../db'
import { nowIso } from '../util'
import { portraitKey } from '../../shared/portrait-match'
import { resolveServerStaffPortrait } from './staff-portraits'

export interface IdentityChange {
  name?: string
  title?: string
  phone?: string
}
const PLACES = {
  users: { name: 'name', title: 'designation', phone: 'phone', key: 'id' },
  employees: { name: 'name', title: 'designation', phone: 'phone', key: 'user_id' },
  digital_cards: { name: 'full_name', title: 'designation', phone: 'phone', key: 'user_id' },
} as const
export type IdentityPlace = keyof typeof PLACES

const same = (part: keyof IdentityChange, a: string, b: string) => (part === 'phone' ? a.replace(/\D/g, '') === b.replace(/\D/g, '') : a.trim().toLowerCase() === b.trim().toLowerCase())

/**
 * Carries a change from one place to the other two. The staff file only follows where it said the same before
 * (or nothing): it can hold the full name of the passport or a private number, and those stay.
 */
export function spreadIdentity(from: IdentityPlace, userId: number | null | undefined, now: IdentityChange, before: IdentityChange): void {
  if (!userId) return
  const parts = (['name', 'title', 'phone'] as const).filter(p => now[p]?.trim() && now[p] !== before[p])
  if (!parts.length) return
  for (const place of Object.keys(PLACES) as IdentityPlace[]) {
    if (place === from) continue
    const c = PLACES[place]
    for (const row of q.all<Record<string, any>>(`SELECT * FROM ${place} WHERE ${c.key} = ? AND deleted_at IS NULL`, userId)) {
      const wanted = parts.filter(p => {
        const has = String(row[c[p]] ?? '')
        return has !== now[p] && (place !== 'employees' || !has.trim() || same(p, has, before[p] ?? ''))
      })
      if (!wanted.length) continue
      q.run(`UPDATE ${place} SET ${wanted.map(p => `${c[p]} = ?`).join(', ')}, version = version + 1, updated_at = ? WHERE id = ?`, ...wanted.map(p => now[p]), nowIso(), row.id)
    }
  }
}

/** The name, title and number a record of one of the three places holds. */
export const identityOf = (place: IdentityPlace, rec: Record<string, any>): IdentityChange => {
  const c = PLACES[place]
  return { name: String(rec[c.name] ?? ''), title: String(rec[c.title] ?? ''), phone: String(rec[c.phone] ?? '') }
}

/** The photos people uploaded, by the name and the e-mail name they are shown with. */
export function uploadedStaffPhotos(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const u of q.all<{ name: string; email: string; photo_stored: string }>(
    `SELECT name, email, photo_stored FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL AND photo_stored LIKE '/%'`,
  ))
    for (const key of [portraitKey(u.name), u.email.trim().toLowerCase()]) if (key) out[key] = u.photo_stored
  return out
}

/** The photo of every member of staff by account number: the uploaded one, else the one that came with the system. */
export function staffPhotosById(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const u of q.all<{ id: number; name: string; email: string; photo_stored: string | null }>(`SELECT id, name, email, photo_stored FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)) {
    const url = resolveServerStaffPortrait({ explicitPhoto: u.photo_stored, name: u.name, email: u.email })?.avatarUrl
    if (url) out[u.id] = url
  }
  return out
}
