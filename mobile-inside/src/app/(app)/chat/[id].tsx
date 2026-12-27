import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import { Icon } from '@/components/icon';
import { Avatar, HeaderButton, Loading, tap } from '@/components/ui';
import { api, apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { startTeamCall } from '@/lib/calls/actions';
import { getActiveApiBaseUrl } from '@/lib/config';
import { clock } from '@/lib/format';
import { useLive } from '@/lib/live';
import { Brand, font, radius, space } from '@/lib/theme';
import type { ChatMessage, ChatThread, DirectoryContact } from '@/lib/types';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '🔥', '✅'];

const QUICK_MORTGAGE_CARDS = [
  {
    label: '📊 3-Bank Rate Quote Summary',
    body: '📊 *3-Bank UAE Mortgage Rate Summary*\n• Fixed 3Y from 3.89% – 4.19% p.a.\n• CBUAE 0% Client Broker Fee Policy\n• Ready for Pre-Approval submission upon KYC upload.',
  },
  {
    label: '📋 Mandatory KYC & Income Checklist',
    body: '📋 *Required Mortgage Login Documents*\n1. Passport + Emirates ID + UAE Visa\n2. Latest Salary Certificate\n3. Last 6 Months Bank Statements & Payslips\n4. Property MOU (Form F) / Title Deed',
  },
  {
    label: '✅ Milestone: Bank Login / AIP Update',
    body: '✅ *Pipeline Milestone Update*\nApplication package verified and logged with the bank underwriting desk. We will share the lender portal reference shortly.',
  },
];

