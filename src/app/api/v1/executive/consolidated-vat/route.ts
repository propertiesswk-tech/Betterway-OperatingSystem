import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/session';
import { getOwnerConsolidatedVatSummary } from '@/lib/executive/service';

export async function GET(req: Request) {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  try {
    const summary = await getOwnerConsolidatedVatSummary(auth.user, new URL(req.url).searchParams.get('quarter') || undefined);
    return NextResponse.json(summary, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to compute consolidated VAT summary.' },
      { status: 503 },
    );
  }
}
