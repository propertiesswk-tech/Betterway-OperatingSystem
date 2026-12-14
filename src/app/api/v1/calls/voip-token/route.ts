import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { removeVoipDevice, saveVoipDevice, type VoipTokenType } from '@/lib/notifications/voip-push';

/** POST {token, type: 'FCM'} registers this phone for native call ringing; DELETE {token} on sign-out. */
export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  try {
    const { token, type } = (await req.json()) as { token?: string; type?: VoipTokenType };
    await saveVoipDevice(auth.user.id, String(token || '').trim(), type as VoipTokenType);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save token' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (token) await removeVoipDevice(auth.user.id, String(token).trim());
  return NextResponse.json({ ok: true });
}
