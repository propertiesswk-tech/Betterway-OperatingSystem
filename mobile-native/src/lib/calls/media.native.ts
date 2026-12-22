import { AudioSession } from '@livekit/react-native';
import type { MediaStreamTrack as RNMediaStreamTrack } from '@livekit/react-native-webrtc';
import { MediaStream } from '@livekit/react-native-webrtc';
import { ConnectionState, Room, RoomEvent, Track, type Participant } from 'livekit-client';
import { PermissionsAndroid, Platform, type Permission } from 'react-native';

import { setNativeSpeaker } from './native-ring';
import type { CallMedia, CallMediaHandlers, CallPeer, CallRecord, LiveKitJoin } from './types';

export const callsSupported = true;

export class CallMediaError extends Error {
  code: 'PERMISSION_DENIED' | 'LIVEKIT_CONNECT_FAILED';
  constructor(code: 'PERMISSION_DENIED' | 'LIVEKIT_CONNECT_FAILED', message: string) {
    super(message);
    this.name = 'CallMediaError';
    this.code = code;
  }
}

async function ensureAndroidCallPermissions(video: boolean): Promise<void> {
  if (Platform.OS !== 'android') return;
  const req: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
  if (video) req.push(PermissionsAndroid.PERMISSIONS.CAMERA);
  const results = await PermissionsAndroid.requestMultiple(req);
  const micOk = results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
  const camOk = !video || results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
  if (!micOk || !camOk) {
    throw new CallMediaError(
      'PERMISSION_DENIED',
      video
        ? 'Allow Camera and Microphone access in Android Settings to join video calls.'
        : 'Allow Microphone access in Android Settings to join voice calls.',
    );
  }
}

/**
 * One member's side of a real-time LiveKit call (SFU): each device publishes one stream and
 * subscribes to remote streams, with built-in TURN relay for office/mobile networks.
 */
export function createCallMedia(call: CallRecord, lk: LiveKitJoin, meId: string, h: CallMediaHandlers): CallMedia {
  const room = new Room({ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true });
  // One stream URL per camera track (instance-scoped so concurrent/back-to-back calls never collide).
  const urlByTrack = new Map<string, string>();
  let stopped = false;
  let audioSessionStarted = false;

  const streamUrlOf = (p: Participant): string | null => {
    const pub = p.getTrackPublication(Track.Source.Camera);
    const track = pub?.track;
    if (!track || pub.isMuted) return null;
    const key = track.mediaStreamTrack.id;
    let url = urlByTrack.get(key);
    if (!url) {
      url = new MediaStream([track.mediaStreamTrack as unknown as RNMediaStreamTrack]).toURL();
      urlByTrack.set(key, url);
    }
    return url;
  };

  const dropTrackUrl = (track?: { mediaStreamTrack?: { id?: string } }) => {
    const id = track?.mediaStreamTrack?.id;
    if (id) urlByTrack.delete(id);
  };

  const report = () => {
    if (stopped) return;
    const peers: CallPeer[] = [...room.remoteParticipants.values()]
      .filter((p) => p.identity !== meId)
      .map((p) => ({ peerId: p.sid, userId: p.identity, name: p.name || 'Teammate', streamUrl: streamUrlOf(p), connected: true }));
    h.onPeers(peers);
    if (room.state === ConnectionState.Reconnecting || room.state === ConnectionState.SignalReconnecting) h.onState('reconnecting');
    else if (room.state === ConnectionState.Connected && (peers.length > 0 || call.status === 'accepted')) h.onState('connected');
    else h.onState('connecting');
  };
  const reportLocal = () => {
    if (stopped) return;
    const url = call.video ? streamUrlOf(room.localParticipant) : null;
    h.onLocalStream(url);
  };

  room
    .on(RoomEvent.ParticipantConnected, report)
    .on(RoomEvent.ParticipantDisconnected, report)
    .on(RoomEvent.TrackSubscribed, report)
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      dropTrackUrl(track);
      report();
    })
    .on(RoomEvent.TrackMuted, () => {
      report();
      reportLocal();
    })
    .on(RoomEvent.TrackUnmuted, () => {
      report();
      reportLocal();
    })
    .on(RoomEvent.LocalTrackPublished, reportLocal)
    .on(RoomEvent.LocalTrackUnpublished, (pub) => {
      dropTrackUrl(pub.track);
      reportLocal();
    })
    .on(RoomEvent.Reconnecting, report)
    .on(RoomEvent.Reconnected, report)
    .on(RoomEvent.Disconnected, () => !stopped && h.onState('failed'));

  const cleanupAudioSession = async () => {
    if (audioSessionStarted) {
      audioSessionStarted = false;
      await AudioSession.stopAudioSession().catch(() => {});
    }
  };

  return {
    async start() {
      if (stopped) return;
      h.onState('connecting');
      // 1. Request Android runtime mic/camera permissions BEFORE connecting or enabling tracks
      await ensureAndroidCallPermissions(call.video);
      if (stopped) return;

      // 2. On Android, start LiveKit AudioSession for reliable communication audio routing; iOS is owned by CallKit
      if (Platform.OS === 'android') {
        await AudioSession.startAudioSession().catch(() => {});
        audioSessionStarted = true;
      }

      // 3. Connect to the LiveKit room (LiveKit Cloud or self-hosted SFU)
      try {
        await room.connect(lk.url, lk.token);
      } catch (err) {
        await cleanupAudioSession();
        throw new CallMediaError(
          'LIVEKIT_CONNECT_FAILED',
          err instanceof Error && err.message ? err.message : 'The call could not connect. Check your internet connection.',
        );
      }
      if (stopped) {
        room.removeAllListeners();
        await room.disconnect().catch(() => {});
        await cleanupAudioSession();
        return;
      }

      // 4. Publish local audio (and video if video call)
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
        if (stopped) {
          room.removeAllListeners();
          await room.disconnect().catch(() => {});
          await cleanupAudioSession();
          return;
        }
        if (call.video) await room.localParticipant.setCameraEnabled(true, { facingMode: 'user' });
      } catch (err) {
        room.removeAllListeners();
        await room.disconnect().catch(() => {});
        await cleanupAudioSession();
        const msg = err instanceof Error ? err.message : '';
        const isPerm = /permission|denied|notallowed|blocked/i.test(msg);
        throw new CallMediaError(
          isPerm ? 'PERMISSION_DENIED' : 'LIVEKIT_CONNECT_FAILED',
          isPerm
            ? call.video
              ? 'Allow Camera and Microphone access in Settings to join video calls.'
              : 'Allow Microphone access in Settings to join voice calls.'
            : msg || 'Could not start call audio.',
        );
      }
      if (stopped) {
        room.removeAllListeners();
        await room.disconnect().catch(() => {});
        await cleanupAudioSession();
        return;
      }
      setNativeSpeaker(call.video); // video calls start on loudspeaker, voice on earpiece
      reportLocal();
      report();
    },
    setMuted(muted) {
      void room.localParticipant.setMicrophoneEnabled(!muted).catch(() => {});
    },
    setVideoOff(off) {
      void room.localParticipant.setCameraEnabled(!off).then(reportLocal).catch(() => {});
    },
    setSpeaker(on) {
      setNativeSpeaker(on);
    },
    flipCamera() {
      const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
      (track?.mediaStreamTrack as unknown as { _switchCamera?: () => void } | undefined)?._switchCamera?.();
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      room.removeAllListeners();
      h.onPeers([]);
      h.onLocalStream(null);
      urlByTrack.clear();
      await room.disconnect().catch(() => {});
      await cleanupAudioSession();
    },
  };
}
