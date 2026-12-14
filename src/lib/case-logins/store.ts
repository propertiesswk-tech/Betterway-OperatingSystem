import crypto from 'node:crypto';
import { clientPortalPasswordProblem } from '@/lib/auth/password-policy';
import { newReference } from '@/lib/security/reference-codes';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SessionUser, StageCode } from '@/lib/domain/types';
import { buildDualApplicantChecklist, PIPELINE_STAGES, STAGE_ORDER_MAP } from '@/lib/domain/workflow';
import { dummyVerifyPassword, hashPassword, verifyPassword } from '@/lib/auth/password';
import { clampString, isAllowedUploadFileName, parseFiniteNumber } from '@/lib/security/guards';
import { usesSharedDatabase } from '@/lib/supabase/configured';
import { listSettings, readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { markLeadCaseLoggedIn } from '@/lib/leads/store';
import { assertSingleClientAccess, sanitizeCaseLoginForClient, type ClientPortalSession } from './portal-auth';
import { removeClientFile } from './client-files';
import {
  buildInformationSheet,
  CORPORATE_PIPELINE_DESKS,
  createHandoffAlert,
  deriveCorporateStageFromBanks,
  deriveOpsHandoffStatusFromBanks,
  hydrateCorporatePipeline,
  isOperationsTeamReviewer,
  isTeamManagerUser,
  notifyBothOwnersBestEffort,
  pushSupabaseNotificationBestEffort,
  summarizeDocuments,
} from './corporate-helpers';
import {
  analyzeBankMailMessage,
  canonicalBankKey,
  dispatchPlatformEmailBestEffort,
  extractRefIdFromText,
  formatBankMailSubject,
  matchBankLoginForEmail,
  resolveDefaultBankEmail,
  summarizeCaseBankConversation,
} from './mail-analyzer';
import type {
  ApplicantProfile,
  BankAdditionalDocRequest,
  BankLoginApplication,
  BankLoginStatus,
  BankMailAttachment,
  BankMailMessage,
  CaseHandoffAlert,
  CaseLoginDocument,
  CaseLoginRecord,
  ClientSafeCaseLogin,
  CoBorrowerProfile,
  CreateCaseLoginInput,
  UpdateCaseLoginStaffPatch,
} from './types';

export { CORPORATE_PIPELINE_DESKS, isOperationsTeamReviewer, isTeamManagerUser };

const SETTING_PREFIX = 'case_login:';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_STAGES = new Set<StageCode>(PIPELINE_STAGES.map((s) => s.code));

/** One save at a time per case, across every server instance (see withSharedLock). */
function withCaseLoginLock<T>(caseId: string, fn: () => Promise<T>): Promise<T> {
  return withSharedLock(`case_login:${caseId.trim() || '__global__'}`, fn);
}

const BANK_STATUS_TO_STAGE: Partial<Record<BankLoginStatus, StageCode>> = {
  'Pre-Approved': '06_PRE_APPROVAL',
  Valuation: '07_VALUATION',
  'FOL Issued': '08_FOL',
  Disbursed: '10_DISBURSAL',
};

function advancePipelineStageMonotonic(
  next: CaseLoginRecord,
  targetStage: StageCode | undefined,
  updatedBy: string,
  note: string,
  nowIso: string,
): void {
  if (!targetStage) return;
  const currentOrder = STAGE_ORDER_MAP[next.pipelineStage] ?? 0;
  const targetOrder = STAGE_ORDER_MAP[targetStage] ?? 0;
  if (targetOrder > currentOrder) {
    next.pipelineStage = targetStage;
    next.stageHistory.push({
      stage: targetStage,
      updatedAt: nowIso,
      updatedBy,
      note,
    });
  }
}

const LOCAL_STORE_PATH = path.join(os.tmpdir(), 'betterway-os-case-logins-v42.json');

const isSupabaseConfigured = usesSharedDatabase;

/** Current YYYY-MM-DD date in Dubai (Asia/Dubai, UTC+4). */
export function dubaiDateString(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${day}`;
}

function dubaiDaysAgo(days: number): { dateStr: string; iso: string } {
  const d = new Date(Date.now() - days * 86_400_000);
  return { dateStr: dubaiDateString(d), iso: d.toISOString() };
}

function generateTempPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i] % alphabet.length];
    if (i === 3) out += '-';
  }
  return `BW-${out}`;
}

function generateRefId(existingRefs: Set<string>): string {
  return newReference('BW-LGN', dubaiDateString().slice(0, 4), existingRefs);
}

function buildDocumentsForLogin(
  caseLoginId: string,
  mainProfile: string,
  coProfile?: string | null,
): CaseLoginDocument[] {
  const entries = buildDualApplicantChecklist(mainProfile, coProfile ?? null);
  return entries.map((e, idx) => ({
    id: `${caseLoginId}-doc-${String(idx + 1).padStart(2, '0')}`,
    owner: e.owner,
    category: e.category,
    name: e.name,
    mandatory: e.mandatory,
    status: 'pending',
  }));
}

function buildSeedCaseLogins(): CaseLoginRecord[] {
  const d0 = dubaiDaysAgo(0);
  const d1 = dubaiDaysAgo(1);
  const d3 = dubaiDaysAgo(3);
  const d5 = dubaiDaysAgo(5);

  const makeSeed = (params: {
    id: string;
    refId: string;
    tempPass: string;
    creatorId: string;
    creatorName: string;
    creatorRole: string;
    when: { dateStr: string; iso: string };
    stage: StageCode;
    leadChannel: string;
    community: string;
    project: string;
    value: number;
    loan: number;
    banks: string[];
    main: ApplicantProfile;
    co: CoBorrowerProfile;
    activated?: boolean;
  }): CaseLoginRecord => {
    const docs = buildDocumentsForLogin(params.id, params.main.employmentType, params.co.employmentType);
    // Mark first few docs uploaded/verified for realistic progress
    docs.forEach((doc, i) => {
      if (i < 4) {
        doc.status = 'verified';
        doc.fileName = `${doc.owner}_${doc.category.toLowerCase().replace(/\s+/g, '_')}.pdf`;
        doc.uploadedAt = params.when.iso;
        doc.uploadedBy = 'staff';
      } else if (i === 4 || i === 5) {
        doc.status = 'uploaded';
        doc.fileName = `${doc.owner}_statement.pdf`;
        doc.uploadedAt = params.when.iso;
        doc.uploadedBy = 'client';
      }
    });
    return {
      id: params.id,
      refId: params.refId,
      createdByUserId: params.creatorId,
      createdByName: params.creatorName,
      createdByRole: params.creatorRole,
      createdDateDubai: params.when.dateStr,
      createdAt: params.when.iso,
      updatedAt: params.when.iso,
      leadChannel: params.leadChannel,
      lifecycleStage: 'CLIENT_CASE_LOGIN',
      pipelineStage: params.stage,
      stageHistory: [
        { stage: '04_COLLECT_PAPERS', updatedAt: params.when.iso, updatedBy: params.creatorName, note: 'Case Login created with Main + Co-Borrower & Client Portal provisioned' },
        ...(params.stage !== '04_COLLECT_PAPERS'
          ? [{ stage: params.stage, updatedAt: params.when.iso, updatedBy: params.creatorName, note: 'Pipeline milestone advanced' }]
          : []),
      ],
      propertyDetails: {
        emirate: 'Dubai',
        community: params.community,
        projectOrBuilding: params.project,
        propertyType: 'Villa',
        transactionType: 'Resale Purchase (Secondary)',
        isFirstHome: true,
        isOffPlan: false,
        propertyValueAed: params.value,
        requestedLoanAed: params.loan,
        ltvPct: Math.round((params.loan / params.value) * 100),
        tenureYears: 25,
        preferredBanks: params.banks,
      },
      mainApplicant: params.main,
      coBorrower: params.co,
      documents: docs,
      clientPortal: {
        refId: params.refId,
        activated: Boolean(params.activated),
        activatedAt: params.activated ? params.when.iso : undefined,
        tempPasswordHash: hashPassword(params.tempPass),
        tempPasswordIssuedOnce: params.activated ? undefined : params.tempPass,
        passwordHash: params.activated ? hashPassword(params.tempPass) : undefined,
      },
      notes: [
        {
          id: `${params.id}-note-1`,
          authorType: 'staff',
          authorName: params.creatorName,
          message: `Welcome to Betterway Mortgages Client Portal. Reference ID ${params.refId} is live for ${params.main.fullName} & Co-Borrower ${params.co.fullName}.`,
          createdAt: params.when.iso,
        },
      ],
    };
  };

  return [
    makeSeed({
      id: 'lgn-seed-01',
      refId: 'BW-LGN-2026-4101',
      tempPass: 'BW-DEMO-4101',
      creatorId: 'USR-08',
      creatorName: 'Reshma',
      creatorRole: 'ADVISOR',
      when: d0,
      stage: '06_PRE_APPROVAL',
      leadChannel: 'Property Finder',
      community: 'Dubai Hills Estate',
      project: 'Maple 3 Townhouse',
      value: 4_200_000,
      loan: 3_360_000,
      banks: ['Emirates NBD', 'ADIB', 'Mashreq Bank'],
      main: {
        fullName: 'Tariq Al Mansoori',
        workEmail: 'tariq.mansoori@emaar-group.ae',
        personalEmail: 'tariq.m@gmail.com',
        phone: '+971 50 482 1190',
        nationality: 'UAE Expat (UK)',
        emiratesId: '784-1988-4412098-1',
        passportNo: 'GBR9948120',
        ageYears: 38,
        residency: 'expat_resident',
        employmentType: 'salaried',
        employerOrCompanyName: 'Emaar Properties PJSC',
        designationOrActivity: 'VP Development Finance',
        companySharePct: 0,
        monthlyIncomeAed: 58_000,
        annualTurnover12mAed: 0,
        industryMarginPct: 0,
        existingEmisAed: 2_800,
        creditCardLimitsAed: 45_000,
        lengthOfServiceOrBusinessYears: 5,
      },
      co: {
        fullName: 'Nadia Al Mansoori',
        relationshipToMain: 'Spouse',
        workEmail: 'nadia.mansoori@difc-advisory.ae',
        personalEmail: 'nadia.m@gmail.com',
        phone: '+971 50 482 1191',
        nationality: 'UAE Expat (UK)',
        emiratesId: '784-1990-7712045-2',
        passportNo: 'GBR9948121',
        ageYears: 36,
        residency: 'expat_resident',
        employmentType: 'salaried',
        employerOrCompanyName: 'DIFC Legal Partners',
        designationOrActivity: 'Senior Associate',
        companySharePct: 0,
        monthlyIncomeAed: 34_000,
        annualTurnover12mAed: 0,
        industryMarginPct: 0,
        existingEmisAed: 0,
        creditCardLimitsAed: 20_000,
        lengthOfServiceOrBusinessYears: 4,
      },
    }),
    makeSeed({
      id: 'lgn-seed-02',
      refId: 'BW-LGN-2026-4102',
      tempPass: 'BW-DEMO-4102',
      creatorId: 'USR-04',
      creatorName: 'Elton Frank',
      creatorRole: 'OPERATIONS_MANAGER',
      when: d1,
      stage: '07_VALUATION',
      leadChannel: 'Bayut',
      community: 'Palm Jumeirah',
      project: 'Shoreline Residences',
      value: 6_800_000,
      loan: 4_760_000,
      banks: ['FAB', 'ADCB', 'CBD'],
      main: {
        fullName: 'Vikram Mehta',
        workEmail: 'vikram@mehtalogistics.ae',
        personalEmail: 'vikram.mehta@icloud.com',
        phone: '+971 55 771 3340',
        nationality: 'Indian',
        emiratesId: '784-1982-3398122-4',
        passportNo: 'IND7712094',
        ageYears: 44,
        residency: 'expat_resident',
        employmentType: 'self_employed_full',
        selfEmployedMethod: 'turnover_12m',
        employerOrCompanyName: 'Mehta Global Logistics LLC',
        designationOrActivity: 'Managing Partner (60% Share)',
        companySharePct: 60,
        monthlyIncomeAed: 78_000,
        annualTurnover12mAed: 13_000_000,
        industryMarginPct: 12,
        existingEmisAed: 4_500,
        creditCardLimitsAed: 80_000,
        lengthOfServiceOrBusinessYears: 7,
      },
      co: {
        fullName: 'Priya Mehta',
        relationshipToMain: 'Spouse',
        workEmail: 'priya@mehtalogistics.ae',
        personalEmail: 'priya.mehta@icloud.com',
        phone: '+971 55 771 3341',
        nationality: 'Indian',
        emiratesId: '784-1985-1102344-5',
        passportNo: 'IND7712095',
        ageYears: 41,
        residency: 'expat_resident',
        employmentType: 'self_employed_full',
        selfEmployedMethod: 'turnover_12m',
        employerOrCompanyName: 'Mehta Global Logistics LLC',
        designationOrActivity: 'Co-Founder & Director (40% Share)',
        companySharePct: 40,
        monthlyIncomeAed: 52_000,
        annualTurnover12mAed: 13_000_000,
        industryMarginPct: 12,
        existingEmisAed: 0,
        creditCardLimitsAed: 30_000,
        lengthOfServiceOrBusinessYears: 7,
      },
    }),
    makeSeed({
      id: 'lgn-seed-03',
      refId: 'BW-LGN-2026-4103',
      tempPass: 'BW-DEMO-4103',
      creatorId: 'USR-01',
      creatorName: 'Warda Kapadia',
      creatorRole: 'OWNER',
      when: d3,
      stage: '08_FOL',
      leadChannel: 'Referral',
      community: 'Downtown Dubai',
      project: 'Address Opera Tower 1',
      value: 5_200_000,
      loan: 3_120_000,
      banks: ['HSBC UAE', 'Emirates NBD', 'EIB'],
      main: {
        fullName: 'Oliver Bennett',
        workEmail: 'oliver.bennett@kensington-cap.co.uk',
        personalEmail: 'oliver.b@me.com',
        phone: '+44 7700 900412',
        nationality: 'United Kingdom',
        emiratesId: '',
        passportNo: 'UK55129041',
        ageYears: 47,
        residency: 'non_resident',
        employmentType: 'non_resident_salaried',
        employerOrCompanyName: 'Kensington Capital Partners UK',
        designationOrActivity: 'Managing Director',
        companySharePct: 0,
        monthlyIncomeAed: 92_000,
        annualTurnover12mAed: 0,
        industryMarginPct: 0,
        existingEmisAed: 8_000,
        creditCardLimitsAed: 50_000,
        lengthOfServiceOrBusinessYears: 9,
      },
      co: {
        fullName: 'Charlotte Bennett',
        relationshipToMain: 'Spouse',
        workEmail: 'charlotte.bennett@kensington-cap.co.uk',
        personalEmail: 'charlotte.b@me.com',
        phone: '+44 7700 900413',
        nationality: 'United Kingdom',
        emiratesId: '',
        passportNo: 'UK55129042',
        ageYears: 45,
        residency: 'non_resident',
        employmentType: 'non_resident_salaried',
        employerOrCompanyName: 'Kensington Capital Partners UK',
        designationOrActivity: 'Director Operations',
        companySharePct: 0,
        monthlyIncomeAed: 44_000,
        annualTurnover12mAed: 0,
        industryMarginPct: 0,
        existingEmisAed: 0,
        creditCardLimitsAed: 20_000,
        lengthOfServiceOrBusinessYears: 6,
      },
    }),
    makeSeed({
      id: 'lgn-seed-04',
      refId: 'BW-LGN-2026-4104',
      tempPass: 'BW-DEMO-4104',
      creatorId: 'USR-02',
      creatorName: 'Shabib Siraj',
      creatorRole: 'OWNER',
      when: d5,
      stage: '10_DISBURSAL',
      leadChannel: 'Website',
      community: 'Arabian Ranches 2',
      project: 'Palma Villa',
      value: 4_850_000,
      loan: 4_122_500,
      banks: ['DIB', 'ADIB', 'Emirates Islamic'],
      main: {
        fullName: 'Saeed Al Suwaidi',
        workEmail: 's.alsuwaidi@dubaiholding.ae',
        personalEmail: 'saeed.suwaidi@uae.ae',
        phone: '+971 50 901 8844',
        nationality: 'UAE National',
        emiratesId: '784-1986-9087651-1',
        passportNo: 'UAE7781204',
        ageYears: 40,
        residency: 'uae_national',
        employmentType: 'salaried',
        employerOrCompanyName: 'Dubai Holding',
        designationOrActivity: 'Executive Director Assets',
        companySharePct: 0,
        monthlyIncomeAed: 75_000,
        annualTurnover12mAed: 0,
        industryMarginPct: 0,
        existingEmisAed: 5_000,
        creditCardLimitsAed: 60_000,
        lengthOfServiceOrBusinessYears: 8,
      },
      co: {
        fullName: 'Fatima Al Suwaidi',
        relationshipToMain: 'Spouse',
        workEmail: 'f.alsuwaidi@dha.gov.ae',
        personalEmail: 'fatima.s@uae.ae',
        phone: '+971 50 901 8845',
        nationality: 'UAE National',
        emiratesId: '784-1989-2219876-2',
        passportNo: 'UAE7781205',
        ageYears: 37,
        residency: 'uae_national',
        employmentType: 'salaried',
        employerOrCompanyName: 'Dubai Health Authority',
        designationOrActivity: 'Senior Specialist',
        companySharePct: 0,
        monthlyIncomeAed: 38_000,
        annualTurnover12mAed: 0,
        industryMarginPct: 0,
        existingEmisAed: 0,
        creditCardLimitsAed: 25_000,
        lengthOfServiceOrBusinessYears: 6,
      },
    }),
    // Live Corporate Pipeline Seed: Team Manager -> Elton (Ops Manager) -> Bank Login via Mail -> Emirates NBD Revert -> Analyzed & Owners Briefed
    (() => {
      const seed = hydrateCorporatePipeline(
        makeSeed({
          id: 'lgn-seed-05',
          refId: 'BW-REF-2026-4105',
          tempPass: 'BW-DEMO-4105',
          creatorId: CORPORATE_PIPELINE_DESKS.teamManagerUserId,
          creatorName: CORPORATE_PIPELINE_DESKS.teamManagerName,
          creatorRole: 'TEAM_MANAGER',
          when: d0,
          stage: '05_SUBMIT',
          leadChannel: 'Website',
          community: 'Dubai Creek Harbour',
          project: 'Creek Palace Residence',
          value: 3_450_000,
          loan: 2_760_000,
          banks: ['Emirates NBD', 'ADIB', 'FAB'],
          main: {
            fullName: 'Karim Al-Hashimi',
            workEmail: 'karim.hashimi@dpworld.com',
            personalEmail: 'karim.h@icloud.com',
            phone: '+971 50 612 7781',
            nationality: 'UAE Expat (Jordan)',
            emiratesId: '784-1987-5521908-1',
            passportNo: 'JOR8812405',
            ageYears: 39,
            residency: 'expat_resident',
            employmentType: 'salaried',
            employerOrCompanyName: 'DP World PJSC',
            designationOrActivity: 'Director Commercial Operations',
            companySharePct: 0,
            monthlyIncomeAed: 54_000,
            annualTurnover12mAed: 0,
            industryMarginPct: 0,
            existingEmisAed: 2_200,
            creditCardLimitsAed: 35_000,
            lengthOfServiceOrBusinessYears: 6,
          },
          co: {
            fullName: 'Layla Al-Hashimi',
            relationshipToMain: 'Spouse',
            workEmail: 'layla.hashimi@etisalat.ae',
            personalEmail: 'layla.h@icloud.com',
            phone: '+971 50 612 7782',
            nationality: 'UAE Expat (Jordan)',
            emiratesId: '784-1990-3321904-2',
            passportNo: 'JOR8812406',
            ageYears: 35,
            residency: 'expat_resident',
            employmentType: 'salaried',
            employerOrCompanyName: 'e& (Etisalat UAE)',
            designationOrActivity: 'Principal Product Manager',
            companySharePct: 0,
            monthlyIncomeAed: 32_000,
            annualTurnover12mAed: 0,
            industryMarginPct: 0,
            existingEmisAed: 0,
            creditCardLimitsAed: 20_000,
            lengthOfServiceOrBusinessYears: 5,
          },
        }),
      );

      const outboundSubj = formatBankMailSubject(seed.refId, 'Emirates NBD', seed.mainApplicant.fullName);
      const outboundBody = `Dear Emirates NBD Mortgage Desk,\n\nPlease find attached the Bank Login Application under permanent Case Reference ${seed.refId} for ${seed.mainApplicant.fullName} & ${seed.coBorrower?.fullName} (DP World PJSC / e& UAE).\n\nRequested Loan: AED 2,760,000 (80% LTV on AED 3,450,000 Creek Palace Residence).\nAttached: Signed Corporate Information Sheet (${seed.refId}) + verified KYC, salary credits & 6-month bank statements.\n\nBest regards,\nElton Frank — Operations Manager\nBetterway Mortgages LLC, Dubai`;
      const outboundAnalysis = analyzeBankMailMessage({
        direction: 'OUTBOUND_TO_BANK',
        bankName: 'Emirates NBD',
        caseRefId: seed.refId,
        clientName: seed.mainApplicant.fullName,
        subject: outboundSubj,
        body: outboundBody,
        loanAmountAed: 2_760_000,
        attachmentsCount: 7,
        isInitialSubmission: true,
      });

      const inboundSubj = `Re: ${outboundSubj}`;
      const inboundBody = `Dear Elton,\n\nThank you for submitting application ${seed.refId} for Karim Al-Hashimi. Initial credit review is positive, however before Pre-Approval sign-off please provide:\n1. Updated Salary Certificate addressed to Emirates NBD dated within 30 days.\n2. Updated AECB Credit Bureau Report reflecting current credit card limits.\n\nRegards,\nEmirates NBD Mortgage Credit Underwriting`;
      const inboundAnalysis = analyzeBankMailMessage({
        direction: 'INBOUND_FROM_BANK',
        bankName: 'Emirates NBD',
        caseRefId: seed.refId,
        clientName: seed.mainApplicant.fullName,
        subject: inboundSubj,
        body: inboundBody,
        loanAmountAed: 2_760_000,
      });

      const blId = 'bl-seed-4105';
      const mailOutId = 'mail-seed-4105-out';
      const mailInId = 'mail-seed-4105-in';
      const outTime = new Date(Date.now() - 4 * 3_600_000).toISOString();
      const inTime = new Date(Date.now() - 1 * 3_600_000).toISOString();

      seed.corporateStage = 'BANK_REVERT_DOCS_REQUESTED';
      seed.informationSheet = {
        ...seed.informationSheet!,
        signedByClient: true,
        informationSheetReady: true,
        reviewedByOps: true,
        reviewedByName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
        reviewedAt: outTime,
        opsReviewNotes: 'CBUAE DBR verified under 50%, Information Sheet cleared and emailed to Emirates NBD.',
      };
      seed.opsHandoff = {
        ...seed.opsHandoff!,
        status: 'BANK_REVERT_ACTION_REQUIRED',
        unreadByOps: true,
        opsReviewStatus: 'APPROVED',
        opsReviewRemarks: 'Bank Login emailed to Emirates NBD under BW-REF-2026-4105; bank reverted requesting 2 docs.',
        teamManagerUpdateNote: 'DP World & e& UAE joint salaried pack verified — ready for ENBD.',
      };
      seed.bankLogins = [
        {
          id: blId,
          caseRefId: seed.refId,
          bankName: 'Emirates NBD',
          bankRmName: 'ENBD Priority Mortgage Desk',
          bankEmail: 'mortgages@emiratesnbd.com',
          productType: '3-Year Fixed 3.99% STL',
          ratePct: 3.99,
          loanAmountAed: 2_760_000,
          bankPortalRef: 'ENBD-2026-4105',
          informationSheetAttached: true,
          documentsSnapshotCount: 6,
          appliedViaMailId: mailOutId,
          appliedByUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
          appliedByName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
          appliedAt: outTime,
          status: 'Bank Revert — Docs Requested',
          notes: 'Submitted via platform mail with Information Sheet; bank requested updated Salary Cert & AECB.',
        },
      ];
      seed.bankMailThread = [
        {
          id: mailInId,
          caseLoginId: seed.id,
          caseRefId: seed.refId,
          bankLoginId: blId,
          bankName: 'Emirates NBD',
          direction: 'INBOUND_FROM_BANK',
          fromName: 'Emirates NBD Credit Underwriting',
          fromEmail: 'mortgages@emiratesnbd.com',
          toEmail: CORPORATE_PIPELINE_DESKS.operationsManagerEmail,
          ccEmails: [CORPORATE_PIPELINE_DESKS.teamManagerEmail],
          subject: inboundSubj,
          body: inboundBody,
          attachments: [],
          deliveryMode: 'PLATFORM_MAILBOX',
          sentAt: inTime,
          analysis: inboundAnalysis,
        },
        {
          id: mailOutId,
          caseLoginId: seed.id,
          caseRefId: seed.refId,
          bankLoginId: blId,
          bankName: 'Emirates NBD',
          direction: 'OUTBOUND_TO_BANK',
          fromName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
          fromEmail: CORPORATE_PIPELINE_DESKS.operationsManagerEmail,
          toEmail: 'mortgages@emiratesnbd.com',
          ccEmails: [CORPORATE_PIPELINE_DESKS.teamManagerEmail],
          subject: outboundSubj,
          body: outboundBody,
          attachments: [
            { name: `Corporate-Information-Sheet-${seed.refId}.pdf`, kind: 'INFORMATION_SHEET' },
            { name: 'main_applicant_kyc_pack.pdf', kind: 'CASE_DOCUMENT' },
            { name: '6m_bank_statements.pdf', kind: 'CASE_DOCUMENT' },
          ],
          deliveryMode: 'PLATFORM_MAILBOX',
          sentByUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
          sentByName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
          sentAt: outTime,
          analysis: outboundAnalysis,
        },
      ];
      seed.bankAdditionalDocRequests = inboundAnalysis.requestedDocuments.map((docName, idx) => ({
        id: `breq-seed-4105-${idx + 1}`,
        bankLoginId: blId,
        bankName: 'Emirates NBD',
        mailMessageId: mailInId,
        docName,
        requestedAt: inTime,
        status: 'PENDING',
      }));
      seed.handoffAlerts = [
        createHandoffAlert({
          record: seed,
          eventType: 'OWNER_BRIEFING_ISSUED',
          fromUserId: 'bank:emirates-nbd',
          fromUserName: 'Platform Mail Intelligence',
          toUserId: 'OWNERS',
          toUserName: 'Owners (Warda Kapadia & Shabib Siraj)',
          audience: 'OWNERS',
          severity: 'warning',
          title: inboundAnalysis.ownerBriefingHeadline,
          summary: inboundAnalysis.ownerBriefingSummary,
          latestChange: `Bank requested: ${inboundAnalysis.requestedDocuments.join(', ')}`,
          createdAt: inTime,
        }),
        createHandoffAlert({
          record: seed,
          eventType: 'BANK_REVERT_RECEIVED',
          fromUserId: 'bank:emirates-nbd',
          fromUserName: 'Emirates NBD Credit Underwriting',
          toUserId: CORPORATE_PIPELINE_DESKS.teamManagerUserId,
          toUserName: CORPORATE_PIPELINE_DESKS.teamManagerName,
          audience: 'TEAM_MANAGER',
          severity: 'warning',
          title: `Bank Revert (${seed.refId}) · Collect ${inboundAnalysis.requestedDocuments.length} Additional Doc(s)`,
          summary: inboundAnalysis.ownerBriefingSummary,
          latestChange: `Emirates NBD requested: ${inboundAnalysis.requestedDocuments.join(', ')}`,
          createdAt: inTime,
        }),
        createHandoffAlert({
          record: seed,
          eventType: 'CASE_LOGIN_OPENED',
          fromUserId: CORPORATE_PIPELINE_DESKS.teamManagerUserId,
          fromUserName: CORPORATE_PIPELINE_DESKS.teamManagerName,
          toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
          toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
          audience: 'OPS_TEAM',
          severity: 'info',
          title: `Case Login Opened · ${seed.refId} (${seed.mainApplicant.fullName})`,
          summary: `Team Manager opened Case Login ${seed.refId} and alerted Operations Manager (Elton Frank) with full case dossier & Information Sheet.`,
          latestChange: 'Case Login opened and alerted to Operations Manager.',
          createdAt: outTime,
        }),
      ];
      seed.bankConversationIntel = summarizeCaseBankConversation(seed);
      return seed;
    })(),
  ].map(hydrateCorporatePipeline);
}

// Local fallback store (for offline dev / Vitest when Supabase is not provisioned)
let memoryCache: CaseLoginRecord[] | null = null;

function readLocalStore(): CaseLoginRecord[] {
  if (memoryCache) return memoryCache;
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        memoryCache = (parsed as CaseLoginRecord[]).map(hydrateCorporatePipeline);
        return memoryCache;
      }
    }
  } catch {
    /* fall through */
  }
  if (process.env.VITEST === 'true') {
    memoryCache = buildSeedCaseLogins();
    persistLocalStore(memoryCache);
    return memoryCache;
  }
  memoryCache = [];
  return memoryCache;
}

function persistLocalStore(records: CaseLoginRecord[]): void {
  memoryCache = records;
  try {
    fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    /* ignore read-only tmp */
  }
}

export function resetCaseLoginsLocalStoreForTest(): void {
  memoryCache = buildSeedCaseLogins();
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) fs.unlinkSync(LOCAL_STORE_PATH);
  } catch {
    /* ignore */
  }
}

async function readAllCaseLoginsRaw(): Promise<CaseLoginRecord[]> {
  if (isSupabaseConfigured()) {
    try {
      const map = await listSettings<CaseLoginRecord>(SETTING_PREFIX);
      const rows = Object.values(map)
        .filter((r) => Boolean(r && r.id && r.refId))
        .map(hydrateCorporatePipeline);
      return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    } catch (err) {
      // Never show or save over local stand-in data on the live server: report the database error instead.
      if (process.env.NODE_ENV === 'production') throw err;
      return readLocalStore();
    }
  }
  return [...readLocalStore()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function readCaseLoginByIdRaw(id: string): Promise<CaseLoginRecord | null> {
  if (isSupabaseConfigured()) {
    try {
      const row = await readSetting<CaseLoginRecord | null>(`${SETTING_PREFIX}${id}`, null);
      return row ? hydrateCorporatePipeline(row) : null;
    } catch (err) {
      // Never show or save over local stand-in data on the live server: report the database error instead.
      if (process.env.NODE_ENV === 'production') throw err;
      /* fallback in offline dev only */
    }
  }
  const hit = readLocalStore().find((r) => r.id === id) ?? null;
  return hit ? hydrateCorporatePipeline(hit) : null;
}

async function writeCaseLoginRaw(record: CaseLoginRecord, updatedBy: string): Promise<void> {
  const hydrated = hydrateCorporatePipeline(record);
  if (isSupabaseConfigured()) {
    await writeSetting(`${SETTING_PREFIX}${hydrated.id}`, hydrated, updatedBy);
    return;
  }
  const all = readLocalStore();
  const idx = all.findIndex((r) => r.id === hydrated.id);
  const next = idx >= 0 ? all.map((r, i) => (i === idx ? hydrated : r)) : [hydrated, ...all];
  persistLocalStore(next);
}

/**
 * CORPORATE PIPELINE VISIBILITY & ISOLATION POLICY:
 * - Owners (Warda Kapadia & Shabib Siraj): full visibility across ALL cases, mail threads & briefings.
 * - Operations Manager (Elton Frank) & Coordinator / Office Admin Desk: full access to review alerted Case Logins,
 *   verify Information Sheets, and handle Bank Login emails & bank reverts.
 * - Team Manager (Daniel Xavier): manages own/handled customer cases & document handoffs.
 * - Advisors (Asif Khan, Reshma): STRICT CREATOR-ONLY ISOLATION (can ONLY view/edit Case Logins they created).
 */
export function canUserViewCaseLogin(user: SessionUser, record: CaseLoginRecord): boolean {
  if (user.role === 'OWNER') return true;
  if (isOperationsTeamReviewer(user)) return true;
  if (isTeamManagerUser(user) && record.teamManagerUserId === user.id) return true;
  return record.createdByUserId === user.id;
}

export function canUserEditCaseLogin(user: SessionUser, record: CaseLoginRecord): boolean {
  if (user.role === 'OWNER') return true;
  if (isOperationsTeamReviewer(user)) return true;
  if (isTeamManagerUser(user) && record.teamManagerUserId === user.id) return true;
  return record.createdByUserId === user.id;
}

/** Strips password hashes before sending Case Login records to staff UI. */
export function sanitizeCaseLoginForStaff(record: CaseLoginRecord): Omit<CaseLoginRecord, 'clientPortal'> & {
  clientPortal: {
    refId: string;
    activated: boolean;
    activatedAt?: string;
    lastLoginAt?: string;
    portalUrl: string;
    tempPasswordPreview?: string;
  };
} {
  return {
    ...record,
    clientPortal: {
      refId: record.clientPortal?.refId || record.refId,
      activated: Boolean(record.clientPortal?.activated),
      activatedAt: record.clientPortal?.activatedAt,
      lastLoginAt: record.clientPortal?.lastLoginAt,
      portalUrl: '/portal',
      // Only show temp password to staff until the client completes signup & sets permanent password.
      tempPasswordPreview: record.clientPortal?.activated ? undefined : record.clientPortal?.tempPasswordIssuedOnce,
    },
  };
}

export async function listCaseLoginsForUser(user: SessionUser): Promise<CaseLoginRecord[]> {
  const all = await readAllCaseLoginsRaw();
  return all.filter((r) => canUserViewCaseLogin(user, r));
}

/**
 * The minimum a referring partner may see about each case they introduced: reference, client first name, stage and dates.
 * No documents, income, bank, loan or rate details leave this function.
 */
export async function listPartnerReferralCases(partnerCode: string): Promise<
  Array<{ refId: string; sourceLeadId?: string; clientFirstName: string; pipelineStage: StageCode; createdAt: string; updatedAt: string }>
> {
  const code = String(partnerCode || '').trim().toUpperCase();
  if (!code) return [];
  const all = await readAllCaseLoginsRaw();
  return all
    .filter((r) => (r.partnerRef || '').toUpperCase() === code)
    .map((r) => ({
      refId: r.refId,
      sourceLeadId: r.sourceLeadId,
      clientFirstName: String(r.mainApplicant?.fullName || '').trim().split(/\s+/)[0] || 'Client',
      pipelineStage: r.pipelineStage,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
}

export async function listAllCaseLoginsSummaryForBoard(): Promise<
  Array<{
    id: string;
    refId: string;
    createdByUserId: string;
    pipelineStage: StageCode;
    createdDateDubai: string;
    updatedAt: string;
    requestedLoanAed: number;
    allDeclined: boolean;
  }>
> {
  const all = await readAllCaseLoginsRaw();
  return all.map((r) => {
    const bl = r.bankLogins ?? [];
    const allDeclined = bl.length > 0 && bl.every((b) => b.status === 'Declined');
    return {
      id: r.id,
      refId: r.refId,
      createdByUserId: r.createdByUserId,
      pipelineStage: r.pipelineStage,
      createdDateDubai: r.createdDateDubai,
      updatedAt: r.updatedAt,
      requestedLoanAed: Number(r.propertyDetails?.requestedLoanAed || 0),
      allDeclined,
    };
  });
}

export async function getCaseLoginForUser(user: SessionUser, id: string): Promise<CaseLoginRecord | null> {
  const rec = await readCaseLoginByIdRaw(id);
  if (!rec) return null;
  if (!canUserViewCaseLogin(user, rec)) {
    throw new Error('FORBIDDEN: Only the Case Login creator or Owners can access this client file.');
  }
  return rec;
}

function sanitizeApplicant(raw: Partial<ApplicantProfile>, label: string): ApplicantProfile {
  const fullName = clampString(raw?.fullName, 140);
  const workEmail = clampString(raw?.workEmail, 160).toLowerCase();
  const phone = clampString(raw?.phone, 40);
  if (!fullName) throw new Error(`BAD_REQUEST: ${label} full name is required.`);
  if (!workEmail || !EMAIL_RE.test(workEmail)) {
    throw new Error(`BAD_REQUEST: ${label} official Work Email is mandatory and must be a valid email address.`);
  }
  if (!phone) throw new Error(`BAD_REQUEST: ${label} phone number is required.`);

  return {
    fullName,
    workEmail,
    personalEmail: clampString(raw?.personalEmail, 160).toLowerCase(),
    phone,
    nationality: clampString(raw?.nationality, 80) || 'UAE Expat',
    emiratesId: clampString(raw?.emiratesId, 40),
    passportNo: clampString(raw?.passportNo, 40),
    ageYears: parseFiniteNumber(raw?.ageYears, { fallback: 35, min: 21, max: 75 }),
    residency:
      raw?.residency === 'uae_national' || raw?.residency === 'non_resident' ? raw.residency : 'expat_resident',
    employmentType:
      raw?.employmentType === 'self_employed_full' ||
      raw?.employmentType === 'self_employed_low_doc' ||
      raw?.employmentType === 'non_resident' ||
      raw?.employmentType === 'non_resident_salaried' ||
      raw?.employmentType === 'non_resident_self_employed'
        ? raw.employmentType
        : 'salaried',
    selfEmployedMethod:
      raw?.selfEmployedMethod === 'audited_net_profit' || raw?.selfEmployedMethod === 'bank_credits_low_doc'
        ? raw.selfEmployedMethod
        : 'turnover_12m',
    employerOrCompanyName: clampString(raw?.employerOrCompanyName, 160),
    designationOrActivity: clampString(raw?.designationOrActivity, 140),
    companySharePct: parseFiniteNumber(raw?.companySharePct, { fallback: 0, min: 0, max: 100 }),
    monthlyIncomeAed: parseFiniteNumber(raw?.monthlyIncomeAed, { fallback: 0, min: 0, max: 50_000_000 }),
    annualTurnover12mAed: parseFiniteNumber(raw?.annualTurnover12mAed, { fallback: 0, min: 0, max: 5_000_000_000 }),
    industryMarginPct: parseFiniteNumber(raw?.industryMarginPct, { fallback: 12, min: 0, max: 60 }),
    existingEmisAed: parseFiniteNumber(raw?.existingEmisAed, { fallback: 0, min: 0, max: 10_000_000 }),
    creditCardLimitsAed: parseFiniteNumber(raw?.creditCardLimitsAed, { fallback: 0, min: 0, max: 50_000_000 }),
    lengthOfServiceOrBusinessYears: parseFiniteNumber(raw?.lengthOfServiceOrBusinessYears, {
      fallback: 2,
      min: 0,
      max: 60,
    }),
  };
}

async function createCaseLoginUnlocked(
  actor: SessionUser,
  input: CreateCaseLoginInput,
): Promise<{
  record: CaseLoginRecord;
  clientPortalProvisioned: { refId: string; tempPassword: string; portalUrl: string };
}> {
  if (!input?.mainApplicant) {
    throw new Error('BAD_REQUEST: Main Applicant details are required.');
  }

  const mainApplicant = sanitizeApplicant(input.mainApplicant, 'Main Applicant');

  // Co-Borrower is OPTIONAL and can be neglected / omitted for single-applicant Case Logins
  const rawCo = input.coBorrower;
  const coRequested =
    input.hasCoBorrower !== false &&
    Boolean(
      rawCo &&
        (String(rawCo.fullName || '').trim() ||
          String(rawCo.workEmail || '').trim() ||
          String(rawCo.phone || '').replace(/^\+971\s*50\s*$/, '').trim()),
    );

  let coBorrower: CoBorrowerProfile | null = null;
  if (coRequested && rawCo) {
    const coBase = sanitizeApplicant(rawCo, 'Co-Borrower');
    const validRels = new Set(['Spouse', 'Business Partner', 'Parent', 'Sibling', 'Child', 'Co-Investor']);
    const relationshipToMain = (
      validRels.has(String(rawCo.relationshipToMain))
        ? rawCo.relationshipToMain
        : 'Spouse'
    ) as CoBorrowerProfile['relationshipToMain'];
    coBorrower = { ...coBase, relationshipToMain };
  }

  const existing = await readAllCaseLoginsRaw();
  const existingRefs = new Set(existing.map((r) => r.refId.toUpperCase()));
  const cleanedPreferred = clampString(input.preferredRefId ?? '', 40)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (cleanedPreferred && existingRefs.has(cleanedPreferred)) {
    throw new Error(`CONFLICT: A Case Login already exists for permanent Reference ID ${cleanedPreferred}.`);
  }
  const cleanSourceLeadId = input.sourceLeadId ? clampString(input.sourceLeadId, 80) : undefined;
  if (cleanSourceLeadId) {
    const dupLead = existing.find((r) => r.sourceLeadId && r.sourceLeadId === cleanSourceLeadId);
    if (dupLead) {
      throw new Error(`CONFLICT: Lead ${cleanSourceLeadId} is already linked to Case Login ${dupLead.refId}.`);
    }
  }
  const refId =
    cleanedPreferred && cleanedPreferred.length >= 6
      ? cleanedPreferred
      : generateRefId(existingRefs);
  const tempPassword = generateTempPassword();
  const id = `lgn-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date();
  const nowIso = now.toISOString();
  const createdDateDubai = dubaiDateString(now);

  const propVal = parseFiniteNumber(input.propertyDetails?.propertyValueAed, { fallback: 2_500_000, min: 100_000, max: 500_000_000 });
  const reqLoan = parseFiniteNumber(input.propertyDetails?.requestedLoanAed, {
    fallback: Math.round(propVal * 0.8),
    min: 0,
    max: propVal,
  });
  const stage: StageCode =
    input.pipelineStage && VALID_STAGES.has(input.pipelineStage) ? input.pipelineStage : '04_COLLECT_PAPERS';

  const documents = buildDocumentsForLogin(id, mainApplicant.employmentType, coBorrower?.employmentType ?? null);
  const partyLabel = coBorrower
    ? `${mainApplicant.fullName} + Co-Borrower ${coBorrower.fullName}`
    : `${mainApplicant.fullName} (Single Applicant)`;

  const record: CaseLoginRecord = {
    id,
    refId,
    createdByUserId: actor.id,
    createdByName: actor.name,
    createdByRole: actor.role,
    createdDateDubai,
    createdAt: nowIso,
    updatedAt: nowIso,
    sourceLeadId: input.sourceLeadId ? clampString(input.sourceLeadId, 80) : undefined,
    leadChannel: clampString(input.leadChannel, 60) || 'Direct Advisory',
    partnerRef: clampString(input.partnerRef ?? '', 20).toUpperCase().replace(/[^A-Z0-9-]/g, '') || undefined,
    onlineConsent: input.onlineConsent,
    lifecycleStage: 'CLIENT_CASE_LOGIN',
    pipelineStage: stage,
    stageHistory: [
      {
        stage,
        updatedAt: nowIso,
        updatedBy: actor.name,
        note: `Case Login ${refId} opened for ${partyLabel}; Client Portal credentials provisioned.`,
      },
    ],
    propertyDetails: {
      emirate: clampString(input.propertyDetails?.emirate, 60) || 'Dubai',
      community: clampString(input.propertyDetails?.community, 120) || 'Dubai Hills Estate',
      projectOrBuilding: clampString(input.propertyDetails?.projectOrBuilding, 140),
      propertyType: input.propertyDetails?.propertyType || 'Apartment',
      transactionType: input.propertyDetails?.transactionType || 'Resale Purchase (Secondary)',
      isFirstHome: input.propertyDetails?.isFirstHome !== false,
      isOffPlan: Boolean(input.propertyDetails?.isOffPlan),
      propertyValueAed: propVal,
      requestedLoanAed: reqLoan,
      ltvPct: propVal > 0 ? Math.round((reqLoan / propVal) * 100) : 0,
      tenureYears: parseFiniteNumber(input.propertyDetails?.tenureYears, { fallback: 25, min: 1, max: 25 }),
      preferredBanks: Array.isArray(input.propertyDetails?.preferredBanks)
        ? input.propertyDetails.preferredBanks.map((b) => clampString(b, 80)).filter(Boolean).slice(0, 5)
        : ['Emirates NBD', 'ADIB', 'Mashreq Bank'],
    },
    mainApplicant,
    coBorrower,
    documents,
    clientPortal: {
      refId,
      activated: false,
      // Only the hash is kept; the readable password is returned once to the staff member who created the login.
      tempPasswordHash: hashPassword(tempPassword),
    },
    notes: [
      {
        id: `${id}-note-init`,
        authorType: 'staff',
        authorName: actor.name,
        message:
          clampString(input.initialNote, 1200) ||
          (coBorrower
            ? `Case Login ${refId} created. Main Applicant (${mainApplicant.fullName}) and Co-Borrower (${coBorrower.fullName}) can now activate the Client Portal using this Reference ID and temporary password.`
            : `Case Login ${refId} created for ${mainApplicant.fullName} (Single Applicant). Activate the Client Portal using this Reference ID and temporary password.`),
        createdAt: nowIso,
      },
    ],
    teamManagerUserId: actor.id,
    teamManagerName: actor.name,
    operationsManagerId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
    operationsManagerName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
    corporateStage: 'CASE_LOGIN_OPENED',
    bankLogins: [],
    bankMailThread: [],
    bankAdditionalDocRequests: [],
    handoffAlerts: [],
  };

  // Auto-generate Corporate Information Sheet & immediately alert Operations Manager (Elton Frank) with full Case ID details
  const infoSheet = buildInformationSheet(record, input.informationSheet);
  const docStats = summarizeDocuments(record.documents);
  record.informationSheet = infoSheet;
  record.opsHandoff = {
    status: 'ALERTED_TO_OPS',
    lastAlertedAt: nowIso,
    lastAlertedBy: actor.name,
    alertCount: 1,
    unreadByOps: true,
    latestDocumentSummary: docStats.summary,
    missingMandatoryDocs: docStats.missingMandatoryDocs,
    teamManagerUpdateNote: clampString(input.teamManagerUpdateNote, 600) || undefined,
    opsReviewStatus: 'PENDING',
  };

  const openAlert = createHandoffAlert({
    record,
    eventType: 'CASE_LOGIN_OPENED',
    fromUserId: actor.id,
    fromUserName: actor.name,
    toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
    toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
    audience: 'OPS_TEAM',
    severity: 'info',
    title: `New Case Login ${refId} · ${mainApplicant.fullName} (AED ${reqLoan.toLocaleString('en-US')})`,
    summary: `${actor.name} opened Case Login ${refId} for ${partyLabel} · ${record.propertyDetails.community} · Loan AED ${reqLoan.toLocaleString('en-US')} (${record.propertyDetails.ltvPct}% LTV · DBR ${infoSheet.cbuaeMetrics.stressedDbrPct}%). Target Banks: ${record.propertyDetails.preferredBanks.join(', ')}. Docs: ${docStats.summary}. Information Sheet ready.${
      input.teamManagerUpdateNote ? ` Note: ${clampString(input.teamManagerUpdateNote, 240)}` : ''
    }`,
    latestChange: `Case Login ${refId} opened by ${actor.name} and alerted with full dossier + Information Sheet.`,
    createdAt: nowIso,
  });
  record.handoffAlerts = [openAlert];
  record.bankConversationIntel = summarizeCaseBankConversation(record);

  await writeCaseLoginRaw(record, actor.id);
  await pushSupabaseNotificationBestEffort({
    recipientUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
    severity: 'info',
    title: openAlert.title,
    body: openAlert.summary,
    href: `/os/coordinator?caseId=${encodeURIComponent(record.id)}`,
  });

  // If this Case Login carries a Lead's permanent Ref #, automatically sync the Lead status to "Logged In"
  if (cleanedPreferred) {
    await markLeadCaseLoggedIn(refId, actor).catch(() => null);
  }
  return {
    record,
    clientPortalProvisioned: {
      refId,
      tempPassword,
      portalUrl: '/portal',
    },
  };
}

export async function createCaseLogin(
  actor: SessionUser,
  input: CreateCaseLoginInput,
): Promise<{
  record: CaseLoginRecord;
  clientPortalProvisioned: { refId: string; tempPassword: string; portalUrl: string };
}> {
  return withSharedLock('case_login_create', () => createCaseLoginUnlocked(actor, input));
}

async function applyInboundBankRevertInternal(
  rec: CaseLoginRecord,
  revert: NonNullable<UpdateCaseLoginStaffPatch['recordBankRevertMail']>,
  actorId: string,
): Promise<{ record: CaseLoginRecord; deduplicated: boolean }> {
  const nowIso = new Date().toISOString();
  const body = clampString(revert.body, 6000);
  if (!body) throw new Error('BAD_REQUEST: Bank revert email body is required.');

  const clonedBankLogins = (rec.bankLogins ?? []).map((b) => ({ ...b }));
  const matched = matchBankLoginForEmail({
    bankLogins: clonedBankLogins,
    bankLoginId: revert.bankLoginId,
    bankName: clampString(revert.bankName, 100) || undefined,
    fromEmail: clampString(revert.fromEmail, 160).toLowerCase() || undefined,
    subject: revert.subject,
    body,
  });
  const matchedBl = matched.bankLogin;
  const bankName = matched.bankName;
  const fromEmail =
    clampString(revert.fromEmail, 160).toLowerCase() || matchedBl?.bankEmail || resolveDefaultBankEmail(bankName);
  const fromName = clampString(revert.fromName, 120) || `${bankName} Mortgage Underwriting`;
  const subject = formatBankMailSubject(rec.refId, bankName, rec.mainApplicant.fullName, revert.subject);
  const externalMessageId = clampString(revert.externalMessageId, 200) || undefined;

  const existingThread = rec.bankMailThread ?? [];
  const normBody = body.trim();
  const normSubj = subject.trim().toLowerCase();
  const normRawSubj = String(revert.subject || '').trim().toLowerCase();
  const nowMs = Date.parse(nowIso);
  const duplicateMsg = existingThread.find((m) => {
    if (m.direction !== 'INBOUND_FROM_BANK') return false;
    if (externalMessageId && m.externalMessageId && m.externalMessageId === externalMessageId) return true;
    const sentMs = Date.parse(m.sentAt || '');
    const withinWindow = Number.isFinite(sentMs) && Math.abs(nowMs - sentMs) <= 10 * 60 * 1000;
    if (!withinWindow) return false;
    const sameSender = String(m.fromEmail || '').toLowerCase() === fromEmail;
    const msgSubj = String(m.subject || '').trim().toLowerCase();
    const sameSubject = msgSubj === normSubj || (normRawSubj && msgSubj.includes(normRawSubj));
    return sameSender && sameSubject && String(m.body || '').trim() === normBody;
  });
  if (duplicateMsg) {
    return { record: rec, deduplicated: true };
  }

  const next: CaseLoginRecord = {
    ...rec,
    updatedAt: nowIso,
    stageHistory: [...rec.stageHistory],
    documents: rec.documents.map((d) => ({ ...d })),
    notes: [...rec.notes],
    bankLogins: clonedBankLogins,
    bankMailThread: [...existingThread],
    bankAdditionalDocRequests: [...(rec.bankAdditionalDocRequests ?? [])],
    handoffAlerts: [...(rec.handoffAlerts ?? [])],
  };

  const analysis = analyzeBankMailMessage({
    direction: 'INBOUND_FROM_BANK',
    bankName,
    caseRefId: next.refId,
    clientName: next.mainApplicant.fullName,
    subject,
    body,
    loanAmountAed: matchedBl?.loanAmountAed ?? next.propertyDetails.requestedLoanAed,
    attachmentsCount: revert.attachments?.length ?? 0,
  });

  const mailMsgId = `mail-${crypto.randomUUID().slice(0, 10)}`;
  const mailAttachments: BankMailAttachment[] = (revert.attachments ?? [])
    .map((n) => clampString(n, 160))
    .filter(Boolean)
    .map((name) => ({ name, kind: 'BANK_ATTACHMENT' }));

  const inboundMsg: BankMailMessage = {
    id: mailMsgId,
    caseLoginId: next.id,
    caseRefId: next.refId,
    bankLoginId: matchedBl?.id,
    bankName,
    direction: 'INBOUND_FROM_BANK',
    fromName,
    fromEmail,
    toEmail: CORPORATE_PIPELINE_DESKS.operationsManagerEmail,
    ccEmails: [CORPORATE_PIPELINE_DESKS.teamManagerEmail],
    subject,
    body,
    attachments: mailAttachments,
    deliveryMode: revert.deliveryMode ?? 'PLATFORM_MAILBOX',
    externalMessageId,
    sentAt: nowIso,
    analysis,
  };
  next.bankMailThread!.unshift(inboundMsg);

  // Auto-create trackable additional doc requests extracted by the analyzer
  if (analysis.requestedDocuments.length > 0) {
    const targetBankCanon = canonicalBankKey(bankName);
    const existingOpen = new Set(
      next.bankAdditionalDocRequests!
        .filter((r) => {
          if (r.status === 'SENT_TO_BANK') return false;
          if (matchedBl && r.bankLoginId) return r.bankLoginId === matchedBl.id;
          return canonicalBankKey(r.bankName) === targetBankCanon;
        })
        .map((r) => r.docName.toLowerCase()),
    );
    for (const docName of analysis.requestedDocuments) {
      if (!existingOpen.has(docName.toLowerCase())) {
        next.bankAdditionalDocRequests!.unshift({
          id: `breq-${crypto.randomUUID().slice(0, 10)}`,
          bankLoginId: matchedBl?.id,
          bankName,
          mailMessageId: mailMsgId,
          docName,
          requestedAt: nowIso,
          status: 'PENDING',
        });
      }
    }
  }

  // Auto-sync matched BankLoginApplication status + aggregate corporateStage + monotonic pipelineStage
  if (matchedBl) {
    const approvedMilestone =
      matchedBl.status === 'Pre-Approved' ||
      matchedBl.status === 'Valuation' ||
      matchedBl.status === 'FOL Issued' ||
      matchedBl.status === 'Disbursed';
    if (analysis.intent === 'ADDITIONAL_DOCS_REQUESTED') {
      if (!approvedMilestone) matchedBl.status = 'Bank Revert — Docs Requested';
    } else if (analysis.intent === 'PRE_APPROVAL_ISSUED') {
      if (!['Valuation', 'FOL Issued', 'Disbursed'].includes(matchedBl.status)) matchedBl.status = 'Pre-Approved';
    } else if (analysis.intent === 'VALUATION_SCHEDULED') {
      if (!['FOL Issued', 'Disbursed'].includes(matchedBl.status)) matchedBl.status = 'Valuation';
    } else if (analysis.intent === 'FOL_ISSUED') {
      if (matchedBl.status !== 'Disbursed') matchedBl.status = 'FOL Issued';
    } else if (analysis.intent === 'DISBURSAL_CONFIRMED') {
      matchedBl.status = 'Disbursed';
    } else if (analysis.intent === 'DECLINED_OR_RISK') {
      matchedBl.status = 'Declined';
    }
  }

  if (next.bankLogins!.length > 0) {
    next.corporateStage = deriveCorporateStageFromBanks(next);
  } else if (analysis.intent === 'ADDITIONAL_DOCS_REQUESTED' || analysis.intent === 'CLARIFICATION_QUERY') {
    next.corporateStage = 'BANK_REVERT_DOCS_REQUESTED';
  } else if (
    analysis.intent === 'PRE_APPROVAL_ISSUED' ||
    analysis.intent === 'VALUATION_SCHEDULED' ||
    analysis.intent === 'FOL_ISSUED' ||
    analysis.intent === 'DISBURSAL_CONFIRMED'
  ) {
    next.corporateStage = 'BANK_APPROVED_STAGE';
  }

  const stageFromIntent: Partial<Record<typeof analysis.intent, StageCode>> = {
    PRE_APPROVAL_ISSUED: '06_PRE_APPROVAL',
    VALUATION_SCHEDULED: '07_VALUATION',
    FOL_ISSUED: '08_FOL',
    DISBURSAL_CONFIRMED: '10_DISBURSAL',
  };
  advancePipelineStageMonotonic(
    next,
    stageFromIntent[analysis.intent],
    `${bankName} (Mail Analysis)`,
    analysis.ownerBriefingHeadline,
    nowIso,
  );

  const docStats = summarizeDocuments(next.documents);
  next.opsHandoff = {
    ...(next.opsHandoff ?? {
      status: 'BANK_REVERT_ACTION_REQUIRED',
      alertCount: 0,
      unreadByOps: true,
      latestDocumentSummary: docStats.summary,
      missingMandatoryDocs: docStats.missingMandatoryDocs,
      opsReviewStatus: 'APPROVED',
    }),
    status:
      next.bankLogins!.length > 0
        ? deriveOpsHandoffStatusFromBanks(next)
        : analysis.intent === 'ADDITIONAL_DOCS_REQUESTED' ||
            analysis.intent === 'CLARIFICATION_QUERY' ||
            analysis.intent === 'DECLINED_OR_RISK'
          ? 'BANK_REVERT_ACTION_REQUIRED'
          : 'BANK_LOGGED_IN',
    lastAlertedAt: nowIso,
    lastAlertedBy: fromName,
    alertCount: (next.opsHandoff?.alertCount ?? 0) + 1,
    unreadByOps: true,
    latestDocumentSummary: docStats.summary,
    missingMandatoryDocs: docStats.missingMandatoryDocs,
  };

  // 1. Alert Operations Manager (Elton Frank)
  const opsAlert = createHandoffAlert({
    record: next,
    eventType: 'BANK_REVERT_RECEIVED',
    fromUserId: `bank:${bankName.toLowerCase().replace(/\s+/g, '-')}`,
    fromUserName: fromName,
    toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
    toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
    audience: 'OPS_TEAM',
    severity: analysis.sentiment === 'RISK' || analysis.sentiment === 'ACTION_REQUIRED' ? 'warning' : 'success',
    title: `Bank Revert (${bankName}) · ${next.refId}`,
    summary: analysis.ownerBriefingSummary,
    latestChange: analysis.ownerBriefingHeadline,
    createdAt: nowIso,
  });

  // 2. Alert Team Manager when bank asks for more documents or clarifications
  const tmUserId = next.teamManagerUserId || next.createdByUserId || CORPORATE_PIPELINE_DESKS.teamManagerUserId;
  const tmName = next.teamManagerName || next.createdByName || CORPORATE_PIPELINE_DESKS.teamManagerName;
  const tmAlert = createHandoffAlert({
    record: next,
    eventType: 'BANK_REVERT_RECEIVED',
    fromUserId: `bank:${bankName.toLowerCase().replace(/\s+/g, '-')}`,
    fromUserName: fromName,
    toUserId: tmUserId,
    toUserName: tmName,
    audience: 'TEAM_MANAGER',
    severity: analysis.sentiment === 'RISK' || analysis.sentiment === 'ACTION_REQUIRED' ? 'warning' : 'success',
    title:
      analysis.requestedDocuments.length > 0
        ? `Bank Asked ${analysis.requestedDocuments.length} Additional Doc(s) · ${next.refId} (${bankName})`
        : `${bankName} Reverted on ${next.refId}`,
    summary: analysis.ownerBriefingSummary,
    latestChange:
      analysis.requestedDocuments.length > 0
        ? `Requested: ${analysis.requestedDocuments.join(', ')}`
        : analysis.ownerBriefingHeadline,
    createdAt: nowIso,
  });

  // 3. Automatically brief BOTH Owners (Warda Kapadia & Shabib Siraj) with analyzed summary of what is happening!
  const ownerAlert = createHandoffAlert({
    record: next,
    eventType: 'OWNER_BRIEFING_ISSUED',
    fromUserId: 'system:mail-analyzer',
    fromUserName: 'Bank Mail Intelligence',
    toUserId: 'OWNERS',
    toUserName: 'Owners (Warda Kapadia & Shabib Siraj)',
    audience: 'OWNERS',
    severity: analysis.sentiment === 'RISK' ? 'warning' : analysis.sentiment === 'ACTION_REQUIRED' ? 'warning' : 'success',
    title: analysis.ownerBriefingHeadline,
    summary: analysis.ownerBriefingSummary,
    latestChange: `Next: ${analysis.nextActorLabel}`,
    createdAt: nowIso,
  });

  next.handoffAlerts = [ownerAlert, tmAlert, opsAlert, ...next.handoffAlerts!].slice(0, 80);
  next.bankConversationIntel = summarizeCaseBankConversation(next);

  await writeCaseLoginRaw(next, actorId);

  const mailHref = `/os/coordinator?caseId=${encodeURIComponent(next.id)}&tab=bank_mail`;
  await Promise.all([
    pushSupabaseNotificationBestEffort({
      recipientUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      severity: opsAlert.severity,
      title: opsAlert.title,
      body: opsAlert.summary,
      href: mailHref,
    }),
    pushSupabaseNotificationBestEffort({
      recipientUserId: tmUserId,
      severity: tmAlert.severity,
      title: tmAlert.title,
      body: tmAlert.summary,
      href: mailHref,
    }),
    notifyBothOwnersBestEffort({
      severity: ownerAlert.severity,
      title: ownerAlert.title,
      body: ownerAlert.summary,
      href: mailHref,
    }),
  ]);

  return { record: next, deduplicated: false };
}

/** Internal shared processor for inbound bank revert emails (used by both staff UI and inbound webhook). */
async function applyInboundBankRevertToRecord(
  rec: CaseLoginRecord,
  revert: NonNullable<UpdateCaseLoginStaffPatch['recordBankRevertMail']>,
  actorId: string,
): Promise<CaseLoginRecord> {
  const { record } = await applyInboundBankRevertInternal(rec, revert, actorId);
  return record;
}

export async function updateCaseLoginByStaff(
  actor: SessionUser,
  id: string,
  patch: UpdateCaseLoginStaffPatch,
): Promise<CaseLoginRecord> {
  return withCaseLoginLock(id, () => updateCaseLoginByStaffUnlocked(actor, id, patch));
}

async function updateCaseLoginByStaffUnlocked(
  actor: SessionUser,
  id: string,
  patch: UpdateCaseLoginStaffPatch,
): Promise<CaseLoginRecord> {
  const rec = await readCaseLoginByIdRaw(id);
  if (!rec) throw new Error('NOT_FOUND: Case Login not found.');
  if (!canUserEditCaseLogin(actor, rec)) {
    throw new Error('FORBIDDEN: You do not have permission to update this client file.');
  }

  // Enforce Corporate Segregation of Duties: Operations Review, Bank Login via Mail & Bank Replies belong strictly to Ops Manager / Coordinator / Owners
  if (
    (patch.opsReview || patch.bankLoginViaMail || patch.replyBankMail || patch.bankLoginStatusUpdate) &&
    !isOperationsTeamReviewer(actor)
  ) {
    throw new Error(
      'FORBIDDEN: Operations review, Bank Login mail applications, and Bank replies are restricted to the Operations Manager (Elton Frank), Coordinator Desk, or Owners.',
    );
  }

  // Inbound bank revert shortcut (delegates cleanly to shared analyzer + Owner briefing processor)
  if (patch.recordBankRevertMail) {
    if (!isOperationsTeamReviewer(actor)) {
      throw new Error('FORBIDDEN: Only Operations Manager / Coordinator / Owners can log inbound bank revert emails.');
    }
    return applyInboundBankRevertToRecord(rec, patch.recordBankRevertMail, actor.id);
  }

  const nowIso = new Date().toISOString();
  const next: CaseLoginRecord = {
    ...rec,
    updatedAt: nowIso,
    stageHistory: [...rec.stageHistory],
    documents: rec.documents.map((d) => ({ ...d })),
    notes: [...rec.notes],
    bankLogins: (rec.bankLogins ?? []).map((b) => ({ ...b })),
    bankMailThread: [...(rec.bankMailThread ?? [])],
    bankAdditionalDocRequests: (rec.bankAdditionalDocRequests ?? []).map((r) => ({ ...r })),
    handoffAlerts: [...(rec.handoffAlerts ?? [])],
  };

  const pushAlert = (alert: CaseHandoffAlert) => {
    next.handoffAlerts = [alert, ...(next.handoffAlerts ?? [])].slice(0, 80);
  };

  const tmUserId = next.teamManagerUserId || next.createdByUserId || CORPORATE_PIPELINE_DESKS.teamManagerUserId;
  const tmName = next.teamManagerName || next.createdByName || CORPORATE_PIPELINE_DESKS.teamManagerName;
  const caseHref = `/os/coordinator?caseId=${encodeURIComponent(next.id)}`;
  const mailHref = `${caseHref}&tab=bank_mail`;

  // 1. Pipeline Stage update (monotonic unless Owner passes allowStageRollback)
  if (patch.pipelineStage && VALID_STAGES.has(patch.pipelineStage) && patch.pipelineStage !== rec.pipelineStage) {
    const currentOrder = STAGE_ORDER_MAP[rec.pipelineStage] ?? 0;
    const nextOrder = STAGE_ORDER_MAP[patch.pipelineStage] ?? 0;
    if (nextOrder < currentOrder && !(actor.role === 'OWNER' && patch.allowStageRollback === true)) {
      throw new Error(
        `BAD_REQUEST: Cannot regress pipeline stage backward (${rec.pipelineStage} -> ${patch.pipelineStage}) without Owner rollback override.`,
      );
    }
    next.pipelineStage = patch.pipelineStage;
    next.stageHistory.push({
      stage: patch.pipelineStage,
      updatedAt: nowIso,
      updatedBy: actor.name,
      note: clampString(patch.stageNote, 400) || `Stage advanced to ${patch.pipelineStage}`,
    });
  }

  // 2. Document update (auto-alerts Elton Frank / Ops Team with full Case ID snapshot)
  if (patch.documentUpdate?.docId) {
    const targetDoc = next.documents.find((d) => d.id === patch.documentUpdate!.docId);
    if (!targetDoc) throw new Error('NOT_FOUND: Document checklist item not found.');
    targetDoc.status = patch.documentUpdate.status;
    if (patch.documentUpdate.fileName) {
      if (!isAllowedUploadFileName(patch.documentUpdate.fileName)) {
        throw new Error('BAD_REQUEST: Blocked or invalid file extension.');
      }
      targetDoc.fileName = clampString(patch.documentUpdate.fileName, 180);
      targetDoc.uploadedAt = nowIso;
      targetDoc.uploadedBy = 'staff';
    }
    if (patch.documentUpdate.notes !== undefined) {
      targetDoc.notes = clampString(patch.documentUpdate.notes, 400);
    }

    const docStats = summarizeDocuments(next.documents);
    if (next.corporateStage === 'CASE_LOGIN_OPENED' || next.corporateStage === 'DOCS_QUERY_TO_TEAM_MANAGER') {
      next.corporateStage = 'DOCS_UPDATED_TO_OPS';
    }
    next.opsHandoff = {
      ...(next.opsHandoff ?? {
        status: 'ALERTED_TO_OPS',
        alertCount: 0,
        unreadByOps: true,
        latestDocumentSummary: docStats.summary,
        missingMandatoryDocs: docStats.missingMandatoryDocs,
        opsReviewStatus: 'PENDING',
      }),
      lastAlertedAt: nowIso,
      lastAlertedBy: actor.name,
      alertCount: (next.opsHandoff?.alertCount ?? 0) + 1,
      unreadByOps: true,
      latestDocumentSummary: docStats.summary,
      missingMandatoryDocs: docStats.missingMandatoryDocs,
    };

    const docAlert = createHandoffAlert({
      record: next,
      eventType: 'DOCUMENT_UPDATED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
      audience: 'OPS_TEAM',
      severity: 'info',
      title: `Document Updated (${next.refId}) · ${targetDoc.name} → ${targetDoc.status.toUpperCase()}`,
      summary: `${actor.name} updated "${targetDoc.name}"${targetDoc.fileName ? ` (${targetDoc.fileName})` : ''} to ${targetDoc.status} on Case ${next.refId} (${next.mainApplicant.fullName}). Docs: ${docStats.summary}.`,
      latestChange: `${targetDoc.name} marked ${targetDoc.status}`,
      createdAt: nowIso,
    });
    pushAlert(docAlert);
    await pushSupabaseNotificationBestEffort({
      recipientUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      severity: 'info',
      title: docAlert.title,
      body: docAlert.summary,
      href: caseHref,
    });
  }

  // 3. Information Sheet update (auto-alerts Elton Frank / Ops Team)
  if (patch.informationSheetUpdate) {
    next.informationSheet = buildInformationSheet(next, patch.informationSheetUpdate);
    const docStats = summarizeDocuments(next.documents);
    next.opsHandoff = {
      ...(next.opsHandoff ?? {
        status: 'ALERTED_TO_OPS',
        alertCount: 0,
        unreadByOps: true,
        latestDocumentSummary: docStats.summary,
        missingMandatoryDocs: docStats.missingMandatoryDocs,
        opsReviewStatus: 'PENDING',
      }),
      lastAlertedAt: nowIso,
      lastAlertedBy: actor.name,
      alertCount: (next.opsHandoff?.alertCount ?? 0) + 1,
      unreadByOps: true,
      latestDocumentSummary: docStats.summary,
      missingMandatoryDocs: docStats.missingMandatoryDocs,
    };
    const infoAlert = createHandoffAlert({
      record: next,
      eventType: 'INFO_SHEET_UPDATED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
      audience: 'OPS_TEAM',
      severity: 'info',
      title: `Information Sheet Updated · ${next.refId} (${next.mainApplicant.fullName})`,
      summary: `${actor.name} updated the Corporate Information Sheet for ${next.refId} (DBR ${next.informationSheet.cbuaeMetrics.stressedDbrPct}% · LTV ${next.informationSheet.cbuaeMetrics.actualLtvPct}% · Client Signed: ${next.informationSheet.signedByClient ? 'Yes' : 'Pending'}).`,
      latestChange: 'Corporate Information Sheet updated.',
      createdAt: nowIso,
    });
    pushAlert(infoAlert);
  }

  // 4. Explicit Team Manager -> Operations Manager / Coordinator Full Case & Document Alert
  if (patch.alertOpsUpdate) {
    const note = clampString(patch.alertOpsUpdate.note, 600);
    const docStats = summarizeDocuments(next.documents);
    if (next.corporateStage === 'CASE_LOGIN_OPENED' || next.corporateStage === 'DOCS_QUERY_TO_TEAM_MANAGER') {
      next.corporateStage = 'DOCS_UPDATED_TO_OPS';
    }
    next.opsHandoff = {
      ...(next.opsHandoff ?? {
        status: 'ALERTED_TO_OPS',
        alertCount: 0,
        unreadByOps: true,
        latestDocumentSummary: docStats.summary,
        missingMandatoryDocs: docStats.missingMandatoryDocs,
        opsReviewStatus: 'PENDING',
      }),
      status: 'ALERTED_TO_OPS',
      lastAlertedAt: nowIso,
      lastAlertedBy: actor.name,
      alertCount: (next.opsHandoff?.alertCount ?? 0) + 1,
      unreadByOps: true,
      latestDocumentSummary: docStats.summary,
      missingMandatoryDocs: docStats.missingMandatoryDocs,
      teamManagerUpdateNote: note || next.opsHandoff?.teamManagerUpdateNote,
    };
    const handoffAlert = createHandoffAlert({
      record: next,
      eventType: 'HANDOFF_SENT_TO_OPS',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
      audience: 'OPS_TEAM',
      severity: 'info',
      title: `Case & Docs Alert to Operations · ${next.refId} (${next.mainApplicant.fullName})`,
      summary: `${actor.name} alerted Operations Manager (${CORPORATE_PIPELINE_DESKS.operationsManagerName}) & Coordinator Desk on ${next.refId} · Loan AED ${next.propertyDetails.requestedLoanAed.toLocaleString('en-US')} · Docs: ${docStats.summary}.${note ? ` Update: ${note}` : ''}`,
      latestChange: note || 'Full Case ID & document packet sent to Operations Manager.',
      createdAt: nowIso,
    });
    pushAlert(handoffAlert);
    await pushSupabaseNotificationBestEffort({
      recipientUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      severity: 'info',
      title: handoffAlert.title,
      body: handoffAlert.summary,
      href: caseHref,
    });
  }

  // 5. Team Manager uploads a bank-requested additional document -> alerts Operations Manager (Elton) to reply to the bank
  if (patch.resolveAdditionalDoc) {
    const reqItem = next.bankAdditionalDocRequests!.find((r) => r.id === patch.resolveAdditionalDoc!.requestId);
    if (!reqItem) throw new Error('NOT_FOUND: Bank additional document request not found.');
    const cleanFile = clampString(patch.resolveAdditionalDoc.fileName, 180);
    if (!isAllowedUploadFileName(cleanFile)) {
      throw new Error('BAD_REQUEST: Blocked or invalid file extension.');
    }
    reqItem.status = 'UPLOADED_BY_TM';
    reqItem.fileName = cleanFile;
    reqItem.notes = clampString(patch.resolveAdditionalDoc.notes, 400) || undefined;
    reqItem.updatedAt = nowIso;
    reqItem.updatedBy = actor.name;

    const uploadedAlert = createHandoffAlert({
      record: next,
      eventType: 'BANK_ADDITIONAL_DOC_UPLOADED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
      audience: 'OPS_TEAM',
      severity: 'success',
      title: `Bank-Requested Doc Uploaded (${next.refId}) · ${reqItem.docName}`,
      summary: `${actor.name} uploaded "${cleanFile}" for ${reqItem.bankName}'s request ("${reqItem.docName}") on ${next.refId}. Ready for Operations Manager to reply inside the Bank Mail thread.`,
      latestChange: `Uploaded ${cleanFile} for ${reqItem.bankName}`,
      createdAt: nowIso,
    });
    pushAlert(uploadedAlert);
    await pushSupabaseNotificationBestEffort({
      recipientUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      severity: 'success',
      title: uploadedAlert.title,
      body: uploadedAlert.summary,
      href: mailHref,
    });
  }

  // 6. Operations Manager / Coordinator / Owner Review of Case + Information Sheet
  if (patch.opsReview) {
    const decision = patch.opsReview.decision;
    const remarks = clampString(patch.opsReview.remarks, 800);
    const docStats = summarizeDocuments(next.documents);

    next.opsHandoff = {
      ...(next.opsHandoff ?? {
        status: 'UNDER_OPS_REVIEW',
        alertCount: 1,
        unreadByOps: false,
        latestDocumentSummary: docStats.summary,
        missingMandatoryDocs: docStats.missingMandatoryDocs,
        opsReviewStatus: 'IN_REVIEW',
      }),
      unreadByOps: false,
      opsAcknowledgedAt: nowIso,
      opsReviewStatus: decision,
      opsReviewRemarks: remarks || next.opsHandoff?.opsReviewRemarks,
      status:
        decision === 'APPROVED'
          ? 'APPROVED_FOR_BANK_LOGIN'
          : decision === 'NEEDS_DOCS'
            ? 'CHANGES_REQUESTED'
            : 'UNDER_OPS_REVIEW',
    };

    if (decision === 'IN_REVIEW') {
      next.corporateStage = 'OPS_REVIEWING';
      pushAlert(
        createHandoffAlert({
          record: next,
          eventType: 'OPS_REVIEW_STARTED',
          fromUserId: actor.id,
          fromUserName: actor.name,
          toUserId: tmUserId,
          toUserName: tmName,
          audience: 'TEAM_MANAGER',
          severity: 'info',
          title: `Operations Review Started · ${next.refId}`,
          summary: `${actor.name} opened full Operations review of Case ${next.refId} and its Corporate Information Sheet.${remarks ? ` Note: ${remarks}` : ''}`,
          latestChange: `Operations review started by ${actor.name}`,
          createdAt: nowIso,
        }),
      );
    } else if (decision === 'NEEDS_DOCS') {
      next.corporateStage = 'DOCS_QUERY_TO_TEAM_MANAGER';
      const queryAlert = createHandoffAlert({
        record: next,
        eventType: 'OPS_DOCS_QUERY',
        fromUserId: actor.id,
        fromUserName: actor.name,
        toUserId: tmUserId,
        toUserName: tmName,
        audience: 'TEAM_MANAGER',
        severity: 'warning',
        title: `Ops Docs Query · ${next.refId} (${next.mainApplicant.fullName})`,
        summary: `${actor.name} requested missing/updated documents on ${next.refId}: ${remarks || 'Please review pending mandatory documents and re-alert Operations.'}`,
        latestChange: remarks || 'Missing documents queried by Operations Manager.',
        createdAt: nowIso,
      });
      pushAlert(queryAlert);
      await pushSupabaseNotificationBestEffort({
        recipientUserId: tmUserId,
        severity: 'warning',
        title: queryAlert.title,
        body: queryAlert.summary,
        href: caseHref,
      });
    } else if (decision === 'APPROVED') {
      next.corporateStage = 'READY_FOR_BANK_LOGIN';
      next.informationSheet = {
        ...(next.informationSheet ?? buildInformationSheet(next)),
        reviewedByOps: true,
        reviewedByName: actor.name,
        reviewedAt: nowIso,
        opsReviewNotes: remarks || 'Case documents & Corporate Information Sheet cleared for Bank Login.',
      };
      const approvedAlert = createHandoffAlert({
        record: next,
        eventType: 'OPS_REVIEW_APPROVED',
        fromUserId: actor.id,
        fromUserName: actor.name,
        toUserId: tmUserId,
        toUserName: tmName,
        audience: 'TEAM_MANAGER',
        severity: 'success',
        title: `Case & Info Sheet Approved for Bank Login · ${next.refId}`,
        summary: `${actor.name} approved Case ${next.refId} & Information Sheet. Ready for Bank Login submission via email under exact same Case Ref #.${remarks ? ` Note: ${remarks}` : ''}`,
        latestChange: `Approved for Bank Login by ${actor.name}`,
        createdAt: nowIso,
      });
      pushAlert(approvedAlert);
      await pushSupabaseNotificationBestEffort({
        recipientUserId: tmUserId,
        severity: 'success',
        title: approvedAlert.title,
        body: approvedAlert.summary,
        href: caseHref,
      });
    }
  }

  // 7. Operations Manager / Team applies for Bank Login via Platform Email (LOCKED to exact same Case Ref #!)
  if (patch.bankLoginViaMail) {
    const bankName = clampString(patch.bankLoginViaMail.bankName, 100);
    if (!bankName) throw new Error('BAD_REQUEST: Select a partner bank for Bank Login.');
    const bankCanon = canonicalBankKey(bankName);
    const existingActiveForBank = (next.bankLogins ?? []).find(
      (b) => b.status !== 'Declined' && canonicalBankKey(b.bankName) === bankCanon,
    );
    if (existingActiveForBank) {
      throw new Error(
        `CONFLICT: An active Bank Login for ${existingActiveForBank.bankName} already exists on ${next.refId} (${existingActiveForBank.status}). Use Reply to Bank on that thread or mark the prior submission Declined before re-applying.`,
      );
    }
    const bankEmail = clampString(patch.bankLoginViaMail.bankEmail, 160).toLowerCase() || resolveDefaultBankEmail(bankName);
    if (!EMAIL_RE.test(bankEmail)) throw new Error('BAD_REQUEST: Provide a valid Bank Mortgage Desk email address.');

    const info = next.informationSheet ?? buildInformationSheet(next);
    const loanAmt = parseFiniteNumber(patch.bankLoginViaMail.loanAmountAed, {
      fallback: next.propertyDetails.requestedLoanAed,
      min: 100_000,
      max: 500_000_000,
    });
    const ratePct = parseFiniteNumber(patch.bankLoginViaMail.ratePct, {
      fallback: next.mainApplicant.residency === 'non_resident' ? 4.99 : 3.99,
      min: 0.5,
      max: 20,
    });
    const productType = clampString(patch.bankLoginViaMail.productType, 100) || '3Y Fixed · UAE Mortgage';
    const subject = formatBankMailSubject(next.refId, bankName, next.mainApplicant.fullName, patch.bankLoginViaMail.subject);
    const uploadedDocs = next.documents.filter((d) => d.status === 'verified' || d.status === 'uploaded');
    const attachments: BankMailAttachment[] = [
      { name: `Corporate-Information-Sheet-${next.refId}.pdf`, kind: 'INFORMATION_SHEET' },
      ...uploadedDocs.map((d) => ({
        name: d.fileName || `${d.name.replace(/\s+/g, '_')}.pdf`,
        kind: 'CASE_DOCUMENT' as const,
      })),
    ];

    const defaultBody = [
      `Dear ${patch.bankLoginViaMail.bankRmName || `${bankName} Mortgage Desk`},`,
      '',
      `Please find attached our formal Bank Login Application under Case Reference Number ${next.refId}.`,
      `• Main Applicant: ${next.mainApplicant.fullName} (${next.mainApplicant.employerOrCompanyName || 'Verified Employer'})`,
      next.coBorrower ? `• Co-Borrower: ${next.coBorrower.fullName} (${next.coBorrower.relationshipToMain})` : null,
      `• Property: ${next.propertyDetails.projectOrBuilding || next.propertyDetails.propertyType}, ${next.propertyDetails.community} (Value AED ${next.propertyDetails.propertyValueAed.toLocaleString('en-US')})`,
      `• Requested Loan: AED ${loanAmt.toLocaleString('en-US')} (${next.propertyDetails.ltvPct}% LTV · ${productType} @ ${ratePct}%)`,
      `• CBUAE Stressed DBR: ${info.cbuaeMetrics.stressedDbrPct}% (Assessed Monthly Income AED ${info.cbuaeMetrics.assessedMonthlyIncomeAed.toLocaleString('en-US')})`,
      '',
      `Attached: Corporate Information Sheet (${next.refId}) and ${uploadedDocs.length} verified/uploaded supporting document(s).`,
      `Kindly reply on this email thread quoting ${next.refId} if any additional documents or clarifications are required.`,
      '',
      `Best regards,`,
      `${actor.name} — ${actor.designation}`,
      `Betterway Mortgages LLC, Dubai`,
    ]
      .filter((line) => line !== null)
      .join('\n');

    const body = clampString(patch.bankLoginViaMail.body, 6000) || defaultBody;
    const ccEmails = Array.from(
      new Set(
        [
          ...(patch.bankLoginViaMail.ccEmails ?? []).slice(0, 10),
          CORPORATE_PIPELINE_DESKS.teamManagerEmail,
          ...CORPORATE_PIPELINE_DESKS.owners.map((o) => o.email),
        ]
          .map((e) => e.trim().toLowerCase())
          .filter((e) => EMAIL_RE.test(e)),
      ),
    );

    const deliveryMode = await dispatchPlatformEmailBestEffort({
      fromName: actor.name,
      toEmail: bankEmail,
      ccEmails,
      subject,
      body,
    });

    const blId = `bl-${crypto.randomUUID().slice(0, 10)}`;
    const mailId = `mail-${crypto.randomUUID().slice(0, 10)}`;

    const analysis = analyzeBankMailMessage({
      direction: 'OUTBOUND_TO_BANK',
      bankName,
      caseRefId: next.refId,
      clientName: next.mainApplicant.fullName,
      subject,
      body,
      loanAmountAed: loanAmt,
      attachmentsCount: attachments.length,
      isInitialSubmission: true,
    });

    const bankLogin: BankLoginApplication = {
      id: blId,
      caseRefId: next.refId, // HARD-LOCKED TO EXACT SAME CASE REFERENCE NUMBER
      bankName,
      bankRmName: clampString(patch.bankLoginViaMail.bankRmName, 100) || undefined,
      bankEmail,
      productType,
      ratePct,
      loanAmountAed: loanAmt,
      bankPortalRef: clampString(patch.bankLoginViaMail.bankPortalRef, 80) || undefined,
      informationSheetAttached: true,
      documentsSnapshotCount: uploadedDocs.length,
      appliedViaMailId: mailId,
      appliedByUserId: actor.id,
      appliedByName: actor.name,
      appliedAt: nowIso,
      status: 'Emailed to Bank',
      notes: clampString(patch.bankLoginViaMail.notes, 400) || undefined,
    };

    const mailMessage: BankMailMessage = {
      id: mailId,
      caseLoginId: next.id,
      caseRefId: next.refId,
      bankLoginId: blId,
      bankName,
      direction: 'OUTBOUND_TO_BANK',
      fromName: actor.name,
      fromEmail: actor.email,
      toEmail: bankEmail,
      ccEmails,
      subject,
      body,
      attachments,
      deliveryMode,
      sentByUserId: actor.id,
      sentByName: actor.name,
      sentAt: nowIso,
      analysis,
    };

    next.bankLogins = [bankLogin, ...(next.bankLogins ?? [])];
    next.bankMailThread = [mailMessage, ...(next.bankMailThread ?? [])];
    next.corporateStage = deriveCorporateStageFromBanks(next);
    next.informationSheet = {
      ...info,
      reviewedByOps: true,
      reviewedByName: info.reviewedByName || actor.name,
      reviewedAt: info.reviewedAt || nowIso,
    };
    next.opsHandoff = {
      ...(next.opsHandoff ?? {
        status: 'BANK_LOGGED_IN',
        alertCount: 1,
        unreadByOps: false,
        latestDocumentSummary: summarizeDocuments(next.documents).summary,
        missingMandatoryDocs: summarizeDocuments(next.documents).missingMandatoryDocs,
        opsReviewStatus: 'APPROVED',
      }),
      status: deriveOpsHandoffStatusFromBanks(next),
      unreadByOps: false,
      opsAcknowledgedAt: nowIso,
      opsReviewStatus: 'APPROVED',
    };

    advancePipelineStageMonotonic(
      next,
      '05_SUBMIT',
      actor.name,
      `Bank Login emailed to ${bankName} (${bankEmail}) carrying exact same Case Ref ${next.refId}`,
      nowIso,
    );

    // Notify Team Manager & brief BOTH Owners automatically!
    const tmAlert = createHandoffAlert({
      record: next,
      eventType: 'BANK_LOGIN_EMAILED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: tmUserId,
      toUserName: tmName,
      audience: 'TEAM_MANAGER',
      severity: 'success',
      title: `Bank Login Emailed (${bankName}) · Same Ref ${next.refId}`,
      summary: analysis.ownerBriefingSummary,
      latestChange: `Bank Login emailed to ${bankName} (${bankEmail})`,
      createdAt: nowIso,
    });

    const ownerBriefing = createHandoffAlert({
      record: next,
      eventType: 'OWNER_BRIEFING_ISSUED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: 'OWNERS',
      toUserName: 'Owners (Warda Kapadia & Shabib Siraj)',
      audience: 'OWNERS',
      severity: 'success',
      title: analysis.ownerBriefingHeadline,
      summary: analysis.ownerBriefingSummary,
      latestChange: `Emailed ${bankName} via ${deliveryMode}`,
      createdAt: nowIso,
    });

    pushAlert(tmAlert);
    pushAlert(ownerBriefing);

    await Promise.all([
      pushSupabaseNotificationBestEffort({
        recipientUserId: tmUserId,
        severity: 'success',
        title: tmAlert.title,
        body: tmAlert.summary,
        href: mailHref,
      }),
      notifyBothOwnersBestEffort({
        severity: 'success',
        title: ownerBriefing.title,
        body: ownerBriefing.summary,
        href: mailHref,
      }),
    ]);
  }

  // 8. Operations Manager / Coordinator replies to Bank inside the exact same platform mail thread
  if (patch.replyBankMail) {
    const body = clampString(patch.replyBankMail.body, 6000);
    if (!body) throw new Error('BAD_REQUEST: Reply email body cannot be empty.');

    const matched = matchBankLoginForEmail({
      bankLogins: next.bankLogins!,
      bankLoginId: patch.replyBankMail.bankLoginId,
      bankName: clampString(patch.replyBankMail.bankName, 100) || undefined,
      fromEmail: clampString(patch.replyBankMail.toEmail, 160).toLowerCase() || undefined,
      subject: patch.replyBankMail.subject,
    });
    const matchedBl = matched.bankLogin;
    const bankName = matched.bankName;
    const toEmail =
      clampString(patch.replyBankMail.toEmail, 160).toLowerCase() ||
      matchedBl?.bankEmail ||
      resolveDefaultBankEmail(bankName);
    if (!EMAIL_RE.test(toEmail)) throw new Error('BAD_REQUEST: Valid bank recipient email is required.');

    const subject = formatBankMailSubject(
      next.refId,
      bankName,
      next.mainApplicant.fullName,
      patch.replyBankMail.subject || `Re: [${next.refId}] Bank Login Application — ${bankName} — ${next.mainApplicant.fullName}`,
    );

    // Mark resolved bank-requested additional documents as SENT_TO_BANK
    const explicitIds = new Set(patch.replyBankMail.resolveAdditionalDocIds ?? []);
    const sentDocNames: string[] = [...(patch.replyBankMail.attachedDocNames ?? [])];
    const targetBankCanon = canonicalBankKey(bankName);
    for (const reqItem of next.bankAdditionalDocRequests!) {
      const matchesTargetBank =
        matchedBl && reqItem.bankLoginId
          ? reqItem.bankLoginId === matchedBl.id
          : canonicalBankKey(reqItem.bankName) === targetBankCanon;
      const shouldResolve =
        explicitIds.has(reqItem.id) ||
        (explicitIds.size === 0 && matchesTargetBank && reqItem.status === 'UPLOADED_BY_TM');
      if (shouldResolve) {
        reqItem.status = 'SENT_TO_BANK';
        reqItem.updatedAt = nowIso;
        reqItem.updatedBy = actor.name;
        if (reqItem.fileName && !sentDocNames.includes(reqItem.fileName)) {
          sentDocNames.push(reqItem.fileName);
        }
      }
    }

    const attachments: BankMailAttachment[] = sentDocNames
      .map((n) => clampString(n, 160))
      .filter(Boolean)
      .map((name) => ({ name, kind: 'CASE_DOCUMENT' }));

    const ccEmails = Array.from(
      new Set(
        [
          ...(patch.replyBankMail.ccEmails ?? []).slice(0, 10),
          CORPORATE_PIPELINE_DESKS.teamManagerEmail,
          ...CORPORATE_PIPELINE_DESKS.owners.map((o) => o.email),
        ]
          .map((e) => e.trim().toLowerCase())
          .filter((e) => EMAIL_RE.test(e)),
      ),
    );

    const deliveryMode = await dispatchPlatformEmailBestEffort({
      fromName: actor.name,
      toEmail,
      ccEmails,
      subject,
      body,
    });

    const analysis = analyzeBankMailMessage({
      direction: 'OUTBOUND_TO_BANK',
      bankName,
      caseRefId: next.refId,
      clientName: next.mainApplicant.fullName,
      subject,
      body,
      loanAmountAed: matchedBl?.loanAmountAed ?? next.propertyDetails.requestedLoanAed,
      attachmentsCount: attachments.length,
      isInitialSubmission: false,
    });

    const replyMsg: BankMailMessage = {
      id: `mail-${crypto.randomUUID().slice(0, 10)}`,
      caseLoginId: next.id,
      caseRefId: next.refId,
      bankLoginId: matchedBl?.id,
      bankName,
      direction: 'OUTBOUND_TO_BANK',
      fromName: actor.name,
      fromEmail: actor.email,
      toEmail,
      ccEmails,
      subject,
      body,
      attachments,
      deliveryMode,
      sentByUserId: actor.id,
      sentByName: actor.name,
      sentAt: nowIso,
      analysis,
    };

    next.bankMailThread = [replyMsg, ...(next.bankMailThread ?? [])];
    if (matchedBl && matchedBl.status === 'Bank Revert — Docs Requested') {
      matchedBl.status = 'Underwriting';
    }
    next.corporateStage =
      next.bankLogins!.length > 0 ? deriveCorporateStageFromBanks(next) : 'BANK_REVERT_REPLIED';
    if (next.opsHandoff) {
      next.opsHandoff.status =
        next.bankLogins!.length > 0 ? deriveOpsHandoffStatusFromBanks(next) : 'BANK_LOGGED_IN';
      next.opsHandoff.unreadByOps = false;
    }

    const ownerBriefing = createHandoffAlert({
      record: next,
      eventType: 'OWNER_BRIEFING_ISSUED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: 'OWNERS',
      toUserName: 'Owners (Warda Kapadia & Shabib Siraj)',
      audience: 'OWNERS',
      severity: 'info',
      title: analysis.ownerBriefingHeadline,
      summary: analysis.ownerBriefingSummary,
      latestChange: `Replied to ${bankName} (${attachments.length} attachment(s))`,
      createdAt: nowIso,
    });
    const tmReplyAlert = createHandoffAlert({
      record: next,
      eventType: 'BANK_REPLY_SENT',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: tmUserId,
      toUserName: tmName,
      audience: 'TEAM_MANAGER',
      severity: 'info',
      title: `Replied to ${bankName} · ${next.refId}`,
      summary: analysis.ownerBriefingSummary,
      latestChange: `Operations replied to ${bankName}`,
      createdAt: nowIso,
    });

    pushAlert(tmReplyAlert);
    pushAlert(ownerBriefing);

    await Promise.all([
      pushSupabaseNotificationBestEffort({
        recipientUserId: tmUserId,
        severity: 'info',
        title: tmReplyAlert.title,
        body: tmReplyAlert.summary,
        href: mailHref,
      }),
      notifyBothOwnersBestEffort({
        severity: 'info',
        title: ownerBriefing.title,
        body: ownerBriefing.summary,
        href: mailHref,
      }),
    ]);
  }

  // 9. Bank Login Status update
  if (patch.bankLoginStatusUpdate) {
    const bl = next.bankLogins!.find((b) => b.id === patch.bankLoginStatusUpdate!.bankLoginId);
    if (!bl) throw new Error('NOT_FOUND: Bank Login entry not found.');
    bl.status = patch.bankLoginStatusUpdate.status;
    if (patch.bankLoginStatusUpdate.bankPortalRef !== undefined) {
      bl.bankPortalRef = clampString(patch.bankLoginStatusUpdate.bankPortalRef, 80) || undefined;
    }
    if (patch.bankLoginStatusUpdate.notes !== undefined) {
      bl.notes = clampString(patch.bankLoginStatusUpdate.notes, 400) || undefined;
    }
    advancePipelineStageMonotonic(
      next,
      BANK_STATUS_TO_STAGE[bl.status],
      actor.name,
      `${bl.bankName} status updated to ${bl.status}`,
      nowIso,
    );
    next.corporateStage = deriveCorporateStageFromBanks(next);
    if (next.opsHandoff) {
      next.opsHandoff.status = deriveOpsHandoffStatusFromBanks(next);
    }
    const statusAlert = createHandoffAlert({
      record: next,
      eventType: 'BANK_LOGIN_STATUS_UPDATED',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: 'OWNERS',
      toUserName: 'Owners & Team Manager',
      audience: 'OWNERS',
      severity: bl.status === 'Declined' ? 'warning' : 'success',
      title: `${bl.bankName} Status → ${bl.status} (${next.refId})`,
      summary: `${actor.name} updated ${bl.bankName} Bank Login (${next.refId} · ${next.mainApplicant.fullName}) to "${bl.status}".${bl.notes ? ` Note: ${bl.notes}` : ''}`,
      latestChange: `${bl.bankName} → ${bl.status}`,
      createdAt: nowIso,
    });
    pushAlert(statusAlert);
    await notifyBothOwnersBestEffort({
      severity: statusAlert.severity,
      title: statusAlert.title,
      body: statusAlert.summary,
      href: mailHref,
    });
  }

  // 10. Staff Portal note
  if (patch.staffNote && patch.staffNote.trim()) {
    next.notes.push({
      id: `note-${crypto.randomUUID().slice(0, 10)}`,
      authorType: 'staff',
      authorName: actor.name,
      message: clampString(patch.staffNote, 1500),
      createdAt: nowIso,
    });
  }

  // 11. One-click "Alert concerned person" (Ops / Team Manager / Owners) with full case snapshot
  if (patch.notifyPerson) {
    const target = patch.notifyPerson.target;
    if (target !== 'OPS_TEAM' && target !== 'TEAM_MANAGER' && target !== 'OWNERS') {
      throw new Error('BAD_REQUEST: Unknown alert recipient.');
    }
    const message = clampString(patch.notifyPerson.message, 600);
    const recipient =
      target === 'OPS_TEAM'
        ? {
            id: next.operationsManagerId || CORPORATE_PIPELINE_DESKS.operationsManagerId,
            name: next.operationsManagerName || CORPORATE_PIPELINE_DESKS.operationsManagerName,
          }
        : target === 'TEAM_MANAGER'
          ? { id: tmUserId, name: tmName }
          : { id: 'OWNERS', name: 'Owners (Warda Kapadia & Shabib Siraj)' };
    const clientName = next.mainApplicant?.fullName || 'Client';
    const quickAlert = createHandoffAlert({
      record: next,
      eventType: 'QUICK_ALERT_SENT',
      fromUserId: actor.id,
      fromUserName: actor.name,
      toUserId: recipient.id,
      toUserName: recipient.name,
      audience: target,
      severity: 'info',
      title: `Alert from ${actor.name} · ${next.refId} (${clientName})`,
      summary: `${actor.name} alerted ${recipient.name} on ${next.refId} (${clientName}): ${message || 'Please check this case and take the next step.'}`,
      latestChange: message || 'Quick alert sent.',
      createdAt: nowIso,
    });
    pushAlert(quickAlert);
    if (target === 'OPS_TEAM' && next.opsHandoff) {
      next.opsHandoff = { ...next.opsHandoff, unreadByOps: true, lastAlertedAt: nowIso, lastAlertedBy: actor.name };
    }
    if (target === 'OWNERS') {
      await notifyBothOwnersBestEffort({ severity: 'info', title: quickAlert.title, body: quickAlert.summary, href: caseHref });
    } else {
      await pushSupabaseNotificationBestEffort({
        recipientUserId: recipient.id,
        severity: 'info',
        title: quickAlert.title,
        body: quickAlert.summary,
        href: caseHref,
      });
    }
  }

  // 12. Acknowledge alerts addressed to current user (preserving read isolation across co-Owners / Ops / TM)
  if (patch.acknowledgeAlerts) {
    next.handoffAlerts = (next.handoffAlerts ?? []).map((a) => {
      const forMe = alertMatchesUser(a, actor);
      return forMe ? markAlertReadForUser(a, actor.id) : a;
    });
    if (isOperationsTeamReviewer(actor) && next.opsHandoff) {
      next.opsHandoff.unreadByOps = false;
      next.opsHandoff.opsAcknowledgedAt = nowIso;
    }
  }

  next.bankConversationIntel = summarizeCaseBankConversation(next);
  await writeCaseLoginRaw(next, actor.id);
  return next;
}

function isSharedAudienceAlert(a: CaseHandoffAlert): boolean {
  return a.audience === 'OWNERS' || a.toUserId === 'OWNERS' || a.audience === 'OPS_TEAM' || a.audience === 'TEAM_MANAGER';
}

function alertMatchesUser(a: CaseHandoffAlert, user: SessionUser): boolean {
  return (
    (user.role === 'OWNER' && (a.audience === 'OWNERS' || a.toUserId === 'OWNERS' || a.toUserId === user.id)) ||
    (user.role !== 'OWNER' &&
      isOperationsTeamReviewer(user) &&
      (a.audience === 'OPS_TEAM' || a.toUserId === CORPORATE_PIPELINE_DESKS.operationsManagerId || a.toUserId === user.id)) ||
    (a.audience === 'TEAM_MANAGER' && (a.toUserId === user.id || isTeamManagerUser(user))) ||
    a.toUserId === user.id
  );
}

function isAlertReadByUser(a: CaseHandoffAlert, userId: string): boolean {
  if (isSharedAudienceAlert(a)) {
    return Array.isArray(a.readByUserIds) ? a.readByUserIds.includes(userId) : Boolean(a.readByRecipient);
  }
  return Boolean(a.readByRecipient) || Boolean(a.readByUserIds?.includes(userId));
}

function markAlertReadForUser(a: CaseHandoffAlert, userId: string): CaseHandoffAlert {
  const prevIds = Array.isArray(a.readByUserIds) ? a.readByUserIds : [];
  const nextIds = prevIds.includes(userId) ? prevIds : [...prevIds, userId];
  if (isSharedAudienceAlert(a)) {
    return { ...a, readByUserIds: nextIds };
  }
  return { ...a, readByRecipient: true, readByUserIds: nextIds };
}

export async function ingestInboundBankMailWebhook(payload: {
  caseRefId?: string;
  bankName?: string;
  fromName?: string;
  fromEmail: string;
  subject: string;
  body: string;
  attachments?: string[];
  externalMessageId?: string;
}): Promise<{ record: CaseLoginRecord; deduplicated: boolean }> {
  const ref =
    (payload.caseRefId ? clampString(payload.caseRefId, 40).toUpperCase() : null) ||
    extractRefIdFromText(`${payload.subject}\n${payload.body}`);
  if (!ref) {
    throw new Error('BAD_REQUEST: Could not find a valid Betterway Case Reference Number (BW-REF / BW-LGN) in subject or body.');
  }
  const initialRec = await findCaseLoginByRefId(ref);
  if (!initialRec) {
    throw new Error(`NOT_FOUND: No Case Login found matching Reference Number ${ref}.`);
  }
  return withCaseLoginLock(initialRec.id, async () => {
    const rec = (await readCaseLoginByIdRaw(initialRec.id)) ?? initialRec;
    return applyInboundBankRevertInternal(
      rec,
      {
        bankName: payload.bankName || '',
        fromName: payload.fromName,
        fromEmail: payload.fromEmail,
        subject: payload.subject,
        body: payload.body,
        attachments: payload.attachments,
        deliveryMode: 'INBOUND_WEBHOOK',
        externalMessageId: payload.externalMessageId,
      },
      'webhook:bank-mail',
    );
  });
}

/**
 * Ingests an inbound bank email (e.g., from a webhook forwarding Resend/Cloudflare Email Routing)
 * by extracting the locked Case Reference Number (`BW-REF-...` or `BW-LGN-...`) from subject/body.
 */
export async function ingestInboundBankMailByRef(payload: {
  caseRefId?: string;
  bankName?: string;
  fromName?: string;
  fromEmail: string;
  subject: string;
  body: string;
  attachments?: string[];
  externalMessageId?: string;
}): Promise<CaseLoginRecord> {
  const { record } = await ingestInboundBankMailWebhook(payload);
  return record;
}

/** Lists targeted corporate handoff & Owner Bank Mail Intelligence alerts for the global Notification Bell. */
export async function listCorporateNotificationsForUser(user: SessionUser): Promise<
  Array<{
    id: string;
    caseLoginId: string;
    caseRefId: string;
    title: string;
    body: string;
    severity: 'info' | 'warning' | 'success';
    href: string;
    is_read: boolean;
    created_at: string;
  }>
> {
  const visible = await listCaseLoginsForUser(user);
  const out: Array<{
    id: string;
    caseLoginId: string;
    caseRefId: string;
    title: string;
    body: string;
    severity: 'info' | 'warning' | 'success';
    href: string;
    is_read: boolean;
    created_at: string;
  }> = [];

  for (const rec of visible) {
    for (const a of rec.handoffAlerts ?? []) {
      if (!alertMatchesUser(a, user)) continue;

      const isMailEvent =
        a.eventType === 'OWNER_BRIEFING_ISSUED' ||
        a.eventType === 'BANK_LOGIN_EMAILED' ||
        a.eventType === 'BANK_REVERT_RECEIVED' ||
        a.eventType === 'BANK_REPLY_SENT' ||
        a.eventType === 'BANK_ADDITIONAL_DOC_UPLOADED';

      out.push({
        id: a.id,
        caseLoginId: rec.id,
        caseRefId: rec.refId,
        title: a.title,
        body: a.summary,
        severity: a.severity,
        href: isMailEvent
          ? `/os/coordinator?caseId=${encodeURIComponent(rec.id)}&tab=bank_mail`
          : `/os/coordinator?caseId=${encodeURIComponent(rec.id)}`,
        is_read: isAlertReadByUser(a, user.id),
        created_at: a.createdAt,
      });
    }
  }

  return out.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 40);
}

