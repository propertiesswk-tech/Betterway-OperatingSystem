/**
 * A person's own changes to their cards, badge, banners, posts and signature: the words, what is shown, one extra
 * line and an own picture. Kept once, so the web, the phone app, the Hub, the print files and the ZIP show the same.
 * Only what differs from Betterway's own design is kept: when the company improves a text, everybody else follows.
 */
import crypto from 'node:crypto'
import { z } from 'zod'
import { type Design, type DesignEdits, designById, PARTS, type Part, type Point, SIGNATURE } from '../brand/studio'
import { isDemoWorkspace, q } from '../db'
import { removeStored, storage } from '../integrations/storage'
import { bad, notFound, nowIso, safeJson } from '../util'
import { cleanJpeg } from './staff-photo'

export type Owner = `card:${number}` | `partner:${number}`
type Editable = Pick<Design, 'id' | 'name' | 'parts' | 'line' | 'headline' | 'subline' | 'points' | 'picture'>

const PICTURE_RE = /^[a-f0-9]{32}\.jpg$/
const words = (most: number) => z.string().transform(s => s.replace(/[\s\p{Cc}]+/gu, ' ').trim()).pipe(z.string().max(most, `Use no more than ${most} letters`))
const shape = z.object({
  headline: words(90).optional(),
  subline: words(180).optional(),
  line: words(90).optional(),
  points: z.array(z.tuple([words(40), words(90)])).max(4).optional(),
  show: z.partialRecord(z.enum(Object.keys(PARTS) as [Part, ...Part[]]), z.boolean()).optional(),
  picture: z.union([z.literal(''), z.string().regex(PICTURE_RE)]).optional(),
  at: z.number().min(0).max(1).optional(),
})

export function editable(id: string): Editable {
  const d = id === SIGNATURE.id ? SIGNATURE : designById(id)
  if (!d) throw notFound('This design does not exist')
  return d
}

interface Row { design: string; edits: string; draft: string }
const rowOf = (owner: Owner, design: string) => q.get<Row>(`SELECT design, edits, draft FROM card_designs WHERE owner = ? AND design = ?`, owner, design)
/** The demo account keeps them until the next day: it can start again with the designs of this morning. */
const dropPicture = async (name: string) => {
  if (!isDemoWorkspace()) await removeStored(`card-pictures/${name}`)
}
const read = (r: Row | undefined): DesignEdits => safeJson<DesignEdits>(r?.edits, {})

/** Every design this card has changes for. */
export function savedEdits(owner: Owner): Record<string, DesignEdits> {
  return Object.fromEntries(q.all<Row>(`SELECT design, edits, draft FROM card_designs WHERE owner = ?`, owner).map(r => [r.design, read(r)]).filter(([, e]) => Object.keys(e).length))
}
/** The same for all staff cards at once, by card number. */
export function savedEditsOfCards(): Map<number, Record<string, DesignEdits>> {
  const out = new Map<number, Record<string, DesignEdits>>()
  for (const r of q.all<Row & { owner: string }>(`SELECT owner, design, edits, draft FROM card_designs WHERE owner LIKE 'card:%' ORDER BY owner, design`)) {
    const edits = read(r)
    if (!Object.keys(edits).length) continue
    const id = Number(r.owner.slice(5))
    out.set(id, { ...out.get(id), [r.design]: edits })
  }
  return out
}

/** Keeps what this design can use and what differs from it. A picture must be one that was uploaded for this very design. */
function clean(d: Editable, raw: unknown, row: Row | undefined): DesignEdits {
  const b = shape.parse(raw ?? {})
  const out: DesignEdits = {}
  if (d.headline && b.headline && b.headline !== d.headline) out.headline = b.headline
  if (d.subline && b.subline !== undefined && b.subline !== d.subline) out.subline = b.subline
  if (d.line && b.line) {
    if (b.line.length > d.line) throw bad(`Use no more than ${d.line} letters for the extra line`)
    out.line = b.line
  }
  if (d.points && b.points) {
    if (b.points.length !== d.points.length) throw bad('Something is missing. Close this window and open it again.')
    if (JSON.stringify(b.points) !== JSON.stringify(d.points)) out.points = b.points as Point[]
  }
  const show = Object.fromEntries(Object.entries(b.show ?? {}).filter(([k, v]) => k in d.parts && d.parts[k as Part] !== v))
  if (Object.keys(show).length) out.show = show
  if (d.picture && b.picture) {
    if (b.picture !== read(row).picture && b.picture !== row?.draft) throw bad('Choose the picture again')
    out.picture = b.picture
    if (b.at !== undefined && b.at !== 0.5) out.at = b.at
  }
  return out
}

