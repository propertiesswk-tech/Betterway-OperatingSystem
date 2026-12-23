import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderLock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import {
  COMPANY_VAULT_CHECKLIST,
  STAFF_VAULT_CHECKLIST,
  type VaultChecklistSlot,
} from '@shared/uae-company-standards';
import { apiDelete, apiGet, apiPatch, apiPost, downloadAuthFile, uploadFile } from '../../lib/api';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../../components/studio/DocumentPreviewStudio';
import { PageHeader, SectionCard, SkeletonRows } from '../../ui/kit';
import { NoticePanel } from '../../components/NoticePanel';
import { isLiveReload, useLiveReload } from '../../lib/live';

interface VaultDoc {
  id: number;
  scope: 'company' | 'staff';
  staffUserId: number | null;
  staffName: string;
  docKey: string;
  title: string;
  category: string;
  docNumber: string;
  issuingAuthority: string;
  issueDate: string | null;
  expiryDate: string | null;
  status: string;
  effectiveStatus: string;
  daysRemaining: number | null;
  expiryState: 'expired' | 'expiring_30' | 'expiring_60' | 'expiring_90' | 'valid' | 'no_expiry';
  fileUrl: string | null;
  fileName: string | null;
  fileMime: string | null;
  fileSizeBytes: number;
  notes: string;
  verifiedBy: number | null;
  verifiedAt: string | null;
  uploadedBy: number | null;
  uploadedByName: string;
  createdAt: string;
  updatedAt: string;
}

interface StaffVaultSummary {
  id: number;
  empCode: string;
  name: string;
  email: string;
  designation: string;
  phone: string;
  role: string;
  docCount: number;
  completedStandardCount: number;
  totalStandardCount: number;
  completionPct: number;
  verifiedCount: number;
  expiredCount: number;
  expiringSoonCount: number;
}

interface VaultOverview {
  ok: boolean;
  canManage: boolean;
  todayDubai: string;
  companyChecklist: VaultChecklistSlot[];
  staffChecklist: VaultChecklistSlot[];
  companyDocs: VaultDoc[];
  staffDocs: VaultDoc[];
  staffRoster: StaffVaultSummary[];
  expiryRadar: VaultDoc[];
  summary: {
    totalDocs: number;
    expiredCount: number;
    expiring30Count: number;
    expiring60Count: number;
    expiring90Count: number;
    verifiedCount: number;
    uploadedCount: number;
    companyCompletionPct: number;
    staffCompletionPct: number;
  };
}

type VaultTab = 'company' | 'staff' | 'radar';
type RadarFilter = 'all' | 'expired' | '30' | '60' | '90';
type ScopeFilter = 'all' | 'company' | 'staff';

interface EditorDraft {
  id?: number;
  scope: 'company' | 'staff';
  staffUserId: number | null;
  staffName: string;
  docKey: string;
  isCustom: boolean;
  title: string;
  category: string;
  docNumber: string;
  issuingAuthority: string;
  issueDate: string;
  expiryDate: string;
  status: string;
  fileUrl: string;
  fileName: string;
  fileMime: string;
  fileSizeBytes: number;
  notes: string;
}

function fmtBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function statusPillProps(doc: VaultDoc | null): { label: string; tone: 'emerald' | 'gold' | 'red' | 'blue' | 'slate' } {
  if (!doc) return { label: 'Pending', tone: 'slate' };
  const s = doc.effectiveStatus || doc.status;
  if (s === 'verified') return { label: 'Verified ✓', tone: 'emerald' };
  if (s === 'expired') return { label: 'Expired', tone: 'red' };
  if (s === 'rejected') return { label: 'Rejected', tone: 'red' };
  if (s === 'uploaded') return { label: 'Uploaded', tone: 'blue' };
  return { label: 'Pending', tone: 'gold' };
}

function expiryBadgeProps(doc: VaultDoc | null): { label: string; tone: 'emerald' | 'gold' | 'red' | 'slate' } | null {
  if (!doc || !doc.expiryDate || doc.daysRemaining === null) return null;
  if (doc.daysRemaining < 0) {
    return { label: `Expired ${Math.abs(doc.daysRemaining)}d ago`, tone: 'red' };
  }
  if (doc.daysRemaining <= 30) {
    return { label: `Expiring Soon · ${doc.daysRemaining}d`, tone: 'red' };
  }
  if (doc.daysRemaining <= 60) {
    return { label: `Expiring Soon · ${doc.daysRemaining}d`, tone: 'gold' };
  }
  if (doc.daysRemaining <= 90) {
    return { label: `Renew in ${doc.daysRemaining}d`, tone: 'gold' };
  }
  return { label: `Valid · ${doc.daysRemaining}d`, tone: 'emerald' };
}

