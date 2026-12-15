import React, { useEffect, useState } from 'react';
import { FileDown, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge } from '../../ui/kit';
import { FinanceExtras } from '../FinanceExtras';

export function CompliancePage() {
  const toast = useToast();
  const [dash, setDash] = useState<Record<string, unknown>>({});
  const [kycRows, setKycRows] = useState<Array<Record<string, unknown>>>([]);
  const [amlRows, setAmlRows] = useState<Array<Record<string, unknown>>>([]);
  const [clientName, setClientName] = useState('');
  const [riskLevel, setRiskLevel] = useState('LOW');

  async function load() {
    const [d, k, a] = await Promise.all([
      apiGet<Record<string, unknown>>('/api/compliance/dashboard').catch(() => null),
      apiGet<{ kyc?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/compliance/kyc').catch(() => null),
      apiGet<{ aml?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/compliance/aml').catch(() => null),
    ]);
    setDash(d || {});
    setKycRows(k?.kyc || k?.rows || []);
    setAmlRows(a?.aml || a?.rows || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function submitKyc(e: React.FormEvent) {
    e.preventDefault();
    if (!clientName.trim()) return;
    try {
      await apiPost('/api/compliance/kyc', { client_name: clientName.trim(), risk_rating: riskLevel, status: 'VERIFIED' });
      setClientName('');
      toast.success('KYC verification recorded');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="UAE Regulatory Shield" title="AML, KYC, GoAML & FTA Compliance" subtitle="Source-of-wealth screening, FIU GoAML XML generation & UAE Tax VAT-201 readiness." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="KYC Files Screened" value={Number(dash.kycCount ?? kycRows.length)} tone="emerald" icon={<ShieldCheck className="w-4 h-4" />} />
        <StatTile label="AML / STR Checks" value={Number(dash.amlCount ?? amlRows.length)} tone="amber" icon={<ShieldAlert className="w-4 h-4" />} />
        <StatTile label="GoAML Status" value="Ready" tone="navy" />
        <StatTile label="High Risk Flags" value={Number(dash.highRiskCount ?? 0)} tone="crimson" />
      </div>

      <SectionCard title="New Borrower KYC Screening">
        <form onSubmit={submitKyc} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input required value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Borrower Full Legal Name" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <select value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)} className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
            <option value="LOW">Low Risk (UAE Salaried)</option>
            <option value="MEDIUM">Medium Risk (Self-Employed / Offshore)</option>
            <option value="HIGH">High Risk (EDD Required)</option>
          </select>
          <ActionButton type="submit" variant="primary">Run & Log KYC Screening</ActionButton>
        </form>
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard title={`KYC Registry (${kycRows.length})`}>
          <div className="space-y-2 text-xs">
            {kycRows.map((k, i) => (
              <div key={String(k.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                <div>
                  <div className="font-bold">{String(k.client_name || 'Applicant')}</div>
                  <div className="text-[11px] opacity-75">Risk: {String(k.risk_rating || 'LOW')}</div>
                </div>
                <StatusBadge status={k.status || 'VERIFIED'} />
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard title={`AML Alerts & GoAML Exports (${amlRows.length})`}>
          <div className="space-y-2 text-xs">
            {amlRows.map((a, i) => (
              <div key={String(a.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                <div>
                  <div className="font-bold">{String(a.subject || a.client_name || `AML Case #${i + 1}`)}</div>
                  <div className="text-[11px] opacity-75">{String(a.reason || 'Source of funds check')}</div>
                </div>
                {Boolean(a.id) && (
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<FileDown className="w-3.5 h-3.5" />}
                    onClick={() => downloadAuthFile(`/api/compliance/aml/${encodeURIComponent(String(a.id))}/goaml-xml`, `goaml-${a.id}.xml`)}
                  >
                    GoAML XML
                  </ActionButton>
                )}
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      <FinanceExtras />
    </div>
  );
}
