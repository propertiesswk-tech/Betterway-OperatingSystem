import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  CalendarDays,
  Camera,
  CheckCircle2,
  ClipboardList,
  Crown,
  FileSpreadsheet,
  FileText,
  Lock,
  MapPin,
  Plus,
  Printer,
  Receipt,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { getOwnerSuiteTitle } from '@shared/bw-staff-access';
import { parseBulkLeadText, type ParsedBulkLead } from '@shared/bulk-parser';
import { BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { OwnerDecisionList } from '../../components/OwnerDecisionList';
import { OwnerStaffManager } from '../../components/admin/OwnerStaffManager';
import { fetchPendingDecisions, type OwnerDecisionItem } from '../../lib/ownerDecisions';
import { PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { isLiveReload, useLiveReload } from '../../lib/live';

type OwnerTab =
  | 'day_matrix'
  | 'next_day'
  | 'field_gps'
  | 'closing_5track'
  | 'fast_vat_invoice'
  | 'bulk_parser'
  | 'vat_201'
  | 'private_vault'
  | 'staff_accounts';

interface DayMatrixRow {
  date: string;
  coldCalls: number;
  newLeads: number;
  caseLogins: number;
  preApprovals: number;
  fols: number;
  disbursals: number;
  revenueAed: number;
}

interface NextDayPlan {
  date: string;
  priorities: string[];
  blockers: string[];
  executiveNote: string;
  updatedBy?: string;
  updatedAt?: string;
}

interface TrackCase {
  id: number;
  case_no?: string;
  permanent_ref?: string;
  client_name?: string;
  community?: string;
  bank_name?: string;
  loanAmountAed?: number;
  stage?: string;
  updated_at?: string;
}

interface Vat201Response {
  period?: { from: string; to: string };
  trn?: string;
  boxes?: {
    box1_standardRatedSuppliesAed?: number;
    box1_outputVat5PctAed?: number;
    box9_standardRatedExpensesAed?: number;
    box9_recoverableInputVatAed?: number;
    box12_totalDueTaxAed?: number;
    box13_totalRecoverableTaxAed?: number;
    box14_netVatPayableAed?: number;
  };
}

const QUARTER_RANGES: Record<'Q1' | 'Q2' | 'Q3' | 'Q4', { label: string; startMd: string; endMd: string }> = {
  Q1: { label: 'Q1 (Jan – Mar)', startMd: '01-01', endMd: '03-31' },
  Q2: { label: 'Q2 (Apr – Jun)', startMd: '04-01', endMd: '06-30' },
  Q3: { label: 'Q3 (Jul – Sep)', startMd: '07-01', endMd: '09-30' },
  Q4: { label: 'Q4 (Oct – Dec)', startMd: '10-01', endMd: '12-31' },
};

const FIVE_TRACKS = [
  { id: 'pre_approval', label: '1. Active Pre-Approval', stages: ['01_ENQUIRY', '02_QUALIFIED', '03_PROPOSAL', '04_DOCS', '05_SUBMIT', '06_PRE_APPROVAL'] },
  { id: 'valuation', label: '2. Property Valuation', stages: ['07_VALUATION'] },
  { id: 'fol', label: '3. Final Offer Letter (FOL)', stages: ['08_FOL'] },
  { id: 'dld_transfer', label: '4. DLD Transfer & NOC', stages: ['09_NOC_DLD'] },
  { id: 'bank_payout', label: '5. Bank Payout & DSA', stages: ['10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE'] },
] as const;

const SAMPLE_WHATSAPP_BULK = `[15/12/2026, 09:30 AM] Partner Broker: Rashid Al Nuaimi, +971504441234, Dubai Hills Estate, Price 3.4M, Salary 58000, Loan 2.72M, Ready 4BR villa urgent pre-approval
[15/12/2026, 09:42 AM] Direct WA: Sarah Henderson | 0558891122 | sarah.h@example.com | Palm Jumeirah | Price 5.2M | Salary 95000 | UK Expat Resident
Tariq Al Maktoum, +971 52 771 9900, Business Bay, 2400000, 42000, Buyout + Equity Release`;

export function OwnerSuitePage() {
  const { user } = useMeta();
  const toast = useToast();

  const [tab, setTab] = useState<OwnerTab>('day_matrix');
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  // Day matrix & next-day plan
  const [days, setDays] = useState<DayMatrixRow[]>([]);
  const [plan, setPlan] = useState<NextDayPlan>({
    date: new Date().toISOString().slice(0, 10),
    priorities: [],
    blockers: [],
    executiveNote: '',
  });
  const [newPriority, setNewPriority] = useState('');
  const [newBlocker, setNewBlocker] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Field GPS visits
  const [fieldSessions, setFieldSessions] = useState<Array<Record<string, unknown>>>([]);
  const [visitLocation, setVisitLocation] = useState('Emirates NBD Priority Desk — DIFC');
  const [visitPurpose, setVisitPurpose] = useState('FOL Sign-Off & Manager Cheque Verification');
  const [visitLat, setVisitLat] = useState('25.2121');
  const [visitLng, setVisitLng] = useState('55.2806');
  const [visitPhotoPreview, setVisitPhotoPreview] = useState<string | null>(null);
  const [visitPhotoName, setVisitPhotoName] = useState('');
  const [photoProofs, setPhotoProofs] = useState<Record<string, string>>({});

  // 5-Track closing dossiers & cheques
  const [trackCases, setTrackCases] = useState<TrackCase[]>([]);
  const [dossiers, setDossiers] = useState<Array<Record<string, unknown>>>([]);
  const [dossierTitle, setDossierTitle] = useState('');
  const [dossierClient, setDossierClient] = useState('');
  const [chequeDossierId, setChequeDossierId] = useState('');
  const [chequeBank, setChequeBank] = useState('Emirates NBD');
  const [chequePayee, setChequePayee] = useState('');
  const [chequeAmount, setChequeAmount] = useState('1500000');

  // Fast-track 5% VAT invoicing
  const [invoiceableCases, setInvoiceableCases] = useState<TrackCase[]>([]);
  const [invRef, setInvRef] = useState('');
  const [invBank, setInvBank] = useState('Emirates NBD');
  const [invClient, setInvClient] = useState('');
  const [invLoanAed, setInvLoanAed] = useState('3200000');
  const [invDsaPct, setInvDsaPct] = useState('0.85');
  const [lastIssuedInv, setLastIssuedInv] = useState<Record<string, any> | null>(null);
  const [issuingInv, setIssuingInv] = useState(false);

  // Smart Bulk WhatsApp / CSV AI Parser
  const [bulkText, setBulkText] = useState(SAMPLE_WHATSAPP_BULK);
  const [importingBulk, setImportingBulk] = useState(false);
  const [importedRefs, setImportedRefs] = useState<string[]>([]);

  // Quarterly FTA VAT 201
  const [vatYear, setVatYear] = useState(String(new Date().getFullYear()));
  const [vatQuarter, setVatQuarter] = useState<'Q1' | 'Q2' | 'Q3' | 'Q4'>('Q4');
  const [zeroRatedAed, setZeroRatedAed] = useState('0');
  const [vatData, setVatData] = useState<Vat201Response | null>(null);

  // Private Owner Vault (Privacy Fast-Track, Seals & 2-of-2 Quorum)
  const [privacyJobs, setPrivacyJobs] = useState<Array<Record<string, unknown>>>([]);
  const [approvals, setApprovals] = useState<Array<Record<string, unknown>>>([]);
  const [decisions, setDecisions] = useState<OwnerDecisionItem[]>([]);
  const [clientName, setClientName] = useState('');
  const [propertyLabel, setPropertyLabel] = useState('');
  const [privateToMeOnly, setPrivateToMeOnly] = useState(true);
  const [sealDocTitle, setSealDocTitle] = useState('');
  const [sealReason, setSealReason] = useState('Official DIFC / Bank Undertaking Sign-Off');

  const parsedBulk = useMemo(() => parseBulkLeadText(bulkText), [bulkText]);

  const loadVatQuarter = useCallback(async (yr: string, qtr: 'Q1' | 'Q2' | 'Q3' | 'Q4') => {
    const meta = QUARTER_RANGES[qtr];
    const from = `${yr}-${meta.startMd}`;
    const to = `${yr}-${meta.endMd}`;
    const res = await apiGet<Vat201Response>(`/api/finance/vat201?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`).catch(() => null);
    if (res) setVatData(res);
  }, []);

  const loadAll = useCallback(async () => {
    const live = isLiveReload();
    const [matrixRes, gpsRes, dosRes, privRes, sealRes, decRes] = await Promise.all([
      apiGet<{
        days?: DayMatrixRow[];
        nextDayPlan?: NextDayPlan;
        invoiceableCases?: TrackCase[];
        activeTracks?: TrackCase[];
      }>('/api/owner-suite/day-matrix').catch(() => null),
      apiGet<{ sessions?: Array<Record<string, unknown>> }>('/api/field-gps/sessions').catch(() => null),
      apiGet<{ dossiers?: Array<Record<string, unknown>> }>('/api/owner-suite/closing-dossiers').catch(() => null),
      apiGet<{ jobs?: Array<Record<string, unknown>> }>('/api/privacy-fast-track').catch(() => null),
      apiGet<{ approvals?: Array<Record<string, unknown>> }>('/api/seal-approvals').catch(() => null),
      fetchPendingDecisions().catch(() => null),
    ]);

    if (matrixRes?.days) setDays(matrixRes.days);
    if (matrixRes?.nextDayPlan && !live) setPlan(matrixRes.nextDayPlan);
    if (matrixRes?.invoiceableCases) setInvoiceableCases(matrixRes.invoiceableCases);
    if (matrixRes?.activeTracks) setTrackCases(matrixRes.activeTracks);
    if (gpsRes?.sessions) setFieldSessions(gpsRes.sessions);
    if (dosRes?.dossiers) {
      setDossiers(dosRes.dossiers);
      if (dosRes.dossiers[0] && !chequeDossierId) setChequeDossierId(String(dosRes.dossiers[0].id));
    }
    if (privRes?.jobs) setPrivacyJobs(privRes.jobs);
    if (sealRes?.approvals) setApprovals(sealRes.approvals);
    if (decRes?.decisions) setDecisions(decRes.decisions);
  }, [chequeDossierId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);
  useLiveReload(loadAll, ['approvals', 'field', 'cases', 'day', 'finance']);

  useEffect(() => {
    loadVatQuarter(vatYear, vatQuarter);
  }, [vatYear, vatQuarter, loadVatQuarter]);

  const totals7d = useMemo(() => {
    return days.reduce(
      (acc, d) => ({
        coldCalls: acc.coldCalls + d.coldCalls,
        newLeads: acc.newLeads + d.newLeads,
        caseLogins: acc.caseLogins + d.caseLogins,
        preApprovals: acc.preApprovals + d.preApprovals,
        fols: acc.fols + d.fols,
        disbursals: acc.disbursals + d.disbursals,
        revenueAed: acc.revenueAed + d.revenueAed,
      }),
      { coldCalls: 0, newLeads: 0, caseLogins: 0, preApprovals: 0, fols: 0, disbursals: 0, revenueAed: 0 },
    );
  }, [days]);

  async function saveNextDayPlan() {
    setSavingPlan(true);
    try {
      const res = await apiPut<{ nextDayPlan?: NextDayPlan }>('/api/owner-suite/next-day-plan', plan);
      if (res?.nextDayPlan) setPlan(res.nextDayPlan);
      toast.success('Next-day executive plan persisted');
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingPlan(false);
    }
  }

  function openDailyReportStudio() {
    setStudioDoc({
      title: `${getOwnerSuiteTitle(user)} — Daily Executive Ops Report`,
      docCategory: 'Executive Briefing',
      referenceCode: `BW-EXEC-${plan.date.replace(/-/g, '')}`,
      issueDate: plan.date,
      advisorName: user?.name || 'Managing Partner',
      advisorTitle: 'Co-Owner · Betterway Mortgage Broker L.L.C',
      advisorEmail: user?.email || 'info@betterwaymortgages.ae',
      executiveSummary:
        plan.executiveNote ||
        'Daily sovereign operational pulse across outbound cold calling, permanent BW-REF lead minting, bank logins, FOLs, and 5% VAT DSA invoicing.',
      metrics: [
        { label: '7-Day Cold Calls', value: String(totals7d.coldCalls) },
        { label: '7-Day New BW-REF Leads', value: String(totals7d.newLeads) },
        { label: '7-Day Case Logins', value: String(totals7d.caseLogins) },
        { label: '7-Day Billed Revenue', value: fmtMoney(totals7d.revenueAed) },
      ],
      sections: [
        {
          id: 'daily_matrix',
          title: 'Day-by-Day Executive Operations Matrix (Last 7 Days)',
          type: 'table',
          headers: ['Date', 'Cold Calls', 'New Leads', 'Case Logins', 'Pre-Approvals', 'FOLs', 'Disbursals', 'Revenue (AED)'],
          rows: days.map((d) => [
            d.date,
            String(d.coldCalls),
            String(d.newLeads),
            String(d.caseLogins),
            String(d.preApprovals),
            String(d.fols),
            String(d.disbursals),
            fmtMoney(d.revenueAed),
          ]),
        },
        {
          id: 'next_priorities',
          title: 'Next-Day Executive Priorities',
          type: 'bullets',
          bullets: plan.priorities.length ? plan.priorities : ['No priorities recorded'],
        },
        {
          id: 'next_blockers',
          title: 'Escalations & Blockers Requiring Co-Owner Action',
          type: 'bullets',
          bullets: plan.blockers.length ? plan.blockers : ['Zero critical blockers reported'],
        },
      ],
    });
  }

  function handleVisitPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setVisitPhotoName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setVisitPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function logGpsFieldVisit(e: React.FormEvent) {
    e.preventDefault();
    if (!visitLocation.trim()) return;
    try {
      const res = await apiPost<{ id?: number }>('/api/field-gps/start', {
        assigned_location: visitLocation.trim(),
        purpose: `${visitPurpose.trim()}${visitPhotoName ? ` [Photo Proof: ${visitPhotoName}]` : ''}`,
        lat: Number(visitLat) || 25.2397,
        lng: Number(visitLng) || 55.3119,
        accuracy_m: 14,
      });
      if (res?.id && visitPhotoPreview) {
        setPhotoProofs((prev) => ({ ...prev, [String(res.id)]: visitPhotoPreview }));
      }
      setVisitPhotoPreview(null);
      setVisitPhotoName('');
      toast.success('GPS Forensic Field Visit logged & geo-verified');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function issueFastTrackVatInvoice(e: React.FormEvent, preset?: TrackCase) {
    e.preventDefault();
    setIssuingInv(true);
    try {
      const payload = preset
        ? {
            mortgageCaseId: preset.id,
            permanentRef: preset.permanent_ref || preset.case_no,
            bankName: preset.bank_name || 'Partner UAE Lending Bank',
            clientName: preset.client_name || 'Disbursed Borrower',
            loanAmountAed: preset.loanAmountAed || 2_500_000,
            dsaRatePct: Number(invDsaPct) || 0.85,
          }
        : {
            permanentRef: invRef.trim() || undefined,
            bankName: invBank.trim() || 'Partner UAE Lending Bank',
            clientName: invClient.trim() || 'Disbursed Borrower',
            loanAmountAed: Number(invLoanAed) || 0,
            dsaRatePct: Number(invDsaPct) || 0.85,
          };
      const res = await apiPost<{ invoice?: Record<string, any> }>('/api/owner-suite/fast-track-invoice', payload);
      if (res?.invoice) {
        setLastIssuedInv(res.invoice);
        toast.success(`5% UAE VAT Tax Invoice ${res.invoice.invoiceNo} issued!`);
        loadAll();
        loadVatQuarter(vatYear, vatQuarter);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setIssuingInv(false);
    }
  }

  function openInvoicePreview(inv: Record<string, any>) {
    setStudioDoc({
      title: 'TAX INVOICE · فاتورة ضريبية (5% UAE VAT)',
      docCategory: 'Bank DSA Tax Invoice',
      referenceCode: String(inv.invoiceNo || 'BWTX-2026'),
      issueDate: String(inv.invoiceDate || new Date().toISOString().slice(0, 10)),
      clientName: `${inv.bankName} (Ref: ${inv.permanentRef})`,
      advisorName: user?.name || 'Managing Partner',
      advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
      executiveSummary: `Fast-Track Bank DSA Brokerage Fee Tax Invoice for Disbursed Mortgage Case ${inv.permanentRef} (${inv.clientName}). Client Broker Fee: AED 0.`,
      metrics: [
        { label: 'Taxable Subtotal', value: fmtMoney(inv.subtotalAed) },
        { label: 'UAE VAT (5%)', value: fmtMoney(inv.vatAed) },
        { label: 'Total Receivable', value: fmtMoney(inv.totalAed) },
        { label: 'Due Date', value: String(inv.dueDate || 'Net 14 Days') },
      ],
      sections: [
        {
          id: 'inv_lines',
          title: 'Taxable Supply Breakdown',
          type: 'table',
          headers: ['Description', 'Permanent Ref', 'Taxable (AED)', 'VAT 5% (AED)', 'Gross Total (AED)'],
          rows: [
            [
              `Mortgage Brokerage DSA Commission — ${inv.clientName}`,
              String(inv.permanentRef),
              fmtMoney(inv.subtotalAed),
              fmtMoney(inv.vatAed),
              fmtMoney(inv.totalAed),
            ],
          ],
        },
      ],
    });
  }

  async function importParsedBulkLeads() {
    if (parsedBulk.items.length === 0) return;
    setImportingBulk(true);
    const minted: string[] = [];
    try {
      for (const item of parsedBulk.items) {
        const res = await apiPost<{ lead_no?: string; permanent_ref?: string }>('/api/e/leads', {
          company: item.contactName,
          contact_name: item.contactName,
          phone: item.normalizedPhone || '+971500000000',
          email: item.contactEmail || undefined,
          target_community: item.community || 'Dubai',
          property_value_aed: item.propertyPriceAed,
          est_value: item.loanAmountAed,
          monthly_income_aed: item.monthlySalaryAed,
          remarks: item.remarks,
          source: 'WhatsApp',
          status: 'New',
        }).catch(() => null);
        if (res?.permanent_ref || res?.lead_no) {
          minted.push(String(res.permanent_ref || res.lead_no));
        }
      }
      setImportedRefs(minted);
      toast.success(`Batch imported ${minted.length} lead(s) with permanent BW-REF numbers`);
      loadAll();
    } finally {
      setImportingBulk(false);
    }
  }

  function openVat201WorkingPaper() {
    const boxes = vatData?.boxes || {};
    const zeroRated = Math.max(0, Number(zeroRatedAed) || 0);
    const stdSupplies = Number(boxes.box1_standardRatedSuppliesAed || 0);
    const outVat = Number(boxes.box1_outputVat5PctAed || 0);
    const expStd = Number(boxes.box9_standardRatedExpensesAed || 0);
    const inVat = Number(boxes.box9_recoverableInputVatAed || 0);
    const netPayable = Number(boxes.box14_netVatPayableAed ?? outVat - inVat);
    const periodLabel = `${vatYear} ${QUARTER_RANGES[vatQuarter].label}`;

    setStudioDoc({
      title: `UAE FTA VAT 201 Return Working Paper — ${periodLabel}`,
      docCategory: 'UAE Federal Tax Authority Filing',
      referenceCode: `FTA-VAT201-${vatYear}-${vatQuarter}`,
      issueDate: new Date().toISOString().slice(0, 10),
      advisorName: user?.name || 'Managing Partner',
      advisorTitle: `TRN: ${vatData?.trn || 'Pending TRN Configuration'} · DET ${BW_DET_LICENCE}`,
      executiveSummary: `Quarterly UAE Federal Tax Authority (FTA) VAT 201 reconciliation for ${periodLabel} (${vatData?.period?.from || ''} to ${vatData?.period?.to || ''}).`,
      metrics: [
        { label: 'Box 1 · Standard 5% Supplies', value: fmtMoney(stdSupplies) },
        { label: 'Output VAT (5%)', value: fmtMoney(outVat) },
        { label: 'Recoverable Input VAT', value: fmtMoney(inVat) },
        { label: netPayable >= 0 ? 'Net VAT Payable' : 'Net VAT Refundable', value: fmtMoney(Math.abs(netPayable)) },
      ],
      sections: [
        {
          id: 'vat201_boxes',
          title: 'FTA Form VAT 201 Line-by-Line Schedule',
          type: 'table',
          headers: ['FTA Box', 'Description', 'Amount (AED)', 'VAT Amount (AED)'],
          rows: [
            ['Box 1a', 'Standard-Rated Supplies in Dubai (5% Bank DSA Invoices)', fmtMoney(stdSupplies), fmtMoney(outVat)],
            ['Box 4', 'Zero-Rated Supplies (0% International / Qualifying)', fmtMoney(zeroRated), fmtMoney(0)],
            ['Box 8', 'Total Value of Due Tax for the Period', fmtMoney(stdSupplies + zeroRated), fmtMoney(outVat)],
            ['Box 9', 'Standard-Rated Expenses & Bills (Recoverable Input VAT)', fmtMoney(expStd), fmtMoney(inVat)],
            ['Box 12', 'Total Due Tax', '—', fmtMoney(outVat)],
            ['Box 13', 'Total Recoverable Tax', '—', fmtMoney(inVat)],
            ['Box 14', netPayable >= 0 ? 'Net VAT Payable to FTA' : 'Net VAT Refundable / Carry-Forward', '—', fmtMoney(netPayable)],
          ],
        },
      ],
    });
  }

  async function addPrivacy(e: React.FormEvent) {
    e.preventDefault();
    if (!clientName.trim()) return;
    try {
      await apiPost('/api/privacy-fast-track', {
        client_name: clientName.trim(),
        property_label: propertyLabel.trim() || 'Private Dubai Acquisition',
        private: privateToMeOnly,
      });
      setClientName('');
      setPropertyLabel('');
      toast.success('VIP Privacy Fast-Track file opened');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function requestSeal(e: React.FormEvent) {
    e.preventDefault();
    if (!sealDocTitle.trim() || !sealReason.trim()) return;
    try {
      await apiPost('/api/seal-approvals', {
        document_title: sealDocTitle.trim(),
        reason: sealReason.trim(),
      });
      setSealDocTitle('');
      toast.success('Company seal request logged');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function createDossier(e: React.FormEvent) {
    e.preventDefault();
    if (!dossierTitle.trim() || !dossierClient.trim()) return;
    try {
      await apiPost('/api/owner-suite/closing-dossiers', {
        title: dossierTitle.trim(),
        client_name: dossierClient.trim(),
      });
      setDossierTitle('');
      setDossierClient('');
      toast.success('Closing dossier created');
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  async function logDossierCheque(e: React.FormEvent) {
    e.preventDefault();
    if (!chequeDossierId || !chequePayee.trim()) return;
    try {
      await apiPost(`/api/owner-suite/closing-dossiers/${chequeDossierId}/cheques`, {
        bank_name: chequeBank,
        payee_name: chequePayee.trim(),
        amount_aed: Number(chequeAmount) || 0,
        cheque_no: `CHQ-${Date.now().toString().slice(-5)}`,
        purpose: 'Bank Disbursal Cheque',
      });
      setChequePayee('');
      toast.success("Manager's cheque logged to dossier");
      loadAll();
    } catch (err) {
      toast.error(err);
    }
  }

  const boxes = vatData?.boxes || {};
  const stdSupplies = Number(boxes.box1_standardRatedSuppliesAed || 0);
  const outVat = Number(boxes.box1_outputVat5PctAed || 0);
  const expStd = Number(boxes.box9_standardRatedExpensesAed || 0);
  const inVat = Number(boxes.box9_recoverableInputVatAed || 0);
  const netVat = Number(boxes.box14_netVatPayableAed ?? outVat - inVat);

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Co-Owner Executive Sovereign Command"
        title={getOwnerSuiteTitle(user)}
        subtitle="Executive Ops Matrix, Next-Day Report, GPS Forensic Visits, 5-Track Closing Dossiers, Fast-Track 5% VAT Invoicing, Bulk WhatsApp/CSV AI Parser & FTA VAT 201."
        badge={<Crown className="w-5 h-5 text-[#D7B158]" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <CorporateActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={openDailyReportStudio}>
              Daily Executive Report
            </CorporateActionButton>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="7D Cold Calls" value={totals7d.coldCalls} hint="Outbound desk activity" tone="navy" />
        <MetricTile label="7D New BW-REF Leads" value={totals7d.newLeads} hint={`${totals7d.caseLogins} Case Logins`} tone="emerald" />
        <MetricTile label="7D Disbursals & FOLs" value={`${totals7d.disbursals} / ${totals7d.fols}`} hint={`${totals7d.preApprovals} Pre-Approvals`} tone="gold" />
        <MetricTile label="7D Billed Revenue" value={fmtMoney(totals7d.revenueAed)} hint={`${decisions.length} Pending Quorum`} tone="default" />
      </div>

      <AnimatedTabRail
        layoutIdPrefix="owner-suite-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'day_matrix', label: '1. Day-by-Day Matrix', icon: <CalendarDays className="w-3.5 h-3.5" /> },
          { id: 'next_day', label: '2. Next-Day Plan', icon: <ClipboardList className="w-3.5 h-3.5" /> },
          { id: 'field_gps', label: '3. GPS Forensic Visits', icon: <MapPin className="w-3.5 h-3.5" />, count: fieldSessions.length },
          { id: 'closing_5track', label: '4. 5-Track Dossiers', icon: <Briefcase className="w-3.5 h-3.5" />, count: trackCases.length },
          { id: 'fast_vat_invoice', label: '5. Fast-Track 5% VAT', icon: <Receipt className="w-3.5 h-3.5" /> },
          { id: 'bulk_parser', label: '6. Bulk WA/CSV Parser', icon: <Upload className="w-3.5 h-3.5" />, count: parsedBulk.items.length },
          { id: 'vat_201', label: '7. FTA VAT 201', icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
          { id: 'private_vault', label: 'Private Vault & Quorum', icon: <Lock className="w-3.5 h-3.5" />, count: decisions.length },
          { id: 'staff_accounts', label: 'Staff & Passwords', icon: <Users className="w-3.5 h-3.5" /> },
        ]}
      />

      {/* 1. Day-by-Day Executive Ops Matrix */}
      {tab === 'day_matrix' && (
        <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold">Day-by-Day Executive Operations Matrix</h2>
              <p className="text-xs text-[var(--bwos-muted,#516075)]">
                Live rolling 7-day operational telemetry across all Betterway desks.
              </p>
            </div>
            <CorporateActionButton variant="secondary" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={openDailyReportStudio}>
              Print Matrix
            </CorporateActionButton>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">Date (Dubai)</th>
                  <th className="py-2 pr-3 text-right">Cold Calls</th>
                  <th className="py-2 pr-3 text-right">New BW-REF</th>
                  <th className="py-2 pr-3 text-right">Case Logins</th>
                  <th className="py-2 pr-3 text-right">Pre-Approvals</th>
                  <th className="py-2 pr-3 text-right">FOLs</th>
                  <th className="py-2 pr-3 text-right">Disbursals</th>
                  <th className="py-2 text-right">Billed Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {days.map((d) => (
                  <tr key={d.date} className="hover:bg-[var(--bwos-surface-2,#F6F4EF)]/60">
                    <td className="py-2.5 pr-3 font-mono font-bold">{d.date}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{d.coldCalls}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#0E6954] font-bold">{d.newLeads}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{d.caseLogins}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{d.preApprovals}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{d.fols}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#8F6B17] dark:text-[#D7B158]">{d.disbursals}</td>
                    <td className="py-2.5 text-right font-mono font-bold">{fmtMoney(d.revenueAed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SpotlightSurface>
      )}

      {/* 2. Next-Day Plan & Daily Executive Report */}
      {tab === 'next_day' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard
            title="Next-Day Executive Priorities"
            subtitle="Structured Managing Partner action list persisted across Co-Owner desks"
            actions={<StatusPill label={plan.date} tone="emerald" />}
          >
            <div className="flex gap-2 mb-3">
              <input
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value)}
                placeholder="Add tomorrow's executive priority…"
                className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <CorporateActionButton
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => {
                  if (!newPriority.trim()) return;
                  setPlan((p) => ({ ...p, priorities: [...p.priorities, newPriority.trim()] }));
                  setNewPriority('');
                }}
              >
                Add
              </CorporateActionButton>
            </div>
            <ul className="space-y-2 text-xs">
              {plan.priorities.map((item, idx) => (
                <li key={`${item}-${idx}`} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                    {item}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPlan((p) => ({ ...p, priorities: p.priorities.filter((_, i) => i !== idx) }))}
                    className="p-1 opacity-60 hover:text-rose-600 cursor-pointer"
                    aria-label="Remove priority"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard
            title="Escalations, Blockers & Executive Briefing Note"
            actions={
              <div className="flex gap-2">
                <CorporateActionButton variant="primary" size="sm" loading={savingPlan} onClick={saveNextDayPlan}>
                  Save Plan
                </CorporateActionButton>
                <CorporateActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={openDailyReportStudio}>
                  Print Report
                </CorporateActionButton>
              </div>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="flex gap-2">
                <input
                  value={newBlocker}
                  onChange={(e) => setNewBlocker(e.target.value)}
                  placeholder="Log a bank bottleneck, valuation delay, or RM escalation…"
                  className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <CorporateActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (!newBlocker.trim()) return;
                    setPlan((p) => ({ ...p, blockers: [...p.blockers, newBlocker.trim()] }));
                    setNewBlocker('');
                  }}
                >
                  Log Blocker
                </CorporateActionButton>
              </div>
              {plan.blockers.length > 0 && (
                <ul className="space-y-1.5">
                  {plan.blockers.map((b, idx) => (
                    <li key={`${b}-${idx}`} className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-2">
                      <span>{b}</span>
                      <button
                        type="button"
                        onClick={() => setPlan((p) => ({ ...p, blockers: p.blockers.filter((_, i) => i !== idx) }))}
                        className="p-1 opacity-70 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <label className="block font-semibold mb-1">Daily Executive Summary Note</label>
                <textarea
                  rows={4}
                  value={plan.executiveNote}
                  onChange={(e) => setPlan((p) => ({ ...p, executiveNote: e.target.value }))}
                  placeholder="Board commentary for printable Daily Executive Report…"
                  className="w-full p-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* 3. GPS Forensic Field Visits */}
      {tab === 'field_gps' && (
        <div className="space-y-4">
          <SectionCard title="Log GPS-Verified Forensic Field Visit" subtitle="Capture advisor property / bank branch attendance with GPS lat/lng coordinates & photo proof">
            <form onSubmit={logGpsFieldVisit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <input
                required
                value={visitLocation}
                onChange={(e) => setVisitLocation(e.target.value)}
                placeholder="Property Community or Bank Branch"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={visitPurpose}
                onChange={(e) => setVisitPurpose(e.target.value)}
                placeholder="Visit Purpose / Client Handover Note"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={visitLat}
                  onChange={(e) => setVisitLat(e.target.value)}
                  placeholder="Lat (e.g. 25.2121)"
                  className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  value={visitLng}
                  onChange={(e) => setVisitLng(e.target.value)}
                  placeholder="Lng (e.g. 55.2806)"
                  className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <label className="flex items-center gap-2 px-3 h-10 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-dashed border-[var(--bwos-border,rgba(7,14,26,0.22))] cursor-pointer">
                <Camera className="w-4 h-4 text-[#0E6954] shrink-0" />
                <span className="truncate">{visitPhotoName || 'Attach Geo-Tagged Photo Proof (optional)'}</span>
                <input type="file" accept="image/*" onChange={handleVisitPhotoChange} className="hidden" />
              </label>
              <CorporateActionButton type="submit" variant="primary" icon={<MapPin className="w-3.5 h-3.5" />}>
                Verify & Log Field Visit
              </CorporateActionButton>
              {visitPhotoPreview && (
                <div className="flex items-center gap-2">
                  <img src={visitPhotoPreview} alt="Visit proof preview" className="h-10 w-16 object-cover rounded-lg border" />
                  <span className="text-[11px] text-[#0E6954] font-semibold">Photo proof attached</span>
                </div>
              )}
            </form>
          </SectionCard>

          <SectionCard title={`Forensic Field Visit Ledger (${fieldSessions.length})`}>
            <div className="space-y-2 text-xs">
              {fieldSessions.length === 0 ? (
                <div className="py-4 text-[var(--bwos-muted,#516075)]">No field visits recorded yet. Log a branch or property visit above.</div>
              ) : (
                fieldSessions.slice(0, 20).map((s) => (
                  <div key={String(s.id)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {photoProofs[String(s.id)] ? (
                        <img src={photoProofs[String(s.id)]} alt="Site proof" className="w-12 h-10 rounded-lg object-cover border shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-[#0E6954]/12 text-[#0E6954] flex items-center justify-center shrink-0">
                          <MapPin className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold truncate">{String(s.assigned_location || 'Field Visit')}</div>
                        <div className="text-[11px] opacity-75 truncate">{String(s.notes || 'Client / Bank Visit')}</div>
                        <div className="text-[10.5px] font-mono opacity-70">
                          GPS: {String(s.last_lat || '25.2397')}, {String(s.last_lng || '55.3119')} • ±{String(s.gps_accuracy_m || 20)}m • {fmtDateTime(s.started_at || s.created_at)}
                        </div>
                      </div>
                    </div>
                    <StatusPill label={String(s.status || 'Verified')} tone="emerald" />
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* 4. 5-Track Pin-to-Pin Closing Dossiers */}
      {tab === 'closing_5track' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
            {FIVE_TRACKS.map((track) => {
              const items = trackCases.filter((c) => track.stages.includes(String(c.stage || '01_ENQUIRY') as never));
              return (
                <SpotlightSurface
                  key={track.id}
                  className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-1 mb-2.5">
                    <span className="text-[11px] font-bold text-[#0E6954]">{track.label}</span>
                    <StatusPill label={String(items.length)} tone="gold" />
                  </div>
                  <div className="space-y-2 text-xs">
                    {items.length === 0 ? (
                      <div className="text-[11px] opacity-60 py-2">No cases in track</div>
                    ) : (
                      items.slice(0, 6).map((c) => {
                        const ref = String(c.permanent_ref || c.case_no || `CASE-${c.id}`);
                        return (
                          <div key={c.id} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                            <div className="font-mono text-[10px] font-bold text-[#0E6954]">{ref}</div>
                            <div className="font-bold truncate">{c.client_name || 'Borrower'}</div>
                            <div className="text-[10.5px] opacity-75 truncate">{c.bank_name || 'UAE Panel Bank'}</div>
                            <div className="text-[10.5px] font-mono font-semibold mt-0.5">{fmtMoney(c.loanAmountAed || 0)}</div>
                            <Link to={`/coordinator?ref=${encodeURIComponent(ref)}`} className="text-[10px] font-bold text-[#0E6954] hover:underline mt-1 inline-block">
                              Open Dossier →
                            </Link>
                          </div>
                        );
                      })
                    )}
                  </div>
                </SpotlightSurface>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard title="Open Forensic Closing Dossier">
              <form onSubmit={createDossier} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs mb-3">
                <input
                  required
                  value={dossierTitle}
                  onChange={(e) => setDossierTitle(e.target.value)}
                  placeholder="Dossier Title (e.g. Palm Villa DLD Transfer)"
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  required
                  value={dossierClient}
                  onChange={(e) => setDossierClient(e.target.value)}
                  placeholder="Borrower Full Name"
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <CorporateActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
                  Open Dossier
                </CorporateActionButton>
              </form>
              <div className="space-y-2 text-xs">
                {dossiers.slice(0, 6).map((d, i) => (
                  <div key={String(d.id || i)} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                    <div>
                      <div className="font-bold">{String(d.dossier_no || '')} — {String(d.title || 'Closing Dossier')}</div>
                      <div className="text-[11px] opacity-70">{String(d.client_name || '')}</div>
                    </div>
                    <StatusBadge status={d.status || 'ACTIVE'} />
                  </div>
                ))}
              </div>
            </SectionCard>

            <SectionCard title="Log Trustee Manager's Cheque">
              <form onSubmit={logDossierCheque} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <select
                  value={chequeDossierId}
                  onChange={(e) => setChequeDossierId(e.target.value)}
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                >
                  <option value="">Select Closing Dossier…</option>
                  {dossiers.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {String(d.dossier_no || d.id)} — {String(d.title || 'Dossier')}
                    </option>
                  ))}
                </select>
                <input
                  value={chequeBank}
                  onChange={(e) => setChequeBank(e.target.value)}
                  placeholder="Issuing Bank"
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  required
                  value={chequePayee}
                  onChange={(e) => setChequePayee(e.target.value)}
                  placeholder="Payee (Seller / Developer / DLD)"
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  type="number"
                  value={chequeAmount}
                  onChange={(e) => setChequeAmount(e.target.value)}
                  placeholder="Cheque Amount AED"
                  className="h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <div className="sm:col-span-2">
                  <CorporateActionButton type="submit" variant="gold" size="sm" className="w-full">
                    Log Manager's Cheque to Dossier
                  </CorporateActionButton>
                </div>
              </form>
            </SectionCard>
          </div>
        </div>
      )}

      {/* 5. Fast-Track 5% UAE VAT Invoicing */}
      {tab === 'fast_vat_invoice' && (
        <div className="space-y-4">
          <SectionCard
            title="1-Click Fast-Track 5% UAE VAT Bank DSA Tax Invoice"
            subtitle="Instantly generate a TRN-compliant 5% VAT invoice directly into the corporate ledger and preview in Document Studio"
          >
            <form onSubmit={(e) => issueFastTrackVatInvoice(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <input
                value={invRef}
                onChange={(e) => setInvRef(e.target.value)}
                placeholder="BW-REF-2026-XXXXXX"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                required
                value={invBank}
                onChange={(e) => setInvBank(e.target.value)}
                placeholder="Lending Bank (e.g. ENBD)"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                required
                value={invClient}
                onChange={(e) => setInvClient(e.target.value)}
                placeholder="Borrower Name"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="number"
                value={invLoanAed}
                onChange={(e) => setInvLoanAed(e.target.value)}
                placeholder="Disbursed Loan AED"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="number"
                step="0.05"
                value={invDsaPct}
                onChange={(e) => setInvDsaPct(e.target.value)}
                placeholder="DSA Fee %"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <CorporateActionButton type="submit" variant="primary" loading={issuingInv} icon={<Receipt className="w-3.5 h-3.5" />}>
                Generate 5% VAT Invoice
              </CorporateActionButton>
            </form>

            {lastIssuedInv && (
              <div className="mt-4 p-4 rounded-2xl border border-[#0E6954]/35 bg-[#0E6954]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-[#0E6954]">
                    Issued Tax Invoice <span className="font-mono">{lastIssuedInv.invoiceNo}</span> — {lastIssuedInv.bankName} ({lastIssuedInv.permanentRef})
                  </div>
                  <div className="opacity-80 mt-0.5 font-mono">
                    Subtotal: {fmtMoney(lastIssuedInv.subtotalAed)} + 5% VAT: {fmtMoney(lastIssuedInv.vatAed)} = Gross: {fmtMoney(lastIssuedInv.totalAed)}
                  </div>
                </div>
                <CorporateActionButton variant="gold" size="sm" icon={<FileText className="w-3.5 h-3.5" />} onClick={() => openInvoicePreview(lastIssuedInv)}>
                  Open in Document Studio
                </CorporateActionButton>
              </div>
            )}
          </SectionCard>

          <SectionCard title="1-Click Invoicing Queue (Disbursed & Active Mortgage Cases)">
            <div className="space-y-2 text-xs">
              {invoiceableCases.length === 0 ? (
                <div className="text-[var(--bwos-muted,#516075)] py-3">No active mortgage cases available yet. Use the direct generator above.</div>
              ) : (
                invoiceableCases.slice(0, 10).map((c) => {
                  const ref = String(c.permanent_ref || c.case_no || `CASE-${c.id}`);
                  const estFee = Math.round(((c.loanAmountAed || 0) * (Number(invDsaPct) || 0.85)) / 100);
                  return (
                    <div key={c.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">
                          <span className="font-mono text-[#0E6954] mr-2">{ref}</span>
                          {c.client_name || 'Borrower'} — {c.bank_name || 'UAE Panel Bank'}
                        </div>
                        <div className="text-[11px] opacity-75 font-mono">
                          Loan: {fmtMoney(c.loanAmountAed || 0)} • Est. DSA ({invDsaPct}%): {fmtMoney(estFee)} + 5% VAT ({fmtMoney(estFee * 0.05)})
                        </div>
                      </div>
                      <CorporateActionButton
                        variant="secondary"
                        size="sm"
                        icon={<Receipt className="w-3.5 h-3.5" />}
                        onClick={(e) => issueFastTrackVatInvoice(e as unknown as React.FormEvent, c)}
                      >
                        1-Click 5% VAT Invoice
                      </CorporateActionButton>
                    </div>
                  );
                })
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* 6. Smart Bulk WhatsApp / CSV AI Parser */}
      {tab === 'bulk_parser' && (
        <div className="space-y-4">
          <SectionCard
            title="Smart Bulk WhatsApp / CSV AI Lead Parser"
            subtitle="Paste raw WhatsApp broker drops, chat exports, or CSV rows — auto-extracts Name, UAE Phone, Monthly Salary, Loan Amount, Property Area & Remarks"
            actions={
              <CorporateActionButton
                variant="primary"
                size="sm"
                loading={importingBulk}
                disabled={parsedBulk.items.length === 0}
                icon={<Sparkles className="w-3.5 h-3.5" />}
                onClick={importParsedBulkLeads}
              >
                Import {parsedBulk.items.length} Lead(s) & Mint BW-REF
              </CorporateActionButton>
            }
          >
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="Paste WhatsApp chat messages or CSV lines…"
              className="w-full p-3 rounded-xl font-mono text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[var(--bwos-muted,#516075)]">
              <StatusPill label={`${parsedBulk.items.length} Ready`} tone="emerald" />
              <StatusPill label={`${parsedBulk.duplicatesSkipped} Duplicates Skipped`} tone="gold" />
              <StatusPill label={`${parsedBulk.skippedLines} Ignored Lines`} tone="slate" />
              {importedRefs.length > 0 && (
                <span className="font-mono font-bold text-[#0E6954]">
                  Minted: {importedRefs.slice(0, 4).join(', ')}{importedRefs.length > 4 ? ` +${importedRefs.length - 4} more` : ''}
                </span>
              )}
            </div>

            {parsedBulk.items.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                      <th className="py-2 pr-3">Borrower Name</th>
                      <th className="py-2 pr-3">UAE Mobile</th>
                      <th className="py-2 pr-3">Area</th>
                      <th className="py-2 pr-3 text-right">Salary (AED)</th>
                      <th className="py-2 pr-3 text-right">Est. Loan (AED)</th>
                      <th className="py-2">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                    {parsedBulk.items.map((item: ParsedBulkLead, idx: number) => (
                      <tr key={`${item.normalizedPhone}-${idx}`}>
                        <td className="py-2 pr-3 font-bold">{item.contactName}</td>
                        <td className="py-2 pr-3 font-mono text-[#0E6954]">{item.normalizedPhone}</td>
                        <td className="py-2 pr-3">{item.community}</td>
                        <td className="py-2 pr-3 text-right font-mono">{item.monthlySalaryAed > 0 ? fmtMoney(item.monthlySalaryAed) : '—'}</td>
                        <td className="py-2 pr-3 text-right font-mono font-bold">{fmtMoney(item.loanAmountAed)}</td>
                        <td className="py-2 truncate max-w-[220px] opacity-80">{item.remarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 7. Quarterly UAE FTA VAT 201 Return Breakdown */}
      {tab === 'vat_201' && (
        <SectionCard
          title="Quarterly UAE FTA VAT 201 Return Breakdown"
          subtitle="Federal Tax Authority Form VAT 201 working paper across Standard-Rated 5% Output Supplies, Zero-Rated & Recoverable Input VAT"
          actions={
            <CorporateActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={openVat201WorkingPaper}>
              Print FTA 201 Working Paper
            </CorporateActionButton>
          }
        >
          <div className="flex flex-wrap items-center gap-2 mb-4 text-xs">
            <select
              value={vatYear}
              onChange={(e) => setVatYear(e.target.value)}
              className="h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              {['2025', '2026', '2027'].map((y) => (
                <option key={y} value={y}>
                  FY {y}
                </option>
              ))}
            </select>
            {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((qtr) => (
              <button
                key={qtr}
                type="button"
                onClick={() => setVatQuarter(qtr)}
                className={`h-9 px-3.5 rounded-xl font-bold cursor-pointer transition-colors ${
                  vatQuarter === qtr
                    ? 'bg-[#0E6954] text-white'
                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)]'
                }`}
              >
                {QUARTER_RANGES[qtr].label}
              </button>
            ))}
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="opacity-70">Zero-Rated Supplies (AED):</span>
              <input
                type="number"
                value={zeroRatedAed}
                onChange={(e) => setZeroRatedAed(e.target.value)}
                className="w-28 h-9 px-2.5 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <MetricTile label="Box 1 · 5% Output Supplies" value={fmtMoney(stdSupplies)} hint={`5% VAT: ${fmtMoney(outVat)}`} tone="navy" />
            <MetricTile label="Box 4 · Zero-Rated Supplies" value={fmtMoney(Number(zeroRatedAed) || 0)} hint="0% Rated" tone="default" />
            <MetricTile label="Box 9 · Recoverable Input VAT" value={fmtMoney(inVat)} hint={`Expenses: ${fmtMoney(expStd)}`} tone="emerald" />
            <MetricTile
              label={netVat >= 0 ? 'Box 14 · Net VAT Payable' : 'Box 14 · Net VAT Refundable'}
              value={fmtMoney(Math.abs(netVat))}
              hint={`TRN: ${vatData?.trn || 'Set in Finance Settings'}`}
              tone="gold"
            />
          </div>

          <div className="overflow-x-auto text-xs">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">FTA Box</th>
                  <th className="py-2 pr-3">Line Item</th>
                  <th className="py-2 pr-3 text-right">Taxable Base (AED)</th>
                  <th className="py-2 text-right">VAT (AED)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                <tr>
                  <td className="py-2 pr-3 font-mono font-bold">Box 1a</td>
                  <td className="py-2 pr-3">Standard-Rated Supplies in Dubai (5% Bank DSA Invoices)</td>
                  <td className="py-2 pr-3 text-right font-mono">{fmtMoney(stdSupplies)}</td>
                  <td className="py-2 text-right font-mono font-bold">{fmtMoney(outVat)}</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-mono font-bold">Box 4</td>
                  <td className="py-2 pr-3">Zero-Rated Supplies</td>
                  <td className="py-2 pr-3 text-right font-mono">{fmtMoney(Number(zeroRatedAed) || 0)}</td>
                  <td className="py-2 text-right font-mono">{fmtMoney(0)}</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-mono font-bold">Box 9</td>
                  <td className="py-2 pr-3">Standard-Rated Approved Expenses & Bills (Recoverable Input VAT)</td>
                  <td className="py-2 pr-3 text-right font-mono">{fmtMoney(expStd)}</td>
                  <td className="py-2 text-right font-mono text-[#0E6954] font-bold">{fmtMoney(inVat)}</td>
                </tr>
                <tr className="bg-[var(--bwos-surface-2,#F6F4EF)] font-bold">
                  <td className="py-2.5 pr-3 font-mono">Box 14</td>
                  <td className="py-2.5 pr-3">{netVat >= 0 ? 'Net VAT Payable to UAE FTA' : 'Net VAT Refundable / Credit'}</td>
                  <td className="py-2.5 pr-3 text-right">—</td>
                  <td className="py-2.5 text-right font-mono text-[#0E6954]">{fmtMoney(netVat)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Private Vault: Privacy Fast-Track, Seals & 2-of-2 Quorum */}
      {tab === 'private_vault' && (
        <div className="space-y-4">
          <SectionCard title="Confidential HNW Privacy Fast-Track" subtitle="Restricted visibility cases known solely to Co-Owners">
            <form onSubmit={addPrivacy} className="space-y-3 mb-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <input
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="VIP Client Name / Codename"
                  className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  required
                  value={propertyLabel}
                  onChange={(e) => setPropertyLabel(e.target.value)}
                  placeholder="Property / Emirate"
                  className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <CorporateActionButton type="submit" variant="primary" icon={<Lock className="w-3.5 h-3.5" />}>
                  Create Private File
                </CorporateActionButton>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={privateToMeOnly}
                  onChange={(e) => setPrivateToMeOnly(e.target.checked)}
                  className="accent-[#0E6954]"
                />
                <span>Private to me only (hidden even from co-owner until shared)</span>
              </label>
            </form>
            <div className="space-y-2 text-xs">
              {privacyJobs.map((p, i) => (
                <div key={String(p.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                  <div>
                    <div className="font-bold">
                      {String(p.ref_code || '')} — {String(p.client_name || 'Private File')}
                    </div>
                    <div className="text-[11px] opacity-75">
                      {String(p.property_label || 'Confidential')}
                      {p.private_to_owner_id ? ' • Strict Solo Owner Vault' : ''}
                    </div>
                  </div>
                  <StatusBadge status={p.stage_12 || 'ACTIVE'} />
                </div>
              ))}
            </div>
          </SectionCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SectionCard title="Official Corporate Seal Registry">
              <form onSubmit={requestSeal} className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3 text-xs">
                <input
                  required
                  value={sealDocTitle}
                  onChange={(e) => setSealDocTitle(e.target.value)}
                  placeholder="Document Title requiring Seal…"
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  required
                  value={sealReason}
                  onChange={(e) => setSealReason(e.target.value)}
                  placeholder="Recipient Bank / Purpose"
                  className="h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <CorporateActionButton type="submit" variant="gold" size="sm" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
                  Request Seal
                </CorporateActionButton>
              </form>
              <div className="space-y-2 text-xs">
                {approvals.slice(0, 6).map((s, i) => (
                  <div key={String(s.id || i)} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                    <div>
                      <div className="font-bold">{String(s.document_title || 'Seal Request')}</div>
                      <div className="text-[11px] opacity-70">{fmtDateTime(s.created_at)}</div>
                    </div>
                    <StatusBadge status={s.status || 'Pending'} />
                  </div>
                ))}
              </div>
            </SectionCard>

            <SectionCard title="2-of-2 Dual-Owner Quorum Queue">
              <OwnerDecisionList decisions={decisions} onDecided={loadAll} />
            </SectionCard>
          </div>
        </div>
      )}

      {/* Staff Accounts & Passwords Manager */}
      {tab === 'staff_accounts' && <OwnerStaffManager onChanged={loadAll} />}

      {studioDoc && <DocumentPreviewStudio open={Boolean(studioDoc)} document={studioDoc} onClose={() => setStudioDoc(null)} />}
    </CorporatePageTransition>
  );
}