export function CompanyStaffVaultPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as VaultTab) || 'company';
  const [tab, setTab] = useState<VaultTab>(['company', 'staff', 'radar'].includes(initialTab) ? initialTab : 'company');
  const [overview, setOverview] = useState<VaultOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(() => {
    const raw = Number(searchParams.get('staffId') || 0);
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  });
  const [staffSearch, setStaffSearch] = useState('');
  const [companySearch, setCompanySearch] = useState('');
  const [radarFilter, setRadarFilter] = useState<RadarFilter>('all');
  const [radarScope, setRadarScope] = useState<ScopeFilter>('all');
  const [editor, setEditor] = useState<EditorDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingSlotKey, setUploadingSlotKey] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<VaultDoc | null>(null);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const res = await apiGet<VaultOverview>('/api/v1/company-vault/overview');
      setOverview(res);
      if (res.staffRoster.length > 0) {
        setSelectedStaffId((prev) => {
          if (prev && res.staffRoster.some((s) => s.id === prev)) return prev;
          return res.staffRoster[0]!.id;
        });
      }
      if (!res.canManage && tab === 'company') {
        setTab('staff');
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast, tab]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['files', 'hr']);

  function switchTab(next: VaultTab) {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  const companyChecklist = overview?.companyChecklist ?? COMPANY_VAULT_CHECKLIST;
  const staffChecklist = overview?.staffChecklist ?? STAFF_VAULT_CHECKLIST;
  const canManage = Boolean(overview?.canManage);

  const companyDocByKey = useMemo(() => {
    const m = new Map<string, VaultDoc>();
    for (const d of overview?.companyDocs ?? []) {
      if (!m.has(d.docKey)) m.set(d.docKey, d);
    }
    return m;
  }, [overview?.companyDocs]);

  const customCompanyDocs = useMemo(() => {
    const stdKeys = new Set(companyChecklist.map((c) => c.docKey));
    return (overview?.companyDocs ?? []).filter((d) => !stdKeys.has(d.docKey));
  }, [overview?.companyDocs, companyChecklist]);

  const filteredCompanyChecklist = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    if (!q) return companyChecklist;
    return companyChecklist.filter((slot) => {
      const existing = companyDocByKey.get(slot.docKey);
      return [slot.title, slot.category, slot.defaultAuthority, existing?.docNumber || '', existing?.notes || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [companyChecklist, companySearch, companyDocByKey]);

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    const list = overview?.staffRoster ?? [];
    if (!q) return list;
    return list.filter((s) =>
      [s.name, s.empCode, s.email, s.designation, s.role].join(' ').toLowerCase().includes(q),
    );
  }, [overview?.staffRoster, staffSearch]);

  const activeStaff = useMemo(() => {
    const list = overview?.staffRoster ?? [];
    return list.find((s) => s.id === selectedStaffId) ?? list[0] ?? null;
  }, [overview?.staffRoster, selectedStaffId]);

  const activeStaffDocs = useMemo(() => {
    if (!activeStaff) return [];
    return (overview?.staffDocs ?? []).filter((d) => d.staffUserId === activeStaff.id);
  }, [overview?.staffDocs, activeStaff]);

  const activeStaffDocByKey = useMemo(() => {
    const m = new Map<string, VaultDoc>();
    for (const d of activeStaffDocs) {
      if (!m.has(d.docKey)) m.set(d.docKey, d);
    }
    return m;
  }, [activeStaffDocs]);

  const customStaffDocs = useMemo(() => {
    const stdKeys = new Set(staffChecklist.map((c) => c.docKey));
    return activeStaffDocs.filter((d) => !stdKeys.has(d.docKey));
  }, [activeStaffDocs, staffChecklist]);

  const filteredRadar = useMemo(() => {
    const rows = overview?.expiryRadar ?? [];
    return rows.filter((d) => {
      if (radarScope !== 'all' && d.scope !== radarScope) return false;
      if (radarFilter === 'all') return true;
      if (radarFilter === 'expired') return d.expiryState === 'expired';
      if (radarFilter === '30') return d.daysRemaining !== null && d.daysRemaining >= 0 && d.daysRemaining <= 30;
      if (radarFilter === '60') return d.daysRemaining !== null && d.daysRemaining >= 0 && d.daysRemaining <= 60;
      if (radarFilter === '90') return d.daysRemaining !== null && d.daysRemaining >= 0 && d.daysRemaining <= 90;
      return true;
    });
  }, [overview?.expiryRadar, radarFilter, radarScope]);

  function openSlotEditor(
    scope: 'company' | 'staff',
    slot: VaultChecklistSlot,
    existing: VaultDoc | null,
    staffMember: StaffVaultSummary | null,
  ) {
    setEditor({
      id: existing?.id,
      scope,
      staffUserId: scope === 'staff' ? staffMember?.id ?? null : null,
      staffName: scope === 'staff' ? staffMember?.name ?? '' : '',
      docKey: slot.docKey,
      isCustom: false,
      title: existing?.title || slot.title,
      category: existing?.category || slot.category,
      docNumber: existing?.docNumber || slot.defaultDocNumber || '',
      issuingAuthority: existing?.issuingAuthority || slot.defaultAuthority,
      issueDate: existing?.issueDate || '',
      expiryDate: existing?.expiryDate || '',
      status: existing?.status || (existing?.fileUrl ? 'uploaded' : 'pending'),
      fileUrl: existing?.fileUrl || '',
      fileName: existing?.fileName || '',
      fileMime: existing?.fileMime || '',
      fileSizeBytes: existing?.fileSizeBytes || 0,
      notes: existing?.notes || '',
    });
  }

  function openCustomEditor(scope: 'company' | 'staff', staffMember: StaffVaultSummary | null) {
    setEditor({
      scope,
      staffUserId: scope === 'staff' ? staffMember?.id ?? null : null,
      staffName: scope === 'staff' ? staffMember?.name ?? '' : '',
      docKey: `custom_${Date.now().toString(36)}`,
      isCustom: true,
      title: '',
      category: scope === 'company' ? 'Corporate Governance' : 'HR & Compliance',
      docNumber: '',
      issuingAuthority: scope === 'company' ? 'Dubai / UAE Authority' : 'Betterway HR Operations',
      issueDate: '',
      expiryDate: '',
      status: 'pending',
      fileUrl: '',
      fileName: '',
      fileMime: '',
      fileSizeBytes: 0,
      notes: '',
    });
  }

  function openExistingDocEditor(doc: VaultDoc) {
    setEditor({
      id: doc.id,
      scope: doc.scope,
      staffUserId: doc.staffUserId,
      staffName: doc.staffName,
      docKey: doc.docKey,
      isCustom: doc.docKey.startsWith('custom_'),
      title: doc.title,
      category: doc.category,
      docNumber: doc.docNumber,
      issuingAuthority: doc.issuingAuthority,
      issueDate: doc.issueDate || '',
      expiryDate: doc.expiryDate || '',
      status: doc.status,
      fileUrl: doc.fileUrl || '',
      fileName: doc.fileName || '',
      fileMime: doc.fileMime || '',
      fileSizeBytes: doc.fileSizeBytes || 0,
      notes: doc.notes || '',
    });
  }

  async function handleQuickUpload(
    scope: 'company' | 'staff',
    slot: VaultChecklistSlot,
    existing: VaultDoc | null,
    staffMember: StaffVaultSummary | null,
    file: File,
  ) {
    const key = `${scope}:${staffMember?.id ?? 'co'}:${slot.docKey}`;
    setUploadingSlotKey(key);
    try {
      const up = await uploadFile<{ url: string; name: string; mime: string; sizeBytes: number }>(
        '/api/v1/company-vault/upload',
        file,
      );
      if (existing) {
        await apiPatch(`/api/v1/company-vault/docs/${existing.id}`, {
          file_url: up.url,
          file_name: up.name,
          file_mime: up.mime,
          file_size_bytes: up.sizeBytes,
          status: existing.status === 'verified' ? 'verified' : 'uploaded',
        });
      } else {
        await apiPost('/api/v1/company-vault/docs', {
          scope,
          staff_user_id: scope === 'staff' ? staffMember?.id : null,
          staff_name: scope === 'staff' ? staffMember?.name : '',
          doc_key: slot.docKey,
          title: slot.title,
          category: slot.category,
          doc_number: slot.defaultDocNumber || '',
          issuing_authority: slot.defaultAuthority,
          status: 'uploaded',
          file_url: up.url,
          file_name: up.name,
          file_mime: up.mime,
          file_size_bytes: up.sizeBytes,
        });
      }
      toast.success(`Uploaded ${file.name}`);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setUploadingSlotKey(null);
    }
  }

  async function handleEditorFileUpload(file: File) {
    if (!editor) return;
    setSaving(true);
    try {
      const up = await uploadFile<{ url: string; name: string; mime: string; sizeBytes: number }>(
        '/api/v1/company-vault/upload',
        file,
      );
      setEditor((prev) =>
        prev
          ? {
              ...prev,
              fileUrl: up.url,
              fileName: up.name,
              fileMime: up.mime,
              fileSizeBytes: up.sizeBytes,
              status: prev.status === 'pending' ? 'uploaded' : prev.status,
            }
          : prev,
      );
      toast.success(`Attached ${file.name}`);
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  async function saveEditor(e: React.FormEvent) {
    e.preventDefault();
    if (!editor) return;
    if (!editor.title.trim()) {
      toast.error('Document title is required');
      return;
    }
    setSaving(true);
    try {
      if (editor.id) {
        await apiPatch(`/api/v1/company-vault/docs/${editor.id}`, {
          title: editor.title.trim(),
          category: editor.category.trim(),
          doc_number: editor.docNumber.trim(),
          issuing_authority: editor.issuingAuthority.trim(),
          issue_date: editor.issueDate || null,
          expiry_date: editor.expiryDate || null,
          status: editor.status,
          file_url: editor.fileUrl || null,
          file_name: editor.fileName || null,
          file_mime: editor.fileMime || null,
          file_size_bytes: editor.fileSizeBytes || 0,
          notes: editor.notes.trim(),
        });
      } else {
        await apiPost('/api/v1/company-vault/docs', {
          scope: editor.scope,
          staff_user_id: editor.staffUserId,
          staff_name: editor.staffName,
          doc_key: editor.docKey,
          title: editor.title.trim(),
          category: editor.category.trim(),
          doc_number: editor.docNumber.trim(),
          issuing_authority: editor.issuingAuthority.trim(),
          issue_date: editor.issueDate || null,
          expiry_date: editor.expiryDate || null,
          status: editor.status,
          file_url: editor.fileUrl || null,
          file_name: editor.fileName || null,
          file_mime: editor.fileMime || null,
          file_size_bytes: editor.fileSizeBytes || 0,
          notes: editor.notes.trim(),
          upsert: !editor.isCustom,
        });
      }
      toast.success('Vault document saved');
      setEditor(null);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  async function verifyDoc(doc: VaultDoc) {
    try {
      await apiPatch(`/api/v1/company-vault/docs/${doc.id}`, { status: 'verified' });
      toast.success(`Verified "${doc.title}"`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function deleteDoc(doc: VaultDoc) {
    if (!window.confirm(`Delete "${doc.title}" from the Document Vault?`)) return;
    try {
      await apiDelete(`/api/v1/company-vault/docs/${doc.id}`);
      toast.success(`Removed "${doc.title}"`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  function openComplianceAuditPrint() {
    if (!overview) return;
    const companyRows = companyChecklist.map((slot) => {
      const d = companyDocByKey.get(slot.docKey);
      return [
        slot.title,
        d?.docNumber || slot.defaultDocNumber || '—',
        d?.issuingAuthority || slot.defaultAuthority,
        d?.expiryDate || (slot.hasExpiry ? 'Pending' : 'N/A'),
        d ? d.effectiveStatus.toUpperCase() : 'PENDING',
      ];
    });
    const radarRows = overview.expiryRadar.map((d) => [
      d.scope === 'company' ? 'Company' : `Staff · ${d.staffName || 'Employee'}`,
      d.title,
      d.docNumber || '—',
      d.expiryDate || '—',
      d.daysRemaining !== null
        ? d.daysRemaining < 0
          ? `EXPIRED (${Math.abs(d.daysRemaining)}d ago)`
          : `${d.daysRemaining} days`
        : '—',
      d.effectiveStatus.toUpperCase(),
    ]);
    const staffRows = overview.staffRoster.map((s) => [
      `${s.empCode} · ${s.name}`,
      s.designation,
      `${s.completedStandardCount} / ${s.totalStandardCount} (${s.completionPct}%)`,
      String(s.verifiedCount),
      s.expiredCount > 0 ? `${s.expiredCount} Expired` : s.expiringSoonCount > 0 ? `${s.expiringSoonCount} Expiring` : 'Compliant',
    ]);

    setStudioDoc({
      title: 'UAE Corporate & Staff Document Vault Compliance Audit',
      subtitle: 'DET, DUL, FTA VAT, MOHRE, GDRFA & Staff HR Renewal Readiness Register',
      docCategory: 'Corporate & HR Governance Audit',
      referenceCode: `BW-VAULT-${overview.todayDubai.replace(/-/g, '')}`,
      issueDate: overview.todayDubai,
      advisorName: 'Betterway Corporate Governance & HR',
      advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
      executiveSummary: `Consolidated UAE compliance snapshot across ${companyChecklist.length} statutory corporate document slots (${overview.summary.companyCompletionPct}% populated), ${overview.staffRoster.length} active staff HR dossiers (${overview.summary.staffCompletionPct}% avg completion), ${overview.summary.expiredCount} expired items, and ${overview.summary.expiring60Count} renewals due within 60 days.`,
      metrics: [
        { label: 'Company Vault Ready', value: `${overview.summary.companyCompletionPct}%` },
        { label: 'Staff HR Vault Avg', value: `${overview.summary.staffCompletionPct}%` },
        { label: 'Verified Records', value: String(overview.summary.verifiedCount) },
        { label: 'Expired / <=60d Due', value: `${overview.summary.expiredCount} / ${overview.summary.expiring60Count}` },
      ],
      sections: [
        {
          id: 'vault_company_table',
          title: '1. UAE Corporate Licence & Statutory Register (12 Standard Slots)',
          type: 'table',
          headers: ['Document', 'Doc / Licence #', 'Issuing Authority', 'Expiry Date', 'Status'],
          rows: companyRows,
        },
        {
          id: 'vault_staff_summary',
          title: '2. Staff HR Document Vault Readiness by Employee',
          type: 'table',
          headers: ['Employee', 'Designation', 'Checklist Completion', 'Verified', 'Renewal Alert'],
          rows: staffRows,
        },
        {
          id: 'vault_expiry_radar',
          title: '3. Unified Expiry Radar & Upcoming Renewals',
          type: 'table',
          headers: ['Scope / Holder', 'Document', 'Ref #', 'Expiry Date', 'Countdown', 'Status'],
          rows: radarRows.length > 0 ? radarRows : [['—', 'No expiry dates logged yet', '—', '—', '—', '—']],
        },
      ],
    });
  }

  function renderDocCard(
    scope: 'company' | 'staff',
    slot: VaultChecklistSlot | null,
    doc: VaultDoc | null,
    staffMember: StaffVaultSummary | null,
  ) {
    const title = doc?.title || slot?.title || 'Custom Document';
    const category = doc?.category || slot?.category || 'General';
    const authority = doc?.issuingAuthority || slot?.defaultAuthority || '';
    const docNo = doc?.docNumber || slot?.defaultDocNumber || '';
    const sp = statusPillProps(doc);
    const ep = expiryBadgeProps(doc);
    const uploadKey = `${scope}:${staffMember?.id ?? 'co'}:${slot?.docKey || doc?.docKey || 'custom'}`;
    const isUploading = uploadingSlotKey === uploadKey;

    return (
      <SpotlightSurface
        key={doc ? `doc-${doc.id}` : `slot-${scope}-${staffMember?.id ?? 'co'}-${slot?.docKey}`}
        className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] dark:bg-[var(--bw-card)] p-4 flex flex-col justify-between gap-3"
      >
        <div className="space-y-2 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#0E6954] dark:text-[#8adbc4]">
                {category}
                {slot?.mandatory === false && <span className="ml-1.5 opacity-60">· Optional</span>}
              </div>
              <h3 className="text-sm font-bold leading-snug break-words">{title}</h3>
            </div>
            <div className="flex flex-wrap justify-end gap-1 shrink-0">
              <StatusPill label={sp.label} tone={sp.tone} />
            </div>
          </div>

          {ep && (
            <div>
              <StatusPill label={ep.label} tone={ep.tone} />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] dark:bg-white/[0.04] rounded-xl p-2.5">
            <div className="min-w-0">
              <span className="opacity-65">Doc #: </span>
              <span className="font-mono font-semibold break-all">{docNo || 'Not entered'}</span>
            </div>
            <div className="min-w-0">
              <span className="opacity-65">Expiry: </span>
              <span className="font-mono font-semibold">{doc?.expiryDate || (slot?.hasExpiry === false ? 'No Expiry' : 'Not set')}</span>
            </div>
            <div className="sm:col-span-2 min-w-0 truncate">
              <span className="opacity-65">Authority: </span>
              <span className="font-medium">{authority || '—'}</span>
            </div>
            {doc?.fileName && (
              <div className="sm:col-span-2 min-w-0 flex items-center gap-1.5 text-[#0E6954] dark:text-[#8adbc4] font-medium truncate">
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{doc.fileName}</span>
                <span className="opacity-70 shrink-0">({fmtBytes(doc.fileSizeBytes)})</span>
              </div>
            )}
          </div>

          {doc?.notes && (
            <p className="text-[11px] text-[var(--bwos-muted,#516075)] line-clamp-2">{doc.notes}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
          {canManage && (
            <button
              type="button"
              onClick={() =>
                slot
                  ? openSlotEditor(scope, slot, doc, staffMember)
                  : doc
                    ? openExistingDocEditor(doc)
                    : undefined
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-[var(--bwos-border,rgba(7,14,26,0.12))] cursor-pointer"
            >
              <Edit3 className="w-3 h-3" /> {doc ? 'Edit' : 'Record'}
            </button>
          )}

          {canManage && slot && (
            <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#0E6954] text-white hover:bg-[#0b5645] cursor-pointer">
              <Upload className="w-3 h-3" /> {isUploading ? 'Uploading…' : doc?.fileUrl ? 'Replace File' : 'Upload File'}
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx"
                className="sr-only"
                disabled={isUploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleQuickUpload(scope, slot, doc, staffMember, f);
                }}
              />
            </label>
          )}

          {doc?.fileUrl && (
            <>
              <button
                type="button"
                onClick={() => setPreviewDoc(doc)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#070E1A] text-[#D7B158] border border-[#D7B158]/40 cursor-pointer"
              >
                <Eye className="w-3 h-3" /> Preview
              </button>
              <button
                type="button"
                onClick={() => downloadAuthFile(`${doc.fileUrl}?download=1`, doc.fileName || `${doc.docKey}.pdf`)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] cursor-pointer"
              >
                <Download className="w-3 h-3" /> Download
              </button>
            </>
          )}

          {canManage && doc && doc.status !== 'verified' && (
            <button
              type="button"
              onClick={() => verifyDoc(doc)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#edf7f4] text-[#0a4a3e] border border-[#c5e4da] cursor-pointer"
            >
              <CheckCircle2 className="w-3 h-3" /> Verify ✓
            </button>
          )}

          {canManage && doc && (
            <button
              type="button"
              onClick={() => deleteDoc(doc)}
              aria-label={`Delete ${title}`}
              className="ml-auto inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </SpotlightSurface>
    );
  }

  return (
    <CorporatePageTransition className="space-y-5">
      <div data-testid="company-staff-vault-page" className="space-y-5">
        <PageHeader
          eyebrow="Sovereign Corporate & HR Repository"
          title="Company & Staff Document Vault"
          subtitle="Unified UAE corporate licence vault (DET 1193921, DUL CC5804, FTA VAT, MOHRE, GDRFA, Lease) & per-employee HR document compliance with live Expiry Radar."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <CorporateActionButton
                variant="gold"
                size="sm"
                icon={<Printer className="w-3.5 h-3.5" />}
                onClick={openComplianceAuditPrint}
              >
                Vault Compliance Audit
              </CorporateActionButton>
              <CorporateActionButton
                variant="secondary"
                size="sm"
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={load}
              >
                Refresh
              </CorporateActionButton>
            </div>
          }
        />

        {/* KPI Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricTile
            label="Company Vault Ready"
            value={`${overview?.summary.companyCompletionPct ?? 0}%`}
            hint={`${companyChecklist.length} UAE corporate slots`}
            tone="navy"
          />
          <MetricTile
            label="Staff HR Vault Avg"
            value={`${overview?.summary.staffCompletionPct ?? 0}%`}
            hint={`${overview?.staffRoster.length ?? 0} live staff seats`}
            tone="emerald"
          />
          <MetricTile
            label="Verified Documents"
            value={overview?.summary.verifiedCount ?? 0}
            hint={`${overview?.summary.totalDocs ?? 0} total stored records`}
            tone="gold"
          />
          <MetricTile
            label="Expiry Radar Alerts"
            value={`${overview?.summary.expiredCount ?? 0} / ${overview?.summary.expiring60Count ?? 0}`}
            hint="Expired · Expiring <= 60d"
            tone={(overview?.summary.expiredCount ?? 0) > 0 ? 'red' : 'default'}
          />
        </div>

        {/* 3-Tab Vault Rail */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <AnimatedTabRail<VaultTab>
            value={tab}
            onChange={switchTab}
            layoutIdPrefix="company-staff-vault-tabs"
            tabs={[
              ...(canManage
                ? [
                    {
                      id: 'company' as const,
                      label: 'Company Records Vault',
                      icon: <Building2 className="w-3.5 h-3.5" />,
                      count: overview?.companyDocs.length ?? 0,
                      testId: 'vault-tab-company',
                    },
                  ]
                : []),
              {
                id: 'staff',
                label: 'Staff HR Document Vault',
                icon: <Users className="w-3.5 h-3.5" />,
                count: overview?.staffRoster.length ?? 0,
                testId: 'vault-tab-staff',
              },
              {
                id: 'radar',
                label: 'Expiry Radar & Renewals',
                icon: <CalendarClock className="w-3.5 h-3.5" />,
                count: overview?.expiryRadar.length ?? 0,
                testId: 'vault-tab-radar',
              },
            ]}
          />

          {canManage && tab === 'company' && (
            <CorporateActionButton
              variant="primary"
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => openCustomEditor('company', null)}
            >
              Add Custom Company Document
            </CorporateActionButton>
          )}
          {canManage && tab === 'staff' && activeStaff && (
            <CorporateActionButton
              variant="primary"
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => openCustomEditor('staff', activeStaff)}
            >
              Add Custom Staff Document
            </CorporateActionButton>
          )}
        </div>

        {loading && !overview ? (
          <SectionCard title="Loading Company & Staff Documents">
            <SkeletonRows rows={6} />
          </SectionCard>
        ) : (
          <>
            {/* TAB 1: COMPANY RECORDS VAULT */}
            {tab === 'company' && canManage && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                    <input
                      type="text"
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                      placeholder="Filter corporate licences, DET, DUL, VAT, MOHRE…"
                      className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="text-xs text-[var(--bwos-muted,#516075)]">
                    Official UAE Corporate Checklist ({companyChecklist.length} standard slots + {customCompanyDocs.length} custom)
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredCompanyChecklist.map((slot) =>
                    renderDocCard('company', slot, companyDocByKey.get(slot.docKey) ?? null, null),
                  )}
                  {customCompanyDocs.map((doc) => renderDocCard('company', null, doc, null))}
                </div>
              </div>
            )}

            {/* TAB 2: STAFF HR DOCUMENT VAULT */}
            {tab === 'staff' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-4 space-y-3">
                  <SectionCard
                    title={`Live Staff Roster (${filteredStaff.length})`}
                    actions={<FolderLock className="w-4 h-4 text-[#0E6954]" />}
                  >
                    <div className="relative mb-3">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                      <input
                        type="text"
                        value={staffSearch}
                        onChange={(e) => setStaffSearch(e.target.value)}
                        placeholder="Search staff by name, code, role…"
                        className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      />
                    </div>
                    <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
                      {filteredStaff.map((s) => {
                        const selected = activeStaff?.id === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setSelectedStaffId(s.id)}
                            className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                              selected
                                ? 'bg-[#070E1A] text-white border-[#D7B158]'
                                : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.1))] hover:border-[#0E6954]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">{s.name}</div>
                                <div className={`text-[11px] truncate ${selected ? 'text-white/75' : 'opacity-70'}`}>
                                  {s.empCode} · {s.designation}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                  selected
                                    ? 'bg-[#D7B158] text-[#070E1A]'
                                    : 'bg-[#0E6954]/12 text-[#0E6954]'
                                }`}
                              >
                                {s.completionPct}%
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#0E6954]"
                                style={{ width: `${Math.min(100, s.completionPct)}%` }}
                              />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className={selected ? 'text-white/80' : 'opacity-75'}>
                                {s.completedStandardCount}/{s.totalStandardCount} HR docs
                              </span>
                              {s.expiredCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold">
                                  {s.expiredCount} Expired
                                </span>
                              )}
                              {s.expiringSoonCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-[#070E1A] font-bold">
                                  {s.expiringSoonCount} Expiring
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                      {filteredStaff.length === 0 && (
                        <div className="py-6 text-center text-xs opacity-70">No matching staff records.</div>
                      )}
                    </div>
                  </SectionCard>
                </div>

                <div className="lg:col-span-8 space-y-4">
                  {activeStaff ? (
                    <>
                      <SectionCard
                        title={`${activeStaff.name} — UAE HR Document Vault (${activeStaff.completionPct}%)`}
                        subtitle={`${activeStaff.empCode} · ${activeStaff.designation} · ${activeStaff.email}`}
                        actions={
                          <div className="flex flex-wrap gap-1.5">
                            <StatusPill
                              label={`${activeStaff.completedStandardCount}/${activeStaff.totalStandardCount} Checklist`}
                              tone={activeStaff.completionPct >= 80 ? 'emerald' : 'gold'}
                            />
                            {activeStaff.expiredCount > 0 && (
                              <StatusPill label={`${activeStaff.expiredCount} Expired`} tone="red" />
                            )}
                          </div>
                        }
                      >
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {staffChecklist.map((slot) =>
                            renderDocCard('staff', slot, activeStaffDocByKey.get(slot.docKey) ?? null, activeStaff),
                          )}
                          {customStaffDocs.map((doc) => renderDocCard('staff', null, doc, activeStaff))}
                        </div>
                      </SectionCard>
                    </>
                  ) : (
                    <NoticePanel
                      tone="info"
                      title="Select an Employee"
                      message="Choose a staff member from the roster to inspect or upload their 11 UAE HR compliance documents."
                    />
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: EXPIRY RADAR & RENEWALS */}
            {tab === 'radar' && (
              <SectionCard
                title={`Unified Expiry Radar & Renewals (${filteredRadar.length})`}
                subtitle="Live Dubai GST countdown across both Corporate Licences and Staff Immigration / HR records."
                actions={
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 'expired', '30', '60', '90'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setRadarFilter(f)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          radarFilter === f
                            ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                            : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                        }`}
                      >
                        {f === 'all' ? 'All' : f === 'expired' ? 'Expired' : `<= ${f} Days`}
                      </button>
                    ))}
                    {canManage && (
                      <select
                        value={radarScope}
                        onChange={(e) => setRadarScope(e.target.value as ScopeFilter)}
                        className="h-7 px-2 rounded-lg text-[11px] font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                      >
                        <option value="all">Company + Staff</option>
                        <option value="company">Company Only</option>
                        <option value="staff">Staff Only</option>
                      </select>
                    )}
                  </div>
                }
              >
                {filteredRadar.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--bwos-muted,#516075)]">
                    <ShieldCheck className="w-8 h-8 text-[#0E6954] mx-auto mb-2" />
                    No documents match this renewal window. Add expiry dates to Company or Staff documents to track them here automatically.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse min-w-[680px]">
                      <thead>
                        <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[11px] uppercase tracking-wider opacity-70">
                          <th className="py-2.5 pr-3">Scope / Holder</th>
                          <th className="py-2.5 px-3">Document</th>
                          <th className="py-2.5 px-3">Ref #</th>
                          <th className="py-2.5 px-3">Expiry Date</th>
                          <th className="py-2.5 px-3">Countdown</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 pl-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                        {filteredRadar.map((doc) => {
                          const sp = statusPillProps(doc);
                          const ep = expiryBadgeProps(doc);
                          return (
                            <tr key={doc.id} className="hover:bg-[var(--bwos-surface-2,#F6F4EF)]/60">
                              <td className="py-2.5 pr-3 font-semibold">
                                {doc.scope === 'company' ? (
                                  <span className="inline-flex items-center gap-1 text-[#0E6954]">
                                    <Building2 className="w-3.5 h-3.5" /> Company HQ
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1">
                                    <Users className="w-3.5 h-3.5 opacity-70" /> {doc.staffName || `Staff #${doc.staffUserId}`}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold">{doc.title}</div>
                                <div className="text-[10px] opacity-65">{doc.issuingAuthority || doc.category}</div>
                              </td>
                              <td className="py-2.5 px-3 font-mono">{doc.docNumber || '—'}</td>
                              <td className="py-2.5 px-3 font-mono">{doc.expiryDate || '—'}</td>
                              <td className="py-2.5 px-3">{ep && <StatusPill label={ep.label} tone={ep.tone} />}</td>
                              <td className="py-2.5 px-3">
                                <StatusPill label={sp.label} tone={sp.tone} />
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {doc.fileUrl && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewDoc(doc)}
                                      className="px-2 py-1 rounded-lg bg-[#070E1A] text-[#D7B158] text-[11px] font-semibold cursor-pointer"
                                    >
                                      Preview
                                    </button>
                                  )}
                                  {canManage && (
                                    <button
                                      type="button"
                                      onClick={() => openExistingDocEditor(doc)}
                                      className="px-2 py-1 rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[11px] font-semibold cursor-pointer"
                                    >
                                      Update
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            )}
          </>
        )}

        {/* Editor Modal */}
        {editor && (
          <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] dark:bg-[#0C1524] border border-[#D7B158]/40 shadow-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#0E6954]">
                    {editor.scope === 'company' ? 'Company Records Vault' : `Staff HR Vault · ${editor.staffName}`}
                  </div>
                  <h2 className="text-lg font-extrabold">{editor.id ? 'Edit Vault Document' : editor.isCustom ? 'Add Custom Vault Document' : 'Record Checklist Document'}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  aria-label="Close document editor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={saveEditor} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">Document Title *</label>
                    <input
                      type="text"
                      required
                      value={editor.title}
                      onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                      placeholder="e.g. DET Trade Licence / Passport Copy"
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Category</label>
                    <input
                      type="text"
                      value={editor.category}
                      onChange={(e) => setEditor({ ...editor, category: e.target.value })}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Document / Licence #</label>
                    <input
                      type="text"
                      value={editor.docNumber}
                      onChange={(e) => setEditor({ ...editor, docNumber: e.target.value })}
                      placeholder="e.g. 1193921 / 784-1990-..."
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">Issuing Authority</label>
                    <input
                      type="text"
                      value={editor.issuingAuthority}
                      onChange={(e) => setEditor({ ...editor, issuingAuthority: e.target.value })}
                      placeholder="e.g. Department of Economy and Tourism (DET), Dubai"
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Issue Date</label>
                    <input
                      type="date"
                      value={editor.issueDate}
                      onChange={(e) => setEditor({ ...editor, issueDate: e.target.value })}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Expiry Date</label>
                    <input
                      type="date"
                      value={editor.expiryDate}
                      onChange={(e) => setEditor({ ...editor, expiryDate: e.target.value })}
                      className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Verification Status</label>
                    <select
                      value={editor.status}
                      onChange={(e) => setEditor({ ...editor, status: e.target.value })}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    >
                      <option value="pending">Pending</option>
                      <option value="uploaded">Uploaded</option>
                      <option value="verified">Verified ✓</option>
                      <option value="expired">Expired</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Attach File (PDF/JPG/PNG/DOCX/XLSX)</label>
                    <label className="h-9 px-3 rounded-xl bg-[#0E6954] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {editor.fileName ? `Replace (${editor.fileName.slice(0, 18)})` : 'Choose File (max 25 MB)'}
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleEditorFileUpload(f);
                        }}
                      />
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">Governance Notes / Renewal Instructions</label>
                    <textarea
                      rows={3}
                      value={editor.notes}
                      onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
                      placeholder="Renewal notes, PRO reference, signatory remarks…"
                      className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                  <CorporateActionButton variant="secondary" size="sm" onClick={() => setEditor(null)}>
                    Cancel
                  </CorporateActionButton>
                  <CorporateActionButton type="submit" variant="primary" size="sm" loading={saving}>
                    Save Vault Document
                  </CorporateActionButton>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Inline Preview Modal (PDF / Image / Download Fallback) */}
        {previewDoc && previewDoc.fileUrl && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-4xl h-[86vh] rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] dark:bg-[#0C1524] border border-[#D7B158]/40 shadow-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3 bg-[#070E1A] text-white flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#D7B158] truncate">{previewDoc.title}</div>
                  <div className="text-[11px] opacity-80 truncate">
                    {previewDoc.fileName} · {fmtBytes(previewDoc.fileSizeBytes)}
                    {previewDoc.docNumber ? ` · Ref ${previewDoc.docNumber}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <CorporateActionButton
                    variant="gold"
                    size="sm"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() =>
                      downloadAuthFile(`${previewDoc.fileUrl}?download=1`, previewDoc.fileName || `${previewDoc.docKey}.pdf`)
                    }
                  >
                    Download
                  </CorporateActionButton>
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(null)}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                    aria-label="Close document preview"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 bg-[#F6F4EF] dark:bg-[#070E1A] flex items-center justify-center overflow-auto p-3">
                {previewDoc.fileMime?.startsWith('image/') ? (
                  <img
                    src={previewDoc.fileUrl}
                    alt={previewDoc.title}
                    className="max-w-full max-h-full object-contain rounded-lg shadow"
                  />
                ) : previewDoc.fileMime === 'application/pdf' || previewDoc.fileUrl.endsWith('.pdf') ? (
                  <iframe
                    src={previewDoc.fileUrl}
                    title={previewDoc.title}
                    className="w-full h-full rounded-lg border border-black/10 bg-white"
                  />
                ) : (
                  <div className="text-center space-y-3 p-6 max-w-md">
                    <AlertTriangle className="w-10 h-10 text-[#D7B158] mx-auto" />
                    <div className="text-sm font-bold">Office Document Ready for Download</div>
                    <p className="text-xs opacity-75">
                      Browser inline preview supports PDF &amp; Image formats. Download <span className="font-mono">{previewDoc.fileName}</span> to open in Word or Excel.
                    </p>
                    <CorporateActionButton
                      variant="primary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() =>
                        downloadAuthFile(`${previewDoc.fileUrl}?download=1`, previewDoc.fileName || `${previewDoc.docKey}`)
                      }
                    >
                      Download Original File
                    </CorporateActionButton>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <DocumentPreviewStudio open={Boolean(studioDoc)} document={studioDoc} onClose={() => setStudioDoc(null)} />
      </div>
    </CorporatePageTransition>
  );
}
