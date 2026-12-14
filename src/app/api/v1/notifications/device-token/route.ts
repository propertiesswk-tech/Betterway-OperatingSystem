import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth/session';
import { clampString } from '@/lib/security/guards';
import { isDemoSandboxUser } from '@/lib/demo/demo-sandbox';
import {
  dispatchExpoPushToUsers,
  getUserPushState,
  isValidExpoPushToken,
  removeUserPushDevice,
  updateUserPushPrefs,
  upsertUserPushDevice,
  type NotificationChannelId,
} from '@/lib/notifications/push-dispatch';

export async function GET() {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) {
    return NextResponse.json({
      devices: [],
      prefs: {
        soundEnabled: true,
        badgeEnabled: true,
        channels: {
          'urgent-alerts': true,
          approvals: true,
          'case-handoffs': true,
          messages: true,
          attendance: true,
        },
      },
      isDemoAccount: true,
    });
  }
  const state = await getUserPushState(auth.user.id);
  return NextResponse.json(state);
}

export async function POST(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || 'register');

    if (isDemoSandboxUser(auth.user)) {
      return NextResponse.json({ ok: true, isDemoAccount: true, sent: 0 });
    }

    if (action === 'send_test') {
      const res = await dispatchExpoPushToUsers([auth.user.id], {
        title: 'Betterway OS · Live Push Verified',
        body: `Hello ${auth.user.name} — real-time alerts for bank reverts, case handoffs & approvals are active on your phone.`,
        channelId: 'urgent-alerts',
        categoryId: 'bw_case_action',
        url: '/notifications',
        severity: 'info',
        badge: 1,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === 'update_prefs') {
      const channels =
        body.channels && typeof body.channels === 'object'
          ? (body.channels as Record<NotificationChannelId, boolean>)
          : undefined;
      const state = await updateUserPushPrefs(auth.user.id, {
        ...(typeof body.soundEnabled === 'boolean' ? { soundEnabled: body.soundEnabled } : {}),
        ...(typeof body.badgeEnabled === 'boolean' ? { badgeEnabled: body.badgeEnabled } : {}),
        ...(channels ? { channels } : {}),
      });
      return NextResponse.json({ ok: true, ...state });
    }

    const token = clampString(body.token, 160);
    if (!token || !isValidExpoPushToken(token)) {
      return NextResponse.json(
        { error: 'Valid Expo push token (ExponentPushToken[...]) is required.' },
        { status: 400 },
      );
    }

    const rawPlatform = String(body.platform || 'android').toLowerCase();
    const platform = rawPlatform === 'android' ? 'android' : rawPlatform === 'web' ? 'web' : 'android';
    const deviceName = clampString(body.deviceName || `${platform.toUpperCase()} Phone`, 80);

    const state = await upsertUserPushDevice(auth.user.id, { token, platform, deviceName });
    return NextResponse.json({ ok: true, ...state }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to register push device' },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireSession();
  if ('error' in auth) return auth.error;
  if (isDemoSandboxUser(auth.user)) return NextResponse.json({ ok: true });

  const body = (await req.json().catch(() => ({}))) as { token?: string };
  const token = clampString(body.token, 160);
  if (!token) return NextResponse.json({ ok: true });
  const state = await removeUserPushDevice(auth.user.id, token);
  return NextResponse.json({ ok: true, ...state });
}
