import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Plus, ReceiptText, Save, Settings2, Trash2 } from 'lucide-react';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_NAME,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '@shared/corporate-footer';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  DocumentPreviewStudio,
  type StudioDocumentPayload,
} from '../../components/studio/DocumentPreviewStudio';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

type InvoiceDocType =
  | 'Tax Invoice'
  | 'Proforma Invoice'
  | 'Bank DSA Tax Invoice'
  | 'Credit Note';

const DOC_TYPE_META: Record<InvoiceDocType, { labelEn: string; labelAr: string; badge: string }> = {
  'Tax Invoice': { labelEn: 'Tax Invoice (5% VAT)', labelAr: 'فاتورة ضريبية', badge: 'TAX INVOICE' },
  'Proforma Invoice': { labelEn: 'Proforma Invoice', labelAr: 'فاتورة مبدئية', badge: 'PROFORMA' },
  'Bank DSA Tax Invoice': { labelEn: 'Bank Commission Claim', labelAr: 'مطالبة عمولة مصرفية', badge: 'BANK DSA CLAIM' },
  'Credit Note': { labelEn: 'Tax Credit Note', labelAr: 'إشعار دائن ضريبي', badge: 'CREDIT NOTE' },
};

interface InvoiceLineItem {
  id: string;
  descriptionEn: string;
  descriptionAr: string;
  qty: number;
  unitPrice: number;
  vatApplicable: boolean;
}

interface SavedInvoice {
  id: number;
  invoice_no: string;
  permanent_ref?: string;
  doc_type: string;
  bill_to_company: string;
  invoice_date: string;
  subtotal_aed: number;
  vat_total_aed: number;
  total_aed_num: number;
  status: string;
}

interface RefOption {
  ref: string;
  clientName: string;
  bankName: string;
  loanAmountAed: number;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function chunkToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${chunkToWords(n % 100)}` : ''}`;
}

/** Converts AED amount into formal corporate banking words: "Dirhams ... Only". */
export function aedAmountInWords(amount: number): string {
  const safe = Math.max(0, Math.round(amount * 100) / 100);
  const whole = Math.floor(safe);
  const fils = Math.round((safe - whole) * 100);

  if (whole === 0 && fils === 0) return 'UAE Dirhams Zero Only';

  const scales = ['', 'Thousand', 'Million', 'Billion'];
  let n = whole;
  let scaleIdx = 0;
  const parts: string[] = [];
  while (n > 0 && scaleIdx < scales.length) {
    const chunk = n % 1000;
    if (chunk > 0) {
      parts.unshift(`${chunkToWords(chunk)}${scales[scaleIdx] ? ` ${scales[scaleIdx]}` : ''}`);
    }
    n = Math.floor(n / 1000);
    scaleIdx += 1;
  }
  const wholeText = parts.join(' ') || 'Zero';
  const filsText = fils > 0 ? ` and ${chunkToWords(fils)} Fils` : '';
  return `UAE Dirhams ${wholeText}${filsText} Only`;
}

