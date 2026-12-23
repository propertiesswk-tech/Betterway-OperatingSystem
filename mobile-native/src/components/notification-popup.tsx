import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, StyleSheet, Vibration, View } from 'react-native';

import { api } from '@/lib/api';
import {
  mapWebHrefToNativeRoute,
  onPopupAlert,
  syncLiveNotificationsAndBadge,
  type PopupAlert,
} from '@/lib/notifications-engine';
import { leaveIdFromLink } from '@/lib/shared/hr-desk';
import { radius, space, useTheme, type Theme } from '@/lib/theme';
import { LeaveDecision } from './hr/leave-decision';
import { Icon, type IconName } from './icon';
import { Button, Txt } from './ui';

const MAX_QUEUE = 20;
const URGENT = new Set(['owner', 'sos', 'critical', 'warn']);

interface KindStyle {
  label: string;
  icon: IconName;
  /** Text and icon colour. */
  color: string;
  /** Top bar colour. */
  bar: string;
}

function kindStyle(kind: string, t: Theme): KindStyle {
  switch (kind) {
    case 'owner':
      return { label: 'From the owner', icon: 'crown', color: t.accent, bar: t.gold };
    case 'task':
      return { label: 'Task', icon: 'tasks', color: t.brand, bar: t.brand };
    case 'group':
      return { label: 'Case group', icon: 'team', color: t.brand, bar: t.brand };
    case 'question':
      return { label: 'Question for you', icon: 'reply', color: t.brand, bar: t.brand };
    case 'answer':
      return { label: 'Answer', icon: 'reply', color: t.brand, bar: t.brand };
    case 'enquiry':
      return { label: 'New enquiry', icon: 'reply', color: t.brand, bar: t.brand };
    case 'question_late':
    case 'enquiry_late':
      return { label: 'Still waiting for an answer', icon: 'clock', color: t.danger, bar: t.danger };
    case 'approval':
      return { label: 'Approval', icon: 'approvals', color: t.brand, bar: t.brand };
    case 'sos':
    case 'critical':
      return { label: 'Urgent', icon: 'warning', color: t.danger, bar: t.danger };
    case 'warn':
      return { label: 'Attention', icon: 'warning', color: t.warning, bar: t.warning };
    default:
      return { label: 'Notification', icon: 'bell', color: t.brand, bar: t.brand };
  }
}

function whenLabel(iso?: string): string {
  if (!iso) return 'Just now';
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return 'Just now';
  const mins = Math.floor((Date.now() - at) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  return new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
}

/** Buzz like a push: a warning tap for every alert, and a longer pattern on Android for owner and urgent ones. */
function buzz(kind: string) {
  if (Platform.OS === 'web') return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  if (Platform.OS === 'android' && URGENT.has(kind)) Vibration.vibrate([0, 220, 120, 220]);
}

/**
 * Centre-screen alert for new tasks, owner instructions and approvals while the app is open.
 * Alerts queue up; each can be opened, marked read, or left for later (it stays unread in Notifications).
 */
export function NotificationPopup({ userId }: { userId?: string }) {
  const t = useTheme();
  const [queue, setQueue] = useState<PopupAlert[]>([]);
  const reduceMotion = useRef(false);
  const [scale] = useState(() => new Animated.Value(1));
  const [lift] = useState(() => new Animated.Value(0));

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        reduceMotion.current = v;
      })
      .catch(() => {});
    return onPopupAlert((alert) => {
      setQueue((q) => (q.some((x) => x.id === alert.id) ? q : [...q, alert].slice(-MAX_QUEUE)));
      buzz(alert.kind);
    });
  }, []);

  const current = queue[0];

  useEffect(() => {
    if (!current) return;
    AccessibilityInfo.announceForAccessibility(`${kindStyle(current.kind, t).label}: ${current.title}`);
    if (reduceMotion.current) {
      scale.setValue(1);
      lift.setValue(0);
      return;
    }
    scale.setValue(0.94);
    lift.setValue(14);
    Animated.parallel([
      Animated.timing(scale, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(lift, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    // Only a new alert at the front replays the entrance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const dismiss = useCallback(() => setQueue((q) => q.slice(1)), []);

  const markRead = useCallback(
    (id: string) => {
      void api('/notifications', { body: { id } })
        .catch(() => {})
        .finally(() => void syncLiveNotificationsAndBadge(userId));
    },
    [userId],
  );

  if (!current) return null;
  const s = kindStyle(current.kind, t);
  const owner = current.kind === 'owner';
  const more = queue.length - 1;
  const leaveId = current.kind === 'approval' ? leaveIdFromLink(current.href) : null;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={dismiss}>
      <View style={[styles.backdrop, { backgroundColor: t.scheme === 'dark' ? 'rgba(0,0,0,0.62)' : 'rgba(7,14,26,0.48)' }]}>
        <Animated.View
          testID="notification-popup"
          accessibilityViewIsModal
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[
            styles.card,
            {
              backgroundColor: t.surface,
              borderColor: owner ? t.gold : t.border,
              borderRadius: t.cardRadius,
              transform: [{ scale }, { translateY: lift }],
            },
          ]}>
          <View style={[styles.bar, { backgroundColor: s.bar }]} />
          <View style={styles.body}>
            <View style={styles.head}>
              <View style={[styles.iconWrap, { backgroundColor: `${s.color}1A` }]}>
                <Icon name={s.icon} size={22} color={s.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="label" style={{ color: s.color }}>
                  {s.label}
                </Txt>
                <Txt variant="caption" tone="faint">
                  {whenLabel(current.createdAt)}
                  {more > 0 ? ` · ${more} more waiting` : ''}
                </Txt>
              </View>
            </View>
            <Txt variant="h2" accessibilityRole="header">
              {current.title}
            </Txt>
            {current.body ? (
              <Txt tone="muted" numberOfLines={6}>
                {current.body}
              </Txt>
            ) : null}
            <View style={{ gap: space.sm, marginTop: space.sm }}>
              {leaveId != null ? (
                <LeaveDecision
                  key={leaveId}
                  leaveId={leaveId}
                  onDone={() => {
                    markRead(current.id);
                    dismiss();
                  }}
                />
              ) : null}
              <Button
                title={leaveId != null ? 'See details' : 'Open'}
                icon="arrow"
                kind={leaveId != null ? 'secondary' : owner ? 'gold' : 'primary'}
                onPress={() => {
                  const target = mapWebHrefToNativeRoute(current.href, userId);
                  markRead(current.id);
                  dismiss();
                  router.push(target as never);
                }}
              />
              <View style={styles.row}>
                <Button title="Later" kind="ghost" small style={{ flex: 1 }} onPress={dismiss} />
                <Button
                  title="Mark read"
                  icon="check"
                  kind="secondary"
                  small
                  style={{ flex: 1 }}
                  onPress={() => {
                    markRead(current.id);
                    dismiss();
                  }}
                />
              </View>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  card: { width: '100%', maxWidth: 420, borderWidth: 1, overflow: 'hidden', elevation: 12, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } },
  bar: { height: 5 },
  body: { padding: space.xl, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  iconWrap: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: space.sm },
});
