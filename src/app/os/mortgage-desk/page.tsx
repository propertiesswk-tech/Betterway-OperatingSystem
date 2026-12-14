'use client';

import { ErrorState, LoadingState } from '@/components/ui/States';
import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Calculator,
  Printer,
} from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';
import { fmtAed, PageHeader, StatusPill } from '@/components/os/UiKit';
import Link from 'next/link';
import { STRESS_ADD_PCT } from '@/lib/domain/eligibility';
import {
  averageDailyBalance,
  calculateBuyoutSavings,
  calculateCbuaeEligibility,
  calculateCtoAndAvgBalance,
  getIndustryMarginDefault,
  SELF_EMPLOYED_INDUSTRY_MARGINS,
  syncEmploymentAndResidency,
  USD_AED_PEG,
  type CbuaeBorrowerProfile,
  type CbuaeResidency,
  type SelfEmployedIndustryKey,
  type SelfEmployedMethod,
} from '@/lib/domain/cbuae-math';
import { UAE_BANKS } from '@/lib/domain/banks';
import { computeCreditCardDbrImpact, CREDIT_ANALYST_STATEMENT_CHECKLIST } from '@/lib/domain/credit-desk';
import { ProposalStudioTab } from '@/components/workspace/ProposalStudioTab';
import { EligibilityTab } from '@/components/workspace/EligibilityTab';
import { AttachmentPicker } from '@/components/os/AttachmentPicker';
import { uploadFilesToScope } from '@/lib/workspace/attachments-types';
import { useInstantApi } from '@/lib/client-cache';
import { openDocumentPreviewStudio } from '@/lib/workspace/exporters';

type DeskTab = 'proposal' | 'matcher' | 'statement' | 'schedule';

const inp =
  'w-full h-9 px-2.5 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-card,white)] text-sm text-[var(--bw-ink)] outline-none focus:border-[var(--bw-primary)]';
const cell =
  'w-full h-8 px-2 rounded-lg border border-[var(--bw-line-strong)] bg-[var(--bw-card,white)] text-[13px] font-mono-num outline-none focus:border-[var(--bw-primary)]';
const pos = (v: string) => Math.max(0, Number(v) || 0);

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-[var(--bw-body)] mb-1">{label}</span>
      {children}
    </label>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="text-[var(--bw-body)]">{label}</dt>
      <dd className={`text-end font-mono-num ${strong ? 'font-bold text-[var(--bw-ink)]' : ''}`}>{value}</dd>
    </div>
  );
}

