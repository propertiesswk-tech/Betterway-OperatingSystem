import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { isDemoSandboxUser } from '@/lib/demo/demo-sandbox';
import { isValidWebPushSub, removeWebPushSub, saveWebPushSub, webPushPublicKey } from '@/lib/notifications/web-push';

/** GET → the public VAPID key (empty when push is not set up). POST a PushSubscription to register this browser; DELETE {endpoint} on sign-out. */
export async function GET() {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  return NextResponse.json({ publicKey: webPushPublicKey() });
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) return NextResponse.json({ ok: true });
  const body = (await req.json().catch(() => null)) as { subscription?: unknown } | null;
  if (!isValidWebPushSub(body?.subscription)) return NextResponse.json({ error: 'Invalid push subscription.' }, { status: 400 });
  await saveWebPushSub(auth.user.id, body.subscription);
  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function DELETE(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (endpoint) await removeWebPushSub(auth.user.id, String(endpoint).slice(0, 700));
  return NextResponse.json({ ok: true });
}
