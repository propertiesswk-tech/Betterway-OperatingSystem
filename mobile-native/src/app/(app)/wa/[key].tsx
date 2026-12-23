import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, View } from 'react-native';

import { Button, Field, Segmented, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { callClient, openNumber, openWhatsApp } from '@/lib/contact';
import { space, useTheme } from '@/lib/theme';
import type { ExternalMessage, ExternalThread } from '@/lib/types';
import { useApi } from '@/lib/use-api';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short', timeZone: 'Asia/Dubai' });

export default function WaThread() {
  const t = useTheme();
  const { key, name } = useLocalSearchParams<{ key: string; name?: string }>();
  const { data, reload } = useApi<{ thread: (ExternalThread & { messages: ExternalMessage[] }) | null }>(`/external-lines?phone=${encodeURIComponent(key)}`, { pollMs: 6_000 });
  // A vault client's number is only here when an Owner shared it with this person.
  const vault = useApi<{ leads: { id: string; phoneDisplay?: string }[] }>(key.startsWith('vault:') ? '/inside/lead-vault' : null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'WHATSAPP' | 'INTERNAL_NOTE'>('WHATSAPP');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await api('/external-lines', { body: { mode, phone: key, text: body } });
      setText('');
      if (mode === 'WHATSAPP') {
        const phone = openNumber(key.startsWith('vault:') ? vault.data?.leads?.find((l) => `vault:${l.id}` === key)?.phoneDisplay : key);
        if (phone) await openWhatsApp(phone, body);
        else Alert.alert('Saved, not sent', "This client's number is protected, so the message is only saved here. Ask an Owner to share the number or to send it.");
      }
      reload();
    } catch (e) {
      Alert.alert('Not saved', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const call = async () => {
    try {
      await callClient(key.startsWith('vault:') ? { vaultId: key } : { to: key, contactName: name });
      reload();
    } catch (e) {
      Alert.alert('Could not start the call', e instanceof Error ? e.message : 'Please try again.');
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
        <Button title={mode === 'WHATSAPP' ? 'Open in WhatsApp' : 'Save remark'} icon="send" loading={busy} disabled={!text.trim()} onPress={send} />
      </View>
    </KeyboardAvoidingView>
  );
}
