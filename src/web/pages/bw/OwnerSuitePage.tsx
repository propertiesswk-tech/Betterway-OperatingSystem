import React, { useCallback, useEffect, useState } from 'react';
import { Briefcase, Crown, Lock, Plus, ShieldCheck, Upload, Workflow } from 'lucide-react';
import { PIPELINE_STAGES } from '@shared/mortgage/workflow';
import { getOwnerSuiteTitle } from '@shared/bw-staff-access';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';
import { OwnerDecisionList } from '../../components/OwnerDecisionList';
import { fetchPendingDecisions, type OwnerDecisionItem } from '../../lib/ownerDecisions';

export function OwnerSuitePage() {
  const { user } = useMeta();
  const toast = useToast();
  const [tab, setTab] = useState<'privacy' | 'seals' | 'dossiers' | 'quorum' | 'playbook' | 'accounts' | 'bulk'>('privacy');
  const [privacyJobs, setPrivacyJobs] = useState<Array<Record<string, unknown>>>([]);
  const [approvals, setApprovals] = useState<Array<Record<string, unknown>>>([]);
  const [dossiers, setDossiers] = useState<Array<Record<string, unknown>>>([]);
  const [decisions, setDecisions] = useState<OwnerDecisionItem[]>([]);
  const [finance, setFinance] = useState<{ pnl?: Record<string, number>; cashflow?: Record<string, number> } | null>(null);
  const [vat, setVat] = useState<{ boxes?: Record<string, number> } | null>(null);
  const [commissions, setCommissions] = useState<Array<Record<string, unknown>>>([]);

  const [clientName, setClientName] = useState('');
  const [propertyLabel, setPropertyLabel] = useState('');
  const [privateToMeOnly, setPrivateToMeOnly] = useState(true);

  const [sealDocTitle, setSealDocTitle] = useState('');
  const [sealReason, setSealReason] = useState('Official DIFC / Bank Undertaking Sign-Off');

  const [dossierTitle, setDossierTitle] = useState('');
  const [dossierClient, setDossierClient] = useState('');
  const [chequeDossierId, setChequeDossierId] = useState('');
  const [chequeBank, setChequeBank] = useState('Emirates NBD');
  const [chequePayee, setChequePayee] = useState('');
  const [chequeAmount, setChequeAmount] = useState('1000000');

  const [bulkCsv, setBulkCsv] = useState('name,phone,community,estimated_price_aed\nRashid Al Nuaimi,+971504441234,Dubai Hills,3400000');
  const [bulkCount, setBulkCount] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    const [priv, sl, dos, dec, fin, vt, com] = await Promise.all([
      apiGet<{ jobs?: Array<Record<string, unknown>> }>('/api/privacy-fast-track').catch(() => null),
      apiGet<{ approvals?: Array<Record<string, unknown>> }>('/api/seal-approvals').catch(() => null),
      apiGet<{ dossiers?: Array<Record<string, unknown>> }>('/api/owner-suite/closing-dossiers').catch(() => null),
      fetchPendingDecisions().catch(() => null),
      apiGet<{ pnl?: Record<string, number>; cashflow?: Record<string, number> }>('/api/finance/statements').catch(() => null),
      apiGet<{ boxes?: Record<string, number> }>('/api/finance/vat201').catch(() => null),
      apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/agent_commissions?limit=30').catch(() => null),
    ]);
    if (priv?.jobs) setPrivacyJobs(priv.jobs);
    if (sl?.approvals) setApprovals(sl.approvals);
    if (dos?.dossiers) {
      setDossiers(dos.dossiers);
      if (dos.dossiers[0] && !chequeDossierId) setChequeDossierId(String(dos.dossiers[0].id));
    }
    if (dec?.decisions) setDecisions(dec.decisions);
    if (fin) setFinance(fin);
    if (vt) setVat(vt);
    if (com?.rows) setCommissions(com.rows);
  }, [chequeDossierId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function addPrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (!clientName.trim()) return;
    try {
      await apiPost('/api/privacy-fast-track', {
        client_name: clientName.trim(),
        property_label: propertyLabel.trim() || 'Private Dubai Acquisition',
        private: privateToMeOnly,
      });
      setClientName('');
      setPropertyLabel('');
      toast.success('VIP Privacy Fast-Track file opened');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function requestSeal(e: React.FormEvent) {
    e.preventDefault();
    if (!sealDocTitle.trim() || !sealReason.trim()) return;
    try {
      await apiPost('/api/seal-approvals', {
        document_title: sealDocTitle.trim(),
        reason: sealReason.trim(),
      });
      setSealDocTitle('');
      toast.success('Company seal request logged');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function createDossier(e: React.FormEvent) {
    e.preventDefault();
    if (!dossierTitle.trim() || !dossierClient.trim()) return;
    try {
      await apiPost('/api/owner-suite/closing-dossiers', {
        title: dossierTitle.trim(),
        client_name: dossierClient.trim(),
      });
      setDossierTitle('');
      setDossierClient('');
      toast.success('Closing dossier created');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function logDossierCheque(e: React.FormEvent) {
    e.preventDefault();
    if (!chequeDossierId || !chequePayee.trim()) return;
    try {
      await apiPost(`/api/owner-suite/closing-dossiers/${chequeDossierId}/cheques`, {
        bank_name: chequeBank,
        payee_name: chequePayee.trim(),
        amount_aed: Number(chequeAmount) || 0,
        cheque_no: `CHQ-${Date.now().toString().slice(-5)}`,
        purpose: 'Bank Disbursal Cheque',
      });
      setChequePayee('');
      toast.success("Manager's cheque logged to dossier");
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function runBulkImport(e: React.FormEvent) {
    e.preventDefault();
    const lines = bulkCsv.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return;
    const headers = lines[0]!.split(',').map((h) => h.trim());
    let imported = 0;
    for (const line of lines.slice(1)) {
      const vals = line.split(',').map((v) => v.trim());
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = vals[i] || '';
      });
      if (!row.name) continue;
      await apiPost('/api/e/leads', {
        name: row.name,
        phone: row.phone || '+971500000000',
        community: row.community || 'Dubai',
        status: 'New',
      }).catch(() => undefined);
      imported++;
    }
    setBulkCount(imported);
    toast.success(`Imported ${imported} lead record(s) from CSV`);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Co-Owner Executive Vault"
        title={getOwnerSuiteTitle(user)}
        subtitle="VIP Privacy Fast-Track deals, Official Company Seal registry, Closing Cheque Dossiers, Combined P&L/VAT, 12-Step Playbook & Dual Quorum."
        badge={<Crown className="w-5 h-5 text-[#D7B158]" />}
      />

      <TabsBar
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'privacy', label: 'Privacy Fast-Track', count: privacyJobs.length },
          { id: 'seals', label: 'Company Seals', count: approvals.length },
          { id: 'dossiers', label: 'Closing Dossiers & Cheques', count: dossiers.length },
          { id: 'quorum', label: '2-of-2 Quorum', count: decisions.length },
          { id: 'playbook', label: '12-Step Playbook' },
          { id: 'accounts', label: 'Accounts, VAT & Commissions' },
          { id: 'bulk', label: 'Bulk CSV Intake' },
        ]}
      />

      {tab === 'privacy' && (
        <SectionCard title="Confidential HNW Privacy Fast-Track" subtitle="Restricted visibility cases known solely to Co-Owners">
          <form onSubmit={addPrivacy} className="space-y-3 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="VIP Client Name / Codename"
                className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                required
                value={propertyLabel}
                onChange={(e) => setPropertyLabel(e.target.value)}
                placeholder="Property / Emirate"
                className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <ActionButton type="submit" variant="primary" icon={<Lock className="w-3.5 h-3.5" />}>
                Create Private File
              </ActionButton>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={privateToMeOnly}
                onChange={(e) => setPrivateToMeOnly(e.target.checked)}
                className="accent-[#0E6954]"
              />
              <span>Private to me only (hidden even from co-owner until shared)</span>
            </label>
          </form>
          <div className="space-y-2 text-xs">
            {privacyJobs.map((p, i) => (
              <div key={String(p.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div>
                  <div className="font-bold">
                    {String(p.ref_code || '')} — {String(p.client_name || 'Private File')}
                  </div>
                  <div className="text-[11px] opacity-75">
                    {String(p.property_label || 'Confidential')}
                    {p.private_to_owner_id ? ' • Strict Solo Owner Vault' : ''}
                  </div>
                </div>
                <StatusBadge status={p.stage_12 || 'ACTIVE'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'seals' && (
        <SectionCard title="Official Corporate Seal Registry" subtitle="Track Betterway corporate stamp issuances across bank undertakings">
          <form onSubmit={requestSeal} className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-4">
            <input
              required
              value={sealDocTitle}
              onChange={(e) => setSealDocTitle(e.target.value)}
              placeholder="Document Title requiring Company Seal…"
              className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <input
              required
              value={sealReason}
              onChange={(e) => setSealReason(e.target.value)}
              placeholder="Purpose / Recipient Bank"
              className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <ActionButton type="submit" variant="gold" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
              Request Official Seal
            </ActionButton>
          </form>
          <div className="space-y-2 text-xs">
            {approvals.map((s, i) => (
              <div key={String(s.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div>
                  <div className="font-bold">{String(s.document_title || 'Seal Request')}</div>
                  <div className="text-[11px] opacity-70">
                    {String(s.reason || '')} • {fmtDateTime(s.created_at)}
                  </div>
                </div>
                <StatusBadge status={s.status || 'Pending'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'dossiers' && (
        <div className="space-y-4">
          <SectionCard title="Trustee & Manager's Cheque Closing Dossiers">
            <form onSubmit={createDossier} className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-4">
              <input
                required
                value={dossierTitle}
                onChange={(e) => setDossierTitle(e.target.value)}
                placeholder="Dossier Title (e.g. Palm Villa DLD Transfer)"
                className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                required
                value={dossierClient}
                onChange={(e) => setDossierClient(e.target.value)}
                placeholder="Borrower / Client Name"
                className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                Open Dossier
              </ActionButton>
            </form>
            <div className="space-y-2 text-xs">
              {dossiers.map((d, i) => (
                <div key={String(d.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Briefcase className="w-4 h-4 text-[#0E6954]" />
                    <div>
                      <div className="font-bold">
                        {String(d.dossier_no || '')} — {String(d.title || 'Dossier')}
                      </div>
                      <div className="text-[11px] opacity-75">Client: {String(d.client_name || 'N/A')}</div>
                    </div>
                  </div>
                  <StatusBadge status={d.track || 'OPEN'} />
                </div>
              ))}
            </div>
          </SectionCard>

          {dossiers.length > 0 && (
            <SectionCard title="Log Manager's Cheque to Dossier">
              <form onSubmit={logDossierCheque} className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
                <select value={chequeDossierId} onChange={(e) => setChequeDossierId(e.target.value)} className="h-9 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border">
                  {dossiers.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {String(d.dossier_no || d.title)}
                    </option>
                  ))}
                </select>
                <input value={chequeBank} onChange={(e) => setChequeBank(e.target.value)} placeholder="Issuing Bank" className="h-9 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border" />
                <input required value={chequePayee} onChange={(e) => setChequePayee(e.target.value)} placeholder="Exact Payee Name" className="h-9 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border" />
                <input type="number" value={chequeAmount} onChange={(e) => setChequeAmount(e.target.value)} placeholder="Amount AED" className="h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" />
                <ActionButton type="submit" variant="gold" size="sm">
                  Add Cheque
                </ActionButton>
              </form>
            </SectionCard>
          )}
        </div>
      )}

      {tab === 'quorum' && (
        <SectionCard title="Pending Dual Co-Owner Quorum Items">
          <OwnerDecisionList decisions={decisions} onDecided={loadAll} />
        </SectionCard>
      )}

      {tab === 'playbook' && (
        <SectionCard title="12-Step Sovereign Mortgage Closing Playbook" actions={<Workflow className="w-4 h-4 text-[#0E6954]" />}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {PIPELINE_STAGES.map((st) => (
              <div key={st.code} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1">
                <div className="font-bold text-[#0E6954]">{st.shortLabel}</div>
                <div className="text-[11px] font-semibold">Desk: {st.ownerDesk}</div>
                <div className="text-[11px] opacity-80">{st.requiredEvidence}</div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {tab === 'accounts' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <StatTile label="Revenue (Pre-VAT)" value={fmtMoney(finance?.pnl?.revenuePreVatAed ?? 0)} tone="emerald" />
            <StatTile label="Operating Costs" value={fmtMoney(finance?.pnl?.operatingCostsPreVatAed ?? 0)} tone="navy" />
            <StatTile label="Net Cashflow" value={fmtMoney(finance?.cashflow?.netCashflowAed ?? 0)} tone="gold" />
            <StatTile label="Net FTA VAT Due" value={fmtMoney(vat?.boxes?.box14_netVatPayableAed ?? 0)} tone="amber" />
          </div>
          <SectionCard title={`Recent Advisor Commissions (${commissions.length})`}>
            <div className="space-y-2 text-xs">
              {commissions.map((c, i) => (
                <div key={String(c.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
                  <span className="font-bold">{String(c.commission_no || `COM-${c.id}`)}</span>
                  <span className="font-mono">{fmtMoney(Number(c.commission_amount_aed || 0))}</span>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'bulk' && (
        <SectionCard title="Bulk CSV Borrower / Lead Intake" actions={<Upload className="w-4 h-4 text-[#0E6954]" />}>
          <form onSubmit={runBulkImport} className="space-y-3 text-xs">
            <textarea
              rows={6}
              value={bulkCsv}
              onChange={(e) => setBulkCsv(e.target.value)}
              className="w-full p-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="flex items-center justify-between">
              <span className="opacity-75">
                {bulkCount !== null ? `Last batch imported ${bulkCount} record(s).` : 'Columns: name, phone, community, estimated_price_aed'}
              </span>
              <ActionButton type="submit" variant="primary" size="sm">
                Import CSV Rows into Leads
              </ActionButton>
            </div>
          </form>
        </SectionCard>
      )}
    </div>
  );
}
