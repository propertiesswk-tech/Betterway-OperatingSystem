import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { AppState, Platform } from 'react-native';

import { api } from './api';
import { CHANNELS, dmChannel } from './channels';
import { CALL_ANSWER, CALL_CATEGORY, CALL_DECLINE, CHAT_CATEGORY, CHAT_READ, CHAT_REPLY, isActiveThread } from './chat-notify';
import type { LiveNotification } from './live';
import { leaveIdFromLink } from './shared/hr-desk';
import { secure } from './secure';
import type { ChannelSummary, NotificationItem } from './types';

export type NativeChannelId =
  | 'urgent-alerts'
  | 'approvals'
  | 'case-handoffs'
  | 'messages'
  | 'chat'
  | 'calls'
  | 'attendance';

export const NOTIFICATION_CHANNELS: readonly {
  id: NativeChannelId;
  name: string;
  description: string;
  importance: AndroidImportance;
  lightColor: string;
  vibrationPattern: number[];
}[] = [
  {
    id: 'urgent-alerts',
    name: 'Urgent Bank Reverts & Alerts',
    description: 'Bank document reverts, DBR warnings, and Owner escalations',
    importance: AndroidImportance.MAX,
    lightColor: '#B83227',
    vibrationPattern: [0, 220, 120, 220],
  },
  {
    id: 'approvals',
    name: 'Executive Decisions & Approvals',
    description: 'Leave approvals, expense reimbursements, and payouts',
    importance: AndroidImportance.HIGH,
    lightColor: '#D7B158',
    vibrationPattern: [0, 180, 100, 180],
  },
  {
    id: 'case-handoffs',
    name: 'Mortgage Applications & Bank Progress',
    description: 'Team Manager handoffs, Operations bank submissions, valuations, FOLs',
    importance: AndroidImportance.HIGH,
    lightColor: '#0E6954',
    vibrationPattern: [0, 160],
  },
  {
    id: 'messages',
    name: 'Betterway Inside Chat',
    description: 'Direct messages and team channel mentions',
    importance: AndroidImportance.DEFAULT,
    lightColor: '#179373',
    vibrationPattern: [0, 120],
  },
  {
    // Android channel importance is fixed once created, so heads-up chat needs its own channel.
    id: 'chat',
    name: 'Messages',
    description: 'Inside chat messages, shown as heads-up banners with Reply',
    importance: AndroidImportance.HIGH,
    lightColor: '#179373',
    vibrationPattern: [0, 140, 80, 140],
  },
  {
    id: 'calls',
    name: 'Calls',
    description: 'Incoming Betterway voice and video calls',
    importance: AndroidImportance.MAX,
    lightColor: '#179373',
    vibrationPattern: [0, 800, 600, 800, 600, 800],
  },
  {
    id: 'attendance',
    name: 'Office Check-In & Daily Close',
    description: 'Betterway_Mortgage Wi-Fi geofence arrivals and EOD report reminders',
    importance: AndroidImportance.HIGH,
    lightColor: '#070E1A',
    vibrationPattern: [0, 140],
  },
];

let registeredExpoToken: string | null = null;
const seenNotificationIds = new Set<string>();
const seenChatMessageByChannel = new Map<string, string>();
let initialSyncDone = false;

// ---------------------------------------------------------------------------
// Centre-screen pop-up alerts (tasks, owner instructions, approvals) while the app is open
// ---------------------------------------------------------------------------

/** One alert for the centre-screen pop-up. */
export interface PopupAlert {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  createdAt?: string;
}

const POPUP_PREF_KEY = 'bw.notifyPopups';
const popupListeners = new Set<(a: PopupAlert) => void>();
const popupPrefListeners = new Set<() => void>();
let popupsEnabled = true;

/** The pop-up component subscribes here; returns the unsubscribe function. */
export function onPopupAlert(fn: (a: PopupAlert) => void): () => void {
  popupListeners.add(fn);
  return () => popupListeners.delete(fn);
}

