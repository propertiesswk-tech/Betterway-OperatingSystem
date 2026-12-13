import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { VoiceNote, fmtDuration, isVoiceNote } from '@/components/voice-note';
import { api, uploadAttachments } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { downloadAndShare } from '@/lib/files';
import { useLive } from '@/lib/live';
import { C } from '@/lib/theme';
import type { ChatAttachment, ChatMessage } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { Screen } from '@/ui';

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });

export default function Thread() {
  const { channel, title } = useLocalSearchParams<{ channel: string; title?: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { data, reload } = useApi<{ messages: ChatMessage[] }>(`/chat?channel=${encodeURIComponent(channel)}`, { pollMs: 5_000 });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);
  const peerId = channel.startsWith('dm:') ? channel.split(':').slice(1).find((x) => x !== user?.id) : undefined;
  // The server only accepts chat files whose entityId starts with the sanitized channel name.
  const entityId = () => `${channel.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}-${Date.now()}`;

  useLive(useCallback((e) => { if ((e.event === 'chat' || e.event === 'receipt') && (!e.channel || e.channel === channel)) reload(); }, [channel, reload]));
  useEffect(() => { void api('/chat/state', { body: { channel, read: true } }).catch(() => undefined); }, [channel, data?.messages?.length]);

  const deliver = async (body: string, attachments?: ChatAttachment[]) => {
    await api('/chat', { body: { channel, body, messageKind: 'TEXT', ...(attachments?.length ? { metadata: { attachments } } : {}) } });
    reload();
  };
  const guard = async (fn: () => Promise<void>, fail: string) => {
    setBusy(true);
    try { await fn(); } catch (e) { Alert.alert(fail, e instanceof Error ? e.message : 'Try again.'); } finally { setBusy(false); }
  };

  const send = () => {
    const body = text.trim();
    if (!body || busy) return;
    void guard(async () => { await deliver(body); setText(''); }, 'Message not sent');
  };
  const attach = () => guard(async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return;
    const id = entityId();
    const files = res.assets.slice(0, 5).map((a) => ({ uri: a.uri, name: a.name || 'attachment', mimeType: a.mimeType, size: a.size, file: a.file }));
    const up = await uploadAttachments('inside-chat', id, files);
    await deliver(text.trim() || files.map((f) => f.name).join(', '), up.map((u) => ({ id: u.id, name: u.name, mimeType: u.mimeType, sizeBytes: u.sizeBytes, scope: 'inside-chat', entityId: id, downloadUrl: u.downloadUrl ?? undefined })));
    setText('');
  }, 'File not sent');

  const startRec = async () => {
    try {
      if (!(await requestRecordingPermissionsAsync()).granted) return Alert.alert('Microphone needed', 'Allow microphone access in Settings.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch (e) { Alert.alert('Could not record', (e as Error).message); }
  };
  const stopRec = async (sendIt: boolean) => {
    const seconds = rec.durationMillis / 1000;
    setRecording(false);
    try { await recorder.stop(); } finally { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined); }
    const uri = recorder.uri;
    if (!sendIt || !uri || seconds < 1) return;
    void guard(async () => {
      const id = entityId();
      const up = await uploadAttachments('inside-chat', id, [{ uri, name: `voice-${Date.now()}.m4a`, mimeType: 'audio/mp4' }]);
      await deliver(`🎤 Voice message (${fmtDuration(seconds)})`, up.map((u) => ({ id: u.id, name: u.name, mimeType: u.mimeType || 'audio/mp4', sizeBytes: u.sizeBytes, scope: 'inside-chat', entityId: id, downloadUrl: u.downloadUrl ?? undefined })));
    }, 'Voice message not sent');
  };

  const call = (video: boolean) => guard(async () => {
    const r = await api<{ call: { id: string } }>('/calls', { body: { action: 'start', video, ...(peerId ? { calleeId: peerId } : { channel }) } });
    router.push({ pathname: '/call/[id]', params: { id: r.call.id } });
  }, 'Call failed');

  const open = (a: ChatAttachment) => {
    const url = a.downloadUrl || '';
    if (url) void downloadAndShare(url.replace(/^\/api\/v1/, ''), a.name, a.mimeType || 'application/octet-stream').catch((e) => Alert.alert('Could not open file', (e as Error).message));
  };

  const msgs = [...(data?.messages ?? [])].reverse();
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={st.head}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Text style={st.back}>‹</Text></Pressable>
        <Text style={st.headTitle} numberOfLines={1}>{title || channel}</Text>
        <Pressable onPress={() => call(false)} hitSlop={8}><Text style={st.ico}>📞</Text></Pressable>
        <Pressable onPress={() => call(true)} hitSlop={8}><Text style={st.ico}>🎥</Text></Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={msgs}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          renderItem={({ item }) => {
            const mine = item.sender_id === user?.id;
            const atts = item.metadata?.attachments ?? [];
            const voice = atts.find(isVoiceNote);
            return (
              <View style={[st.bubble, mine ? st.mine : st.other]}>
                {!mine ? <Text style={st.who}>{item.sender_name}</Text> : null}
                {voice ? <VoiceNote attachment={voice} /> : <Text style={st.body}>{item.body}</Text>}
                {atts.filter((a) => !isVoiceNote(a)).map((a) => (
                  <Pressable key={a.id} onPress={() => open(a)}><Text style={st.file}>📎 {a.name}</Text></Pressable>
                ))}
                <Text style={st.time}>{hhmm(item.created_at)}</Text>
              </View>
            );
          }}
        />
        <View style={st.composer}>
          {recording ? (
            <>
              <Pressable onPress={() => stopRec(false)}><Text style={st.ico}>🗑️</Text></Pressable>
              <Text style={[st.input, { paddingVertical: 14 }]}>Recording… {fmtDuration(rec.durationMillis / 1000)}</Text>
              <Pressable onPress={() => stopRec(true)} style={st.send}><Text style={st.sendText}>Send</Text></Pressable>
            </>
          ) : (
            <>
              <Pressable onPress={attach} disabled={busy}><Text style={st.ico}>📎</Text></Pressable>
              <TextInput style={st.input} value={text} onChangeText={setText} placeholder="Message" placeholderTextColor={C.muted} multiline />
              {text.trim() ? (
                <Pressable onPress={send} style={[st.send, busy && { opacity: 0.4 }]}><Text style={st.sendText}>Send</Text></Pressable>
              ) : (
                <Pressable onPress={startRec} disabled={busy}><Text style={st.ico}>🎙️</Text></Pressable>
              )}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  back: { color: C.gold, fontSize: 34, lineHeight: 34 },
  headTitle: { color: C.text, fontSize: 18, fontWeight: '800', flex: 1 },
  ico: { fontSize: 24 },
  bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: C.bubbleMine },
  other: { alignSelf: 'flex-start', backgroundColor: C.bubbleOther },
  who: { color: C.gold, fontSize: 12, fontWeight: '700' },
  body: { color: C.text, fontSize: 16 },
  file: { color: C.gold, fontSize: 15, textDecorationLine: 'underline' },
  time: { color: C.muted, fontSize: 11, alignSelf: 'flex-end' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, padding: 12, borderTopWidth: 1, borderTopColor: C.line },
  input: { flex: 1, maxHeight: 120, backgroundColor: C.panel, color: C.text, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, fontSize: 16 },
  send: { backgroundColor: C.gold, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 13 },
  sendText: { color: C.ink, fontWeight: '800' },
});
