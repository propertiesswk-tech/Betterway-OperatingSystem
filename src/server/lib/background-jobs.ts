// Long work on an uploaded file (reading a statement, importing a calling list) runs after the answer to the browser.
// The state is on the record itself (status, progress, heartbeat), so any server can pick the work up again when the
// one doing it stops: a record whose heartbeat went quiet is taken over by the next server that looks.
import { currentDb, q, runInDb } from '../db'
import { liveScope } from '../notify'
import { nowIso } from '../util'

/** No sign of life for this long means the server doing the work is gone. */
const STALE_MS = 5 * 60_000
const HEARTBEAT_MS = 20_000
const MAX_ATTEMPTS = 3

export interface BackgroundJob {
  table: 'statement_analyses' | 'calling_lists'
  /** Status while it waits, and while it is worked on. */
  queued: string
  working: string
  run(id: number, progress: (text: string) => void): Promise<void>
  /** The work stopped with an error, or stopped too many times. */
  failed(id: number, message: string): void
}

const jobs = new Map<string, BackgroundJob>()
export function registerBackgroundJob(job: BackgroundJob): void {
  jobs.set(job.table, job)
}

const running = new Map<string, Promise<void>>()

/** Takes the record and does its work, unless another server has it. Resolves when the work is done here. */
export function startJob(table: BackgroundJob['table'], id: number): Promise<void> {
  const db = currentDb()
  const key = `${liveScope()}:${table}:${id}`
  const live = running.get(key)
  if (live) return live
  const job = jobs.get(table)
  if (!job) return Promise.resolve()
  const work = runInDb(db, async () => {
    // The answer to the browser goes out first.
    await new Promise<void>((r) => setImmediate(r))
    const stale = new Date(Date.now() - STALE_MS).toISOString()
    const claimed = q.run(
      `UPDATE ${table} SET status = ?, heartbeat_at = ?, attempts = attempts + 1
       WHERE id = ? AND deleted_at IS NULL AND (status = ? OR (status = ? AND (heartbeat_at IS NULL OR heartbeat_at < ?)))`,
      job.working, nowIso(), id, job.queued, job.working, stale,
    ).changes
    if (claimed !== 1) return
    const attempts = Number(q.get<{ attempts: number }>(`SELECT attempts FROM ${table} WHERE id = ?`, id)?.attempts ?? 1)
    if (attempts > MAX_ATTEMPTS) {
      job.failed(id, 'This file stopped the reader several times.')
      return
    }
    const beat = setInterval(() => {
      runInDb(db, () => {
        try {
          q.run(`UPDATE ${table} SET heartbeat_at = ? WHERE id = ?`, nowIso(), id)
        } catch {
          /* the next beat tries again */
        }
      })
    }, HEARTBEAT_MS)
    beat.unref?.()
    let last = 0
    try {
      await job.run(id, (text) => {
        if (Date.now() - last < 1000) return
        last = Date.now()
        q.run(`UPDATE ${table} SET progress = ?, heartbeat_at = ? WHERE id = ?`, text.slice(0, 200), nowIso(), id)
      })
    } catch (err) {
      console.error(`[jobs] ${key} failed:`, err instanceof Error ? err.message : err)
      job.failed(id, err instanceof Error ? err.message : String(err))
    } finally {
      clearInterval(beat)
    }
  }).finally(() => running.delete(key))
  running.set(key, work)
  // The database went away or the record was removed under it: logged, never an unhandled error.
  work.catch((err) => console.error(`[jobs] ${key}:`, err instanceof Error ? err.message : err))
  return work
}

/** Picks up work left waiting or abandoned. */
export function resumeJobs(): void {
  const stale = new Date(Date.now() - STALE_MS).toISOString()
  for (const job of jobs.values()) {
    const rows = q.all<{ id: number }>(
      `SELECT id FROM ${job.table} WHERE deleted_at IS NULL AND (status = ? OR (status = ? AND (heartbeat_at IS NULL OR heartbeat_at < ?))) ORDER BY id LIMIT 20`,
      job.queued, job.working, stale,
    )
    for (const r of rows) void startJob(job.table, Number(r.id))
  }
}

let timer: NodeJS.Timeout | null = null
export function startJobWatch(): void {
  if (timer) return
  const db = currentDb()
  const tick = () => runInDb(db, () => {
    try {
      resumeJobs()
    } catch (err) {
      console.error('[jobs] watch failed:', err instanceof Error ? err.message : err)
    }
  })
  setTimeout(tick, 8_000).unref?.()
  timer = setInterval(tick, 60_000)
  timer.unref?.()
}