export async function markCorporateNotificationsReadForUser(user: SessionUser): Promise<void> {
  const visible = await listCaseLoginsForUser(user);
  const isOps = isOperationsTeamReviewer(user);
  const needsUpdate = visible.filter((rec) => {
    const hasUnreadAlert = (rec.handoffAlerts ?? []).some(
      (a) => alertMatchesUser(a, user) && !isAlertReadByUser(a, user.id),
    );
    const hasOpsUnread = isOps && Boolean(rec.opsHandoff?.unreadByOps);
    return hasUnreadAlert || hasOpsUnread;
  });
  for (const rec of needsUpdate) {
    await withCaseLoginLock(rec.id, async () => {
      const fresh = (await readCaseLoginByIdRaw(rec.id)) ?? rec;
      let changed = false;
      const updatedAlerts = (fresh.handoffAlerts ?? []).map((a) => {
        if (alertMatchesUser(a, user) && !isAlertReadByUser(a, user.id)) {
          changed = true;
          return markAlertReadForUser(a, user.id);
        }
        return a;
      });
      const clearOps = isOps && Boolean(fresh.opsHandoff?.unreadByOps);
      if (!changed && !clearOps) return;
      const updated: CaseLoginRecord = {
        ...fresh,
        handoffAlerts: updatedAlerts,
        opsHandoff: clearOps
          ? { ...fresh.opsHandoff!, unreadByOps: false, opsAcknowledgedAt: new Date().toISOString() }
          : fresh.opsHandoff,
      };
      await writeCaseLoginRaw(updated, user.id);
    });
  }
}

