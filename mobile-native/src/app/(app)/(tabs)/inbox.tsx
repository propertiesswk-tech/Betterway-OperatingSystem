import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Alert, Platform, RefreshControl, ScrollView, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Card, Divider, ErrorBanner, IconBubble, ListRow, ScreenHeader, SectionHeader, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { CHANNELS, dmChannel } from '@/lib/channels';
import { useLive, useLiveConnected } from '@/lib/live';
import { timeAgo } from '@/lib/format';
import { Brand, radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import { useDashboardOverview } from '@/lib/use-dashboard';
import type { ChannelSummary } from '@/lib/types';

export default function Inbox() {
  const t = useTheme();
  const { user } = useAuth();
  const live = useLiveConnected();
  const summary = useApi<{ channels: Record<string, ChannelSummary> }>('/chat?summary=1', { pollMs: live ? 90_000 : 30_000 });
  useLive((e) => {
    if (e.event === 'chat' || e.event === 'receipt') summary.reload();
  });
  useFocusEffect(
    useCallback(() => {
      summary.reload();
    }, [summary]),
  );
  const team = useDashboardOverview().data?.teamTaskSummary ?? [];
  const latest = summary.data?.channels ?? {};
  const ownerRole = /owner|partner|director/i;

  // People list: owners first for staff (one tap to reach the owner), most recent DMs first otherwise.
  const people = team
    .filter((m) => m.userId !== user?.id)
    .map((m) => ({ ...m, channel: user ? dmChannel(user.id, m.userId) : '', last: user ? latest[dmChannel(user.id, m.userId)] : undefined }))
    .sort((a, b) => {
      if (!user?.isOwner) {
        const d = Number(ownerRole.test(b.designation)) - Number(ownerRole.test(a.designation));
        if (d) return d;
      }
      return (b.last?.created_at ?? '').localeCompare(a.last?.created_at ?? '');
    });

  // Desks with fresh messages float up, like a messenger's chat list.
  const channels = CHANNELS.filter((c) => !c.ownerOnly || user?.isOwner).sort((a, b) =>
    (latest[b.id]?.created_at ?? '').localeCompare(latest[a.id]?.created_at ?? ''),
  );
  const preview = (last: ChannelSummary) => `${last.sender_id === user?.id ? 'You' : last.sender_name.split(' ')[0]}: ${last.body || '📎 Attachment'}`;
  const meta = (last?: ChannelSummary) =>
    last ? (
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Txt variant="caption" style={{ color: last.unread && !last.muted ? t.brand : t.textFaint, fontWeight: last.unread ? '700' : '400' }}>
          {timeAgo(last.created_at)}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {last.muted ? <Icon name="bellOff" size={12} color={t.textFaint} /> : null}
          {last.unread ? (
            <View
              accessibilityLabel={`${last.unread} unread`}
              style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: last.muted ? t.textFaint : '#0e6954' }}>
              <Txt variant="caption" style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>{last.unread > 99 ? '99+' : last.unread}</Txt>
            </View>
          ) : null}
        </View>
      </View>
    ) : null;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      refreshControl={<RefreshControl refreshing={summary.refreshing} onRefresh={summary.refresh} tintColor={t.primary} />}>
      <ScreenHeader subtitle="Betterway Inside" title="Inbox" />
      <View style={{ paddingHorizontal: space.xl, paddingBottom: 120 }}>
        {summary.error ? <ErrorBanner message={summary.error.message} onRetry={summary.reload} /> : null}

        <SectionHeader
          title={user?.isOwner ? 'Team' : 'People'}
          action={Platform.OS === 'web' ? undefined : 'New call'}
          onAction={() =>
            Alert.alert('New call', 'Pick one person or several for a group call.', [
              { text: 'Voice call', onPress: () => router.push({ pathname: '/call-people', params: { video: '0' } }) },
              { text: 'Video call', onPress: () => router.push({ pathname: '/call-people', params: { video: '1' } }) },
              { text: 'Cancel', style: 'cancel' },
            ])
          }
        />
        <Card padded={false}>
          {people.map((p, i) => (
            <View key={p.userId}>
              {i ? <Divider inset={68} /> : null}
              <ListRow
                left={<Avatar name={p.name} initials={p.initials} url={p.avatarUrl} size={40} online={p.checkedInToday} />}
                title={p.name}
                subtitle={p.last ? preview(p.last) : p.designation}
                emphasis={!!p.last?.unread}
                right={meta(p.last)}
                onPress={() => router.push({ pathname: '/thread/[channel]', params: { channel: p.channel, title: p.name } })}
              />
            </View>
          ))}
        </Card>

        <SectionHeader title="Desks" />
        <Card padded={false}>
          {channels.map((c, i) => {
            const last = latest[c.id];
            return (
              <View key={c.id}>
                {i ? <Divider inset={64} /> : null}
                <ListRow
                  left={<IconBubble name={c.id === 'urgent-alerts' ? 'warning' : c.ownerOnly ? 'lock' : 'chat'} color={c.id === 'urgent-alerts' ? t.danger : c.ownerOnly ? Brand.gold : t.primary} />}
                  title={c.label}
                  subtitle={last ? preview(last) : 'No messages yet'}
                  emphasis={!!last?.unread}
                  right={meta(last)}
                  onPress={() => router.push({ pathname: '/thread/[channel]', params: { channel: c.id, title: c.label } })}
                />
              </View>
            );
          })}
        </Card>
      </View>
    </ScrollView>
  );
}
