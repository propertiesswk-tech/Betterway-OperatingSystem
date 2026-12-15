import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calculator,
  CreditCard,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  Landmark,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../../lib/api';
import { fmtMoney, fmtPct } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { useUiCustomization } from '../../lib/uiCustomization';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';
import type { EligibilityDetailedSummary, EligibilityRow } from '@shared/mortgage/eligibility';

const PROFILE_OPTIONS = [
  { id: 'STL', label: 'Salaried — Salary Transfer (STL)' },
  { id: 'NSTL', label: 'Salaried — No Salary Transfer (NSTL)' },
  { id: 'SE_FULL', label: 'Self-Employed — Full Financials (SE Full)' },
  { id: 'SE_LOW', label: 'Self-Employed — Bank Credits Low Doc (SE Low)' },
  { id: 'NR', label: 'Non-Resident International (NR)' },
] as const;

const PROPOSAL_BANK_CHOICES = [
  { code: 'ENBD', label: 'Emirates NBD' },
  { code: 'DIB', label: 'Dubai Islamic Bank (DIB)' },
  { code: 'ADIB', label: 'Abu Dhabi Islamic Bank (ADIB)' },
  { code: 'FAB', label: 'First Abu Dhabi Bank (FAB)' },
  { code: 'CBD', label: 'Commercial Bank of Dubai (CBD)' },
  { code: 'MASHREQ', label: 'Mashreq Bank' },
  { code: 'RAK', label: 'RAKBANK' },
  { code: 'SIB', label: 'Sharjah Islamic Bank (SIB)' },
  { code: 'EIB', label: 'Emirates Islamic Bank (EIB)' },
  { code: 'NBF', label: 'National Bank of Fujairah (NBF)' },
  { code: 'ARAB', label: 'Arab Bank' },
  { code: 'AJMAN', label: 'Ajman Bank' },
];