export const popupAlertsEnabled = () => popupsEnabled;

export function onPopupPreferenceChange(fn: () => void): () => void {
  popupPrefListeners.add(fn);
  return () => popupPrefListeners.delete(fn);
}

/** Reads the saved on/off choice (default on). */
export async function loadPopupPreference(): Promise<boolean> {
  try {
    const saved = await secure.get(POPUP_PREF_KEY);
    popupsEnabled = saved !== '0';
  } catch {
    popupsEnabled = true;
  }
  popupPrefListeners.forEach((l) => l());
  return popupsEnabled;
}

export async function setPopupAlertsEnabled(on: boolean): Promise<void> {
  popupsEnabled = on;
  popupPrefListeners.forEach((l) => l());
  await secure.set(POPUP_PREF_KEY, on ? '1' : '0').catch(() => {});
}

/** Chat has its own banners with Reply, and a call rings on its own screen: neither pops up here. */
function isPopupKind(kind: string, title: string): boolean {
  if (kind === 'call') return false;
  return !title.startsWith('Inside · ');
}

/** Pop up in the app when it is open and someone is listening; otherwise the phone banner does the job. */
function shouldPopup(kind: string, title: string): boolean {
  return popupsEnabled && popupListeners.size > 0 && AppState.currentState === 'active' && isPopupKind(kind, title);
}

function toPopup(n: { id: string; kind?: string; severity?: string; title: string; body?: string; href?: string; created_at?: string }): PopupAlert {
  const kind = n.kind || (n.severity === 'critical' ? 'sos' : n.severity === 'warning' ? 'warn' : 'info');
  return { id: n.id, kind, title: n.title, body: n.body || '', href: n.href || '/notifications', createdAt: n.created_at };
}

/**
 * A new alert pushed over the live stream: pops it up at once (no waiting for the next poll),
 * then refreshes the badge. The id is remembered so the next sync does not announce it twice.
 */
export async function handleLiveNotification(row: LiveNotification, currentUserId?: string): Promise<void> {
  const id = String(row.id);
  if (seenNotificationIds.has(id)) return;
  seenNotificationIds.add(id);
  const alert = toPopup({ id, kind: row.kind, title: row.title, body: row.body, href: row.link, created_at: row.created_at });
  if (shouldPopup(alert.kind, alert.title)) {
    popupListeners.forEach((l) => l(alert));
  } else if (Platform.OS !== 'web' && isPopupKind(alert.kind, alert.title)) {
    const urgent = alert.kind === 'sos' || alert.kind === 'owner' || alert.kind === 'warn';
    await Notifications.scheduleNotificationAsync({
      content: {
        title: alert.title,
        body: alert.body || 'Tap to view inside Betterway OS',
        sound: 'default',
        categoryIdentifier: 'bw_case_action',
        data: { url: mapWebHrefToNativeRoute(alert.href, currentUserId), notificationId: id },
      },
      trigger: Platform.OS === 'android' ? { channelId: urgent ? 'urgent-alerts' : 'case-handoffs' } : null,
    }).catch(() => {});
  }
  void syncLiveNotificationsAndBadge(currentUserId);
}

