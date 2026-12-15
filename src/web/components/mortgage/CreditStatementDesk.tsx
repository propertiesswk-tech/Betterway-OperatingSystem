import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileBarChart2,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import { calculateCtoAndAvgBalance, calculateMaxPrincipalFromEmi } from '@shared/mortgage/cbuae-math';
import { CREDIT_ANALYST_STATEMENT_CHECKLIST, computeCreditCardDbrImpact } from '@shared/mortgage/credit-desk';
import { PROPOSAL_DOCUMENTS } from '@shared/mortgage/proposal-sheet';
import { fmtMoney, fmtPct } from '../../lib/format';
import { AnimatedTabRail, CorporateActionButton, SpotlightSurface } from '../motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../os/UiKit';
import type { StudioDocumentPayload } from '../studio/DocumentPreviewStudio';

interface CardRow {
  id: string;
  bank: string;
  oldLimitAed: number;
  newLimitAed: number;
}

interface LoanRow {
  id: string;
  type: 'Auto Loan' | 'Personal Loan' | 'Existing Mortgage';
  bank: string;
  monthlyEmiAed: number;
  targetEmiAed: number;
}

interface ParsedCtoRow {
  month: string;
  creditsAed: number;
  bouncedCount: number;
  outlier: 'HIGH' | 'LOW' | null;
}

function parseCtoRawText(raw: string): ParsedCtoRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: Array<{ month: string; creditsAed: number; bouncedCount: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const bounceMatch = line.match(/bounce[ds]?\s*[:=]?\s*(\d+)/i);
    const bouncedCount = bounceMatch ? Number(bounceMatch[1]) : /bounced|returned\s+cheque/i.test(line) ? 1 : 0;
    const nums = line.match(/[\d,]+(?:\.\d+)?/g);
    if (!nums || nums.length === 0) continue;
    // Choose the largest numeric token as credit turnover for the row
    const values = nums
      .map((n) => Number(n.replace(/,/g, '')))
      .filter((n) => Number.isFinite(n) && n > 100);
    if (values.length === 0) continue;
    const amount = Math.max(...values);
    const monthMatch = line.match(
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+\d{2,4})?\b/i,
    );
    const monthLabel = monthMatch ? monthMatch[0] : `Month ${parsed.length + 1}`;
    parsed.push({ month: monthLabel, creditsAed: Math.round(amount), bouncedCount });
  }
  const avg = parsed.length ? parsed.reduce((s, r) => s + r.creditsAed, 0) / parsed.length : 0;
  return parsed.map((r) => ({
    ...r,
    outlier: avg > 0 && r.creditsAed > avg * 1.4 ? 'HIGH' : avg > 0 && r.creditsAed < avg * 0.6 ? 'LOW' : null,
  }));
}

function parseBalanceSeries(raw: string): number[] {
  const nums: number[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const tokens = line.match(/-?[\d,]+(?:\.\d+)?/g);
    if (!tokens) continue;
    const cleaned = tokens
      .map((t) => Number(t.replace(/,/g, '')))
      .filter((n) => Number.isFinite(n));
    if (cleaned.length === 0) continue;
    // If line has day index + balance (e.g. "Day 14: 185,400"), take the last number
    nums.push(cleaned[cleaned.length - 1]!);
  }
  return nums;
}