export function MortgageDeskPage() {
  const toast = useToast();
  const { prefs } = useUiCustomization();
  const [tab, setTab] = useState<'eligibility' | 'proposal' | 'dbr' | 'rates' | 'valuations'>('eligibility');

  // Borrower inputs aligned to CBUAE & backend Zod schemas
  const [clientName, setClientName] = useState('Tariq Al Hashimi');
  const [residency, setResidency] = useState<'expat_resident' | 'uae_national' | 'non_resident'>('expat_resident');
  const [employment, setEmployment] = useState<'salaried' | 'self_employed'>('salaried');
  const [loanProfile, setLoanProfile] = useState<'STL' | 'NSTL' | 'SE_FULL' | 'SE_LOW' | 'NR'>('STL');
  const [propertyType, setPropertyType] = useState<'READY' | 'OFF_PLAN'>('READY');
  const [firstProperty, setFirstProperty] = useState(true);
  const [propertyValue, setPropertyValue] = useState('3000000');
  const [monthlyIncome, setMonthlyIncome] = useState('48000');
  const [existingEmis, setExistingEmis] = useState('3500');
  const [creditCardLimits, setCreditCardLimits] = useState('60000');
  const [tenureYears, setTenureYears] = useState('25');
  const [preference, setPreference] = useState<'all' | 'conventional' | 'islamic'>('all');

  // 3-Bank Proposal selections
  const [bank1, setBank1] = useState('ENBD');
  const [bank2, setBank2] = useState('DIB');
  const [bank3, setBank3] = useState('ADIB');
  const [txType, setTxType] = useState<'Resale' | 'Handover' | 'Buyout' | 'Equity Release' | 'Buyout + Equity'>('Resale');

  // Results state
  const [eligibilityRes, setEligibilityRes] = useState<{
    summary?: EligibilityDetailedSummary;
    banks?: EligibilityRow[];
    eibor?: Record<string, number>;
  } | null>(null);
  const [proposalRes, setProposalRes] = useState<Record<string, unknown> | null>(null);
  const [dbrRes, setDbrRes] = useState<Record<string, unknown> | null>(null);
  const [liveRates, setLiveRates] = useState<Record<string, unknown> | null>(null);
  const [valuations, setValuations] = useState<Array<Record<string, unknown>>>([]);
  const [blindMode, setBlindMode] = useState<boolean>(prefs.blindModeDefault);
  const [busy, setBusy] = useState(false);

  // DBR reducer target
  const [newCardLimits, setNewCardLimits] = useState('20000');

  useEffect(() => {
    Promise.all([
      apiGet<Record<string, unknown>>('/api/v1/rates/live').catch(() => null),
      apiGet<{ valuations?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/mortgage-desk/valuations').catch(() => null),
    ]).then(([rates, vals]) => {
      if (rates) setLiveRates(rates);
      if (vals) setValuations(vals.valuations || vals.rows || []);
    });
  }, []);

  function buildEligibilityPayload() {
    return {
      monthlyIncomeAed: Number(monthlyIncome) || 40000,
      propertyValueAed: Number(propertyValue) || 2500000,
      existingEmisAed: Number(existingEmis) || 0,
      creditCardLimitsAed: Number(creditCardLimits) || 0,
      residency,
      employment,
      firstProperty,
      preference,
      tenureYears: Math.min(25, Math.max(1, Number(tenureYears) || 25)),
      offPlan: propertyType === 'OFF_PLAN',
      loanProfile: residency === 'non_resident' ? 'NR' : loanProfile,
    };
  }

  function buildProposalPayload() {
    const propResidency =
      residency === 'uae_national'
        ? 'UAE National'
        : residency === 'non_resident'
          ? 'Non-Resident'
          : 'UAE Resident (Expat)';
    const propEmployment =
      residency === 'non_resident'
        ? employment === 'self_employed'
          ? 'Non-Resident (Self Employed)'
          : 'Non-Resident (Salaried)'
        : employment === 'self_employed'
          ? loanProfile === 'SE_LOW'
            ? 'Self Employed (Low Doc)'
            : 'Self Employed (Full Doc)'
          : 'Salaried';

    const maxLtv =
      propertyType === 'OFF_PLAN'
        ? 50
        : residency === 'non_resident'
          ? 60
          : !firstProperty
            ? residency === 'uae_national'
              ? 65
              : 60
            : (Number(propertyValue) || 0) <= 5_000_000
              ? residency === 'uae_national'
                ? 85
                : 80
              : residency === 'uae_national'
                ? 75
                : 70;

    const months = Math.min(300, Math.max(12, (Number(tenureYears) || 25) * 12));
    const prof = residency === 'non_resident' ? 'NR' : loanProfile;

    return {
      clientName: clientName.trim() || 'Mortgage Desk Client',
      blindBankMode: blindMode,
      save: true,
      propertyValueAed: Number(propertyValue) || 2500000,
      residency: propResidency,
      employment: propEmployment,
      transactionType: txType,
      firstProperty,
      otherLoanEmiAed: Number(existingEmis) || 0,
      options: [bank1, bank2, bank3].map((code) => ({
        bankCode: code,
        loanProfile: prof,
        financePct: maxLtv,
        tenureMonths: months,
      })),
    };
  }

  async function runEligibility() {
    setBusy(true);
    try {
      const res = await apiPost<{
        ok?: boolean;
        summary?: EligibilityDetailedSummary;
        banks?: EligibilityRow[];
        eibor?: Record<string, number>;
      }>('/api/mortgage-desk/eligibility', buildEligibilityPayload());
      setEligibilityRes(res);
      toast.success('CBUAE eligibility sizing calculated');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function generateProposal() {
    setBusy(true);
    try {
      const res = await apiPost<Record<string, unknown>>('/api/mortgage-desk/proposal', buildProposalPayload());
      setProposalRes(res);
      toast.success('Official 3-Bank Comparison Proposal generated');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function runDbrReducer() {
    setBusy(true);
    try {
      const res = await apiPost<Record<string, unknown>>('/api/mortgage-desk/dbr', {
        cards: [
          {
            bank: 'Combined UAE Credit Cards',
            oldLimitAed: Number(creditCardLimits) || 0,
            newLimitAed: Number(newCardLimits) || 0,
          },
        ],
        stressRatePct: 6.5,
        tenureYears: Math.min(25, Math.max(1, Number(tenureYears) || 25)),
      });
      setDbrRes(res);
      toast.success('DBR improvement calculated');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function exportProposalExcel() {
    try {
      await downloadAuthPostFile('/api/utilities/proposal-excel', buildProposalPayload(), 'Betterway-3Bank-Proposal.xlsx');
      toast.success('Proposal Excel workbook downloaded');
    } catch (err) {
      toast.error(err);
    }
  }

  async function syncRateSheet() {
    try {
      await apiPost('/api/v1/rates/sync-sheet', {});
      const fresh = await apiGet<Record<string, unknown>>('/api/v1/rates/live');
      setLiveRates(fresh);
      toast.success('24-Bank live rate matrix refreshed');
    } catch (err) {
      toast.error(err);
    }
  }

  const summary = eligibilityRes?.summary;
  const eligBanks = Array.isArray(eligibilityRes?.banks) ? eligibilityRes.banks : [];
  const propObj = proposalRes?.proposal as { outcomes?: Array<{ ok: boolean; result?: Record<string, unknown>; reason?: string }> } | undefined;
  const propOutcomes = Array.isArray(propObj?.outcomes) ? propObj.outcomes : [];
  const rateRows = Array.isArray(liveRates?.banks)
    ? (liveRates.banks as Array<Record<string, unknown>>)
    : Array.isArray(liveRates?.rates)
      ? (liveRates.rates as Array<Record<string, unknown>>)
      : [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="CBUAE Underwriting Engine"
        title="UAE Mortgage Desk"
        subtitle="Deterministic Central Bank LTV/DBR sizing, 3-Bank Official Proposals, Credit Card DBR Reducer & Live EIBOR Matrix."
        actions={
          <ActionButton
            variant="secondary"
            size="sm"
            icon={blindMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            onClick={() => setBlindMode((v) => !v)}
          >
            {blindMode ? 'Blind Mode ON' : 'Standard Named Mode'}
          </ActionButton>
        }
      />

      <TabsBar
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'eligibility', label: 'CBUAE Eligibility' },
          { id: 'proposal', label: '3-Bank Proposal', testId: 'tab-proposal' },
          { id: 'dbr', label: 'CC DBR Reducer' },
          { id: 'rates', label: '24-Bank & EIBOR Matrix' },
          { id: 'valuations', label: 'Property Valuations', count: valuations.length },
        ]}
      />

      {/* Shared Borrower Structuring Inputs */}
      {(tab === 'eligibility' || tab === 'proposal' || tab === 'dbr') && (
        <SectionCard title="Borrower & Property Structuring Inputs" subtitle="Central Bank of the UAE (CBUAE) 50% DBR & LTV slab parameters">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Borrower Name</label>
              <input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Residency Profile</label>
              <select
                value={residency}
                onChange={(e) => {
                  const val = e.target.value as 'expat_resident' | 'uae_national' | 'non_resident';
                  setResidency(val);
                  if (val === 'non_resident') setLoanProfile('NR');
                }}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="expat_resident">UAE Resident (Expat)</option>
                <option value="uae_national">UAE National</option>
                <option value="non_resident">Non-Resident International</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Income & Rate Profile</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={employment}
                  onChange={(e) => setEmployment(e.target.value as 'salaried' | 'self_employed')}
                  className="h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="salaried">Salaried</option>
                  <option value="self_employed">Self-Employed</option>
                </select>
                <select
                  value={loanProfile}
                  onChange={(e) => setLoanProfile(e.target.value as 'STL' | 'NSTL' | 'SE_FULL' | 'SE_LOW' | 'NR')}
                  className="h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  {PROFILE_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>{p.id}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Property & Financing</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={propertyType}
                  onChange={(e) => setPropertyType(e.target.value as 'READY' | 'OFF_PLAN')}
                  className="h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="READY">Ready</option>
                  <option value="OFF_PLAN">Off-Plan (50%)</option>
                </select>
                <select
                  value={preference}
                  onChange={(e) => setPreference(e.target.value as 'all' | 'conventional' | 'islamic')}
                  className="h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="all">All Banks</option>
                  <option value="conventional">Conventional</option>
                  <option value="islamic">Islamic</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Property Value (AED)</label>
              <input
                type="number"
                value={propertyValue}
                onChange={(e) => setPropertyValue(e.target.value)}
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Monthly Income (AED)</label>
              <input
                type="number"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Existing Monthly EMIs (AED)</label>
              <input
                type="number"
                value={existingEmis}
                onChange={(e) => setExistingEmis(e.target.value)}
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Credit Card Limits (5% Rule) & Tenure</label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  value={creditCardLimits}
                  onChange={(e) => setCreditCardLimits(e.target.value)}
                  className="h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={tenureYears}
                  onChange={(e) => setTenureYears(e.target.value)}
                  className="h-9 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>
          </div>

          {tab === 'proposal' && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs mt-3 pt-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
              <div>
                <label className="block font-semibold mb-1">Transaction Type</label>
                <select
                  value={txType}
                  onChange={(e) => setTxType(e.target.value as 'Resale' | 'Handover' | 'Buyout' | 'Equity Release' | 'Buyout + Equity')}
                  className="w-full h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="Resale">Resale</option>
                  <option value="Handover">Handover</option>
                  <option value="Buyout">Buyout / Refinance</option>
                  <option value="Equity Release">Equity Release</option>
                  <option value="Buyout + Equity">Buyout + Equity</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Option A Bank</label>
                <select value={bank1} onChange={(e) => setBank1(e.target.value)} className="w-full h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
                  {PROPOSAL_BANK_CHOICES.map((b) => <option key={b.code} value={b.code}>{b.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Option B Bank</label>
                <select value={bank2} onChange={(e) => setBank2(e.target.value)} className="w-full h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
                  {PROPOSAL_BANK_CHOICES.map((b) => <option key={b.code} value={b.code}>{b.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Option C Bank</label>
                <select value={bank3} onChange={(e) => setBank3(e.target.value)} className="w-full h-9 px-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]">
                  {PROPOSAL_BANK_CHOICES.map((b) => <option key={b.code} value={b.code}>{b.label}</option>)}
                </select>
              </div>
            </div>
          )}

          <div className="mt-4 pt-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={firstProperty} onChange={(e) => setFirstProperty(e.target.checked)} className="accent-[#0E6954]" />
              First UAE Home Purchase (Unlocks CBUAE 80% / 85% LTV Slab)
            </label>

            <div className="flex flex-wrap gap-2">
              {tab === 'eligibility' && (
                <ActionButton
                  data-testid="run-eligibility-btn"
                  variant="primary"
                  loading={busy}
                  icon={<Calculator className="w-4 h-4" />}
                  onClick={runEligibility}
                >
                  Run CBUAE Eligibility
                </ActionButton>
              )}
              {tab === 'proposal' && (
                <>
                  <ActionButton variant="secondary" size="md" icon={<FileSpreadsheet className="w-4 h-4" />} onClick={exportProposalExcel}>
                    Excel Workbook
                  </ActionButton>
                  <ActionButton
                    data-testid="generate-proposal-btn"
                    variant="primary"
                    loading={busy}
                    icon={<FileDown className="w-4 h-4" />}
                    onClick={generateProposal}
                  >
                    Generate 3-Bank Proposal
                  </ActionButton>
                </>
              )}
              {tab === 'dbr' && (
                <ActionButton variant="primary" loading={busy} icon={<CreditCard className="w-4 h-4" />} onClick={runDbrReducer}>
                  Calculate DBR Recovery
                </ActionButton>
              )}
            </div>
          </div>
        </SectionCard>
      )}

      {/* Tab 1 Output */}
      {tab === 'eligibility' && summary && (
        <div data-testid="eligibility-results" className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile
              label="Recommended Max Loan"
              value={fmtMoney(summary.recommendedLoanAed)}
              hint={`${summary.eligibleCount} eligible lenders`}
              tone="emerald"
              icon={<Landmark className="w-4 h-4" />}
            />
            <StatTile
              label="CBUAE Max LTV"
              value={fmtPct(summary.ltvCapPct, 0)}
              hint={`Cap: ${fmtMoney(summary.maxLoanByLtvAed)}`}
              tone="gold"
            />
            <StatTile
              label="Existing DBR"
              value={fmtPct(summary.existingDbrPct)}
              hint={`Max Debt Room: ${fmtMoney(summary.emiRoomAed)}/mo`}
              tone={summary.overallStatus === 'Eligible' ? 'emerald' : 'amber'}
            />
            <StatTile
              label="Recommended Monthly EMI"
              value={fmtMoney(summary.recommendedEmiAed)}
              hint={`Cash needed: ${fmtMoney(summary.benchmarkBank?.totalHandoverCashAed ?? summary.handover?.downPaymentAed ?? 0)}`}
              tone="navy"
            />
          </div>

          <SectionCard
            title={`UAE Lender Underwriting Matrix (${eligBanks.length} Banks Evaluated)`}
            actions={<StatusBadge status={summary.overallStatus === 'Eligible' ? 'APPROVED' : 'PENDING'} label={summary.overallStatus} />}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#5E6B7B)]">
                    <th className="py-2 px-3">Bank</th>
                    <th className="py-2 px-3">Verdict</th>
                    <th className="py-2 px-3">Rate %</th>
                    <th className="py-2 px-3">Max Loan</th>
                    <th className="py-2 px-3">Monthly EMI</th>
                    <th className="py-2 px-3">Stressed DBR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                  {eligBanks.map((row) => (
                    <tr key={row.bank.code}>
                      <td className="py-2.5 px-3 font-bold">{row.bank.name}</td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={row.verdict === 'Eligible' ? 'APPROVED' : row.verdict === 'Limited by DBR' ? 'PENDING' : 'REJECTED'} label={row.verdict} />
                      </td>
                      <td className="py-2.5 px-3 font-mono">{row.ratePct !== null ? fmtPct(row.ratePct) : 'Manual'}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0E6954]">{fmtMoney(row.maxLoanAed)}</td>
                      <td className="py-2.5 px-3 font-mono">{fmtMoney(row.emiAed)}</td>
                      <td className="py-2.5 px-3 font-mono">{fmtPct(row.stressedDbrPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* Tab 2 Output */}
      {tab === 'proposal' && proposalRes && (
        <div data-testid="proposal-results" className="space-y-4">
          <SectionCard
            title={`Official 3-Bank Proposal ${String(proposalRes.proposalNo || '')}`}
            subtitle={blindMode ? 'Blind Client Mode active (bank names masked as Option A / B / C)' : 'Ranked UAE Lender Comparison'}
            actions={<StatusBadge status="APPROVED" label={preference.toUpperCase()} />}
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {propOutcomes.map((out, idx) => {
                const res = out.result || {};
                const label = blindMode
                  ? `Bank Option ${String.fromCharCode(65 + idx)}`
                  : String(res.bankName || res.bankCode || `Option ${idx + 1}`);
                return (
                  <div
                    key={String(res.bankCode || idx)}
                    className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{label}</span>
                      {out.ok ? (
                        <StatusBadge status="ACTIVE" label={fmtPct(Number(res.fixedRatePct ?? 4.19))} />
                      ) : (
                        <StatusBadge status="PENDING" label="N/A" />
                      )}
                    </div>
                    {out.ok ? (
                      <>
                        <div className="text-lg font-bold font-mono text-[#0E6954] dark:text-[#D7B158]">
                          {fmtMoney(res.initialEmiAed ?? res.monthlyEmiAed ?? 0)} / mo
                        </div>
                        <div className="text-[11px] opacity-80">
                          Loan: {fmtMoney(res.loanAmountAed ?? 0)} • Total Cost: {fmtMoney(res.totalCostAed ?? 0)}
                        </div>
                      </>
                    ) : (
                      <div className="text-[11px] text-amber-700">{out.reason || 'Profile not offered by this bank'}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* Tab 3 DBR Reducer */}
      {tab === 'dbr' && (
        <SectionCard title="Credit Card Limit Reduction Simulator" subtitle="Every AED 100,000 card limit consumes AED 5,000/month under CBUAE 5% rule">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs mb-4">
            <div>
              <label className="block font-semibold mb-1">Target Reduced Card Limits (AED)</label>
              <input
                type="number"
                value={newCardLimits}
                onChange={(e) => setNewCardLimits(e.target.value)}
                className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div className="p-3 rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/25 flex items-center justify-between">
              <span>Monthly DBR Relief:</span>
              <strong className="font-mono text-sm text-[#0E6954]">
                {fmtMoney(Math.max(0, ((Number(creditCardLimits) || 0) - (Number(newCardLimits) || 0)) * 0.05))} / mo
              </strong>
            </div>
          </div>
          {dbrRes && (
            <pre className="text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] p-4 rounded-xl overflow-x-auto">
              {JSON.stringify(dbrRes, null, 2)}
            </pre>
          )}
        </SectionCard>
      )}

      {/* Tab 4 Live 24-Bank Rates */}
      {tab === 'rates' && (
        <SectionCard
          title="24-Bank UAE Mortgage Rate Matrix & EIBOR"
          actions={
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={syncRateSheet}>
              Sync Sheet
            </ActionButton>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#5E6B7B)]">
                  <th className="py-2.5 px-3">Lender</th>
                  <th className="py-2.5 px-3">Islamic</th>
                  <th className="py-2.5 px-3">Fixed Rate</th>
                  <th className="py-2.5 px-3">Margin + EIBOR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {rateRows.slice(0, 24).map((b, i) => (
                  <tr key={String(b.code || b.id || i)}>
                    <td className="py-2.5 px-3 font-bold flex items-center gap-2">
                      <Building2 className="w-3.5 h-3.5 text-[#0E6954]" />
                      {String(b.name || b.bank_name || b.code)}
                    </td>
                    <td className="py-2.5 px-3">{b.islamicAvailable || b.islamic ? 'Yes' : 'Conv.'}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#0E6954]">
                      {fmtPct(Number(b.fixedRatePct ?? b.rate ?? 4.15))}
                    </td>
                    <td className="py-2.5 px-3 font-mono">+{fmtPct(Number(b.marginPct ?? b.spread ?? 1.75))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Tab 5 Valuations */}
      {tab === 'valuations' && (
        <SectionCard title="Bank Property Valuations" actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}>
          <div className="space-y-2 text-xs">
            {valuations.length === 0 ? (
              <div className="py-6 text-center text-[var(--bwos-muted,#5E6B7B)]">No valuation orders recorded yet.</div>
            ) : (
              valuations.map((v, i) => (
                <div key={String(v.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
                  <div>
                    <div className="font-bold">{String(v.property_address || v.title || 'Property Valuation')}</div>
                    <div className="text-[11px] opacity-75">{String(v.bank_name || v.valuer || '')}</div>
                  </div>
                  <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(v.valued_amount_aed || 0)}</div>
                </div>
              ))
            )}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
