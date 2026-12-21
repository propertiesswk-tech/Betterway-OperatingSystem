import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderLock,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { UAE_BANKS } from '@shared/mortgage/banks';
import {
  buildApplicantChecklist,
  CORE_DOCUMENT_CHECKLIST,
  EMPLOYMENT_PROFILE_OPTIONS,
  employmentProfileLabel,
  MAX_CO_APPLICANTS,
  PIPELINE_STAGES,
} from '@shared/mortgage/workflow';
import { getCaseLoginScope } from '@shared/bw-staff-access';
import { BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '@shared/corporate-footer';
import { apiGet, apiPatch, apiPost, downloadAuthFile, uploadFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { coApplicantsOf, documentOwnerLabel, documentOwnerTabs, type CoApplicantInfo } from '../../lib/applicants';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { CaseDocPreviewModal, type PreviewDocTarget } from '../../components/vault/CaseDocPreviewModal';
import { PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../../ui/kit';

export interface CaseLoginDoc {
  id: string;
  docKey: string;
  /** main_applicant, co_borrower (co-applicant 1), co_borrower_2…, or property. */
  owner: string;
  category: string;
  name: string;
  mandatory: boolean;
  status: 'pending' | 'uploaded' | 'verified' | 'rejected';
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  hasFile?: boolean;
  uploadedAt?: string;
  uploadedBy?: string;
  notes?: string;
}

export interface BankLoginEntry {
  id?: string;
  bankName: string;
  status: string;
  bankPortalRef?: string;
  rmName?: string;
  rmEmail?: string;
  rmPhone?: string;
  folAmountAed?: number;
  folDate?: string;
  appliedAt?: string;
  notes?: string;
  lastEvent?: string;
  lastEventAt?: string;
  /** Timeline of everything that happened at this bank (newest first). */
  history?: Array<{ at: string; by: string; event: string; fromStatus?: string; toStatus?: string; note?: string }>;
}

/** Canonical bank statuses (same list the server uses). */
const BANK_STATUS_OPTIONS = [
  'Prepared',
  'Emailed to Bank',
  'Underwriting',
  'Bank Revert — Docs Requested',
  'Pre-Approved',
  'Valuation',
  'FOL Issued',
  'Disbursed',
  'Declined',
  'Withdrawn',
  'Client Moved to Another Bank',
] as const;

type BankDocRequest = {
  id: string;
  bankName: string;
  docName: string;
  status: string;
  requestedAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
};

export interface BankMailItem {
  id: string;
  direction: 'OUTBOUND_TO_BANK' | 'INBOUND_FROM_BANK';
  bankName: string;
  fromName?: string;
  fromEmail?: string;
  toEmail?: string;
  subject: string;
  body: string;
  sentAt: string;
  /** Outbound only: logged (not sent by the system), sent (mail server accepted it) or failed. */
  delivery?: 'logged' | 'sent' | 'failed';
  deliveryError?: string;
  analysis?: {
    intent: string;
    requestedDocuments: string[];
    urgency: string;
    summary: string;
  };
}

export interface CaseLoginItem {
  id: string;
  refId: string;
  permanentRef?: string;
  createdByName?: string;
  createdDateDubai?: string;
  pipelineStage: string;
  corporateStage?: string;
  propertyDetails: {
    emirate?: string;
    community?: string;
    projectOrBuilding?: string;
    propertyType?: string;
    transactionType?: string;
    propertyValueAed?: number;
    requestedLoanAed?: number;
    ltvPct?: number;
    tenureYears?: number;
    preferredBanks?: string[];
  };
  mainApplicant: {
    fullName: string;
    phone: string;
    email?: string;
    workEmail?: string;
    residency?: string;
    employmentType?: string;
    employerOrCompanyName?: string;
    monthlyIncomeAed?: number;
  };
  /** Everyone applying with the main applicant; each has the main applicant's documents. */
  coApplicants?: CoApplicantInfo[] | null;
  /** First co-applicant (older API answers carry only this). */
  coBorrower?: CoApplicantInfo | null;
  documents?: CaseLoginDoc[];
  bankLogins?: BankLoginEntry[];
  bankMailThread?: BankMailItem[];
  bankAdditionalDocRequests?: BankDocRequest[];
  coordinatorUserId?: number | null;
  coordinatorName?: string | null;
  createdByUserId?: number;
  stageHistory?: Array<{ stage: string; updatedAt: string; updatedBy: string; note?: string }>;
  clientPortal?: { refId: string; activated: boolean; portalUrl: string };
}

function recencyDaysForDoc(docName: string): number {
  const lower = docName.toLowerCase();
  const match = CORE_DOCUMENT_CHECKLIST.find(
    (c) => c.name.toLowerCase() === lower || lower.includes(c.name.toLowerCase().slice(0, 14)),
  );
  if (match) return match.recencyDays;
  if (lower.includes('salary') || lower.includes('payslip') || lower.includes('bank statement') || lower.includes('aecb')) return 30;
  if (lower.includes('vat') || lower.includes('mou') || lower.includes('form f')) return 90;
  return 365;
}

function computeNextStepGuidance(c: CaseLoginItem): { tone: 'emerald' | 'gold' | 'red'; title: string; detail: string } {
  const docs = c.documents || [];
  const mandatoryPending = docs.filter((d) => d.mandatory && d.status !== 'verified');
  const rejected = docs.filter((d) => d.status === 'rejected');
  const pendingRevertReqs = (c.bankAdditionalDocRequests || []).filter((r) => r.status === 'PENDING');
  const bankLogins = c.bankLogins || [];

  if (!c.coordinatorUserId) {
    return {
      tone: 'red',
      title: 'Assign a Coordinator',
      detail: 'No coordinator owns this case yet. Assign one in Overview so review, bank submissions and follow-up are tracked.',
    };
  }
  if (pendingRevertReqs.length > 0) {
    return {
      tone: 'red',
      title: `Action Required: Bank Revert Requested ${pendingRevertReqs.length} Document(s)`,
      detail: `Upload & reply on Bank Mail thread for: ${pendingRevertReqs.map((r) => r.docName).slice(0, 3).join(', ')}.`,
    };
  }
  const receivedNotSent = (c.bankAdditionalDocRequests || []).filter((r) => r.status === 'RECEIVED');
  if (receivedNotSent.length > 0) {
    return {
      tone: 'gold',
      title: `Send ${receivedNotSent.length} Received Document(s) to the Bank`,
      detail: receivedNotSent
        .slice(0, 3)
        .map((r) => `${r.bankName}: ${r.docName}`)
        .join(' · '),
    };
  }
  if (rejected.length > 0) {
    return {
      tone: 'red',
      title: `Resolve ${rejected.length} Rejected Vault Document(s)`,
      detail: `Client needs fresh copies for: ${rejected.map((r) => r.name).slice(0, 2).join(', ')}. Send WhatsApp Portal Invite.`,
    };
  }
  if (mandatoryPending.length > 0) {
    return {
      tone: 'gold',
      title: `Collect & Verify ${mandatoryPending.length} Remaining Mandatory Paper(s)`,
      detail: `Next missing: ${mandatoryPending.slice(0, 2).map((d) => d.name).join(' · ')}. Share Client Portal (${c.refId}) for direct upload.`,
    };
  }
  if (bankLogins.length === 0) {
    return {
      tone: 'gold',
      title: 'Vault Ready — Submit to Partner Bank Portal',
      detail: `All mandatory documents verified. Log bank application in Tab 3 and send stamped [${c.refId}] email in Tab 4.`,
    };
  }
  const stg = PIPELINE_STAGES.find((s) => s.code === c.pipelineStage);
  return {
    tone: 'emerald',
    title: `On Track · Stage ${stg?.shortLabel || c.pipelineStage}`,
    detail: stg?.requiredEvidence || 'Monitor bank underwriting SLA and prepare FOL / Valuation follow-up.',
  };
}

export function CoordinatorPage() {
  const { user } = useMeta();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<CaseLoginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'vault' | 'banks' | 'mail' | 'portal'>('overview');
  const [vaultOwnerFilter, setVaultOwnerFilter] = useState<string>('all');

  // Lead Picker & New Case Form
  const [leadsList, setLeadsList] = useState<
    Array<{
      id: number;
      lead_no?: string;
      permanent_ref?: string;
      company?: string;
      phone?: string;
      email?: string;
      target_community?: string;
      employment_type?: string;
      property_value_aed?: number;
      est_value?: number;
    }>
  >([]);
  const [preferredRefId, setPreferredRefId] = useState(() => (searchParams.get('ref') || '').trim().toUpperCase());
  const [sourceLeadId, setSourceLeadId] = useState<number | null>(null);
  const [fullName, setFullName] = useState('');
  /** Sets the document list for the main applicant and every co-applicant. */
  const [employmentType, setEmploymentType] = useState<string>('salaried');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [community, setCommunity] = useState('');
  const [propertyValueAed, setPropertyValueAed] = useState('');
  const [requestedLoanAed, setRequestedLoanAed] = useState('');
  const [preferredBank, setPreferredBank] = useState('Emirates NBD');
  const [coApplicants, setCoApplicants] = useState<Array<{ fullName: string; relationshipToMain: string; phone: string }>>([]);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);

  // Tab 3: Multi-Bank Application Tracker Form
  const [blBank, setBlBank] = useState('Emirates NBD');
  const [blStatus, setBlStatus] = useState<string>('Emailed to Bank');
  const [teamMembers, setTeamMembers] = useState<Array<{ id: number; name: string; role?: string }>>([]);
  const [blRef, setBlRef] = useState('');
  const [blRmName, setBlRmName] = useState('');
  const [blRmEmail, setBlRmEmail] = useState('');
  const [blRmPhone, setBlRmPhone] = useState('');
  const [blFolAmt, setBlFolAmt] = useState('');
  const [blFolDate, setBlFolDate] = useState('');

  // Tab 4: Outbound Bank Mail Composer + Inbound Revert Mail Analyzer
  const [outBank, setOutBank] = useState('Emirates NBD');
  const [outToEmail, setOutToEmail] = useState('');
  const [outSubject, setOutSubject] = useState('New UAE Mortgage Application Submission');
  const [outBody, setOutBody] = useState(
    'Dear Mortgage Desk,\n\nPlease find attached the complete CBUAE underwriting pack and corporate information sheet for pre-approval review.\n\nRegards,\nBetterway Mortgage Broker L.L.C',
  );
  const [inBank, setInBank] = useState('Emirates NBD');
  const [inFromEmail, setInFromEmail] = useState('');
  const [inSubject, setInSubject] = useState('');
  const [inBody, setInBody] = useState('');
  const [lastRevertAnalysis, setLastRevertAnalysis] = useState<{
    intent: string;
    requestedDocuments: string[];
    urgency: string;
    summary: string;
  } | null>(null);

  // Modals & Busy
  const [busy, setBusy] = useState(false);
  const [copiedPortal, setCopiedPortal] = useState(false);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewDocTarget | null>(null);

  const scope = getCaseLoginScope(user);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ ok?: boolean; caseLogins?: CaseLoginItem[] }>('/api/v1/case-logins');
      const list = Array.isArray(res?.caseLogins) ? res.caseLogins : [];
      setRows(list);
      setActiveCaseId((prev) => (prev && list.some((c) => String(c.id) === String(prev)) ? prev : list[0]?.id ?? null));
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
    apiGet<{ rows?: typeof leadsList }>('/api/e/leads?limit=80')
      .then((res) => {
        if (res?.rows) setLeadsList(res.rows);
      })
      .catch(() => {});
  }, [load]);

  useEffect(() => {
    apiGet<{ members?: Array<{ id: number; name: string; role?: string; party_id?: number | null; active?: number }> }>('/api/team')
      .then((res) => {
        const staff = (res?.members || []).filter((m) => !m.party_id && m.active !== 0);
        setTeamMembers(staff.map((m) => ({ id: m.id, name: m.name, role: m.role })));
      })
      .catch(() => {});
  }, []);

  // Auto-load ?case=<id> (links from notifications) and ?ref= permanent reference
  useEffect(() => {
    const caseParam = (searchParams.get('case') || '').trim();
    if (caseParam) setActiveCaseId(caseParam);
    const urlRef = (searchParams.get('ref') || '').trim().toUpperCase();
    if (!urlRef) return;
    setPreferredRefId(urlRef);
    apiGet<{
      found?: boolean;
      lead?: {
        id?: number;
        company?: string;
        phone?: string;
        email?: string;
        target_community?: string;
        property_value_aed?: number;
        est_value?: number;
      };
      caseLogin?: { id?: string };
    }>(`/api/v1/permanent-ref/${encodeURIComponent(urlRef)}`)
      .then((res) => {
        if (!res?.found) return;
        if (res.caseLogin?.id) setActiveCaseId(String(res.caseLogin.id));
        if (!res.lead) return;
        if (res.lead.id) setSourceLeadId(res.lead.id);
        if (res.lead.company) setFullName(res.lead.company);
        if (res.lead.phone) setPhone(res.lead.phone);
        if (res.lead.email) setEmail(res.lead.email);
        if (res.lead.target_community) setCommunity(res.lead.target_community);
        if (res.lead.property_value_aed && Number(res.lead.property_value_aed) > 0) {
          setPropertyValueAed(String(Math.round(Number(res.lead.property_value_aed))));
        }
        if (res.lead.est_value && Number(res.lead.est_value) > 0) {
          setRequestedLoanAed(String(Math.round(Number(res.lead.est_value))));
        }
      })
      .catch(() => {});
  }, [searchParams]);

  const activeCase = useMemo(
    () => rows.find((r) => String(r.id) === String(activeCaseId)) || null,
    [rows, activeCaseId],
  );

  async function createLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return;
    const propVal = Number(propertyValueAed);
    const loanVal = Number(requestedLoanAed);
    if (!Number.isFinite(propVal) || propVal <= 0) {
      toast.warn('Enter the property value (AED) — it drives LTV and every bank submission');
      return;
    }
    if (!Number.isFinite(loanVal) || loanVal < 0 || loanVal > propVal) {
      toast.warn('Enter the requested loan (AED), not more than the property value');
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<{ ok?: boolean; caseLogin?: CaseLoginItem; tempPassword?: string }>('/api/v1/case-logins', {
        preferredRefId: preferredRefId.trim().toUpperCase() || undefined,
        permanentRef: preferredRefId.trim().toUpperCase() || undefined,
        sourceLeadId: sourceLeadId ?? undefined,
        propertyDetails: {
          emirate: 'Dubai',
          community: community.trim() || undefined,
          propertyValueAed: propVal,
          requestedLoanAed: loanVal,
          preferredBanks: [preferredBank],
          tenureYears: 25,
          isFirstHome: true,
          isOffPlan: false,
        },
        mainApplicant: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          residency: employmentType.startsWith('non_resident') ? 'Non-Resident' : 'UAE Resident (Expat)',
          employmentType,
        },
        coApplicants: coApplicants
          .filter((c) => c.fullName.trim())
          .map((c) => ({
            fullName: c.fullName.trim(),
            relationshipToMain: c.relationshipToMain.trim() || undefined,
            phone: c.phone.trim() || undefined,
          })),
        pipelineStage: '04_COLLECT_PAPERS',
      });
      setFullName('');
      setEmploymentType('salaried');
      setCoApplicants([]);
      setPreferredRefId('');
      setSourceLeadId(null);
      if (res?.caseLogin?.id) setActiveCaseId(String(res.caseLogin.id));
      setCreatedNotice(
        `Created ${res?.caseLogin?.refId || 'Case Login'}${res?.tempPassword ? ` · Client Portal Temp Password: ${res.tempPassword}` : ''}`,
      );
      toast.success(`Case Login ${res?.caseLogin?.refId || ''} registered`);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function advanceStage(row: CaseLoginItem, pipelineStage: string) {
    try {
      const res = await apiPatch<{ warnings?: string[] }>(`/api/v1/case-logins/${row.id}`, { pipelineStage, allowStageRollback: true });
      toast.success(`${row.refId} updated to ${pipelineStage}`);
      if (res?.warnings?.length) toast.warn(res.warnings.join(' · '), 'Stage moved, but the file is missing');
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function updateDocStatus(row: CaseLoginItem, doc: CaseLoginDoc, status: CaseLoginDoc['status'], notes?: string) {
    try {
      await apiPatch(`/api/v1/case-logins/${row.id}`, {
        documentUpdate: { docId: String(doc.id), status, notes },
      });
      toast.success(`${doc.name} marked ${status}`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function handleStaffDocUpload(row: CaseLoginItem, doc: CaseLoginDoc, file: File) {
    setBusy(true);
    try {
      await uploadFile(`/api/v1/case-logins/${row.id}/documents`, file, { docId: String(doc.id) });
      toast.success(`Uploaded ${file.name} for ${doc.name}`);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function assignCoordinator(row: CaseLoginItem, userId: number | null) {
    setBusy(true);
    try {
      await apiPatch(`/api/v1/case-logins/${row.id}`, { coordinatorUserId: userId });
      toast.success(userId ? 'Coordinator assigned — the case team has been notified' : 'Coordinator removed');
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function updateBankDocRequest(row: CaseLoginItem, req: BankDocRequest, status: 'PENDING' | 'RECEIVED' | 'SENT_TO_BANK' | 'WAIVED') {
    setBusy(true);
    try {
      await apiPatch(`/api/v1/case-logins/${row.id}`, { bankDocRequest: { id: req.id, status } });
      toast.success(`${req.bankName} · ${req.docName}: ${status.replace(/_/g, ' ').toLowerCase()}`);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function saveBankApplication(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCase) return;
    setBusy(true);
    try {
      await apiPatch(`/api/v1/case-logins/${activeCase.id}`, {
        bankLogin: {
          bankName: blBank,
          status: blStatus,
          bankPortalRef: blRef.trim() || undefined,
          rmName: blRmName.trim() || undefined,
          rmEmail: blRmEmail.trim() || undefined,
          rmPhone: blRmPhone.trim() || undefined,
          folAmountAed: blFolAmt ? Number(blFolAmt) : undefined,
          folDate: blFolDate || undefined,
        },
      });
      setBlRef('');
      setBlFolAmt('');
      toast.success(`${blBank} application tracker updated`);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function sendOutboundBankMail(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCase) return;
    setBusy(true);
    try {
      const res = await apiPost<{ delivery?: { sent: boolean; error?: string } }>(`/api/v1/case-logins/${activeCase.id}/bank-mail`, {
        direction: 'OUTBOUND_TO_BANK',
        bankName: outBank,
        toEmail: outToEmail.trim(),
        subject: outSubject.trim(),
        body: outBody.trim(),
      });
      if (res?.delivery?.sent) {
        toast.success(`Sent to ${outToEmail.trim()} with [${activeCase.refId}] in the subject, and logged on the bank's timeline.`);
      } else if (res?.delivery?.error && !/not set up/i.test(res.delivery.error)) {
        toast.warn(`Logged on the case, but sending failed: ${res.delivery.error}. Use Open in Mail to send it yourself.`);
      } else {
        toast.success(`Logged on the case. Email sending is not set up, so send it from your mailbox with Open in Mail.`);
      }
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function analyzeInboundBankRevert(save: boolean) {
    if (!activeCase) return;
    setBusy(true);
    try {
      const res = await apiPost<{
        analysis?: { intent: string; requestedDocuments: string[]; urgency: string; summary: string };
      }>(`/api/v1/case-logins/${activeCase.id}/bank-mail`, {
        direction: 'INBOUND_FROM_BANK',
        bankName: inBank,
        fromEmail: inFromEmail.trim(),
        subject: `[${activeCase.refId}] ${inSubject.trim()}`,
        body: inBody.trim(),
        save,
      });
      if (res?.analysis) setLastRevertAnalysis(res.analysis);
      toast.success(save ? 'Inbound bank revert parsed & logged to case thread' : 'Bank revert analyzed (preview)');
      if (save) await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  function openCorporateInfoSheet(c: CaseLoginItem) {
    const docs = c.documents || [];
    const verified = docs.filter((d) => d.status === 'verified').length;
    setStudioDoc({
      title: `Corporate Mortgage Information Sheet — ${c.mainApplicant?.fullName || 'Borrower'}`,
      docCategory: 'COORDINATOR CASE LOGIN PACK',
      referenceCode: c.refId,
      clientName: c.mainApplicant?.fullName,
      advisorName: c.createdByName || user?.name || 'Betterway Operations',
      advisorEmail: user?.email || 'info@betterwaymortgages.ae',
      executiveSummary: `Official Case Login Information Sheet (${c.refId}) prepared under CBUAE & PDPL guidelines. Property in ${c.propertyDetails?.community || 'Dubai'} valued at ${fmtMoney(c.propertyDetails?.propertyValueAed || 0)} with requested facility ${fmtMoney(c.propertyDetails?.requestedLoanAed || 0)}.`,
      metrics: [
        { label: 'Property Value', value: fmtMoney(c.propertyDetails?.propertyValueAed || 0), hint: c.propertyDetails?.emirate || 'Dubai' },
        { label: 'Requested Loan', value: fmtMoney(c.propertyDetails?.requestedLoanAed || 0), hint: `LTV ${c.propertyDetails?.ltvPct ?? 80}%` },
        { label: 'Pipeline Stage', value: c.pipelineStage.replace(/^\d+_/, ''), hint: `${(c.bankLogins || []).length} bank(s)` },
        { label: 'Document Vault', value: `${verified}/${docs.length}`, hint: 'Verified papers' },
      ],
      sections: [
        {
          id: 'borrower-details',
          title: 'Main Applicant & Co-Applicants',
          type: 'kv',
          kv: [
            { label: 'Main Applicant Full Name', value: c.mainApplicant?.fullName || '—' },
            { label: 'Mobile / Email', value: `${c.mainApplicant?.phone || '—'} · ${c.mainApplicant?.email || c.mainApplicant?.workEmail || '—'}` },
            { label: 'Residency & Employment', value: `${c.mainApplicant?.residency || 'UAE Resident'} · ${employmentProfileLabel(c.mainApplicant?.employmentType)}` },
            ...(coApplicantsOf(c).length
              ? coApplicantsOf(c).map((co, i) => ({
                  label: `Co-Applicant ${i + 1}`,
                  value: `${co.fullName} (${co.relationshipToMain || 'Joint'})${co.phone ? ` · ${co.phone}` : ''}`,
                }))
              : [{ label: 'Co-Applicants', value: 'Single Applicant' }]),
            { label: 'Community / Building', value: `${c.propertyDetails?.community || 'Dubai'} ${c.propertyDetails?.projectOrBuilding || ''}`.trim() },
            { label: 'Transaction & Tenure', value: `${c.propertyDetails?.transactionType || 'Resale'} · ${c.propertyDetails?.tenureYears || 25} Years` },
          ],
        },
        {
          id: 'bank-tracker',
          title: 'Multi-Bank Application Tracker',
          type: 'table',
          headers: ['Partner Bank', 'Status', 'Portal Ref #', 'RM Contact', 'FOL Amount'],
          rows:
            (c.bankLogins || []).length > 0
              ? (c.bankLogins || []).map((b) => [
                  b.bankName,
                  b.status,
                  b.bankPortalRef || '—',
                  [b.rmName, b.rmEmail].filter(Boolean).join(' · ') || '—',
                  b.folAmountAed ? fmtMoney(b.folAmountAed) : '—',
                ])
              : [['Pending bank login', 'Prepared', '—', '—', '—']],
        },
        {
          id: 'doc-vault',
          title: 'CBUAE Document Checklist (All Applicants)',
          type: 'table',
          headers: ['Owner', 'Category', 'Document', 'Mandatory', 'Status'],
          rows: docs.map((d) => [documentOwnerLabel(d.owner, c), d.category, d.name, d.mandatory ? 'Yes' : 'Optional', d.status.toUpperCase()]),
        },
      ],
    });
  }

  function buildPortalInviteMessage(c: CaseLoginItem): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : `https://os.${BW_COMPANY_PRIMARY_WEBSITE}`;
    const portalUrl = `${origin}/portal?ref=${encodeURIComponent(c.refId)}`;
    return [
      `Hello ${c.mainApplicant?.fullName || 'Client'},`,
      '',
      `Your secure Betterway Mortgages Client Document Portal is now active.`,
      `• Permanent Reference #: *${c.refId}*`,
      `• Portal Link: ${portalUrl}`,
      '',
      `Please sign in with your Reference # (${c.refId}) to upload your KYC & income papers directly to our encrypted vault.`,
      '',
      `— ${BW_COMPANY_NAME} (AED 0 Client Broker Fee)`,
    ].join('\n');
  }

  async function copyPortalInvite(c: CaseLoginItem) {
    const msg = buildPortalInviteMessage(c);
    try {
      await navigator.clipboard.writeText(msg);
    } catch {
      /* ignore */
    }
    setCopiedPortal(true);
    toast.success('WhatsApp Client Portal invite copied');
    window.setTimeout(() => setCopiedPortal(false), 2000);
  }

  const activeGuidance = activeCase ? computeNextStepGuidance(activeCase) : null;
  const activeDocs = activeCase?.documents || [];
  const shownVaultOwner = activeDocs.some((d) => d.owner === vaultOwnerFilter) ? vaultOwnerFilter : 'all';
  const filteredDocs = activeDocs.filter((d) => shownVaultOwner === 'all' || d.owner === shownVaultOwner);
  const verifiedDocsTotal = rows.reduce((s, r) => s + (r.documents || []).filter((d) => d.status === 'verified').length, 0);
  const pendingRevertsTotal = rows.reduce(
    (s, r) => s + (r.bankAdditionalDocRequests || []).filter((x) => x.status === 'PENDING').length,
    0,
  );

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Coordinator Operations Desk"
        title="Case Logins & 5-Tab Bank Portal Coordinator"
        subtitle="Permanent BW-REF case logins, smart next-step guidance, 18-doc vault, multi-bank tracker, stamped bank mail & Client Portal invites."
        badge={<StatusBadge status="ACTIVE" label={`Scope: ${String(scope).toUpperCase()}`} />}
        actions={
          <CorporateActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </CorporateActionButton>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Active Case Logins" value={rows.length} hint={`Scope: ${String(scope)}`} tone="navy" />
        <MetricTile label="Docs Verified" value={verifiedDocsTotal} hint="Across active cases" tone="emerald" />
        <MetricTile label="Bank Revert Alerts" value={pendingRevertsTotal} hint="Pending additional docs" tone={pendingRevertsTotal > 0 ? 'red' : 'default'} />
        <MetricTile label="Active Ref Selected" value={activeCase?.refId || '—'} hint={activeCase?.mainApplicant?.fullName || 'Select a case'} tone="gold" />
      </div>

      {createdNotice && (
        <div className="rounded-2xl border border-[#0E6954]/35 bg-[#EDF7F4] p-3.5 text-xs font-mono flex items-center justify-between gap-2">
          <span className="font-bold text-[#0A4A3E]">{createdNotice}</span>
          <button type="button" onClick={() => setCreatedNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* New Case Login Form with Permanent BW-REF Lead Picker */}
      <SectionCard
        title="Open New Case Login (Preserving Permanent BW-REF)"
        actions={
          <select
            value=""
            onChange={(e) => {
              const l = leadsList.find((x) => String(x.id) === e.target.value);
              if (!l) return;
              const ref = (l.permanent_ref || l.lead_no || '').toUpperCase();
              setPreferredRefId(ref);
              setSourceLeadId(l.id);
              if (l.company) setFullName(l.company);
              if (EMPLOYMENT_PROFILE_OPTIONS.some((o) => o.value === l.employment_type)) setEmploymentType(String(l.employment_type));
              if (l.phone) setPhone(l.phone);
              if (l.email) setEmail(l.email);
              if (l.target_community) setCommunity(l.target_community);
              if (l.property_value_aed) setPropertyValueAed(String(Math.round(Number(l.property_value_aed))));
              if (l.est_value) setRequestedLoanAed(String(Math.round(Number(l.est_value))));
              toast.success(`Loaded lead ${ref || l.company}`);
            }}
            className="h-8 max-w-[230px] px-2.5 rounded-lg text-xs border bg-[var(--bwos-surface-2,#F6F4EF)]"
          >
            <option value="">Pick Lead by Permanent Ref #…</option>
            {leadsList.map((l) => (
              <option key={l.id} value={l.id}>
                {(l.permanent_ref || l.lead_no || `L-${l.id}`) + ' — ' + (l.company || 'Lead')}
              </option>
            ))}
          </select>
        }
      >
        <form onSubmit={createLogin} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Main Applicant Full Name" className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border" />
            <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="UAE Mobile" className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border" />
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border" />
            <select value={preferredBank} onChange={(e) => setPreferredBank(e.target.value)} className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border">
              {UAE_BANKS.map((b) => (
                <option key={b.id} value={b.name}>{b.name}</option>
              ))}
            </select>
            <input required min={1} type="number" value={propertyValueAed} onChange={(e) => setPropertyValueAed(e.target.value)} placeholder="Property AED" className="h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" />
            <input required min={0} type="number" value={requestedLoanAed} onChange={(e) => setRequestedLoanAed(e.target.value)} placeholder="Loan AED" className="h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border" />
          </div>

          {coApplicants.length > 0 && (
            <div className="space-y-2 p-3 rounded-xl border border-[#0E6954]/20 bg-[#0E6954]/[0.03]" data-testid="co-applicant-rows">
              {coApplicants.map((co, i) => {
                const setField = (field: 'fullName' | 'relationshipToMain' | 'phone', value: string) =>
                  setCoApplicants((list) => list.map((x, j) => (j === i ? { ...x, [field]: value } : x)));
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 w-28 font-bold text-[#0E6954]">
                      <Users className="w-3.5 h-3.5" /> Co-Applicant {i + 1}
                    </span>
                    <input
                      required
                      minLength={2}
                      value={co.fullName}
                      onChange={(e) => setField('fullName', e.target.value)}
                      placeholder="Full Name"
                      aria-label={`Co-applicant ${i + 1} full name`}
                      className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border"
                    />
                    <input
                      value={co.relationshipToMain}
                      onChange={(e) => setField('relationshipToMain', e.target.value)}
                      placeholder="Relationship"
                      aria-label={`Co-applicant ${i + 1} relationship`}
                      className="h-9 w-32 px-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border"
                    />
                    <input
                      value={co.phone}
                      onChange={(e) => setField('phone', e.target.value)}
                      placeholder="UAE Mobile (optional)"
                      aria-label={`Co-applicant ${i + 1} mobile`}
                      className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border"
                    />
                    <button
                      type="button"
                      onClick={() => setCoApplicants((list) => list.filter((_, j) => j !== i))}
                      aria-label={`Remove co-applicant ${i + 1}`}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-black/15 hover:border-rose-500 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
              <p className="text-[11px] opacity-75">
                Each co-applicant is asked for the same{' '}
                {buildApplicantChecklist(employmentType).filter((d) => d.owner === 'main_applicant').length} documents as the main applicant, set by
                the employment choice. Property documents are asked once for the case.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                value={preferredRefId}
                onChange={(e) => setPreferredRefId(e.target.value.toUpperCase())}
                placeholder="Permanent Ref # (BW-REF-…)"
                aria-label="Permanent Ref #"
                className="h-9 w-48 px-3 rounded-xl font-mono font-bold bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/50 placeholder:text-[#D7B158]/50"
              />
              <input value={community} onChange={(e) => setCommunity(e.target.value)} placeholder="Community / Project" className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border" />
              <label className="inline-flex items-center gap-2 font-semibold">
                Employment
                <select
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value)}
                  aria-label="Main applicant employment"
                  title="Sets the documents asked from the main applicant and every co-applicant"
                  className="h-9 px-3 rounded-xl font-normal bg-[var(--bwos-surface-2,#F6F4EF)] border"
                >
                  {EMPLOYMENT_PROFILE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={coApplicants.length >= MAX_CO_APPLICANTS}
                onClick={() =>
                  setCoApplicants((list) => [...list, { fullName: '', relationshipToMain: list.length ? '' : 'Spouse', phone: '' }])
                }
                title={coApplicants.length >= MAX_CO_APPLICANTS ? `Up to ${MAX_CO_APPLICANTS} co-applicants` : undefined}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#0E6954]/40 text-[#0E6954] font-semibold hover:bg-[#0E6954]/5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add Co-Applicant
              </button>
            </div>
            <CorporateActionButton type="submit" variant="primary" size="sm" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
              Create Case Login
            </CorporateActionButton>
          </div>
        </form>
      </SectionCard>

      {/* Master-Detail Coordinator Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Case List */}
        <SectionCard
          className="lg:col-span-4"
          title={
            <span className="inline-flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#0E6954]" /> Active Cases ({rows.length})
            </span>
          }
        >
          {loading ? (
            <SkeletonRows rows={5} />
          ) : rows.length === 0 ? (
            <div className="p-6 text-center text-xs opacity-70">No case logins yet. Create one above.</div>
          ) : (
            <div className="space-y-2 max-h-[42rem] overflow-y-auto pr-1 text-xs">
              {rows.map((r) => {
                const selected = String(r.id) === String(activeCaseId);
                const docs = r.documents || [];
                const ver = docs.filter((d) => d.status === 'verified').length;
                const guide = computeNextStepGuidance(r);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveCaseId(String(r.id))}
                    className={`w-full text-left p-3 rounded-xl border transition cursor-pointer space-y-1.5 ${
                      selected
                        ? 'bg-[#070E1A] text-white border-[#D7B158]'
                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.08))] hover:border-[#0E6954]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#D7B158]/20 text-[#D7B158]">
                        {r.refId}
                      </span>
                      <span className="text-[10px] font-mono opacity-80">Docs {ver}/{docs.length}</span>
                    </div>
                    <div className="font-bold text-sm truncate">{r.mainApplicant?.fullName || 'Borrower'}</div>
                    <div className="text-[11px] opacity-80 truncate">
                      {r.propertyDetails?.community || 'Dubai'} · {fmtMoney(r.propertyDetails?.requestedLoanAed || 0)}
                    </div>
                    <div className="flex items-center justify-between gap-1 pt-1">
                      <StatusPill label={r.pipelineStage.replace(/^\d+_/, '')} tone={guide.tone} />
                      <span className="text-[10px] opacity-75 truncate">{(r.bankLogins || []).length} bank(s)</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </SectionCard>

        {/* Right 5-Tab Case Drawer */}
        <div className="lg:col-span-8 space-y-4">
          {!activeCase ? (
            <SectionCard title="Select a Case Login">
              <div className="p-8 text-center text-xs opacity-70">Choose any active case on the left to inspect its 5-tab Coordinator Drawer.</div>
            </SectionCard>
          ) : (
            <SectionCard
              title={
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] font-mono text-xs">{activeCase.refId}</span>
                  <span>{activeCase.mainApplicant?.fullName}</span>
                  {coApplicantsOf(activeCase).length > 0 && (
                    <span className="text-xs opacity-75">+ {coApplicantsOf(activeCase).map((co) => co.fullName).join(', ')}</span>
                  )}
                </div>
              }
              subtitle={`${activeCase.propertyDetails?.community || 'Dubai'} · Loan ${fmtMoney(activeCase.propertyDetails?.requestedLoanAed || 0)} / Value ${fmtMoney(activeCase.propertyDetails?.propertyValueAed || 0)}`}
              actions={
                <select
                  value={activeCase.pipelineStage}
                  onChange={(e) => advanceStage(activeCase, e.target.value)}
                  aria-label="Update Pipeline Stage"
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold border bg-[var(--bwos-surface-2,#F6F4EF)]"
                >
                  {PIPELINE_STAGES.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.shortLabel}
                    </option>
                  ))}
                </select>
              }
            >
              {/* Smart Next-Step Guidance Banner */}
              {activeGuidance && (
                <div
                  className={`mb-4 p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    activeGuidance.tone === 'red'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : activeGuidance.tone === 'gold'
                        ? 'bg-[#FAF5E8] border-[#E6D6AA] text-[#5B4D2A]'
                        : 'bg-[#EDF7F4] border-[#C5E4DA] text-[#0A4A3E]'
                  }`}
                >
                  {activeGuidance.tone === 'red' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold">{activeGuidance.title}</div>
                    <div className="opacity-90 mt-0.5">{activeGuidance.detail}</div>
                  </div>
                </div>
              )}

              {/* 5-Tab Case Drawer Rail */}
              <div className="mb-4">
                <AnimatedTabRail
                  layoutIdPrefix="coordinator-case-drawer"
                  value={drawerTab}
                  onChange={setDrawerTab}
                  tabs={[
                    { id: 'overview', label: '1. Overview & Info Sheet' },
                    { id: 'vault', label: '2. Document Vault', count: activeDocs.length },
                    { id: 'banks', label: '3. Multi-Bank Tracker', count: (activeCase.bankLogins || []).length },
                    { id: 'mail', label: '4. Bank Mail & Reverts', count: (activeCase.bankMailThread || []).length },
                    { id: 'portal', label: '5. Client Portal & WA' },
                  ]}
                />
              </div>

              {/* TAB 1: Overview & Corporate Info Sheet */}
              {drawerTab === 'overview' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3 rounded-xl border bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center gap-2" data-testid="case-coordinator">
                    <span className="font-bold text-[#0E6954] uppercase text-[10.5px]">Coordinator</span>
                    <strong>{activeCase.coordinatorName || 'Not assigned'}</strong>
                    <span className="opacity-70">· Advisor: {activeCase.createdByName || '—'}</span>
                    {(scope === 'OWNER_ALL_COMPANY' || scope === 'OPERATIONS_TEAM_DESK' || scope === 'TEAM_MANAGER_DESK') && (
                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        {user?.id && Number(activeCase.coordinatorUserId) !== Number(user.id) && (
                          <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => assignCoordinator(activeCase, Number(user.id))}>
                            Take over as coordinator
                          </CorporateActionButton>
                        )}
                        {teamMembers.length > 0 && (
                          <select
                            value={activeCase.coordinatorUserId ? String(activeCase.coordinatorUserId) : ''}
                            onChange={(e) => assignCoordinator(activeCase, e.target.value ? Number(e.target.value) : null)}
                            className="h-8 px-2 rounded-lg bg-white border"
                            aria-label="Assign coordinator"
                          >
                            <option value="">— Unassigned —</option>
                            {teamMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}{m.role ? ` (${m.role})` : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap justify-end">
                    <CorporateActionButton
                      variant="obsidian"
                      size="sm"
                      icon={<FileText className="w-3.5 h-3.5" />}
                      onClick={() => openCorporateInfoSheet(activeCase)}
                    >
                      Printable Corporate Info Sheet
                    </CorporateActionButton>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
                      <div className="font-bold text-[#0E6954] uppercase text-[10.5px]">Main Applicant & Co-Applicants</div>
                      <div><strong>Name:</strong> {activeCase.mainApplicant?.fullName}</div>
                      <div><strong>Phone:</strong> {activeCase.mainApplicant?.phone}</div>
                      <div><strong>Email:</strong> {activeCase.mainApplicant?.email || activeCase.mainApplicant?.workEmail || '—'}</div>
                      <div><strong>Employment:</strong> {employmentProfileLabel(activeCase.mainApplicant?.employmentType)} ({activeCase.mainApplicant?.residency || 'UAE Resident'})</div>
                      {coApplicantsOf(activeCase).map((co, i) => (
                        <div key={i} className="pt-1.5 border-t border-black/10">
                          <strong>Co-Applicant {i + 1}:</strong> {co.fullName} ({co.relationshipToMain || 'Joint'})
                          {co.phone ? ` · ${co.phone}` : ''}
                        </div>
                      ))}
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
                      <div className="font-bold text-[#0E6954] uppercase text-[10.5px]">Property & Facility Terms</div>
                      <div><strong>Location:</strong> {activeCase.propertyDetails?.community || 'Dubai'}, {activeCase.propertyDetails?.emirate || 'Dubai'}</div>
                      <div><strong>Property Value:</strong> <span className="font-mono font-bold">{fmtMoney(activeCase.propertyDetails?.propertyValueAed || 0)}</span></div>
                      <div><strong>Requested Loan:</strong> <span className="font-mono font-bold text-[#0E6954]">{fmtMoney(activeCase.propertyDetails?.requestedLoanAed || 0)}</span></div>
                      <div><strong>Tenure / LTV:</strong> {activeCase.propertyDetails?.tenureYears || 25} yrs · {activeCase.propertyDetails?.ltvPct ?? 80}% LTV</div>
                      <div><strong>Preferred Banks:</strong> {(activeCase.propertyDetails?.preferredBanks || []).join(', ') || 'TBD'}</div>
                    </div>
                  </div>
                  {(activeCase.stageHistory || []).length > 0 && (
                    <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
                      <div className="font-bold text-[10.5px] uppercase text-[#516075]">Audit Stage History</div>
                      {(activeCase.stageHistory || []).slice(-5).map((sh, i) => (
                        <div key={i} className="flex flex-wrap justify-between gap-2 text-[11px] border-b border-black/5 pb-1 last:border-0">
                          <span><strong>{sh.stage}</strong> — {sh.note || 'Updated'} ({sh.updatedBy})</span>
                          <span className="font-mono opacity-70">{String(sh.updatedAt || '').slice(0, 16)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Document Vault (main applicant, each co-applicant, property) */}
              {drawerTab === 'vault' && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[['all', 'All Docs'] as const, ...documentOwnerTabs(activeDocs).map((t) => [t.owner, t.label] as const)].map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setVaultOwnerFilter(k)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                            shownVaultOwner === k ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-black/10'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono font-bold text-[#0E6954]">
                      {activeDocs.filter((d) => d.status === 'verified').length}/{activeDocs.length} Verified
                    </span>
                  </div>

                  <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
                    {filteredDocs.map((doc) => {
                      const recDays = recencyDaysForDoc(doc.name);
                      const fileUrl = `/api/v1/case-logins/${encodeURIComponent(activeCase.id)}/documents/${encodeURIComponent(doc.id)}/file`;
                      return (
                        <div
                          key={doc.id}
                          className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold">{doc.name}</span>
                              {doc.mandatory && <StatusPill label="Mandatory" tone="gold" />}
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/5">≤ {recDays}d</span>
                            </div>
                            <div className="text-[10.5px] opacity-75 mt-0.5">
                              {documentOwnerLabel(doc.owner, activeCase)} · {doc.category}
                              {doc.fileName ? ` · File: ${doc.fileName}` : ''}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={doc.status} />
                            <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/15 text-[11px] font-semibold cursor-pointer hover:border-[#0E6954]">
                              <Upload className="w-3 h-3" /> Upload
                              <input
                                type="file"
                                className="hidden"
                                onChange={(ev) => {
                                  const f = ev.target.files?.[0];
                                  if (f) handleStaffDocUpload(activeCase, doc, f);
                                  ev.target.value = '';
                                }}
                              />
                            </label>
                            {doc.hasFile && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewTarget({
                                      caseId: activeCase.id,
                                      docId: doc.id,
                                      docName: doc.name,
                                      fileName: doc.fileName,
                                      mimeType: doc.mimeType,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/15 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" /> Preview
                                </button>
                                <button
                                  type="button"
                                  onClick={() => downloadAuthFile(fileUrl, doc.fileName || 'document.pdf').catch((e) => toast.error(e))}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-black/15 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => updateDocStatus(activeCase, doc, 'verified')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0E6954] text-white text-[11px] font-semibold cursor-pointer"
                              title="Verify document"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Verify
                            </button>
                            <button
                              type="button"
                              onClick={() => updateDocStatus(activeCase, doc, 'rejected', 'Please upload a clearer / recent copy')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                              title="Reject document"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 3: Multi-Bank Application Tracker */}
              {drawerTab === 'banks' && (
                <div className="space-y-4 text-xs">
                  <form onSubmit={saveBankApplication} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border space-y-2.5">
                    <div className="font-bold text-sm flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-[#0E6954]" /> Log / Update Parallel Bank Submission
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select value={blBank} onChange={(e) => setBlBank(e.target.value)} className="h-8 px-2 rounded-lg bg-white border">
                        {UAE_BANKS.map((b) => (
                          <option key={b.id} value={b.name}>{b.name}</option>
                        ))}
                      </select>
                      <select value={blStatus} onChange={(e) => setBlStatus(e.target.value)} className="h-8 px-2 rounded-lg bg-white border">
                        {BANK_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                      <input value={blRef} onChange={(e) => setBlRef(e.target.value)} placeholder="Bank Portal Ref #" className="h-8 px-2 rounded-lg font-mono bg-white border" />
                      <input value={blRmName} onChange={(e) => setBlRmName(e.target.value)} placeholder="RM Name" className="h-8 px-2 rounded-lg bg-white border" />
                      <input value={blRmEmail} onChange={(e) => setBlRmEmail(e.target.value)} placeholder="RM Email" className="h-8 px-2 rounded-lg bg-white border" />
                      <input value={blRmPhone} onChange={(e) => setBlRmPhone(e.target.value)} placeholder="RM Mobile" className="h-8 px-2 rounded-lg bg-white border" />
                      <input type="number" value={blFolAmt} onChange={(e) => setBlFolAmt(e.target.value)} placeholder="FOL Approved AED" className="h-8 px-2 rounded-lg font-mono bg-white border" />
                      <input type="date" value={blFolDate} onChange={(e) => setBlFolDate(e.target.value)} className="h-8 px-2 rounded-lg bg-white border" />
                      <CorporateActionButton type="submit" variant="primary" size="sm" loading={busy}>
                        Save Bank Status
                      </CorporateActionButton>
                    </div>
                  </form>

                  <div className="space-y-2">
                    {(activeCase.bankLogins || []).length === 0 ? (
                      <div className="p-5 text-center opacity-70 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                        No parallel bank submissions logged yet for {activeCase.refId}.
                      </div>
                    ) : (
                      (activeCase.bankLogins || []).map((b, i) => {
                        const bankKey = b.bankName.toLowerCase();
                        const reqs = (activeCase.bankAdditionalDocRequests || []).filter((r) => r.bankName.toLowerCase() === bankKey);
                        const openReqs = reqs.filter((r) => r.status === 'PENDING' || r.status === 'RECEIVED');
                        const mails = (activeCase.bankMailThread || []).filter((m) => m.bankName.toLowerCase() === bankKey);
                        return (
                          <div key={b.id || i} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border space-y-2" data-testid="bank-tracker-card">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="font-bold text-sm">{b.bankName}</div>
                                <div className="text-[11px] opacity-75">
                                  Ref: <strong className="font-mono">{b.bankPortalRef || 'Pending'}</strong>
                                  {b.rmName ? ` · RM: ${b.rmName}` : ''}
                                  {b.rmEmail ? ` (${b.rmEmail})` : ''}
                                  {` · ${mails.length} email(s)`}
                                  {b.lastEvent ? ` · Last: ${b.lastEvent} (${String(b.lastEventAt || '').slice(0, 10)})` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {b.folAmountAed ? (
                                  <span className="font-mono font-bold text-[#0E6954]">
                                    FOL: {fmtMoney(b.folAmountAed)} {b.folDate ? `(${b.folDate})` : ''}
                                  </span>
                                ) : null}
                                <StatusPill
                                  label={b.status}
                                  tone={
                                    b.status.includes('FOL') || b.status.includes('Pre-Approved') || b.status === 'Disbursed'
                                      ? 'emerald'
                                      : b.status.includes('Revert') || b.status === 'Declined' || b.status === 'Withdrawn'
                                        ? 'red'
                                        : 'gold'
                                  }
                                />
                              </div>
                            </div>
                            {openReqs.length > 0 && (
                              <div className="space-y-1">
                                <div className="font-semibold text-[11px]">Documents this bank asked for</div>
                                {openReqs.map((r) => (
                                  <div key={r.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${r.status === 'PENDING' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                                      {r.status === 'PENDING' ? 'Waiting for client' : 'Received — send to bank'}
                                    </span>
                                    <span>{r.docName}</span>
                                    <span className="opacity-60">asked {String(r.requestedAt || '').slice(0, 10)}</span>
                                    <span className="ml-auto flex gap-1">
                                      {r.status === 'PENDING' && (
                                        <button type="button" className="underline cursor-pointer" onClick={() => updateBankDocRequest(activeCase, r, 'RECEIVED')}>
                                          Received
                                        </button>
                                      )}
                                      <button type="button" className="underline cursor-pointer" onClick={() => updateBankDocRequest(activeCase, r, 'SENT_TO_BANK')}>
                                        Sent to bank
                                      </button>
                                      <button type="button" className="underline cursor-pointer opacity-70" onClick={() => updateBankDocRequest(activeCase, r, 'WAIVED')}>
                                        Waived
                                      </button>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {(b.history || []).length > 0 && (
                              <details className="text-[11px]">
                                <summary className="cursor-pointer font-semibold">Timeline ({(b.history || []).length})</summary>
                                <ul className="mt-1 space-y-0.5">
                                  {(b.history || []).slice(0, 20).map((h, hi) => (
                                    <li key={hi} className="flex flex-wrap gap-2">
                                      <span className="font-mono opacity-60">{String(h.at || '').slice(0, 16).replace('T', ' ')}</span>
                                      <span>{h.event}</span>
                                      {h.toStatus ? <strong>{h.fromStatus} → {h.toStatus}</strong> : null}
                                      <span className="opacity-60">by {h.by}</span>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: Bank Mail Thread & Revert Analyzer */}
              {drawerTab === 'mail' && (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Outbound Bank Mail Composer */}
                    <form onSubmit={sendOutboundBankMail} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border space-y-2">
                      <div className="font-bold text-sm flex items-center gap-1.5">
                        <Send className="w-3.5 h-3.5 text-[#0E6954]" /> Outbound Bank Mail Composer
                      </div>
                      <div className="text-[10.5px] text-[#0E6954] font-mono">
                        Auto-stamps [{activeCase.refId}] in subject line
                      </div>
                      <input value={outBank} onChange={(e) => setOutBank(e.target.value)} placeholder="Bank Name" className="w-full h-8 px-2.5 rounded-lg bg-white border" />
                      <input value={outToEmail} onChange={(e) => setOutToEmail(e.target.value)} placeholder="Bank RM Email" className="w-full h-8 px-2.5 rounded-lg bg-white border" />
                      <input value={outSubject} onChange={(e) => setOutSubject(e.target.value)} placeholder="Subject" className="w-full h-8 px-2.5 rounded-lg bg-white border" />
                      <textarea rows={4} value={outBody} onChange={(e) => setOutBody(e.target.value)} className="w-full p-2 rounded-lg bg-white border" />
                      <div className="flex flex-wrap items-center gap-2">
                        <CorporateActionButton type="submit" variant="primary" size="sm" loading={busy} icon={<Send className="w-3.5 h-3.5" />}>
                          Send & Log Bank Mail
                        </CorporateActionButton>
                        <a
                          className="underline text-[11px]"
                          href={`mailto:${encodeURIComponent(outToEmail.trim())}?subject=${encodeURIComponent(
                            outSubject.toUpperCase().includes(activeCase.refId.toUpperCase()) ? outSubject : `[${activeCase.refId}] ${outSubject}`,
                          )}&body=${encodeURIComponent(outBody)}`}
                        >
                          Open in Mail
                        </a>
                      </div>
                      <p className="text-[10.5px] opacity-70">
                        The email is recorded on this case and on the bank's timeline. When email sending (SMTP) is set up in Settings it is also sent; otherwise send it from your mailbox with Open in Mail. Keep the [{activeCase.refId}] tag so the bank's reply is matched back to this case.
                      </p>
                    </form>

                    {/* Inbound Bank Revert Mail Analyzer */}
                    <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border space-y-2">
                      <div className="font-bold text-sm flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#D7B158]" /> Inbound Bank Revert Mail Analyzer
                      </div>
                      <p className="text-[10.5px] opacity-75">Paste bank underwriting revert email to extract intent & structured missing-doc action items.</p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input value={inBank} onChange={(e) => setInBank(e.target.value)} placeholder="Bank Name" className="h-8 px-2 rounded-lg bg-white border" />
                        <input value={inFromEmail} onChange={(e) => setInFromEmail(e.target.value)} placeholder="From Email" className="h-8 px-2 rounded-lg bg-white border" />
                      </div>
                      <input value={inSubject} onChange={(e) => setInSubject(e.target.value)} placeholder="Revert Subject" className="w-full h-8 px-2.5 rounded-lg bg-white border" />
                      <textarea rows={3} value={inBody} onChange={(e) => setInBody(e.target.value)} placeholder="Paste the bank's email text" className="w-full p-2 rounded-lg bg-white border" />
                      <div className="flex flex-wrap gap-2">
                        <CorporateActionButton variant="secondary" size="sm" loading={busy} onClick={() => analyzeInboundBankRevert(false)}>
                          Analyze Only
                        </CorporateActionButton>
                        <CorporateActionButton variant="gold" size="sm" loading={busy} onClick={() => analyzeInboundBankRevert(true)}>
                          Analyze & Log to Case
                        </CorporateActionButton>
                      </div>
                      {lastRevertAnalysis && (
                        <div className="p-2.5 rounded-lg bg-white border border-[#D7B158] space-y-1">
                          <div className="flex items-center justify-between">
                            <strong>{lastRevertAnalysis.intent}</strong>
                            <StatusPill label={lastRevertAnalysis.urgency} tone={lastRevertAnalysis.urgency === 'HIGH' ? 'red' : 'gold'} />
                          </div>
                          <div className="text-[11px]">{lastRevertAnalysis.summary}</div>
                          {lastRevertAnalysis.requestedDocuments.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {lastRevertAnalysis.requestedDocuments.map((d) => (
                                <span key={d} className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                                  Missing: {d}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Threaded Bank Emails */}
                  <div className="space-y-2">
                    <div className="font-bold">Case Bank Mail Thread ({(activeCase.bankMailThread || []).length})</div>
                    {(activeCase.bankMailThread || []).length === 0 ? (
                      <div className="p-4 text-center opacity-70 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                        No emails logged yet for {activeCase.refId}.
                      </div>
                    ) : (
                      (activeCase.bankMailThread || []).map((m) => (
                        <div key={m.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <StatusPill label={m.direction === 'OUTBOUND_TO_BANK' ? 'OUTBOUND' : 'BANK REVERT'} tone={m.direction === 'OUTBOUND_TO_BANK' ? 'emerald' : 'gold'} />
                              {m.direction === 'OUTBOUND_TO_BANK' && m.delivery && (
                                <StatusPill
                                  label={m.delivery === 'sent' ? 'SENT' : m.delivery === 'failed' ? 'SEND FAILED' : 'LOGGED ONLY'}
                                  tone={m.delivery === 'sent' ? 'emerald' : m.delivery === 'failed' ? 'red' : 'slate'}
                                />
                              )}
                              <strong>{m.subject}</strong>
                            </div>
                            <span className="font-mono text-[10.5px] opacity-70">{String(m.sentAt || '').slice(0, 16)}</span>
                          </div>
                          <div className="text-[11px] opacity-75">{m.bankName} · {m.fromEmail || m.toEmail}</div>
                          {m.delivery === 'failed' && m.deliveryError && (
                            <div className="text-[11px] text-red-600">Not sent: {m.deliveryError}</div>
                          )}
                          <p className="text-xs whitespace-pre-line pt-1">{m.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 5: Client Portal & WhatsApp Invite */}
              {drawerTab === 'portal' && (
                <div className="space-y-4 text-xs">
                  <SpotlightSurface className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D7B158]">
                          Strict Single-Application Client Portal
                        </div>
                        <div className="text-lg font-extrabold font-mono mt-0.5">{activeCase.refId}</div>
                      </div>
                      <StatusPill
                        label={activeCase.clientPortal?.activated ? 'Portal Activated' : 'Awaiting First Sign-In'}
                        tone={activeCase.clientPortal?.activated ? 'emerald' : 'gold'}
                      />
                    </div>
                    <div className="text-xs text-slate-300">
                      Portal URL:{' '}
                      <code className="text-[#ECD9A2] font-mono">
                        {typeof window !== 'undefined' ? window.location.origin : ''}/portal?ref={activeCase.refId}
                      </code>
                    </div>
                    <pre className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] whitespace-pre-wrap text-slate-100 font-sans">
                      {buildPortalInviteMessage(activeCase)}
                    </pre>
                    <div className="flex flex-wrap gap-2">
                      <CorporateActionButton
                        variant="gold"
                        size="sm"
                        icon={copiedPortal ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        onClick={() => copyPortalInvite(activeCase)}
                      >
                        {copiedPortal ? 'Invite Copied' : 'Copy WhatsApp Invite'}
                      </CorporateActionButton>
                      <a
                        href={`https://wa.me/${String(activeCase.mainApplicant?.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(buildPortalInviteMessage(activeCase))}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <CorporateActionButton variant="primary" size="sm" icon={<MessageSquare className="w-3.5 h-3.5" />}>
                          Open WhatsApp Invite <ExternalLink className="w-3 h-3" />
                        </CorporateActionButton>
                      </a>
                    </div>
                  </SpotlightSurface>
                </div>
              )}
            </SectionCard>
          )}
        </div>
      </div>

      <DocumentPreviewStudio
        open={Boolean(studioDoc)}
        onClose={() => setStudioDoc(null)}
        document={studioDoc}
        onToast={(msg) => toast.success(msg)}
      />
      <CaseDocPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
    </CorporatePageTransition>
  );
}
