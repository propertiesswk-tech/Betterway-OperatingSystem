import React, { useEffect, useState } from 'react';
import { PhoneCall } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtPhone } from '../../lib/format';
import { startOutboundCall } from '../../lib/pbxLive';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function ColdCallingPage() {
  const toast = useToast();
  const [leads, setLeads] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/leads?limit=50')
      .then((res) => setLeads(res?.rows || []))
      .catch(() => undefined);
  }, []);

  async function logDisposition(id: string, outcome: string) {
    await apiPost(`/api/crm-vault/leads/${encodeURIComponent(id)}/log`, { outcome }).catch(() => undefined);
    toast.success(`Logged call outcome: ${outcome}`);
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Outbound Refinance Desk" title="Cold Calling Queue" subtitle="Structured UAE mortgage refinance & first-home outreach list." />
      <SectionCard title={`Outreach Queue (${leads.length})`}>
        <div className="space-y-2 text-xs">
          {leads.map((l, i) => (
            <div key={String(l.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{String(l.name || l.client_name || 'Prospect')}</div>
                <div className="text-[11px] opacity-75">{fmtPhone(l.phone)} • {String(l.source || 'Outbound')}</div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={l.status || 'NEW'} />
                {Boolean(l.phone) && (
                  <ActionButton
                    variant="primary"
                    size="sm"
                    icon={<PhoneCall className="w-3 h-3" />}
                    onClick={() => startOutboundCall({ phone: String(l.phone), contactName: String(l.name || ''), leadId: String(l.id || '') })}
                  >
                    Dial
                  </ActionButton>
                )}
                {Boolean(l.id) && (
                  <ActionButton variant="secondary" size="sm" onClick={() => logDisposition(String(l.id), 'INTERESTED')}>
                    Interested
                  </ActionButton>
                )}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
