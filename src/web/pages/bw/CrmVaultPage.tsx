import React, { useEffect, useState } from 'react';
import { Eye, FolderLock } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function CrmVaultPage() {
  const toast = useToast();
  const [leads, setLeads] = useState<Array<Record<string, unknown>>>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});

  useEffect(() => {
    apiGet<{ leads?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/crm-vault/leads')
      .then((res) => setLeads(res?.leads || res?.rows || []))
      .catch(() => undefined);
  }, []);

  async function revealContact(id: string) {
    try {
      const res = await apiPost<{ phone?: string; email?: string }>(`/api/crm-vault/leads/${encodeURIComponent(id)}/reveal`, {});
      setRevealed((prev) => ({ ...prev, [id]: `${res.phone || ''} ${res.email || ''}`.trim() || 'Revealed (logged)' }));
      toast.info('Contact reveal logged in Audit Trail');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Audited Contact Protection" title="Client Vault" subtitle="Every phone reveal is attributed and time-stamped for governance." />
      <SectionCard title={`Protected Leads (${leads.length})`} actions={<FolderLock className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {leads.map((l, i) => {
            const id = String(l.id || i);
            return (
              <div key={id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{String(l.client_name || l.name || 'Protected Client')}</div>
                  <div className="text-[11px] font-mono opacity-75">{revealed[id] || String(l.masked_phone || '•••• •••• ••')}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={l.status || 'NEW'} />
                  {Boolean(l.id) && (
                    <ActionButton variant="secondary" size="sm" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => revealContact(String(l.id))}>
                      Reveal
                    </ActionButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
