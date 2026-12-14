import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/session';
import { genericError } from '@/lib/security/guards';
import { logAudit } from '@/lib/auth/approvals';
import {
  PRODUCTION_CLEAN_CONFIRM_PHRASE,
  runProductionCleanReset,
} from '@/lib/admin/production-clean';
import { isDemoSandboxUser } from '@/lib/demo/demo-sandbox';

export async function POST(req: Request) {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json(
      { error: 'FORBIDDEN: Demo Sandbox account cannot trigger a production database reset.' },
      { status: 403 },
    );
  }
  if (process.env.NODE_ENV === 'production' && process.env.BW_ALLOW_PRODUCTION_CLEAN !== 'true') {
    return NextResponse.json(
      { error: 'FORBIDDEN: Production clean reset is disabled by environment policy (BW_ALLOW_PRODUCTION_CLEAN).' },
      { status: 403 },
    );
  }
  try {
    const body = (await req.json().catch(() => ({}))) as { confirm?: string };
    if (String(body.confirm || '').trim() !== PRODUCTION_CLEAN_CONFIRM_PHRASE) {
      return NextResponse.json(
        { error: 'Confirmation phrase required.' },
        { status: 400 },
      );
    }

    const report = await runProductionCleanReset();
    await logAudit(auth.user, 'system', 'PRODUCTION_CLEAN_RESET', 'PRODUCTION_DATA_WIPED_KEEP_STAFF_ONLY', {
      clearedTablesCount: report.clearedTables.length,
      clearedSettingKeysCount: report.clearedSettingKeysCount,
      preservedStaffCount: report.preservedStaffCount,
    }).catch(() => {});

    return NextResponse.json(report);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: genericError(err, 'Production clean reset failed') },
      { status: 500 },
    );
  }
}
