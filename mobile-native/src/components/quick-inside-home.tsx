import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Row, Txt, success, tap, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CHANNELS, dmChannel } from '@/lib/channels';
import { timeAgo } from '@/lib/format';
import { useLive, useLiveConnected } from '@/lib/live';
import { Brand, fontFor, radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { ChannelSummary, ChatMessage, TeamMemberSummary } from '@/lib/types';

interface Props {
  team: TeamMemberSummary[];
}

interface QuickChip {
  id: string;
  label: string;
  fullTitle: string;
  isDm: boolean;
  peerId?: string;
  avatarUrl?: string | null;
  initials?: string;
  online?: boolean;
  ownerOnly?: boolean;
  unread: number;
  lastAt: string;
}

/**
 * Highlighted Betterway Inside Quick Live Messaging Hub embedded directly on the Mobile Home screen.
 * Surfaces unread DMs & desk channels first, previews live messages, supports 1-tap LiveKit calls,
 * and allows instant Quick-Send replies right from Home.
 */
export function QuickInsideHome({ team }: Props) {
  const t = useTheme();
  const dark = t.scheme === 'dark';
  const { user } = useAuth();
  const live = useLiveConnected();

  const summary = useApi<{ channels: Record<string, ChannelSummary>; totalUnread?: number }>('/chat?summary=1', {
    pollMs: live ? 90_000 : 45_000,
  });

  const [manualChannel, setManualChannel] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const channelsMap = useMemo(() => summary.data?.channels ?? {}, [summary.data?.channels]);
  const totalUnread = summary.data?.totalUnread ?? 0;

  const defaultChannel = useMemo(() => {
    const entries = Object.entries(channelsMap);
    const newestUnread = entries
      .filter(([, info]) => !info.muted && (info.unread ?? 0) > 0)
      .sort((a, b) => (b[1].created_at || '').localeCompare(a[1].created_at || ''))[0];
    if (newestUnread) return newestUnread[0];
    const newestAny = entries
      .filter(([, info]) => !info.muted)
      .sort((a, b) => (b[1].created_at || '').localeCompare(a[1].created_at || ''))[0];
    return newestAny ? newestAny[0] : 'general';
  }, [channelsMap]);

  const selectedChannel = manualChannel ?? defaultChannel;

  const threadPath = `/chat?channel=${encodeURIComponent(selectedChannel)}`;
  const thread = useApi<{ messages: ChatMessage[] }>(threadPath, {
    pollMs: live ? 90_000 : 45_000,
  });

  useLive((e) => {
    if (e.event === 'chat' || e.event === 'receipt') {
      summary.reload();
      if (!e.channel || e.channel === selectedChannel) {
        thread.reload();
      }
    }
  });

  useFocusEffect(
    useCallback(() => {
      summary.reload();
      thread.reload();
    }, [summary, thread]),
  );

  const quickChips = useMemo(() => {
    const chips: QuickChip[] = [];

    for (const c of CHANNELS) {
      if (c.ownerOnly && !user?.isOwner) continue;
      const info = channelsMap[c.id];
      chips.push({
        id: c.id,
        label: c.label,
        fullTitle: c.label,
        isDm: false,
        ownerOnly: c.ownerOnly,
        unread: info?.muted ? 0 : info?.unread ?? 0,
        lastAt: info?.created_at ?? '',
      });
    }

    if (user?.id) {
      for (const m of team) {
        if (m.userId === user.id) continue;
        const dmId = dmChannel(user.id, m.userId);
        const info = channelsMap[dmId];
        chips.push({
          id: dmId,
          label: m.name.split(' ')[0],
          fullTitle: m.name,
          isDm: true,
          peerId: m.userId,
          avatarUrl: m.avatarUrl,
          initials: m.initials,
          online: m.checkedInToday,
          unread: info?.muted ? 0 : info?.unread ?? 0,
          lastAt: info?.created_at ?? '',
        });
      }
    }

    return chips.sort((a, b) => {
      if (a.unread !== b.unread) return b.unread - a.unread;
      if (a.lastAt !== b.lastAt) return b.lastAt.localeCompare(a.lastAt);
      return Number(a.isDm) - Number(b.isDm);
    });
  }, [channelsMap, team, user]);

  const matchedChip = quickChips.find((c) => c.id === selectedChannel);
  const activeChip = matchedChip ?? quickChips[0];
  const recentMessages = (thread.data?.messages ?? []).slice(-3);

  const selectChip = (id: string, unread: number) => {
    tap();
    setManualChannel(id);
    if (unread > 0) {
      void api('/chat/state', { body: { channel: id, read: true } })
        .then(() => summary.reload())
        .catch(() => {});
    }
  };

  const openFullThread = () => {
    tap();
    router.push({
      pathname: '/thread/[channel]',
      params: { channel: selectedChannel, title: matchedChip?.fullTitle ?? selectedChannel },
    });
  };

  const startQuickCall = async (video: boolean) => {
    if (Platform.OS === 'web') return;
    tap();
    try {
      const isDirectPeer = Boolean(
        matchedChip?.isDm && matchedChip.peerId && !selectedChannel.startsWith('grp:'),
      );
      const res = await api<{ call: { id: string } }>('/calls', {
        body: {
          action: 'start',
          video,
          ...(isDirectPeer && matchedChip?.peerId ? { calleeId: matchedChip.peerId } : { channel: selectedChannel }),
        },
      });
      router.push({ pathname: '/call/[id]', params: { id: res.call.id } });
    } catch (err) {
      warn();
      Alert.alert('Could not start call', (err as Error).message);
    }
  };

  const sendQuick = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    tap();
    setSending(true);
    try {
      const res = await api<{ message?: ChatMessage }>('/chat', {
        body: { channel: selectedChannel, body },
      });
      setDraft('');
      success();
      if (res.message) {
        const stored = res.message;
        thread.mutate((prev) =>
          prev
            ? prev.messages.some((m) => m.id === stored.id)
              ? prev
              : { ...prev, messages: [...prev.messages, stored] }
            : { messages: [stored] },
        );
      } else {
        thread.reload();
      }
      summary.reload();
    } catch (err) {
      warn();
      Alert.alert('Could not send', (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <View
      style={[
        styles.shell,
        {
          backgroundColor: t.surface,
          borderColor: totalUnread > 0 ? Brand.gold : Brand.emerald,
          borderWidth: totalUnread > 0 ? 2 : 1.5,
          borderRadius: t.cardRadius + 4,
        },
      ]}>
      {/* HIGHLIGHTED SOVEREIGN HEADER */}
      <View style={styles.header}>
        <Row style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: space.sm }}>
          <View style={styles.iconBox}>
            <Icon name="inbox" size={18} color={Brand.goldGleam} />
            <View style={styles.liveDot} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Row style={{ alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Txt variant="bodyStrong" style={{ color: '#ffffff', fontSize: 15 }}>
                Betterway Inside
              </Txt>
              {totalUnread > 0 ? (
                <View style={styles.unreadPill}>
                  <Txt style={styles.unreadPillTxt}>{totalUnread > 99 ? '99+' : String(totalUnread)} unread</Txt>
                </View>
              ) : (
                <View style={styles.livePill}>
                  <Txt style={styles.livePillTxt}>LIVE</Txt>
                </View>
              )}
            </Row>
            <Txt variant="caption" style={{ color: '#cbd5e1' }} numberOfLines={1}>
              Instant team messages &amp; quick reply
            </Txt>
          </View>
        </Row>
        <Pressable
          onPress={() => {
            tap();
            router.navigate('/inbox');
          }}
          hitSlop={8}
          style={styles.inboxBtn}>
          <Txt style={styles.inboxBtnTxt}>All chats</Txt>
          <Icon name="chevron" size={13} color={Brand.goldGleam} />
        </Pressable>
      </View>

      {/* QUICK CHANNEL & DM CHIPS (UNREAD FIRST) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScroll}
        style={[styles.chipsBar, { borderBottomColor: t.border, backgroundColor: dark ? '#0b1422' : '#f4f7f6' }]}>
        {quickChips.slice(0, 12).map((chip) => {
          const active = chip.id === selectedChannel;
          return (
            <Pressable
              key={chip.id}
              onPress={() => selectChip(chip.id, chip.unread)}
              style={[
                styles.chip,
                {
                  backgroundColor: active
                    ? Brand.navy
                    : chip.unread > 0
                      ? dark
                        ? '#0d2e24'
                        : '#e6f5ef'
                      : t.surface,
                  borderColor: active ? Brand.gold : chip.unread > 0 ? Brand.emerald : t.border,
                },
              ]}>
              {chip.isDm ? (
                <Avatar name={chip.fullTitle} initials={chip.initials} url={chip.avatarUrl} size={20} online={chip.online} />
              ) : (
                <Icon
                  name={chip.ownerOnly ? 'lock' : 'chat'}
                  size={13}
                  color={active ? Brand.goldGleam : Brand.emerald}
                />
              )}
              <Txt
                variant="caption"
                style={{
                  color: active ? '#ffffff' : t.text,
                  fontFamily: fontFor(active || chip.unread > 0 ? '700' : '600'),
                  fontWeight: active || chip.unread > 0 ? '700' : '600',
                }}>
                {chip.label}
              </Txt>
              {chip.unread > 0 ? (
                <View style={styles.chipBadge}>
                  <Txt style={styles.chipBadgeTxt}>{chip.unread > 99 ? '99+' : String(chip.unread)}</Txt>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      {/* SELECTED THREAD HEADER + QUICK CALLS */}
      <View style={[styles.subBar, { borderBottomColor: t.border }]}>
        <Pressable onPress={openFullThread} style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyStrong" numberOfLines={1} style={{ fontSize: 13.5 }}>
            {activeChip?.isDm ? activeChip.fullTitle : `# ${activeChip?.fullTitle ?? selectedChannel}`}
          </Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1}>
            Tap any message to open full thread
          </Txt>
        </Pressable>
        {Platform.OS !== 'web' ? (
          <Row style={{ gap: 6 }}>
            <Pressable
              onPress={() => void startQuickCall(false)}
              accessibilityLabel="Voice call"
              style={[styles.callBtn, { backgroundColor: Brand.emerald }]}>
              <Icon name="call" size={14} color="#ffffff" />
            </Pressable>
            <Pressable
              onPress={() => void startQuickCall(true)}
              accessibilityLabel="Video call"
              style={[styles.callBtn, { backgroundColor: Brand.gold }]}>
              <Icon name="video" size={14} color={Brand.navy} />
            </Pressable>
          </Row>
        ) : null}
      </View>

      {/* LIVE MESSAGE PREVIEW LIST */}
      <Pressable onPress={openFullThread} style={[styles.feed, { backgroundColor: dark ? '#08101c' : '#fafaf8' }]}>
        {recentMessages.length === 0 ? (
          <View style={styles.emptyBox}>
            <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
              No messages in {activeChip?.fullTitle ?? selectedChannel} yet — type below to send immediately.
            </Txt>
          </View>
        ) : (
          recentMessages.map((m) => {
            const mine = m.sender_id === user?.id;
            return (
              <View
                key={m.id}
                style={[
                  styles.bubble,
                  mine
                    ? { alignSelf: 'flex-end', backgroundColor: Brand.navy }
                    : {
                        alignSelf: 'flex-start',
                        backgroundColor: t.surface,
                        borderWidth: 1,
                        borderColor: t.border,
                      },
                ]}>
                <Row style={{ justifyContent: 'space-between', gap: 10, marginBottom: 2 }}>
                  <Txt
                    variant="caption"
                    style={{
                      color: mine ? Brand.goldGleam : Brand.emerald,
                      fontFamily: fontFor('700'),
                      fontWeight: '700',
                      fontSize: 11,
                    }}>
                    {mine ? 'You' : m.sender_name.split(' ')[0]}
                  </Txt>
                  <Txt variant="caption" style={{ color: mine ? '#94a3b8' : t.textFaint, fontSize: 10 }}>
                    {timeAgo(m.created_at)}
                  </Txt>
                </Row>
                <Txt
                  variant="body"
                  numberOfLines={3}
                  style={{ color: mine ? '#ffffff' : t.text, fontSize: 13, lineHeight: 18 }}>
                  {m.body}
                </Txt>
              </View>
            );
          })
        )}
      </Pressable>

      {/* INLINE QUICK-SEND BAR RIGHT ON HOME */}
      <View style={[styles.composer, { borderTopColor: t.border, backgroundColor: t.surface }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={`Message ${activeChip?.label ?? 'team'}…`}
          placeholderTextColor={t.textFaint}
          returnKeyType="send"
          onSubmitEditing={() => void sendQuick()}
          style={[
            styles.input,
            {
              backgroundColor: t.surfaceAlt,
              borderColor: t.border,
              color: t.text,
            },
          ]}
        />
        <Pressable
          onPress={() => void sendQuick()}
          disabled={sending || !draft.trim()}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={[
            styles.sendBtn,
            {
              backgroundColor: Brand.emerald,
              opacity: sending || !draft.trim() ? 0.45 : 1,
            },
          ]}>
          <Icon name="send" size={18} color="#ffffff" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    marginTop: space.lg,
    overflow: 'hidden',
  },
  header: {
    backgroundColor: Brand.navy,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: Brand.emerald,
    borderWidth: 1,
    borderColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Brand.gold,
    borderWidth: 2,
    borderColor: Brand.navy,
  },
  unreadPill: {
    backgroundColor: Brand.gold,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  unreadPillTxt: {
    color: Brand.navy,
    fontSize: 10.5,
    fontFamily: fontFor('800'),
    fontWeight: '800',
  },
  livePill: {
    backgroundColor: 'rgba(23,147,115,0.28)',
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  livePillTxt: {
    color: '#8adbc4',
    fontSize: 9.5,
    fontFamily: fontFor('800'),
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  inboxBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  inboxBtnTxt: {
    color: '#ffffff',
    fontSize: 11.5,
    fontFamily: fontFor('700'),
    fontWeight: '700',
  },
  chipsBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chipsScroll: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: Brand.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBadgeTxt: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: fontFor('800'),
    fontWeight: '800',
  },
  subBar: {
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  callBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feed: {
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    gap: 8,
    minHeight: 88,
  },
  emptyBox: {
    paddingVertical: space.lg,
    paddingHorizontal: space.md,
  },
  bubble: {
    maxWidth: '88%',
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 13.5,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
