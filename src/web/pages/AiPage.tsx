import React, { useEffect, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../ui/kit';

export function AiPage() {
  const toast = useToast();
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([
    {
      role: 'assistant',
      content:
        'Welcome to Betterway AI. Ask about CBUAE LTV/DBR rules, credit card limit impact, Islamic Murabaha/Ijara structuring, or DLD fees.',
    },
  ]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<Record<string, unknown>>('/api/ai/status')
      .then(setStatus)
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
      const res = await apiPost<{ reply?: string; message?: string; text?: string }>('/api/ai/chat', {
        message: text,
      });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: res?.reply || res?.message || res?.text || 'Response generated.' },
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
        subtitle="UAE mortgage underwriting guide, CBUAE policy advisor & proposal explainer."
        badge={<StatusBadge status="ACTIVE" label={String(status?.provider || 'CBUAE Local Engine')} />}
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
