import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { api, hydratePreferredServerUrl, setAuthToken } from './api';
import { secure } from './secure';

export const CHAT_CATEGORY = 'bw_chat_message';
export const CHAT_REPLY = 'CHAT_REPLY';
export const CHAT_READ = 'CHAT_READ';
export const CALL_CATEGORY = 'bw_incoming_call';
export const CALL_ANSWER = 'CALL_ANSWER';
export const CALL_DECLINE = 'CALL_DECLINE';
const CHAT_ACTION_TASK = 'bw-chat-notification-actions';

/** The thread on screen right now: its banners are suppressed, like WhatsApp does for the open chat. */
let activeThread: string | null = null;
export const setActiveThread = (channel: string | null) => {
  activeThread = channel;
};
export const isActiveThread = (channel: unknown) => typeof channel === 'string' && channel === activeThread;

const handled = new Set<string>();

/**
 * Runs a Reply / Mark-as-read tap from a chat notification without opening the app.
 * Both the foreground listener and the Android background task can see the same tap, so it runs once.
 */
export async function handleChatNotificationAction(response: Notifications.NotificationResponse): Promise<boolean> {
  const { actionIdentifier, notification } = response;
  if (actionIdentifier !== CHAT_REPLY && actionIdentifier !== CHAT_READ && actionIdentifier !== CALL_DECLINE) return false;
  const key = `${notification.request.identifier}:${actionIdentifier}`;
  if (handled.has(key)) return true;
  handled.add(key);

  if (actionIdentifier === CALL_DECLINE) {
    const callId = notification.request.content.data?.callId;
    if (typeof callId === 'string') {
      await ensureSession()
        .then(() => api('/calls', { body: { action: 'decline', callId } }))
        .catch(() => {});
    }
    await Notifications.dismissNotificationAsync(notification.request.identifier).catch(() => {});
    return true;
  }

  const channel = notification.request.content.data?.channel;
  if (typeof channel !== 'string' || !channel) return true;
  try {
    await ensureSession();
    const text = (response.userText ?? '').trim();
    if (actionIdentifier === CHAT_REPLY && text) {
      await api('/chat', { body: { channel, body: text } });
    }
    await api('/chat/state', { body: { channel, read: true } });
    await Notifications.dismissNotificationAsync(notification.request.identifier).catch(() => {});
    await refreshBadge();
  } catch {
    // Failed in the background: surface it so the message is not silently lost.
    if (actionIdentifier === CHAT_REPLY) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Message not sent',
          body: 'Tap to open the chat and try again.',
          data: { url: `/thread/${encodeURIComponent(channel)}`, channel },
        },
        trigger: Platform.OS === 'android' ? { channelId: 'chat' } : null,
      }).catch(() => {});
    }
  }
  return true;
}

/** A headless background run starts with no token in memory: load it from the keystore. */
async function ensureSession() {
  const token = await secure.get('bw.token').catch(() => null);
  if (!token) throw new Error('Signed out');
  await hydratePreferredServerUrl();
  setAuthToken(token);
}

async function refreshBadge() {
  const [system, chat] = await Promise.all([
    api<{ notifications: { is_read: boolean }[] }>('/notifications').catch(() => ({ notifications: [] })),
    api<{ totalUnread?: number }>('/chat?summary=1').catch(() => ({ totalUnread: 0 })),
  ]);
  const count = system.notifications.filter((n) => !n.is_read).length + (chat.totalUnread ?? 0);
  await Notifications.setBadgeCountAsync(count).catch(() => {});
}

/**
 * A chat push reached this phone: tell the server, so the sender's tick turns double.
 * Reads the notification's data from either a live notification or a background task payload.
 */
export async function ackChatDelivered(data: Record<string, unknown> | undefined | null, inBackground = false): Promise<void> {
  let d = data ?? {};
  if (typeof d.dataString === 'string') {
    try {
      d = JSON.parse(d.dataString) as Record<string, unknown>;
    } catch {
      return;
    }
  }
  const channel = d.channel;
  if (typeof channel !== 'string' || !channel || d.type === 'call') return;
  try {
    if (inBackground) await ensureSession();
    await api('/chat/state', { body: { channel, delivered: true } });
  } catch {
    /* the next chat-list fetch acknowledges it instead */
  }
}

// Module scope, so the task exists before the OS wakes the app for an action tap (Android, app closed).
if (Platform.OS !== 'web') {
  if (!TaskManager.isTaskDefined(CHAT_ACTION_TASK)) {
    TaskManager.defineTask<Notifications.NotificationTaskPayload>(CHAT_ACTION_TASK, async ({ data }) => {
      if (!data) return;
      if ('actionIdentifier' in data) await handleChatNotificationAction(data);
      else await ackChatDelivered(data.data, true);
    });
  }
  Notifications.addNotificationReceivedListener((n) => void ackChatDelivered(n.request.content.data));
  void Notifications.registerTaskAsync(CHAT_ACTION_TASK).catch(() => {});
  // iOS (and Android in the foreground) deliver action taps here; only live taps, never replayed ones.
  Notifications.addNotificationResponseReceivedListener((r) => void handleChatNotificationAction(r));
}
