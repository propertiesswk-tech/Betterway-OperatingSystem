'use client';

import { useLiveRefresh } from '@/lib/live/client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileCheck2,
  FileText,
  Landmark,
  Lock,
  Mail,
  Paperclip,
  Plus,
  Printer,
  Reply,
  Save,
  Search,
  Send,
  ShieldCheck,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';
import { ResponsiveSidebarDrawer } from '@/components/os/ResponsiveSidebarDrawer';
import { fmtAed, StatusPill } from '@/components/os/UiKit';
import {
  calculateAssessedMonthlyIncome,
  calculateCbuaeEligibility,
  syncEmploymentAndResidency,
  type CbuaeBorrowerProfile,
  type CbuaeResidency,
  type SelfEmployedMethod,
} from '@/lib/domain/cbuae-math';
import { PIPELINE_STAGES, MORTGAGE_TYPES } from '@/lib/domain/workflow';
import { isDocRequestForDeclinedOnlyBank, resolveDefaultBankEmail } from '@/lib/case-logins/mail-analyzer';
import type { StageCode } from '@/lib/domain/types';
import type {
  ApplicantProfile,
  BankLoginApplication,
  BankLoginStatus,
  CaseLoginDocument,
  CaseLoginRecord,
  CoBorrowerProfile,
  CorporatePipelineStage,
} from '@/lib/case-logins/types';

export type StaffSafeCaseLogin = Omit<CaseLoginRecord, 'clientPortal'> & {
  clientPortal: {
    refId: string;
    activated: boolean;
    activatedAt?: string;
    lastLoginAt?: string;
    portalUrl: string;
    tempPasswordPreview?: string;
  };
};

type DrawerTab = 'docs' | 'info_sheet' | 'ops_bank' | 'bank_mail' | 'alerts_portal';
type ScopeKind = 'OWNER_ALL_COMPANY' | 'OPERATIONS_TEAM_DESK' | 'TEAM_MANAGER_DESK' | 'CREATOR_ONLY';

const BANK_CHOICES = [
  'Emirates NBD',
  'ADIB',
  'DIB',
  'Mashreq Bank',
  'ADCB',
  'FAB',
  'CBD',
  'HSBC UAE',
  'Emirates Islamic',
  'RAKBank',
  'SIB',
  'Arab Bank',
];

const BANK_STATUS_OPTIONS: BankLoginStatus[] = [
  'Emailed to Bank',
  'Bank Revert — Docs Requested',
  'Underwriting',
  'Pre-Approved',
  'Valuation',
  'FOL Issued',
  'Disbursed',
  'Declined',
];

const CORPORATE_STAGE_META: Record<
  CorporatePipelineStage,
  { label: string; step: number; tone: 'navy' | 'gold' | 'ongoing' | 'followup' | 'alert' | 'emerald' }
> = {
  CASE_LOGIN_OPENED: { label: '01 · Case Login Opened', step: 1, tone: 'navy' },
  DOCS_UPDATED_TO_OPS: { label: '02 · Alerted to Ops (Elton)', step: 2, tone: 'gold' },
  OPS_REVIEWING: { label: '03 · Ops Reviewing + Info Sheet', step: 3, tone: 'followup' },
  DOCS_QUERY_TO_TEAM_MANAGER: { label: '03 · Ops Requested Docs', step: 3, tone: 'alert' },
  READY_FOR_BANK_LOGIN: { label: '03 · Cleared for Bank Login', step: 3, tone: 'emerald' },
  BANK_LOGIN_EMAILED: { label: '04 · Bank Login Emailed', step: 4, tone: 'ongoing' },
  BANK_REVERT_DOCS_REQUESTED: { label: '05 · Bank Revert · Docs Needed', step: 5, tone: 'alert' },
  BANK_REVERT_REPLIED: { label: '05 · Ops Replied to Bank', step: 5, tone: 'gold' },
  BANK_APPROVED_STAGE: { label: '05 · Bank Approved / Progress', step: 5, tone: 'emerald' },
};

const LEGACY_STAGE_ALIASES: Record<string, CorporatePipelineStage> = {
  DOCS_UPDATED_TO_ELTON: 'DOCS_UPDATED_TO_OPS',
  ELTON_REVIEWING: 'OPS_REVIEWING',
  DOCS_QUERY_TO_DANIEL: 'DOCS_QUERY_TO_TEAM_MANAGER',
  BANK_LOGIN_SUBMITTED: 'BANK_LOGIN_EMAILED',
};

function getCorporateStageMeta(stage?: string | null) {
  if (stage) {
    if (stage in CORPORATE_STAGE_META) {
      return CORPORATE_STAGE_META[stage as CorporatePipelineStage];
    }
    const mapped = LEGACY_STAGE_ALIASES[stage];
    if (mapped) {
      return CORPORATE_STAGE_META[mapped];
    }
  }
  return CORPORATE_STAGE_META.CASE_LOGIN_OPENED;
}

// ── Simple, plain-English guidance layer: "where is the case → who acts next → one button" ──
type NextStep = {
  waitingOn: 'TEAM_MANAGER' | 'OPS' | 'BANK' | 'DONE';
  who: string;
  headline: string;
  actionLabel: string;
  action: 'alert_ops' | DrawerTab;
  tone: 'alert' | 'gold' | 'ongoing' | 'emerald';
};

const SIMPLE_STEPS = [
  { step: 1 as const, title: 'New case', sub: 'Team Manager opens it' },
  { step: 2 as const, title: 'Sent to Ops', sub: 'Elton gets the alert' },
  { step: 3 as const, title: 'Ops review', sub: 'Check docs & approve' },
  { step: 4 as const, title: 'Sent to bank', sub: 'Emailed with same Ref #' },
  { step: 5 as const, title: 'Bank reply', sub: 'Owners are briefed' },
];

const CREATE_STEPS = ['Client & loan', 'More details (optional)', 'Info sheet & send'] as const;

function firstName(full?: string | null): string {
  return String(full || '').trim().split(/\s+/)[0] || 'team';
}

function normalizeCorporateStage(stage?: string | null): CorporatePipelineStage {
  if (stage && stage in CORPORATE_STAGE_META) return stage as CorporatePipelineStage;
  if (stage && LEGACY_STAGE_ALIASES[stage]) return LEGACY_STAGE_ALIASES[stage];
  return 'CASE_LOGIN_OPENED';
}

function getNextStep(item: StaffSafeCaseLogin): NextStep {
  const tm = item.teamManagerName || item.createdByName || 'Team Manager';
  const ops = item.operationsManagerName || 'Elton Frank';
  const bankLogins = Array.isArray(item.bankLogins) ? item.bankLogins : [];
  const activeBanks = bankLogins.filter((b) => b.status !== 'Declined');
  const approvedBanks = bankLogins.filter((b) =>
    ['Pre-Approved', 'Valuation', 'FOL Issued', 'Disbursed'].includes(b.status),
  );
  const activeBanksLabel =
    activeBanks.length > 1
      ? `${activeBanks.length} banks (${activeBanks.map((b) => b.bankName).join(', ')})`
      : activeBanks[0]?.bankName || bankLogins[0]?.bankName || 'the bank';

  const reqs = (Array.isArray(item.bankAdditionalDocRequests) ? item.bankAdditionalDocRequests : []).filter(
    (r) => !isDocRequestForDeclinedOnlyBank(r, bankLogins),
  );
  const pendingReqs = reqs.filter((r) => r.status === 'PENDING');
  const pending = pendingReqs.length;
  const uploadedReqs = reqs.filter((r) => r.status === 'UPLOADED_BY_TM');
  const openReqsForLabel = pending > 0 ? pendingReqs : uploadedReqs;
  const docBankNames = Array.from(new Set(openReqsForLabel.map((r) => r.bankName).filter(Boolean)));
  const docBanksLabel =
    docBankNames.length > 0
      ? docBankNames.join(' & ')
      : activeBanks[0]?.bankName || bankLogins[0]?.bankName || 'the bank';

  switch (normalizeCorporateStage(item.corporateStage)) {
    case 'CASE_LOGIN_OPENED':
      return {
        waitingOn: 'TEAM_MANAGER',
        who: tm,
        headline: `Collect the client's documents, then send the case to ${firstName(ops)} for review.`,
        actionLabel: `Send to ${firstName(ops)}`,
        action: 'alert_ops',
        tone: 'alert',
      };
    case 'DOCS_UPDATED_TO_OPS':
      return {
        waitingOn: 'OPS',
        who: ops,
        headline: 'New case received. Check the documents and start the review.',
        actionLabel: 'Review case',
        action: 'ops_bank',
        tone: 'gold',
      };
    case 'OPS_REVIEWING':
      return {
        waitingOn: 'OPS',
        who: ops,
        headline: 'Review in progress. Approve it, or ask the Team Manager for missing documents.',
        actionLabel: 'Finish review',
        action: 'ops_bank',
        tone: 'gold',
      };
    case 'DOCS_QUERY_TO_TEAM_MANAGER':
      return {
        waitingOn: 'TEAM_MANAGER',
        who: tm,
        headline: `${firstName(ops)} needs more documents. Upload them – ${firstName(ops)} is alerted automatically.`,
        actionLabel: 'Upload documents',
        action: 'docs',
        tone: 'alert',
      };
    case 'READY_FOR_BANK_LOGIN':
      return {
        waitingOn: 'OPS',
        who: ops,
        headline: 'Approved. Email the application to the bank (Ref # is added automatically).',
        actionLabel: 'Email the bank',
        action: 'ops_bank',
        tone: 'gold',
      };
    case 'BANK_LOGIN_EMAILED':
      if (bankLogins.length > 0 && activeBanks.length === 0) {
        return {
          waitingOn: 'OPS',
          who: ops,
          headline: 'All applied banks declined. Submit to an alternate bank under the exact same Ref #.',
          actionLabel: 'Apply to another bank',
          action: 'ops_bank',
          tone: 'alert',
        };
      }
      return {
        waitingOn: 'BANK',
        who: activeBanksLabel,
        headline: `Application sent to ${activeBanksLabel}. Waiting for the bank's reply.`,
        actionLabel: 'See bank emails',
        action: 'bank_mail',
        tone: 'ongoing',
      };
    case 'BANK_REVERT_REPLIED':
      if (bankLogins.length > 0 && activeBanks.length === 0) {
        return {
          waitingOn: 'OPS',
          who: ops,
          headline: 'All applied banks declined. Submit to an alternate bank under the exact same Ref #.',
          actionLabel: 'Apply to another bank',
          action: 'ops_bank',
          tone: 'alert',
        };
      }
      return {
        waitingOn: 'BANK',
        who: activeBanksLabel,
        headline: `Reply sent to ${activeBanksLabel}. Waiting for their answer.`,
        actionLabel: 'See bank emails',
        action: 'bank_mail',
        tone: 'ongoing',
      };
    case 'BANK_REVERT_DOCS_REQUESTED':
      if (pending > 0) {
        return {
          waitingOn: 'TEAM_MANAGER',
          who: tm,
          headline: `${docBanksLabel} asked for ${pending} more document${pending === 1 ? '' : 's'}. Get ${pending === 1 ? 'it' : 'them'} from the client and upload.`,
          actionLabel: `Upload ${pending} document${pending === 1 ? '' : 's'}`,
          action: 'docs',
          tone: 'alert',
        };
      }
      return {
        waitingOn: 'OPS',
        who: ops,
        headline: `The documents ${docBanksLabel} asked for are uploaded. Reply to ${docBanksLabel} with them.`,
        actionLabel: 'Reply to bank',
        action: 'bank_mail',
        tone: 'gold',
      };
    case 'BANK_APPROVED_STAGE':
    default: {
      const approvedLabel =
        approvedBanks.length > 0 ? approvedBanks.map((b) => b.bankName).join(', ') : activeBanksLabel;
      return {
        waitingOn: 'DONE',
        who: approvedLabel,
        headline: `Positive reply from ${approvedLabel}. Keep tracking it to disbursal.`,
        actionLabel: 'See progress',
        action: 'bank_mail',
        tone: 'emerald',
      };
    }
  }
}

function waitingLabel(ns: NextStep): string {
  if (ns.waitingOn === 'DONE') return 'Approved';
  if (ns.waitingOn === 'BANK') return 'Waiting on bank';
  if (ns.waitingOn === 'OPS') return 'Waiting on Ops';
  return 'Waiting on Team Manager';
}

function StepDots({ step }: { step: number }) {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {SIMPLE_STEPS.map((s) => (
        <span
          key={s.step}
          className={`h-1.5 w-5 rounded-full ${s.step <= step ? 'bg-[var(--bw-primary)]' : 'bg-[var(--bw-line-strong)]'}`}
        />
      ))}
    </span>
  );
}

const inp =
  'w-full h-9 px-2.5 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-card)] text-xs text-[var(--bw-ink)] outline-none focus:border-[var(--bw-primary)]';
const ta =
  'w-full p-2.5 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-card)] text-xs text-[var(--bw-ink)] outline-none focus:border-[var(--bw-primary)]';
const num = (v: string) => Math.max(0, Number(v) || 0);

