/**
 * The photo of a member of staff: made smaller, turned the right way up and kept under an address nobody can guess.
 * The same address goes to the business card, the badge, the public page, the menu and the phone app.
 */
import crypto from 'node:crypto'
import { isDemoWorkspace } from '../db'
import { removeStored, storage } from '../integrations/storage'
import { bad } from '../util'

const FOLDER = '/api/v1/public/staff-photo/'
const NAME_RE = /^[a-f0-9]{32}\.jpg$/
const LONGEST = 1080
const MOST_DOTS = 50_000_000
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024

/** Width and height as the file itself says, read before the picture is opened. Null for anything but JPG, PNG and WebP. */
export function pictureSize(b: Buffer): { w: number; h: number } | null {
  if (b.length < 30) return null
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16)
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) }
    if (kind === 'VP8L') return { w: 1 + (b.readUInt32LE(21) & 0x3fff), h: 1 + ((b.readUInt32LE(21) >>> 14) & 0x3fff) }
    return kind === 'VP8 ' ? { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : null
  }
  if (b.readUInt16BE(0) !== 0xffd8) return null
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null
    const mark = b[i + 1]!
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) }
    i += mark === 0xff ? 1 : 2 + b.readUInt16BE(i + 2)
  }
  return null
}

/** The photo as a clean JPEG of a sensible size. Place and time stored inside the photo are left out. */
export async function cleanJpeg(file: Buffer, { longest, smallest, square }: { longest: number; smallest: number; square?: boolean }): Promise<Buffer> {
  const size = pictureSize(file)
  if (!size) throw bad('Choose a photo as JPG, PNG or WebP')
  if (Math.min(size.w, size.h) < smallest) throw bad(`This photo is too small. Choose one of at least ${smallest} by ${smallest} dots.`)
  if (size.w * size.h > MOST_DOTS) throw bad('This photo is too large. Choose one below 50 megapixels.')
  const { createCanvas, loadImage } = await import('@napi-rs/canvas')
  const img = await loadImage(file).catch(() => null)
  if (!img) throw bad('This photo could not be opened. Choose another one.')
  // The square around the face: on a tall photo it is above the middle.
  const side = Math.min(img.width, img.height)
  const from = square ? { w: side, h: side, x: (img.width - side) / 2, y: (img.height - side) * 0.3 } : { w: img.width, h: img.height, x: 0, y: 0 }
  const k = Math.min(1, longest / Math.max(from.w, from.h))
  const c = createCanvas(Math.round(from.w * k), Math.round(from.h * k))
  const x = c.getContext('2d')
  x.fillStyle = '#FFFFFF'
  x.fillRect(0, 0, c.width, c.height)
  x.drawImage(img, from.x, from.y, from.w, from.h, 0, 0, c.width, c.height)
  return c.toBuffer('image/jpeg', 90)
}

/** Keeps a photo of a person and gives back its address. */
export async function keepStaffPhoto(file: Buffer, square = false): Promise<string> {
  const jpeg = await cleanJpeg(file, { longest: LONGEST, smallest: 200, square })
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`
  await storage.putObject(`staff-photos/${name}`, jpeg, 'image/jpeg')
  return FOLDER + name
}

const nameIn = (address: string | null | undefined): string | null => {
  const name = String(address ?? '').startsWith(FOLDER) ? String(address).slice(FOLDER.length) : ''
  return NAME_RE.test(name) ? name : null
}
export async function staffPhotoBytes(address: string | null | undefined): Promise<Buffer | null> {
  const name = nameIn(address)
  return name ? storage.getObject(`staff-photos/${name}`).catch(() => null) : null
}
/** Deletes a photo that was replaced. Pictures that came with the system are left alone, and so is the demo account: it can start again with the photos of this morning. */
export async function dropStaffPhoto(address: string | null | undefined): Promise<void> {
  const name = nameIn(address)
  if (name && !isDemoWorkspace()) await removeStored(`staff-photos/${name}`)
}
