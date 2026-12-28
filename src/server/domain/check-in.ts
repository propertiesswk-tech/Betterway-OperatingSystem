// Check-in that cannot be done for somebody else, from somewhere else, or with an old photo.
//
// On the office internet a check-in counts at once with the person's own phone and its location: the server sees that
// internet itself, so no photo is asked. Anywhere else it takes the own phone, a live photo with the hand sign the
// server asked for, and a fresh reception code together with the live location. Whatever is missing or looks odd is kept with its real time and waits for a
// manager, HR or an Owner. An invented location, somebody else's phone and a used code or photo are refused.
import crypto from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { loadUser, type SessionUser } from '../auth'
import { config } from '../config'
import { isDemoWorkspace, q, tx } from '../db'
import { createRecord, getDef, patchRecord, SYSTEM_CTX } from '../engine'
import { removeStored, storage } from '../integrations/storage'
import { dubaiDateString, isProdEnv, timingSafeStringEqual } from '../lib/website-security'
import { notify, notifyLeadership } from '../notify'
import { logAudit, reqCtx } from '../routes/helpers'
import { canSeeTeamDay, roleOf, visibleStaff } from '../routes/staff-day'
import { getSetting, hmacWithAppSecret, loadSettings } from '../settings'
import { bad, conflict, forbidden, HttpError, notFound, nowIso, nowLocal, todayStr } from '../util'
import { FIELD_REASONS, HAND_SIGNS, kmText, REVIEW, type CheckInRow, type HandSign, type LeftRow, type MyCheckIn, type PhotoTask, type ReviewStatus } from '../../shared/check-in'
import { evaluateDubaiArrival, getDutyScheduleForDate, isWithinDubaiDutyHours } from '../../shared/uae-company-standards'
import { NOT_COUNTED_SQL } from './late-arrivals'
import { changeOfficeNetworks, headOffice, metresBetween, officeNetworks, onOfficeNetwork, provenAddress, saysOfficeWifi } from './office-place'
import { resolveOrEnsureEmployeeForUser } from './own-employee'
import { pictureSize } from './staff-photo'

type Row = Record<string, any>
export interface Place { lat: number; lng: number; accuracyM: number | null }
export interface Phone { id: string | null; label: string; browser: boolean }

const PHOTO_MS = 5 * 60_000
const MAX_PHOTO_BYTES = 4 * 1024 * 1024
const CODE_WINDOW_MS = 20_000
const OVERRIDE = 'Manager Override'
export const PHONE_COOKIE = 'bw_phone'
const IS_IN = `check_in_at IS NOT NULL AND COALESCE(qr_token_ref, '') NOT LIKE 'CHECK_OUT%' AND COALESCE(qr_token_ref, '') NOT LIKE 'DOOR_REENTRY%'`

export const maxAccuracy = () => Math.max(20, Number(getSetting('gps_max_accuracy_m')) || 150)
export const dubaiTime = (iso: unknown): string => {
  const ms = Date.parse(String(iso ?? ''))
  return Number.isFinite(ms) ? new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Dubai' }) : ''
}

// ----------------------------------------------------------------------------- the photo

const photoError = (message: string) => bad(message, { reason: 'photo' })

/** Asks for one photo with a hand sign nobody can know before. */
export function newPhotoTask(userId: number): PhotoTask {
  const signs = Object.keys(HAND_SIGNS) as HandSign[]
  const sign = signs[crypto.randomInt(signs.length)]!
  const until = Date.now() + PHOTO_MS
  const body = `${sign}.${until}.${crypto.randomBytes(9).toString('hex')}`
  return { token: `${body}.${hmacWithAppSecret(`checkin_photo:${userId}:${body}`).slice(0, 32)}`, sign, text: `Show ${HAND_SIGNS[sign]} next to your face`, expiresAt: new Date(until).toISOString() }
}

function signOf(userId: number, token: string): HandSign {
  const [sign = '', until = '', nonce = '', sig = ''] = token.split('.')
  const good = timingSafeStringEqual(sig, hmacWithAppSecret(`checkin_photo:${userId}:${sign}.${until}.${nonce}`).slice(0, 32))
  if (!good || !(sign in HAND_SIGNS)) throw photoError('This photo does not fit. Take a new one.')
  if (Number(until) < Date.now()) throw photoError('This photo is older than five minutes. Take a new one.')
  return sign as HandSign
}

export interface ReadyPhoto { jpeg: Buffer; sha: string; look: string; sign: HandSign; token: string; notes: string[] }

