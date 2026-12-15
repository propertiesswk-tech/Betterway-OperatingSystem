import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, Plus } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function CrmHubPage() {
  const toast = useToast();
  const [leads, setLeads] = useState<Array<Record<string, unknown>>>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState('WEBSITE');
  const [loan, setLoan] = useState('2000000');

  async function load() {
    try {
      const res = await apiGet<{ leads?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/crm-vault/leads');
      setLeads(res?.leads || res?.rows || []);
    } catch {
      // fallback
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addLead(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/crm-vault/leads', {
        client_name: name.trim(),
        phone: phone.trim(),
        source,
        loan_amount_aed: Number(loan) || 0,
      });
      setName('');
      setPhone('');
      toast.success('Lead routed to CRM Hub');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Multi-Channel Intake"
        title="CRM Hub"
        subtitle="Inbound website enquiries, WhatsApp campaigns & developer referrals."
        actions={
          <Link to="/e/leads">
            <ActionButton variant="secondary" size="sm">Full Lead Ledger →</ActionButton>
          </Link>
        }
      />
      <SectionCard title="Capture Inbound Mortgage Lead">
        <form onSubmit={addLead} className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Borrower Name" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50…" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <select value={source} onChange={(e) => setSource(e.target.value)} className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
            <option value="WEBSITE">Website</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="PARTNER_AGENT">Partner Agent</option>
            <option value="WALK_IN">DIFC Walk-In</option>
          </select>
          <input type="number" value={loan} onChange={(e) => setLoan(e.target.value)} placeholder="Loan AED" className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Add Lead</ActionButton>
        </form>
      </SectionCard>
      <SectionCard title={`Active Intake Queue (${leads.length})`} actions={<Inbox className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {leads.map((l, i) => (
            <div key={String(l.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
              <div>
                <div className="font-bold">{String(l.client_name || l.name || 'Prospect')}</div>
                <div className="text-[11px] opacity-75">{String(l.source || 'DIRECT')} • {fmtMoney(l.loan_amount_aed || 0)}</div>
              </div>
              <StatusBadge status={l.status || 'NEW'} />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
