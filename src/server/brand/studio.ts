/**
 * Draws every Betterway card, banner and post: the staff business card, badge, profile picture and banners,
 * and the posts staff and partners share. The OS, the phone app and the Betterway Hub all show the picture
 * made here, so a card looks the same everywhere and in print.
 *
 * House rules of the look: the official logo file on a plain ground with free space around it, one ground
 * colour (white or navy), emerald for small accents, and the outline of the mark as a quiet pattern.
 */
import type { Image, SKRSContext2D } from '@napi-rs/canvas'
import fs from 'node:fs'
import path from 'node:path'
import type { DesignEdits as SharedEdits } from '../../shared/card-edits'
import {
  BW_COMPANY_ADDRESS_LINE1,
  BW_COMPANY_ADDRESS_LINE2,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '../../shared/corporate-footer'
import { phoneText } from '../../shared/phone'

export type Look = 'light' | 'dark'

export interface DesignPerson {
  name: string
  nameAr?: string
  title: string
  phone: string
  email: string
  company?: string
  staffNo?: string
  website?: string
  /** A portrait as image bytes. */
  photo?: Buffer | null
  /** Where the QR code leads. Without it the design shows no code. */
  link?: string
}
/** What a person can show or hide on a design. The logo, the licence and the rates are not among them. */
export const PARTS = {
  photo: 'My photo',
  nameAr: 'Name in Arabic',
  name: 'Name',
  title: 'Job title',
  phone: 'Phone number',
  email: 'E-mail address',
  website: 'Website',
  code: 'QR code',
  mark: 'Betterway sign on the photo',
  linkedin: 'LinkedIn page',
  address: 'Office address',
} as const
export type Part = keyof typeof PARTS
export type Point = [heading: string, text: string]
/** A person's own changes to one design. What is missing stays as Betterway made it. */
export interface DesignEdits extends Omit<SharedEdits, 'show'> {
  show?: Partial<Record<Part, boolean>>
}
export interface DesignInput extends Omit<DesignEdits, 'picture'> {
  person: DesignPerson
  look?: Look
  picture?: Buffer | null
  rates?: { fixed: string; eibor: string; asOf: string }
}
export interface Design {
  id: string
  name: string
  use: string
  w: number
  h: number
  group: 'card' | 'profile' | 'post'
  /** The colours a person can choose. */
  looks: Look[]
  headline?: string
  subline?: string
  points?: Point[]
  /** What can be shown or hidden, and whether it is shown to begin with. */
  parts: Partial<Record<Part, boolean>>
  /** The most letters of the extra line; missing: this design has no room for one. */
  line?: number
  /** Has a picture that can be replaced by an own one. */
  picture?: true
  /** Size on paper in millimetres, when it is made for printing. */
  mm?: [number, number]
}

const C = { navy: '#070E1A', white: '#FFFFFF', paper: '#F6F4EF', emerald: '#0E6954', mint: '#4FC3A1', slate: '#516075', mist: '#A9B6C8', rule: '#DEDAD0', gold: '#D7B158' }
const MM = 24 // dots per millimetre on cards: about 600 dpi

const POST_PARTS = { photo: false, email: true, code: true }
const FLYER_POINTS: Point[] = [
  ['Pre-approval first', 'Know what you can spend before you make an offer.'],
  ['24 banks compared', 'Fixed and variable rates, with every fee written down.'],
  ['One person to call', 'Valuation, final offer, transfer and keys.'],
  ['No fee to apply', 'The bank pays Betterway. The bank’s own fees still apply.'],
]
const BOTH: Look[] = ['light', 'dark']
export const DESIGNS: readonly Design[] = [
  { id: 'card-front', name: 'Business card, front', use: 'Logo side', w: 85 * MM, h: 55 * MM, group: 'card', looks: BOTH, mm: [85, 55], parts: {}, line: 50 },
  { id: 'card-back', name: 'Business card, back', use: 'Your name, number and QR code', w: 85 * MM, h: 55 * MM, group: 'card', looks: BOTH, mm: [85, 55], parts: { photo: false, nameAr: true, email: true, website: true, code: true }, line: 60 },
  { id: 'share', name: 'Card to send', use: 'For WhatsApp and phone', w: 1080, h: 1350, group: 'card', looks: BOTH, parts: { photo: false, nameAr: false, email: true, website: true, code: true }, line: 90 },
  { id: 'badge', name: 'Office badge', use: 'Print on a plastic card, 54 × 86 mm', w: 54 * MM, h: 86 * MM, group: 'card', looks: BOTH, mm: [54, 86], parts: { nameAr: false, code: true } },
  { id: 'avatar', name: 'Profile picture', use: 'For WhatsApp, LinkedIn and e-mail', w: 1080, h: 1080, group: 'profile', looks: BOTH, parts: { mark: true } },
  { id: 'linkedin', name: 'LinkedIn banner', use: 'The wide picture behind your photo', w: 1584, h: 396, group: 'profile', looks: BOTH, headline: 'Home loans in Dubai. 24 banks compared.', parts: { phone: true, website: true } },
  { id: 'video', name: 'Video call background', use: 'For Google Meet, Teams and Zoom', w: 1920, h: 1080, group: 'profile', looks: BOTH, parts: { name: true, title: true, phone: false }, line: 60 },
  { id: 'post', name: 'Post', use: 'Instagram, Facebook and WhatsApp', w: 1080, h: 1080, group: 'post', looks: BOTH, headline: 'Know your budget before you view.', subline: 'We compare 24 UAE banks and prepare your pre-approval. No fee to apply.', parts: POST_PARTS, picture: true },
  { id: 'rates', name: 'Rates this week', use: 'Instagram, Facebook and WhatsApp', w: 1080, h: 1080, group: 'post', looks: BOTH, headline: 'Dubai home loan rates this week', subline: 'Your own rate depends on your salary and the property. Ask me.', parts: POST_PARTS },
  { id: 'story', name: 'Story or status', use: 'Instagram story and WhatsApp status', w: 1080, h: 1920, group: 'post', looks: BOTH, headline: 'Buying in Dubai? Get your pre-approval first.', subline: 'One call, 24 UAE banks compared.', parts: POST_PARTS, picture: true },
  { id: 'banner', name: 'Wide banner', use: 'LinkedIn post, e-mail and website', w: 1200, h: 628, group: 'post', looks: BOTH, headline: 'Buyers with a pre-approval close faster.', subline: 'We compare 24 UAE banks for you.', parts: POST_PARTS, picture: true },
  { id: 'flyer', name: 'A4 flyer', use: 'Print it for viewings', w: 1654, h: 2339, group: 'post', looks: BOTH, mm: [210, 297], headline: 'Your home loan, from the first call to the keys.', subline: 'Betterway compares 24 UAE banks, prepares the papers and keeps you informed at every step.', points: FLYER_POINTS, parts: POST_PARTS, picture: true },
]
/** The e-mail signature is a table and no picture, but it is edited like one. */
export const SIGNATURE = { id: 'signature', name: 'E-mail signature', parts: { photo: false, nameAr: false, linkedin: false, address: true } as Design['parts'], line: 90 }
export const designById = (id: string): Design | undefined => DESIGNS.find(d => d.id === id)
/** Whether a part is shown: as the person chose, else as the design is made. */
export const shows = (d: Pick<Design, 'parts'>, part: Part, show?: DesignEdits['show']): boolean => show?.[part] ?? d.parts[part] ?? false

// ------------------------------------------------------------------ Fonts, logo and photos

const pub = (...p: string[]) => path.resolve(process.cwd(), 'public', ...p)
type Kit = { canvas: typeof import('@napi-rs/canvas'); logo: Record<Look, Image>; mark: Image; image: (file: string) => Promise<Image> }
let kit: Promise<Kit> | null = null

function loadKit(): Promise<Kit> {
  kit ??= (async () => {
    const canvas = await import('@napi-rs/canvas')
    for (const [file, name] of [
      ['Switzer-600-normal', 'BW Head'],
      ['Switzer-500-normal', 'BW Head Light'],
      ['plex-sans-400', 'BW Text'],
      ['plex-sans-600', 'BW Text Bold'],
      ['plex-sans-arabic-600', 'BW Arabic'],
    ])
      canvas.GlobalFonts.registerFromPath(pub('fonts', `${file}.woff2`), name)
    const files = new Map<string, Promise<Image>>()
    const image = (file: string) => {
      let p = files.get(file)
      if (!p) files.set(file, (p = fs.promises.readFile(pub(...file.split('/'))).then(b => canvas.loadImage(b))))
      return p
    }
    const [light, dark, mark] = await Promise.all([
      image('brand/betterway-logo-horizontal-light-transparent.svg'),
      image('brand/betterway-logo-horizontal-dark-transparent.svg'),
      image('brand/betterway-icon.svg'),
    ])
    return { canvas, logo: { light, dark }, mark, image }
  })()
  kit.catch(() => (kit = null))
  return kit
}

// The part of the logo file that holds ink, so that the logo lines up with text and sits in the true middle.
const LOGO = { w: 1004, h: 276, x: 17, y: 12, iw: 940, ih: 261 }
const MARK = { w: 512, x: 80, y: 32, iw: 354, ih: 448 }
const B_SHAPE = 'M108 36C162 36 196 76 196 132L196 190C224 168 260 156 298 156C389 156 462 229 462 320C462 411 389 484 298 484C207 484 108 420 108 312Z'
const HOUSE = 'M196 326L294 238L392 326M216 312L216 398L372 398L372 312'

// ------------------------------------------------------------------ Drawing tools

interface TextOpts { size: number; font?: string; color?: string; align?: 'left' | 'center' | 'right'; max?: number; lines?: number; lh?: number; min?: number; spacing?: number }

class Sheet {
  constructor(
    readonly x: SKRSContext2D,
    readonly kit: Kit,
    readonly w: number,
    readonly h: number,
    readonly look: Look,
  ) {}
  get ink() { return this.look === 'dark' ? C.white : C.navy }
  get soft() { return this.look === 'dark' ? C.mist : C.slate }
  get accent() { return this.look === 'dark' ? C.mint : C.emerald }
  get ground() { return this.look === 'dark' ? C.navy : C.white }

  fill(color: string, x = 0, y = 0, w = this.w, h = this.h): void {
    this.x.fillStyle = color
    this.x.fillRect(x, y, w, h)
  }
  line(x: number, y: number, w: number, h: number, color = this.look === 'dark' ? 'rgba(255,255,255,0.16)' : C.rule): void {
    this.fill(color, x, y, w, h)
  }
  /** The official logo with its ink at x, y. `h` is the height of the ink. */
  logo(x: number, y: number, h: number, align: 'left' | 'center' | 'right' = 'left', tone: Look = this.look): number {
    const k = h / LOGO.ih
    const iw = LOGO.iw * k
    const left = align === 'left' ? x : align === 'center' ? x - iw / 2 : x - iw
    this.x.drawImage(this.kit.logo[tone], left - LOGO.x * k, y - LOGO.y * k, LOGO.w * k, LOGO.h * k)
    return iw
  }
  mark(x: number, y: number, h: number): void {
    const k = h / MARK.ih
    this.x.drawImage(this.kit.mark, x - MARK.x * k, y - MARK.y * k, MARK.w * k, MARK.w * k)
  }
  /** The outline of the mark, large and quiet, as on embossed paper. */
  emboss(x: number, y: number, h: number, tone: Look = this.look): void {
    const k = h / 448
    const { Path2D } = this.kit.canvas
    this.x.save()
    this.x.translate(x - 108 * k, y - 36 * k)
    this.x.scale(k, k)
    const c = tone === 'dark' ? '255,255,255' : '14,105,84'
    this.x.fillStyle = `rgba(${c},${tone === 'dark' ? 0.028 : 0.045})`
    this.x.fill(new Path2D(B_SHAPE))
    this.x.strokeStyle = `rgba(${c},${tone === 'dark' ? 0.1 : 0.14})`
    this.x.lineWidth = 1.6
    this.x.stroke(new Path2D(B_SHAPE))
    this.x.stroke(new Path2D(HOUSE))
    this.x.restore()
  }
  private font(o: TextOpts, size = o.size): void {
    this.x.font = `${size}px "${o.font ?? 'BW Text'}", "BW Arabic"`
    this.x.letterSpacing = `${(o.spacing ?? 0) * size}px`
  }
  wrap(text: string, o: TextOpts, size: number): string[] {
    this.font(o, size)
    const out: string[] = []
    let line = ''
    for (const word of text.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (line && o.max && this.x.measureText(next).width > o.max) {
        out.push(line)
        line = word
      } else line = next
    }
    if (line) out.push(line)
    return out
  }
  /** Writes text with its first line on `y`, makes it smaller until it fits, and returns the last line's y. */
  text(text: string, x: number, y: number, o: TextOpts): number {
    const clean = String(text || '').trim()
    if (!clean) return y
    const allowed = o.lines ?? 1
    let size = o.size
    let rows = this.wrap(clean, o, size)
    const fits = () => rows.length <= allowed && (!o.max || rows.every(r => this.x.measureText(r).width <= (o.max as number)))
    while (!fits() && size > (o.min ?? o.size * 0.55)) {
      size *= 0.96
      rows = this.wrap(clean, o, size)
    }
    if (rows.length > allowed) {
      rows = rows.slice(0, allowed)
      rows[allowed - 1] = `${rows[allowed - 1].replace(/[.,;:]$/, '')}…`
    }
    // Two or more lines get about the same length, so no single word is left alone.
    if (rows.length > 1 && o.max && rows.length <= allowed) {
      let [lo, hi] = [o.max * 0.45, o.max]
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2
        this.wrap(clean, { ...o, max: mid }, size).length > rows.length ? (lo = mid) : (hi = mid)
      }
      rows = this.wrap(clean, { ...o, max: hi }, size)
    }
    this.font(o, size)
    this.x.fillStyle = o.color ?? this.ink
    this.x.textAlign = o.align ?? 'left'
    this.x.textBaseline = 'alphabetic'
    const lh = size * (o.lh ?? 1.12)
    // Arabic is read from the right, so its lines start there; the block itself keeps its place.
    if (rows.length > 1 && !o.align && /^\P{L}*[\u0600-\u06FF]/u.test(clean)) {
      x += Math.max(...rows.map(r => this.x.measureText(r).width))
      this.x.textAlign = 'right'
    }
    rows.forEach((r, i) => this.x.fillText(r, x, y + i * lh))
    return y + (rows.length - 1) * lh
  }
  /** A QR code drawn square by square, so it stays sharp in print. Always dark on white. */
  async qr(link: string, x: number, y: number, box: number): Promise<void> {
    const plate = this.look === 'dark' ? box * 0.065 : 0
    const size = box - plate * 2
    const QR = (await import('qrcode')).default
    const m = QR.create(link, { errorCorrectionLevel: 'M' }).modules
    if (plate) {
      this.x.fillStyle = C.white
      this.x.beginPath()
      this.x.roundRect(x, y, box, box, plate * 0.8)
      this.x.fill()
    }
    x += plate
    y += plate
    // Whole dots per square: soft edges make small codes hard to read for a phone.
    const cell = Math.max(1, Math.floor(size / m.size))
    x += (size - cell * m.size) / (plate ? 2 : 1)
    y += (size - cell * m.size) / 2
    this.x.fillStyle = C.navy
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.data[r * m.size + c]) this.x.fillRect(Math.round(x) + c * cell, Math.round(y) + r * cell, cell, cell)
  }
  /** A photo that fills the box, cut around the point `fx`, `fy` (0 to 1). */
  photo(img: Image, x: number, y: number, w: number, h: number, radius = 0, fx = 0.5, fy = 0.5): void {
    const k = Math.max(w / img.width, h / img.height)
    const sw = w / k
    const sh = h / k
    this.x.save()
    this.x.beginPath()
    this.x.roundRect(x, y, w, h, radius)
    this.x.clip()
    this.x.drawImage(img, (img.width - sw) * fx, (img.height - sh) * fy, sw, sh, x, y, w, h)
    this.x.restore()
  }
  /** The person's photo, or their initials when there is none. */
  async portrait(p: DesignPerson, x: number, y: number, size: number, radius: number): Promise<void> {
    if (p.photo) {
      try {
        return this.photo(await this.kit.canvas.loadImage(p.photo), x, y, size, size, radius, 0.5, 0.12)
      } catch {
        // An unreadable file must not stop the badge: show the initials.
      }
    }
    this.x.fillStyle = this.look === 'dark' ? '#122036' : C.paper
    this.x.beginPath()
    this.x.roundRect(x, y, size, size, radius)
    this.x.fill()
    this.text(initials(p.name), x + size / 2, y + size * 0.62, { size: size * 0.36, font: 'BW Head', color: this.accent, align: 'center' })
  }
}

