import React, { useEffect, useState } from 'react';
import { FileDown, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';
import { RefSelect } from '../../components/RefSelect';
import { KYC_CHECK_TYPES } from '../../../shared/entities/compliance';
import { FinanceExtras } from '../FinanceExtras';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

export function CompliancePage() {
  const toast = useToast();
  const [metrics, setMetrics] = useState<{ kycPending?: number; kycFlagged?: number; amlOpen?: number; openCases?: number }>({});
  const [kycRows, setKycRows] = useState<Array<Record<string, unknown>>>([]);
  const [amlRows, setAmlRows] = useState<Array<Record<string, unknown>>>([]);
  const [partyId, setPartyId] = useState('');
  const [checkType, setCheckType] = useState(KYC_CHECK_TYPES[0]);
  const [result, setResult] = useState('Pending');
  const [evidence, setEvidence] = useState('');

  async function load() {
    const [d, k, a] = await Promise.all([
      apiGet<{ metrics?: typeof metrics }>('/api/compliance/dashboard').catch(() => null),
      apiGet<{ checks?: Array<Record<string, unknown>> }>('/api/compliance/kyc').catch(() => null),
      apiGet<{ reports?: Array<Record<string, unknown>> }>('/api/compliance/aml').catch(() => null),
    ]);
    if (d?.metrics) setMetrics(d.metrics);
    setKycRows(Array.isArray(k?.checks) ? k.checks : []);
    setAmlRows(Array.isArray(a?.reports) ? a.reports : []);
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['kyc_checks', 'aml_reports', 'compliance', 'compliance_cases']);

  async function submitKyc(e: React.FormEvent) {
    e.preventDefault();
    if (!partyId) {
      toast.error('Choose the client');
      return;
    }
    try {
      await apiPost('/api/compliance/kyc', { party_id: Number(partyId), check_type: checkType, result, evidence_ref: evidence.trim() });
      setEvidence('');
      toast.success('Check recorded');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  const kycRowsPage = usePaged(kycRows);
  const amlRowsPage = usePaged(amlRows);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Accounts & Compliance" title="Client Checks (KYC / AML)" subtitle="Client identity checks, suspicious activity reports, VAT and e-invoicing. Never tell a client that a report was made or considered." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Client checks (waiting)" value={`${kycRows.length} (${metrics.kycPending ?? 0})`} tone="emerald" icon={<ShieldCheck className="w-4 h-4" />} />
        <StatTile label="Reports to file" value={metrics.amlOpen ?? amlRows.length} tone="amber" icon={<ShieldAlert className="w-4 h-4" />} />
        <StatTile label="Open cases" value={metrics.openCases ?? 0} tone="navy" />
        <StatTile label="Checks failed" value={metrics.kycFlagged ?? 0} tone="crimson" />
      </div>

      <SectionCard title="Check a client">
        <form onSubmit={submitKyc} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <RefSelect entity="parties" value={partyId} onChange={setPartyId} placeholder="Client" />
          <select aria-label="Check" value={checkType} onChange={(e) => setCheckType(e.target.value)} className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
            {KYC_CHECK_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select aria-label="Result" value={result} onChange={(e) => setResult(e.target.value)} className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
            {['Pending', 'Pass', 'Fail', 'Not applicable'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <input aria-label="Evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Document or evidence number" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary">
            Save check
          </ActionButton>
        </form>
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard title={`Client checks (${kycRows.length})`}>
          <div className="space-y-2 text-xs">
            {kycRowsPage.rows.map((k, i) => (
              <div key={String(k.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                <div>
                  <div className="font-bold">{String(k.party_name || 'Client')}</div>
                  <div className="text-[11px] opacity-75">{String(k.check_type || '')}</div>
                </div>
                <StatusBadge status={k.result || 'Pending'} />
              </div>
            ))}
          </div>
          {kycRowsPage.pager}
        </SectionCard>

        <SectionCard title={`Reports to the Financial Intelligence Unit (${amlRows.length})`}>
          <div className="space-y-2 text-xs">
            {amlRowsPage.rows.map((a, i) => (
              <div key={String(a.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                <div>
                  <div className="font-bold">{[a.report_no, a.party_name].filter(Boolean).map(String).join(', ') || `Report ${i + 1}`}</div>
                  <div className="text-[11px] opacity-75">{[a.report_type, a.reason, a.status].filter(Boolean).map(String).join(' · ')}</div>
                </div>
                {Boolean(a.id) && (
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<FileDown className="w-3.5 h-3.5" />}
                    onClick={() => void downloadAuthFile(`/api/compliance/aml/${encodeURIComponent(String(a.id))}/goaml-xml`, `goaml-draft-${a.id}.xml`).catch((err) => toast.error(err))}
                  >
                    Draft for goAML
                  </ActionButton>
                )}
              </div>
            ))}
          </div>
          {amlRowsPage.pager}
        </SectionCard>
      </div>

      <FinanceExtras />
    </div>
  );
}
