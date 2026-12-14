import { listSettings, readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { sendWebPushToUsers } from '@/lib/notifications/web-push';

export type NotificationChannelId =
  | 'urgent-alerts'
  | 'approvals'
  | 'case-handoffs'
  | 'messages'
  | 'attendance';

export interface RegisteredPushDevice {
  token: string;
  platform: 'ios' | 'android' | 'web';
  deviceName: string;
  updatedAt: string;
}

export interface UserNotificationPrefs {
  soundEnabled: boolean;
  badgeEnabled: boolean;
  channels: Record<NotificationChannelId, boolean>;
}

export interface StoredUserPushState {
  devices: RegisteredPushDevice[];
  prefs: UserNotificationPrefs;
}

export const DEFAULT_USER_PUSH_PREFS: UserNotificationPrefs = {
  soundEnabled: true,
  badgeEnabled: true,
  channels: {
    'urgent-alerts': true,
    approvals: true,
    'case-handoffs': true,
    messages: true,
    attendance: true,
  },
};

const PUSH_KEY_PREFIX = 'push_devices:';
const EXPO_PUSH_TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,120}\]$/;

export function isValidExpoPushToken(token: string): boolean {
  return EXPO_PUSH_TOKEN_RE.test(token.trim());
}

export async function getUserPushState(userId: string): Promise<StoredUserPushState> {
  try {
    const saved = await readSetting<StoredUserPushState | null>(`${PUSH_KEY_PREFIX}${userId}`, null);
    if (saved && Array.isArray(saved.devices)) {
      return {
        devices: saved.devices,
        prefs: {
          ...DEFAULT_USER_PUSH_PREFS,
          ...(saved.prefs ?? {}),
          channels: {
            ...DEFAULT_USER_PUSH_PREFS.channels,
            ...(saved.prefs?.channels ?? {}),
          },
        },
      };
    }
  } catch {
    /* ignore offline fallback */
  }
  return { devices: [], prefs: DEFAULT_USER_PUSH_PREFS };
}

function withUserPushLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return withSharedLock(`${PUSH_KEY_PREFIX}${userId}`, fn);
}

/**
 * A phone belongs to whoever signed in on it last: drop its token from every other person's list, so a phone that
 * changed hands (or missed its sign-out call) never shows the previous person's notifications.
 */
async function releaseTokenFromOtherUsers(userId: string, token: string): Promise<void> {
  const all = await listSettings<StoredUserPushState>(PUSH_KEY_PREFIX).catch(() => ({}) as Record<string, StoredUserPushState>);
  for (const [otherId, state] of Object.entries(all)) {
    if (otherId === userId || !state?.devices?.some((d) => d.token === token)) continue;
    await removeUserPushDevice(otherId, token).catch(() => undefined);
  }
}

export async function upsertUserPushDevice(
  userId: string,
  device: { token: string; platform: 'ios' | 'android' | 'web'; deviceName?: string },
): Promise<StoredUserPushState> {
  await releaseTokenFromOtherUsers(userId, device.token.trim());
  return withUserPushLock(userId, async () => {
    const state = await getUserPushState(userId);
    const cleanToken = device.token.trim();
    const nextDevice: RegisteredPushDevice = {
      token: cleanToken,
      platform: device.platform,
      deviceName: (device.deviceName || `${device.platform.toUpperCase()} Device`).slice(0, 80),
      updatedAt: new Date().toISOString(),
    };
    const deduped = [nextDevice, ...state.devices.filter((d) => d.token !== cleanToken)].slice(0, 8);
    const nextState: StoredUserPushState = { ...state, devices: deduped };
    await writeSetting(`${PUSH_KEY_PREFIX}${userId}`, nextState, userId);
    return nextState;
  });
}

export async function removeUserPushDevice(userId: string, token: string): Promise<StoredUserPushState> {
  return withUserPushLock(userId, async () => {
    const state = await getUserPushState(userId);
    const nextState: StoredUserPushState = {
      ...state,
      devices: state.devices.filter((d) => d.token !== token.trim()),
    };
    await writeSetting(`${PUSH_KEY_PREFIX}${userId}`, nextState, userId);
    return nextState;
  });
}

export async function updateUserPushPrefs(
  userId: string,
  prefsPatch: Partial<UserNotificationPrefs>,
): Promise<StoredUserPushState> {
  return withUserPushLock(userId, async () => {
    const state = await getUserPushState(userId);
    const nextState: StoredUserPushState = {
      ...state,
      prefs: {
        ...state.prefs,
        ...prefsPatch,
        channels: {
          ...state.prefs.channels,
          ...(prefsPatch.channels ?? {}),
        },
      },
    };
    await writeSetting(`${PUSH_KEY_PREFIX}${userId}`, nextState, userId);
    return nextState;
  });
}

