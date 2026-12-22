import { q } from '../db'
import { r2Configured, r2Put, supabaseConfigured, supabasePutPrivate } from '../integrations/storage'
import { claimDailyJob, releaseDailyJob } from '../scheduler'
import { notifyOwners } from '../notify'
import { nowIso, todayStr } from '../util'
import { buildMasterBackupWorkbook } from './master-workbook'

export const DAILY_BACKUP_BUCKET = 'daily-backups'
const DAILY_BACKUP_ACTION = 'DAILY_BACKUP_COMPLETED'
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export interface DailyBackupResult {
  filename: string
  sheetCount: number
  totalRows: number
  sizeBytes: number
  sha256: string
  cloudStoragePaths: string[]
}

/** The backup holds client data, so it only ever goes to private storage, never to the server's own disk. */
export const dailyBackupStorageReady = (): boolean => supabaseConfigured() || r2Configured()

/** Builds the Master Excel workbook, saves it in every private storage that is set up, and records it. */
export async function runDailyBackup(source: 'server' | 'github-actions'): Promise<DailyBackupResult> {
  if (!dailyBackupStorageReady()) {
    throw new Error(
      'No private cloud backup storage target configured. Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (for the private daily-backups bucket) or R2_* credentials.',
    )
  }
  const result = await buildMasterBackupWorkbook(null, { systemCron: true })

  const cloudStoragePaths: string[] = []
  if (supabaseConfigured()) {
    await supabasePutPrivate(DAILY_BACKUP_BUCKET, result.filename, result.buffer, XLSX_TYPE)
    cloudStoragePaths.push(`supabase://${DAILY_BACKUP_BUCKET}/${result.filename}`)
  }
  if (r2Configured()) {
    const key = `${DAILY_BACKUP_BUCKET}/${result.filename}`
    await r2Put(key, result.buffer, XLSX_TYPE)
    cloudStoragePaths.push(`r2://${key}`)
  }

  q.run(
    `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
     VALUES (?, NULL, ?, 'master_backup_excel', NULL, ?, ?, ?, ?)`,
    nowIso(),
    'Nightly backup',
    result.filename,
    DAILY_BACKUP_ACTION,
    JSON.stringify({
      generatedAtDubai: result.generatedAtDubai,
      sheetCount: result.sheetCount,
      totalRows: result.totalRows,
      sha256: result.sha256,
      cloudStoragePaths,
      counts: result.counts,
    }),
    source,
  )

  return {
    filename: result.filename,
    sheetCount: result.sheetCount,
    totalRows: result.totalRows,
    sizeBytes: result.buffer.length,
    sha256: result.sha256,
    cloudStoragePaths,
  }
}

/** When the last nightly copy was saved, or null when there has never been one. */
export function lastDailyBackupAt(): string | null {
  const row = q.get<{ at: string }>(
    `SELECT at FROM audit_log WHERE entity = 'master_backup_excel' AND action = ? ORDER BY id DESC LIMIT 1`,
    DAILY_BACKUP_ACTION,
  )
  return row?.at ?? null
}

/**
 * Hourly job: saves one copy per UAE day, on the first run after midnight.
 * A failed try gives the day back, so the next hour tries again; the Owners are told once a day.
 */
export async function runNightlyBackupJob(): Promise<'saved' | 'done-before' | 'no-storage'> {
  if (!dailyBackupStorageReady()) return 'no-storage'
  const today = todayStr()
  if (!claimDailyJob('nightly-backup', today)) return 'done-before'
  try {
    const r = await runDailyBackup('server')
    console.log(`[nightly-backup] saved ${r.filename} (${r.sheetCount} sheets, ${r.totalRows} rows)`)
    return 'saved'
  } catch (err) {
    releaseDailyJob('nightly-backup', today)
    notifyOwners(
      'The nightly backup was not saved',
      'The system tries again every hour. If this message comes back tomorrow, ask IT to check the file storage.',
      '/admin/backup',
      'warning',
      `nightly-backup-failed:${today}`,
    )
    throw err
  }
}
