import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BellOff,
  Check,
  CornerUpLeft,
  Download,
  Edit2,
  FileText,
  Forward,
  Paperclip,
  Phone,
  Pin,
  Plus,
  Search,
  Send,
  Smile,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { api, apiGet, apiPatch, apiPost } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton } from '../../ui/kit';

interface DirectoryContact {
  id: number;
  userId?: number | null;
  partnerAgencyId?: number;
  name: string;
  email: string;
  phone?: string;
  designation?: string;
  companyName?: string;
  company_name?: string | null;
  isExternal: boolean;
  is_external?: boolean;
  online?: boolean;
}

interface WaThread {
  id: number;
  title: string;
  display_title?: string;
  kind: 'dm' | 'group' | 'channel' | 'external' | string;
  description?: string;
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
  unread_count?: number;
  member_count?: number;
  is_external_thread?: boolean;
  peer?: DirectoryContact | null;
  members?: DirectoryContact[];
  last_message_at?: string;
  last_message?: {
    id: number;
    user_id: number;
    sender_name: string;
    kind: string;
    body: string;
    file_name?: string | null;
    deleted?: boolean;
    delivery_status?: 'sent' | 'delivered' | 'read';
  } | null;
  created_at?: string;
}

interface WaMessage {
  id: number;
  thread_id: number;
  user_id: number;
  sender_name: string;
  sender_designation?: string;
  sender_is_external?: boolean;
  sender_company_name?: string | null;
  kind: string;
  body: string;
  deleted?: boolean;
  edited_at?: string | null;
  forwarded?: boolean;
  reply_to?: {
    id: number;
    sender_name: string;
    body: string;
    file_name?: string | null;
  } | null;
  attachment?: {
    file_id?: number | null;
    file_name: string;
    file_mime: string;
    file_size: number;
    url?: string | null;
  } | null;
  reactions?: Array<{
    emoji: string;
    count: number;
    reactedByMe?: boolean;
  }>;
  delivery_status?: 'sent' | 'delivered' | 'read';
  created_at: string;
}

type FilterKey = 'all' | 'unread' | 'internal' | 'external' | 'groups' | 'archived';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🙏', '🔥', '✅'];

function fmtTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function fmtDayLabel(iso?: string): string {
  if (!iso) return 'Today';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Today';
  const today = new Date();
  const yest = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtSize(bytes?: number): string {
  const n = Number(bytes || 0);
  if (n <= 0) return 'File';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function Ticks({ status }: { status?: 'sent' | 'delivered' | 'read' }) {
  if (status === 'read') {
    return <span className="font-bold text-[11px] text-sky-600 ml-1">✓✓</span>;
  }
  if (status === 'delivered') {
    return <span className="font-bold text-[11px] text-slate-500 ml-1">✓✓</span>;
  }
  return <span className="font-bold text-[11px] text-slate-400 ml-1">✓</span>;
}

export function WhatsAppWebMessenger({
  onStartCall,
}: {
  onStartCall?: (target: { threadId: number; title: string }, isVideo: boolean) => void;
}) {
  const { user, isOwner } = useMeta();
  const toast = useToast();
  const meId = Number(user?.id ?? 0);
  const isExternalUser = Boolean((user as unknown as { party_id?: number })?.party_id);

  const [threads, setThreads] = useState<WaThread[]>([]);
  const [directory, setDirectory] = useState<DirectoryContact[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<WaMessage[]>([]);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<WaMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<WaMessage | null>(null);
  const [reactionTargetId, setReactionTargetId] = useState<number | null>(null);
  const [forwardMsg, setForwardMsg] = useState<WaMessage | null>(null);
  const [forwardTargets, setForwardTargets] = useState<number[]>([]);
  const [infoOpen, setInfoOpen] = useState(false);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // New Chat / Group / External Staff Modal
  const [newOpen, setNewOpen] = useState(false);
  const [newTab, setNewTab] = useState<'dm' | 'group' | 'external'>('dm');
  const [newScope, setNewScope] = useState<'all' | 'internal' | 'external'>('all');
  const [newSearch, setNewSearch] = useState('');
  const [grpTitle, setGrpTitle] = useState('');
  const [grpDesc, setGrpDesc] = useState('');
  const [grpPicked, setGrpPicked] = useState<number[]>([]);

  const [extName, setExtName] = useState('');
  const [extCompany, setExtCompany] = useState('');
  const [extRole, setExtRole] = useState('External RERA Partner');
  const [extEmail, setExtEmail] = useState('');
  const [extPhone, setExtPhone] = useState('');
  const [extPassword, setExtPassword] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const msgEndRef = useRef<HTMLDivElement | null>(null);
  const lastTypingAtRef = useRef(0);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadThreads = useCallback(async () => {
    try {
      const res = await apiGet<{ threads?: WaThread[] }>('/api/chat/threads');
      const list = Array.isArray(res?.threads) ? res.threads : [];
      setThreads(list);
      setActiveId((prev) => {
        if (prev && list.some((t) => Number(t.id) === Number(prev))) return prev;
        return list.find((t) => !t.archived)?.id ?? list[0]?.id ?? null;
      });
    } catch {
      /* ignore */
    }
  }, []);

  const loadDirectory = useCallback(async () => {
    try {
      const res = await apiGet<{ members?: DirectoryContact[] }>('/api/chat/directory');
      setDirectory(Array.isArray(res?.members) ? res.members : []);
    } catch {
      /* ignore */
    }
  }, []);

  const loadMessages = useCallback(
    async (tid: number) => {
      try {
        const res = await apiGet<{ thread?: WaThread; messages?: WaMessage[] }>(
          `/api/chat/threads/${tid}/messages`,
        );
        setMessages(Array.isArray(res?.messages) ? res.messages : []);
        await apiPost(`/api/chat/threads/${tid}/read`, {}).catch(() => {});
        void loadThreads();
      } catch {
        setMessages([]);
      }
    },
    [loadThreads],
  );

  useEffect(() => {
    void loadThreads();
    void loadDirectory();
  }, [loadThreads, loadDirectory]);

  useEffect(() => {
    if (activeId) {
      void loadMessages(activeId);
    }
  }, [activeId, loadMessages]);

  useEffect(() => {
    // Only the list of messages scrolls. scrollIntoView would move the whole page and hide its heading.
    const list = msgEndRef.current?.parentElement;
    list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [messages.length, activeId]);

  // Live SSE chat stream for instant WhatsApp ticks, reactions, typing & messages
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/chat/stream', { withCredentials: true });
    es.addEventListener('chat', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data || '{}')) as {
          type?: string;
          threadId?: number;
          userId?: number;
          userName?: string;
          isTyping?: boolean;
        };
        if (parsed.type === 'typing' && Number(parsed.threadId) === Number(activeId)) {
          if (Number(parsed.userId) !== meId && parsed.isTyping) {
            setTypingUser(parsed.userName || 'Colleague');
            if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
            typingTimerRef.current = setTimeout(() => setTypingUser(null), 5_000);
          } else {
            setTypingUser(null);
          }
          return;
        }
        setTypingUser(null);
        void loadThreads();
        if (activeId && (!parsed.threadId || Number(parsed.threadId) === Number(activeId))) {
          void loadMessages(activeId);
        }
      } catch {
        void loadThreads();
      }
    });
    return () => {
      es.close();
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, [activeId, loadMessages, loadThreads, meId]);

  const activeThread = useMemo(
    () => threads.find((t) => Number(t.id) === Number(activeId)) ?? null,
    [threads, activeId],
  );

  const visibleThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter((t) => {
      if (filter === 'archived') {
        if (!t.archived) return false;
      } else if (t.archived) {
        return false;
      }
      if (filter === 'unread' && Number(t.unread_count || 0) <= 0) return false;
      if (filter === 'internal' && t.is_external_thread) return false;
      if (filter === 'external' && !t.is_external_thread) return false;
      if (filter === 'groups' && t.kind === 'dm') return false;
      if (!q) return true;
      const title = t.display_title || t.title || '';
      const last = t.last_message?.body || '';
      return `${title} ${t.description ?? ''} ${last}`.toLowerCase().includes(q);
    });
  }, [threads, filter, search]);

  const visibleMessages = useMemo(() => {
    const q = msgSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        !m.deleted &&
        `${m.body} ${m.sender_name} ${m.attachment?.file_name ?? ''}`.toLowerCase().includes(q),
    );
  }, [messages, msgSearch]);

  function onComposerChange(val: string) {
    setText(val);
    if (!activeId) return;
    const now = Date.now();
    if (val.trim() && now - lastTypingAtRef.current > 3_000) {
      lastTypingAtRef.current = now;
      void apiPost(`/api/chat/threads/${activeId}/typing`, { isTyping: true }).catch(() => {});
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !text.trim() || sending) return;
    setSending(true);
    try {
      if (editingMsg) {
        await apiPatch(`/api/chat/messages/${editingMsg.id}`, { body: text.trim() });
        setEditingMsg(null);
      } else {
        await apiPost(`/api/chat/threads/${activeId}/messages`, {
          body: text.trim(),
          ...(replyTo ? { reply_to_id: replyTo.id } : {}),
        });
        setReplyTo(null);
      }
      setText('');
      await loadMessages(activeId);
    } catch (err) {
      toast.error(err);
    } finally {
      setSending(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeId) return;
    setSending(true);
    try {
      const b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
      });
      await apiPost(`/api/chat/threads/${activeId}/messages`, {
        body: text.trim() || undefined,
        file_name: file.name,
        file_mime: file.type || 'application/octet-stream',
        attachment_base64: b64,
        ...(replyTo ? { reply_to_id: replyTo.id } : {}),
      });
      setText('');
      setReplyTo(null);
      await loadMessages(activeId);
      toast.success(`Sent ${file.name}`);
    } catch (err) {
      toast.error(err, 'Attachment upload failed');
    } finally {
      setSending(false);
    }
  }

  async function toggleReaction(messageId: number, emoji: string) {
    setReactionTargetId(null);
    try {
      await apiPost(`/api/chat/messages/${messageId}/react`, { emoji });
      if (activeId) await loadMessages(activeId);
    } catch (err) {
      toast.error(err);
    }
  }

  async function deleteMessage(messageId: number) {
    try {
      await api(`/api/chat/messages/${messageId}`, { method: 'DELETE' });
      if (activeId) await loadMessages(activeId);
      toast.success('Message deleted for everyone');
    } catch (err) {
      toast.error(err);
    }
  }

  async function togglePref(tid: number, key: 'pinned' | 'muted' | 'archived', current?: boolean) {
    try {
      await apiPatch(`/api/chat/threads/${tid}/prefs`, { [key]: !current });
      await loadThreads();
    } catch (err) {
      toast.error(err);
    }
  }

  async function openDmWith(contact: DirectoryContact) {
    try {
      const targetId = contact.userId ?? contact.id;
      const res = await apiPost<{ thread: WaThread }>('/api/chat/threads', {
        kind: 'dm',
        title: contact.name,
        memberIds: [targetId],
        ...(contact.partnerAgencyId ? { partnerAgencyId: contact.partnerAgencyId } : {}),
      });
      setNewOpen(false);
      await loadThreads();
      if (res?.thread?.id) setActiveId(res.thread.id);
    } catch (err) {
      toast.error(err);
    }
  }

  async function createNewGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!grpTitle.trim() || grpPicked.length === 0) {
      toast.warn('Enter a group name and select at least one participant.');
      return;
    }
    try {
      const res = await apiPost<{ thread: WaThread }>('/api/chat/threads', {
        kind: 'group',
        title: grpTitle.trim(),
        description: grpDesc.trim(),
        memberIds: grpPicked,
      });
      setGrpTitle('');
      setGrpDesc('');
      setGrpPicked([]);
      setNewOpen(false);
      await loadThreads();
      if (res?.thread?.id) setActiveId(res.thread.id);
      toast.success('Group chat created');
    } catch (err) {
      toast.error(err);
    }
  }

  async function onboardExternalAndChat(e: React.FormEvent) {
    e.preventDefault();
    if (!extName.trim() || !extEmail.trim()) return;
    try {
      const res = await apiPost<{ contact: DirectoryContact }>('/api/chat/external-contact', {
        name: extName.trim(),
        companyName: extCompany.trim() || extName.trim(),
        roleLabel: extRole,
        email: extEmail.trim(),
        phone: extPhone.trim() || undefined,
        enableLogin: Boolean(extPassword.trim()),
        password: extPassword.trim() || undefined,
      });
      setExtName('');
      setExtCompany('');
      setExtEmail('');
      setExtPhone('');
      setExtPassword('');
      await loadDirectory();
      if (res?.contact) await openDmWith(res.contact);
      toast.success('External partner added to Betterway Inside');
    } catch (err) {
      toast.error(err);
    }
  }

  async function confirmForward() {
    if (!forwardMsg || forwardTargets.length === 0) return;
    try {
      await apiPost(`/api/chat/messages/${forwardMsg.id}/forward`, {
        threadIds: forwardTargets,
      });
      toast.success(`Forwarded to ${forwardTargets.length} chat(s)`);
      setForwardMsg(null);
      setForwardTargets([]);
      await loadThreads();
    } catch (err) {
      toast.error(err);
    }
  }

  const totalUnread = threads.reduce(
    (s, t) => s + (t.archived ? 0 : Number(t.unread_count || 0)),
    0,
  );
  const activeTitle = activeThread?.display_title || activeThread?.title || 'Select a Chat';

  const directoryForModal = useMemo(() => {
    const q = newSearch.trim().toLowerCase();
    return directory
      .filter((c) => Number(c.userId ?? c.id) !== meId)
      .filter((c) => {
        if (newScope === 'internal' && c.isExternal) return false;
        if (newScope === 'external' && !c.isExternal) return false;
        if (!q) return true;
        return `${c.name} ${c.designation ?? ''} ${c.companyName ?? ''} ${c.email}`
          .toLowerCase()
          .includes(q);
      });
  }, [directory, meId, newScope, newSearch]);

  return (
    <div className="rounded-2xl overflow-hidden border border-black/10 shadow-xl bg-white text-[#070E1A] grid grid-cols-1 lg:grid-cols-12 min-h-[620px]">
      {/* LEFT SIDEBAR: WHATSAPP CONVERSATION LIST */}
      <div className="lg:col-span-4 border-r border-slate-200 flex flex-col bg-white">
        <div className="p-3.5 bg-[#F0F2F5] border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold text-[#070E1A]">Betterway Messenger</div>
            <div className="text-[11px] text-slate-500">
              Internal Staff &amp; External Partner Bridge
            </div>
          </div>
          <ActionButton
            variant="primary"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setNewOpen(true)}
          >
            New Chat
          </ActionButton>
        </div>

        <div className="p-2.5 border-b border-slate-100 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search internal or external chats…"
              className="w-full h-8 pl-8 pr-3 rounded-lg text-xs bg-[#F0F2F5] border border-transparent focus:border-[#0E6954] outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'unread', label: totalUnread ? `Unread (${totalUnread})` : 'Unread' },
                { id: 'internal', label: 'Internal' },
                { id: 'external', label: 'External' },
                { id: 'groups', label: 'Groups' },
                { id: 'archived', label: 'Archived' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition ${
                  filter === f.id
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[#F0F2F5] text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[500px]">
          {visibleThreads.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 space-y-2">
              <div>No chats in this filter yet.</div>
              <ActionButton
                variant="secondary"
                size="sm"
                icon={<UserPlus className="w-3.5 h-3.5" />}
                onClick={() => setNewOpen(true)}
              >
                Start 1:1, Group, or External Chat
              </ActionButton>
            </div>
          ) : (
            visibleThreads.map((t) => {
              const selected = Number(t.id) === Number(activeId);
              const title = t.display_title || t.title || 'Chat';
              const unread = Number(t.unread_count || 0);
              const last = t.last_message;
              const isMine = last && Number(last.user_id) === meId;
              const preview = last
                ? last.deleted
                  ? '🚫 This message was deleted'
                  : `${t.kind !== 'dm' && !isMine ? `${last.sender_name?.split(' ')[0]}: ` : ''}${
                      last.file_name && !last.body ? `📎 ${last.file_name}` : last.body
                    }`
                : t.description || 'Tap to message';

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveId(t.id)}
                  className={`w-full text-left px-3.5 py-3 flex items-center gap-3 cursor-pointer transition ${
                    selected ? 'bg-[#E7F3EF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="relative shrink-0">
                    <div
                      className={`w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-xs ${
                        t.is_external_thread
                          ? 'bg-[#8A6B1F]'
                          : t.kind === 'group'
                            ? 'bg-[#070E1A]'
                            : 'bg-[#0E6954]'
                      }`}
                    >
                      {title.slice(0, 2).toUpperCase()}
                    </div>
                    {t.kind === 'dm' && t.peer?.online && (
                      <span className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white absolute right-0 bottom-0" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-xs truncate flex items-center gap-1.5">
                        {title}
                        {t.is_external_thread && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">
                            EXT
                          </span>
                        )}
                      </span>
                      <span
                        className={`text-[10px] shrink-0 ${
                          unread > 0 ? 'text-[#0E6954] font-bold' : 'text-slate-400'
                        }`}
                      >
                        {fmtTime(t.last_message_at || t.created_at)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="text-[11.5px] text-slate-500 truncate flex items-center">
                        {isMine && last && !last.deleted && (
                          <Ticks status={last.delivery_status} />
                        )}
                        <span className={`truncate ${isMine ? 'ml-1' : ''}`}>{preview}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {t.pinned && <Pin className="w-3 h-3 text-amber-700" />}
                        {t.muted && <BellOff className="w-3 h-3 text-slate-400" />}
                        {unread > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0E6954] text-white text-[10px] font-bold flex items-center justify-center">
                            {unread}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT PANE: WHATSAPP CONVERSATION ROOM */}
      <div className="lg:col-span-8 flex flex-col bg-[#EAE6DD]">
        {activeThread ? (
          <>
            {/* Conversation Header */}
            <div className="px-4 py-2.5 bg-[#F0F2F5] border-b border-slate-200 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setInfoOpen((v) => !v)}
                className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0 ${
                    activeThread.is_external_thread ? 'bg-[#8A6B1F]' : 'bg-[#0E6954]'
                  }`}
                >
                  {activeTitle.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate flex items-center gap-1.5">
                    {activeTitle}
                    {activeThread.is_external_thread && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">
                        EXTERNAL PARTNER
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {typingUser ? (
                      <span className="text-[#0E6954] font-bold">{typingUser} is typing…</span>
                    ) : activeThread.kind === 'dm' ? (
                      activeThread.peer?.online
                        ? `online · ${activeThread.peer.designation || 'Colleague'}`
                        : activeThread.peer?.designation || 'Direct Message'
                    ) : (
                      `${activeThread.member_count ?? activeThread.members?.length ?? 2} participants · Click for info`
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  title="Search in conversation"
                  onClick={() => {
                    setMsgSearchOpen((v) => !v);
                    setMsgSearch('');
                  }}
                  className="p-2 rounded-lg hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title={activeThread.pinned ? 'Unpin chat' : 'Pin chat'}
                  onClick={() => void togglePref(activeThread.id, 'pinned', activeThread.pinned)}
                  className={`p-2 rounded-lg hover:bg-slate-200 cursor-pointer ${
                    activeThread.pinned ? 'text-[#0E6954]' : 'text-slate-600'
                  }`}
                >
                  <Pin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title={activeThread.muted ? 'Unmute' : 'Mute'}
                  onClick={() => void togglePref(activeThread.id, 'muted', activeThread.muted)}
                  className={`p-2 rounded-lg hover:bg-slate-200 cursor-pointer ${
                    activeThread.muted ? 'text-amber-700' : 'text-slate-600'
                  }`}
                >
                  <BellOff className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title={activeThread.archived ? 'Unarchive' : 'Archive'}
                  onClick={() =>
                    void togglePref(activeThread.id, 'archived', activeThread.archived)
                  }
                  className="p-2 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                >
                  <Archive className="w-4 h-4" />
                </button>
                {onStartCall && (
                  <>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      icon={<Phone className="w-3.5 h-3.5" />}
                      onClick={() =>
                        onStartCall({ threadId: activeThread.id, title: activeTitle }, false)
                      }
                    >
                      Voice
                    </ActionButton>
                    <ActionButton
                      variant="gold"
                      size="sm"
                      icon={<Video className="w-3.5 h-3.5" />}
                      onClick={() =>
                        onStartCall({ threadId: activeThread.id, title: activeTitle }, true)
                      }
                    >
                      Video
                    </ActionButton>
                  </>
                )}
              </div>
            </div>

            {msgSearchOpen && (
              <div className="px-4 py-2 bg-white border-b border-slate-200 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Find message or attachment in this chat…"
                  className="flex-1 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setMsgSearchOpen(false);
                    setMsgSearch('');
                  }}
                  className="cursor-pointer text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {infoOpen && (
              <div className="px-4 py-3 bg-white border-b border-slate-200 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0E6954]">
                    Participants ({activeThread.members?.length ?? 0})
                  </span>
                  <button
                    type="button"
                    onClick={() => setInfoOpen(false)}
                    className="text-slate-500 cursor-pointer"
                  >
                    Hide
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(activeThread.members ?? []).map((m) => (
                    <span
                      key={m.id}
                      className={`px-2.5 py-1 rounded-full font-semibold ${
                        m.is_external || m.isExternal
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-50 text-[#0E6954]'
                      }`}
                    >
                      {m.name} ({m.is_external || m.isExternal ? 'External' : 'Internal'})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Messages Scroll Canvas */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2 max-h-[430px]">
              <div className="mx-auto max-w-md text-center px-3 py-1.5 rounded-lg bg-[#FEF9C3] text-[#713F12] text-[11px]">
                🔒{' '}
                {activeThread.is_external_thread
                  ? 'Only the people in this conversation can read it'
                  : 'Only the people in this conversation can read it'}
              </div>

              {visibleMessages.map((m, idx) => {
                const prev = visibleMessages[idx - 1];
                const showDay =
                  new Date(m.created_at).toDateString() !==
                  (prev ? new Date(prev.created_at).toDateString() : '');
                const mine = Number(m.user_id) === meId;
                const reactions = m.reactions ?? [];

                return (
                  <React.Fragment key={m.id}>
                    {showDay && (
                      <div className="flex justify-center my-2">
                        <span className="px-3 py-0.5 rounded-full bg-white/90 shadow-xs text-[11px] font-semibold text-slate-600">
                          {fmtDayLabel(m.created_at)}
                        </span>
                      </div>
                    )}

                    <div
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'} group`}
                    >
                      <div
                        className={`relative max-w-[78%] rounded-2xl px-3.5 py-2 shadow-xs text-xs ${
                          mine
                            ? 'bg-[#D9FDD3] rounded-tr-xs'
                            : 'bg-white rounded-tl-xs'
                        }`}
                      >
                        {!mine && (activeThread.kind !== 'dm' || m.sender_is_external) && (
                          <div className="font-bold text-[11px] mb-0.5 flex items-center gap-1.5">
                            <span
                              className={
                                m.sender_is_external ? 'text-amber-800' : 'text-[#0E6954]'
                              }
                            >
                              {m.sender_name}
                            </span>
                            {m.sender_is_external && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[9px]">
                                EXTERNAL
                              </span>
                            )}
                          </div>
                        )}

                        {m.forwarded && !m.deleted && (
                          <div className="italic text-[10.5px] text-slate-500 mb-0.5">
                            ↪ Forwarded
                          </div>
                        )}

                        {m.reply_to && !m.deleted && (
                          <div className="mb-1.5 p-2 rounded-lg bg-black/5 border-l-3 border-[#0E6954]">
                            <div className="font-bold text-[10.5px] text-[#0E6954]">
                              {m.reply_to.sender_name}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate">
                              {m.reply_to.body || m.reply_to.file_name || 'Attachment'}
                            </div>
                          </div>
                        )}

                        {m.attachment && !m.deleted && (
                          <a
                            href={m.attachment.url || '#'}
                            target="_blank"
                            rel="noreferrer"
                            className="mb-1.5 p-2.5 rounded-xl bg-[#0E6954]/8 hover:bg-[#0E6954]/14 flex items-center gap-2.5 no-underline text-[#070E1A]"
                          >
                            {m.attachment.file_mime?.startsWith('image/') && m.attachment.url ? (
                              <img
                                src={m.attachment.url}
                                alt={m.attachment.file_name}
                                className="max-h-44 rounded-lg object-cover"
                              />
                            ) : (
                              <>
                                <FileText className="w-5 h-5 text-[#0E6954] shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="font-bold truncate">
                                    {m.attachment.file_name}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {fmtSize(m.attachment.file_size)}
                                  </div>
                                </div>
                                <Download className="w-4 h-4 text-[#0E6954] shrink-0" />
                              </>
                            )}
                          </a>
                        )}

                        {m.deleted ? (
                          <div className="italic text-slate-500">
                            🚫 This message was deleted
                          </div>
                        ) : (
                          <div className="whitespace-pre-wrap leading-relaxed">{m.body}</div>
                        )}

                        <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-slate-500">
                          {m.edited_at && !m.deleted && <span className="italic">edited</span>}
                          <span>{fmtTime(m.created_at)}</span>
                          {mine && !m.deleted && <Ticks status={m.delivery_status} />}
                        </div>

                        {/* Quick Hover Action Toolbar */}
                        {!m.deleted && (
                          <div
                            className={`hidden group-hover:flex items-center gap-1 absolute -top-3 ${
                              mine ? 'left-1' : 'right-1'
                            } bg-white border border-slate-200 shadow-md rounded-full px-1.5 py-0.5 z-10`}
                          >
                            <button
                              type="button"
                              title="React"
                              onClick={() =>
                                setReactionTargetId((cur) => (cur === m.id ? null : m.id))
                              }
                              className="p-1 hover:text-[#0E6954] cursor-pointer"
                            >
                              <Smile className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Reply"
                              onClick={() => {
                                setReplyTo(m);
                                setEditingMsg(null);
                              }}
                              className="p-1 hover:text-[#0E6954] cursor-pointer"
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Forward"
                              onClick={() => {
                                setForwardMsg(m);
                                setForwardTargets([]);
                              }}
                              className="p-1 hover:text-[#0E6954] cursor-pointer"
                            >
                              <Forward className="w-3.5 h-3.5" />
                            </button>
                            {mine && (
                              <button
                                type="button"
                                title="Edit"
                                onClick={() => {
                                  setEditingMsg(m);
                                  setText(m.body);
                                  setReplyTo(null);
                                }}
                                className="p-1 hover:text-[#0E6954] cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(mine || isOwner) && (
                              <button
                                type="button"
                                title="Delete for everyone"
                                onClick={() => void deleteMessage(m.id)}
                                className="p-1 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        {reactionTargetId === m.id && (
                          <div className="flex items-center gap-1.5 mt-1.5 pt-1.5 border-t border-black/10">
                            {QUICK_EMOJIS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void toggleReaction(m.id, em)}
                                className="text-base hover:scale-125 transition cursor-pointer"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {reactions.length > 0 && (
                        <div className="flex flex-wrap gap-1 -mt-1.5 px-2 z-10">
                          {reactions.map((rx) => (
                            <button
                              key={rx.emoji}
                              type="button"
                              onClick={() => void toggleReaction(m.id, rx.emoji)}
                              className={`px-2 py-0.5 rounded-full text-[11px] bg-white border shadow-xs cursor-pointer ${
                                rx.reactedByMe ? 'border-[#0E6954]' : 'border-slate-200'
                              }`}
                            >
                              {rx.emoji} {rx.count > 1 ? rx.count : ''}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={msgEndRef} />
            </div>

            {/* Quoted Reply / Edit Banner */}
            {(replyTo || editingMsg) && (
              <div className="px-4 py-2 bg-white border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                <div className="border-l-3 border-[#0E6954] pl-2.5 min-w-0">
                  <div className="font-bold text-[#0E6954]">
                    {editingMsg ? 'Editing message' : `Replying to ${replyTo?.sender_name}`}
                  </div>
                  <div className="text-slate-500 truncate">
                    {(editingMsg ?? replyTo)?.body || 'Attachment'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    if (editingMsg) {
                      setEditingMsg(null);
                      setText('');
                    }
                  }}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Bottom WhatsApp Composer */}
            <form
              onSubmit={handleSend}
              className="p-3 bg-[#F0F2F5] border-t border-slate-200 flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                onChange={handleFileSelected}
                className="hidden"
              />
              <button
                type="button"
                title="Attach PDF, document or photo"
                onClick={() => fileInputRef.current?.click()}
                className="w-9 h-9 rounded-full bg-white border border-slate-300 flex items-center justify-center text-slate-600 hover:text-[#0E6954] cursor-pointer shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={text}
                onChange={(e) => onComposerChange(e.target.value)}
                placeholder={
                  activeThread.is_external_thread
                    ? 'Type a message to external partner chat…'
                    : 'Type a message…'
                }
                className="flex-1 h-10 px-4 rounded-full text-xs bg-white border border-slate-200 outline-none focus:border-[#0E6954]"
              />
              <button
                type="submit"
                disabled={!text.trim() || sending}
                className="w-10 h-10 rounded-full bg-[#0E6954] hover:bg-[#0B5443] disabled:opacity-45 text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Send message"
              >
                {editingMsg ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-2">
            <Users className="w-10 h-10 text-[#0E6954]/50" />
            <div className="font-bold text-sm text-[#070E1A]">Betterway Inside Messenger</div>
            <div className="text-xs max-w-sm">
              Select a conversation on the left or click New Chat to message internal staff, create
              a deal group, or collaborate with external RERA partners and bank RMs.
            </div>
          </div>
        )}
      </div>

      {/* NEW CHAT / GROUP / EXTERNAL STAFF MODAL */}
      {newOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white text-[#070E1A] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">
                Start Internal or External Conversation
              </h3>
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setNewTab('dm')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  newTab === 'dm' ? 'bg-[#0E6954] text-white' : 'bg-slate-100'
                }`}
              >
                1:1 Direct Chat
              </button>
              {!isExternalUser && (
                <>
                  <button
                    type="button"
                    onClick={() => setNewTab('group')}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      newTab === 'group' ? 'bg-[#0E6954] text-white' : 'bg-slate-100'
                    }`}
                  >
                    New Group Room
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewTab('external')}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      newTab === 'external' ? 'bg-[#8A6B1F] text-white' : 'bg-amber-50 text-amber-900'
                    }`}
                  >
                    + Add External Staff / RM
                  </button>
                </>
              )}
            </div>

            {newTab === 'external' ? (
              <form onSubmit={onboardExternalAndChat} className="space-y-2.5 text-xs">
                <p className="text-slate-500">
                  Invite an External Partner Broker, Bank Relationship Manager, or Developer NOC
                  contact. External accounts are isolated strictly to their invited chats.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    value={extName}
                    onChange={(e) => setExtName(e.target.value)}
                    placeholder="Full Name *"
                    className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                  />
                  <input
                    required
                    value={extCompany}
                    onChange={(e) => setExtCompany(e.target.value)}
                    placeholder="Company / Bank *"
                    className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="email"
                    value={extEmail}
                    onChange={(e) => setExtEmail(e.target.value)}
                    placeholder="Work Email *"
                    className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                  />
                  <input
                    value={extPhone}
                    onChange={(e) => setExtPhone(e.target.value)}
                    placeholder="Phone (+971…)"
                    className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={extRole}
                    onChange={(e) => setExtRole(e.target.value)}
                    className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                  >
                    <option value="External RERA Partner">External RERA Partner</option>
                    <option value="Bank RM">Bank RM</option>
                    <option value="Valuation Panel">Valuation Panel</option>
                    <option value="Developer NOC Desk">Developer NOC Desk</option>
                  </select>
                  <input
                    type="password"
                    value={extPassword}
                    onChange={(e) => setExtPassword(e.target.value)}
                    placeholder="Optional Login Password (10+ chars)"
                    className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <ActionButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setNewOpen(false)}
                  >
                    Cancel
                  </ActionButton>
                  <ActionButton type="submit" variant="primary" size="sm">
                    Add &amp; Open Chat
                  </ActionButton>
                </div>
              </form>
            ) : (
              <div className="space-y-3 text-xs">
                {newTab === 'group' && (
                  <form onSubmit={createNewGroup} className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        value={grpTitle}
                        onChange={(e) => setGrpTitle(e.target.value)}
                        placeholder="Group name, for example Marina villa *"
                        className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                      />
                      <input
                        value={grpDesc}
                        onChange={(e) => setGrpDesc(e.target.value)}
                        placeholder="BW-REF or topic (optional)"
                        className="h-9 px-3 rounded-xl bg-slate-100 border border-slate-200"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">
                        {grpPicked.length} internal/external participant(s) selected
                      </span>
                      <ActionButton type="submit" variant="primary" size="sm">
                        Create Group
                      </ActionButton>
                    </div>
                  </form>
                )}

                <div className="flex items-center gap-2">
                  <input
                    value={newSearch}
                    onChange={(e) => setNewSearch(e.target.value)}
                    placeholder="Search internal staff & external partners…"
                    className="flex-1 h-8 px-3 rounded-lg bg-slate-100 border border-slate-200"
                  />
                  {(['all', 'internal', 'external'] as const).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setNewScope(sc)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold capitalize cursor-pointer ${
                        newScope === sc ? 'bg-[#0E6954] text-white' : 'bg-slate-100'
                      }`}
                    >
                      {sc}
                    </button>
                  ))}
                </div>

                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {directoryForModal.map((c) => {
                    const cid = Number(c.userId ?? c.id);
                    const checked = grpPicked.includes(cid);
                    return (
                      <button
                        key={`${c.isExternal ? 'e' : 'i'}-${c.id}`}
                        type="button"
                        onClick={() => {
                          if (newTab === 'group') {
                            setGrpPicked((prev) =>
                              prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid],
                            );
                          } else {
                            void openDmWith(c);
                          }
                        }}
                        className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <div className="font-bold flex items-center gap-1.5">
                            {c.name}
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold ${
                                c.isExternal
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-50 text-[#0E6954]'
                              }`}
                            >
                              {c.isExternal ? 'EXTERNAL' : 'INTERNAL'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {c.designation}
                            {c.companyName && c.isExternal ? ` · ${c.companyName}` : ''}
                          </div>
                        </div>
                        {newTab === 'group' ? (
                          <input type="checkbox" readOnly checked={checked} className="accent-[#0E6954]" />
                        ) : (
                          <span className="text-[#0E6954] font-bold text-[11px]">Message →</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* FORWARD MESSAGE MODAL */}
      {forwardMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white text-[#070E1A] p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Forward Message To…</h3>
              <button
                type="button"
                onClick={() => setForwardMsg(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {threads
                .filter((t) => !t.archived)
                .map((t) => {
                  const checked = forwardTargets.includes(t.id);
                  return (
                    <label
                      key={t.id}
                      className="flex items-center justify-between px-3 py-2.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="font-bold">
                        {t.display_title || t.title}
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setForwardTargets((prev) =>
                            checked ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                          )
                        }
                        className="accent-[#0E6954]"
                      />
                    </label>
                  );
                })}
            </div>
            <div className="flex justify-end gap-2">
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() => setForwardMsg(null)}
              >
                Cancel
              </ActionButton>
              <ActionButton
                variant="primary"
                size="sm"
                disabled={forwardTargets.length === 0}
                onClick={() => void confirmForward()}
              >
                Forward ({forwardTargets.length})
              </ActionButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
