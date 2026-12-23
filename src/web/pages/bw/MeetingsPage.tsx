import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import { useTeamRoom, type RoomTile } from '../../lib/useTeamRoom';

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

function VideoTile({ tile }: { tile: RoomTile }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const { track } = tile;
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <div className="relative rounded-xl overflow-hidden bg-[#0C192C] border border-white/10 aspect-video flex items-center justify-center">
      {track ? (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={tile.local}
          className={`w-full h-full ${tile.screen ? 'object-contain' : 'object-cover'} ${tile.local && !tile.screen ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="w-14 h-14 rounded-full bg-[#0E6954]/40 border border-[#D7B158]/40 flex items-center justify-center text-lg font-bold text-[#ECD9A2]">
          {tile.name.slice(0, 2).toUpperCase()}
        </div>
      )}
      <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-black/70 text-[11px] font-semibold text-white">{tile.name}</span>
    </div>
  );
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
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [searchParams] = useSearchParams();
  const invitedRoom = (searchParams.get('room') || '').trim().toUpperCase();
  const room = useTeamRoom();
  const inRoom = room.status === 'joined' || room.status === 'reconnecting';

  // Create / schedule form
  const [title, setTitle] = useState('');
  const [permanentRef, setPermanentRef] = useState('');
  const [participantsText, setParticipantsText] = useState('');
  const [scheduledAt, setScheduledAt] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [extProvider, setExtProvider] = useState<string>('zoom');
  const [extUrl, setExtUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadMeetings = useCallback(async () => {
    try {
      const res = await apiGet<{ meetings?: TeamMeeting[] }>(`/api/v1/meetings${invitedRoom ? `?room=${encodeURIComponent(invitedRoom)}` : ''}`);
      const list = Array.isArray(res?.meetings) ? res.meetings : [];
      setMeetings(list);
      if (!activeRoom) {
        const liveOne =
          list.find((m) => invitedRoom && m.roomCode.toUpperCase() === invitedRoom) || list.find((m) => m.status === 'live') || list[0] || null;
        if (liveOne) setActiveRoom(liveOne);
      }
    } catch {
      // silent graceful load
    }
  }, [activeRoom, invitedRoom]);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings]);
  useLiveReload(loadMeetings, ['meetings']);

  async function startInstantRoom() {
    setBusy(true);
    try {
      const res = await apiPost<{ meeting?: TeamMeeting }>('/api/v1/meetings', {
        title: title.trim() || `Meeting with ${user?.name || 'Betterway'}`,
        status: 'live',
        permanentRef: permanentRef.trim() || undefined,
        participants: participantsText,
      });
      if (res?.meeting) {
        setActiveRoom(res.meeting);
        setMeetings((prev) => [res.meeting!, ...prev]);
        setTab('room');
        toast.success('Room is open. Copy the invite and send it to your colleagues.');
        void room.join(res.meeting.roomCode);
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

  async function updateRoomStatus(meeting: TeamMeeting, status: 'live' | 'ended' | 'scheduled') {
    try {
      const res = await apiPatch<{ meeting?: TeamMeeting }>(`/api/v1/meetings/${encodeURIComponent(meeting.roomCode)}/status`, {
        status,
      });
      if (res?.meeting) {
        setMeetings((prev) => prev.map((m) => (m.roomCode === meeting.roomCode ? res.meeting! : m)));
        if (activeRoom?.roomCode === meeting.roomCode) setActiveRoom(res.meeting);
        if (status === 'ended') void room.leave();
        toast.success(status === 'ended' ? 'Meeting ended' : 'Meeting updated');
      }
    } catch (err) {
      toast.error(err);
    }
  }

  async function copyRoomInvite(meeting: TeamMeeting) {
    const inviteUrl = `${window.location.origin}/meetings?room=${encodeURIComponent(meeting.roomCode)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedCode(meeting.roomCode);
      toast.success('Invite copied');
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
        eyebrow="Company Operations"
        title="Team Meetings"
        subtitle="Open a video room with colleagues, or plan a meeting with a Zoom, Teams or Google Meet link."
        actions={
          <CorporateActionButton
            variant="primary"
            size="sm"
            loading={busy}
            icon={<Video className="w-3.5 h-3.5" />}
            onClick={startInstantRoom}
          >
            Start a meeting now
          </CorporateActionButton>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Live Rooms Now" value={liveCount} hint="Open right now" tone="emerald" />
        <MetricTile label="Scheduled Reviews" value={scheduledCount} hint="Upcoming team briefings" tone="navy" />
        <MetricTile label="BW-REF Linked" value={linkedCount} hint="Linked to a case" tone="gold" />
        <MetricTile label="Total Room History" value={meetings.length} hint="All meetings you can see" tone="default" />
      </div>

      <AnimatedTabRail
        layoutIdPrefix="meetings-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'room', label: 'Meeting room', icon: <Video className="w-3.5 h-3.5" />, count: liveCount },
          { id: 'schedule', label: 'Schedule', icon: <Calendar className="w-3.5 h-3.5" />, count: meetings.length },
          { id: 'connectors', label: 'Zoom, Teams, Meet', icon: <ExternalLink className="w-3.5 h-3.5" /> },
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
                    {activeRoom ? `Room ${activeRoom.roomCode}` : 'Meeting room'}
                  </div>
                  <h2 className="text-base font-bold mt-0.5">
                    {activeRoom ? activeRoom.title : 'Start a meeting, or choose one from Schedule'}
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

              <div ref={room.audioRef} className="hidden" aria-hidden="true" />
              {room.tiles.length > 0 ? (
                <div className={`grid gap-2 ${room.tiles.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                  {room.tiles.map((tile) => (
                    <VideoTile key={tile.key} tile={tile} />
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#0C192C] border border-white/10 aspect-video flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <div className="text-sm text-slate-200 max-w-md">
                    {room.status === 'joining'
                      ? 'Joining the room…'
                      : room.message ||
                        (activeRoom?.status === 'ended'
                          ? 'This meeting has ended.'
                          : activeRoom
                            ? 'Join to talk to everyone in this room. Your browser asks for the microphone first; the camera stays off until you turn it on.'
                            : 'Start a meeting to open a room.')}
                  </div>
                  {activeRoom && activeRoom.status !== 'ended' && (
                    <CorporateActionButton
                      variant="gold"
                      size="sm"
                      loading={room.status === 'joining'}
                      icon={<Video className="w-3.5 h-3.5" />}
                      onClick={() => void room.join(activeRoom.roomCode)}
                    >
                      Join room
                    </CorporateActionButton>
                  )}
                </div>
              )}
              {room.message && room.tiles.length > 0 && <div className="text-xs text-amber-300">{room.message}</div>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!inRoom}
                    onClick={() => void room.toggle('camera')}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      room.camOn ? 'bg-[#0E6954] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {room.camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                    {room.camOn ? 'Camera On' : 'Camera Off'}
                  </button>
                  <button
                    type="button"
                    disabled={!inRoom}
                    onClick={() => void room.toggle('mic')}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      room.micOn ? 'bg-[#0E6954] text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {room.micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    {room.micOn ? 'Mic On' : 'Mic Muted'}
                  </button>
                  <button
                    type="button"
                    disabled={!inRoom}
                    onClick={() => void room.toggle('screen')}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      room.screenOn ? 'bg-[#D7B158] text-[#070E1A]' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    <MonitorUp className="w-3.5 h-3.5" />
                    {room.screenOn ? 'Stop Share' : 'Share Screen'}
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
                      {inRoom && (
                        <button
                          type="button"
                          onClick={() => void room.leave()}
                          className="h-9 px-3 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        >
                          Leave
                        </button>
                      )}
                      {activeRoom.status !== 'ended' && (
                        <button
                          type="button"
                          onClick={() => updateRoomStatus(activeRoom, 'ended')}
                          className="h-9 px-3.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <PhoneOff className="w-3.5 h-3.5" /> End for everyone
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </SpotlightSurface>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <SectionCard title="Invited" actions={<Users className="w-4 h-4 text-[#0E6954]" />}>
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
          <SectionCard title="Schedule a meeting">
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
                placeholder="Names or emails, separated by commas, or: all staff"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Agenda"
                className="sm:col-span-2 lg:col-span-3 h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <CorporateActionButton type="submit" variant="primary" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
                Schedule Meeting
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Meetings (${meetings.length})`}>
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
                          if (activeRoom?.roomCode !== m.roomCode) void room.leave();
                          setActiveRoom(m);
                          setTab('room');
                        }}
                      >
                        Open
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
                    Start a meeting there, then paste its link below so the team finds it here.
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

          <SectionCard title="Add a meeting link">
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
                Save link
              </CorporateActionButton>
            </form>
          </SectionCard>
        </div>
      )}
    </CorporatePageTransition>
  );
}
