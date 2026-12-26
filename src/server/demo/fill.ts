// Fills the demo company: invented people, clients and records, one working example of every feature.
//
// Whatever a person can do on a page is done here through the same routes, signed in as that person, so the demo
// follows the rules of the real system. Dates are worked out from today, so the demo always looks like this week.
import type BetterSqlite3 from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { createRecord, getDef, SYSTEM_CTX, updateRecord } from '../engine'
import { q, runInDb, tx, type Row } from '../db'
import { addDays, nowIso } from '../util'
import { hashPassword } from '../auth'
import { setSettings } from '../settings'
import { newPhoneKey } from '../domain/check-in'
import { fillCases } from './fill-cases'
import { fillOffice } from './fill-office'
import { fillPeople } from './fill-people'
import { demoPortrait } from './portrait'
import { fillSales } from './fill-sales'
import { DEMO_PEOPLE } from './people'

/** Where the guide finds the records its links open: { 'case.hero': 12, … }. */
export const DEMO_REFS = 'demo_refs'
/** What could not be filled, for the tests: normally empty. */
export const DEMO_PROBLEMS = 'demo_problems'

export interface FillInput {
  db: BetterSqlite3.Database
  day: string
  /** Runs calls as one of the demo's people, in the database being filled. */
  as<T>(userId: number, fn: () => T): T
  app: FastifyInstance
}

export interface Maker {
  /** Today, YYYY-MM-DD. */
  day: string
  users: Record<string, { id: number; emp: number; name: string; email: string }>
  /** YYYY-MM-DD, so many days from today. */
  d(days: number): string
  /** A moment, so many days from today, at an hour in Dubai. */
  at(days: number, hhmm?: string): string
  /** The working day (Monday to Saturday) so many working days back. */
  workday(back: number): string
  api(seat: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers?: Record<string, string>): Promise<any>
  /** The same from the phone app: with this person's phone, an exact place, and a drawn live photo when `photo` is set. */
  phone(seat: string, url: string, body: Row, place: { lat: number; lng: number }, photo?: boolean): Promise<any>
  rec(entity: string, payload: Row): Row
  /** Changes one that the system made by itself. */
  change(entity: string, id: number, payload: Row): Row
  /** Makes a record look as old as it is meant to be. */
  old(table: string, id: number, days: number, more?: Row): void
  ref(key: string, id: number): void
  refs: Record<string, number | string>
  bank(code: string): number
  community(name: string): number
  file(seat: string, target: Row, name: string, lines: string[]): Promise<any>
  step(name: string, fn: () => unknown): Promise<void>
}

/** A one-page PDF with a few lines, marked as a sample. */
export async function samplePdf(title: string, lines: string[]): Promise<Buffer> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  page.drawText('SAMPLE - DEMO ACCOUNT', { x: 56, y: 790, size: 10, font, color: rgb(0.6, 0.6, 0.6) })
  page.drawText(title.replace(/[^\x20-\x7e]/g, ''), { x: 56, y: 756, size: 18, font })
  lines.forEach((l, i) => page.drawText(l.replace(/[^\x20-\x7e]/g, ''), { x: 56, y: 720 - i * 20, size: 11, font }))
  return Buffer.from(await doc.save())
}

/** The staff of the workspace become the demo's invented people. */
function renamePeople(): void {
  tx(() => {
    for (const p of DEMO_PEOPLE) {
      const u = q.get<Row>(`SELECT id FROM users WHERE emp_code = ?`, p.empCode)
      if (!u) throw new Error(`No seat ${p.empCode}`)
      q.run(
        `UPDATE users SET name = ?, email = ?, phone = ?, designation = ?, password_hash = ?, must_change_password = 0, created_at = ? WHERE id = ?`,
        p.name, p.email, p.phone, p.title, hashPassword(`${Math.random()}${Date.now()}aA1`), '2024-01-08T06:00:00.000Z', u.id,
      )
      q.run(`UPDATE employees SET name = ?, email = ?, phone = ?, designation = ? WHERE user_id = ?`, p.name, p.email, p.phone, p.title, u.id)
      q.run(
        `UPDATE digital_cards SET full_name = ?, name_ar = ?, email = ?, phone = ?, designation = ?, slug = ?, linkedin_url = '', portrait_url = '' WHERE user_id = ?`,
        p.name, p.nameAr, p.email, p.phone, p.title, p.name.toLowerCase().replace(/\s+/g, '-'), u.id,
      )
    }
    q.run(`DELETE FROM notifications`)
  })
}

/** Setting up the workspace is not part of the demo's story. The log is append-only, so its guards are lifted for this. */
function emptyLog(db: BetterSqlite3.Database): void {
  const guards = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_log'`).all() as { name: string; sql: string }[]
  db.transaction(() => {
    for (const g of guards) db.exec(`DROP TRIGGER "${g.name}"`)
    db.exec(`DELETE FROM audit_log`)
    for (const g of guards) db.exec(g.sql)
  })()
}

