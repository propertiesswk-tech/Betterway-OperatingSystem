import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { FlatList, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Button, Card, EmptyState, ErrorBanner, Row, success, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { useLive } from '@/lib/live';
import {
  mapWebHrefToNativeRoute,
  onPopupPreferenceChange,
  popupAlertsEnabled,
  registerDeviceForPushNotifications,
  sendInstantTestNotification,
  setPopupAlertsEnabled,
  syncLiveNotificationsAndBadge,
} from '@/lib/notifications-engine';
import { Brand, fontFor, radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { NotificationItem } from '@/lib/types';

type FilterTab = 'all' | 'unread' | 'urgent';

const isUrgent = (n: NotificationItem) => n.severity === 'critical' || n.severity === 'warning' || n.kind === 'owner';

/** Label, icon and colour for one alert: owner instructions in gold, tasks and approvals named. */
function alertLook(n: NotificationItem, dark: boolean): { label: string; icon: IconName; accent: string; pill: string } {
  if (n.severity === 'critical') return { label: 'URGENT', icon: 'warning', accent: dark ? '#f87171' : '#dc2626', pill: '#dc2626' };
  if (n.kind === 'owner') return { label: 'FROM OWNER', icon: 'crown', accent: dark ? Brand.goldGleam : Brand.goldDeep, pill: Brand.goldDeep };
  if (n.severity === 'warning') return { label: 'ACTION', icon: 'warning', accent: dark ? '#fbbf24' : '#b45309', pill: '#b45309' };
  const green = dark ? '#3fc79e' : '#0e6954';
  if (n.kind === 'task') return { label: 'TASK', icon: 'tasks', accent: green, pill: '#0e6954' };
  if (n.kind === 'question' || n.kind === 'answer') return { label: n.kind.toUpperCase(), icon: 'reply', accent: green, pill: '#0e6954' };
  if (n.kind === 'group') return { label: 'CASE GROUP', icon: 'team', accent: green, pill: '#0e6954' };
  if (n.kind === 'enquiry') return { label: 'ENQUIRY', icon: 'reply', accent: green, pill: '#0e6954' };
  if (n.kind === 'question_late' || n.kind === 'enquiry_late') return { label: 'NOT ANSWERED', icon: 'clock', accent: dark ? '#f87171' : '#dc2626', pill: '#dc2626' };
  if (n.kind === 'approval') return { label: 'APPROVAL', icon: 'approvals', accent: green, pill: '#0e6954' };
  return { label: 'UPDATE', icon: 'bell', accent: green, pill: '#0e6954' };
}

export default function NotificationsScreen() {
  const t = useTheme();
  const { user } = useAuth();
  const dark = t.scheme === 'dark';
  const { data, error, refreshing, refresh, reload } = useApi<{ notifications: NotificationItem[] }>('/notifications', {
    pollMs: 8_000,
  });
  useLive((e) => {
    if (e.event === 'notification' || e.event === 'chat' || e.event === 'data') reload();
  });
  const popupsOn = useSyncExternalStore(onPopupPreferenceChange, popupAlertsEnabled, popupAlertsEnabled);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [pushStatus, setPushStatus] = useState('Checking push permissions…');
  const [pushGranted, setPushGranted] = useState<boolean | null>(null);
  const [testBusy, setTestBusy] = useState(false);

  useEffect(() => {
    void registerDeviceForPushNotifications().then((res) => {
      setPushStatus(res.statusLabel);
      setPushGranted(res.granted);
    });
  }, []);

  const items = useMemo(() => data?.notifications ?? [], [data?.notifications]);
  const unreadCount = useMemo(() => items.filter((n) => !n.is_read).length, [items]);
  const urgentCount = useMemo(() => items.filter(isUrgent).length, [items]);

  const filtered = useMemo(() => {
    if (filter === 'unread') return items.filter((n) => !n.is_read);
    if (filter === 'urgent') return items.filter(isUrgent);
    return items;
  }, [filter, items]);

  const openItem = (n: NotificationItem) => {
    if (!n.is_read) {
      void api('/notifications', { body: { id: n.id } })
        .catch(() => {})
        .finally(() => {
          reload();
          void syncLiveNotificationsAndBadge(user?.id);
        });
    }
    const target = mapWebHrefToNativeRoute(n.href, user?.id);
    if (target !== '/notifications') router.push(target as never);
  };

  const markAllRead = async () => {
    await api('/notifications', { body: {} }).catch(() => {});
    if (Platform.OS !== 'web') {
      await Notifications.setBadgeCountAsync(0).catch(() => {});
    }
    success();
    refresh();
  };

  const triggerTestPush = async () => {
    setTestBusy(true);
    try {
      await sendInstantTestNotification();
      success();
    } finally {
      setTestBusy(false);
    }
  };

  const statusHeadline =
    pushGranted === false
      ? 'PUSH PERMISSION REQUIRED · ENABLE IN SETTINGS'
      : pushGranted === true
        ? 'ALERTS ARE ON'
        : 'CHECKING THIS PHONE';

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={filtered}
      keyExtractor={(n) => n.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
      contentContainerStyle={{ padding: space.xl, gap: space.sm, paddingBottom: 80 }}
      ListHeaderComponent={
        <View style={{ gap: space.md, marginBottom: space.sm }}>
          {/* Native Push & Sound Status Banner */}
          <Card style={{ backgroundColor: t.hero, borderColor: pushGranted === false ? '#f59e0b' : Brand.gold, borderWidth: 1.5 }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Txt variant="label" style={{ color: pushGranted === false ? '#fbbf24' : Brand.goldGleam }}>
                  {statusHeadline}
                </Txt>
                <Txt variant="bodyStrong" tone="heroText">
                  {pushStatus}
                </Txt>
                <Txt variant="caption" tone="heroMuted">
                  {pushGranted === false
                    ? 'Allow notifications in your phone Settings to receive bank reverts, approvals & calls with sound.'
                    : 'Channels active: Urgent Reverts, Approvals, Case Handoffs, Chat, Calls & Attendance.'}
                </Txt>
              </View>
            </Row>
            <Row style={{ gap: space.sm, marginTop: space.md, flexWrap: 'wrap' }}>
              <Button
                small
                kind="gold"
                title={testBusy ? 'Sending…' : 'Send Test Alert'}
                icon="bell"
                onPress={() => void triggerTestPush()}
                style={{ flexGrow: 1, minWidth: 136 }}
              />
              {unreadCount > 0 ? (
                <Button
                  small
                  kind="secondary"
                  title={`Mark All Read (${unreadCount})`}
                  color="#fff"
                  onPress={() => void markAllRead()}
                  style={{ flexGrow: 1, minWidth: 136, backgroundColor: 'rgba(255,255,255,0.16)', borderColor: 'rgba(255,255,255,0.28)' }}
                />
              ) : null}
            </Row>
            <Row style={{ alignItems: 'center', gap: space.md, marginTop: space.md }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyStrong" tone="heroText">
                  Pop-up alerts
                </Txt>
                <Txt variant="caption" tone="heroMuted">
                  New tasks and owner instructions open in the middle of the screen while the app is open.
                </Txt>
              </View>
              <Switch
                testID="notification-popup-toggle"
                accessibilityLabel="Pop-up alerts"
                value={popupsOn}
                onValueChange={(v) => void setPopupAlertsEnabled(v)}
                trackColor={{ false: 'rgba(255,255,255,0.25)', true: Brand.gold }}
                thumbColor="#ffffff"
              />
            </Row>
          </Card>

          {/* Horizontal Scrollable Filter Pills — never overflows narrow 360px screens */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            {(
              [
                ['all', `All (${items.length})`],
                ['unread', `Unread (${unreadCount})`],
                ['urgent', `Urgent (${urgentCount})`],
              ] as const
            ).map(([id, label]) => {
              const active = filter === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => setFilter(id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  hitSlop={4}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active ? '#0e6954' : t.surfaceAlt,
                      borderColor: active ? '#0e6954' : t.border,
                    },
                  ]}>
                  <Text style={{ fontSize: 13.5, fontFamily: fontFor(700), color: active ? '#ffffff' : t.text }}>{label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        </View>
      }
      ListEmptyComponent={data ? <EmptyState icon="bell" title="You're all caught up" /> : undefined}
      renderItem={({ item: n }) => {
        const isCritical = n.severity === 'critical';
        const isWarning = n.severity === 'warning' || n.kind === 'owner';
        const look = alertLook(n, dark);
        const accent = look.accent;
        const pillBg = look.pill;
        const severityLabel = look.label;
        const unreadBg = isCritical
          ? (dark ? '#2a1215' : '#fef2f2')
          : isWarning
            ? (dark ? '#291e0b' : '#fffbeb')
            : (dark ? '#0f2620' : '#edf7f4');
        const unreadBorder = isCritical
          ? (dark ? '#991b1b' : '#f87171')
          : isWarning
            ? (dark ? '#b45309' : '#f59e0b')
            : (dark ? '#179373' : '#0e6954');

        return (
          <Pressable accessibilityRole="button" onPress={() => openItem(n)}>
            <View
              style={[
                styles.notifCard,
                {
                  backgroundColor: !n.is_read ? unreadBg : t.surface,
                  borderColor: !n.is_read ? unreadBorder : t.border,
                  borderLeftColor: accent,
                  borderRadius: t.cardRadius,
                },
              ]}>
              <Row style={{ alignItems: 'flex-start', gap: space.md }}>
                <View style={[styles.iconCircle, { backgroundColor: !n.is_read ? pillBg : `${accent}22` }]}>
                  <Icon name={look.icon} size={17} color={!n.is_read ? '#ffffff' : accent} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <View style={[styles.severityPill, { backgroundColor: pillBg }]}>
                      <Text style={{ color: '#ffffff', fontSize: 10, fontFamily: fontFor(800), letterSpacing: 0.6 }}>{severityLabel}</Text>
                    </View>
                    <Row style={{ gap: 6, alignItems: 'center' }}>
                      <Txt variant="caption" style={{ color: !n.is_read ? accent : t.textFaint, fontWeight: '600' }}>
                        {timeAgo(n.created_at)}
                      </Txt>
                      {!n.is_read ? <View style={[styles.unreadDot, { backgroundColor: accent }]} /> : null}
                    </Row>
                  </Row>
                  <Txt variant="bodyStrong" style={{ color: t.text }}>
                    {n.title}
                  </Txt>
                  {n.body ? (
                    <Txt variant="caption" style={{ color: !n.is_read ? t.text : t.textMuted }}>
                      {n.body}
                    </Txt>
                  ) : null}
                  <Row style={{ justifyContent: 'flex-end', marginTop: 2 }}>
                    <Txt variant="caption" style={{ color: accent, fontWeight: '700' }}>
                      Tap to open →
                    </Txt>
                  </Row>
                </View>
              </Row>
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  notifCard: {
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: space.md,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  severityPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
});
