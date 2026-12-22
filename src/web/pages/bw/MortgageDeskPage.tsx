import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  AlertTriangle,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Building2,
  Calculator,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  FileText,
  Landmark,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { UAE_BANKS } from '@shared/mortgage/banks';
import { cbuaeLtvCapBasis, type EligibilityCheckStatus, type EligibilityDetailedSummary, type EligibilityRow } from '@shared/mortgage/eligibility';
import { earlySettlementCapAed, isBuyout, isCustomBankCode, trusteeFeeForValue, type CustomProposalFeeLine, type LoanProfile, type ProcessingFeeMode, type ProcessingFeeVatMode } from '@shared/mortgage/proposal-sheet';
import {
  ALL_24_BANK_CHOICES,
  applyLoanProfile,
  applySeMethod,
  bankLetter,
  buildEligibilityDocument,
  buildProposalDocument,
  calculateDeskProposal,
  computeFiveYearTco,
  defaultDeskState,
  evaluateDesk,
  maskDeskBankNames,
  numOr,
  PROFILE_OPTIONS,
  selectBankForSlot,
  setActiveBankCount,
  STANDARD_POLICY,
  topBanksToSlots,
  type BankSlotConfig,
  type DeskProposalPayload,
  type DeskState,
  type LoanBasis,
  type SlotTuple,
} from '@shared/mortgage/desk';
import { apiGet, apiPost, downloadAuthPostFile } from '../../lib/api';
import { useLiveMarketRates } from '../../hooks/useLiveMarketRates';
import { fmtMoney, fmtPct } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { useUiCustomization } from '../../lib/uiCustomization';
import {
  AnimatedNumber,
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { CreditStatementDesk } from '../../components/mortgage/CreditStatementDesk';
import { LiveRatesAdminDesk, type LiveRatesApiPayload } from '../../components/mortgage/LiveRatesAdminDesk';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { FormCustomiser, useFormCustomisation } from '../../components/office/FormCustomiser';
import { CustomColumnsManager, ExtraTd, ExtraTh, useCustomColumns } from '../../components/office/CustomColumns';
import { CustomSectionBlocks } from '../../components/office/CustomSectionBlocks';
import { EditableUiBlock } from '../../context/UiCustomiserContext';
import { PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

const PROFILE_BUILTIN_FIELDS = [
  { key: 'clientName', label: 'Client Full Name' },
  { key: 'residency', label: 'Residency Status' },
  { key: 'loanProfile', label: 'Employment & Bank Profile' },
  { key: 'propertyType', label: 'Property Type' },
  { key: 'propertyValue', label: 'Property Value (AED)' },
  { key: 'monthlyIncome', label: 'Monthly Income (AED)' },
  { key: 'existingEmis', label: 'Existing Monthly EMIs (AED)' },
  { key: 'creditCardLimits', label: 'Total Credit Card Limits (AED)' },
];

const CHECK_TONE: Record<EligibilityCheckStatus, { box: string; icon: typeof CheckCircle2; icon_class: string }> = {
  pass: {
    box: 'border-emerald-300 border-l-emerald-500 bg-emerald-50/80 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100',
    icon: CheckCircle2,
    icon_class: 'text-emerald-600',
  },
  warn: {
    box: 'border-amber-300 border-l-amber-500 bg-amber-50/80 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100',
    icon: AlertTriangle,
    icon_class: 'text-amber-600',
  },
  fail: {
    box: 'border-red-300 border-l-red-500 bg-red-50/80 text-red-950 dark:border-red-800 dark:bg-red-950/30 dark:text-red-100',
    icon: XCircle,
    icon_class: 'text-red-600',
  },
};

const REC_TONE: Record<'go' | 'fix' | 'option', { label: string; box: string; dot: string; chip: string }> = {
  go: {
    label: 'Next step',
    box: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20',
    dot: 'bg-emerald-600',
    chip: 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-200',
  },
  fix: {
    label: 'Fix',
    box: 'border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20',
    dot: 'bg-red-600',
    chip: 'bg-red-600/15 text-red-800 dark:text-red-200',
  },
  option: {
    label: 'Option',
    box: 'border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/20',
    dot: 'bg-sky-600',
    chip: 'bg-sky-600/15 text-sky-800 dark:text-sky-200',
  },
};

/** Green for banks that lend (full or reduced), red for banks that cannot, grey where the rate must be asked. */
function verdictRowClass(verdict: EligibilityRow['verdict']): string {
  if (verdict === 'Eligible' || verdict === 'Limited by DBR') return 'bg-emerald-50/70 hover:bg-emerald-100/70 dark:bg-emerald-950/20';
  if (verdict === 'Rate not in sheet') return 'hover:bg-black/[0.02]';
  return 'bg-red-50/70 hover:bg-red-100/70 dark:bg-red-950/20';
}

function verdictEdgeClass(verdict: EligibilityRow['verdict']): string {
  if (verdict === 'Eligible') return 'shadow-[inset_4px_0_0_#059669]';
  if (verdict === 'Limited by DBR') return 'shadow-[inset_4px_0_0_#d97706]';
  if (verdict === 'Rate not in sheet') return 'shadow-[inset_4px_0_0_#94a3b8]';
  return 'shadow-[inset_4px_0_0_#dc2626]';
}

/** The typed amount with thousands separators under a number box, so 1000000 is not read as a billion. */
function AmountHint({ value }: { value: string }) {
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n === 0) return null;
  return <div className="mt-1 text-[11px] font-mono text-[var(--bwos-muted,#5E6B7B)]">AED {n.toLocaleString('en-US', { maximumFractionDigits: 2 })}</div>;
}

export function MortgageDeskPage() {
  const toast = useToast();
  const { user } = useMeta();
  const { prefs } = useUiCustomization();
  const profileFormCustom = useFormCustomisation('mortgage-desk-profile');
  const eligColumns = useCustomColumns('mortgage-desk-eligibility');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<'eligibility' | 'proposal' | 'dbr' | 'rates' | 'valuations'>('eligibility');

  // Everything typed on the desk: one object, so eligibility, the proposal and the previews always read the same figures.
  const [desk, setDesk] = useState<DeskState>(() => ({
    ...defaultDeskState(),
    permanentRef: (searchParams.get('ref') || '').trim().toUpperCase(),
    blindMode: prefs.blindModeDefault,
  }));
  const patchDesk = (patch: Partial<DeskState>) => setDesk((d) => ({ ...d, ...patch }));
  const {
    permanentRef, clientName, residency, employment, loanProfile, propertyType, firstProperty, propertyValue, monthlyIncome, annualBonus,
    annualRental, existingEmis, creditCardLimits, tenureYears, ageYears, preference, stressMode, stressAddPct, customStressRatePct,
    customDbrCapPct, customLtvCapPct, customIncomeMultiple, customMaxAgeYears, bonusCreditPct, rentalCreditPct, seMethod, seCtoCreditPct,
    seLowDocCreditPct, seTurnover12m, seNetProfitY1, seNetProfitY2, seSharePct, txType, slots, dldPct, dldAdminAed, trusteeFeeOverride,
    mortgageRegPct, mortgageRegAdminAed, agencyPct, mandateFeeAed, customFees, loanBasis, customLoanAed, existingSettlementAed, blindMode,
  } = desk;
  const field =
    <K extends keyof DeskState>(key: K) =>
    (value: DeskState[K] | ((prev: DeskState[K]) => DeskState[K])) =>
      setDesk((d) => ({ ...d, [key]: typeof value === 'function' ? (value as (prev: DeskState[K]) => DeskState[K])(d[key]) : value }));
  const setPermanentRef = field('permanentRef');
  const setLinkedLeadId = field('linkedLeadId');
  const setLinkedCaseId = field('linkedCaseId');
  const setClientName = field('clientName');
  const setResidency = field('residency');
  const setEmployment = field('employment');
  const setLoanProfile = field('loanProfile');
  const setPropertyType = field('propertyType');
  const setFirstProperty = field('firstProperty');
  const setPropertyValue = field('propertyValue');
  const setMonthlyIncome = field('monthlyIncome');
  const setAnnualBonus = field('annualBonus');
  const setAnnualRental = field('annualRental');
  const setExistingEmis = field('existingEmis');
  const setCreditCardLimits = field('creditCardLimits');
  const setTenureYears = field('tenureYears');
  const setAgeYears = field('ageYears');
  const setPreference = field('preference');
  const setStressMode = field('stressMode');
  const setStressAddPct = field('stressAddPct');
  const setCustomStressRatePct = field('customStressRatePct');
  const setCustomDbrCapPct = field('customDbrCapPct');
  const setCustomLtvCapPct = field('customLtvCapPct');
  const setCustomIncomeMultiple = field('customIncomeMultiple');
  const setCustomMaxAgeYears = field('customMaxAgeYears');
  const setBonusCreditPct = field('bonusCreditPct');
  const setRentalCreditPct = field('rentalCreditPct');
  const setSeCtoCreditPct = field('seCtoCreditPct');
  const setSeLowDocCreditPct = field('seLowDocCreditPct');
  const setSeTurnover12m = field('seTurnover12m');
  const setSeNetProfitY1 = field('seNetProfitY1');
  const setSeNetProfitY2 = field('seNetProfitY2');
  const setSeSharePct = field('seSharePct');
  const setTxType = field('txType');
  const setSlots = field('slots');
  const setDldPct = field('dldPct');
  const setDldAdminAed = field('dldAdminAed');
  const setTrusteeFeeOverride = field('trusteeFeeOverride');
  const setMortgageRegPct = field('mortgageRegPct');
  const setMortgageRegAdminAed = field('mortgageRegAdminAed');
  const setAgencyPct = field('agencyPct');
  const setMandateFeeAed = field('mandateFeeAed');
  const setCustomFees = field('customFees');
  const setLoanBasis = field('loanBasis');
  const setCustomLoanAed = field('customLoanAed');
  const setExistingSettlementAed = field('existingSettlementAed');
  const setBlindMode = field('blindMode');
  const [leadsCatalog, setLeadsCatalog] = useState<
    Array<{ id: number; lead_no?: string; permanent_ref?: string; company?: string; property_value_aed?: number; monthly_income_aed?: number }>
  >([]);


  // Collapsible Custom Policy Overrides Panel (Desk 1)
  const [showOverrides, setShowOverrides] = useState(false);

  const [expandedSlotIdx, setExpandedSlotIdx] = useState<number | null>(null);

  // API Results
  const [proposalRes, setProposalRes] = useState<{
    proposalNo?: string;
    leadRef?: string | null;
    /** Inputs the saved proposal was made from, to tell whether the screen has changed since. */
    signature?: string;
  } | null>(null);
  const {
    data: liveRates,
    syncing: ratesSyncing,
    refresh: refreshLiveRates,
    eibor3m,
    eibor1m,
    eibor6m,
    baseRate: liveBaseRate,
    effectiveDate: liveEffectiveDate,
    isLive: ratesAreLive,
    sourceKind: ratesSourceKind,
    banks: livePanelBanks,
  } = useLiveMarketRates();
  const [valuations, setValuations] = useState<Array<Record<string, unknown>>>([]);
  const [casesList, setCasesList] = useState<Array<{ id: number; case_number?: string; client_name?: string }>>([]);
  const [banksList, setBanksList] = useState<Array<{ id: number; name: string }>>([]);
  const [valCaseId, setValCaseId] = useState('');
  const [valBankId, setValBankId] = useState('');
  const [valCompany, setValCompany] = useState('');
  const [valFeeAed, setValFeeAed] = useState('3150');
  const [valAppraisedAed, setValAppraisedAed] = useState('');

  const [busy, setBusy] = useState(false);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const displayClient = clientName.trim() || 'Mortgage Desk Client';
  const advisorName = user?.name || 'Betterway Advisory Desk';
  const advisorEmail = user?.email || 'info@betterwaymortgages.ae';

  const reloadLiveRates = useCallback(async () => {
    await refreshLiveRates(false);
  }, [refreshLiveRates]);

  // Load ref prefill from ?ref=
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

  // Load demo scenario prefill from ?scenario=...&propertyValue=...&salary=...&residency=...&employment=...
  useEffect(() => {
    const scenarioCode = (searchParams.get('scenario') || '').trim();
    const pv = searchParams.get('propertyValue');
    const sal = searchParams.get('salary');
    const resParam = searchParams.get('residency');
    const empParam = searchParams.get('employment');
    const cName = searchParams.get('clientName');
    const tenParam = searchParams.get('tenure');
    if (!scenarioCode && !pv && !sal && !resParam && !empParam) return;
    if (scenarioCode && !searchParams.get('ref')) setPermanentRef(scenarioCode.toUpperCase());
    if (cName) setClientName(cName);
    if (pv && Number(pv) > 0) setPropertyValue(String(Math.round(Number(pv))));
    if (sal && Number(sal) > 0) setMonthlyIncome(String(Math.round(Number(sal))));
    if (tenParam && Number(tenParam) > 0) setTenureYears(String(Math.min(25, Math.max(5, Math.round(Number(tenParam))))));
    if (resParam === 'uae_national' || resParam === 'expat_resident' || resParam === 'non_resident') {
      setResidency(resParam);
      if (resParam === 'non_resident') setLoanProfile('NR');
    }
    if (empParam === 'salaried' || empParam === 'self_employed') {
      setEmployment(empParam);
      if (empParam === 'self_employed' && resParam !== 'non_resident') setLoanProfile('SE_FULL');
      else if (empParam === 'salaried' && resParam !== 'non_resident') setLoanProfile('STL');
    }
  }, [searchParams]);

  useEffect(() => {
    Promise.all([
      apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/mortgage-desk/valuations').catch(() => null),
      apiGet<{ rows?: Array<{ id: number; case_number?: string; client_name?: string }> }>('/api/e/mortgage_cases?limit=40').catch(() => null),
      apiGet<{ rows?: Array<{ id: number; name: string }> }>('/api/e/banks?limit=30').catch(() => null),
      apiGet<{ rows?: typeof leadsCatalog }>('/api/e/leads?limit=60').catch(() => null),
    ]).then(([vals, cases, banks, leads]) => {
      if (vals) setValuations(vals.rows || []);
      if (cases?.rows) {
        setCasesList(cases.rows);
        if (cases.rows[0]) setValCaseId(String(cases.rows[0].id));
      }
      if (banks?.rows) {
        setBanksList(banks.rows);
        if (banks.rows[0]) setValBankId(String(banks.rows[0].id));
      }
      if (leads?.rows) setLeadsCatalog(leads.rows);
    });
  }, []);

  const rates = useMemo(
    () => ({
      eibor: liveRates?.eibor
        ? { ...liveRates.eibor, oneMonth: eibor1m ?? undefined, threeMonth: eibor3m ?? undefined, sixMonth: eibor6m ?? undefined }
        : undefined,
      banks: livePanelBanks,
    }),
    [liveRates?.eibor, eibor1m, eibor3m, eibor6m, livePanelBanks],
  );

  // Always the live result: the server runs the same shared engine, so a saved run can never hide later edits.
  const elig = useMemo(() => evaluateDesk(desk, livePanelBanks), [desk, livePanelBanks]);
  const { summary: activeSummary, rows: all24EligRows, assessment: eligAssessment } = elig;
  const maskBankNames = (text: string) => maskDeskBankNames(text, all24EligRows, blindMode);

  // Live proposal: every edit re-computes here, and this is what the preview, studio and Excel show.
  const proposal = useMemo(() => calculateDeskProposal(desk, elig.summary, rates.eibor), [desk, elig, rates]);
  const { plan: loanPlan, bestIdx: bestProposalIdx, activeSlots: activeProposalSlots, outcomes: propOutcomes } = proposal;
  const savedProposalIsCurrent = Boolean(proposalRes?.proposalNo && proposalRes.signature === proposal.signature);
  const advisor = { name: advisorName, email: advisorEmail };

  async function runEligibility() {
    setBusy(true);
    try {
      const res = await apiPost<{ ok?: boolean; summary?: EligibilityDetailedSummary; banks?: EligibilityRow[] }>(
        '/api/mortgage-desk/eligibility',
        elig.input,
      );
      const serverLoan = Math.round(res?.summary?.recommendedLoanAed ?? 0);
      const serverCash = Math.round(res?.summary?.handover?.totalCashAtHandoverAed ?? 0);
      const liveLoan = Math.round(activeSummary.recommendedLoanAed);
      const liveCash = Math.round(activeSummary.handover.totalCashAtHandoverAed);
      if (Math.abs(serverLoan - liveLoan) > 1 || Math.abs(serverCash - liveCash) > 1) {
        toast.warn(
          `Server check differs from the live preview (loan ${fmtMoney(serverLoan)} vs ${fmtMoney(liveLoan)}, cash ${fmtMoney(serverCash)} vs ${fmtMoney(liveCash)}). Refresh rates and re-check.`,
        );
      } else {
        toast.success('CBUAE eligibility verified on server — matches the live preview');
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function generateProposal() {
    setBusy(true);
    try {
      const { payload, signature } = proposal;
      const res = await apiPost<typeof proposalRes>('/api/mortgage-desk/proposal', payload satisfies DeskProposalPayload);
      setProposalRes(res ? { ...res, signature } : res);
      toast.success(`Official 3-Bank Proposal ${res?.proposalNo || ''} saved to DB`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  function pushTopBanksToProposal() {
    const next = topBanksToSlots(desk, all24EligRows, rates);
    if (next) setSlots(next);
    setTab('proposal');
    toast.success('Top-ranked eligible lenders pushed to 3-Bank Proposal Studio');
  }

  const openEligibilityStudio = () => setStudioDoc(buildEligibilityDocument(desk, elig, advisor));

  const openProposalStudio = () =>
    setStudioDoc(
      buildProposalDocument(desk, proposal, advisor, {
        proposalNo: proposalRes?.proposalNo,
        leadRef: proposalRes?.leadRef,
        isCurrent: savedProposalIsCurrent,
      }),
    );

  async function exportProposalExcel() {
    try {
      await downloadAuthPostFile('/api/utilities/proposal-excel', proposal.payload, 'Betterway-3Bank-Proposal.xlsx');
      toast.success('Proposal Excel workbook (.xlsx) downloaded');
    } catch (err) {
      toast.error(err);
    }
  }

  async function createValuation(e: React.FormEvent) {
    e.preventDefault();
    if (!valCaseId || !valBankId) {
      toast.warn('Select both Mortgage Case and Lending Bank');
      return;
    }
    if (!valCompany.trim()) {
      toast.warn('Enter the valuation company');
      return;
    }
    try {
      await apiPost('/api/mortgage-desk/valuations', {
        mortgage_case_id: Number(valCaseId),
        bank_id: Number(valBankId),
        valuation_company: valCompany.trim(),
        fee_aed: Math.max(0, numOr(valFeeAed, 0)),
        valued_amount_aed: Math.max(0, numOr(valAppraisedAed, 0)),
        status: 'Requested',
      });
      const vals = await apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/mortgage-desk/valuations');
      setValuations(vals?.rows || []);
      toast.success('Bank valuation order logged');
    } catch (err) {
      toast.error(err);
    }
  }

  function updateSlot(idx: number, patch: Partial<BankSlotConfig>) {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)) as SlotTuple);
  }

  function toggleSlotEnabled(idx: number) {
    if (slots[idx]!.enabled && activeProposalSlots.length <= 1) {
      toast.warn('Keep at least 1 bank option active in the proposal');
      return;
    }
    updateSlot(idx, { enabled: !slots[idx]!.enabled });
  }

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="CBUAE Revenue & Underwriting Engine"
        title="UAE Mortgage Desk"
        subtitle="Full 24-Bank CBUAE Eligibility with Policy Overrides, 3-Bank Proposal Studio, Credit & CTO Statement Desk, and 4-Tab Live Rates Admin."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CorporateActionButton
              variant="secondary"
              size="sm"
              icon={blindMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              onClick={() => setBlindMode((v) => !v)}
            >
              {blindMode ? 'Blind-Bank ON' : 'Named Banks'}
            </CorporateActionButton>
            {permanentRef && (
              <Link to={`/coordinator?ref=${encodeURIComponent(permanentRef)}`}>
                <CorporateActionButton variant="obsidian" size="sm" icon={<ArrowUpRight className="w-3.5 h-3.5" />}>
                  Open Case Login ({permanentRef})
                </CorporateActionButton>
              </Link>
            )}
          </div>
        }
      />

      {/* Live CBUAE EIBOR & 24-Bank Pricing Strip */}
      <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[#070E1A] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill
            label={ratesSourceKind === 'ADMIN_OVERRIDE' ? 'ADMIN OVERRIDE' : ratesAreLive ? 'LIVE CBUAE' : 'SYNCED'}
            tone={ratesSourceKind === 'ADMIN_OVERRIDE' ? 'gold' : 'ongoing'}
          />
          <span className="font-mono">
            3M EIBOR: <strong className="text-[#ECD9A2]">{eibor3m != null ? `${eibor3m.toFixed(4)}%` : '—'}</strong>
          </span>
          <span className="font-mono text-slate-300">
            1M: {eibor1m != null ? `${eibor1m.toFixed(4)}%` : '—'} · 6M: {eibor6m != null ? `${eibor6m.toFixed(4)}%` : '—'}
          </span>
          <span className="font-mono text-slate-300">
            Base: {liveBaseRate != null ? `${liveBaseRate.toFixed(2)}%` : '—'}
          </span>
          {liveEffectiveDate && (
            <span className="text-[11px] text-slate-300 font-mono">Fixing {liveEffectiveDate}</span>
          )}
        </div>
        <CorporateActionButton
          variant="gold"
          size="sm"
          loading={ratesSyncing}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
          onClick={async () => {
            const res = await refreshLiveRates(true);
            if (res?.eibor?.threeMonth) {
              toast.success(`Synced CBUAE EIBOR (${res.eibor.effectiveDate || res.eibor.asOfDate} · 3M ${Number(res.eibor.threeMonth).toFixed(4)}%)`);
            }
          }}
        >
          Sync Live CBUAE Rates
        </CorporateActionButton>
      </div>

      <AnimatedTabRail
        layoutIdPrefix="mortgage-desk-main"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'eligibility', label: '1. CBUAE Eligibility', count: all24EligRows.length, testId: 'tab-eligibility' },
          { id: 'proposal', label: '2. 2–3 Bank Proposal Studio', count: activeProposalSlots.length, testId: 'tab-proposal' },
          { id: 'dbr', label: '3. Credit & Statement Desk', testId: 'tab-dbr' },
          { id: 'rates', label: '4. Live Rates Admin', count: UAE_BANKS.length, testId: 'tab-rates' },
          { id: 'valuations', label: '5. Valuations', count: valuations.length, testId: 'tab-valuations' },
        ]}
      />

      {/* Shared Synchronized Borrower & Property Bar across Desks 1-3 */}
      {(tab === 'eligibility' || tab === 'proposal' || tab === 'dbr') && (
        <SectionCard
          title="Borrower & Property Profile"
          subtitle="Permanent BW-REF synchronized across Eligibility, 3-Bank Proposal & Credit Statement Desks"
          actions={
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <FormCustomiser
                form="mortgage-desk-profile"
                title="Borrower & Property Profile Fields"
                builtIns={PROFILE_BUILTIN_FIELDS}
                allowAllStaff
                buttonLabel="Customise Fields"
              />
              <select
                value=""
                onChange={(e) => {
                  const chosen = leadsCatalog.find((l) => String(l.id) === e.target.value);
                  if (!chosen) return;
                  const ref = (chosen.permanent_ref || chosen.lead_no || '').toUpperCase();
                  setPermanentRef(ref);
                  setLinkedLeadId(chosen.id);
                  if (chosen.company) setClientName(chosen.company);
                  if (chosen.property_value_aed && Number(chosen.property_value_aed) > 0) {
                    setPropertyValue(String(Math.round(Number(chosen.property_value_aed))));
                  }
                  if (chosen.monthly_income_aed && Number(chosen.monthly_income_aed) > 0) {
                    setMonthlyIncome(String(Math.round(Number(chosen.monthly_income_aed))));
                  }
                  toast.success(`Linked lead ${ref || chosen.company}`);
                }}
                aria-label="Link Existing Lead"
                className="h-8 max-w-[180px] px-2 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[11px]"
              >
                <option value="">Link Existing Lead…</option>
                {leadsCatalog.map((l) => (
                  <option key={l.id} value={l.id}>
                    {(l.permanent_ref || l.lead_no || `L-${l.id}`) + ' — ' + (l.company || 'Lead')}
                  </option>
                ))}
              </select>
              <input
                value={permanentRef}
                onChange={(e) => setPermanentRef(e.target.value.toUpperCase())}
                placeholder="BW-REF-2026-XXXXXX"
                aria-label="Permanent Ref #"
                className="h-8 w-44 px-2.5 rounded-lg font-mono text-[11px] font-bold bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/50 placeholder:text-[#D7B158]/50"
              />
            </div>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {profileFormCustom.isFieldVisible('clientName') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('clientName', 'Client Full Name')}</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            )}
            {profileFormCustom.isFieldVisible('residency') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('residency', 'Residency Status')}</label>
                <select
                  value={residency}
                  onChange={(e) => setResidency(e.target.value as typeof residency)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="expat_resident">UAE Expat Resident (80% LTV)</option>
                  <option value="uae_national">UAE National (85% LTV)</option>
                  <option value="non_resident">Non-Resident International (60% LTV)</option>
                </select>
              </div>
            )}
            {profileFormCustom.isFieldVisible('loanProfile') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('loanProfile', 'Employment & Bank Profile')}</label>
                <select
                  value={loanProfile}
                  onChange={(e) => patchDesk(applyLoanProfile(desk, e.target.value as LoanProfile))}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  {PROFILE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {profileFormCustom.isFieldVisible('propertyType') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('propertyType', 'Property Type')}</label>
                <select
                  value={propertyType}
                  onChange={(e) => setPropertyType(e.target.value as 'READY' | 'OFF_PLAN')}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="READY">Ready Property</option>
                  <option value="OFF_PLAN">Off-Plan (50% Cap)</option>
                </select>
              </div>
            )}
            {profileFormCustom.isFieldVisible('propertyValue') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('propertyValue', 'Property Value (AED)')}</label>
                <input
                  type="number"
                  value={propertyValue}
                  onChange={(e) => setPropertyValue(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <AmountHint value={propertyValue} />
              </div>
            )}
            {profileFormCustom.isFieldVisible('monthlyIncome') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('monthlyIncome', 'Monthly Income (AED)')}</label>
                <input
                  type="number"
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <AmountHint value={monthlyIncome} />
              </div>
            )}
            {profileFormCustom.isFieldVisible('existingEmis') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('existingEmis', 'Existing Monthly EMIs (AED)')}</label>
                <input
                  type="number"
                  value={existingEmis}
                  onChange={(e) => setExistingEmis(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <AmountHint value={existingEmis} />
              </div>
            )}
            {profileFormCustom.isFieldVisible('creditCardLimits') && (
              <div>
                <label className="block font-semibold mb-1">{profileFormCustom.fieldLabel('creditCardLimits', 'Total Credit Card Limits (AED)')}</label>
                <input
                  type="number"
                  value={creditCardLimits}
                  onChange={(e) => setCreditCardLimits(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <AmountHint value={creditCardLimits} />
              </div>
            )}
            {profileFormCustom.customFields.map((cf) => (
              <div key={cf.key}>
                <label className="block font-semibold mb-1">{cf.label}</label>
                {cf.type === 'select' ? (
                  <select
                    value={customFieldValues[cf.key] ?? ''}
                    onChange={(e) => setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    <option value="">Select…</option>
                    {(cf.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                    value={customFieldValues[cf.key] ?? ''}
                    onChange={(e) => setCustomFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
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
                <option value="all">Conventional & Islamic</option>
                <option value="islamic">Islamic Only</option>
                <option value="conventional">Conventional Only</option>
              </select>
              <label className="flex items-center gap-1">
                <span>Tenure:</span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={tenureYears}
                  onChange={(e) => setTenureYears(e.target.value)}
                  className="w-14 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border"
                />
                <span>yrs</span>
                {loanPlan.tenureAgeCapped && (
                  <span className="text-amber-700 font-semibold" title="Loan must end by the bank's maximum age">
                    (age cap: {Number(loanPlan.years.toFixed(1))} yrs)
                  </span>
                )}
              </label>
              <label className="flex items-center gap-1">
                <span>Age:</span>
                <input
                  type="number"
                  min={21}
                  max={70}
                  value={ageYears}
                  onChange={(e) => setAgeYears(e.target.value)}
                  className="w-14 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border"
                />
              </label>
              {tab === 'eligibility' && (
                <button
                  type="button"
                  onClick={() => setShowOverrides((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#D7B158]/50 bg-[#FAF5E8] text-[#8A6518] font-bold cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Policy Overrides {activeSummary.appliedRules.hasCustomOverrides ? '(Active)' : ''}
                  {showOverrides ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tab === 'eligibility' && (
                <>
                  <CorporateActionButton
                    variant="secondary"
                    size="sm"
                    icon={<FileText className="w-3.5 h-3.5" />}
                    onClick={openEligibilityStudio}
                  >
                    Preview Studio
                  </CorporateActionButton>
                  <CorporateActionButton
                    variant="gold"
                    size="sm"
                    icon={<ArrowRight className="w-3.5 h-3.5" />}
                    onClick={pushTopBanksToProposal}
                  >
                    Push to 3-Bank Proposal
                  </CorporateActionButton>
                  <CorporateActionButton
                    data-testid="run-eligibility-btn"
                    variant="primary"
                    size="sm"
                    loading={busy}
                    icon={<Calculator className="w-3.5 h-3.5" />}
                    onClick={runEligibility}
                  >
                    Run CBUAE Eligibility
                  </CorporateActionButton>
                </>
              )}
              {tab === 'proposal' && (
                <>
                  <CorporateActionButton variant="secondary" size="sm" icon={<FileSpreadsheet className="w-3.5 h-3.5" />} onClick={exportProposalExcel}>
                    Excel .xlsx
                  </CorporateActionButton>
                  <CorporateActionButton variant="gold" size="sm" icon={<FileText className="w-3.5 h-3.5" />} onClick={openProposalStudio}>
                    Preview Studio (PDF/Word/PNG/WA)
                  </CorporateActionButton>
                  <CorporateActionButton
                    data-testid="generate-proposal-btn"
                    variant="primary"
                    size="sm"
                    loading={busy}
                    icon={<FileDown className="w-3.5 h-3.5" />}
                    onClick={generateProposal}
                  >
                    Save 3-Bank Proposal
                  </CorporateActionButton>
                </>
              )}
            </div>
          </div>

          {/* Collapsible Custom Policy Overrides Panel */}
          {tab === 'eligibility' && showOverrides && (
            <div className="mt-4 pt-4 border-t border-[#D7B158]/40 bg-[#FAF9F4] -mx-4 px-4 pb-3 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#070E1A]">CBUAE & Bank Policy Overrides (Live Recalculation)</span>
                <button
                  type="button"
                  onClick={() => patchDesk(STANDARD_POLICY)}
                  className="text-[11px] font-semibold text-[#0E6954] underline cursor-pointer"
                >
                  Reset to CBUAE Standard
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Stress Mode</label>
                  <select value={stressMode} onChange={(e) => setStressMode(e.target.value as 'buffer' | 'fixed')} className="w-full h-8 px-2 rounded-lg border bg-white">
                    <option value="buffer">Rate + Buffer %</option>
                    <option value="fixed">Fixed Stress Rate %</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{stressMode === 'fixed' ? 'Custom Stress %' : 'Stress Buffer %'}</label>
                  <input
                    type="number"
                    step="0.1"
                    value={stressMode === 'fixed' ? customStressRatePct : stressAddPct}
                    onChange={(e) => (stressMode === 'fixed' ? setCustomStressRatePct(e.target.value) : setStressAddPct(e.target.value))}
                    className="w-full h-8 px-2 rounded-lg font-mono border bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">DBR Cap %</label>
                  <input type="number" value={customDbrCapPct} onChange={(e) => setCustomDbrCapPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Custom LTV Cap %</label>
                  <input type="number" placeholder="Auto" value={customLtvCapPct} onChange={(e) => setCustomLtvCapPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Income Multiple (×)</label>
                  <input type="number" placeholder="7x / 8x" value={customIncomeMultiple} onChange={(e) => setCustomIncomeMultiple(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Max Retirement Age</label>
                  <input type="number" placeholder="65 / 70" value={customMaxAgeYears} onChange={(e) => setCustomMaxAgeYears(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Annual Bonus (AED)</label>
                  <input type="number" value={annualBonus} onChange={(e) => setAnnualBonus(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Bonus Credit %</label>
                  <input type="number" value={bonusCreditPct} onChange={(e) => setBonusCreditPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Annual Rental (AED)</label>
                  <input type="number" value={annualRental} onChange={(e) => setAnnualRental(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Rental Credit %</label>
                  <input type="number" value={rentalCreditPct} onChange={(e) => setRentalCreditPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                </div>
                {employment === 'self_employed' && (
                  <>
                    <div>
                      <label className="block font-semibold mb-1">SE Method</label>
                      <select
                        value={seMethod}
                        onChange={(e) => patchDesk(applySeMethod(desk, e.target.value as DeskState['seMethod']))}
                        className="w-full h-8 px-2 rounded-lg border bg-white"
                      >
                        <option value="turnover_12m">CTO Turnover %</option>
                        <option value="audited_net_profit">2Y Audited Profit</option>
                        <option value="bank_credits_low_doc">6M Low-Doc Credits</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">SE CTO Margin %</label>
                      <input type="number" value={seCtoCreditPct} onChange={(e) => setSeCtoCreditPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">12M Turnover AED</label>
                      <input type="number" value={seTurnover12m} onChange={(e) => setSeTurnover12m(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">6M Low-Doc Credit %</label>
                      <input type="number" value={seLowDocCreditPct} onChange={(e) => setSeLowDocCreditPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Net Profit Y1 / Y2</label>
                      <div className="flex gap-1">
                        <input type="number" value={seNetProfitY1} onChange={(e) => setSeNetProfitY1(e.target.value)} className="w-1/2 h-8 px-1.5 rounded-lg font-mono border bg-white" />
                        <input type="number" value={seNetProfitY2} onChange={(e) => setSeNetProfitY2(e.target.value)} className="w-1/2 h-8 px-1.5 rounded-lg font-mono border bg-white" />
                      </div>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Shareholding %</label>
                      <input type="number" value={seSharePct} onChange={(e) => setSeSharePct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-white" />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </SectionCard>
      )}

      {/* DESK 1 — FULL ELIGIBILITY ENGINE */}
      {tab === 'eligibility' && (
        <div data-testid="eligibility-results" className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {(() => {
              // Each tile is green or red for THIS case, from the same checks as the verdict below.
              const st = (key: string) => eligAssessment.checks.find((c) => c.key === key)?.status;
              const eligible = eligAssessment.status !== 'not_eligible';
              const ltvSt = st('ltv');
              const dbrSt = st('existing_dbr');
              const stressSt = st('stressed_dbr');
              const stressCheck = eligAssessment.checks.find((c) => c.key === 'stressed_dbr');
              const prop = activeSummary.handover.propertyValueAed;
              const loanLtvPct = prop > 0 ? Math.floor((activeSummary.recommendedLoanAed / prop) * 100) : 0;
              return (
                <>
                  <MetricTile
                    label="Recommended Max Loan"
                    value={<AnimatedNumber value={activeSummary.recommendedLoanAed} prefix="AED " />}
                    hint={`${activeSummary.eligibleCount} core full-LTV lenders`}
                    status={eligible ? 'ok' : 'fail'}
                  />
                  <MetricTile
                    label="CBUAE Max LTV (this case)"
                    value={fmtPct(activeSummary.ltvCapPct, 0)}
                    hint={`${cbuaeLtvCapBasis(elig.input)} · Cap ${fmtMoney(activeSummary.maxLoanByLtvAed)} · Loan ${loanLtvPct}%`}
                    status={ltvSt === 'pass' ? 'ok' : 'fail'}
                    statusText={ltvSt === 'pass' ? 'Full LTV' : ltvSt === 'warn' ? `Only ${loanLtvPct}%` : 'No loan'}
                  />
                  <MetricTile
                    label="Existing DBR"
                    value={fmtPct(activeSummary.existingDbrPct)}
                    hint={`Debt Room: ${fmtMoney(activeSummary.emiRoomAed)}/mo (Cap ${activeSummary.appliedRules.dbrCapPct}%)`}
                    status={dbrSt === 'fail' ? 'fail' : 'ok'}
                    statusText={dbrSt === 'fail' ? 'Over cap' : `Within ${activeSummary.appliedRules.dbrCapPct}%`}
                  />
                  <MetricTile
                    label="Est. Monthly EMI"
                    value={<AnimatedNumber value={activeSummary.recommendedEmiAed} prefix="AED " />}
                    hint={`Handover Cash: ${fmtMoney(activeSummary.handover.totalCashAtHandoverAed)} · Stress DBR ${stressCheck?.value ?? '—'}`}
                    status={stressSt === 'pass' ? 'ok' : 'fail'}
                    statusText={stressSt === 'pass' ? 'Stress pass' : 'Stress fail'}
                  />
                </>
              );
            })()}
          </div>

          <div
            data-testid="eligibility-verdict"
            data-status={eligAssessment.status}
            className={`rounded-2xl border-2 p-4 ${
              eligAssessment.status === 'not_eligible'
                ? 'border-red-500/70 bg-red-50 text-red-950 dark:bg-red-950/40 dark:text-red-100'
                : 'border-emerald-500/70 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {eligAssessment.status === 'not_eligible' ? (
                  <XCircle className="w-8 h-8 shrink-0 text-red-600" aria-hidden />
                ) : (
                  <CheckCircle2 className="w-8 h-8 shrink-0 text-emerald-600" aria-hidden />
                )}
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider opacity-80">
                    Underwriting Verdict · {eligAssessment.status === 'not_eligible' ? 'Not eligible' : 'Eligible'}
                  </div>
                  <div className="text-base font-extrabold leading-snug">{eligAssessment.headline}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-white">{eligAssessment.passCount} passed</span>
                {eligAssessment.warnCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-2.5 py-1 text-white">{eligAssessment.warnCount} to watch</span>
                )}
                {eligAssessment.failCount > 0 && (
                  <span className="rounded-full bg-red-600 px-2.5 py-1 text-white">{eligAssessment.failCount} failed</span>
                )}
              </div>
            </div>
            <p className="mt-2 text-xs font-medium opacity-90">{maskBankNames(activeSummary.advisorRemark)}</p>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <SectionCard
              title="Eligibility Checks"
              subtitle="Green passes · amber needs attention · red blocks the loan. Updates as you edit any input."
            >
              <div data-testid="eligibility-checks" className="grid gap-2.5 sm:grid-cols-2">
                {eligAssessment.checks.map((c) => {
                  const tone = CHECK_TONE[c.status];
                  const Icon = tone.icon;
                  return (
                    <div
                      key={c.key}
                      data-testid={`elig-check-${c.key}`}
                      data-status={c.status}
                      className={`rounded-xl border border-l-4 p-3 ${tone.box}`}
                    >
                      <div className="flex items-start gap-2">
                        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone.icon_class}`} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                            <span className="text-xs font-bold">{c.label}</span>
                            <span className="font-mono text-[11px] font-semibold">{c.value}</span>
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-snug opacity-90">{maskBankNames(c.detail)}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </SectionCard>

            <SectionCard
              title="Recommendations"
              subtitle={
                eligAssessment.status === 'eligible'
                  ? 'Next steps to pre-approval'
                  : 'Each step with the exact figure needed; any one option closes the gap unless it says to combine'
              }
            >
              <ol data-testid="eligibility-recommendations" className="space-y-2">
                {eligAssessment.recommendations.map((r, idx) => (
                  <li
                    key={r.key}
                    data-testid={`elig-rec-${r.key}`}
                    className={`flex gap-3 rounded-xl border p-3 ${REC_TONE[r.tone].box}`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${REC_TONE[r.tone].dot}`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider ${REC_TONE[r.tone].chip}`}>
                          {REC_TONE[r.tone].label}
                        </span>
                        <strong className="text-xs">{maskBankNames(r.title)}</strong>
                      </div>
                      <p className="mt-0.5 text-[11.5px] leading-snug opacity-90">{maskBankNames(r.detail)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </SectionCard>
          </div>

          <SectionCard
            title={`UAE Bank Qualification Grid (${all24EligRows.length} banks evaluated)`}
            subtitle={blindMode ? 'Blind-Bank mode active — lender names masked' : 'Live CBUAE LTV, DBR & +Stress sizing across all UAE partner lenders'}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <CustomColumnsManager
                  scope="mortgage-desk-eligibility"
                  title="24-Bank Eligibility Grid Custom Columns"
                  allowAllStaff
                />
                <CorporateActionButton
                  variant="gold"
                  size="sm"
                  icon={<FileText className="w-3.5 h-3.5" />}
                  onClick={openEligibilityStudio}
                >
                  Edit / Hide / Export PDF
                </CorporateActionButton>
              </div>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                    <th className="py-2 px-2.5">UAE Bank</th>
                    <th className="py-2 px-2.5">Type</th>
                    <th className="py-2 px-2.5">Verdict</th>
                    <th className="py-2 px-2.5">Rate %</th>
                    <th className="py-2 px-2.5">Max Loan</th>
                    <th className="py-2 px-2.5">Monthly EMI</th>
                    <th className="py-2 px-2.5">Stressed DBR</th>
                    <th className="py-2 px-2.5 min-w-[220px]">Reason / Advice</th>
                    <ExtraTh c={eligColumns} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                  {all24EligRows.map((row, idx) => (
                    <tr
                      key={`${row.code}-${idx}`}
                      data-testid="elig-grid-row"
                      data-verdict={row.verdict}
                      className={verdictRowClass(row.verdict)}
                    >
                      <td className={`py-2.5 px-2.5 font-bold ${verdictEdgeClass(row.verdict)}`}>
                        {blindMode ? `UAE Bank Option ${idx + 1}` : row.name}
                      </td>
                      <td className="py-2.5 px-2.5">
                        <StatusPill label={row.islamic ? 'Islamic' : 'Conv.'} tone={row.islamic ? 'emerald' : 'slate'} />
                      </td>
                      <td className="py-2.5 px-2.5">
                        <StatusBadge
                          status={row.verdict === 'Eligible' ? 'APPROVED' : row.verdict === 'Limited by DBR' ? 'PENDING' : 'REJECTED'}
                          label={row.verdict}
                        />
                      </td>
                      <td className="py-2.5 px-2.5 font-mono">{row.ratePct !== null ? fmtPct(row.ratePct) : 'Manual'}</td>
                      <td
                        className={`py-2.5 px-2.5 font-mono font-semibold ${row.maxLoanAed > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}`}
                      >
                        {fmtMoney(row.maxLoanAed)}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono">{fmtMoney(row.emiAed)}</td>
                      <td
                        className={`py-2.5 px-2.5 font-mono ${row.maxLoanAed > 0 && row.stressedDbrPct <= activeSummary.appliedRules.dbrCapPct + 0.05 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}`}
                      >
                        {fmtPct(row.stressedDbrPct)}
                      </td>
                      <td className="py-2.5 px-2.5 text-[11px] leading-snug text-[var(--bwos-muted,#516075)]">{maskBankNames(row.note)}</td>
                      <ExtraTd c={eligColumns} rowId={row.code} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <CustomSectionBlocks scope="mortgage-desk" allowAllStaff compact />
        </div>
      )}

      {/* DESK 2 — FULL 2–3 BANK PROPOSAL STUDIO */}
      {tab === 'proposal' && (
        <div className="space-y-4">
          {/* Customise Fields & 1/2/3 Bank Slot Control Bar */}
          <EditableUiBlock
            id="mortgage-desk-proposal-bar"
            defaultTitle="Customise Fields & Preview"
            defaultSubtitle="Switch seamlessly between 1-Bank, 2-Bank, or 3-Bank proposals and open the full per-element Edit / Hide PDF Studio"
          >
            <div
              data-testid="proposal-customise-bar"
              className="rounded-2xl border border-[#D7B158]/45 bg-[#FAF5E8] dark:bg-[#070E1A] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[#070E1A] dark:text-[#ECD9A2] uppercase tracking-wider text-[10.5px]">
                  Proposal Banks:
                </span>
                {([1, 2, 3] as const).map((cnt) => {
                  const active = activeProposalSlots.length === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      data-testid={`proposal-bank-count-${cnt}`}
                      onClick={() => setSlots((prev) => setActiveBankCount(prev, cnt))}
                      className={`h-7 px-3 rounded-full text-[11px] font-bold cursor-pointer border transition ${
                        active
                          ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                          : 'bg-white dark:bg-white/10 text-[#070E1A] dark:text-white border-black/15 hover:border-[#0E6954]'
                      }`}
                    >
                      {cnt} {cnt === 1 ? 'Bank' : 'Banks'}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <FormCustomiser
                  form="mortgage-desk-profile"
                  title="Customise Mortgage Desk Fields"
                  builtIns={PROFILE_BUILTIN_FIELDS}
                  allowAllStaff
                  buttonLabel="Customise Fields"
                />
                <CorporateActionButton
                  variant="gold"
                  size="sm"
                  icon={<FileText className="w-3.5 h-3.5" />}
                  onClick={openProposalStudio}
                >
                  Open Edit / Hide Preview Studio ({activeProposalSlots.length}-Bank)
                </CorporateActionButton>
              </div>
            </div>
          </EditableUiBlock>

          {/* Bank Slot Pickers & Per-Bank Overrides */}
          <SectionCard
            title={`${activeProposalSlots.length}-Bank Configuration & Per-Bank Editable Overrides`}
            subtitle="Select from all 24 UAE banks or Custom Bank slot; hide or show any bank slot cleanly, or click Customize Terms to edit rates, margins, insurance, cashback or blind alias."
            actions={
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as typeof txType)}
                className="h-8 px-2.5 rounded-lg text-xs font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border"
              >
                <option value="Resale">Resale Purchase</option>
                <option value="Handover">Handover</option>
                <option value="Buyout">Buyout / Refinance</option>
                <option value="Equity Release">Equity Release</option>
                <option value="Buyout + Equity">Buyout + Equity</option>
              </select>
            }
          >
            <div className="mb-3 p-3 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] text-xs space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[10.5px] opacity-75">Loan quoted to every bank</label>
                  <select
                    data-testid="proposal-loan-basis"
                    value={loanBasis}
                    onChange={(e) => setLoanBasis(e.target.value as LoanBasis)}
                    className="h-8 px-2 rounded-lg border bg-[var(--bwos-surface-2,#F6F4EF)] font-semibold"
                  >
                    <option value="eligible">CBUAE eligible loan (income & DBR)</option>
                    <option value="max_ltv">Max LTV loan ({loanPlan.capPct}%)</option>
                    <option value="custom">Custom loan amount</option>
                  </select>
                </div>
                {loanBasis === 'custom' && (
                  <div>
                    <label className="block text-[10.5px] opacity-75">Loan Amount AED</label>
                    <input
                      type="number"
                      min={0}
                      value={customLoanAed}
                      placeholder={String(loanPlan.capLoanAed)}
                      onChange={(e) => setCustomLoanAed(e.target.value)}
                      className="w-36 h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                    />
                  </div>
                )}
                {isBuyout(txType) && (
                  <div>
                    <label className="block text-[10.5px] opacity-75">Current bank settlement fee AED</label>
                    <input
                      type="number"
                      min={0}
                      value={existingSettlementAed}
                      placeholder={`Cap est. ${Math.round(earlySettlementCapAed(loanPlan.loanAmountAed))}`}
                      onChange={(e) => setExistingSettlementAed(e.target.value)}
                      className="w-40 h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                    />
                  </div>
                )}
                <div className="font-mono text-[11px] leading-5">
                  Loan <strong>{fmtMoney(loanPlan.loanAmountAed)}</strong> · {loanPlan.financePct}% of {fmtMoney(loanPlan.propValue)} · cap {loanPlan.capPct}% ={' '}
                  {fmtMoney(loanPlan.capLoanAed)} · eligible {fmtMoney(loanPlan.eligibleLoanAed)} · tenure {Number(loanPlan.years.toFixed(1))} yrs
                  {loanPlan.tenureAgeCapped ? ' (age-capped)' : ''}
                </div>
              </div>
              {loanPlan.note && <div className="text-amber-700 font-semibold">{loanPlan.note}</div>}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
              {slots.map((slot, idx) => {
                const openEdit = expandedSlotIdx === idx;
                const liveIdx = slot.enabled ? slots.slice(0, idx + 1).filter((x) => x.enabled).length - 1 : -1;
                const liveOut = liveIdx >= 0 ? propOutcomes[liveIdx] : undefined;
                const liveResult = liveOut && liveOut.ok && 'result' in liveOut ? liveOut.result : null;
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3.5 space-y-2.5 transition ${
                      slot.enabled
                        ? 'border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)]'
                        : 'border-dashed border-slate-300 bg-black/[0.03] opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0E6954] uppercase tracking-wider text-[10.5px]">
                        Option {String.fromCharCode(65 + idx)} {!slot.enabled ? '(Hidden)' : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleSlotEnabled(idx)}
                          title={slot.enabled ? 'Hide this bank slot (switch to 2-Bank proposal)' : 'Include this bank slot'}
                          className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full border border-black/10 bg-white dark:bg-white/10 cursor-pointer"
                        >
                          {slot.enabled ? <Eye className="w-3 h-3 text-[#0E6954]" /> : <EyeOff className="w-3 h-3 text-slate-500" />}
                          {slot.enabled ? 'Included' : 'Hidden'}
                        </button>
                        {slot.enabled && (
                          <button
                            type="button"
                            onClick={() => setExpandedSlotIdx(openEdit ? null : idx)}
                            className="text-[11px] font-semibold text-[#070E1A] dark:text-[#ECD9A2] underline cursor-pointer"
                          >
                            {openEdit ? 'Hide Overrides' : 'Customize Terms'}
                          </button>
                        )}
                      </div>
                    </div>
                    <select
                      value={slot.bankCode}
                      onChange={(e) => setSlots(selectBankForSlot(desk, idx, e.target.value, rates))}
                      className="w-full h-9 px-2.5 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border font-semibold"
                    >
                      {ALL_24_BANK_CHOICES.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                    {isCustomBankCode(slot.bankCode) && (
                      <input
                        value={slot.customBankName}
                        onChange={(e) => updateSlot(idx, { customBankName: e.target.value })}
                        placeholder="Type Custom Bank Name"
                        className="w-full h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border"
                      />
                    )}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-[10px] opacity-75">Fixed %</label>
                        <input
                          type="number"
                          step="0.01"
                          value={slot.fixedRatePct}
                          onChange={(e) => updateSlot(idx, { fixedRatePct: e.target.value })}
                          className="w-full h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] opacity-75">Fixed Yrs</label>
                        <input
                          type="number"
                          min={1}
                          max={25}
                          value={slot.fixedYears}
                          onChange={(e) => updateSlot(idx, { fixedYears: e.target.value })}
                          className="w-full h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] opacity-75">Margin %</label>
                        <input
                          type="number"
                          step="0.01"
                          value={slot.revertMarginPct}
                          onChange={(e) => updateSlot(idx, { revertMarginPct: e.target.value })}
                          className="w-full h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                        />
                      </div>
                    </div>
                    {liveResult && (
                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono" data-testid={`slot-fees-${idx}`}>
                        <span title={liveResult.costLines.find((l) => l.key === 'processing')?.basis}>Processing: {fmtMoney(liveResult.processingFeeAed)}</span>
                        <span>Valuation: {fmtMoney(liveResult.costLines.find((l) => l.key === 'valuation')?.amountAed ?? 0)}</span>
                      </div>
                    )}

                    {openEdit && (
                      <div className="pt-2 border-t border-black/10 grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] opacity-75">EIBOR Tenor</label>
                          <select
                            value={slot.eiborTenorMonths}
                            onChange={(e) => updateSlot(idx, { eiborTenorMonths: e.target.value as '1' | '3' | '6' })}
                            className="w-full h-8 px-2 rounded-lg bg-white border"
                          >
                            <option value="1">1M EIBOR</option>
                            <option value="3">3M EIBOR</option>
                            <option value="6">6M EIBOR</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] opacity-75">Processing Fee Type</label>
                          <select
                            value={slot.processingFeeMode}
                            onChange={(e) => updateSlot(idx, { processingFeeMode: e.target.value as ProcessingFeeMode })}
                            className="w-full h-8 px-2 rounded-lg bg-white border"
                          >
                            <option value="percent">% of loan</option>
                            <option value="custom_flat">Flat AED</option>
                            <option value="waived">Waived</option>
                          </select>
                        </div>
                        {slot.processingFeeMode === 'percent' && (
                          <>
                            <div>
                              <label className="block text-[10px] opacity-75">Bank Processing Fee %</label>
                              <input
                                type="number"
                                step="0.05"
                                min={0}
                                value={slot.arrangementFeePct}
                                onChange={(e) => updateSlot(idx, { arrangementFeePct: e.target.value })}
                                className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] opacity-75">Processing Min AED</label>
                              <input
                                type="number"
                                min={0}
                                value={slot.processingFeeMinAed}
                                onChange={(e) => updateSlot(idx, { processingFeeMinAed: e.target.value })}
                                className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                              />
                            </div>
                          </>
                        )}
                        {slot.processingFeeMode === 'custom_flat' && (
                          <div>
                            <label className="block text-[10px] opacity-75">Processing Fee AED</label>
                            <input
                              type="number"
                              min={0}
                              value={slot.processingFeeCustomAed}
                              onChange={(e) => updateSlot(idx, { processingFeeCustomAed: e.target.value })}
                              className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                            />
                          </div>
                        )}
                        {slot.processingFeeMode !== 'waived' && (
                          <div>
                            <label className="block text-[10px] opacity-75">Processing VAT</label>
                            <select
                              value={slot.processingFeeVatMode}
                              onChange={(e) => updateSlot(idx, { processingFeeVatMode: e.target.value as ProcessingFeeVatMode })}
                              className="w-full h-8 px-2 rounded-lg bg-white border"
                            >
                              <option value="add_vat">+5% VAT on top</option>
                              <option value="vat_inclusive">VAT included</option>
                              <option value="no_vat">No VAT</option>
                            </select>
                          </div>
                        )}
                        <div>
                          <label className="block text-[10px] opacity-75">Valuation Fee AED (as quoted, 0 = waived)</label>
                          <input
                            type="number"
                            value={slot.valuationFeeAed}
                            onChange={(e) => updateSlot(idx, { valuationFeeAed: e.target.value })}
                            className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] opacity-75">Early Settlement %</label>
                          <input
                            type="number"
                            step="0.1"
                            value={slot.earlySettlementPct}
                            onChange={(e) => updateSlot(idx, { earlySettlementPct: e.target.value })}
                            className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] opacity-75">Life Ins. % / mo</label>
                          <input
                            type="number"
                            step="0.001"
                            value={slot.lifeInsMonthlyPct}
                            onChange={(e) => updateSlot(idx, { lifeInsMonthlyPct: e.target.value })}
                            className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] opacity-75">Prop. Ins. % / yr</label>
                          <input
                            type="number"
                            step="0.005"
                            value={slot.propInsAnnualPct}
                            onChange={(e) => updateSlot(idx, { propInsAnnualPct: e.target.value })}
                            className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] opacity-75">Cashback AED</label>
                          <input
                            type="number"
                            value={slot.cashbackAed}
                            onChange={(e) => updateSlot(idx, { cashbackAed: e.target.value })}
                            className="w-full h-8 px-2 rounded-lg font-mono bg-white border"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] opacity-75">Blind-Bank Alias</label>
                          <input
                            value={slot.blindAlias}
                            onChange={(e) => updateSlot(idx, { blindAlias: e.target.value })}
                            className="w-full h-8 px-2 rounded-lg bg-white border"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Editable Base DLD & Closing Fees */}
            <div className="mt-4 pt-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] space-y-3 text-xs">
              <div className="font-bold">Editable Base DLD, Trustee & Closing Fees</div>
              <div className="text-[10.5px] opacity-75">
                {txType === 'Resale'
                  ? 'Resale: DLD transfer fee and agency fee apply.'
                  : txType === 'Handover'
                    ? 'Handover: the 4% DLD fee was paid at Oqood registration, so DLD transfer and agency fees are not charged again. The trustee office fee stays on by default; untick "Charge trustee fee" if the bank\'s trustee centre does not charge it.'
                    : 'Refinance: no DLD transfer or agency fee; the current bank settlement fee is added instead.'}{' '}
                The same fees feed the eligibility cash figure, the preview, the studio and the Excel export.
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                <div>
                  <label className="block text-[10.5px] opacity-75">DLD Transfer %</label>
                  <input type="number" step="0.1" value={dldPct} onChange={(e) => setDldPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
                </div>
                <div>
                  <label className="block text-[10.5px] opacity-75">DLD Admin AED</label>
                  <input type="number" value={dldAdminAed} onChange={(e) => setDldAdminAed(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
                </div>
                <div>
                  <label className="block text-[10.5px] opacity-75">Trustee Fee AED</label>
                  <input
                    type="number"
                    placeholder={String(trusteeFeeForValue(Math.max(0, numOr(propertyValue, 0))))}
                    value={trusteeFeeOverride}
                    onChange={(e) => setTrusteeFeeOverride(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                  />
                  <label className="mt-1 flex items-center gap-1 text-[10px] opacity-80 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="charge-trustee-fee"
                      checked={trusteeFeeOverride.trim() !== '0'}
                      onChange={(e) => setTrusteeFeeOverride(e.target.checked ? '' : '0')}
                    />
                    Charge trustee fee
                  </label>
                </div>
                <div>
                  <label className="block text-[10.5px] opacity-75">Mortgage Reg %</label>
                  <input type="number" step="0.01" value={mortgageRegPct} onChange={(e) => setMortgageRegPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
                </div>
                <div>
                  <label className="block text-[10.5px] opacity-75">Mort. Admin AED</label>
                  <input type="number" value={mortgageRegAdminAed} onChange={(e) => setMortgageRegAdminAed(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
                </div>
                <div>
                  <label className="block text-[10.5px] opacity-75">Agency Fee %</label>
                  <input type="number" step="0.1" value={agencyPct} onChange={(e) => setAgencyPct(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
                </div>
                <div>
                  <label className="block text-[10.5px] opacity-75">Arrangement (Advisory) Fee AED</label>
                  <input type="number" value={mandateFeeAed} onChange={(e) => setMandateFeeAed(e.target.value)} className="w-full h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-semibold">Custom Extra Closing Lines ({customFees.length})</span>
                <CorporateActionButton
                  variant="secondary"
                  size="sm"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setCustomFees((prev) => [
                      ...prev,
                      { id: `${Date.now()}`, label: 'Developer NOC Fee', mode: 'fixed', value: 1500, addVat: true },
                    ])
                  }
                >
                  Add Custom Fee
                </CorporateActionButton>
              </div>
              {customFees.map((cf) => (
                <div key={cf.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    value={cf.label}
                    onChange={(e) => setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, label: e.target.value } : x)))}
                    className="col-span-5 h-8 px-2.5 rounded-lg border bg-[var(--bwos-surface-2,#F6F4EF)]"
                  />
                  <select
                    value={cf.mode}
                    onChange={(e) => setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, mode: e.target.value as CustomProposalFeeLine['mode'] } : x)))}
                    className="col-span-3 h-8 px-2 rounded-lg border bg-[var(--bwos-surface-2,#F6F4EF)]"
                  >
                    <option value="fixed">Fixed AED</option>
                    <option value="pct_property">% Property</option>
                    <option value="pct_loan">% Loan</option>
                  </select>
                  <input
                    type="number"
                    value={cf.value}
                    onChange={(e) => setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, value: Math.max(0, numOr(e.target.value, 0)) } : x)))}
                    className="col-span-2 h-8 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                  />
                  <label className="col-span-1 flex items-center gap-1">
                    <input type="checkbox" checked={cf.addVat} onChange={(e) => setCustomFees((prev) => prev.map((x) => (x.id === cf.id ? { ...x, addVat: e.target.checked } : x)))} />
                    <span>VAT</span>
                  </label>
                  <button type="button" onClick={() => setCustomFees((prev) => prev.filter((x) => x.id !== cf.id))} className="col-span-1 text-rose-600 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </SectionCard>

          {/* Executive Side-by-Side Comparison Matrix */}
          <div data-testid="proposal-results" className="space-y-4">
            <SectionCard
              title={`Executive ${activeProposalSlots.length}-Bank Comparison Matrix ${
                proposalRes?.proposalNo
                  ? savedProposalIsCurrent
                    ? `(${proposalRes.proposalNo})`
                    : `(Live Preview — edited since ${proposalRes.proposalNo} was saved)`
                  : '(Live Preview)'
              }`}
              subtitle={blindMode ? 'Blind-Bank presentation active — using Option Aliases' : 'Side-by-side EMI, Reversion, Upfront Cash, Cashback & 5-Year TCO'}
              actions={<StatusPill label={permanentRef || proposalRes?.leadRef || 'UNLINKED REF'} tone="navy" />}
            >
              <div
                className={`grid grid-cols-1 ${
                  activeProposalSlots.length === 1
                    ? 'md:grid-cols-1 max-w-md'
                    : activeProposalSlots.length === 2
                      ? 'md:grid-cols-2'
                      : 'md:grid-cols-3'
                } gap-4 mb-5`}
              >
                {propOutcomes.map((out, idx) => {
                  const slot = activeProposalSlots[idx];
                  if (!slot) return null;
                  if (!out || !out.ok || !('result' in out)) {
                    return (
                      <div key={idx} className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border text-xs space-y-1.5">
                        <div className="font-bold">{slot.customBankName || slot.bankCode}</div>
                        <div className="text-amber-700">{(out && 'errors' in out ? out.errors : ['Profile unavailable']).join(' • ')}</div>
                      </div>
                    );
                  }
                  const r = out.result;
                  const cashback = numOr(slot.cashbackAed, 0);
                  const tco5y = computeFiveYearTco(r, cashback);
                  const isBest = idx === bestProposalIdx;
                  const displayName = blindMode ? slot.blindAlias || `Bank ${String.fromCharCode(65 + idx)}` : r.bank.name;
                  return (
                    <SpotlightSurface
                      key={idx}
                      className={`p-4 rounded-2xl border text-xs space-y-2.5 ${
                        isBest
                          ? 'bg-[#EDF7F4] dark:bg-[#08392d]/55 border-[#0E6954]'
                          : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm">{displayName}</span>
                        {isBest ? (
                          <StatusPill label="Recommended Pick" tone="emerald" />
                        ) : (
                          <StatusPill label={r.bank.islamic ? 'Islamic' : 'Conventional'} tone="slate" />
                        )}
                      </div>
                      <div className="flex items-baseline justify-between pt-1 border-t border-black/10">
                        <span className="opacity-75">Fixed Monthly EMI</span>
                        <span data-testid="proposal-emi" className="text-lg font-extrabold font-mono text-[#0E6954]">
                          {fmtMoney(r.first.emi)}
                        </span>
                      </div>
                      <div className="space-y-1 text-[11px]">
                        <div className="flex justify-between">
                          <span className="opacity-75">Fixed Rate / Period</span>
                          <strong className="font-mono">{r.input.fixedRatePct}% ({Math.round(r.input.fixedMonths / 12)}Y)</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="opacity-75">Revert EMI ({r.input.followOnRatePct}%)</span>
                          <strong className="font-mono">{r.afterFixed ? fmtMoney(r.afterFixed.emi) : 'N/A'}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="opacity-75">Upfront Cash Required</span>
                          <strong className="font-mono">{fmtMoney(r.customerPaysAed)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="opacity-75">Net Cashback</span>
                          <strong className="font-mono text-[#0E6954]">{fmtMoney(cashback)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="opacity-75">5-Year Total Cost (TCO)</span>
                          <strong className="font-mono text-[#070E1A]">{fmtMoney(tco5y)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="opacity-75">Total Lifetime Interest</span>
                          <strong className="font-mono">{fmtMoney(r.totals.interest)}</strong>
                        </div>
                      </div>
                    </SpotlightSurface>
                  );
                })}
              </div>

              {proposal.offers.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#070E1A] text-white">
                        <th className="py-2 px-3">Comparison Parameter</th>
                        {proposal.offers.map(({ result, idx, slot }) => (
                          <th key={idx} className="py-2 px-3">
                            <span className="inline-flex items-center gap-1.5">
                              {blindMode ? slot.blindAlias : result.bank.name}
                              {idx === bestProposalIdx && <Award className="w-3.5 h-3.5 text-[#D7B158]" />}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                      <tr>
                        <td className="py-2 px-3 font-semibold">Loan Amount (LTV) / Tenure</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-2 px-3 font-mono">
                            {fmtMoney(result.loanAmountAed)} ({result.input.financePct}%) · {Number((result.input.tenureMonths / 12).toFixed(1))}y
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-semibold">Monthly EMI (Fixed) / Total w/ Ins.</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-2 px-3 font-mono font-bold text-[#0E6954]">
                            {fmtMoney(result.first.emi)} / {fmtMoney(result.first.total)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-semibold">Revert EMI (Post-Fixed)</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-2 px-3 font-mono">
                            {result.afterFixed ? `${fmtMoney(result.afterFixed.emi)} @ ${result.input.followOnRatePct}%` : '—'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-semibold">Bank Processing Fee</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-2 px-3 font-mono" title={result.costLines.find((l) => l.key === 'processing')?.basis}>
                            {fmtMoney(result.processingFeeAed)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-semibold">Valuation Fee</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-2 px-3 font-mono">
                            {fmtMoney(result.costLines.find((l) => l.key === 'valuation')?.amountAed ?? 0)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-semibold">Upfront Cash Required (all lines below)</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-2 px-3 font-mono font-semibold">{fmtMoney(result.customerPaysAed)}</td>
                        ))}
                      </tr>
                      <tr className="bg-[#FAF5E8]/60">
                        <td className="py-2 px-3 font-bold">5-Year Total Cost of Ownership (Net Cashback)</td>
                        {proposal.offers.map(({ idx, tco5yAed }) => (
                          <td key={idx} className="py-2 px-3 font-mono font-extrabold text-[#070E1A]">
                            {fmtMoney(tco5yAed)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                  {/* Full per-bank closing cost breakdown: every line that makes up Upfront Cash, recalculated on each edit */}
                  <table data-testid="proposal-fee-breakdown" className="w-full text-left text-[11px] border-collapse mt-4">
                    <thead>
                      <tr className="bg-[var(--bwos-surface-2,#F6F4EF)]">
                        <th className="py-1.5 px-3">Upfront cost line</th>
                        {proposal.offers.map(({ result, idx, slot }) => (
                          <th key={idx} className="py-1.5 px-3">{blindMode ? slot.blindAlias : result.bank.name}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                      {(() => {
                        const keys: Array<{ key: string; label: string }> = [];
                        proposal.offers.forEach(({ result }) =>
                          result.costLines.forEach((l) => {
                            if (!keys.some((k) => k.key === l.key)) keys.push({ key: l.key, label: l.label });
                          }),
                        );
                        return keys.map(({ key, label }) => (
                          <tr key={key}>
                            <td className="py-1.5 px-3 font-semibold">{label}</td>
                            {proposal.offers.map(({ result, idx }) => {
                              const line = result.costLines.find((l) => l.key === key);
                              return (
                                <td key={idx} className="py-1.5 px-3 font-mono" title={line?.basis}>
                                  {line ? fmtMoney(line.amountAed) : '—'}
                                  {line?.basis ? <span className="block text-[9.5px] opacity-60 font-sans">{line.basis}</span> : null}
                                </td>
                              );
                            })}
                          </tr>
                        ));
                      })()}
                      <tr className="font-bold">
                        <td className="py-1.5 px-3">Total upfront cash</td>
                        {proposal.offers.map(({ result, idx }) => (
                          <td key={idx} className="py-1.5 px-3 font-mono">{fmtMoney(result.customerPaysAed)}</td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </div>
          <CustomSectionBlocks scope="mortgage-desk" allowAllStaff compact />
        </div>
      )}

      {/* DESK 3 — CREDIT & STATEMENT ANALYSIS DESK */}
      {tab === 'dbr' && (
        <CreditStatementDesk
          clientName={clientName}
          permanentRef={permanentRef}
          monthlyIncomeAed={Math.max(0, numOr(monthlyIncome, 0))}
          tenureYears={loanPlan.years}
          estimatedEmiAed={activeSummary.recommendedEmiAed}
          advisorName={advisorName}
          onOpenStudio={setStudioDoc}
        />
      )}

      {/* DESK 4 — 4-TAB LIVE RATES ADMIN */}
      {tab === 'rates' && (
        <LiveRatesAdminDesk liveRates={liveRates} onReloadRates={reloadLiveRates} />
      )}

      {/* TAB 5 — BANK VALUATIONS */}
      {tab === 'valuations' && (
        <div className="space-y-4">
          <SectionCard title="Log Bank Property Valuation Order">
            <form onSubmit={createValuation} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <select value={valCaseId} onChange={(e) => setValCaseId(e.target.value)} className="h-9 px-3 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)]">
                <option value="">Select Case…</option>
                {casesList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.case_number || `Case #${c.id}`} — {c.client_name || 'Borrower'}
                  </option>
                ))}
              </select>
              <select value={valBankId} onChange={(e) => setValBankId(e.target.value)} className="h-9 px-3 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)]">
                <option value="">Select Bank…</option>
                {banksList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input value={valCompany} onChange={(e) => setValCompany(e.target.value)} placeholder="Valuer Company" className="h-9 px-3 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              <input type="number" value={valFeeAed} onChange={(e) => setValFeeAed(e.target.value)} placeholder="Fee AED" className="h-9 px-3 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              <input type="number" value={valAppraisedAed} onChange={(e) => setValAppraisedAed(e.target.value)} placeholder="Appraised AED" className="h-9 px-3 rounded-xl font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]" />
              <CorporateActionButton type="submit" variant="primary" size="md" icon={<Building2 className="w-3.5 h-3.5" />}>
                Log Valuation
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Valuation Tracker (${valuations.length})`}>
            <div className="space-y-2 text-xs">
              {valuations.length === 0 ? (
                <div className="p-6 text-center opacity-70">No bank valuations logged yet.</div>
              ) : (
                valuations.map((v, i) => (
                  <div key={i} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong>{String(v.valuation_company || 'Panel Valuer')}</strong> · Case #{String(v.mortgage_case_id || '—')}
                    </div>
                    <div className="flex items-center gap-3 font-mono">
                      <span>Appraised: {fmtMoney(Number(v.valued_amount_aed) || 0)}</span>
                      <span>Fee: {fmtMoney(Number(v.fee_aed) || 0)}</span>
                      <StatusBadge status={String(v.status || 'Requested')} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* Interactive Document Preview Studio Modal */}
      <DocumentPreviewStudio
        open={Boolean(studioDoc)}
        onClose={() => setStudioDoc(null)}
        document={studioDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </CorporatePageTransition>
  );
}