export async function fillDemo(input: FillInput): Promise<void> {
  const { db, day, app } = input
  const inDemoDb = <T>(fn: () => T): T => runInDb(db, fn)
  const problems: string[] = []
  const refs: Record<string, number | string> = {}

  inDemoDb(() => {
    renamePeople()
    emptyLog(db)
    setSettings({
      company_name: 'Betterway Mortgages (Demo)', company_trn: '100000000000003', company_phone: '+971500000100', company_email: 'office@demo-betterway.example',
      vat_registered: true, financial_year_end: '12-31', licence_expiry_date: addDays(day, 74),
    })
  })
  const users = inDemoDb(() =>
    Object.fromEntries(
      q.all<Row>(`SELECT u.id, u.emp_code, u.name, u.email, e.id AS emp FROM users u LEFT JOIN employees e ON e.user_id = u.id`).map(u => [String(u.emp_code), { id: Number(u.id), emp: Number(u.emp), name: String(u.name), email: String(u.email) }]),
    ),
  )
  // In the demo each person has a phone of their own, even with one key.
  const phoneKey = newPhoneKey()
  const isSunday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0

  const m: Maker = {
    day,
    users,
    refs,
    d: days => addDays(day, days),
    at: (days, hhmm = '10:00') => new Date(`${addDays(day, days)}T${hhmm}:00+04:00`).toISOString(),
    workday: back => {
      let d = day
      for (let left = back; left > 0; ) {
        d = addDays(d, -1)
        if (!isSunday(d)) left -= 1
      }
      return d
    },
    async api(seat, method, url, body, headers = {}) {
      // inject() only starts when it is waited for, so that has to happen inside as().
      const res = await input.as(users[seat]!.id, async () =>
        await app.inject({
          method, url,
          headers: { 'x-bw-client': 'web', ...headers, ...(Buffer.isBuffer(body) ? { 'content-type': 'application/octet-stream' } : {}) },
          ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
        }),
      )
      const data = String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body
      if (res.statusCode >= 400) throw new Error(`${seat} ${method} ${url}: ${res.statusCode} ${String(data?.error ?? res.body).slice(0, 300)}`)
      return data
    },
    async phone(seat, url, body, place, photo) {
      const app = { 'x-bw-client': 'native', 'x-bw-phone': phoneKey }
      const { task } = photo ? await m.api(seat, 'GET', '/api/v1/attendance/photo-task', undefined, app) : { task: null }
      const live = task ? { photo: await demoPortrait(seat, task.sign), photoToken: task.token } : {}
      return m.api(seat, 'POST', url, { ...body, ...live, ...place, accuracyM: 11, mocked: false, phoneName: 'Demo phone' }, app)
    },
    rec: (entity, payload) => createRecord(getDef(entity), payload, SYSTEM_CTX) as Row,
    change: (entity, id, payload) => updateRecord(getDef(entity), id, payload, SYSTEM_CTX) as Row,
    old: (table, id, days, more = {}) => {
      const at = m.at(-days, '11:20')
      const set = { created_at: at, updated_at: at, ...more }
      q.run(`UPDATE ${table} SET ${Object.keys(set).map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(set), id)
    },
    ref: (key, id) => {
      refs[key] = Number(id)
    },
    bank: code => Number(q.val(`SELECT id FROM banks WHERE code = ?`, code)),
    community: name => Number(q.val(`SELECT id FROM communities WHERE name LIKE ?`, `${name}%`)),
    async file(seat, target, name, lines) {
      const bytes = await samplePdf(name.replace(/\.pdf$/, ''), lines)
      const { purpose, ...to } = target
      const { upload } = await m.api(seat, 'POST', '/api/v1/uploads', { purpose, target: to, fileName: name, mime: 'application/pdf', size: bytes.length })
      await m.api(seat, 'PUT', `/api/v1/uploads/${upload.id}/chunks/0`, bytes)
      return m.api(seat, 'POST', `/api/v1/uploads/${upload.id}/complete`, {})
    },
    // One part that fails never takes the rest of the demo with it.
    async step(name, fn) {
      try {
        await inDemoDb(async () => fn())
      } catch (err) {
        problems.push(`${name}: ${err instanceof Error ? err.message : String(err)}`)
        console.error(`[demo] ${name}:`, err instanceof Error ? err.message : err)
      }
      await new Promise<void>(r => setImmediate(r))
    },
  }

  await fillPeople(m)
  await fillSales(m)
  await fillCases(m)
  await fillOffice(m)

  inDemoDb(() => {
    const now = nowIso()
    for (const [key, value] of [[DEMO_REFS, refs], [DEMO_PROBLEMS, problems]] as const) {
      q.run(`INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, JSON.stringify(value), now)
    }
    // Rate limits used up while filling are not the visitor's.
    q.run(`DELETE FROM app_rate_limits`)
  })
}