/** Reads a live photo. Null when none was sent; an error when it is not a new, clear photo for the asked sign. */
export async function readLivePhoto(userId: number, raw: unknown, token: unknown): Promise<ReadyPhoto | null> {
  if (!raw) return null
  const sign = signOf(userId, String(token ?? ''))
  const text = String(raw).replace(/^data:image\/jpe?g;base64,/, '')
  if (text.length > MAX_PHOTO_BYTES * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw photoError('This photo could not be read. Take a new one.')
  const file = Buffer.from(text, 'base64')
  const size = file.length > 1000 && file.readUInt16BE(0) === 0xffd8 ? pictureSize(file) : null
  if (!size || Math.min(size.w, size.h) < 200 || Math.max(size.w, size.h) > 6000) throw photoError('This photo could not be read. Take a new one.')
  const sha = crypto.createHash('sha256').update(file).digest('hex')
  if (q.get(`SELECT id FROM checkin_photos WHERE sha256 = ?`, sha)) throw photoError('This photo was used before. Take a new one.')

  const { createCanvas, loadImage } = await import('@napi-rs/canvas')
  const img = await loadImage(file).catch(() => null)
  if (!img) throw photoError('This photo could not be opened. Take a new one.')
  const grey = (w: number, h: number) => {
    const c = createCanvas(w, h)
    c.getContext('2d').drawImage(img, 0, 0, w, h)
    const d = c.getContext('2d').getImageData(0, 0, w, h).data
    return Array.from({ length: w * h }, (_, i) => d[i * 4]! * 0.3 + d[i * 4 + 1]! * 0.59 + d[i * 4 + 2]! * 0.11)
  }
  const dots = grey(48, 48)
  const mean = dots.reduce((s, v) => s + v, 0) / dots.length
  const spread = Math.sqrt(dots.reduce((s, v) => s + (v - mean) ** 2, 0) / dots.length)
  if (mean < 18) throw photoError('The photo is too dark. Go to the light and take a new one.')
  if (spread < 6) throw photoError('Nothing can be seen on the photo. Clean the camera and take a new one.')

  // The same picture saved again has another fingerprint but still looks the same: brighter or darker, dot by dot.
  const small = grey(9, 8)
  let bits = ''
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += small[y * 9 + x]! > small[y * 9 + x + 1]! ? '1' : '0'
  const look = BigInt(`0b${bits}`).toString(16).padStart(16, '0')
  const twin = q
    .all<{ look: string; taken_at: string }>(`SELECT look, taken_at FROM checkin_photos WHERE user_id = ? AND look <> '' ORDER BY id DESC LIMIT 200`, userId)
    .find(p => (BigInt(`0x${p.look}`) ^ BigInt(`0x${look}`)).toString(2).replace(/0/g, '').length <= 2)

  const k = Math.min(1, 720 / Math.max(img.width, img.height))
  const c = createCanvas(Math.round(img.width * k), Math.round(img.height * k))
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return { jpeg: c.toBuffer('image/jpeg', 82), sha, look, sign, token: String(token), notes: twin ? [`The photo looks the same as the one of ${todayStr(new Date(twin.taken_at))}`] : [] }
}

/** Keeps the photo, then runs the record in one piece. A record that fails leaves no photo behind. */
export async function withPhoto<T>(photo: ReadyPhoto | null, save: (keep: (to: { userId: number; eventId?: number; visitId?: number }) => void) => T): Promise<T> {
  const name = photo ? `checkin-photos/${crypto.randomBytes(16).toString('hex')}.jpg` : ''
  const stored = photo ? (await storage.putObject(name, photo.jpeg, 'image/jpeg')).key : ''
  try {
    return tx(() =>
      save(to => {
        if (!photo) return
        if (!useOnce('photo', to.userId, photo.token, PHOTO_MS * 2)) throw new UsedTwice('This photo was used already. Take a new one.', 'photo')
        q.run(`INSERT INTO checkin_photos(user_id, event_id, visit_id, stored_name, sha256, look, sign, taken_at) VALUES (?,?,?,?,?,?,?,?)`, to.userId, to.eventId ?? null, to.visitId ?? null, stored, photo.sha, photo.look, photo.sign, nowIso())
      }),
    )
  } catch (e) {
    if (stored) await removeStored(stored)
    throw e
  }
}

/** The second of two requests that carry the same code or photo. */
class UsedTwice extends HttpError {
  constructor(message: string, reason: 'photo' | 'code') {
    super(409, message, { reason })
  }
}

function useOnce(kind: string, userId: number, value: string, keepMs: number): boolean {
  const hash = crypto.createHash('sha256').update(`${kind}:${userId}:${value}`).digest('hex')
  const now = Date.now()
  const r = q.run(
    `INSERT INTO qr_used_nonces(nonce_hash, user_id, window_id, used_at, expires_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    hash, userId, Math.floor(now / CODE_WINDOW_MS), new Date(now).toISOString(), new Date(now + keepMs).toISOString(),
  )
  return Number(r.changes) > 0
}

// ----------------------------------------------------------------------------- the phone

const KEY_RE = /^[A-Za-z0-9_-]{43}$/
export const newPhoneKey = () => crypto.randomBytes(32).toString('base64url')
/** A browser adds these headers by itself and a page cannot leave them out, so the web cannot pass for the app. */
const isBrowser = (req: FastifyRequest) => Boolean(req.headers['sec-fetch-mode'] || req.headers.origin) || req.headers['x-bw-client'] !== 'native'

/** The key this phone keeps: in the app's safe storage, or in a browser cookie that pages cannot read. */
function phoneKey(req: FastifyRequest): string | null {
  const key = String((isBrowser(req) ? req.cookies?.[PHONE_COOKIE] : req.headers['x-bw-phone']) ?? '')
  return KEY_RE.test(key) ? key : null
}

function browserName(ua: string): string {
  const device = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android phone' : /Macintosh/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows computer' : 'Unknown device'
  return `${device}, in the browser`
}

export function phoneOf(req: FastifyRequest, name?: unknown): Phone {
  const key = phoneKey(req)
  const browser = isBrowser(req)
  const model = String(name ?? '').replace(/[^\p{L}\p{N} .,()'+-]/gu, '').trim().slice(0, 60)
  // In the demo one visitor plays everybody on one phone, so each person gets a phone of their own.
  const mine = key && isDemoWorkspace() ? `${key}:${req.user!.id}` : key
  return {
    id: mine ? `ph_${crypto.createHash('sha256').update(mine).digest('hex').slice(0, 32)}` : null,
    label: browser ? browserName(String(req.headers['user-agent'] ?? '')) : `${model || 'Phone'}, in the app`,
    browser,
  }
}

/** Gives this phone its key when it has none yet. Browsers get a cookie; the app is told once and keeps it. */
export function givePhoneKey(req: FastifyRequest, reply: FastifyReply): string | undefined {
  if (phoneKey(req)) return undefined
  const key = newPhoneKey()
  if (!isBrowser(req)) return key
  reply.setCookie(PHONE_COOKIE, key, { path: '/api', httpOnly: true, sameSite: 'strict', secure: config.cookieSecure ?? isProdEnv(), maxAge: 400 * 86_400 })
  return undefined
}

/**
 * Whose phone is this? The first phone of a person becomes theirs; another one waits until somebody accepts it. A
 * phone that belongs to a colleague, or that already checked a colleague in today, is refused.
 */
export function claimPhone(user: { id: number }, phone: Phone): 'own' | 'new' | 'unknown' {
  if (!phone.id) return 'unknown'
  const now = nowIso()
  const row = q.get<{ id: number; status: string; revoked_at: string | null }>(`SELECT id, status, revoked_at FROM staff_devices WHERE user_id = ? AND device_id = ?`, user.id, phone.id)
  if (row?.status === 'Blocked' || row?.revoked_at) throw forbidden('This phone was blocked. Ask HR.')
  const seen = (status: string) => q.run(`UPDATE staff_devices SET last_seen = ?, label = ?, status = ? WHERE id = ?`, now, phone.label, status, row!.id)
  if (row?.status === 'Approved') {
    seen('Approved')
    return 'own'
  }
  const other = q.get<{ name: string }>(
    `SELECT u.name FROM staff_devices d JOIN users u ON u.id = d.user_id
     WHERE d.device_id = ? AND d.user_id <> ? AND d.status = 'Approved' AND d.revoked_at IS NULL AND u.active = 1 AND u.deleted_at IS NULL LIMIT 1`,
    phone.id, user.id,
  )
  if (other) throw forbidden(`This phone belongs to ${other.name}. Check in with your own phone.`)
  const today = q.get<{ name: string }>(
    `SELECT u.name FROM attendance_events e JOIN users u ON u.id = e.user_id WHERE e.device_id = ? AND e.user_id <> ? AND e.work_date = ? AND e.deleted_at IS NULL LIMIT 1`,
    phone.id, user.id, todayStr(),
  )
  if (today) throw forbidden(`${today.name} checked in with this phone today. Check in with your own phone.`)
  if (row) {
    seen('Pending')
    return 'new'
  }
  const first = !q.get(`SELECT id FROM staff_devices WHERE user_id = ? AND device_id LIKE 'ph_%' AND status = 'Approved' AND revoked_at IS NULL`, user.id)
  q.run(
    `INSERT INTO staff_devices(user_id, device_id, label, platform, status, first_seen, last_seen) VALUES (?,?,?,?,?,?,?)`,
    user.id, phone.id, phone.label, phone.browser ? 'browser' : 'app', first ? 'Approved' : 'Pending', now, now,
  )
  return first ? 'own' : 'new'
}

/** The new phone becomes the person's own; the old one has to be accepted again. */
function acceptPhone(userId: number, deviceId: string, by: number): void {
  q.run(`UPDATE staff_devices SET status = 'Pending' WHERE user_id = ? AND device_id LIKE 'ph_%' AND status = 'Approved'`, userId)
  q.run(`UPDATE staff_devices SET status = 'Approved', decided_by = ? WHERE user_id = ? AND device_id = ?`, by, userId, deviceId)
}
const phoneNote = (state: ReturnType<typeof claimPhone>, phone: Phone): string[] =>
  state === 'own' ? [] : state === 'new' ? [`New phone: ${phone.label}`] : [phone.browser ? 'The browser is not known: it does not keep cookies' : 'The phone is not known: the app on it is an older version']
export const claimPhoneNotes = (user: { id: number }, phone: Phone): string[] => phoneNote(claimPhone(user, phone), phone)

/** The first app that keeps a key for its phone (4.16.0). */
const FIRST_KEY_BUILD = 69
/**
 * An app from before that. Nobody is pushed to install a new one, so on the office internet it counts, as long as the
 * person has no phone of their own yet. After that, a check-in without a key is not from that phone.
 */
function olderApp(req: FastifyRequest, user: { id: number }, phone: Phone): boolean {
  const build = Number(req.headers['x-bw-app-build'])
  return !phone.id && !phone.browser && build > 0 && build < FIRST_KEY_BUILD &&
    !q.get(`SELECT id FROM staff_devices WHERE user_id = ? AND device_id LIKE 'ph_%' AND status = 'Approved' AND revoked_at IS NULL`, user.id)
}

// ----------------------------------------------------------------------------- the place

interface PlaceInput { lat?: unknown; lng?: unknown; latitude?: unknown; longitude?: unknown; accuracy_m?: unknown; accuracyM?: unknown; accuracy?: unknown; mocked?: unknown }

/** The live location, or null when none was sent. A location the phone itself calls invented is refused and reported. */
export function readPlace(user: { id: number; name: string }, b: PlaceInput, req?: FastifyRequest): Place | null {
  if (b.mocked === true || b.mocked === 'true' || b.mocked === 1) {
    if (req) logAudit(reqCtx(req), 'attendance', user.id, 'fake-location', { lat: b.latitude ?? b.lat, lng: b.longitude ?? b.lng }, user.name)
    notifyLeadership(`${user.name} used an invented location`, 'The phone said that an app changes its location. Nothing was recorded.', '/check-ins', 'approval', `fake-place:${user.id}:${todayStr()}`)
    throw new HttpError(422, 'An app on this phone changes your location. Switch it off, then try again. Your managers were told.')
  }
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? Number.NaN : Number(v))
  const lat = num(b.latitude ?? b.lat)
  const lng = num(b.longitude ?? b.lng)
  if (Number.isNaN(lat) && Number.isNaN(lng)) return null
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) throw bad('This location is not valid. Switch the location on and try again.')
  const acc = num(b.accuracy_m ?? b.accuracyM ?? b.accuracy)
  return { lat, lng, accuracyM: Number.isFinite(acc) && acc >= 0 ? Math.round(acc) : null }
}

/** A location exact enough to be proof on its own. */
export function exactPlace(place: Place | null): Place {
  if (!place) throw bad('Switch on the location on this phone and allow it for this page or app, then try again.', { reason: 'place' })
  if (place.accuracyM !== null && place.accuracyM > maxAccuracy()) {
    throw bad(`Your location is only known to about ${kmText(place.accuracyM)}. Allow the exact location in the phone settings, go near a window and try again.`, { reason: 'place' })
  }
  return place
}

/** Where the person was last seen, by a check-in or a visit. */
export function lastSeen(userId: number): { lat: number; lng: number; at: number } | null {
  const e = q.get<Row>(`SELECT gps_lat AS lat, gps_lng AS lng, COALESCE(check_out_at, check_in_at) AS at FROM attendance_events WHERE user_id = ? AND gps_lat IS NOT NULL AND gps_lat <> '' AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, userId)
  const v = q.get<Row>(`SELECT last_lat AS lat, last_lng AS lng, last_location_at AS at FROM field_sessions WHERE user_id = ? AND last_lat IS NOT NULL AND last_lat <> '' AND last_location_at IS NOT NULL AND deleted_at IS NULL ORDER BY last_location_at DESC LIMIT 1`, userId)
  const all = [e, v].filter((r): r is Row => !!r).map(r => ({ lat: Number(r.lat), lng: Number(r.lng), at: Date.parse(String(r.at)) })).filter(r => Number.isFinite(r.at) && Number.isFinite(r.lat))
  return all.sort((a, b) => b.at - a.at)[0] ?? null
}

/** Nobody is 40 km away ten minutes later. */
export function travelNote(from: { lat: number; lng: number; at: number } | null, to: Place, at = Date.now()): string[] {
  if (!from) return []
  const hours = (at - from.at) / 3_600_000
  const metres = metresBetween(from.lat, from.lng, to.lat, to.lng) - (to.accuracyM ?? 0)
  if (hours < 0 || hours > 12 || metres < 5000 || metres / 1000 / Math.max(hours, 1 / 60) <= 200) return []
  return [`Impossible travel: ${kmText(metres)} in ${Math.max(1, Math.round(hours * 60))} minutes`]
}

/** A real location is never the same to the last digit on several days; a typed-in one is. */
export function sameSpotNote(userId: number, place: Place): string[] {
  const [lat, lng, today] = [String(place.lat), String(place.lng), todayStr()]
  const days = new Set([
    ...q.all<{ d: string }>(`SELECT DISTINCT work_date AS d FROM attendance_events WHERE user_id = ? AND gps_lat = ? AND gps_lng = ? AND work_date < ? AND deleted_at IS NULL`, userId, lat, lng, today),
    ...q.all<{ d: string }>(`SELECT DISTINCT duty_date AS d FROM field_sessions WHERE user_id = ? AND duty_date < ? AND deleted_at IS NULL AND ((start_lat = ? AND start_lng = ?) OR (arrive_lat = ? AND arrive_lng = ?))`, userId, today, lat, lng, lat, lng),
  ].map(r => r.d))
  return days.size >= 2 ? [`Exactly the same location as on ${days.size} earlier days`] : []
}

// ----------------------------------------------------------------------------- reception codes

export function newReceptionCode(): { token: string; ttlSeconds: number } {
  const bucket = Math.floor(Date.now() / CODE_WINDOW_MS)
  const nonce = crypto.randomBytes(8).toString('hex')
  return { token: `${bucket}.${nonce}.${hmacWithAppSecret(`rec_qr:${bucket}:${nonce}`).slice(0, 24)}`, ttlSeconds: CODE_WINDOW_MS / 1000 }
}

/** The code on the reception screen (this one or the one just before it), or the printed poster that never changes. */
function readReceptionCode(raw: string): { live: boolean; nonce: string } {
  if (/\/reception-qr(?:[/?#]|$)/i.test(raw) || /^BW-POSTER:/i.test(raw)) return { live: false, nonce: '' }
  const [bucket = '', nonce = '', sig = '', more] = raw.split('.')
  if (more !== undefined || !/^\d+$/.test(bucket) || !nonce || !sig) throw bad('This is not a Betterway reception code. Scan the reception screen or the wall poster.')
  if (!timingSafeStringEqual(sig, hmacWithAppSecret(`rec_qr:${bucket}:${nonce}`).slice(0, 24))) throw bad('This is not a valid reception code. Scan the reception screen again.')
  const age = Math.floor(Date.now() / CODE_WINDOW_MS) - Number(bucket)
  if (age < 0 || age > 1) throw bad('This code has expired. Scan the code on the reception screen again.')
  return { live: true, nonce }
}

const BADGE_SCANNERS = new Set(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'OPERATIONS_MANAGER'])
const BADGE_MS = 60_000
export const canScanBadges = (user: SessionUser) => BADGE_SCANNERS.has(String(roleOf(user)))

/** A badge is good for two minutes, so a picture of it sent to a colleague is worth nothing. */
export function badgeCode(userId: number, empCode: string): string {
  const slot = Math.floor(Date.now() / BADGE_MS)
  return `BW-BADGE:${empCode}:${slot}:${hmacWithAppSecret(`bw_badge:${userId}:${empCode}:${slot}`).slice(0, 20)}`
}

/** The person a scanned badge belongs to. Read by reception, and never by the person themselves. */
function badgeHolder(scanner: SessionUser, code: string): SessionUser {
  if (!canScanBadges(scanner)) throw forbidden('Show your badge at reception. The Office Admin or HR scans it.')
  const [, empCode = '', slot = '', sig = ''] = code.split(':')
  const holder = q.get<{ id: number }>(
    `SELECT u.id FROM users u LEFT JOIN employees e ON e.user_id = u.id AND e.deleted_at IS NULL
     WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL AND (upper(e.emp_no) = ? OR upper(u.emp_code) = ?) ORDER BY u.id LIMIT 1`,
    empCode.toUpperCase(), empCode.toUpperCase(),
  )
  if (!holder || !timingSafeStringEqual(sig, hmacWithAppSecret(`bw_badge:${holder.id}:${empCode}:${slot}`).slice(0, 20))) throw bad('This badge is not valid. Ask the person to open their badge again.')
  const age = Math.floor(Date.now() / BADGE_MS) - Number(slot)
  if (!(age >= 0 && age <= 1)) throw bad('This badge has expired. Ask the person to open their badge again.')
  if (Number(holder.id) === Number(scanner.id)) throw forbidden('Somebody else at reception must scan your badge.')
  return loadUser(Number(holder.id))!
}

// ----------------------------------------------------------------------------- the day on the attendance sheet

/**
 * Writes the day from the check-ins that count: the first one says when the person came and whether they were late.
 * A day HR corrected by hand keeps its correction.
 */
export function settleDay(employeeId: number, date: string): Row | null {
  const day = q.get<Row>(`SELECT * FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, employeeId, date)
  const first = q.get<Row>(`SELECT * FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL AND ${IS_IN} AND NOT (${NOT_COUNTED_SQL}) ORDER BY check_in_at, id LIMIT 1`, employeeId, date)
  const out = q.val<string>(`SELECT check_out_at FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL AND check_out_at IS NOT NULL ORDER BY id DESC LIMIT 1`, employeeId, date)
  const now = nowIso()
  const byHand = day?.checkin_mode === OVERRIDE
  if (!first) {
    if (day && !byHand) q.run(`UPDATE attendance SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, day.id)
    return null
  }
  if (first.review_status === REVIEW.counted && !Number(first.late_minutes) && String(first.qr_token_ref).startsWith('CHECK_IN')) {
    // It was not the first when it was recorded, but the one before it no longer counts.
    const late = evaluateDubaiArrival(new Date(first.check_in_at), loadSettings()).lateMinutes
    if (late > 0) q.run(`UPDATE attendance_events SET late_minutes = ?, duty_status = 'Late Arrival', updated_at = ? WHERE id = ?`, late, now, first.id)
    first.late_minutes = late
  }
  const field = first.terminal_type === 'Live GPS Field Check-In'
  const home = field && String(first.notes ?? '').startsWith('Working from home')
  const status = Number(first.late_minutes) > 0 ? 'Late' : field ? (home ? 'Remote' : 'Field Bank Visit') : 'Present'
  const cin = nowLocal(new Date(first.check_in_at))
  const cout = out && Date.parse(out) > Date.parse(first.check_in_at) ? nowLocal(new Date(out)) : null
  if (byHand) {
    q.run(`UPDATE attendance SET check_in = COALESCE(check_in, ?), check_out = COALESCE(?, check_out), updated_at = ? WHERE id = ?`, cin, cout, now, day!.id)
  } else if (day) {
    q.run(`UPDATE attendance SET check_in = ?, check_out = COALESCE(?, check_out), status = ?, updated_at = ? WHERE id = ?`, cin, cout, status, now, day.id)
  } else {
    const mode = field ? 'Field Visit Live GPS' : first.terminal_type === 'Office Wi-Fi' ? 'Office Wi-Fi' : 'Office Reception QR'
    return createRecord(getDef('attendance'), { employee_id: employeeId, att_date: date, check_in: cin, check_out: cout, checkin_mode: mode, status, note: String(first.notes ?? '').slice(0, 500) }, SYSTEM_CTX)
  }
  return q.get<Row>(`SELECT * FROM attendance WHERE id = ?`, day!.id) ?? null
}

// ----------------------------------------------------------------------------- the office internet

/** The Owners and the Office Admin say which internet connection is the office's. */
export const keepsNetwork = (user: SessionUser) => !user.party_id && ['OWNER', 'OFFICE_ADMIN'].includes(String(roleOf(user)))
const networkKeepers = () =>
  q.all<{ id: number }>(`SELECT id FROM users WHERE active = 1 AND deleted_at IS NULL AND party_id IS NULL`).map(r => loadUser(Number(r.id))!).filter(u => u && keepsNetwork(u))

export function officeNetworkChanged(req: FastifyRequest, known: string[], what: 'added' | 'removed', how = ''): void {
  const user = req.user!
  logAudit(reqCtx(req), 'branches', 0, `office-network-${what}`, { known, ...(how ? { how } : {}) }, 'Office internet')
  for (const o of networkKeepers().filter(o => roleOf(o) === 'OWNER' && Number(o.id) !== Number(user.id))) {
    notify(o.id, 'The office internet was changed', `${user.name} ${what} an address${how ? ` ${how}` : ''}. A check-in from the office internet counts at once.`, '/check-ins?tab=network', 'info')
  }
}

/**
 * The provider can give the office a new internet address at any time. The next Owner or Office Admin who checks in with
 * the app on their own phone, inside the office and on its router, teaches the server the new one. They could press the
 * button for it as well; nobody else can teach it, because a phone at home can claim any Wi-Fi.
 */
function learnOfficeNetwork(req: FastifyRequest, user: SessionUser, b: AttendancePunch, place: Place | null, inside: boolean, phone: Phone): boolean {
  if (isDemoWorkspace() || !keepsNetwork(user) || phone.browser || !phone.id || !saysOfficeWifi(b.network)) return false
  if (!place || !inside || b.mocked !== false || place.accuracyM === null || place.accuracyM > maxAccuracy()) return false
  const phones = q.all<{ device_id: string; own: number }>(`SELECT device_id, CASE WHEN status = 'Approved' AND revoked_at IS NULL THEN 1 ELSE 0 END AS own FROM staff_devices WHERE user_id = ? AND device_id LIKE 'ph_%'`, user.id)
  const thisOne = phones.find(p => p.device_id === phone.id)
  // Their own phone, or the very first one, which becomes theirs with this check-in.
  if (thisOne ? !Number(thisOne.own) : phones.some(p => Number(p.own))) return false
  const address = provenAddress(req)
  if (!address) return false
  try {
    officeNetworkChanged(req, changeOfficeNetworks(address, true), 'added', 'by checking in at the office')
  } catch {
    return false // The list is full, or the address cannot be an office. The page says so when somebody presses the button.
  }
  return onOfficeNetwork(req)
}

// ----------------------------------------------------------------------------- checking in and out

export interface AttendancePunch extends PlaceInput {
  action?: 'wifi_checkin' | 'gps_checkin' | 'remote_checkin' | 'field_checkin' | 'checkout' | 'daily_close' | string
  qrToken?: string
  /** The live photo as JPEG, and the task it answers. */
  photo?: string
  photoToken?: string
  phoneName?: string
  /** From the app: is the phone on a Wi-Fi, and which address did the router give it. */
  network?: { wifi?: boolean; ip?: string }
  reason?: string
  place?: string
  notes?: string
  callsMade?: number
  enquiriesLogged?: number
  casesProgressed?: number
  summaryToday?: string
  planTomorrow?: string
}

const lastEvent = (empId: number, date: string) =>
  q.get<Row>(`SELECT * FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, empId, date)

function answerFor(ev: Row, name: string) {
  const first = q.get<Row>(`SELECT late_minutes FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL AND ${IS_IN} AND NOT (${NOT_COUNTED_SQL}) ORDER BY check_in_at, id LIMIT 1`, ev.employee_id, ev.work_date)
  const waiting = ev.review_status === REVIEW.waiting
  const at = new Date(ev.check_in_at)
  return {
    ok: true,
    eventKind: 'CHECK_IN',
    personName: name,
    dubaiTimeStr: `${dubaiTime(ev.check_in_at)} GST`,
    waiting,
    reasons: listOf(ev.review_reasons),
    lateMinutes: Number((waiting ? ev : (first ?? ev)).late_minutes ?? 0),
    isWithinWorkHours: isWithinDubaiDutyHours(at, loadSettings()),
    wifiVerified: ev.terminal_type === 'Office Wi-Fi',
    distanceMeters: ev.distance_m ?? null,
    schedule: getDutyScheduleForDate(at, loadSettings()),
    attendance: waiting ? null : (q.get<Row>(`SELECT * FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, ev.employee_id, ev.work_date) ?? null),
  }
}
export const listOf = (raw: unknown): string[] => String(raw ?? '').split('\n').map(s => s.trim()).filter(Boolean)

