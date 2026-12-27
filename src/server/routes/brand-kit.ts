/**
 * Business cards, badges, banners and posts for staff and partners. The pictures come from brand/studio.ts,
 * so the OS, the phone app and the Betterway Hub show and save exactly the same thing.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { normalizePhone } from '../../shared/bulk-parser'
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_NAME,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '../../shared/corporate-footer'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { phoneText } from '../../shared/phone'
import { type Design, type DesignEdits, type DesignInput, type DesignPerson, DESIGNS, designById, drawDesign, drawPortrait, type Part, PARTS, printPdf, SIGNATURE, shows } from '../brand/studio'
import { config } from '../config'
import { q, runInDb } from '../db'
import { designPicture, editable, editsFor, keepDesignPicture, type Owner, savedContact, saveContact, savedEdits, savedEditsOfCards, saveEdits } from '../domain/card-designs'
import { buildPublicRatesResponse, latestDbEiborSnapshot } from '../domain/live-rates-db'
import { dropStaffPhoto, keepStaffPhoto, MAX_PHOTO_BYTES, staffPhotoBytes } from '../domain/staff-photo'
import { pingEntityChange } from '../lib/live-data'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { spreadIdentity } from '../lib/staff-identity'
import { cardPhoto } from '../lib/staff-portraits'
import { clampString } from '../lib/website-security'
import { notify } from '../notify'
import { bad, forbidden, HttpError, notFound, nowIso } from '../util'
import { logAudit, reqCtx } from './helpers'

interface CardRow {
  id: number
  slug: string
  user_id: number | null
  full_name: string
  name_ar: string | null
  designation: string
  email: string
  phone: string
  portrait_url: string | null
  linkedin_url: string | null
  emp_code: string | null
  photo_stored: string | null
  role_name: string | null
}
const CARD_SQL = `SELECT c.id, c.slug, c.user_id, c.full_name, c.name_ar, c.designation, c.email, c.phone, c.portrait_url, c.linkedin_url, u.emp_code, u.photo_stored, r.name AS role_name
  FROM digital_cards c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN roles r ON r.id = u.role_id
  WHERE c.deleted_at IS NULL AND c.active = 1`

/** Every active member of staff has a card, also those whose account is older than the cards. */
function ensureMyCard(user: { id: number; name: string; email: string }): CardRow | undefined {
  const mine = () => q.get<CardRow>(`${CARD_SQL} AND (c.user_id = ? OR lower(c.email) = ?) ORDER BY CASE WHEN c.user_id = ? THEN 0 ELSE 1 END, CASE WHEN lower(c.email) = ? THEN 0 ELSE 1 END, c.id LIMIT 1`, user.id, user.email.toLowerCase(), user.id, user.email.toLowerCase())
  const found = mine()
  if (found) return found
  // A card that was switched off on purpose stays off.
  if (q.get(`SELECT id FROM digital_cards WHERE user_id = ? OR lower(email) = ?`, user.id, user.email.toLowerCase())) return undefined
  const u = q.get<{ designation: string | null; phone: string | null }>(`SELECT designation, phone FROM users WHERE id = ?`, user.id)
  const base = user.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `staff-${user.id}`
  const slug = q.get(`SELECT id FROM digital_cards WHERE slug = ?`, base) ? `${base}-${user.id}` : base
  q.insert(
    `INSERT INTO digital_cards(slug, user_id, full_name, designation, email, phone, vcard_enabled, active, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
    slug, user.id, user.name, u?.designation || 'Mortgage Advisor', user.email, u?.phone || '', nowIso(), nowIso(), user.id,
  )
  return mine()
}

async function photoBytes(c: CardRow): Promise<Buffer | null> {
  const url = cardPhoto(c)
  const uploaded = await staffPhotoBytes(url)
  if (uploaded) return uploaded
  if (url.startsWith('data:image/')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  if (!url.startsWith('/')) return null
  // Only pictures inside the public folder, whatever the stored address says.
  const root = path.resolve(process.cwd(), 'public')
  const file = path.resolve(root, `.${decodeURIComponent(url.split('?')[0])}`)
  if (!file.startsWith(root + path.sep) || !/\.(jpe?g|png|webp)$/i.test(file)) return null
  return fs.promises.readFile(file).catch(() => null)
}
const cardLink = (slug: string) => `${config.publicUrl.replace(/\/+$/, '')}/card/${encodeURIComponent(slug)}`
const ownerOf = (c: CardRow): Owner => `card:${c.id}`
const personOf = async (c: CardRow): Promise<DesignPerson> => ({
  name: c.full_name,
  nameAr: c.name_ar || undefined,
  title: c.designation,
  phone: c.phone,
  email: c.email,
  staffNo: c.emp_code || undefined,
  photo: await photoBytes(c),
  link: cardLink(c.slug),
})

function ratesNow(): DesignInput['rates'] {
  const r = buildPublicRatesResponse(latestDbEiborSnapshot(getDefaultLiveRatesSnapshot()))
  const eibor = r.eibor as Record<string, unknown>
  const pct = (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)}%` : '–')
  const day = String(eibor.effectiveDate || r.fetchedAt || nowIso()).slice(0, 10)
  return {
    fixed: pct(r.bestFixedPct),
    eibor: pct(eibor['3m']),
    asOf: new Date(`${day}T00:00:00+04:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' }),
  }
}

// The last pictures drawn, so that opening the page twice does not draw everything twice.
const drawn = new Map<string, Buffer>()
async function remember(what: unknown, photo: Buffer | null | undefined, draw: () => Promise<Buffer>): Promise<Buffer> {
  const key = JSON.stringify([what, photo ? crypto.createHash('sha1').update(photo).digest('hex') : ''])
  const known = drawn.get(key)
  if (known) return known
  const png = await draw()
  drawn.set(key, png)
  if (drawn.size > 80) drawn.delete(drawn.keys().next().value as string)
  return png
}
/** Everything the drawing needs: the person, their own changes and, for the rates, today's figures. */
async function inputOf(id: string, person: DesignPerson, look: DesignInput['look'], edits: DesignEdits): Promise<DesignInput> {
  return { ...edits, person, look, picture: await designPicture(edits.picture), ...(id === 'rates' && { rates: ratesNow() }) }
}
function picture(id: string, person: DesignPerson, look: DesignInput['look'], edits: DesignEdits, scale: number): Promise<Buffer> {
  const { photo, ...words } = person
  return remember([id, scale, look, edits, words, id === 'rates' && ratesNow()], photo, async () => drawDesign(id, await inputOf(id, person, look, edits), scale))
}

const fileName = (person: string, what: string, ext: string) => `betterway-${what}-${person.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card'}.${ext}`
function sendFile(req: FastifyRequest, reply: FastifyReply, body: Buffer, type: string, name: string) {
  const save = (req.query as Record<string, unknown>)?.save === '1'
  return reply
    .header('Content-Type', type)
    .header('Cache-Control', 'private, max-age=60')
    .header('Content-Disposition', `${save ? 'attachment' : 'inline'}; filename="${name}"`)
    .send(body)
}
/** The choices in the address: colours and preview size, and while somebody is editing, what they typed so far. */
function choices(req: FastifyRequest): { look: 'light' | 'dark'; scale: number; typed: Record<string, unknown> } {
  const v = (req.query ?? {}) as Record<string, unknown>
  return { look: v.look === 'dark' ? 'dark' : 'light', scale: v.small === '1' ? 0.5 : 1, typed: v }
}
/** What can be changed on a design, for the editor in the browser and in the app. */
const fields = (d: Pick<Design, 'headline' | 'subline' | 'points' | 'parts' | 'line' | 'picture'>, without: readonly Part[] = []) => ({
  headline: d.headline ?? null,
  subline: d.subline ?? null,
  points: d.points ?? null,
  line: d.line ?? 0,
  picture: Boolean(d.picture),
  parts: (Object.keys(PARTS) as Part[]).filter(p => p in d.parts && !without.includes(p)).map(p => ({ id: p, label: PARTS[p], on: d.parts[p]! })),
})
const listed = (d: Design) => ({ id: d.id, name: d.name, use: d.use, w: d.w, h: d.h, group: d.group, looks: d.looks, print: Boolean(d.mm), ...fields(d) })
const previewScale = (d: Design, small: number) => (small === 1 ? 1 : Math.min(1, 900 / Math.max(d.w, d.h)))

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
/** The e-mail signature: a plain table, because e-mail programs understand nothing newer. */
export function emailSignature(p: DesignPerson, edits: DesignEdits = {}, more: { linkedin?: string | null; photoUrl?: string } = {}): string {
  const on = (part: Part) => shows(SIGNATURE, part, edits.show)
  const site = BW_COMPANY_PRIMARY_WEBSITE
  const base = config.publicUrl.replace(/\/+$/, '')
  const link = 'color:#0E6954;text-decoration:none'
  return `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;color:#070E1A;font-size:13px;line-height:1.55">
<tr><td style="padding:0 0 12px"><a href="https://${site}"><img src="${base}/brand/logo-email.png" width="150" height="42" alt="Betterway Mortgages" style="display:block;border:0;width:150px;height:auto"></a></td></tr>
${on('photo') && more.photoUrl ? `<tr><td style="padding:0 0 8px"><img src="${esc(more.photoUrl)}" width="72" height="72" alt="${esc(p.name)}" style="display:block;border:0;width:72px;height:72px"></td></tr>\n` : ''}<tr><td style="font-size:16px;font-weight:bold">${esc(p.name)}${on('nameAr') && p.nameAr ? ` &nbsp;<span dir="rtl" lang="ar" style="font-weight:normal">${esc(p.nameAr)}</span>` : ''}</td></tr>
<tr><td style="color:#0E6954${edits.line ? '' : ';padding-bottom:8px'}">${esc(p.title)}</td></tr>
${edits.line ? `<tr><td style="color:#516075;padding-bottom:8px">${esc(edits.line)}</td></tr>\n` : ''}<tr><td><a href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}" style="color:#070E1A;text-decoration:none">${esc(phoneText(p.phone))}</a> &nbsp;·&nbsp; <a href="mailto:${esc(p.email)}" style="${link}">${esc(p.email)}</a></td></tr>
<tr><td><a href="https://${site}" style="${link}">${site}</a>${p.link ? ` &nbsp;·&nbsp; <a href="${esc(p.link)}" style="${link}">Save my contact</a>` : ''}${on('linkedin') && more.linkedin ? ` &nbsp;·&nbsp; <a href="${esc(more.linkedin)}" style="${link}">LinkedIn</a>` : ''}</td></tr>
<tr><td style="color:#516075;font-size:11px;padding-top:8px">${esc(BW_COMPANY_NAME)} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}${on('address') ? `<br>${esc(BW_COMPANY_ADDRESS)}` : ''}</td></tr>
</table>`
}

/** The signature of a card. The photo is a picture on our server, so a new photo also shows in letters sent before. */
async function signatureOf(c: CardRow, edits: DesignEdits): Promise<string> {
  const base = config.publicUrl.replace(/\/+$/, '')
  return emailSignature(await personOf(c), edits, {
    linkedin: c.linkedin_url,
    photoUrl: cardPhoto(c) ? `${base}/api/v1/public/signature-photo/${encodeURIComponent(c.slug)}.png` : undefined,
  })
}

/** Files a print shop or a person can ask for as PDF. */
const PRINT: Record<string, string[]> = { card: ['card-front', 'card-back'], badge: ['badge'], flyer: ['flyer'] }
const PARTNER_DESIGNS = ['share', 'post', 'rates', 'story', 'banner', 'flyer']

/** What a person may change on a card: HR, the office admin and Owners everything, everyone else the personal part of their own. */
type Right = 'all' | 'own' | ''
const details = z.object({
  name: z.string().trim().min(2, 'Enter the full name').max(90, 'The name is too long').optional(),
  nameAr: z.string().trim().max(90).optional(),
  title: z.string().trim().min(2, 'Enter the job title').max(90, 'The job title is too long').optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().toLowerCase().email('Enter a correct e-mail address').max(120).optional(),
  linkedin: z.string().trim().max(200).optional(),
})
const OFFICE_ONLY = { name: 'name', title: 'job title', email: 'e-mail address' } as const
const COLUMN = { name: 'full_name', nameAr: 'name_ar', title: 'designation', phone: 'phone', email: 'email', linkedin: 'linkedin_url' } as const
const WORDS = { name: 'name', nameAr: 'Arabic name', title: 'job title', phone: 'number', email: 'e-mail address', linkedin: 'LinkedIn page' } as const

function cleanPhone(raw: string): string {
  const text = phoneText(normalizePhone(raw))
  const digits = text.replace(/\D/g, '')
  if (!/^[+\d\s().-]+$/.test(text) || digits.length < 7 || digits.length > 15) throw bad('Enter the number with its country code, for example +971 50 123 4567')
  return text
}
function cleanLinkedin(raw: string): string {
  if (!raw) return ''
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    throw bad('Copy the address of the LinkedIn page, for example linkedin.com/in/name')
  }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname) || url.username || url.port) throw bad('This is not a LinkedIn address. It looks like linkedin.com/in/name')
  return `https://${url.hostname.toLowerCase()}${url.pathname}`
}

export const brandKitRoutes: FastifyPluginAsync = async app => {
  const staff = (req: FastifyRequest) => {
    if (!req.user || req.user.party_id) throw forbidden('Only Betterway staff can open this')
    return req.user
  }
  const cardBySlug = (req: FastifyRequest): CardRow => {
    staff(req)
    const row = q.get<CardRow>(`${CARD_SQL} AND lower(c.slug) = ?`, clampString((req.params as { slug: string }).slug, 80).toLowerCase())
    if (!row) throw notFound('This card is not active')
    return row
  }
  const rightOn = (user: NonNullable<FastifyRequest['user']>, c: CardRow, mine: boolean): Right => {
    const office = userHasRbacPermission(user, 'governance.hr_360_dossiers')
    if (office && (mine || c.role_name !== 'OWNER' || isOwnerBwUser(user))) return 'all'
    return mine ? 'own' : ''
  }
  const toChange = (req: FastifyRequest, card = cardBySlug(req)) => {
    const user = staff(req)
    const mine = ensureMyCard(user)?.id === card.id
    const right = rightOn(user, card, mine)
    if (!right) throw forbidden(card.role_name === 'OWNER' ? 'Only an Owner changes the card of an Owner' : 'You can change your own card only. HR or the office admin changes the others.')
    return { user, card, right, mine }
  }
  /** Everyone who has the card open sees the change at once; the person hears of it when somebody else made it. */
  const changed = (req: FastifyRequest, card: CardRow, mine: boolean, what: string[]) => {
    logAudit(reqCtx(req), 'digital_cards', card.id, 'update', { changed: what }, card.full_name)
    pingEntityChange('digital_cards', 'update')
    if (card.user_id) for (const entity of ['users', 'employees']) pingEntityChange(entity, 'update')
    if (!mine && card.user_id) notify(card.user_id, 'Your business card was changed', `${req.user!.name} changed your ${what.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Tap to look at it.`, '/digital-cards')
  }

  app.get('/api/v1/brand-kit', async req => {
    const user = staff(req)
    const mine = ensureMyCard(user)
    const people = q.all<CardRow>(`${CARD_SQL} ORDER BY c.full_name`)
    const saved = savedEditsOfCards()
    return {
      ok: true,
      mine: mine?.slug ?? null,
      people: people.map(c => {
        const own = c.id === mine?.id
        const photo = cardPhoto(c)
        const shown = { slug: c.slug, name: c.full_name, nameAr: c.name_ar ?? '', title: c.designation, phone: phoneText(c.phone), email: c.email, linkedin: c.linkedin_url ?? '', photo, staffNo: c.emp_code ?? '' }
        const edits = saved.get(c.id) ?? {}
        return {
          ...shown,
          edits,
          link: cardLink(c.slug),
          mine: own,
          right: rightOn(user, c, own),
          ownPhoto: Boolean(c.photo_stored || c.portrait_url),
          photoWithout: cardPhoto({ full_name: c.full_name, email: c.email }),
          // Part of the address of each picture, so that a change shows at once instead of the picture kept by the browser.
          version: crypto.createHash('sha1').update(JSON.stringify([shown, edits])).digest('hex').slice(0, 12),
        }
      }),
      designs: DESIGNS.map(listed),
      signature: { id: SIGNATURE.id, name: SIGNATURE.name, ...fields(SIGNATURE) },
      canAdd: userHasRbacPermission(user, 'governance.hr_360_dossiers'),
    }
  })

  /** Name, title, number, e-mail and LinkedIn. The address of the card stays, so printed codes keep working. */
  app.put('/api/v1/brand-kit/:slug', async req => {
    const { card, right, mine } = toChange(req)
    const b = details.parse(req.body ?? {})
    if (b.phone !== undefined) b.phone = cleanPhone(b.phone)
    if (b.linkedin !== undefined) b.linkedin = cleanLinkedin(b.linkedin)
    const parts = (Object.keys(COLUMN) as Array<keyof typeof COLUMN>).filter(k => b[k] !== undefined && b[k] !== String(card[COLUMN[k]] ?? ''))
    const closed = right === 'own' && parts.find((k): k is keyof typeof OFFICE_ONLY => k in OFFICE_ONLY)
    if (closed) throw forbidden(`HR or the office admin changes your ${OFFICE_ONLY[closed]}`)
    if (parts.length) {
      q.run(`UPDATE digital_cards SET ${parts.map(k => `${COLUMN[k]} = ?`).join(', ')}, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ?`, ...parts.map(k => b[k] || null), nowIso(), req.user!.id, card.id)
      spreadIdentity('digital_cards', card.user_id, { name: b.name, title: b.title, phone: b.phone }, { name: card.full_name, title: card.designation, phone: card.phone })
      changed(req, card, mine, parts.map(k => WORDS[k]))
    }
    return { ok: true, changed: parts.length }
  })

  const usePhoto = async (req: FastifyRequest, card: CardRow, address: string | null) => {
    const { mine } = toChange(req, card)
    q.run(`UPDATE digital_cards SET portrait_url = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ?`, address, nowIso(), req.user!.id, card.id)
    if (card.user_id) q.run(`UPDATE users SET photo_stored = ?, updated_at = ? WHERE id = ?`, address, nowIso(), card.user_id)
    changed(req, card, mine, ['photo'])
    for (const old of new Set([card.portrait_url, card.photo_stored])) if (old !== address) await dropStaffPhoto(old)
    return { ok: true, photo: cardPhoto({ ...card, portrait_url: address, photo_stored: address }) }
  }
  // `?square=1`: the phone app sends the whole photo and the square around the face is cut here.
  const newPhoto = async (req: FastifyRequest, card: CardRow) => {
    toChange(req, card)
    return usePhoto(req, card, await keepStaffPhoto(await sentPhoto(req), (req.query as Record<string, unknown>)?.square === '1'))
  }
  app.post('/api/v1/brand-kit/:slug/photo', async req => newPhoto(req, cardBySlug(req)))
  app.delete('/api/v1/brand-kit/:slug/photo', async req => usePhoto(req, cardBySlug(req), null))

  /** The photo of a person by account number, or `me`: for every screen that shows a person and not their card. */
  const cardOfUser = (req: FastifyRequest): CardRow => {
    const user = staff(req)
    const raw = (req.params as { user: string }).user
    const id = raw === 'me' ? user.id : Number(raw)
    const who = Number.isInteger(id) ? q.get<{ id: number; name: string; email: string }>(`SELECT id, name, email FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1 AND party_id IS NULL`, id) : undefined
    if (!who) throw notFound('This person has no account')
    const card = ensureMyCard(who)
    if (!card) throw notFound('The business card is switched off. HR or the office admin can switch it on again.')
    return card
  }
  app.get('/api/v1/staff-photo/:user', async req => {
    const card = cardOfUser(req)
    const mine = ensureMyCard(req.user!)?.id === card.id
    return {
      ok: true,
      name: card.full_name,
      photo: cardPhoto(card),
      ownPhoto: Boolean(card.photo_stored || card.portrait_url),
      photoWithout: cardPhoto({ full_name: card.full_name, email: card.email }),
      canChange: Boolean(rightOn(req.user!, card, mine)),
    }
  })
  app.post('/api/v1/staff-photo/:user', async req => newPhoto(req, cardOfUser(req)))
  app.delete('/api/v1/staff-photo/:user', async req => usePhoto(req, cardOfUser(req), null))

  /** Open to everyone, like the page behind the code on a card. The name is random and never used twice. */
  app.get('/api/v1/public/staff-photo/:name', async (req, reply) => {
    const address = `/api/v1/public/staff-photo/${(req.params as { name: string }).name}`
    // The phone apps open a picture without the sign-in, also in the demo account. The name of the file is the key.
    const demo = app.demo.peek()
    const bytes = (await staffPhotoBytes(address)) ?? (demo && (await runInDb(demo, () => staffPhotoBytes(address))))
    if (!bytes) throw notFound('This photo was replaced')
    return reply
      .header('Content-Type', 'image/jpeg')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes)
  })

  /** The small round photo in a signature. Shows what the open page of the card shows, and nothing once the card is off. */
  app.get('/api/v1/public/signature-photo/:file', async (req, reply) => {
    const slug = clampString((req.params as { file: string }).file, 84).toLowerCase().replace(/\.png$/, '')
    const card = q.get<CardRow>(`${CARD_SQL} AND lower(c.slug) = ?`, slug)
    if (!card) throw notFound('This card is not active')
    const person = await personOf(card)
    return reply
      .header('Content-Type', 'image/png')
      .header('Cache-Control', 'public, max-age=3600')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('X-Content-Type-Options', 'nosniff')
      .send(await remember(['signature-photo', person.name], person.photo, () => drawPortrait(person, 216)))
  })

  app.get('/api/v1/brand-kit/:slug/signature', async req => {
    const card = cardBySlug(req)
    return { ok: true, html: await signatureOf(card, editsFor(ownerOf(card), SIGNATURE.id, choices(req).typed)) }
  })

  /** A person's own changes to one design; everybody sees them from then on. DELETE brings Betterway's design back. */
  const editDesign = async (req: FastifyRequest, raw: unknown) => {
    const { card, mine } = toChange(req)
    const design = editable((req.params as { design: string }).design)
    const { edits, changed: different } = await saveEdits(ownerOf(card), design.id, raw, req.user!.id)
    if (different) changed(req, card, mine, [design.name.replace(/^[A-Z](?=[a-z]+\b)/, l => l.toLowerCase())])
    return { ok: true, edits }
  }
  app.put('/api/v1/brand-kit/:slug/designs/:design', async req => editDesign(req, (req.body as { edits?: unknown })?.edits ?? {}))
  app.delete('/api/v1/brand-kit/:slug/designs/:design', async req => editDesign(req, null))
  app.post('/api/v1/brand-kit/:slug/designs/:design/picture', async req => {
    const { card } = toChange(req)
    const design = editable((req.params as { design: string }).design)
    return { ok: true, picture: await keepDesignPicture(ownerOf(card), design.id, await sentPhoto(req), req.user!.id) }
  })

  app.get('/api/v1/brand-kit/:slug/print/:what', async (req, reply) => {
    const ids = PRINT[(req.params as { what: string }).what.replace(/\.pdf$/, '')]
    if (!ids) throw notFound('This design is not made for printing')
    const card = cardBySlug(req)
    const { look, typed } = choices(req)
    const person = await personOf(card)
    const pdf = await printPdf(ids, id => inputOf(id, person, look, editsFor(ownerOf(card), id, ids.length === 1 ? typed : {})))
    return sendFile(req, reply, pdf, 'application/pdf', fileName(card.full_name, (req.params as { what: string }).what.replace(/\.pdf$/, ''), 'pdf'))
  })

  /** Everything in one file: both colours of each design, the PDFs, the signature and the contact file. */
  app.get('/api/v1/brand-kit/:slug/all.zip', async (req, reply) => {
    const card = cardBySlug(req)
    const person = await personOf(card)
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const edits = savedEdits(ownerOf(card))
    for (const d of DESIGNS) for (const look of d.looks) zip.file(`${look === 'dark' ? 'Dark' : 'Light'}/${d.name}.png`, await picture(d.id, person, look, edits[d.id] ?? {}, 1))
    for (const [what, ids] of Object.entries(PRINT)) zip.file(`For printing/${what}.pdf`, await printPdf(ids, id => inputOf(id, person, 'light', edits[id] ?? {})))
    zip.file('E-mail signature.html', await signatureOf(card, edits[SIGNATURE.id] ?? {}))
    return sendFile(req, reply, await zip.generateAsync({ type: 'nodebuffer' }), 'application/zip', fileName(card.full_name, 'all', 'zip'))
  })

  app.get('/api/v1/brand-kit/:slug/:design', async (req, reply) => {
    const id = (req.params as { design: string }).design.replace(/\.png$/, '')
    const d = designById(id)
    if (!d) throw notFound('This design does not exist')
    const card = cardBySlug(req)
    const { look, scale, typed } = choices(req)
    const png = await picture(id, await personOf(card), look, editsFor(ownerOf(card), id, typed), previewScale(d, scale))
    return sendFile(req, reply, png, 'image/png', fileName(card.full_name, id, 'png'))
  })
}

