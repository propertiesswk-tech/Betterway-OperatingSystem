'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellOff,
  BellRing,
  Briefcase,
  Building2,
  Check,
  CheckCheck,
  ExternalLink,
  Hash,
  Info,
  Lock,
  MapPin,
  Mic,
  Paperclip,
  Phone,
  PhoneCall,
  Pin,
  PinOff,
  Plus,
  Reply,
  Search,
  Send,
  Share2,
  ShieldAlert,
  Smile,
  Trash2,
  Users,
  Video,
  X,
} from '@/components/ui/icons';
import { StaffAvatar } from '@/components/os/UiKit';
import { AttachmentChips } from '@/components/os/AttachmentPicker';
import { startLiveKitCall } from '@/components/os/LiveKitCallOverlay';
import { OFFICIAL_ROSTER } from '@/lib/domain/staff';
import type { SessionUser } from '@/lib/domain/types';
import { uploadFilesToScope, type AttachmentItem } from '@/lib/workspace/attachments-types';
import {
  formatDubaiDayLabel,
  formatDubaiTime,
  formatDurationClock,
  type ChatMsgDto,
  type InsideChannelDef,
  type InsideCustomGroupDto,
} from './types';

const QUICK_REACTIONS = ['👍', '❤️', '✅', '🔥', '🙏'];
const COMPOSER_EMOJIS = ['👍', '✅', '🏦', '📄', '🔑', '📍', '🎉', '🙏', '📞', '⏱️', '🤝', '🏡'];

interface InternalWhatsAppPaneProps {
  user: SessionUser;
  activeThread: string;
  activeChannelDef: InsideChannelDef | null;
  activeCustomGroup: InsideCustomGroupDto | null;
  activeDmPeer: (typeof OFFICIAL_ROSTER)[number] | null;
  activePeerExt: string | null;
  messages: ChatMsgDto[];
  peerReadAt: string | null;
  peerDeliveredAt: string | null;
  typingUsers: string[];
  activeGroupCall: { id: string; video: boolean; joined: string[] } | null;
  isPinned: boolean;
  isMuted: boolean;
  forwardTargets: Array<{ id: string; label: string }>;
  onBackMobile: () => void;
  onTogglePin: (channel: string) => void;
  onToggleMute: (channel: string) => void;
  onSendMessage: (payload: {
    text: string;
    messageKind?: 'TEXT' | 'ALERT';
    metadata?: Record<string, unknown>;
    targetChannel?: string;
  }) => Promise<boolean>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onPbxCall: (args: { to: string; contactName?: string }) => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function InternalWhatsAppPane({
  user,
  activeThread,
  activeChannelDef,
  activeCustomGroup,
  activeDmPeer,
  activePeerExt,
  messages,
  peerReadAt,
  peerDeliveredAt,
  typingUsers,
  activeGroupCall,
  isPinned,
  isMuted,
  forwardTargets,
  onBackMobile,
  onTogglePin,
  onToggleMute,
  onSendMessage,
  onToggleReaction,
  onPbxCall,
  onToast,
}: InternalWhatsAppPaneProps) {
  const [body, setBody] = useState('');
  const [chatFiles, setChatFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<{ id: string; senderName: string; excerpt: string } | null>(null);
  const [showEmojiBar, setShowEmojiBar] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showCaseComposer, setShowCaseComposer] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showSearchInChat, setShowSearchInChat] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [forwardMsg, setForwardMsg] = useState<ChatMsgDto | null>(null);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [caseDraft, setCaseDraft] = useState({
    caseCode: 'BW-2026-041',
    bankName: 'Emirates NBD',
    loanAmount: 'AED 2,800,000',
    note: 'Pre-approval received — booking valuation.',
  });

