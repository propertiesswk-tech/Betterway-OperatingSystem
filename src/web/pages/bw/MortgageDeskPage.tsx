import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  Calculator,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  Landmark,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiGet, apiPost, downloadAuthPostFile } from '../../lib/api';
import { fmtMoney, fmtPct } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { useUiCustomization } from '../../lib/uiCustomization';
import { ActionButton, PageHeader, SectionCard, StatTile, StatusBadge, TabsBar } from '../../ui/kit';
import type { EligibilityDetailedSummary, EligibilityRow } from '@shared/mortgage/eligibility';
import type { BankOptionResult, CustomProposalFeeLine } from '@shared/mortgage/proposal-sheet';
import type { ResolvedLiveBank } from '@shared/mortgage/live-rates';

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

type ProposalOutcomeView =
  | { ok: true; result: BankOptionResult }
  | { ok: false; bankCode: string; errors: string[] };

export function MortgageDeskPage() {
  const toast = useToast();
  const { prefs } = useUiCustomization();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<'eligibility' | 'proposal' | 'dbr' | 'rates' | 'valuations'>('eligibility');

  const [permanentRef, setPermanentRef] = useState(() => (searchParams.get('ref') || '').trim().toUpperCase());
  const [linkedLeadId, setLinkedLeadId] = useState<number | undefined>(undefined);
  const [linkedCaseId, setLinkedCaseId] = useState<number | undefined>(undefined);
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

  const [bank1, setBank1] = useState('ENBD');
  const [bank2, setBank2] = useState('DIB');
  const [bank3, setBank3] = useState('ADIB');
  const [txType, setTxType] = useState<'Resale' | 'Handover' | 'Buyout' | 'Equity Release' | 'Buyout + Equity'>('Resale');
  const [customFees, setCustomFees] = useState<CustomProposalFeeLine[]>([]);

  const [eligibilityRes, setEligibilityRes] = useState<{
    summary?: EligibilityDetailedSummary;
    banks?: EligibilityRow[];
  } | null>(null);
  const [proposalRes, setProposalRes] = useState<{
    proposalNo?: string;
    leadRef?: string | null;
    proposal?: { outcomes?: ProposalOutcomeView[]; ltvCapPct?: number };
  } | null>(null);
  const [dbrRes, setDbrRes] = useState<{
    impact?: {
      oldTotal: number;
      newTotal: number;
      limitReduced: number;
      monthlyDbrFreedAed: number;
      extraMortgageCapacityAed: number;
    };
    checklist?: string[];
  } | null>(null);
  const [liveRates, setLiveRates] = useState<{
    banks?: ResolvedLiveBank[];
    eibor?: { oneMonth?: number; threeMonth?: number; sixMonth?: number; oneYear?: number; asOfDate?: string };
  } | null>(null);
  const [valuations, setValuations] = useState<Array<Record<string, unknown>>>([]);
  const [casesList, setCasesList] = useState<Array<{ id: number; case_number?: string; client_name?: string }>>([]);
  const [banksList, setBanksList] = useState<Array<{ id: number; name: string }>>([]);
  const [valCaseId, setValCaseId] = useState('');
  const [valBankId, setValBankId] = useState('');
  const [valCompany, setValCompany] = useState('Knight Frank / Cavendish Maxwell');
  const [valFeeAed, setValFeeAed] = useState('3150');
  const [valAppraisedAed, setValAppraisedAed] = useState('2950000');

  const [blindMode, setBlindMode] = useState<boolean>(prefs.blindModeDefault);
  const [busy, setBusy] = useState(false);
  const [newCardLimits, setNewCardLimits] = useState('20000');

  useEffect(() => {
    const urlRef = (searchParams.get('ref') || '').trim().toUpperCase();
    if (!urlRef) return;
    setPermanentRef(urlRef);
    apiGet<{
      found?: boolean;
      lead?: { id?: number; company?: string; property_value_aed?: number; est_value?: number; monthly_income_aed?: number };
      mortgageCase?: { id?: number; client_name?: string; property_value_aed?: number };
    }>(`/api/v1/permanent-ref/${encodeURIComponent(urlRef)}`)
      .then((res) => {
        if (!res?.found) return;
        if (res.lead?.id) setLinkedLeadId(res.lead.id);
        if (res.mortgageCase?.id) setLinkedCaseId(res.mortgageCase.id);
        const cname = res.lead?.company || res.mortgageCase?.client_name;
        if (cname) setClientName(cname);
        const pVal = res.lead?.property_value_aed || res.mortgageCase?.property_value_aed;
        if (pVal && Number(pVal) > 0) setPropertyValue(String(Math.round(Number(pVal))));
        if (res.lead?.monthly_income_aed && Number(res.lead.monthly_income_aed) > 0) {
          setMonthlyIncome(String(Math.round(Number(res.lead.monthly_income_aed))));
        }
      })
      .catch(() => {});
  }, [searchParams]);

  useEffect(() => {
    Promise.all([
      apiGet<typeof liveRates>('/api/v1/rates/live').catch(() => null),
      apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/mortgage-desk/valuations').catch(() => null),
      apiGet<{ rows?: Array<{ id: number; case_number?: string; client_name?: string }> }>('/api/e/mortgage_cases?limit=40').catch(() => null),
      apiGet<{ rows?: Array<{ id: number; name: string }> }>('/api/e/banks?limit=30').catch(() => null),
    ]).then(([rates, vals, cases, banks]) => {
      if (rates) setLiveRates(rates);
      if (vals) setValuations(vals.rows || []);
      if (cases?.rows) {
        setCasesList(cases.rows);
        if (cases.rows[0]) setValCaseId(String(cases.rows[0].id));
      }
      if (banks?.rows) {
        setBanksList(banks.rows);
        if (banks.rows[0]) setValBankId(String(banks.rows[0].id));
      }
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
      leadRef: permanentRef.trim().toUpperCase() || undefined,
      leadId: linkedLeadId,
      mortgageCaseId: linkedCaseId,
      blindBankMode: blindMode,
      save: true,
      propertyValueAed: Number(propertyValue) || 2500000,
      residency: propResidency,
      employment: propEmployment,
      transactionType: txType,
      firstProperty,
      otherLoanEmiAed: Number(existingEmis) || 0,
      fees: {
        dldPct: 4,
        dldAdminAed: 580,
        agencyPct: 2,
        mortgageRegistrationPct: 0.25,
        mortgageRegistrationAdminAed: 290,
        arrangementFeeAed: 0,
        vatPct: 5,
        customFees,
      },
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
      const res = await apiPost<{ ok?: boolean; summary?: EligibilityDetailedSummary; banks?: EligibilityRow[] }>(
        '/api/mortgage-desk/eligibility',
        buildEligibilityPayload(),
      );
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
      const res = await apiPost<typeof proposalRes>('/api/mortgage-desk/proposal', buildProposalPayload());
      setProposalRes(res);
      toast.success('Official 3-Bank Comparison Proposal generated');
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

  async function exportProposalPdf() {
    try {
      const propOutcomes = proposalRes?.proposal?.outcomes || [];
      const lines = propOutcomes
        .map((out, i) => {
          if (!out.ok || !('result' in out)) {
            return `Option ${i + 1}: Not eligible (${'errors' in out ? out.errors.join(', ') : 'N/A'})`;
          }
          const r = out.result;
          const bName = blindMode ? `Bank Option ${String.fromCharCode(65 + i)}` : r.bank.name;
          return `${bName}: Rate ${r.input.fixedRatePct ?? 0}% | Loan ${fmtMoney(r.loanAmountAed)} | Monthly EMI ${fmtMoney(r.first.emi)} | Upfront ${fmtMoney(r.customerPaysAed)}`;
        })
        .join('\n');
      await downloadAuthPostFile(
        '/api/studio/render-pdf',
        {
          title: `3-Bank Mortgage Proposal — ${clientName}`,
          content: `Client: ${clientName}\nProperty Value: ${fmtMoney(Number(propertyValue) || 0)}\nTransaction: ${txType}\n\n${lines}`,
          referenceCode: permanentRef || proposalRes?.leadRef || proposalRes?.proposalNo || 'BW-PROP',
        },
        'Betterway-3Bank-Proposal.pdf',
      );
      toast.success('Proposal PDF downloaded');
    } catch (err) {
      toast.error(err);
    }
  }

  async function runDbrReducer() {
    setBusy(true);
    try {
      const res = await apiPost<typeof dbrRes>('/api/mortgage-desk/dbr', {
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

  async function syncLiveRates() {
    setBusy(true);
    try {
      const fresh = await apiPost<typeof liveRates>('/api/v1/rates/live', { action: 'refresh' });
      if (fresh) setLiveRates(fresh);
      toast.success('CBUAE EIBOR & 24-Bank rate matrix synced');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function createValuation(e: React.FormEvent) {
    e.preventDefault();
    if (!valCaseId || !valBankId) {
      toast.warn('Select both Mortgage Case and Lending Bank');
      return;
    }
    try {
      await apiPost('/api/mortgage-desk/valuations', {
        mortgage_case_id: Number(valCaseId),
        bank_id: Number(valBankId),
        valuation_company: valCompany.trim(),
        fee_aed: Number(valFeeAed) || 0,
        valued_amount_aed: Number(valAppraisedAed) || 0,
        status: 'Requested',
      });
      const vals = await apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/mortgage-desk/valuations');
      setValuations(vals?.rows || []);
      toast.success('Bank valuation order logged');
    } catch (err) {
      toast.error(err);
    }
  }

  const summary = eligibilityRes?.summary;
  const eligBanks = Array.isArray(eligibilityRes?.banks) ? eligibilityRes.banks : [];
  const propOutcomes = Array.isArray(proposalRes?.proposal?.outcomes) ? proposalRes.proposal.outcomes : [];
  const rateRows = Array.isArray(liveRates?.banks) ? liveRates.banks : [];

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
          { id: 'eligibility', label: '1. CBUAE Eligibility', testId: 'tab-eligibility' },
          { id: 'proposal', label: '2. 3-Bank Proposal', testId: 'tab-proposal' },
          { id: 'dbr', label: '3. DBR Card Reducer', testId: 'tab-dbr' },
          { id: 'rates', label: '4. Live 24-Bank Rates', count: rateRows.length, testId: 'tab-rates' },
          { id: 'valuations', label: '5. Valuations', count: valuations.length, testId: 'tab-valuations' },
        ]}
      />

      {(tab === 'eligibility' || tab === 'proposal' || tab === 'dbr') && (
        <SectionCard
          title="Borrower & Property Profile"
          subtitle="Synchronized inputs across Eligibility, 3-Bank Proposal & DBR calculators"
          actions={
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                value={permanentRef}
                onChange={(e) => setPermanentRef(e.target.value.toUpperCase())}
                placeholder="Permanent Ref # (BW-REF-…)"
                aria-label="Permanent Ref #"
                className="h-8 w-44 px-2.5 rounded-lg font-mono text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              {permanentRef && (
                <Link to={`/coordinator?ref=${encodeURIComponent(permanentRef)}`}>
                  <ActionButton variant="primary" size="sm" icon={<ArrowUpRight className="w-3 h-3" />}>
                    Case Login
                  </ActionButton>
                </Link>
              )}
            </div>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Client Full Name</label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Residency Status</label>
              <select
                value={residency}
                onChange={(e) => setResidency(e.target.value as typeof residency)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="expat_resident">UAE Expat Resident (80% LTV)</option>
                <option value="uae_national">UAE National (85% LTV)</option>
                <option value="non_resident">Non-Resident International</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1">Employment & Bank Profile</label>
              <select
                value={loanProfile}
                onChange={(e) => {
                  const p = e.target.value as typeof loanProfile;
                  setLoanProfile(p);
                  setEmployment(p === 'SE_FULL' || p === 'SE_LOW' ? 'self_employed' : 'salaried');
                }}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                {PROFILE_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1">Property Type</label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value as 'READY' | 'OFF_PLAN')}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="READY">Ready Property</option>
                <option value="OFF_PLAN">Off-Plan (50% Cap)</option>
              </select>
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
              <label className="block font-semibold mb-1">Total Credit Card Limits (AED)</label>
              <input
                type="number"
                value={creditCardLimits}
                onChange={(e) => setCreditCardLimits(e.target.value)}
                className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
          </div>

          {tab === 'proposal' && (
            <div className="space-y-4 mt-4 pt-4 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Transaction Purpose</label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as typeof txType)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="Resale">Resale</option>
                    <option value="Handover">Handover</option>
                    <option value="Buyout">Buyout</option>
                    <option value="Equity Release">Equity Release</option>
                    <option value="Buyout + Equity">Buyout + Equity</option>
                  </select>
                </div>
                {[
                  { label: 'Option A Bank', val: bank1, set: setBank1 },
                  { label: 'Option B Bank', val: bank2, set: setBank2 },
                  { label: 'Option C Bank', val: bank3, set: setBank3 },
                ].map((slot) => (
                  <div key={slot.label}>
                    <label className="block font-semibold mb-1">{slot.label}</label>
                    <select
                      value={slot.val}
                      onChange={(e) => slot.set(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    >
                      {PROPOSAL_BANK_CHOICES.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Custom Closing Fee Lines ({customFees.length})</span>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() =>
                      setCustomFees((prev) => [
                        ...prev,
                        { id: `${Date.now()}`, label: 'NOC / Courier Fee', mode: 'fixed', value: 1500, addVat: true },
                      ])
                    }
                  >
                    Add Custom Fee Line
                  </ActionButton>
                </div>
                {customFees.map((cf) => (
                  <div key={cf.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      value={cf.label}
                      onChange={(e) =>
                        setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, label: e.target.value } : x)))
                      }
                      className="sm:col-span-5 h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border"
                    />
                    <select
                      value={cf.mode}
                      onChange={(e) =>
                        setCustomFees((prev) =>
                          prev.map((x) => (x.id === cf.id ? { ...x, mode: e.target.value as CustomProposalFeeLine['mode'] } : x)),
                        )
                      }
                      className="sm:col-span-3 h-8 px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border"
                    >
                      <option value="fixed">Fixed AED</option>
                      <option value="pct_property">% Property</option>
                      <option value="pct_loan">% Loan</option>
                    </select>
                    <input
                      type="number"
                      value={cf.value}
                      onChange={(e) =>
                        setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, value: Number(e.target.value) || 0 } : x)))
                      }
                      className="sm:col-span-2 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border"
                    />
                    <label className="sm:col-span-1 flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cf.addVat}
                        onChange={(e) =>
                          setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, addVat: e.target.checked } : x)))
                        }
                      />
                      <span>VAT</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setCustomFees((prev) => prev.filter((x) => x.id !== cf.id))}
                      className="sm:col-span-1 text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={firstProperty}
                  onChange={(e) => setFirstProperty(e.target.checked)}
                  className="accent-[#0E6954]"
                />
                <span>First UAE Home</span>
              </label>
              <select
                value={preference}
                onChange={(e) => setPreference(e.target.value as 'all' | 'conventional' | 'islamic')}
                className="h-8 px-2.5 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
              >
                <option value="all">Conventional & Islamic Banks</option>
                <option value="islamic">Islamic Banks Only (Murabaha / Ijara)</option>
                <option value="conventional">Conventional Banks Only</option>
              </select>
              <div className="flex items-center gap-1.5">
                <span>Tenure (yrs):</span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={tenureYears}
                  onChange={(e) => setTenureYears(e.target.value)}
                  className="w-14 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                  {proposalRes && (
                    <ActionButton variant="secondary" size="md" icon={<FileDown className="w-4 h-4" />} onClick={exportProposalPdf}>
                      Export PDF
                    </ActionButton>
                  )}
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
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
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

      {tab === 'proposal' && proposalRes && (
        <div data-testid="proposal-results" className="space-y-4">
          <SectionCard
            title={`Official 3-Bank Proposal ${proposalRes.proposalNo || ''}`}
            subtitle={blindMode ? 'Blind Client Mode active (bank names masked as Option A / B / C)' : 'Ranked UAE Lender Comparison'}
            actions={<StatusBadge status="APPROVED" label={preference.toUpperCase()} />}
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {propOutcomes.map((out, idx) => {
                if (!out.ok || !('result' in out)) {
                  return (
                    <div
                      key={`err-${idx}`}
                      className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{out.bankCode || `Option ${idx + 1}`}</span>
                        <StatusBadge status="PENDING" label="N/A" />
                      </div>
                      <div className="text-[11px] text-amber-700">{(out.errors || []).join(' • ') || 'Profile not offered by this bank'}</div>
                    </div>
                  );
                }
                const r = out.result;
                const label = blindMode ? `Bank Option ${String.fromCharCode(65 + idx)}` : r.bank.name;
                return (
                  <div
                    key={r.bank.code}
                    className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{label}</span>
                      <StatusBadge
                        status="ACTIVE"
                        label={r.input.fixedRatePct != null ? fmtPct(r.input.fixedRatePct) : 'Variable'}
                      />
                    </div>
                    <div className="text-lg font-bold font-mono text-[#0E6954] dark:text-[#D7B158]" data-testid="proposal-emi">
                      {fmtMoney(r.first.emi)} / mo
                    </div>
                    <div className="text-[11px] opacity-80">
                      With Insurance: {fmtMoney(r.first.total)} / mo
                      {r.afterFixed ? ` • Follow-On: ${fmtMoney(r.afterFixed.emi)} / mo` : ''}
                    </div>
                    <div className="text-[11px] opacity-80">
                      Loan: {fmtMoney(r.loanAmountAed)} • Cash Needed: {fmtMoney(r.customerPaysAed)}
                    </div>
                    <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] space-y-1">
                      {(r.costLines || []).slice(0, 6).map((cl) => (
                        <div key={cl.key} className="flex justify-between text-[11px]">
                          <span className="truncate pr-2">{cl.label}</span>
                          <span className="font-mono font-semibold">{fmtMoney(cl.amountAed)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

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
              <span>Live CBUAE 5% Monthly DBR Relief:</span>
              <strong className="font-mono text-sm text-[#0E6954]">
                {fmtMoney(Math.max(0, ((Number(creditCardLimits) || 0) - (Number(newCardLimits) || 0)) * 0.05))} / mo
              </strong>
            </div>
          </div>

          {dbrRes?.impact && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <StatTile label="Limit Cancelled" value={fmtMoney(dbrRes.impact.limitReduced)} tone="navy" />
                <StatTile label="Monthly DBR Freed" value={`${fmtMoney(dbrRes.impact.monthlyDbrFreedAed)}/mo`} tone="emerald" />
                <StatTile label="Extra Mortgage Power" value={fmtMoney(dbrRes.impact.extraMortgageCapacityAed)} tone="gold" />
                <StatTile label="New Total Card Limits" value={fmtMoney(dbrRes.impact.newTotal)} tone="navy" />
              </div>

              {Array.isArray(dbrRes.checklist) && (
                <div className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5 text-xs">
                  <div className="font-bold text-xs mb-2">Credit Analyst Bank Statement Verification Checklist</div>
                  {dbrRes.checklist.map((item) => (
                    <div key={item} className="flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </SectionCard>
      )}

      {tab === 'rates' && (
        <SectionCard
          title="24-Bank UAE Mortgage Rate Matrix & EIBOR"
          subtitle={`3M EIBOR ${liveRates?.eibor?.threeMonth ?? 4.24}% • Showing profile: ${loanProfile}`}
          actions={
            <ActionButton variant="secondary" size="sm" loading={busy} icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={syncLiveRates}>
              Refresh Live EIBOR
            </ActionButton>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2.5 px-3">Lender</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Fixed Rate ({loanProfile})</th>
                  <th className="py-2.5 px-3">Margin + EIBOR</th>
                  <th className="py-2.5 px-3">Follow-On Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {rateRows.slice(0, 24).map((b) => {
                  const prof = b.profiles?.[loanProfile] || b.profiles?.STL;
                  return (
                    <tr key={b.code}>
                      <td className="py-2.5 px-3 font-bold flex items-center gap-2">
                        <Building2 className="w-3.5 h-3.5 text-[#0E6954]" />
                        {b.name}
                      </td>
                      <td className="py-2.5 px-3">{b.islamic ? 'Islamic' : 'Conventional'}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0E6954]">
                        {prof?.fixedRatePct != null ? fmtPct(prof.fixedRatePct) : 'Case by Case'}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        {prof?.followOnMarginPct != null ? `+${fmtPct(prof.followOnMarginPct)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        {prof?.liveFollowOnRatePct != null ? fmtPct(prof.liveFollowOnRatePct) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {tab === 'valuations' && (
        <div className="space-y-4">
          <SectionCard title="Order Bank Property Valuation">
            <form onSubmit={createValuation} className="grid grid-cols-1 sm:grid-cols-6 gap-3 text-xs">
              <select
                value={valCaseId}
                onChange={(e) => setValCaseId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="">Select Mortgage Case…</option>
                {casesList.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.case_number || `#${c.id}`} — {c.client_name || 'Case'}
                  </option>
                ))}
              </select>
              <select
                value={valBankId}
                onChange={(e) => setValBankId(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="">Select Bank…</option>
                {banksList.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input
                value={valCompany}
                onChange={(e) => setValCompany(e.target.value)}
                placeholder="RERA Panel Valuer"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="number"
                value={valFeeAed}
                onChange={(e) => setValFeeAed(e.target.value)}
                placeholder="Fee AED"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="number"
                value={valAppraisedAed}
                onChange={(e) => setValAppraisedAed(e.target.value)}
                placeholder="Appraised AED"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                Book Valuation
              </ActionButton>
            </form>
          </SectionCard>

          <SectionCard title="Bank Property Valuations" actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}>
            <div className="space-y-2 text-xs">
              {valuations.length === 0 ? (
                <div className="py-6 text-center text-[var(--bwos-muted,#516075)]">No valuation orders recorded yet.</div>
              ) : (
                valuations.map((v, i) => (
                  <div key={String(v.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
                    <div>
                      <div className="font-bold">{String(v.valuation_no || `VAL-${v.id}`)} • {String(v.valuation_company || 'Panel Valuer')}</div>
                      <div className="text-[11px] opacity-75">Status: {String(v.status || 'Requested')}</div>
                    </div>
                    <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(Number(v.valued_amount_aed || 0))}</div>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
