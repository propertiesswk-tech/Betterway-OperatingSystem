// Bank and client visits with proof: where they started, the live photo and the place on arrival, the points on the
// way and where they ended. All times are the server's. What does not fit together is marked for a manager to look at;
// an invented location is refused.
import type { FastifyRequest } from 'fastify'
import type { SessionUser } from '../auth'
import { isDemoWorkspace, q } from '../db'
import { createRecord, getDef, patchRecord, SYSTEM_CTX } from '../engine'
import { pgPubSub } from '../lib/pg-pubsub'
import { notify, notifyLeadership } from '../notify'
import { reqCtx } from '../routes/helpers'
import { getSetting } from '../settings'
import { addDays, bad, conflict, forbidden, notFound, nowIso, todayStr } from '../util'
import { HAND_SIGNS, kmText, type HandSign, type VisitPoint, type VisitRow } from '../../shared/check-in'
import { getDubaiTimeParts } from '../../shared/uae-company-standards'
import { claimPhoneNotes, decidersOf, decidesAbout, exactPlace, lastSeen, listOf, phoneOf, readLivePhoto, readPlace, sameSpotNote, travelNote, withPhoto, type AttendancePunch, type Place } from './check-in'
import { headOffice, metresBetween } from './office-place'

type Row = Record<string, any>
type Input = Omit<AttendancePunch, 'place'>
export const OPEN_SQL = `status IN ('Active (On Duty)', 'SOS Emergency Active')`
const TO_CHECK = 'Pending Human Review'
const DONE = 'Completed (Off Duty)'
export const visitScope = () => `field-gps:${isDemoWorkspace() ? 'demo' : 'prod'}`
const tell = (type: string, user: { id: number; name: string }, id: number, more: Row = {}) => void pgPubSub.publish(visitScope(), { type, sessionId: id, userId: user.id, userName: user.name, at: nowIso(), ...more })

/** Marks a visit for a manager. A mark stays, whatever comes after it. */
function mark(id: number, notes: string[]): void {
  if (!notes.length) return
  const have = listOf(q.val(`SELECT review_reasons FROM field_sessions WHERE id = ?`, id))
  const all = [...new Set([...have, ...notes])]
  if (all.length === have.length) return
  q.run(`UPDATE field_sessions SET review_reasons = ?, review_status = ?, updated_at = ? WHERE id = ?`, all.join('\n').slice(0, 2000), TO_CHECK, nowIso(), id)
}

function addPoint(visit: Row, place: Place, kind: VisitPoint['kind'], deviceId: string | null): void {
  const now = nowIso()
  const point: VisitPoint = { at: now, lat: place.lat, lng: place.lng, accuracyM: place.accuracyM, kind }
  q.run(
    `INSERT INTO duty_location_batches(field_session_id, employee_id, user_id, device_id, points_json, points_count, last_lat, last_lng, accuracy_m, recorded_at, received_at) VALUES (?,?,?,?,?,1,?,?,?,?,?)`,
    visit.id, visit.employee_id ?? 0, visit.user_id, deviceId, JSON.stringify([point]), String(place.lat), String(place.lng), place.accuracyM, now, now,
  )
  q.run(`UPDATE field_sessions SET last_lat = ?, last_lng = ?, gps_accuracy_m = ?, last_location_at = ?, updated_at = ? WHERE id = ?`, String(place.lat), String(place.lng), place.accuracyM, now, now, visit.id)
}
const oldApp = (place: Place) => (place.accuracyM === null ? ['A location came without its accuracy: the app is an older version'] : [])

/** Every member of staff records their own visit, whatever their HR rights. */
function newVisit(req: FastifyRequest, fields: Row): Row {
  const user = req.user!
  const now = nowIso()
  return createRecord(
    getDef('field_sessions'),
    {
      employee_id: q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, user.id) ?? null,
      user_id: user.id,
      duty_date: todayStr(),
      scheduled_start: now,
      scheduled_end: new Date(Date.now() + 8 * 3600_000).toISOString(),
      started_at: now,
      retention_until: addDays(todayStr(), Math.max(1, Number(getSetting('gps_retention_days')) || 90)),
      ...fields,
    },
    { ...reqCtx(req), system: true },
  )
}