/** What to draw: the saved changes, or the ones being typed in the editor (`?edit=`). Older apps send only two texts. */
export function editsFor(owner: Owner, design: string, query: Record<string, unknown>): DesignEdits {
  const d = editable(design)
  const row = rowOf(owner, design)
  if (typeof query.edit === 'string') {
    let raw: unknown
    try {
      raw = JSON.parse(query.edit)
    } catch {
      throw bad('This picture could not be drawn')
    }
    return clean(d, raw, row)
  }
  const typed = (k: 'headline' | 'subline', most: number) => (typeof query[k] === 'string' ? { [k]: String(query[k]).slice(0, most) } : {})
  return { ...read(row), ...typed('headline', 90), ...typed('subline', 180) }
}

function write(owner: Owner, design: string, set: { edits?: DesignEdits; draft?: string }, userId: number | null): void {
  q.run(`INSERT INTO card_designs(owner, design, updated_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, owner, design, nowIso())
  if (set.edits) q.run(`UPDATE card_designs SET edits = ? WHERE owner = ? AND design = ?`, JSON.stringify(set.edits), owner, design)
  if (set.draft !== undefined) q.run(`UPDATE card_designs SET draft = ? WHERE owner = ? AND design = ?`, set.draft, owner, design)
  q.run(`UPDATE card_designs SET updated_at = ?, updated_by = ? WHERE owner = ? AND design = ?`, nowIso(), userId, owner, design)
}

/** Saves the changes; `null` brings Betterway's own design back. Pictures nobody uses any more are deleted. */
export async function saveEdits(owner: Owner, design: string, raw: unknown, userId: number | null): Promise<{ edits: DesignEdits; changed: boolean }> {
  const d = editable(design)
  const row = rowOf(owner, design)
  const before = read(row)
  const edits = raw === null ? {} : clean(d, raw, row)
  write(owner, design, { edits, draft: '' }, userId)
  for (const name of new Set([before.picture, row?.draft])) if (name && name !== edits.picture) await dropPicture(name)
  return { edits, changed: JSON.stringify(before) !== JSON.stringify(edits) }
}

/** Keeps an own picture for one design. It is only used once the changes are saved. */
export async function keepDesignPicture(owner: Owner, design: string, file: Buffer, userId: number | null): Promise<string> {
  const d = editable(design)
  if (!d.picture) throw bad('This design has no picture to replace')
  const jpeg = await cleanJpeg(file, { longest: 2000, smallest: 600 })
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`
  await storage.putObject(`card-pictures/${name}`, jpeg, 'image/jpeg')
  const row = rowOf(owner, design)
  write(owner, design, { draft: name }, userId)
  if (row?.draft && row.draft !== read(row).picture) await dropPicture(row.draft)
  return name
}
/** Pictures that were chosen in the editor and never saved are gone after a day. */
export async function forgetUnsavedPictures(): Promise<void> {
  const before = new Date(Date.now() - 86_400_000).toISOString()
  for (const r of q.all<Row & { owner: Owner }>(`SELECT owner, design, edits, draft FROM card_designs WHERE draft <> '' AND updated_at < ?`, before)) {
    q.run(`UPDATE card_designs SET draft = '' WHERE owner = ? AND design = ?`, r.owner, r.design)
    if (r.draft !== read(r).picture) await dropPicture(r.draft)
  }
}

/** The name, company and number a partner wants on their pictures. */
const contactShape = z.object({ name: words(80), company: words(80), phone: words(80), email: words(80) })
export type PartnerContact = z.infer<typeof contactShape>
export const savedContact = (owner: Owner): Partial<PartnerContact> => safeJson<Partial<PartnerContact>>(rowOf(owner, 'contact')?.edits, {})
export function saveContact(owner: Owner, raw: unknown): PartnerContact {
  const contact = contactShape.parse(raw ?? {})
  if (!contact.name) throw bad('Enter the name that is shown on your pictures')
  write(owner, 'contact', { edits: contact as DesignEdits }, null)
  return contact
}

export const designPicture = async (name: string | undefined): Promise<Buffer | null> => (name && PICTURE_RE.test(name) ? storage.getObject(`card-pictures/${name}`).catch(() => null) : null)