// ======================================================================================
// CLIENT PORTAL OPERATIONS (STRICT HARDCODED SINGLE-APPLICATION ISOLATION)
// ======================================================================================

export async function findCaseLoginByRefId(refIdRaw: string): Promise<CaseLoginRecord | null> {
  const ref = String(refIdRaw || '').trim().toUpperCase();
  if (!ref) return null;
  const all = await readAllCaseLoginsRaw();
  return all.find((r) => r.refId.toUpperCase() === ref) ?? null;
}

export async function activateClientPortalAccount(params: {
  refId: string;
  tempPassword: string;
  newPassword: string;
}): Promise<{ record: CaseLoginRecord; clientView: ClientSafeCaseLogin }> {
  const ref = clampString(params.refId, 40).toUpperCase();
  const tempPw = String(params.tempPassword || '').trim();
  const newPw = String(params.newPassword || '');

  if (!ref || !tempPw) {
    throw new Error('BAD_REQUEST: Provide your Reference ID and Temporary Password.');
  }
  const weak = clientPortalPasswordProblem(newPw, ref);
  if (weak) throw new Error(`BAD_REQUEST: Choose a stronger password. ${weak}`);

  const initialRec = await findCaseLoginByRefId(ref);
  if (!initialRec) {
    dummyVerifyPassword(tempPw);
    throw new Error('UNAUTHORIZED: Invalid Reference ID or Temporary Password.');
  }

  return withCaseLoginLock(initialRec.id, async () => {
    const rec = (await readCaseLoginByIdRaw(initialRec.id)) ?? initialRec;
    // Verify temporary password BEFORE revealing activation state (prevents unauthenticated refId enumeration oracle).
    const ok = verifyPassword(tempPw, rec.clientPortal.tempPasswordHash);
    if (!ok) {
      throw new Error('UNAUTHORIZED: Invalid Reference ID or Temporary Password.');
    }
    if (rec.clientPortal.activated) {
      throw new Error('CONFLICT: Portal account is already activated. Please use Sign In with your permanent password.');
    }

    const nowIso = new Date().toISOString();
    const updated: CaseLoginRecord = {
      ...rec,
      updatedAt: nowIso,
      clientPortal: {
        ...rec.clientPortal,
        activated: true,
        activatedAt: nowIso,
        lastLoginAt: nowIso,
        passwordHash: hashPassword(newPw),
        tempPasswordIssuedOnce: undefined, // permanently cleared upon activation
      },
    };

    await writeCaseLoginRaw(updated, `client:${ref}`);
    return { record: updated, clientView: sanitizeCaseLoginForClient(updated) };
  });
}

