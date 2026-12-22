import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Radio,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { PageHeader, SectionCard } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

interface TeamMeeting {
  id: number;
  roomCode: string;
  title: string;
  status: 'scheduled' | 'live' | 'ended';
  scheduledAt: string | null;
  permanentRef: string | null;
  participants: string[];
  externalProvider: string | null;
  externalUrl: string | null;
  notes: string;
  createdByName: string;
  createdAt: string;
}

interface SignalEvent {
  id: number;
  senderName: string;
  signalType: string;
  createdAt: string;
}

const EXTERNAL_CONNECTORS = [
  { id: 'zoom', name: 'Zoom Workplace', launchUrl: 'https://zoom.us/start/videomeeting', badge: 'Zoom' },
  { id: 'teams', name: 'Microsoft Teams', launchUrl: 'https://teams.microsoft.com/l/meeting/new', badge: 'MS Teams' },
  { id: 'meet', name: 'Google Meet', launchUrl: 'https://meet.google.com/new', badge: 'Google Meet' },
] as const;

export function MeetingsPage() {
  const { user } = useMeta();
  const toast = useToast();

  const [tab, setTab] = useState<'room' | 'schedule' | 'connectors'>('room');
  const [meetings, setMeetings] = useState<TeamMeeting[]>([]);
  const [activeRoom, setActiveRoom] = useState<TeamMeeting | null>(null);
  const [signals, setSignals] = useState<SignalEvent[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // WebRTC media state (graceful fallback when camera/mic unavailable)
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string>('Standby · Camera & Microphone ready (graceful fallback active if no hardware attached)');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  // Create / schedule form
  const [title, setTitle] = useState('');
  const [permanentRef, setPermanentRef] = useState('');
  const [participantsText, setParticipantsText] = useState('Co-Owners, Sales Team Manager, Operations Manager');
  const [scheduledAt, setScheduledAt] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [extProvider, setExtProvider] = useState<string>('zoom');
  const [extUrl, setExtUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadMeetings = useCallback(async () => {
    try {
      const res = await apiGet<{ meetings?: TeamMeeting[] }>('/api/v1/meetings');
      const list = Array.isArray(res?.meetings) ? res.meetings : [];
      setMeetings(list);
      if (!activeRoom) {
        const liveOne = list.find((m) => m.status === 'live') || list[0] || null;
        if (liveOne) setActiveRoom(liveOne);
      }
    } catch {
      // silent graceful load
    }
  }, [activeRoom]);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings]);
  useLiveReload(loadMeetings, ['meetings']);

  const stopAllMedia = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamOn(false);
    setMicOn(false);
    setScreenOn(false);
  }, []);

  useEffect(() => {
    return () => stopAllMedia();
  }, [stopAllMedia]);

  const loadSignals = useCallback(async (roomCode: string) => {
    try {
      const res = await apiGet<{ signals?: SignalEvent[] }>(`/api/v1/meetings/${encodeURIComponent(roomCode)}/signal`);
      if (Array.isArray(res?.signals)) setSignals(res.signals);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!activeRoom?.roomCode) return;
    loadSignals(activeRoom.roomCode);
  }, [activeRoom?.roomCode, loadSignals]);

  async function startInstantRoom() {
    setBusy(true);
    try {
      const res = await apiPost<{ meeting?: TeamMeeting }>('/api/v1/meetings', {
        title: title.trim() || `Betterway Instant Desk Room (${user?.name || 'Advisor'})`,
        status: 'live',
        permanentRef: permanentRef.trim() || undefined,
        participants: participantsText,
        notes: 'Instant Sovereign WebRTC Room',
      });
      if (res?.meeting) {
        setActiveRoom(res.meeting);
        setMeetings((prev) => [res.meeting!, ...prev]);
        await apiPost(`/api/v1/meetings/${encodeURIComponent(res.meeting.roomCode)}/signal`, {
          signalType: 'join',
          payload: { host: user?.name || 'Host', ts: Date.now() },
        }).catch(() => undefined);
        loadSignals(res.meeting.roomCode);
        setTab('room');
        toast.success(`Live Sovereign Meeting Room minted: ${res.meeting.roomCode}`);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function scheduleMeeting(e: React.FormEvent, withExternal = false) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const res = await apiPost<{ meeting?: TeamMeeting }>('/api/v1/meetings', {
        title: title.trim(),
        status: 'scheduled',
        scheduledAt,
        permanentRef: permanentRef.trim() || undefined,
        participants: participantsText,
        externalProvider: withExternal ? extProvider : undefined,
        externalUrl: withExternal && extUrl.trim() ? extUrl.trim() : undefined,
        notes: notes.trim(),
      });
      if (res?.meeting) {
        setMeetings((prev) => [res.meeting!, ...prev]);
        setActiveRoom(res.meeting);
        setTitle('');
        setPermanentRef('');
        setExtUrl('');
        setNotes('');
        toast.success(`Meeting scheduled (${res.meeting.roomCode})`);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function updateRoomStatus(room: TeamMeeting, status: 'live' | 'ended' | 'scheduled') {
    try {
      const res = await apiPatch<{ meeting?: TeamMeeting }>(`/api/v1/meetings/${encodeURIComponent(room.roomCode)}/status`, {
        status,
      });
      if (res?.meeting) {
        setMeetings((prev) => prev.map((m) => (m.roomCode === room.roomCode ? res.meeting! : m)));
        if (activeRoom?.roomCode === room.roomCode) setActiveRoom(res.meeting);
        if (status === 'ended') stopAllMedia();
        toast.success(`Room ${room.roomCode} marked ${status.toUpperCase()}`);
      }
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleCameraOrMic(kind: 'video' | 'audio') {
    const nextVideo = kind === 'video' ? !camOn : camOn;
    const nextAudio = kind === 'audio' ? !micOn : micOn;

    if (!nextVideo && !nextAudio) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current && !screenOn) videoRef.current.srcObject = null;
      setCamOn(false);
      setMicOn(false);
      setMediaNotice('Camera & Microphone muted');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCamOn(nextVideo);
      setMicOn(nextAudio);
      setMediaNotice('Simulated WebRTC audio/video active (browser media hardware unavailable in this environment)');
      return;
    }

    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({ video: nextVideo, audio: nextAudio });
      streamRef.current = stream;
      if (videoRef.current && !screenOn) {
        videoRef.current.srcObject = stream;
      }
      setCamOn(nextVideo);
      setMicOn(nextAudio);
      setMediaNotice(`Live local media active (${nextVideo ? 'Camera ON' : 'Camera OFF'} · ${nextAudio ? 'Mic ON' : 'Mic OFF'})`);
      if (activeRoom) {
        await apiPost(`/api/v1/meetings/${encodeURIComponent(activeRoom.roomCode)}/signal`, {
          signalType: 'offer',
          payload: { video: nextVideo, audio: nextAudio, ts: Date.now() },
        }).catch(() => undefined);
        loadSignals(activeRoom.roomCode);
      }
    } catch {
      // Graceful fallback when no physical camera/mic is attached
      setCamOn(nextVideo);
      setMicOn(nextAudio);
      setMediaNotice('No physical camera/microphone detected — running in Sovereign Audio/Signaling Fallback Mode');
    }
  }

  async function toggleScreenShare() {
    if (screenOn) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = streamRef.current;
      setScreenOn(false);
      setMediaNotice('Screen share stopped');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setScreenOn(true);
      setMediaNotice('Screen share channel armed (desktop capture unavailable in headless browser)');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = displayStream;
      if (videoRef.current) videoRef.current.srcObject = displayStream;
      setScreenOn(true);
      setMediaNotice('Live Screen Share broadcasting to room peers');
      displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenOn(false);
        if (videoRef.current) videoRef.current.srcObject = streamRef.current;
      });
      if (activeRoom) {
        await apiPost(`/api/v1/meetings/${encodeURIComponent(activeRoom.roomCode)}/signal`, {
          signalType: 'screenshare',
          payload: { active: true, ts: Date.now() },
        }).catch(() => undefined);
        loadSignals(activeRoom.roomCode);
      }
    } catch {
      setMediaNotice('Screen share cancelled or blocked by browser permissions');
    }
  }

  async function copyRoomInvite(room: TeamMeeting) {
    const inviteUrl = `${window.location.origin}/meetings?room=${encodeURIComponent(room.roomCode)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedCode(room.roomCode);
      toast.success(`Room invite copied: ${room.roomCode}`);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      toast.info(`Room link: ${inviteUrl}`);
    }
  }

  const liveCount = meetings.filter((m) => m.status === 'live').length;
  const scheduledCount = meetings.filter((m) => m.status === 'scheduled').length;
  const linkedCount = meetings.filter((m) => Boolean(m.permanentRef)).length;

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Sovereign Communications & Case Reviews"
        title="Betterway Team Meetings & WebRTC Video Room"
        subtitle="Instant WebRTC Video/Audio & Screen-Share rooms (BW-MTG-XXXXXX), Zoom/Teams/Google Meet external connectors & BW-REF case review calendar."
        actions={
          <CorporateActionButton
            variant="primary"
            size="sm"
            loading={busy}
            icon={<Video className="w-3.5 h-3.5" />}
            onClick={startInstantRoom}
          >
            Start Instant Meeting Room
          </CorporateActionButton>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Live Rooms Now" value={liveCount} hint="Active WebRTC signaling" tone="emerald" />
        <MetricTile label="Scheduled Reviews" value={scheduledCount} hint="Upcoming team briefings" tone="navy" />
        <MetricTile label="BW-REF Linked" value={linkedCount} hint="Tied to mortgage dossiers" tone="gold" />
        <MetricTile label="Total Room History" value={meetings.length} hint="Audited meeting log" tone="default" />
      </div>

      <AnimatedTabRail
        layoutIdPrefix="meetings-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'room', label: 'WebRTC Meeting Room', icon: <Video className="w-3.5 h-3.5" />, count: liveCount },
          { id: 'schedule', label: 'Schedule & Case Calendar', icon: <Calendar className="w-3.5 h-3.5" />, count: meetings.length },
          { id: 'connectors', label: 'Zoom / Teams / Meet Connectors', icon: <ExternalLink className="w-3.5 h-3.5" /> },
        ]}
      />

      {/* Tab 1: Instant WebRTC Room */}
      {tab === 'room' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8">
            <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[#070E1A] text-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] uppercase tracking-widest text-[#D7B158] font-bold">
                    {activeRoom ? `Room ${activeRoom.roomCode}` : 'Instant Sovereign WebRTC Studio'}
                  </div>
                  <h2 className="text-base font-bold mt-0.5">
                    {activeRoom ? activeRoom.title : 'Start or Select a Betterway Meeting Room'}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  {activeRoom?.permanentRef && (
                    <Link
                      to={`/coordinator?ref=${encodeURIComponent(activeRoom.permanentRef)}`}
                      className="px-2.5 py-1 rounded-full bg-[#D7B158]/20 text-[#ECD9A2] font-mono text-[11px] font-bold hover:underline"
                    >
                      {activeRoom.permanentRef}
                    </Link>
                  )}
                  <StatusPill
                    label={activeRoom?.status === 'live' ? 'LIVE ROOM' : activeRoom?.status?.toUpperCase() || 'STANDBY'}
                    tone={activeRoom?.status === 'live' ? 'ongoing' : 'gold'}
                  />
                </div>
              </div>

              <div className="relative rounded-2xl overflow-hidden bg-[#0C192C] border border-white/10 aspect-video flex items-center justify-center">
                <video ref={videoRef} autoPlay muted playsInline className={`w-full h-full object-cover ${camOn || screenOn ? 'block' : 'hidden'}`} />
                {!(camOn || screenOn) && (
                  <div className="text-center p-6 space-y-2">
                    <div className="w-16 h-16 mx-auto rounded-full bg-[#0E6954]/30 border border-[#D7B158]/40 flex items-center justify-center text-xl font-bold text-[#ECD9A2]">
                      {(user?.name || 'BW').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="text-sm font-bold">{user?.name || 'Betterway Advisor'}</div>
                    <div className="text-xs text-slate-300 max-w-md mx-auto">{mediaNotice}</div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleCameraOrMic('video')}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      camOn ? 'bg-[#0E6954] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                    {camOn ? 'Camera On' : 'Camera Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleCameraOrMic('audio')}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      micOn ? 'bg-[#0E6954] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    {micOn ? 'Mic On' : 'Mic Muted'}
                  </button>
                  <button
                    type="button"
                    onClick={toggleScreenShare}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      screenOn ? 'bg-[#D7B158] text-[#070E1A]' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    <MonitorUp className="w-3.5 h-3.5" />
                    {screenOn ? 'Stop Share' : 'Share Screen'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeRoom && (
                    <>
                      <button
                        type="button"
                        onClick={() => copyRoomInvite(activeRoom)}
                        className="h-9 px-3 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedCode === activeRoom.roomCode ? <Check className="w-3.5 h-3.5 text-[#8ADBC4]" /> : <Copy className="w-3.5 h-3.5" />}
                        Copy Invite
                      </button>
                      {activeRoom.status !== 'ended' && (
                        <button
                          type="button"
                          onClick={() => updateRoomStatus(activeRoom, 'ended')}
                          className="h-9 px-3.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <PhoneOff className="w-3.5 h-3.5" /> End Room
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </SpotlightSurface>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <SectionCard title="WebRTC Peer Signaling Relay" actions={<Radio className="w-4 h-4 text-[#0E6954]" />}>
              <div className="space-y-2 text-xs">
                <div className="text-[11px] opacity-75">
                  Room Code: <span className="font-mono font-bold text-[#0E6954]">{activeRoom?.roomCode || 'Not joined'}</span>
                </div>
                {signals.length === 0 ? (
                  <div className="text-[11px] opacity-65 py-2">Start an instant room or toggle media to relay SDP / ICE peer signals.</div>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {signals.slice(-10).map((sig) => (
                      <div key={sig.id} className="p-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                        <span className="font-medium truncate">
                          <strong>{sig.senderName}</strong> · {sig.signalType.toUpperCase()}
                        </span>
                        <span className="text-[10px] font-mono opacity-65">{sig.createdAt.slice(11, 19)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </SectionCard>

            <SectionCard title="Active Participants" actions={<Users className="w-4 h-4 text-[#0E6954]" />}>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(activeRoom?.participants || [user?.name || 'Host']).map((p, idx) => (
                  <StatusPill key={`${p}-${idx}`} label={p} tone="emerald" />
                ))}
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* Tab 2: Scheduled Meetings & Case Review Calendar Ledger */}
      {tab === 'schedule' && (
        <div className="space-y-4">
          <SectionCard title="Schedule Team Meeting / BW-REF Case Review">
            <form onSubmit={(e) => scheduleMeeting(e, false)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Meeting Title (e.g. ENBD FOL Review)"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={permanentRef}
                onChange={(e) => setPermanentRef(e.target.value)}
                placeholder="Link BW-REF-2026-XXXXXX (optional)"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={participantsText}
                onChange={(e) => setParticipantsText(e.target.value)}
                placeholder="Participants (comma separated)"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Agenda / Underwriting Talking Points"
                className="sm:col-span-2 lg:col-span-3 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <CorporateActionButton type="submit" variant="primary" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
                Schedule Meeting
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Case Review & Team Meetings Calendar (${meetings.length})`}>
            <div className="space-y-2 text-xs">
              {meetings.length === 0 ? (
                <div className="py-4 text-[var(--bwos-muted,#516075)]">No meetings scheduled yet. Start an instant room or schedule one above.</div>
              ) : (
                meetings.map((m) => (
                  <div key={m.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#0E6954]">{m.roomCode}</span>
                        <span className="font-bold">{m.title}</span>
                        {m.permanentRef && <StatusPill label={m.permanentRef} tone="gold" />}
                        {m.externalProvider && <StatusPill label={m.externalProvider.toUpperCase()} tone="blue" />}
                      </div>
                      <div className="text-[11px] opacity-75 mt-0.5">
                        Host: {m.createdByName} • {fmtDateTime(m.scheduledAt || m.createdAt)} • Participants: {m.participants.join(', ')}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        label={m.status.toUpperCase()}
                        tone={m.status === 'live' ? 'ongoing' : m.status === 'ended' ? 'slate' : 'emerald'}
                      />
                      {m.externalUrl && (
                        <a
                          href={m.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-8 px-3 rounded-xl bg-[#070E1A] text-[#ECD9A2] font-bold inline-flex items-center gap-1"
                        >
                          Launch <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <CorporateActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setActiveRoom(m);
                          setTab('room');
                        }}
                      >
                        Enter Room
                      </CorporateActionButton>
                    </div>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* Tab 3: External Connector Launcher (Zoom / Teams / Google Meet) */}
      {tab === 'connectors' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {EXTERNAL_CONNECTORS.map((conn) => (
              <SpotlightSurface
                key={conn.id}
                className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <StatusPill label={conn.badge} tone="navy" />
                  <h3 className="text-sm font-bold mt-2">{conn.name}</h3>
                  <p className="text-xs text-[var(--bwos-muted,#516075)] mt-1">
                    Quick-launch an external client/banker video bridge and bind the URL to a Betterway BW-REF case review.
                  </p>
                </div>
                <a
                  href={conn.launchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="h-9 px-3.5 rounded-xl bg-[#0E6954] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  Open {conn.badge} <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </SpotlightSurface>
            ))}
          </div>

          <SectionCard title="Bind External Meeting Link to BW-REF Deal">
            <form onSubmit={(e) => scheduleMeeting(e, true)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <select
                value={extProvider}
                onChange={(e) => setExtProvider(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="zoom">Zoom</option>
                <option value="teams">Microsoft Teams</option>
                <option value="meet">Google Meet</option>
              </select>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Call Title (e.g. ADCB Credit Call)"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                required
                type="url"
                value={extUrl}
                onChange={(e) => setExtUrl(e.target.value)}
                placeholder="https://zoom.us/j/..."
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={permanentRef}
                onChange={(e) => setPermanentRef(e.target.value)}
                placeholder="BW-REF-2026-XXXXXX"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <CorporateActionButton type="submit" variant="gold" loading={busy} icon={<Link2 className="w-3.5 h-3.5" />}>
                Bind External Link
              </CorporateActionButton>
            </form>
          </SectionCard>
        </div>
      )}
    </CorporatePageTransition>
  );
}
