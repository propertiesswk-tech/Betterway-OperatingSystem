import { config, ensureDirs } from './config'
import { mainDb, runInDb } from './db'
import { syncSchema } from './schema'
import { seedReference } from './seed'
import { buildApp } from './app'
import { triggerBackgroundCbuaeSync } from './domain/live-rates-db'
import { registerScheduledJob, startScheduler, stopScheduler } from './scheduler'
import { remindUnansweredEnquiries } from './domain/enquiries'
import { remindGroupFollowUps } from './domain/case-groups'
import { remindStaffQuestions } from './domain/staff-follow-up'
import { syncEveryonesDay } from './domain/day-sync'
import { closeForgottenVisits } from './domain/field-visits'
import { fillMissingTotals } from './domain/money-records'
import { sendAttendanceAlerts } from './domain/attendance-alerts'
import { runBankFormsCheck } from './routes/bank-forms'
import { runRatesUpdateIfDue } from './routes/rates'
import { runNightlyBackupJob } from './domain/daily-backup'
import { runCaseLoginSlaSweep } from './domain/case-workflow'
import { openMissingCaseFiles } from './domain/board-cases'
import { purgeAbandonedUploads } from './lib/uploads'
import { startJobWatch } from './lib/background-jobs'
import { pgPubSub } from './lib/pg-pubsub'
import { validateMeta } from '../shared/entities'

process.on('unhandledRejection', err => {
  console.error('[Betterway OS] Unhandled rejection:', err instanceof Error ? err.stack || err.message : err)
})

async function main() {
  ensureDirs()
  const metaErrors = validateMeta()
  if (metaErrors.length) {
    throw new Error(`Entity metadata validation failed: ${metaErrors.join('; ')}`)
  }

  let app: Awaited<ReturnType<typeof buildApp>> | null = null
  let minuteTimer: ReturnType<typeof setInterval> | null = null

  await runInDb(mainDb, async () => {
    syncSchema()
    await seedReference()
    app = await buildApp(mainDb)
    const filled = fillMissingTotals()
    if (filled) console.log(`[money] worked out the totals of ${filled} older invoices, bills and quotes`)
    await app.listen({ port: config.port, host: config.host })
    // Hourly: stage SLA breaches and bank document requests left open > 48h, sent to each case's team.
    registerScheduledJob('case-login-sla-sweep', () => {
      runCaseLoginSlaSweep()
    })
    // Cases that are only on All Mortgage Cases get their application file: now, also where the hourly timer is off, and hourly.
    void openMissingCaseFiles().catch(err => console.error('[board-cases]', err instanceof Error ? err.message : err))
    registerScheduledJob('case-files', async () => void (await openMissingCaseFiles()))
    // Hourly: the new EIBOR comes out on weekdays at about 12:15 Dubai; no outside timer or password needed.
    registerScheduledJob('rates-update', async () => void (await runRatesUpdateIfDue()))
    // Daily: re-download every tracked bank form and keep a new version when the bank changed it.
    registerScheduledJob(
      'bank-forms-check',
      async () => {
        const r = await runBankFormsCheck()
        console.log(`[bank-forms] checked ${r.checked}, updated ${r.updated}, errors ${r.errors}`)
      },
      { daily: true },
    )
    // Every night after 00:00 Dubai: the Master Excel copy, in private storage. Live server only, so a
    // test copy of the system can never replace the real file of the day.
    if (config.isProd) registerScheduledJob('nightly-backup', async () => void (await runNightlyBackupJob()))
    // Uploads that were started and never finished.
    registerScheduledJob('abandoned-uploads', purgeAbandonedUploads)
    startJobWatch()
    const schedStarted = startScheduler()
    // Every minute: anyone who wrote to us an hour ago and has no answer yet is brought up again, and an hour after
    // the office opens each leader hears who is not in. Questions to staff and the follow-ups of
    // case groups are brought up again when they are due or late. Everyone's work of the day is written down, and in the
    // evening what is left goes into the next plan.
    if (schedStarted) {
      minuteTimer = setInterval(() => {
        for (const job of [remindUnansweredEnquiries, sendAttendanceAlerts, remindStaffQuestions, remindGroupFollowUps, syncEveryonesDay, closeForgottenVisits]) {
          try {
            job()
          } catch (err) {
            console.error('[minute jobs]', job.name, err instanceof Error ? err.message : err)
          }
        }
      }, 60_000)
    }
    triggerBackgroundCbuaeSync(mainDb, 6, 'Server Boot Live CBUAE Sync')
    // Only when an Owner has switched the demo account on: prepare it, and give it a new day every morning.
    app.demo.start()
    console.log(
      `[Betterway OS v5] Listening on http://${config.host}:${config.port} (scheduler=${schedStarted ? 'enabled' : 'disabled'})`,
    )
  })

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[Betterway OS v5] Received ${signal}; shutting down gracefully...`)
    stopScheduler()
    if (minuteTimer) clearInterval(minuteTimer)
    try {
      await app?.close()
    } catch {
      /* ignore */
    }
    try {
      await pgPubSub.close()
    } catch {
      /* ignore */
    }
    try {
      mainDb.close()
    } catch {
      /* ignore */
    }
    process.exit(0)
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}

main().catch(err => {
  console.error('[Betterway OS] Fatal startup failure:', err instanceof Error ? err.stack || err.message : err)
  process.exit(1)
})