export function CreditStatementDesk({
  clientName,
  permanentRef,
  monthlyIncomeAed,
  tenureYears,
  estimatedEmiAed,
  advisorName,
  onOpenStudio,
}: {
  clientName: string;
  permanentRef: string;
  monthlyIncomeAed: number;
  tenureYears: number;
  estimatedEmiAed: number;
  advisorName: string;
  onOpenStudio: (doc: StudioDocumentPayload) => void;
}) {
  const [subTab, setSubTab] = useState<'liabilities' | 'kyc' | 'cto' | 'avgbal'>('liabilities');

  // 1. Multi-Card & Liabilities Reducer
  const [cards, setCards] = useState<CardRow[]>([
    { id: 'c1', bank: 'Emirates NBD Credit Card', oldLimitAed: 45000, newLimitAed: 15000 },
    { id: 'c2', bank: 'ADCB TouchPoints Card', oldLimitAed: 35000, newLimitAed: 0 },
  ]);
  const [loans, setLoans] = useState<LoanRow[]>([
    { id: 'l1', type: 'Auto Loan', bank: 'FAB Auto Finance', monthlyEmiAed: 2800, targetEmiAed: 2800 },
    { id: 'l2', type: 'Personal Loan', bank: 'Mashreq Personal', monthlyEmiAed: 1700, targetEmiAed: 0 },
  ]);
  const [stressRatePct, setStressRatePct] = useState('6.5');

  const cardImpact = useMemo(
    () => computeCreditCardDbrImpact(cards, Number(stressRatePct) || 6.5, tenureYears),
    [cards, stressRatePct, tenureYears],
  );

  const loanCurrentTotal = loans.reduce((s, l) => s + (Number(l.monthlyEmiAed) || 0), 0);
  const loanTargetTotal = loans.reduce((s, l) => s + (Number(l.targetEmiAed) || 0), 0);
  const loanEmiFreed = Math.max(0, loanCurrentTotal - loanTargetTotal);
  const totalCurrentDebt = Math.round(cardImpact.oldTotal * 0.05) + loanCurrentTotal;
  const totalNewDebt = Math.round(cardImpact.newTotal * 0.05) + loanTargetTotal;
  const totalMonthlyFreed = Math.max(0, totalCurrentDebt - totalNewDebt);
  const currentDbrPct = monthlyIncomeAed > 0 ? Number(((totalCurrentDebt / monthlyIncomeAed) * 100).toFixed(1)) : 0;
  const newDbrPct = monthlyIncomeAed > 0 ? Number(((totalNewDebt / monthlyIncomeAed) * 100).toFixed(1)) : 0;
  const totalExtraMortgageCapacity = calculateMaxPrincipalFromEmi(
    totalMonthlyFreed,
    Number(stressRatePct) || 6.5,
    tenureYears,
  );

  // 2. KYC Checklist (Salaried + Self-Employed + Analyst Checks)
  const [kycProfile, setKycProfile] = useState<'Salaried' | 'Self Employed (Full Doc)' | 'Self Employed (Low Doc)'>('Salaried');
  const [checkedKyc, setCheckedKyc] = useState<Record<string, boolean>>({});
  const kycDocs = PROPOSAL_DOCUMENTS[kycProfile];
  const kycDoneCount = kycDocs.filter((d) => checkedKyc[`${kycProfile}:${d}`]).length;
  const analystDoneCount = CREDIT_ANALYST_STATEMENT_CHECKLIST.filter((d) => checkedKyc[`analyst:${d}`]).length;

  // 3. 6-Month CTO Paste Parser
  const [ctoRaw, setCtoRaw] = useState(
    'Jul 2026 | 412,500\nAug 2026 | 398,000\nSep 2026 | 428,900\nOct 2026 | 640,000\nNov 2026 | 405,200\nDec 2026 | 419,800',
  );
  const [ctoMarginPct, setCtoMarginPct] = useState('12');
  const [ctoSharePct, setCtoSharePct] = useState('100');
  const parsedCtoRows = useMemo(() => parseCtoRawText(ctoRaw), [ctoRaw]);
  const ctoStats = useMemo(() => {
    const total = parsedCtoRows.reduce((s, r) => s + r.creditsAed, 0);
    const months = Math.max(1, parsedCtoRows.length);
    const rawMonthlyAvg = Math.round(total / months);
    const nonOutliers = parsedCtoRows.filter((r) => r.outlier !== 'HIGH');
    const adjustedAvg = nonOutliers.length
      ? Math.round(nonOutliers.reduce((s, r) => s + r.creditsAed, 0) / nonOutliers.length)
      : rawMonthlyAvg;
    const totalBounces = parsedCtoRows.reduce((s, r) => s + r.bouncedCount, 0);
    const margin = Math.max(1, Math.min(60, Number(ctoMarginPct) || 12));
    const share = Math.max(1, Math.min(100, Number(ctoSharePct) || 100));
    const assessedMonthlyIncome = Math.round(adjustedAvg * (margin / 100) * (share / 100));
    const cbuaeCto = calculateCtoAndAvgBalance(
      parsedCtoRows.map((r) => ({
        month: r.month,
        creditsAed: r.creditsAed,
        minBalanceAed: Math.round(r.creditsAed * 0.12),
        avgBalanceAed: Math.round(r.creditsAed * 0.25),
      })),
    );
    return {
      total,
      months: parsedCtoRows.length,
      rawMonthlyAvg,
      adjustedAvg,
      totalBounces,
      assessedMonthlyIncome,
      outliersCount: parsedCtoRows.filter((r) => r.outlier).length,
      cbuaeCto,
    };
  }, [parsedCtoRows, ctoMarginPct, ctoSharePct]);

  // 4. 12-Month Average Balance & 31-Day Daily Closing Analyzer
  const [avgBalRaw, setAvgBalRaw] = useState(
    'Day 01: 185,000\nDay 05: 210,400\nDay 10: 194,200\nDay 15: 245,000\nDay 20: 162,800\nDay 25: 178,500\nDay 31: 205,900',
  );
  const [monthly12mRaw, setMonthly12mRaw] = useState(
    'M01: 182000\nM02: 195000\nM03: 176000\nM04: 204000\nM05: 218000\nM06: 199000\nM07: 212000\nM08: 225000\nM09: 208000\nM10: 231000\nM11: 219000\nM12: 240000',
  );
  const dailySeries = useMemo(() => parseBalanceSeries(avgBalRaw), [avgBalRaw]);
  const monthly12mSeries = useMemo(() => parseBalanceSeries(monthly12mRaw), [monthly12mRaw]);
  const avgBalStats = useMemo(() => {
    const dailyAvg = dailySeries.length
      ? Math.round(dailySeries.reduce((s, n) => s + n, 0) / dailySeries.length)
      : 0;
    const dailyMin = dailySeries.length ? Math.min(...dailySeries) : 0;
    const dailyMax = dailySeries.length ? Math.max(...dailySeries) : 0;
    const rolling12mAvg = monthly12mSeries.length
      ? Math.round(monthly12mSeries.reduce((s, n) => s + n, 0) / monthly12mSeries.length)
      : dailyAvg;
    const rolling12mMin = monthly12mSeries.length ? Math.min(...monthly12mSeries) : dailyMin;
    const emiRef = Math.max(1, estimatedEmiAed || 12000);
    const liquidityMonths = Number((rolling12mAvg / emiRef).toFixed(1));
    return { dailyAvg, dailyMin, dailyMax, rolling12mAvg, rolling12mMin, liquidityMonths };
  }, [dailySeries, monthly12mSeries, estimatedEmiAed]);

  function openCombinedAuditStudio() {
    const ref = permanentRef || `BW-REF-${new Date().getFullYear()}-CREDIT`;
    onOpenStudio({
      title: `Credit & Bank Statement Underwriting Audit — ${clientName}`,
      docCategory: 'CREDIT & STATEMENT ANALYSIS DESK',
      referenceCode: ref,
      clientName,
      advisorName,
      executiveSummary: `Combined CBUAE liability optimization, 6-month CTO turnover analysis, and 12-month liquidity coverage review. Restructuring frees ${fmtMoney(totalMonthlyFreed)}/mo in DBR (${currentDbrPct}% -> ${newDbrPct}%), unlocking ${fmtMoney(totalExtraMortgageCapacity)} in extra borrowing power.`,
      metrics: [
        { label: 'Current DBR', value: fmtPct(currentDbrPct), hint: `${fmtMoney(totalCurrentDebt)}/mo` },
        { label: 'Optimized DBR', value: fmtPct(newDbrPct), hint: `Freed ${fmtMoney(totalMonthlyFreed)}/mo` },
        { label: 'Extra Capacity', value: fmtMoney(totalExtraMortgageCapacity), hint: `At ${stressRatePct}% stress` },
        { label: '12M Avg Balance', value: fmtMoney(avgBalStats.rolling12mAvg), hint: `${avgBalStats.liquidityMonths}x EMI cover` },
      ],
      sections: [
        {
          id: 'cards-liabilities',
          title: 'Multi-Card & Loan Liabilities Restructuring (CBUAE 5% Rule)',
          type: 'table',
          headers: ['Facility', 'Current Exposure / EMI', 'Target Exposure / EMI', 'Monthly DBR Freed'],
          rows: [
            ...cards.map((c) => [
              `Credit Card — ${c.bank}`,
              `${fmtMoney(c.oldLimitAed)} limit (${fmtMoney(c.oldLimitAed * 0.05)}/mo)`,
              `${fmtMoney(c.newLimitAed)} limit (${fmtMoney(c.newLimitAed * 0.05)}/mo)`,
              fmtMoney(Math.max(0, c.oldLimitAed - c.newLimitAed) * 0.05),
            ]),
            ...loans.map((l) => [
              `${l.type} — ${l.bank}`,
              `${fmtMoney(l.monthlyEmiAed)}/mo`,
              `${fmtMoney(l.targetEmiAed)}/mo`,
              fmtMoney(Math.max(0, l.monthlyEmiAed - l.targetEmiAed)),
            ]),
          ],
        },
        {
          id: 'cto-summary',
          title: '6-Month Credit Turnover (CTO) Statement Analysis',
          type: 'table',
          headers: ['Month', 'Monthly Credits (AED)', 'Bounced Cheques', 'Outlier Flag'],
          rows: parsedCtoRows.map((r) => [
            r.month,
            fmtMoney(r.creditsAed),
            String(r.bouncedCount),
            r.outlier ? `${r.outlier} (>40% variance)` : 'Normal',
          ]),
        },
        {
          id: 'avg-balance',
          title: '12-Month Average Balance & Daily Liquidity Coverage',
          type: 'kv',
          kv: [
            { label: '12-Month Rolling Average Balance', value: fmtMoney(avgBalStats.rolling12mAvg) },
            { label: '12-Month Minimum Balance Dip', value: fmtMoney(avgBalStats.rolling12mMin) },
            { label: '31-Day Daily Closing Average', value: fmtMoney(avgBalStats.dailyAvg) },
            { label: '31-Day Lowest Closing Dip', value: fmtMoney(avgBalStats.dailyMin) },
            { label: 'Liquidity Coverage Ratio (vs Est. EMI)', value: `${avgBalStats.liquidityMonths} months` },
            { label: 'CTO Assessed Monthly Income', value: `${fmtMoney(ctoStats.assessedMonthlyIncome)}/mo (${ctoMarginPct}% margin × ${ctoSharePct}% share)` },
          ],
        },
        {
          id: 'kyc-status',
          title: `KYC & Statement Compliance (${kycProfile})`,
          type: 'bullets',
          bullets: [
            ...kycDocs.map((d) => `[${checkedKyc[`${kycProfile}:${d}`] ? 'VERIFIED' : 'PENDING'}] ${d}`),
            ...CREDIT_ANALYST_STATEMENT_CHECKLIST.map(
              (d) => `[${checkedKyc[`analyst:${d}`] ? 'CHECKED' : 'OPEN'}] ${d}`,
            ),
          ],
        },
      ],
      csvExport: {
        filename: `Betterway-Credit-Audit-${ref}.csv`,
        headers: ['Category', 'Item', 'Current', 'Target', 'Impact'],
        rows: [
          ...cards.map((c) => ['Credit Card', c.bank, c.oldLimitAed, c.newLimitAed, Math.round((c.oldLimitAed - c.newLimitAed) * 0.05)]),
          ...loans.map((l) => [l.type, l.bank, l.monthlyEmiAed, l.targetEmiAed, l.monthlyEmiAed - l.targetEmiAed]),
          ...parsedCtoRows.map((r) => ['CTO Month', r.month, r.creditsAed, r.bouncedCount, r.outlier || 'Normal']),
        ],
      },
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabRail
          layoutIdPrefix="credit-desk-subtabs"
          value={subTab}
          onChange={setSubTab}
          tabs={[
            { id: 'liabilities', label: 'Liabilities & Card Reducer', count: cards.length + loans.length },
            { id: 'kyc', label: 'KYC & Analyst Checklist', count: kycDoneCount + analystDoneCount },
            { id: 'cto', label: '6-Month CTO Parser', count: parsedCtoRows.length },
            { id: 'avgbal', label: '12M Avg & 31-Day Balance', count: dailySeries.length },
          ]}
        />
        <CorporateActionButton
          variant="obsidian"
          size="sm"
          icon={<FileBarChart2 className="w-3.5 h-3.5" />}
          onClick={openCombinedAuditStudio}
          data-testid="open-credit-audit-studio"
        >
          Combined Credit Audit Report
        </CorporateActionButton>
      </div>

      {/* Live KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile
          label="Current -> Target DBR"
          value={`${currentDbrPct}% -> ${newDbrPct}%`}
          hint={`Freed ${fmtMoney(totalMonthlyFreed)}/mo`}
          tone={newDbrPct <= 50 ? 'emerald' : 'red'}
        />
        <MetricTile
          label="Extra Mortgage Unlocked"
          value={fmtMoney(totalExtraMortgageCapacity)}
          hint={`Cards: ${fmtMoney(cardImpact.extraMortgageCapacityAed)} · Loans: ${fmtMoney(loanEmiFreed)}/mo`}
          tone="gold"
        />
        <MetricTile
          label="CTO Eligible Avg / Mo"
          value={fmtMoney(ctoStats.adjustedAvg)}
          hint={`Assessed income: ${fmtMoney(ctoStats.assessedMonthlyIncome)}/mo`}
          tone="navy"
        />
        <MetricTile
          label="12M Avg / Liquidity Cover"
          value={fmtMoney(avgBalStats.rolling12mAvg)}
          hint={`${avgBalStats.liquidityMonths}x EMI · Min ${fmtMoney(avgBalStats.rolling12mMin)}`}
          tone="default"
        />
      </div>

      {subTab === 'liabilities' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          {/* Credit Cards Panel */}
          <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#0E6954]" /> Credit Cards (CBUAE 5% Limit Rule)
                </h3>
                <p className="text-[11px] opacity-70">Banks count 5% of total credit limit as monthly debt even at AED 0 spend.</p>
              </div>
              <CorporateActionButton
                variant="secondary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setCards((prev) => [
                    ...prev,
                    { id: `c-${Date.now()}`, bank: `UAE Credit Card #${prev.length + 1}`, oldLimitAed: 25000, newLimitAed: 0 },
                  ])
                }
              >
                Add Card
              </CorporateActionButton>
            </div>

            <div className="space-y-2">
              {cards.map((c) => (
                <div
                  key={c.id}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]"
                >
                  <input
                    value={c.bank}
                    onChange={(e) => setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, bank: e.target.value } : x)))}
                    className="col-span-5 h-8 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border text-xs"
                    placeholder="Card Issuer"
                  />
                  <input
                    type="number"
                    value={c.oldLimitAed}
                    onChange={(e) =>
                      setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, oldLimitAed: Number(e.target.value) || 0 } : x)))
                    }
                    className="col-span-3 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                    title="Current Limit AED"
                  />
                  <input
                    type="number"
                    value={c.newLimitAed}
                    onChange={(e) =>
                      setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, newLimitAed: Number(e.target.value) || 0 } : x)))
                    }
                    className="col-span-3 h-8 px-2 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                    title="Target Limit AED"
                  />
                  <button
                    type="button"
                    onClick={() => setCards((prev) => prev.filter((x) => x.id !== c.id))}
                    className="col-span-1 text-rose-600 flex justify-center cursor-pointer"
                    aria-label="Remove credit card"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
              <label className="flex items-center gap-1.5">
                <span className="font-semibold">Stress Rate %:</span>
                <input
                  type="number"
                  step="0.1"
                  value={stressRatePct}
                  onChange={(e) => setStressRatePct(e.target.value)}
                  className="w-16 h-7 px-2 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                />
              </label>
              <span className="font-mono font-bold text-[#0E6954]">
                Cards DBR Freed: {fmtMoney(cardImpact.monthlyDbrFreedAed)}/mo
              </span>
            </div>
          </SpotlightSurface>

          {/* Auto / Personal / Existing Mortgage Loans Panel */}
          <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm">Auto, Personal & Existing Mortgage Loans</h3>
                <p className="text-[11px] opacity-70">Simulate closing or consolidating loans to clear the CBUAE 50% DBR cap.</p>
              </div>
              <CorporateActionButton
                variant="secondary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setLoans((prev) => [
                    ...prev,
                    { id: `l-${Date.now()}`, type: 'Personal Loan', bank: 'UAE Bank Loan', monthlyEmiAed: 2000, targetEmiAed: 0 },
                  ])
                }
              >
                Add Loan
              </CorporateActionButton>
            </div>

            <div className="space-y-2">
              {loans.map((l) => (
                <div
                  key={l.id}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]"
                >
                  <select
                    value={l.type}
                    onChange={(e) =>
                      setLoans((prev) => prev.map((x) => (x.id === l.id ? { ...x, type: e.target.value as LoanRow['type'] } : x)))
                    }
                    className="col-span-3 h-8 px-1.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border text-[11px]"
                  >
                    <option value="Auto Loan">Auto Loan</option>
                    <option value="Personal Loan">Personal Loan</option>
                    <option value="Existing Mortgage">Mortgage</option>
                  </select>
                  <input
                    value={l.bank}
                    onChange={(e) => setLoans((prev) => prev.map((x) => (x.id === l.id ? { ...x, bank: e.target.value } : x)))}
                    className="col-span-4 h-8 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border"
                  />
                  <input
                    type="number"
                    value={l.monthlyEmiAed}
                    onChange={(e) =>
                      setLoans((prev) => prev.map((x) => (x.id === l.id ? { ...x, monthlyEmiAed: Number(e.target.value) || 0 } : x)))
                    }
                    className="col-span-2 h-8 px-1.5 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                    title="Current EMI"
                  />
                  <input
                    type="number"
                    value={l.targetEmiAed}
                    onChange={(e) =>
                      setLoans((prev) => prev.map((x) => (x.id === l.id ? { ...x, targetEmiAed: Number(e.target.value) || 0 } : x)))
                    }
                    className="col-span-2 h-8 px-1.5 rounded-lg font-mono bg-[var(--bwos-surface,#FFFFFF)] border"
                    title="After Settlement EMI"
                  />
                  <button
                    type="button"
                    onClick={() => setLoans((prev) => prev.filter((x) => x.id !== l.id))}
                    className="col-span-1 text-rose-600 flex justify-center cursor-pointer"
                    aria-label="Remove loan"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Live DBR Visual Impact Bar */}
            <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] space-y-2">
              <div className="flex justify-between text-[11px] font-semibold">
                <span>Live DBR Impact (Income: {fmtMoney(monthlyIncomeAed)}/mo)</span>
                <span className="font-mono">
                  {currentDbrPct}% → <strong className="text-[#0E6954]">{newDbrPct}%</strong> (50% Cap)
                </span>
              </div>
              <div className="h-3 rounded-full bg-black/10 overflow-hidden relative">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-500/45 transition-all"
                  style={{ width: `${Math.min(100, currentDbrPct)}%` }}
                />
                <div
                  className={`absolute inset-y-0 left-0 transition-all ${newDbrPct > 50 ? 'bg-rose-600' : 'bg-[#0E6954]'}`}
                  style={{ width: `${Math.min(100, newDbrPct)}%` }}
                />
                <div className="absolute inset-y-0 left-1/2 w-0.5 bg-[#070E1A]" title="50% CBUAE Cap" />
              </div>
            </div>
          </SpotlightSurface>
        </div>
      )}

      {subTab === 'kyc' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-[#0E6954]" /> Borrower KYC Checklist ({kycDoneCount}/{kycDocs.length})
              </h3>
              <select
                value={kycProfile}
                onChange={(e) => setKycProfile(e.target.value as typeof kycProfile)}
                className="h-8 px-2.5 rounded-lg border bg-[var(--bwos-surface-2,#F6F4EF)]"
              >
                <option value="Salaried">Salaried (UAE Resident)</option>
                <option value="Self Employed (Full Doc)">Self-Employed (Full Doc)</option>
                <option value="Self Employed (Low Doc)">Self-Employed (Low Doc)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              {kycDocs.map((docName) => {
                const key = `${kycProfile}:${docName}`;
                const done = Boolean(checkedKyc[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCheckedKyc((prev) => ({ ...prev, [key]: !done }))}
                    className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between text-left cursor-pointer transition ${
                      done
                        ? 'bg-[#EDF7F4] border-[#0E6954]/35 text-[#0A4A3E]'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.08))]'
                    }`}
                  >
                    <span className="font-medium">{docName}</span>
                    <StatusPill label={done ? 'Ready' : 'Pending'} tone={done ? 'emerald' : 'slate'} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#D7B158]" /> Credit Analyst Statement Audit ({analystDoneCount}/{CREDIT_ANALYST_STATEMENT_CHECKLIST.length})
            </h3>
            <div className="space-y-1.5">
              {CREDIT_ANALYST_STATEMENT_CHECKLIST.map((item) => {
                const key = `analyst:${item}`;
                const done = Boolean(checkedKyc[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCheckedKyc((prev) => ({ ...prev, [key]: !done }))}
                    className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between text-left cursor-pointer transition ${
                      done
                        ? 'bg-[#EDF7F4] border-[#0E6954]/35 text-[#0A4A3E]'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.08))]'
                    }`}
                  >
                    <span className="font-medium">{item}</span>
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${done ? 'text-[#0E6954]' : 'opacity-25'}`} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'cto' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-5 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <h3 className="font-bold text-sm">6-Month Bank Credit Turnover (CTO) Paste Parser</h3>
            <p className="text-[11px] opacity-75">
              Paste raw monthly credit totals from e-Statements (one month per line, e.g. <code>Sep 2026 | 428,900 | bounces: 0</code>). Outliers (&gt;40% spike/drop) &amp; bounced cheques are flagged automatically.
            </p>
            <textarea
              rows={7}
              value={ctoRaw}
              onChange={(e) => setCtoRaw(e.target.value)}
              className="w-full p-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold mb-1">Industry Margin %</label>
                <input
                  type="number"
                  value={ctoMarginPct}
                  onChange={(e) => setCtoMarginPct(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Shareholding %</label>
                <input
                  type="number"
                  value={ctoSharePct}
                  onChange={(e) => setCtoSharePct(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg font-mono border bg-[var(--bwos-surface-2,#F6F4EF)]"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm">Parsed CTO Ledger ({parsedCtoRows.length} Months)</h3>
              <div className="flex items-center gap-2">
                {ctoStats.outliersCount > 0 && (
                  <StatusPill label={`${ctoStats.outliersCount} Outlier(s) Trimmed`} tone="gold" />
                )}
                {ctoStats.totalBounces > 0 && (
                  <StatusPill label={`${ctoStats.totalBounces} Bounced Cheque`} tone="red" />
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-[var(--bwos-muted,#516075)]">
                    <th className="py-1.5 px-2">Month</th>
                    <th className="py-1.5 px-2">Credits (AED)</th>
                    <th className="py-1.5 px-2">Bounces</th>
                    <th className="py-1.5 px-2">Underwriting Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                  {parsedCtoRows.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2 px-2 font-semibold">{r.month}</td>
                      <td className="py-2 px-2 font-mono font-bold">{fmtMoney(r.creditsAed)}</td>
                      <td className="py-2 px-2 font-mono">{r.bouncedCount}</td>
                      <td className="py-2 px-2">
                        {r.outlier ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" /> {r.outlier} variance
                          </span>
                        ) : (
                          <span className="text-[#0E6954] font-semibold">Clean</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 border-t">
              <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="text-[10px] opacity-70">Raw Monthly Avg</div>
                <div className="font-mono font-bold">{fmtMoney(ctoStats.rawMonthlyAvg)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EDF7F4]">
                <div className="text-[10px] text-[#0A4A3E]">Eligible Avg (Trimmed)</div>
                <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(ctoStats.adjustedAvg)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#070E1A] text-white">
                <div className="text-[10px] text-[#ECD9A2]">Assessed Income / Mo</div>
                <div className="font-mono font-bold">{fmtMoney(ctoStats.assessedMonthlyIncome)}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'avgbal' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-2.5">
            <h3 className="font-bold text-sm">31-Day Daily Closing Balance Analyzer</h3>
            <p className="text-[11px] opacity-75">Paste end-of-day closing balances (one per line) to measure true daily liquidity and lowest dip.</p>
            <textarea
              rows={7}
              value={avgBalRaw}
              onChange={(e) => setAvgBalRaw(e.target.value)}
              className="w-full p-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="text-[10px] opacity-70">31-Day Avg</div>
                <div className="font-mono font-bold">{fmtMoney(avgBalStats.dailyAvg)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#FAF5E8]">
                <div className="text-[10px] text-[#8A6518]">Lowest Dip</div>
                <div className="font-mono font-bold text-[#8A6518]">{fmtMoney(avgBalStats.dailyMin)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EDF7F4]">
                <div className="text-[10px] text-[#0A4A3E]">Peak Closing</div>
                <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(avgBalStats.dailyMax)}</div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-2.5">
            <h3 className="font-bold text-sm">12-Month Rolling Average Balance & EMI Coverage</h3>
            <p className="text-[11px] opacity-75">Paste 12 monthly average/closing balances to compute CBUAE liquidity reserves against estimated EMI ({fmtMoney(estimatedEmiAed || 12000)}/mo).</p>
            <textarea
              rows={7}
              value={monthly12mRaw}
              onChange={(e) => setMonthly12mRaw(e.target.value)}
              className="w-full p-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-[#070E1A] text-white">
                <div className="text-[10px] text-[#ECD9A2]">12M Rolling Avg</div>
                <div className="font-mono font-bold">{fmtMoney(avgBalStats.rolling12mAvg)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="text-[10px] opacity-70">12M Min Dip</div>
                <div className="font-mono font-bold">{fmtMoney(avgBalStats.rolling12mMin)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#EDF7F4]">
                <div className="text-[10px] text-[#0A4A3E]">Liquidity Cover</div>
                <div className="font-mono font-bold text-[#0E6954]">{avgBalStats.liquidityMonths} mos EMI</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
