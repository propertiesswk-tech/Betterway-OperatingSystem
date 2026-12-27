import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import {
  Activity,
  ArrowLeft,
  Calculator,
  CalendarCheck2,
  CheckCircle2,
  Delete,
  FolderLock,
  Headphones,
  Inbox,
  Landmark,
  Mail,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { BwLogo } from '../../components/BwBrand';
import { EditablePhoto } from '../../components/PhotoEditor';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime, fmtMoney, fmtRelativeTime } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { startOutboundCall, waLink } from '../../lib/pbxLive';
import { DemoBar } from '../../components/demo/DemoBar';
import { holdUpdatesWhile } from '../../lib/autoUpdate';
import { useToast } from '../../lib/toast';
import { StatusPill } from '../../components/os/UiKit';
import { ActionButton, CorporateFooterBar, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';
import { WhatsAppWebMessenger } from './WhatsAppWebMessenger';

interface VaultLead {
  id: number;
  vault_ref: string;
  phone_last4: string;
  community_area: string;
  mortgage_purpose: string;
  loan_band: string;
  status: string;
  assigned_user_id?: number | null;
  share_mode?: string;
}

interface ChatThread {
  id: number;
  title: string;
  kind: string;
  description?: string;
  last_read_id?: number;
}

interface ChatMessage {
  id: number;
  sender_name?: string;
  body: string;
  created_at?: string;
}

interface TeamOption {
  id: number;
  name: string;
  email?: string;
  designation?: string;
  avatar_url?: string | null;
}

interface ExternalFeedItem {
  phoneKey: string;
  phoneE164: string;
  displayName: string;
  caseRef?: string;
  vaultLocked?: boolean;
  lastMessagePreview: string;
  lastMessageAt: string;
}

interface LiveCallSignal {
  id: string;
  callId?: string;
  roomName: string;
  roomId?: string;
  title: string;
  video: boolean;
  kind?: 'video' | 'voice';
  callerId: string;
  callerName: string;
  calleeId?: string;
  calleeName?: string;
  status: 'ringing' | 'accepted' | 'declined' | 'missed' | 'cancelled' | 'ended';
  group?: {
    title: string;
    invitees: Array<{ id: string; name: string }>;
    joined: string[];
    declined: string[];
  };
}

interface ActiveLiveKitSession {
  callId: string;
  roomName: string;
  title: string;
  isVideo: boolean;
  configured: boolean;
  url: string;
  connState: 'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'ended';
  micOn: boolean;
  camOn: boolean;
  peers: Array<{ identity: string; name: string }>;
  errorMsg?: string;
}

type InsideTab = 'vault' | 'chat' | 'external' | 'calls' | 'myday';
type ChatFilter = 'all' | 'direct' | 'groups' | 'unread';

const DIALPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'] as const;
const TERMINAL_CALL_STATES = new Set(['declined', 'missed', 'cancelled', 'ended']);

export function InsideApp() {
  const { user, demo, bwRole, isOwner } = useMeta();
  const toast = useToast();

  const [tab, setTab] = useState<InsideTab>('vault');
  const [sseStatus, setSseStatus] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const [bootstrap, setBootstrap] = useState<{
    unreadNotifications?: number;
    openTasks?: number;
    threads?: ChatThread[];
    eibor?: { threeMonth?: number };
  } | null>(null);
  const [summary, setSummary] = useState<{ today?: string; myCases?: number; myLogins?: number } | null>(null);
  const [vaultLeads, setVaultLeads] = useState<VaultLead[]>([]);
  const [calls, setCalls] = useState<Array<Record<string, unknown>>>([]);
  const [cdrs, setCdrs] = useState<Array<Record<string, unknown>>>([]);
  const [tasks, setTasks] = useState<Array<Record<string, unknown>>>([]);
  const [team, setTeam] = useState<TeamOption[]>([]);

  // Chat state + Filter Tabs + Create Custom Group Modal
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupKind, setGroupKind] = useState<'group' | 'dm' | 'channel'>('group');
  const [groupMembers, setGroupMembers] = useState<number[]>([]);

  // Cloud PBX WebRTC Softphone Dialpad
  const [dialPhone, setDialPhone] = useState('');
  const [dialName, setDialName] = useState('');
  const [dialLeadId, setDialLeadId] = useState<string | undefined>(undefined);
  const [smsPhone, setSmsPhone] = useState('');
  const [smsMessage, setSmsMessage] = useState('');
  const [externalFeed, setExternalFeed] = useState<ExternalFeedItem[]>([]);

  // Vault Quick-Assign Drawer
  const [assignLead, setAssignLead] = useState<VaultLead | null>(null);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignBrief, setAssignBrief] = useState('');
  const [assignShare, setAssignShare] = useState(false);

  // Real LiveKit WebRTC Session + Incoming Call Ringing Modal
  const [liveKitOverlay, setLiveKitOverlay] = useState<ActiveLiveKitSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<LiveCallSignal | null>(null);
  const [callPickerOpen, setCallPickerOpen] = useState(false);
  const [groupCallIds, setGroupCallIds] = useState<number[]>([]);

  const lkRoomRef = useRef<Room | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const audioSinkRef = useRef<HTMLDivElement | null>(null);
  const videoGridRef = useRef<HTMLDivElement | null>(null);

  // Quick EMI estimator
  const [quickPrice, setQuickPrice] = useState('2500000');
  const [quickLtv, setQuickLtv] = useState('80');
  const [quickRate, setQuickRate] = useState('4.24');

  const teardownLiveKitMedia = useCallback(async () => {
    const existing = lkRoomRef.current;
    lkRoomRef.current = null;
    if (existing) {
      existing.removeAllListeners();
      await existing.disconnect().catch(() => {});
    }
    if (audioSinkRef.current) audioSinkRef.current.innerHTML = '';
    if (videoGridRef.current) videoGridRef.current.innerHTML = '';
  }, []);

  useEffect(() => {
    return () => {
      void teardownLiveKitMedia();
    };
  }, [teardownLiveKitMedia]);

  const syncVideoDom = useCallback((room: Room, wantCam: boolean) => {
    const container = videoGridRef.current;
    if (!container) return;
    container.innerHTML = '';

    for (const p of room.remoteParticipants.values()) {
      const pub = p.getTrackPublication(Track.Source.Camera);
      if (pub?.track && !pub.isMuted) {
        const wrapper = document.createElement('div');
        wrapper.className = 'relative rounded-xl overflow-hidden bg-black aspect-video';
        const el = pub.track.attach() as HTMLVideoElement;
        el.autoplay = true;
        el.playsInline = true;
        el.className = 'w-full h-full object-cover';
        const badge = document.createElement('div');
        badge.className = 'absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-black/70 text-[10px] font-bold text-white';
        badge.textContent = p.name || p.identity;
        wrapper.appendChild(el);
        wrapper.appendChild(badge);
        container.appendChild(wrapper);
      }
    }

    if (wantCam) {
      const localPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      if (localPub?.track) {
        const wrapper = document.createElement('div');
        wrapper.className = 'relative rounded-xl overflow-hidden bg-black aspect-video border border-[#D7B158]/40';
        const el = localPub.track.attach() as HTMLVideoElement;
        el.autoplay = true;
        el.playsInline = true;
        el.muted = true;
        el.className = 'w-full h-full object-cover scale-x-[-1]';
        const badge = document.createElement('div');
        badge.className = 'absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-black/70 text-[10px] font-bold text-[#D7B158]';
        badge.textContent = 'You';
        wrapper.appendChild(el);
        wrapper.appendChild(badge);
        container.appendChild(wrapper);
      }
    }
  }, []);

  const connectLiveKitWebRtc = useCallback(
    async (opts: {
      callId: string;
      roomName: string;
      title: string;
      isVideo: boolean;
      isOutgoingRinging?: boolean;
    }) => {
      await teardownLiveKitMedia();
      activeCallIdRef.current = opts.callId;

      setLiveKitOverlay({
        callId: opts.callId,
        roomName: opts.roomName,
        title: opts.title,
        isVideo: opts.isVideo,
        configured: true,
        url: '',
        connState: opts.isOutgoingRinging ? 'ringing' : 'connecting',
        micOn: true,
        camOn: opts.isVideo,
        peers: [],
      });

      const tokRes = await apiPost<{
        ok?: boolean;
        configured?: boolean;
        url?: string;
        token?: string | null;
      }>('/api/v1/calls/voip-token', { roomName: opts.roomName }).catch(() => ({
        configured: false,
        url: '',
        token: null,
      }));

      if (!tokRes?.configured || !tokRes.token || !tokRes.url) {
        setLiveKitOverlay((prev) =>
          prev
            ? {
                ...prev,
                configured: false,
                connState: 'ended',
                errorMsg: 'Team calling is not switched on. Ask an Owner or the Office Admin to switch it on.',
              }
            : null,
        );
        return;
      }

      const room = new Room({ adaptiveStream: true, dynacast: true });
      lkRoomRef.current = room;

      const refreshParticipants = () => {
        const peers = [...room.remoteParticipants.values()].map((p) => ({
          identity: p.identity,
          name: p.name || 'Betterway Colleague',
        }));
        setLiveKitOverlay((prev) => {
          if (!prev) return null;
          let nextState = prev.connState;
          if (room.state === ConnectionState.Reconnecting) nextState = 'reconnecting';
          else if (room.state === ConnectionState.Connected) {
            if (peers.length > 0 || prev.connState !== 'ringing') nextState = 'connected';
          }
          syncVideoDom(room, prev.camOn);
          return { ...prev, peers, connState: nextState, url: tokRes.url || prev.url };
        });
      };

      room
        .on(RoomEvent.Connected, refreshParticipants)
        .on(RoomEvent.ParticipantConnected, refreshParticipants)
        .on(RoomEvent.ParticipantDisconnected, refreshParticipants)
        .on(RoomEvent.Reconnecting, refreshParticipants)
        .on(RoomEvent.Reconnected, refreshParticipants)
        .on(RoomEvent.LocalTrackPublished, refreshParticipants)
        .on(RoomEvent.LocalTrackUnpublished, refreshParticipants)
        .on(RoomEvent.TrackMuted, refreshParticipants)
        .on(RoomEvent.TrackUnmuted, refreshParticipants)
        .on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Audio && audioSinkRef.current) {
            const audioEl = track.attach() as HTMLAudioElement;
            audioEl.autoplay = true;
            audioSinkRef.current.appendChild(audioEl);
            void room.startAudio().catch(() => {});
          }
          refreshParticipants();
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((el) => el.remove());
          refreshParticipants();
        })
        .on(RoomEvent.Disconnected, () => {
          setLiveKitOverlay((prev) => (prev ? { ...prev, connState: 'ended' } : null));
        });

      try {
        await room.connect(tokRes.url, tokRes.token);
        holdUpdatesWhile(() => room.state !== ConnectionState.Disconnected);
        await room.startAudio().catch(() => {});
        await room.localParticipant.setMicrophoneEnabled(true).catch((micErr) => {
          toast.warn(`Microphone permission required: ${micErr instanceof Error ? micErr.message : 'check browser permissions'}`);
        });
        if (opts.isVideo) {
          await room.localParticipant.setCameraEnabled(true).catch(() => {
            setLiveKitOverlay((prev) => (prev ? { ...prev, camOn: false } : null));
          });
        }
        refreshParticipants();
      } catch (err) {
        await teardownLiveKitMedia();
        setLiveKitOverlay((prev) =>
          prev
            ? {
                ...prev,
                connState: 'ended',
                errorMsg: 'Could not join the call. Check your connection and try again.',
              }
            : null,
        );
        toast.error('Could not join the call');
      }
    },
    [syncVideoDom, teardownLiveKitMedia, toast],
  );

  const loadMessages = useCallback(async (tid: number) => {
    try {
      const res = await apiGet<{ messages?: ChatMessage[] }>(`/api/chat/threads/${tid}/messages`);
      setMessages(Array.isArray(res?.messages) ? res.messages : []);
    } catch {
      setMessages([]);
    }
  }, []);

  const loadAll = useCallback(async () => {
    const [boot, vault, callRes, cdrRes, sumRes, taskRes, teamRes, waRes] = await Promise.all([
      apiGet<typeof bootstrap>('/api/inside/bootstrap').catch(() => null),
      apiGet<{ leads?: VaultLead[] }>('/api/inside/vault').catch(() => null),
      apiGet<{ calls?: Array<Record<string, unknown>> }>('/api/inside/calls').catch(() => null),
      apiGet<{ calls?: Array<Record<string, unknown>> }>('/api/pbx/cdrs').catch(() => null),
      apiGet<typeof summary>('/api/inside/summary').catch(() => null),
      apiGet<{ tasks?: Array<Record<string, unknown>> }>('/api/home/tasks').catch(() => null),
      apiGet<{ members?: TeamOption[] }>('/api/team').catch(() => null),
      apiGet<{ threads?: ExternalFeedItem[] }>('/api/chat/whatsapp').catch(() => null),
    ]);
    if (boot) {
      setBootstrap(boot);
      const tList = Array.isArray(boot.threads) ? boot.threads : [];
      setThreads(tList);
      if (tList[0] && !activeThreadId) {
        setActiveThreadId(tList[0].id);
        loadMessages(tList[0].id);
      }
    }
    if (waRes) setExternalFeed(Array.isArray(waRes.threads) ? waRes.threads : []);
    if (vault) setVaultLeads(Array.isArray(vault.leads) ? vault.leads : []);
    if (callRes) setCalls(Array.isArray(callRes.calls) ? callRes.calls : []);
    if (cdrRes) setCdrs(Array.isArray(cdrRes.calls) ? cdrRes.calls : []);
    if (sumRes) setSummary(sumRes);
    if (taskRes) setTasks(Array.isArray(taskRes.tasks) ? taskRes.tasks : []);
    if (teamRes?.members) {
      setTeam(teamRes.members);
      if (teamRes.members[0] && !assignUserId) setAssignUserId(String(teamRes.members[0].id));
    }
  }, [activeThreadId, assignUserId, loadMessages]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/inside/stream', { withCredentials: true });
    es.addEventListener('ready', () => setSseStatus('live'));
    es.addEventListener('notification', () => loadAll());
    es.addEventListener('chat', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data || '{}')) as {
          type?: string;
          threadId?: number;
          call?: LiveCallSignal;
        };
        if (parsed.type === 'call' && parsed.call) {
          const c = parsed.call;
          const callId = String(c.id || c.callId || '');
          const meStr = user?.id ? String(user.id) : '';
          if (activeCallIdRef.current === callId) {
            if (TERMINAL_CALL_STATES.has(c.status)) {
              toast.info(`Call ${c.status}`);
              activeCallIdRef.current = null;
              void teardownLiveKitMedia();
              setLiveKitOverlay(null);
            } else if (c.status === 'accepted') {
              setLiveKitOverlay((prev) => (prev ? { ...prev, connState: 'connected' } : null));
            }
            return;
          }
          if (TERMINAL_CALL_STATES.has(c.status)) {
            setIncomingCall((prev) => (prev && String(prev.id) === callId ? null : prev));
            return;
          }
          if (meStr && String(c.callerId) !== meStr) {
            const forMe = c.group
              ? c.group.invitees.some((i) => String(i.id) === meStr) &&
                !c.group.joined.includes(meStr) &&
                !c.group.declined.includes(meStr)
              : !c.calleeId || String(c.calleeId) === meStr;
            if (forMe && c.status === 'ringing') {
              setIncomingCall(c);
            }
          }
          return;
        }
      } catch {
        /* fallback to message refresh */
      }
      if (activeThreadId) loadMessages(activeThreadId);
    });
    es.onerror = () => setSseStatus('offline');
    return () => es.close();
  }, [activeThreadId, loadAll, loadMessages, teardownLiveKitMedia, toast, user?.id]);

  const colleagues = useMemo(
    () => team.filter((m) => Number(m.id) !== Number(user?.id ?? 0)),
    [team, user?.id],
  );

  const filteredThreads = useMemo(() => {
    if (chatFilter === 'direct') return threads.filter((t) => t.kind === 'dm');
    if (chatFilter === 'groups') return threads.filter((t) => t.kind !== 'dm');
    if (chatFilter === 'unread') return threads.filter((t) => !t.last_read_id || Number(t.last_read_id) === 0);
    return threads;
  }, [threads, chatFilter]);

  async function revealAndDial(lead: VaultLead) {
    try {
      if (!isOwner) {
        // An Owner shared this number with the assigned person: record the call and open the phone app.
        const res = await apiPost<{ dial: string }>('/api/v1/pbx/call', { vaultId: lead.id });
        window.location.href = `tel:${res.dial.replace(/[^\d+]/g, '')}`;
        toast.success('Call recorded. Finish dialling in your phone app.');
        return;
      }
      const res = await apiPost<{ phone?: string; clientName?: string }>(
        `/api/crm-vault/leads/${lead.id}/reveal`,
        { reason: 'Betterway Inside Live Calling' },
      );
      if (res?.phone) {
        setDialPhone(res.phone);
        setDialName(res.clientName || lead.vault_ref);
        setDialLeadId(String(lead.id));
        toast.success('Number opened. This was recorded.');
      }
    } catch (err) {
      toast.error(err);
    }
  }

  async function quickDial(e: React.FormEvent) {
    e.preventDefault();
    if (!dialPhone.trim()) return;
    const res = await startOutboundCall({
      phone: dialPhone.trim(),
      contactName: dialName.trim() || dialPhone.trim(),
      leadId: dialLeadId,
    });
    if (res.ok) {
      toast.success(res.message);
      loadAll();
    } else {
      toast.warn(res.message);
    }
  }

  async function callColleagueOrGroup(
    target: { calleeId?: number; userIds?: number[]; threadId?: number; title?: string },
    isVideo: boolean,
  ) {
    try {
      const res = await apiPost<{
        ok?: boolean;
        id?: number;
        roomName?: string;
        url?: string;
        call?: LiveCallSignal;
      }>('/api/v1/calls', {
        action: 'start',
        entity: target.threadId ? 'chat_thread' : target.calleeId || target.userIds?.length ? 'team_call' : 'inside',
        record_id: target.threadId ?? target.calleeId ?? 0,
        title: target.title || dialName || 'Betterway Team Call',
        ...(target.calleeId ? { callee_user_id: target.calleeId } : {}),
        ...(target.userIds && target.userIds.length ? { user_ids: target.userIds } : {}),
        kind: isVideo ? 'video' : 'voice',
        video: isVideo,
      });
      const callId = String(res?.call?.id ?? res?.id ?? Date.now());
      const roomName = res?.call?.roomName || res?.roomName || `bw-room-${callId}`;
      const hasRingingTarget = Boolean(target.calleeId || (target.userIds && target.userIds.length) || target.threadId);
      setCallPickerOpen(false);
      setGroupCallIds([]);
      await connectLiveKitWebRtc({
        callId,
        roomName,
        title: res?.call?.title || target.title || 'Betterway Team Call',
        isVideo,
        isOutgoingRinging: hasRingingTarget,
      });
      toast.success(
        hasRingingTarget
          ? `Ringing ${res?.call?.title || target.title || 'colleague'}…`
          : 'Call room is open',
      );
      loadAll();
    } catch (err) {
      toast.error(err, 'Could not start call');
    }
  }

  async function answerIncomingCall() {
    if (!incomingCall) return;
    const c = incomingCall;
    setIncomingCall(null);
    const callId = String(c.id || c.callId || '');
    const isVideo = Boolean(c.video || c.kind === 'video');
    await apiPost('/api/v1/calls', { action: 'accept', callId }).catch(() => {});
    await connectLiveKitWebRtc({
      callId,
      roomName: c.roomName || c.roomId || `bw-room-${callId}`,
      title: c.group ? c.group.title : c.callerName || c.title || 'Betterway Team Call',
      isVideo,
      isOutgoingRinging: false,
    });
  }

  async function declineIncomingCall() {
    if (!incomingCall) return;
    const callId = String(incomingCall.id || incomingCall.callId || '');
    setIncomingCall(null);
    await apiPost('/api/v1/calls', { action: 'decline', callId }).catch(() => {});
  }

  async function hangupActiveLiveKitCall() {
    const cid = activeCallIdRef.current;
    activeCallIdRef.current = null;
    await teardownLiveKitMedia();
    setLiveKitOverlay(null);
    if (cid && /^\d+$/.test(cid)) {
      await apiPost('/api/v1/calls', { action: 'end', callId: cid }).catch(() => {});
    }
  }

  async function toggleLiveKitMic() {
    if (!liveKitOverlay) return;
    const nextMic = !liveKitOverlay.micOn;
    if (lkRoomRef.current) {
      await lkRoomRef.current.localParticipant.setMicrophoneEnabled(nextMic).catch(() => {});
    }
    setLiveKitOverlay((prev) => (prev ? { ...prev, micOn: nextMic } : null));
  }

  async function toggleLiveKitCam() {
    if (!liveKitOverlay) return;
    const nextCam = !liveKitOverlay.camOn;
    if (lkRoomRef.current) {
      await lkRoomRef.current.localParticipant.setCameraEnabled(nextCam).catch(() => {});
      syncVideoDom(lkRoomRef.current, nextCam);
    }
    setLiveKitOverlay((prev) => (prev ? { ...prev, camOn: nextCam } : null));
  }

  async function createCustomGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    try {
      const res = await apiPost<{ thread?: ChatThread }>('/api/chat/threads', {
        title: groupTitle.trim(),
        kind: groupKind,
        description: groupDesc.trim(),
        memberIds: groupMembers,
      });
      setGroupTitle('');
      setGroupDesc('');
      setGroupMembers([]);
      setGroupModalOpen(false);
      if (res?.thread?.id) {
        setThreads((prev) => [res.thread!, ...prev]);
        setActiveThreadId(res.thread.id);
        loadMessages(res.thread.id);
      }
      toast.success('Team chat group created');
    } catch (err) {
      toast.error(err);
    }
  }

  async function sendChatMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThreadId || !chatText.trim()) return;
    try {
      await apiPost(`/api/chat/threads/${activeThreadId}/messages`, { body: chatText.trim() });
      setChatText('');
      loadMessages(activeThreadId);
    } catch (err) {
      toast.error(err);
    }
  }

  async function sendExternalReply(e: React.FormEvent) {
    e.preventDefault();
    if (!smsPhone.trim() || !smsMessage.trim()) return;
    try {
      await apiPost(`/api/chat/whatsapp/${encodeURIComponent(smsPhone.trim())}`, { mode: 'WHATSAPP', body: smsMessage.trim() });
      window.open(waLink(smsPhone, smsMessage.trim()), '_blank', 'noopener,noreferrer');
      setSmsMessage('');
      toast.success('Saved here and opened in WhatsApp. Press send there.');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function submitVaultAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!assignLead || !assignUserId) return;
    try {
      await apiPost(`/api/crm-vault/leads/${assignLead.id}/assign`, {
        user_id: Number(assignUserId),
        advisor_brief: assignBrief.trim() || undefined,
        share_mode: assignShare ? 'unmasked' : 'masked',
      });
      toast.success(`${assignLead.vault_ref} assigned`);
      setAssignShare(false);
      setAssignLead(null);
      setAssignBrief('');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  const priceNum = Number(quickPrice) || 0;
  const loanNum = Math.round(priceNum * ((Number(quickLtv) || 80) / 100));
  const monthlyRate = (Number(quickRate) || 4.24) / 100 / 12;
  const nMonths = 25 * 12;
  const monthlyEmiAed =
    loanNum > 0
      ? monthlyRate > 0
        ? (loanNum * monthlyRate * Math.pow(1 + monthlyRate, nMonths)) / (Math.pow(1 + monthlyRate, nMonths) - 1)
        : loanNum / nMonths
      : 0;

  const activeThread = threads.find((t) => t.id === activeThreadId);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#070E1A] text-white flex flex-col">
      {/* Hidden DOM container for subscribed WebRTC remote audio tracks */}
      <div ref={audioSinkRef} className="hidden" aria-hidden="true" />

      {demo && <DemoBar />}
      <header className="h-16 px-4 sm:px-6 border-b border-white/10 bg-[#070E1A]/95 backdrop-blur-md flex items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <BwLogo variant="nav" style={{ height: 26 }} tone="dark" />
          <div className="hidden sm:block h-5 w-px bg-white/15" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#D7B158] truncate">Betterway Inside</div>
            <div className="text-[10px] text-slate-300 truncate">
              Team chat, calls and protected clients{sseStatus === 'offline' ? ' · Reconnecting…' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ActionButton variant="gold" size="sm" icon={<Video className="w-3.5 h-3.5" />} onClick={() => setCallPickerOpen(true)}>
            Team Call
          </ActionButton>
          <Link to="/home">
            <ActionButton variant="ghost" size="sm" className="text-white hover:bg-white/10" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
              OS Desktop
            </ActionButton>
          </Link>
          <EditablePhoto name={user?.name} email={user?.email} photo={user?.avatar_url ?? undefined} size={36} />
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile
            label="Calls"
            value={Math.max(calls.length, cdrs.length)}
            hint={`${bwRole || 'Advisor'} desk`}
            tone="emerald"
            icon={<PhoneCall className="w-4 h-4" />}
          />
          <StatTile
            label="Protected clients"
            value={vaultLeads.length}
            hint="In your vault"
            tone="gold"
            icon={<FolderLock className="w-4 h-4" />}
          />
          <StatTile
            label="My Open cases and bank submissions"
            value={`${summary?.myCases ?? 0} / ${summary?.myLogins ?? 0}`}
            hint={bootstrap?.eibor?.threeMonth ? `3M EIBOR ${bootstrap.eibor.threeMonth}%` : 'Cases / bank logins'}
            tone="navy"
            icon={<Landmark className="w-4 h-4" />}
          />
          <StatTile
            label="Unread Alerts / Tasks"
            value={`${bootstrap?.unreadNotifications ?? 0} / ${bootstrap?.openTasks ?? 0}`}
            hint={sseStatus === 'live' ? 'Up to date' : 'Reconnecting'}
            tone="emerald"
            icon={<Activity className="w-4 h-4" />}
          />
        </div>

        <TabsBar
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'vault', label: 'Clients & dial pad', count: vaultLeads.length },
            { id: 'chat', label: 'Team Chat', count: threads.length },
            { id: 'external', label: 'Client WhatsApp', count: externalFeed.length },
            { id: 'calls', label: 'Calls', count: colleagues.length },
            { id: 'myday', label: 'My Day', count: tasks.length },
          ]}
        />

        {/* Tab 1: Vault & Cloud PBX WebRTC Softphone Dialpad */}
        {tab === 'vault' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="space-y-5">
              <SectionCard title="Dial pad" subtitle="Records the call, then opens your phone app">
                <form onSubmit={quickDial} className="space-y-3 text-[#070E1A]">
                  <input
                    type="text"
                    value={dialName}
                    onChange={(e) => setDialName(e.target.value)}
                    placeholder="Client name or number"
                    className="w-full h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="tel"
                      required
                      value={dialPhone}
                      onChange={(e) => setDialPhone(e.target.value)}
                      placeholder="+971 50 000 0000"
                      className="flex-1 h-10 px-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                    />
                    <button
                      type="button"
                      onClick={() => setDialPhone((p) => p.slice(0, -1))}
                      className="w-10 h-10 rounded-xl bg-slate-200 flex items-center justify-center cursor-pointer"
                      aria-label="Backspace digit"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Interactive DTMF Keypad */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {DIALPAD_KEYS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDialPhone((p) => `${p}${k}`)}
                        className="h-9 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:bg-[#0E6954]/15 border border-slate-200 font-mono font-bold text-sm cursor-pointer"
                      >
                        {k}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <ActionButton type="submit" variant="primary" size="md" icon={<PhoneCall className="w-4 h-4" />}>
                      Call
                    </ActionButton>
                    <ActionButton
                      type="button"
                      variant="gold"
                      size="md"
                      icon={<Video className="w-4 h-4" />}
                      onClick={() => setCallPickerOpen(true)}
                    >
                      Call Team
                    </ActionButton>
                  </div>
                </form>
              </SectionCard>

              <SectionCard title="On-Call EMI Estimator" subtitle="Instant indicative repayments while speaking">
                <div className="space-y-3 text-xs text-[var(--bwos-ink,#070E1A)]">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-semibold opacity-75">Property (AED)</label>
                      <input
                        type="number"
                        value={quickPrice}
                        onChange={(e) => setQuickPrice(e.target.value)}
                        className="w-full h-9 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold opacity-75">LTV %</label>
                      <input
                        type="number"
                        value={quickLtv}
                        onChange={(e) => setQuickLtv(e.target.value)}
                        className="w-full h-9 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold opacity-75">Rate %</label>
                      <input
                        type="number"
                        step="0.01"
                        value={quickRate}
                        onChange={(e) => setQuickRate(e.target.value)}
                        className="w-full h-9 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] text-[#070E1A] border border-slate-300 font-mono"
                      />
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#0E6954] text-white flex items-center justify-between">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider opacity-80">Indicative Monthly EMI (25y)</div>
                      <div className="text-lg font-bold font-mono">{fmtMoney(monthlyEmiAed)}</div>
                    </div>
                    <Calculator className="w-6 h-6 text-[#D7B158]" />
                  </div>
                </div>
              </SectionCard>
            </div>

            <div className="lg:col-span-2">
              <SectionCard
                title={`Private clients (${vaultLeads.length})`}
                subtitle="Contact details stay hidden. Each time a number is opened, it is recorded."
                actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}
              >
                {vaultLeads.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">No private clients waiting.</div>
                ) : (
                  <div className="space-y-2.5 text-xs text-[#070E1A]">
                    {vaultLeads.map((lead) => (
                      <div key={lead.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold flex items-center gap-2">
                            <span className="font-mono text-[#0E6954]">{lead.vault_ref}</span>
                            <span>••• {lead.phone_last4}</span>
                            <StatusBadge status={lead.status} />
                          </div>
                          <div className="text-[11px] opacity-75">
                            {lead.community_area || 'Dubai'} · {lead.mortgage_purpose || 'Mortgage'} · {lead.loan_band || 'Standard'}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isOwner || lead.share_mode === 'unmasked' ? (
                            <ActionButton variant="secondary" size="sm" icon={<PhoneCall className="w-3.5 h-3.5" />} onClick={() => revealAndDial(lead)}>
                              {isOwner ? 'Show number' : 'Call'}
                            </ActionButton>
                          ) : (
                            <span className="text-[11px] opacity-75">Ask an Owner to share the number</span>
                          )}
                          {isOwner && (
                            <ActionButton variant="gold" size="sm" icon={<UserPlus className="w-3.5 h-3.5" />} onClick={() => setAssignLead(lead)}>
                              Quick-Assign
                            </ActionButton>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          </div>
        )}

        {/* Tab 2: WhatsApp-Style Internal & External Staff Messenger */}
        {tab === 'chat' && (
          <WhatsAppWebMessenger
            onStartCall={(target, isVideo) =>
              void callColleagueOrGroup(
                { threadId: target.threadId, title: target.title },
                isVideo,
              )
            }
          />
        )}

        {/* Tab 3: Unified External Lines Inbox (WhatsApp / Email / Client Portal) */}
        {tab === 'external' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2">
              <SectionCard
                title="Client WhatsApp"
                subtitle="Messages saved here by you and your team"
                actions={<Inbox className="w-4 h-4 text-[#0E6954]" />}
              >
                <div className="space-y-2.5 text-xs text-[#070E1A]">
                  {externalFeed.length === 0 && (
                    <div className="py-8 text-center text-slate-500">No client conversations yet.</div>
                  )}
                  {externalFeed.map((item) => (
                    <div key={item.phoneKey} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-bold">
                          {item.vaultLocked ? (
                            <ShieldCheck className="w-3.5 h-3.5 text-[#8F6B17]" />
                          ) : (
                            <MessageCircle className="w-3.5 h-3.5 text-[#0E6954]" />
                          )}
                          <span>{item.displayName}</span>
                        </div>
                        {item.caseRef && <StatusPill label={item.caseRef} tone="gold" />}
                      </div>
                      <p className="opacity-85 leading-relaxed">{item.lastMessagePreview}</p>
                      <div className="text-[10px] opacity-65">{fmtRelativeTime(item.lastMessageAt)}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>

            <SectionCard title="Write to a client" subtitle="Opens in WhatsApp, where you press send">
              <form onSubmit={sendExternalReply} className="space-y-3 text-xs text-[#070E1A]">
                <input
                  required
                  value={smsPhone}
                  onChange={(e) => setSmsPhone(e.target.value)}
                  placeholder="+971 50 000 0000"
                  className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                />
                <textarea
                  required
                  rows={4}
                  value={smsMessage}
                  onChange={(e) => setSmsMessage(e.target.value)}
                  placeholder="Write your message…"
                  className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                />
                <ActionButton type="submit" variant="primary" size="md" className="w-full" icon={<Send className="w-3.5 h-3.5" />}>
                  Open in WhatsApp
                </ActionButton>
              </form>
            </SectionCard>
          </div>
        )}

        {/* Tab 4: LiveKit Team Voice/Video Directory + PBX CDR Call Recordings */}
        {tab === 'calls' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-1">
              <SectionCard
                title={`Colleagues (${colleagues.length})`}
                subtitle="Voice and video calls, one person or a group"
                actions={
                  <ActionButton variant="gold" size="sm" icon={<Users className="w-3.5 h-3.5" />} onClick={() => setCallPickerOpen(true)}>
                    Group Call
                  </ActionButton>
                }
              >
                {colleagues.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500">No other colleagues active yet.</div>
                ) : (
                  <div className="space-y-2 text-xs text-[#070E1A]">
                    {colleagues.map((m) => (
                      <div
                        key={m.id}
                        className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StaffPhoto name={m.name} email={m.email} photo={m.avatar_url ?? undefined} size={32} />
                          <div className="min-w-0">
                            <div className="font-bold truncate">{m.name}</div>
                            <div className="text-[10px] opacity-70 truncate">{m.designation || 'Betterway Team'}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void callColleagueOrGroup({ calleeId: m.id, title: m.name }, false)}
                            className="w-8 h-8 rounded-lg bg-[#0E6954] text-white flex items-center justify-center hover:bg-[#0B5443] cursor-pointer"
                            title={`Voice call ${m.name}`}
                            aria-label={`Voice call ${m.name}`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void callColleagueOrGroup({ calleeId: m.id, title: m.name }, true)}
                            className="w-8 h-8 rounded-lg bg-[#D7B158] text-[#070E1A] flex items-center justify-center hover:opacity-90 cursor-pointer"
                            title={`Video call ${m.name}`}
                            aria-label={`Video call ${m.name}`}
                          >
                            <Video className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>

            <div className="lg:col-span-2">
              <SectionCard
                title={`Call log (${Math.max(cdrs.length, calls.length)})`}
                subtitle="Client calls started from Betterway"
                actions={
                  <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadAll}>
                    Refresh
                  </ActionButton>
                }
              >
                {(cdrs.length ? cdrs : calls).length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No calls yet. Use the dial pad or call a colleague.
                  </div>
                ) : (
                  <div className="space-y-2 text-xs text-[#070E1A]">
                    {(cdrs.length ? cdrs : calls).map((c, idx) => (
                      <div key={String(c.id || idx)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[#0E6954]/12 text-[#0E6954] flex items-center justify-center">
                            <Headphones className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold">
                              {String(c.contact_name || c.destination || 'Outbound Call')} ·{' '}
                              <span className="font-mono text-[#0E6954]">{String(c.destination || '')}</span>
                            </div>
                            <div className="text-[11px] opacity-70">
                              {String(c.direction || 'out') === 'in' ? 'Incoming' : 'Outgoing'} • {fmtDateTime(c.created_at)}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          </div>
        )}

        {/* Tab 5: My Day */}
        {tab === 'myday' && (
          <SectionCard title={`My Open Desk Tasks (${tasks.length})`} actions={<CalendarCheck2 className="w-4 h-4 text-[#0E6954]" />}>
            {tasks.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">All clear — no pending tasks on your desk.</div>
            ) : (
              <div className="space-y-2 text-xs text-[#070E1A]">
                {tasks.map((t, idx) => (
                  <div key={String(t.id || idx)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                    <span className="font-semibold">{String(t.title || 'Task')}</span>
                    <StatusBadge status={t.status || 'Todo'} />
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        )}
      </main>

      {/* Team Call Colleague Picker Modal */}
      {callPickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full rounded-2xl bg-[#0D1829] border border-white/15 p-5 space-y-4 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-[#D7B158]" /> Call your team
              </h3>
              <button type="button" onClick={() => setCallPickerOpen(false)} className="p-1 cursor-pointer" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              Select one or more colleagues to ring their Betterway Inside mobile app &amp; desktop instantly.
            </p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto p-2 rounded-xl bg-white/5 border border-white/10 text-xs">
              {colleagues.length === 0 ? (
                <div className="py-4 text-center text-slate-400">No colleagues available.</div>
              ) : (
                colleagues.map((m) => {
                  const checked = groupCallIds.includes(m.id);
                  return (
                    <label key={m.id} className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-white/5 cursor-pointer">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setGroupCallIds((prev) => (checked ? prev.filter((x) => x !== m.id) : [...prev, m.id]))
                          }
                          className="accent-[#0E6954]"
                        />
                        <StaffPhoto name={m.name} email={m.email} photo={m.avatar_url ?? undefined} size={28} />
                        <span className="truncate font-semibold">{m.name}</span>
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">{m.designation || 'Staff'}</span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <ActionButton
                variant="primary"
                size="md"
                disabled={groupCallIds.length === 0}
                icon={<Phone className="w-4 h-4" />}
                onClick={() =>
                  void callColleagueOrGroup(
                    groupCallIds.length === 1
                      ? { calleeId: groupCallIds[0], title: colleagues.find((c) => c.id === groupCallIds[0])?.name }
                      : { userIds: groupCallIds },
                    false,
                  )
                }
              >
                Voice Call ({groupCallIds.length})
              </ActionButton>
              <ActionButton
                variant="gold"
                size="md"
                disabled={groupCallIds.length === 0}
                icon={<Video className="w-4 h-4" />}
                onClick={() =>
                  void callColleagueOrGroup(
                    groupCallIds.length === 1
                      ? { calleeId: groupCallIds[0], title: colleagues.find((c) => c.id === groupCallIds[0])?.name }
                      : { userIds: groupCallIds },
                    true,
                  )
                }
              >
                Video Call ({groupCallIds.length})
              </ActionButton>
            </div>
          </div>
        </div>
      )}

      {/* Incoming Call Ringing Modal */}
      {incomingCall && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-sm w-full rounded-2xl bg-[#0B172A] border-2 border-[#D7B158] p-6 text-center space-y-4 text-white shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-full bg-[#0E6954]/25 border-2 border-[#D7B158] flex items-center justify-center animate-pulse">
              <PhoneIncoming className="w-7 h-7 text-[#D7B158]" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-[#D7B158] font-bold">
                Incoming {incomingCall.group ? 'Group ' : ''}
                {incomingCall.video || incomingCall.kind === 'video' ? 'Video' : 'Voice'} Call
              </div>
              <h3 className="text-lg font-bold mt-1">
                {incomingCall.group ? incomingCall.group.title : incomingCall.callerName || incomingCall.title}
              </h3>
              <div className="text-xs text-slate-300 mt-0.5">Betterway Inside</div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => void declineIncomingCall()}
                className="h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" /> Decline
              </button>
              <button
                type="button"
                onClick={() => void answerIncomingCall()}
                className="h-11 rounded-xl bg-[#0E6954] hover:bg-[#0B5443] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PhoneCall className="w-4 h-4" /> Answer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Custom Group Modal */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full rounded-2xl bg-[#0D1829] border border-white/15 p-5 space-y-3 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-[#D7B158]" /> Create Custom Chat Group / Channel
              </h3>
              <button type="button" onClick={() => setGroupModalOpen(false)} className="p-1 cursor-pointer" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={createCustomGroup} className="space-y-3 text-xs">
              <input
                required
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="Group Name (for example, Buyout cases)"
                className="w-full h-9 px-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-slate-400"
              />
              <select
                value={groupKind}
                onChange={(e) => setGroupKind(e.target.value as 'group' | 'dm' | 'channel')}
                className="w-full h-9 px-3 rounded-xl bg-[#070E1A] border border-white/15 text-white"
              >
                <option value="group">Team Group</option>
                <option value="dm">Direct Message</option>
                <option value="channel">Broadcast Channel</option>
              </select>
              <input
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                placeholder="Channel Purpose / Topic"
                className="w-full h-9 px-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-slate-400"
              />
              <div className="space-y-1 max-h-36 overflow-y-auto p-2 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Add Team Members</div>
                {team.map((m) => {
                  const checked = groupMembers.includes(m.id);
                  return (
                    <label key={m.id} className="flex items-center gap-2 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setGroupMembers((prev) => (checked ? prev.filter((id) => id !== m.id) : [...prev, m.id]))
                        }
                        className="accent-[#0E6954]"
                      />
                      <span>{m.name}</span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2">
                <ActionButton variant="secondary" size="sm" onClick={() => setGroupModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="gold" size="sm">
                  Create Group
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Vault Lead Quick-Assign Drawer */}
      {assignLead && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-[#0D1829] border-l border-white/15 p-6 text-white flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-[#D7B158] font-bold">Assign client</div>
                  <h3 className="text-base font-bold mt-0.5">{assignLead.vault_ref}</h3>
                </div>
                <button type="button" onClick={() => setAssignLead(null)} className="p-1 cursor-pointer" aria-label="Close drawer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 rounded-xl bg-white/5 text-xs space-y-1">
                <div>Area: <strong>{assignLead.community_area || 'Dubai'}</strong></div>
                <div>Purpose: <strong>{assignLead.mortgage_purpose || 'Residential Purchase'}</strong></div>
                <div>Loan Band: <strong>{assignLead.loan_band || 'Standard'}</strong></div>
              </div>
              <form onSubmit={submitVaultAssign} className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-300 mb-1">Assign Licensed Mortgage Advisor</label>
                  <select
                    value={assignUserId}
                    onChange={(e) => setAssignUserId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#070E1A] border border-white/15 text-white"
                  >
                    {team.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        {m.name} {m.designation ? `(${m.designation})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Advisor Handoff Brief</label>
                  <textarea
                    rows={3}
                    value={assignBrief}
                    onChange={(e) => setAssignBrief(e.target.value)}
                    placeholder="Key borrower requirements, target LTV or bank preference…"
                    className="w-full p-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-slate-400"
                  />
                </div>
                <label className="flex items-start gap-2 text-slate-200">
                  <input type="checkbox" checked={assignShare} onChange={(e) => setAssignShare(e.target.checked)} className="mt-0.5" />
                  <span>Share the client's name and number with this person. Leave it off to keep them hidden.</span>
                </label>
                <ActionButton type="submit" variant="gold" size="md" className="w-full" icon={<UserPlus className="w-4 h-4" />}>
                  Assign client
                </ActionButton>
              </form>
            </div>
            <div className="text-[10.5px] text-slate-400 pt-4 border-t border-white/10">
              Every assignment, and every time contact details are opened, is recorded.
            </div>
          </div>
        </div>
      )}

      {/* Active Real LiveKit WebRTC Call Panel */}
      {liveKitOverlay && (
        <div
          className="fixed bottom-4 right-4 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0B172A] border border-[#D7B158]/50 p-4 shadow-2xl space-y-3 text-white"
          role="dialog"
          aria-label="Team call"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest text-[#D7B158] font-bold">
                {liveKitOverlay.isVideo ? 'Video call' : 'Voice call'}
              </div>
              <div className="text-sm font-bold truncate">{liveKitOverlay.title}</div>
            </div>
            <StatusPill
              label={
                liveKitOverlay.connState === 'ringing'
                  ? 'RINGING…'
                  : liveKitOverlay.connState === 'connected'
                    ? `LIVE (${liveKitOverlay.peers.length + 1})`
                    : liveKitOverlay.connState.toUpperCase()
              }
              tone={liveKitOverlay.connState === 'connected' ? 'ongoing' : 'gold'}
            />
          </div>

          <div ref={videoGridRef} className="grid grid-cols-1 gap-2 empty:hidden" />

          <div className="p-3 rounded-xl bg-white/5 text-[11px] text-slate-300 space-y-1">
            {liveKitOverlay.errorMsg ? (
              <div className="text-amber-300">{liveKitOverlay.errorMsg}</div>
            ) : liveKitOverlay.peers.length > 0 ? (
              <div>
                Connected with:{' '}
                <strong>{liveKitOverlay.peers.map((p) => p.name).join(', ')}</strong>
              </div>
            ) : liveKitOverlay.connState === 'ringing' ? (
              <div>Ringing colleague device(s) on Betterway Inside…</div>
            ) : (
              <div>{liveKitOverlay.connState === 'ended' ? 'The call has ended.' : 'Waiting for colleagues to join…'}</div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void toggleLiveKitMic()}
                className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  liveKitOverlay.micOn ? 'bg-[#0E6954] text-white' : 'bg-white/10 text-slate-300'
                }`}
              >
                {liveKitOverlay.micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                {liveKitOverlay.micOn ? 'Mic On' : 'Muted'}
              </button>
              <button
                type="button"
                onClick={() => void toggleLiveKitCam()}
                className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  liveKitOverlay.camOn ? 'bg-[#0E6954] text-white' : 'bg-white/10 text-slate-300'
                }`}
              >
                {liveKitOverlay.camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                {liveKitOverlay.camOn ? 'Cam On' : 'Cam Off'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => void hangupActiveLiveKitCall()}
              className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" /> End Call
            </button>
          </div>
        </div>
      )}

      <CorporateFooterBar />
    </div>
  );
}
