import React, { useEffect, useState } from 'react';
import { Send, Shield, Sparkles } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

export function AiPage() {
  const toast = useToast();
  const [status, setStatus] = useState<{ provider?: string; piiShieldActive?: boolean } | null>(null);
  const [conversationId, setConversationId] = useState<number | undefined>(undefined);
  const [lastRedactions, setLastRedactions] = useState<number | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([
    {
      role: 'assistant',
      content:
        'Welcome to Betterway AI. Ask about CBUAE LTV/DBR rules, credit card limit impact, Islamic Murabaha/Ijara structuring, or DLD fees. UAE PDPL PII Shield is active.',
    },
  ]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ provider?: string; piiShieldActive?: boolean }>('/api/ai/status')
      .then(setStatus)
      .catch(() => undefined);
    apiGet<{ conversations?: Array<{ id: number; title?: string }> }>('/api/ai/conversations')
      .then((res) => {
        if (res?.conversations?.[0]?.id) setConversationId(res.conversations[0].id);
      })
      .catch(() => undefined);
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = prompt.trim();
    if (!text) return;
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setPrompt('');
    setBusy(true);
    try {
      const res = await apiPost<{
        reply?: string;
        conversationId?: number;
        piiRedactions?: number;
        providerUsed?: string;
      }>('/api/ai/chat', {
        message: text,
        conversationId,
      });
      if (res?.conversationId) setConversationId(res.conversationId);
      if (typeof res?.piiRedactions === 'number') setLastRedactions(res.piiRedactions);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: res?.reply || 'Response generated.' },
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
        eyebrow="Sovereign Intelligence"
        title="Betterway AI Copilot"
        subtitle="UAE mortgage underwriting guide, CBUAE policy advisor & PDPL Decree-Law 45/2021 PII Shield."
        badge={
          <div className="flex items-center gap-2">
            <StatusBadge status="ACTIVE" label={status?.provider || 'CBUAE Local Engine'} />
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
              <Shield className="w-3 h-3" />
              PDPL Shield{lastRedactions !== null ? ` (${lastRedactions} redacted)` : ' Active'}
            </span>
          </div>
        }
      />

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
              <div className="font-bold text-[10px] uppercase tracking-wider opacity-75 mb-1">
                {m.role === 'user' ? 'Advisor' : 'Betterway AI'}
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
