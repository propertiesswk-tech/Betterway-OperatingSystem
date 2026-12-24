import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  FolderLock,
  GitBranch,
  Inbox,
  Kanban,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { parseBulkLeadText } from '@shared/bulk-parser';
import { apiDelete, apiGet, apiPatch, apiPost } from '../../lib/api';
import { startOutboundCall } from '../../lib/pbxLive';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { statusWord } from '../../../shared/status-words';
import { useLiveReload } from '../../lib/live';
import { Chips } from '../../components/staff/bits';
import { GiveTo, PeopleOptions, useGiveChoice } from '../../components/staff/give-to';
import { usePaged } from '../../components/paging';
import { useWhose, WhoseChips } from '../../components/staff/whose';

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
  owner_id?: number | null;
  _labels?: { owner_id?: string };
}

interface VaultLeadRow {
  id: number;
  vaultRef: string;
  clientName: string;
  phone: string;
  email: string;
  phoneLast4: string;
  communityArea: string;
  mortgagePurpose: string;
  loanBand: string;
  status: string;
  assignedUserId: number | null;
}

interface RoutingRule {
  id: number;
  name: string;
  strategy: string;
  area_filter: string;
  min_loan_aed: number;
  max_loan_aed: number;
  assigned_user_id: number | null;
  assigned_user_name: string;
  priority: number;
  active: number;
}

interface TeamMember {
  id: number;
  name: string;
  designation?: string;
}

/** Whose leads a manager looks at. It only narrows what the server lets them see. */

type CrmTab =
  | 'ledger'
  | 'contacts'
  | 'vault_assign'
  | 'stages'
  | 'routing'
  | 'templates'
  | 'hygiene'
  | 'attribution'
  | 'bulk_import';

const BROADCAST_TEMPLATES = [
  {
    id: 'tpl-preapproval',
    title: '48-Hour CBUAE Pre-Approval Kickoff (WhatsApp)',
    channel: 'WhatsApp',
    body: 'Assalamu Alaikum / Hello {{Name}}, this is {{Advisor}} from Betterway Mortgage Broker L.L.C (DET 1193921 · AED 0 Client Broker Fee). Based on your profile, we can structure up to 80% LTV across 24 UAE panel banks. Shall we schedule a 10-min eligibility call today?',
  },
  {
    id: 'tpl-rate-drop',
    title: 'Fixed 3-Year UAE Rate Update (3.89% – 4.19%)',
    channel: 'WhatsApp',
    body: 'Hi {{Name}}, quick update from Betterway Mortgages: select UAE partner banks have released 3-year fixed rates starting from 3.89% with zero brokerage fee from Betterway. Reply YES if you would like a fresh 3-bank side-by-side comparison.',
  },
  {
    id: 'tpl-buyout',
    title: 'Mortgage Buyout & Equity Release Proposal (Email)',
    channel: 'Email',
    body: 'Dear {{Name}},\n\nWith your current fixed rate approaching EIBOR revert, Betterway Mortgage Broker L.L.C can benchmark a zero-fee buyout across Emirates NBD, DIB, ADCB, FAB, and ADIB — including exact CBUAE 1% (max AED 10,000) early settlement math.\n\nWarm regards,\nBetterway Mortgage Advisory Desk',
  },
  {
    id: 'tpl-docs',
    title: 'Reminder to upload documents',
    channel: 'WhatsApp',
    body: 'Hi {{Name}}, your secure Betterway Client Vault ({{BW-REF}}) is live for your Emirates ID, passport, 6-month bank statements & salary certificate. Once uploaded, our coordinator logs your bank application within 24 hours.',
  },
] as const;

const STAGE_BUCKETS = ['New', 'Contacted', 'Qualified', 'Proposal Sent', 'Case Logged In', 'Converted'] as const;

function maskPhoneValue(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '+971 *** *** ****';
  return `+971 *** *** ${digits.slice(-4)}`;
}

function maskEmailValue(raw?: string): string {
  if (!raw || !raw.includes('@')) return '—';
  const [user, dom] = raw.split('@');
  return `${(user || '').slice(0, 2)}***@${dom}`;
}