/** Maps web OS hrefs (/os/coordinator, /os/approvals, /inside?group=..., /os/inside?tab=..., etc.) to native Expo Router paths. */
export function mapWebHrefToNativeRoute(href: string | undefined | null, currentUserId?: string): string {
  const clean = String(href || '').trim();
  if (!clean) return '/notifications';
  if (
    clean.startsWith('/approvals') ||
    clean.startsWith('/os/approvals') ||
    clean.startsWith('/os/corner?tab=approvals') ||
    clean.startsWith('/os/command-center?tab=approvals')
  ) {
    return '/approvals';
  }
  if (clean.startsWith('/hr-desk')) {
    const id = leaveIdFromLink(clean);
    return id ? `/hr/leave?id=${id}` : clean.includes('tab=documents') ? '/hr/documents' : '/hr/leave';
  }
  if (clean.startsWith('/cold-calling')) {
    const listId = /[?&]listId=(\d+)/.exec(clean)?.[1];
    return listId ? `/call-sheet?listId=${listId}` : '/call-sheet';
  }
  // Lists are uploaded and assigned on a large screen; the app's desk list opens it in the browser.
  if (clean.startsWith('/calling-lists')) return '/desks';
  const conversation = /^\/enquiries\?(?:.*&)?open=(\d+)/.exec(clean)?.[1];
  if (clean.startsWith('/enquiries')) return conversation ? `/enquiries/${conversation}` : '/enquiries';
  if (clean.startsWith('/my-team')) {
    const id = (name: string) => new RegExp(`[?&]${name}=(\\d+)`).exec(clean)?.[1];
    const report = id('report');
    const person = id('person');
    const question = id('question');
    if (question) return `/staff-question/${question}`;
    if (report) return `/staff-reports/${report}`;
    if (person) return `/person/${person}`;
    if (clean.includes('tab=follow-up')) return '/staff-follow-up';
    if (clean.includes('tab=reports')) return '/staff-reports';
    if (clean.includes('tab=report')) return '/staff-report';
    if (clean.includes('tab=teams')) return '/team-builder';
    return '/my-team';
  }
  if (clean.startsWith('/assign-work')) return '/assign-work';
  if (clean.startsWith('/team-leads')) return '/team-leads';
  if (clean.startsWith('/case-groups')) {
    const group = /[?&]group=(\d+)/.exec(clean);
    return group ? `/case-group/${group[1]}` : '/case-groups';
  }
  if (clean.startsWith('/my-expenses')) return '/expenses';
  if (clean.startsWith('/attendance-sheet')) return '/attendance-sheet';
  if (clean.startsWith('/pay-salaries')) return /month=\d{4}-\d{2}/.test(clean) ? `/pay-salaries?${/month=\d{4}-\d{2}/.exec(clean)![0]}` : '/pay-salaries';
  if (clean.startsWith('/daily-work')) return clean.includes('tab=plan') ? '/day-plan' : '/day-log';
  if (clean.startsWith('/os/qr-scanner') || clean.startsWith('/check-in?mode=scan')) return '/check-in?mode=scan';
  if (clean.startsWith('/check-ins')) {
    const tab = /[?&]tab=(visits|network|day)/.exec(clean);
    return tab ? `/check-ins?tab=${tab[1]}` : '/check-ins';
  }
  if (clean.startsWith('/check-in')) return '/check-in';
  if (clean.startsWith('/day-close') || clean.startsWith('/os/attendance')) return '/day-close';
  if (
    clean.startsWith('/inside') ||
    clean.startsWith('/os/inside') ||
    clean.startsWith('/os/messages') ||
    clean.startsWith('/inbox')
  ) {
    const queryIdx = clean.indexOf('?');
    if (queryIdx >= 0) {
      const params = new URLSearchParams(clean.slice(queryIdx + 1));
      const group = params.get('group');
      if (group) {
        const grpId = group.startsWith('grp:') ? group : `grp:${group}`;
        return `/thread/${encodeURIComponent(grpId)}`;
      }
      const tab = params.get('tab');
      if (tab) return `/thread/${encodeURIComponent(tab)}`;
      const dm = params.get('dm');
      if (dm && currentUserId && dm !== currentUserId) {
        return `/thread/${encodeURIComponent(dmChannel(currentUserId, dm))}`;
      }
    }
    return '/inbox';
  }
  if (
    clean.startsWith('/os/coordinator') ||
    clean.startsWith('/os/pipeline') ||
    clean.startsWith('/os/case-login') ||
    clean.startsWith('/os/crm') ||
    clean.startsWith('/os/sales') ||
    clean.startsWith('/pipeline')
  ) {
    return '/pipeline';
  }
  if (clean.startsWith('/os/advisor-desk') || clean.startsWith('/advisor-desk')) return '/advisor-desk';
  if (clean.startsWith('/os/academy') || clean.startsWith('/academy')) return '/academy';
  if (clean.startsWith('/os/field-gps') || clean.startsWith('/field-duty')) return '/field-duty';
  if (clean.startsWith('/os/field-reports') || clean.startsWith('/field-report')) return '/field-report';
  if (clean.startsWith('/os/digital-cards') || clean.startsWith('/digital-card')) return '/digital-card';
  if (clean.startsWith('/os/calculator') || clean.startsWith('/os/mortgage-desk') || clean.startsWith('/calculator')) return '/calculator';
  if (clean.startsWith('/os/tasks') || clean.startsWith('/tasks') || clean.startsWith('/e/tasks') || clean.startsWith('/home?open=tasks')) {
    return '/tasks';
  }
  if (clean.startsWith('/home?open=office-notes')) return '/office/notes';
  if (clean.startsWith('/os/employees') || clean.startsWith('/os/staff-master') || clean.startsWith('/team')) return '/team';
  if (clean.startsWith('/os/executive') || clean.startsWith('/os/place') || clean.startsWith('/os/corner')) return '/approvals';
  if (clean.startsWith('/os/utilities') || clean.startsWith('/os/master-log') || clean.startsWith('/os/ai') || clean.startsWith('/os/documents')) {
    return '/utilities';
  }
  if (clean.startsWith('/os/office') || clean.startsWith('/office/')) {
    if (clean.includes('warning')) return '/office/warnings';
    if (clean.includes('commission')) return '/office/commissions';
    if (clean.includes('invoice')) return '/office/invoices';
    if (clean.includes('board')) return '/office/board';
    return '/office/notes';
  }
  if (clean.startsWith('/warnings')) return '/office/warnings';
  const record = /^\/e\/([a-z0-9_]+)(?:\/(\d+))?/.exec(clean);
  if (record) return record[2] ? `/records/${record[1]}/${record[2]}` : `/records/${record[1]}`;
  if (clean.startsWith('/case/') || clean.startsWith('/case-group/') || clean.startsWith('/thread/') || clean.startsWith('/call/') || clean.startsWith('/staff/')) return clean;
  return '/notifications';
}