function formatFileSize(bytes?: number | null): string {
  const n = Number(bytes || 0);
  if (n <= 0) return 'Document';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function dayBucket(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toDateString();
}

function formatDayPill(iso?: string): string {
  if (!iso) return 'Today';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Today';
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ChatThreadScreen() {
  const insets = useSafeAreaInsets();
  const { id, title: titleParam } = useLocalSearchParams<{ id: string; title?: string }>();
  const tid = Number(id);
  const { boot, refreshBoot } = useAuth();
  const me = boot?.user.id ?? 0;
  const isExternalUser = Boolean(boot?.isExternal || boot?.user.party_id);

  const [thread, setThread] = useState<ChatThread | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [menuMsg, setMenuMsg] = useState<ChatMessage | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardTargets, setForwardTargets] = useState<ChatThread[]>([]);
  const [forwardPicked, setForwardPicked] = useState<number[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [directoryPool, setDirectoryPool] = useState<DirectoryContact[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const typingResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentAt = useRef(0);

  const markRead = useCallback(async () => {
    try {
      await apiPost(`/api/chat/threads/${tid}/read`, {});
    } catch {
      /* ignore */
    }
  }, [tid]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ ok?: boolean; thread?: ChatThread | null; messages: ChatMessage[] }>(
        `/api/chat/threads/${tid}/messages`,
      );
      setMsgs(r.messages ?? []);
      if (r.thread) setThread(r.thread);
      void markRead();
      void apiPost('/api/notifications/read-all', {})
        .then(() => refreshBoot().catch(() => {}))
        .catch(() => {});
    } catch (e) {
      Alert.alert('Could not load messages', errorText(e));
    }
  }, [tid, markRead, refreshBoot]);

  useEffect(() => {
    void Promise.resolve().then(load);
    BwLive.setActiveThread(tid);
    return () => {
      BwLive.setActiveThread(null);
      if (typingResetTimer.current) clearTimeout(typingResetTimer.current);
    };
  }, [tid, load]);

  useLive((e) => {
    if (e.event !== 'chat') return;
    const eventTid = Number(e.data?.threadId ?? e.data?.thread_id ?? 0);
    if (eventTid !== tid) return;

    if (e.data?.type === 'typing' && Number(e.data.userId) !== Number(me)) {
      if (e.data.isTyping) {
        setTypingUser(String(e.data.userName || 'Colleague'));
        if (typingResetTimer.current) clearTimeout(typingResetTimer.current);
        typingResetTimer.current = setTimeout(() => setTypingUser(null), 5_000);
      } else {
        setTypingUser(null);
      }
      return;
    }

    setTypingUser(null);
    void load();
  });

  const handleTextChange = (val: string) => {
    setText(val);
    const now = Date.now();
    if (val.trim() && now - lastTypingSentAt.current > 3_000) {
      lastTypingSentAt.current = now;
      void apiPost(`/api/chat/threads/${tid}/typing`, { isTyping: true }).catch(() => {});
    }
  };

  const send = async (overrideBody?: string) => {
    const bodyText = (overrideBody ?? text).trim();
    if (!bodyText || sending) return;
    setSending(true);
    tap();
    try {
      if (editingMsg && !overrideBody) {
        await api(`/api/chat/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: { body: bodyText },
        });
        setEditingMsg(null);
        setText('');
      } else {
        await apiPost(`/api/chat/threads/${tid}/messages`, {
          body: bodyText,
          ...(replyTo ? { reply_to_id: replyTo.id } : {}),
        });
        if (!overrideBody) setText('');
        setReplyTo(null);
      }
      setAttachOpen(false);
      await load();
    } catch (e) {
      Alert.alert('Message not sent', errorText(e));
    } finally {
      setSending(false);
    }
  };

  const pickWebFileAndUpload = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setSending(true);
      try {
        const b64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });
        await apiPost(`/api/chat/threads/${tid}/messages`, {
          body: text.trim() || undefined,
          file_name: file.name,
          file_mime: file.type || 'application/octet-stream',
          attachment_base64: b64,
          ...(replyTo ? { reply_to_id: replyTo.id } : {}),
        });
        setText('');
        setReplyTo(null);
        setAttachOpen(false);
        await load();
      } catch (err) {
        Alert.alert('Upload failed', errorText(err));
      } finally {
        setSending(false);
      }
    };
    input.click();
  };

  const react = async (messageId: number, emoji: string) => {
    tap();
    setMenuMsg(null);
    try {
      await apiPost(`/api/chat/messages/${messageId}/react`, { emoji });
      await load();
    } catch {
      /* ignore */
    }
  };

  const deleteForEveryone = (m: ChatMessage) => {
    setMenuMsg(null);
    Alert.alert('Delete message?', 'This message will be deleted for everyone in this chat.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete for Everyone',
        style: 'destructive',
        onPress: () => {
          void api(`/api/chat/messages/${m.id}`, { method: 'DELETE' })
            .then(() => load())
            .catch((err) => Alert.alert('Could not delete', errorText(err)));
        },
      },
    ]);
  };

  const openForwardSheet = async (m: ChatMessage) => {
    setMenuMsg(m);
    setForwardPicked([]);
    setForwardOpen(true);
    try {
      const res = await api<{ threads: ChatThread[] }>('/api/chat/threads');
      setForwardTargets((res.threads ?? []).filter((th) => Number(th.id) !== tid && !th.archived));
    } catch {
      setForwardTargets([]);
    }
  };

  const confirmForward = async () => {
    if (!menuMsg || forwardPicked.length === 0) return;
    setSending(true);
    try {
      await apiPost(`/api/chat/messages/${menuMsg.id}/forward`, {
        threadIds: forwardPicked,
      });
      setForwardOpen(false);
      setMenuMsg(null);
      Alert.alert('Forwarded', `Message forwarded to ${forwardPicked.length} chat(s).`);
    } catch (err) {
      Alert.alert('Forward failed', errorText(err));
    } finally {
      setSending(false);
    }
  };

  const openInfoModal = async () => {
    tap();
    setInfoOpen(true);
    if (!isExternalUser && thread?.kind !== 'dm') {
      try {
        const d = await api<{ members: DirectoryContact[] }>('/api/chat/directory');
        setDirectoryPool(d.members ?? []);
      } catch {
        /* ignore */
      }
    }
  };

  const toggleThreadPref = async (key: 'pinned' | 'muted' | 'archived') => {
    if (!thread) return;
    const nextVal = !Boolean(thread[key]);
    try {
      await api(`/api/chat/threads/${tid}/prefs`, {
        method: 'PATCH',
        body: { [key]: nextVal },
      });
      setThread((prev) => (prev ? { ...prev, [key]: nextVal } : prev));
    } catch (err) {
      Alert.alert('Could not update', errorText(err));
    }
  };

  const addMemberToGroup = async (userId: number) => {
    try {
      const res = await apiPost<{ thread?: ChatThread }>(`/api/chat/threads/${tid}/members`, {
        action: 'add',
        userIds: [userId],
      });
      if (res.thread) setThread(res.thread);
    } catch (err) {
      Alert.alert('Could not add participant', errorText(err));
    }
  };

  const title = thread?.display_title || thread?.title || titleParam || 'Team Chat';
  const isExtThread = Boolean(thread?.is_external_thread);
  const subtitle = typingUser
    ? `${typingUser} is typing…`
    : thread?.kind === 'dm'
      ? thread.peer?.is_external || thread.peer?.isExternal
        ? `External · ${thread.peer.company_name || thread.peer.companyName || thread.peer.designation || 'Partner'}`
        : thread.peer?.online
          ? `online · ${thread.peer.designation || 'Betterway Staff'}`
          : thread.peer?.designation || 'Betterway Staff'
      : `${thread?.member_count ?? thread?.members?.length ?? 2} participants${isExtThread ? ' · Internal + External' : ''}`;

  const visibleData = useMemo(() => {
    const raw = [...(msgs ?? [])];
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? raw.filter((m) => !m.deleted && `${m.body} ${m.sender_name ?? ''} ${m.attachment?.file_name ?? ''}`.toLowerCase().includes(q))
      : raw;
    return filtered.reverse();
  }, [msgs, searchQuery]);

  const openAttachment = (url?: string | null) => {
    if (!url) return;
    const full = url.startsWith('http') ? url : `${getActiveApiBaseUrl()}${url}`;
    void Linking.openURL(full).catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#EAE6DD' }}>
      {/* Authentic WhatsApp Top Bar */}
      <View style={[styles.waHeader, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={10}
          onPress={() => {
            tap();
            router.back();
          }}
          style={styles.backBtn}>
          <Icon name="back" size={20} color="#070E1A" />
        </Pressable>

        <Pressable onPress={() => void openInfoModal()} style={styles.headerProfile}>
          <Avatar
            name={title}
            userId={thread?.kind === 'dm' ? (thread.peer?.userId ?? thread.peer?.id) : null}
            size={40}
            online={thread?.kind === 'dm' ? Boolean(thread.peer?.online) : false}
            tone={isExtThread ? '#8A6B1F' : thread?.kind === 'group' ? Brand.midnight : '#0E6954'}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text numberOfLines={1} style={styles.headerTitle}>
                {title}
              </Text>
              {isExtThread ? (
                <View style={styles.extTag}>
                  <Text style={styles.extTagText}>EXT</Text>
                </View>
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.headerSub,
                typingUser ? { color: '#0E6954', fontFamily: font.bold } : null,
              ]}>
              {subtitle}
            </Text>
          </View>
        </Pressable>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          <HeaderButton
            icon="search"
            label="Search in chat"
            onPress={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setSearchQuery('');
            }}
          />
          <HeaderButton
            icon="call"
            label={`Voice call ${title}`}
            onPress={() => void startTeamCall({ threadId: tid, title }, false)}
          />
          <HeaderButton
            icon="video"
            label={`Video call ${title}`}
            onPress={() => void startTeamCall({ threadId: tid, title }, true)}
          />
        </View>
      </View>

      {searchOpen ? (
        <View style={styles.inChatSearch}>
          <Icon name="search" size={16} color="#64748B" />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search messages in this chat…"
            placeholderTextColor="#94A3B8"
            autoFocus
            style={styles.inChatSearchInput}
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <Icon name="close" size={16} color="#64748B" />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {msgs === null ? (
          <Loading />
        ) : (
          <FlatList
            inverted
            data={visibleData}
            keyExtractor={(m) => String(m.id)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 6 }}
            ListFooterComponent={
              <View style={styles.securityPill}>
                <Text style={styles.securityPillText}>
                  🔒 {isExtThread ? 'Only the people in this conversation can read it' : 'Only the people in this conversation can read it'}
                </Text>
              </View>
            }
            renderItem={({ item: m, index }) => {
              const older = visibleData[index + 1];
              const showDateDivider = dayBucket(m.created_at) !== dayBucket(older?.created_at);

              const datePill = showDateDivider ? (
                <View style={styles.datePill}>
                  <Text style={styles.datePillText}>{formatDayPill(m.created_at)}</Text>
                </View>
              ) : null;

              if (m.kind === 'system') {
                return (
                  <View>
                    {datePill}
                    <View style={styles.systemPill}>
                      <Text style={styles.systemPillText}>{m.body}</Text>
                    </View>
                  </View>
                );
              }

              const mine = Number(m.user_id) === Number(me);
              const sender = m.sender_name || m.name || 'Colleague';
              const showSender = !mine && (thread?.kind !== 'dm' || m.sender_is_external) && older?.user_id !== m.user_id;
              const reactions = m.reactions ?? [];

              return (
                <View>
                  {datePill}
                  <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '84%', marginBottom: reactions.length ? 12 : 2 }}>
                    <Pressable
                      onLongPress={() => {
                        if (!m.deleted) {
                          tap();
                          setMenuMsg(m);
                        }
                      }}
                      onPress={() => {
                        if (!m.deleted && m.attachment?.url) {
                          openAttachment(m.attachment.url);
                        }
                      }}
                      style={[
                        styles.bubble,
                        mine ? styles.bubbleOut : styles.bubbleIn,
                        m.deleted ? { opacity: 0.78 } : null,
                      ]}>
                      {showSender ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                          <Text
                            style={[
                              styles.senderName,
                              { color: m.sender_is_external ? '#8A6B1F' : '#0E6954' },
                            ]}>
                            {sender}
                          </Text>
                          {m.sender_is_external ? (
                            <Text style={styles.senderExtBadge}>
                              EXTERNAL{m.sender_company_name ? ` · ${m.sender_company_name}` : ''}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}

                      {m.forwarded && !m.deleted ? (
                        <Text style={styles.forwardedLabel}>↪ Forwarded</Text>
                      ) : null}

                      {m.reply_to && !m.deleted ? (
                        <View style={styles.quoteCard}>
                          <Text style={styles.quoteAuthor} numberOfLines={1}>
                            {m.reply_to.sender_name}
                          </Text>
                          <Text style={styles.quoteBody} numberOfLines={2}>
                            {m.reply_to.body || m.reply_to.file_name || 'Attachment'}
                          </Text>
                        </View>
                      ) : null}

                      {m.attachment && !m.deleted ? (
                        <Pressable
                          onPress={() => openAttachment(m.attachment?.url)}
                          style={styles.attachmentCard}>
                          <View style={styles.attachmentIcon}>
                            <Icon name="doc" size={18} color="#0E6954" />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={styles.attachmentTitle}>
                              {m.attachment.file_name}
                            </Text>
                            <Text style={styles.attachmentSub}>
                              {formatFileSize(m.attachment.file_size)} · Tap to open
                            </Text>
                          </View>
                          <Icon name="download" size={18} color="#0E6954" />
                        </Pressable>
                      ) : null}

                      {m.deleted ? (
                        <Text style={styles.deletedText}>🚫 This message was deleted</Text>
                      ) : m.body ? (
                        <Text style={styles.messageText}>{m.body}</Text>
                      ) : null}

                      <View style={styles.metaRow}>
                        {m.edited_at && !m.deleted ? (
                          <Text style={styles.editedText}>edited</Text>
                        ) : null}
                        <Text style={styles.timeText}>{clock(m.created_at)}</Text>
                        {mine && !m.deleted ? (
                          <Text
                            style={[
                              styles.tickText,
                              m.delivery_status === 'read'
                                ? { color: '#0284C7' }
                                : { color: '#64748B' },
                            ]}>
                            {m.delivery_status === 'sent' ? '✓' : '✓✓'}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>

                    {reactions.length > 0 ? (
                      <View
                        style={[
                          styles.reactionRow,
                          mine ? { alignSelf: 'flex-end' } : { alignSelf: 'flex-start' },
                        ]}>
                        {reactions.map((rx) => (
                          <Pressable
                            key={rx.emoji}
                            onPress={() => void react(m.id, rx.emoji)}
                            style={[
                              styles.reactionPill,
                              rx.reactedByMe && { borderColor: '#0E6954', backgroundColor: '#E6F5F0' },
                            ]}>
                            <Text style={styles.reactionText}>
                              {rx.emoji} {rx.count > 1 ? rx.count : ''}
                            </Text>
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

        {/* Quoted Reply or Edit Banner */}
        {replyTo || editingMsg ? (
          <View style={styles.replyBanner}>
            <View
              style={{
                flex: 1,
                borderLeftWidth: 3,
                borderLeftColor: editingMsg ? Brand.gold : '#0E6954',
                paddingLeft: 10,
              }}>
              <Text style={styles.replyBannerTitle}>
                {editingMsg
                  ? 'Editing message'
                  : `Replying to ${replyTo?.sender_name || 'colleague'}`}
              </Text>
              <Text numberOfLines={1} style={styles.replyBannerSub}>
                {(editingMsg ?? replyTo)?.body || 'Attachment'}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Cancel"
              onPress={() => {
                setReplyTo(null);
                if (editingMsg) {
                  setEditingMsg(null);
                  setText('');
                }
              }}
              hitSlop={10}>
              <Icon name="close" size={18} color="#64748B" />
            </Pressable>
          </View>
        ) : null}

        {/* Attachment & Quick Mortgage Templates Drawer */}
        {attachOpen ? (
          <View style={styles.attachSheet}>
            <Text style={styles.attachTitle}>SHARE IN CHAT</Text>
            {Platform.OS === 'web' ? (
              <Pressable onPress={pickWebFileAndUpload} style={styles.attachOption}>
                <Icon name="paperclip" size={18} color="#0E6954" />
                <Text style={styles.attachOptionText}>Upload Document, PDF or Image</Text>
              </Pressable>
            ) : null}
            {QUICK_MORTGAGE_CARDS.map((card, i) => (
              <Pressable key={i} onPress={() => void send(card.body)} style={styles.attachOption}>
                <Icon name="doc" size={17} color="#0E6954" />
                <Text style={styles.attachOptionText}>{card.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* WhatsApp Bottom Composer */}
        <View
          style={[
            styles.composerBar,
            { paddingBottom: Math.max(insets.bottom, space.sm) },
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attachments and quick cards"
            onPress={() => {
              tap();
              setAttachOpen((v) => !v);
            }}
            style={styles.plusBtn}>
            <Icon name={attachOpen ? 'close' : 'plus'} size={20} color="#0E6954" />
          </Pressable>

          <TextInput
            value={text}
            onChangeText={handleTextChange}
            placeholder={isExtThread ? 'Message external partner chat…' : 'Message…'}
            placeholderTextColor="#737D8C"
            multiline
            style={styles.composerInput}
          />

          <Pressable
            accessibilityLabel="Send"
            disabled={!text.trim() || sending}
            onPress={() => void send()}
            style={({ pressed }) => [
              styles.sendBtn,
              (!text.trim() || sending) && { opacity: 0.45 },
              pressed && { opacity: 0.82 },
            ]}>
            <Icon name={editingMsg ? 'check' : 'send'} size={21} color="#FFFFFF" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* WhatsApp Message Reaction & Context Menu Modal */}
      <Modal
        visible={Boolean(menuMsg) && !forwardOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuMsg(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setMenuMsg(null)}>
          <Pressable style={styles.contextCard} onPress={() => {}}>
            <View style={styles.emojiBar}>
              {QUICK_REACTIONS.map((em) => (
                <Pressable
                  key={em}
                  onPress={() => menuMsg && void react(menuMsg.id, em)}
                  style={styles.emojiBtn}>
                  <Text style={{ fontSize: 23 }}>{em}</Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              style={styles.actionRow}
              onPress={() => {
                if (menuMsg) setReplyTo(menuMsg);
                setMenuMsg(null);
              }}>
              <Icon name="reply" size={18} color="#070E1A" />
              <Text style={styles.actionRowText}>Reply</Text>
            </Pressable>

            <Pressable
              style={styles.actionRow}
              onPress={() => menuMsg && void openForwardSheet(menuMsg)}>
              <Icon name="arrow" size={18} color="#070E1A" />
              <Text style={styles.actionRowText}>Forward to Chat…</Text>
            </Pressable>

            <Pressable
              style={styles.actionRow}
              onPress={() => {
                if (menuMsg?.body) void Clipboard.setStringAsync(menuMsg.body);
                setMenuMsg(null);
              }}>
              <Icon name="copy" size={18} color="#070E1A" />
              <Text style={styles.actionRowText}>Copy Text</Text>
            </Pressable>

            {menuMsg && Number(menuMsg.user_id) === Number(me) ? (
              <Pressable
                style={styles.actionRow}
                onPress={() => {
                  setEditingMsg(menuMsg);
                  setText(menuMsg.body || '');
                  setReplyTo(null);
                  setMenuMsg(null);
                }}>
                <Icon name="edit" size={18} color="#070E1A" />
                <Text style={styles.actionRowText}>Edit Message</Text>
              </Pressable>
            ) : null}

            {menuMsg && (Number(menuMsg.user_id) === Number(me) || boot?.isOwner) ? (
              <Pressable
                style={styles.actionRow}
                onPress={() => menuMsg && deleteForEveryone(menuMsg)}>
                <Icon name="trash" size={18} color="#DC2626" />
                <Text style={[styles.actionRowText, { color: '#DC2626' }]}>
                  Delete for Everyone
                </Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Forward Message Destination Picker Modal */}
      <Modal
        visible={forwardOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setForwardOpen(false);
          setMenuMsg(null);
        }}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.contextCard, { maxHeight: '75%' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={styles.modalTitle}>Forward Message To…</Text>
              <Pressable
                onPress={() => {
                  setForwardOpen(false);
                  setMenuMsg(null);
                }}>
                <Icon name="close" size={20} color="#64748B" />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 320 }}>
              {forwardTargets.map((ft) => {
                const picked = forwardPicked.includes(ft.id);
                const label = ft.display_title || ft.title;
                return (
                  <Pressable
                    key={ft.id}
                    onPress={() =>
                      setForwardPicked((prev) =>
                        prev.includes(ft.id) ? prev.filter((x) => x !== ft.id) : [...prev, ft.id],
                      )
                    }
                    style={styles.actionRow}>
                    <Avatar name={label} userId={ft.kind === 'dm' ? (ft.peer?.userId ?? ft.peer?.id) : null} size={36} tone={ft.is_external_thread ? '#8A6B1F' : '#0E6954'} />
                    <Text style={[styles.actionRowText, { flex: 1 }]} numberOfLines={1}>
                      {label}
                    </Text>
                    <Icon
                      name={picked ? 'checkCircle' : 'circle'}
                      size={20}
                      color={picked ? '#0E6954' : '#CBD5E1'}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable
              disabled={forwardPicked.length === 0 || sending}
              onPress={() => void confirmForward()}
              style={[
                styles.forwardBtn,
                (forwardPicked.length === 0 || sending) && { opacity: 0.45 },
              ]}>
              <Text style={styles.forwardBtnText}>
                {sending ? 'Forwarding…' : `Forward (${forwardPicked.length})`}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Thread Info & Internal/External Participants Modal */}
      <Modal visible={infoOpen} transparent animationType="slide" onRequestClose={() => setInfoOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.contextCard, { maxHeight: '82%' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.modalTitle}>{title}</Text>
              <Pressable onPress={() => setInfoOpen(false)}>
                <Icon name="close" size={20} color="#64748B" />
              </Pressable>
            </View>
            <Text style={{ fontFamily: font.regular, fontSize: 13, color: '#64748B', marginBottom: 12 }}>
              {subtitle}
            </Text>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <Pressable onPress={() => void toggleThreadPref('pinned')} style={styles.prefPill}>
                <Icon name="pin" size={14} color="#0E6954" />
                <Text style={styles.prefPillText}>{thread?.pinned ? 'Unpin' : 'Pin'}</Text>
              </Pressable>
              <Pressable onPress={() => void toggleThreadPref('muted')} style={styles.prefPill}>
                <Icon name="bellOff" size={14} color="#0E6954" />
                <Text style={styles.prefPillText}>{thread?.muted ? 'Unmute' : 'Mute'}</Text>
              </Pressable>
              <Pressable onPress={() => void toggleThreadPref('archived')} style={styles.prefPill}>
                <Icon name="inbox" size={14} color="#0E6954" />
                <Text style={styles.prefPillText}>{thread?.archived ? 'Unarchive' : 'Archive'}</Text>
              </Pressable>
            </View>

            <Text style={styles.attachTitle}>
              PARTICIPANTS ({thread?.members?.length ?? 0})
            </Text>
            <ScrollView style={{ maxHeight: 300 }}>
              {(thread?.members ?? []).map((m) => {
                const ext = Boolean(m.is_external || m.isExternal);
                return (
                  <View key={m.id} style={styles.memberRow}>
                    <Avatar name={m.name} userId={ext ? null : (m.userId ?? m.user_id ?? m.id)} size={36} online={m.online} tone={ext ? '#8A6B1F' : '#0E6954'} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: font.bold, fontSize: 14, color: '#070E1A' }}>
                        {m.name}
                      </Text>
                      <Text style={{ fontFamily: font.regular, fontSize: 12, color: '#64748B' }}>
                        {m.designation || 'Member'}
                        {ext ? ' · EXTERNAL' : ' · INTERNAL'}
                      </Text>
                    </View>
                  </View>
                );
              })}

              {!isExternalUser && thread?.kind !== 'dm' && directoryPool.length > 0 ? (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.attachTitle}>+ ADD INTERNAL OR EXTERNAL COLLEAGUE</Text>
                  {directoryPool
                    .filter(
                      (c) =>
                        c.userId &&
                        !(thread?.members ?? []).some((m) => Number(m.id) === Number(c.userId)),
                    )
                    .slice(0, 12)
                    .map((c) => (
                      <Pressable
                        key={`add-${c.id}`}
                        onPress={() => c.userId && void addMemberToGroup(c.userId)}
                        style={styles.memberRow}>
                        <Avatar name={c.name} userId={c.isExternal ? null : c.userId} size={32} tone={c.isExternal ? '#8A6B1F' : '#0E6954'} />
                        <Text style={{ flex: 1, fontFamily: font.medium, fontSize: 13.5, color: '#070E1A' }}>
                          {c.name} ({c.isExternal ? 'External' : 'Internal'})
                        </Text>
                        <Icon name="plus" size={18} color="#0E6954" />
                      </Pressable>
                    ))}
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  waHeader: {
    backgroundColor: '#FFFFFF',
    paddingBottom: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8E5',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F7F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerProfile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  headerTitle: {
    fontFamily: font.bold,
    fontSize: 16.5,
    color: '#070E1A',
    flexShrink: 1,
  },
  headerSub: {
    fontFamily: font.medium,
    fontSize: 12,
    color: '#64748B',
  },
  extTag: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
    backgroundColor: '#FAF3E1',
    borderWidth: 1,
    borderColor: '#E8D08C',
  },
  extTagText: {
    fontFamily: font.bold,
    fontSize: 9,
    color: '#8A6B1F',
  },
  inChatSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8E5',
  },
  inChatSearchInput: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 14,
    color: '#070E1A',
    paddingVertical: 4,
  },
  securityPill: {
    alignSelf: 'center',
    backgroundColor: '#FEF9C3',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginVertical: 8,
    maxWidth: '92%',
  },
  securityPillText: {
    fontFamily: font.medium,
    fontSize: 11.5,
    color: '#713F12',
    textAlign: 'center',
  },
  datePill: {
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.86)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pill,
    marginVertical: 8,
  },
  datePillText: {
    fontFamily: font.semibold,
    fontSize: 11.5,
    color: '#475569',
  },
  systemPill: {
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginVertical: 4,
  },
  systemPillText: {
    fontFamily: font.medium,
    fontSize: 12,
    color: '#475569',
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  bubbleOut: {
    backgroundColor: '#D9FDD3',
    borderTopRightRadius: 4,
  },
  bubbleIn: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 4,
  },
  senderName: {
    fontFamily: font.bold,
    fontSize: 12.5,
  },
  senderExtBadge: {
    fontFamily: font.bold,
    fontSize: 9.5,
    color: '#8A6B1F',
    backgroundColor: '#FAF3E1',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  forwardedLabel: {
    fontFamily: font.medium,
    fontStyle: 'italic',
    fontSize: 11.5,
    color: '#64748B',
    marginBottom: 2,
  },
  quoteCard: {
    backgroundColor: 'rgba(7, 14, 26, 0.05)',
    borderLeftWidth: 3.5,
    borderLeftColor: '#0E6954',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginBottom: 5,
  },
  quoteAuthor: {
    fontFamily: font.bold,
    fontSize: 11.5,
    color: '#0E6954',
  },
  quoteBody: {
    fontFamily: font.regular,
    fontSize: 12.5,
    color: '#475569',
  },
  attachmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(14, 105, 84, 0.08)',
    borderRadius: 12,
    padding: 9,
    marginBottom: 4,
  },
  attachmentIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentTitle: {
    fontFamily: font.semibold,
    fontSize: 13.5,
    color: '#070E1A',
  },
  attachmentSub: {
    fontFamily: font.regular,
    fontSize: 11.5,
    color: '#526071',
  },
  messageText: {
    fontFamily: font.regular,
    fontSize: 15.5,
    lineHeight: 21.5,
    color: '#070E1A',
  },
  deletedText: {
    fontFamily: font.regular,
    fontStyle: 'italic',
    fontSize: 14.5,
    color: '#64748B',
  },
  metaRow: {
    flexDirection: 'row',
    alignSelf: 'flex-end',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  editedText: {
    fontFamily: font.regular,
    fontStyle: 'italic',
    fontSize: 10.5,
    color: '#64748B',
  },
  timeText: {
    fontFamily: font.medium,
    fontSize: 11,
    color: '#526071',
  },
  tickText: {
    fontFamily: font.bold,
    fontSize: 12,
  },
  reactionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: -6,
    paddingHorizontal: 6,
  },
  reactionPill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#DCE5E1',
    shadowColor: '#070E1A',
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  reactionText: {
    fontSize: 12,
    fontFamily: font.semibold,
    color: '#070E1A',
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8E5',
    gap: 10,
  },
  replyBannerTitle: {
    fontFamily: font.bold,
    fontSize: 12.5,
    color: '#0E6954',
  },
  replyBannerSub: {
    fontFamily: font.regular,
    fontSize: 13,
    color: '#526071',
  },
  attachSheet: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8E5',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  attachTitle: {
    fontFamily: font.bold,
    fontSize: 10.5,
    color: '#0E6954',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  attachOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#F3F7F5',
  },
  attachOptionText: {
    fontFamily: font.semibold,
    fontSize: 13.5,
    color: '#070E1A',
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 8,
    backgroundColor: '#F4F1EA',
    borderTopWidth: 1,
    borderTopColor: '#DFDBD0',
  },
  plusBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D6D2C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerInput: {
    flex: 1,
    maxHeight: 132,
    minHeight: 44,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#D6D2C7',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    fontFamily: font.regular,
    fontSize: 15.5,
    color: '#070E1A',
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0E6954',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 14, 26, 0.45)',
    justifyContent: 'flex-end',
    padding: 14,
  },
  contextCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 16,
    gap: 4,
  },
  modalTitle: {
    fontFamily: font.bold,
    fontSize: 17,
    color: '#070E1A',
  },
  emojiBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 8,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F0',
  },
  emojiBtn: {
    padding: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  actionRowText: {
    fontFamily: font.semibold,
    fontSize: 15,
    color: '#070E1A',
  },
  forwardBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0E6954',
    alignItems: 'center',
    justifyContent: 'center',
  },
  forwardBtnText: {
    fontFamily: font.bold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  prefPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#F3F7F5',
  },
  prefPillText: {
    fontFamily: font.semibold,
    fontSize: 12.5,
    color: '#0E6954',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
});
