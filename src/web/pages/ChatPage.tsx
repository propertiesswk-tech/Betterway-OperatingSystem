import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquarePlus, Plus, Send } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtRelativeTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../ui/kit';

export function ChatPage() {
  const toast = useToast();
  const [threads, setThreads] = useState<Array<Record<string, unknown>>>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [messages, setMessages] = useState<Array<Record<string, unknown>>>([]);
  const [text, setText] = useState('');
  const [newRoom, setNewRoom] = useState('');

  const loadThreads = useCallback(async () => {
    try {
      const res = await apiGet<{ threads?: Array<Record<string, unknown>> }>('/api/chat/threads');
      const list = Array.isArray(res?.threads) ? res.threads : [];
      setThreads(list);
      if (list[0] && !activeId) setActiveId(String(list[0].id));
    } catch {
      // ignore
    }
  }, [activeId]);

  const loadMessages = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await apiGet<{ messages?: Array<Record<string, unknown>> }>(`/api/chat/threads/${encodeURIComponent(id)}/messages`);
      setMessages(Array.isArray(res?.messages) ? res.messages : []);
    } catch {
      setMessages([]);
    }
  }, []);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (activeId) loadMessages(activeId);
  }, [activeId, loadMessages]);

  async function createThread(e: React.FormEvent) {
    e.preventDefault();
    if (!newRoom.trim()) return;
    try {
      const res = await apiPost<{ id?: string; thread?: { id?: string } }>('/api/chat/threads', { title: newRoom.trim() });
      setNewRoom('');
      await loadThreads();
      if (res?.id || res?.thread?.id) setActiveId(String(res.id || res.thread?.id));
    } catch (err) {
      toast.error(err);
    }
  }

  async function sendMsg(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !text.trim()) return;
    try {
      await apiPost(`/api/chat/threads/${encodeURIComponent(activeId)}/messages`, { body: text.trim() });
      setText('');
      loadMessages(activeId);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Internal Collaboration" title="Betterway Team Chat" subtitle="Case coordination channels across Advisors, Coordinator & Leadership." />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SectionCard title="Channels">
          <form onSubmit={createThread} className="flex gap-2 mb-3">
            <input
              type="text"
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="New case channel…"
              className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
            />
            <ActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
              New
            </ActionButton>
          </form>
          <div className="space-y-1.5">
            {threads.map((th) => {
              const id = String(th.id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveId(id)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    activeId === id ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'
                  }`}
                >
                  {String(th.title || th.name || `Room ${id}`)}
                </button>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard title="Conversation" className="lg:col-span-2">
          <div className="space-y-2 max-h-80 overflow-y-auto mb-3">
            {messages.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--bwos-muted,#5E6B7B)] flex flex-col items-center gap-1">
                <MessageSquarePlus className="w-5 h-5 opacity-50" />
                <span>Select or start a channel conversation</span>
              </div>
            ) : (
              messages.map((m, idx) => (
                <div key={String(m.id || idx)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs">
                  <div className="flex justify-between text-[10px] text-[var(--bwos-muted,#5E6B7B)] mb-0.5">
                    <span className="font-bold text-[var(--bwos-ink,#070E1A)]">{String(m.sender_name || m.author_name || 'Staff')}</span>
                    <span>{m.created_at ? fmtRelativeTime(m.created_at) : ''}</span>
                  </div>
                  <div>{String(m.body || m.message || '')}</div>
                </div>
              ))
            )}
          </div>
          <form onSubmit={sendMsg} className="flex gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a team message…"
              className="flex-1 h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="primary" size="md" icon={<Send className="w-3.5 h-3.5" />}>
              Send
            </ActionButton>
          </form>
        </SectionCard>
      </div>
    </div>
  );
}
