import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import { Icon } from '@/components/icon';
import { Empty, Header, HeaderButton, Loading, tap } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { clock } from '@/lib/format';
import { font, space } from '@/lib/theme';
import type { ExternalWaMessage, ExternalWaThread } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const QUICK_WA_TEMPLATES = [
  'Good day! Your 3-Bank UAE Mortgage Proposal from Betterway Mortgages is ready for review.',
  'Kindly share your Passport, Emirates ID & last 6 months bank statements to proceed with Bank Pre-Approval.',
  'Great news — your mortgage Pre-Approval (AIP) update is ready. Let us know a good time for a quick call.',
];

export default function WhatsAppThread() {
  const insets = useSafeAreaInsets();
  const { waId, name } = useLocalSearchParams<{ waId: string; name?: string }>();
  const targetKey = String(waId || '');
  const isVault = targetKey.startsWith('vault:');
  const vaultLeadId = isVault ? Number(targetKey.slice(6)) : 0;

  const threadRes = useApi<{
    ok?: boolean;
    thread: ExternalWaThread;
    messages: ExternalWaMessage[];
  }>(`/api/chat/whatsapp/${encodeURIComponent(targetKey)}`, { pollMs: 8_000 });

  const [mode, setMode] = useState<'WHATSAPP' | 'INTERNAL_NOTE'>('WHATSAPP');
  const [showTemplates, setShowTemplates] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (isVault) BwLive.acquireScreenSecure();
      return () => {
        if (isVault) BwLive.releaseScreenSecure();
      };
    }, [isVault]),
  );

  const send = async (overrideText?: string) => {
    const bodyText = (overrideText ?? text).trim();
    if (!bodyText || sending) return;
    setSending(true);
    tap();
    try {
      await apiPost(`/api/chat/whatsapp/${encodeURIComponent(targetKey)}`, {
        mode,
        contactName: name || threadRes.data?.thread?.displayName,
        body: bodyText,
      });
      if (isVault && vaultLeadId > 0 && mode === 'WHATSAPP') {
        await apiPost(`/api/crm-vault/leads/${vaultLeadId}/log`, {
          channel: 'WhatsApp',
          status: 'Queued',
          summary: bodyText.slice(0, 240),
        }).catch(() => {});
      }
      if (!overrideText) setText('');
      setShowTemplates(false);
      await threadRes.reload();
    } catch (e) {
      Alert.alert('Message not sent', errorText(e));
    } finally {
      setSending(false);
    }
  };

  const dialClient = async () => {
    tap();
    try {
      if (isVault && vaultLeadId > 0) {
        const rev = await apiPost<{ phone?: string }>(`/api/crm-vault/leads/${vaultLeadId}/reveal`, {
          reason: 'Betterway Inside Client WhatsApp Call',
        });
        if (rev.phone) {
          await apiPost('/api/pbx/call', { to: rev.phone, contactName: name || targetKey });
          Alert.alert('Cloud PBX Calling', 'Audited call initiated via Betterway Cloud PBX.');
        }
      } else {
        await apiPost('/api/pbx/call', { to: targetKey, contactName: name || targetKey });
        Alert.alert('Cloud PBX Calling', 'Outbound call logged & initiated.');
      }
    } catch (e) {
      Alert.alert('Could not initiate call', errorText(e));
    }
  };

  const messages = [...(threadRes.data?.messages ?? [])].reverse();
  const displayTitle = name || threadRes.data?.thread?.displayName || 'WhatsApp Business';

  return (
    <View style={{ flex: 1, backgroundColor: '#EAE6DD' }}>
      <Header
        title={displayTitle}
        subtitle={
          isVault
            ? 'Protected Vault WhatsApp · Persistent History'
            : `${threadRes.data?.thread?.phoneE164 || targetKey} · WhatsApp Line`
        }
        onBack={() => router.back()}
        right={<HeaderButton icon="call" label="Call client via PBX" onPress={() => void dialClient()} />}
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {threadRes.loading && !threadRes.data ? (
          <Loading />
        ) : (
          <FlatList
            inverted
            data={messages}
            keyExtractor={(m) => String(m.id)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: space.md,
              gap: 8,
              flexGrow: 1,
              justifyContent: messages.length ? 'flex-start' : 'center',
            }}
            ListFooterComponent={
              <View style={styles.e2eBanner}>
                <Text style={styles.e2eText}>
                  🔒 Betterway WhatsApp Business & Team Whisper Ledger · AED 0 Client Broker Fee Policy
                </Text>
              </View>
            }
            ListEmptyComponent={
              <Empty
                icon="chat"
                title="WhatsApp Business Conversation"
                body="Send a client WhatsApp message or leave an internal team whisper note. All history is saved permanently."
              />
            }
            renderItem={({ item: m }) => {
              const isWhisper = m.direction === 'INTERNAL' || m.channel === 'INTERNAL_NOTE';
              const isOut = m.direction === 'OUTBOUND';
              return (
                <View
                  style={[
                    styles.bubble,
                    isWhisper
                      ? styles.bubbleWhisper
                      : isOut
                        ? styles.bubbleOut
                        : styles.bubbleIn,
                  ]}>
                  {isWhisper ? (
                    <Text style={styles.whisperTag}>🔒 INTERNAL TEAM WHISPER · {m.senderName}</Text>
                  ) : !isOut ? (
                    <Text style={styles.inSender}>{m.senderName}</Text>
                  ) : null}
                  <Text style={styles.bodyText}>{m.body}</Text>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaTime}>{clock(m.createdAt)}</Text>
                    {isOut ? <Text style={styles.ticks}>✓✓</Text> : null}
                  </View>
                </View>
              );
            }}
          />
        )}

        {showTemplates ? (
          <View style={styles.tplDrawer}>
            <Text style={styles.tplHeader}>QUICK MORTGAGE WHATSAPP TEMPLATES</Text>
            {QUICK_WA_TEMPLATES.map((tpl, i) => (
              <Pressable key={i} onPress={() => void send(tpl)} style={styles.tplItem}>
                <Text style={styles.tplText}>{tpl}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View
          style={{
            paddingHorizontal: space.md,
            paddingTop: 8,
            paddingBottom: Math.max(insets.bottom, space.sm),
            backgroundColor: '#F4F1EA',
            borderTopWidth: 1,
            borderTopColor: '#DED9CE',
            gap: 8,
          }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => setMode('WHATSAPP')}
              style={[
                styles.modeChip,
                mode === 'WHATSAPP' && { backgroundColor: '#15803D', borderColor: '#15803D' },
              ]}>
              <Text style={[styles.modeChipText, mode === 'WHATSAPP' && { color: '#FFFFFF' }]}>
                WhatsApp Client
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMode('INTERNAL_NOTE')}
              style={[
                styles.modeChip,
                mode === 'INTERNAL_NOTE' && { backgroundColor: '#B45309', borderColor: '#B45309' },
              ]}>
              <Text style={[styles.modeChipText, mode === 'INTERNAL_NOTE' && { color: '#FFFFFF' }]}>
                🔒 Team Whisper Note
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setShowTemplates((v) => !v)}
              style={[styles.modeChip, { marginLeft: 'auto' }]}>
              <Text style={styles.modeChipText}>{showTemplates ? 'Hide Templates' : '⚡ Templates'}</Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={
                mode === 'INTERNAL_NOTE'
                  ? 'Internal whisper note (hidden from client)…'
                  : 'Message on WhatsApp…'
              }
              placeholderTextColor="#737D8C"
              multiline
              style={[
                styles.composerInput,
                mode === 'INTERNAL_NOTE' && { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' },
              ]}
            />
            <Pressable
              accessibilityLabel="Send"
              disabled={!text.trim() || sending}
              onPress={() => void send()}
              style={({ pressed }) => [
                styles.sendBtn,
                { backgroundColor: mode === 'INTERNAL_NOTE' ? '#B45309' : '#15803D' },
                (!text.trim() || sending) && { opacity: 0.45 },
                pressed && { opacity: 0.85 },
              ]}>
              <Icon name="send" size={21} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  e2eBanner: {
    alignSelf: 'center',
    backgroundColor: '#FEF9C3',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginVertical: 8,
    maxWidth: '92%',
  },
  e2eText: {
    fontFamily: font.medium,
    fontSize: 11.5,
    color: '#713F12',
    textAlign: 'center',
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 8,
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  bubbleOut: {
    alignSelf: 'flex-end',
    backgroundColor: '#D9FDD3',
    borderTopRightRadius: 4,
  },
  bubbleIn: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 4,
  },
  bubbleWhisper: {
    alignSelf: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    width: '90%',
  },
  whisperTag: {
    fontFamily: font.bold,
    fontSize: 10.5,
    color: '#92400E',
    marginBottom: 2,
  },
  inSender: {
    fontFamily: font.bold,
    fontSize: 12.5,
    color: '#0E6954',
    marginBottom: 2,
  },
  bodyText: {
    fontFamily: font.regular,
    fontSize: 15.5,
    lineHeight: 21,
    color: '#070E1A',
  },
  metaRow: {
    flexDirection: 'row',
    alignSelf: 'flex-end',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  metaTime: {
    fontFamily: font.medium,
    fontSize: 11,
    color: '#526071',
  },
  ticks: {
    fontFamily: font.bold,
    fontSize: 12,
    color: '#0284C7',
  },
  tplDrawer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#DCE5E1',
    padding: 12,
    gap: 8,
  },
  tplHeader: {
    fontFamily: font.bold,
    fontSize: 10.5,
    color: '#0E6954',
    letterSpacing: 0.5,
  },
  tplItem: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#F3F7F5',
  },
  tplText: {
    fontFamily: font.regular,
    fontSize: 13,
    color: '#070E1A',
  },
  modeChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D6D2C7',
  },
  modeChipText: {
    fontFamily: font.bold,
    fontSize: 11.5,
    color: '#334155',
  },
  composerInput: {
    flex: 1,
    maxHeight: 130,
    minHeight: 46,
    backgroundColor: '#FFFFFF',
    borderRadius: 23,
    borderWidth: 1,
    borderColor: '#D6D2C7',
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: font.regular,
    fontSize: 15.5,
    color: '#070E1A',
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
