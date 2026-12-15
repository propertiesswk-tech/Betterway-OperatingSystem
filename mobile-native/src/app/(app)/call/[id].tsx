import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { VideoView } from '@/components/rtc-view';
import { Avatar, tap, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { callsSupported, createCallMedia } from '@/lib/calls/media';
import { endNativeCall, ensureNativeCall, hasNativeCall, nativeConnected, nativeFailed, setNativeMuteHandler } from '@/lib/calls/native-ring';
import { isTerminalCall, type CallMedia, type CallPeer, type CallRecord, type LiveKitJoin, type MediaState } from '@/lib/calls/types';
import { useLive } from '@/lib/live';
import { useApi } from '@/lib/use-api';
import { Brand } from '@/lib/theme';

const RING_MS = 45_000;
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const ENDED_LABEL: Record<string, string> = { declined: 'Declined', missed: 'No answer', cancelled: 'Call cancelled', ended: 'Call ended' };
// In-app ring for phones the system ring did not reach (no VoIP token yet): vibrate until answered.
const ringtone = { start: () => Vibration.vibrate([0, 800, 600], true), stop: () => Vibration.cancel() };

/** Full-screen voice/video call (1:1, desk or ad-hoc group): incoming ring, outgoing ring, and the connected call. */
export default function CallScreen() {
  const insets = useSafeAreaInsets();
  const { id, answer } = useLocalSearchParams<{ id: string; answer?: string }>();
  const { user } = useAuth();
  const { data, error, reload } = useApi<{ call: CallRecord; livekit: LiveKitJoin | null }>(`/calls?id=${encodeURIComponent(id)}`, { pollMs: 2_500 });
  const call = data?.call ?? null;
  const livekit = data?.livekit;
  const [media, setMedia] = useState<MediaState>('idle');
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [peers, setPeers] = useState<CallPeer[]>([]);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [speakerOverride, setSpeaker] = useState<boolean | null>(null);
  const speaker = speakerOverride ?? !!call?.video; // video calls start on the loudspeaker
  const [now, setNow] = useState(() => Date.now());
  const engine = useRef<CallMedia | null>(null);
  const closing = useRef(false);
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rang = useRef(false); // status polls re-run effects; ring and auto-answer only once

  const isCaller = !!call && call.callerId === user?.id;
  const group = call?.group;
  const inCall = !!call && (group ? group.joined.includes(user?.id ?? '') : isCaller || call.status === 'accepted');
  // A group invitee who has not joined (or declined) can still join while the call runs.
  const incoming = !!call && !isTerminalCall(call.status) && (group ? !inCall && !group.declined.includes(user?.id ?? '') : call.status === 'ringing' && !isCaller);
  const peerName = !call ? '' : group ? group.title : isCaller ? call.calleeName : call.callerName;

  const act = useCallback(
    async (action: 'accept' | 'decline' | 'end' | 'timeout') => {
      if (action !== 'accept') void endNativeCall(id, false);
      await api('/calls', { body: { action, callId: id } }).catch(() => {});
      // Declining a group call only takes you out; the call goes on for the others.
      if (action === 'decline' && group) {
        closing.current = true;
        ringtone.stop();
        if (router.canGoBack()) router.back();
        return;
      }
      reload();
    },
    [id, reload, group],
  );

  // Status: live ping when connected to Realtime, plus the poll above as the safety net.
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(clock);
  }, []);
  useLive((e) => {
    if (e.event === 'call' && e.callId === id) reload();
  });
  useEffect(() => {
    if (error && !data) {
      Alert.alert('Call unavailable', error.message);
      router.back();
    }
  }, [error, data]);

  const startMedia = useCallback(
    async (c: CallRecord) => {
      if (engine.current || !user || livekit === undefined) return;
      if (!livekit) {
        if (closing.current) return;
        closing.current = true;
        Alert.alert(
          'LiveKit calling not connected',
          'LiveKit credentials are not configured yet. Ask an Owner to connect LiveKit in Web OS → Settings → LiveKit Real Calling.',
        );
        void act('end');
        router.back();
        return;
      }
      const m = createCallMedia(c, livekit, user.id, {
        onState: (s) => {
          setMedia(s);
          if (s === 'connected') void nativeConnected(c.id);
        },
        onLocalStream: setLocalUrl,
        onPeers: setPeers,
      });
      engine.current = m;
      try {
        await ensureNativeCall(c.id, c.group ? c.group.title : c.callerId === user.id ? c.calleeName : c.callerName, c.video);
        await m.start();
      } catch (err) {
        warn();
        void nativeFailed(c.id);
        const code = (err as { code?: string } | null)?.code;
        const msg = err instanceof Error && err.message ? err.message : '';
        if (code === 'PERMISSION_DENIED') {
          Alert.alert(c.video ? 'Camera or microphone needed' : 'Microphone needed', msg || 'Allow access in Settings to make calls.');
        } else {
          Alert.alert('Could not connect call', msg || 'Unable to connect to the LiveKit calling server. Please check your connection or LiveKit settings.');
        }
        void act('end');
        throw err;
      }
    },
    [livekit, user, act],
  );

  // React to the call's lifecycle.
  useEffect(() => {
    if (!call || !user) return;
    const terminal = isTerminalCall(call.status);
    if (terminal) {
      ringtone.stop();
      void endNativeCall(call.id, true);
      void engine.current?.stop();
      engine.current = null;
      if (!closing.current) {
        closing.current = true;
        backTimer.current = setTimeout(() => router.canGoBack() && router.back(), 1_400);
      }
      return;
    }
    if (incoming && !rang.current) {
      rang.current = true;
      if (answer === '1') void act('accept'); // tapped Answer on the notification
      else if (call.status === 'ringing' && !hasNativeCall(call.id)) ringtone.start(); // the system is already ringing otherwise
    }
    if (!incoming) ringtone.stop();
    // The caller connects right away so audio starts the moment the other side answers.
    if (inCall) void startMedia(call).catch(() => {});
  }, [call, user, incoming, inCall, answer, act, startMedia]);

  // Caller gives up after the ring window.
  const ringingFor = call ? now - Date.parse(call.createdAt) : 0;
  useEffect(() => {
    if (call?.status === 'ringing' && isCaller && ringingFor > RING_MS) void act('timeout');
  }, [call?.status, isCaller, ringingFor, act]);

  // Leaving the screen any other way hangs up.
  useEffect(
    () => () => {
      if (backTimer.current) clearTimeout(backTimer.current);
      ringtone.stop();
      if (engine.current) {
        void engine.current.stop();
        engine.current = null;
      }
      if (!closing.current) {
        void endNativeCall(id, false);
        void api('/calls', { body: { action: 'end', callId: id } }).catch(() => {});
      }
    },
    [id],
  );

  // The mute button on the system call screen (lock screen, CallKit) reaches the microphone.
  useEffect(() => {
    setNativeMuteHandler((m) => {
      engine.current?.setMuted(m);
      setMuted(m);
    });
    return () => setNativeMuteHandler(null);
  }, []);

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

  const status = (() => {
    if (!call) return 'Connecting…';
    if (isTerminalCall(call.status)) return ENDED_LABEL[call.status] ?? 'Call ended';
    if (!callsSupported) return 'Calls work in the Betterway phone app';
    const kind = `${group ? 'group ' : ''}${call.video ? 'video' : 'voice'} call`;
    if (incoming) return call.status === 'ringing' ? `${call.callerName} · Incoming ${kind}` : `${kind[0].toUpperCase()}${kind.slice(1)} in progress`;
    if (call.status === 'ringing') return 'Ringing…';
    if (media === 'connected' && call.answeredAt) return fmt((now - Date.parse(call.answeredAt)) / 1000);
    if (media === 'reconnecting') return 'Reconnecting…';
    if (media === 'failed') return 'Could not connect';
    return 'Connecting…';
  })();

  const live = peers.filter((p) => p.streamUrl);
  const showVideo = !!call?.video && inCall && live.length > 0;
  // 1 full screen, up to 4 in a 2×2, then 2 or 3 columns; beyond 12 the first 12 are shown.
  const shown = live.slice(0, 12);
  const cols = shown.length <= 1 ? 1 : shown.length <= 6 ? 2 : 3;
  const rows = Math.ceil(shown.length / cols) || 1;
  const tile = { width: `${100 / cols}%` as const, height: `${100 / rows}%` as const, borderWidth: shown.length > 1 ? 1 : 0, borderColor: '#0a0d0c' };
  // People already in the call can't be added again; someone who declined or left can be rung again.
  const members = !call ? [] : group ? group.joined : [call.callerId, call.calleeId];

  return (
    <View style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 28 }]}>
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
      {call?.video && localUrl && !videoOff ? (
        <View style={[styles.pip, { top: insets.top + 16 }, !showVideo && styles.pipLarge]}>
          <VideoView streamURL={localUrl} style={StyleSheet.absoluteFill} mirror zOrder={1} />
        </View>
      ) : null}

      <View style={styles.head} accessibilityLiveRegion="polite">
        {showVideo ? null : <Avatar name={peerName} size={112} />}
        <Txt variant="title" style={styles.name} numberOfLines={1}>
          {peerName}
        </Txt>
        <Txt style={styles.status}>{status}</Txt>
        {group && inCall && !showVideo ? (
          <View style={styles.people}>
            {peers.map((p) => (
              <View key={p.peerId} style={{ alignItems: 'center', gap: 4, opacity: p.connected ? 1 : 0.5 }}>
                <Avatar name={p.name} size={52} />
                <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.8)' }} numberOfLines={1}>
                  {p.name.split(' ')[0]}
                </Txt>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {incoming ? (
        <View style={styles.answerRow}>
          <RoundButton icon="hangup" label="Decline" color="#E5484D" onPress={() => void act('decline')} big />
          <RoundButton icon={call?.video ? 'video' : 'call'} label={call?.status === 'ringing' ? 'Answer' : 'Join'} color={Brand.emerald} onPress={() => void act('accept')} big />
        </View>
      ) : (
        <View style={styles.controls}>
          <View style={styles.controlRow}>
            <RoundButton icon={muted ? 'micOff' : 'mic'} label={muted ? 'Unmute' : 'Mute'} active={muted} onPress={() => toggle('mute')} />
            {call?.video ? (
              <>
                <RoundButton icon={videoOff ? 'videoOff' : 'video'} label={videoOff ? 'Camera on' : 'Camera off'} active={videoOff} onPress={() => toggle('video')} />
                <RoundButton icon="flip" label="Flip" onPress={() => toggle('flip')} />
              </>
            ) : (
              <RoundButton icon="speaker" label="Speaker" active={speaker} onPress={() => toggle('speaker')} />
            )}
            {inCall && callsSupported ? (
              <RoundButton
                icon="personAdd"
                label="Add"
                onPress={() => router.push({ pathname: '/call-people', params: { callId: id, video: call?.video ? '1' : '0', exclude: members.join(',') } })}
              />
            ) : null}
          </View>
          <RoundButton icon="hangup" label={group ? 'Leave' : 'End call'} color="#E5484D" onPress={() => void act('end')} big />
        </View>
      )}
    </View>
  );
}

function RoundButton({ icon, label, onPress, color, active, big }: { icon: IconName; label: string; onPress: () => void; color?: string; active?: boolean; big?: boolean }) {
  const size = big ? 72 : 60;
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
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
          backgroundColor: color ?? (active ? '#fff' : 'rgba(255,255,255,0.16)'),
          opacity: pressed ? 0.75 : 1,
        })}>
        <Icon name={icon} size={big ? 30 : 24} color={color ? '#fff' : active ? '#0a0d0c' : '#fff'} />
      </Pressable>
      <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.8)' }}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0a0d0c', justifyContent: 'space-between', alignItems: 'center' },
  head: { alignItems: 'center', gap: 10, paddingHorizontal: 24 },
  name: { color: '#fff', marginTop: 8 },
  status: { color: 'rgba(255,255,255,0.72)', fontSize: 16 },
  grid: { ...StyleSheet.absoluteFill, flexDirection: 'row', flexWrap: 'wrap' },
  tileName: { position: 'absolute', left: 8, bottom: 8, color: '#fff', fontSize: 12, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 6, borderRadius: 6 },
  people: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, marginTop: 18, maxWidth: 320 },
  pip: { position: 'absolute', right: 16, width: 108, height: 160, borderRadius: 14, overflow: 'hidden', backgroundColor: '#222', zIndex: 2 },
  pipLarge: { width: 132, height: 196 },
  answerRow: { flexDirection: 'row', justifyContent: 'space-around', alignSelf: 'stretch', paddingHorizontal: 32 },
  controls: { alignItems: 'center', gap: 24, alignSelf: 'stretch' },
  controlRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, paddingHorizontal: 16 },
});