function MortgageDeskInner() {
  const { user, toast } = useOs();
  const searchParams = useSearchParams();
  // Tab comes from ?tab= (Navigator popup and workflow stepper); old aliases still open the right tab.
  const q = searchParams?.get('tab') || '';
  const tab: DeskTab =
    q === 'matcher' || q === 'statement' || q === 'schedule'
      ? q
      : q === 'eligibility'
        ? 'matcher'
        : q === 'cbuae'
          ? 'statement'
          : q === 'valuations'
            ? 'schedule'
            : 'proposal';
  const buildTabHref = (nextTab: DeskTab) => {
    const sp = new URLSearchParams(searchParams?.toString() || '');
    sp.set('tab', nextTab);
    return `/os/mortgage-desk?${sp.toString()}`;
  };
  const { data: liveDesk, reload, error: loadError, loading: isLoading } = useInstantApi<{ events: any[]; valuations: any[]; banks: any[]; cases: any[] }>('/api/v1/mortgage-desk');
  const desk = liveDesk ?? { events: [], valuations: [], banks: [], cases: [] };

  // Valuation form (bookedDate populated client-side to avoid SSR hydration mismatch)
  const [valForm, setValForm] = useState({
    caseId: '',
    bankKey: 'emirates-nbd',
    valuationCompany: 'CBRE / Cavendish Maxwell',
    accessContact: '',
    bookedDate: '',
    feeAed: 3150,
  });

  useEffect(() => {
    setValForm((p) =>
      p.bookedDate
        ? p
        : { ...p, bookedDate: new Date(Date.now() + 86_400_000 * 2).toISOString().slice(0, 16) },
    );
  }, []);

  useEffect(() => {
    if (!valForm.caseId && desk.cases?.[0]?.id) {
      setValForm((p) => ({ ...p, caseId: desk.cases[0].id }));
    }
  }, [desk.cases, valForm.caseId]);

  // CBUAE Calculator state (Salaried, Self-Employed 12M Turnover / Audited Net Profit / Low-Doc & Non-Resident)
  const [calc, setCalc] = useState({
    propertyPriceAed: 3_000_000,
    monthlyIncomeAed: 45_000,
    existingEmisAed: 2_000,
    creditCardLimitsAed: 30_000,
    residency: 'expat_resident' as CbuaeResidency,
    borrowerProfile: 'salaried' as CbuaeBorrowerProfile,
    ageYears: 36,
    isFirstHome: true,
    interestRatePct: 3.89,
    selfEmployedMethod: 'turnover_12m' as SelfEmployedMethod,
    annualCompanyTurnover12mAed: 4_800_000,
    industryKey: 'consulting' as SelfEmployedIndustryKey,
    industryMarginPct: 15,
    companySharePct: 100,
    netProfitYear1Aed: 650_000,
    netProfitYear2Aed: 720_000,
    avgMonthlyBankCreditsAed: 85_000,
    creditsBelongToCompany: false,
    lowDocRecognitionPct: 100,
    companyMonthlyEmisAed: 0,
    foreignIncomeHaircutPct: 15,
  });

  const handleCalcSync = (changed: 'employment' | 'residency', value: string) => {
    const synced = syncEmploymentAndResidency({
      changed,
      employment: changed === 'employment' ? (value as CbuaeBorrowerProfile) : calc.borrowerProfile,
      residency: changed === 'residency' ? (value as CbuaeResidency) : calc.residency,
    });
    setCalc((prev) => ({
      ...prev,
      borrowerProfile: synced.employment,
      residency: synced.residency,
      selfEmployedMethod: synced.employment === 'self_employed_low_doc' ? 'bank_credits_low_doc' : prev.selfEmployedMethod,
      interestRatePct: synced.residency === 'non_resident' ? 4.99 : synced.employment.startsWith('self_employed') ? 4.49 : 3.89,
    }));
  };

  // CTO & Avg Balance 6-month analyzer (with USD→AED option from user's sheet)
  const [currency, setCurrency] = useState<'AED' | 'USD'>('AED');
  const [ctoRows, setCtoRows] = useState([
    { month: 'Month 1', creditsAed: 48_000, minBalanceAed: 18_500, avgBalanceAed: 29_000 },
    { month: 'Month 2', creditsAed: 52_000, minBalanceAed: 21_000, avgBalanceAed: 31_000 },
    { month: 'Month 3', creditsAed: 44_500, minBalanceAed: 16_000, avgBalanceAed: 27_000 },
    { month: 'Month 4', creditsAed: 51_000, minBalanceAed: 19_500, avgBalanceAed: 30_500 },
    { month: 'Month 5', creditsAed: 46_000, minBalanceAed: 17_200, avgBalanceAed: 28_400 },
    { month: 'Month 6', creditsAed: 54_000, minBalanceAed: 22_000, avgBalanceAed: 33_800 },
  ]);

  // Credit Card Limit Reduction Planner (directly from user's sheet: EIB, HSBC, Mashreq, SIB, DIB)
  const [ccCards, setCcCards] = useState([
    { bank: 'EIB', oldLimitAed: 70_300, newLimitAed: 20_000 },
    { bank: 'HSBC', oldLimitAed: 5_000, newLimitAed: 5_000 },
    { bank: 'Mashreq', oldLimitAed: 37_600, newLimitAed: 20_000 },
    { bank: 'SIB', oldLimitAed: 10_000, newLimitAed: 10_000 },
    { bank: 'DIB', oldLimitAed: 15_006, newLimitAed: 15_006 },
  ]);
  const [analystChecks, setAnalystChecks] = useState<Record<string, boolean>>({});
  const [valFiles, setValFiles] = useState<File[]>([]);

  const bookValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valForm.caseId) {
      toast('Select a mortgage case first', 'err');
      return;
    }
    if (!valForm.bookedDate) {
      toast('Select a valuation date and time first', 'err');
      return;
    }
    try {
      const r = await fetch('/api/v1/mortgage-desk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'valuation', ...valForm, bookedDate: new Date(valForm.bookedDate).toISOString() }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error || 'Could not book bank valuation', 'err');
        return;
      }
      if (valFiles.length > 0) {
        await uploadFilesToScope(valFiles, 'valuation', String(out.valuation?.id || valForm.caseId)).catch(() => null);
      }
      toast(`Bank Valuation booked & added to Schedule${valFiles.length > 0 ? ` (${valFiles.length} attachment)` : ''}!`);
      setValFiles([]);
      await reload();
    } catch {
      toast('Network error while booking bank valuation', 'err');
    }
  };

  const [currentRatePct, setCurrentRatePct] = useState(6.25);
  const [customStressAddPct, setCustomStressAddPct] = useState<number>(STRESS_ADD_PCT);
  const [dailyMonth, setDailyMonth] = useState('2026-01');
  useEffect(() => {
    setDailyMonth(new Date().toISOString().slice(0, 7));
  }, []);
  const [dailyTarget, setDailyTarget] = useState(0);
  const [dailyText, setDailyText] = useState('');
  const dailyValues = dailyText
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((v) => Number(v.replace(/,/g, '')));
  const [dYear, dMonth] = dailyMonth.split('-').map(Number);
  const dailyResult = averageDailyBalance(dailyValues, dYear || 2026, dMonth || 1, currency);

  const fx = currency === 'USD' ? USD_AED_PEG : 1;
  const ctoNormalized = ctoRows.map((r) => ({
    ...r,
    creditsAed: Math.round(r.creditsAed * fx),
    minBalanceAed: Math.round(r.minBalanceAed * fx),
    avgBalanceAed: Math.round(r.avgBalanceAed * fx),
  }));
  const calcIsSelfEmployed =
    calc.borrowerProfile === 'self_employed_full' ||
    calc.borrowerProfile === 'self_employed_low_doc' ||
    calc.borrowerProfile === 'non_resident_self_employed';
  const calcIsNonResident = calc.residency === 'non_resident';
  // Editable stress buffer (default CBUAE bank practice +2%).
  const stressRatePct = calc.interestRatePct + customStressAddPct;
  const elig = calculateCbuaeEligibility({
    ...calc,
    monthlyIncomeAed: calcIsSelfEmployed ? 0 : calc.monthlyIncomeAed,
    stressRatePct,
    selfEmployedMethod: calcIsSelfEmployed ? calc.selfEmployedMethod : undefined,
    annualCompanyTurnover12mAed:
      calcIsSelfEmployed && calc.selfEmployedMethod === 'turnover_12m' ? calc.annualCompanyTurnover12mAed : undefined,
    netProfitYear1Aed:
      calcIsSelfEmployed && calc.selfEmployedMethod === 'audited_net_profit' ? calc.netProfitYear1Aed : undefined,
    netProfitYear2Aed:
      calcIsSelfEmployed && calc.selfEmployedMethod === 'audited_net_profit' ? calc.netProfitYear2Aed : undefined,
    avgMonthlyBankCreditsAed:
      calcIsSelfEmployed && calc.selfEmployedMethod === 'bank_credits_low_doc' ? calc.avgMonthlyBankCreditsAed : undefined,
    creditsBelongToCompany:
      calcIsSelfEmployed && calc.selfEmployedMethod === 'bank_credits_low_doc' ? calc.creditsBelongToCompany : undefined,
    lowDocRecognitionPct:
      calcIsSelfEmployed && calc.selfEmployedMethod === 'bank_credits_low_doc' ? calc.lowDocRecognitionPct : undefined,
    foreignIncomeHaircutPct: calcIsNonResident ? calc.foreignIncomeHaircutPct : 0,
  });
  const buyout = calculateBuyoutSavings({
    outstandingBalanceAed: elig.requestedLoanAed,
    currentRatePct,
    newRatePct: calc.interestRatePct,
    remainingYears: Math.min(20, elig.maxTenureYears),
  });
  const cto = calculateCtoAndAvgBalance(ctoNormalized);
  const ccImpact = computeCreditCardDbrImpact(ccCards, stressRatePct);

  const exportStatementReport = () => {
    openDocumentPreviewStudio(
      {
        filename: 'Betterway_CBUAE_DBR_and_Statement_Audit',
        badge: 'CREDIT DESK · DBR & BANK STATEMENT AUDIT',
        title: 'CBUAE Eligibility, Handover & 6-Month Statement Audit',
        subtitle: `Prepared by ${user?.name || 'Betterway Mortgages LLC'} · Status: ${elig.verdictStatus}`,
        sealedBy: user?.name || 'Betterway Mortgages LLC',
        metaPairs: [
          { label: 'Eligibility Verdict', value: elig.verdictStatus },
          { label: 'Assessed Monthly Income', value: fmtAed(elig.assessedMonthlyIncomeAed) },
          { label: 'Property Price', value: fmtAed(calc.propertyPriceAed) },
          { label: 'Recommended Max Loan', value: `${fmtAed(elig.eligibleLoanAed)} (${elig.actualLtvPct}% LTV · ${elig.maxTenureYears} yrs)` },
          { label: 'Stressed DBR %', value: `${elig.stressedDbrPct}% (Existing ${elig.existingDbrPct}% · Full LTV ${elig.targetStressedDbrPct}%)` },
          { label: 'Total Cash at Handover', value: fmtAed(elig.totalCashToCloseAed) },
        ],
        sections: [
          {
            heading: 'Advisor Remark & CBUAE Assessment',
            text: elig.advisorRemark + (elig.reasons.length ? `\n\nFlags:\n${elig.reasons.map((r, i) => `${i + 1}. ${r}`).join('\n')}` : ''),
          },
          {
            heading: 'Step-by-Step CBUAE Calculation Breakdown',
            rows: elig.calculationSteps.map((s) => ({ label: s.step, value: `${s.value} (${s.formula})` })),
          },
          {
            heading: 'Final Handover Cash Summary',
            rows: [
              { label: 'Down Payment', value: fmtAed(elig.downPaymentAed) },
              { label: 'DLD Transfer Fee (4% + 580)', value: fmtAed(elig.closingBreakdown.dldTransferFee) },
              { label: 'Trustee + Mortgage Reg + Valuation + Arrangement', value: fmtAed(elig.dldClosingCostsAed - elig.closingBreakdown.dldTransferFee) },
              { label: 'Total Cash Required at Handover', value: fmtAed(elig.totalCashToCloseAed) },
              { label: 'Estimated Monthly EMI', value: `${fmtAed(elig.monthlyEmiAtRateAed)} / mo @ ${calc.interestRatePct}%` },
            ],
          },
          {
            heading: `6-Month Statement & CTO Audit (${currency})`,
            rows: [
              { label: '6-Month Total Credits (AED)', value: fmtAed(cto.totalCreditsAed) },
              { label: 'Average Monthly Credits (AED)', value: fmtAed(cto.avgMonthlyCreditsAed) },
              { label: 'Lowest Month-End Balance (AED)', value: fmtAed(cto.lowestEndBalanceAed) },
              { label: '6-Month Average Balance (AED)', value: fmtAed(cto.overallAvgBalanceAed) },
              { label: 'Low-Doc Self-Employed (<=2.0M)', value: cto.qualifiesLowDocSelfEmployed ? 'Meets' : 'Does not meet' },
              { label: 'Non-Resident (<=2.2M)', value: cto.qualifiesNonResident ? 'Meets' : 'Does not meet' },
              {
                label: 'Credit Analyst 7-Point Checklist',
                value: `${Object.values(analystChecks).filter(Boolean).length} / ${CREDIT_ANALYST_STATEMENT_CHECKLIST.length} verified`,
              },
            ],
          },
        ],
      },
      'preview',
    );
  };

  return (
    <div className="space-y-6">
      {loadError && !isLoading ? <ErrorState message={loadError} onRetry={() => void reload()} /> : null}
      {isLoading ? <LoadingState /> : null}
      <PageHeader
        eyebrow="Mortgage desk"
        title="Mortgage Desk"
        subtitle="Proposals, eligibility, statements and valuations."
        actions={
          <div className="flex flex-wrap gap-2">
            {tab === 'statement' && (
              <button type="button" onClick={exportStatementReport} className="bw-btn bw-btn-primary text-xs py-2 min-h-[38px]">
                <Printer size={14} /> Corporate Audit &amp; Handover Report
              </button>
            )}
            <Link href="/os/calculators" className="bw-btn bw-btn-outline text-xs py-2 min-h-[38px]">
              <Calculator size={14} /> Calculators
            </Link>
          </div>
        }
      />

      {/* Dedicated Mortgage Desk Module Switcher (preserves Permanent Lead Ref #) */}
      <nav aria-label="Mortgage desk modules" className="flex flex-wrap gap-2">
        {(
          [
            ['proposal', '3-Bank Proposal (Fees + VAT + Custom)'],
            ['matcher', 'Eligibility & Editable Stress Test'],
            ['statement', 'DBR, CTO & Bank Statements'],
            ['schedule', 'Valuations & Lender Panel'],
          ] as const
        ).map(([k, label]) => (
          <Link
            key={k}
            href={buildTabHref(k)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors border ${
              tab === k
                ? 'bg-[var(--bw-primary)] text-white border-[var(--bw-primary)] shadow-sm'
                : 'bg-[var(--bw-card)] text-[var(--bw-body)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === 'proposal' && <ProposalStudioTab />}
      {tab === 'matcher' && <EligibilityTab />}

      {tab === 'statement' && (
        <div className="space-y-5 text-[var(--bw-ink)]">
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="bw-card p-5 space-y-3">
              <div>
                <h3 className="text-sm font-bold">Debt burden (DBR), Self-Employed CTO &amp; Loan Limit</h3>
                <p className="text-xs text-[var(--bw-muted)]">CBUAE: total debt ≤ 50% of assessed income, tenure ≤ 25 years, max {elig.incomeMultipleCap}× annual income. Tested at rate + {customStressAddPct}% ({stressRatePct.toFixed(2)}%); cards count at 5% of limit.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Employment Type (Auto-Syncs)">
                  <select value={calc.borrowerProfile} onChange={(e) => handleCalcSync('employment', e.target.value)} className={inp}>
                    <option value="salaried">Resident — Salaried (65)</option>
                    <option value="self_employed_full">Resident — Self-Employed Full Doc (70)</option>
                    <option value="self_employed_low_doc">Resident — Self-Employed Low Doc (60%)</option>
                    <option value="non_resident_salaried">Non-Resident — Overseas Salaried (60%)</option>
                    <option value="non_resident_self_employed">Non-Resident — Overseas Self-Employed (60%)</option>
                  </select>
                </Field>
                <Field label="Residency (Auto-Syncs)">
                  <select value={calc.residency} onChange={(e) => handleCalcSync('residency', e.target.value)} className={inp}>
                    <option value="expat_resident">UAE resident (expat)</option>
                    <option value="uae_national">UAE national</option>
                    <option value="non_resident">Non-resident (60% LTV)</option>
                  </select>
                </Field>
                <Field label="Property price (AED)"><input type="number" min={0} value={calc.propertyPriceAed} onChange={(e) => setCalc({ ...calc, propertyPriceAed: pos(e.target.value) })} className={inp} /></Field>
                {!calcIsSelfEmployed ? (
                  <Field label={calcIsNonResident ? 'Overseas monthly salary (AED)' : 'Monthly income (AED)'}><input type="number" min={0} value={calc.monthlyIncomeAed} onChange={(e) => setCalc({ ...calc, monthlyIncomeAed: pos(e.target.value) })} className={inp} /></Field>
                ) : (
                  <Field label="Self-Employed method">
                    <select value={calc.selfEmployedMethod} onChange={(e) => setCalc({ ...calc, selfEmployedMethod: e.target.value as SelfEmployedMethod })} className={inp}>
                      <option value="turnover_12m">12M Turnover × Margin × Share %</option>
                      <option value="audited_net_profit">2Y Audited Net Profit × Share %</option>
                      <option value="bank_credits_low_doc">Low-Doc Bank Credits</option>
                    </select>
                  </Field>
                )}

                {calcIsSelfEmployed && calc.selfEmployedMethod === 'turnover_12m' && (
                  <>
                    <Field label="12M Company Turnover (AED)"><input type="number" min={0} value={calc.annualCompanyTurnover12mAed} onChange={(e) => setCalc({ ...calc, annualCompanyTurnover12mAed: pos(e.target.value) })} className={inp} /></Field>
                    <Field label="Industry Margin %">
                      <select
                        value={calc.industryKey}
                        onChange={(e) => {
                          const k = e.target.value as SelfEmployedIndustryKey;
                          setCalc({ ...calc, industryKey: k, industryMarginPct: k === 'custom' ? calc.industryMarginPct : getIndustryMarginDefault(k) });
                        }}
                        className={inp}
                      >
                        {SELF_EMPLOYED_INDUSTRY_MARGINS.map((m) => (
                          <option key={m.key} value={m.key}>{m.label} ({m.defaultMarginPct}%)</option>
                        ))}
                      </select>
                    </Field>
                    {calc.industryKey === 'custom' && (
                      <Field label="Custom Industry Margin %">
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={calc.industryMarginPct}
                          onChange={(e) => setCalc({ ...calc, industryMarginPct: Math.min(60, Math.max(1, pos(e.target.value))) })}
                          className={inp}
                        />
                      </Field>
                    )}
                    <Field label="Company Shareholding %"><input type="number" min={1} max={100} value={calc.companySharePct} onChange={(e) => setCalc({ ...calc, companySharePct: Math.min(100, Math.max(1, pos(e.target.value))) })} className={inp} /></Field>
                    <Field label="Company Loan EMIs (AED/mo)"><input type="number" min={0} value={calc.companyMonthlyEmisAed} onChange={(e) => setCalc({ ...calc, companyMonthlyEmisAed: pos(e.target.value) })} className={inp} /></Field>
                  </>
                )}

                {calcIsSelfEmployed && calc.selfEmployedMethod === 'audited_net_profit' && (
                  <>
                    <Field label="Year 1 Audited Profit (AED)"><input type="number" min={0} value={calc.netProfitYear1Aed} onChange={(e) => setCalc({ ...calc, netProfitYear1Aed: pos(e.target.value) })} className={inp} /></Field>
                    <Field label="Year 2 Audited Profit (AED)"><input type="number" min={0} value={calc.netProfitYear2Aed} onChange={(e) => setCalc({ ...calc, netProfitYear2Aed: pos(e.target.value) })} className={inp} /></Field>
                    <Field label="Company Shareholding %"><input type="number" min={1} max={100} value={calc.companySharePct} onChange={(e) => setCalc({ ...calc, companySharePct: Math.min(100, Math.max(1, pos(e.target.value))) })} className={inp} /></Field>
                    <Field label="Company Loan EMIs (AED/mo)"><input type="number" min={0} value={calc.companyMonthlyEmisAed} onChange={(e) => setCalc({ ...calc, companyMonthlyEmisAed: pos(e.target.value) })} className={inp} /></Field>
                  </>
                )}

                {calcIsSelfEmployed && calc.selfEmployedMethod === 'bank_credits_low_doc' && (
                  <>
                    <Field label="Avg Monthly Bank Credits (AED)">
                      <input
                        type="number"
                        min={0}
                        value={calc.avgMonthlyBankCreditsAed}
                        onChange={(e) => setCalc({ ...calc, avgMonthlyBankCreditsAed: pos(e.target.value) })}
                        className={inp}
                      />
                    </Field>
                    <Field label="Bank Statement Account Type">
                      <select
                        value={calc.creditsBelongToCompany ? 'company' : 'personal'}
                        onChange={(e) => {
                          const isCo = e.target.value === 'company';
                          setCalc({
                            ...calc,
                            creditsBelongToCompany: isCo,
                            lowDocRecognitionPct: isCo ? 30 : 100,
                          });
                        }}
                        className={inp}
                      >
                        <option value="personal">Personal Account Credits (100%)</option>
                        <option value="company">Company Account Credits (Share % × 30%)</option>
                      </select>
                    </Field>
                    <Field label="Low-Doc Recognition %">
                      <input
                        type="number"
                        min={5}
                        max={100}
                        value={calc.lowDocRecognitionPct}
                        onChange={(e) => setCalc({ ...calc, lowDocRecognitionPct: Math.min(100, Math.max(5, pos(e.target.value))) })}
                        className={inp}
                      />
                    </Field>
                    {calc.creditsBelongToCompany && (
                      <Field label="Company Shareholding %">
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={calc.companySharePct}
                          onChange={(e) => setCalc({ ...calc, companySharePct: Math.min(100, Math.max(1, pos(e.target.value))) })}
                          className={inp}
                        />
                      </Field>
                    )}
                    <Field label="Company Loan EMIs (AED/mo)">
                      <input
                        type="number"
                        min={0}
                        value={calc.companyMonthlyEmisAed}
                        onChange={(e) => setCalc({ ...calc, companyMonthlyEmisAed: pos(e.target.value) })}
                        className={inp}
                      />
                    </Field>
                  </>
                )}

                {calcIsNonResident && (
                  <Field label="Foreign Tax / FX Haircut %">
                    <input type="number" min={0} max={50} value={calc.foreignIncomeHaircutPct} onChange={(e) => setCalc({ ...calc, foreignIncomeHaircutPct: Math.min(50, pos(e.target.value)) })} className={inp} />
                  </Field>
                )}

                <Field label="Existing personal EMIs (AED)"><input type="number" min={0} value={calc.existingEmisAed} onChange={(e) => setCalc({ ...calc, existingEmisAed: pos(e.target.value) })} className={inp} /></Field>
                <Field label="Credit card limits (AED)"><input type="number" min={0} value={calc.creditCardLimitsAed} onChange={(e) => setCalc({ ...calc, creditCardLimitsAed: pos(e.target.value) })} className={inp} /></Field>
                <Field label="Age (years)"><input type="number" min={21} max={70} value={calc.ageYears} onChange={(e) => setCalc({ ...calc, ageYears: pos(e.target.value) })} className={inp} /></Field>
                <Field label="First property?">
                  <select value={calc.isFirstHome ? 'Yes' : 'No'} onChange={(e) => setCalc({ ...calc, isFirstHome: e.target.value === 'Yes' })} className={inp}>
                    <option>Yes</option>
                    <option>No</option>
                  </select>
                </Field>
                <Field label="New rate (%)"><input type="number" step="0.01" min={0} value={calc.interestRatePct} onChange={(e) => setCalc({ ...calc, interestRatePct: pos(e.target.value) })} className={inp} /></Field>
                <Field label="Stress buffer (+% editable)"><input type="number" step="0.25" min={0} max={10} value={customStressAddPct} onChange={(e) => setCustomStressAddPct(Math.min(10, pos(e.target.value)))} className={`${inp} font-mono-num font-bold`} /></Field>
                <Field label="Current rate, for buyout (%)"><input type="number" step="0.01" min={0} value={currentRatePct} onChange={(e) => setCurrentRatePct(pos(e.target.value))} className={inp} /></Field>
              </div>
              {calcIsSelfEmployed && (
                <div className="rounded-xl border border-[var(--bw-gold-line)] bg-[var(--bw-gold-tint)] px-3 py-2 text-xs flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[var(--bw-body)]">{elig.incomeAssessment.formulaDetail}</span>
                  <span className="font-mono-num font-extrabold text-[var(--bw-gold-deep)] shrink-0">{fmtAed(elig.assessedMonthlyIncomeAed)}/mo</span>
                </div>
              )}
            </section>

            <section className="bw-card p-5 space-y-3">
              <div
                className={`rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
                  elig.verdictStatus === 'Eligible'
                    ? 'bw-shine-green text-white'
                    : elig.verdictStatus === 'Partially Eligible (DBR Limited)'
                      ? 'bw-shine-gold text-[#141918]'
                      : 'bw-shine-red text-white'
                }`}
              >
                <h3 className="text-sm font-extrabold">Result, Remark &amp; Final Handover</h3>
                <StatusPill
                  label={elig.verdictStatus}
                  tone={elig.verdictStatus === 'Eligible' ? 'ongoing' : elig.verdictStatus === 'Partially Eligible (DBR Limited)' ? 'followup' : 'alert'}
                  shine
                />
              </div>
              <dl className="divide-y divide-[var(--bw-line)] text-[13px]">
                <Line label="Maximum loan" value={fmtAed(elig.eligibleLoanAed)} strong />
                <Line label="Limited by" value={elig.maxLoanByDbrAed < elig.maxLoanByLtvAed ? `Debt burden (LTV allows ${fmtAed(elig.maxLoanByLtvAed)})` : `LTV ${elig.maxLtvPct}% (DBR allows ${fmtAed(elig.maxLoanByDbrAed)})`} />
                <Line label="Tenure" value={`${elig.maxTenureYears} years`} />
                <Line label="Monthly EMI" value={fmtAed(elig.monthlyEmiAtRateAed)} />
                <Line label="DBR at stress rate" value={`${elig.stressedDbrPct}% @ ${stressRatePct.toFixed(2)}% (existing ${elig.existingDbrPct}% · max 50%)`} />
                <Line label="Down payment" value={fmtAed(elig.downPaymentAed)} />
                <Line label="DLD and bank fees" value={fmtAed(elig.dldClosingCostsAed)} />
                <Line label="Total cash required at handover" value={fmtAed(elig.totalCashToCloseAed)} strong />
              </dl>
              <div
                className={`rounded-xl p-3 text-xs border ${
                  elig.verdictStatus === 'Eligible'
                    ? 'border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)] text-[var(--bw-ink)]'
                    : elig.verdictStatus === 'Partially Eligible (DBR Limited)'
                      ? 'border-[var(--bw-gold-line)] bg-[var(--bw-gold-tint)] text-[var(--bw-ink)]'
                      : 'border-[var(--bw-danger-line)] bg-[var(--bw-danger-tint)] text-[var(--bw-danger)]'
                }`}
              >
                <div className="font-extrabold mb-1">Advisor Remark</div>
                <p className="leading-relaxed">{elig.advisorRemark}</p>
                {elig.reasons.length > 0 && (
                  <ul className="mt-1.5 list-disc ps-4 space-y-0.5">
                    {elig.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
              <h4 className="text-xs font-bold pt-2 mb-1">Buyout at {calc.interestRatePct}% instead of {currentRatePct}%</h4>
              <dl className="divide-y divide-[var(--bw-line)] text-[13px]">
                <Line label="Monthly saving" value={fmtAed(buyout.monthlySavingsAed)} />
                <Line label="Early settlement fee (incl. VAT)" value={fmtAed(buyout.earlySettlementInclVat)} />
                <Line label="Break-even" value={buyout.monthlySavingsAed > 0 ? `${buyout.breakEvenMonths} months` : 'No saving'} />
              </dl>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="bw-card p-5">
              <h3 className="text-sm font-bold">Credit card limit reduction</h3>
              <p className="text-xs text-[var(--bw-muted)] mb-3">Each AED 1,000 of limit costs AED 50 a month in DBR. Extra loan valued at {stressRatePct.toFixed(2)}% over 25 years.</p>
              <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-[13px]">
                <thead>
                  <tr className="text-xs text-[var(--bw-muted)] border-b border-[var(--bw-line-strong)]">
                    <th className="py-1.5 text-start font-semibold">Card</th>
                    <th className="py-1.5 text-end font-semibold">Current limit</th>
                    <th className="py-1.5 text-end font-semibold">New limit</th>
                    <th className="py-1.5 text-end font-semibold">Reduced by</th>
                  </tr>
                </thead>
                <tbody>
                  {ccCards.map((c, idx) => (
                    <tr key={idx} className="border-b border-[var(--bw-line)]">
                      <td className="py-1.5 pe-2"><input value={c.bank} onChange={(e) => setCcCards((p) => p.map((x, i) => (i === idx ? { ...x, bank: e.target.value } : x)))} className={cell} aria-label="Card bank" /></td>
                      <td className="py-1.5 px-1"><input type="number" min={0} value={c.oldLimitAed} onChange={(e) => setCcCards((p) => p.map((x, i) => (i === idx ? { ...x, oldLimitAed: pos(e.target.value) } : x)))} className={`${cell} text-end`} aria-label="Current limit" /></td>
                      <td className="py-1.5 px-1"><input type="number" min={0} max={c.oldLimitAed} value={c.newLimitAed} onChange={(e) => setCcCards((p) => p.map((x, i) => (i === idx ? { ...x, newLimitAed: Math.min(x.oldLimitAed, pos(e.target.value)) } : x)))} className={`${cell} text-end`} aria-label="New limit" /></td>
                      <td className="py-1.5 ps-2 text-end font-mono-num">{fmtAed(Math.max(0, c.oldLimitAed - c.newLimitAed))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <dl className="mt-3 divide-y divide-[var(--bw-line)] text-[13px]">
                <Line label="Total limit reduced" value={fmtAed(ccImpact.limitReduced)} />
                <Line label="Monthly DBR freed" value={fmtAed(ccImpact.monthlyDbrFreedAed)} />
                <Line label="Extra loan possible" value={fmtAed(ccImpact.extraMortgageCapacityAed)} strong />
              </dl>
            </section>

            <section className="bw-card p-5">
              <h3 className="text-sm font-bold mb-3">Bank statement checklist</h3>
              <ul className="space-y-2 text-[13px]">
                {CREDIT_ANALYST_STATEMENT_CHECKLIST.map((item) => (
                  <li key={item}>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input type="checkbox" checked={Boolean(analystChecks[item])} onChange={(e) => setAnalystChecks((p) => ({ ...p, [item]: e.target.checked }))} className="mt-0.5" />
                      <span>{item}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-[var(--bw-muted)]">
                {Object.values(analystChecks).filter(Boolean).length} of {CREDIT_ANALYST_STATEMENT_CHECKLIST.length} checked
              </p>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="bw-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <h3 className="text-sm font-bold">6-month statement summary</h3>
                <select value={currency} onChange={(e) => setCurrency(e.target.value as 'AED' | 'USD')} className="h-8 px-2 rounded-md border border-[var(--bw-line-strong)] bg-[var(--bw-card,white)] text-xs" aria-label="Statement currency">
                  <option value="AED">Statement in AED</option>
                  <option value="USD">Statement in USD (× {USD_AED_PEG})</option>
                </select>
              </div>
              <p className="text-xs text-[var(--bw-muted)] mb-3">Enter figures in the statement currency; results are shown in AED.</p>
              <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-[13px]">
                <thead>
                  <tr className="text-xs text-[var(--bw-muted)] border-b border-[var(--bw-line-strong)]">
                    <th className="py-1.5 text-start font-semibold">Month</th>
                    <th className="py-1.5 text-end font-semibold">Credits</th>
                    <th className="py-1.5 text-end font-semibold">Lowest balance</th>
                    <th className="py-1.5 text-end font-semibold">Average balance</th>
                  </tr>
                </thead>
                <tbody>
                  {ctoRows.map((row, idx) => (
                    <tr key={row.month} className="border-b border-[var(--bw-line)]">
                      <td className="py-1.5 pe-2">{row.month}</td>
                      {(['creditsAed', 'minBalanceAed', 'avgBalanceAed'] as const).map((k) => (
                        <td key={k} className="py-1.5 px-1">
                          <input type="number" value={row[k]} onChange={(e) => setCtoRows((p) => p.map((r, i) => (i === idx ? { ...r, [k]: Number(e.target.value) || 0 } : r)))} className={`${cell} text-end`} aria-label={`${row.month} ${k}`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <dl className="mt-3 divide-y divide-[var(--bw-line)] text-[13px]">
                <Line label="Average monthly credits" value={fmtAed(cto.avgMonthlyCreditsAed)} />
                <Line label="Lowest balance in 6 months" value={fmtAed(cto.lowestEndBalanceAed)} />
                <Line label="Average balance" value={fmtAed(cto.overallAvgBalanceAed)} />
                <Line label="Low-doc self-employed (up to AED 2.0M)" value={cto.qualifiesLowDocSelfEmployed ? 'Meets' : 'Does not meet'} strong />
                <Line label="Non-resident (up to AED 2.2M)" value={cto.qualifiesNonResident ? 'Meets' : 'Does not meet'} strong />
              </dl>
              <ul className="mt-2 list-disc ps-5 text-xs text-[var(--bw-muted)] space-y-0.5">
                {cto.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </section>

            <section className="bw-card p-5">
              <h3 className="text-sm font-bold">Average balance from daily balances</h3>
              <p className="text-xs text-[var(--bw-muted)] mb-3">
                Paste each day&apos;s closing balance for one month (one per line, every day of the month). Average = total ÷ days in the month.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                <Field label="Month">
                  <input type="month" value={dailyMonth} onChange={(e) => setDailyMonth(e.target.value)} className={inp} />
                </Field>
                <Field label="Apply to">
                  <select value={dailyTarget} onChange={(e) => setDailyTarget(Number(e.target.value))} className={inp}>
                    {ctoRows.map((r, i) => <option key={r.month} value={i}>{r.month}</option>)}
                  </select>
                </Field>
                <Field label="Currency">
                  <input readOnly value={currency} className={`${inp} bg-[var(--bw-soft)]`} />
                </Field>
              </div>
              <textarea value={dailyText} onChange={(e) => setDailyText(e.target.value)} rows={8} placeholder={'12500\n12500\n13820\n…'} className="w-full px-2.5 py-2 rounded-md border border-[var(--bw-line-strong)] bg-[var(--bw-card,white)] font-mono-num text-[13px] outline-none focus:border-[var(--bw-primary)]" />
              {dailyText.trim() && (
                dailyResult.ok ? (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <span>
                      Average over {dailyResult.days} days: <strong className="font-mono-num">{currency} {dailyResult.average.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong>
                    </span>
                    <button type="button" onClick={() => setCtoRows((p) => p.map((r, i) => (i === dailyTarget ? { ...r, avgBalanceAed: Math.round(dailyResult.average), minBalanceAed: Math.round(Math.min(...dailyValues)) } : r)))} className="bw-btn bw-btn-outline text-xs min-h-[32px]">
                      Use for {ctoRows[dailyTarget]?.month}
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[var(--bw-danger)]">{dailyResult.error}</p>
                )
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'schedule' && (
        <div className="space-y-5 text-[var(--bw-ink)]">
          <div className="grid gap-5 lg:grid-cols-12">
            <form onSubmit={bookValuation} className="lg:col-span-5 bw-card p-5 space-y-3">
              <h3 className="text-sm font-bold">Book a valuation</h3>
              <Field label="Mortgage case">
                <select required value={valForm.caseId} onChange={(e) => setValForm({ ...valForm, caseId: e.target.value })} className={inp}>
                  <option value="">Select case…</option>
                  {desk.cases.map((c) => (
                    <option key={c.id} value={c.id}>{c.case_code} · {c.borrower_name} ({c.community})</option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Bank">
                  <select value={valForm.bankKey} onChange={(e) => setValForm({ ...valForm, bankKey: e.target.value })} className={inp}>
                    {UAE_BANKS.map((b) => <option key={b.key} value={b.key}>{b.name}</option>)}
                  </select>
                </Field>
                <Field label="Valuation fee (AED)">
                  <input type="number" min={0} value={valForm.feeAed} onChange={(e) => setValForm({ ...valForm, feeAed: pos(e.target.value) })} className={inp} />
                </Field>
              </div>
              <Field label="Valuation company">
                <input required value={valForm.valuationCompany} onChange={(e) => setValForm({ ...valForm, valuationCompany: e.target.value })} className={inp} />
              </Field>
              <Field label="Property access contact">
                <input required value={valForm.accessContact} onChange={(e) => setValForm({ ...valForm, accessContact: e.target.value })} placeholder="Name and phone of key holder" className={inp} />
              </Field>
              <Field label="Date and time">
                <input type="datetime-local" required value={valForm.bookedDate} onChange={(e) => setValForm({ ...valForm, bookedDate: e.target.value })} className={inp} />
              </Field>
              <AttachmentPicker files={valFiles} onChange={setValFiles} label="Title deed, Oqood, floor plan or fee receipt" compact />
              <button type="submit" className="bw-btn bw-btn-primary w-full text-xs">Book valuation</button>
            </form>

            <div className="lg:col-span-7 space-y-5">
              <section className="bw-card p-5">
                <h3 className="text-sm font-bold mb-2">Booked valuations ({desk.valuations.length})</h3>
                {desk.valuations.length === 0 ? (
                  <p className="text-xs text-[var(--bw-muted)]">No valuations booked yet.</p>
                ) : (
                  <ul className="divide-y divide-[var(--bw-line)] text-[13px]">
                    {desk.valuations.map((v) => (
                      <li key={v.id} className="py-2 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold">{v.valuation_company} · {String(v.bank_key).toUpperCase()}</div>
                          <div className="text-xs text-[var(--bw-muted)]">Access: {v.access_contact} · Fee {fmtAed(v.fee_aed)}</div>
                        </div>
                        <span className="text-xs text-[var(--bw-body)]">{v.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="bw-card p-5">
                <h3 className="text-sm font-bold mb-2">Upcoming deadlines and follow-ups ({desk.events.length})</h3>
                {desk.events.length === 0 ? (
                  <p className="text-xs text-[var(--bw-muted)]">Nothing scheduled.</p>
                ) : (
                  <ul className="divide-y divide-[var(--bw-line)] text-[13px]">
                    {desk.events.map((ev) => (
                      <li key={ev.id} className="py-2 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold">{ev.title}</div>
                          <div className="text-xs text-[var(--bw-muted)]">{new Date(ev.starts_at).toLocaleString('en-GB')} · {ev.location}</div>
                        </div>
                        <span className="text-xs text-[var(--bw-body)]">{ev.event_type}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          <section className="bw-card p-0 overflow-x-auto">
            <h3 className="text-sm font-bold px-5 pt-4 pb-2">Lender panel ({UAE_BANKS.length})</h3>
            <table className="w-full min-w-[480px] text-[13px]">
              <thead>
                <tr className="text-xs text-[var(--bw-muted)] border-b border-[var(--bw-line-strong)]">
                  <th className="py-2 px-5 text-start font-semibold">Bank</th>
                  <th className="py-2 px-3 text-start font-semibold">Type</th>
                  <th className="py-2 px-5 text-end font-semibold">Broker payout</th>
                </tr>
              </thead>
              <tbody>
                {UAE_BANKS.map((b) => (
                  <tr key={b.id} className="border-b border-[var(--bw-line)]">
                    <td className="py-2 px-5">
                      <span className="inline-flex items-center gap-2.5">
                        <img src={b.logo} alt="" className="h-5 w-16 object-contain" />
                        {b.name}
                      </span>
                    </td>
                    <td className="py-2 px-3">{b.type}</td>
                    <td className="py-2 px-5 text-end font-mono-num">{b.dsaRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}

export default function MortgageDeskPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[var(--bw-muted)]">Loading…</div>}>
      <MortgageDeskInner />
    </Suspense>
  );
}
