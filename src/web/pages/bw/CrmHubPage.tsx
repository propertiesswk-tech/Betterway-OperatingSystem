import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Calculator, ClipboardCheck, Inbox, Plus, Search, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { MetricTile, StatusPill } from '../../components/os/UiKit';

interface LeadRow {
  id: number;
  lead_no?: string;
  permanent_ref?: string;
  company?: string;
  contact_name?: string;
  phone?: string;
  email?: string;
  source?: string;
  status?: string;
  target_community?: string;
  property_value_aed?: number;
  est_value?: number;
  monthly_income_aed?: number;
  remarks?: string;
  created_at?: string;
}

export function CrmHubPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const refParam = (searchParams.get('ref') || '').trim().toUpperCase();

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [searchQ, setSearchQ] = useState(refParam);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('betterwaymortgages.ae');
  const [loan, setLoan] = useState('2000000');
  const [salary, setSalary] = useState('35000');
  const [community, setCommunity] = useState('');
  const [lastCreatedRef, setLastCreatedRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ rows?: LeadRow[] }>('/api/e/leads?pageSize=100');
      setLeads(Array.isArray(res?.rows) ? res.rows : []);
    } catch {
      // fallback silently
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (refParam) setSearchQ(refParam);
  }, [refParam]);

  async function addLead(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const created = await apiPost<LeadRow>('/api/e/leads', {
        company: name.trim(),
        contact_name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        source,
        est_value: Number(loan) || 0,
        monthly_income_aed: Number(salary) || 0,
        target_community: community.trim() || undefined,
        status: 'New',
      });
      const mintedRef = String(created?.lead_no || created?.permanent_ref || '');
      setLastCreatedRef(mintedRef || null);
      setName('');
      setPhone('');
      setEmail('');
      setCommunity('');
      toast.success(mintedRef ? `Lead created with Permanent Ref ${mintedRef}` : 'Lead routed to CRM Hub');
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const filteredLeads = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter((l) =>
      [l.lead_no, l.permanent_ref, l.company, l.contact_name, l.phone, l.email, l.source, l.target_community, l.remarks]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [leads, searchQ]);

  const qualifiedCount = leads.filter((l) => ['Qualified', 'Eligibility Assessed', 'Proposal Sent'].includes(String(l.status || ''))).length;
  const loggedInCount = leads.filter((l) => ['Case Logged In', 'Converted'].includes(String(l.status || ''))).length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Multi-Channel Intake · Permanent BW-REF Ledger"
        title="CRM Hub & Permanent Ref # Ledger"
        subtitle="Every lead receives one permanent BW-REF-YYYY-XXXXXX carried unbroken into Eligibility, 3-Bank Proposal, Case Login & 12-Step Disbursal."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/cold-calling">
              <ActionButton variant="secondary" size="sm">Cold Calling Desk</ActionButton>
            </Link>
            <Link to="/e/leads">
              <ActionButton variant="secondary" size="sm">Full Lead Ledger →</ActionButton>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Active CRM Leads" value={leads.length} hint="Permanent BW-REF tracked" tone="navy" />
        <MetricTile label="Qualified / Proposal" value={qualifiedCount} hint="Ready for Case Login" tone="gold" />
        <MetricTile label="Case Logged In" value={loggedInCount} hint="In 12-Step Bank Pipeline" tone="emerald" />
        <MetricTile
          label="Total Target Loans"
          value={fmtMoney(leads.reduce((s, l) => s + Number(l.est_value || 0), 0))}
          hint="Combined pipeline demand"
          tone="default"
        />
      </div>

      {lastCreatedRef && (
        <div className="rounded-2xl border border-[#0E6954]/40 bg-[#0E6954]/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0E6954] shrink-0" />
            <div>
              <div className="font-bold text-[#0A4A3E] dark:text-[#8ADBC4]">
                Permanent Reference Minted: <span className="font-mono px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] ml-1">{lastCreatedRef}</span>
              </div>
              <div className="opacity-80 mt-0.5">Launch downstream desks with this exact permanent reference pre-linked:</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/mortgage-desk?ref=${encodeURIComponent(lastCreatedRef)}`}>
              <ActionButton variant="primary" size="sm" icon={<Calculator className="w-3.5 h-3.5" />}>
                Eligibility & 3-Bank Proposal
              </ActionButton>
            </Link>
            <Link to={`/coordinator?ref=${encodeURIComponent(lastCreatedRef)}`}>
              <ActionButton variant="gold" size="sm" icon={<ClipboardCheck className="w-3.5 h-3.5" />}>
                Open Case Login
              </ActionButton>
            </Link>
          </div>
        </div>
      )}

      <SectionCard title="Capture Inbound Mortgage Lead (Auto-Mints Permanent BW-REF-YYYY-XXXXXX)">
        <form onSubmit={addLead} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Borrower Full Name *"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="UAE Mobile (+971 50…)"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Borrower Email (optional)"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            <option value="betterwaymortgages.ae">betterwaymortgages.ae</option>
            <option value="WhatsApp">WhatsApp</option>
            <option value="Partner Agency Referral">Partner Agency Referral</option>
            <option value="Developer Referral">Developer Referral</option>
            <option value="Walk-in">DIFC Walk-In</option>
            <option value="Inbound Call">Inbound Call</option>
            <option value="Cold Call">Cold Call</option>
          </select>
          <input
            value={community}
            onChange={(e) => setCommunity(e.target.value)}
            placeholder="Target Community (e.g. Dubai Hills)"
            className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="number"
            value={salary}
            onChange={(e) => setSalary(e.target.value)}
            placeholder="Monthly Income AED"
            className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="number"
            value={loan}
            onChange={(e) => setLoan(e.target.value)}
            placeholder="Target Loan AED"
            className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
            Mint BW-REF & Add Lead
          </ActionButton>
        </form>
      </SectionCard>

      <SectionCard
        title={`Active Mortgage Leads (${filteredLeads.length})`}
        actions={
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={searchQ}
                onChange={(e) => {
                  setSearchQ(e.target.value);
                  if (refParam && !e.target.value) setSearchParams({});
                }}
                placeholder="Search BW-REF, name, phone…"
                className="h-8 pl-8 pr-3 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <Inbox className="w-4 h-4 text-[#0E6954]" />
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          {filteredLeads.map((l) => {
            const refCode = String(l.permanent_ref || l.lead_no || `LEAD-${l.id}`);
            const isHighlighted = Boolean(refParam && refCode.toUpperCase() === refParam);
            return (
              <div
                key={l.id}
                className={`p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3 border transition ${
                  isHighlighted
                    ? 'bg-[#0E6954]/10 border-[#0E6954] ring-1 ring-[#0E6954]/30'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-transparent'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] font-mono text-[10.5px] font-bold">
                      {refCode}
                    </span>
                    <span className="font-bold text-sm">{String(l.company || l.contact_name || 'Prospect')}</span>
                    <StatusPill label={String(l.source || 'Direct')} tone="slate" />
                  </div>
                  <div className="text-[11px] opacity-80 flex flex-wrap gap-x-3 gap-y-0.5">
                    {l.phone && <span className="font-mono">{l.phone}</span>}
                    {l.target_community && <span>{l.target_community}</span>}
                    {Number(l.est_value || 0) > 0 && <span>Loan: <strong>{fmtMoney(l.est_value)}</strong></span>}
                    {Number(l.monthly_income_aed || 0) > 0 && <span>Income: {fmtMoney(l.monthly_income_aed)}/mo</span>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={l.status || 'New'} />
                  <Link to={`/mortgage-desk?ref=${encodeURIComponent(refCode)}`}>
                    <ActionButton variant="secondary" size="sm" icon={<Calculator className="w-3 h-3" />}>
                      Proposal
                    </ActionButton>
                  </Link>
                  <Link to={`/coordinator?ref=${encodeURIComponent(refCode)}`}>
                    <ActionButton variant="primary" size="sm" icon={<ArrowUpRight className="w-3 h-3" />}>
                      Case Login
                    </ActionButton>
                  </Link>
                </div>
              </div>
            );
          })}
          {filteredLeads.length === 0 && (
            <div className="py-8 text-center opacity-70">No leads matching "{searchQ || 'current filters'}".</div>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
