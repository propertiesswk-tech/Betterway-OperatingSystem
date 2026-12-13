import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from '@/lib/api';
import { C } from '@/lib/theme';
import type { ExternalMessage, ExternalThread } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { Screen } from '@/ui';

const hhmm = (iso: string) => new Date(iso).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short', timeZone: 'Asia/Dubai' });

export default function WaThread() {
  const { key, name } = useLocalSearchParams<{ key: string; name?: string }>();
  const router = useRouter();
  const { data, reload } = useApi<{ thread: (ExternalThread & { messages: ExternalMessage[] }) | null }>(`/external-lines?phone=${encodeURIComponent(key)}`, { pollMs: 6_000 });
  const [text, setText] = useState('');
  const [note, setNote] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await api('/external-lines', { body: { mode: note ? 'INTERNAL_NOTE' : 'WHATSAPP', phone: key, text: body, allowFallbackLog: true } });
      setText('');
      reload();
    } catch (e) {
      Alert.alert('Not sent', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };
  const call = async () => {
    try {
      const r = await api<{ message?: string }>('/pbx/call', { body: key.startsWith('vault:') ? { vaultId: key } : { to: key, contactName: name } });
      Alert.alert('Calling', r.message || 'Your phone will ring to connect the call.');
      reload();
    } catch (e) {
      Alert.alert('Call failed', e instanceof Error ? e.message : 'Try again.');
    }
  };

  const msgs = [...(data?.thread?.messages ?? [])].reverse();
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={st.head}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Text style={st.back}>‹</Text></Pressable>
        <Text style={st.headTitle} numberOfLines={1}>{name || data?.thread?.displayName || 'Client'}</Text>
        <Pressable onPress={call} style={st.callBtn}><Text style={st.callText}>📞 Call</Text></Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={msgs}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          renderItem={({ item }) => {
            const out = item.direction !== 'INBOUND';
            const internal = item.direction === 'INTERNAL';
            return (
              <View style={[st.bubble, internal ? st.note : out ? st.mine : st.other]}>
                <Text style={st.who}>{internal ? `Note · ${item.senderName}` : item.channel === 'PBX_CALL' ? `Call · ${item.senderName}` : item.senderName}</Text>
                <Text style={st.body}>{item.body}</Text>
                <Text style={st.time}>{hhmm(item.createdAt)}</Text>
              </View>
            );
          }}
        />
        <View style={st.modeRow}>
          <Pressable onPress={() => setNote(false)}><Text style={[st.mode, !note && st.modeOn]}>WhatsApp</Text></Pressable>
          <Pressable onPress={() => setNote(true)}><Text style={[st.mode, note && st.modeOn]}>Remark (internal)</Text></Pressable>
        </View>
        <View style={st.composer}>
          <TextInput style={st.input} value={text} onChangeText={setText} placeholder={note ? 'Add a remark for the team' : 'Message the client'} placeholderTextColor={C.muted} multiline />
          <Pressable onPress={send} style={[st.send, (!text.trim() || busy) && { opacity: 0.4 }]}><Text style={st.sendText}>Send</Text></Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  back: { color: C.gold, fontSize: 34, lineHeight: 34 },
  headTitle: { color: C.text, fontSize: 18, fontWeight: '800', flex: 1 },
  callBtn: { backgroundColor: C.greenDark, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 9 },
  callText: { color: '#fff', fontWeight: '800' },
  bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 3 },
  mine: { alignSelf: 'flex-end', backgroundColor: C.bubbleMine },
  other: { alignSelf: 'flex-start', backgroundColor: C.bubbleOther },
  note: { alignSelf: 'center', backgroundColor: '#3a3216' },
  who: { color: C.gold, fontSize: 12, fontWeight: '700' },
  body: { color: C.text, fontSize: 16 },
  time: { color: C.muted, fontSize: 11, alignSelf: 'flex-end' },
  modeRow: { flexDirection: 'row', gap: 18, paddingHorizontal: 16, paddingTop: 8 },
  mode: { color: C.muted, fontWeight: '700', paddingVertical: 4 },
  modeOn: { color: C.gold },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12 },
  input: { flex: 1, maxHeight: 120, backgroundColor: C.panel, color: C.text, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, fontSize: 16 },
  send: { backgroundColor: C.gold, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 13 },
  sendText: { color: C.ink, fontWeight: '800' },
});
