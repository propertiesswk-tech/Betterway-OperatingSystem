import React, { useMemo, useState } from 'react';
import { Building2, CheckSquare, Eye, Printer, Square } from 'lucide-react';
import { UAE_BANKS } from '@shared/mortgage/banks';
import {
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  DocumentPreviewStudio,
  type StudioDocumentPayload,
  type StudioSectionItem,
} from './DocumentPreviewStudio';
import { ActionButton, SectionCard } from '../../ui/kit';

type BankFilter = 'ALL' | 'Islamic' | 'Conventional' | 'Dual' | 'Non-Resident' | 'Low-Doc';

export function CatalogBrochureStudioTab() {
  const { user } = useMeta();
  const toast = useToast();

  const [brochureTitle, setBrochureTitle] = useState('24-Bank UAE Mortgage APL Catalog & Advisory Brochure');
  const [clientName, setClientName] = useState('');
  const [advisorName, setAdvisorName] = useState(user?.name || 'Betterway Mortgage Advisor');
  const [advisorTitle, setAdvisorTitle] = useState('Senior Mortgage Advisor');
  const [advisorPhone, setAdvisorPhone] = useState(BW_COMPANY_PHONE);
  const [advisorEmail, setAdvisorEmail] = useState(user?.email || BW_COMPANY_EMAIL);
  const [bankFilter, setBankFilter] = useState<BankFilter>('ALL');

  const [secShow, setSecShow] = useState({
    overview: true,
    bankPanel: true,
    cbuaeRules: true,
    feeBreakdown: true,
    journey: true,
  });

  const [studioOpen, setStudioOpen] = useState(false);

  const filteredBanks = useMemo(() => {
    return UAE_BANKS.filter((b) => {
      if (bankFilter === 'ALL') return true;
      if (bankFilter === 'Non-Resident') return b.nonResidentSupported;
      if (bankFilter === 'Low-Doc') return b.lowDocSupported;
      return b.type === bankFilter;
    });
  }, [bankFilter]);

  const brochurePayload = useMemo<StudioDocumentPayload>(() => {
    const sections: StudioSectionItem[] = [];

    if (secShow.overview) {
      sections.push({
        id: 'overview',
        title: 'Why Betterway Mortgage Broker L.L.C',
        type: 'bullets',
        bullets: [
          `${BW_FEE_POLICY} — Residential mortgage clients pay AED 0 advisory or brokerage fee.`,
          'Direct Sales Agency (DSA) accreditation across 24 UAE Conventional & Islamic banks.',
          'Dedicated 12-stage execution from CBUAE Eligibility & Pre-Approval to Valuation, FOL, Developer e-NOC & DLD Trustee transfer.',
          `Licensed in Dubai by DET (Licence #${BW_DET_LICENCE}) · DUL ${BW_DUL_NUMBER}.`,
        ],
      });
    }

    if (secShow.bankPanel) {
      sections.push({
        id: 'bank-panel',
        title: `Approved Lender Panel (${filteredBanks.length} Banks · Filter: ${bankFilter})`,
        type: 'table',
        headers: ['Bank', 'Type', 'Indicative 3Y Fixed', 'Max LTV', 'Non-Res', 'Low-Doc'],
        rows: filteredBanks.map((b) => [
          b.name,
          b.type,
          `${b.indicativeFixed3Y.toFixed(2)}%`,
          `${b.maxLtvResident}%`,
          b.nonResidentSupported ? 'Yes' : '—',
          b.lowDocSupported ? 'Yes' : '—',
        ]),
      });
    }

    if (secShow.cbuaeRules) {
      sections.push({
        id: 'cbuae-rules',
        title: 'CBUAE 2026 Lending Ceilings & Policy Matrix',
        type: 'kv',
        kv: [
          { label: 'Debt Burden Ratio (DBR) Cap', value: 'Strictly 50% of verified monthly income (incl. 5% of credit card limits)' },
          { label: 'UAE Expat Resident LTV (First Home <= AED 5M)', value: 'Up to 80% LTV (20% equity down payment)' },
          { label: 'UAE National LTV (First Home <= AED 5M)', value: 'Up to 85% LTV (15% equity down payment)' },
          { label: 'Non-Resident LTV Cap', value: 'Up to 60% LTV across select UAE international desks' },
          { label: 'Maximum Tenure', value: 'Up to 25 years (age maturity cap 65 Salaried / 70 Self-Employed)' },
          { label: 'Early Settlement Fee Cap', value: 'Capped at 1% of balance or AED 10,000 max (CBUAE)' },
        ],
      });
    }

    if (secShow.feeBreakdown) {
      sections.push({
        id: 'fee-breakdown',
        title: 'Standard Dubai (DLD) Upfront Fee Reference',
        type: 'kv',
        kv: [
          { label: 'Dubai Land Department (DLD) Transfer Fee', value: '4% of Purchase Price + AED 580 Admin' },
          { label: 'DLD Mortgage Registration Fee', value: '0.25% of Loan Amount + AED 290' },
          { label: 'DLD Registration Trustee Fee', value: 'AED 4,200 (incl. 5% VAT for properties >= AED 500K)' },
          { label: 'Bank Valuation Fee', value: 'AED 2,625 – AED 3,150 (incl. 5% VAT)' },
          { label: 'Betterway Mortgages Client Brokerage Fee', value: 'AED 0 (Complimentary — Bank Remunerated)' },
        ],
      });
    }

    if (secShow.journey) {
      sections.push({
        id: 'journey',
        title: '12-Stage Betterway Closing Roadmap',
        type: 'bullets',
        bullets: [
          '1. Eligibility & 3-Bank Comparison Proposal (24h turnaround)',
          '2. Isolated Client Document Vault & Official Mortgage Application (BW-REF)',
          '3. Bank Pre-Approval (AIP) — typically 3 to 5 working days',
          '4. RERA-Accredited Property Valuation & Final Offer Letter (FOL)',
          '5. Developer SOA / e-NOC, Manager’s Cheques & DLD Trustee Transfer',
        ],
      });
    }

    return {
      title: brochureTitle,
      docCategory: '24-BANK APL BROCHURE & CLIENT PRINT KIT',
      referenceCode: `BW-APL-${new Date().getFullYear()}-24BANKS`,
      clientName: clientName || undefined,
      advisorName,
      advisorTitle,
      advisorEmail,
      executiveSummary: `${BW_COMPANY_NAME} · Independent UAE Mortgage Advisory across ${filteredBanks.length} active partner banks (${bankFilter}). Direct Advisor: ${advisorName} · ${advisorPhone} · ${advisorEmail}.`,
      metrics: [
        { label: 'Partner Banks', value: `${filteredBanks.length} UAE Banks`, hint: 'Conventional & Islamic' },
        { label: 'Client Broker Fee', value: 'AED 0', hint: 'Bank DSA Remunerated' },
        { label: 'Max Resident LTV', value: 'Up to 85%', hint: '80% Expat / 85% National' },
        { label: 'Indicative 3Y From', value: '3.89% p.a.', hint: 'Subject to Bank Credit' },
      ],
      sections,
      advisorNote: `Contact ${advisorName} (${advisorTitle}) directly at ${advisorPhone} or ${advisorEmail} for a complimentary 3-bank CBUAE comparison.`,
    };
  }, [brochureTitle, clientName, advisorName, advisorTitle, advisorPhone, advisorEmail, filteredBanks, bankFilter, secShow]);

  const toggleSec = (k: keyof typeof secShow) =>
    setSecShow((prev) => ({ ...prev, [k]: !prev[k] }));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Controls */}
        <div className="lg:col-span-5 space-y-4">
          <SectionCard
            title="Brochure & Advisor Contact Config"
            subtitle="Customize advisor card & toggle brochure modules before A4 Print/PDF"
            actions={<Building2 className="w-4 h-4 text-[#0E6954]" />}
          >
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Brochure Headline</label>
                <input
                  value={brochureTitle}
                  onChange={(e) => setBrochureTitle(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Prepared For (Optional Client)</label>
                  <input
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Client / Partner Agency"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Lender Panel Filter</label>
                  <select
                    value={bankFilter}
                    onChange={(e) => setBankFilter(e.target.value as BankFilter)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="ALL">All 24 UAE Banks</option>
                    <option value="Islamic">Islamic Banks Only</option>
                    <option value="Conventional">Conventional Banks Only</option>
                    <option value="Dual">Dual (Conv + Islamic)</option>
                    <option value="Non-Resident">Non-Resident Supported</option>
                    <option value="Low-Doc">Self-Employed Low-Doc</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                <div>
                  <label className="block font-semibold mb-1">Advisor Name</label>
                  <input value={advisorName} onChange={(e) => setAdvisorName(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Designation</label>
                  <input value={advisorTitle} onChange={(e) => setAdvisorTitle(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Direct Mobile</label>
                  <input value={advisorPhone} onChange={(e) => setAdvisorPhone(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Work Email</label>
                  <input value={advisorEmail} onChange={(e) => setAdvisorEmail(e.target.value)} className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
                </div>
              </div>

              {/* Toggleable Brochure Sections */}
              <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-1.5">
                <div className="font-bold text-[#0E6954] uppercase text-[10.5px]">Toggle Brochure Sections</div>
                {(
                  [
                    ['overview', 'Why Betterway & AED 0 Fee Policy'],
                    ['bankPanel', `24-Bank Approved Lender Table (${filteredBanks.length})`],
                    ['cbuaeRules', 'CBUAE 2026 DBR & LTV Policy Matrix'],
                    ['feeBreakdown', 'Dubai Land Department Upfront Fee Sheet'],
                    ['journey', '12-Stage Closing Roadmap'],
                  ] as const
                ).map(([key, label]) => {
                  const on = secShow[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleSec(key)}
                      className={`w-full px-3 py-2 rounded-xl border flex items-center gap-2 text-left cursor-pointer ${
                        on
                          ? 'border-[#0E6954]/40 bg-[#0E6954]/8 font-semibold'
                          : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] opacity-60'
                      }`}
                    >
                      {on ? <CheckSquare className="w-4 h-4 text-[#0E6954]" /> : <Square className="w-4 h-4" />}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 flex flex-wrap gap-2">
                <ActionButton variant="primary" icon={<Printer className="w-4 h-4" />} onClick={() => setStudioOpen(true)}>
                  Open Brochure in A4 Print / PDF Studio
                </ActionButton>
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Right Live Preview Card */}
        <div className="lg:col-span-7">
          <SectionCard
            title={`Live 24-Bank APL Catalog Preview (${filteredBanks.length} Banks)`}
            subtitle="Ready for A4 Print, PDF, Word (.doc), PNG, JPEG & WhatsApp summary export"
            actions={
              <ActionButton variant="gold" size="sm" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => setStudioOpen(true)}>
                Export Kit
              </ActionButton>
            }
          >
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D7B158]">
                    BETTERWAY MORTGAGE BROKER L.L.C · DET {BW_DET_LICENCE}
                  </div>
                  <div className="text-base font-extrabold mt-0.5">{brochureTitle}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    Advisor: {advisorName} ({advisorTitle}) · {advisorPhone}
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#0E6954] text-white font-bold text-[11px]">
                  {BW_FEE_POLICY}
                </span>
              </div>

              <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#070E1A] text-white">
                    <tr>
                      <th className="py-2 px-3">Bank</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3">3Y Fixed</th>
                      <th className="py-2 px-3">Max LTV</th>
                      <th className="py-2 px-3">NR / Low-Doc</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBanks.map((b, i) => (
                      <tr
                        key={b.id}
                        className={i % 2 === 0 ? 'bg-[var(--bwos-surface,#FFFFFF)]' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'}
                      >
                        <td className="py-2 px-3 font-bold">{b.name}</td>
                        <td className="py-2 px-3">{b.type}</td>
                        <td className="py-2 px-3 font-mono font-bold text-[#0E6954]">{b.indicativeFixed3Y.toFixed(2)}%</td>
                        <td className="py-2 px-3 font-mono">{b.maxLtvResident}%</td>
                        <td className="py-2 px-3">
                          {[b.nonResidentSupported ? 'NR' : null, b.lowDocSupported ? 'Low-Doc' : null]
                            .filter(Boolean)
                            .join(' · ') || 'Resident'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </SectionCard>
        </div>
      </div>

      <DocumentPreviewStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        document={brochurePayload}
        onToast={(msg) => toast.success(msg)}
      />
    </div>
  );
}
