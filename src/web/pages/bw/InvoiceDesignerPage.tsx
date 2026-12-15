import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiGet, apiPut } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { BW_COMPANY_ADDRESS, BW_COMPANY_NAME, BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function InvoiceDesignerPage() {
  const toast = useToast();
  const [companyTrn, setCompanyTrn] = useState('104000000000003');
  const [bankName, setBankName] = useState('Emirates NBD');
  const [iban, setIban] = useState('AE000260001010000000001');
  const [swift, setSwift] = useState('EBILAEAD');
  const [footerNote, setFooterNote] = useState('Thank you for partnering with Betterway Mortgage Broker Est.');

  useEffect(() => {
    apiGet<{
      companyTrn?: string;
      bankName?: string;
      iban?: string;
      swift?: string;
      footerNote?: string;
    }>('/api/finance/invoice-designer')
      .then((res) => {
        if (res?.companyTrn) setCompanyTrn(res.companyTrn);
        if (res?.bankName) setBankName(res.bankName);
        if (res?.iban) setIban(res.iban);
        if (res?.swift) setSwift(res.swift);
        if (res?.footerNote) setFooterNote(res.footerNote);
      })
      .catch(() => undefined);
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPut('/api/finance/invoice-designer', { companyTrn, bankName, iban, swift, footerNote });
      toast.success('Invoice branding & FTA TRN saved');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="FTA Tax Invoicing" title="Invoice Designer" subtitle="Configure corporate TRN, bank settlement IBAN, SWIFT & DIFC footer for bank commission invoices." />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Billing Configuration">
          <form onSubmit={save} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">UAE VAT TRN</label>
              <input value={companyTrn} onChange={(e) => setCompanyTrn(e.target.value)} className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Settlement Bank</label>
                <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">SWIFT Code</label>
                <input value={swift} onChange={(e) => setSwift(e.target.value)} className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Settlement Corporate IBAN</label>
              <input value={iban} onChange={(e) => setIban(e.target.value)} className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Invoice Footer Note</label>
              <textarea rows={3} value={footerNote} onChange={(e) => setFooterNote(e.target.value)} className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <ActionButton type="submit" variant="primary" icon={<Save className="w-3.5 h-3.5" />}>
              Save Layout
            </ActionButton>
          </form>
        </SectionCard>
        <SectionCard title="Live Tax Invoice Header Preview">
          <div className="p-5 rounded-xl bg-white text-[#070E1A] border border-slate-200 space-y-2 text-xs">
            <div className="text-base font-bold">{BW_COMPANY_NAME}</div>
            <div className="text-slate-600">DET {BW_DET_LICENCE} • DUL {BW_DUL_NUMBER}</div>
            <div className="text-slate-600">{BW_COMPANY_ADDRESS}</div>
            <div className="pt-2 border-t border-slate-200 font-mono">TRN: {companyTrn}</div>
            <div className="font-mono">{bankName} • SWIFT: {swift}</div>
            <div className="font-mono">IBAN: {iban}</div>
            <div className="pt-2 text-slate-600 italic">{footerNote}</div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
