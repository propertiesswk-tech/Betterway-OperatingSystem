import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Landmark, Receipt } from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../lib/api';
import { fmtMoney } from '../lib/format';
import { useMeta } from '../lib/meta';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge } from '../ui/kit';

export function FinanceExtras() {
  const toast = useToast();
  const { hasPerm } = useMeta();
  const mayVat = hasPerm('finance.vat201_consolidated');
  const [vat, setVat] = useState<{ boxes?: Record<string, number>; trn?: string } | null>(null);
  const [pint, setPint] = useState<{ readiness?: { message?: string; level?: string; providerName?: string }; invoices?: Array<{ id: number; invoice_no: string; total: number; status: string }> } | null>(null);

  useEffect(() => {
    Promise.all([
      mayVat ? apiGet<typeof vat>('/api/finance/vat201').catch(() => null) : null,
      apiGet<typeof pint>('/api/finance/pint-ae').catch(() => null),
    ]).then(([v, p]) => {
      if (v) setVat(v);
      if (p) setPint(p);
    });
  }, [mayVat]);

  async function downloadInvoiceXml(invoiceId: number, invoiceNo: string) {
    try {
      await downloadAuthPostFile(`/api/finance/pint-ae/${invoiceId}/xml`, {}, `${invoiceNo}.xml`);
      toast.success(`E-invoice file for ${invoiceNo} downloaded`);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Accounts & Compliance"
        title="VAT Return & E-Invoicing"
        subtitle={vat?.trn ? `Tax Registration Number (TRN): ${vat.trn}` : 'Add the company Tax Registration Number under Invoice Designer.'}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Output Tax (5% UAE VAT)" value={fmtMoney(vat?.boxes?.box1_outputVat5PctAed ?? 0)} tone="emerald" icon={<Receipt className="w-4 h-4" />} />
        <StatTile label="Recoverable Input VAT" value={fmtMoney(vat?.boxes?.box9_recoverableInputVatAed ?? 0)} tone="navy" />
        <StatTile label="Net VAT Payable" value={fmtMoney(vat?.boxes?.box14_netVatPayableAed ?? 0)} tone="gold" />
      </div>

      <SectionCard title="E-invoicing" actions={<FileText className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap justify-between items-center gap-2">
            <div>
              <div className="font-bold">UAE e-invoicing rule</div>
              <div className="opacity-75">{pint?.readiness?.message || 'Loading the dates…'}</div>
              <div className="opacity-75 mt-1">
                The files below are drafts for your accredited provider. A file is a legal e-invoice only after the provider has sent it.
              </div>
            </div>
            <StatusBadge status={pint?.readiness?.providerName ? 'ACTIVE' : 'PENDING'} label={pint?.readiness?.providerName ? 'Provider appointed' : 'No provider yet'} />
          </div>
          {(pint?.invoices || []).slice(0, 6).map((inv) => (
            <div key={inv.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
              <div>
                <div className="font-bold">{inv.invoice_no}</div>
                <div className="text-[11px] font-mono">{fmtMoney(Number(inv.total || 0) / 100)}</div>
              </div>
              <ActionButton variant="secondary" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={() => downloadInvoiceXml(inv.id, inv.invoice_no)}>
                E-invoice draft
              </ActionButton>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

export function BankImportPage() {
  const toast = useToast();
  const [csv, setCsv] = useState('');
  const [imported, setImported] = useState<number | null>(null);

  async function importCsv(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ imported?: number }>('/api/finance/bank-import', { csv });
      setImported(res?.imported ?? 0);
      toast.success(`Imported ${res?.imported ?? 0} bank statement row(s)`);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Accounts & Compliance" title="Bank Statement Matching" subtitle="Upload the bank statement file and match each line to a receipt or a payment." />
      <SectionCard title="Upload the bank statement" actions={<FileSpreadsheet className="w-4 h-4 text-[#0E6954]" />}>
        <form onSubmit={importCsv} className="space-y-3 text-xs">
          <textarea
            rows={7}
            required
            value={csv}
            placeholder={'date,description,amount\n2026-12-01,Commission received,18500\n2026-12-03,Electricity bill,-1250'}
            onChange={(e) => setCsv(e.target.value)}
            className="w-full p-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <div className="flex items-center justify-between">
            <span className="opacity-75">
              {imported !== null ? `Last import added ${imported} transaction(s).` : 'Columns: date,description,amount'}
            </span>
            <ActionButton type="submit" variant="primary" size="sm">
              Upload the statement
            </ActionButton>
          </div>
        </form>
      </SectionCard>
    </div>
  );
}

export function YearEndPage() {
  const [fin, setFin] = useState<{ pnl?: Record<string, number>; cashflow?: Record<string, number>; invoicesTotalAed?: number; billsTotalAed?: number; expensesTotalAed?: number } | null>(null);

  useEffect(() => {
    apiGet<typeof fin>('/api/finance/statements').then(setFin).catch(() => undefined);
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Accounts & Compliance" title="Profit & Loss and VAT" subtitle="What the company earned and spent, the money that moved, and closing the year." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile label="Income before VAT" value={fmtMoney(fin?.pnl?.revenuePreVatAed ?? 0)} tone="emerald" icon={<Landmark className="w-4 h-4" />} />
        <StatTile label="Costs" value={fmtMoney(fin?.pnl?.operatingCostsPreVatAed ?? 0)} tone="navy" />
        <StatTile label="Net Profit" value={fmtMoney(fin?.pnl?.netProfitAed ?? 0)} tone="gold" />
        <StatTile label="Money in minus money out" value={fmtMoney(fin?.cashflow?.netCashflowAed ?? 0)} tone="emerald" />
      </div>
      <FinanceExtras />
    </div>
  );
}
