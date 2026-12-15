import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, type AlertButton, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import { Icon } from '@/components/icon';
import { Header, HeaderButton, Loading, tap, Txt } from '@/components/ui';
import { api, apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { startTeamCall } from '@/lib/calls/actions';
import { clock } from '@/lib/format';
import { useLive } from '@/lib/live';
import { Brand, font, radius, space, useTheme } from '@/lib/theme';
import type { ChatMessage, ChatThread } from '@/lib/types';

export default function ChatThreadScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, title: titleParam } = useLocalSearchParams<{ id: string; title?: string }>();
  const tid = Number(id);
  const { boot, refreshBoot } = useAuth();
  const me = boot?.user.id;
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ ok?: boolean; messages: ChatMessage[] }>(`/api/chat/threads/${tid}/messages`);
      setMsgs(r.messages ?? []);
      void apiPost('/api/notifications/read-all', {}).then(() => refreshBoot().catch(() => {})).catch(() => {});
    } catch (e) {
      Alert.alert('Could not load messages', errorText(e));
    }
  }, [tid, refreshBoot]);

  useEffect(() => {
    Promise.resolve().then(load);
    api<{ ok?: boolean; threads: ChatThread[] }>('/api/chat/threads')
      .then((res) => {
        const hit = (res.threads ?? []).find((x) => Number(x.id) === tid) ?? null;
        setThread(hit);
      })
      .catch(() => {});
    BwLive.setActiveThread(tid);
    return () => {
      BwLive.setActiveThread(null);
    };
  }, [tid, load]);

  useLive((e) => {
    if (e.event !== 'chat') return;
    const eventTid = Number(e.data?.threadId ?? e.data?.thread_id ?? 0);
    if (eventTid !== tid) return;
    if (e.data?.type === 'message') {
      const mid = Number(e.data.messageId ?? e.data.message?.id ?? 0);
      if (mid > 0) {
        const m: ChatMessage = {
          id: mid,
          thread_id: tid,
          user_id: Number(e.data.userId ?? e.data.message?.user_id ?? 0),
          sender_name: String(e.data.senderName ?? e.data.message?.name ?? 'Betterway team'),
          kind: String(e.data.kind ?? e.data.message?.kind ?? 'text'),
          body: String(e.data.body ?? e.data.message?.body ?? ''),
          created_at: String(e.data.createdAt ?? e.data.message?.created_at ?? new Date().toISOString()),
        };
        setMsgs((prev) => (prev ? (prev.some((x) => x.id === m.id) ? prev : [...prev, m]) : [m]));
        return;
      }
    }
    void load();
  });

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    tap();
    try {
      await apiPost(`/api/chat/threads/${tid}/messages`, {
        body,
        ...(replyTo ? { reply_to_id: replyTo.id } : {}),
      });
      setText('');
      setReplyTo(null);
      await load();
    } catch (e) {
      Alert.alert('Message not sent', errorText(e));
    } finally {
      setSending(false);
    }
  };

  const react = async (messageId: number, emoji: string) => {
    try {
      await apiPost(`/api/chat/messages/${messageId}/react`, { emoji });
      tap();
    } catch {
      /* ignore reaction failure */
    }
  };

  const actions = (m: ChatMessage) => {
    const opts = ['Reply', 'Copy', 'React 👍', 'React ✅', 'Cancel'];
    const run = async (label: string) => {
      if (label === 'Reply') setReplyTo(m);
      if (label === 'Copy') await Clipboard.setStringAsync(m.body || '');
      if (label === 'React 👍') await react(m.id, '👍');
      if (label === 'React ✅') await react(m.id, '✅');
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: opts, cancelButtonIndex: opts.length - 1 }, (i) => void run(opts[i]!));
    } else {
      const buttons: AlertButton[] = opts.filter((o) => o !== 'Cancel').map((o) => ({ text: o, onPress: () => void run(o) }));
      Alert.alert('Message', undefined, [...buttons, { text: 'Cancel', style: 'cancel' }]);
    }
  };

  const title = thread?.title || titleParam || 'Team Chat';
  const subtitle = thread ? (thread.kind === 'dm' ? 'Direct message' : thread.kind === 'channel' ? 'Channel' : 'Group chat') : 'Betterway team';
  const data = [...(msgs ?? [])].reverse();

  return (
    <View style={{ flex: 1, backgroundColor: t.chatBg }}>
      <Header
        title={title}
        subtitle={subtitle}
        onBack={() => router.back()}
        right={
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <HeaderButton icon="call" label={`Voice call ${title}`} onPress={() => void startTeamCall({ threadId: tid, title }, false)} />
            <HeaderButton icon="video" label={`Video call ${title}`} onPress={() => void startTeamCall({ threadId: tid, title }, true)} />
          </View>
        }
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {msgs === null ? (
          <Loading />
        ) : (
          <FlatList
            inverted
            data={data}
            keyExtractor={(m) => String(m.id)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: space.md, gap: 6 }}
            renderItem={({ item: m, index }) => {
              if (m.kind === 'system') {
                return (
                  <View style={{ alignSelf: 'center', backgroundColor: t.surface, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, marginVertical: 6 }}>
                    <Txt variant="small">{m.body}</Txt>
                  </View>
                );
              }
              const mine = m.user_id === me;
              const older = data[index + 1];
              const sender = m.sender_name || m.name || 'Betterway team';
              const showName = !mine && older?.user_id !== m.user_id;
              return (
                <Pressable onLongPress={() => actions(m)} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
                  <View
                    style={{
                      backgroundColor: mine ? t.bubbleOut : t.bubbleIn,
                      borderRadius: 18,
                      borderBottomRightRadius: mine ? 6 : 18,
                      borderBottomLeftRadius: mine ? 18 : 6,
                      paddingHorizontal: 14,
                      paddingVertical: 9,
                      borderWidth: mine ? 0 : 1,
                      borderColor: t.border,
                    }}
                  >
                    {showName ? (
                      <Text style={{ fontFamily: font.bold, fontSize: 13, color: Brand.emerald, marginBottom: 2 }}>{sender}</Text>
                    ) : null}
                    <Text style={{ fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: mine ? t.bubbleOutText : t.bubbleInText }}>
                      {m.body}
                    </Text>
                    <View style={{ flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <Text style={{ fontFamily: font.medium, fontSize: 11, color: mine ? '#D7EFE8' : t.textFaint }}>
                        {clock(m.created_at)}
                      </Text>
                      {mine ? <Icon name="doneAll" size={13} color={Brand.gold} /> : null}
                    </View>
                  </View>
                </Pressable>
              );
            }}
          />
        )}

        {replyTo ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.surface, paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm }}>
            <View style={{ flex: 1, borderLeftWidth: 3, borderLeftColor: Brand.gold, paddingLeft: 8 }}>
              <Txt variant="small" color={t.brand}>
                Replying to {replyTo.sender_name || replyTo.name || 'colleague'}
              </Txt>
              <Txt numberOfLines={1} variant="muted">
                {replyTo.body}
              </Txt>
            </View>
            <Pressable accessibilityLabel="Cancel reply" onPress={() => setReplyTo(null)} hitSlop={10}>
              <Icon name="close" size={18} color={t.textMuted} />
            </Pressable>
          </View>
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: space.sm,
            paddingHorizontal: space.md,
            paddingTop: space.sm,
            paddingBottom: Math.max(insets.bottom, space.sm),
            backgroundColor: t.chatBg,
          }}
        >
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Message Betterway team…"
            placeholderTextColor={t.textFaint}
            multiline
            style={{
              flex: 1,
              maxHeight: 132,
              minHeight: 48,
              backgroundColor: t.surface,
              borderRadius: 24,
              borderWidth: 1,
              borderColor: t.border,
              paddingHorizontal: 18,
              paddingTop: 12,
              paddingBottom: 12,
              fontFamily: font.regular,
              fontSize: 16,
              color: t.text,
            }}
          />
          <Pressable
            accessibilityLabel="Send"
            disabled={!text.trim() || sending}
            onPress={() => void send()}
            style={({ pressed }) => ({
              width: 48,
              height: 48,
              borderRadius: 24,
              backgroundColor: t.brand,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: !text.trim() ? 0.5 : pressed ? 0.8 : 1,
            })}
          >
            <Icon name="send" size={22} color={t.onBrand} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
