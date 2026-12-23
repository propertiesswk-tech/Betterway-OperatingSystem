import React, { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPost } from '../../lib/api';
import { PageHeader, SectionCard } from '../../ui/kit';
import { Conversation, type ConversationMessage } from '../../components/portal/Conversation';
import { usePortalRefresh } from '../../components/portal/live';
import { ContactCard } from './ToolsViews';
import type { PartnerSession } from './types';

type Row = { id: number; from: 'partner' | 'team'; author: string; body: string; at: string };

/** Direct messages with the Betterway team; what is written here lands in the OS Enquiries page. */
export function MessagesView({ session }: { session: PartnerSession }) {
  const [rows, setRows] = useState<ConversationMessage[]>([]);
  const refresh = usePortalRefresh();
  const load = useCallback(
    () =>
      apiGet<{ messages: Row[] }>('/api/v1/partner-portal/messages', { skipAuth: true })
        .then((r) => setRows((r.messages ?? []).map((m) => ({ ...m, mine: m.from === 'partner' }))))
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    void load();
  }, [load, refresh]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="My work" title="Messages" subtitle="Write to the Betterway team about a client, a payout or anything else. No phone call needed." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <SectionCard title="Betterway team" subtitle="Usually answered within the hour, Monday to Saturday">
          <Conversation
            messages={rows}
            placeholder="Write your message. For a client, add the reference, for example BW-REF-2026-000123."
            emptyTitle="No messages yet"
            emptyText="Ask your first question below. The team is told at once."
            onSend={async (message) => {
              await apiPost('/api/v1/partner-portal/messages', { message }, { skipAuth: true });
              await load();
            }}
          />
        </SectionCard>
        <ContactCard session={session} />
      </div>
    </div>
  );
}