export async function checkIn(req: FastifyRequest, reply: FastifyReply, b: AttendancePunch) {
  const me = req.user!
  if (me.party_id) throw forbidden('Staff only')
  const code = String(b.qrToken ?? '').trim()
  const byBadge = /^BW-BADGE:/i.test(code)
  // A badge is shown by one person and scanned by reception, so the attendance belongs to the badge, not to the scanner.
  const user = byBadge ? badgeHolder(me, code) : me
  const emp = resolveOrEnsureEmployeeForUser(user)
  const now = new Date()
  const date = dubaiDateString(now)

  // The same check-in sent twice (a slow line, two taps) is one check-in.
  const repeated = () => {
    const last = lastEvent(emp.id, date)
    return last?.check_in_at && !last.check_out_at && last.review_status !== REVIEW.refused && Math.abs(Date.now() - Date.parse(last.check_in_at)) < 60_000 ? answerFor(last, user.name) : null
  }
  const same = repeated()
  if (same) return same

  const office = headOffice()
  let onNetwork = !byBadge && onOfficeNetwork(req)
  const place = byBadge ? null : readPlace(user, b, req)
  const metres = place ? metresBetween(place.lat, place.lng, office.latitude, office.longitude) : null
  const near = metres !== null && metres <= office.geofenceRadiusM + Math.min(place!.accuracyM ?? 0, 150)
  const phone = phoneOf(req, b.phoneName)
  if (!byBadge && !onNetwork) onNetwork = learnOfficeNetwork(req, user, b, place, metres !== null && metres <= office.geofenceRadiusM, phone)
  const reasons: string[] = []
  const notes: string[] = []
  let proof = ''
  let terminal = 'Office Reception QR'
  let ref = ''
  let nonce = ''

  const field = b.action === 'field_checkin' || b.action === 'remote_checkin'
  if (byBadge) {
    proof = `Badge scanned at reception by ${me.name}`
    ref = 'STAFF_BADGE'
  } else if (field) {
    terminal = 'Live GPS Field Check-In'
    ref = 'FIELD'
    proof = 'Live location'
    if (b.action === 'field_checkin') {
      exactPlace(place)
      if (!FIELD_REASONS.includes(b.reason as never)) throw bad('Choose why you start outside the office')
      if (String(b.place ?? '').trim().length < 5) throw bad('Write the building and the area')
      if (!b.photo) throw photoError('Take the photo first')
      notes.push(`${b.reason}: ${String(b.place).trim().slice(0, 160)}`)
    } else {
      notes.push(b.notes ? String(b.notes).slice(0, 200) : 'Outside the office, no reason given')
    }
    reasons.push('Started the day outside the office')
    if (near) reasons.push('The location is the office itself')
  } else {
    if (code) {
      const c = readReceptionCode(code)
      nonce = c.nonce
      proof = c.live ? 'Reception code and location' : 'Wall poster and location'
      ref = c.live ? 'KIOSK_QR' : 'WALL_POSTER'
    } else if (b.action === 'wifi_checkin' || b.action === 'gps_checkin' || b.action === 'office_checkin') {
      if (b.action === 'wifi_checkin' && !onNetwork) throw bad(`This phone is not on the office internet. Join the ${office.wifi_ssid} Wi-Fi, or scan the code at reception.`)
      proof = 'Location'
      ref = 'GPS'
    } else {
      throw bad('Choose how you are checking in, or scan the reception code.')
    }
    if (onNetwork) {
      proof = 'Office internet'
      terminal = 'Office Wi-Fi'
      ref = 'WIFI'
      if (metres !== null && metres - (place!.accuracyM ?? 0) > office.geofenceRadiusM + 1000) reasons.push(`The phone is ${kmText(metres)} from the office, although it uses the office internet`)
    } else {
      if (metres !== null && !near) throw bad(`You are about ${kmText(metres)} from the office. Come to reception, or choose “Outside the office”.`)
      if (!nonce) reasons.push('Location only: not on the office internet and no code from the reception screen')
      if (phone.browser) reasons.push('Sent from a browser, which cannot show whether a location is invented')
      else if (place && b.mocked !== false) reasons.push('The phone did not say whether the location is real')
      if (place && place.accuracyM === null) reasons.push('The location came without its accuracy: the app is an older version')
      else if (place && place.accuracyM! > maxAccuracy()) reasons.push(`The location is only known to about ${kmText(place.accuracyM!)}`)
    }
    if (!place) reasons.push('The location was not shared')
  }
  if (place && !byBadge) reasons.push(...travelNote(lastSeen(user.id), place, now.getTime()), ...(field ? sameSpotNote(user.id, place) : []))

  const photo = byBadge ? null : await readLivePhoto(user.id, b.photo, b.photoToken)
  const atOffice = onNetwork && !field
  if (photo) reasons.push(...photo.notes)
  else if (!byBadge && !atOffice) reasons.push('No live photo')

  const settings = loadSettings()
  const arrival = evaluateDubaiArrival(now, settings)
  const schedule = getDutyScheduleForDate(now, settings)
  let ev: Row
  try {
    ev = await withPhoto(photo, keep => {
      // Only once per person: the picture of a code that was already used does not work a second time.
      if (nonce && !useOnce('code', user.id, nonce, 180_000)) throw new UsedTwice('You used this code already. Wait for the next one on the reception screen.', 'code')
      if (atOffice && olderApp(req, user, phone)) proof = 'Office internet, with an older app'
      else if (!byBadge) reasons.push(...phoneNote(claimPhone(user, phone), phone))
      const came = q.get(`SELECT id FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL AND ${IS_IN} AND NOT (${NOT_COUNTED_SQL}) LIMIT 1`, emp.id, date)
      const waiting = reasons.length > 0
      if (b.notes && !field) notes.push(String(b.notes).slice(0, 200))
      const rec = createRecord(
        getDef('attendance_events'),
        {
          employee_id: emp.id,
          user_id: user.id,
          work_date: date,
          shift_name: schedule.shiftName,
          grace_minutes: schedule.graceMinutes,
          terminal_type: terminal,
          qr_token_ref: `CHECK_IN:${ref}:${user.id}:${now.getTime()}`,
          check_in_at: now.toISOString(),
          duty_status: !came && arrival.isLate ? 'Late Arrival' : 'On Duty',
          // Only the first check-in that counts can be late; somebody who comes back from a visit is not late again.
          late_minutes: came ? 0 : arrival.lateMinutes,
          gps_lat: place ? String(place.lat) : undefined,
          gps_lng: place ? String(place.lng) : undefined,
          gps_accuracy_m: place?.accuracyM ?? undefined,
          distance_m: metres ?? undefined,
          device_id: byBadge ? undefined : (phone.id ?? undefined),
          client_ip: provenAddress(req) ?? undefined,
          proof,
          review_status: waiting ? REVIEW.waiting : REVIEW.counted,
          review_reasons: reasons.join('\n'),
          notes: notes.length ? notes.join(' · ') : `Checked in at ${dubaiTime(now.toISOString())} · ${schedule.display}`,
        },
        SYSTEM_CTX,
      )
      keep({ userId: user.id, eventId: Number(rec.id) })
      if (!waiting) settleDay(emp.id, date)
      return rec
    })
  } catch (e) {
    const twin = e instanceof UsedTwice ? repeated() : null
    if (twin) return twin
    throw e
  }
  if (!onNetwork && near && saysOfficeWifi(b.network)) {
    for (const k of networkKeepers()) {
      notify(k.id, 'The office internet is not known', `${user.name} is on the office Wi-Fi, but the server does not know its internet address${officeNetworks().length ? ' any more' : ' yet'}. Open this in the office and press “This is the office internet”.`, '/check-ins?tab=network', 'approval', `office-net:${date}:${k.id}`)
    }
  }
  if (reasons.length) {
    for (const id of decidersOf(user)) {
      notify(id, `${user.name} waits for your approval`, `Check-in at ${dubaiTime(ev.check_in_at)}. ${reasons.slice(0, 2).join('. ')}.`, '/check-ins', 'approval', `checkin-wait:${user.id}:${date}:${id}`)
    }
  }
  reply.code(201)
  return answerFor(ev, user.name)
}

