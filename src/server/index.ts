import { config, ensureDirs } from './config'
import { mainDb, runInDb } from './db'
import { syncSchema } from './schema'
import { seedReference } from './seed'
import { buildApp } from './app'
import { triggerBackgroundCbuaeSync } from './domain/live-rates-db'
import { registerScheduledJob, startScheduler, stopScheduler } from './scheduler'
import { runBankFormsCheck } from './routes/bank-forms'
import { runCaseLoginSlaSweep } from './domain/case-workflow'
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

  await runInDb(mainDb, async () => {
    syncSchema()
    await seedReference()
    app = await buildApp(mainDb)
    await app.listen({ port: config.port, host: config.host })
    // Hourly: stage SLA breaches and bank document requests left open > 48h, sent to each case's team.
    registerScheduledJob('case-login-sla-sweep', () => {
      runCaseLoginSlaSweep()
    })
    // Daily: re-download every tracked bank form and keep a new version when the bank changed it.
    registerScheduledJob(
      'bank-forms-check',
      async () => {
        const r = await runBankFormsCheck()
        console.log(`[bank-forms] checked ${r.checked}, updated ${r.updated}, errors ${r.errors}`)
      },
      { daily: true },
    )
    // Uploads that were started and never finished.
    registerScheduledJob('abandoned-uploads', purgeAbandonedUploads)
    startJobWatch()
    const schedStarted = startScheduler()
    triggerBackgroundCbuaeSync(mainDb, 6, 'Server Boot Live CBUAE Sync')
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
