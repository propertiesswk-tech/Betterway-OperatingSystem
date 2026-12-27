// The demo account: one sign-in (demo e-mail and password) that opens an invented company with every desk filled in.
//
// It is a database of its own, in this server's memory, never the company's PostgreSQL. What a visitor does in it is
// gone when the demo starts again: once a day when nobody uses it, on "Start again", and with every new server.
// Nothing leaves it: no e-mail, message, call, push, AI provider, cloud storage or bank website (isDemoWorkspace()).
// It is off until an Owner switches it on under Staff Accounts, or DEMO_ENABLED=true and DEMO_PASSWORD are set.
import { AsyncLocalStorage } from 'node:async_hooks'
import crypto from 'node:crypto'
import fs from 'node:fs'
import BetterSqlite3 from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { config } from '../config'
import { markDemoDb, q, runInDb, type Row } from '../db'
import { demoUploadsRoot } from '../integrations/storage'
import { hashPassword, loadUser, passwordFingerprint, sessionHash, validatePasswordStrength, verifyPassword, type SessionUser } from '../auth'
import { syncEveryonesDay } from '../domain/day-sync'
import { syncSchema } from '../schema'
import { seedReference } from '../seed'
import { hmacAnyWorkspace } from '../settings'
import { bad, HttpError, nowIso, safeJson, todayStr } from '../util'
import { fillDemo } from './fill'
import { DEMO_PEOPLE } from './people'

type Db = BetterSqlite3.Database

const SETTING = 'demo_account'
/** A demo sign-in lasts this long, also when the demo has started again in between. */
const SIGN_IN_DAYS = 7
const IDLE_MS = 30 * 60_000
const MIN_PASSWORD = 12
const FIRST_SEAT = 'BW-001'

interface Saved {
  on: boolean
  hash: string
  /** Changes with every new password: sign-ins given out before it stop working. */
  stamp: string
  by: string
  at: string
}

export interface DemoStatus {
  on: boolean
  email: string
  hasPassword: boolean
  /** Set by an Owner here, by the server's own settings, or never. */
  from: 'owner' | 'server' | 'never'
  changedBy: string
  changedAt: string
}

/** Set while the demo is being filled: calls made then run as one of its people, in the database being filled. */
export const demoBuild = new AsyncLocalStorage<{ db: Db; userId: number }>()

const timingEqual = (a: string, b: string) => {
  const [x, y] = [crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest()]
  return crypto.timingSafeEqual(x, y)
}

export class DemoAccount {
  private db: Db | null = null
  private day = ''
  private lastUsed = 0
  private building: Promise<Db> | null = null
  private saved: { value: Saved | null; until: number } | null = null
  private signedOut = new Set<string>()
  private timer: NodeJS.Timeout | null = null
  /** A fresh copy of the day, so that starting again takes no time. */
  private fresh: Buffer | null = null

  constructor(
    private readonly app: FastifyInstance,
    private readonly mainDb: Db,
  ) {}

  // ---------------------------------------------------------------- on or off, and the password