  // Voice Note recording state
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recStartedMsRef = useRef<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingSentRef = useRef(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeThread]);

  // Stop active microphone stream and recording timer if pane unmounts mid-recording
  useEffect(() => {
    return () => {
      if (recTimerRef.current) {
        clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      const rec = mediaRecorderRef.current;
      if (rec) {
        try {
          rec.stream.getTracks().forEach((t) => t.stop());
          if (rec.state !== 'inactive') rec.stop();
        } catch {
          /* ignore */
        }
        mediaRecorderRef.current = null;
      }
    };
  }, []);

  // Clear typing flag on unmount or thread switch
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (isTypingSentRef.current) {
        isTypingSentRef.current = false;
        void fetch('/api/v1/chat/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: activeThread, typing: false }),
        }).catch(() => undefined);
      }
    };
  }, [activeThread]);

  const sendTypingSignal = useCallback(
    (active: boolean) => {
      if (active === isTypingSentRef.current) return;
      isTypingSentRef.current = active;
      void fetch('/api/v1/chat/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: activeThread, typing: active }),
      }).catch(() => undefined);
    },
    [activeThread],
  );

  const handleBodyChange = (val: string) => {
    setBody(val);
    if (val.trim().length > 0) {
      sendTypingSignal(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => sendTypingSignal(false), 3_500);
    } else {
      sendTypingSignal(false);
    }
  };

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (sending || (!body.trim() && chatFiles.length === 0)) return;
    setSending(true);
    try {
      let uploaded: AttachmentItem[] = [];
      if (chatFiles.length > 0) {
        uploaded = await uploadFilesToScope(chatFiles, 'inside-chat', `${activeThread}-${Date.now()}`);
      }
      const textToSend =
        body.trim() || `Shared ${uploaded.length} file${uploaded.length > 1 ? 's' : ''}: ${uploaded.map((u) => u.name).join(', ')}`;
      const ok = await onSendMessage({
        text: textToSend,
        metadata: {
          ...(uploaded.length > 0 ? { attachments: uploaded } : {}),
          ...(replyTo ? { replyTo } : {}),
        },
      });
      if (ok) {
        setBody('');
        setChatFiles([]);
        setReplyTo(null);
        setShowEmojiBar(false);
        sendTypingSignal(false);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Message send failed', 'err');
    } finally {
      setSending(false);
    }
  };

  const handleShareLocation = () => {
    setShowAttachMenu(false);
    const sendPin = (lat: number, lng: number, label: string) => {
      const mapsLink = `https://maps.google.com/?q=${lat},${lng}`;
      void onSendMessage({
        text: `Shared live location: ${label} (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        metadata: { cardType: 'LOCATION', lat, lng, mapsLink, ...(replyTo ? { replyTo } : {}) },
      });
      setReplyTo(null);
      onToast('Dubai location pin posted');
    };

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => sendPin(pos.coords.latitude, pos.coords.longitude, 'Live Dubai Field GPS'),
        () => sendPin(25.2367, 55.3112, 'Betterway HQ · Al Nasr Plaza, Oud Metha'),
        { timeout: 4000 },
      );
    } else {
      sendPin(25.2367, 55.3112, 'Betterway HQ · Al Nasr Plaza, Oud Metha');
    }
  };

  const handleShareCaseCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSendMessage({
      text: `${caseDraft.caseCode} · ${caseDraft.bankName} · ${caseDraft.loanAmount} — ${caseDraft.note}`,
      metadata: {
        cardType: 'CASE_CARD',
        caseCode: caseDraft.caseCode,
        bankName: caseDraft.bankName,
        loanAmount: caseDraft.loanAmount,
        ...(replyTo ? { replyTo } : {}),
      },
    });
    if (ok) {
      setShowCaseComposer(false);
      setReplyTo(null);
      onToast(`Posted Mortgage Case Card ${caseDraft.caseCode}`);
    }
  };

  const startVoiceRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onToast('Voice notes require microphone access in a modern browser.', 'err');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = [
        'audio/mp4',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      recStartedMsRef.current = Date.now();
      setRecordingSec(0);
      setRecording(true);
      recTimerRef.current = setInterval(() => {
        setRecordingSec(Math.floor((Date.now() - recStartedMsRef.current) / 1000));
      }, 500);
    } catch {
      onToast('Microphone permission denied. Allow microphone access to record voice notes.', 'err');
    }
  };

  const cancelVoiceRecording = () => {
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    const rec = mediaRecorderRef.current;
    if (rec) {
      rec.stream.getTracks().forEach((t) => t.stop());
      if (rec.state !== 'inactive') rec.stop();
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setRecording(false);
    setRecordingSec(0);
  };

  const finishAndSendVoiceNote = async () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    const durationSec = Math.max(1, Math.round((Date.now() - recStartedMsRef.current) / 1000));

    setSending(true);
    try {
      const blob = await new Promise<Blob>((resolve) => {
        rec.onstop = () => {
          const baseMime = (rec.mimeType || 'audio/webm').split(';')[0];
          resolve(new Blob(audioChunksRef.current, { type: baseMime }));
        };
        rec.stop();
      });
      rec.stream.getTracks().forEach((t) => t.stop());
      mediaRecorderRef.current = null;
      setRecording(false);
      setRecordingSec(0);

      const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'weba';
      const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' });
      const uploaded = await uploadFilesToScope([file], 'inside-chat', `${activeThread}-${Date.now()}`);
      await onSendMessage({
        text: `Voice note (${formatDurationClock(durationSec)})`,
        metadata: {
          cardType: 'VOICE_NOTE',
          voiceNote: { durationSec, mimeType: blob.type || 'audio/webm' },
          attachments: uploaded,
          ...(replyTo ? { replyTo } : {}),
        },
      });
      setReplyTo(null);
      onToast('Voice note sent');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Voice note upload failed', 'err');
    } finally {
      setSending(false);
    }
  };

  const visibleMessages = useMemo(() => {
    const q = inChatQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.body.toLowerCase().includes(q) ||
        m.sender_name.toLowerCase().includes(q) ||
        (m.metadata?.caseCode || '').toLowerCase().includes(q),
    );
  }, [messages, inChatQuery]);

  const groupedMessages = useMemo(() => {
    const groups: Array<{ day: string; items: ChatMsgDto[] }> = [];
    for (const msg of visibleMessages) {
      const day = formatDubaiDayLabel(msg.created_at);
      const last = groups[groups.length - 1];
      if (!last || last.day !== day) groups.push({ day, items: [msg] });
      else last.items.push(msg);
    }
    return groups;
  }, [visibleMessages]);

  const sharedAttachments = useMemo(() => {
    const list: AttachmentItem[] = [];
    for (const m of messages) {
      if (Array.isArray(m.metadata?.attachments)) {
        list.push(...m.metadata.attachments);
      }
    }
    return list.slice(-20).reverse();
  }, [messages]);

  const headerTitle = activeDmPeer
    ? activeDmPeer.name
    : activeCustomGroup
      ? activeCustomGroup.name
      : `#${activeChannelDef?.label || activeThread}`;

  const headerSubtitle =
    typingUsers.length > 0
      ? `${typingUsers.join(', ')} typing...`
      : activeDmPeer
        ? `${activeDmPeer.designation}${activePeerExt ? ` · PBX Ext ${activePeerExt}` : ''}`
        : activeCustomGroup
          ? `${activeCustomGroup.memberIds.length} members${activeCustomGroup.caseRef ? ` · ${activeCustomGroup.caseRef}` : ''}${activeCustomGroup.description ? ` · ${activeCustomGroup.description}` : ''}`
          : activeChannelDef?.desc || 'Betterway internal team channel';

  return (
    <div className="h-full flex bg-[#EFECE4] dark:bg-[#09111E] min-w-0 overflow-hidden">
      {/* Main Conversation Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* WhatsApp-Style Chat Header */}
        <header className="shrink-0 h-16 px-4 bg-white dark:bg-[#0E192B] border-b border-[#070E1A]/10 dark:border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back to chats"
              className="lg:hidden size-9 rounded-full hover:bg-[#F1EFE9] dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft size={16} />
            </button>
            {activeDmPeer ? (
              <div className="relative shrink-0">
                <StaffAvatar
                  name={activeDmPeer.name}
                  avatarUrl={activeDmPeer.avatarUrl}
                  initials={activeDmPeer.initials}
                  size="md"
                />
                <span className="absolute -bottom-0.5 -end-0.5 size-3 rounded-full bg-[#179373] border-2 border-white dark:border-[#0E192B]" />
              </div>
            ) : (
              <div className="size-10 rounded-full bg-[#070E1A] text-[#D7B158] flex items-center justify-center shrink-0">
                {activeChannelDef?.ownerOnly ? (
                  <Lock size={16} />
                ) : activeCustomGroup ? (
                  <Users size={16} className="text-[#179373]" />
                ) : (
                  <Hash size={17} className="text-[#179373]" />
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#070E1A] dark:text-white truncate">{headerTitle}</div>
              <div
                className={`text-[11px] truncate ${
                  typingUsers.length > 0
                    ? 'text-[#0E6954] dark:text-[#179373] font-extrabold'
                    : 'text-[#516075] dark:text-slate-400'
                }`}
              >
                {headerSubtitle}
              </div>
            </div>
          </div>

          {/* Header Quick Action Buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {activeDmPeer && activePeerExt && (
              <button
                type="button"
                onClick={() => void onPbxCall({ to: activePeerExt, contactName: activeDmPeer.name })}
                className="h-9 px-3 rounded-full bg-[#070E1A] hover:bg-[#13223A] text-[#D7B158] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition"
                title={`Call ${activeDmPeer.name} via PBX Ext ${activePeerExt}`}
              >
                <PhoneCall size={13} />
                <span className="hidden sm:inline font-mono-num">Ext {activePeerExt}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                activeDmPeer
                  ? startLiveKitCall({ calleeId: activeDmPeer.id, video: false })
                  : startLiveKitCall({ channel: activeThread, video: false })
              }
              className="size-9 rounded-full bg-[#0E6954] hover:bg-[#179373] text-white flex items-center justify-center cursor-pointer transition"
              title="HD Voice Call"
            >
              <Phone size={15} />
            </button>
            <button
              type="button"
              onClick={() =>
                activeDmPeer
                  ? startLiveKitCall({ calleeId: activeDmPeer.id, video: true })
                  : startLiveKitCall({ channel: activeThread, video: true })
              }
              className="size-9 rounded-full bg-[#F1EFE9] dark:bg-white/10 hover:bg-[#070E1A] hover:text-white text-[#070E1A] dark:text-white flex items-center justify-center cursor-pointer transition"
              title="HD Video Call"
            >
              <Video size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSearchInChat((v) => !v);
                setInChatQuery('');
              }}
              className={`size-9 rounded-full flex items-center justify-center cursor-pointer transition ${
                showSearchInChat
                  ? 'bg-[#070E1A] text-[#D7B158]'
                  : 'hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] dark:text-slate-300'
              }`}
              title="Search inside this chat"
            >
              <Search size={15} />
            </button>
            <button
              type="button"
              onClick={() => onTogglePin(activeThread)}
              className={`hidden sm:flex size-9 rounded-full items-center justify-center cursor-pointer transition ${
                isPinned
                  ? 'bg-[#D7B158]/20 text-[#8A6518] dark:text-[#D7B158]'
                  : 'hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] dark:text-slate-300'
              }`}
              title={isPinned ? 'Unpin chat' : 'Pin chat'}
            >
              {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
            </button>
            <button
              type="button"
              onClick={() => onToggleMute(activeThread)}
              className={`hidden sm:flex size-9 rounded-full items-center justify-center cursor-pointer transition ${
                isMuted
                  ? 'bg-red-500/15 text-red-600'
                  : 'hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] dark:text-slate-300'
              }`}
              title={isMuted ? 'Unmute notifications' : 'Mute notifications'}
            >
              {isMuted ? <BellOff size={14} /> : <BellRing size={14} />}
            </button>
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              className={`size-9 rounded-full flex items-center justify-center cursor-pointer transition ${
                showInfo
                  ? 'bg-[#070E1A] text-white'
                  : 'hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] dark:text-slate-300'
              }`}
              title="Chat details & media"
            >
              <Info size={15} />
            </button>
          </div>
        </header>

        {/* Active Desk Call Join Strip */}
        {activeGroupCall && (
          <div className="shrink-0 px-4 py-2 bg-[#0E6954] text-white flex items-center justify-between gap-3 text-xs">
            <div className="font-bold flex items-center gap-2">
              <PhoneCall size={14} />
              Live {activeGroupCall.video ? 'video' : 'voice'} huddle in progress ({activeGroupCall.joined.length} joined)
            </div>
            <button
              type="button"
              onClick={() => startLiveKitCall({ channel: activeThread, video: activeGroupCall.video })}
              className="px-3 py-1 rounded-full bg-white text-[#070E1A] font-extrabold text-[11px] cursor-pointer"
            >
              Join Now
            </button>
          </div>
        )}

        {/* In-Chat Search Bar */}
        {showSearchInChat && (
          <div className="shrink-0 px-4 py-2 bg-white dark:bg-[#0E192B] border-b border-[#070E1A]/10 dark:border-white/10 flex items-center gap-2">
            <Search size={14} className="text-[#516075]" />
            <input
              autoFocus
              value={inChatQuery}
              onChange={(e) => setInChatQuery(e.target.value)}
              placeholder="Search messages, case codes, or sender..."
              className="flex-1 bg-transparent text-xs outline-none text-[#070E1A] dark:text-white"
            />
            <span className="text-[10.5px] font-bold text-[#516075]">{visibleMessages.length} matches</span>
            <button
              type="button"
              onClick={() => {
                setShowSearchInChat(false);
                setInChatQuery('');
              }}
              className="p-1 text-[#516075] hover:text-[#070E1A] cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Messages Feed Canvas (WhatsApp-style warm linen / obsidian wallpaper) */}
        <div
          onClick={() => {
            if (selectedMsgId) setSelectedMsgId(null);
          }}
          className="flex-1 overflow-y-auto px-3 sm:px-8 py-4 space-y-4 bg-[#EFEAE2] dark:bg-[#0B141A]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(14, 105, 84, 0.085) 1px, transparent 1px), radial-gradient(rgba(215, 177, 88, 0.06) 1px, transparent 1px)',
            backgroundSize: '22px 22px',
            backgroundPosition: '0 0, 11px 11px',
          }}
        >
          {groupedMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-3">
              <div className="size-16 rounded-2xl bg-[#070E1A] flex items-center justify-center shadow-md">
                <img src="/brand/betterway-icon.svg" alt="Betterway Inside" className="size-9" />
              </div>
              <div className="max-w-xs space-y-1">
                <div className="text-sm font-extrabold text-[#070E1A] dark:text-white">
                  {inChatQuery ? 'No matching messages' : `Start messaging in ${headerTitle}`}
                </div>
                <p className="text-xs text-[#516075] dark:text-slate-400">
                  {inChatQuery
                    ? 'Try a different keyword or clear search.'
                    : 'Messages sync instantaneously across Web, Standalone Inside PWA, and Mobile with read receipts & voice notes.'}
                </p>
              </div>
            </div>
          ) : (
            groupedMessages.map((group) => (
              <div key={group.day} className="space-y-2.5">
                <div className="flex justify-center">
                  <span className="px-3 py-1 rounded-full bg-white/95 dark:bg-[#111C2E] border border-[#070E1A]/10 dark:border-white/10 text-[10.5px] font-extrabold text-[#516075] dark:text-slate-300 shadow-xs">
                    {group.day}
                  </span>
                </div>

                {group.items.map((m) => {
                  const mine = m.sender_id === user.id;
                  const reactions = m.metadata?.reactions ?? {};
                  const isCheckin = m.message_kind === 'CHECKIN_CARD';
                  const isSos = m.message_kind === 'SOS' || m.message_kind === 'ALERT';
                  const isLocation = m.metadata?.cardType === 'LOCATION';
                  const isCaseCard = m.metadata?.cardType === 'CASE_CARD';
                  const isVoiceNote = m.metadata?.cardType === 'VOICE_NOTE';
                  const isSelected = selectedMsgId === m.id;

                  // Determine WhatsApp checkmarks for outgoing messages
                  const isRead = Boolean(mine && activeDmPeer && peerReadAt && m.created_at <= peerReadAt);
                  const isDelivered = Boolean(mine && activeDmPeer && peerDeliveredAt && m.created_at <= peerDeliveredAt);

                  const voiceAttachment = isVoiceNote
                    ? m.metadata?.attachments?.find((a) => a.mimeType?.startsWith('audio/') || a.name?.endsWith('.weba') || a.name?.endsWith('.ogg') || a.name?.endsWith('.m4a'))
                    : null;

                  return (
                    <div
                      key={m.id}
                      className={`group flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                    >
                      {!mine && !activeDmPeer && (
                        <div className="mb-1 shrink-0">
                          <StaffAvatar
                            name={m.sender_name}
                            avatarUrl={m.sender_avatar || null}
                            initials={m.sender_name
                              .split(' ')
                              .map((s) => s[0])
                              .slice(0, 2)
                              .join('')
                              .toUpperCase()}
                            size="sm"
                          />
                        </div>
                      )}

                      <div className={`relative max-w-[85%] sm:max-w-[70%] space-y-1`}>
                        {/* Hover & Mobile-Tap Floating Action Pill */}
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`${
                            isSelected ? 'flex' : 'hidden group-hover:flex'
                          } items-center gap-0.5 px-1.5 py-1 rounded-full bg-white dark:bg-[#111C2E] border border-[#070E1A]/12 dark:border-white/12 shadow-lg absolute -top-5 z-20 ${
                            mine ? 'end-1' : 'start-1'
                          }`}
                        >
                          {QUICK_REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => {
                                setSelectedMsgId(null);
                                void onToggleReaction(m.id, em);
                              }}
                              className="size-7 rounded-full hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-sm flex items-center justify-center cursor-pointer"
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMsgId(null);
                              setReplyTo({
                                id: m.id,
                                senderName: m.sender_name,
                                excerpt: m.body.slice(0, 120),
                              });
                            }}
                            className="size-7 rounded-full hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] flex items-center justify-center cursor-pointer"
                            title="Reply"
                          >
                            <Reply size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMsgId(null);
                              setForwardMsg(m);
                            }}
                            className="size-7 rounded-full hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] flex items-center justify-center cursor-pointer"
                            title="Forward"
                          >
                            <Share2 size={13} />
                          </button>
                        </div>

                        {/* Message Bubble (tap on mobile to react/reply/forward) */}
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMsgId((prev) => (prev === m.id ? null : m.id));
                          }}
                          className={`rounded-2xl px-3.5 py-2 shadow-xs text-[13.5px] leading-relaxed transition ${
                            isSelected ? 'ring-2 ring-[#0E6954]/60' : ''
                          } ${
                            isSos
                              ? 'bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-500/40 text-red-950 dark:text-red-100'
                              : isCheckin
                                ? 'bg-[#070E1A] text-white border border-[#D7B158]/40'
                                : mine
                                  ? 'bg-[#DDF3EC] dark:bg-[#0D4A3B] text-[#070E1A] dark:text-white rounded-tr-none border border-[#0E6954]/20'
                                  : 'bg-white dark:bg-[#111C2E] text-[#070E1A] dark:text-slate-100 rounded-tl-none border border-[#070E1A]/8 dark:border-white/10'
                          }`}
                        >
                          {!mine && !activeDmPeer && (
                            <div className="text-[11px] font-extrabold text-[#0E6954] dark:text-[#D7B158] mb-0.5">
                              {m.sender_name}
                            </div>
                          )}

                          {/* Quoted Reply Bar */}
                          {m.metadata?.replyTo && (
                            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.08] border-s-[3px] border-[#0E6954] text-[11px]">
                              <div className="font-extrabold text-[#0E6954] dark:text-[#D7B158]">
                                {m.metadata.replyTo.senderName}
                              </div>
                              <div className="truncate opacity-80">{m.metadata.replyTo.excerpt}</div>
                            </div>
                          )}

                          {isSos && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-red-700 dark:text-red-300 mb-1">
                              <ShieldAlert size={12} /> Priority Alert
                            </div>
                          )}

                          {/* Case Card */}
                          {isCaseCard && m.metadata?.caseCode && (
                            <div className="mb-2 p-2.5 rounded-xl bg-[#070E1A] text-white border border-[#D7B158]/40 space-y-1 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono-num font-extrabold text-[#D7B158]">{m.metadata.caseCode}</span>
                                <span className="text-[10px] font-bold text-[#179373]">{m.metadata.bankName}</span>
                              </div>
                              {m.metadata.loanAmount && (
                                <div className="font-mono-num text-xs font-extrabold">{m.metadata.loanAmount}</div>
                              )}
                            </div>
                          )}

                          {/* Voice Note Inline Audio Bubble */}
                          {isVoiceNote && voiceAttachment ? (
                            <div className="space-y-1.5 min-w-[220px]">
                              <div className="flex items-center gap-2 text-[11px] font-extrabold text-[#0E6954] dark:text-[#D7B158]">
                                <Mic size={13} /> Voice Note ·{' '}
                                {formatDurationClock(m.metadata?.voiceNote?.durationSec || 1)}
                              </div>
                              <audio
                                controls
                                preload="metadata"
                                src={voiceAttachment.downloadUrl?.replace('&download=1', '') || voiceAttachment.downloadUrl || undefined}
                                className="w-full h-9"
                              />
                            </div>
                          ) : (
                            <div className="whitespace-pre-wrap break-words">{m.body}</div>
                          )}

                          {/* Location Pin Link */}
                          {isLocation && typeof m.metadata?.mapsLink === 'string' && /^https?:\/\//i.test(m.metadata.mapsLink.trim()) && (
                            <a
                              href={m.metadata.mapsLink.trim()}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#070E1A] text-[#D7B158] text-[11px] font-bold"
                            >
                              <MapPin size={12} /> Open in Google Maps <ExternalLink size={10} />
                            </a>
                          )}

                          {/* Regular File / Photo Attachments */}
                          {!isVoiceNote && Array.isArray(m.metadata?.attachments) && m.metadata.attachments.length > 0 && (
                            <div className="mt-2">
                              <AttachmentChips attachments={m.metadata.attachments} compact />
                            </div>
                          )}

                          {/* Timestamp + WhatsApp Checkmarks */}
                          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-70 font-mono-num">
                            <span>{formatDubaiTime(m.created_at)}</span>
                            {mine && (
                              <span
                                title={isRead ? 'Read' : isDelivered ? 'Delivered' : 'Sent'}
                                className={isRead ? 'text-[#0E6954] dark:text-[#179373] opacity-100' : ''}
                              >
                                {isRead || isDelivered || !activeDmPeer ? (
                                  <CheckCheck size={13} />
                                ) : (
                                  <Check size={12} />
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Reactions Pill Row */}
                        {Object.keys(reactions).length > 0 && (
                          <div className={`flex flex-wrap gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                            {Object.entries(reactions).map(([em, users]) => {
                              const reacted = users.includes(user.id);
                              return (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => void onToggleReaction(m.id, em)}
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                                    reacted
                                      ? 'bg-[#0E6954]/15 border-[#0E6954] text-[#0E6954] dark:text-[#179373]'
                                      : 'bg-white dark:bg-[#111C2E] border-[#070E1A]/10 dark:border-white/10'
                                  }`}
                                >
                                  {em} {users.length}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}

          {/* Live Typing Indicator Bubble */}
          {typingUsers.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="px-3.5 py-2 rounded-2xl bg-white dark:bg-[#111C2E] border border-[#070E1A]/10 dark:border-white/10 text-xs font-bold text-[#0E6954] dark:text-[#179373] shadow-xs">
                {typingUsers.join(', ')} {typingUsers.length > 1 ? 'are' : 'is'} typing...
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Reply Quote Preview */}
        {replyTo && (
          <div className="shrink-0 px-4 py-2 bg-white dark:bg-[#0E192B] border-t border-[#070E1A]/10 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
            <div className="border-s-[3px] border-[#0E6954] ps-2.5 min-w-0">
              <div className="font-extrabold text-[#0E6954] dark:text-[#D7B158]">Replying to {replyTo.senderName}</div>
              <div className="truncate text-[#516075] dark:text-slate-300">{replyTo.excerpt}</div>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="p-1 text-[#516075] hover:text-[#070E1A] cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Selected File Chips Preview */}
        {chatFiles.length > 0 && (
          <div className="shrink-0 px-4 py-2 bg-white dark:bg-[#0E192B] border-t border-[#070E1A]/10 dark:border-white/10 flex flex-wrap items-center gap-1.5 text-xs">
            {chatFiles.map((f, idx) => (
              <span
                key={`${f.name}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F1EFE9] dark:bg-[#070E1A] border border-[#070E1A]/12 text-[11px] font-bold"
              >
                <Paperclip size={11} className="text-[#0E6954]" />
                <span className="max-w-[160px] truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => setChatFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-red-500 cursor-pointer"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Quick Emoji Picker Bar */}
        {showEmojiBar && (
          <div className="shrink-0 px-4 py-2 bg-white dark:bg-[#0E192B] border-t border-[#070E1A]/10 dark:border-white/10 flex flex-wrap gap-1.5">
            {COMPOSER_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => handleBodyChange(`${body}${em}`)}
                className="size-8 rounded-lg hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-base cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* Mortgage Case Card Inline Composer */}
        {showCaseComposer && (
          <form
            onSubmit={handleShareCaseCard}
            className="shrink-0 p-3.5 bg-white dark:bg-[#0E192B] border-t border-[#070E1A]/15 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between font-extrabold text-[#070E1A] dark:text-white">
              <span className="flex items-center gap-1.5">
                <Briefcase size={13} className="text-[#0E6954]" /> Share Mortgage Case Card
              </span>
              <button type="button" onClick={() => setShowCaseComposer(false)} className="cursor-pointer">
                <X size={14} />
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-2">
              <input
                value={caseDraft.caseCode}
                onChange={(e) => setCaseDraft({ ...caseDraft, caseCode: e.target.value })}
                placeholder="Case Ref"
                className="h-9 px-3 rounded-xl bg-[#F1EFE9] dark:bg-[#070E1A] border border-[#070E1A]/12 font-mono-num"
              />
              <input
                value={caseDraft.bankName}
                onChange={(e) => setCaseDraft({ ...caseDraft, bankName: e.target.value })}
                placeholder="Bank Name"
                className="h-9 px-3 rounded-xl bg-[#F1EFE9] dark:bg-[#070E1A] border border-[#070E1A]/12"
              />
              <input
                value={caseDraft.loanAmount}
                onChange={(e) => setCaseDraft({ ...caseDraft, loanAmount: e.target.value })}
                placeholder="Loan Amount"
                className="h-9 px-3 rounded-xl bg-[#F1EFE9] dark:bg-[#070E1A] border border-[#070E1A]/12 font-mono-num"
              />
            </div>
            <div className="flex gap-2">
              <input
                value={caseDraft.note}
                onChange={(e) => setCaseDraft({ ...caseDraft, note: e.target.value })}
                placeholder="Status note..."
                className="flex-1 h-9 px-3 rounded-xl bg-[#F1EFE9] dark:bg-[#070E1A] border border-[#070E1A]/12"
              />
              <button
                type="submit"
                className="px-4 h-9 rounded-xl bg-[#0E6954] text-white font-extrabold cursor-pointer"
              >
                Post Card
              </button>
            </div>
          </form>
        )}

        {/* WhatsApp-Style Bottom Composer Bar */}
        <footer className="shrink-0 px-3 sm:px-4 py-2.5 bg-white dark:bg-[#0E192B] border-t border-[#070E1A]/10 dark:border-white/10">
          {recording ? (
            <div className="flex items-center justify-between gap-3 h-11 px-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/40">
              <div className="flex items-center gap-2.5 text-xs font-extrabold text-red-700 dark:text-red-300">
                <span className="size-2.5 rounded-full bg-red-600 animate-pulse" />
                Recording Voice Note · <span className="font-mono-num">{formatDurationClock(recordingSec)}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelVoiceRecording}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#111C2E] border border-red-200 text-red-700 dark:text-red-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={13} /> Discard
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void finishAndSendVoiceNote()}
                  className="px-4 py-1.5 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send size={13} /> Send Voice Note
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSendText} className="relative flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  if (picked.length > 0) setChatFiles((prev) => [...prev, ...picked].slice(0, 10));
                  e.target.value = '';
                }}
              />

              {/* Plus Attachment Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu((v) => !v);
                    setShowEmojiBar(false);
                  }}
                  className="size-10 rounded-full hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] dark:text-slate-300 flex items-center justify-center cursor-pointer transition"
                  title="Attach file, case card, or location"
                >
                  <Plus size={18} />
                </button>
                {showAttachMenu && (
                  <div className="absolute bottom-12 start-0 w-52 rounded-2xl bg-white dark:bg-[#111C2E] border border-[#070E1A]/15 dark:border-white/15 shadow-xl p-1.5 space-y-0.5 z-30 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachMenu(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#F1EFE9] dark:hover:bg-white/10 flex items-center gap-2 font-bold cursor-pointer text-start"
                    >
                      <Paperclip size={14} className="text-[#0E6954]" /> Document or Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachMenu(false);
                        setShowCaseComposer(true);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#F1EFE9] dark:hover:bg-white/10 flex items-center gap-2 font-bold cursor-pointer text-start"
                    >
                      <Briefcase size={14} className="text-[#8A6518]" /> Mortgage Case Card
                    </button>
                    <button
                      type="button"
                      onClick={handleShareLocation}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#F1EFE9] dark:hover:bg-white/10 flex items-center gap-2 font-bold cursor-pointer text-start"
                    >
                      <MapPin size={14} className="text-[#179373]" /> Share Dubai GPS Pin
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowEmojiBar((v) => !v);
                  setShowAttachMenu(false);
                }}
                className="size-10 rounded-full hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-[#516075] dark:text-slate-300 flex items-center justify-center cursor-pointer transition"
                title="Emoji"
              >
                <Smile size={18} />
              </button>

              <input
                value={body}
                onChange={(e) => handleBodyChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendText();
                  }
                }}
                placeholder={`Message ${headerTitle}...`}
                className="flex-1 h-11 px-4 rounded-2xl bg-[#F1EFE9] dark:bg-[#070E1A] border border-[#070E1A]/10 dark:border-white/12 text-xs sm:text-[13px] text-[#070E1A] dark:text-white outline-none focus:border-[#0E6954]"
              />

              {body.trim() || chatFiles.length > 0 ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Send message"
                  className="size-11 rounded-full bg-[#0E6954] hover:bg-[#179373] text-white flex items-center justify-center shrink-0 cursor-pointer transition disabled:opacity-60"
                >
                  <Send size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startVoiceRecording()}
                  aria-label="Record voice note"
                  title="Tap to record a WhatsApp voice note"
                  className="size-11 rounded-full bg-[#070E1A] hover:bg-[#0E6954] text-[#D7B158] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition"
                >
                  <Mic size={17} />
                </button>
              )}
            </form>
          )}
        </footer>
      </div>

      {/* Optional Right-Side Contact / Group Info Drawer */}
      {showInfo && (
        <aside className="hidden md:flex w-76 shrink-0 bg-white dark:bg-[#0E192B] border-s border-[#070E1A]/10 dark:border-white/10 flex-col overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#516075]">Thread Details</span>
            <button type="button" onClick={() => setShowInfo(false)} className="p-1 cursor-pointer">
              <X size={14} />
            </button>
          </div>

          <div className="text-center space-y-2 pb-4 border-b border-[#070E1A]/10 dark:border-white/10">
            {activeDmPeer ? (
              <div className="flex justify-center">
                <StaffAvatar
                  name={activeDmPeer.name}
                  avatarUrl={activeDmPeer.avatarUrl}
                  initials={activeDmPeer.initials}
                  size="lg"
                />
              </div>
            ) : (
              <div className="mx-auto size-14 rounded-2xl bg-[#070E1A] text-[#D7B158] flex items-center justify-center">
                {activeCustomGroup ? <Users size={24} /> : <Hash size={24} />}
              </div>
            )}
            <div className="text-sm font-extrabold text-[#070E1A] dark:text-white">{headerTitle}</div>
            <div className="text-[11px] text-[#516075] dark:text-slate-400">{headerSubtitle}</div>
            {activeDmPeer && activePeerExt && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0E6954]/12 text-[#0E6954] dark:text-[#179373] font-mono-num text-[11px] font-extrabold">
                <Building2 size={11} /> PBX Ext {activePeerExt}
              </div>
            )}
          </div>

          {activeCustomGroup && (
            <div className="space-y-2">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#516075]">
                Group Members ({activeCustomGroup.memberIds.length})
              </div>
              <div className="space-y-1.5">
                {activeCustomGroup.memberIds.map((uid) => {
                  const member = OFFICIAL_ROSTER.find((m) => m.id === uid);
                  return (
                    <div key={uid} className="flex items-center gap-2 text-xs">
                      <StaffAvatar
                        name={member?.name || uid}
                        avatarUrl={member?.avatarUrl || null}
                        initials={member?.initials || 'BW'}
                        size="sm"
                      />
                      <span className="font-bold truncate">{member?.name || uid}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#516075]">
              Shared Files &amp; Voice Notes ({sharedAttachments.length})
            </div>
            {sharedAttachments.length === 0 ? (
              <div className="text-[11px] text-[#516075]">No files shared in this thread yet.</div>
            ) : (
              <AttachmentChips attachments={sharedAttachments} compact />
            )}
          </div>
        </aside>
      )}

      {/* Forward Message Modal */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111C2E] border border-[#070E1A]/15 dark:border-white/15 p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-[#070E1A] dark:text-white">Forward Message</div>
              <button type="button" onClick={() => setForwardMsg(null)} className="cursor-pointer">
                <X size={15} />
              </button>
            </div>
            <div className="p-2.5 rounded-xl bg-[#F1EFE9] dark:bg-[#070E1A] text-xs line-clamp-3">
              {forwardMsg.body}
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1">
              {forwardTargets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={async () => {
                    const ok = await onSendMessage({
                      text: `↪ Forwarded from ${forwardMsg.sender_name}: ${forwardMsg.body}`,
                      targetChannel: t.id,
                    });
                    if (ok) {
                      onToast(`Forwarded to ${t.label}`);
                      setForwardMsg(null);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl hover:bg-[#F1EFE9] dark:hover:bg-white/10 text-xs font-bold text-start flex items-center justify-between cursor-pointer"
                >
                  <span className="truncate">{t.label}</span>
                  <Send size={12} className="text-[#0E6954] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
