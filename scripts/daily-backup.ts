/**
 * Saves the Master Excel backup now, in the private `daily-backups` storage.
 * The live server does this by itself every night; this script is for a run by hand or from GitHub.
 */
import { mainDb, runInDb } from '../src/server/db'
import { runDailyBackup } from '../src/server/domain/daily-backup'
import { syncSchema } from '../src/server/schema'

async function main() {
  await runInDb(mainDb, async () => {
    syncSchema()
    const result = await runDailyBackup('github-actions')
    console.log(JSON.stringify({ status: 'DAILY_BACKUP_SUCCESS', ...result, cloudUploaded: true }, null, 2))
  })
}

main().catch(err => {
  console.error('[daily-backup] Failed:', err instanceof Error ? err.stack || err.message : err)
  process.exit(1)
})
