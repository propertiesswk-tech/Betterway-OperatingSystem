'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  BellOff,
  Check,
  CheckCheck,
  ExternalLink,
  Hash,
  Lock,
  MessageCircle,
  MessagesSquare,
  Moon,
  Phone,
  PhoneCall,
  PhoneIncoming,
  Pin,
  ClipboardList,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  UserPlus,
  Users,
  Video,
  X,
} from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';
import { StaffAvatar } from '@/components/os/UiKit';
import { playInsideNotificationChime } from '@/components/os/InsideLiveNotifier';
import { startLiveKitCall } from '@/components/os/LiveKitCallOverlay';
import { OFFICIAL_ROSTER } from '@/lib/domain/staff';
import { onLivePing } from '@/lib/live/client';
import {
  isInsideNativeAndroid,
  setInsideNativeScreenSecure,
  showInsideNativeNotification,
  triggerInsideNativeHaptic,
} from '@/lib/inside/native-bridge';
import { InternalWhatsAppPane } from './InternalWhatsAppPane';
import { ExternalLinesPane } from './ExternalLinesPane';
import { CloudPbxPhoneDesk } from './CloudPbxPhoneDesk';
import { bootCloudPbxWebRtc, teardownCloudPbxWebRtc } from './CloudPbxWebRtcWidget';
import { LeadVaultPanel } from './LeadVaultPanel';
import { InsideIntegrationsPanel } from './InsideIntegrationsPanel';
import { DailyActivityPanel } from '@/components/workspace/DailyActivityPanel';
import {
  formatDubaiTime,
  INSIDE_CHANNELS,
  makeDmChannelId,
  type ChannelSummaryDto,
  type ChatMsgDto,
  type ExternalThreadDetailDto,
  type ExternalThreadSummaryDto,
  type InsideCustomGroupDto,
  type PbxActiveCallDto,
  type PbxCdrDto,
  type PbxConfigDto,
  type VaultLeadDto,
  type WhatsAppConfigDto,
} from './types';

type InsideView = 'chats' | 'vault' | 'external' | 'phone' | 'contacts' | 'day' | 'settings';
type ChatFilter = 'all' | 'unread' | 'dm' | 'groups' | 'channels' | 'pinned';
type ExternalFilter = 'all' | 'unread' | 'WHATSAPP' | 'PBX_CALL' | 'PBX_SMS';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const PINNED_STORAGE_KEY = 'bw:inside_pinned_threads_v1';