/** Creates native Android channels & iOS interactive notification action buttons. */
export async function setupNativeNotificationChannelsAndCategories(): Promise<void> {
  if (Platform.OS === 'web') return;

  if (Platform.OS === 'android') {
    for (const ch of NOTIFICATION_CHANNELS) {
      await Notifications.setNotificationChannelAsync(ch.id, {
        name: ch.name,
        description: ch.description,
        importance: ch.importance,
        vibrationPattern: ch.vibrationPattern,
        lightColor: ch.lightColor,
        sound: 'default',
        enableVibrate: true,
        showBadge: true,
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      }).catch(() => {});
    }
  }

  await Promise.all([
    Notifications.setNotificationCategoryAsync('bw_case_action', [
      {
        identifier: 'OPEN_ITEM',
        buttonTitle: 'Open Case Desk',
        options: { opensAppToForeground: true },
      },
      {
        identifier: 'MARK_READ',
        buttonTitle: 'Mark Read',
        options: { opensAppToForeground: false },
      },
    ]).catch(() => {}),
    Notifications.setNotificationCategoryAsync('bw_approval_action', [
      {
        identifier: 'OPEN_APPROVALS',
        buttonTitle: 'Review Now',
        options: { opensAppToForeground: true },
      },
    ]).catch(() => {}),
    Notifications.setNotificationCategoryAsync(CHAT_CATEGORY, [
      {
        identifier: CHAT_REPLY,
        buttonTitle: 'Reply',
        textInput: { placeholder: 'Message', submitButtonTitle: 'Send' },
        options: { opensAppToForeground: false, isAuthenticationRequired: true },
      },
      {
        identifier: CHAT_READ,
        buttonTitle: 'Mark as read',
        options: { opensAppToForeground: false },
      },
    ]).catch(() => {}),
    Notifications.setNotificationCategoryAsync(CALL_CATEGORY, [
      { identifier: CALL_DECLINE, buttonTitle: 'Decline', options: { opensAppToForeground: false, isDestructive: true } },
      { identifier: CALL_ANSWER, buttonTitle: 'Answer', options: { opensAppToForeground: true } },
    ]).catch(() => {}),
    Notifications.setNotificationCategoryAsync('bw_attendance_action', [
      {
        identifier: 'OPEN_CHECKIN',
        buttonTitle: 'Scan Office QR',
        options: { opensAppToForeground: true },
      },
    ]).catch(() => {}),
  ]);
}

