import { EventEmitter } from 'node:events'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { config } from '../config'
import { isPg, q, tx } from '../db'
import { pgConnectionOptions } from '../pgbridge'
import { nowIso } from '../util'

interface PgNotificationMsg {
  channel?: string
  payload?: string
}

interface PgClientLike {
  on(event: 'error' | 'end', listener: () => void): void
  on(event: 'notification', listener: (msg: PgNotificationMsg) => void): void
  connect(): Promise<void>
  query(sql: string, params?: unknown[]): Promise<unknown>
  end(): Promise<void>
}

type PgClientCtor = new (opts: Record<string, unknown>) => PgClientLike

const _req = createRequire(import.meta.url)
let _cachedPgClientCtor: PgClientCtor | null = null
function getPgClientCtor(): PgClientCtor {
  if (!_cachedPgClientCtor) {
    const mod = _req('pg') as { Client: PgClientCtor }
    _cachedPgClientCtor = mod.Client
  }
  return _cachedPgClientCtor
}

export type PubSubHandler = (payload: any, channel: string) => void

/**
 * Cross-container event bus:
 * - On PostgreSQL (multi-task ECS Fargate / Lightsail): uses `LISTEN/NOTIFY` on a schema-scoped channel
 *   so events published on Task A reach subscribers on Task B without Redis/ElastiCache.
 * - On SQLite (local dev / single-node tests): uses an in-process EventEmitter.
 */
class PgPubSubBus {
  private emitter = new EventEmitter()
  private pgSub: PgClientLike | null = null
  private pgPub: PgClientLike | null = null
  private connecting: Promise<void> | null = null
  private pubChain: Promise<void> = Promise.resolve()
  private closed = false

  constructor() {
    this.emitter.setMaxListeners(0)
  }

  private pgBusChannel(): string {
    const clean = config.pgSchema.replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'betterway'
    const digest = crypto.createHash('sha1').update(clean).digest('hex').slice(0, 8)
    return `bw_bus_${clean.slice(0, 40)}_${digest}`
  }

  private async ensurePgClients(): Promise<void> {
    if (!isPg || this.closed) return
    if (this.pgSub && this.pgPub) return
    if (this.connecting) return this.connecting
    this.connecting = (async () => {
      try {
        const opts = pgConnectionOptions(config.databaseUrl)
        const PgClient = getPgClientCtor()
        if (!this.pgSub) {
          const sub = new PgClient({ ...opts, application_name: 'Betterway OS PubSub Listen' })
          sub.on('error', () => {
            this.pgSub = null
          })
          sub.on('end', () => {
            this.pgSub = null
          })
          sub.on('notification', msg => {
            if (!msg.payload) return
            try {
              const parsed = JSON.parse(msg.payload) as { ch?: string; data?: unknown }
              if (parsed.ch) this.emitter.emit(parsed.ch, parsed.data, parsed.ch)
            } catch {
              /* ignore malformed notification payload */
            }
          })
          await sub.connect()
          await sub.query(`LISTEN ${this.pgBusChannel()}`)
          this.pgSub = sub
        }
        if (!this.pgPub) {
          const pub = new PgClient({ ...opts, application_name: 'Betterway OS PubSub Notify' })
          pub.on('error', () => {
            this.pgPub = null
          })
          pub.on('end', () => {
            this.pgPub = null
          })
          await pub.connect()
          this.pgPub = pub
        }
      } finally {
        this.connecting = null
      }
    })()
    return this.connecting
  }

  async publish(channel: string, payload: unknown): Promise<void> {
    const ch = String(channel || '').trim()
    if (!ch) return
    if (!isPg) {
      this.emitter.emit(ch, payload, ch)
      return
    }
    if (this.closed) return
    const run = async () => {
      if (this.closed) return
      try {
        await this.ensurePgClients()
        if (this.closed) return
        const envelope = JSON.stringify({ ch, data: payload ?? null })
        const body = Buffer.byteLength(envelope, 'utf8') > 7900
          ? JSON.stringify({ ch, data: { truncated: true } })
          : envelope
        await this.pgPub?.query('SELECT pg_notify($1, $2)', [this.pgBusChannel(), body])
      } catch {
        // Best-effort local fallback so callers in single-process tests never drop events if PG disconnects.
        this.emitter.emit(ch, payload, ch)
      }
    }
    this.pubChain = this.pubChain.then(run, run)
    return this.pubChain
  }

  async awaitReady(): Promise<void> {
    if (!isPg || this.closed) return
    await this.ensurePgClients()
  }

