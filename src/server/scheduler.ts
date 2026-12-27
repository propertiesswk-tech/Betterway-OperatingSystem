import { forgetOldEvidence } from './domain/check-in'
import { forgetUnsavedPictures } from './domain/card-designs'
import { config } from './config'
import { q } from './db'
import { getSetting } from './settings'
import { purgeExpiredMultitaskState } from './lib/pg-pubsub'
import { nowIso, todayStr } from './util'

export type ScheduledJobFn = () => void | Promise<void>

interface RegisteredJob {
  name: string
  daily?: boolean
  fn: ScheduledJobFn
}

const registeredJobs = new Map<string, RegisteredJob>()
let schedulerTimer: ReturnType<typeof setInterval> | null = null
let tickRunning = false

/**
 * Register a background job invoked on scheduler ticks.
 * Tasks 4+ register mortgage SLA reminders, EIBOR polling, FOL/NOC alerts, etc. here.
 */
export function registerScheduledJob(name: string, fn: ScheduledJobFn, opts?: { daily?: boolean }): void {
  registeredJobs.set(name, { name, daily: opts?.daily, fn })
}

/** Returns true if this job has not yet run on `date` (UAE local date by default). */
export function oncePerDayPersistent(jobName: string, date = todayStr()): boolean {
  const row = q.get<{ ran_at: string }>(
    `SELECT ran_at FROM scheduled_runs WHERE job = ? AND run_date = ?`,
    jobName,
    date,
  )
  return !row
}

/** Atomically claim today's run slot across multiple ECS tasks (`ON CONFLICT DO NOTHING`). */
export function claimDailyJob(jobName: string, date = todayStr()): boolean {
  const res = q.run(
    `INSERT INTO scheduled_runs (job, run_date, ran_at)
     VALUES (?, ?, ?)
     ON CONFLICT (job, run_date) DO NOTHING`,
    jobName,
    date,
    nowIso(),
  )
  return (res.changes ?? 0) > 0
}

/** Give today's run slot back after a failed run, so the next tick can try again. */
export function releaseDailyJob(jobName: string, date = todayStr()): void {
  q.run(`DELETE FROM scheduled_runs WHERE job = ? AND run_date = ?`, jobName, date)
}

/** Mark a daily scheduled job as completed for `date`. */
export function markScheduledDone(jobName: string, date = todayStr()): void {
  q.run(
    `INSERT INTO scheduled_runs (job, run_date, ran_at)
     VALUES (?, ?, ?)
     ON CONFLICT (job, run_date) DO UPDATE SET ran_at = excluded.ran_at`,
    jobName,
    date,
    nowIso(),
  )
}

/** Prune expired transient auth, QR, SIP, rate-limit, and FCM live-ack rows. */
export function purgeExpiredOperationalState(): void {
  const now = nowIso()
  try {
    q.run(`DELETE FROM sessions WHERE expires_at < ?`, now)
  } catch {
    /* ignore if schema not yet synced */
  }
  try {
    q.run(`DELETE FROM qr_used_nonces WHERE expires_at < ?`, now)
    q.run(`DELETE FROM reception_qr_tokens WHERE expires_at < ?`, now)
  } catch {
    /* ignore */
  }
  try {
    q.run(`DELETE FROM sip_vault_call_tokens WHERE expires_at < ?`, now)
    q.run(`DELETE FROM sip_ws_sessions WHERE expires_at < ?`, now)
  } catch {
    /* ignore */
  }
  try {
    // Staff are promised in the privacy policy that their route points are not kept longer than this.
    const days = Math.max(1, Number(getSetting('gps_retention_days')) || 90)
    const before = new Date(Date.now() - days * 86_400_000).toISOString()
    q.run(`DELETE FROM duty_location_batches WHERE received_at < ?`, before)
    q.run(`DELETE FROM staff_live_locations WHERE updated_at < ?`, before)
    // The same for the photos and places of check-ins and visits.
    void forgetOldEvidence(days).catch(err => console.error('[check-in photos]', err instanceof Error ? err.message : err))
    void forgetUnsavedPictures().catch(err => console.error('[card pictures]', err instanceof Error ? err.message : err))
  } catch {
    /* ignore */
  }
  try {
    purgeExpiredMultitaskState()
  } catch {
    /* ignore */
  }
}

export async function runSchedulerTick(): Promise<void> {
  if (tickRunning) return
  tickRunning = true
  try {
    purgeExpiredOperationalState()
    const today = todayStr()
    for (const job of registeredJobs.values()) {
      try {
        if (job.daily && !claimDailyJob(job.name, today)) continue
        await job.fn()
      } catch (err) {
        console.error(`[scheduler] job "${job.name}" failed:`, err instanceof Error ? err.message : err)
      }
    }
  } finally {
    tickRunning = false
  }
}

/**
 * Start the hourly background maintenance & SLA reminder scheduler.
 * Gated by `config.schedulerEnabled` so multi-task ECS deployments run cron on one designated worker.
 */
export function startScheduler(intervalMs = 60 * 60 * 1000): boolean {
  if (!config.schedulerEnabled) return false
  if (schedulerTimer) return true
  const initialTimer = setTimeout(() => {
    void runSchedulerTick()
  }, 5_000)
  initialTimer.unref?.()
  schedulerTimer = setInterval(() => {
    void runSchedulerTick()
  }, intervalMs)
  schedulerTimer.unref?.()
  return true
}

export function stopScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
}