export async function signInClientPortalAccount(params: {
  refId: string;
  password: string;
}): Promise<{ record: CaseLoginRecord; clientView: ClientSafeCaseLogin }> {
  const ref = clampString(params.refId, 40).toUpperCase();
  const pw = String(params.password || '');
  if (!ref || !pw) {
    throw new Error('BAD_REQUEST: Reference ID and password are required.');
  }

  const initialRec = await findCaseLoginByRefId(ref);
  if (!initialRec) {
    dummyVerifyPassword(pw);
    throw new Error('UNAUTHORIZED: Invalid Reference ID or password.');
  }

  return withCaseLoginLock(initialRec.id, async () => {
    const rec = (await readCaseLoginByIdRaw(initialRec.id)) ?? initialRec;
    if (!rec.clientPortal.activated || !rec.clientPortal.passwordHash) {
      const matchesTemp = verifyPassword(pw, rec.clientPortal.tempPasswordHash);
      if (matchesTemp) {
        throw new Error('ACTIVATION_REQUIRED: First-time login detected. Switch to "First-Time Portal Signup" to set your personal password.');
      }
      throw new Error('UNAUTHORIZED: Invalid Reference ID or password.');
    }

    const ok = verifyPassword(pw, rec.clientPortal.passwordHash);
    if (!ok) {
      throw new Error('UNAUTHORIZED: Invalid Reference ID or password.');
    }

    const nowIso = new Date().toISOString();
    const updated: CaseLoginRecord = {
      ...rec,
      clientPortal: { ...rec.clientPortal, lastLoginAt: nowIso },
    };
    await writeCaseLoginRaw(updated, `client:${ref}`);
    return { record: updated, clientView: sanitizeCaseLoginForClient(updated) };
  });
}