/** Going home is never refused, but where it was pressed is written down. */
export function checkOut(req: FastifyRequest, b: AttendancePunch) {
  const user = req.user!
  if (user.party_id) throw forbidden('Staff only')
  const emp = resolveOrEnsureEmployeeForUser(user)
  const now = new Date()
  const date = dubaiDateString(now)
  const place = readPlace(user, b, req)
  const office = headOffice()
  const metres = place ? metresBetween(place.lat, place.lng, office.latitude, office.longitude) : null
  const onNetwork = onOfficeNetwork(req)
  const phone = phoneOf(req, b.phoneName)
  const schedule = getDutyScheduleForDate(now, loadSettings())
  const came = q.get<Row>(`SELECT * FROM attendance_events WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL AND ${IS_IN} AND COALESCE(review_status, '') <> ? ORDER BY check_in_at, id LIMIT 1`, emp.id, date, REVIEW.refused)
  const day = q.get<Row>(`SELECT id, check_in FROM attendance WHERE employee_id = ? AND att_date = ? AND check_in IS NOT NULL AND deleted_at IS NULL LIMIT 1`, emp.id, date)
  const reasons = [
    ...(came || day ? [] : ['Checked out without a check-in']),
    ...(onNetwork ? [] : metres === null ? ['Checked out without a location'] : metres > office.geofenceRadiusM + (place!.accuracyM ?? 0) ? [`Checked out ${kmText(metres)} from the office`] : []),
    ...(place ? travelNote(lastSeen(user.id), place, now.getTime()) : []),
  ]
  tx(() => {
    createRecord(
      getDef('attendance_events'),
      {
        employee_id: emp.id, user_id: user.id, work_date: date, shift_name: schedule.shiftName, grace_minutes: schedule.graceMinutes,
        terminal_type: onNetwork ? 'Office Wi-Fi' : metres !== null && metres > office.geofenceRadiusM ? 'Live GPS Field Check-In' : 'Office Reception QR',
        qr_token_ref: `CHECK_OUT:${user.id}:${now.getTime()}`,
        check_in_at: came?.check_in_at ?? null, check_out_at: now.toISOString(), duty_status: 'On Duty', late_minutes: 0,
        gps_lat: place ? String(place.lat) : undefined, gps_lng: place ? String(place.lng) : undefined, gps_accuracy_m: place?.accuracyM ?? undefined, distance_m: metres ?? undefined,
        device_id: phone.id ?? undefined, client_ip: provenAddress(req) ?? undefined, proof: onNetwork ? 'Office internet' : place ? 'Live location' : '',
        review_status: REVIEW.counted, review_reasons: reasons.join('\n'),
        notes: `Checked out at ${dubaiTime(now.toISOString())}`,
      },
      SYSTEM_CTX,
    )
    // Without a check-in that counts there is no day to close: leaving is not proof of having worked.
    if (day) q.run(`UPDATE attendance SET check_out = ?, updated_at = ? WHERE id = ?`, nowLocal(now), nowIso(), day.id)
  })
  return {
    ok: true, eventKind: 'CHECK_OUT', dubaiTimeStr: `${dubaiTime(now.toISOString())} GST`, lateMinutes: 0, attendanceId: day ? Number(day.id) : undefined, schedule, reasons,
    note: came || day ? '' : 'You did not check in today. Ask your manager or HR to correct the day.',
  }
}

