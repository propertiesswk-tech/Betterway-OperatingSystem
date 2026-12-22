import React, { useEffect, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { apiGet, downloadAuthFile } from '../lib/api';
import { fmtCompactMoney } from '../lib/format';
import { useMeta } from '../lib/meta';
import { ActionButton, PageHeader, SectionCard, StatTile } from '../ui/kit';

export function ReportsPage() {
  const { hasPerm, entities } = useMeta();
  const seesFinance = hasPerm('finance.statements_view');
  const [dash, setDash] = useState<{
    totalCases?: number;
    activeCaseLogins?: number;
    pendingFol?: number;
    pendingNoc?: number;
    stages?: Record<string, { count: number; loanVolumeAed: number }>;
  } | null>(null);
  const [fin, setFin] = useState<{
    pnl?: { revenuePreVatAed?: number; netProfitAed?: number };
    cashflow?: { collectedAed?: number };
  } | null>(null);

  useEffect(() => {
    apiGet<typeof dash>('/api/bw-ops/dashboard').then(setDash).catch(() => undefined);
    if (seesFinance) apiGet<typeof fin>('/api/finance/statements').then(setFin).catch(() => undefined);
  }, [seesFinance]);

  const totalPipelineVolume = Object.values(dash?.stages || {}).reduce(
    (sum, s) => sum + Number(s?.loanVolumeAed || 0),
    0,
  );
  const disbursedVolume = dash?.stages?.['10_DISBURSAL']?.loanVolumeAed || 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Executive Reporting"
        title="MIS Reports & Regulatory Exports"
        subtitle="Download live Excel workbooks, FTA VAT-201 summaries & case login audit tables."
        actions={hasPerm(['tools.master_backup_export', 'mortgage.proposal_generate']) && (
          <ActionButton
            variant="primary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={() => downloadAuthFile('/api/utilities/master-backup-excel', 'Betterway-MIS-Report.xlsx')}
          >
            Download Master MIS Excel
          </ActionButton>
        )}
      />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <StatTile label="Active Pipeline Volume" value={fmtCompactMoney(totalPipelineVolume)} tone="emerald" icon={<BarChart3 className="w-4 h-4" />} />
        <StatTile label="Disbursed Loan Volume" value={fmtCompactMoney(disbursedVolume)} tone="gold" />
        <StatTile label="Active Cases / Logins" value={`${dash?.totalCases ?? 0} / ${dash?.activeCaseLogins ?? 0}`} tone="navy" />
        {seesFinance && <StatTile label="Collected Revenue" value={fmtCompactMoney(fin?.cashflow?.collectedAed ?? fin?.pnl?.revenuePreVatAed ?? 0)} tone="emerald" />}
      </div>

      <SectionCard title="One-Click CSV Exports">
        <div className="flex flex-wrap gap-2">
          {['mortgage_cases', 'leads', 'bank_submissions', 'agent_commissions', 'invoices', 'payments'].filter((entity) => entities[entity]?.rights?.export).map((entity) => (
            <ActionButton
              key={entity}
              variant="secondary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile(`/api/e/${entity}/export.csv`, `${entity}.csv`)}
            >
              Export {entity.replace(/_/g, ' ')} CSV
            </ActionButton>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
