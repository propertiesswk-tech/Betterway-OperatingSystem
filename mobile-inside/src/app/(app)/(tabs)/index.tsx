import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Icon } from '@/components/icon';
import {
  SirenFeaturedCard,
  SirenFilterPills,
  SirenReminderHero,
  SirenSectionHeader,
  SirenTopBar,
} from '@/components/siren-ui';
import { Avatar, Empty, ErrorNote, Loading, Screen, tap } from '@/components/ui';
import { api, apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeShort } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { Brand, font, useTheme } from '@/lib/theme';
import type { ChatThread, ExternalWaThread } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type ChatFilter = 'all' | 'unread' | 'internal' | 'external' | 'groups' | 'whatsapp' | 'archived';

function TickGlyph({ status }: { status?: 'sent' | 'delivered' | 'read' }) {
  if (status === 'read') {
    return <Text style={[styles.ticks, { color: '#0284C7' }]}>✓✓</Text>;
  }
  if (status === 'delivered') {
    return <Text style={[styles.ticks, { color: '#64748B' }]}>✓✓</Text>;
  }
  return <Text style={[styles.ticks, { color: '#94A3B8' }]}>✓</Text>;
}

export default function Chats() {
  const t = useTheme();
  const { boot, hasPerm } = useAuth();
  const meId = boot?.user.id ?? 0;
  const isExternalUser = Boolean(boot?.isExternal || boot?.user.party_id);
  const live = useLiveConnected();
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [q, setQ] = useState('');

  const showCalls = hasPerm('tools.meetings_pbx_inside');
  const showLeads = !isExternalUser && hasPerm(['cases.crm_vault_assign', 'crm.leads_create_edit', 'crm.leads_view_all']);
  const showDesk =
    !isExternalUser &&
    Boolean(boot?.permissions.advisor_desk ?? true) &&
    hasPerm(['mortgage.eligibility_run', 'crm.cold_calling_desk']);

  const threadsRes = useApi<{ ok?: boolean; threads: ChatThread[] }>('/api/chat/threads', {
    pollMs: live ? 12_000 : 8_000,
  });
  const waRes = useApi<{ ok?: boolean; threads: ExternalWaThread[] }>(
    !isExternalUser && filter === 'whatsapp' ? '/api/chat/whatsapp' : null,
    { pollMs: live ? 30_000 : 15_000 },
  );

  useLive((e) => {
    if (e.event === 'chat') void threadsRes.reload();
    if ((e.event === 'notification' || e.event === 'notify') && filter === 'whatsapp') void waRes.reload();
  });

  const allThreads = threadsRes.data?.threads ?? [];
  const totalUnread = allThreads.reduce((sum, th) => sum + (th.archived ? 0 : Number(th.unread_count || 0)), 0);

  const visibleThreads = useMemo(() => {
    const s = q.trim().toLowerCase();
    return allThreads.filter((r) => {
      if (filter === 'archived') {
        if (!r.archived) return false;
      } else if (r.archived) {
        return false;
      }
      if (filter === 'unread' && Number(r.unread_count || 0) <= 0) return false;
      if (filter === 'internal' && r.is_external_thread) return false;
      if (filter === 'external' && !r.is_external_thread) return false;
      if (filter === 'groups' && r.kind === 'dm') return false;
      if (!s) return true;
      const title = r.display_title || r.title || '';
      const last = r.last_message?.body || '';
      const peerCompany = r.peer?.company_name || r.peer?.companyName || '';
      return `${title} ${r.description ?? ''} ${last} ${peerCompany}`.toLowerCase().includes(s);
    });
  }, [allThreads, filter, q]);

  const waRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (waRes.data?.threads ?? []).filter(
      (item) => !s || `${item.displayName} ${item.phoneE164} ${item.lastMessagePreview}`.toLowerCase().includes(s),
    );
  }, [waRes.data, q]);

  const filterOptions = useMemo(() => {
    const active = allThreads.filter((x) => !x.archived);
    const extCount = active.filter((x) => x.is_external_thread).length;
    const grpCount = active.filter((x) => x.kind !== 'dm').length;
    const archCount = allThreads.filter((x) => Boolean(x.archived)).length;
    const opts: { value: ChatFilter; label: string; count?: number }[] = [
      { value: 'all', label: 'All', count: active.length || undefined },
      { value: 'unread', label: 'Unread', count: totalUnread || undefined },
      { value: 'internal', label: 'Internal' },
      { value: 'external', label: 'External', count: extCount || undefined },
      { value: 'groups', label: 'Groups', count: grpCount || undefined },
    ];
    if (!isExternalUser) {
      opts.push({ value: 'whatsapp', label: 'Client WA' });
    }
    if (archCount > 0) {
      opts.push({ value: 'archived', label: 'Archived', count: archCount });
    }
    return opts;
  }, [allThreads, isExternalUser, totalUnread]);

  const onThreadLongPress = (th: ChatThread) => {
    tap();
    const title = th.display_title || th.title || 'Chat';
    const isPinned = Boolean(th.pinned);
    const isMuted = Boolean(th.muted);
    const isArch = Boolean(th.archived);

    const updatePrefs = async (patch: Record<string, boolean>) => {
      try {
        await api(`/api/chat/threads/${th.id}/prefs`, { method: 'PATCH', body: patch });
        await threadsRes.reload();
      } catch (e) {
        Alert.alert('Could not update chat', errorText(e));
      }
    };

    Alert.alert(title, th.is_external_thread ? 'External Partner Thread' : 'Betterway Inside Thread', [
      {
        text: isPinned ? 'Unpin Chat' : 'Pin to Top',
        onPress: () => void updatePrefs({ pinned: !isPinned }),
      },
      {
        text: isMuted ? 'Unmute Notifications' : 'Mute Notifications',
        onPress: () => void updatePrefs({ muted: !isMuted }),
      },
      ...(Number(th.unread_count || 0) > 0
        ? [
            {
              text: 'Mark as Read',
              onPress: () => {
                void apiPost(`/api/chat/threads/${th.id}/read`, {}).then(() => threadsRes.reload());
              },
            },
          ]
        : []),
      {
        text: isArch ? 'Unarchive Chat' : 'Archive Chat',
        onPress: () => void updatePrefs({ archived: !isArch }),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const linePart = isExternalUser
    ? 'External Partner Bridge'
    : 'Team and client chats';
  const eiborPart = boot?.eibor?.threeMonth
    ? `3M EIBOR ${Number(boot.eibor.threeMonth).toFixed(2)}%`
    : 'Dubai GST';
  const heroSubtitle = `${linePart} · ${eiborPart}`;

  const listHeader = (
    <View style={{ paddingBottom: 8 }}>
      <SirenReminderHero
        icon="chat"
        title={isExternalUser ? 'Partner Deal Messenger' : 'Inside Messenger'}
        subtitle={heroSubtitle}
        searchValue={q}
        onChangeSearch={setQ}
        searchPlaceholder={
          filter === 'whatsapp'
            ? 'Search client WhatsApp lines…'
            : 'Search internal & external staff chats…'
        }
        onPressFilter={() => router.push('/new-chat')}
        filterLabel="Start new chat"
      />

      <View style={{ marginTop: 12 }}>
        <SirenFilterPills<ChatFilter> options={filterOptions} value={filter} onChange={setFilter} />
      </View>

      {!q.trim() && filter === 'all' ? (
        <>
          <SirenSectionHeader
            title="Quick Channels"
            actionLabel={showDesk ? 'Advisor Desk »' : 'New Group »'}
            onPressAction={showDesk ? () => router.navigate('/desk') : () => router.push('/new-chat')}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 18, gap: 14, paddingBottom: 4 }}>
            <SirenFeaturedCard
              featured
              icon="video"
              orgTitle="Internal & External"
              orgSubtitle="WhatsApp + HD Voice/Video"
              badgeLabel="Live"
              pinIcon="flag"
              headline="Chat or Call Any Colleague"
              subtitle="1:1 DMs, joint partner deal rooms, PDFs, voice & video calls"
              avatars={['Internal Staff', 'External RMs', 'Partners']}
              extraCount={4}
              ctaLabel="New Chat ↗"
              onPress={() => router.push('/new-chat')}
            />
            {showCalls ? (
              <SirenFeaturedCard
                featured={false}
                icon="call"
                orgTitle="Team calls"
                orgSubtitle="Team Calling"
                badgeLabel="HD"
                pinIcon="pin"
                headline="Start Group Voice / Video"
                subtitle="Ring internal advisors, ops & invited external partners"
                avatars={['Voice', 'Video']}
                ctaLabel="Call ↗"
                onPress={() => router.push({ pathname: '/call-people', params: { video: '0' } })}
              />
            ) : null}
            {showLeads ? (
              <SirenFeaturedCard
                featured={false}
                icon="shield"
                orgTitle="Client Privacy Vault"
                orgSubtitle="Screen Protected"
                badgeLabel="Private"
                pinIcon="shield"
                headline="Protected clients"
                subtitle="Clients an Owner assigned to you"
                avatars={['Vault', 'WhatsApp']}
                ctaLabel="Open ↗"
                onPress={() => setFilter('whatsapp')}
              />
            ) : null}
          </ScrollView>
        </>
      ) : null}

      <SirenSectionHeader
        title={filter === 'whatsapp' ? 'Client WhatsApp Lines' : 'Chats'}
        actionLabel="+ New Chat"
        onPressAction={() => router.push('/new-chat')}
      />
    </View>
  );

  return (
    <Screen>
      <SirenTopBar
        avatarName={boot?.user.name || 'Betterway'}
        avatarUser={boot?.user.id}
        avatarTone={Brand.midnight}
        online={live}
        onPressAvatar={() => router.navigate('/me')}
        eyebrow={isExternalUser ? 'Betterway Partner Inside ▾' : 'Betterway Inside ▾'}
        statusText={live ? 'Online · Instant Delivery' : 'Reconnecting…'}
        statusIcon="wifi"
        statusOnline={live}
        onPressContext={() => router.navigate('/me')}
        rightIcon="plus"
        rightLabel="New chat"
        unreadCount={totalUnread || (boot?.counts.unread_notifications ?? 0)}
        onPressRight={() => router.push('/new-chat')}
      />

      {filter !== 'whatsapp' ? (
        <FlatList
          data={threadsRes.loading && !threadsRes.data ? [] : visibleThreads}
          keyExtractor={(r) => String(r.id)}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          refreshControl={
            <RefreshControl refreshing={threadsRes.refreshing} onRefresh={threadsRes.refresh} tintColor={t.brand} />
          }
          contentContainerStyle={{ paddingBottom: 120 }}
          ListEmptyComponent={
            threadsRes.loading ? (
              <Loading />
            ) : threadsRes.error && !threadsRes.data ? (
              <ErrorNote text={threadsRes.error} onRetry={() => void threadsRes.reload()} />
            ) : (
              <Empty
                icon="chat"
                title={filter === 'external' ? 'No external partner chats yet' : 'No conversations here'}
                body="Tap + New Chat to message an internal colleague, create a group, or invite an external partner / bank RM."
              />
            )
          }
          renderItem={({ item }) => {
            const title = item.display_title || item.title || 'Team Chat';
            const unread = Number(item.unread_count || 0);
            const last = item.last_message;
            const isOut = last && Number(last.user_id) === Number(meId);
            const isExt = Boolean(item.is_external_thread);
            const isGroup = item.kind !== 'dm';
            const online = item.kind === 'dm' ? Boolean(item.peer?.online) : false;
            const timeLabel = timeShort(item.last_message_at || item.created_at);

            let previewText =
              item.description ||
              (isExt ? 'External partner chat · Tap to message' : 'Tap to start chatting');
            if (last) {
              if (last.deleted) {
                previewText = '🚫 This message was deleted';
              } else {
                const mediaPrefix =
                  last.kind === 'image'
                    ? '📷 '
                    : last.kind === 'audio'
                      ? '🎤 '
                      : last.file_name
                        ? '📄 '
                        : '';
                const senderPrefix =
                  isGroup && !isOut && last.sender_name
                    ? `${last.sender_name.split(' ')[0]}: `
                    : '';
                previewText = `${senderPrefix}${mediaPrefix}${last.body || last.file_name || 'Attachment'}`;
              }
            }

            return (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/chat/[id]',
                    params: { id: String(item.id), title },
                  })
                }
                onLongPress={() => onThreadLongPress(item)}
                style={({ pressed }) => [styles.waRow, pressed && { backgroundColor: '#EAEFE8' }]}>
                <View>
                  <Avatar
                    name={title}
                    userId={isGroup ? null : (item.peer?.userId ?? item.peer?.id)}
                    size={52}
                    online={online}
                    tone={isExt ? '#8A6B1F' : isGroup ? Brand.midnight : '#0E6954'}
                  />
                  {isGroup ? (
                    <View style={styles.groupBadgeDot}>
                      <Icon name="team" size={11} color="#FFFFFF" />
                    </View>
                  ) : null}
                </View>

                <View style={styles.waCenter}>
                  <View style={styles.waTopLine}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Text numberOfLines={1} style={styles.waTitle}>
                        {title}
                      </Text>
                      {isExt ? (
                        <View style={styles.extChip}>
                          <Text style={styles.extChipText}>EXT</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.waTime,
                        unread > 0 && !item.muted ? { color: '#0E6954', fontFamily: font.bold } : null,
                      ]}>
                      {timeLabel}
                    </Text>
                  </View>

                  <View style={styles.waBottomLine}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 }}>
                      {isOut && last && !last.deleted ? <TickGlyph status={last.delivery_status} /> : null}
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.waPreview,
                          last?.deleted ? { fontStyle: 'italic' } : null,
                          unread > 0 ? { color: '#070E1A', fontFamily: font.semibold } : null,
                        ]}>
                        {previewText}
                      </Text>
                    </View>

                    <View style={styles.waBadges}>
                      {item.pinned ? <Icon name="pin" size={13} color="#8A6B1F" /> : null}
                      {item.muted ? <Icon name="bellOff" size={13} color="#94A3B8" /> : null}
                      {unread > 0 ? (
                        <View
                          style={[
                            styles.unreadPill,
                            item.muted ? { backgroundColor: '#94A3B8' } : null,
                          ]}>
                          <Text style={styles.unreadPillText}>{unread > 99 ? '99+' : unread}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      ) : (
        <FlatList
          data={waRes.loading && !waRes.data ? [] : waRows}
          keyExtractor={(r) => r.phoneKey}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          refreshControl={<RefreshControl refreshing={waRes.refreshing} onRefresh={waRes.refresh} tintColor={t.brand} />}
          contentContainerStyle={{ paddingBottom: 120 }}
          ListEmptyComponent={
            waRes.loading ? (
              <Loading />
            ) : (
              <Empty
                icon="chat"
                title="No client WhatsApp threads yet"
                body="Assigned Vault leads and outbound WhatsApp Business conversations appear here."
              />
            )
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/wa/[waId]',
                  params: { waId: item.phoneKey, name: item.displayName },
                })
              }
              style={({ pressed }) => [styles.waRow, pressed && { backgroundColor: '#EAEFE8' }]}>
              <Avatar name={item.displayName} size={52} tone={t.whatsapp} />
              <View style={styles.waCenter}>
                <View style={styles.waTopLine}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <Text numberOfLines={1} style={styles.waTitle}>
                      {item.displayName}
                    </Text>
                    <View style={[styles.extChip, { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' }]}>
                      <Text style={[styles.extChipText, { color: '#15803D' }]}>WA</Text>
                    </View>
                  </View>
                  <Text style={styles.waTime}>{timeShort(item.lastMessageAt)}</Text>
                </View>
                <View style={styles.waBottomLine}>
                  <Text numberOfLines={1} style={styles.waPreview}>
                    {item.lastMessagePreview}
                  </Text>
                  {item.unreadCount > 0 ? (
                    <View style={styles.unreadPill}>
                      <Text style={styles.unreadPillText}>{item.unreadCount}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          )}
        />
      )}

      {/* Floating WhatsApp New Chat FAB */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start new chat"
        onPress={() => {
          tap();
          router.push('/new-chat');
        }}
        style={({ pressed }) => [styles.fab, pressed && { transform: [{ scale: 0.95 }] }]}>
        <Icon name="chat" size={23} color="#FFFFFF" />
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  waRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginHorizontal: 14,
    marginVertical: 3,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E7ECE9',
  },
  groupBadgeDot: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#0E6954',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waCenter: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  waTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  waTitle: {
    fontFamily: font.bold,
    fontSize: 16,
    color: '#070E1A',
    flexShrink: 1,
  },
  waTime: {
    fontFamily: font.medium,
    fontSize: 12,
    color: '#64748B',
  },
  waBottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  waPreview: {
    fontFamily: font.regular,
    fontSize: 14,
    color: '#526071',
    flex: 1,
  },
  ticks: {
    fontFamily: font.bold,
    fontSize: 12,
    marginRight: 4,
  },
  waBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadPill: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: '#0E6954',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadPillText: {
    fontFamily: font.bold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  extChip: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    backgroundColor: '#FAF3E1',
    borderWidth: 1,
    borderColor: '#E8D08C',
  },
  extChipText: {
    fontFamily: font.bold,
    fontSize: 10,
    color: '#8A6B1F',
    letterSpacing: 0.4,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 102,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#0E6954',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#070E1A',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
