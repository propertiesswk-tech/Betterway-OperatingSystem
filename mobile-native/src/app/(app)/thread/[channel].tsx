import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Linking, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { EmptyState, ErrorBanner, success, tap, Txt, warn } from '@/components/ui';
import { fmtDuration, isVoiceNote, VoiceNote } from '@/components/voice-note';
import { api, uploadAttachments, type PickedMobileFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { setActiveThread } from '@/lib/chat-notify';
import { useLive, useLiveConnected } from '@/lib/live';
import { downloadAndShare } from '@/lib/files';
import { Brand, fontFor, radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { ChatAttachment, ChatMessage } from '@/lib/types';

type Outgoing = ChatMessage & { _status?: 'sending' | 'failed' };
interface ThreadResponse {
  messages: ChatMessage[];
  peerReadAt?: string | null;
  peerDeliveredAt?: string | null;
  muted?: boolean;
  typing?: string[];
  /** Desk group call running right now (desk channels only). */
  activeCall?: { id: string; video: boolean; joined: string[] } | null;
}

const REACTIONS = ['👍', '❤️', '😂', '🙏', '✅'];
const dayKey = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}
const VOICE_BODY = /^🎤 Voice message( \(\d+:\d{2}\))?$/u;
function voiceSeconds(body: string) {
  const m = body.match(/\((\d+):(\d{2})\)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

export default function Thread() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { channel, title } = useLocalSearchParams<{
    channel: string;
    title?: string;
  }>();
  const { user } = useAuth();
  const path = `/chat?channel=${encodeURIComponent(channel)}`;
  const live = useLiveConnected();
  // Live pings refresh instantly; the poll is only a safety net while live is up.
  const { data, error, reload, mutate } = useApi<ThreadResponse>(path, {
    pollMs: live ? 8_000 : 2_500,
  });
  useLive((e) => {
    if (
      (e.event === 'chat' || e.event === 'receipt' || e.event === 'typing') &&
      (!e.channel || e.channel === channel)
    ) {
      reload();
    }
  });
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Outgoing[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  // Local override until the next poll confirms the server's value.
  const [mutedOverride, setMutedOverride] = useState<boolean | null>(null);
  const muted = mutedOverride ?? data?.muted ?? false;
  const [uploading, setUploading] = useState(false);
  const isDm = channel.startsWith('dm:');
  const peerId = isDm ? channel.split(':').slice(1).find((p) => p !== user?.id) ?? null : null;
  const [calling, setCalling] = useState(false);
  const activeCall = isDm ? null : data?.activeCall ?? null;
  const inActiveCall = !!activeCall && activeCall.joined.includes(user?.id ?? '');
  const startCall = async (video: boolean) => {
    if (calling) return;
    tap();
    setCalling(true);
    try {
      const res = await api<{ call: { id: string } }>('/calls', { body: { action: 'start', video, ...(peerId ? { calleeId: peerId } : { channel }) } });
      router.push({ pathname: '/call/[id]', params: { id: res.call.id } });
    } catch (err) {
      warn();
      Alert.alert('Could not call', (err as Error).message);
    } finally {
      setCalling(false);
    }
  };
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);
  const [recording, setRecording] = useState(false);

  // Typing: ping at most every 3 s while the text changes; the server expires pings after 6 s.
  const lastTypingPing = useRef(0);
  const pingTyping = (typing: boolean) => {
    const now = Date.now();
    if (typing && now - lastTypingPing.current < 3_000) return;
    if (!typing && !lastTypingPing.current) return;
    lastTypingPing.current = typing ? now : 0;
    void api('/chat/state', { body: { channel, typing } }).catch(() => {});
  };
  const onChangeText = (v: string) => {
    setText(v);
    pingTyping(!!v.trim());
  };
  const typingNames = data?.typing ?? [];

  const server = data?.messages ?? [];
  const messages: Outgoing[] = [...server, ...pending].reverse();

  // While this chat is on screen: no banners for it, and everything in it counts as read.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setActiveThread(channel);
      reload();
      return () => {
        focused.current = false;
        setActiveThread(null);
        if (lastTypingPing.current) {
          lastTypingPing.current = 0;
          void api('/chat/state', { body: { channel, typing: false } }).catch(() => {});
        }
      };
    }, [channel, reload]),
  );
  const newestIncoming = server.filter((m) => m.sender_id !== user?.id).at(-1)?.id;
  useEffect(() => {
    if (focused.current && newestIncoming) void api('/chat/state', { body: { channel, read: true } }).catch(() => {});
  }, [channel, newestIncoming]);

  const deliver = async (msg: Outgoing, attachments?: ChatAttachment[]) => {
    setPending((prev) => [...prev.filter((p) => p.id !== msg.id), { ...msg, _status: 'sending' }]);
    try {
      const res = await api<{ message?: ChatMessage }>('/chat', {
        body: {
          channel,
          body: msg.body,
          metadata: {
            ...(msg.metadata?.replyTo ? { replyTo: msg.metadata.replyTo } : {}),
            ...(attachments?.length ? { attachments } : {}),
          },
        },
      });
      // Swap the pending bubble for the stored message in one render, so it never flickers or doubles.
      const stored = res.message;
      if (stored) mutate((prev) => prev && (prev.messages.some((x) => x.id === stored.id) ? prev : { ...prev, messages: [...prev.messages, stored] }));
      setPending((prev) => prev.filter((p) => p.id !== msg.id));
    } catch {
      warn();
      setPending((prev) => prev.map((p) => (p.id === msg.id ? { ...p, _status: 'failed' } : p)));
    }
  };

  const outgoing = (body: string, extra?: Partial<ChatMessage>): Outgoing | null =>
    user
      ? {
          id: `local-${Date.now()}`,
          channel,
          sender_id: user.id,
          sender_name: user.name,
          sender_role: user.role,
          message_kind: 'TEXT',
          body,
          created_at: new Date().toISOString(),
          ...extra,
        }
      : null;

  const send = () => {
    const body = text.trim();
    const msg = body
      ? outgoing(
          body,
          replyTo
            ? {
                metadata: {
                  replyTo: {
                    id: replyTo.id,
                    senderName: replyTo.sender_name,
                    excerpt: replyTo.body.slice(0, 240),
                  },
                },
              }
            : undefined,
        )
      : null;
    if (!msg) return;
    tap();
    setText('');
    setReplyTo(null);
    lastTypingPing.current = 0; // the server clears typing when the message lands
    void deliver(msg);
  };

  const startRecording = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Microphone needed', 'Allow microphone access in Settings to send voice messages.');
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      tap();
      setRecording(true);
    } catch (err) {
      warn();
      Alert.alert('Could not start recording', (err as Error).message);
    }
  };

  const stopRecording = async (sendIt: boolean) => {
    const seconds = rec.durationMillis / 1000;
    setRecording(false);
    try {
      await recorder.stop();
    } finally {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => {});
    }
    const uri = recorder.uri;
    if (!sendIt || !uri) return;
    if (seconds < 1) {
      warn();
      return; // accidental tap, like WhatsApp's "hold to record" hint
    }
    setUploading(true);
    try {
      const entityId = `${channel.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}-${Date.now()}`;
      const name = `voice-${Date.now()}.m4a`;
      const uploaded = await uploadAttachments('inside-chat', entityId, [{ uri, name, mimeType: 'audio/mp4' }]);
      const msg = outgoing(`🎤 Voice message (${fmtDuration(seconds)})`);
      if (msg)
        await deliver(
          msg,
          uploaded.map((u) => ({
            id: u.id,
            name: u.name,
            mimeType: u.mimeType || 'audio/mp4',
            sizeBytes: u.sizeBytes,
            scope: 'inside-chat',
            entityId,
            downloadUrl: u.downloadUrl ?? undefined,
          })),
        );
    } catch (err) {
      warn();
      Alert.alert('Voice message not sent', (err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const attach = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const files: PickedMobileFile[] = res.assets.slice(0, 5).map((a) => ({
        uri: a.uri,
        name: a.name || 'attachment',
        mimeType: a.mimeType,
        size: a.size,
        file: a.file,
      }));
      setUploading(true);
      // The server only accepts chat files whose entityId starts with the sanitized channel name.
      const entityId = `${channel.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}-${Date.now()}`;
      const uploaded = await uploadAttachments('inside-chat', entityId, files);
      const msg = outgoing(text.trim() || files.map((f) => f.name).join(', '));
      if (!msg) return;
      setText('');
      await deliver(
        msg,
        uploaded.map((u) => ({
          id: u.id,
          name: u.name,
          mimeType: u.mimeType,
          sizeBytes: u.sizeBytes,
          scope: 'inside-chat',
          entityId,
          downloadUrl: u.downloadUrl ?? undefined,
        })),
      );
    } catch (err) {
      warn();
      Alert.alert('Could not attach file', (err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const toggleMute = async () => {
    const next = !muted;
    setMutedOverride(next);
    tap();
    try {
      await api('/chat/state', { body: { channel, muted: next } });
      mutate((prev) => prev && { ...prev, muted: next });
    } catch {
      warn();
    }
    setMutedOverride(null);
  };

  const react = async (m: ChatMessage, emoji: string) => {
    setMenuFor(null);
    tap();
    const mine = user?.id ?? '';
    // Optimistic toggle, same rule as the server: tap again to remove.
    mutate(
      (prev) =>
        prev && {
          ...prev,
          messages: prev.messages.map((x) => {
            if (x.id !== m.id) return x;
            const r = { ...(x.metadata?.reactions ?? {}) };
            const users = r[emoji]?.includes(mine) ? r[emoji].filter((u) => u !== mine) : [...(r[emoji] ?? []), mine];
            if (users.length) r[emoji] = users;
            else delete r[emoji];
            return { ...x, metadata: { ...x.metadata, reactions: r } };
          }),
        },
    );
    await api('/chat', {
      method: 'PATCH',
      body: { messageId: m.id, emoji },
    }).catch(() => reload());
  };

  const openAttachment = (a: ChatAttachment) => {
    const url = a.downloadUrl || '';
    if (/^https?:\/\//.test(url)) void Linking.openURL(url);
    else if (url) void downloadAndShare(url.replace(/^\/api\/v1/, ''), a.name, a.mimeType || 'application/octet-stream').catch((e) => Alert.alert('Could not open file', (e as Error).message));
  };

  const status = (m: Outgoing) => {
    if (m._status === 'sending') return <Icon name="clock" size={11} color={`${t.primaryText}aa`} />;
    if (m._status === 'failed') return <Icon name="warning" size={12} color={t.danger} />;
    // WhatsApp ticks: one grey = sent, two grey = reached their phone, two green = read.
    const read = isDm && !!data?.peerReadAt && data.peerReadAt >= m.created_at;
    const delivered = read || (isDm && !!data?.peerDeliveredAt && data.peerDeliveredAt >= m.created_at);
    const color = read ? t.brand : `${t.primaryText}aa`;
    return (
      <View style={{ flexDirection: 'row' }} accessibilityLabel={read ? 'Read' : delivered ? 'Delivered' : 'Sent'}>
        <Icon name="check" size={11} color={color} />
        {delivered ? (
          <View style={{ marginLeft: -6 }}>
            <Icon name="check" size={11} color={color} />
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen
        options={{
          title: title ?? 'Chat',
          headerTitleStyle: { color: t.text, fontFamily: fontFor(800), fontSize: 16 },
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {peerId || !isDm ? (
                <>
                  <Pressable
                    onPress={() => startCall(true)}
                    disabled={calling}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={isDm ? 'Video call' : 'Group video call'}
                    style={[styles.headerActionBtn, { backgroundColor: t.surfaceAlt, opacity: calling ? 0.5 : 1 }]}>
                    <Icon name="video" size={18} color={t.text} />
                  </Pressable>
                  <Pressable
                    onPress={() => startCall(false)}
                    disabled={calling}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={isDm ? 'Voice call' : 'Group voice call'}
                    style={[styles.headerActionBtn, { backgroundColor: t.surfaceAlt, opacity: calling ? 0.5 : 1 }]}>
                    <Icon name="call" size={17} color={t.text} />
                  </Pressable>
                </>
              ) : null}
              <Pressable
                onPress={toggleMute}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={muted ? 'Unmute notifications' : 'Mute notifications'}
                style={[styles.headerActionBtn, { backgroundColor: t.surfaceAlt }]}>
                <Icon name={muted ? 'bellOff' : 'bell'} size={17} color={muted ? t.textFaint : t.text} />
              </Pressable>
            </View>
          ),
        }}
      />
      {activeCall ? (
        <Pressable
          onPress={() => router.push({ pathname: '/call/[id]', params: { id: activeCall.id, ...(inActiveCall ? {} : { answer: '1' }) } })}
          accessibilityRole="button"
          style={[styles.callBar, { backgroundColor: '#0e6954' }]}>
          <Icon name={activeCall.video ? 'video' : 'call'} size={16} color="#fff" />
          <Txt style={{ color: '#fff', fontWeight: '600', flex: 1 }} numberOfLines={1}>
            {activeCall.video ? 'Group video call' : 'Group voice call'} · {activeCall.joined.length} in call
          </Txt>
          <Txt style={{ color: '#fff', fontWeight: '700' }}>{inActiveCall ? 'Return' : 'Join'}</Txt>
        </Pressable>
      ) : null}
      {error ? (
        <View style={{ padding: space.lg }}>
          <ErrorBanner message={error.message} onRetry={reload} />
        </View>
      ) : null}
      {messages.length === 0 ? (
        <View style={styles.emptyWrap}>
          {data ? (
            <EmptyState
              icon="chat"
              title="Start the conversation"
              body="Send a message, record a voice note, or start a live voice or video call."
            />
          ) : null}
        </View>
      ) : (
      <FlatList
        inverted
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: space.lg, gap: 3 }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: m, index }) => {
          if (m.sender_role === 'CALL') {
            // Call log line, centred like WhatsApp; tap to call back the same way.
            const video = m.body.startsWith('🎥');
            const missed = /Missed|Declined/.test(m.body);
            return (
              <Pressable
                onPress={() => (peerId || !isDm) && startCall(video)}
                accessibilityRole="button"
                accessibilityLabel={`${m.body.replace(/^\S+\s/, '')}, ${timeOf(m.created_at)}. Tap to call back.`}
                style={[styles.callLog, { backgroundColor: t.surfaceAlt }]}>
                <Icon name={video ? 'video' : 'call'} size={14} color={missed ? t.danger : t.textMuted} />
                <Txt variant="caption" style={{ color: missed ? t.danger : t.text, fontWeight: '600' }}>
                  {m.body.replace(/^\S+\s/, '')}
                </Txt>
                <Txt variant="caption" tone="faint">
                  {timeOf(m.created_at)}
                </Txt>
              </Pressable>
            );
          }
          const mine = m.sender_id === user?.id;
          const older = messages[index + 1];
          const newer = messages[index - 1];
          const newDay = !older || dayKey(older.created_at) !== dayKey(m.created_at);
          const firstOfRun = newDay || older?.sender_id !== m.sender_id;
          const lastOfRun = !newer || newer.sender_id !== m.sender_id || dayKey(newer.created_at) !== dayKey(m.created_at);
          const alert = m.message_kind === 'SOS' || m.message_kind === 'ALERT';
          const fg = mine && !alert ? t.primaryText : t.text;
          const quoteAccent = mine && !alert ? (t.scheme === 'dark' ? '#0e6954' : Brand.goldGleam) : t.brand;
          const reactions = Object.entries(m.metadata?.reactions ?? {}).filter(([, u]) => u.length);
          return (
            <View style={{ marginTop: firstOfRun ? space.sm : 0 }}>
              {newDay ? (
                <View style={[styles.day, { backgroundColor: t.surfaceAlt }]}>
                  <Txt variant="caption" tone="muted" style={{ fontWeight: '600' }}>
                    {dayLabel(m.created_at)}
                  </Txt>
                </View>
              ) : null}
              <View style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
                {firstOfRun && !mine && !isDm ? (
                  <Txt variant="caption" tone="faint" style={{ marginLeft: 6, marginBottom: 2 }}>
                    {m.sender_name}
                  </Txt>
                ) : null}
                <Pressable
                  onLongPress={() => !m.id.startsWith('local-') && setMenuFor(m)}
                  onPress={() => m._status === 'failed' && deliver(m, m.metadata?.attachments)}
                  delayLongPress={250}
                  accessibilityHint={m._status === 'failed' ? 'Not sent. Tap to retry.' : 'Long press for reply, copy and reactions'}
                  style={[
                    styles.bubble,
                    mine ? { backgroundColor: t.primary } : { backgroundColor: t.surfaceAlt },
                    lastOfRun && (mine ? { borderBottomRightRadius: 6 } : { borderBottomLeftRadius: 6 }),
                    alert && {
                      backgroundColor: `${t.danger}22`,
                      borderColor: t.danger,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}>
                  {m.metadata?.replyTo ? (
                    <View
                      style={[
                        styles.quote,
                        {
                          borderLeftColor: quoteAccent,
                          backgroundColor: mine && !alert ? `${t.primaryText}1f` : `${t.text}0d`,
                        },
                      ]}>
                      <Txt variant="caption" style={{ color: quoteAccent, fontWeight: '700' }} numberOfLines={1}>
                        {m.metadata.replyTo.senderName}
                      </Txt>
                      <Txt variant="caption" style={{ color: fg }} numberOfLines={2}>
                        {m.metadata.replyTo.excerpt}
                      </Txt>
                    </View>
                  ) : null}
                  {(m.metadata?.attachments ?? []).map((a) =>
                    isVoiceNote(a) ? (
                      <VoiceNote key={a.id} attachment={a} color={fg} accent={quoteAccent} fallbackSeconds={voiceSeconds(m.body)} />
                    ) : (
                      <Pressable key={a.id} onPress={() => openAttachment(a)} accessibilityRole="link" style={styles.file}>
                        <Icon name="doc" size={16} color={fg} />
                        <Txt
                          variant="caption"
                          style={{
                            color: fg,
                            fontWeight: '600',
                            flexShrink: 1,
                          }}
                          numberOfLines={1}>
                          {a.name}
                        </Txt>
                      </Pressable>
                    ),
                  )}
                  {m.metadata?.attachments?.some(isVoiceNote) && VOICE_BODY.test(m.body) ? null : (
                    <Txt style={{ color: fg }} selectable>
                      {m.body}
                    </Txt>
                  )}
                  <View style={styles.meta}>
                    <Txt
                      variant="caption"
                      style={{
                        fontSize: 11,
                        color: mine && !alert ? `${t.primaryText}aa` : t.textFaint,
                      }}>
                      {timeOf(m.created_at)}
                    </Txt>
                    {mine ? status(m) : null}
                  </View>
                </Pressable>
                {m._status === 'failed' ? (
                  <Txt variant="caption" tone="danger" style={{ marginTop: 2 }}>
                    Not sent · tap to retry
                  </Txt>
                ) : null}
                {reactions.length ? (
                  <View style={[styles.reactions, { backgroundColor: t.surface, borderColor: t.border }]}>
                    {reactions.map(([e, u]) => (
                      <Pressable key={e} onPress={() => react(m, e)} hitSlop={4}>
                        <Txt
                          variant="caption"
                          style={{
                            fontWeight: u.includes(user?.id ?? '') ? '800' : '500',
                          }}>
                          {e}
                          {u.length > 1 ? ` ${u.length}` : ''}
                        </Txt>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          );
        }}
      />
      )}
      {typingNames.length ? (
        <View style={styles.typingWrap} accessibilityLiveRegion="polite">
          <View style={[styles.bubble, styles.typing, { backgroundColor: t.surfaceAlt }]}>
            <Txt variant="caption" tone="muted" style={{ fontStyle: 'italic' }}>
              {isDm ? 'typing…' : `${typingNames.slice(0, 2).join(', ')}${typingNames.length > 2 ? ' and others' : ''} ${typingNames.length > 1 ? 'are' : 'is'} typing…`}
            </Txt>
          </View>
        </View>
      ) : null}
      {replyTo ? (
        <View style={[styles.replyBar, { backgroundColor: t.surface, borderTopColor: t.border }]}>
          <View
            style={[
              styles.quote,
              {
                flex: 1,
                borderLeftColor: t.brand,
                backgroundColor: t.surfaceAlt,
              },
            ]}>
            <Txt variant="caption" style={{ color: t.brand, fontWeight: '700' }}>
              Replying to {replyTo.sender_name}
            </Txt>
            <Txt variant="caption" tone="muted" numberOfLines={1}>
              {replyTo.body}
            </Txt>
          </View>
          <Pressable onPress={() => setReplyTo(null)} hitSlop={10} accessibilityLabel="Cancel reply">
            <Icon name="close" size={16} color={t.textMuted} />
          </Pressable>
        </View>
      ) : null}
      <View
        style={[
          styles.composer,
          {
            borderTopColor: t.border,
            backgroundColor: t.surface,
            paddingBottom: Math.max(insets.bottom, space.sm),
          },
        ]}>
        {recording ? (
          <>
            <Pressable onPress={() => stopRecording(false)} hitSlop={8} accessibilityLabel="Discard voice message" style={{ paddingBottom: 9 }}>
              <Icon name="trash" size={22} color={t.danger} />
            </Pressable>
            <View style={[styles.input, styles.recBar, { backgroundColor: t.surfaceAlt }]} accessibilityLiveRegion="polite">
              <View style={[styles.recDot, { backgroundColor: t.danger }]} />
              <Txt variant="bodyStrong">{fmtDuration(rec.durationMillis / 1000)}</Txt>
              <Txt variant="caption" tone="muted">
                Recording…
              </Txt>
            </View>
            <Pressable onPress={() => stopRecording(true)} accessibilityLabel="Send voice message" hitSlop={8}>
              <Icon name="send" size={32} color={t.primary} />
            </Pressable>
          </>
        ) : (
          <>
            <Pressable onPress={attach} disabled={uploading} hitSlop={8} accessibilityLabel="Attach a file" style={{ paddingBottom: 9 }}>
              <Icon name="paperclip" size={22} color={uploading ? t.textFaint : t.textMuted} />
            </Pressable>
            <TextInput
              value={text}
              onChangeText={onChangeText}
              placeholder={uploading ? 'Uploading…' : 'Message'}
              placeholderTextColor={t.textFaint}
              multiline
              maxLength={4000}
              style={[
                styles.input,
                {
                  backgroundColor: t.surfaceAlt,
                  color: t.text,
                  fontFamily: fontFor(400),
                },
              ]}
            />
            {text.trim() ? (
              <Pressable onPress={send} accessibilityLabel="Send message" hitSlop={8}>
                <Icon name="send" size={32} color={t.primary} />
              </Pressable>
            ) : (
              <Pressable onPress={startRecording} disabled={uploading} accessibilityLabel="Record a voice message" hitSlop={8} style={{ paddingBottom: 6 }}>
                <Icon name="mic" size={26} color={uploading ? t.textFaint : t.primary} />
              </Pressable>
            )}
          </>
        )}
      </View>

      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={styles.scrim} onPress={() => setMenuFor(null)} accessibilityLabel="Close menu">
          <View style={[styles.menu, { backgroundColor: t.surface }]}>
            <View style={styles.emojiRow}>
              {REACTIONS.map((e) => (
                <Pressable key={e} onPress={() => menuFor && react(menuFor, e)} accessibilityLabel={`React ${e}`} style={[styles.emoji, { backgroundColor: t.surfaceAlt }]}>
                  <Txt style={{ fontSize: 22 }}>{e}</Txt>
                </Pressable>
              ))}
            </View>
            {[
              {
                icon: 'reply' as const,
                label: 'Reply',
                run: () => setReplyTo(menuFor),
              },
              {
                icon: 'copy' as const,
                label: 'Copy',
                run: () => {
                  if (menuFor) void Clipboard.setStringAsync(menuFor.body).then(() => success());
                },
              },
            ].map((a) => (
              <Pressable
                key={a.label}
                onPress={() => {
                  a.run();
                  setMenuFor(null);
                }}
                style={[styles.menuRow, { borderTopColor: t.border }]}
                accessibilityRole="button">
                <Icon name={a.icon} size={18} color={t.text} />
                <Txt variant="bodyStrong">{a.label}</Txt>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  headerActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: space.xl,
  },
  typingWrap: {
    paddingHorizontal: space.lg,
    paddingBottom: space.xs,
  },
  bubble: {
    maxWidth: '82%',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    gap: 4,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-end',
  },
  day: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pill,
    marginVertical: space.sm,
  },
  quote: {
    borderLeftWidth: 3,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  reactions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: -4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 16,
  },
  callBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  callLog: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', maxWidth: '92%', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, marginVertical: space.sm },
  typing: { alignSelf: 'flex-start' },
  recBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  recDot: { width: 10, height: 10, borderRadius: 5 },
  scrim: {
    flex: 1,
    backgroundColor: '#0008',
    justifyContent: 'center',
    padding: space.xl,
  },
  menu: { borderRadius: radius.xl, overflow: 'hidden' },
  emojiRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    padding: space.md,
  },
  emoji: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