  subscribe(channel: string, handler: PubSubHandler): () => void {
    const ch = String(channel || '').trim()
    const listener = (payload: any) => handler(payload, ch)
    this.emitter.on(ch, listener)
    if (isPg && !this.pgSub) {
      void this.ensurePgClients().catch(() => {
        /* reconnect lazily on next event */
      })
    }
    return () => {
      this.emitter.off(ch, listener)
    }
  }

  async close(): Promise<void> {
    this.closed = true
    await Promise.allSettled([this.connecting, this.pubChain])
    const sub = this.pgSub
    const pub = this.pgPub
    this.pgSub = null
    this.pgPub = null
    await Promise.allSettled([sub?.end(), pub?.end()])
    this.closed = false
  }
}

export const pgPubSub = new PgPubSubBus()

export interface DbRateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: string
}

/**
 * Atomic, DB-backed rate limiting across ECS Fargate containers (`app_rate_limits`).
 */
export function checkDbRateLimit(key: string, maxHits: number, windowSec: number): DbRateLimitResult {
  const cleanKey = String(key || '').trim().slice(0, 240)
  const cap = Math.max(1, Math.trunc(maxHits))
  const windowMs = Math.max(1, Math.trunc(windowSec)) * 1000
  const nowMs = Date.now()
  const nextExpiry = nowMs + windowMs
  const nowStr = nowIso()

  const row = q.get<{ hits: number; expires_at: number }>(
    `INSERT INTO app_rate_limits (key, hits, window_start, expires_at, updated_at)
     VALUES (?, 1, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       hits = CASE WHEN app_rate_limits.expires_at <= ? THEN 1 ELSE app_rate_limits.hits + 1 END,
       window_start = CASE WHEN app_rate_limits.expires_at <= ? THEN ? ELSE app_rate_limits.window_start END,
       expires_at = CASE WHEN app_rate_limits.expires_at <= ? THEN ? ELSE app_rate_limits.expires_at END,
       updated_at = ?
     RETURNING hits, expires_at`,
    cleanKey,
    nowMs,
    nextExpiry,
    nowStr,
    nowMs,
    nowMs,
    nowMs,
    nowMs,
    nextExpiry,
    nowStr,
  )

  const hits = Number(row?.hits ?? 1)
  const expiresAt = Number(row?.expires_at ?? nextExpiry)
  const allowed = hits <= cap
  const remaining = Math.max(0, cap - Math.min(hits, cap))
  return {
    allowed,
    remaining,
    resetAt: new Date(expiresAt).toISOString(),
  }
}

/**
 * Records a live-service delivery acknowledgement in `live_ack_tokens` so another ECS task
 * checking before dispatching an FCM push deduplicates cleanly.
 * Returns `true` if newly recorded, `false` if an unexpired ack already existed.
 */
export function recordLiveAck(
  userId: number,
  eventId: string,
  deviceToken = '',
  ttlSec = 120,
): boolean {
  const cleanEvent = String(eventId || '').trim().slice(0, 160)
  const cleanDev = String(deviceToken || '').trim().slice(0, 512)
  if (!userId || userId <= 0 || !cleanEvent) return false
  const now = nowIso()
  const exp = new Date(Date.now() + Math.max(5, Math.trunc(ttlSec)) * 1000).toISOString()
  return tx(() => {
    q.run(
      `DELETE FROM live_ack_tokens WHERE user_id = ? AND event_id = ? AND expires_at <= ?`,
      userId,
      cleanEvent,
      now,
    )
    const res = q.run(
      `INSERT INTO live_ack_tokens(user_id, event_id, device_token, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, event_id) DO NOTHING`,
      userId,
      cleanEvent,
      cleanDev,
      now,
      exp,
    )
    return Number(res?.changes ?? 0) > 0
  })
}

/**
 * Returns `true` if an unexpired live delivery acknowledgement exists for `(userId, eventId)`.
 */
export function hasLiveAck(userId: number, eventId: string): boolean {
  const cleanEvent = String(eventId || '').trim().slice(0, 160)
  if (!userId || userId <= 0 || !cleanEvent) return false
  const row = q.get<{ expires_at: string }>(
    `SELECT expires_at FROM live_ack_tokens WHERE user_id = ? AND event_id = ? AND expires_at > ?`,
    userId,
    cleanEvent,
    nowIso(),
  )
  return Boolean(row)
}

export function purgeExpiredMultitaskState(): void {
  try {
    q.run(`DELETE FROM app_rate_limits WHERE expires_at <= ?`, Date.now())
    q.run(`DELETE FROM live_ack_tokens WHERE expires_at <= ?`, nowIso())
  } catch {
    /* non-fatal cleanup */
  }
}