export function initials(name: string): string {
  const words = name.replace(/[—–-]/g, ' ').trim().split(/\s+/).filter(w => /^\p{L}/u.test(w))
  return ((words[0]?.[0] ?? 'B') + (words.length > 1 ? words[words.length - 1][0] : words[0]?.[1] ?? 'W')).toUpperCase()
}
const licence = `${BW_COMPANY_NAME} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`

// ------------------------------------------------------------------ The designs

type Draw = (s: Sheet, d: DesignInput) => Promise<void> | void
/** The picture of a post: the person's own one, else the one that belongs to the design. */
async function scene(s: Sheet, d: DesignInput, file: string, x: number, y: number, w: number, h: number, fx: number, fy: number): Promise<void> {
  const own = d.picture ? await s.kit.canvas.loadImage(d.picture).catch(() => null) : null
  if (own) s.photo(own, x, y, w, h, 0, d.at ?? 0.5, d.at ?? 0.5)
  else s.photo(await s.kit.image(file), x, y, w, h, 0, fx, fy)
}

/** Name, title and contact lines on posts, with the person's photo in front when they want it. */
async function contact(s: Sheet, p: DesignPerson, x: number, y: number, size: number, max: number): Promise<void> {
  if (p.photo) {
    const box = size * 4.2
    await s.portrait(p, x, y - size * 1.25, box, box / 2)
    x += box + size
    max -= box + size
  }
  s.text(p.name, x, y, { size: size * 1.2, font: 'BW Head', max })
  let at = y
  for (const line of [p.company || p.title, [phoneText(p.phone), p.email].filter(Boolean).join('  ·  ')]) if (line) s.text(line, x, (at += size * 1.5), { size, color: s.soft, max })
}