function emptyApplicant(overrides?: Partial<ApplicantProfile>): ApplicantProfile {
  return {
    fullName: '',
    workEmail: '',
    personalEmail: '',
    phone: '+971 50 ',
    nationality: 'UAE Expat',
    emiratesId: '',
    passportNo: '',
    ageYears: 36,
    residency: 'expat_resident',
    employmentType: 'salaried',
    selfEmployedMethod: 'turnover_12m',
    employerOrCompanyName: '',
    designationOrActivity: '',
    companySharePct: 100,
    monthlyIncomeAed: 35_000,
    annualTurnover12mAed: 0,
    industryMarginPct: 12,
    existingEmisAed: 0,
    creditCardLimitsAed: 25_000,
    lengthOfServiceOrBusinessYears: 3,
    ...overrides,
  };
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printInformationSheetWindow(item: StaffSafeCaseLogin): void {
  if (typeof window === 'undefined') return;
  const info = item.informationSheet;
  const docs = Array.isArray(item.documents) ? item.documents : [];
  const verifiedDocs = docs.filter((d) => d.status === 'verified').length;
  const uploadedDocs = docs.filter((d) => d.status === 'uploaded').length;
  const pendingDocs = docs.filter((d) => d.status === 'pending').length;
  const reqLoan = Number(item.propertyDetails?.requestedLoanAed || 0);
  const propVal = Number(item.propertyDetails?.propertyValueAed || 0);
  const targetBanks = Array.isArray(info?.targetBanks)
    ? info.targetBanks
    : Array.isArray(item.propertyDetails?.preferredBanks)
      ? item.propertyDetails.preferredBanks
      : [];

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Corporate Information Sheet — ${escapeHtml(item.refId)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #070e1a; margin: 28px; font-size: 12px; line-height: 1.5; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #042c22; padding-bottom: 14px; margin-bottom: 18px; }
    .brand { font-size: 18px; font-weight: 800; color: #042c22; letter-spacing: -0.02em; }
    .sub { font-size: 11px; color: #5b6472; }
    .refbox { text-align: right; background: #faf5e8; border: 1px solid #d7b158; border-radius: 8px; padding: 8px 12px; }
    .refcode { font-family: monospace; font-size: 15px; font-weight: 800; color: #070e1a; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #042c22; border-bottom: 1px solid #dde3ea; padding-bottom: 4px; margin: 16px 0 8px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .box { border: 1px solid #dde3ea; border-radius: 8px; padding: 10px; background: #f8fafc; }
    .lbl { font-size: 10px; text-transform: uppercase; color: #5b6472; font-weight: 700; }
    .val { font-size: 13px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { border: 1px solid #dde3ea; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-size: 10.5px; text-transform: uppercase; }
    .sig { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 26px; }
    .sigline { border-top: 1px solid #070e1a; padding-top: 6px; font-size: 11px; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <div class="brand">BETTERWAY MORTGAGES LLC · DUBAI</div>
      <div class="sub">Corporate Mortgage Information Sheet · CBUAE 2026 Compliant · Zero Client Broker Fee</div>
      <div class="sub">Team Manager: ${escapeHtml(item.teamManagerName || item.createdByName)} · Operations Manager: ${escapeHtml(item.operationsManagerName || 'Elton Frank')}</div>
    </div>
    <div class="refbox">
      <div class="lbl">Locked Case Reference #</div>
      <div class="refcode">${escapeHtml(item.refId)}</div>
      <div class="sub">Date: ${escapeHtml(item.createdDateDubai)}</div>
    </div>
  </div>

  <h2>1. CBUAE 2026 Eligibility &amp; Financial Snapshot</h2>
  <div class="grid">
    <div class="box"><div class="lbl">Assessed Monthly Income</div><div class="val">AED ${Number(info?.cbuaeMetrics?.assessedMonthlyIncomeAed ?? 0).toLocaleString('en-US')}</div></div>
    <div class="box"><div class="lbl">Stressed DBR (@ ${escapeHtml(String(Number(info?.cbuaeMetrics?.stressedRatePct ?? 6)))}% Stress)</div><div class="val">${escapeHtml(String(Number(info?.cbuaeMetrics?.stressedDbrPct ?? 0)))}% (${info?.cbuaeMetrics?.eligible ? 'WITHIN 50% CAP' : 'REVIEW REQUIRED'})</div></div>
    <div class="box"><div class="lbl">Requested Loan &amp; LTV</div><div class="val">AED ${reqLoan.toLocaleString('en-US')} (${escapeHtml(String(Number(item.propertyDetails?.ltvPct ?? 0)))}% / Max ${escapeHtml(String(Number(info?.cbuaeMetrics?.maxLtvPct ?? 80)))}%)</div></div>
  </div>

  <h2>2. Applicant &amp; Property Summary</h2>
  <table>
    <tr><th style="width:24%">Main Applicant</th><td>${escapeHtml(info?.clientSummary || item.mainApplicant?.fullName || 'Client')} · Work Email: ${escapeHtml(item.mainApplicant?.workEmail || '—')} · Phone: ${escapeHtml(item.mainApplicant?.phone || '—')}</td></tr>
    <tr><th>Co-Borrower</th><td>${escapeHtml(info?.coBorrowerSummary || (item.coBorrower ? item.coBorrower.fullName : 'Single Applicant'))}</td></tr>
    <tr><th>Property &amp; Loan</th><td>${escapeHtml(info?.propertySummary || item.propertyDetails?.community || 'Dubai')} · Value AED ${propVal.toLocaleString('en-US')} · Tenure ${Number(item.propertyDetails?.tenureYears ?? 25)} yrs</td></tr>
    <tr><th>Target Banks</th><td>${escapeHtml(targetBanks.join(', '))}</td></tr>
    <tr><th>Liabilities Breakdown</th><td>${escapeHtml(info?.liabilitiesBreakdown || 'Declared in CBUAE profile')}</td></tr>
    <tr><th>Banking Relationship</th><td>${escapeHtml(info?.bankingRelationship || 'Standard UAE salary transfer / banking')}</td></tr>
    <tr><th>Source of Down Payment</th><td>${escapeHtml(info?.sourceOfDownPayment || 'Verified personal liquid savings')}</td></tr>
    <tr><th>Special Conditions</th><td>${escapeHtml(info?.specialConditions || 'None')}</td></tr>
    <tr><th>Documents Status</th><td>${verifiedDocs} Verified · ${uploadedDocs} Uploaded · ${pendingDocs} Pending (Total ${docs.length})</td></tr>
    <tr><th>Operations Review</th><td>${info?.reviewedByOps ? `APPROVED by ${escapeHtml(info.reviewedByName || 'Elton Frank')}` : 'Pending Operations Review'} ${info?.opsReviewNotes ? `— ${escapeHtml(info.opsReviewNotes)}` : ''}</td></tr>
  </table>

  <div class="sig">
    <div class="sigline"><strong>Team Manager / Customer Handling:</strong> ${escapeHtml(item.teamManagerName || item.createdByName)}</div>
    <div class="sigline"><strong>Operations Manager / Bank Submission Desk:</strong> ${escapeHtml(info?.reviewedByName || item.operationsManagerName || 'Elton Frank')}</div>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=920,height=760');
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}

function ApplicantFields({
  title,
  badge,
  value,
  onChange,
  relationship,
  onRelationshipChange,
}: {
  title: string;
  badge: string;
  value: ApplicantProfile;
  onChange: (next: ApplicantProfile) => void;
  relationship?: CoBorrowerProfile['relationshipToMain'];
  onRelationshipChange?: (rel: CoBorrowerProfile['relationshipToMain']) => void;
}) {
  const isSe =
    value.employmentType === 'self_employed_full' ||
    value.employmentType === 'self_employed_low_doc' ||
    value.employmentType === 'non_resident_self_employed';

  const effectiveSeMethod: SelfEmployedMethod =
    value.selfEmployedMethod ??
    (value.employmentType === 'self_employed_low_doc' ? 'bank_credits_low_doc' : 'turnover_12m');

  const onSync = (changed: 'employment' | 'residency', val: string) => {
    const synced = syncEmploymentAndResidency({
      changed,
      employment: changed === 'employment' ? (val as CbuaeBorrowerProfile) : value.employmentType,
      residency: changed === 'residency' ? (val as CbuaeResidency) : value.residency,
    });
    const nextSeMethod: SelfEmployedMethod | undefined =
      synced.employment === 'self_employed_low_doc'
        ? 'bank_credits_low_doc'
        : synced.employment === 'self_employed_full' || synced.employment === 'non_resident_self_employed'
          ? value.selfEmployedMethod === 'bank_credits_low_doc'
            ? 'turnover_12m'
            : value.selfEmployedMethod ?? 'turnover_12m'
          : undefined;
    onChange({
      ...value,
      employmentType: synced.employment,
      residency: synced.residency,
      selfEmployedMethod: nextSeMethod,
    });
  };

  const assessed = useMemo(
    () =>
      calculateAssessedMonthlyIncome({
        residency: value.residency,
        borrowerProfile: value.employmentType,
        monthlyIncomeAed: value.monthlyIncomeAed,
        selfEmployedMethod: isSe ? effectiveSeMethod : undefined,
        annualCompanyTurnover12mAed: isSe ? value.annualTurnover12mAed : undefined,
        industryMarginPct: isSe ? value.industryMarginPct : undefined,
        companySharePct: isSe ? value.companySharePct : undefined,
        avgMonthlyBankCreditsAed: isSe && effectiveSeMethod === 'bank_credits_low_doc' ? value.monthlyIncomeAed : undefined,
      }),
    [value, isSe, effectiveSeMethod],
  );

  return (
    <div className="rounded-2xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)]/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--bw-line)]">
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-full bg-[var(--bw-panel)] text-[#ecd9a2] text-[10px] font-bold uppercase tracking-wider">
            {badge}
          </span>
          <h4 className="font-display text-sm font-extrabold text-[var(--bw-ink)]">{title}</h4>
        </div>
        <span className="text-[11px] font-mono-num font-bold text-[var(--bw-primary)]">
          Assessed: {fmtAed(assessed.assessedMonthlyIncomeAed)}/mo
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
        <label className="space-y-1">
          <span className="font-bold">Full Legal Name *</span>
          <input
            required
            value={value.fullName}
            onChange={(e) => onChange({ ...value, fullName: e.target.value })}
            placeholder="Full Name as per Passport"
            className={inp}
          />
        </label>
        <label className="space-y-1">
          <span className="font-bold text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]">
            Official Work Email * (Mandatory)
          </span>
          <input
            required
            type="email"
            value={value.workEmail}
            onChange={(e) => onChange({ ...value, workEmail: e.target.value })}
            placeholder="name@company.ae"
            className={`${inp} border-[var(--bw-gold)]`}
          />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Personal Email</span>
          <input
            type="email"
            value={value.personalEmail}
            onChange={(e) => onChange({ ...value, personalEmail: e.target.value })}
            placeholder="personal@email.com"
            className={inp}
          />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Mobile / WhatsApp *</span>
          <input
            required
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
            placeholder="+971 50 ..."
            className={inp}
          />
        </label>
        {relationship !== undefined && onRelationshipChange && (
          <label className="space-y-1">
            <span className="font-bold">Relationship to Main Applicant *</span>
            <select
              value={relationship}
              onChange={(e) => onRelationshipChange(e.target.value as CoBorrowerProfile['relationshipToMain'])}
              className={inp}
            >
              <option value="Spouse">Spouse</option>
              <option value="Business Partner">Business Partner</option>
              <option value="Parent">Parent</option>
              <option value="Sibling">Sibling</option>
              <option value="Child">Child</option>
              <option value="Co-Investor">Co-Investor</option>
            </select>
          </label>
        )}
        <label className="space-y-1">
          <span className="font-bold">Nationality</span>
          <input value={value.nationality} onChange={(e) => onChange({ ...value, nationality: e.target.value })} className={inp} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Emirates ID</span>
          <input value={value.emiratesId} onChange={(e) => onChange({ ...value, emiratesId: e.target.value })} placeholder="784-XXXX-XXXXXXX-X" className={`${inp} font-mono-num`} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Passport Number</span>
          <input value={value.passportNo} onChange={(e) => onChange({ ...value, passportNo: e.target.value })} placeholder="Passport No." className={`${inp} font-mono-num`} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Age (Years)</span>
          <input type="number" min={21} max={75} value={value.ageYears} onChange={(e) => onChange({ ...value, ageYears: num(e.target.value) })} className={`${inp} font-mono-num`} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Employment Type (Synced)</span>
          <select value={value.employmentType} onChange={(e) => onSync('employment', e.target.value)} className={inp}>
            <option value="salaried">Salaried (UAE Resident)</option>
            <option value="self_employed_full">Self-Employed — Full Doc</option>
            <option value="self_employed_low_doc">Self-Employed — Low Doc</option>
            <option value="non_resident_salaried">Non-Resident — Salaried</option>
            <option value="non_resident_self_employed">Non-Resident — Self-Employed</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-bold">Residency (Synced)</span>
          <select value={value.residency} onChange={(e) => onSync('residency', e.target.value)} className={inp}>
            <option value="expat_resident">UAE Expat Resident</option>
            <option value="uae_national">UAE National</option>
            <option value="non_resident">Non-Resident</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-bold">{isSe ? 'Company Legal Name (Trade License)' : 'Employer Company Name'}</span>
          <input value={value.employerOrCompanyName} onChange={(e) => onChange({ ...value, employerOrCompanyName: e.target.value })} placeholder={isSe ? 'Company LLC' : 'Employer LLC'} className={inp} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">{isSe ? 'Business Activity / Role' : 'Job Title / Designation'}</span>
          <input value={value.designationOrActivity} onChange={(e) => onChange({ ...value, designationOrActivity: e.target.value })} placeholder={isSe ? 'Managing Partner' : 'Senior Manager'} className={inp} />
        </label>

        {!isSe ? (
          <label className="space-y-1">
            <span className="font-bold">Monthly Salary (AED)</span>
            <input type="number" min={0} value={value.monthlyIncomeAed} onChange={(e) => onChange({ ...value, monthlyIncomeAed: num(e.target.value) })} className={`${inp} font-mono-num font-bold`} />
          </label>
        ) : (
          <>
            <label className="space-y-1">
              <span className="font-bold">Self-Employed Method</span>
              <select
                value={effectiveSeMethod}
                onChange={(e) => {
                  const nextMethod = e.target.value as SelfEmployedMethod;
                  const nextEmployment: CbuaeBorrowerProfile =
                    value.residency === 'non_resident'
                      ? value.employmentType
                      : nextMethod === 'bank_credits_low_doc'
                        ? 'self_employed_low_doc'
                        : value.employmentType === 'self_employed_low_doc'
                          ? 'self_employed_full'
                          : value.employmentType;
                  onChange({
                    ...value,
                    selfEmployedMethod: nextMethod,
                    employmentType: nextEmployment,
                  });
                }}
                className={inp}
              >
                <option value="turnover_12m">12M Company Turnover × Margin × Share %</option>
                <option value="bank_credits_low_doc">Low-Doc Bank Statement Credits (60% LTV)</option>
              </select>
            </label>
            {effectiveSeMethod === 'bank_credits_low_doc' ? (
              <label className="space-y-1">
                <span className="font-bold">Avg Monthly Bank Credits (AED)</span>
                <input type="number" min={0} value={value.monthlyIncomeAed} onChange={(e) => onChange({ ...value, monthlyIncomeAed: num(e.target.value) })} className={`${inp} font-mono-num font-bold`} />
              </label>
            ) : (
              <>
                <label className="space-y-1">
                  <span className="font-bold">12M Company Turnover (AED)</span>
                  <input type="number" min={0} value={value.annualTurnover12mAed} onChange={(e) => onChange({ ...value, annualTurnover12mAed: num(e.target.value) })} className={`${inp} font-mono-num font-bold`} />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Industry Margin %</span>
                  <input type="number" min={1} max={60} value={value.industryMarginPct} onChange={(e) => onChange({ ...value, industryMarginPct: Math.min(60, Math.max(1, num(e.target.value))) })} className={`${inp} font-mono-num`} />
                </label>
              </>
            )}
            <label className="space-y-1">
              <span className="font-bold">Company Shareholding %</span>
              <input type="number" min={1} max={100} value={value.companySharePct} onChange={(e) => onChange({ ...value, companySharePct: Math.min(100, Math.max(1, num(e.target.value))) })} className={`${inp} font-mono-num font-bold`} />
            </label>
          </>
        )}

        <label className="space-y-1">
          <span className="font-bold">Existing Loan EMIs (AED/mo)</span>
          <input type="number" min={0} value={value.existingEmisAed} onChange={(e) => onChange({ ...value, existingEmisAed: num(e.target.value) })} className={`${inp} font-mono-num`} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">Total Credit Card Limits (AED)</span>
          <input type="number" min={0} value={value.creditCardLimitsAed} onChange={(e) => onChange({ ...value, creditCardLimitsAed: num(e.target.value) })} className={`${inp} font-mono-num`} />
        </label>
        <label className="space-y-1">
          <span className="font-bold">{isSe ? 'Length of Business (Yrs)' : 'Length of Service (Yrs)'}</span>
          <input type="number" min={0} max={50} step="0.5" value={value.lengthOfServiceOrBusinessYears} onChange={(e) => onChange({ ...value, lengthOfServiceOrBusinessYears: Math.max(0, Number(e.target.value) || 0) })} className={`${inp} font-mono-num`} />
        </label>
      </div>
    </div>
  );
}

export function CaseLoginWorkbench({
  deskLabel = 'Client Case Desk',
  defaultOpenCreate = false,
  onLoginsLoaded,
}: {
  deskLabel?: string;
  defaultOpenCreate?: boolean;
  onLoginsLoaded?: (items: StaffSafeCaseLogin[]) => void;
}) {
  const { user, toast } = useOs();
  const pathname = usePathname() || '/os/coordinator';
  const router = useRouter();
  const searchParams = useSearchParams();
  const [logins, setLogins] = useState<StaffSafeCaseLogin[]>([]);
  const [scope, setScope] = useState<ScopeKind>('CREATOR_ONLY');
  const [canOperateBankDesk, setCanOperateBankDesk] = useState(false);
  const [opsUnreadCount, setOpsUnreadCount] = useState(0);
  const [openBankDocRequestsCount, setOpenBankDocRequestsCount] = useState(0);

  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | StageCode>('ALL');
  const [stepFilter, setStepFilter] = useState<'ALL' | 1 | 2 | 3 | 4 | 5>('ALL');
  const [createOpen, setCreateOpen] = useState(defaultOpenCreate);
  const [submitting, setSubmitting] = useState(false);

  // Selected Case Login 360° drawer / Separate Page mode
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pageViewMode, setPageViewMode] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('docs');
  const [docTab, setDocTab] = useState<'main_applicant' | 'co_borrower' | 'property'>('main_applicant');
  const [staffReply, setStaffReply] = useState('');
  const [opsAlertNote, setOpsAlertNote] = useState('');
  const [opsReviewRemarks, setOpsReviewRemarks] = useState('');
  const [additionalDocFiles, setAdditionalDocFiles] = useState<Record<string, string>>({});

  // Information Sheet editable draft (synced when selected changes)
  const [infoDraft, setInfoDraft] = useState({
    liabilitiesBreakdown: '',
    bankingRelationship: '',
    sourceOfDownPayment: '',
    specialConditions: '',
    signedByClient: false,
    informationSheetReady: true,
  });

  // Bank Login via Platform Email composer state
  const [bankMailForm, setBankMailForm] = useState({
    bankName: 'Emirates NBD',
    bankRmName: '',
    bankEmail: resolveDefaultBankEmail('Emirates NBD'),
    productType: '3-Year Fixed · 3.99% STL',
    ratePct: 3.99,
    loanAmountAed: 2_500_000,
    bankPortalRef: '',
    subject: '',
    body: '',
    notes: '',
  });

  // Bank Mail Reply composer state
  const [replyMailForm, setReplyMailForm] = useState({
    bankLoginId: '',
    bankName: 'Emirates NBD',
    toEmail: resolveDefaultBankEmail('Emirates NBD'),
    subject: '',
    body: '',
    extraAttachment: '',
  });

  // Log / Record Inbound Bank Revert Email form state
  const [revertForm, setRevertForm] = useState({
    bankLoginId: '',
    bankName: 'Emirates NBD',
    fromName: '',
    fromEmail: resolveDefaultBankEmail('Emirates NBD'),
    subject: '',
    body: '',
    attachmentsCsv: '',
  });

  // Per-bank filter for the Bank Emails thread ('ALL' or a BankLoginApplication.id)
  const [mailBankFilter, setMailBankFilter] = useState<'ALL' | string>('ALL');

  // Provisioned Client Portal Modal
  const [provisionedModal, setProvisionedModal] = useState<{
    refId: string;
    tempPassword: string;
    portalUrl: string;
    mainName: string;
    coName?: string;
    mainWorkEmail: string;
    coWorkEmail?: string;
  } | null>(null);

  // Permanent Lead Ref # Carry-Through (from Leads / Cold Calling -> Enquiry -> Case Login)
  const [preferredRefId, setPreferredRefId] = useState('');
  const [sourceLeadId, setSourceLeadId] = useState('');
  const [availableLeads, setAvailableLeads] = useState<Array<{
    id: string;
    reference_code: string;
    contact_name: string;
    contact_phone: string;
    contact_email?: string;
    source_channel?: string;
    community?: string;
    property_price_aed?: number;
    monthly_income_aed?: number;
    status?: string;
  }>>([]);

  // New Case Login Form State
  const [leadChannel, setLeadChannel] = useState('Cold Calling');
  const [emirate, setEmirate] = useState('Dubai');
  const [community, setCommunity] = useState('Dubai Hills Estate');
  const [projectOrBuilding, setProjectOrBuilding] = useState('');
  const [propertyType, setPropertyType] = useState<'Apartment' | 'Villa' | 'Townhouse' | 'Commercial' | 'Land'>('Villa');
  const [transactionType, setTransactionType] = useState<(typeof MORTGAGE_TYPES)[number]>('Resale Purchase (Secondary)');
  const [propertyValueAed, setPropertyValueAed] = useState(3_500_000);
  const [requestedLoanAed, setRequestedLoanAed] = useState(2_800_000);
  const [tenureYears, setTenureYears] = useState(25);
  const [preferredBanks, setPreferredBanks] = useState<string[]>(['Emirates NBD', 'ADIB', 'Mashreq Bank']);
  const [startingStage, setStartingStage] = useState<StageCode>('04_COLLECT_PAPERS');
  const [initialNote, setInitialNote] = useState('');
  const [createInfoSheet, setCreateInfoSheet] = useState({
    liabilitiesBreakdown: '',
    bankingRelationship: '',
    sourceOfDownPayment: 'Verified UAE personal savings & liquid funds',
    specialConditions: '',
    signedByClient: false,
  });
  const [teamManagerUpdateNote, setTeamManagerUpdateNote] = useState('');

  // Co-Borrower is NOT mandatory and can be neglected for single-applicant Case Logins
  const [includeCoBorrower, setIncludeCoBorrower] = useState(false);

  const [mainApplicant, setMainApplicant] = useState<ApplicantProfile>(() => emptyApplicant());
  const [coBorrower, setCoBorrower] = useState<CoBorrowerProfile>(() => ({
    ...emptyApplicant({ monthlyIncomeAed: 24_000 }),
    relationshipToMain: 'Spouse',
  }));

  // Simple UX state: 3-step create form, one bank-email composer at a time, per-case busy guard
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(1);
  const [composer, setComposer] = useState<'none' | 'reply' | 'revert'>('none');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadLogins = useCallback(async () => {
    try {
      const [r, lr] = await Promise.all([
        fetch('/api/v1/case-logins', { cache: 'no-store' }),
        fetch('/api/v1/crm/leads', { cache: 'no-store' }).catch(() => null),
      ]);
      if (r.ok) {
        const d = (await r.json()) as {
          caseLogins?: StaffSafeCaseLogin[];
          scope?: ScopeKind;
          canOperateBankDesk?: boolean;
          opsUnreadCount?: number;
          openBankDocRequestsCount?: number;
        };
        const items = d.caseLogins ?? [];
        setLogins(items);
        if (d.scope) setScope(d.scope);
        if (typeof d.canOperateBankDesk === 'boolean') setCanOperateBankDesk(d.canOperateBankDesk);
        setOpsUnreadCount(Number(d.opsUnreadCount ?? 0));
        setOpenBankDocRequestsCount(Number(d.openBankDocRequestsCount ?? 0));
        onLoginsLoaded?.(items);
      }
      if (lr && lr.ok) {
        const ld = (await lr.json()) as { leads?: typeof availableLeads };
        setAvailableLeads((ld.leads ?? []).filter((l) => l.status !== 'Cancelled' && l.status !== 'Lost'));
      }
    } catch {
      /* ignore */
    }
  }, [onLoginsLoaded]);
  useLiveRefresh(loadLogins, ['cases']);

  useEffect(() => {
    void loadLogins();
  }, [loadLogins]);

  // Auto-prefill Permanent Ref # OR open a specific Case Login & Drawer Tab from URL query (?caseId=...&tab=...&view=page)
  useEffect(() => {
    const qCaseId = searchParams?.get('caseId');
    const qTab = searchParams?.get('tab') as DrawerTab | null;
    const qView = searchParams?.get('view');
    if (qCaseId) {
      setSelectedId(qCaseId);
      setPageViewMode(qView === 'page');
      if (qTab && ['docs', 'info_sheet', 'ops_bank', 'bank_mail', 'alerts_portal'].includes(qTab)) {
        setDrawerTab(qTab);
      }
    } else if (qView !== 'page') {
      setPageViewMode(false);
    }
  }, [searchParams]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);

    const ref = sp.get('ref');
    const createFlag = sp.get('create');
    if (ref || createFlag === '1') {
      setCreateOpen(true);
      if (ref) setPreferredRefId(ref.trim().toUpperCase());
      const lid = sp.get('leadId');
      if (lid) setSourceLeadId(lid);
      const qName = sp.get('name');
      const qPhone = sp.get('phone');
      const qEmail = sp.get('email');
      const qChannel = sp.get('channel');
      const qCommunity = sp.get('community');
      const qPrice = Number(sp.get('price') || 0);
      const qIncome = Number(sp.get('income') || 0);
      if (qChannel) setLeadChannel(qChannel);
      if (qCommunity) setCommunity(qCommunity);
      if (qPrice >= 100_000) {
        setPropertyValueAed(qPrice);
        setRequestedLoanAed(Math.round(qPrice * 0.8));
      }
      setMainApplicant((prev) => ({
        ...prev,
        fullName: qName || prev.fullName,
        phone: qPhone || prev.phone,
        workEmail: qEmail || prev.workEmail,
        monthlyIncomeAed: qIncome > 0 ? qIncome : prev.monthlyIncomeAed,
      }));
    }
  }, []);

  const selected = useMemo(() => logins.find((l) => l.id === selectedId) ?? null, [logins, selectedId]);

  const targetBankLoginForMail = useCallback(
    (bl: BankLoginApplication, refId: string, clientName: string) => {
      setMailBankFilter(bl.id);
      setReplyMailForm((prev) => ({
        ...prev,
        bankLoginId: bl.id,
        bankName: bl.bankName,
        toEmail: bl.bankEmail || resolveDefaultBankEmail(bl.bankName),
        subject: `Re: [${refId}] Bank Login Application — ${bl.bankName} — ${clientName}`,
      }));
      setRevertForm((prev) => ({
        ...prev,
        bankLoginId: bl.id,
        bankName: bl.bankName,
        fromName: bl.bankRmName || `${bl.bankName} Mortgage Credit Underwriting`,
        fromEmail: bl.bankEmail || resolveDefaultBankEmail(bl.bankName),
        subject: `Re: [${refId}] Bank Login Application — ${bl.bankName} — ${clientName}`,
      }));
    },
    [],
  );

  const prevCaseIdRef = useRef<string | null>(null);

  // Hydrate Info Sheet + Bank Mail forms whenever selected case changes (preserving active filter/drafts on same-case refresh)
  useEffect(() => {
    if (!selected) {
      prevCaseIdRef.current = null;
      return;
    }
    const isSameCase = prevCaseIdRef.current === selected.id;
    prevCaseIdRef.current = selected.id;

    if (!isSameCase) {
      setMailBankFilter('ALL');
      setComposer('none');
      setOpsReviewRemarks(selected.opsHandoff?.opsReviewRemarks ?? '');
      const info = selected.informationSheet;
      setInfoDraft({
        liabilitiesBreakdown: info?.liabilitiesBreakdown ?? '',
        bankingRelationship: info?.bankingRelationship ?? '',
        sourceOfDownPayment: info?.sourceOfDownPayment ?? '',
        specialConditions: info?.specialConditions ?? '',
        signedByClient: Boolean(info?.signedByClient),
        informationSheetReady: info?.informationSheetReady !== false,
      });
    }

    const bankLogins = selected.bankLogins ?? [];
    const appliedNamesLower = new Set(bankLogins.map((b) => b.bankName.trim().toLowerCase()));
    const prefBanks = selected.propertyDetails?.preferredBanks ?? [];
    const defaultNewBank =
      prefBanks.find((b) => !appliedNamesLower.has(b.trim().toLowerCase())) ||
      prefBanks[0] ||
      bankLogins[0]?.bankName ||
      'Emirates NBD';
    const existingNewMatch = bankLogins.find(
      (b) => b.bankName.trim().toLowerCase() === defaultNewBank.trim().toLowerCase(),
    );
    const defaultNewEmail = existingNewMatch?.bankEmail || resolveDefaultBankEmail(defaultNewBank);
    const rateDefault = selected.mainApplicant?.residency === 'non_resident' ? 4.99 : 3.99;
    const clientName = selected.mainApplicant?.fullName || 'Client';

    setBankMailForm((prev) => ({
      bankName: defaultNewBank,
      bankRmName: existingNewMatch?.bankRmName || `${defaultNewBank} Mortgage Desk`,
      bankEmail: defaultNewEmail,
      productType: selected.mainApplicant?.residency === 'non_resident' ? '3-Year Fixed · 4.99% Non-Res' : '3-Year Fixed · 3.99% STL',
      ratePct: rateDefault,
      loanAmountAed: Number(selected.propertyDetails?.requestedLoanAed || 0),
      bankPortalRef: isSameCase ? prev.bankPortalRef : '',
      subject: `[${selected.refId}] Bank Login Application — ${defaultNewBank} — ${clientName}`,
      body: isSameCase ? prev.body : '',
      notes: isSameCase ? prev.notes : '',
    }));

    const activeBanks = bankLogins.filter((b) => b.status !== 'Declined');
    const fallbackTargetBl =
      activeBanks.find((b) => b.status === 'Bank Revert — Docs Requested') ||
      activeBanks[0] ||
      bankLogins[0];

    setMailBankFilter((prevFilter) => {
      if (!isSameCase || prevFilter === 'ALL') return 'ALL';
      return bankLogins.some((b) => b.id === prevFilter) ? prevFilter : 'ALL';
    });

    setReplyMailForm((prev) => {
      const keptBl = isSameCase && prev.bankLoginId ? bankLogins.find((b) => b.id === prev.bankLoginId) : undefined;
      const targetBl = keptBl || fallbackTargetBl;
      const targetBank = targetBl?.bankName || (isSameCase && !prev.bankLoginId && prev.bankName ? prev.bankName : defaultNewBank);
      const targetEmail = targetBl?.bankEmail || (isSameCase && !prev.bankLoginId && prev.toEmail ? prev.toEmail : resolveDefaultBankEmail(targetBank));
      return {
        bankLoginId: targetBl?.id || '',
        bankName: targetBank,
        toEmail: targetEmail,
        subject: `Re: [${selected.refId}] Bank Login Application — ${targetBank} — ${clientName}`,
        body: isSameCase ? prev.body : '',
        extraAttachment: isSameCase ? prev.extraAttachment : '',
      };
    });

    setRevertForm((prev) => {
      const keptBl = isSameCase && prev.bankLoginId ? bankLogins.find((b) => b.id === prev.bankLoginId) : undefined;
      const targetBl = keptBl || fallbackTargetBl;
      const targetBank = targetBl?.bankName || (isSameCase && !prev.bankLoginId && prev.bankName ? prev.bankName : defaultNewBank);
      const targetEmail = targetBl?.bankEmail || (isSameCase && !prev.bankLoginId && prev.fromEmail ? prev.fromEmail : resolveDefaultBankEmail(targetBank));
      return {
        bankLoginId: targetBl?.id || '',
        bankName: targetBank,
        fromName: targetBl?.bankRmName || `${targetBank} Mortgage Credit Underwriting`,
        fromEmail: targetEmail,
        subject: `Re: [${selected.refId}] Bank Login Application — ${targetBank} — ${clientName}`,
        body: isSameCase ? prev.body : '',
        attachmentsCsv: isSameCase ? prev.attachmentsCsv : '',
      };
    });
  }, [selected]);

  const applyLeadToForm = (leadId: string) => {
    const hit = availableLeads.find((l) => l.id === leadId);
    if (!hit) {
      setPreferredRefId('');
      setSourceLeadId('');
      return;
    }
    setSourceLeadId(hit.id);
    setPreferredRefId(hit.reference_code);
    if (hit.source_channel) setLeadChannel(hit.source_channel);
    if (hit.community) setCommunity(hit.community);
    if (hit.property_price_aed && hit.property_price_aed >= 100_000) {
      setPropertyValueAed(hit.property_price_aed);
      setRequestedLoanAed(Math.round(hit.property_price_aed * 0.8));
    }
    setMainApplicant((prev) => ({
      ...prev,
      fullName: hit.contact_name || prev.fullName,
      phone: hit.contact_phone || prev.phone,
      workEmail: hit.contact_email || prev.workEmail,
      monthlyIncomeAed: hit.monthly_income_aed && hit.monthly_income_aed > 0 ? hit.monthly_income_aed : prev.monthlyIncomeAed,
    }));
    toast(`Loaded Lead ${hit.reference_code} — Permanent Ref # carried into Case Login & Bank Mail!`);
  };

  // Live CBUAE Calculation Preview
  const jointPreview = useMemo(() => {
    const mainIsSe =
      mainApplicant.employmentType === 'self_employed_full' ||
      mainApplicant.employmentType === 'self_employed_low_doc' ||
      mainApplicant.employmentType === 'non_resident_self_employed';
    const mainSeMethod: SelfEmployedMethod | undefined = mainIsSe
      ? mainApplicant.selfEmployedMethod ??
        (mainApplicant.employmentType === 'self_employed_low_doc' ? 'bank_credits_low_doc' : 'turnover_12m')
      : undefined;
    const mainAssessed = calculateAssessedMonthlyIncome({
      residency: mainApplicant.residency,
      borrowerProfile: mainApplicant.employmentType,
      selfEmployedMethod: mainSeMethod,
      monthlyIncomeAed: mainApplicant.monthlyIncomeAed,
      annualCompanyTurnover12mAed: mainApplicant.annualTurnover12mAed,
      industryMarginPct: mainApplicant.industryMarginPct,
      companySharePct: mainApplicant.companySharePct,
      avgMonthlyBankCreditsAed: mainSeMethod === 'bank_credits_low_doc' ? mainApplicant.monthlyIncomeAed : undefined,
    });
    const coIsSe =
      coBorrower.employmentType === 'self_employed_full' ||
      coBorrower.employmentType === 'self_employed_low_doc' ||
      coBorrower.employmentType === 'non_resident_self_employed';
    const coSeMethod: SelfEmployedMethod | undefined = coIsSe
      ? coBorrower.selfEmployedMethod ??
        (coBorrower.employmentType === 'self_employed_low_doc' ? 'bank_credits_low_doc' : 'turnover_12m')
      : undefined;
    const coAssessed = includeCoBorrower
      ? calculateAssessedMonthlyIncome({
          residency: coBorrower.residency,
          borrowerProfile: coBorrower.employmentType,
          selfEmployedMethod: coSeMethod,
          monthlyIncomeAed: coBorrower.monthlyIncomeAed,
          annualCompanyTurnover12mAed: coBorrower.annualTurnover12mAed,
          industryMarginPct: coBorrower.industryMarginPct,
          companySharePct: coBorrower.companySharePct,
          avgMonthlyBankCreditsAed: coSeMethod === 'bank_credits_low_doc' ? coBorrower.monthlyIncomeAed : undefined,
        })
      : { assessedMonthlyIncomeAed: 0 };
    const combinedIncome = mainAssessed.assessedMonthlyIncomeAed + coAssessed.assessedMonthlyIncomeAed;
    const combinedEmis = mainApplicant.existingEmisAed + (includeCoBorrower ? coBorrower.existingEmisAed : 0);
    const combinedCc = mainApplicant.creditCardLimitsAed + (includeCoBorrower ? coBorrower.creditCardLimitsAed : 0);
    const effectiveResidency: CbuaeResidency =
      mainApplicant.residency === 'non_resident' || (includeCoBorrower && coBorrower.residency === 'non_resident')
        ? 'non_resident'
        : mainApplicant.residency;
    const mainMaxAge = mainApplicant.employmentType.includes('self_employed') || mainApplicant.residency === 'uae_national' ? 70 : 65;
    const mainRemYears = mainMaxAge - mainApplicant.ageYears;
    const coMaxAge = coBorrower.employmentType.includes('self_employed') || coBorrower.residency === 'uae_national' ? 70 : 65;
    const coRemYears = includeCoBorrower ? coMaxAge - coBorrower.ageYears : mainRemYears;
    const minRemYears = Math.min(mainRemYears, coRemYears, Math.max(1, Math.min(25, tenureYears)));
    const syntheticAge = mainMaxAge - minRemYears;
    return calculateCbuaeEligibility({
      propertyPriceAed: propertyValueAed,
      monthlyIncomeAed: combinedIncome,
      existingEmisAed: combinedEmis,
      creditCardLimitsAed: combinedCc,
      residency: effectiveResidency,
      borrowerProfile: mainApplicant.employmentType,
      selfEmployedMethod: mainSeMethod,
      ageYears: syntheticAge,
      isFirstHome: true,
      isOffPlan: transactionType === 'Off-Plan Finance',
      requestedLoanAed,
      interestRatePct: effectiveResidency === 'non_resident' ? 4.99 : 3.99,
    });
  }, [mainApplicant, coBorrower, includeCoBorrower, propertyValueAed, requestedLoanAed, tenureYears, transactionType]);

  const toggleBank = (bank: string) => {
    setPreferredBanks((prev) =>
      prev.includes(bank) ? prev.filter((b) => b !== bank) : prev.length < 3 ? [...prev, bank] : [...prev.slice(1), bank],
    );
  };

  const handleCreateLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createStep < 3) {
      setCreateStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s));
      return;
    }
    if (!mainApplicant.fullName.trim() || !mainApplicant.workEmail.trim()) {
      toast('Client name and work email are required (step 1).', 'err');
      return;
    }
    if (includeCoBorrower && (!coBorrower.fullName.trim() || !coBorrower.workEmail.trim())) {
      toast('Fill in the joint applicant name and work email, or remove the joint applicant (step 2).', 'err');
      return;
    }
    setSubmitting(true);
    try {
      const r = await fetch('/api/v1/case-logins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceLeadId: sourceLeadId || undefined,
          preferredRefId: preferredRefId.trim() || undefined,
          leadChannel,
          pipelineStage: startingStage,
          propertyDetails: {
            emirate,
            community,
            projectOrBuilding,
            propertyType,
            transactionType,
            isFirstHome: true,
            isOffPlan: transactionType === 'Off-Plan Finance',
            propertyValueAed,
            requestedLoanAed,
            ltvPct: propertyValueAed > 0 ? Math.round((requestedLoanAed / propertyValueAed) * 100) : 0,
            tenureYears,
            preferredBanks,
          },
          mainApplicant,
          hasCoBorrower: includeCoBorrower,
          coBorrower: includeCoBorrower ? coBorrower : null,
          initialNote,
          informationSheet: {
            ...createInfoSheet,
            informationSheetReady: true,
          },
          teamManagerUpdateNote,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(d.error || 'Failed to create Case Login', 'err');
        return;
      }
      toast(`Case ${d.clientPortalProvisioned.refId} created. Client portal is ready and Elton (Ops) has been alerted.`);
      setProvisionedModal({
        refId: d.clientPortalProvisioned.refId,
        tempPassword: d.clientPortalProvisioned.tempPassword,
        portalUrl: d.clientPortalProvisioned.portalUrl,
        mainName: mainApplicant.fullName,
        coName: includeCoBorrower ? coBorrower.fullName : undefined,
        mainWorkEmail: mainApplicant.workEmail,
        coWorkEmail: includeCoBorrower ? coBorrower.workEmail : undefined,
      });
      setMainApplicant(emptyApplicant());
      setCoBorrower({ ...emptyApplicant({ monthlyIncomeAed: 24_000 }), relationshipToMain: 'Spouse' });
      setIncludeCoBorrower(false);
      setPreferredRefId('');
      setSourceLeadId('');
      setInitialNote('');
      setTeamManagerUpdateNote('');
      setCreateInfoSheet({
        liabilitiesBreakdown: '',
        bankingRelationship: '',
        sourceOfDownPayment: 'Verified UAE personal savings & liquid funds',
        specialConditions: '',
        signedByClient: false,
      });
      setCreateOpen(false);
      setCreateStep(1);
      await loadLogins();
    } finally {
      setSubmitting(false);
    }
  };

  const patchCase = async (id: string, payload: Record<string, unknown>, okMsg: string): Promise<boolean> => {
    setBusyId(id);
    try {
      const r = await fetch(`/api/v1/case-logins/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(d.error || 'Could not update the case', 'err');
        return false;
      }
      toast(okMsg);
      await loadLogins();
      return true;
    } finally {
      setBusyId(null);
    }
  };

  const patchSelected = async (payload: Record<string, unknown>, okMsg: string): Promise<boolean> => {
    if (!selected) return false;
    return patchCase(selected.id, payload, okMsg);
  };

  /** One-click alert to the concerned person (Ops / Team Manager / Owners). */
  const sendAlert = async (item: StaffSafeCaseLogin, target: 'OPS_TEAM' | 'TEAM_MANAGER' | 'OWNERS', message?: string) => {
    const opsName = item.operationsManagerName || 'Elton Frank';
    const tmName = item.teamManagerName || item.createdByName || 'Team Manager';
    const label = target === 'OPS_TEAM' ? opsName : target === 'TEAM_MANAGER' ? tmName : 'both Owners';
    const stage = normalizeCorporateStage(item.corporateStage);
    // Handing the case to Ops for the first time (or after a docs query) also moves it forward to "Sent to Ops".
    if (target === 'OPS_TEAM' && (stage === 'CASE_LOGIN_OPENED' || stage === 'DOCS_QUERY_TO_TEAM_MANAGER')) {
      return patchCase(
        item.id,
        { alertOpsUpdate: { note: message?.trim() || 'Case and documents ready for Ops review.' } },
        `${item.refId} sent to ${opsName}. They have been alerted.`,
      );
    }
    return patchCase(
      item.id,
      { notifyPerson: { target, message: message?.trim() || undefined } },
      `Alert sent to ${label} for ${item.refId}.`,
    );
  };

  const alertFromDrawer = async (target: 'OPS_TEAM' | 'TEAM_MANAGER' | 'OWNERS') => {
    if (!selected) return;
    const ok = await sendAlert(selected, target, opsAlertNote);
    if (ok) setOpsAlertNote('');
  };

  /** Runs the single recommended next action for a case. */
  const runNextStep = (item: StaffSafeCaseLogin) => {
    const ns = getNextStep(item);
    if (ns.action === 'alert_ops') {
      void sendAlert(item, 'OPS_TEAM');
      return;
    }
    openCaseDrawer(item.id, ns.action);
  };

  const openCaseDrawer = (id: string, tab: DrawerTab = 'docs') => {
    setDocTab('main_applicant');
    setDrawerTab(tab);
    setSelectedId(id);
  };

  const copyPortalInvite = (refId: string, tempPassword: string | undefined, mainName: string, coName?: string | null) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://betterwaymortgages.ae';
    const greeting = coName ? `Dear ${mainName} & ${coName},` : `Dear ${mainName},`;
    const docsPhrase = coName ? 'Main Applicant & Co-Borrower documents' : 'your mortgage documents';
    const text = [
      `*Betterway Mortgages — Client Application Portal Invite*`,
      greeting,
      `Your official mortgage Case Login has been created with Betterway Mortgages LLC.`,
      ``,
      `• *Portal Link:* ${origin}/portal`,
      `• *Case Reference ID:* ${refId}`,
      tempPassword ? `• *Temporary Password:* ${tempPassword}` : `• *Status:* Sign in with your personal password (a temporary password is shown only once, when the login is created)`,
      ``,
      `Use "First-Time Portal Signup" with your Reference ID & Temporary Password to set your permanent password, view live 12-stage bank progress, and securely upload ${docsPhrase}.`,
      `AED 0 Client Broker Fee · Betterway Mortgages LLC, Dubai`,
    ].join('\n');
    void navigator.clipboard?.writeText(text);
    toast(`WhatsApp portal invite copied for ${refId}`);
  };

  // Corporate 5-step counts
  const stepCounts = useMemo(() => {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const l of logins) {
      const meta = getCorporateStageMeta(l.corporateStage);
      counts[meta.step as 1 | 2 | 3 | 4 | 5] += 1;
    }
    return counts;
  }, [logins]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logins.filter((l) => {
      if (stageFilter !== 'ALL' && l.pipelineStage !== stageFilter) return false;
      if (stepFilter !== 'ALL') {
        const meta = getCorporateStageMeta(l.corporateStage);
        if (meta.step !== stepFilter) return false;
      }
      if (!q) return true;
      return [
        l.refId,
        l.mainApplicant?.fullName ?? '',
        l.mainApplicant?.workEmail ?? '',
        l.coBorrower?.fullName ?? '',
        l.coBorrower?.workEmail ?? '',
        l.propertyDetails?.community ?? '',
        l.createdByName ?? '',
        ...(l.bankLogins ?? []).map((b) => `${b.bankName ?? ''} ${b.bankEmail ?? ''}`),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [logins, search, stageFilter, stepFilter]);


  const scopeBadgeText =
    scope === 'OWNER_ALL_COMPANY'
      ? 'Owner view · all cases'
      : scope === 'OPERATIONS_TEAM_DESK'
        ? 'Ops desk · review & bank emails'
        : scope === 'TEAM_MANAGER_DESK'
          ? 'Team Manager desk · your team\'s cases'
          : `Only clients created by ${user?.name || 'you'}`;

  // Cases where it is the signed-in person's turn to act
  const isMyTurn = useCallback(
    (item: StaffSafeCaseLogin): boolean => {
      const ns = getNextStep(item);
      if (ns.waitingOn === 'OPS') return canOperateBankDesk;
      if (ns.waitingOn === 'TEAM_MANAGER') {
        const me = (user?.name || '').trim().toLowerCase();
        const tm = (item.teamManagerName || item.createdByName || '').trim().toLowerCase();
        return !canOperateBankDesk || (Boolean(me) && me === tm);
      }
      return false;
    },
    [canOperateBankDesk, user?.name],
  );
  const myQueue = useMemo(() => logins.filter((l) => isMyTurn(l)), [logins, isMyTurn]);

  const isSeparatePageActive = Boolean(pageViewMode && selected);
  const closeCaseView = useCallback(() => {
    setSelectedId(null);
    if (pageViewMode) {
      setPageViewMode(false);
      router.replace(pathname);
    }
  }, [pageViewMode, pathname, router]);

  return (
    <section className="space-y-4">
      {!isSeparatePageActive && (
      <>
      {/* ── Simple desk header: what this page is + the one main button ── */}
      <div data-bw-guide="case-desk-header" className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--bw-soft)] border border-[var(--bw-line-strong)] text-[10.5px] font-bold text-[var(--bw-muted)] inline-flex items-center gap-1">
              <Lock size={11} />
              {scopeBadgeText}
            </span>
            {myQueue.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[10.5px] font-bold inline-flex items-center gap-1">
                <Bell size={11} /> {myQueue.length} waiting for you
              </span>
            )}
          </div>
          <h2 className="sr-only">{deskLabel}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/portal" target="_blank" rel="noopener noreferrer" className="bw-btn bw-btn-outline text-xs">
            <KeyRound size={14} /> Client Portal
          </Link>
          <button
            type="button"
            onClick={() => {
              setCreateOpen((v) => !v);
              setCreateStep(1);
            }}
            className="bw-btn bw-btn-obsidian text-xs px-4"
          >
            {createOpen ? <X size={15} /> : <Plus size={15} />} {createOpen ? 'Close form' : 'New Client Case'}
          </button>
        </div>
      </div>

      {/* ── The 5 steps (click one to filter the list) ── */}
      <nav aria-label="Case steps" data-bw-guide="case-desk-steps" className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {SIMPLE_STEPS.map((s) => {
          const active = stepFilter === s.step;
          return (
            <button
              key={s.step}
              type="button"
              aria-pressed={active}
              onClick={() => setStepFilter((prev) => (prev === s.step ? 'ALL' : s.step))}
              className={`rounded-xl border p-3 text-start cursor-pointer transition ${
                active
                  ? 'bg-[var(--bw-panel)] text-white border-[var(--bw-gold)]'
                  : 'bg-[var(--bw-card)] text-[var(--bw-ink)] border-[var(--bw-line)] hover:border-[var(--bw-primary)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`size-6 rounded-full grid place-items-center text-[11px] font-extrabold ${
                    active ? 'bg-[var(--bw-gold)] text-[var(--bw-panel)]' : 'bg-[var(--bw-soft)] border border-[var(--bw-line-strong)]'
                  }`}
                >
                  {s.step}
                </span>
                <span className="font-mono-num text-lg font-extrabold">{stepCounts[s.step]}</span>
              </div>
              <div className="mt-1.5 text-xs font-extrabold">{s.title}</div>
              <div className={`text-[10.5px] ${active ? 'text-slate-300' : 'text-[var(--bw-muted)]'}`}>{s.sub}</div>
            </button>
          );
        })}
      </nav>

      {/* ── Your to-do: only the cases where it is YOUR turn ── */}
      {myQueue.length > 0 && (
        <div data-bw-guide="case-desk-todo" className="bw-card p-4 space-y-2 border-l-4 border-l-[var(--bw-gold)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold text-[var(--bw-ink)] flex items-center gap-2">
              <Bell size={15} className="text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]" /> Your to-do ({myQueue.length})
            </h3>
            <span className="text-[11px] text-[var(--bw-muted)]">Do these first · one click each</span>
          </div>
          <ul className="divide-y divide-[var(--bw-line)]">
            {myQueue.slice(0, 5).map((item) => {
              const ns = getNextStep(item);
              return (
                <li key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[var(--bw-ink)]">
                      <span className="font-mono-num">{item.refId}</span> · {item.mainApplicant?.fullName || 'Client'}
                    </div>
                    <div className="text-[11.5px] text-[var(--bw-body)]">{ns.headline}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => runNextStep(item)}
                    className="bw-btn bw-btn-obsidian text-[11px] min-h-[32px] px-3"
                  >
                    {busyId === item.id ? 'Working…' : ns.actionLabel} <ArrowRight size={12} />
                  </button>
                </li>
              );
            })}
          </ul>
          {myQueue.length > 5 && (
            <div className="text-[11px] text-[var(--bw-muted)]">+ {myQueue.length - 5} more marked “Your turn” in the list below.</div>
          )}
        </div>
      )}

      {/* ── New Client Case: 3 short steps ── */}
      {createOpen && (
        <form onSubmit={handleCreateLogin} className="bw-card p-5 space-y-4 border-t-2 border-t-[var(--bw-gold)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-extrabold text-[var(--bw-ink)] flex items-center gap-2">
                <UserPlus size={17} className="text-[var(--bw-primary)]" /> New Client Case
              </h3>
              <p className="text-xs text-[var(--bw-muted)] m-0">
                3 short steps. When you finish, the case is created, the client portal is set up and Ops is alerted.
              </p>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-[var(--bw-soft)] border border-[var(--bw-line)] text-xs font-mono-num text-[var(--bw-ink)]">
              DBR{' '}
              <strong className={jointPreview.stressedDbrPct <= 50 ? 'text-[var(--bw-primary)]' : 'text-red-600'}>
                {jointPreview.stressedDbrPct}%
              </strong>{' '}
              · LTV <strong>{jointPreview.actualLtvPct}%</strong>
            </div>
          </div>

          <ol className="grid grid-cols-3 gap-2" aria-label="Form steps">
            {CREATE_STEPS.map((label, i) => {
              const n = (i + 1) as 1 | 2 | 3;
              const state = n < createStep ? 'done' : n === createStep ? 'now' : 'next';
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => n < createStep && setCreateStep(n)}
                    className={`w-full rounded-xl border px-3 py-2 text-start text-[11px] font-bold flex items-center gap-2 transition ${
                      state === 'now'
                        ? 'border-[var(--bw-primary)] bg-[var(--bw-primary-tint)]/40 text-[var(--bw-ink)]'
                        : state === 'done'
                          ? 'border-[var(--bw-line)] text-[var(--bw-primary)] cursor-pointer'
                          : 'border-[var(--bw-line)] text-[var(--bw-muted)] cursor-default'
                    }`}
                  >
                    <span
                      className={`size-5 shrink-0 rounded-full grid place-items-center text-[10px] font-extrabold ${
                        state === 'now' ? 'bg-[var(--bw-primary)] text-white' : 'bg-[var(--bw-soft)] border border-[var(--bw-line-strong)]'
                      }`}
                    >
                      {state === 'done' ? <CheckCircle2 size={12} /> : n}
                    </span>
                    <span className="truncate">{label}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Step 1 — Client & loan basics */}
          {createStep === 1 && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/35 p-3.5 grid gap-3 sm:grid-cols-2 items-end text-xs">
                <label className="space-y-1">
                  <span className="font-bold text-[var(--bw-ink)]">From an existing lead? (optional)</span>
                  <select value={sourceLeadId} onChange={(e) => applyLeadToForm(e.target.value)} className={inp}>
                    <option value="">No – new client</option>
                    {availableLeads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.reference_code} · {l.contact_name} ({l.source_channel || 'Direct'})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--bw-ink)]">Reference number (keeps the lead’s Ref #)</span>
                  <input
                    value={preferredRefId}
                    onChange={(e) => setPreferredRefId(e.target.value.toUpperCase())}
                    placeholder="Leave blank to create one automatically"
                    className={`${inp} font-mono font-bold`}
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold">Client full name *</span>
                  <input
                    required
                    value={mainApplicant.fullName}
                    onChange={(e) => setMainApplicant({ ...mainApplicant, fullName: e.target.value })}
                    placeholder="As per passport"
                    className={inp}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Work email *</span>
                  <input
                    required
                    type="email"
                    value={mainApplicant.workEmail}
                    onChange={(e) => setMainApplicant({ ...mainApplicant, workEmail: e.target.value })}
                    placeholder="name@company.ae"
                    className={inp}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Mobile / WhatsApp *</span>
                  <input
                    required
                    value={mainApplicant.phone}
                    onChange={(e) => setMainApplicant({ ...mainApplicant, phone: e.target.value })}
                    className={inp}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Employment (Synced)</span>
                  <select
                    value={mainApplicant.employmentType}
                    onChange={(e) => {
                      const synced = syncEmploymentAndResidency({
                        changed: 'employment',
                        employment: e.target.value as CbuaeBorrowerProfile,
                        residency: mainApplicant.residency,
                      });
                      const nextSeMethod: SelfEmployedMethod | undefined =
                        synced.employment === 'self_employed_low_doc'
                          ? 'bank_credits_low_doc'
                          : synced.employment === 'self_employed_full' || synced.employment === 'non_resident_self_employed'
                            ? mainApplicant.selfEmployedMethod === 'bank_credits_low_doc'
                              ? 'turnover_12m'
                              : mainApplicant.selfEmployedMethod ?? 'turnover_12m'
                            : undefined;
                      setMainApplicant({
                        ...mainApplicant,
                        employmentType: synced.employment,
                        residency: synced.residency,
                        selfEmployedMethod: nextSeMethod,
                      });
                    }}
                    className={inp}
                  >
                    <option value="salaried">Salaried</option>
                    <option value="self_employed_full">Self-employed (full documents)</option>
                    <option value="self_employed_low_doc">Self-employed (low documents)</option>
                    <option value="non_resident_salaried">Non-resident · salaried</option>
                    <option value="non_resident_self_employed">Non-resident · self-employed</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Residency (Synced)</span>
                  <select
                    value={mainApplicant.residency}
                    onChange={(e) => {
                      const synced = syncEmploymentAndResidency({
                        changed: 'residency',
                        employment: mainApplicant.employmentType,
                        residency: e.target.value as CbuaeResidency,
                      });
                      const nextSeMethod: SelfEmployedMethod | undefined =
                        synced.employment === 'self_employed_low_doc'
                          ? 'bank_credits_low_doc'
                          : synced.employment === 'self_employed_full' || synced.employment === 'non_resident_self_employed'
                            ? mainApplicant.selfEmployedMethod === 'bank_credits_low_doc'
                              ? 'turnover_12m'
                              : mainApplicant.selfEmployedMethod ?? 'turnover_12m'
                            : undefined;
                      setMainApplicant({
                        ...mainApplicant,
                        employmentType: synced.employment,
                        residency: synced.residency,
                        selfEmployedMethod: nextSeMethod,
                      });
                    }}
                    className={inp}
                  >
                    <option value="expat_resident">UAE Expat Resident</option>
                    <option value="uae_national">UAE National</option>
                    <option value="non_resident">Non-Resident</option>
                  </select>
                </label>
                {mainApplicant.employmentType === 'self_employed_full' ||
                mainApplicant.employmentType === 'self_employed_low_doc' ||
                mainApplicant.employmentType === 'non_resident_self_employed' ? (
                  <>
                    <label className="space-y-1">
                      <span className="font-bold">Self-employed method</span>
                      <select
                        value={
                          mainApplicant.selfEmployedMethod ??
                          (mainApplicant.employmentType === 'self_employed_low_doc' ? 'bank_credits_low_doc' : 'turnover_12m')
                        }
                        onChange={(e) => {
                          const nextMethod = e.target.value as SelfEmployedMethod;
                          const nextEmp: CbuaeBorrowerProfile =
                            mainApplicant.residency === 'non_resident'
                              ? mainApplicant.employmentType
                              : nextMethod === 'bank_credits_low_doc'
                                ? 'self_employed_low_doc'
                                : mainApplicant.employmentType === 'self_employed_low_doc'
                                  ? 'self_employed_full'
                                  : mainApplicant.employmentType;
                          setMainApplicant({ ...mainApplicant, selfEmployedMethod: nextMethod, employmentType: nextEmp });
                        }}
                        className={inp}
                      >
                        <option value="turnover_12m">12M Turnover × Margin × Share %</option>
                        <option value="bank_credits_low_doc">Low-Doc Bank Credits (60% LTV)</option>
                      </select>
                    </label>
                    {(mainApplicant.selfEmployedMethod ??
                      (mainApplicant.employmentType === 'self_employed_low_doc' ? 'bank_credits_low_doc' : 'turnover_12m')) ===
                    'bank_credits_low_doc' ? (
                      <label className="space-y-1">
                        <span className="font-bold">Avg monthly bank credits (AED)</span>
                        <input
                          type="number"
                          min={0}
                          value={mainApplicant.monthlyIncomeAed}
                          onChange={(e) => setMainApplicant({ ...mainApplicant, monthlyIncomeAed: num(e.target.value) })}
                          className={`${inp} font-mono-num font-bold`}
                        />
                      </label>
                    ) : (
                      <>
                        <label className="space-y-1">
                          <span className="font-bold">12M company turnover (AED)</span>
                          <input
                            type="number"
                            min={0}
                            value={mainApplicant.annualTurnover12mAed}
                            onChange={(e) => setMainApplicant({ ...mainApplicant, annualTurnover12mAed: num(e.target.value) })}
                            className={`${inp} font-mono-num font-bold`}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-bold">Industry margin %</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={mainApplicant.industryMarginPct}
                            onChange={(e) =>
                              setMainApplicant({
                                ...mainApplicant,
                                industryMarginPct: Math.min(60, Math.max(1, num(e.target.value))),
                              })
                            }
                            className={`${inp} font-mono-num`}
                          />
                        </label>
                      </>
                    )}
                    <label className="space-y-1">
                      <span className="font-bold">Company shareholding %</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={mainApplicant.companySharePct}
                        onChange={(e) =>
                          setMainApplicant({
                            ...mainApplicant,
                            companySharePct: Math.min(100, Math.max(1, num(e.target.value))),
                          })
                        }
                        className={`${inp} font-mono-num font-bold`}
                      />
                    </label>
                  </>
                ) : (
                  <label className="space-y-1">
                    <span className="font-bold">Monthly income (AED)</span>
                    <input
                      type="number"
                      min={0}
                      value={mainApplicant.monthlyIncomeAed}
                      onChange={(e) => setMainApplicant({ ...mainApplicant, monthlyIncomeAed: num(e.target.value) })}
                      className={`${inp} font-mono-num font-bold`}
                    />
                  </label>
                )}
                <label className="space-y-1">
                  <span className="font-bold">Community *</span>
                  <input required value={community} onChange={(e) => setCommunity(e.target.value)} placeholder="e.g. Dubai Hills Estate" className={inp} />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Property value (AED)</span>
                  <input
                    type="number"
                    min={100_000}
                    value={propertyValueAed}
                    onChange={(e) => setPropertyValueAed(num(e.target.value))}
                    className={`${inp} font-mono-num font-bold`}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Loan needed (AED)</span>
                  <input
                    type="number"
                    min={0}
                    value={requestedLoanAed}
                    onChange={(e) => setRequestedLoanAed(num(e.target.value))}
                    className={`${inp} font-mono-num font-bold`}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold">Purchase type</span>
                  <select
                    value={transactionType}
                    onChange={(e) => setTransactionType(e.target.value as (typeof MORTGAGE_TYPES)[number])}
                    className={inp}
                  >
                    {MORTGAGE_TYPES.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Step 2 — Optional details */}
          {createStep === 2 && (
            <div className="space-y-3">
              <p className="text-[11.5px] text-[var(--bw-muted)] m-0">
                Everything here is optional. Fill what you know now – you can update it later from the case.
              </p>
              <div className="rounded-2xl border border-[var(--bw-line)] bg-[var(--bw-soft)]/60 p-4 space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)] flex items-center gap-1.5">
                  <Building2 size={13} /> Property & banks
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <span className="font-bold">Emirate</span>
                    <select value={emirate} onChange={(e) => setEmirate(e.target.value)} className={inp}>
                      <option>Dubai</option>
                      <option>Abu Dhabi</option>
                      <option>Sharjah</option>
                      <option>Ras Al Khaimah</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Project / building</span>
                    <input value={projectOrBuilding} onChange={(e) => setProjectOrBuilding(e.target.value)} placeholder="e.g. Sidra 2" className={inp} />
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Property type</span>
                    <select value={propertyType} onChange={(e) => setPropertyType(e.target.value as typeof propertyType)} className={inp}>
                      <option>Villa</option>
                      <option>Apartment</option>
                      <option>Townhouse</option>
                      <option>Commercial</option>
                      <option>Land</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Loan period (years)</span>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={tenureYears}
                      onChange={(e) => setTenureYears(Math.min(25, Math.max(1, num(e.target.value))))}
                      className={`${inp} font-mono-num`}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Where the client came from</span>
                    <select value={leadChannel} onChange={(e) => setLeadChannel(e.target.value)} className={inp}>
                      <option>Cold Calling</option>
                      <option>Property Finder</option>
                      <option>Bayut</option>
                      <option>Website</option>
                      <option>WhatsApp</option>
                      <option>Referral</option>
                      <option>RERA Broker Partner</option>
                      <option>Walk-in (Oud Metha)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Starting stage</span>
                    <select value={startingStage} onChange={(e) => setStartingStage(e.target.value as StageCode)} className={inp}>
                      {PIPELINE_STAGES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.shortLabel} — {st.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-[var(--bw-muted)]">Preferred banks (up to 3)</span>
                  <div className="flex flex-wrap gap-1.5">
                    {BANK_CHOICES.map((b) => {
                      const active = preferredBanks.includes(b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => toggleBank(b)}
                          aria-pressed={active}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                            active
                              ? 'bg-[var(--bw-panel)] text-[#ecd9a2] border-[var(--bw-gold)]'
                              : 'bg-[var(--bw-card)] text-[var(--bw-body)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
                          }`}
                        >
                          {b}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <ApplicantFields title="Client details" badge="Main applicant" value={mainApplicant} onChange={setMainApplicant} />

              <div className="rounded-2xl border border-dashed border-[var(--bw-line-strong)] bg-[var(--bw-soft)]/50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-extrabold text-[var(--bw-ink)] flex items-center gap-2">
                    <Users size={15} className="text-[var(--bw-primary)]" /> Joint applicant (optional)
                  </div>
                  <p className="m-0 mt-0.5 text-[11.5px] text-[var(--bw-muted)]">
                    {includeCoBorrower ? 'Joint application on – fill the second person below.' : 'Single applicant. Add a second person only if applying jointly.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIncludeCoBorrower((v) => !v)}
                  className={`bw-btn text-xs ${includeCoBorrower ? 'bw-btn-outline' : 'bw-btn-obsidian'}`}
                >
                  {includeCoBorrower ? 'Remove joint applicant' : '+ Add joint applicant'}
                </button>
              </div>

              {includeCoBorrower && (
                <ApplicantFields
                  title="Joint applicant details"
                  badge="Joint applicant"
                  value={coBorrower}
                  onChange={(next) => setCoBorrower({ ...next, relationshipToMain: coBorrower.relationshipToMain })}
                  relationship={coBorrower.relationshipToMain}
                  onRelationshipChange={(rel) => setCoBorrower({ ...coBorrower, relationshipToMain: rel })}
                />
              )}
            </div>
          )}

          {/* Step 3 — Information sheet & send */}
          {createStep === 3 && (
            <div className="space-y-3 text-xs">
              <div className="rounded-2xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)]/60 p-4 space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--bw-primary)] flex items-center gap-1.5">
                  <ClipboardCheck size={13} /> Information sheet (for Ops and the bank)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-bold">Existing loans & cards</span>
                    <input
                      value={createInfoSheet.liabilitiesBreakdown}
                      onChange={(e) => setCreateInfoSheet({ ...createInfoSheet, liabilitiesBreakdown: e.target.value })}
                      placeholder="e.g. ENBD card AED 25K, no car loan"
                      className={inp}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Current bank</span>
                    <input
                      value={createInfoSheet.bankingRelationship}
                      onChange={(e) => setCreateInfoSheet({ ...createInfoSheet, bankingRelationship: e.target.value })}
                      placeholder="e.g. Salary goes to Emirates NBD"
                      className={inp}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Down payment comes from</span>
                    <input
                      value={createInfoSheet.sourceOfDownPayment}
                      onChange={(e) => setCreateInfoSheet({ ...createInfoSheet, sourceOfDownPayment: e.target.value })}
                      className={inp}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-bold">Special requests</span>
                    <input
                      value={createInfoSheet.specialConditions}
                      onChange={(e) => setCreateInfoSheet({ ...createInfoSheet, specialConditions: e.target.value })}
                      placeholder="e.g. Wants 3-year fixed rate"
                      className={inp}
                    />
                  </label>
                </div>
                <label className="inline-flex items-center gap-2 font-bold text-[var(--bw-ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createInfoSheet.signedByClient}
                    onChange={(e) => setCreateInfoSheet({ ...createInfoSheet, signedByClient: e.target.checked })}
                  />
                  Client has read and signed the information sheet
                </label>
              </div>
              <label className="space-y-1 block">
                <span className="font-bold text-[var(--bw-ink)] flex items-center gap-1.5">
                  <Bell size={12} className="text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]" /> Message for Ops (Elton)
                </span>
                <input
                  value={teamManagerUpdateNote}
                  onChange={(e) => setTeamManagerUpdateNote(e.target.value)}
                  placeholder="e.g. Passport and salary certificate collected, client wants pre-approval this week"
                  className={inp}
                />
              </label>
              <label className="space-y-1 block">
                <span className="font-bold text-[var(--bw-ink)]">Welcome message for the client portal (optional)</span>
                <input
                  value={initialNote}
                  onChange={(e) => setInitialNote(e.target.value)}
                  placeholder="e.g. We are targeting pre-approval within 5 working days"
                  className={inp}
                />
              </label>
              <div className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-card)] p-3 text-[11.5px] text-[var(--bw-body)] leading-relaxed">
                <strong className="text-[var(--bw-ink)]">When you click “Create case”:</strong> the case gets its Ref #, the information sheet is generated, the client portal
                login is created for <strong>{mainApplicant.fullName || 'the client'}</strong>, and <strong>Operations</strong> is alerted.
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--bw-line)]">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setCreateStep(1);
              }}
              className="bw-btn bw-btn-outline text-xs"
            >
              Cancel
            </button>
            <div className="flex items-center gap-2">
              {createStep > 1 && (
                <button type="button" onClick={() => setCreateStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))} className="bw-btn bw-btn-outline text-xs">
                  Back
                </button>
              )}
              <button type="submit" disabled={submitting} className="bw-btn bw-btn-obsidian text-xs px-5">
                {createStep < 3 ? (
                  <>
                    Next <ArrowRight size={13} />
                  </>
                ) : (
                  <>
                    <ShieldCheck size={14} /> {submitting ? 'Creating…' : 'Create case & alert Elton'}
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ── Search ── */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Ref #, client name, email, bank or community"
            className={`${inp} !h-10 ps-9`}
          />
        </div>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value as 'ALL' | StageCode)}
          className={`${inp} !h-10 !w-auto min-w-[170px]`}
          aria-label="Detailed stage filter"
        >
          <option value="ALL">All detailed stages</option>
          {PIPELINE_STAGES.map((s) => (
            <option key={s.code} value={s.code}>
              {s.shortLabel}
            </option>
          ))}
        </select>
        {stepFilter !== 'ALL' && (
          <button
            type="button"
            onClick={() => setStepFilter('ALL')}
            className="px-3 py-2 rounded-full bg-[var(--bw-soft)] border border-[var(--bw-line-strong)] text-[11px] font-bold text-[var(--bw-ink)] cursor-pointer"
          >
            Step {stepFilter}: {SIMPLE_STEPS[stepFilter - 1]?.title} ×
          </button>
        )}
      </div>

      {/* ── Case list: one clear card per client ── */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-bold text-[var(--bw-muted)]">
          {filtered.length} case{filtered.length === 1 ? '' : 's'}
        </div>
        {filtered.length === 0 ? (
          <div className="bw-card p-8 text-center text-xs text-[var(--bw-muted)]">
            No cases here yet. Click <strong className="text-[var(--bw-ink)]">New Client Case</strong> to start one.
          </div>
        ) : (
          filtered.map((item) => {
            const ns = getNextStep(item);
            const meta = getCorporateStageMeta(item.corporateStage);
            const mine = isMyTurn(item);
            const docs = Array.isArray(item.documents) ? item.documents : [];
            const docsDone = docs.filter((d) => d.status === 'uploaded' || d.status === 'verified').length;
            const isNewForOps = Boolean(item.opsHandoff?.unreadByOps) && canOperateBankDesk;
            return (
              <article
                key={item.id}
                className={`bw-card p-4 grid gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] md:items-center ${
                  mine ? 'border-l-4 border-l-[var(--bw-gold)]' : ''
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono-num text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-[var(--bw-soft)] border border-[var(--bw-line)] text-[var(--bw-ink)]">
                      {item.refId}
                    </span>
                    {mine && <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]">Your turn</span>}
                    {isNewForOps && <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700">New alert</span>}
                  </div>
                  <div className="text-sm font-extrabold text-[var(--bw-ink)] truncate">
                    {item.mainApplicant?.fullName || 'Client'}
                    {item.coBorrower ? <span className="font-semibold text-[var(--bw-muted)]"> & {item.coBorrower.fullName}</span> : null}
                  </div>
                  <div className="text-[11px] text-[var(--bw-muted)] truncate">
                    {item.propertyDetails?.community || 'Dubai'} ·{' '}
                    <span className="font-mono-num font-bold text-[var(--bw-ink)]">{fmtAed(Number(item.propertyDetails?.requestedLoanAed || 0), true)}</span> · Docs{' '}
                    {docsDone}/{docs.length} · {item.teamManagerName || item.createdByName}
                  </div>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StepDots step={meta.step} />
                    <span className="text-[10.5px] font-bold text-[var(--bw-muted)]">
                      Step {meta.step} of 5 · {SIMPLE_STEPS[meta.step - 1]?.title}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill label={waitingLabel(ns)} tone={ns.tone} />
                    <span className="text-[11.5px] text-[var(--bw-body)]">{ns.headline}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
                  {mine ? (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => runNextStep(item)}
                      className="bw-btn bw-btn-obsidian text-[11px] min-h-[32px] px-3"
                    >
                      {busyId === item.id ? 'Working…' : ns.actionLabel}
                    </button>
                  ) : ns.waitingOn === 'OPS' || ns.waitingOn === 'TEAM_MANAGER' ? (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void sendAlert(item, ns.waitingOn === 'OPS' ? 'OPS_TEAM' : 'TEAM_MANAGER')}
                      className="bw-btn bw-btn-outline text-[11px] min-h-[32px] px-3"
                      title={`Send ${ns.who} a reminder about ${item.refId}`}
                    >
                      <Bell size={12} /> Remind {firstName(ns.who)}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openCaseDrawer(item.id, 'docs')}
                    className="bw-btn bw-btn-outline text-[11px] min-h-[32px] px-3"
                  >
                    Open <ArrowRight size={12} />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>

      </>
      )}

      {/* Auto-Provisioned Client Portal Credentials Modal */}
      {provisionedModal && (
        <div className="fixed inset-0 z-[125] bg-[#070e1a]/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print">
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-[22px] bg-[var(--bw-card)] border border-[var(--bw-gold)] shadow-2xl overflow-hidden">
            <div className="shrink-0 p-4 sm:p-5 bg-[#070e1a] text-white flex items-center justify-between gap-3 border-b border-[#d7b158]/30">
              <div className="min-w-0">
                <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#d7b158]">
                  Case created · Elton (Ops) has been alerted
                </div>
                <h3 className="font-display text-base sm:text-lg font-extrabold mt-0.5 break-words">Send these login details to the client · {provisionedModal.refId}</h3>
              </div>
              <button
                type="button"
                onClick={() => setProvisionedModal(null)}
                className="size-8 shrink-0 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
              <p className="text-[var(--bw-body)] leading-relaxed">
                <strong>Elton Frank (Operations Manager)</strong> has been automatically alerted with Case ID{' '}
                <strong className="font-mono-num">{provisionedModal.refId}</strong> and the Corporate Information Sheet.
                Share the isolated portal credentials below with <strong>{provisionedModal.mainName}</strong>
                {provisionedModal.coName ? (
                  <>
                    {' '}
                    &amp; Co-Borrower <strong>{provisionedModal.coName}</strong>
                  </>
                ) : null}
                .
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-[var(--bw-soft)] border border-[var(--bw-line-strong)]">
                  <div className="text-[10px] uppercase font-bold text-[var(--bw-muted)]">Locked Case Reference ID</div>
                  <div className="font-mono-num text-base font-extrabold text-[var(--bw-ink)] mt-1">{provisionedModal.refId}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#faf5e8] dark:bg-[rgba(215,177,88,0.16)] border border-[#e6d6aa] dark:border-[rgba(215,177,88,0.34)]">
                  <div className="text-[10px] uppercase font-bold text-[#8a6518] dark:text-[#ecd9a2]">Temporary Password</div>
                  <div className="font-mono-num text-base font-extrabold text-[#070e1a] dark:text-white mt-1">{provisionedModal.tempPassword}</div>
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bw-soft)] border border-[var(--bw-line)] p-3 space-y-1 text-[11px] break-all">
                <div><Mail size={11} className="inline me-1 text-[var(--bw-primary)]" /> Main Work Email: <strong>{provisionedModal.mainWorkEmail}</strong></div>
                {provisionedModal.coWorkEmail && (
                  <div><Mail size={11} className="inline me-1 text-[var(--bw-gold-deep)]" /> Co-Borrower Work Email: <strong>{provisionedModal.coWorkEmail}</strong></div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyPortalInvite(
                      provisionedModal.refId,
                      provisionedModal.tempPassword,
                      provisionedModal.mainName,
                      provisionedModal.coName,
                    )
                  }
                  className="bw-btn bw-btn-obsidian flex-1 text-xs"
                >
                  <Copy size={13} /> Copy WhatsApp Portal Invite
                </button>
                <Link href="/portal" target="_blank" className="bw-btn bw-btn-gold text-xs">
                  Preview /portal <ArrowRight size={13} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 360° Corporate Case Login, Information Sheet, Ops Review & Bank Mail Drawer / Separate Page */}
      <ResponsiveSidebarDrawer
        open={Boolean(selected)}
        onClose={closeCaseView}
        mode={isSeparatePageActive ? 'page' : 'drawer'}
        onSwitchToDrawer={() => {
          setPageViewMode(false);
          router.replace(pathname);
        }}
        dedicatedHref={
          selected
            ? `${pathname}?caseId=${encodeURIComponent(selected.id)}&tab=${encodeURIComponent(drawerTab)}&view=page`
            : undefined
        }
        dedicatedLabel="Separate Page"
        backLabel={isSeparatePageActive ? 'Back to Cases' : 'Back'}
        ariaLabel="Case Login 360 Corporate Pipeline Management"
        maxWidthClass="max-w-4xl"
        zIndexClass="z-[115]"
        eyebrow={
          selected ? (
            <>
              <span className="font-mono-num font-extrabold">{selected.refId}</span>
              <span>·</span>
              <span>Team Manager: {selected.teamManagerName || selected.createdByName}</span>
              <span>·</span>
              <span>Ops: {selected.operationsManagerName || 'Elton Frank'}</span>
            </>
          ) : null
        }
        title={
          selected
            ? `${selected.mainApplicant?.fullName || 'Client'}${selected.coBorrower ? ` & ${selected.coBorrower.fullName}` : ''}`
            : ''
        }
        subHeader={
          selected ? (
            <div className="px-3.5 sm:px-5 py-2.5 bg-[var(--bw-soft)] border-b border-[var(--bw-line)] flex flex-wrap gap-1.5" role="tablist">
              {(
                [
                  { id: 'docs' as const, label: 'Overview & Documents', icon: FileText },
                  { id: 'info_sheet' as const, label: 'Info Sheet', icon: ClipboardCheck },
                  { id: 'ops_bank' as const, label: 'Review & Send to Bank', icon: Landmark },
                  { id: 'bank_mail' as const, label: `Bank Emails (${selected.bankMailThread?.length ?? 0})`, icon: Mail },
                  { id: 'alerts_portal' as const, label: `History & Client (${selected.handoffAlerts?.length ?? 0})`, icon: Bell },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = drawerTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDrawerTab(t.id)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 cursor-pointer transition ${
                      active
                        ? 'bg-[var(--bw-panel)] text-[#ecd9a2] border-[var(--bw-gold)]'
                        : 'bg-[var(--bw-card)] text-[var(--bw-body)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
                    }`}
                  >
                    <Icon size={12} /> {t.label}
                  </button>
                );
              })}
            </div>
          ) : undefined
        }
      >
        {selected && (
          <div className="p-4 sm:p-5 space-y-4 text-xs">
            {/* ── Pinned guide: where the case is, who acts now, one button, and alerts ── */}
            {(() => {
              const ns = getNextStep(selected);
              const meta = getCorporateStageMeta(selected.corporateStage);
              const mine = isMyTurn(selected);
              const opsName = selected.operationsManagerName || 'Elton Frank';
              const tmName = selected.teamManagerName || selected.createdByName || 'Team Manager';
              const me = (user?.name || '').trim().toLowerCase();
              const lastAlert = selected.handoffAlerts?.[0];
              return (
                <div className="rounded-2xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)]/70 p-4 space-y-3">
                  <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2" aria-label={`Step ${meta.step} of 5`}>
                    {SIMPLE_STEPS.map((s) => {
                      const reached = s.step <= meta.step;
                      const now = s.step === meta.step;
                      return (
                        <li key={s.step} className="space-y-1">
                          <div className={`h-1.5 rounded-full ${reached ? 'bg-[var(--bw-primary)]' : 'bg-[var(--bw-line-strong)]'}`} />
                          <div className={`text-[10.5px] leading-tight ${now ? 'font-extrabold text-[var(--bw-ink)]' : 'font-semibold text-[var(--bw-muted)]'}`}>
                            {s.step}. {s.title}
                          </div>
                        </li>
                      );
                    })}
                  </ol>

                  <div className="rounded-xl bg-[var(--bw-card)] border border-[var(--bw-line)] p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill label={waitingLabel(ns)} tone={ns.tone} />
                        {ns.waitingOn !== 'DONE' && (
                          <span className="text-[11px] font-bold text-[var(--bw-muted)]">Next: {mine ? 'You' : ns.who}</span>
                        )}
                      </div>
                      <div className="text-[12.5px] font-bold text-[var(--bw-ink)]">{ns.headline}</div>
                    </div>
                    {mine ? (
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() => runNextStep(selected)}
                        className="bw-btn bw-btn-obsidian text-xs"
                      >
                        {busyId === selected.id ? 'Working…' : ns.actionLabel} <ArrowRight size={13} />
                      </button>
                    ) : ns.waitingOn === 'OPS' || ns.waitingOn === 'TEAM_MANAGER' ? (
                      <span className="text-[11px] text-[var(--bw-muted)]">Not your step – use “Alert” below if it is stuck.</span>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-extrabold text-[var(--bw-ink)] flex items-center gap-1.5">
                      <Bell size={13} className="text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]" /> Alert someone about this case
                    </div>
                    <input
                      value={opsAlertNote}
                      onChange={(e) => setOpsAlertNote(e.target.value)}
                      placeholder="Optional message, e.g. “Client sent the salary certificate”"
                      className={inp}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {opsName.trim().toLowerCase() !== me && (
                        <button
                          type="button"
                          disabled={busyId === selected.id}
                          onClick={() => void alertFromDrawer('OPS_TEAM')}
                          className="bw-btn bw-btn-outline text-[11px] min-h-[30px] px-3"
                        >
                          <Send size={12} /> Alert {firstName(opsName)} (Ops)
                        </button>
                      )}
                      {tmName.trim().toLowerCase() !== me && (
                        <button
                          type="button"
                          disabled={busyId === selected.id}
                          onClick={() => void alertFromDrawer('TEAM_MANAGER')}
                          className="bw-btn bw-btn-outline text-[11px] min-h-[30px] px-3"
                        >
                          <Send size={12} /> Alert {firstName(tmName)} (Team Manager)
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() => void alertFromDrawer('OWNERS')}
                        className="bw-btn bw-btn-outline text-[11px] min-h-[30px] px-3"
                      >
                        <Send size={12} /> Brief Owners
                      </button>
                    </div>
                    {lastAlert && (
                      <div className="text-[10.5px] text-[var(--bw-muted)]">
                        Last alert: <strong className="text-[var(--bw-ink)]">{lastAlert.title}</strong> → {lastAlert.toUserName} ·{' '}
                        {new Date(lastAlert.createdAt).toLocaleString('en-GB')}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* ==================== TAB 1: CASE & DOCS (TEAM MANAGER -> OPS) ==================== */}
            {drawerTab === 'docs' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--bw-muted)]">
                    Created {selected.createdDateDubai} by {selected.createdByName} · Portal:{' '}
                    <strong className="text-[var(--bw-ink)]">{selected.clientPortal?.activated ? 'client has signed in' : 'waiting for client sign-up'}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyPortalInvite(
                        selected.refId,
                        selected.clientPortal?.tempPasswordPreview,
                        selected.mainApplicant?.fullName || 'Client',
                        selected.coBorrower?.fullName,
                      )
                    }
                    className="bw-btn bw-btn-gold text-[11px] min-h-[28px] px-2.5 py-1"
                  >
                    <Copy size={11} /> Copy client portal invite
                  </button>
                </div>

                {/* Bank-Requested Additional Documents (Extracted from Bank Reverts) */}
                {(selected.bankAdditionalDocRequests?.length ?? 0) > 0 && (
                  <div className="rounded-2xl border border-amber-400/70 bg-[#faf5e8] dark:bg-amber-950/25 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-extrabold text-sm text-[#7c5812] dark:text-[#ecd9a2] flex items-center gap-1.5">
                        <AlertTriangle size={15} /> Bank-Requested Additional Documents ({selected.bankAdditionalDocRequests!.filter((d) => d.status !== 'SENT_TO_BANK').length} Open)
                      </div>
                      <button
                        type="button"
                        onClick={() => setDrawerTab('bank_mail')}
                        className="text-[11px] font-bold text-[var(--bw-primary)] underline cursor-pointer bg-transparent border-0"
                      >
                        View Bank Mail Thread →
                      </button>
                    </div>
                    <div className="space-y-2">
                      {selected.bankAdditionalDocRequests!.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-xl border border-[#e6d6aa] dark:border-amber-800/60 bg-[var(--bw-card)] p-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[var(--bw-ink)] flex flex-wrap items-center gap-1.5">
                              <span>{req.docName}</span>
                              <span className="text-[10px] font-semibold text-[var(--bw-muted)]">· Requested by {req.bankName}</span>
                            </div>
                            <div className="text-[10.5px] text-[var(--bw-muted)]">
                              {req.fileName
                                ? `Uploaded file: ${req.fileName} (by ${req.updatedBy || 'Team Manager'})`
                                : 'Action: Team Manager collects from customer & uploads to alert Elton.'}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill
                              label={
                                req.status === 'SENT_TO_BANK'
                                  ? 'Sent to Bank'
                                  : req.status === 'UPLOADED_BY_TM'
                                    ? 'Uploaded · Ready for Ops Reply'
                                    : 'Pending Collection'
                              }
                              tone={req.status === 'SENT_TO_BANK' ? 'emerald' : req.status === 'UPLOADED_BY_TM' ? 'gold' : 'alert'}
                            />
                            {req.status === 'PENDING' && (
                              <>
                                <input
                                  value={additionalDocFiles[req.id] ?? `${req.docName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}.pdf`}
                                  onChange={(e) => setAdditionalDocFiles((prev) => ({ ...prev, [req.id]: e.target.value }))}
                                  className="h-7 px-2 rounded-lg border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] text-[11px] font-mono-num w-44"
                                  placeholder="filename.pdf"
                                />
                                <button
                                  type="button"
                                  disabled={busyId === selected.id}
                                  onClick={() => {
                                    const fname =
                                      additionalDocFiles[req.id]?.trim() ||
                                      `${req.docName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}.pdf`;
                                    void patchSelected(
                                      { resolveAdditionalDoc: { requestId: req.id, fileName: fname } },
                                      `Uploaded ${fname} & alerted Operations Manager (Elton)!`,
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded-full bg-[#042c22] text-white text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-60"
                                >
                                  <Upload size={11} /> Upload &amp; Alert Elton
                                </button>
                              </>
                            )}
                            {req.status === 'UPLOADED_BY_TM' && canOperateBankDesk && (
                              <button
                                type="button"
                                disabled={busyId === selected.id}
                                onClick={() => {
                                  const matchedBl =
                                    (selected.bankLogins ?? []).find(
                                      (bl) =>
                                        (req.bankLoginId && bl.id === req.bankLoginId) ||
                                        bl.bankName.trim().toLowerCase() === req.bankName.trim().toLowerCase(),
                                    ) ?? null;
                                  if (matchedBl) {
                                    targetBankLoginForMail(
                                      matchedBl,
                                      selected.refId,
                                      selected.mainApplicant?.fullName || 'Client',
                                    );
                                  } else {
                                    setReplyMailForm((prev) => ({
                                      ...prev,
                                      bankLoginId: '',
                                      bankName: req.bankName,
                                      toEmail: resolveDefaultBankEmail(req.bankName),
                                      subject: `Re: [${selected.refId}] Bank Login Application — ${req.bankName} — ${selected.mainApplicant?.fullName || 'Client'}`,
                                    }));
                                  }
                                  setComposer('reply');
                                  setDrawerTab('bank_mail');
                                }}
                                className="px-2.5 py-1 rounded-full bg-[var(--bw-panel)] text-[#ecd9a2] border border-[var(--bw-gold)] text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-60"
                              >
                                <Reply size={11} /> Reply to {req.bankName} →
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Main Applicant + Optional Co-Borrower Cards */}
                <div className={`grid gap-3 ${selected.coBorrower ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                  {[
                    ...(selected.mainApplicant ? [{ title: 'Main Applicant', data: selected.mainApplicant, badge: 'PRIMARY' }] : []),
                    ...(selected.coBorrower
                      ? [{ title: `Co-Borrower (${selected.coBorrower.relationshipToMain})`, data: selected.coBorrower, badge: 'CO-BORROWER' }]
                      : []),
                  ].map((party) => {
                    const partyIsSe =
                      party.data.employmentType === 'self_employed_full' ||
                      party.data.employmentType === 'self_employed_low_doc' ||
                      party.data.employmentType === 'non_resident_self_employed';
                    const partyAssessed = calculateAssessedMonthlyIncome({
                      residency: party.data.residency || 'expat_resident',
                      borrowerProfile: party.data.employmentType || 'salaried',
                      selfEmployedMethod:
                        party.data.selfEmployedMethod ??
                        (partyIsSe && Number(party.data.annualTurnover12mAed || 0) > 0 ? 'turnover_12m' : undefined),
                      monthlyIncomeAed: Number(party.data.monthlyIncomeAed || 0),
                      annualCompanyTurnover12mAed: Number(party.data.annualTurnover12mAed || 0),
                      industryMarginPct: Number(party.data.industryMarginPct || 12),
                      companySharePct: party.data.companySharePct == null ? 100 : Number(party.data.companySharePct),
                    }).assessedMonthlyIncomeAed;
                    return (
                      <div key={party.badge} className="rounded-2xl border border-[var(--bw-line)] p-4 space-y-1.5 bg-[var(--bw-card)]">
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--bw-line)]">
                          <span className="font-extrabold text-[var(--bw-ink)] flex items-center gap-1.5">
                            <UserCheck size={13} className="text-[var(--bw-primary)]" /> {party.title}
                          </span>
                          <StatusPill label={party.badge} tone={party.badge === 'PRIMARY' ? 'navy' : 'gold'} />
                        </div>
                        <div className="font-bold text-sm text-[var(--bw-ink)]">{party.data.fullName || 'Applicant'}</div>
                        <div>Work Email: <strong className="font-mono-num text-[var(--bw-primary)]">{party.data.workEmail || '—'}</strong></div>
                        <div>Phone: <span className="font-mono-num">{party.data.phone || '—'}</span> · Age {party.data.ageYears || '—'}</div>
                        <div>Profile: <strong>{String(party.data.employmentType || 'salaried').replace(/_/g, ' ')}</strong> · {String(party.data.residency || 'expat_resident').replace(/_/g, ' ')}</div>
                        <div>Company: {party.data.employerOrCompanyName || '—'} ({party.data.designationOrActivity || '—'})</div>
                        <div className="font-mono-num">
                          Income: <strong>{fmtAed(partyAssessed)}/mo</strong> · EMIs {fmtAed(Number(party.data.existingEmisAed || 0))} · CC {fmtAed(Number(party.data.creditCardLimitsAed || 0))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Document Vault Checklist */}
                {(() => {
                  const effectiveDocTab = docTab === 'co_borrower' && !selected.coBorrower ? 'main_applicant' : docTab;
                  return (
                    <div className="rounded-2xl border border-[var(--bw-line)] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-extrabold text-sm flex items-center gap-1.5">
                          <FileText size={15} className="text-[var(--bw-primary)]" /> Documents checklist
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              ['main_applicant', 'Main Applicant Docs'],
                              ...(selected.coBorrower ? ([['co_borrower', 'Co-Borrower Docs']] as const) : []),
                              ['property', 'Property Docs'],
                            ] as Array<readonly ['main_applicant' | 'co_borrower' | 'property', string]>
                          ).map(([k, lbl]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setDocTab(k)}
                              className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer border transition ${
                                effectiveDocTab === k
                                  ? 'bg-[#070e1a] text-[#ecd9a2] border-[#d7b158]'
                                  : 'bg-[var(--bw-soft)] text-[var(--bw-body)] border-[var(--bw-line)]'
                              }`}
                            >
                              {lbl} ({(selected.documents ?? []).filter((d) => d.owner === k).length})
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="divide-y divide-[var(--bw-line)]">
                        {(selected.documents ?? [])
                          .filter((d) => d.owner === effectiveDocTab)
                          .map((doc: CaseLoginDocument) => (
                            <div key={doc.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-[var(--bw-ink)]">
                                  {doc.name}{' '}
                                  {doc.mandatory && <span className="text-[10px] text-[var(--bw-danger)]">*</span>}
                                </div>
                                <div className="text-[10.5px] text-[var(--bw-muted)]">
                                  {doc.category} {doc.fileName ? `· File: ${doc.fileName} (${doc.uploadedBy || 'staff'})` : '· Awaiting upload'}
                                  {doc.storagePath && (
                                    <>
                                      {' · '}
                                      <a
                                        href={`/api/v1/case-logins/${encodeURIComponent(selected.id)}/documents/${encodeURIComponent(doc.id)}/file`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-bold text-[var(--bw-primary)] underline"
                                      >
                                        Open file
                                      </a>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <StatusPill
                                  label={String(doc.status || 'pending').toUpperCase()}
                                  tone={doc.status === 'verified' ? 'emerald' : doc.status === 'uploaded' ? 'gold' : doc.status === 'rejected' ? 'red' : 'slate'}
                                />
                                {doc.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={busyId === selected.id}
                                    onClick={() =>
                                      void patchSelected(
                                        {
                                          documentUpdate: {
                                            docId: doc.id,
                                            status: 'uploaded',
                                            fileName: `${doc.owner}_${String(doc.category || 'doc').toLowerCase().replace(/\s+/g, '_')}.pdf`,
                                          },
                                        },
                                        `Uploaded ${doc.name} & alerted Elton!`,
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-full bg-[var(--bw-soft)] text-[var(--bw-ink)] border border-[var(--bw-line-strong)] text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-60"
                                  >
                                    <Upload size={11} /> Mark Uploaded
                                  </button>
                                )}
                                {doc.status !== 'verified' && (
                                  <button
                                    type="button"
                                    disabled={busyId === selected.id}
                                    onClick={() =>
                                      void patchSelected(
                                        {
                                          documentUpdate: {
                                            docId: doc.id,
                                            status: 'verified',
                                            fileName: doc.fileName || `${doc.owner}_verified.pdf`,
                                          },
                                        },
                                        `Verified ${doc.name} & alerted Elton!`,
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-full bg-[#edf7f4] text-[#0a4a3e] border border-[#c5e4da] text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-60"
                                  >
                                    <CheckCircle2 size={11} /> Verify
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  );
                })()}
                {/* Advanced: detailed 12-step stage (kept for power users, hidden by default) */}
                <details className="rounded-2xl border border-[var(--bw-line)] p-4 group">
                  <summary className="cursor-pointer font-bold text-[var(--bw-ink)] select-none">
                    Advanced · change detailed stage (now: {PIPELINE_STAGES.find((s) => s.code === selected.pipelineStage)?.shortLabel || selected.pipelineStage})
                  </summary>
                  <div className="flex flex-wrap gap-1.5 pt-3">
                    {PIPELINE_STAGES.map((st) => {
                      const active = selected.pipelineStage === st.code;
                      return (
                        <button
                          key={st.code}
                          type="button"
                          disabled={busyId === selected.id}
                          onClick={() => void patchSelected({ pipelineStage: st.code }, `Stage updated to ${st.shortLabel}`)}
                          className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border cursor-pointer transition ${
                            active
                              ? 'bg-[var(--bw-panel)] text-[#ecd9a2] border-[var(--bw-gold)]'
                              : 'bg-[var(--bw-card)] text-[var(--bw-body)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
                          }`}
                        >
                          {st.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </details>
              </div>
            )}

            {/* ==================== TAB 2: CORPORATE INFORMATION SHEET ==================== */}
            {drawerTab === 'info_sheet' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--bw-line)]">
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]">
                        Corporate Information Sheet · Locked Reference {selected.refId}
                      </div>
                      <h4 className="font-display text-base font-extrabold text-[var(--bw-ink)]">
                        {selected.mainApplicant?.fullName || 'Client'}
                        {selected.coBorrower ? ` & ${selected.coBorrower.fullName}` : ''}
                      </h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        label={selected.informationSheet?.reviewedByOps ? `Ops Approved (${selected.informationSheet.reviewedByName || 'Elton Frank'})` : 'Awaiting Ops Review'}
                        tone={selected.informationSheet?.reviewedByOps ? 'emerald' : 'gold'}
                      />
                      <button
                        type="button"
                        onClick={() => printInformationSheetWindow(selected)}
                        className="bw-btn bw-btn-outline text-[11px] min-h-[30px] px-3 py-1"
                      >
                        <Printer size={12} /> Print / Save PDF
                      </button>
                    </div>
                  </div>

                  {/* Live CBUAE Metrics Grid */}
                  {selected.informationSheet?.cbuaeMetrics && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-soft)] p-3">
                        <div className="text-[10px] font-bold uppercase text-[var(--bw-muted)]">Assessed Income</div>
                        <div className="font-mono-num text-sm font-extrabold text-[var(--bw-ink)] mt-0.5">
                          {fmtAed(selected.informationSheet.cbuaeMetrics.assessedMonthlyIncomeAed)}/mo
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-soft)] p-3">
                        <div className="text-[10px] font-bold uppercase text-[var(--bw-muted)]">
                          Stressed DBR ({selected.informationSheet.cbuaeMetrics.stressedRatePct}%)
                        </div>
                        <div
                          className={`font-mono-num text-sm font-extrabold mt-0.5 ${
                            selected.informationSheet.cbuaeMetrics.stressedDbrPct <= 50 ? 'text-[var(--bw-primary)]' : 'text-red-600'
                          }`}
                        >
                          {selected.informationSheet.cbuaeMetrics.stressedDbrPct}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-soft)] p-3">
                        <div className="text-[10px] font-bold uppercase text-[var(--bw-muted)]">LTV / Cap</div>
                        <div className="font-mono-num text-sm font-extrabold text-[var(--bw-ink)] mt-0.5">
                          {selected.informationSheet.cbuaeMetrics.actualLtvPct}% / {selected.informationSheet.cbuaeMetrics.maxLtvPct}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-soft)] p-3">
                        <div className="text-[10px] font-bold uppercase text-[var(--bw-muted)]">Card 5% + EMIs</div>
                        <div className="font-mono-num text-sm font-extrabold text-[var(--bw-ink)] mt-0.5">
                          {fmtAed(selected.informationSheet.cbuaeMetrics.existingEmisAed + selected.informationSheet.cbuaeMetrics.cardMonthly5PctAed)}/mo
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Editable Corporate Information Sheet Fields */}
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="font-bold">Liabilities Breakdown</span>
                      <textarea
                        rows={2}
                        value={infoDraft.liabilitiesBreakdown}
                        onChange={(e) => setInfoDraft({ ...infoDraft, liabilitiesBreakdown: e.target.value })}
                        className={ta}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold">UAE Banking Relationship</span>
                      <textarea
                        rows={2}
                        value={infoDraft.bankingRelationship}
                        onChange={(e) => setInfoDraft({ ...infoDraft, bankingRelationship: e.target.value })}
                        className={ta}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold">Source of Down Payment &amp; Closing Costs</span>
                      <textarea
                        rows={2}
                        value={infoDraft.sourceOfDownPayment}
                        onChange={(e) => setInfoDraft({ ...infoDraft, sourceOfDownPayment: e.target.value })}
                        className={ta}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold">Special Conditions / Underwriting Exceptions</span>
                      <textarea
                        rows={2}
                        value={infoDraft.specialConditions}
                        onChange={(e) => setInfoDraft({ ...infoDraft, specialConditions: e.target.value })}
                        className={ta}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--bw-line)]">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={infoDraft.signedByClient}
                          onChange={(e) => setInfoDraft({ ...infoDraft, signedByClient: e.target.checked })}
                        />
                        Signed by Client
                      </label>
                      <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={infoDraft.informationSheetReady}
                          onChange={(e) => setInfoDraft({ ...infoDraft, informationSheetReady: e.target.checked })}
                        />
                        Information Sheet Ready for Bank Login
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={() =>
                        void patchSelected(
                          { informationSheetUpdate: infoDraft },
                          `Corporate Information Sheet saved & Operations Manager (Elton) alerted for ${selected.refId}!`,
                        )
                      }
                      className="bw-btn bw-btn-obsidian text-xs"
                    >
                      <Save size={13} /> Save Info Sheet &amp; Alert Elton
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 3: OPS REVIEW & BANK LOGIN VIA PLATFORM EMAIL ==================== */}
            {drawerTab === 'ops_bank' && (
              <div className="space-y-4">
                {!canOperateBankDesk && (
                  <div className="rounded-xl border border-amber-300 bg-[#faf5e8] px-4 py-3 text-[#7c5812] font-semibold">
                    Only <strong>Ops (Elton Frank)</strong>, the <strong>Coordinator</strong> or the <strong>Owners</strong> can approve a case and email the bank.
                    You can follow every step and bank email from here.
                  </div>
                )}

                {/* Step A: Operations Manager Review Gate */}
                <div className="rounded-2xl border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-sm text-[var(--bw-ink)] flex items-center gap-1.5">
                      <FileCheck2 size={15} className="text-[var(--bw-primary)]" /> Step 1 · Review the case and information sheet
                    </div>
                    <StatusPill
                      label={`Ops Status: ${selected.opsHandoff?.opsReviewStatus ?? 'PENDING'}`}
                      tone={
                        selected.opsHandoff?.opsReviewStatus === 'APPROVED'
                          ? 'emerald'
                          : selected.opsHandoff?.opsReviewStatus === 'NEEDS_DOCS'
                            ? 'alert'
                            : 'gold'
                      }
                    />
                  </div>
                  <textarea
                    rows={2}
                    disabled={!canOperateBankDesk}
                    value={opsReviewRemarks}
                    onChange={(e) => setOpsReviewRemarks(e.target.value)}
                    placeholder="Operations review remarks (if requesting missing docs, describe exactly what Team Manager should collect)..."
                    className={ta}
                  />
                  {canOperateBankDesk && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() =>
                          void patchSelected(
                            { opsReview: { decision: 'IN_REVIEW', remarks: opsReviewRemarks } },
                            `Operations review started on ${selected.refId}`,
                          )
                        }
                        className="bw-btn bw-btn-outline text-xs"
                      >
                        Start review
                      </button>
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() =>
                          void patchSelected(
                            { opsReview: { decision: 'NEEDS_DOCS', remarks: opsReviewRemarks || 'Please upload missing mandatory documents.' } },
                            `Missing docs query sent back to Team Manager for ${selected.refId}`,
                          )
                        }
                        className="px-3.5 py-2 rounded-full bg-red-50 text-red-700 border border-red-300 hover:bg-red-600 hover:text-white text-xs font-bold cursor-pointer transition disabled:opacity-60"
                      >
                        Ask Team Manager for missing docs
                      </button>
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() =>
                          void patchSelected(
                            { opsReview: { decision: 'APPROVED', remarks: opsReviewRemarks } },
                            `Case & Information Sheet APPROVED for Bank Login (${selected.refId})!`,
                          )
                        }
                        className="px-3.5 py-2 rounded-full bg-[#042c22] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <CheckCircle2 size={13} /> Approve – ready for bank
                      </button>
                    </div>
                  )}
                </div>

                {/* Step B: Apply for Bank Login THROUGH PLATFORM EMAIL (Exact Same Case Ref #) */}
                {canOperateBankDesk && (
                  <div className="rounded-2xl border border-[var(--bw-gold)] bg-[var(--bw-soft)]/70 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--bw-line)]">
                      <div>
                        <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]">
                          Step 2 · Email the bank
                        </div>
                        <h4 className="font-display text-sm font-extrabold text-[var(--bw-ink)]">
                          Email the application to the bank · Ref <span className="font-mono-num text-[var(--bw-primary)]">{selected.refId}</span> is added automatically
                        </h4>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-[#070e1a] text-[#ecd9a2] font-mono-num text-[10.5px] font-extrabold">
                        Ref Locked: {selected.refId}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      <label className="space-y-1">
                        <span className="font-bold">Partner Bank *</span>
                        <select
                          value={bankMailForm.bankName}
                          onChange={(e) => {
                            const b = e.target.value;
                            setBankMailForm((prev) => ({
                              ...prev,
                              bankName: b,
                              bankEmail: resolveDefaultBankEmail(b),
                              bankRmName: `${b} Mortgage Desk`,
                              subject: `[${selected.refId}] Bank Login Application — ${b} — ${selected.mainApplicant?.fullName || 'Client'}`,
                            }));
                          }}
                          className={inp}
                        >
                          {BANK_CHOICES.map((b) => {
                            const alreadyApplied = (selected.bankLogins ?? []).some(
                              (bl) => bl.bankName.trim().toLowerCase() === b.toLowerCase(),
                            );
                            return (
                              <option key={b} value={b}>
                                {alreadyApplied ? `${b} (Already applied)` : b}
                              </option>
                            );
                          })}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold">Bank Mortgage Desk Email (To) *</span>
                        <input
                          type="email"
                          value={bankMailForm.bankEmail}
                          onChange={(e) => setBankMailForm({ ...bankMailForm, bankEmail: e.target.value })}
                          className={`${inp} font-mono-num`}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold">Bank RM / Desk Contact</span>
                        <input
                          value={bankMailForm.bankRmName}
                          onChange={(e) => setBankMailForm({ ...bankMailForm, bankRmName: e.target.value })}
                          placeholder="e.g. ENBD Priority Mortgage Desk"
                          className={inp}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold">Product / Rate Offer</span>
                        <input
                          value={bankMailForm.productType}
                          onChange={(e) => setBankMailForm({ ...bankMailForm, productType: e.target.value })}
                          className={inp}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold">Rate %</span>
                        <input
                          type="number"
                          step="0.01"
                          value={bankMailForm.ratePct}
                          onChange={(e) => setBankMailForm({ ...bankMailForm, ratePct: Number(e.target.value) || 0 })}
                          className={`${inp} font-mono-num`}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold">Loan Amount (AED)</span>
                        <input
                          type="number"
                          value={bankMailForm.loanAmountAed}
                          onChange={(e) => setBankMailForm({ ...bankMailForm, loanAmountAed: num(e.target.value) })}
                          className={`${inp} font-mono-num font-bold`}
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="font-bold">Email Subject (Always Preserves [{selected.refId}])</span>
                      <input
                        value={bankMailForm.subject}
                        onChange={(e) => setBankMailForm({ ...bankMailForm, subject: e.target.value })}
                        className={`${inp} font-mono-num`}
                      />
                    </label>

                    <label className="space-y-1 block">
                      <span className="font-bold">Cover Email Body (Leave blank for auto-generated corporate Information Sheet cover email)</span>
                      <textarea
                        rows={4}
                        value={bankMailForm.body}
                        onChange={(e) => setBankMailForm({ ...bankMailForm, body: e.target.value })}
                        placeholder={`Auto-fills applicant summary, CBUAE DBR/LTV, requested loan AED ${bankMailForm.loanAmountAed.toLocaleString('en-US')}, and attaches Corporate-Information-Sheet-${selected.refId}.pdf + verified documents...`}
                        className={ta}
                      />
                    </label>

                    {(() => {
                      const existingForChoice = (selected.bankLogins ?? []).find(
                        (bl) => bl.bankName.trim().toLowerCase() === bankMailForm.bankName.trim().toLowerCase(),
                      );
                      if (!existingForChoice) return null;
                      return (
                        <div className="rounded-xl border border-amber-400/70 bg-[#faf5e8] dark:bg-amber-950/25 px-3 py-2 text-[11px] font-semibold text-[#7c5812] dark:text-[#ecd9a2] flex items-center gap-2">
                          <AlertTriangle size={13} className="shrink-0" />
                          <span>
                            Already emailed to <strong>{existingForChoice.bankName}</strong> on{' '}
                            {new Date(existingForChoice.appliedAt).toLocaleDateString('en-GB')} ({existingForChoice.status}).{' '}
                            {existingForChoice.status === 'Declined'
                              ? `Sending again will open a fresh re-application under ${selected.refId}.`
                              : `Active Bank Login already exists — select another bank or use Bank Emails to reply on the existing thread.`}
                          </span>
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="text-[11px] text-[var(--bw-muted)] flex items-center gap-1.5">
                        <Paperclip size={12} /> Auto-attaches <strong>Corporate-Information-Sheet-{selected.refId}.pdf</strong> +{' '}
                        <strong>{(selected.documents ?? []).filter((d) => d.status === 'verified' || d.status === 'uploaded').length}</strong> uploaded/verified doc(s) · CC: Team Manager &amp; Owners
                      </div>
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={async () => {
                          const ok = await patchSelected(
                            {
                              bankLoginViaMail: {
                                bankName: bankMailForm.bankName,
                                bankRmName: bankMailForm.bankRmName,
                                bankEmail: bankMailForm.bankEmail,
                                productType: bankMailForm.productType,
                                ratePct: bankMailForm.ratePct,
                                loanAmountAed: bankMailForm.loanAmountAed,
                                bankPortalRef: bankMailForm.bankPortalRef,
                                subject: bankMailForm.subject,
                                body: bankMailForm.body || undefined,
                                notes: bankMailForm.notes,
                              },
                            },
                            `Bank Login emailed to ${bankMailForm.bankName} under exact same Case Ref ${selected.refId} & Owners briefed!`,
                          );
                          if (ok) setDrawerTab('bank_mail');
                        }}
                        className="bw-btn bw-btn-obsidian text-xs px-4"
                      >
                        <Mail size={13} /> Send to bank
                      </button>
                    </div>
                  </div>
                )}

                {/* Submitted Bank Logins List */}
                <div className="rounded-2xl border border-[var(--bw-line)] bg-[var(--bw-card)] p-4 space-y-3">
                  <div className="font-extrabold text-sm text-[var(--bw-ink)] flex items-center gap-1.5">
                    <Landmark size={15} className="text-[var(--bw-primary)]" /> Banks applied to ({selected.bankLogins?.length ?? 0})
                  </div>
                  {(selected.bankLogins?.length ?? 0) === 0 ? (
                    <div className="py-4 text-center text-[var(--bw-muted)]">
                      No Bank Login emailed yet. Operations Manager reviews the Information Sheet above and emails the partner bank directly from this desk.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selected.bankLogins!.map((bl) => (
                        <div key={bl.id} className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-soft)]/60 p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="font-bold text-[var(--bw-ink)] flex flex-wrap items-center gap-1.5">
                              <span className="font-mono-num text-[10.5px] px-2 py-0.5 rounded bg-[#070e1a] text-[#ecd9a2]">{bl.caseRefId}</span>
                              <span>{bl.bankName}</span>
                              <span className="text-[11px] font-mono-num text-[var(--bw-primary)]">({bl.bankEmail})</span>
                            </div>
                            <div className="text-[11px] text-[var(--bw-muted)]">
                              {bl.productType} @ {bl.ratePct}% · {fmtAed(bl.loanAmountAed)} · Applied by <strong>{bl.appliedByName}</strong> · {bl.documentsSnapshotCount} docs + Info Sheet
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {canOperateBankDesk ? (
                              <select
                                disabled={busyId === selected.id}
                                value={bl.status}
                                onChange={(e) =>
                                  void patchSelected(
                                    {
                                      bankLoginStatusUpdate: {
                                        bankLoginId: bl.id,
                                        status: e.target.value as BankLoginStatus,
                                      },
                                    },
                                    `${bl.bankName} status updated to ${e.target.value}`,
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg border border-[var(--bw-line-strong)] bg-[var(--bw-card)] text-[11px] font-bold disabled:opacity-60"
                              >
                                {BANK_STATUS_OPTIONS.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <StatusPill label={bl.status} tone="ongoing" />
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                targetBankLoginForMail(bl, selected.refId, selected.mainApplicant?.fullName || 'Client');
                                setDrawerTab('bank_mail');
                              }}
                              className="px-2.5 py-1 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] text-[10.5px] font-bold cursor-pointer"
                            >
                              Mail Thread
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 4: IN-PLATFORM BANK MAIL THREAD & AUTOMATED ANALYSIS ==================== */}
            {drawerTab === 'bank_mail' && (
              <div className="space-y-4">
                {/* Automated Bank Conversation Intelligence & Owner Briefing Summary */}
                <div className="rounded-2xl border border-[#d7b158]/60 bg-[#070e1a] text-white p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ecd9a2]">
                      Summary of bank emails · Owners receive this automatically
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill
                        label={(selected.bankConversationIntel?.overallHealth || 'NOT_EMAILED').replace(/_/g, ' ')}
                        tone={
                          selected.bankConversationIntel?.overallHealth === 'AT_RISK' ||
                          selected.bankConversationIntel?.overallHealth === 'DOCS_PENDING'
                            ? 'alert'
                            : selected.bankConversationIntel?.overallHealth === 'APPROVED_PROGRESS'
                              ? 'emerald'
                              : 'gold'
                        }
                      />
                      <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold">
                        Next: {selected.bankConversationIntel?.whoHoldsAction || 'Operations'}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed m-0">
                    {selected.bankConversationIntel?.ownerExecutiveSummary ||
                      'No bank emails sent yet. Once Operations Manager emails the partner bank under this Case Ref #, every outbound email and bank revert is analyzed and summarized here for Owners.'}
                  </p>
                  {(() => {
                    const activeOpenReqs = (selected.bankAdditionalDocRequests ?? []).filter(
                      (d) =>
                        d.status !== 'SENT_TO_BANK' &&
                        !isDocRequestForDeclinedOnlyBank(d, selected.bankLogins ?? []),
                    );
                    if (activeOpenReqs.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-white/15 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10.5px] font-bold text-[#ecd9a2]">Extracted Bank Doc Requests:</span>
                        {activeOpenReqs.map((d) => (
                          <span
                            key={d.id}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              d.status === 'UPLOADED_BY_TM'
                                ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                                : 'bg-red-500/25 text-red-200 border border-red-400/40'
                            }`}
                          >
                            [{d.bankName}] {d.docName} ({d.status === 'UPLOADED_BY_TM' ? `Uploaded: ${d.fileName}` : 'Pending TM'})
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* Chronological Bank Mail Thread */}
                {(() => {
                  const allThread = selected.bankMailThread ?? [];
                  const appliedBanks = selected.bankLogins ?? [];
                  const activeFilterBl =
                    mailBankFilter === 'ALL' ? null : appliedBanks.find((b) => b.id === mailBankFilter) ?? null;
                  const filteredBankMail = activeFilterBl
                    ? allThread.filter((m) =>
                        m.bankLoginId
                          ? m.bankLoginId === activeFilterBl.id
                          : m.bankName.trim().toLowerCase() === activeFilterBl.bankName.trim().toLowerCase(),
                      )
                    : allThread;

                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display text-sm font-extrabold text-[var(--bw-ink)] flex items-center gap-1.5">
                          <Mail size={15} className="text-[var(--bw-primary)]" /> In-Platform Bank Email Conversation ({allThread.length})
                        </h4>
                        <span className="text-[10.5px] font-mono-num text-[var(--bw-muted)]">Thread Locked to [{selected.refId}]</span>
                      </div>

                      {appliedBanks.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setMailBankFilter('ALL')}
                            className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border cursor-pointer transition ${
                              mailBankFilter === 'ALL'
                                ? 'bg-[var(--bw-panel)] text-[#ecd9a2] border-[var(--bw-gold)]'
                                : 'bg-[var(--bw-card)] text-[var(--bw-body)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
                            }`}
                          >
                            All banks ({allThread.length})
                          </button>
                          {appliedBanks.map((bl) => {
                            const countForBl = allThread.filter((m) =>
                              m.bankLoginId
                                ? m.bankLoginId === bl.id
                                : m.bankName.trim().toLowerCase() === bl.bankName.trim().toLowerCase(),
                            ).length;
                            const active = mailBankFilter === bl.id;
                            return (
                              <button
                                key={bl.id}
                                type="button"
                                onClick={() =>
                                  targetBankLoginForMail(
                                    bl,
                                    selected.refId,
                                    selected.mainApplicant?.fullName || 'Client',
                                  )
                                }
                                className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border cursor-pointer transition ${
                                  active
                                    ? 'bg-[var(--bw-panel)] text-[#ecd9a2] border-[var(--bw-gold)]'
                                    : 'bg-[var(--bw-card)] text-[var(--bw-body)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
                                }`}
                              >
                                {bl.bankName} · {bl.status} ({countForBl})
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {filteredBankMail.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-[var(--bw-line-strong)] p-6 text-center text-[var(--bw-muted)]">
                          {allThread.length === 0 ? (
                            <>
                              No bank emails yet. Go to <strong>Review &amp; Send to Bank</strong> to email the bank.
                            </>
                          ) : (
                            'No emails for this bank yet.'
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3 max-h-[380px] overflow-y-auto pe-1">
                          {filteredBankMail.map((m) => {
                            const isInbound = m.direction === 'INBOUND_FROM_BANK';
                            return (
                              <div
                                key={m.id}
                                className={`rounded-2xl border p-4 space-y-2.5 ${
                                  isInbound
                                    ? 'bg-[#faf5e8] dark:bg-amber-950/20 border-[#d7b158]'
                                    : 'bg-[var(--bw-card)] border-[var(--bw-line-strong)]'
                                }`}
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <StatusPill
                                        label={isInbound ? 'BANK REVERT (INBOUND)' : 'OPS → BANK (OUTBOUND)'}
                                        tone={isInbound ? 'gold' : 'navy'}
                                      />
                                      <span className="font-bold text-[var(--bw-ink)]">{m.bankName}</span>
                                      <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[var(--bw-soft)] text-[var(--bw-muted)]">
                                        {m.deliveryMode}
                                      </span>
                                    </div>
                                    <div className="font-bold text-[var(--bw-ink)] mt-1">{m.subject}</div>
                                    <div className="text-[10.5px] text-[var(--bw-muted)]">
                                      From: <strong>{m.fromName}</strong> ({m.fromEmail}) → To: <strong>{m.toEmail}</strong>
                                    </div>
                                  </div>
                                  <span className="text-[10.5px] font-mono-num text-[var(--bw-muted)]">
                                    {new Date(m.sentAt).toLocaleString('en-GB')}
                                  </span>
                                </div>

                                <pre className="whitespace-pre-wrap font-sans text-xs text-[var(--bw-ink)] bg-[var(--bw-card)]/80 rounded-xl border border-[var(--bw-line)] p-3 m-0 leading-relaxed">
                                  {m.body}
                                </pre>

                                {(m.attachments ?? []).length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                                    <Paperclip size={11} className="text-[var(--bw-muted)]" />
                                    {(m.attachments ?? []).map((att, idx) => (
                                      <span
                                        key={`${att.name}-${idx}`}
                                        className="px-2 py-0.5 rounded-full bg-[var(--bw-soft)] border border-[var(--bw-line)] font-mono-num font-semibold"
                                      >
                                        {att.name}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {/* Automated Analysis & Owner Briefing Tag */}
                                {m.analysis && (
                                  <div className="rounded-xl bg-[#070e1a]/95 text-white p-3 space-y-1 text-[11px]">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-extrabold text-[#ecd9a2]">
                                        Analysis: {String(m.analysis.intent || 'UPDATE').replace(/_/g, ' ')} · Urgency: {m.analysis.urgency || 'LOW'}
                                      </span>
                                      <span className="text-slate-300">Next Action: <strong>{m.analysis.nextActorLabel || 'Operations'}</strong></span>
                                    </div>
                                    <div className="text-slate-200">
                                      <strong>Owner Briefing Sent:</strong> {m.analysis.ownerBriefingSummary}
                                    </div>
                                    {(m.analysis.requestedDocuments ?? []).length > 0 && (
                                      <div className="text-amber-300 font-semibold">
                                        Extracted Docs Requested: {(m.analysis.requestedDocuments ?? []).join(' · ')}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Operations Manager Composers: Reply to Bank + Record / Receive Bank Revert */}
                {canOperateBankDesk && (
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setComposer((c) => (c === 'reply' ? 'none' : 'reply'))}
                        className={`bw-btn text-xs ${composer === 'reply' ? 'bw-btn-obsidian' : 'bw-btn-outline'}`}
                      >
                        <Reply size={13} /> Reply to bank
                      </button>
                      <button
                        type="button"
                        onClick={() => setComposer((c) => (c === 'revert' ? 'none' : 'revert'))}
                        className={`bw-btn text-xs ${composer === 'revert' ? 'bw-btn-obsidian' : 'bw-btn-outline'}`}
                      >
                        <Mail size={13} /> Add an email the bank sent us
                      </button>
                    </div>
                    {/* Reply to Bank inside exact same thread */}
                    {composer === 'reply' && (
                    <div className="rounded-2xl border border-[var(--bw-primary-line)] bg-[var(--bw-card)] p-4 space-y-2.5">
                      <div className="font-extrabold text-sm text-[var(--bw-ink)] flex items-center gap-1.5">
                        <Reply size={14} className="text-[var(--bw-primary)]" /> Reply to Bank (Same [{selected.refId}] Thread)
                      </div>
                      {(selected.bankLogins?.length ?? 0) > 0 && (
                        <label className="space-y-1 block">
                          <span className="text-[11px] font-bold">Target Bank Login</span>
                          <select
                            value={replyMailForm.bankLoginId}
                            onChange={(e) => {
                              const id = e.target.value;
                              if (!id) {
                                setReplyMailForm((p) => ({ ...p, bankLoginId: '' }));
                                return;
                              }
                              const bl = selected.bankLogins!.find((b) => b.id === id);
                              if (bl) {
                                setReplyMailForm((p) => ({
                                  ...p,
                                  bankLoginId: bl.id,
                                  bankName: bl.bankName,
                                  toEmail: bl.bankEmail || resolveDefaultBankEmail(bl.bankName),
                                  subject: `Re: [${selected.refId}] Bank Login Application — ${bl.bankName} — ${selected.mainApplicant?.fullName || 'Client'}`,
                                }));
                              }
                            }}
                            className={inp}
                          >
                            {selected.bankLogins!.map((bl) => (
                              <option key={bl.id} value={bl.id}>
                                {bl.bankName} — {bl.status} ({bl.bankEmail})
                              </option>
                            ))}
                            <option value="">Other / Custom Bank</option>
                          </select>
                        </label>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={replyMailForm.bankName}
                          readOnly={Boolean(replyMailForm.bankLoginId)}
                          title={replyMailForm.bankLoginId ? 'Switch Target Bank Login to "Other / Custom Bank" to edit bank name' : undefined}
                          onChange={(e) => {
                            if (replyMailForm.bankLoginId) return;
                            setReplyMailForm({
                              ...replyMailForm,
                              bankName: e.target.value,
                              toEmail: resolveDefaultBankEmail(e.target.value),
                            });
                          }}
                          placeholder="Bank Name"
                          className={`${inp} ${replyMailForm.bankLoginId ? 'opacity-80 cursor-not-allowed' : ''}`}
                        />
                        <input
                          type="email"
                          value={replyMailForm.toEmail}
                          onChange={(e) => setReplyMailForm({ ...replyMailForm, toEmail: e.target.value })}
                          placeholder="bank@email.ae"
                          className={`${inp} font-mono-num`}
                        />
                      </div>
                      <input
                        value={replyMailForm.subject}
                        onChange={(e) => setReplyMailForm({ ...replyMailForm, subject: e.target.value })}
                        placeholder={`Re: [${selected.refId}] ...`}
                        className={`${inp} font-mono-num`}
                      />
                      <textarea
                        rows={3}
                        value={replyMailForm.body}
                        onChange={(e) => setReplyMailForm({ ...replyMailForm, body: e.target.value })}
                        placeholder="Write reply to Bank Underwriting (auto-attaches Team Manager's uploaded additional docs & updates Owners)..."
                        className={ta}
                      />
                      <input
                        value={replyMailForm.extraAttachment}
                        onChange={(e) => setReplyMailForm({ ...replyMailForm, extraAttachment: e.target.value })}
                        placeholder="Optional extra attachment filename(s), comma-separated"
                        className={inp}
                      />
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={async () => {
                          if (!replyMailForm.body.trim()) {
                            toast('Write your reply email body first.', 'err');
                            return;
                          }
                          const extras = replyMailForm.extraAttachment
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const ok = await patchSelected(
                            {
                              replyBankMail: {
                                bankLoginId: replyMailForm.bankLoginId || undefined,
                                bankName: replyMailForm.bankName,
                                toEmail: replyMailForm.toEmail,
                                subject: replyMailForm.subject,
                                body: replyMailForm.body,
                                attachedDocNames: extras,
                              },
                            },
                            `Reply sent to ${replyMailForm.bankName} on [${selected.refId}] & Owners updated!`,
                          );
                          if (ok) setReplyMailForm((p) => ({ ...p, body: '', extraAttachment: '' }));
                        }}
                        className="bw-btn bw-btn-obsidian w-full text-xs"
                      >
                        <Send size={13} /> Send Reply to Bank &amp; Update Owners
                      </button>
                    </div>
                    )}

                    {/* Log / Receive Inbound Bank Revert Email */}
                    {composer === 'revert' && (
                    <div className="rounded-2xl border border-[#d7b158] bg-[#faf5e8]/60 dark:bg-amber-950/20 p-4 space-y-2.5">
                      <div className="font-extrabold text-sm text-[var(--bw-ink)] flex items-center gap-1.5">
                        <Mail size={14} className="text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)]" /> Receive / Log Bank Revert Email
                      </div>
                      <p className="text-[10.5px] text-[var(--bw-muted)] m-0">
                        Paste any bank revert (or route live via webhook <code>/api/v1/case-logins/bank-mail-webhook</code>). The platform automatically analyzes intent, extracts requested docs, alerts Team Manager, and briefs BOTH Owners.
                      </p>
                      {(selected.bankLogins?.length ?? 0) > 0 && (
                        <label className="space-y-1 block">
                          <span className="text-[11px] font-bold">Target Bank Login</span>
                          <select
                            value={revertForm.bankLoginId}
                            onChange={(e) => {
                              const id = e.target.value;
                              if (!id) {
                                setRevertForm((p) => ({ ...p, bankLoginId: '' }));
                                return;
                              }
                              const bl = selected.bankLogins!.find((b) => b.id === id);
                              if (bl) {
                                setRevertForm((p) => ({
                                  ...p,
                                  bankLoginId: bl.id,
                                  bankName: bl.bankName,
                                  fromName: bl.bankRmName || `${bl.bankName} Mortgage Credit Underwriting`,
                                  fromEmail: bl.bankEmail || resolveDefaultBankEmail(bl.bankName),
                                  subject: `Re: [${selected.refId}] Bank Login Application — ${bl.bankName} — ${selected.mainApplicant?.fullName || 'Client'}`,
                                }));
                              }
                            }}
                            className={inp}
                          >
                            {selected.bankLogins!.map((bl) => (
                              <option key={bl.id} value={bl.id}>
                                {bl.bankName} — {bl.status} ({bl.bankEmail})
                              </option>
                            ))}
                            <option value="">Other / Custom Bank</option>
                          </select>
                        </label>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={revertForm.bankName}
                          readOnly={Boolean(revertForm.bankLoginId)}
                          title={revertForm.bankLoginId ? 'Switch Target Bank Login to "Other / Custom Bank" to edit bank name' : undefined}
                          onChange={(e) => {
                            if (revertForm.bankLoginId) return;
                            setRevertForm({
                              ...revertForm,
                              bankName: e.target.value,
                              fromEmail: resolveDefaultBankEmail(e.target.value),
                            });
                          }}
                          placeholder="Bank Name"
                          className={`${inp} ${revertForm.bankLoginId ? 'opacity-80 cursor-not-allowed' : ''}`}
                        />
                        <input
                          type="email"
                          value={revertForm.fromEmail}
                          onChange={(e) => setRevertForm({ ...revertForm, fromEmail: e.target.value })}
                          placeholder="underwriting@bank.ae"
                          className={`${inp} font-mono-num`}
                        />
                      </div>
                      <input
                        value={revertForm.subject}
                        onChange={(e) => setRevertForm({ ...revertForm, subject: e.target.value })}
                        placeholder={`Re: [${selected.refId}] Bank Query / Pre-Approval`}
                        className={`${inp} font-mono-num`}
                      />
                      <textarea
                        rows={3}
                        value={revertForm.body}
                        onChange={(e) => setRevertForm({ ...revertForm, body: e.target.value })}
                        placeholder="Paste bank email revert text (e.g. 'Please provide updated Salary Certificate and 6-month bank statements before pre-approval')..."
                        className={ta}
                      />
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={async () => {
                          if (!revertForm.body.trim()) {
                            toast('Paste the bank revert email body first.', 'err');
                            return;
                          }
                          const atts = revertForm.attachmentsCsv
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const ok = await patchSelected(
                            {
                              recordBankRevertMail: {
                                bankLoginId: revertForm.bankLoginId || undefined,
                                bankName: revertForm.bankName,
                                fromName: revertForm.fromName || `${revertForm.bankName} Credit Underwriting`,
                                fromEmail: revertForm.fromEmail,
                                subject: revertForm.subject,
                                body: revertForm.body,
                                attachments: atts,
                              },
                            },
                            `Bank revert analyzed on ${selected.refId} — Team Manager alerted & Owners briefed!`,
                          );
                          if (ok) setRevertForm((p) => ({ ...p, body: '', attachmentsCsv: '' }));
                        }}
                        className="bw-btn bw-btn-gold w-full text-xs"
                      >
                        <CheckCircle2 size={13} /> Record Bank Revert → Auto-Analyze &amp; Brief Owners
                      </button>
                    </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 5: ALERTS AUDIT & CLIENT PORTAL ==================== */}
            {drawerTab === 'alerts_portal' && (
              <div className="space-y-4">
                {/* Corporate Handoff Alerts & Owner Briefings Log */}
                <div className="rounded-2xl border border-[var(--bw-line)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-sm flex items-center gap-1.5">
                      <Bell size={15} className="text-[var(--bw-primary)]" /> Corporate Handoff Alerts &amp; Owner Briefings ({selected.handoffAlerts?.length ?? 0})
                    </div>
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={() => void patchSelected({ acknowledgeAlerts: true }, 'Alerts acknowledged & marked read')}
                      className="bw-btn bw-btn-outline text-[11px] min-h-[28px] px-3 py-1"
                    >
                      Acknowledge My Alerts
                    </button>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {(selected.handoffAlerts ?? []).map((a) => (
                      <div key={a.id} className="rounded-xl border border-[var(--bw-line)] bg-[var(--bw-soft)]/70 p-3 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                          <div className="flex items-center gap-1.5">
                            <StatusPill
                              label={a.audience === 'OWNERS' ? 'OWNERS BRIEFED' : a.audience === 'TEAM_MANAGER' ? 'TO TEAM MANAGER' : 'TO OPS / ELTON'}
                              tone={a.audience === 'OWNERS' ? 'gold' : a.severity === 'warning' ? 'alert' : 'navy'}
                            />
                            <span className="font-bold text-[var(--bw-ink)]">{a.title}</span>
                          </div>
                          <span className="font-mono-num text-[var(--bw-muted)]">{new Date(a.createdAt).toLocaleString('en-GB')}</span>
                        </div>
                        <p className="text-[11.5px] text-[var(--bw-body)] m-0 leading-relaxed">{a.summary}</p>
                        {a.fullCaseSnapshot && (
                          <div className="text-[10px] font-mono-num text-[var(--bw-muted)] flex flex-wrap gap-2 pt-0.5">
                            <span>Ref: <strong>{a.fullCaseSnapshot.caseRefId || a.caseRefId}</strong></span>
                            <span>Loan: {fmtAed(Number(a.fullCaseSnapshot.requestedLoanAed || 0), true)} ({Number(a.fullCaseSnapshot.ltvPct || 0)}% LTV)</span>
                            <span>DBR: {Number(a.fullCaseSnapshot.stressedDbrPct || 0)}%</span>
                            <span>Docs: {Number(a.fullCaseSnapshot.docsVerifiedCount || 0)}V / {Number(a.fullCaseSnapshot.docsUploadedCount || 0)}U / {Number(a.fullCaseSnapshot.docsPendingCount || 0)}P</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Client Portal Message Thread */}
                <div className="rounded-2xl border border-[var(--bw-line)] p-4 space-y-3">
                  <div className="font-extrabold text-sm flex items-center gap-1.5">
                    <Users size={15} className="text-[var(--bw-primary)]" /> Client Portal Live Activity &amp; Updates (Strictly Isolated From Internal Bank Mail)
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {(selected.notes ?? []).map((n) => (
                      <div
                        key={n.id}
                        className={`p-3 rounded-xl border text-xs ${
                          n.authorType === 'client'
                            ? 'bg-[#faf5e8] dark:bg-[rgba(215,177,88,0.14)] border-[#e6d6aa] dark:border-[rgba(215,177,88,0.34)]'
                            : 'bg-[var(--bw-soft)] border-[var(--bw-line)]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-bold text-[var(--bw-muted)] mb-1">
                          <span>{n.authorName} ({n.authorType === 'client' ? 'Client via Portal' : 'Betterway Staff'})</span>
                          <span className="font-mono-num">{new Date(n.createdAt).toLocaleString('en-GB')}</span>
                        </div>
                        <p className="text-[var(--bw-ink)] leading-relaxed m-0">{n.message}</p>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={staffReply}
                      onChange={(e) => setStaffReply(e.target.value)}
                      placeholder="Send a live status update to the client's portal..."
                      className={`${inp} flex-1`}
                    />
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={async () => {
                        if (!staffReply.trim()) return;
                        const ok = await patchSelected({ staffNote: staffReply }, 'Update sent to Client Portal');
                        if (ok) setStaffReply('');
                      }}
                      className="bw-btn bw-btn-obsidian text-xs shrink-0"
                    >
                      <Send size={13} /> Post to Portal
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </ResponsiveSidebarDrawer>
    </section>
  );
}
