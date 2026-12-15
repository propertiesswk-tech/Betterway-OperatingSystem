import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, View } from 'react-native';

import { Button, Field, Segmented, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import type { ExternalMessage, ExternalThread } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short', timeZone: 'Asia/Dubai' });

export default function WaThread() {
  const t = useTheme();
  const { key, name } = useLocalSearchParams<{ key: string; name?: string }>();
  const { data, reload } = useApi<{ thread: (ExternalThread & { messages: ExternalMessage[] }) | null }>(`/external-lines?phone=${encodeURIComponent(key)}`, { pollMs: 6_000 });
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'WHATSAPP' | 'INTERNAL_NOTE'>('WHATSAPP');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await api('/external-lines', { body: { mode, phone: key, text: body, allowFallbackLog: true } });
      setText('');
      reload();
    } catch (e) {
      Alert.alert('Not sent', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const call = async () => {
    try {
      const r = await api<{ message?: string }>('/pbx/call', { body: key.startsWith('vault:') ? { vaultId: key } : { to: key, contactName: name } });
      Alert.alert('Calling', r.message || 'Your phone will ring first, then we connect the client.');
      reload();
    } catch (e) {
      Alert.alert('Call failed', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const msgs = [...(data?.thread?.messages ?? [])].reverse();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: name || data?.thread?.displayName || 'Client' }} />
      <View style={{ padding: space.lg }}>
        <Button title="Call client" icon="call" kind="secondary" small onPress={call} />
      </View>
      <FlatList
        inverted
        data={msgs}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm }}
        renderItem={({ item }) => {
          const internal = item.direction === 'INTERNAL';
          const out = item.direction === 'OUTBOUND';
          return (
            <View
              style={{
                alignSelf: internal ? 'center' : out ? 'flex-end' : 'flex-start',
                maxWidth: '84%',
                backgroundColor: internal ? '#fdf3d0' : out ? '#d9f2e6' : t.surface,
                borderRadius: 16,
                paddingHorizontal: space.md,
                paddingVertical: space.sm,
                gap: 2,
              }}>
              <Txt variant="caption" tone="faint">
                {internal ? `Remark · ${item.senderName}` : item.channel === 'PBX_CALL' ? `Call · ${item.senderName}` : item.senderName}
              </Txt>
              <Txt>{item.body}</Txt>
              <Txt variant="caption" tone="faint" style={{ alignSelf: 'flex-end' }}>
                {when(item.createdAt)}
              </Txt>
            </View>
          );
        }}
      />
      <View style={{ padding: space.lg, gap: space.sm }}>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'WHATSAPP', label: 'WhatsApp' }, { value: 'INTERNAL_NOTE', label: 'Team remark' }]} />
        <Field label={mode === 'WHATSAPP' ? 'Message the client' : 'Remark for the team'} value={text} onChangeText={setText} multiline />
        <Button title="Send" icon="send" loading={busy} disabled={!text.trim()} onPress={send} />
      </View>
    </KeyboardAvoidingView>
  );
}
