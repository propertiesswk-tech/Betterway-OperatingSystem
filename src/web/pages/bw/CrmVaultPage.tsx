import React, { useState } from 'react';
import { Eye, FolderLock } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

interface VaultLeadRow {
  id: number;
  vaultRef: string;
  clientName: string;
  phone: string;
  email: string;
  phoneLast4: string;
  communityArea?: string;
  mortgagePurpose?: string;
  loanBand?: string;
  status: string;
}

export function CrmVaultPage() {
  const toast = useToast();
  const [leads, setLeads] = useState<VaultLeadRow[]>([]);
  const [reason, setReason] = useState('Borrower verification & lender submission');
  const [revealed, setRevealed] = useState<Record<number, { clientName?: string; phone?: string; email?: string }>>({});

  React.useEffect(() => {
    apiGet<{ leads?: VaultLeadRow[] }>('/api/crm-vault/leads')
      .then((res) => setLeads(Array.isArray(res?.leads) ? res.leads : []))
      .catch(() => undefined);
  }, []);

  async function revealContact(id: number) {
    if (reason.trim().length < 4) {
      toast.warn('Enter an audit reason (min 4 characters) before revealing vault contact');
      return;
    }
    try {
      const res = await apiPost<{ clientName?: string; phone?: string; email?: string }>(
        `/api/crm-vault/leads/${id}/reveal`,
        { reason: reason.trim() },
      );
      setRevealed((prev) => ({ ...prev, [id]: res }));
      toast.info('Contact reveal attributed & logged in Audit Trail');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Private Client Details"
        subtitle="Names and numbers are hidden. Opening one needs a reason, and the Owners can see who opened it."
      />
      <SectionCard title={`Protected clients (${leads.length})`} actions={<FolderLock className="w-4 h-4 text-[#0E6954]" />}>
        <div className="mb-4 max-w-md text-xs">
          <label className="block font-semibold mb-1">Why do you need to see the contact?</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example, calling the client back"
            className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
        </div>
        <div className="space-y-2 text-xs">
          {leads.map((l) => {
            const unmasked = revealed[l.id];
            return (
              <div key={l.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">
                    <span className="font-mono text-[#0E6954] mr-2">{l.vaultRef}</span>
                    {unmasked?.clientName || l.clientName}
                  </div>
                  <div className="text-[11px] font-mono opacity-80">
                    {unmasked?.phone || l.phone || `••••${l.phoneLast4}`}
                    {(unmasked?.email || l.email) ? ` • ${unmasked?.email || l.email}` : ''}
                    {l.communityArea ? ` • ${l.communityArea}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={l.status || 'In Vault'} />
                  <ActionButton variant="secondary" size="sm" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => revealContact(l.id)}>
                    Reveal
                  </ActionButton>
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
