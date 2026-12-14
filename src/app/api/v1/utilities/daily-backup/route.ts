import fs from 'node:fs';
import path from 'node:path';
import { genericError } from '@/lib/security/guards';
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { buildMasterBackupWorkbook } from '@/lib/backup/master-workbook';
import { timingSafeStringEqual } from '@/lib/security/guards';
import { isDemoSandboxUser } from '@/lib/demo/demo-sandbox';

import type { SessionUser } from '@/lib/domain/types';

async function runDailyBackupJob(
  viewer: SessionUser | null,
  actorId: string,
  actorRole: string,
  actorLabel: string,
) {
  const db = await getSupabaseAdmin();
  const result = await buildMasterBackupWorkbook(db, viewer, { systemCron: viewer === null });

  let localSavedPath: string | null = null;
  let localError: string | null = null;
  try {
    const dir = path.join(process.cwd(), 'backups', 'daily');
    fs.mkdirSync(dir, { recursive: true });
    const xlsxPath = path.join(dir, result.filename);
    const jsonPath = path.join(dir, result.filename.replace(/\.xlsx$/i, '.json'));
    fs.writeFileSync(xlsxPath, result.buffer);
    fs.writeFileSync(jsonPath, JSON.stringify(result.snapshotJson, null, 2), 'utf8');
    localSavedPath = `backups/daily/${result.filename}`;
  } catch (err) {
    localError = err instanceof Error ? err.message : 'Local disk write failed';
  }

  let cloudStoragePath: string | null = null;
  let cloudError: string | null = null;
  try {
    await db.storage.createBucket('daily-backups', { public: false }).catch(() => {});
    const { error } = await db.storage.from('daily-backups').upload(result.filename, result.buffer, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      upsert: true,
    });
    if (!error) {
      cloudStoragePath = `supabase://daily-backups/${result.filename}`;
    } else {
      cloudError = error.message;
    }
  } catch (err) {
    cloudError = err instanceof Error ? err.message : 'Cloud storage upload failed';
  }

  if (!localSavedPath && !cloudStoragePath) {
    throw new Error(
      `DAILY_BACKUP_STORAGE_FAILED: Could not persist backup workbook to local disk (${localError || 'failed'}) or cloud storage (${cloudError || 'failed'}).`,
    );
  }

  const { error: auditErr } = await db.from('audit_events').insert({
    actor_id: actorId || 'SYSTEM_CRON',
    actor_name: actorLabel,
    actor_role: actorRole,
    action: 'DAILY_BACKUP_COMPLETED',
    entity_table: 'master_backup_excel',
    entity_id: result.filename,
    details: {
      actor: actorLabel,
      generatedAtDubai: result.generatedAtDubai,
      sheetCount: result.sheetCount,
      totalRows: result.totalRows,
      sha256: result.sha256,
      localSavedPath,
      cloudStoragePath,
      counts: result.counts,
    },
  });
  if (auditErr) {
    console.error('[daily-backup] audit_events insert failed:', auditErr.message);
  }

  return {
    ok: true,
    filename: result.filename,
    generatedAtDubai: result.generatedAtDubai,
    sheetCount: result.sheetCount,
    totalRows: result.totalRows,
    sha256: result.sha256,
    localSavedPath,
    cloudStoragePath,
    counts: result.counts,
    downloadUrl: '/api/v1/utilities/master-backup-excel',
  };
}

export async function GET(req: Request) {
  // Support scheduled (GitHub Actions) execution strictly via cryptographically matched CRON_SECRET Bearer token.
  const cronSecret = process.env.CRON_SECRET?.trim();
  const bearer = req.headers.get('authorization')?.trim() || '';
  if (cronSecret && bearer && timingSafeStringEqual(bearer, `Bearer ${cronSecret}`)) {
    try {
      const out = await runDailyBackupJob(null, 'SYSTEM_CRON', 'SYSTEM_CRON', 'Automated 00:00 Dubai GST Daily Backup');
      return NextResponse.json(out);
    } catch (err: unknown) {
      return NextResponse.json(
        { error: genericError(err, 'Daily backup job failed') },
        { status: 500 },
      );
    }
  }

  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json(
      { error: 'FORBIDDEN: Demo Showcase cannot access company-wide daily backups.' },
      { status: 403 },
    );
  }
  if (auth.user.role !== 'OWNER' && auth.user.role !== 'OFFICE_ADMIN') {
    return NextResponse.json(
      { error: 'FORBIDDEN: Daily backup history is restricted to Owners & Office Admin.' },
      { status: 403 },
    );
  }

  const db = await getSupabaseAdmin();
  const { data: logs } = await db
    .from('audit_events')
    .select('id,action,entity_id,details,created_at')
    .eq('action', 'DAILY_BACKUP_COMPLETED')
    .order('created_at', { ascending: false })
    .limit(15);

  const localFiles: Array<{ name: string; sizeKb: number; modifiedAt: string }> = [];
  try {
    const dir = path.join(process.cwd(), 'backups', 'daily');
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.xlsx')) continue;
        const st = fs.statSync(path.join(dir, f));
        localFiles.push({ name: f, sizeKb: Math.round(st.size / 1024), modifiedAt: st.mtime.toISOString() });
      }
      localFiles.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    }
  } catch {
    /* ignore */
  }

  const cloudFiles: Array<{ name: string; sizeKb: number; modifiedAt: string; source: 'cloud' }> = [];
  try {
    const { data: listed } = await db.storage.from('daily-backups').list('', {
      limit: 20,
      sortBy: { column: 'created_at', order: 'desc' },
    });
    for (const item of listed ?? []) {
      if (!item?.name || !item.name.endsWith('.xlsx')) continue;
      const meta = (item.metadata ?? {}) as { size?: number };
      cloudFiles.push({
        name: item.name,
        sizeKb: Math.round(Number(meta.size ?? 0) / 1024),
        modifiedAt: String(item.updated_at || item.created_at || new Date().toISOString()),
        source: 'cloud',
      });
    }
  } catch {
    /* optional storage bucket */
  }

  const combinedFiles = localFiles.length > 0 ? localFiles.slice(0, 14) : cloudFiles.slice(0, 14);

  return NextResponse.json({
    schedule: 'Daily at 00:00 Asia/Dubai (GST) via GitHub Actions',
    downloadUrl: '/api/v1/utilities/master-backup-excel',
    history: logs ?? [],
    localFiles: combinedFiles,
    cloudFiles: cloudFiles.slice(0, 14),
  });
}

export async function POST() {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json(
      { error: 'FORBIDDEN: Demo Showcase cannot trigger company-wide daily backups.' },
      { status: 403 },
    );
  }
  if (auth.user.role !== 'OWNER') {
    return NextResponse.json({ error: 'OWNER_ONLY: Only Owners can trigger full company-wide backups.' }, { status: 403 });
  }
  try {
    const out = await runDailyBackupJob(auth.user, auth.user.id, auth.user.role, auth.user.name);
    return NextResponse.json(out);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: genericError(err, 'Daily backup failed') },
      { status: 500 },
    );
  }
}
