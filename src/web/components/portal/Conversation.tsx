import React, { useEffect, useRef, useState } from 'react';
import { MessagesSquare, Send } from 'lucide-react';
import { ActionButton, EmptyState } from '../../ui/kit';
import { extractErrorMessage } from '../../lib/http-messages';
import { fmtDateTime } from '../../lib/format';

export interface ConversationMessage {
  id: string | number;
  mine: boolean;
  author: string;
  body: string;
  at: string;
}

/** Messages with the Betterway team: the same bubbles the team sees in the OS Enquiries page. */
export function Conversation({
  messages,
  onSend,
  placeholder,
  emptyTitle,
  emptyText,
}: {
  messages: ConversationMessage[];
  onSend: (text: string) => Promise<void>;
  placeholder: string;
  emptyTitle: string;
  emptyText: string;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lastId]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(body);
      setText('');
    } catch (err) {
      setError(extractErrorMessage(err, 'Your message was not sent. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div ref={list} role="log" aria-label="Messages" data-testid="portal-messages" className="max-h-[46vh] min-h-40 space-y-3 overflow-y-auto pr-1">
        {messages.length === 0 && <EmptyState icon={<MessagesSquare className="h-5 w-5" />} title={emptyTitle} description={emptyText} />}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${m.mine ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F1EFE9)]'}`}>
              <div className={`text-[11px] font-semibold ${m.mine ? 'opacity-85' : 'text-[var(--bwos-muted,#5E6B7B)]'}`}>
                {m.mine ? 'You' : m.author} · {fmtDateTime(m.at)}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{m.body}</p>
            </div>
          </div>
        ))}
      </div>
      <form onSubmit={send} className="mt-3 space-y-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] pt-3">
        <textarea
          rows={3}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) void send(e);
          }}
          aria-label="Your message"
          placeholder={placeholder}
          className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] p-3 text-base sm:text-sm focus:border-[#0E6954] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6954]/35"
        />
        {error && <p role="alert" className="text-xs font-semibold text-rose-700">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">The team sees it at once. Answers appear here and pop up on your screen.</p>
          <ActionButton type="submit" variant="primary" loading={busy} disabled={!text.trim()} icon={<Send className="h-3.5 w-3.5" />}>
            Send
          </ActionButton>
        </div>
      </form>
    </div>
  );
}