function loadPinnedThreads(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function InsideStandaloneApp() {
  const { user, loading, dark, toggleDark, logout, toast } = useOs();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Top-level navigation view
  const [view, setView] = useState<InsideView>('chats');
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [initialDial, setInitialDial] = useState<{ number: string; name?: string; caseRef?: string } | null>(null);

  // Internal Messaging state
  const [activeThread, setActiveThread] = useState<string>('general');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [chatSearch, setChatSearch] = useState('');
  const [pinnedThreads, setPinnedThreads] = useState<string[]>([]);
  const [mutedThreads, setMutedThreads] = useState<string[]>([]);
  const [channelSummaries, setChannelSummaries] = useState<Record<string, ChannelSummaryDto>>({});
  const [totalInternalUnread, setTotalInternalUnread] = useState(0);
  const [customGroups, setCustomGroups] = useState<InsideCustomGroupDto[]>([]);
  const [messages, setMessages] = useState<ChatMsgDto[]>([]);
  const [peerReadAt, setPeerReadAt] = useState<string | null>(null);
  const [peerDeliveredAt, setPeerDeliveredAt] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [activeGroupCall, setActiveGroupCall] = useState<{ id: string; video: boolean; joined: string[] } | null>(null);

  // Confidential Lead Vault state
  const [vaultLeads, setVaultLeads] = useState<VaultLeadDto[]>([]);
  const [canManageVault, setCanManageVault] = useState(false);
  const [canAssignVault, setCanAssignVault] = useState(false);
  const [selectedVaultId, setSelectedVaultId] = useState<string | null>(null);

  // External Lines state
  const [externalFilter, setExternalFilter] = useState<ExternalFilter>('all');
  const [externalSearch, setExternalSearch] = useState('');
  const [externalThreads, setExternalThreads] = useState<ExternalThreadSummaryDto[]>([]);
  const [totalExternalUnread, setTotalExternalUnread] = useState(0);
  const [activeExternalPhone, setActiveExternalPhone] = useState<string | null>(null);
  const [activeExternalDetail, setActiveExternalDetail] = useState<ExternalThreadDetailDto | null>(null);

  // Cloud PBX & WhatsApp Business state
  const [pbxConfig, setPbxConfig] = useState<PbxConfigDto | null>(null);
  const [whatsappConfig, setWhatsappConfig] = useState<WhatsAppConfigDto | null>(null);
  const [activeCalls, setActiveCalls] = useState<PbxActiveCallDto[]>([]);
  const [pbxCalls, setPbxCalls] = useState<PbxCdrDto[]>([]);
  const [extensionStatuses, setExtensionStatuses] = useState<Record<string, boolean>>({});
  const [dismissedCallIds, setDismissedCallIds] = useState<Record<string, boolean>>({});

  // Directory search
  const [contactSearch, setContactSearch] = useState('');

  // Modals
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupCaseRef, setGroupCaseRef] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([]);
  const [groupBusy, setGroupBusy] = useState(false);

  const [showNewExternalModal, setShowNewExternalModal] = useState(false);
  const [extPhone, setExtPhone] = useState('+971 ');
  const [extName, setExtName] = useState('');
  const [extCaseRef, setExtCaseRef] = useState('');
  const [extAction, setExtAction] = useState<'WHATSAPP' | 'PBX_SMS' | 'PBX_CALL' | 'INTERNAL_NOTE'>('WHATSAPP');
  const [extText, setExtText] = useState('');
  const [extBusy, setExtBusy] = useState(false);

  // PWA install prompt
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const prevUnreadRef = useRef(0);
  const lastAckedIncomingIdRef = useRef<Record<string, string>>({});
  const activeThreadRef = useRef(activeThread);
  const activeExternalRef = useRef(activeExternalPhone);
  useEffect(() => {
    activeThreadRef.current = activeThread;
  }, [activeThread]);
  useEffect(() => {
    activeExternalRef.current = activeExternalPhone;
  }, [activeExternalPhone]);

  useEffect(() => {
    setPinnedThreads(loadPinnedThreads());
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // HARDCODED ANDROID SCREENSHOT / SCREEN-RECORDING LOCK (FLAG_SECURE) for non-Owner/non-Admin viewing Vault data
  useEffect(() => {
    const viewingVaultContent =
      view === 'vault' ||
      (view === 'external' && Boolean(activeExternalDetail?.vaultLocked)) ||
      (view === 'phone' && activeCalls.some((c) => Boolean(c.vaultLocked)));
    const shouldBlockScreenshots = Boolean(user && !canManageVault && viewingVaultContent);
    setInsideNativeScreenSecure(shouldBlockScreenshots);
    return () => {
      if (shouldBlockScreenshots) setInsideNativeScreenSecure(false);
    };
  }, [user, canManageVault, view, activeExternalDetail?.vaultLocked, activeCalls]);

  // Native Android hardware Back button integration (behaves like WhatsApp: pops modal -> thread -> home tab)
  useEffect(() => {
    window.__bwInsideHandleBack = () => {
      if (showNewGroupModal) {
        setShowNewGroupModal(false);
        return true;
      }
      if (showNewExternalModal) {
        setShowNewExternalModal(false);
        return true;
      }
      if (mobileShowDetail && (view === 'chats' || view === 'external' || view === 'contacts')) {
        setMobileShowDetail(false);
        return true;
      }
      if (view !== 'chats') {
        setView('chats');
        setMobileShowDetail(false);
        return true;
      }
      return false;
    };
    return () => {
      delete window.__bwInsideHandleBack;
    };
  }, [showNewGroupModal, showNewExternalModal, mobileShowDetail, view]);

  // Honor URL deep-links (?view=, ?tab=, ?dm=, ?group=, ?phone=, ?vaultId=)
  useEffect(() => {
    if (!user) return;
    const v = searchParams.get('view') as InsideView | null;
    if (v && ['chats', 'vault', 'external', 'phone', 'contacts', 'day', 'settings'].includes(v)) {
      setView(v);
      if (v === 'vault' || v === 'phone' || v === 'day' || v === 'settings') setMobileShowDetail(true);
    }
    const vaultId = searchParams.get('vaultId');
    if (vaultId) {
      setSelectedVaultId(vaultId);
      setView('vault');
      setMobileShowDetail(true);
    }
    const dm = searchParams.get('dm');
    const tab = searchParams.get('tab');
    const grp = searchParams.get('group');
    const phone = searchParams.get('phone');
    try {
      const raw = window.sessionStorage.getItem('bw:inside_dial');
      if (raw) {
        window.sessionStorage.removeItem('bw:inside_dial');
        const d = JSON.parse(raw) as { number?: string; name?: string; caseRef?: string };
        if (d.number) {
          setInitialDial({ number: d.number, name: d.name, caseRef: d.caseRef });
          setView('phone');
          setMobileShowDetail(true);
        }
      }
    } catch {
      /* ignore bad handoff */
    }
    if (dm && dm !== user.id) {
      setActiveThread(makeDmChannelId(user.id, dm));
      setView('chats');
      setMobileShowDetail(true);
    } else if (grp && grp.startsWith('grp:')) {
      setActiveThread(grp);
      setView('chats');
      setMobileShowDetail(true);
    } else if (tab) {
      setActiveThread(tab);
      setView('chats');
      setMobileShowDetail(true);
    } else if (phone) {
      setActiveExternalPhone(phone);
      setView('external');
      setMobileShowDetail(true);
    }
  }, [searchParams, user]);

  const visibleChannels = useMemo(
    () => INSIDE_CHANNELS.filter((c) => !c.ownerOnly || user?.isOwner),
    [user?.isOwner],
  );

  const staffPeers = useMemo(
    () => OFFICIAL_ROSTER.filter((m) => m.id !== user?.id),
    [user?.id],
  );

  // --- API Loaders ---

  const loadConfigs = useCallback(async () => {
    if (!user) return;
    try {
      const [pbxRes, waRes] = await Promise.all([
        fetch('/api/v1/pbx/config', { cache: 'no-store' }),
        fetch('/api/v1/external-lines/config', { cache: 'no-store' }),
      ]);
      if (pbxRes.ok) {
        const cfg = (await pbxRes.json()) as PbxConfigDto;
        setPbxConfig(cfg);
      }
      if (waRes.ok) {
        const wa = (await waRes.json()) as WhatsAppConfigDto;
        setWhatsappConfig(wa);
      }
    } catch {
      /* offline */
    }
  }, [user]);

  const loadLeadVault = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch('/api/v1/inside/lead-vault', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { leads?: VaultLeadDto[]; canManage?: boolean; canAssign?: boolean };
      setVaultLeads(data.leads ?? []);
      setCanManageVault(Boolean(data.canManage));
      setCanAssignVault(Boolean(data.canAssign));
    } catch {
      /* offline */
    }
  }, [user]);

  const loadChatSummaryAndGroups = useCallback(async () => {
    if (!user) return;
    try {
      const [sumRes, grpRes] = await Promise.all([
        fetch('/api/v1/chat?summary=1', { cache: 'no-store' }),
        fetch('/api/v1/chat/groups', { cache: 'no-store' }),
      ]);
      if (sumRes.ok) {
        const data = (await sumRes.json()) as {
          channels?: Record<string, ChannelSummaryDto>;
          totalUnread?: number;
          muted?: string[];
        };
        setChannelSummaries(data.channels ?? {});
        const nextUnread = data.totalUnread ?? 0;
        if (nextUnread > prevUnreadRef.current) {
          if (document.visibilityState === 'hidden') {
            playInsideNotificationChime();
            showInsideNativeNotification(
              'Betterway Inside',
              `You have ${nextUnread} unread message${nextUnread === 1 ? '' : 's'}.`,
              'inside-unread',
            );
          } else if (isInsideNativeAndroid()) {
            triggerInsideNativeHaptic('light');
          }
        }
        prevUnreadRef.current = nextUnread;
        setTotalInternalUnread(nextUnread);
        if (Array.isArray(data.muted)) setMutedThreads(data.muted);
      }
      if (grpRes.ok) {
        const gData = (await grpRes.json()) as { groups?: InsideCustomGroupDto[] };
        setCustomGroups(gData.groups ?? []);
      }
    } catch {
      /* offline */
    }
  }, [user]);

  const loadThreadMessages = useCallback(
    async (channel: string, markRead = false) => {
      if (!user || !channel) return;
      try {
        const res = await fetch(`/api/v1/chat?channel=${encodeURIComponent(channel)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          messages?: ChatMsgDto[];
          peerReadAt?: string | null;
          peerDeliveredAt?: string | null;
          typing?: string[];
          activeCall?: { id: string; video: boolean; joined: string[] } | null;
        };
        if (activeThreadRef.current !== channel) return;
        const list = data.messages ?? [];
        setMessages(list);
        setPeerReadAt(data.peerReadAt ?? null);
        setPeerDeliveredAt(data.peerDeliveredAt ?? null);
        setTypingUsers(Array.isArray(data.typing) ? data.typing : []);
        setActiveGroupCall(data.activeCall ?? null);

        const latestIncoming = [...list].reverse().find((m) => m.sender_id !== user.id);
        if (markRead && latestIncoming && lastAckedIncomingIdRef.current[channel] !== latestIncoming.id) {
          lastAckedIncomingIdRef.current[channel] = latestIncoming.id;
          void fetch('/api/v1/chat/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel, read: true }),
          })
            .then(() => loadChatSummaryAndGroups())
            .catch(() => {
              delete lastAckedIncomingIdRef.current[channel];
            });
        }
      } catch {
        /* offline */
      }
    },
    [user, loadChatSummaryAndGroups],
  );

  const loadExternalList = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch('/api/v1/external-lines', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        threads?: ExternalThreadSummaryDto[];
        totalUnread?: number;
      };
      setExternalThreads(data.threads ?? []);
      setTotalExternalUnread(data.totalUnread ?? 0);
    } catch {
      /* offline */
    }
  }, [user]);

  const loadExternalDetail = useCallback(
    async (phoneOrVaultToken: string, markRead = false) => {
      if (!user || !phoneOrVaultToken) return;
      try {
        const res = await fetch(`/api/v1/external-lines?phone=${encodeURIComponent(phoneOrVaultToken)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { thread?: ExternalThreadDetailDto | null };
        if (activeExternalRef.current && activeExternalRef.current !== phoneOrVaultToken) return;
        setActiveExternalDetail(data.thread ?? null);
        if (markRead && data.thread && data.thread.unreadCount > 0) {
          void fetch('/api/v1/external-lines', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: data.thread.vaultLocked && data.thread.vaultId ? `vault:${data.thread.vaultId}` : data.thread.phoneKey,
              markRead: true,
            }),
          })
            .then(() => loadExternalList())
            .catch(() => undefined);
        }
      } catch {
        /* offline */
      }
    },
    [user, loadExternalList],
  );

  const loadPbxCalls = useCallback(
    async (syncPbx = false) => {
      if (!user) return;
      try {
        const res = await fetch(`/api/v1/pbx/calls${syncPbx ? '?sync=1' : ''}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          activeCalls?: PbxActiveCallDto[];
          calls?: PbxCdrDto[];
          syncedCount?: number;
          syncError?: string | null;
        };
        setActiveCalls(data.activeCalls ?? []);
        setPbxCalls(data.calls ?? []);
        if (syncPbx) {
          if (data.syncError) toast(data.syncError, 'err');
          else toast(`Synced ${data.syncedCount ?? 0} Cloud PBX call records.`);
        }
      } catch {
        if (syncPbx) toast('Unable to reach Cloud PBX sync endpoint.', 'err');
      }
    },
    [user, toast],
  );

  // Initial load once authenticated
  useEffect(() => {
    if (!user) return;
    void loadConfigs();
    void loadLeadVault();
    void loadChatSummaryAndGroups();
    void loadExternalList();
    void loadPbxCalls(false);
  }, [user, loadConfigs, loadLeadVault, loadChatSummaryAndGroups, loadExternalList, loadPbxCalls]);

  useEffect(() => {
    if (!user || !activeThread) return;
    void loadThreadMessages(activeThread, true);
  }, [user, activeThread, loadThreadMessages]);

  useEffect(() => {
    if (!user || !activeExternalPhone) {
      setActiveExternalDetail(null);
      return;
    }
    void loadExternalDetail(activeExternalPhone, true);
  }, [user, activeExternalPhone, loadExternalDetail]);

  // Auto-boot v9 floating browser WebRTC softphone on /inside load when Cloud PBX & PBX ID are configured
  useEffect(() => {
    if (!user || !pbxConfig?.configured || !pbxConfig.myExtension.webrtcEnabled) return;
    if (!pbxConfig.myExtension.sipLogin || !pbxConfig.myExtension.sipLogin.includes('-')) return;
    void bootCloudPbxWebRtc();
  }, [user, pbxConfig]);

  // Real-time Supabase Realtime bus subscription + 4.5s fallback poll
  useEffect(() => {
    if (!user) return;
    const off = onLivePing((ping) => {
      if (ping.event === 'chat') {
        void loadChatSummaryAndGroups();
        if (!ping.channel || ping.channel === activeThreadRef.current) {
          void loadThreadMessages(activeThreadRef.current, document.visibilityState === 'visible');
        }
      } else if (ping.event === 'typing' || ping.event === 'receipt') {
        if (!ping.channel || ping.channel === activeThreadRef.current) {
          void loadThreadMessages(activeThreadRef.current, false);
        }
      }
      if (ping.event === 'call') {
        void loadPbxCalls(false);
        void loadExternalList();
        if (activeExternalRef.current) void loadExternalDetail(activeExternalRef.current, false);
      }
      if (ping.event === 'data') {
        const areas = ping.areas || '';
        if (areas.includes('external_lines') || areas.includes('pbx') || areas.includes('lead_vault')) {
          void loadLeadVault();
          void loadExternalList();
          void loadPbxCalls(false);
          if (activeExternalRef.current) void loadExternalDetail(activeExternalRef.current, false);
        }
      }
    });

    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadChatSummaryAndGroups();
      if (view === 'chats' && activeThreadRef.current) {
        void loadThreadMessages(activeThreadRef.current, true);
      }
      if (view === 'vault') {
        void loadLeadVault();
      }
      void loadExternalList();
      if (view === 'external' && activeExternalRef.current) {
        void loadExternalDetail(activeExternalRef.current, true);
      }
      void loadPbxCalls(false);
    }, 4500);

    return () => {
      off();
      window.clearInterval(interval);
    };
  }, [user, view, loadChatSummaryAndGroups, loadThreadMessages, loadLeadVault, loadExternalList, loadExternalDetail, loadPbxCalls]);

  // --- Actions ---

  const handleTogglePin = (channel: string) => {
    setPinnedThreads((prev) => {
      const next = prev.includes(channel) ? prev.filter((c) => c !== channel) : [channel, ...prev];
      try {
        window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const handleToggleMute = async (channel: string) => {
    const currentlyMuted = mutedThreads.includes(channel);
    const nextMuted = !currentlyMuted;
    setMutedThreads((prev) => (nextMuted ? [...prev, channel] : prev.filter((c) => c !== channel)));
    try {
      await fetch('/api/v1/chat/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, muted: nextMuted }),
      });
      toast(nextMuted ? 'Thread muted' : 'Thread unmuted', 'info');
    } catch {
      toast('Unable to update mute setting', 'err');
    }
  };

  const handleSendMessage = async (payload: {
    text: string;
    messageKind?: 'TEXT' | 'ALERT';
    metadata?: Record<string, unknown>;
    targetChannel?: string;
  }): Promise<boolean> => {
    const target = payload.targetChannel || activeThread;
    try {
      const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: target,
          body: payload.text,
          messageKind: payload.messageKind || 'TEXT',
          metadata: payload.metadata,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast(data.error || 'Message send failed', 'err');
        return false;
      }
      await Promise.all([
        target === activeThread ? loadThreadMessages(target, true) : Promise.resolve(),
        loadChatSummaryAndGroups(),
      ]);
      return true;
    } catch {
      toast('Network error sending message', 'err');
      return false;
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    try {
      const res = await fetch('/api/v1/chat', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, emoji }),
      });
      if (res.ok) {
        await loadThreadMessages(activeThread, false);
      }
    } catch {
      /* ignore */
    }
  };

  const handlePbxCall = async (args: { to?: string; vaultId?: string; contactName?: string; caseRef?: string }) => {
    try {
      const res = await fetch('/api/v1/pbx/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string; unconfigured?: boolean };
      if (!res.ok || !data.ok) {
        toast(data.error || 'Cloud PBX call failed', 'err');
        if (data.unconfigured) setView('settings');
        return;
      }
      toast(data.message || 'Ringing your PBX extension to bridge the call.');
      await Promise.all([loadPbxCalls(false), loadExternalList()]);
      if (activeExternalPhone) await loadExternalDetail(activeExternalPhone, false);
    } catch {
      toast('Network error placing Cloud PBX call', 'err');
    }
  };

  const handlePbxSms = async (args: { number?: string; vaultId?: string; message: string; contactName?: string }) => {
    try {
      const res = await fetch('/api/v1/pbx/sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; unconfigured?: boolean };
      if (!res.ok || !data.ok) {
        toast(data.error || 'External SMS dispatch failed', 'err');
        if (data.unconfigured) setView('settings');
        return;
      }
      toast('External SMS dispatched via Cloud PBX');
      await loadExternalList();
    } catch {
      toast('Network error sending external SMS', 'err');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) {
      toast('Enter a group name', 'err');
      return;
    }
    setGroupBusy(true);
    try {
      const res = await fetch('/api/v1/chat/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: groupName.trim(),
          description: groupDesc.trim(),
          caseRef: groupCaseRef.trim() || undefined,
          memberIds: groupMemberIds,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; group?: InsideCustomGroupDto; error?: string };
      if (!res.ok || !data.ok || !data.group) {
        toast(data.error || 'Failed to create group', 'err');
        return;
      }
      toast(`Created group "${data.group.name}"`);
      setShowNewGroupModal(false);
      setGroupName('');
      setGroupDesc('');
      setGroupCaseRef('');
      setGroupMemberIds([]);
      await loadChatSummaryAndGroups();
      setActiveThread(data.group.id);
      setView('chats');
      setMobileShowDetail(true);
    } catch {
      toast('Network error creating group', 'err');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleCreateExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = extPhone.trim();
    if (!cleanPhone || cleanPhone.length < 7) {
      toast('Enter a valid UAE or international phone number (e.g. +971 50 123 4567)', 'err');
      return;
    }
    setExtBusy(true);
    try {
      if (extAction === 'PBX_CALL') {
        await handlePbxCall({
          to: cleanPhone,
          contactName: extName.trim() || undefined,
          caseRef: extCaseRef.trim() || undefined,
        });
        setShowNewExternalModal(false);
        setActiveExternalPhone(cleanPhone);
        setView('external');
        setMobileShowDetail(true);
        return;
      }
      if (!extText.trim()) {
        toast('Enter a message to start the conversation', 'err');
        return;
      }
      const res = await fetch('/api/v1/external-lines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: extAction,
          phone: cleanPhone,
          contactName: extName.trim() || undefined,
          caseRef: extCaseRef.trim() || undefined,
          text: extText.trim(),
          allowFallbackLog: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        thread?: ExternalThreadDetailDto;
        error?: string;
        note?: string;
      };
      if (!res.ok || !data.ok) {
        toast(data.error || 'Unable to start external conversation', 'err');
        return;
      }
      toast(data.note || 'External message sent');
      setShowNewExternalModal(false);
      setExtText('');
      const nextToken =
        data.thread?.vaultLocked && data.thread?.vaultId
          ? `vault:${data.thread.vaultId}`
          : data.thread?.phoneE164 || cleanPhone;
      setActiveExternalPhone(nextToken);
      setView('external');
      setMobileShowDetail(true);
      await Promise.all([loadExternalList(), loadExternalDetail(nextToken, true)]);
    } catch {
      toast('Network error creating external conversation', 'err');
    } finally {
      setExtBusy(false);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      toast('Betterway Inside installed!');
      setInstallPrompt(null);
    }
  };

  const handleLogout = async () => {
    teardownCloudPbxWebRtc();
    await logout();
    router.push('/login?next=/inside');
  };

  // --- Computed rows for Internal Messaging list ---
  type UnifiedChatRow = {
    id: string;
    kind: 'dm' | 'group' | 'channel';
    title: string;
    subtitle: string;
    avatarUrl?: string;
    initials?: string;
    badge?: string;
    ext?: string;
    lastTime: string;
    lastTimestampMs: number;
    preview: string;
    lastSenderIsMe: boolean;
    unread: number;
    pinned: boolean;
    muted: boolean;
    ownerOnly?: boolean;
  };

  const unifiedChatRows = useMemo<UnifiedChatRow[]>(() => {
    if (!user) return [];
    const extMap = pbxConfig?.extensionMap || {};
    const rows: UnifiedChatRow[] = [];

    staffPeers.forEach((peer, idx) => {
      const id = makeDmChannelId(user.id, peer.id);
      const sum = channelSummaries[id];
      const ext = extMap[peer.id]?.ext || (peer.id === 'USR-00' ? '100' : String(101 + idx));
      rows.push({
        id,
        kind: 'dm',
        title: peer.name,
        subtitle: peer.designation,
        avatarUrl: peer.avatarUrl ?? undefined,
        initials: peer.initials,
        ext,
        lastTime: sum?.created_at ? formatDubaiTime(sum.created_at) : '',
        lastTimestampMs: sum?.created_at ? new Date(sum.created_at).getTime() : 0,
        preview: sum ? sum.body : `${peer.department} · Ext ${ext}`,
        lastSenderIsMe: sum?.sender_id === user.id,
        unread: sum?.unread ?? 0,
        pinned: pinnedThreads.includes(id),
        muted: mutedThreads.includes(id) || Boolean(sum?.muted),
      });
    });

    for (const grp of customGroups) {
      const sum = channelSummaries[grp.id];
      rows.push({
        id: grp.id,
        kind: 'group',
        title: grp.name,
        subtitle: grp.caseRef || `${grp.memberIds.length} members`,
        badge: grp.caseRef || 'Group',
        lastTime: sum?.created_at ? formatDubaiTime(sum.created_at) : formatDubaiTime(grp.createdAt),
        lastTimestampMs: sum?.created_at ? new Date(sum.created_at).getTime() : new Date(grp.createdAt).getTime(),
        preview: sum ? `${sum.sender_name.split(' ')[0]}: ${sum.body}` : grp.description || 'Custom staff group',
        lastSenderIsMe: sum?.sender_id === user.id,
        unread: sum?.unread ?? 0,
        pinned: pinnedThreads.includes(grp.id),
        muted: mutedThreads.includes(grp.id) || Boolean(sum?.muted),
      });
    }

    for (const ch of visibleChannels) {
      const sum = channelSummaries[ch.id];
      rows.push({
        id: ch.id,
        kind: 'channel',
        title: `# ${ch.label}`,
        subtitle: ch.desc,
        badge: ch.badge,
        ownerOnly: ch.ownerOnly,
        lastTime: sum?.created_at ? formatDubaiTime(sum.created_at) : '',
        lastTimestampMs: sum?.created_at ? new Date(sum.created_at).getTime() : 0,
        preview: sum ? `${sum.sender_name.split(' ')[0]}: ${sum.body}` : ch.desc,
        lastSenderIsMe: sum?.sender_id === user.id,
        unread: sum?.unread ?? 0,
        pinned: pinnedThreads.includes(ch.id),
        muted: mutedThreads.includes(ch.id) || Boolean(sum?.muted),
      });
    }

    const q = chatSearch.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (chatFilter === 'unread' && r.unread <= 0) return false;
        if (chatFilter === 'dm' && r.kind !== 'dm') return false;
        if (chatFilter === 'groups' && r.kind !== 'group') return false;
        if (chatFilter === 'channels' && r.kind !== 'channel') return false;
        if (chatFilter === 'pinned' && !r.pinned) return false;
        if (q && !`${r.title} ${r.subtitle} ${r.preview} ${r.ext || ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (b.unread !== a.unread && (a.unread > 0 || b.unread > 0)) return b.unread - a.unread;
        if (b.lastTimestampMs !== a.lastTimestampMs) return b.lastTimestampMs - a.lastTimestampMs;
        return a.title.localeCompare(b.title);
      });
  }, [user, staffPeers, customGroups, visibleChannels, channelSummaries, pbxConfig, pinnedThreads, mutedThreads, chatFilter, chatSearch]);

  const filteredExternalThreads = useMemo(() => {
    const q = externalSearch.trim().toLowerCase();
    return externalThreads.filter((t) => {
      if (externalFilter === 'unread' && t.unreadCount <= 0) return false;
      if (
        (externalFilter === 'WHATSAPP' || externalFilter === 'PBX_CALL' || externalFilter === 'PBX_SMS') &&
        !t.channelsUsed.includes(externalFilter)
      ) {
        return false;
      }
      if (q && !`${t.displayName} ${t.phoneE164} ${t.caseRef || ''} ${t.lastMessagePreview}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [externalThreads, externalFilter, externalSearch]);

  const activeChannelDef = useMemo(
    () => visibleChannels.find((c) => c.id === activeThread) ?? null,
    [visibleChannels, activeThread],
  );
  const activeCustomGroup = useMemo(
    () => customGroups.find((g) => g.id === activeThread) ?? null,
    [customGroups, activeThread],
  );
  const activeDmPeer = useMemo(() => {
    if (!user || !activeThread.startsWith('dm:')) return null;
    const parts = activeThread.split(':');
    const peerId = parts[1] === user.id ? parts[2] : parts[1];
    return OFFICIAL_ROSTER.find((m) => m.id === peerId) ?? null;
  }, [user, activeThread]);

  const activePeerExt = useMemo(() => {
    if (!activeDmPeer) return null;
    const mapped = pbxConfig?.extensionMap?.[activeDmPeer.id]?.ext;
    if (mapped) return mapped;
    const idx = OFFICIAL_ROSTER.findIndex((m) => m.id === activeDmPeer.id);
    return activeDmPeer.id === 'USR-00' ? '100' : String(101 + Math.max(0, idx));
  }, [activeDmPeer, pbxConfig]);

  const forwardTargets = useMemo(() => {
    const list: Array<{ id: string; label: string }> = [];
    for (const c of visibleChannels) list.push({ id: c.id, label: `#${c.label}` });
    for (const g of customGroups) list.push({ id: g.id, label: `Group: ${g.name}` });
    if (user) {
      for (const p of staffPeers) list.push({ id: makeDmChannelId(user.id, p.id), label: `DM: ${p.name}` });
    }
    return list;
  }, [visibleChannels, customGroups, staffPeers, user]);

  const screenPopCalls = useMemo(() => {
    const myExt = pbxConfig?.myExtension?.ext;
    return activeCalls.filter((c) => {
      if (dismissedCallIds[c.pbxCallId]) return false;
      if (user?.isOwner || user?.role === 'OFFICE_ADMIN') return true;
      return !myExt || c.extension === myExt || c.staffUserId === user?.id;
    });
  }, [activeCalls, dismissedCallIds, pbxConfig?.myExtension?.ext, user]);

  const openExternalFromAnywhere = (phoneOrVaultToken: string, name?: string) => {
    setActiveExternalPhone(phoneOrVaultToken);
    setView('external');
    setMobileShowDetail(true);
    if (!phoneOrVaultToken.startsWith('vault:') && name && !externalThreads.some((t) => t.phoneE164 === phoneOrVaultToken)) {
      setExtPhone(phoneOrVaultToken);
      setExtName(name);
    }
  };

  const openDmFromAnywhere = (peerUserId: string) => {
    if (!user || peerUserId === user.id) return;
    setActiveThread(makeDmChannelId(user.id, peerUserId));
    setView('chats');
    setMobileShowDetail(true);
  };

  // --- Auth Loading / Signed Out states (Zero spinners) ---
  if (loading) {
    return (
      <div className="h-[100dvh] w-full bg-[#070E1A] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#0F1929] border border-[#D7B158]/30 p-6 text-center space-y-4 shadow-2xl">
          <img
            src="/brand/betterway-logo-horizontal-dark-transparent.svg"
            alt="Betterway Mortgages LLC"
            className="h-9 mx-auto object-contain"
          />
          <div className="space-y-1">
            <div className="text-sm font-extrabold text-white">Betterway Inside</div>
            <div className="text-xs text-slate-400">Connecting Internal Messaging, Lead Vault, External Lines &amp; Cloud PBX…</div>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div className="h-full w-2/3 rounded-full bg-[#179373]" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-[100dvh] w-full bg-[#070E1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#0F1929] border border-[#D7B158]/30 p-8 text-center space-y-5 shadow-2xl">
          <img
            src="/brand/betterway-logo-horizontal-dark-transparent.svg"
            alt="Betterway Mortgages LLC"
            className="h-10 mx-auto object-contain"
          />
          <div className="space-y-1.5">
            <h1 className="text-lg font-extrabold text-white">Sign in to Betterway Inside</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Your standalone internal messaging workspace with Confidential Lead Vault, integrated Cloud PBX extensions, browser WebRTC phone, and 2-way WhatsApp Business external lines.
            </p>
          </div>
          <Link
            href="/login?next=/inside"
            className="w-full h-11 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition"
          >
            Sign In with Betterway Staff Account
          </Link>
        </div>
      </div>
    );
  }

  const showMiddleList = view === 'chats' || view === 'external' || view === 'contacts';
  const myExt = pbxConfig?.myExtension?.ext || '100';

  const navItems: Array<{
    key: InsideView;
    label: string;
    icon: typeof MessagesSquare;
    badge?: number;
    dot?: boolean;
  }> = [
    { key: 'chats', label: 'Chats', icon: MessagesSquare, badge: totalInternalUnread },
    { key: 'vault', label: 'Vault', icon: ShieldCheck, badge: vaultLeads.length },
    { key: 'external', label: 'External', icon: MessageCircle, badge: totalExternalUnread },
    {
      key: 'phone',
      label: 'Phone',
      icon: PhoneCall,
      badge: activeCalls.length,
      dot: Boolean(pbxConfig?.configured && activeCalls.length === 0),
    },
    { key: 'contacts', label: 'Team', icon: Users },
    { key: 'day', label: 'My day', icon: ClipboardList },
    { key: 'settings', label: 'Setup', icon: Settings },
  ];

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col md:flex-row bg-[#F1EFE9] dark:bg-[#0B1320] text-[#070E1A] dark:text-slate-100">
      {/* === 1. DESKTOP LEFT APP RAIL === */}
      <aside className="hidden md:flex w-[72px] shrink-0 flex-col items-center justify-between bg-[#070E1A] text-white border-r border-white/10 py-3.5 select-none">
        <div className="flex flex-col items-center gap-3.5 w-full">
          <button
            type="button"
            onClick={() => {
              setView('chats');
              setMobileShowDetail(false);
            }}
            title="Betterway Inside — Internal Messaging, Lead Vault & Cloud PBX"
            className="size-11 rounded-xl bg-[#0F1929] border border-[#D7B158]/40 flex items-center justify-center hover:border-[#D7B158] transition cursor-pointer p-1.5"
          >
            <img src="/brand/betterway-icon.svg" alt="Betterway Inside" className="w-full h-full object-contain" />
          </button>

          <nav className="flex flex-col items-center gap-1 w-full px-2" aria-label="Betterway Inside navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setView(item.key);
                    if (item.key === 'vault' || item.key === 'phone' || item.key === 'day' || item.key === 'settings') {
                      setMobileShowDetail(true);
                    }
                  }}
                  title={item.label}
                  className={`relative w-full py-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                    active
                      ? 'bg-[#0E6954] text-white shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon size={18} />
                  <span className="text-[9px] font-bold tracking-wide">{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#D7B158] text-[#070E1A] text-[9px] font-black flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : item.dot ? (
                    <span className="absolute top-1.5 right-2 size-2 rounded-full bg-[#179373]" />
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Rail Controls */}
        <div className="flex flex-col items-center gap-1.5 w-full px-2">
          {installPrompt && (
            <button
              type="button"
              onClick={() => void handleInstallPwa()}
              title="Install Betterway Inside App"
              className="w-full py-1.5 rounded-xl bg-[#D7B158] text-[#070E1A] flex flex-col items-center justify-center gap-0.5 text-[9px] font-black cursor-pointer"
            >
              <Smartphone size={14} />
              Install
            </button>
          )}
          <Link
            href="/inside/download"
            title="Download Betterway Inside Android .apk & iPhone Guide"
            className="w-full py-1.5 rounded-xl bg-[#0E6954]/25 hover:bg-[#0E6954]/45 border border-[#179373]/40 text-[#D7B158] flex flex-col items-center justify-center gap-0.5 text-[8.5px] font-black transition"
          >
            <Smartphone size={14} />
            APK
          </Link>
          <button
            type="button"
            onClick={toggleDark}
            title={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="size-9 rounded-xl text-slate-300 hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <Link
            href="/os/dashboard"
            title="Open Betterway OS ERP"
            className="size-9 rounded-xl text-slate-300 hover:bg-white/10 flex items-center justify-center"
          >
            <ExternalLink size={15} />
          </Link>
          <button
            type="button"
            onClick={() => setView('phone')}
            title={`Your PBX Extension: Ext ${myExt}`}
            className="mt-0.5 flex flex-col items-center gap-1 cursor-pointer"
          >
            <StaffAvatar name={user.name} avatarUrl={user.avatarUrl} initials={user.initials} size="sm" />
            <span className="px-1.5 py-0.5 rounded bg-[#0E6954]/30 border border-[#179373]/40 text-[#D7B158] text-[9px] font-black font-mono">
              {myExt}
            </span>
          </button>
        </div>
      </aside>

      {/* === 2. MIDDLE LIST PANE (Chats / External / Team Directory) === */}
      {showMiddleList && (
        <section
          className={`${
            mobileShowDetail ? 'hidden md:flex' : 'flex'
          } w-full md:w-[340px] lg:w-[370px] shrink-0 flex-col bg-white dark:bg-[#0F1929] border-r border-slate-200 dark:border-white/10 h-full overflow-hidden`}
        >
          {/* List Header */}
          <div className="shrink-0 bg-[#070E1A] text-white px-4 py-3 border-b border-white/10">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/brand/betterway-logo-horizontal-dark-transparent.svg"
                  alt="Betterway Mortgages LLC"
                  className="h-6 object-contain shrink-0"
                />
                <span className="px-1.5 py-0.5 rounded bg-[#0E6954] text-white text-[9px] font-black uppercase tracking-wider shrink-0">
                  Inside
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setView('phone');
                    setMobileShowDetail(true);
                  }}
                  title="Open Betterway Cloud PBX Desk"
                  className="px-2 h-7 rounded-lg bg-white/10 hover:bg-white/15 border border-[#D7B158]/30 text-[#D7B158] text-[10px] font-black font-mono inline-flex items-center gap-1 cursor-pointer"
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      pbxConfig?.configured ? 'bg-[#179373]' : 'bg-amber-400'
                    }`}
                  />
                  Ext {myExt}
                </button>
                {view === 'chats' && (
                  <button
                    type="button"
                    onClick={() => setShowNewGroupModal(true)}
                    title="Create Staff Group"
                    className="size-7 rounded-lg bg-[#0E6954] hover:bg-[#179373] text-white flex items-center justify-center cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                )}
                {view === 'external' && (
                  <button
                    type="button"
                    onClick={() => setShowNewExternalModal(true)}
                    title="New External WhatsApp / SMS / Call"
                    className="size-7 rounded-lg bg-[#0E6954] hover:bg-[#179373] text-white flex items-center justify-center cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <div className="relative flex-1">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={view === 'chats' ? chatSearch : view === 'external' ? externalSearch : contactSearch}
                  onChange={(e) => {
                    if (view === 'chats') setChatSearch(e.target.value);
                    else if (view === 'external') setExternalSearch(e.target.value);
                    else setContactSearch(e.target.value);
                  }}
                  placeholder={
                    view === 'chats'
                      ? 'Search staff, groups, #channels…'
                      : view === 'external'
                        ? 'Search contact, vault code, case…'
                        : 'Search Betterway staff or Ext…'
                  }
                  className="w-full h-9 pl-8 pr-3 rounded-xl bg-white/10 text-white placeholder:text-slate-400 text-xs outline-none border border-white/10 focus:border-[#D7B158]"
                />
              </div>
            </div>

            {view === 'chats' && (
              <div className="mt-2.5 flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                {(
                  [
                    ['all', 'All'],
                    ['unread', 'Unread'],
                    ['dm', 'Direct'],
                    ['groups', 'Groups'],
                    ['channels', 'Channels'],
                    ['pinned', 'Pinned'],
                  ] as Array<[ChatFilter, string]>
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setChatFilter(k)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 transition cursor-pointer ${
                      chatFilter === k
                        ? 'bg-[#D7B158] text-[#070E1A]'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            {view === 'external' && (
              <div className="mt-2.5 flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                {(
                  [
                    ['all', 'All Lines'],
                    ['unread', 'Unread'],
                    ['WHATSAPP', 'WhatsApp'],
                    ['PBX_CALL', 'PBX Calls'],
                    ['PBX_SMS', 'SMS'],
                  ] as Array<[ExternalFilter, string]>
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setExternalFilter(k)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 transition cursor-pointer ${
                      externalFilter === k
                        ? 'bg-[#D7B158] text-[#070E1A]'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* List Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 pb-16 md:pb-2">
            {view === 'chats' && (
              <>
                {unifiedChatRows.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <div className="text-xs font-bold text-[#070E1A] dark:text-white">No conversations match</div>
                    <div className="text-[11px] text-[#516075] dark:text-slate-400">
                      Clear your search filter or create a new staff group.
                    </div>
                  </div>
                ) : (
                  unifiedChatRows.map((row) => {
                    const selected = activeThread === row.id;
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => {
                          setActiveThread(row.id);
                          setMobileShowDetail(true);
                        }}
                        className={`w-full text-left px-3.5 py-3 flex items-center gap-3 transition cursor-pointer ${
                          selected
                            ? 'bg-[#F1EFE9] dark:bg-white/10 border-l-[3px] border-l-[#0E6954]'
                            : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="relative shrink-0">
                          {row.kind === 'dm' ? (
                            <StaffAvatar
                              name={row.title}
                              avatarUrl={row.avatarUrl}
                              initials={row.initials || row.title.slice(0, 2).toUpperCase()}
                              size="md"
                            />
                          ) : row.kind === 'group' ? (
                            <div className="size-10 rounded-full bg-[#0E6954] text-white flex items-center justify-center">
                              <Users size={17} />
                            </div>
                          ) : (
                            <div className="size-10 rounded-full bg-[#070E1A] text-[#D7B158] flex items-center justify-center">
                              {row.ownerOnly ? <Lock size={15} /> : <Hash size={17} />}
                            </div>
                          )}
                          {row.kind === 'dm' && row.ext && extensionStatuses[row.ext] && (
                            <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full bg-[#179373] border-2 border-white dark:border-[#0F1929]" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs font-extrabold truncate text-[#070E1A] dark:text-white">
                                {row.title}
                              </span>
                              {row.ext && (
                                <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-white/10 text-[9px] font-mono font-bold text-[#516075] dark:text-slate-300 shrink-0">
                                  {row.ext}
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-[10px] shrink-0 font-semibold ${
                                row.unread > 0 ? 'text-[#0E6954] dark:text-[#179373] font-extrabold' : 'text-[#516075] dark:text-slate-400'
                              }`}
                            >
                              {row.lastTime}
                            </span>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 min-w-0 text-[11px] text-[#516075] dark:text-slate-400 truncate">
                              {row.lastSenderIsMe && <CheckCheck size={12} className="text-[#179373] shrink-0" />}
                              <span className="truncate">{row.preview}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {row.pinned && <Pin size={11} className="text-[#8A6518]" />}
                              {row.muted && <BellOff size={11} className="text-slate-400" />}
                              {row.unread > 0 && (
                                <span className="min-w-[19px] h-[19px] px-1.5 rounded-full bg-[#0E6954] text-white text-[10px] font-black flex items-center justify-center">
                                  {row.unread}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </>
            )}

            {view === 'external' && (
              <>
                <div className="px-3.5 py-2.5 bg-[#F7F5EE] dark:bg-white/[0.03] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#516075] dark:text-slate-400">
                    <span
                      className={`size-2 rounded-full ${
                        whatsappConfig?.configured || pbxConfig?.configured ? 'bg-[#179373]' : 'bg-amber-500'
                      }`}
                    />
                    {whatsappConfig?.configured ? 'WhatsApp Cloud Live' : 'WhatsApp Standby'} ·{' '}
                    {pbxConfig?.configured ? 'Cloud PBX Live' : 'Cloud PBX Standby'}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadExternalList()}
                    className="text-[10px] font-extrabold text-[#0E6954] dark:text-[#179373] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={11} /> Refresh
                  </button>
                </div>

                {filteredExternalThreads.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    <div className="size-12 rounded-2xl bg-[#070E1A] text-[#179373] mx-auto flex items-center justify-center">
                      <MessageCircle size={20} />
                    </div>
                    <div className="space-y-1">
                      <div className="text-xs font-extrabold text-[#070E1A] dark:text-white">
                        No External Conversations Yet
                      </div>
                      <div className="text-[11px] text-[#516075] dark:text-slate-400 leading-relaxed">
                        Inbound WhatsApp messages, Cloud PBX calls, and External SMS appear here automatically, or start a new conversation below.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowNewExternalModal(true)}
                      className="px-3.5 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={13} /> New External Chat / Call
                    </button>
                  </div>
                ) : (
                  filteredExternalThreads.map((t) => {
                    const token = t.vaultLocked && t.vaultId ? `vault:${t.vaultId}` : t.phoneE164;
                    const selected = activeExternalPhone === token || activeExternalPhone === t.phoneKey;
                    return (
                      <button
                        key={t.phoneKey}
                        type="button"
                        onClick={() => {
                          setActiveExternalPhone(token);
                          setMobileShowDetail(true);
                        }}
                        className={`w-full text-left px-3.5 py-3 flex items-center gap-3 transition cursor-pointer ${
                          selected
                            ? 'bg-[#F1EFE9] dark:bg-white/10 border-l-[3px] border-l-[#0E6954]'
                            : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="size-10 rounded-full bg-[#070E1A] text-[#D7B158] flex items-center justify-center text-xs font-black shrink-0">
                          {t.vaultLocked ? <Lock size={15} /> : t.displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold truncate text-[#070E1A] dark:text-white">
                              {t.displayName}
                            </span>
                            <span className="text-[10px] text-[#516075] dark:text-slate-400 shrink-0">
                              {formatDubaiTime(t.lastMessageAt)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-mono text-[#516075] dark:text-slate-400">
                              {t.phoneE164}
                            </span>
                            {t.vaultLocked && (
                              <span className="px-1.5 py-0.2 rounded bg-[#070E1A] text-[#D7B158] text-[9px] font-black">
                                VAULT
                              </span>
                            )}
                            {t.caseRef && !t.vaultLocked && (
                              <span className="px-1.5 py-0.2 rounded bg-[#D7B158]/20 text-[#8A6518] dark:text-[#D7B158] text-[9px] font-extrabold">
                                {t.caseRef}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#516075] dark:text-slate-400 truncate">
                              {t.lastMessagePreview}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {t.channelsUsed.includes('WHATSAPP') && (
                                <span className="px-1 py-0.2 rounded bg-[#0E6954]/15 text-[#0E6954] dark:text-[#179373] text-[8px] font-black">
                                  WA
                                </span>
                              )}
                              {t.channelsUsed.includes('PBX_CALL') && (
                                <span className="px-1 py-0.2 rounded bg-[#D7B158]/20 text-[#8A6518] dark:text-[#D7B158] text-[8px] font-black">
                                  PBX
                                </span>
                              )}
                              {t.channelsUsed.includes('PBX_SMS') && (
                                <span className="px-1 py-0.2 rounded bg-slate-200 dark:bg-white/10 text-[#070E1A] dark:text-slate-200 text-[8px] font-black">
                                  SMS
                                </span>
                              )}
                              {t.unreadCount > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0E6954] text-white text-[10px] font-black flex items-center justify-center">
                                  {t.unreadCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </>
            )}

            {view === 'contacts' && (
              <>
                {OFFICIAL_ROSTER.filter((m) => {
                  const q = contactSearch.trim().toLowerCase();
                  const ext = pbxConfig?.extensionMap?.[m.id]?.ext || '';
                  return !q || `${m.name} ${m.designation} ${m.department} ${ext}`.toLowerCase().includes(q);
                }).map((member, idx) => {
                  const ext =
                    pbxConfig?.extensionMap?.[member.id]?.ext ||
                    (member.id === 'USR-00' ? '100' : String(101 + idx));
                  const online = extensionStatuses[ext];
                  const isMe = member.id === user.id;
                  return (
                    <div
                      key={member.id}
                      className="px-3.5 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <StaffAvatar name={member.name} avatarUrl={member.avatarUrl} initials={member.initials} size="md" />
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white dark:border-[#0F1929] ${
                              online ? 'bg-[#179373]' : 'bg-slate-400'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold truncate text-[#070E1A] dark:text-white">
                              {member.name} {isMe ? '(You)' : ''}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#070E1A] text-[#D7B158] text-[9px] font-mono font-black shrink-0">
                              Ext {ext}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#516075] dark:text-slate-400 truncate">
                            {member.designation} · {member.department}
                          </div>
                        </div>
                      </div>
                      {!isMe && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openDmFromAnywhere(member.id)}
                            title={`Direct Message ${member.name}`}
                            className="size-8 rounded-lg bg-[#0E6954]/10 text-[#0E6954] dark:text-[#179373] hover:bg-[#0E6954]/20 flex items-center justify-center cursor-pointer"
                          >
                            <MessagesSquare size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePbxCall({ to: ext, contactName: member.name })}
                            title={`Call PBX Ext ${ext}`}
                            className="size-8 rounded-lg bg-[#D7B158]/20 text-[#8A6518] dark:text-[#D7B158] hover:bg-[#D7B158]/30 flex items-center justify-center cursor-pointer"
                          >
                            <PhoneCall size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => startLiveKitCall({ calleeId: member.id, video: true })}
                            title={`HD Video Call ${member.name}`}
                            className="size-8 rounded-lg bg-slate-100 dark:bg-white/10 text-[#070E1A] dark:text-white hover:bg-slate-200 dark:hover:bg-white/15 flex items-center justify-center cursor-pointer"
                          >
                            <Video size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </section>
      )}

      {/* === 3. RIGHT MAIN WORKSPACE PANE === */}
      <main
        className={`${
          showMiddleList && !mobileShowDetail ? 'hidden md:flex' : 'flex'
        } flex-1 min-w-0 h-full flex-col overflow-hidden`}
      >
        {(view === 'chats' || view === 'contacts') && (
          <InternalWhatsAppPane
            user={user}
            activeThread={activeThread}
            activeChannelDef={activeChannelDef}
            activeCustomGroup={activeCustomGroup}
            activeDmPeer={activeDmPeer}
            activePeerExt={activePeerExt}
            messages={messages}
            peerReadAt={peerReadAt}
            peerDeliveredAt={peerDeliveredAt}
            typingUsers={typingUsers}
            activeGroupCall={activeGroupCall}
            isPinned={pinnedThreads.includes(activeThread)}
            isMuted={mutedThreads.includes(activeThread)}
            forwardTargets={forwardTargets}
            onBackMobile={() => setMobileShowDetail(false)}
            onTogglePin={handleTogglePin}
            onToggleMute={(ch) => void handleToggleMute(ch)}
            onSendMessage={handleSendMessage}
            onToggleReaction={handleToggleReaction}
            onPbxCall={handlePbxCall}
            onToast={toast}
          />
        )}

        {view === 'vault' && (
          <LeadVaultPanel
            leads={vaultLeads}
            canManage={canManageVault}
            canAssign={canAssignVault}
            selectedVaultId={selectedVaultId}
            myExt={myExt}
            onSelectVaultId={setSelectedVaultId}
            onRefresh={loadLeadVault}
            onBlindPbxCall={(vaultId, label) => handlePbxCall({ vaultId, contactName: label })}
            onOpenVaultExternalThread={(vaultId) => openExternalFromAnywhere(`vault:${vaultId}`)}
            onToast={toast}
          />
        )}

        {view === 'external' && (
          <ExternalLinesPane
            thread={activeExternalDetail}
            pbxConfig={pbxConfig}
            whatsappConfig={whatsappConfig}
            canManageVault={canManageVault}
            onBackMobile={() => setMobileShowDetail(false)}
            onReloadThread={async (token) => {
              await loadExternalDetail(token, true);
            }}
            onRefreshList={loadExternalList}
            onPbxCall={handlePbxCall}
            onOpenNewExternalModal={() => setShowNewExternalModal(true)}
            onOpenSettings={() => setView('settings')}
            onToast={toast}
          />
        )}

        {view === 'phone' && (
          <CloudPbxPhoneDesk
            pbxConfig={pbxConfig}
            activeCalls={activeCalls}
            calls={pbxCalls}
            extensionStatuses={extensionStatuses}
            canManageVault={canManageVault}
            onRefreshCalls={loadPbxCalls}
            onPlacePbxCall={handlePbxCall}
            onSendPbxSms={handlePbxSms}
            onOpenExternalThread={openExternalFromAnywhere}
            onOpenDm={openDmFromAnywhere}
            onOpenSettings={() => setView('settings')}
            onToast={toast}
            initialDial={initialDial}
          />
        )}

        {view === 'day' && (
          <div className="flex-1 overflow-y-auto bg-white text-[#070E1A] p-4 md:p-8 pb-24 md:pb-8">
            <DailyActivityPanel />
          </div>
        )}

        {view === 'settings' && (
          <InsideIntegrationsPanel
            pbxConfig={pbxConfig}
            whatsappConfig={whatsappConfig}
            dark={dark}
            canInstallPwa={Boolean(installPrompt)}
            onToggleDark={toggleDark}
            onInstallPwa={() => void handleInstallPwa()}
            onLogout={handleLogout}
            onReloadConfigs={loadConfigs}
            onSyncStatuses={setExtensionStatuses}
            onToast={toast}
          />
        )}
      </main>

      {/* === WHATSAPP-STYLE MOBILE FLOATING ACTION BUTTON (FAB) === */}
      {!mobileShowDetail && (view === 'chats' || view === 'external') && (
        <button
          type="button"
          onClick={() => {
            triggerInsideNativeHaptic('light');
            if (view === 'chats') setShowNewGroupModal(true);
            else setShowNewExternalModal(true);
          }}
          aria-label={view === 'chats' ? 'New Staff Group or Chat' : 'New External WhatsApp, SMS or Call'}
          title={view === 'chats' ? 'New Staff Group' : 'New External Chat / Call'}
          className="md:hidden fixed right-4 bottom-20 z-30 size-14 rounded-2xl bg-[#0E6954] hover:bg-[#179373] active:scale-95 text-white shadow-xl border border-[#D7B158]/40 flex items-center justify-center transition cursor-pointer"
        >
          {view === 'chats' ? <MessagesSquare size={22} /> : <MessageCircle size={22} />}
        </button>
      )}

      {/* === WHATSAPP-STYLE MOBILE BOTTOM NAVIGATION BAR === */}
      {(!mobileShowDetail || view === 'vault' || view === 'phone' || view === 'day' || view === 'settings') && (
        <nav
          aria-label="Mobile Inside navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#070E1A]/98 backdrop-blur-md border-t border-white/10 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-2xl"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  triggerInsideNativeHaptic('light');
                  setView(item.key);
                  setMobileShowDetail(item.key === 'vault' || item.key === 'phone' || item.key === 'day' || item.key === 'settings');
                }}
                className={`relative flex-1 py-1 flex flex-col items-center gap-0.5 text-[10px] font-extrabold cursor-pointer transition ${
                  active ? 'text-white' : 'text-slate-400'
                }`}
              >
                <span
                  className={`relative inline-flex items-center justify-center w-12 h-7 rounded-full transition ${
                    active ? 'bg-[#0E6954] text-white shadow-xs' : 'bg-transparent'
                  }`}
                >
                  <Icon size={17} />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#D7B158] text-[#070E1A] text-[8.5px] font-black flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : item.dot ? (
                    <span className="absolute top-0.5 right-2 size-2 rounded-full bg-[#179373]" />
                  ) : null}
                </span>
                <span className={active ? 'text-[#D7B158]' : 'text-slate-400'}>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* === LIVE CLOUD PBX INCOMING CALL SCREEN-POP OVERLAY === */}
      {screenPopCalls.length > 0 && (
        <div className="fixed top-4 right-4 z-50 w-[340px] max-w-[calc(100vw-2rem)] space-y-2">
          {screenPopCalls.slice(0, 2).map((call) => {
            const remoteNumber = call.direction === 'OUTBOUND' ? call.destinationNumber : call.callerNumber;
            return (
              <div
                key={call.pbxCallId}
                className="rounded-2xl bg-[#070E1A] text-white border-2 border-[#D7B158] shadow-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="size-10 rounded-xl bg-[#0E6954] text-white flex items-center justify-center shrink-0">
                      {call.vaultLocked ? <Lock size={18} /> : <PhoneIncoming size={18} />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-[#D7B158] text-[#070E1A] text-[9px] font-black uppercase">
                          {call.state === 'RINGING' ? 'Incoming PBX Call' : 'Live PBX Call'}
                        </span>
                        <span className="text-[10px] font-mono text-slate-300">Ext {call.extension}</span>
                      </div>
                      <div className="text-sm font-extrabold truncate mt-0.5">
                        {call.matchedContactName || remoteNumber}
                      </div>
                      <div className="text-[11px] font-mono text-slate-300 truncate">
                        {remoteNumber}
                        {call.matchedCaseRef ? ` · ${call.matchedCaseRef}` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedCallIds((prev) => ({ ...prev, [call.pbxCallId]: true }))
                    }
                    className="size-7 rounded-lg hover:bg-white/10 text-slate-400 flex items-center justify-center cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      call.vaultLocked && call.vaultId
                        ? openExternalFromAnywhere(`vault:${call.vaultId}`, call.matchedContactName)
                        : openExternalFromAnywhere(remoteNumber, call.matchedContactName)
                    }
                    className="flex-1 h-8 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <MessageCircle size={12} /> Open Thread
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setView('phone');
                      setMobileShowDetail(true);
                    }}
                    className="px-3 h-8 rounded-xl bg-white/10 hover:bg-white/15 text-[#D7B158] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Phone size={12} /> Phone Desk
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* === MODAL: CREATE CUSTOM STAFF GROUP === */}
      {showNewGroupModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/15 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="px-5 py-3.5 bg-[#070E1A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-[#D7B158]" />
                <span className="text-sm font-extrabold">New Internal Staff Group</span>
              </div>
              <button
                type="button"
                onClick={() => setShowNewGroupModal(false)}
                className="size-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                  Group Name *
                </label>
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Deal Room — Marina Penthouse AED 4.2M"
                  required
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                    Case Ref (Optional)
                  </label>
                  <input
                    value={groupCaseRef}
                    onChange={(e) => setGroupCaseRef(e.target.value)}
                    placeholder="BW-2026-041"
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                    Purpose
                  </label>
                  <input
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    placeholder="FOL & Trustee closing"
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1.5">
                  Add Betterway Staff Members
                </label>
                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
                  {staffPeers.map((m) => {
                    const checked = groupMemberIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StaffAvatar name={m.name} avatarUrl={m.avatarUrl} initials={m.initials} size="sm" />
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{m.name}</div>
                            <div className="text-[10px] text-[#516075] dark:text-slate-400 truncate">
                              {m.designation}
                            </div>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setGroupMemberIds((prev) =>
                              prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                            )
                          }
                          className="size-4 accent-[#0E6954]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewGroupModal(false)}
                  className="px-4 h-9 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={groupBusy}
                  className="px-4 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check size={14} /> {groupBusy ? 'Creating…' : 'Create Group'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* === MODAL: START NEW EXTERNAL CONVERSATION / PBX CALL / SMS === */}
      {showNewExternalModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateExternal}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/15 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="px-5 py-3.5 bg-[#070E1A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus size={16} className="text-[#179373]" />
                <span className="text-sm font-extrabold">New External Line Communication</span>
              </div>
              <button
                type="button"
                onClick={() => setShowNewExternalModal(false)}
                className="size-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                    Phone (E.164) *
                  </label>
                  <input
                    value={extPhone}
                    onChange={(e) => setExtPhone(e.target.value)}
                    placeholder="+971 50 123 4567"
                    required
                    className="w-full h-10 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                    Client / RM Name
                  </label>
                  <input
                    value={extName}
                    onChange={(e) => setExtName(e.target.value)}
                    placeholder="e.g. Tariq Al Mansoori"
                    className="w-full h-10 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                  Linked Case Ref (Optional)
                </label>
                <input
                  value={extCaseRef}
                  onChange={(e) => setExtCaseRef(e.target.value)}
                  placeholder="BW-2026-041"
                  className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1.5">
                  External Line Channel
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['WHATSAPP', 'WhatsApp Business'],
                      ['PBX_CALL', 'Cloud PBX Call'],
                      ['PBX_SMS', 'Betterway SMS'],
                      ['INTERNAL_NOTE', 'Log Private Note'],
                    ] as const
                  ).map(([mode, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setExtAction(mode)}
                      className={`h-9 rounded-xl text-[11px] font-extrabold border transition cursor-pointer ${
                        extAction === mode
                          ? 'bg-[#0E6954] text-white border-[#0E6954]'
                          : 'bg-[#F7F5EE] dark:bg-white/5 text-[#070E1A] dark:text-slate-200 border-slate-200 dark:border-white/10'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {extAction !== 'PBX_CALL' && (
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300 mb-1">
                    Message *
                  </label>
                  <textarea
                    value={extText}
                    onChange={(e) => setExtText(e.target.value)}
                    rows={3}
                    placeholder={
                      extAction === 'WHATSAPP'
                        ? 'Type your WhatsApp Business message…'
                        : extAction === 'PBX_SMS'
                          ? 'Type external SMS…'
                          : 'Internal note visible only to Betterway staff…'
                    }
                    className="w-full p-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954] resize-none"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewExternalModal(false)}
                  className="px-4 h-9 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={extBusy}
                  className="px-4 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {extAction === 'PBX_CALL' ? <PhoneCall size={14} /> : <MessageCircle size={14} />}
                  {extBusy
                    ? 'Processing…'
                    : extAction === 'PBX_CALL'
                      ? `Dial via Ext ${myExt}`
                      : 'Send & Open Thread'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
