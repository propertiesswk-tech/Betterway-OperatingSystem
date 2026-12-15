import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Calculator,
  CalendarCheck2,
  CheckCircle2,
  FolderLock,
  Landmark,
  MessageCircle,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { BwLogo } from '../../components/BwBrand';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney, fmtRelativeTime } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { startOutboundCall } from '../../lib/pbxLive';
import { useToast } from '../../lib/toast';
import { ActionButton, CorporateFooterBar, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';

interface VaultLead {
  id: number;
  vault_ref: string;
  phone_last4: string;
  community_area: string;
  mortgage_purpose: string;
  loan_band: string;
  status: string;
}

interface ChatThread {
  id: number;
  title: string;
  kind: string;
}

interface ChatMessage {
  id: number;
  sender_name?: string;
  body: string;
  created_at?: string;
}

type InsideTab = 'vault' | 'chat' | 'calls' | 'whatsapp' | 'myday';

export function InsideApp() {
  const { user, bwRole } = useMeta();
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
  const [tasks, setTasks] = useState<Array<Record<string, unknown>>>([]);

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newThreadTitle, setNewThreadTitle] = useState('');
  const [chatText, setChatText] = useState('');

  const [dialPhone, setDialPhone] = useState('');
  const [dialName, setDialName] = useState('');
  const [dialLeadId, setDialLeadId] = useState<string | undefined>(undefined);
  const [smsPhone, setSmsPhone] = useState('');
  const [smsMessage, setSmsMessage] = useState('');

  const [quickPrice, setQuickPrice] = useState('2500000');
  const [quickLtv, setQuickLtv] = useState('80');
  const [quickRate, setQuickRate] = useState('4.24');

  const loadMessages = useCallback(async (tid: number) => {
    try {
      const res = await apiGet<{ messages?: ChatMessage[] }>(`/api/chat/threads/${tid}/messages`);
      setMessages(Array.isArray(res?.messages) ? res.messages : []);
    } catch {
      setMessages([]);
    }
  }, []);

  const loadAll = useCallback(async () => {
    const [boot, vault, callRes, sumRes, taskRes] = await Promise.all([
      apiGet<typeof bootstrap>('/api/inside/bootstrap').catch(() => null),
      apiGet<{ leads?: VaultLead[] }>('/api/inside/vault').catch(() => null),
      apiGet<{ calls?: Array<Record<string, unknown>> }>('/api/inside/calls').catch(() => null),
      apiGet<typeof summary>('/api/inside/summary').catch(() => null),
      apiGet<{ tasks?: Array<Record<string, unknown>> }>('/api/home/tasks').catch(() => null),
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
    if (vault) setVaultLeads(Array.isArray(vault.leads) ? vault.leads : []);
    if (callRes) setCalls(Array.isArray(callRes.calls) ? callRes.calls : []);
    if (sumRes) setSummary(sumRes);
    if (taskRes) setTasks(Array.isArray(taskRes.tasks) ? taskRes.tasks : []);
  }, [activeThreadId, loadMessages]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/inside/stream', { withCredentials: true });
    es.addEventListener('ready', () => setSseStatus('live'));
    es.addEventListener('notification', () => {
      loadAll();
    });
    es.addEventListener('chat', () => {
      if (activeThreadId) loadMessages(activeThreadId);
    });
    es.onerror = () => {
      setSseStatus('offline');
    };
    return () => {
      es.close();
    };
  }, [activeThreadId, loadAll, loadMessages]);

  async function revealAndDial(lead: VaultLead) {
    try {
      const res = await apiPost<{ phone?: string; clientName?: string }>(
        `/api/crm-vault/leads/${lead.id}/reveal`,
        { reason: 'Betterway Inside Live Calling' },
      );
      if (res?.phone) {
        setDialPhone(res.phone);
        setDialName(res.clientName || lead.vault_ref);
        setDialLeadId(String(lead.id));
        toast.success(`Audited contact revealed for ${lead.vault_ref}`);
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
      toast.success(`Inside call started (${res.mode.toUpperCase()})`);
      loadAll();
    } else {
      toast.warn(res.message || 'Could not initiate call');
    }
  }

  async function launchLiveKitRoom() {
    try {
      const res = await apiPost<{ roomName?: string }>('/api/v1/calls', {
        entity: 'inside',
        title: dialName || 'Client Mortgage Consultation',
      });
      toast.success(`LiveKit consultation room created: ${res?.roomName || 'ready'}`);
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function ackQueue() {
    try {
      const eventId = `inside-live-${Date.now()}`;
      await apiPost('/api/inside/live-ack', { eventId, ttlSec: 180 });
      toast.success(`Live presence acknowledged (${eventId})`);
    } catch (err) {
      toast.error(err, 'Unable to acknowledge live queue');
    }
  }

  async function createThread(e: React.FormEvent) {
    e.preventDefault();
    if (!newThreadTitle.trim()) return;
    try {
      const res = await apiPost<{ thread?: ChatThread }>('/api/chat/threads', {
        title: newThreadTitle.trim(),
        kind: 'group',
      });
      setNewThreadTitle('');
      if (res?.thread?.id) {
        setThreads((prev) => [res.thread!, ...prev]);
        setActiveThreadId(res.thread.id);
        loadMessages(res.thread.id);
      }
      toast.success('Team thread created');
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

  async function sendSms(e: React.FormEvent) {
    e.preventDefault();
    if (!smsPhone.trim() || !smsMessage.trim()) return;
    try {
      await apiPost('/api/pbx/sms', { to: smsPhone.trim(), message: smsMessage.trim() });
      setSmsMessage('');
      toast.success('Message queued via Betterway PBX / WhatsApp Desk');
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

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#070E1A] text-white flex flex-col">
      <header className="h-16 px-4 sm:px-6 border-b border-white/10 bg-[#070E1A]/95 backdrop-blur-md flex items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <BwLogo variant="nav" style={{ height: 26 }} tone="dark" />
          <div className="hidden sm:block h-5 w-px bg-white/15" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#D7B158] truncate">Betterway Inside</div>
            <div className="text-[10px] text-slate-300 truncate">
              Standalone Live Calling, Chat & Vault • SSE: {sseStatus.toUpperCase()}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ActionButton variant="gold" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />} onClick={ackQueue}>
            Ack Live
          </ActionButton>
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadAll}>
            Refresh
          </ActionButton>
          <Link to="/home">
            <ActionButton variant="ghost" size="sm" className="text-white hover:bg-white/10" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
              OS Desktop
            </ActionButton>
          </Link>
          <StaffPhoto name={user?.name} email={user?.email} photo={user?.avatar_url ?? undefined} size={32} />
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile
            label="Active Calls Logged"
            value={calls.length}
            hint={`${bwRole || 'Advisor'} desk`}
            tone="emerald"
            icon={<PhoneCall className="w-4 h-4" />}
          />
          <StatTile
            label="Live Vault Records"
            value={vaultLeads.length}
            hint="Protected borrower queue"
            tone="gold"
            icon={<FolderLock className="w-4 h-4" />}
          />
          <StatTile
            label="My Active Cases / Logins"
            value={`${summary?.myCases ?? 0} / ${summary?.myLogins ?? 0}`}
            hint={`3M EIBOR ${bootstrap?.eibor?.threeMonth ?? 4.24}%`}
            tone="navy"
            icon={<Landmark className="w-4 h-4" />}
          />
          <StatTile
            label="Unread Alerts / Tasks"
            value={`${bootstrap?.unreadNotifications ?? 0} / ${bootstrap?.openTasks ?? 0}`}
            hint={`Stream: ${sseStatus}`}
            tone="emerald"
            icon={<Activity className="w-4 h-4" />}
          />
        </div>

        <TabsBar
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'vault', label: 'Vault & Dialer', count: vaultLeads.length },
            { id: 'chat', label: 'Team Chat', count: threads.length },
            { id: 'calls', label: 'Calls & LiveKit', count: calls.length },
            { id: 'whatsapp', label: 'WhatsApp / SMS' },
            { id: 'myday', label: 'My Day', count: tasks.length },
          ]}
        />

        {tab === 'vault' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="space-y-5">
              <SectionCard title="Instant WebRTC Dialer" subtitle="Launch outbound calls & log disposition automatically">
                <form onSubmit={quickDial} className="space-y-3 text-[#070E1A]">
                  <input
                    type="text"
                    value={dialName}
                    onChange={(e) => setDialName(e.target.value)}
                    placeholder="Borrower Name or Vault Ref"
                    className="w-full h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                  />
                  <input
                    type="tel"
                    required
                    value={dialPhone}
                    onChange={(e) => setDialPhone(e.target.value)}
                    placeholder="+971 50 000 0000"
                    className="w-full h-10 px-3 rounded-xl text-sm font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <ActionButton type="submit" variant="primary" size="md" icon={<PhoneCall className="w-4 h-4" />}>
                      Call Borrower
                    </ActionButton>
                    <ActionButton type="button" variant="gold" size="md" icon={<Video className="w-4 h-4" />} onClick={launchLiveKitRoom}>
                      LiveKit Room
                    </ActionButton>
                  </div>
                </form>
              </SectionCard>

              <SectionCard title="On-Call EMI Estimator" subtitle="Give immediate indicative repayments while speaking">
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
                title="Live Protected Client Vault Queue"
                subtitle="Phone numbers stay masked until audited click-to-reveal for PDPL Decree-Law 45/2021 compliance"
                actions={
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E6954]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Audited PDPL Vault
                  </span>
                }
              >
                <div className="space-y-2 max-h-[28rem] overflow-y-auto text-[#070E1A]">
                  {vaultLeads.length === 0 ? (
                    <div className="text-xs text-slate-500 py-8 text-center">No vault leads currently queued for your desk.</div>
                  ) : (
                    vaultLeads.map((row) => (
                      <div
                        key={row.id}
                        className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold font-mono truncate">
                            {row.vault_ref} • ••••{row.phone_last4}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {row.community_area || 'Dubai'} • {row.mortgage_purpose || 'Purchase'} • {row.loan_band || 'Standard'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={row.status || 'NEW'} />
                          <ActionButton variant="primary" size="sm" icon={<PhoneCall className="w-3 h-3" />} onClick={() => revealAndDial(row)}>
                            Reveal & Dial
                          </ActionButton>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </SectionCard>
            </div>
          </div>
        )}

        {tab === 'chat' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-[#070E1A]">
            <SectionCard title="Team Channels & DMs">
              <form onSubmit={createThread} className="flex gap-2 mb-3">
                <input
                  value={newThreadTitle}
                  onChange={(e) => setNewThreadTitle(e.target.value)}
                  placeholder="New mortgage case channel…"
                  className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                />
                <ActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
                  New
                </ActionButton>
              </form>
              <div className="space-y-1.5">
                {threads.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => {
                      setActiveThreadId(th.id);
                      loadMessages(th.id);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                      activeThreadId === th.id ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{th.title}</span>
                  </button>
                ))}
              </div>
            </SectionCard>

            <SectionCard title="Channel Stream" className="lg:col-span-2">
              {!activeThreadId ? (
                <div className="text-xs text-slate-500 py-8 text-center">Create or select a channel to collaborate live.</div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-2 max-h-72 overflow-y-auto p-1">
                    {messages.map((m) => (
                      <div key={m.id} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs">
                        <div className="flex justify-between text-[10px] opacity-70 mb-0.5">
                          <span className="font-bold">{m.sender_name || 'Staff'}</span>
                          <span>{m.created_at ? fmtRelativeTime(m.created_at) : ''}</span>
                        </div>
                        <div>{m.body}</div>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={sendChatMessage} className="flex gap-2">
                    <input
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Write message to coordinators / advisors…"
                      className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
                    />
                    <ActionButton type="submit" variant="primary" size="sm" icon={<Send className="w-3.5 h-3.5" />}>
                      Send
                    </ActionButton>
                  </form>
                </div>
              )}
            </SectionCard>
          </div>
        )}

        {tab === 'calls' && (
          <SectionCard
            title="Recent Inside PBX & LiveKit Calls"
            actions={
              <ActionButton variant="gold" size="sm" icon={<Video className="w-3.5 h-3.5" />} onClick={launchLiveKitRoom}>
                Start Video Room
              </ActionButton>
            }
          >
            <div className="space-y-2 text-xs text-[#070E1A]">
              {calls.length === 0 ? (
                <div className="text-slate-500 py-6 text-center">No recent Inside PBX calls yet.</div>
              ) : (
                calls.map((c, idx) => (
                  <div key={String(c.id || idx)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                    <div>
                      <div className="font-bold">{String(c.contact_name || c.destination || 'Call')}</div>
                      <div className="text-[11px] font-mono opacity-75">
                        {String(c.pbx_call_id || '')} • {String(c.direction || 'out').toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] opacity-70">{fmtRelativeTime(c.created_at)}</span>
                      <StatusBadge status={c.event_state || 'initiated'} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        )}

        {tab === 'whatsapp' && (
          <SectionCard title="Quick WhatsApp / SMS Dispatch" subtitle="Logs outbound client follow-ups cleanly inside PBX ledger">
            <form onSubmit={sendSms} className="space-y-3 max-w-xl text-xs text-[#070E1A]">
              <input
                required
                value={smsPhone}
                onChange={(e) => setSmsPhone(e.target.value)}
                placeholder="Borrower phone (+971 50 000 0000)"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300 font-mono"
              />
              <textarea
                rows={3}
                required
                value={smsMessage}
                onChange={(e) => setSmsMessage(e.target.value)}
                placeholder="Message regarding UAE mortgage pre-approval or document checklist…"
                className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-slate-300"
              />
              <ActionButton type="submit" variant="primary" size="sm" icon={<MessageCircle className="w-3.5 h-3.5" />}>
                Queue Outbound Message
              </ActionButton>
            </form>
          </SectionCard>
        )}

        {tab === 'myday' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-[#070E1A]">
            <SectionCard title="My Desk Summary">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Today (Dubai)</div>
                  <div className="font-bold font-mono mt-0.5">{summary?.today || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70">Assigned Cases / Logins</div>
                  <div className="font-bold font-mono mt-0.5">{summary?.myCases ?? 0} / {summary?.myLogins ?? 0}</div>
                </div>
              </div>
            </SectionCard>
            <SectionCard title={`My Follow-Up Tasks (${tasks.length})`}>
              <div className="space-y-2 text-xs">
                {tasks.length === 0 ? (
                  <div className="text-slate-500 py-4">All personal tasks cleared.</div>
                ) : (
                  tasks.slice(0, 8).map((t, i) => (
                    <div key={String(t.id || i)} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 font-medium">
                        <CalendarCheck2 className="w-3.5 h-3.5 text-[#0E6954]" />
                        {String(t.title || 'Task')}
                      </span>
                      <StatusBadge status={t.status || 'Open'} />
                    </div>
                  ))
                )}
              </div>
            </SectionCard>
          </div>
        )}
      </main>

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pb-6">
        <CorporateFooterBar />
      </div>
    </div>
  );
}
