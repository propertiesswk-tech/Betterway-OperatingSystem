import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import { Icon, type IconName } from '@/components/icon';
import { VideoView } from '@/components/rtc-view';
import { Avatar, tap, Txt } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { callsSupported, createCallMedia } from '@/lib/calls/media';
import type { CallMedia, CallPeer, CallRecord, MediaState } from '@/lib/calls/types';
import { Brand, useTheme } from '@/lib/theme';

const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

const ringtone = {
  start: () => {
    BwLive.startRingtone();
    Vibration.vibrate([0, 800, 600], true);
  },
  stop: () => {
    BwLive.stopRingtone();
    Vibration.cancel();
  },
};

export default function CallScreen() {
  useKeepAwake();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, roomName: roomParam, title: titleParam, video: videoParam, group: groupParam, answer } = useLocalSearchParams<{
    id: string;
    roomName?: string;
    title?: string;
    video?: string;
    group?: string;
    answer?: string;
  }>();
  const { boot } = useAuth();
  const meId = boot ? String(boot.user.id) : '';
  const isVideo = videoParam === '1';
  const isGroup = groupParam === '1';
  const roomName = roomParam || `bw-room-${id}`;
  const peerName = titleParam || (isGroup ? 'Betterway Group Call' : 'Betterway Team Call');

  const [media, setMedia] = useState<MediaState>('connecting');
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [peers, setPeers] = useState<CallPeer[]>([]);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [speakerOverride, setSpeaker] = useState<boolean | null>(null);
  const speaker = speakerOverride ?? isVideo;
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const engine = useRef<CallMedia | null>(null);
  const closing = useRef(false);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  const endCall = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    ringtone.stop();
    BwLive.cancelCallAlert(id);
    BwLive.setOngoingCall(null);
    void engine.current?.stop();
    engine.current = null;
    leave();
  }, [id, leave]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!meId) return;
    let active = true;
    BwLive.cancelCallAlert(id);
    ringtone.stop();

    (async () => {
      try {
        const res = await apiPost<{ ok: boolean; configured: boolean; roomName: string; url?: string; token?: string | null }>(
          '/api/v1/calls/voip-token',
          { roomName },
        );
        if (!active || closing.current) return;
        if (!res.configured || !res.token || !res.url) {
          Alert.alert(
            'LiveKit not configured yet',
            'Ask an Owner or Office Admin to set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET in Betterway OS → Admin → Integrations.',
          );
          endCall();
          return;
        }
        const callRecord: CallRecord = {
          id,
          roomId: res.roomName,
          video: isVideo,
          callerId: meId,
          callerName: boot?.user.name || 'Betterway Staff',
          calleeId: '',
          calleeName: peerName,
          status: 'accepted',
          createdAt: new Date().toISOString(),
        };
        const m = createCallMedia(callRecord, { url: res.url, token: res.token }, `bw-user-${meId}`, {
          onState: (s) => {
            setMedia(s);
            if (s === 'connected') setStartedAt((prev) => prev ?? Date.now());
          },
          onLocalStream: setLocalUrl,
          onPeers: setPeers,
        });
        engine.current = m;
        BwLive.setOngoingCall(id, peerName, isVideo);
        await m.start();
      } catch (err) {
        if (!active || closing.current) return;
        BwLive.setOngoingCall(null);
        Alert.alert('Could not connect call', errorText(err));
        endCall();
      }
    })();

    return () => {
      active = false;
      ringtone.stop();
      BwLive.setOngoingCall(null);
      if (engine.current) {
        void engine.current.stop();
        engine.current = null;
      }
    };
  }, [id, roomName, isVideo, meId, peerName, boot?.user.name, answer, endCall]);

  const toggle = (what: 'mute' | 'video' | 'speaker' | 'flip') => {
    tap();
    if (what === 'mute') {
      engine.current?.setMuted(!muted);
      setMuted(!muted);
    } else if (what === 'video') {
      engine.current?.setVideoOff(!videoOff);
      setVideoOff(!videoOff);
    } else if (what === 'speaker') {
      engine.current?.setSpeaker(!speaker);
      setSpeaker(!speaker);
    } else {
      engine.current?.flipCamera();
    }
  };

  const statusText = (() => {
    if (!callsSupported) return 'Calls run in Betterway Inside on Android';
    if (media === 'connected' && startedAt) return fmt((now - startedAt) / 1000);
    if (media === 'reconnecting') return 'Reconnecting…';
    if (media === 'failed') return 'Disconnected';
    return 'Connecting to LiveKit…';
  })();

  const livePeers = peers.filter((p) => p.streamUrl);
  const showVideo = isVideo && livePeers.length > 0;
  const dark = showVideo;
  const fg = dark ? '#ffffff' : t.text;
  const fgMuted = dark ? 'rgba(255,255,255,0.82)' : t.textMuted;
  const shown = livePeers.slice(0, 12);
  const cols = shown.length <= 1 ? 1 : shown.length <= 6 ? 2 : 3;
  const rows = Math.ceil(shown.length / cols) || 1;
  const tile = { width: `${100 / cols}%` as const, height: `${100 / rows}%` as const, borderWidth: shown.length > 1 ? 1 : 0, borderColor: Brand.midnight };

  return (
    <View style={[styles.root, { backgroundColor: dark ? Brand.midnight : t.bg, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {showVideo ? (
        <View style={styles.grid}>
          {shown.map((p) => (
            <View key={p.peerId} style={tile}>
              <VideoView streamURL={p.streamUrl!} style={StyleSheet.absoluteFill} zOrder={0} />
              {shown.length > 1 ? <Txt style={styles.tileName}>{p.name}</Txt> : null}
            </View>
          ))}
        </View>
      ) : null}
      {showVideo ? (
        <LinearGradient colors={['rgba(7,14,26,0.72)', 'rgba(7,14,26,0)']} pointerEvents="none" style={[styles.topScrim, { height: insets.top + 116 }]} />
      ) : null}
      {isVideo && localUrl && !videoOff ? (
        <View style={[styles.pip, { top: insets.top + 12 }]}>
          <VideoView streamURL={localUrl} style={StyleSheet.absoluteFill} mirror zOrder={1} />
        </View>
      ) : null}

      <View style={[styles.head, isVideo && localUrl && !videoOff && !showVideo && { marginTop: 156 }]} accessibilityLiveRegion="polite">
        {showVideo ? null : <Avatar name={peerName} size={112} tone={Brand.midnight} />}
        <Txt variant="title" style={[styles.name, { color: fg }]} numberOfLines={2}>
          {peerName}
        </Txt>
        <Txt style={[styles.status, { color: fgMuted }]}>{statusText}</Txt>
        {peers.length > 0 && !showVideo ? (
          <ScrollView style={styles.peopleScroll} contentContainerStyle={styles.people} showsVerticalScrollIndicator={false}>
            {peers.map((p) => (
              <View key={p.peerId} style={{ alignItems: 'center', gap: 4, width: 64 }}>
                <Avatar name={p.name} size={52} />
                <Txt variant="small" style={{ color: fgMuted }} numberOfLines={1}>
                  {p.name.split(' ')[0]}
                </Txt>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <View style={styles.controls}>
        <View style={styles.controlRow}>
          <RoundButton icon={muted ? 'micOff' : 'mic'} label={muted ? 'Unmute' : 'Mute'} active={muted} onPress={() => toggle('mute')} dark={dark} />
          {isVideo ? (
            <>
              <RoundButton icon={videoOff ? 'videoOff' : 'video'} label={videoOff ? 'Camera on' : 'Camera off'} active={videoOff} onPress={() => toggle('video')} dark={dark} />
              <RoundButton icon="flip" label="Flip" onPress={() => toggle('flip')} dark={dark} />
            </>
          ) : (
            <RoundButton icon="speaker" label="Speaker" active={speaker} onPress={() => toggle('speaker')} dark={dark} />
          )}
        </View>
        <RoundButton icon="hangup" label={isGroup ? 'Leave' : 'End call'} color={t.danger} onPress={endCall} big dark={dark} />
      </View>
    </View>
  );
}

function RoundButton({ icon, label, onPress, color, active, big, dark }: { icon: IconName; label: string; onPress: () => void; color?: string; active?: boolean; big?: boolean; dark?: boolean }) {
  const t = useTheme();
  const size = big ? 72 : 60;
  const idleBg = dark ? 'rgba(255,255,255,0.16)' : t.surface;
  const activeBg = dark ? '#ffffff' : t.brand;
  const iconColor = color ? '#fff' : active ? (dark ? Brand.midnight : t.onBrand) : dark ? '#fff' : t.text;
  return (
    <View style={{ alignItems: 'center', gap: 6, minWidth: 68 }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        style={({ pressed }) => ({
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color ?? (active ? activeBg : idleBg),
          borderWidth: color || dark || active ? 0 : 1,
          borderColor: t.border,
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <Icon name={icon} size={big ? 30 : 24} color={iconColor} />
      </Pressable>
      <Txt variant="small" numberOfLines={1} style={{ color: dark ? 'rgba(255,255,255,0.85)' : t.textMuted }}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'space-between', alignItems: 'center' },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
  head: { alignItems: 'center', gap: 8, paddingHorizontal: 24, zIndex: 2, width: '100%', marginTop: 24 },
  name: { marginTop: 12, textAlign: 'center' },
  status: { fontSize: 16, textAlign: 'center' },
  grid: { ...StyleSheet.absoluteFill, flexDirection: 'row', flexWrap: 'wrap' },
  tileName: { position: 'absolute', left: 8, top: 8, color: '#fff', fontSize: 12, backgroundColor: 'rgba(7,14,26,0.6)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  peopleScroll: { maxHeight: 190, width: '100%', marginTop: 14 },
  people: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, paddingBottom: 8 },
  pip: { position: 'absolute', right: 16, width: 104, height: 148, borderRadius: 14, overflow: 'hidden', backgroundColor: '#111', zIndex: 3 },
  controls: { alignItems: 'center', gap: 22, width: '100%', paddingHorizontal: 12, zIndex: 2 },
  controlRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14 },
});
