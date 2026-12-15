import { createClient } from '@supabase/supabase-js'
import { config } from '../src/server/config'
import { mainDb, q, runInDb } from '../src/server/db'
import { buildMasterBackupWorkbook } from '../src/server/domain/master-workbook'
import { r2Configured, r2Put } from '../src/server/integrations/storage'
import { syncSchema } from '../src/server/schema'
import { nowIso } from '../src/server/util'

const DAILY_BACKUP_BUCKET = 'daily-backups'

function resolveSupabaseCreds(): { url: string; key: string } {
  const url =
    (process.env.SUPABASE_URL || '').trim() ||
    (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim() ||
    config.supabaseUrl
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() || config.supabaseServiceRoleKey
  return { url, key }
}

async function uploadToPrivateSupabaseBucket(filename: string, buffer: Buffer): Promise<string> {
  const { url, key } = resolveSupabaseCreds()
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for daily-backups storage upload')
  }

  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: bucketErr } = await sb.storage.createBucket(DAILY_BACKUP_BUCKET, { public: false })
  if (bucketErr && !/already exists|duplicate/i.test(bucketErr.message)) {
    throw new Error(`Daily backup bucket creation failed: ${bucketErr.message}`)
  }

  const { error: uploadErr } = await sb.storage.from(DAILY_BACKUP_BUCKET).upload(filename, buffer, {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    upsert: true,
  })
  if (uploadErr) {
    throw new Error(`Daily backup cloud upload failed: ${uploadErr.message}`)
  }
  return `supabase://${DAILY_BACKUP_BUCKET}/${filename}`
}

async function main() {
  const sb = resolveSupabaseCreds()
  const supabaseReady = Boolean(sb.url && sb.key)
  const r2Ready = r2Configured()

  if (!supabaseReady && !r2Ready) {
    throw new Error(
      'No private cloud backup storage target configured. Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (for private daily-backups bucket) or R2_* credentials.',
    )
  }

  await runInDb(mainDb, async () => {
    syncSchema()
    const result = await buildMasterBackupWorkbook(null, { systemCron: true })

    const uploadedPaths: string[] = []
    if (supabaseReady) {
      uploadedPaths.push(await uploadToPrivateSupabaseBucket(result.filename, result.buffer))
    }
    if (r2Ready) {
      const r2Key = `${DAILY_BACKUP_BUCKET}/${result.filename}`
      await r2Put(r2Key, result.buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      uploadedPaths.push(`r2://${r2Key}`)
    }

    q.run(
      `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
       VALUES (?, NULL, ?, 'master_backup_excel', NULL, ?, 'DAILY_BACKUP_COMPLETED', ?, 'github-actions')`,
      nowIso(),
      'Automated 00:00 GST Daily Backup Script',
      result.filename,
      JSON.stringify({
        generatedAtDubai: result.generatedAtDubai,
        sheetCount: result.sheetCount,
        totalRows: result.totalRows,
        sha256: result.sha256,
        cloudStoragePaths: uploadedPaths,
        counts: result.counts,
      }),
    )

    console.log(
      JSON.stringify(
        {
          status: 'DAILY_BACKUP_SUCCESS',
          filename: result.filename,
          sheetCount: result.sheetCount,
          totalRows: result.totalRows,
          sizeBytes: result.buffer.length,
          sha256: result.sha256,
          cloudUploaded: true,
          cloudStoragePaths: uploadedPaths,
        },
        null,
        2,
      ),
    )
  })
}

main().catch(err => {
  console.error('[daily-backup] Failed:', err instanceof Error ? err.stack || err.message : err)
  process.exit(1)
})
