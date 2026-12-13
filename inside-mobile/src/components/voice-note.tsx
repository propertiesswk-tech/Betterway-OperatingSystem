import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import { getAuthToken } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import { C } from '@/lib/theme';
import type { ChatAttachment } from '@/lib/types';

export const isVoiceNote = (a: ChatAttachment) => (a.mimeType ?? '').startsWith('audio/') || /^voice-.*\.m4a$/i.test(a.name);
export const fmtDuration = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Play/pause bubble for a chat voice message; audio loads on first play. */
export function VoiceNote({ attachment }: { attachment: ChatAttachment }) {
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const loaded = useRef<string | null>(null);

  const toggle = () => {
    if (status.playing) return player.pause();
    const url = (attachment.downloadUrl || '').replace(/([?&])download=1(&|$)/, (_m, sep: string, end: string) => (sep === '?' && end === '&' ? '?' : end === '&' ? sep : ''));
    if (!url) return;
    if (loaded.current !== url) {
      if (/^https:\/\//i.test(url)) player.replace(url);
      else if (url.startsWith('/')) {
        const token = getAuthToken();
        player.replace({ uri: `${getActiveApiBaseUrl()}${url}`, headers: { 'X-BW-Client': 'native', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      } else return;
      loaded.current = url;
    } else if (status.duration > 0 && status.currentTime >= status.duration - 0.1) {
      void player.seekTo(0);
    }
    player.play();
  };

  const total = status.duration || 0;
  return (
    <Pressable onPress={toggle} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 170 }} accessibilityLabel="Play voice message">
      <Text style={{ fontSize: 24, color: C.gold }}>{status.playing ? '⏸' : '▶️'}</Text>
      <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: C.line, overflow: 'hidden' }}>
        <View style={{ width: `${total ? Math.min(100, (status.currentTime / total) * 100) : 0}%`, height: 4, backgroundColor: C.gold }} />
      </View>
      <Text style={{ color: C.muted, fontSize: 11 }}>{fmtDuration(status.playing || status.currentTime > 0 ? status.currentTime : total)}</Text>
    </Pressable>
  );
}
