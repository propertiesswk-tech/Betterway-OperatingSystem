import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cpu, Send, Settings2, Shield, Sparkles, Timer } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

interface OmniProviderItem {
  id: string;
  label: string;
  shortLabel: string;
  configured: boolean;
  selectedModel: string;
  models: string[];
}

interface OmniTaskItem {
  key: string;
  label: string;
}

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  provider?: string;
  model?: string;
  latencyMs?: number;
  piiRedactions?: number;
  usedFallback?: boolean;
}

export function AiPage() {
  const toast = useToast();
  const [providers, setProviders] = useState<OmniProviderItem[]>([]);
  // Which AI services are connected is shown to administrators only; the server leaves it out for everyone else.
  const [isAdmin, setIsAdmin] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [tasks, setTasks] = useState<OmniTaskItem[]>([
    { key: 'underwriting', label: 'Underwriting & Eligibility' },
    { key: 'document_drafting', label: 'Document Drafting' },
    { key: 'translation', label: 'Translation (EN ↔ AR)' },
    { key: 'fast_chat', label: 'Fast Chat' },
    { key: 'circular_parser', label: 'Bank Circular Parser' },
  ]);
  const [primaryProvider, setPrimaryProvider] = useState<string | null>(null);
  const [selectedRoute, setSelectedRoute] = useState<string>('auto');
  const [selectedTask, setSelectedTask] = useState<string>('underwriting');
  const [conversationId, setConversationId] = useState<number | undefined>(undefined);
  const [lastRedactions, setLastRedactions] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      content:
        'Ask about loan-to-value and debt burden limits, credit card limits, Islamic home finance or DLD fees. Emirates IDs, phone numbers, emails and account numbers are removed before your question is sent. Please leave out client names, and check figures with the bank before you quote them.',
    },
  ]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{
      providers?: OmniProviderItem[];
      tasks?: OmniTaskItem[];
      primaryProvider?: string | null;
      isAdmin?: boolean;
      enabled?: boolean;
    }>('/api/integrations/ai-omni')
      .then((res) => {
        if (Array.isArray(res?.providers)) setProviders(res.providers);
        if (Array.isArray(res?.tasks) && res.tasks.length > 0) setTasks(res.tasks);
        setPrimaryProvider(res?.primaryProvider ?? null);
        setIsAdmin(Boolean(res?.isAdmin));
        setEnabled(Boolean(res?.enabled));
      })
      .catch(() => undefined);

    apiGet<{ conversations?: Array<{ id: number; title?: string }> }>('/api/ai/conversations')
      .then((res) => {
        if (res?.conversations?.[0]?.id) setConversationId(res.conversations[0].id);
      })
      .catch(() => undefined);
  }, []);

  const configuredProviders = useMemo(() => providers.filter((p) => p.configured), [providers]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = prompt.trim();
    if (!text) return;
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setPrompt('');
    setBusy(true);
    try {
      let preferredProvider: string | undefined;
      let preferredModel: string | undefined;
      if (selectedRoute !== 'auto' && selectedRoute.includes('::')) {
        const [prov, mod] = selectedRoute.split('::');
        preferredProvider = prov;
        preferredModel = mod;
      } else if (selectedRoute !== 'auto') {
        preferredProvider = selectedRoute;
      }

      const res = await apiPost<{
        reply?: string;
        conversationId?: number;
        piiRedactions?: number;
        providerUsed?: string;
        provider?: string;
        modelUsed?: string;
        model?: string;
        latencyMs?: number;
        usedFallback?: boolean;
      }>('/api/ai/chat', {
        message: text,
        conversationId,
        task: selectedTask,
        preferredProvider,
        preferredModel,
      });

      if (res?.conversationId) setConversationId(res.conversationId);
      if (typeof res?.piiRedactions === 'number') setLastRedactions(res.piiRedactions);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res?.reply || 'Response generated.',
          provider: res?.provider || res?.providerUsed,
          model: res?.model || res?.modelUsed,
          latencyMs: typeof res?.latencyMs === 'number' ? res.latencyMs : undefined,
          piiRedactions: typeof res?.piiRedactions === 'number' ? res.piiRedactions : undefined,
          usedFallback: Boolean(res?.usedFallback),
        },
      ]);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Mortgage assistant"
        title="Betterway AI Copilot"
        subtitle="Quick answers on UAE mortgage rules and help with drafting. Personal details are filtered out before a question leaves the company."
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status="ACTIVE"
              label={
                isAdmin && configuredProviders.length > 0
                  ? `Omni-Route (${configuredProviders.length} Live · ${primaryProvider || configuredProviders[0]?.shortLabel})`
                  : enabled
                    ? 'Assistant on'
                    : 'Built-in answers only'
              }
            />
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
              <Shield className="w-3 h-3" />
              PDPL Shield{lastRedactions !== null ? ` (${lastRedactions} redacted)` : ' Active'}
            </span>
          </div>
        }
        actions={
          isAdmin ? (
            <Link to="/integrations">
              <ActionButton variant="secondary" size="sm" icon={<Settings2 className="w-3.5 h-3.5" />}>
                Configure Keys in Integrations
              </ActionButton>
            </Link>
          ) : undefined
        }
      />

      {/* Omni-Route Model & Task Selector Bar */}
      <div
        className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        data-testid="ai-omni-picker-bar"
      >
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          {isAdmin && <div className="flex items-center gap-1.5 min-w-0">
            <Cpu className="w-4 h-4 text-[#0E6954] shrink-0" />
            <label className="font-semibold whitespace-nowrap">Model Route:</label>
            <select
              value={selectedRoute}
              onChange={(e) => setSelectedRoute(e.target.value)}
              data-testid="ai-route-picker"
              className="h-8 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] font-medium max-w-[260px]"
            >
              <option value="auto">
                Auto Omni-Route ({configuredProviders.length > 0 ? `${configuredProviders.length} configured` : 'Local CBUAE'})
              </option>
              {configuredProviders.map((p) => (
                <optgroup key={p.id} label={`${p.label} (Configured)`}>
                  <option value={`${p.id}::${p.selectedModel}`}>
                    {p.shortLabel} · {p.selectedModel} (Default)
                  </option>
                  {p.models
                    .filter((m) => m !== p.selectedModel)
                    .map((m) => (
                      <option key={`${p.id}::${m}`} value={`${p.id}::${m}`}>
                        {p.shortLabel} · {m}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>}

          <div className="flex items-center gap-1.5 min-w-0">
            <label className="font-semibold whitespace-nowrap">Task:</label>
            <select
              value={selectedTask}
              onChange={(e) => setSelectedTask(e.target.value)}
              data-testid="ai-task-picker"
              className="h-8 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] font-medium"
            >
              {tasks.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isAdmin && <span className="text-[11px] opacity-75">
          {configuredProviders.length === 0 ? (
            <>
              No external key saved yet —{' '}
              <Link to="/integrations" className="text-[#0E6954] font-semibold underline">
                add keys in Integrations
              </Link>
            </>
          ) : (
            <span>Automatic failover enabled across {configuredProviders.length} provider(s)</span>
          )}
        </span>}
      </div>

      <SectionCard noPad>
        <div className="p-4 space-y-3 max-h-[55vh] overflow-y-auto">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`p-3.5 rounded-2xl text-xs leading-relaxed max-w-3xl ${
                m.role === 'user'
                  ? 'ml-auto bg-[#0E6954] text-white'
                  : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="font-bold text-[10px] uppercase tracking-wider opacity-75">
                  {m.role === 'user' ? 'Advisor' : 'Betterway AI'}
                </span>
                {m.role === 'assistant' && m.provider && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <span className="px-2 py-0.5 rounded-full bg-[#070E1A] text-[#ECD9A2]">
                      {m.provider} · {m.model}
                    </span>
                    {typeof m.latencyMs === 'number' && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/8 dark:bg-white/10">
                        <Timer className="w-2.5 h-2.5" />
                        {m.latencyMs}ms
                      </span>
                    )}
                    {typeof m.piiRedactions === 'number' && m.piiRedactions > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                        <Shield className="w-2.5 h-2.5" />
                        {m.piiRedactions} PII redacted
                      </span>
                    )}
                    {m.usedFallback && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 font-semibold">
                        Failover
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="whitespace-pre-wrap">{m.content}</div>
            </div>
          ))}
        </div>
        <form onSubmit={send} className="p-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] flex gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask e.g. Max LTV for a AED 6.5M villa for an expat first-time buyer…"
            className="flex-1 h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" loading={busy} icon={<Send className="w-3.5 h-3.5" />}>
            <Sparkles className="w-3.5 h-3.5" />
            Ask
          </ActionButton>
        </form>
      </SectionCard>
    </div>
  );
}