const DRAW: Record<string, Draw> = {
  // The logo stands on plain ground at the left; the quiet outline starts well after it and runs off the edge.
  'card-front': (s, d) => {
    s.look === 'dark' ? s.fill(C.white) : s.fill(C.navy)
    const tone: Look = s.look === 'dark' ? 'light' : 'dark'
    s.emboss(52 * MM, 6 * MM, 70 * MM, tone)
    s.logo(7 * MM, s.h / 2 - 5.25 * MM, 10.5 * MM, 'left', tone)
    s.text(d.line ?? '', 7 * MM, s.h - 6.4 * MM, { size: 2.7 * MM, color: tone === 'dark' ? C.mist : C.slate, max: s.w - 14 * MM })
  },
  'card-back': async (s, { person: p, line }) => {
    s.fill(s.ground)
    const m = 6 * MM
    const right = s.w - m
    const qr = 16.5 * MM
    const room = p.link ? right - qr - 4 * MM - m : right - m
    const wide = (p.photo ? 52 : 56) * MM
    if (p.photo) await s.portrait(p, right - qr, m, qr, 1.8 * MM)
    else s.mark(right - (9.5 * MM * MARK.iw) / MARK.ih, m, 9.5 * MM)
    let y = s.text(p.name, m, m + 4.1 * MM, { size: (p.name.length > 22 ? 4.6 : 5.4) * MM, font: 'BW Head', max: wide, lines: p.nameAr && line ? 1 : 2, spacing: -0.012 })
    y = s.text(p.title, m, y + 4.4 * MM, { size: 2.9 * MM, font: 'BW Text Bold', color: s.accent, max: wide })
    if (p.nameAr) y = s.text(p.nameAr, m, y + 4.4 * MM, { size: 3.1 * MM, font: 'BW Arabic', color: s.soft, max: wide })
    if (line) s.text(line, m, y + 3.9 * MM, { size: 2.5 * MM, color: s.soft, max: wide })
    const base = s.h - m - 0.4 * MM
    const rows = [phoneText(p.phone), p.email, p.website].filter((r): r is string => Boolean(r))
    rows.forEach((r, i) => s.text(r, m, base - 9.4 * MM - (rows.length - 1 - i) * 4.05 * MM, { size: i === 0 ? 3.3 * MM : 2.85 * MM, font: i === 0 ? 'BW Text Bold' : 'BW Text', max: room }))
    s.text(BW_COMPANY_ADDRESS_LINE1, m, base - 3.1 * MM, { size: 2.12 * MM, color: s.soft, max: room })
    s.text(`${BW_COMPANY_ADDRESS_LINE2} · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`, m, base, { size: 2.12 * MM, color: s.soft, max: room })
    if (p.link) await s.qr(p.link, right - qr, s.h - m - qr, qr)
  },
  share: async (s, { person: p, line }) => {
    s.fill(s.ground)
    const top = 500
    s.fill(s.look === 'dark' ? '#0C1626' : C.navy, 0, 0, s.w, top)
    s.x.save()
    s.x.beginPath()
    s.x.rect(0, 0, s.w, top)
    s.x.clip()
    s.emboss(690, 50, 640, 'dark')
    s.x.restore()
    s.logo(84, 206, 104, 'left', 'dark')
    if (p.photo) {
      const box = 340
      s.x.fillStyle = C.white
      s.x.beginPath()
      s.x.arc(s.w - 84 - box / 2, top / 2, box / 2 + 8, 0, Math.PI * 2)
      s.x.fill()
      await s.portrait(p, s.w - 84 - box, top / 2 - box / 2, box, box / 2)
    }
    let y = s.text(p.name, 84, top + 130, { size: 76, font: 'BW Head', max: 912, lines: 2, spacing: -0.015 })
    y = s.text([p.title, p.company].filter(Boolean).join('  ·  '), 84, y + 62, { size: 36, font: 'BW Text Bold', color: s.accent, max: 912 })
    if (p.nameAr) y = s.text(p.nameAr, 84, y + 60, { size: 38, font: 'BW Arabic', color: s.soft, max: 912 })
    if (line) s.text(line, 84, y + 56, { size: 30, color: s.soft, max: 912, lines: 2, lh: 1.3 })
    const qr = 270
    const bottom = s.h - 84
    const max = p.link ? 912 - qr - 50 : 912
    s.text(phoneText(p.phone), 84, bottom - 176, { size: 46, font: 'BW Text Bold', max })
    ;[p.email, p.website].filter(Boolean).forEach((r, i) => s.text(r!, 84, bottom - 116 + i * 48, { size: 32, max }))
    s.text(licence, 84, bottom, { size: 22, color: s.soft, max })
    if (p.link) await s.qr(p.link, s.w - 84 - qr, bottom - qr, qr)
  },
  badge: async (s, { person: p }) => {
    s.fill(s.ground)
    const head = 30 * MM
    s.fill(C.navy, 0, 0, s.w, head)
    // The slot for the ribbon.
    s.x.fillStyle = C.white
    s.x.beginPath()
    s.x.roundRect(s.w / 2 - 7 * MM, 3.2 * MM, 14 * MM, 3 * MM, 1.5 * MM)
    s.x.fill()
    s.logo(s.w / 2, 9.6 * MM, 8.2 * MM, 'center', 'dark')
    const size = 25 * MM
    s.x.fillStyle = s.ground
    s.x.beginPath()
    s.x.roundRect(s.w / 2 - size / 2 - MM, 21 * MM - MM, size + 2 * MM, size + 2 * MM, 3.6 * MM)
    s.x.fill()
    await s.portrait(p, s.w / 2 - size / 2, 21 * MM, size, 2.8 * MM)
    let y = s.text(p.name, s.w / 2, 53 * MM, { size: 4.6 * MM, font: 'BW Head', align: 'center', max: 46 * MM, lines: p.nameAr ? 1 : 2 })
    y = s.text(p.title, s.w / 2, y + 4.4 * MM, { size: 2.8 * MM, font: 'BW Text Bold', color: s.accent, align: 'center', max: 46 * MM, lines: 2 })
    if (p.nameAr) s.text(p.nameAr, s.w / 2, y + 4.4 * MM, { size: 3 * MM, font: 'BW Arabic', color: s.soft, align: 'center', max: 46 * MM })
    const qr = 14 * MM
    const bottom = s.h - 5 * MM
    s.text(p.staffNo ? `Staff no. ${p.staffNo}` : BW_COMPANY_PRIMARY_WEBSITE, 5 * MM, bottom - 6 * MM, { size: 2.6 * MM, font: 'BW Text Bold', max: 28 * MM })
    s.text('If found, please call', 5 * MM, bottom - 2.9 * MM, { size: 2.1 * MM, color: s.soft, max: 28 * MM })
    s.text(BW_COMPANY_PHONE, 5 * MM, bottom, { size: 2.1 * MM, color: s.soft, max: 28 * MM })
    if (p.link) await s.qr(p.link, s.w - 5 * MM - qr, bottom - qr, qr)
  },
  avatar: async (s, { person: p, show }) => {
    s.fill(s.look === 'dark' ? C.navy : C.paper)
    if (!p.photo) {
      s.mark((s.w - (520 * MARK.iw) / MARK.ih) / 2, 280, 520)
      return
    }
    await s.portrait(p, 0, 0, s.w, 0)
    if (show?.mark === false) return
    const r = 118
    s.x.fillStyle = s.ground
    s.x.beginPath()
    s.x.arc(s.w - 270, s.h - 210, r, 0, Math.PI * 2)
    s.x.fill()
    s.mark(s.w - 270 - (132 * MARK.iw) / MARK.ih / 2, s.h - 210 - 66, 132)
  },
  // LinkedIn puts the round photo over the lower left, so everything stands on the right.
  linkedin: (s, d) => {
    s.fill(s.look === 'dark' ? C.navy : C.paper)
    s.emboss(-40, -110, 760)
    s.logo(s.w - 84, 78, 92, 'right')
    const long = (d.headline ?? '').length > 45
    s.text(d.headline ?? '', s.w - 84, long ? 238 : 268, { size: long ? 36 : 44, font: 'BW Head', align: 'right', max: 860, lines: 2, spacing: -0.01 })
    s.text([phoneText(d.person.phone), d.person.website].filter(Boolean).join('  ·  '), s.w - 84, 322, { size: 26, color: s.soft, align: 'right', max: 860 })
  },
  // The person sits in the middle, so the logo and the name keep to the upper corners.
  video: (s, { person: p, line }) => {
    s.fill(s.look === 'dark' ? C.navy : '#EFECE5')
    s.emboss(1080, 60, 1240)
    s.logo(96, 88, 108)
    let y = 132
    const row = (text: string, size: number, more: Partial<TextOpts>) => {
      if (!text) return
      s.text(text, s.w - 96, y, { size, align: 'right', max: 620, ...more })
      y += 44
    }
    row(p.name, 38, { font: 'BW Head' })
    for (const text of [p.title, phoneText(p.phone), line ?? '']) row(text, 26, { color: s.soft })
  },
  post: async (s, d) => {
    s.fill(s.ground)
    const m = 72
    s.logo(m, 56, 78)
    await scene(s, d, 'images/villa-courtyard.webp', 0, 186, s.w, 364, 0.5, 0.62)
    const y = s.text(d.headline ?? '', m, 646, { size: 70, font: 'BW Head', max: s.w - m * 2, lines: 2, spacing: -0.018, lh: 1.08 })
    s.text(d.subline ?? '', m, y + 56, { size: 31, color: s.soft, max: s.w - m * 2, lines: 2, lh: 1.35 })
    s.line(m, 854, s.w - m * 2, 2)
    const qr = d.person.link ? 150 : 0
    await contact(s, d.person, m, 908, 26, s.w - m * 2 - qr - 40)
    s.text(licence, m, 1036, { size: 18, color: s.soft })
    if (d.person.link) await s.qr(d.person.link, s.w - m - qr, 886, qr)
  },
  rates: async (s, d) => {
    s.fill(s.ground)
    const m = 72
    s.logo(m, 56, 78)
    const y = s.text(d.headline ?? '', m, 276, { size: 70, font: 'BW Head', max: s.w - m * 2, lines: 2, spacing: -0.018, lh: 1.08 })
    const r = d.rates ?? { fixed: '–', eibor: '–', asOf: '' }
    const top = y + 72
    const col = (s.w - m * 2) / 2
    ;[['Fixed, from', r.fixed], ['EIBOR, 3 months', r.eibor]].forEach(([label, value], i) => {
      const x = m + i * col
      s.line(x, top, col - (i ? 0 : 40), 3, s.accent)
      s.text(label, x, top + 58, { size: 30, color: s.soft })
      s.text(value, x, top + 190, { size: 128, font: 'BW Head', spacing: -0.03, max: col - 40 })
    })
    s.text(d.subline ?? '', m, top + 272, { size: 31, color: s.soft, max: s.w - m * 2, lines: 2, lh: 1.35 })
    s.line(m, 834, s.w - m * 2, 2)
    const qr = d.person.link ? 160 : 0
    await contact(s, d.person, m, 888, 26, s.w - m * 2 - qr - 40)
    s.text(`Rates as of ${r.asOf}. The bank decides the final rate.`, m, 1010, { size: 18, color: s.soft })
    s.text(licence, m, 1036, { size: 18, color: s.soft })
    if (d.person.link) await s.qr(d.person.link, s.w - m - qr, 876, qr)
  },
  // Apps put their own buttons over the top 220 and the bottom 300 dots: only plain ground and the photo are there.
  story: async (s, d) => {
    s.fill(s.ground)
    const m = 84
    s.logo(m, 226, 96)
    const y = s.text(d.headline ?? '', m, 496, { size: 90, font: 'BW Head', max: s.w - m * 2, lines: 3, spacing: -0.02, lh: 1.07 })
    s.text(d.subline ?? '', m, y + 78, { size: 38, color: s.soft, max: s.w - m * 2, lines: 2, lh: 1.35 })
    const qr = d.person.link ? 210 : 0
    s.line(m, 890, s.w - m * 2, 2)
    await contact(s, d.person, m, 974, 34, s.w - m * 2 - qr - 40)
    s.text(licence, m, 1142, { size: 22, color: s.soft })
    if (d.person.link) await s.qr(d.person.link, s.w - m - qr, 932, qr)
    await scene(s, d, 'images/hero-dubai-residence.webp', 0, 1210, s.w, s.h - 1210, 0.62, 0.2)
  },
  banner: async (s, d) => {
    s.fill(s.ground)
    const m = 60
    const pw = 440
    await scene(s, d, 'images/villa-courtyard.webp', s.w - pw, 0, pw, s.h, 0.3, 0.5)
    s.logo(m, 52, 66)
    const max = s.w - pw - m * 2
    const y = s.text(d.headline ?? '', m, 230, { size: 54, font: 'BW Head', max, lines: 3, spacing: -0.018, lh: 1.08 })
    s.text(d.subline ?? '', m, y + 48, { size: 25, color: s.soft, max, lines: 2, lh: 1.35 })
    const qr = d.person.link ? 140 : 0
    await contact(s, d.person, m, 486, 20, max - qr - 24)
    s.text(licence, m, 584, { size: 15, color: s.soft })
    if (d.person.link) await s.qr(d.person.link, m + max - qr, 444, qr)
  },
  flyer: async (s, d) => {
    s.fill(s.ground)
    const m = 120
    s.logo(m, 100, 118)
    await scene(s, d, 'images/hero-dubai-residence.webp', 0, 310, s.w, 660, 0.5, 0.05)
    const y = s.text(d.headline ?? '', m, 1140, { size: 108, font: 'BW Head', max: s.w - m * 2, lines: 2, spacing: -0.02, lh: 1.06 })
    s.text(d.subline ?? '', m, y + 88, { size: 42, color: s.soft, max: s.w - m * 2, lines: 2, lh: 1.35 })
    const col = (s.w - m * 2 - 70) / 2
    ;(d.points ?? FLYER_POINTS).filter(([h, b]) => h || b).forEach(([h, b], i) => {
      const x = m + (i % 2) * (col + 70)
      const top = 1490 + Math.floor(i / 2) * 200
      s.line(x, top, col, 3, s.accent)
      s.text(h, x, top + 62, { size: 42, font: 'BW Head', max: col })
      s.text(b, x, top + 112, { size: 32, color: s.soft, max: col, lines: 2, lh: 1.3 })
    })
    s.fill(s.look === 'dark' ? '#0C1626' : C.paper, 0, 1930, s.w, s.h - 1930)
    const qr = d.person.link ? 230 : 0
    await contact(s, d.person, m, 2040, 42, s.w - m * 2 - qr - 60)
    s.text(`${licence} · ${BW_COMPANY_PRIMARY_WEBSITE}`, m, 2266, { size: 26, color: s.soft, max: s.w - m * 2 - qr - 60 })
    if (d.person.link) await s.qr(d.person.link, s.w - m - qr, 2016, qr)
  },
}

