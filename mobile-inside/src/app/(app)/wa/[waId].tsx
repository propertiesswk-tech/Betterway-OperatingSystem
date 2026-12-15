import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import { Icon } from '@/components/icon';
import { Empty, Header, tap } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { clock } from '@/lib/format';
import { font, space, useTheme } from '@/lib/theme';

interface SentWaItem {
  id: number;
  body: string;
  at: string;
  status: string;
}

export default function WhatsAppThread() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { waId, name } = useLocalSearchParams<{ waId: string; name?: string }>();
  const isVault = String(waId || '').startsWith('vault:');
  const vaultLeadId = isVault ? Number(String(waId).slice(6)) : 0;
  const [messages, setMessages] = useState<SentWaItem[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (isVault) BwLive.setScreenSecure(true);
      return () => {
        if (isVault) BwLive.setScreenSecure(false);
      };
    }, [isVault]),
  );

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    tap();
    try {
      if (isVault && vaultLeadId > 0) {
        const res = await apiPost<{ ok: boolean; id: number }>(`/api/crm-vault/leads/${vaultLeadId}/log`, {
          channel: 'WhatsApp',
          status: 'Queued',
          summary: body,
        });
        setMessages((prev) => [{ id: res.id || Date.now(), body, at: new Date().toISOString(), status: 'logged' }, ...prev]);
      } else {
        const res = await apiPost<{ ok: boolean; id: number }>('/api/pbx/sms', { to: String(waId), message: body });
        setMessages((prev) => [{ id: res.id || Date.now(), body, at: new Date().toISOString(), status: 'queued' }, ...prev]);
      }
      setText('');
    } catch (e) {
      Alert.alert('Message not sent', errorText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.chatBg }}>
      <Header
        title={name || 'WhatsApp Business'}
        subtitle={isVault ? 'Protected Vault lead · number hidden' : 'Betterway WhatsApp outreach'}
        onBack={() => router.back()}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => String(m.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: space.md, gap: 6, flexGrow: 1, justifyContent: messages.length ? 'flex-start' : 'center' }}
          ListEmptyComponent={
            <Empty
              icon="chat"
              title="Masked WhatsApp Outreach"
              body="Send an audited WhatsApp update without exposing the client's phone number. Every message is logged to the Vault."
            />
          }
          renderItem={({ item: m }) => (
            <View
              style={{
                alignSelf: 'flex-end',
                maxWidth: '82%',
                backgroundColor: t.whatsapp,
                borderRadius: 18,
                borderBottomRightRadius: 6,
                paddingHorizontal: 14,
                paddingVertical: 9,
              }}
            >
              <Text style={{ fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: '#fff' }}>{m.body}</Text>
              <Text style={{ alignSelf: 'flex-end', fontFamily: font.medium, fontSize: 11, marginTop: 2, color: '#E3F7EA' }}>
                {clock(m.at)} · {m.status}
              </Text>
            </View>
          )}
        />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: space.sm,
            paddingHorizontal: space.md,
            paddingTop: space.sm,
            paddingBottom: Math.max(insets.bottom, space.sm),
          }}
        >
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Write a masked WhatsApp message…"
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
              backgroundColor: t.whatsapp,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: !text.trim() ? 0.5 : pressed ? 0.8 : 1,
            })}
          >
            <Icon name="send" size={22} color="#fff" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
