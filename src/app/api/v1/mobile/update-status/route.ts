import { NextResponse } from 'next/server';
import { getCurrentSessionUser } from '@/lib/auth/session';
import { genericError } from '@/lib/security/guards';
import { getUpdateStatusForUser, recordAppBuild } from '@/lib/mobile/app-builds';

/** GET /api/v1/mobile/update-status: is a newer phone app build out than the one this person runs? */
export async function GET(req: Request) {
  const user = await getCurrentSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  try {
    await recordAppBuild(user.id, req.headers).catch(() => undefined);
    const status = await getUpdateStatusForUser(user.id, req.headers);
    return NextResponse.json({ ok: true, ...status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: genericError(err, 'Unable to check for updates') },
      { status: 500 },
    );
  }
}