export function InvoiceDesignerPage() {
  const toast = useToast();
  const { user } = useMeta();

  // Corporate FTA Billing Config (persisted)
  const [companyTrn, setCompanyTrn] = useState('');
  const [bankName, setBankName] = useState('');
  const [iban, setIban] = useState('');
  const [swift, setSwift] = useState('');
  const [footerNote, setFooterNote] = useState('Please remit in AED quoting the Invoice Number & Permanent BW-REF. Betterway Mortgage Broker L.L.C.');
  const [showConfig, setShowConfig] = useState(false);

  // Invoice Composer State
  const [docType, setDocType] = useState<InvoiceDocType>('Bank DSA Tax Invoice');
  const [invoiceNo, setInvoiceNo] = useState(`BW-INV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`);
  const [permanentRef, setPermanentRef] = useState(`BW-REF-${new Date().getFullYear()}-000101`);
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const [billToCompany, setBillToCompany] = useState('Emirates NBD — Mortgage DSA Settlements Desk');
  const [billToContact, setBillToContact] = useState('DSA Operations Manager');
  const [billToTrn, setBillToTrn] = useState('100049682100003');
  const [billToAddress, setBillToAddress] = useState('Baniyas Road, Deira, Dubai, UAE');
  const [lines, setLines] = useState<InvoiceLineItem[]>([
    {
      id: 'ln-1',
      descriptionEn: 'Mortgage Origination DSA Commission (0.85% on Disbursed Facility)',
      descriptionAr: 'عمولة وساطة رهن عقاري على التمويل المصروف',
      qty: 1,
      unitPrice: 21250,
      vatApplicable: true,
    },
  ]);

  const [savedInvoices, setSavedInvoices] = useState<SavedInvoice[]>([]);
  const [refOptions, setRefOptions] = useState<RefOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  function loadInvoices() {
    apiGet<{ invoices?: SavedInvoice[] }>('/api/finance/custom-invoices')
      .then((res) => setSavedInvoices(Array.isArray(res?.invoices) ? res.invoices : []))
      .catch(() => undefined);
  }

  async function loadAll() {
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

    loadInvoices();

    apiGet<{ caseLogins?: RefOption[]; leads?: RefOption[] }>('/api/studio/autofill-sources')
      .then((res) => setRefOptions([...(res?.caseLogins || []), ...(res?.leads || [])]))
      .catch(() => undefined);
  }

  useEffect(() => {
    loadAll();
  }, []);
  useLiveReload(loadInvoices, ['finance', 'office']);

  const totals = useMemo(() => {
    let subtotal = 0;
    let vatTotal = 0;
    for (const l of lines) {
      const lineSub = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
      subtotal += lineSub;
      if (l.vatApplicable) vatTotal += lineSub * 0.05;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    vatTotal = Math.round(vatTotal * 100) / 100;
    const grandTotal = Math.round((subtotal + vatTotal) * 100) / 100;
    return { subtotal, vatTotal, grandTotal, words: aedAmountInWords(grandTotal) };
  }, [lines]);

  function addLine() {
    setLines((prev) => [
      ...prev,
      {
        id: `ln-${Date.now()}`,
        descriptionEn: 'Advisory / Valuation Coordination Service',
        descriptionAr: 'خدمات تنسيق التقييم والتمويل العقاري',
        qty: 1,
        unitPrice: 0,
        vatApplicable: true,
      },
    ]);
  }

  function updateLine(id: string, patch: Partial<InvoiceLineItem>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function removeLine(id: string) {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  }

  async function saveCorporateConfig(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPut('/api/finance/invoice-designer', { companyTrn, bankName, iban, swift, footerNote });
      toast.success('Corporate FTA TRN & settlement IBAN saved');
    } catch (err) {
      toast.error(err);
    }
  }

  async function saveToLedger() {
    if (!billToCompany.trim()) {
      toast.error('Enter the recipient bank or client company');
      return;
    }
    if (docType !== 'Proforma Invoice' && !/^\d{15}$/.test(companyTrn.replace(/\s+/g, ''))) {
      toast.error('Add the company tax number (TRN, 15 digits) first. A tax invoice is not valid without it.');
      setShowConfig(true);
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<{ invoice?: SavedInvoice }>('/api/finance/custom-invoices', {
        doc_type: docType,
        permanent_ref: permanentRef,
        invoice_date: invoiceDate,
        due_date: dueDate,
        bill_to_company: billToCompany.trim(),
        bill_to_contact: billToContact.trim(),
        bill_to_trn: billToTrn.trim(),
        bill_to_address: billToAddress.trim(),
        lines,
        amountInWords: totals.words,
        companyTrn,
        bankName,
        iban,
        swift,
        notes: footerNote,
      });
      if (res?.invoice?.invoice_no) setInvoiceNo(res.invoice.invoice_no);
      toast.success('Bilingual invoice saved to Invoices Ledger');
      loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  const studioPayload = useMemo<StudioDocumentPayload>(() => {
    const meta = DOC_TYPE_META[docType];
    return {
      title: `${meta.labelEn} / ${meta.labelAr}`,
      docCategory: `${meta.badge} · UAE FTA 5% VAT`,
      referenceCode: `${invoiceNo} · ${permanentRef}`,
      issueDate: invoiceDate,
      clientName: billToCompany,
      advisorName: user?.name || 'Betterway Finance Desk',
      advisorEmail: user?.email || 'accounts@betterwaymortgages.ae',
      executiveSummary: `Supplier TRN: ${companyTrn} | Recipient TRN: ${billToTrn || 'N/A'} | Due Date: ${dueDate} | Amount in Words: ${totals.words}`,
      metrics: [
        { label: 'Subtotal / المجموع الفرعي', value: fmtMoney(totals.subtotal) },
        { label: 'VAT 5% / ضريبة القيمة المضافة', value: fmtMoney(totals.vatTotal) },
        { label: 'Grand Total / الإجمالي', value: fmtMoney(totals.grandTotal) },
      ],
      sections: [
        {
          id: 'parties',
          title: 'Bill To & Regulatory Header / بيانات العميل والضريبة',
          type: 'kv',
          kv: [
            { label: 'Supplier / المورد', value: `${BW_COMPANY_NAME} (DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER})` },
            { label: 'Supplier UAE TRN / الرقم الضريبي', value: companyTrn },
            { label: 'Bill To / فاتورة إلى', value: `${billToCompany}${billToContact ? ` (Attn: ${billToContact})` : ''}` },
            { label: 'Recipient TRN / الرقم الضريبي للمستلم', value: billToTrn || 'N/A' },
            { label: 'Permanent Case Ref / المرجع الدائم', value: permanentRef },
            { label: 'Invoice Date / Due Date', value: `${invoiceDate} / ${dueDate}` },
          ],
        },
        {
          id: 'items',
          title: 'Taxable Line Items / بنود الفاتورة',
          type: 'table',
          headers: ['Description (EN / AR)', 'Qty', 'Unit AED', 'VAT 5%', 'Line Total AED'],
          rows: lines.map((l) => {
            const sub = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
            const vat = l.vatApplicable ? sub * 0.05 : 0;
            return [
              `${l.descriptionEn}${l.descriptionAr ? ` / ${l.descriptionAr}` : ''}`,
              String(l.qty),
              fmtMoney(l.unitPrice),
              l.vatApplicable ? fmtMoney(vat) : '0% Exempt',
              fmtMoney(sub + vat),
            ];
          }),
        },
        {
          id: 'words',
          title: 'Total Amount in Words & Corporate Bank Settlement / المبلغ بالحروف وبيانات التحويل البنكي',
          type: 'kv',
          kv: [
            { label: 'Amount in Words', value: totals.words },
            { label: 'Settlement Bank', value: bankName },
            { label: 'Corporate IBAN', value: iban },
            { label: 'SWIFT / BIC Code', value: swift },
          ],
        },
      ],
      advisorNote: footerNote,
      footerNote: `${BW_COMPANY_NAME} · UAE TRN ${companyTrn} · ${BW_COMPANY_ADDRESS}`,
    };
  }, [docType, invoiceNo, permanentRef, invoiceDate, dueDate, billToCompany, billToContact, billToTrn, lines, totals, companyTrn, bankName, iban, swift, footerNote, user]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="FTA Bilingual Tax Invoicing (فاتورة ضريبية)"
        title="Bilingual Tax Invoice Studio"
        subtitle="Generate UAE FTA 5% VAT Tax Invoices, Proforma Invoices, Bank Commission Claims & Credit Notes with automatic AED words & permanent BW-REF."
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="secondary" size="sm" icon={<Settings2 className="w-3.5 h-3.5" />} onClick={() => setShowConfig((v) => !v)}>
              TRN &amp; IBAN Settings
            </ActionButton>
            <ActionButton variant="primary" size="sm" loading={busy} icon={<Save className="w-3.5 h-3.5" />} onClick={saveToLedger}>
              Save to Invoices Ledger
            </ActionButton>
            <ActionButton variant="gold" size="sm" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => setStudioOpen(true)}>
              A4 PDF / Word / PNG Studio
            </ActionButton>
          </div>
        }
      />

      {/* Collapsible Corporate TRN & Settlement Bank Settings */}
      {showConfig && (
        <SectionCard title="Betterway Corporate FTA TRN & Bank Settlement Configuration">
          <form onSubmit={saveCorporateConfig} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">UAE VAT TRN</label>
              <input value={companyTrn} onChange={(e) => setCompanyTrn(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Settlement Bank</label>
              <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Corporate IBAN</label>
              <input value={iban} onChange={(e) => setIban(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div>
              <label className="block font-semibold mb-1">SWIFT Code</label>
              <input value={swift} onChange={(e) => setSwift(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-semibold mb-1">Invoice Footer &amp; Remittance Note</label>
              <input value={footerNote} onChange={(e) => setFooterNote(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            </div>
            <div className="flex items-end">
              <ActionButton type="submit" variant="primary" size="sm" icon={<Save className="w-3.5 h-3.5" />}>
                Save TRN &amp; IBAN
              </ActionButton>
            </div>
          </form>
        </SectionCard>
      )}

      {/* 4 Document Type Selector */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        {(Object.keys(DOC_TYPE_META) as InvoiceDocType[]).map((dt) => {
          const m = DOC_TYPE_META[dt];
          const active = docType === dt;
          return (
            <button
              key={dt}
              type="button"
              onClick={() => setDocType(dt)}
              className={`p-3 rounded-xl border text-left cursor-pointer transition ${
                active
                  ? 'bg-[#070E1A] text-white border-[#D7B158]'
                  : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))] hover:border-[#0E6954]'
              }`}
            >
              <div className="font-bold">{m.labelEn}</div>
              <div className={`text-[11px] mt-0.5 ${active ? 'text-[#D7B158]' : 'text-[#0E6954]'}`} dir="rtl">
                {m.labelAr}
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Invoice Editor */}
        <div className="lg:col-span-7 space-y-4">
          <SectionCard title="Invoice Details & Permanent BW-REF" actions={<ReceiptText className="w-4 h-4 text-[#0E6954]" />}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Invoice Number</label>
                <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Permanent Case Ref (BW-REF)</label>
                <div className="flex gap-1.5">
                  <input
                    value={permanentRef}
                    onChange={(e) => setPermanentRef(e.target.value.toUpperCase())}
                    className="flex-1 h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  {refOptions.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const hit = refOptions.find((r) => r.ref === e.target.value);
                        if (hit) {
                          setPermanentRef(hit.ref);
                          if (hit.bankName) setBillToCompany(`${hit.bankName} — Mortgage DSA Settlements`);
                        }
                      }}
                      className="w-28 h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    >
                      <option value="">Pick…</option>
                      {refOptions.map((r) => (
                        <option key={r.ref} value={r.ref}>{r.ref}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Bill To Bank / Client Company *</label>
                <input value={billToCompany} onChange={(e) => setBillToCompany(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Recipient Contact / Desk</label>
                <input value={billToContact} onChange={(e) => setBillToContact(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Recipient UAE TRN</label>
                <input value={billToTrn} onChange={(e) => setBillToTrn(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Recipient Address</label>
                <input value={billToAddress} onChange={(e) => setBillToAddress(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Invoice Date</label>
                <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Due Date</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Bilingual Line Items (EN / AR) & 5% VAT"
            actions={
              <ActionButton variant="secondary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={addLine}>
                Add Line
              </ActionButton>
            }
          >
            <div className="space-y-3 text-xs">
              {lines.map((l) => {
                const sub = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
                const vat = l.vatApplicable ? sub * 0.05 : 0;
                return (
                  <div
                    key={l.id}
                    className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={l.descriptionEn}
                        onChange={(e) => updateLine(l.id, { descriptionEn: e.target.value })}
                        placeholder="English description…"
                        className="h-9 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                      <input
                        dir="rtl"
                        value={l.descriptionAr}
                        onChange={(e) => updateLine(l.id, { descriptionAr: e.target.value })}
                        placeholder="الوصف بالعربية…"
                        className="h-9 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1">
                        <span>Qty:</span>
                        <input
                          type="number"
                          min={1}
                          step="any"
                          value={l.qty}
                          onChange={(e) => updateLine(l.id, { qty: Number(e.target.value) || 0 })}
                          className="w-16 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span>Unit AED:</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={l.unitPrice}
                          onChange={(e) => updateLine(l.id, { unitPrice: Number(e.target.value) || 0 })}
                          className="w-28 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={l.vatApplicable}
                          onChange={(e) => updateLine(l.id, { vatApplicable: e.target.checked })}
                          className="accent-[#0E6954]"
                        />
                        <span>5% VAT</span>
                      </label>
                      <span className="ml-auto font-mono font-bold text-[#0E6954]">{fmtMoney(sub + vat)}</span>
                      <button
                        type="button"
                        onClick={() => removeLine(l.id)}
                        className="p-1 rounded hover:bg-rose-500/15 text-rose-600 cursor-pointer"
                        title="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>

        {/* Right: Live Bilingual Invoice Preview & Saved Ledger */}
        <div className="lg:col-span-5 space-y-4">
          <SectionCard title="Live Bilingual FTA Tax Invoice Preview">
            <div className="p-5 rounded-xl bg-white text-[#070E1A] border border-slate-200 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2 pb-3 border-b-2 border-[#D7B158]">
                <div>
                  <div className="text-sm font-extrabold">{BW_COMPANY_NAME}</div>
                  <div className="text-[10.5px] text-slate-600">DET {BW_DET_LICENCE} · DUL {BW_DUL_NUMBER}</div>
                  <div className="text-[10.5px] font-mono font-semibold text-[#0E6954] mt-0.5">TRN: {companyTrn || 'Add your tax number in the settings above'}</div>
                </div>
                <div className="text-right" dir="rtl">
                  <div className="text-sm font-extrabold text-[#0E6954]">{DOC_TYPE_META[docType].labelAr}</div>
                  <div className="text-[10.5px] font-bold">{DOC_TYPE_META[docType].labelEn}</div>
                  <div className="text-[10px] font-mono text-slate-600">{invoiceNo}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#FAF9F6] p-2.5 rounded-lg border border-slate-200">
                <div>
                  <div className="text-[9.5px] uppercase font-bold text-slate-500">Bill To / فاتورة إلى</div>
                  <div className="font-bold">{billToCompany}</div>
                  <div className="text-slate-600">TRN: {billToTrn || '—'}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold text-[#0E6954]">{permanentRef}</div>
                  <div>Date: {invoiceDate}</div>
                  <div>Due: {dueDate}</div>
                </div>
              </div>

              <div className="space-y-1 border-t border-b border-slate-200 py-2">
                <div className="flex justify-between">
                  <span>Subtotal / المجموع الفرعي</span>
                  <strong className="font-mono">{fmtMoney(totals.subtotal)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>UAE VAT (5%) / ضريبة القيمة المضافة</span>
                  <strong className="font-mono">{fmtMoney(totals.vatTotal)}</strong>
                </div>
                <div className="flex justify-between text-sm font-extrabold text-[#0E6954] pt-1 border-t border-slate-200">
                  <span>Grand Total / الإجمالي المستحق</span>
                  <span className="font-mono">{fmtMoney(totals.grandTotal)}</span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-[#EDF7F4] border border-[#C5E4DA] text-[11px]">
                <span className="font-bold text-[#0E6954]">Amount in Words: </span>
                <span className="font-semibold">{totals.words}</span>
              </div>

              <div className="pt-2 border-t border-slate-200 text-[10.5px] font-mono space-y-0.5 text-slate-700">
                <div>Bank: {bankName || 'Not added yet'}{swift ? ` · SWIFT: ${swift}` : ''}</div>
                <div>IBAN: {iban || 'Not added yet'}</div>
              </div>
            </div>
          </SectionCard>

          <SectionCard title={`Saved Invoices Ledger (${savedInvoices.length})`}>
            <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
              {savedInvoices.length === 0 && (
                <div className="text-[var(--bwos-muted,#516075)] text-center py-4">
                  No saved invoices yet. Click “Save to Invoices Ledger” above.
                </div>
              )}
              {savedInvoices.map((inv) => (
                <div key={inv.id} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{inv.invoice_no} · {inv.bill_to_company}</div>
                    <div className="text-[10.5px] font-mono text-[var(--bwos-muted,#516075)]">
                      {inv.doc_type} {inv.permanent_ref ? `· ${inv.permanent_ref}` : ''} · {inv.invoice_date}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(inv.total_aed_num)}</div>
                    <StatusBadge status="ACTIVE" label={inv.status} />
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>

      <DocumentPreviewStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        document={studioPayload}
        onToast={(msg) => toast.success(msg)}
      />
    </div>
  );
}