export async function getClientOwnApplication(session: ClientPortalSession): Promise<ClientSafeCaseLogin> {
  const rec = await readCaseLoginByIdRaw(session.caseLoginId);
  if (!rec) throw new Error('NOT_FOUND: Application record not found.');
  assertSingleClientAccess(session, rec.id, rec.refId);
  if (!rec.clientPortal?.activated) {
    throw new Error('CLIENT_AUTH_REQUIRED: Portal account must be activated before accessing application records.');
  }
  return sanitizeCaseLoginForClient(rec);
}

export async function uploadDocumentFromClientPortal(
  session: ClientPortalSession,
  payload: {
    targetCaseLoginId?: string;
    docId: string;
    fileName: string;
    fileSizeBytes?: number;
    mimeType?: string;
    notes?: string;
    /** Set only by the server after the file itself was stored (portal/documents/file). */
    storagePath?: string;
  },
): Promise<ClientSafeCaseLogin> {
  const targetId = payload.targetCaseLoginId ? String(payload.targetCaseLoginId) : session.caseLoginId;
  assertSingleClientAccess(session, targetId);

  const cleanFileName = clampString(payload.fileName, 180);
  if (!isAllowedUploadFileName(cleanFileName)) {
    throw new Error('BAD_REQUEST: File type not permitted. Please upload PDF, JPG, PNG, DOC, DOCX, or XLS/XLSX.');
  }

  let supersededStoragePath: string | null = null;
  const view = await withCaseLoginLock(session.caseLoginId, async () => {
    const rec = await readCaseLoginByIdRaw(session.caseLoginId);
    if (!rec) throw new Error('NOT_FOUND: Application record not found.');
    assertSingleClientAccess(session, rec.id, rec.refId);
    if (!rec.clientPortal?.activated) {
      throw new Error('CLIENT_AUTH_REQUIRED: Portal account must be activated before uploading documents.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const docs = rec.documents.map((d) => ({ ...d }));
    const targetDoc = docs.find((d) => d.id === payload.docId);
    if (!targetDoc) throw new Error('NOT_FOUND: Requested document slot does not belong to your application.');
    if (targetDoc.status === 'verified') {
      throw new Error('CONFLICT: This document has already been verified by Operations and cannot be overwritten.');
    }

    // Deduplicate rapid double-click uploads of the exact same file within 60 seconds (only when not replacing with a new stored object)
    if (
      !payload.storagePath &&
      targetDoc.status === 'uploaded' &&
      targetDoc.fileName === cleanFileName &&
      targetDoc.uploadedAt &&
      nowMs - Date.parse(targetDoc.uploadedAt) < 60_000
    ) {
      return sanitizeCaseLoginForClient(rec);
    }

    const previousStoragePath = targetDoc.storagePath;
    if (payload.storagePath && previousStoragePath && previousStoragePath !== payload.storagePath) {
      supersededStoragePath = previousStoragePath;
    }

    targetDoc.status = 'uploaded';
    targetDoc.fileName = cleanFileName;
    targetDoc.fileSizeBytes = parseFiniteNumber(payload.fileSizeBytes, { fallback: 0, min: 0, max: 25_000_000 });
    targetDoc.mimeType = clampString(payload.mimeType, 100) || 'application/pdf';
    targetDoc.uploadedAt = nowIso;
    targetDoc.uploadedBy = 'client';
    targetDoc.storagePath = payload.storagePath ?? previousStoragePath;
    if (payload.notes) targetDoc.notes = clampString(payload.notes, 400);

    const docStats = summarizeDocuments(docs);
    const nextCorpStage =
      rec.corporateStage === 'CASE_LOGIN_OPENED' || rec.corporateStage === 'DOCS_QUERY_TO_TEAM_MANAGER'
        ? 'DOCS_UPDATED_TO_OPS'
        : rec.corporateStage;
    const updated: CaseLoginRecord = {
      ...rec,
      updatedAt: nowIso,
      corporateStage: nextCorpStage,
      documents: docs,
      opsHandoff: {
        ...(rec.opsHandoff ?? {
          status: 'ALERTED_TO_OPS',
          alertCount: 0,
          unreadByOps: true,
          latestDocumentSummary: docStats.summary,
          missingMandatoryDocs: docStats.missingMandatoryDocs,
          opsReviewStatus: 'PENDING',
        }),
        lastAlertedAt: nowIso,
        lastAlertedBy: `${rec.mainApplicant.fullName} (Client Portal)`,
        alertCount: (rec.opsHandoff?.alertCount ?? 0) + 1,
        unreadByOps: true,
        latestDocumentSummary: docStats.summary,
        missingMandatoryDocs: docStats.missingMandatoryDocs,
      },
    };

    // Auto-alert Operations Manager (Elton Frank) whenever a client uploads a document on /portal
    const portalAlert = createHandoffAlert({
      record: updated,
      eventType: 'DOCUMENT_UPDATED',
      fromUserId: `client:${rec.refId}`,
      fromUserName: `${rec.mainApplicant.fullName} (Client Portal)`,
      toUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      toUserName: CORPORATE_PIPELINE_DESKS.operationsManagerName,
      audience: 'OPS_TEAM',
      severity: 'info',
      title: `Client Uploaded Document · ${rec.refId} (${targetDoc.name})`,
      summary: `${rec.mainApplicant.fullName} uploaded "${cleanFileName}" for "${targetDoc.name}" on ${rec.refId}. ${docStats.summary}.`,
      latestChange: `Client uploaded ${cleanFileName} via Portal`,
      createdAt: nowIso,
    });
    updated.handoffAlerts = [portalAlert, ...(rec.handoffAlerts ?? [])].slice(0, 80);

    await writeCaseLoginRaw(updated, `client:${rec.refId}`);
    await pushSupabaseNotificationBestEffort({
      recipientUserId: CORPORATE_PIPELINE_DESKS.operationsManagerId,
      severity: 'info',
      title: portalAlert.title,
      body: portalAlert.summary,
      href: `/os/coordinator?caseId=${encodeURIComponent(rec.id)}`,
    });
    return sanitizeCaseLoginForClient(updated);
  });
  if (supersededStoragePath) {
    await removeClientFile(supersededStoragePath);
  }
  return view;
}

export async function addNoteFromClientPortal(
  session: ClientPortalSession,
  payload: { targetCaseLoginId?: string; message: string },
): Promise<ClientSafeCaseLogin> {
  const targetId = payload.targetCaseLoginId ? String(payload.targetCaseLoginId) : session.caseLoginId;
  assertSingleClientAccess(session, targetId);

  const msg = clampString(payload.message, 1500);
  if (!msg) throw new Error('BAD_REQUEST: Message cannot be empty.');

  return withCaseLoginLock(session.caseLoginId, async () => {
    const rec = await readCaseLoginByIdRaw(session.caseLoginId);
    if (!rec) throw new Error('NOT_FOUND: Application record not found.');
    assertSingleClientAccess(session, rec.id, rec.refId);
    if (!rec.clientPortal?.activated) {
      throw new Error('CLIENT_AUTH_REQUIRED: Portal account must be activated before sending messages.');
    }

    const nowMs = Date.now();
    const lastClientNote = [...rec.notes].reverse().find((n) => n.authorType === 'client');
    if (
      lastClientNote &&
      lastClientNote.message.trim() === msg.trim() &&
      lastClientNote.createdAt &&
      nowMs - Date.parse(lastClientNote.createdAt) < 60_000
    ) {
      return sanitizeCaseLoginForClient(rec);
    }

    const nowIso = new Date(nowMs).toISOString();
    const updated: CaseLoginRecord = {
      ...rec,
      updatedAt: nowIso,
      notes: [
        ...rec.notes,
        {
          id: `cnote-${crypto.randomUUID().slice(0, 10)}`,
          authorType: 'client',
          authorName: rec.mainApplicant.fullName,
          message: msg,
          createdAt: nowIso,
        },
      ],
    };
    await writeCaseLoginRaw(updated, `client:${rec.refId}`);
    const advisorUserId = rec.teamManagerUserId || rec.createdByUserId;
    if (advisorUserId) {
      await pushSupabaseNotificationBestEffort({
        recipientUserId: advisorUserId,
        severity: 'info',
        title: `Client Portal Message · ${rec.refId} (${rec.mainApplicant.fullName})`,
        body: msg.slice(0, 240),
        href: `/os/coordinator?caseId=${encodeURIComponent(rec.id)}`,
      });
    }
    return sanitizeCaseLoginForClient(updated);
  });
}

export function caseLoginErrorStatus(msg: string): number {
  if (msg.startsWith('CLIENT_AUTH_REQUIRED') || msg.startsWith('UNAUTHORIZED')) return 401;
  if (msg.startsWith('CLIENT_ISOLATION_VIOLATION') || msg.startsWith('FORBIDDEN')) return 403;
  if (msg.startsWith('NOT_FOUND')) return 404;
  if (msg.startsWith('CONFLICT')) return 409;
  if (msg.startsWith('ACTIVATION_REQUIRED') || msg.startsWith('BAD_REQUEST')) return 400;
  return 500;
}
