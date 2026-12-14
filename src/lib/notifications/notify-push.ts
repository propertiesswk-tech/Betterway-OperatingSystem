import { dispatchExpoPushToUsers, type NotificationChannelId } from '@/lib/notifications/push-dispatch';

/**
 * A bell row alone does not reach a locked phone. Call this next to the `notifications` insert so the same event also
 * pushes to the person's Android app and iPhone home-screen app. Urgent and approval items wake the device at high priority.
 * Best effort: it never throws into the business action.
 */
export async function pushNotification(
  userIds: string[],
  n: { title: string; body: string; href: string; severity?: 'info' | 'warning' | 'critical'; kind?: 'approval' | 'case' | 'attendance' },
): Promise<void> {
  const critical = n.severity === 'critical';
  const channelId: NotificationChannelId = critical ? 'urgent-alerts' : n.kind === 'approval' ? 'approvals' : n.kind === 'attendance' ? 'attendance' : 'case-handoffs';
  await dispatchExpoPushToUsers(userIds, {
    title: n.title.slice(0, 120),
    body: n.body.slice(0, 220),
    channelId,
    androidChannelId: channelId,
    categoryId: n.kind === 'approval' ? 'bw_approval_action' : 'bw_case_action',
    severity: n.severity ?? 'info',
    priority: critical || n.kind === 'approval' ? 'high' : 'default',
    url: n.href,
  }).catch(() => undefined);
}