/** Draws one design. `scale` below 1 makes a smaller preview. */
export async function drawDesign(id: string, input: DesignInput, scale = 1): Promise<Buffer> {
  const d = designById(id)
  if (!d) throw new Error(`Unknown design ${id}`)
  const k = await loadKit()
  const canvas = k.canvas.createCanvas(Math.round(d.w * scale), Math.round(d.h * scale))
  const x = canvas.getContext('2d')
  x.scale(scale, scale)
  x.imageSmoothingQuality = 'high'
  const p = input.person
  // What is hidden is not handed to the drawing at all. Parts a design does not list are always on it: a post keeps
  // the name and the number, the badge its photo and staff number.
  const keep = (part: Part) => !(part in d.parts) || shows(d, part, input.show)
  const person: DesignPerson = {
    ...p,
    name: keep('name') ? p.name : '',
    title: keep('title') ? p.title : '',
    phone: keep('phone') ? p.phone : '',
    email: keep('email') ? p.email : '',
    website: keep('website') ? BW_COMPANY_PRIMARY_WEBSITE : '',
    nameAr: keep('nameAr') ? p.nameAr : undefined,
    link: keep('code') ? p.link : undefined,
    photo: keep('photo') ? p.photo : null,
  }
  await DRAW[id](new Sheet(x, k, d.w, d.h, input.look ?? 'light'), {
    ...input,
    person,
    headline: input.headline || d.headline,
    subline: input.subline ?? d.subline,
    points: input.points ?? d.points,
    line: d.line ? input.line : undefined,
    picture: d.picture ? input.picture : null,
  })
  return canvas.encode('png')
}

