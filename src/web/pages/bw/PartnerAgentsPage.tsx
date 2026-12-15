import React, { useEffect, useState } from 'react';
import { Award, Plus, Users } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function PartnerAgentsPage() {
  const toast = useToast();
  const [partners, setPartners] = useState<Array<Record<string, unknown>>>([]);
  const [name, setName] = useState('');
  const [agency, setAgency] = useState('');
  const [email, setEmail] = useState('');

  async function load() {
    try {
      const res = await apiGet<{ partners?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/v1/partners');
      setPartners(res?.partners || res?.rows || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addPartner(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/e/partner_agencies', { name, agency_name: agency, email, status: 'ACTIVE' });
      setName('');
      setAgency('');
      setEmail('');
      toast.success('Real estate partner registered');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="B2B Channel" title="Partner Real Estate Agents" subtitle="Referral broker network, payout agreements & active buyer introductions." />
      <SectionCard title="Onboard Brokerage Partner">
        <form onSubmit={addPartner} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Partner Agent Name" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={agency} onChange={(e) => setAgency(e.target.value)} placeholder="Real Estate Brokerage" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Add Partner</ActionButton>
        </form>
      </SectionCard>
      <SectionCard title={`Registered Partners (${partners.length})`} actions={<Users className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {partners.map((p, i) => (
            <div key={String(p.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
              <div>
                <div className="font-bold">{String(p.name)} — <span className="opacity-75">{String(p.agency_name || 'Agency')}</span></div>
                <div className="text-[11px] opacity-70">{String(p.email || '')} • Payout YTD: {fmtMoney(p.payout_total_aed || 0)}</div>
              </div>
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#D7B158]" />
                <StatusBadge status={p.status || 'ACTIVE'} />
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
