import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useRef } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Txt } from '@/components/ui';
import { getAuthToken } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import type { ChatAttachment } from '@/lib/types';

export const isVoiceNote = (a: ChatAttachment) => (a.mimeType ?? '').startsWith('audio/') || /^voice-.*\.m4a$/i.test(a.name);

export const fmtDuration = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function toInlineAudioUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/([?&])download=1(&|$)/, (_, sep: string, end: string) => {
    if (sep === '?' && end === '&') return '?';
    if (end === '&') return sep;
    return '';
  });
}

/** Inline play/pause bubble for a chat voice message. Loads the audio on first play, not on render. */
export function VoiceNote({ attachment, color, accent, fallbackSeconds }: { attachment: ChatAttachment; color: string; accent: string; fallbackSeconds?: number }) {
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const loadedUrl = useRef<string | null>(null);

  const toggle = () => {
    if (status.playing) {
      player.pause();
      return;
    }
    const rawUrl = attachment.downloadUrl || '';
    const streamUrl = toInlineAudioUrl(rawUrl);
    if (!streamUrl) return;
    if (loadedUrl.current !== streamUrl) {
      const token = getAuthToken();
      if (/^https:\/\//i.test(streamUrl)) {
        player.replace(streamUrl);
      } else if (streamUrl.startsWith('/')) {
        player.replace({
          uri: `${getActiveApiBaseUrl()}${streamUrl}`,
          headers: { 'X-BW-Client': 'native', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        });
      } else {
        return;
      }
      loadedUrl.current = streamUrl;
    } else if (status.duration > 0 && status.currentTime >= status.duration - 0.1) {
      void player.seekTo(0);
    }
    player.play();
  };

  const total = status.duration || fallbackSeconds || 0;
  const progress = total ? Math.min(1, status.currentTime / total) : 0;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 190 }}>
      <Pressable onPress={toggle} hitSlop={8} accessibilityRole="button" accessibilityLabel={status.playing ? 'Pause voice message' : 'Play voice message'}>
        <Icon name={status.playing ? 'pause' : 'play'} size={26} color={color} />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: `${color}33`, overflow: 'hidden' }}>
          <View style={{ width: `${progress * 100}%`, height: 4, backgroundColor: accent }} />
        </View>
        <Txt variant="caption" style={{ color, fontSize: 11 }}>
          {status.playing || status.currentTime > 0 ? fmtDuration(status.currentTime) : fmtDuration(total)}
        </Txt>
      </View>
      <Icon name="mic" size={16} color={accent} />
    </View>
  );
}