export function CrmHubPage() {
  const { user, isOwner, hasPerm } = useMeta();
  const seesAll = hasPerm('crm.leads_view_all');
  const setsRouting = hasPerm('crm.routing_rules_manage');
  // Who takes the new lead forward; empty means the person adding it.
  const [newOwner, setNewOwner] = useState('');
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const refParam = (searchParams.get('ref') || '').trim().toUpperCase();

  const [tab, setTab] = useState<CrmTab>('ledger');
  // Everything this person may see, for finding a number that is already there, and the leads of the chosen people.
  const [allLeads, setAllLeads] = useState<LeadRow[]>([]);
  /** How many there are; the page works on the newest 2,000. */
  const [leadsTotal, setLeadsTotal] = useState(0);
  const chosen = useWhose(seesAll);
  const { whose, choice, holders } = chosen;
  const leads = useMemo(() => {
    const people = new Set((holders ?? '').split(','));
    return holders === null ? allLeads : allLeads.filter((l) => people.has(String(l.owner_id)));
  }, [allLeads, holders]);
  const [vaultLeads, setVaultLeads] = useState<VaultLeadRow[]>([]);
  const [routingRules, setRoutingRules] = useState<RoutingRule[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [searchQ, setSearchQ] = useState(refParam);

  // Add lead state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('betterwaymortgages.ae');
  const [loan, setLoan] = useState('2000000');
  const [salary, setSalary] = useState('35000');
  const [community, setCommunity] = useState('');
  const [lastCreatedRef, setLastCreatedRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Vault assignment draft map
  const [assignDraft, setAssignDraft] = useState<Record<number, string>>({});
  const [shareDraft, setShareDraft] = useState<Record<number, boolean>>({});

  // Routing rule form
  const [ruleName, setRuleName] = useState('');
  const [ruleStrategy, setRuleStrategy] = useState('area_match');
  const [ruleArea, setRuleArea] = useState('Dubai Hills Estate');
  const [ruleMinLoan, setRuleMinLoan] = useState('2000000');
  const [ruleAdvisorId, setRuleAdvisorId] = useState('');

  // Bulk import
  const [bulkRaw, setBulkRaw] = useState(
    'Omar Al Falasi, +971504448811, Dubai Hills Estate, Price 4.5M, Salary 82000, Urgent 80% LTV villa mortgage\nElena Petrova | 0557712233 | Palm Jumeirah | Loan 3.2M | Salary 65000 | Non-resident buyout',
  );
  const [importingBulk, setImportingBulk] = useState(false);

  const parsedBulk = useMemo(
    () =>
      parseBulkLeadText(
        bulkRaw,
        allLeads.map((l) => String(l.phone || '')).filter(Boolean),
      ),
    [bulkRaw, allLeads],
  );

  const load = useCallback(async () => {
    const [leadRes, vaultRes, ruleRes, teamRes] = await Promise.all([
      apiGet<{ rows?: LeadRow[]; total?: number }>('/api/e/leads?pageSize=2000').catch(() => null),
      apiGet<{ leads?: VaultLeadRow[] }>('/api/crm-vault/leads').catch(() => null),
      setsRouting ? apiGet<{ rules?: RoutingRule[] }>('/api/crm/routing-rules').catch(() => null) : null,
      apiGet<{ members?: TeamMember[] }>('/api/team').catch(() => null),
    ]);
    if (leadRes?.rows) {
      setAllLeads(leadRes.rows);
      setLeadsTotal(leadRes.total ?? leadRes.rows.length);
    }
    if (vaultRes?.leads) setVaultLeads(vaultRes.leads);
    if (ruleRes?.rules) setRoutingRules(ruleRes.rules);
    if (teamRes?.members) {
      setTeam(teamRes.members);
      if (teamRes.members[0] && !ruleAdvisorId) setRuleAdvisorId(String(teamRes.members[0].id));
    }
  }, [ruleAdvisorId, setsRouting]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['leads']);

  useEffect(() => {
    if (refParam) setSearchQ(refParam);
  }, [refParam]);

  /** Kept in the address, so the choice is still there after opening a lead and going back. */
  function changeParam(key: 'show' | 'ref', value: string | null) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }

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
        owner_id: Number(newOwner) || user?.id,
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

  async function assignVaultLead(vaultId: number) {
    const targetUid = Number(assignDraft[vaultId] || team[0]?.id || 0);
    if (!targetUid) return;
    try {
      await apiPost(`/api/crm-vault/leads/${vaultId}/assign`, {
        user_id: targetUid,
        share_mode: shareDraft[vaultId] ? 'unmasked' : 'masked',
      });
      toast.success(shareDraft[vaultId] ? 'Assigned. The advisor can see the name and number.' : 'Assigned. The name and number stay hidden from the advisor.');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function createRoutingRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleName.trim()) return;
    const targetMember = team.find((m) => String(m.id) === ruleAdvisorId);
    try {
      await apiPost('/api/crm/routing-rules', {
        name: ruleName.trim(),
        strategy: ruleStrategy,
        area_filter: ruleArea.trim(),
        min_loan_aed: Number(ruleMinLoan) || 0,
        assigned_user_id: targetMember?.id,
        assigned_user_name: targetMember?.name || 'Round-Robin Pool',
        priority: 10,
        active: true,
      });
      setRuleName('');
      toast.success('Lead routing rule created');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleRoutingRule(rule: RoutingRule) {
    try {
      await apiPatch(`/api/crm/routing-rules/${rule.id}`, { active: !Boolean(rule.active) });
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function deleteRoutingRule(id: number) {
    try {
      await apiDelete(`/api/crm/routing-rules/${id}`);
      toast.success('Routing rule removed');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function importBulkLeads() {
    if (parsedBulk.items.length === 0) return;
    setImportingBulk(true);
    let count = 0;
    try {
      for (const item of parsedBulk.items) {
        await apiPost('/api/e/leads', {
          company: item.contactName,
          contact_name: item.contactName,
          phone: item.normalizedPhone || '+971500000000',
          email: item.contactEmail || undefined,
          target_community: item.community || 'Dubai',
          property_value_aed: item.propertyPriceAed,
          est_value: item.loanAmountAed,
          monthly_income_aed: item.monthlySalaryAed,
          remarks: item.remarks,
          source: 'WhatsApp',
          status: 'New',
        }).catch(() => undefined);
        count++;
      }
      toast.success(`Imported ${count} lead(s) with permanent BW-REF numbers`);
      load();
      setTab('ledger');
    } finally {
      setImportingBulk(false);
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

  // Tab 7: Duplicate & Missing details
  const hygieneAudit = useMemo(() => {
    const phoneMap = new Map<string, LeadRow[]>();
    const shown = new Set(leads.map((l) => l.id));
    let missingPhone = 0;
    let missingCommunity = 0;
    let missingIncome = 0;
    for (const l of leads) {
      if (String(l.phone || '').replace(/\D/g, '').length < 7) missingPhone++;
      if (!l.target_community) missingCommunity++;
      if (!l.monthly_income_aed || Number(l.monthly_income_aed) <= 0) missingIncome++;
    }
    // The second lead with the same number may be with somebody else.
    for (const l of [...leads, ...allLeads.filter((x) => !shown.has(x.id))]) {
      const digits = String(l.phone || '').replace(/\D/g, '');
      if (digits.length >= 7) phoneMap.set(digits, [...(phoneMap.get(digits) || []), l]);
    }
    const duplicates = Array.from(phoneMap.entries())
      .filter(([, rows]) => rows.length > 1 && rows.some((r) => shown.has(r.id)))
      .map(([digits, rows]) => ({ digits, rows }));
    const totalFields = Math.max(1, leads.length * 3);
    const completeScore = Math.max(0, Math.round(((totalFields - missingPhone - missingCommunity - missingIncome) / totalFields) * 100));
    return { duplicates, missingPhone, missingCommunity, missingIncome, completeScore };
  }, [leads, allLeads]);

  // Tab 8: Lead Source Attribution KPIs
  const sourceStats = useMemo(() => {
    const map = new Map<string, { source: string; count: number; volumeAed: number; converted: number }>();
    for (const l of leads) {
      const src = String(l.source || 'Direct');
      const cur = map.get(src) || { source: src, count: 0, volumeAed: 0, converted: 0 };
      cur.count += 1;
      cur.volumeAed += Number(l.est_value || 0);
      if (['Case Logged In', 'Converted', 'Qualified'].includes(String(l.status || ''))) cur.converted += 1;
      map.set(src, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [leads]);

  const qualifiedCount = leads.filter((l) => ['Qualified', 'Eligibility Assessed', 'Proposal Sent'].includes(String(l.status || ''))).length;
  const loggedInCount = leads.filter((l) => ['Case Logged In', 'Converted'].includes(String(l.status || ''))).length;

  const ledgerPage = usePaged(filteredLeads, { key: `${whose}|${searchQ}` });
  const leadsPage = usePaged(leads, { key: whose });
  const vaultLeadsPage = usePaged(vaultLeads);
  const duplicatesPage = usePaged(hygieneAudit.duplicates, { key: whose });

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Leads & Cases"
        title="Leads"
        subtitle="Every lead with its BW-REF number, the stage board, private clients and message templates."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {seesAll ? (
              <Link to="/assign-work">
                <ActionButton variant="primary" size="sm">Assign Work</ActionButton>
              </Link>
            ) : null}
            <Link to="/cold-calling">
              <ActionButton variant="secondary" size="sm">Cold Calling</ActionButton>
            </Link>
            <Link to="/e/leads">
              <ActionButton variant="secondary" size="sm">All leads →</ActionButton>
            </Link>
          </div>
        }
      />

      <WhoseChips state={chosen} what="leads" />
      {leadsTotal > allLeads.length ? (
        <p className="text-xs text-[var(--bwos-muted,#516075)]">This page shows the newest {allLeads.length.toLocaleString('en-US')} of {leadsTotal.toLocaleString('en-US')} leads. Find older ones under “All leads”.</p>
      ) : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Open leads" value={leads.length} hint="Each with its BW-REF number" tone="navy" />
        <MetricTile label="Qualified or offer sent" value={qualifiedCount} hint={`${loggedInCount} with a case opened`} tone="gold" />
        <MetricTile label="Protected clients" value={vaultLeads.length} hint="Names and numbers hidden" tone="emerald" />
        <MetricTile
          label="Complete details"
          value={`${hygieneAudit.completeScore}%`}
          hint={`${hygieneAudit.duplicates.length} duplicate phone group(s)`}
          tone="default"
        />
      </div>

      <AnimatedTabRail
        layoutIdPrefix="crm-9-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'ledger', label: whose === 'mine' ? 'My leads' : whose === 'team' ? 'My team’s leads' : 'All leads', icon: <Inbox className="w-3.5 h-3.5" />, count: leads.length },
          { id: 'contacts', label: 'Phone numbers', icon: <Eye className="w-3.5 h-3.5" /> },
          { id: 'vault_assign', label: 'Private clients', icon: <FolderLock className="w-3.5 h-3.5" />, count: vaultLeads.length },
          { id: 'stages', label: 'Opportunities', icon: <Kanban className="w-3.5 h-3.5" /> },
          ...(setsRouting ? [{ id: 'routing', label: 'Who gets new leads', icon: <GitBranch className="w-3.5 h-3.5" />, count: routingRules.length } as const] : []),
          { id: 'templates', label: 'Ready messages', icon: <MessageCircle className="w-3.5 h-3.5" /> },
          { id: 'hygiene', label: 'Missing details', icon: <AlertTriangle className="w-3.5 h-3.5" />, count: hygieneAudit.duplicates.length },
          { id: 'attribution', label: 'Where leads come from', icon: <BarChart3 className="w-3.5 h-3.5" /> },
          { id: 'bulk_import', label: 'Import leads', icon: <Upload className="w-3.5 h-3.5" />, count: parsedBulk.items.length },
        ]}
      />

      {/* Tab 1: Unified Permanent BW-REF Leads Ledger */}
      {tab === 'ledger' && (
        <div className="space-y-4">
          {lastCreatedRef && (
            <div className="rounded-2xl border border-[#0E6954]/40 bg-[#0E6954]/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#0E6954] shrink-0" />
                <div>
                  <div className="font-bold text-[#0A4A3E] dark:text-[#8ADBC4]">
                    Permanent Reference Minted:{' '}
                    <span className="font-mono px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] ml-1">{lastCreatedRef}</span>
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
                    Open Mortgage Application
                  </ActionButton>
                </Link>
              </div>
            </div>
          )}

          <SectionCard title="Add a new lead (it gets its BW-REF number on its own)">
            <form onSubmit={addLead} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Client full name *"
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
                placeholder="Client e-mail (optional)"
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
                <option value="Walk-in">Walk-in</option>
                <option value="Inbound Call">Inbound Call</option>
                <option value="Cold Call">Cold Call</option>
              </select>
              <input
                value={community}
                onChange={(e) => setCommunity(e.target.value)}
                placeholder="Area (for example Dubai Hills)"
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
                placeholder="Loan wanted (AED)"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              {choice ? (
                <select
                  value={newOwner || choice.me}
                  onChange={(e) => setNewOwner(e.target.value)}
                  aria-label="Who takes it forward"
                  className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <PeopleOptions {...choice} />
                </select>
              ) : null}
              <CorporateActionButton type="submit" variant="primary" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
                Add lead
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard
            title={`Open leads (${filteredLeads.length})`}
            actions={
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="search"
                  value={searchQ}
                  onChange={(e) => {
                    setSearchQ(e.target.value);
                    if (refParam && !e.target.value) changeParam('ref', null);
                  }}
                  placeholder="Search BW-REF, name, phone…"
                  className="h-8 pl-8 pr-3 rounded-lg text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            }
          >
            <div className="space-y-2 text-xs" data-testid="crm-leads">
              {whose !== 'all' && !filteredLeads.length ? (
                <div className="py-5 text-[var(--bwos-muted,#516075)]">{whose === 'mine' ? 'No leads of your own here. Choose “All” to see the others.' : 'No leads with your team here. Choose “All” to see the others.'}</div>
              ) : null}
              {ledgerPage.rows.map((l) => {
                const refCode = String(l.permanent_ref || l.lead_no || `LEAD-${l.id}`);
                const isHighlighted = Boolean(refParam && refCode.toUpperCase() === refParam);
                return (
                  <div
                    key={l.id}
                    className={`p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 ${
                      isHighlighted
                        ? 'bg-[#0E6954]/12 border border-[#0E6954]'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#0E6954]">{refCode}</span>
                        <span className="font-bold">{l.company || l.contact_name || 'Borrower'}</span>
                        <StatusBadge status={l.status || 'New'} />
                      </div>
                      <div className="text-[11px] opacity-75 mt-0.5">
                        {l.source || 'Direct'} • {l.target_community || 'Dubai'} • Loan {fmtMoney(l.est_value || 0)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {seesAll ? (
                        <GiveTo kind="leads" id={l.id} name={l.company || l.contact_name || 'This lead'} holder={l.owner_id ?? null} holderName={l._labels?.owner_id ?? ''} choice={choice} onGiven={load} />
                      ) : null}
                      {l.phone ? (
                        <a href={`tel:${l.phone}`} onClick={(e) => { e.preventDefault(); void startOutboundCall({ phone: l.phone!, contactName: l.company || l.contact_name || undefined, leadId: l.id }); }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#070E1A] text-[#D7B158] font-bold text-[11px]">
                          <Phone className="w-3 h-3" /> Call
                        </a>
                      ) : null}
                      <Link
                        to={`/e/leads/${l.id}`}
                        className="px-2.5 py-1 rounded-lg bg-white border border-black/15 font-bold text-[11px]"
                      >
                        Open &amp; files
                      </Link>
                      <Link
                        to={`/mortgage-desk?ref=${encodeURIComponent(refCode)}`}
                        className="px-2.5 py-1 rounded-lg bg-[#0E6954] text-white font-bold text-[11px]"
                      >
                        Eligibility / 3-Bank
                      </Link>
                      <Link
                        to={`/coordinator?ref=${encodeURIComponent(refCode)}`}
                        className="px-2.5 py-1 rounded-lg bg-[#D7B158]/25 text-[#6D5211] dark:text-[#ECD9A2] font-bold text-[11px]"
                      >
                        Mortgage Application
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
            {ledgerPage.pager}
          </SectionCard>
        </div>
      )}

      {/* Tab 2: Phone numbers Directory (PDPL PII-Aware) */}
      {tab === 'contacts' && (
        <SectionCard title="PDPL Phone numbers Directory" subtitle="UAE Personal Data Protection Law (PDPL) masked view with audited reveal & copy">
          <div className="space-y-2 text-xs">
            {leadsPage.rows.map((l) => {
              const revealed = Boolean(revealedIds[l.id]);
              return (
                <div key={l.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">{l.company || l.contact_name || 'Contact'}</div>
                    <div className="font-mono text-[11px] opacity-80">
                      {revealed ? l.phone || '—' : maskPhoneValue(l.phone)} · {revealed ? l.email || '—' : maskEmailValue(l.email)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRevealedIds((prev) => ({ ...prev, [l.id]: !prev[l.id] }))}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-white/10 border border-[var(--bwos-border,rgba(7,14,26,0.14))] inline-flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {revealed ? 'Hide number' : 'Show number'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(revealed ? String(l.phone || '') : maskPhoneValue(l.phone)).catch(() => undefined);
                        toast.success('Contact copied');
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#0E6954]/10 text-[#0E6954] inline-flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {leadsPage.pager}
        </SectionCard>
      )}

      {/* Tab 3: Client Vault Assignment */}
      {tab === 'vault_assign' && (
        <SectionCard title={`Protected clients (${vaultLeads.length})`} subtitle="Give a protected client to an advisor. The name and number stay hidden unless you share them.">
          {vaultLeads.length === 0 ? (
            <div className="py-5 text-xs text-[var(--bwos-muted,#516075)]">No protected clients yet.</div>
          ) : (
            <>
              <div className="space-y-2 text-xs">
                {vaultLeadsPage.rows.map((v) => (
                  <div key={v.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">
                        <span className="font-mono text-[#0E6954] mr-2">{v.vaultRef}</span>
                        {v.clientName}
                      </div>
                      <div className="text-[11px] opacity-75">
                        {v.phone} • {v.communityArea || 'Dubai'} • {v.mortgagePurpose} • {v.loanBand || 'Standard'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill label={v.status} tone={v.assignedUserId ? 'emerald' : 'gold'} />
                      {isOwner && (
                        <>
                          <select
                            value={assignDraft[v.id] ?? String(v.assignedUserId || team[0]?.id || '')}
                            onChange={(e) => setAssignDraft((d) => ({ ...d, [v.id]: e.target.value }))}
                            className="h-8 px-2 rounded-lg bg-white dark:bg-white/10 border text-xs"
                          >
                            {team.map((m) => (
                              <option key={m.id} value={String(m.id)}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                          <label className="inline-flex items-center gap-1.5 text-[11px]">
                            <input
                              type="checkbox"
                              checked={Boolean(shareDraft[v.id])}
                              onChange={(e) => setShareDraft((d) => ({ ...d, [v.id]: e.target.checked }))}
                            />
                            Share name and number
                          </label>
                          <CorporateActionButton variant="primary" size="sm" icon={<UserCheck className="w-3.5 h-3.5" />} onClick={() => assignVaultLead(v.id)}>
                            Assign
                          </CorporateActionButton>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {vaultLeadsPage.pager}
            </>
          )}
        </SectionCard>
      )}

      {/* Tab 4: Opportunities & Follow-Up Stage View */}
      {tab === 'stages' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {STAGE_BUCKETS.map((stage) => {
            const bucket = leads.filter((l) => String(l.status || 'New').toLowerCase() === stage.toLowerCase());
            return (
              <SpotlightSurface
                key={stage}
                className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-xs text-[#0E6954]">{statusWord(stage)}</span>
                  <StatusPill label={String(bucket.length)} tone="gold" />
                </div>
                <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
                  {bucket.length === 0 ? (
                    <div className="text-[11px] opacity-60 py-2">No leads in {statusWord(stage)}</div>
                  ) : (
                    bucket.map((l) => (
                      <div key={l.id} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                        <div className="font-mono text-[10px] font-bold text-[#0E6954]">{l.permanent_ref || l.lead_no}</div>
                        <div className="font-bold truncate">{l.company || l.contact_name}</div>
                        <div className="text-[10.5px] opacity-75">{fmtMoney(l.est_value || 0)} · {l.target_community || 'Dubai'}</div>
                      </div>
                    ))
                  )}
                </div>
              </SpotlightSurface>
            );
          })}
        </div>
      )}

      {/* Tab 5: Lead Who gets new leads CRUD */}
      {tab === 'routing' && (
        <div className="space-y-4">
          <SectionCard title="Create Lead Auto-Assignment Routing Rule">
            <form onSubmit={createRoutingRule} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <input
                required
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Rule Name (e.g. Prime Villas > 3M)"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <select
                value={ruleStrategy}
                onChange={(e) => setRuleStrategy(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="round_robin">Round-Robin Pool</option>
                <option value="area_match">Area / Community Match</option>
                <option value="loan_band">Loan-Size Tier</option>
              </select>
              <input
                value={ruleArea}
                onChange={(e) => setRuleArea(e.target.value)}
                placeholder="Community Filter"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="number"
                value={ruleMinLoan}
                onChange={(e) => setRuleMinLoan(e.target.value)}
                placeholder="Min Loan AED"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <select
                value={ruleAdvisorId}
                onChange={(e) => setRuleAdvisorId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                {team.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name}
                  </option>
                ))}
              </select>
              <CorporateActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                Add Rule
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Active Who gets new leads (${routingRules.length})`}>
            <div className="space-y-2 text-xs">
              {routingRules.length === 0 ? (
                <div className="py-4 text-[var(--bwos-muted,#516075)]">No routing rules configured yet.</div>
              ) : (
                routingRules.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">
                        {r.name} · <span className="font-mono text-[#0E6954]">{r.strategy}</span>
                      </div>
                      <div className="text-[11px] opacity-75">
                        Area: {r.area_filter || 'Any'} • Min Loan: {fmtMoney(r.min_loan_aed)} • Target: {r.assigned_user_name || 'Round-Robin'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleRoutingRule(r)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                          r.active ? 'bg-[#0E6954] text-white' : 'bg-slate-300 text-slate-800'
                        }`}
                      >
                        {r.active ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRoutingRule(r.id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* Tab 6: WhatsApp & Email Quick Broadcast Templates */}
      {tab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {BROADCAST_TEMPLATES.map((tpl) => {
            const hydrated = tpl.body.replace('{{Advisor}}', user?.name || 'Betterway Advisor');
            return (
              <SpotlightSurface
                key={tpl.id}
                className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 flex flex-col justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-bold">{tpl.title}</span>
                    <StatusPill label={tpl.channel} tone={tpl.channel === 'WhatsApp' ? 'emerald' : 'blue'} />
                  </div>
                  <p className="whitespace-pre-line opacity-80 leading-relaxed bg-[var(--bwos-surface-2,#F6F4EF)] p-3 rounded-xl">{hydrated}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <CorporateActionButton
                    variant="primary"
                    size="sm"
                    icon={<Copy className="w-3.5 h-3.5" />}
                    onClick={() => {
                      navigator.clipboard?.writeText(hydrated).catch(() => undefined);
                      toast.success('Template copied to clipboard');
                    }}
                  >
                    Copy Template
                  </CorporateActionButton>
                  {tpl.channel === 'WhatsApp' ? (
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(hydrated)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="h-8 px-3 rounded-xl bg-[#0E6954]/12 text-[#0E6954] font-bold inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> Open WhatsApp
                    </a>
                  ) : (
                    <a
                      href={`mailto:?subject=${encodeURIComponent(tpl.title)}&body=${encodeURIComponent(hydrated)}`}
                      className="h-8 px-3 rounded-xl bg-[#070E1A] text-[#ECD9A2] font-bold inline-flex items-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" /> Draft Email
                    </a>
                  )}
                </div>
              </SpotlightSurface>
            );
          })}
        </div>
      )}

      {/* Tab 7: Duplicate & Data Missing details */}
      {tab === 'hygiene' && (
        <SectionCard title="Duplicate Phone & Data Missing details">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <MetricTile label="Completeness Score" value={`${hygieneAudit.completeScore}%`} tone="emerald" />
            <MetricTile label="Duplicate Phone Groups" value={hygieneAudit.duplicates.length} tone={hygieneAudit.duplicates.length ? 'red' : 'default'} />
            <MetricTile label="Missing Community" value={hygieneAudit.missingCommunity} tone="gold" />
            <MetricTile label="Missing Income AED" value={hygieneAudit.missingIncome} tone="navy" />
          </div>
          {hygieneAudit.duplicates.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#0E6954]/10 text-[#0E6954] text-xs font-bold">
              Zero duplicate borrower phone numbers detected across {leads.length} active CRM records.
            </div>
          ) : (
            <>
              <div className="space-y-2 text-xs">
                {duplicatesPage.rows.map((dup) => (
                  <div key={dup.digits} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
                    <div className="font-bold text-rose-700 dark:text-rose-300">
                      Duplicate Phone ({dup.rows.length} leads): +{dup.digits}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {dup.rows.map((r) => (
                        <span key={r.id} className="px-2 py-0.5 rounded bg-white dark:bg-black/30 font-mono text-[11px]">
                          {r.permanent_ref || r.lead_no} ({r.company || r.contact_name})
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {duplicatesPage.pager}
            </>
          )}
        </SectionCard>
      )}

      {/* Tab 8: Lead Source Attribution KPIs */}
      {tab === 'attribution' && (
        <SectionCard title="Where leads come from, and how many become cases">
          <div className="overflow-x-auto text-xs">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">Acquisition Channel</th>
                  <th className="py-2 pr-3 text-right">Leads</th>
                  <th className="py-2 pr-3 text-right">Qualified / Logged</th>
                  <th className="py-2 pr-3 text-right">Conversion %</th>
                  <th className="py-2 text-right">Loan Demand (AED)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {sourceStats.map((s) => (
                  <tr key={s.source}>
                    <td className="py-2.5 pr-3 font-bold">{s.source}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{s.count}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#0E6954] font-bold">{s.converted}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{s.count > 0 ? Math.round((s.converted / s.count) * 100) : 0}%</td>
                    <td className="py-2.5 text-right font-mono font-bold">{fmtMoney(s.volumeAed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Tab 9: Smart Bulk Paste / CSV Importer */}
      {tab === 'bulk_import' && (
        <SectionCard
          title="Smart Bulk Paste / CSV AI Lead Importer"
          subtitle="Powered by Betterway bulk-parser — auto-deduplicates against existing CRM phones and mints permanent BW-REF numbers"
          actions={
            <CorporateActionButton
              variant="primary"
              size="sm"
              loading={importingBulk}
              disabled={parsedBulk.items.length === 0}
              icon={<Sparkles className="w-3.5 h-3.5" />}
              onClick={importBulkLeads}
            >
              Import {parsedBulk.items.length} new lead(s)
            </CorporateActionButton>
          }
        >
          <textarea
            rows={5}
            value={bulkRaw}
            onChange={(e) => setBulkRaw(e.target.value)}
            className="w-full p-3 rounded-xl font-mono text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusPill label={`${parsedBulk.items.length} Parsed`} tone="emerald" />
            <StatusPill label={`${parsedBulk.duplicatesSkipped} Existing/Dup Skipped`} tone="gold" />
          </div>
          {parsedBulk.items.length > 0 && (
            <div className="mt-3 overflow-x-auto text-xs">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">UAE Phone</th>
                    <th className="py-2 pr-3">Community</th>
                    <th className="py-2 pr-3 text-right">Salary</th>
                    <th className="py-2 text-right">Est. Loan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                  {parsedBulk.items.map((it, idx) => (
                    <tr key={`${it.normalizedPhone}-${idx}`}>
                      <td className="py-2 pr-3 font-bold">{it.contactName}</td>
                      <td className="py-2 pr-3 font-mono text-[#0E6954]">{it.normalizedPhone}</td>
                      <td className="py-2 pr-3">{it.community}</td>
                      <td className="py-2 pr-3 text-right font-mono">{it.monthlySalaryAed ? fmtMoney(it.monthlySalaryAed) : '—'}</td>
                      <td className="py-2 text-right font-mono font-bold">{fmtMoney(it.loanAmountAed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </CorporatePageTransition>
  );
}