function openVisit(user: { id: number }, id: number): Row {
  const v = q.get<Row>(`SELECT * FROM field_sessions WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, id, user.id)
  if (!v) throw notFound('Visit not found')
  if (v.ended_at || !/^(Active|SOS)/.test(String(v.status))) throw conflict('This visit is finished already')
  return v
}

/** Reads the place for one of the person's visits. An invented one also marks the open visit. */
function placeFor(req: FastifyRequest, b: Input, visitId?: number): Place | null {
  try {
    return readPlace(req.user!, b, req)
  } catch (e) {
    if (visitId && (e as { status?: number }).status === 422) mark(visitId, ['Tried to send an invented location'])
    throw e
  }
}

export function startVisit(req: FastifyRequest, b: Input & { assigned_location?: string; purpose?: string; mortgage_case_id?: number | null }): Row {
  const user = req.user!
  if (user.party_id) throw forbidden('Staff only')
  const place = exactPlace(placeFor(req, b))
  const open = q.get<Row>(`SELECT assigned_location FROM field_sessions WHERE user_id = ? AND deleted_at IS NULL AND ${OPEN_SQL} LIMIT 1`, user.id)
  if (open) throw conflict(`Finish your visit to ${open.assigned_location} first`)
  const phone = phoneOf(req, b.phoneName)
  const notes = [...oldApp(place), ...claimPhoneNotes(user, phone), ...travelNote(lastSeen(user.id), place), ...sameSpotNote(user.id, place)]
  const visit = newVisit(req, {
    mortgage_case_id: b.mortgage_case_id ?? null,
    status: 'Active (On Duty)',
    assigned_location: String(b.assigned_location || b.purpose || 'Bank or client meeting').trim().slice(0, 200),
    start_lat: String(place.lat),
    start_lng: String(place.lng),
    notes: String(b.purpose || '').trim().slice(0, 300),
  })
  addPoint(visit, place, 'start', phone.id)
  mark(Number(visit.id), notes)
  tell('start', user, Number(visit.id), { lat: place.lat, lng: place.lng, location: visit.assigned_location })
  return q.get<Row>(`SELECT * FROM field_sessions WHERE id = ?`, visit.id)!
}

/** One more point on the way. Only while the visit is open. */
export function pingVisit(req: FastifyRequest, id: number, b: Input): void {
  const user = req.user!
  const visit = openVisit(user, id)
  const place = placeFor(req, b, id)
  if (!place) throw bad('Switch on the location on this phone, then try again.')
  const from = visit.last_lat ? { lat: Number(visit.last_lat), lng: Number(visit.last_lng), at: Date.parse(visit.last_location_at) } : null
  // A place known only roughly is no point on the map, and no reason to suspect anybody either.
  if (place.accuracyM !== null && place.accuracyM > 1000) return
  mark(id, [...oldApp(place), ...travelNote(from, place)])
  addPoint(visit, place, 'way', phoneOf(req, b.phoneName).id)
  tell('ping', user, id, { lat: place.lat, lng: place.lng })
}

/** "I have arrived": the live photo and the exact place, once per visit. */
export async function arriveAtVisit(req: FastifyRequest, id: number, b: Input): Promise<void> {
  const user = req.user!
  const visit = openVisit(user, id)
  if (visit.arrived_at) throw conflict('You arrived already')
  const place = exactPlace(placeFor(req, b, id))
  const photo = await readLivePhoto(user.id, b.photo, b.photoToken)
  if (!photo) throw bad('Take the photo first', { reason: 'photo' })
  const phone = phoneOf(req, b.phoneName)
  const office = headOffice()
  const fromOffice = metresBetween(place.lat, place.lng, office.latitude, office.longitude)
  const from = visit.last_lat ? { lat: Number(visit.last_lat), lng: Number(visit.last_lng), at: Date.parse(visit.last_location_at) } : null
  await withPhoto(photo, keep => {
    keep({ userId: user.id, visitId: id })
    const now = nowIso()
    const r = q.run(`UPDATE field_sessions SET arrived_at = ?, arrive_lat = ?, arrive_lng = ?, updated_at = ? WHERE id = ? AND arrived_at IS NULL`, now, String(place.lat), String(place.lng), now, id)
    if (!r.changes) throw conflict('You arrived already')
    addPoint(visit, place, 'arrived', phone.id)
    mark(id, [...claimPhoneNotes(user, phone), ...photo.notes, ...travelNote(from, place), ...sameSpotNote(user.id, place), ...(fromOffice <= 150 ? ['Arrived at our own office'] : [])])
  })
  tell('arrived', user, id, { lat: place.lat, lng: place.lng })
}

export function endVisit(req: FastifyRequest, id: number, b: Input & { outcome?: string }): void {
  const user = req.user!
  const visit = openVisit(user, id)
  const place = placeFor(req, b, id)
  const notes: string[] = []
  const now = nowIso()
  if (place) {
    const from = { lat: Number(visit.last_lat), lng: Number(visit.last_lng), at: Date.parse(visit.last_location_at) }
    if (visit.last_lat) notes.push(...travelNote(from, place))
    notes.push(...oldApp(place))
    addPoint(visit, place, 'end', phoneOf(req, b.phoneName).id)
    q.run(`UPDATE field_sessions SET end_lat = ?, end_lng = ? WHERE id = ?`, String(place.lat), String(place.lng), id)
    if (visit.arrive_lat) {
      const away = metresBetween(place.lat, place.lng, Number(visit.arrive_lat), Number(visit.arrive_lng)) - (place.accuracyM ?? 0)
      if (away > 1000) notes.push(`Finished ${kmText(away)} away from the place`)
    }
  } else notes.push('Finished without a location')
  if (!visit.arrived_at) notes.push('No photo and no place on arrival')
  else if (Date.parse(now) - Date.parse(visit.arrived_at) < 2 * 60_000) notes.push('Less than two minutes at the place')
  q.run(`UPDATE field_sessions SET status = ?, notes = ?, ended_at = ?, updated_at = ? WHERE id = ?`, DONE, String(b.outcome || visit.notes || '').slice(0, 2000), now, now, id)
  mark(id, notes)
  tellDeciders(user, id)
  tell('complete', user, id)
}

/** A call for help is never refused: it works without a visit, without a location and with a visit that is over. */
export function sosVisit(req: FastifyRequest, id: number, reason?: string, b: Input = {}): number {
  const user = req.user!
  if (user.party_id) throw forbidden('Staff only')
  const why = String(reason || '').trim().slice(0, 400)
  let place: Place | null = null
  try {
    place = readPlace(user, { ...b, mocked: false })
  } catch {
    /* A wrong location must not stop a call for help. */
  }
  const open = q.val<number>(`SELECT id FROM field_sessions WHERE user_id = ? AND deleted_at IS NULL AND ended_at IS NULL AND ${OPEN_SQL} ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, id DESC LIMIT 1`, user.id, id)
  const visit = open ?? Number(newVisit(req, { status: 'SOS Emergency Active', assigned_location: 'Call for help' }).id)
  q.run(`UPDATE field_sessions SET status = 'SOS Emergency Active', sos_triggered = 1, sos_reason = ?, updated_at = ? WHERE id = ?`, why || 'Help is needed at once', nowIso(), visit)
  if (place) addPoint(q.get<Row>(`SELECT * FROM field_sessions WHERE id = ?`, visit)!, place, 'way', null)
  tell('sos', user, visit)
  // The Owners and managers are alerted on their screens and phones, whether or not they have the map open.
  notifyLeadership(`SOS: ${user.name} needs help`, why || 'Call them now, then open the map to see where they are.', '/field-live', 'sos', `sos:${visit}`)
  return visit
}

function tellDeciders(user: { id: number; name: string }, id: number): void {
  const v = q.get<Row>(`SELECT assigned_location, review_status, review_reasons FROM field_sessions WHERE id = ?`, id)
  if (v?.review_status !== TO_CHECK) return
  for (const to of decidersOf(user)) notify(to, `Check the visit of ${user.name}`, `${v.assigned_location}. ${listOf(v.review_reasons).slice(0, 2).join('. ')}.`, '/check-ins?tab=visits', 'approval', `visit-check:${id}:${to}`)
}

/**
 * Closes visits nobody finished: after the evening hour, on the next day, or after twelve hours. A call for help stays
 * open until the next day. Runs every minute.
 */
export function closeForgottenVisits(now = new Date()): number {
  const { dateStr, minutesOfDay } = getDubaiTimeParts(now)
  const late = minutesOfDay >= Math.min(23, Math.max(12, Number(getSetting('field_duty_auto_stop_hour')) || 21)) * 60
  const open = q.all<Row>(`SELECT f.*, u.name AS person FROM field_sessions f JOIN users u ON u.id = f.user_id WHERE f.deleted_at IS NULL AND f.${OPEN_SQL} ORDER BY f.id LIMIT 200`)
  let n = 0
  for (const v of open) {
    const sos = String(v.status).startsWith('SOS')
    const old = String(v.duty_date) < dateStr
    const long = now.getTime() - Date.parse(v.started_at || v.created_at) > 12 * 3_600_000
    if (!(old || (!sos && (late || long)))) continue
    q.run(`UPDATE field_sessions SET status = 'Auto-Expired', ended_at = ?, updated_at = ? WHERE id = ? AND ended_at IS NULL`, now.toISOString(), nowIso(), v.id)
    mark(Number(v.id), ['Not finished by the person: the system closed it', ...(v.arrived_at ? [] : ['No photo and no place on arrival'])])
    notify(Number(v.user_id), 'Your visit was closed by the system', `You did not finish the visit to ${v.assigned_location}. Your manager looks at it.`, '/field-duty', 'info', `visit-closed:${v.id}`)
    tellDeciders({ id: Number(v.user_id), name: v.person }, Number(v.id))
    n++
  }
  return n
}

// ----------------------------------------------------------------------------- reading and checking

const VISIT_SQL = `SELECT f.*, u.name AS person, p.id AS photo_id, p.sign, r.name AS decided_name,
    (SELECT COUNT(*) FROM duty_location_batches b WHERE b.field_session_id = f.id) AS points
  FROM field_sessions f LEFT JOIN users u ON u.id = f.user_id
  LEFT JOIN checkin_photos p ON p.visit_id = f.id
  LEFT JOIN users r ON r.id = f.reviewed_by
  WHERE f.deleted_at IS NULL`
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

export function visitRow(f: Row, viewer: SessionUser, can = decidesAbout(viewer)): VisitRow {
  const s = String(f.status || '')
  const open = !f.ended_at && /^(Active|SOS)/.test(s)
  const end = f.ended_at ? Date.parse(f.ended_at) : Date.now()
  return {
    id: Number(f.id), userId: Number(f.user_id), name: f.person || 'Colleague', place: f.assigned_location || 'Visit',
    purpose: open ? f.notes || '' : '', outcome: open ? '' : f.notes || '',
    state: s.startsWith('SOS') && open ? 'SOS' : s === 'Auto-Expired' ? 'closed by the system' : !open ? 'finished' : f.arrived_at ? 'at the place' : 'on the way',
    review: f.review_status || 'Normal', reasons: listOf(f.review_reasons),
    startedAt: f.started_at || f.created_at, arrivedAt: f.arrived_at || null, endedAt: f.ended_at || null,
    minutesAtPlace: f.arrived_at ? Math.max(0, Math.round((end - Date.parse(f.arrived_at)) / 60_000)) : null,
    points: Number(f.points ?? 0), photoUrl: f.photo_id ? `/api/v1/attendance/photo/${f.photo_id}` : null, sign: f.sign ? (HAND_SIGNS[f.sign as HandSign] ?? '') : '',
    lat: num(f.arrive_lat ?? f.last_lat), lng: num(f.arrive_lng ?? f.last_lng), accuracyM: num(f.gps_accuracy_m),
    decidedBy: f.decided_name || '', answer: f.review_note || '', mine: Number(f.user_id) === Number(viewer.id), canDecide: can(Number(f.user_id)),
  }
}

export function listVisits(viewer: SessionUser, all: boolean, limit: number): Row[] {
  return all ? q.all<Row>(`${VISIT_SQL} ORDER BY f.id DESC LIMIT ?`, limit) : q.all<Row>(`${VISIT_SQL} AND f.user_id = ? ORDER BY f.id DESC LIMIT ?`, viewer.id, limit)
}

/** Visits that wait for this viewer, then the ones finished on this day. */
export function visitBoard(viewer: SessionUser, date: string): { waiting: VisitRow[]; day: VisitRow[] } {
  const can = decidesAbout(viewer)
  const mine = (rows: Row[]) => rows.filter(f => can(Number(f.user_id))).map(f => visitRow(f, viewer, can))
  return {
    waiting: mine(q.all<Row>(`${VISIT_SQL} AND f.review_status = ? AND f.ended_at IS NOT NULL ORDER BY f.id DESC LIMIT 300`, TO_CHECK)),
    day: mine(q.all<Row>(`${VISIT_SQL} AND f.duty_date = ? AND NOT (f.review_status = ? AND f.ended_at IS NOT NULL) ORDER BY f.id DESC LIMIT 300`, date, TO_CHECK)),
  }
}

/** One visit with every point. When a colleague looks at it, that is written down. */
export function visitDetail(viewer: SessionUser, id: number, seesAll: boolean): { visit: VisitRow; trail: VisitPoint[] } {
  const f = q.get<Row>(`${VISIT_SQL} AND f.id = ?`, id)
  const visit = f && visitRow(f, viewer)
  if (!f || !visit || !(visit.mine || visit.canDecide || seesAll)) throw notFound('Visit not found')
  if (!visit.mine) {
    const open = visit.state !== 'finished' && visit.state !== 'closed by the system'
    createRecord(getDef('location_access_logs'), { field_session_id: id, employee_id: f.employee_id ?? null, accessed_by: viewer.id, accessed_at: nowIso(), is_within_work_hours: open, access_outcome: 'Granted – Active Duty', exception_reason: open ? '' : 'Looked at a finished visit' }, SYSTEM_CTX)
  }
  const trail = q
    .all<{ points_json: string }>(`SELECT points_json FROM duty_location_batches WHERE field_session_id = ? ORDER BY id LIMIT 1000`, id)
    .flatMap(b => {
      try {
        return JSON.parse(b.points_json) as VisitPoint[]
      } catch {
        return []
      }
    })
  return { visit, trail }
}

export function decideVisit(req: FastifyRequest, id: number, d: { answer: 'Verified' | 'Excused' | 'Not accepted'; note: string }): VisitRow {
  const me = req.user!
  const f = q.get<Row>(`${VISIT_SQL} AND f.id = ?`, id)
  if (!f || (!decidesAbout(me)(Number(f.user_id)) && Number(f.user_id) !== Number(me.id))) throw notFound('Visit not found')
  if (Number(f.user_id) === Number(me.id)) throw forbidden('Somebody else checks your own visit')
  if (!f.ended_at) throw bad('This visit is still open')
  if (d.answer !== 'Verified' && d.note.trim().length < 3) throw bad('Write the reason. The person reads it.')
  patchRecord(getDef('field_sessions'), id, { review_status: d.answer, reviewed_by: me.id, reviewed_at: nowIso(), review_note: d.note.trim() }, { ...reqCtx(req), system: true })
  if (d.answer !== 'Verified') notify(Number(f.user_id), d.answer === 'Excused' ? 'Your visit was accepted with a note' : 'Your visit was not accepted', `${f.assigned_location}, ${f.duty_date}. ${me.name}: ${d.note.trim()}`, '/field-duty', d.answer === 'Excused' ? 'info' : 'approval', `visit-answer:${id}:${d.answer}`)
  return visitRow(q.get<Row>(`${VISIT_SQL} AND f.id = ?`, id)!, me)
}
