import React, { useEffect, useState } from 'react';
import { PhoneCall } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtPhone } from '../../lib/format';
import { startOutboundCall } from '../../lib/pbxLive';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function ColdCallingPage() {
  const toast = useToast();
  const [vaultLeads, setVaultLeads] = useState<Array<{ id: number; vaultRef: string; clientName: string; phone: string; status: string; communityArea?: string }>>([]);
  const [crmLeads, setCrmLeads] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    Promise.all([
      apiGet<{ leads?: typeof vaultLeads }>('/api/crm-vault/leads').catch(() => null),
      apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/leads?limit=50').catch(() => null),
    ]).then(([v, l]) => {
      if (v?.leads) setVaultLeads(v.leads);
      if (l?.rows) setCrmLeads(l.rows);
    });
  }, []);

  async function logVaultDisposition(vaultId: number, status: string) {
    try {
      await apiPost(`/api/crm-vault/leads/${vaultId}/log`, {
        channel: 'Call',
        status,
        summary: `Cold calling queue disposition: ${status}`,
      });
      toast.success(`Vault call logged: ${status}`);
    } catch (err) {
      toast.error(err);
    }
  }

  async function logCrmTouch(lead: Record<string, unknown>, outcome: string) {
    try {
      await apiPost('/api/advisor-desk/entries', {
        kind: 'contact',
        contact_name: String(lead.name || lead.company || 'Prospect'),
        contact_phone: String(lead.phone || ''),
        context: `Cold Calling disposition: ${outcome}`,
        status: 'Open',
      });
      toast.success(`CRM lead touch logged: ${outcome}`);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Outbound Refinance Desk" title="Cold Calling Queue" subtitle="Structured UAE mortgage refinance & first-home outreach across Vault & CRM queues." />

      {vaultLeads.length > 0 && (
        <SectionCard title={`Protected Vault Call Queue (${vaultLeads.length})`}>
          <div className="space-y-2 text-xs">
            {vaultLeads.map((v) => (
              <div key={v.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">
                    <span className="font-mono text-[#0E6954] mr-2">{v.vaultRef}</span>
                    {v.clientName}
                  </div>
                  <div className="text-[11px] font-mono opacity-75">
                    {v.phone} {v.communityArea ? `• ${v.communityArea}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={v.status} />
                  <ActionButton variant="secondary" size="sm" onClick={() => logVaultDisposition(v.id, 'Interested')}>
                    Log Interested
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard title={`Open CRM Leads (${crmLeads.length})`}>
        <div className="space-y-2 text-xs">
          {crmLeads.map((l, i) => (
            <div key={String(l.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{String(l.name || l.company || l.client_name || 'Prospect')}</div>
                <div className="text-[11px] opacity-75">
                  {fmtPhone(l.phone)} • {String(l.source || 'Outbound')}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={l.status || 'New'} />
                {Boolean(l.phone) && (
                  <ActionButton
                    variant="primary"
                    size="sm"
                    icon={<PhoneCall className="w-3 h-3" />}
                    onClick={() => startOutboundCall({ phone: String(l.phone), contactName: String(l.name || l.company || ''), leadId: String(l.id || '') })}
                  >
                    Dial
                  </ActionButton>
                )}
                <ActionButton variant="secondary" size="sm" onClick={() => logCrmTouch(l, 'Interested')}>
                  Log Interested
                </ActionButton>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