export interface PushDispatchPayload {
  title: string;
  body: string;
  channelId?: NotificationChannelId;
  categoryId?: 'bw_case_action' | 'bw_approval_action' | 'bw_attendance_action' | 'bw_chat_message' | 'bw_incoming_call';
  url?: string;
  severity?: 'info' | 'warning' | 'critical';
  badge?: number;
  /** Per-recipient badge (e.g. each user's own unread count); wins over `badge`. */
  badgeByUser?: Record<string, number>;
  /** Android notification channel to post on when it differs from the preference key. */
  androidChannelId?: string;
  /** Extra string data delivered to the app with the notification. */
  data?: Record<string, string>;
  /** Deliver immediately and wake the device (chat, calls). */
  priority?: 'high' | 'default';
  /** Seconds before the push service drops an undelivered notification (a call that rang out). */
  ttl?: number;
}

/**
 * Best-effort push to every phone and home-screen app of these people: the Android app through the Expo Push API
 * (`exp.host/--/api/v2/push/send`) and the iPhone Safari home-screen app through Web Push.
 * Respects per-user channel preferences. Never throws into calling business logic.
 */
export async function dispatchExpoPushToUsers(
  userIds: string[],
  payload: PushDispatchPayload,
): Promise<{ sent: number; skipped: number }> {
  const channelId: NotificationChannelId = payload.channelId ?? 'case-handoffs';
  const allowed: string[] = [];
  for (const uid of Array.from(new Set(userIds.filter(Boolean)))) {
    const state = await getUserPushState(uid).catch(() => null);
    if (state?.prefs.channels[channelId] !== false) allowed.push(uid);
  }
  const [phones, web] = await Promise.all([
    dispatchExpoOnly(userIds, payload),
    sendWebPushToUsers(allowed, {
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.data?.tag ?? payload.data?.serverCallId,
      ttl: payload.ttl,
    }).catch(() => ({ sent: 0, skipped: 0 })),
  ]);
  return { sent: phones.sent + web.sent, skipped: phones.skipped + web.skipped };
}

async function dispatchExpoOnly(
  userIds: string[],
  payload: PushDispatchPayload,
): Promise<{ sent: number; skipped: number }> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { sent: 0, skipped: 0 };

  const channelId: NotificationChannelId = payload.channelId ?? 'case-handoffs';
  const messages: Array<Record<string, unknown>> = [];
  let skipped = 0;
  const tokenOwner = new Map<string, string>();

  for (const uid of uniqueIds) {
    const state = await getUserPushState(uid).catch(() => null);
    if (!state || state.devices.length === 0) {
      skipped += 1;
      continue;
    }
    if (state.prefs.channels[channelId] === false) {
      skipped += 1;
      continue;
    }
    const badge = payload.badgeByUser?.[uid] ?? payload.badge;
    for (const dev of state.devices) {
      if (!isValidExpoPushToken(dev.token)) continue;
      tokenOwner.set(dev.token, uid);
      messages.push({
        to: dev.token,
        title: payload.title.slice(0, 120),
        body: payload.body.slice(0, 240),
        sound: state.prefs.soundEnabled ? 'default' : null,
        priority: payload.priority ?? (payload.severity === 'critical' || channelId === 'urgent-alerts' ? 'high' : 'default'),
        ...(payload.ttl ? { ttl: payload.ttl } : {}),
        channelId: payload.androidChannelId ?? channelId,
        categoryId: payload.categoryId ?? 'bw_case_action',
        ...(state.prefs.badgeEnabled && typeof badge === 'number' ? { badge } : {}),
        data: {
          ...(payload.data ?? {}),
          url: payload.url || '/notifications',
          channelId,
          severity: payload.severity || 'info',
        },
      });
    }
  }

  if (messages.length === 0) return { sent: 0, skipped };

  // Expo accepts at most 100 messages per request.
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        sent += batch.length;
        // Forget phones Expo says no longer exist (app removed), so we stop pushing to dead tokens.
        const tickets = ((await res.json().catch(() => null)) as { data?: Array<{ status?: string; details?: { error?: string } }> } | null)?.data ?? [];
        await Promise.all(
          tickets.map((t, idx) => {
            const m = batch[idx] as { to?: string } | undefined;
            const owner = m?.to ? tokenOwner.get(m.to) : undefined;
            return t?.details?.error === 'DeviceNotRegistered' && owner && m?.to ? removeUserPushDevice(owner, m.to).catch(() => undefined) : undefined;
          }),
        );
      } else skipped += batch.length;
    } catch {
      skipped += batch.length;
    }
  }
  return { sent, skipped };
}