/** Where the person's own check-in of today stands. */
export function myCheckIn(userId: number, date = todayStr()): MyCheckIn {
  const rows = q.all<Row>(`SELECT * FROM attendance_events WHERE user_id = ? AND work_date = ? AND deleted_at IS NULL AND ${IS_IN} ORDER BY id`, userId, date)
  const pick = rows.filter(r => ![REVIEW.waiting, REVIEW.refused].includes(r.review_status))[0] ?? rows.filter(r => r.review_status === REVIEW.waiting)[0] ?? rows.at(-1)
  if (!pick) return { state: 'none', time: '', reasons: [], answer: '', field: false }
  return {
    state: pick.review_status === REVIEW.waiting ? 'waiting' : pick.review_status === REVIEW.refused ? 'refused' : 'counted',
    time: dubaiTime(pick.check_in_at),
    reasons: listOf(pick.review_reasons),
    answer: String(pick.review_note ?? ''),
    field: pick.terminal_type === 'Live GPS Field Check-In',
  }
}

// ----------------------------------------------------------------------------- approving

/** Whose check-ins and visits this person decides about. Never their own. */
export function decidesAbout(viewer: SessionUser): (userId: number) => boolean {
  if (viewer.party_id) return () => false
  const me = Number(viewer.id)
  if (roleOf(viewer) === 'OWNER') return id => Number(id) !== me
  if (!canSeeTeamDay(viewer)) return () => false
  const mine = new Set(visibleStaff(viewer).map(p => Number(p.id)))
  return id => Number(id) !== me && mine.has(Number(id))
}