  private read(): Saved | null {
    if (this.saved && this.saved.until > Date.now()) return this.saved.value
    const row = runInDb(this.mainDb, () => q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, SETTING))
    const v = safeJson<Partial<Saved> | null>(row?.value, null)
    const value = v && typeof v.hash === 'string' ? { on: v.on === true, hash: v.hash, stamp: String(v.stamp ?? ''), by: String(v.by ?? ''), at: String(v.at ?? '') } : null
    // Another server may have changed it: read again soon.
    this.saved = { value, until: Date.now() + 15_000 }
    return value
  }

  private serverPassword(): string {
    return config.demo.enabled && config.demo.password.trim().length >= MIN_PASSWORD ? config.demo.password.trim() : ''
  }

  status(): DemoStatus {
    const s = this.read()
    if (s) return { on: s.on && !!s.hash, email: config.demo.email, hasPassword: !!s.hash, from: 'owner', changedBy: s.by, changedAt: s.at }
    return { on: !!this.serverPassword(), email: config.demo.email, hasPassword: !!this.serverPassword(), from: this.serverPassword() ? 'server' : 'never', changedBy: '', changedAt: '' }
  }

  get on(): boolean {
    return this.status().on
  }

  private stamp(): string {
    const s = this.read()
    return s ? s.stamp : crypto.createHash('sha256').update(this.serverPassword()).digest('hex').slice(0, 16)
  }

  /** Only an Owner of the real system comes here (routes/demo.ts). */
  save(input: { on: boolean; password?: string }, by: string): DemoStatus {
    const before = this.read()
    let hash = before?.hash ?? ''
    let stamp = before?.stamp ?? ''
    if (input.password) {
      if (input.password.length < MIN_PASSWORD) throw bad(`Choose a demo password of at least ${MIN_PASSWORD} characters`)
      validatePasswordStrength(input.password)
      hash = hashPassword(input.password)
      stamp = crypto.randomBytes(8).toString('hex')
    }
    if (input.on && !hash) throw bad('Choose a password for the demo account first')
    const next: Saved = { on: input.on, hash, stamp, by, at: nowIso() }
    runInDb(this.mainDb, () =>
      q.run(
        `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        SETTING, JSON.stringify(next), nowIso(),
      ),
    )
    this.saved = null
    if (input.on) void this.ready().catch(() => undefined)
    else this.drop()
    return this.status()
  }

  isDemoEmail(email: string): boolean {
    return email.trim().toLowerCase() === config.demo.email
  }

  /** The right password for the demo e-mail, while the demo is on. */
  passwordFits(password: string): boolean {
    if (!this.on || !password || password.length > 200) return false
    const s = this.read()
    return s ? verifyPassword(password, s.hash) : timingEqual(password, this.serverPassword())
  }

  // ---------------------------------------------------------------- the demo's own database

  /** The database to use now, or null while the first one is being made. */
  current(): Db | null {
    if (!this.on) return null
    this.lastUsed = Date.now()
    if (!this.db) void this.ready().catch(() => undefined)
    return this.db
  }

  /** The demo as it is, without starting it: for a public picture, where nobody is signed in. */
  peek(): Db | null {
    return this.on ? this.db : null
  }

  async ready(): Promise<Db> {
    if (this.db) return this.db
    return this.rebuild()
  }

  private rebuild(): Promise<Db> {
    this.building ??= this.build()
      .then(db => {
        this.db = db
        return db
      })
      .catch(err => {
        console.error('[demo] could not be filled:', err instanceof Error ? err.stack || err.message : err)
        throw new HttpError(503, 'The demo account could not be opened. Try again in a minute.')
      })
      .finally(() => {
        this.building = null
      })
    return this.building
  }

  private async build(): Promise<Db> {
    const day = todayStr()
    this.emptyFiles()
    const db = markDemoDb(new BetterSqlite3(':memory:'))
    db.pragma('foreign_keys = ON')
    const rest = () => new Promise<void>(r => setImmediate(r))
    await runInDb(db, async () => {
      syncSchema()
      await rest()
      await seedReference()
      await rest()
    })
    await fillDemo({
      db,
      day,
      as: (userId, fn) => demoBuild.run({ db, userId }, fn),
      app: this.app,
    })
    await runInDb(db, async () => {
      syncEveryonesDay(new Date(), true)
    })
    this.day = day
    this.fresh = db.serialize()
    return db
  }

  private emptyFiles(): void {
    // Only ever the demo's own folder.
    fs.rmSync(demoUploadsRoot(), { recursive: true, force: true })
  }

  /** As it was this morning. People stay signed in, in the same seat. */
  async startAgain(): Promise<void> {
    if (this.fresh && this.day === todayStr()) {
      const db = markDemoDb(new BetterSqlite3(this.fresh))
      db.pragma('foreign_keys = ON')
      this.db = db
      return
    }
    await this.rebuild()
  }

  private drop(): void {
    this.db = null
    this.fresh = null
    this.day = ''
    this.emptyFiles()
  }

  /** While the server runs: a new day gets new dates, but never under somebody's hands. */
  start(): void {
    if (this.timer) return
    const tick = () => {
      try {
        if (!this.on) {
          if (this.db) this.drop()
          return
        }
        const idle = Date.now() - this.lastUsed > IDLE_MS
        if (!this.db || (idle && this.day !== todayStr())) void this.rebuild().catch(() => undefined)
        else if (!idle) runInDb(this.db, () => syncEveryonesDay(new Date(), true))
      } catch (err) {
        console.error('[demo]', err instanceof Error ? err.message : err)
      }
    }
    setTimeout(tick, 20_000).unref?.()
    this.timer = setInterval(tick, 10 * 60_000)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  // ---------------------------------------------------------------- sign-ins
  // A demo sign-in says which seat it is for and is signed, so it keeps working when the demo starts again or when
  // another server answers. It opens nothing but the demo: the real system looks its sign-ins up in its own database.

  private signature(part: string): string {
    return hmacAnyWorkspace(`demo-sign-in:${this.stamp()}:${part}`).slice(0, 43)
  }

  private userOfSeat(empCode: string): number {
    return Number(q.val(`SELECT id FROM users WHERE upper(emp_code) = ? AND deleted_at IS NULL AND active = 1`, empCode.toUpperCase()) ?? 0)
  }

  private open(token: string, userId: number, expires: Date, ip?: string, ua?: string): void {
    const now = nowIso()
    const fingerprint = passwordFingerprint(q.val<string | null>(`SELECT password_hash FROM users WHERE id = ?`, userId))
    q.run(
      `INSERT INTO sessions(id, user_id, created_at, expires_at, last_seen, ip, user_agent, device_id, pw_fingerprint) VALUES (?,?,?,?,?,?,?,NULL,?) ON CONFLICT(id) DO NOTHING`,
      sessionHash(token), userId, now, expires.toISOString(), now, ip ?? null, (ua ?? '').slice(0, 200), fingerprint,
    )
  }

  /** Opens the demo in one person's seat. The token carries the `demo.` prefix that app.ts looks for. */
  signIn(db: Db, empCode = FIRST_SEAT, ip?: string, ua?: string): { token: string; expires: Date; user: SessionUser } {
    return runInDb(db, () => {
      const seat = DEMO_PEOPLE.find(p => p.empCode === empCode.toUpperCase())
      const userId = seat ? this.userOfSeat(seat.empCode) : 0
      const user = userId ? loadUser(userId) : null
      if (!seat || !user) throw new HttpError(404, 'This person is not in the demo any more. Start the demo again to bring everyone back.')
      const expires = new Date(Date.now() + SIGN_IN_DAYS * 86_400_000)
      const part = `${seat.empCode}.${Math.floor(expires.getTime() / 1000)}.${crypto.randomBytes(12).toString('base64url')}`
      const token = `${part}.${this.signature(part)}`
      this.open(token, userId, expires, ip, ua)
      return { token: `demo.${token}`, expires, user }
    })
  }

  /** Called with every demo request, before the sign-in is looked up: brings back one this database has not seen yet. */
  recognise(token: string): void {
    const cut = token.lastIndexOf('.')
    const part = token.slice(0, cut)
    const [seat = '', exp = ''] = part.split('.')
    if (cut < 0 || Number(exp) * 1000 < Date.now() || this.signedOut.has(sessionHash(token))) return
    if (!timingEqual(token.slice(cut + 1), this.signature(part))) {
      // The password was changed: sign-ins from before it end here.
      q.run(`DELETE FROM sessions WHERE id = ?`, sessionHash(token))
      return
    }
    if (q.val(`SELECT 1 FROM sessions WHERE id = ?`, sessionHash(token))) return
    const userId = this.userOfSeat(seat)
    if (userId) this.open(token, userId, new Date(Number(exp) * 1000))
  }

  signOut(token: string): void {
    const hash = sessionHash(token.replace(/^demo\./, ''))
    this.signedOut.add(hash)
    if (this.signedOut.size > 5000) this.signedOut.delete(this.signedOut.values().next().value as string)
    q.run(`DELETE FROM sessions WHERE id = ?`, hash)
  }

  people(): Array<Row> {
    const ids = new Map(q.all<{ id: number; emp_code: string }>(`SELECT id, emp_code FROM users WHERE deleted_at IS NULL AND active = 1`).map(u => [String(u.emp_code), u.id]))
    return DEMO_PEOPLE.filter(p => ids.has(p.empCode)).map(p => ({ seat: p.empCode, id: ids.get(p.empCode), name: p.name, role: p.role, title: p.title, about: p.about }))
  }
}
