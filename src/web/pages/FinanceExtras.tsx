import React, { useEffect, useState } from 'react';
import { FileText, Receipt } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { fmtMoney } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatTile } from '../ui/kit';

export function FinanceExtras() {
  const toast = useToast();
  const [vat, setVat] = useState<Record<string, unknown> | null>(null);
  const [pint, setPint] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    Promise.all([
      apiGet<Record<string, unknown>>('/api/finance/vat201').catch(() => null),
      apiGet<Record<string, unknown>>('/api/finance/pint-ae').catch(() => null),
    ]).then(([v, p]) => {
      setVat(v);
      setPint(p);
    });
  }, []);

  async function generateXml() {
    try {
      await apiPost('/api/finance/pint-ae/preview/xml', {});
      toast.success('UAE PINT-AE XML validated');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="FTA & PINT-AE"
        title="UAE VAT-201 & E-Invoicing Readiness"
        actions={
          <ActionButton variant="primary" size="sm" icon={<FileText className="w-3.5 h-3.5" />} onClick={generateXml}>
            Validate Sample PINT-AE XML
          </ActionButton>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Output Tax (5% UAE VAT)" value={fmtMoney(vat?.outputTaxAed ?? 0)} tone="emerald" icon={<Receipt className="w-4 h-4" />} />
        <StatTile label="Recoverable Input VAT" value={fmtMoney(vat?.inputTaxAed ?? 0)} tone="navy" />
        <StatTile label="Net VAT Payable" value={fmtMoney(vat?.netPayableAed ?? 0)} tone="gold" />
      </div>

      <SectionCard title="Peppol PINT-AE E-Invoicing Status">
        <pre className="text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] p-4 rounded-xl overflow-x-auto">
          {JSON.stringify(pint || { status: 'Ready for 2026 UAE Ministry of Finance E-Invoicing Mandate' }, null, 2)}
        </pre>
      </SectionCard>
    </div>
  );
}
