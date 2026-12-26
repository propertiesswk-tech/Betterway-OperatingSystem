import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionState, Room, RoomEvent, Track, type LocalTrack, type Participant, type RemoteTrack } from 'livekit-client';
import { holdUpdatesWhile } from './autoUpdate';
import { apiPost } from './api';

export interface RoomTile {
  key: string;
  name: string;
  local: boolean;
  screen: boolean;
  track: LocalTrack | RemoteTrack | null;
}

export type RoomStatus = 'idle' | 'joining' | 'joined' | 'reconnecting' | 'left' | 'unavailable' | 'failed';

/** Joins a Betterway meeting room with real audio and video between everyone in it. */
export function useTeamRoom() {
  const roomRef = useRef<Room | null>(null);
  const audioRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<RoomStatus>('idle');
  const [message, setMessage] = useState('');
  const [tiles, setTiles] = useState<RoomTile[]>([]);
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);

  const refresh = useCallback((room: Room) => {
    if (roomRef.current !== room) return;
    const next: RoomTile[] = [];
    const add = (p: Participant, local: boolean) => {
      const name = local ? 'You' : p.name || 'Colleague';
      const screen = p.getTrackPublication(Track.Source.ScreenShare);
      if (screen?.track && !screen.isMuted) {
        next.push({ key: `${p.identity}:screen`, name: `${name} (screen)`, local, screen: true, track: screen.track as LocalTrack | RemoteTrack });
      }
      const cam = p.getTrackPublication(Track.Source.Camera);
      next.push({
        key: `${p.identity}:camera`,
        name,
        local,
        screen: false,
        track: cam?.track && !cam.isMuted ? (cam.track as LocalTrack | RemoteTrack) : null,
      });
    };
    add(room.localParticipant, true);
    room.remoteParticipants.forEach((p) => add(p, false));
    setTiles(next);
    setMicOn(room.localParticipant.isMicrophoneEnabled);
    setCamOn(room.localParticipant.isCameraEnabled);
    setScreenOn(room.localParticipant.isScreenShareEnabled);
    if (room.state === ConnectionState.Connected) setStatus('joined');
    else if (room.state === ConnectionState.Reconnecting) setStatus('reconnecting');
  }, []);

  const leave = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (audioRef.current) audioRef.current.innerHTML = '';
    setTiles([]);
    setMicOn(false);
    setCamOn(false);
    setScreenOn(false);
    setStatus('idle');
    setMessage('');
    if (room) {
      room.removeAllListeners();
      await room.disconnect().catch(() => undefined);
    }
  }, []);

  useEffect(() => () => void leave(), [leave]);

  const join = useCallback(
    async (roomCode: string) => {
      await leave();
      setStatus('joining');
      try {
        const res = await apiPost<{ configured?: boolean; url?: string; token?: string | null }>('/api/v1/calls/voip-token', { roomName: roomCode });
        if (!res?.configured || !res.token || !res.url) {
          setStatus('unavailable');
          setMessage('Team video is not switched on yet. Ask an Owner or the Office Admin, or add a Zoom, Teams or Google Meet link to this meeting.');
          return;
        }
        const room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        const update = () => refresh(room);
        room
          .on(RoomEvent.TrackSubscribed, (track) => {
            if (track.kind === Track.Kind.Audio && audioRef.current) audioRef.current.appendChild(track.attach());
            update();
          })
          .on(RoomEvent.TrackUnsubscribed, (track) => {
            track.detach().forEach((el) => el.remove());
            update();
          })
          .on(RoomEvent.ParticipantConnected, update)
          .on(RoomEvent.ParticipantDisconnected, update)
          .on(RoomEvent.LocalTrackPublished, update)
          .on(RoomEvent.LocalTrackUnpublished, update)
          .on(RoomEvent.TrackMuted, update)
          .on(RoomEvent.TrackUnmuted, update)
          .on(RoomEvent.Reconnecting, update)
          .on(RoomEvent.Reconnected, update)
          .on(RoomEvent.Disconnected, () => {
            if (roomRef.current !== room) return;
            roomRef.current = null;
            setTiles([]);
            setStatus('left');
            setMessage('You are no longer in the room.');
          });
        await room.connect(res.url, res.token);
        holdUpdatesWhile(() => room.state !== ConnectionState.Disconnected);
        await room.startAudio().catch(() => undefined);
        await room.localParticipant.setMicrophoneEnabled(true).catch(() => setMessage('Allow the microphone in your browser so others can hear you.'));
        refresh(room);
      } catch (err) {
        roomRef.current = null;
        setStatus('failed');
        const status = (err as { status?: number })?.status;
        setMessage(status && err instanceof Error ? err.message : 'Could not join the room. Check your connection and try again.');
      }
    },
    [leave, refresh],
  );

  const toggle = useCallback(
    async (what: 'mic' | 'camera' | 'screen') => {
      const room = roomRef.current;
      if (!room) return;
      const me = room.localParticipant;
      setMessage('');
      try {
        if (what === 'mic') await me.setMicrophoneEnabled(!me.isMicrophoneEnabled);
        else if (what === 'camera') await me.setCameraEnabled(!me.isCameraEnabled);
        else await me.setScreenShareEnabled(!me.isScreenShareEnabled);
      } catch {
        setMessage(
          what === 'screen'
            ? 'Screen sharing was cancelled or blocked by the browser.'
            : `Allow the ${what === 'mic' ? 'microphone' : 'camera'} in your browser, then try again.`,
        );
      }
      refresh(room);
    },
    [refresh],
  );

  return { status, message, tiles, micOn, camOn, screenOn, audioRef, join, leave, toggle };
}