/** Who hears about something that waits: the leaders, HR and the office admin of this person; the Owners only when there is nobody else. */
export function decidersOf(user: { id: number }): number[] {
  const all = q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL AND id <> ?`, user.id)
    .map(r => loadUser(Number(r.id)))
    .filter((u): u is SessionUser => !!u && decidesAbout(u)(user.id))
  const staff = all.filter(u => roleOf(u) !== 'OWNER')
  return (staff.length ? staff : all).map(u => Number(u.id))
}

const EVENT_SQL = `SELECT e.*, u.name AS person, u.designation, p.id AS photo_id, p.sign, d.label AS phone_label, d.status AS phone_status, r.name AS decided_name
  FROM attendance_events e JOIN users u ON u.id = e.user_id
  LEFT JOIN checkin_photos p ON p.event_id = e.id
  LEFT JOIN staff_devices d ON d.user_id = e.user_id AND d.device_id = e.device_id
  LEFT JOIN users r ON r.id = e.reviewed_by
  WHERE e.deleted_at IS NULL AND COALESCE(e.qr_token_ref, '') NOT LIKE 'CHECK_OUT%' AND e.check_in_at IS NOT NULL`
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

function checkInRow(e: Row, can: (id: number) => boolean): CheckInRow {
  return {
    id: Number(e.id), userId: Number(e.user_id), name: e.person, designation: e.designation || '',
    photoUrl: e.photo_id ? `/api/v1/attendance/photo/${e.photo_id}` : null,
    sign: e.sign ? (HAND_SIGNS[e.sign as HandSign] ?? '') : '',
    date: String(e.work_date), time: dubaiTime(e.check_in_at), lateMinutes: Number(e.late_minutes ?? 0),
    status: (e.review_status || REVIEW.counted) as ReviewStatus, proof: e.proof || e.terminal_type || '', reasons: listOf(e.review_reasons), notes: e.notes || '',
    lat: num(e.gps_lat), lng: num(e.gps_lng), accuracyM: num(e.gps_accuracy_m), distanceM: num(e.distance_m),
    phone: e.phone_label || '', newPhone: e.phone_status === 'Pending' && listOf(e.review_reasons).some(r => r.startsWith('New phone')),
    decidedBy: e.decided_name || '', decidedAt: e.reviewed_at || '', answer: e.review_note || '', canDecide: can(Number(e.user_id)),
  }
}

/** What waits, and what was recorded on one day, for the people this viewer decides about. */
export function checkInBoard(viewer: SessionUser, date: string): { waiting: CheckInRow[]; day: CheckInRow[]; left: LeftRow[] } {
  const can = decidesAbout(viewer)
  const mine = (rows: Row[]) => rows.filter(e => can(Number(e.user_id))).map(e => checkInRow(e, can))
  return {
    waiting: mine(q.all<Row>(`${EVENT_SQL} AND e.review_status = ? ORDER BY e.id DESC LIMIT 300`, REVIEW.waiting)),
    day: mine(q.all<Row>(`${EVENT_SQL} AND e.work_date = ? AND COALESCE(e.review_status, '') <> ? ORDER BY e.id DESC LIMIT 300`, date, REVIEW.waiting)),
    left: q
      .all<Row>(`SELECT e.id, e.user_id, e.check_out_at, e.review_reasons, e.gps_lat, e.gps_lng, u.name FROM attendance_events e JOIN users u ON u.id = e.user_id WHERE e.work_date = ? AND e.deleted_at IS NULL AND e.check_out_at IS NOT NULL ORDER BY e.id DESC LIMIT 300`, date)
      .filter(e => can(Number(e.user_id)))
      .map(e => ({ id: Number(e.id), userId: Number(e.user_id), name: e.name, time: dubaiTime(e.check_out_at), reasons: listOf(e.review_reasons), lat: num(e.gps_lat), lng: num(e.gps_lng) })),
  }
}

export function decideCheckIn(req: FastifyRequest, id: number, d: { approve: boolean; note: string; timeAgreed: boolean; acceptPhone: boolean }): CheckInRow {
  const me = req.user!
  const can = decidesAbout(me)
  const e = q.get<Row>(`${EVENT_SQL} AND e.id = ?`, id)
  if (!e || (!can(Number(e.user_id)) && Number(e.user_id) !== Number(me.id))) throw notFound('This check-in was not found')
  if (Number(e.user_id) === Number(me.id)) throw forbidden('Somebody else decides about your own check-in')
  const next = d.approve ? REVIEW.approved : REVIEW.refused
  if (e.review_status === next) throw conflict(`This check-in is already ${d.approve ? 'approved' : 'not accepted'}`)
  if (d.approve && (e.review_status === REVIEW.counted || !e.review_status)) throw conflict('This check-in counts already')
  if (!d.approve && d.note.trim().length < 3) throw bad('Write the reason. The person reads it.')
  tx(() => {
    const agreed = d.approve && d.timeAgreed
    patchRecord(
      getDef('attendance_events'), id,
      { review_status: next, reviewed_by: me.id, reviewed_at: nowIso(), review_note: d.note.trim(), ...(agreed ? { late_minutes: 0, duty_status: 'On Duty' } : {}) },
      { ...reqCtx(req), system: true },
    )
    if (d.approve && d.acceptPhone && e.phone_status === 'Pending') acceptPhone(Number(e.user_id), String(e.device_id), Number(me.id))
    settleDay(Number(e.employee_id), String(e.work_date))
  })
  notify(
    Number(e.user_id),
    d.approve ? `Your check-in at ${dubaiTime(e.check_in_at)} counts` : `Your check-in at ${dubaiTime(e.check_in_at)} was not accepted`,
    [d.approve ? `Approved by ${me.name}.` : `By ${me.name}: ${d.note.trim()}`, d.approve && d.note.trim() ? d.note.trim() : '', d.approve ? '' : e.work_date === todayStr() ? 'Check in again.' : 'Speak to them if this is wrong.'].filter(Boolean).join(' '),
    '/check-in', d.approve ? 'info' : 'approval', `checkin-answer:${id}:${next}`,
  )
  return checkInRow(q.get<Row>(`${EVENT_SQL} AND e.id = ?`, id)!, can)
}

/** The photo of a check-in or a visit: for the person themselves and whoever decides about them. */
export async function checkInPhoto(viewer: SessionUser, id: number): Promise<Buffer> {
  const p = q.get<Row>(`SELECT user_id, stored_name FROM checkin_photos WHERE id = ?`, id)
  if (!p || (Number(p.user_id) !== Number(viewer.id) && !decidesAbout(viewer)(Number(p.user_id)))) throw notFound('Photo not found')
  const buf = await storage.getObject(String(p.stored_name)).catch(() => null)
  if (!buf) throw notFound('Photo not found')
  return buf
}

/** Internet addresses several people used while they scanned the reception code: most likely the office. */
export function likelyOfficeNetworks(known: string[]): { address: string; people: number }[] {
  return q
    .all<Row>(
      `SELECT client_ip, COUNT(DISTINCT user_id) AS n FROM attendance_events WHERE work_date >= ? AND qr_token_ref LIKE 'CHECK_IN:KIOSK_QR%' AND NOT (${NOT_COUNTED_SQL}) AND client_ip IS NOT NULL AND client_ip <> '' AND deleted_at IS NULL GROUP BY client_ip`,
      todayStr(new Date(Date.now() - 14 * 86_400_000)),
    )
    .map(r => ({ address: String(r.client_ip), people: Number(r.n) }))
    .filter(r => r.people >= 2 && !known.includes(r.address))
    .sort((a, b) => b.people - a.people)
    .slice(0, 3)
}

/** Photos and exact places are kept as long as the privacy page promises, then only the times stay. */
export async function forgetOldEvidence(days = Math.max(1, Number(getSetting('gps_retention_days')) || 90)): Promise<number> {
  const before = todayStr(new Date(Date.now() - days * 86_400_000))
  const old = q.all<{ id: number; stored_name: string }>(`SELECT id, stored_name FROM checkin_photos WHERE taken_at < ? AND stored_name <> '' ORDER BY id LIMIT 500`, before)
  for (const p of old) {
    await removeStored(p.stored_name)
    // The fingerprint stays, so an old photo cannot come back.
    q.run(`UPDATE checkin_photos SET stored_name = '', look = '' WHERE id = ?`, p.id)
  }
  const a = q.run(`UPDATE attendance_events SET gps_lat = NULL, gps_lng = NULL, gps_accuracy_m = NULL WHERE work_date < ? AND gps_lat IS NOT NULL`, before)
  const v = q.run(
    `UPDATE field_sessions SET last_lat = NULL, last_lng = NULL, start_lat = NULL, start_lng = NULL, arrive_lat = NULL, arrive_lng = NULL, end_lat = NULL, end_lng = NULL WHERE duty_date < ? AND (last_lat IS NOT NULL OR start_lat IS NOT NULL)`,
    before,
  )
  const n = old.length + Number(a.changes) + Number(v.changes)
  if (n) logAudit(SYSTEM_CTX, 'attendance', 0, 'location-forgotten', { before, photos: old.length, checkIns: Number(a.changes), visits: Number(v.changes) }, `Photos and places before ${before}`)
  return n
}