/** The photo in a form, as bytes. */
async function sentPhoto(req: FastifyRequest): Promise<Buffer> {
  if (!req.isMultipart()) throw bad('Choose a photo')
  const file = await req.file({ limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } })
  if (!file) throw bad('Choose a photo')
  return file.toBuffer().catch(() => {
    throw new HttpError(413, 'The photo is larger than 15 MB')
  })
}

interface PartnerPerson { name: string; company: string; phone: string; email: string; link?: string }
const partnerOwner = (id: number): Owner => `partner:${id}`
const partnerDesign = (raw: string): Design => {
  const d = designById(raw.replace(/\.(png|pdf)$/, ''))
  if (!d || !PARTNER_DESIGNS.includes(d.id)) throw notFound('This design does not exist')
  return d
}
/** Partners have no staff photo, no Arabic name on file, and without a client link no code. */
const partnerFields = (link?: string): Part[] => ['photo', 'nameAr', ...(link ? [] : ['code' as const])]

/** The same designs for a partner, with the partner's own name, client link and saved changes. */
export function partnerDesigns(id: number, partner: PartnerPerson) {
  const owner = partnerOwner(id)
  const { link, ...own } = partner
  const contact = { ...own, ...savedContact(owner) }
  const edits = savedEdits(owner)
  return {
    designs: DESIGNS.filter(d => PARTNER_DESIGNS.includes(d.id)).map(d => ({ ...listed(d), ...fields(d, partnerFields(link)) })),
    contact,
    edits: Object.fromEntries(Object.entries(edits).filter(([k]) => PARTNER_DESIGNS.includes(k))),
    version: crypto.createHash('sha1').update(JSON.stringify([contact, edits])).digest('hex').slice(0, 12),
  }
}
export const savePartnerContact = (id: number, raw: unknown) => saveContact(partnerOwner(id), raw)
export const savePartnerDesign = async (id: number, design: string, raw: unknown) => (await saveEdits(partnerOwner(id), partnerDesign(design).id, raw, null)).edits
export const keepPartnerPicture = async (req: FastifyRequest, id: number, design: string) => keepDesignPicture(partnerOwner(id), partnerDesign(design).id, await sentPhoto(req), null)

export async function sendPartnerDesign(req: FastifyRequest, reply: FastifyReply, partnerId: number, partner: PartnerPerson) {
  const raw = (req.params as { design: string }).design
  const d = partnerDesign(raw)
  const { look, scale, typed } = choices(req)
  const saved = { ...partner, ...savedContact(partnerOwner(partnerId)) }
  const own = (k: 'name' | 'company' | 'phone' | 'email') => (typeof typed[k] === 'string' ? clampString(typed[k], 80) : saved[k])
  const person: DesignPerson = { name: own('name') || saved.name, title: 'Betterway partner', company: own('company'), phone: own('phone'), email: own('email'), link: partner.link }
  const edits = editsFor(partnerOwner(partnerId), d.id, typed)
  if (raw.endsWith('.pdf')) {
    if (!d.mm) throw bad('This design is not made for printing')
    return sendFile(req, reply, await printPdf([d.id], await inputOf(d.id, person, look, edits)), 'application/pdf', fileName(person.name, d.id, 'pdf'))
  }
  return sendFile(req, reply, await picture(d.id, person, look, edits, previewScale(d, scale)), 'image/png', fileName(person.name, d.id, 'png'))
}
