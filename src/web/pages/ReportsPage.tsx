import React, { useEffect, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { apiGet, downloadAuthFile } from '../lib/api';
import { fmtCompactMoney } from '../lib/format';
import { ActionButton, PageHeader, SectionCard, StatTile } from '../ui/kit';

export function ReportsPage() {
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    apiGet<Record<string, unknown>>('/api/bw-ops/dashboard')
      .then(setSummary)
      .catch(() => undefined);
  }, []);

  const kpis = (summary?.kpis as Record<string, number> | undefined) || {};

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Executive Reporting"
        title="MIS Reports & Regulatory Exports"
        subtitle="Download live Excel workbooks, FTA VAT-201 summaries & case login audit tables."
        actions={
          <ActionButton
            variant="primary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={() => downloadAuthFile('/api/utilities/master-backup-excel', 'Betterway-MIS-Report.xlsx')}
          >
            Download Master MIS Excel
          </ActionButton>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Active Pipeline Value" value={fmtCompactMoney(kpis.pipelineVolumeAed ?? 0)} tone="emerald" icon={<BarChart3 className="w-4 h-4" />} />
        <StatTile label="Disbursed YTD" value={fmtCompactMoney(kpis.disbursedVolumeAed ?? 0)} tone="gold" />
        <StatTile label="Collected Brokerage Fees" value={fmtCompactMoney(kpis.collectedMonthAed ?? 0)} tone="navy" />
      </div>

      <SectionCard title="One-Click CSV Exports">
        <div className="flex flex-wrap gap-2">
          {['mortgage_cases', 'leads', 'bank_submissions', 'agent_commissions', 'invoices', 'payments'].map((entity) => (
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