/** Requests OS notification permissions (with sound & badge) and registers Expo Push Token with backend. */
export async function registerDeviceForPushNotifications(): Promise<{
  granted: boolean;
  expoPushToken: string | null;
  statusLabel: string;
}> {
  if (Platform.OS === 'web') {
    return { granted: false, expoPushToken: null, statusLabel: 'Web preview mode' };
  }

  await setupNativeNotificationChannelsAndCategories();

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;
  if (finalStatus !== 'granted') {
    const req = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    finalStatus = req.status;
  }

  if (finalStatus !== 'granted') {
    return { granted: false, expoPushToken: null, statusLabel: 'Notifications disabled in OS Settings' };
  }

  let expoPushToken: string | null = null;
  if (Device.isDevice) {
    try {
      const projectId =
        (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ||
        Constants.easConfig?.projectId;
      const tokenRes = projectId
        ? await Notifications.getExpoPushTokenAsync({ projectId })
        : await Notifications.getExpoPushTokenAsync();
      expoPushToken = tokenRes.data;
    } catch {
      expoPushToken = null;
    }
  }

  if (expoPushToken) {
    registeredExpoToken = expoPushToken;
    await api('/api/push/subscribe', {
      method: 'POST',
      body: {
        channel: 'fcm',
        token: expoPushToken,
        device_id: Device.modelName || `${Platform.OS.toUpperCase()} Phone`,
      },
    }).catch(() => {});
    return { granted: true, expoPushToken, statusLabel: 'Live Push + Sound + Badges Active' };
  }

  return {
    granted: true,
    expoPushToken: null,
    statusLabel: 'Live In-App + Local Push Banners Active',
  };
}

export async function unregisterDevicePushToken(): Promise<void> {
  seenNotificationIds.clear();
  seenChatMessageByChannel.clear();
  initialSyncDone = false;
  if (Platform.OS !== 'web') {
    await Notifications.setBadgeCountAsync(0).catch(() => {});
  }
  if (!registeredExpoToken) return;
  const tok = registeredExpoToken;
  registeredExpoToken = null;
  await api('/api/push/subscribe', {
    method: 'DELETE',
    body: { token: tok },
  }).catch(() => {});
}

function channelDisplayTitle(channel: string, senderName: string): string {
  if (channel.startsWith('dm:')) return senderName;
  const found = CHANNELS.find((c) => c.id === channel.toLowerCase());
  return found ? found.label : channel;
}

/**
 * Syncs unread notifications & live Inside chat summaries from Betterway OS,
 * updates the native app icon badge count, and fires an immediate native heads-up banner
 * (with sound + inline Reply on chat messages) whenever a brand-new message or alert arrives!
 */
export async function syncLiveNotificationsAndBadge(currentUserId?: string): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    const [res, chat] = await Promise.all([
      api<{ notifications: NotificationItem[] }>('/notifications'),
      api<{ totalUnread?: number; channels?: Record<string, ChannelSummary> }>('/chat?summary=1').catch(() => ({
        totalUnread: 0,
        channels: {} as Record<string, ChannelSummary>,
      })),
    ]);
    const items = res.notifications ?? [];
    const unread = items.filter((n) => !n.is_read);
    const chatChannels = chat.channels ?? {};
    const totalBadge = unread.length + (chat.totalUnread ?? 0);
    // App icon badge = unread alerts + unread chat messages (muted chats excluded server-side).
    await Notifications.setBadgeCountAsync(totalBadge).catch(() => {});

    if (!initialSyncDone) {
      for (const n of items) seenNotificationIds.add(n.id);
      for (const [ch, info] of Object.entries(chatChannels)) {
        if (info?.id) seenChatMessageByChannel.set(ch, info.id);
      }
      initialSyncDone = true;
      return unread.length;
    }

    // 1. Instant native heads-up chat push banners for every brand-new unmuted Inside message
    const firedChatChannels = new Set<string>();
    for (const [ch, info] of Object.entries(chatChannels)) {
      if (!info?.id) continue;
      const prevId = seenChatMessageByChannel.get(ch);
      if (prevId === info.id) continue;
      seenChatMessageByChannel.set(ch, info.id);

      if (info.muted) continue;
      if (currentUserId && info.sender_id === currentUserId) continue;
      if (isActiveThread(ch)) continue;

      firedChatChannels.add(ch);
      const isDm = ch.startsWith('dm:');
      const title = channelDisplayTitle(ch, info.sender_name);
      const preview = info.body || '📎 Attachment';
      const body = isDm ? preview : `${info.sender_name.split(' ')[0]}: ${preview}`;
      const urgent = info.message_kind === 'ALERT' || info.message_kind === 'SOS';
      const channelId: NativeChannelId = urgent ? 'urgent-alerts' : 'chat';

      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: 'default',
          badge: totalBadge,
          categoryIdentifier: CHAT_CATEGORY,
          data: {
            url: `/thread/${encodeURIComponent(ch)}`,
            channel: ch,
            messageId: info.id,
          },
        },
        trigger: Platform.OS === 'android' ? { channelId } : null,
      }).catch(() => {});
    }

    // 2. Corporate & workflow notifications (skip duplicate Inside mirror rows already fired with CHAT_CATEGORY above)
    for (const n of unread) {
      if (seenNotificationIds.has(n.id)) continue;
      seenNotificationIds.add(n.id);
      const mappedRoute = mapWebHrefToNativeRoute(n.href, currentUserId);
      if (n.title.startsWith('Inside · ') && firedChatChannels.size > 0) {
        continue;
      }
      // App open: show the centre-screen pop-up instead of a banner on top of it.
      const popup = toPopup(n);
      if (shouldPopup(popup.kind, popup.title)) {
        popupListeners.forEach((l) => l(popup));
        continue;
      }
      const channelId: NativeChannelId =
        n.severity === 'critical' || n.severity === 'warning' || n.kind === 'owner' ? 'urgent-alerts' : 'case-handoffs';
      await Notifications.scheduleNotificationAsync({
        content: {
          title: n.title,
          body: n.body || 'Tap to view inside Betterway OS',
          sound: 'default',
          badge: totalBadge,
          categoryIdentifier: 'bw_case_action',
          data: {
            url: mappedRoute,
            notificationId: n.id,
          },
        },
        trigger: Platform.OS === 'android' ? { channelId } : null,
      }).catch(() => {});
    }
    return unread.length;
  } catch {
    return 0;
  }
}

/** Fires an instant real native OS notification with sound & badge to verify phone delivery. */
export async function sendInstantTestNotification(): Promise<void> {
  if (Platform.OS === 'web') return;
  await setupNativeNotificationChannelsAndCategories();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Betterway Mortgages OS · Notifications Active',
      body: 'Real-time sound, lockscreen banners, and app badge alerts are live on your device.',
      sound: 'default',
      badge: 1,
      categoryIdentifier: 'bw_case_action',
      data: { url: '/notifications' },
    },
    trigger:
      Platform.OS === 'android'
        ? { channelId: 'urgent-alerts' }
        : null,
  });
}