/** The photo of a person as a small square, or their letters: for the e-mail signature. */
export async function drawPortrait(person: DesignPerson, size: number): Promise<Buffer> {
  const k = await loadKit()
  const canvas = k.canvas.createCanvas(size, size)
  const x = canvas.getContext('2d')
  x.imageSmoothingQuality = 'high'
  const s = new Sheet(x, k, size, size, 'light')
  s.fill(C.white)
  await s.portrait(person, 0, 0, size, size / 2)
  return canvas.encode('png')
}

/** The business card (both sides), the badge or the flyer as a PDF in its real size. */
export async function printPdf(ids: string[], inputs: DesignInput | ((id: string) => Promise<DesignInput>)): Promise<Buffer> {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(BW_COMPANY_NAME)
  const pt = 72 / 25.4
  for (const id of ids) {
    const d = designById(id)
    if (!d?.mm) throw new Error(`${id} is not made for printing`)
    const input = typeof inputs === 'function' ? await inputs(id) : inputs
    pdf.setTitle(`${input.person.name}, ${BW_COMPANY_NAME}`)
    const [w, h] = [d.mm[0] * pt, d.mm[1] * pt]
    pdf.addPage([w, h]).drawImage(await pdf.embedPng(await drawDesign(id, input)), { x: 0, y: 0, width: w, height: h })
  }
  return Buffer.from(await pdf.save())
}
