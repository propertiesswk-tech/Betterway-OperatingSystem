import { Worker, MessageChannel, receiveMessageOnPort, type MessagePort } from 'node:worker_threads'
import { createRequire } from 'node:module'

/**
 * Synchronous PostgreSQL access for the synchronous data layer.
 *
 * The application (engine, hooks, domain logic, reports) is written against a synchronous query API.
 * A single `pg` client lives in a worker thread and the calling thread blocks on Atomics.wait until the worker replies.
 */
const WORKER_SOURCE = `
const { workerData } = require('node:worker_threads')
const { Client, types } = require(workerData.pgPath)
types.setTypeParser(20, v => parseInt(v, 10))   // bigint
types.setTypeParser(1700, v => parseFloat(v))   // numeric
const { port, options } = workerData
const sig = new Int32Array(workerData.sig)
let client = null
let epoch = 0
async function ensure() {
  if (client) return client
  const c = new Client({ ...options, application_name: 'Betterway OS', connectionTimeoutMillis: 15000 })
  c.on('error', () => { client = null })
  c.on('end', () => { client = null })
  await c.connect()
  epoch++
  client = c
  return c
}
port.on('message', async (m) => {
  let out
  try {
    const c = await ensure()
    if (m.txEpoch && epoch !== m.txEpoch) {
      out = { ok: false, message: 'Database connection reset during an active transaction; transaction aborted', code: '57P01', epoch }
    } else {
      if (m.schema && c._activeSchema !== m.schema) {
        await c.query('SET search_path TO "' + String(m.schema).replace(/"/g, '""') + '", public')
        c._activeSchema = m.schema
      }
      let r = await c.query(m.simple ? m.sql : { text: m.sql, values: m.params || [] })
      if (Array.isArray(r)) r = r[r.length - 1]
      out = { ok: true, rows: r.rows || [], rowCount: r.rowCount ?? 0, epoch }
    }
  } catch (e) {
    if (e && (e.code === 'ECONNRESET' || e.code === 'EPIPE' || /terminat|closed|timeout/i.test(String(e.message)))) client = null
    out = { ok: false, message: String(e && e.message || e), code: e && e.code, detail: e && e.detail, constraint: e && e.constraint, table: e && e.table, epoch }
  }
  port.postMessage({ ...out, requestId: m.requestId })
  Atomics.store(sig, 0, 1)
  Atomics.notify(sig, 0)
})
`

export interface PgResult {
  rows: any[]
  rowCount: number
}

/** A shared-memory wake does not guarantee that the port message has arrived yet. */
export function waitForPgReply(port: MessagePort, sig: Int32Array, requestId: number, timeoutMs: number): any {
  const deadline = performance.now() + timeoutMs
  for (;;) {
    const got = receiveMessageOnPort(port)
    if (got) {
      if (got.message.requestId !== requestId) throw new Error('Database bridge response does not match the request')
      return got.message
    }
    const remaining = deadline - performance.now()
    if (remaining <= 0) throw new Error(`Database did not answer within ${timeoutMs / 1000}s`)
    const signalled = Atomics.load(sig, 0)
    Atomics.wait(sig, 0, signalled, signalled ? Math.min(1, remaining) : remaining)
  }
}

export function pgConnectionOptions(url: string, ca = process.env.PG_CA_CERT) {
  const parsed = new URL(url)
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname)
  const tls = !local || (parsed.searchParams.has('sslmode') && parsed.searchParams.get('sslmode') !== 'disable')
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) parsed.searchParams.delete(key)
  return {
    connectionString: parsed.toString(),
    ssl: tls ? { rejectUnauthorized: true, ...(ca ? { ca: ca.replace(/\\n/g, '\n') } : {}) } : (false as const),
  }
}

export class PgConn {
  private worker: Worker
  private port: MessagePort
  private sig: Int32Array
  private requestId = 0
  private closed = false
  private lastEpoch = 0
  activeSchema = ''
  depth = 0
  txSchema = ''
  txEpoch = 0
  get currentEpoch(): number {
    return this.lastEpoch
  }
  get isClosed(): boolean {
    return this.closed
  }
  constructor(url: string, private timeoutMs = 120_000) {
    const sab = new SharedArrayBuffer(4)
    this.sig = new Int32Array(sab)
    const { port1, port2 } = new MessageChannel()
    this.port = port1
    const options = pgConnectionOptions(url)
    const pgPath = createRequire(import.meta.url).resolve('pg')
    this.worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { port: port2, sig: sab, options, pgPath },
      transferList: [port2],
    })
    this.worker.unref()
    this.worker.on('error', e => {
      this.closed = true
      console.error('[pg worker]', e)
    })
    this.worker.on('exit', () => {
      this.closed = true
    })
  }
  /** Run one statement and wait for the answer. Throws an Error carrying the Postgres error code. */
  call(sql: string, params: any[] = [], simple = false): PgResult {
    if (this.closed) throw new Error('Database connection is closed; reconnect before issuing another statement')
    const requestId = ++this.requestId
    Atomics.store(this.sig, 0, 0)
    let r: any
    try {
      const txEpoch = this.depth > 0 && this.txEpoch > 0 ? this.txEpoch : 0
      this.port.postMessage({ sql, params, simple, requestId, schema: this.activeSchema || undefined, txEpoch })
      r = waitForPgReply(this.port, this.sig, requestId, this.timeoutMs)
    } catch (e) {
      this.close()
      throw e
    }
    if (!r.ok) {
      if (typeof r.epoch === 'number') this.lastEpoch = r.epoch
      if (r.code === 'ECONNRESET' || r.code === 'EPIPE' || r.code === '57P01' || /terminat|closed|timeout/i.test(String(r.message))) {
        this.activeSchema = ''
      }
      const e: any = new Error(r.message)
      e.code = r.code
      e.detail = r.detail
      e.constraint = r.constraint
      throw e
    }
    if (typeof r.epoch === 'number' && this.lastEpoch && r.epoch !== this.lastEpoch) {
      this.activeSchema = ''
      if (this.depth > 0 && this.txEpoch && r.epoch !== this.txEpoch) {
        this.lastEpoch = r.epoch
        const e: any = new Error('Database connection reset during an active transaction; transaction aborted')
        e.code = '57P01'
        throw e
      }
    }
    if (typeof r.epoch === 'number') this.lastEpoch = r.epoch
    return r
  }
  close() {
    this.closed = true
    this.port.close()
    void this.worker.terminate()
  }
}
