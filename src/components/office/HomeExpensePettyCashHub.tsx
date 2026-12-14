'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  Crown,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Image as ImageIcon,
  Lock,
  Paperclip,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  X,
  XCircle,
} from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';
import { FormCustomiser } from '@/components/office/FormCustomiser';
import { invalidateApiCache, useInstantApi } from '@/lib/client-cache';
import { openDocumentPreviewStudio } from '@/lib/workspace/exporters';
import {
  ALLOWED_PROOF_MIMES,
  COMPANY_EXPENSE_CATEGORIES,
  COMPANY_PAYMENT_CHANNELS,
  MAX_PROOFS_PER_ENTRY,
  PETTY_CASH_CATEGORIES,
  STAFF_EXPENSE_CATEGORIES,
  STAFF_PAYMENT_METHODS,
  buildSafeCsv,
  computeVatSplit,
  dubaiTodayIso,
  type CompanyExpenseRecord,
  type CompanyExpenseStatus,
  type ExpenseHubPayload,
  type ExpenseProofAttachment,
  type PettyCashEntryType,
  type PettyCashLedgerRow,
  type StaffClaimLedger,
  type StaffClaimStatus,
  type StaffExpenseClaim,
  type VatMode,
} from '@/lib/office/expenses-petty-cash';

export type ExpenseHubTab = 'my_sheet' | 'all_staff' | 'company_sheet' | 'petty_cash' | 'reports';
type ReportRange = 'ALL_TIME' | 'THIS_MONTH' | 'LAST_30D' | 'THIS_QUARTER' | 'THIS_YEAR' | 'CUSTOM';
type ReportScope = 'ALL' | 'STAFF_CLAIMS' | 'COMPANY_EXPENSES' | 'PETTY_CASH';

const EXPENSE_BUILTINS = [
  { key: 'date', label: 'Voucher Date' },
  { key: 'category', label: 'Category' },
  { key: 'vendor', label: 'Vendor / Merchant' },
  { key: 'amount', label: 'AED Amount & 5% VAT' },
  { key: 'case_ref', label: 'Lead / Case Ref #' },
  { key: 'proof', label: 'Receipt Proof' },
];

const AED = new Intl.NumberFormat('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtAedExact = (n: number) => `AED ${AED.format(Number.isFinite(n) ? n : 0)}`;

const inputCls =
  'h-10 w-full rounded-[12px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-3 text-[12.5px] font-medium text-[var(--bw-ink)] outline-none transition placeholder:text-[var(--bw-muted)] focus:border-[var(--bw-primary)] focus:ring-2 focus:ring-[var(--bw-primary)]/20';

const textareaCls =
  'w-full rounded-[12px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-3 py-2.5 text-[12.5px] font-medium text-[var(--bw-ink)] outline-none transition placeholder:text-[var(--bw-muted)] focus:border-[var(--bw-primary)] focus:ring-2 focus:ring-[var(--bw-primary)]/20';

function downloadCsvFile(filename: string, csvText: string) {
  const blob = new Blob([`\uFEFF${csvText}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 8000);
}

/** Compresses receipt photos cleanly on-device so phone camera receipts save instantaneously. */
async function compressImageToDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string; sizeBytes: number }> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.readAsDataURL(file);
  });

  if (file.size <= 220_000 && (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp')) {
    return { dataUrl: rawUrl, mimeType: file.type, sizeBytes: file.size };
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const maxDim = 1280;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawUrl, mimeType: file.type || 'image/jpeg', sizeBytes: file.size });
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL('image/jpeg', 0.78);
      const approxBytes = Math.round((compressed.length * 3) / 4);
      resolve({ dataUrl: compressed, mimeType: 'image/jpeg', sizeBytes: approxBytes });
    };
    img.onerror = () => resolve({ dataUrl: rawUrl, mimeType: file.type || 'image/jpeg', sizeBytes: file.size });
    img.src = rawUrl;
  });
}

async function prepareProofAttachment(file: File): Promise<ExpenseProofAttachment | { error: string }> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_PROOF_MIMES.has(mime)) {
    return { error: `Unsupported proof format "${file.name}". Use JPG, PNG, WEBP, PDF, XLSX, or CSV.` };
  }
  if (mime.startsWith('image/')) {
    const { dataUrl, mimeType, sizeBytes } = await compressImageToDataUrl(file);
    return {
      id: `prf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mimeType,
      sizeBytes,
      dataUrl,
      uploadedAt: new Date().toISOString(),
    };
  }
  if (file.size > 520_000) {
    return {
      error: `"${file.name}" exceeds 520 KB inline limit. Compress PDF/file or upload a photo screenshot of the receipt.`,
    };
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
  return {
    id: `prf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    mimeType: mime,
    sizeBytes: file.size,
    dataUrl,
    uploadedAt: new Date().toISOString(),
  };
}

function ClaimStatusBadge({ status }: { status: StaffClaimStatus | CompanyExpenseStatus | string }) {
  const styles: Record<string, string> = {
    Submitted: 'bw-pill-followup',
    'Pending Payment': 'bw-pill-followup',
    Approved: 'bw-pill-ongoing',
    Reimbursed: 'bw-pill-ongoing',
    Paid: 'bw-pill-ongoing',
    Rejected: 'bw-pill-alert-red',
    'FLOAT IN': 'bw-pill-ongoing',
    'CASH OUT': 'bw-pill-followup',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold tracking-[0.02em] ${
        styles[status] || 'bg-[var(--bw-soft)] text-[var(--bw-ink)] border-[var(--bw-line)]'
      }`}
    >
      {status}
    </span>
  );
}

function ProofUploader({
  proofs,
  onChange,
  onError,
  compactLabel = 'Attach receipt photo / PDF proof',
}: {
  proofs: ExpenseProofAttachment[];
  onChange: (next: ExpenseProofAttachment[]) => void;
  onError: (msg: string) => void;
  compactLabel?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const next = [...proofs];
    for (const file of Array.from(list)) {
      if (next.length >= MAX_PROOFS_PER_ENTRY) {
        onError(`Maximum ${MAX_PROOFS_PER_ENTRY} proof files per entry.`);
        break;
      }
      const res = await prepareProofAttachment(file);
      if ('error' in res) {
        onError(res.error);
      } else {
        next.push(res);
      }
    }
    onChange(next);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,.csv,.xlsx,.xls"
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-dashed border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/55 px-3.5 text-[12px] font-bold text-[var(--bw-primary-ink)] hover:border-[var(--bw-primary)] hover:bg-[var(--bw-primary-tint)] transition cursor-pointer"
        >
          <Upload size={14} />
          <span>{compactLabel}</span>
          {proofs.length > 0 && (
            <span className="rounded-full bg-[var(--bw-primary)] px-1.5 py-0.5 text-[10px] font-mono-num text-white">
              {proofs.length}/{MAX_PROOFS_PER_ENTRY}
            </span>
          )}
        </button>

        {proofs.map((p) => (
          <span
            key={p.id}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--bw-ink)]"
          >
            {p.mimeType.startsWith('image/') ? (
              <ImageIcon size={12} className="text-[var(--bw-primary)] shrink-0" />
            ) : (
              <FileText size={12} className="text-[var(--bw-gold-deep)] shrink-0" />
            )}
            <span className="max-w-[130px] truncate">{p.name}</span>
            <button
              type="button"
              onClick={() => onChange(proofs.filter((x) => x.id !== p.id))}
              aria-label={`Remove ${p.name}`}
              className="grid size-4 place-items-center rounded-full border-0 bg-transparent text-[var(--bw-muted)] hover:text-[var(--bw-danger)] cursor-pointer"
            >
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

function ProofCell({
  proofRef,
  proofs,
  onInspect,
}: {
  proofRef: string;
  proofs: ExpenseProofAttachment[];
  onInspect: (proof: ExpenseProofAttachment, meta: string) => void;
}) {
  if (!proofRef && (!proofs || proofs.length === 0)) {
    return <span className="text-[11px] text-[var(--bw-muted)]">Description only</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {proofs.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onInspect(p, proofRef)}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--bw-primary-ink)] hover:border-[var(--bw-primary)] transition cursor-pointer"
          title={`View proof: ${p.name}`}
        >
          {p.mimeType.startsWith('image/') ? <ImageIcon size={11} /> : <Paperclip size={11} />}
          <span className="max-w-[100px] truncate">{p.name}</span>
          <Eye size={10} />
        </button>
      ))}
      {proofRef && (
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--bw-ink)]">
          Ref: {proofRef}
        </span>
      )}
    </div>
  );
}

export function HomeExpensePettyCashHub({
  mode = 'full',
  initialTab,
}: {
  mode?: 'compact' | 'full';
  initialTab?: ExpenseHubTab;
} = {}) {
  const { user, toast } = useOs();
  const apiUrl = user?.id ? `/api/v1/office/expenses-petty-cash` : null;
  const { data: apiData, reload } = useInstantApi<ExpenseHubPayload>(apiUrl);
  const [livePayload, setLivePayload] = useState<ExpenseHubPayload | null>(null);
  const data = livePayload ?? apiData;

  const isOwner = Boolean(data?.permissions.canViewAllStaffClaims ?? user?.isOwner);
  const canCompany = Boolean(
    data?.permissions.canManageCompanyLedger ?? (user?.role === 'OWNER' || user?.role === 'OFFICE_ADMIN'),
  );

  const [tab, setTab] = useState<ExpenseHubTab>(initialTab ?? 'my_sheet');
  const [busy, setBusy] = useState(false);

  // ── 5. All-Time Reports & Analytics Filters ──
  const [repRange, setRepRange] = useState<ReportRange>('ALL_TIME');
  const [repScope, setRepScope] = useState<ReportScope>('ALL');
  const [repStatus, setRepStatus] = useState<string>('ALL');
  const [repSearch, setRepSearch] = useState('');
  const [repFrom, setRepFrom] = useState('');
  const [repTo, setRepTo] = useState('');

  // Sync payload & safe default tab whenever user switches or initialTab changes
  useEffect(() => {
    setLivePayload(null);
    setTab(initialTab ?? (user?.isOwner ? 'all_staff' : 'my_sheet'));
    invalidateApiCache('/api/v1/office/expenses-petty-cash');
    if (user?.id) void reload();
  }, [user?.id, user?.isOwner, initialTab, reload]);

  useEffect(() => {
    if (!isOwner && tab === 'all_staff') setTab('my_sheet');
    if (!canCompany && (tab === 'company_sheet' || tab === 'petty_cash')) setTab('my_sheet');
  }, [isOwner, canCompany, tab]);

  // ── 1. My Profile Expense & Petty Cash Form ──
  const [claimLedger, setClaimLedger] = useState<StaffClaimLedger>('EXPENSE_CLAIM');
  const [claimDate, setClaimDate] = useState(() => dubaiTodayIso());
  const [claimCategory, setClaimCategory] = useState<string>(STAFF_EXPENSE_CATEGORIES[0]);
  const [claimVendor, setClaimVendor] = useState('');
  const [claimAmount, setClaimAmount] = useState('');
  const [claimVatMode, setClaimVatMode] = useState<VatMode>('INCLUSIVE_5_PCT');
  const [claimPaymentMethod, setClaimPaymentMethod] = useState<string>(STAFF_PAYMENT_METHODS[0]);
  const [claimCaseRef, setClaimCaseRef] = useState('');
  const [claimProofRef, setClaimProofRef] = useState('');
  const [claimDesc, setClaimDesc] = useState('');
  const [claimProofs, setClaimProofs] = useState<ExpenseProofAttachment[]>([]);

  // ── 2. Owner All-Staff Filters & Decision Modal ──
  const [staffFilter, setStaffFilter] = useState<string>('ALL');
  const [staffLedgerFilter, setStaffLedgerFilter] = useState<string>('ALL');
  const [staffStatusFilter, setStaffStatusFilter] = useState<string>('ALL');
  const [staffSearch, setStaffSearch] = useState('');
  const [decidingClaim, setDecidingClaim] = useState<StaffExpenseClaim | null>(null);
  const [ownerNoteDraft, setOwnerNoteDraft] = useState('');

  // ── 3. Company Expense Sheet Form & Filters ──
  const [cmpDate, setCmpDate] = useState(() => dubaiTodayIso());
  const [cmpCategory, setCmpCategory] = useState<string>(COMPANY_EXPENSE_CATEGORIES[0]);
  const [cmpVendor, setCmpVendor] = useState('');
  const [cmpInvoiceNo, setCmpInvoiceNo] = useState('');
  const [cmpAmount, setCmpAmount] = useState('');
  const [cmpVatMode, setCmpVatMode] = useState<VatMode>('ADD_5_PCT');
  const [cmpChannel, setCmpChannel] = useState<string>(COMPANY_PAYMENT_CHANNELS[0]);
  const [cmpStatus, setCmpStatus] = useState<CompanyExpenseStatus>('Paid');
  const [cmpProofRef, setCmpProofRef] = useState('');
  const [cmpDesc, setCmpDesc] = useState('');
  const [cmpProofs, setCmpProofs] = useState<ExpenseProofAttachment[]>([]);
  const [cmpStatusFilter, setCmpStatusFilter] = useState<string>('ALL');
  const [cmpSearch, setCmpSearch] = useState('');

  // ── 4. Petty Cash Cashbook Form & Filters ──
  const [pcType, setPcType] = useState<PettyCashEntryType>('DISBURSEMENT');
  const [pcDate, setPcDate] = useState(() => dubaiTodayIso());
  const [pcCategory, setPcCategory] = useState<string>(PETTY_CASH_CATEGORIES[1]);
  const [pcParty, setPcParty] = useState('');
  const [pcAmount, setPcAmount] = useState('');
  const [pcProofRef, setPcProofRef] = useState('');
  const [pcDesc, setPcDesc] = useState('');
  const [pcProofs, setPcProofs] = useState<ExpenseProofAttachment[]>([]);
  const [pcFilterType, setPcFilterType] = useState<'ALL' | PettyCashEntryType>('ALL');

  // Proof Lightbox
  const [inspectingProof, setInspectingProof] = useState<{ proof: ExpenseProofAttachment; refText: string } | null>(null);

  const claimVatPreview = useMemo(() => computeVatSplit(Number(claimAmount), claimVatMode), [claimAmount, claimVatMode]);
  const cmpVatPreview = useMemo(() => computeVatSplit(Number(cmpAmount), cmpVatMode), [cmpAmount, cmpVatMode]);

  const mutate = useCallback(
    async (body: Record<string, unknown>, okMessage: string): Promise<boolean> => {
      setBusy(true);
      try {
        const res = await fetch('/api/v1/office/expenses-petty-cash', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const json = (await res.json()) as { error?: string; data?: ExpenseHubPayload };
        if (!res.ok) {
          toast(json.error || 'Could not save entry', 'err');
          return false;
        }
        if (json.data) setLivePayload(json.data);
        invalidateApiCache('/api/v1/office/expenses-petty-cash');
        toast(okMessage);
        return true;
      } catch {
        toast('Network error while saving entry', 'err');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  const removeEntry = useCallback(
    async (kind: 'claim' | 'company_expense' | 'petty_cash', id: string, label: string) => {
      if (!window.confirm(`Remove ${label}?`)) return;
      setBusy(true);
      try {
        const res = await fetch(`/api/v1/office/expenses-petty-cash?kind=${kind}&id=${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        const json = (await res.json()) as { error?: string; data?: ExpenseHubPayload };
        if (!res.ok) {
          toast(json.error || 'Could not delete record', 'err');
          return;
        }
        if (json.data) setLivePayload(json.data);
        invalidateApiCache('/api/v1/office/expenses-petty-cash');
        toast(`Removed ${label}`);
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  const submitOwnClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(claimAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast('Enter a valid AED amount greater than zero.', 'err');
      return;
    }
    if (!claimDesc.trim() && !claimProofRef.trim() && claimProofs.length === 0) {
      toast('Provide a receipt proof (photo/PDF or receipt ref) or a description.', 'err');
      return;
    }
    const ok = await mutate(
      {
        action: 'submit_claim',
        ledger: claimLedger,
        date: claimDate,
        category: claimCategory,
        vendor: claimVendor.trim() || 'General Merchant',
        amountAed: amt,
        vatMode: claimVatMode,
        paymentMethod: claimPaymentMethod,
        caseRef: claimCaseRef.trim(),
        proofRef: claimProofRef.trim(),
        description: claimDesc.trim(),
        proofs: claimProofs,
      },
      claimLedger === 'PETTY_CASH'
        ? 'Petty Cash voucher submitted to Owners.'
        : 'Expense claim submitted to Owners.',
    );
    if (ok) {
      setClaimVendor('');
      setClaimAmount('');
      setClaimCaseRef('');
      setClaimProofRef('');
      setClaimDesc('');
      setClaimProofs([]);
    }
  };

  const submitCompanyExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(cmpAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast('Enter a valid AED amount for the company expense.', 'err');
      return;
    }
    if (!cmpDesc.trim() && !cmpProofRef.trim() && cmpProofs.length === 0) {
      toast('Provide an invoice/receipt proof or a description.', 'err');
      return;
    }
    const ok = await mutate(
      {
        action: 'add_company_expense',
        date: cmpDate,
        category: cmpCategory,
        vendor: cmpVendor.trim() || 'Company Vendor',
        invoiceNo: cmpInvoiceNo.trim(),
        amountAed: amt,
        vatMode: cmpVatMode,
        paymentChannel: cmpChannel,
        status: cmpStatus,
        proofRef: cmpProofRef.trim(),
        description: cmpDesc.trim(),
        proofs: cmpProofs,
      },
      cmpChannel === 'Petty Cash Float' && cmpStatus === 'Paid'
        ? 'Company expense recorded & deducted from Petty Cash Cash-in-Hand.'
        : 'Company expense added to ledger.',
    );
    if (ok) {
      setCmpVendor('');
      setCmpInvoiceNo('');
      setCmpAmount('');
      setCmpProofRef('');
      setCmpDesc('');
      setCmpProofs([]);
    }
  };

  const submitPettyCash = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(pcAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast('Enter a valid AED amount for Petty Cash.', 'err');
      return;
    }
    if (!pcDesc.trim() && !pcProofRef.trim() && pcProofs.length === 0) {
      toast('Provide a receipt proof or description for the Petty Cash voucher.', 'err');
      return;
    }
    const ok = await mutate(
      {
        action: 'add_petty_cash',
        entryType: pcType,
        date: pcDate,
        category: pcCategory,
        partyName: pcParty.trim() || (pcType === 'TOP_UP' ? 'Oud Metha HQ Petty Cash Box' : 'Office Vendor'),
        amountAed: amt,
        proofRef: pcProofRef.trim(),
        description: pcDesc.trim(),
        proofs: pcProofs,
      },
      pcType === 'TOP_UP' ? 'Petty Cash float replenished (+AED).' : 'Petty Cash voucher recorded (-AED).',
    );
    if (ok) {
      setPcParty('');
      setPcAmount('');
      setPcProofRef('');
      setPcDesc('');
      setPcProofs([]);
    }
  };

  const runOwnerDecision = async (
    claim: StaffExpenseClaim,
    status: StaffClaimStatus,
    settleFromPettyCash = false,
    note?: string,
  ) => {
    const ok = await mutate(
      {
        action: 'decide_claim',
        id: claim.id,
        status,
        ownerNote: note !== undefined ? note : claim.ownerNote,
        settleFromPettyCash,
      },
      settleFromPettyCash
        ? `${claim.voucherNo} reimbursed & auto-posted to Petty Cash Cashbook.`
        : `${claim.voucherNo} marked as ${status}.`,
    );
    if (ok) {
      setDecidingClaim(null);
      setOwnerNoteDraft('');
    }
  };

  // Filtered datasets
  const myClaims = data?.myClaims ?? [];
  const allStaffClaims = useMemo(() => {
    const list = data?.allStaffClaims ?? [];
    const needle = staffSearch.trim().toLowerCase();
    return list.filter((c) => {
      if (staffFilter !== 'ALL' && c.submittedById !== staffFilter) return false;
      if (staffLedgerFilter !== 'ALL' && c.ledger !== staffLedgerFilter) return false;
      if (staffStatusFilter !== 'ALL' && c.status !== staffStatusFilter) return false;
      if (
        needle &&
        ![c.voucherNo, c.submittedByName, c.submittedByDepartment, c.vendor, c.category, c.description, c.proofRef, c.caseRef]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [data?.allStaffClaims, staffFilter, staffLedgerFilter, staffStatusFilter, staffSearch]);

  const companyExpenses = useMemo(() => {
    const list = data?.companyExpenses ?? [];
    const needle = cmpSearch.trim().toLowerCase();
    return list.filter((e) => {
      if (cmpStatusFilter !== 'ALL' && e.status !== cmpStatusFilter) return false;
      if (
        needle &&
        ![e.refNo, e.vendor, e.category, e.invoiceNo, e.description, e.paymentChannel, e.proofRef]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [data?.companyExpenses, cmpStatusFilter, cmpSearch]);

  const pettyCashRows = useMemo(() => {
    const list = data?.pettyCashLedger ?? [];
    if (pcFilterType === 'ALL') return list;
    return list.filter((r) => r.entryType === pcFilterType);
  }, [data?.pettyCashLedger, pcFilterType]);

  // Unified All-Time Data & Reports Engine (respects strict role isolation)
  type UnifiedReportEntry = {
    id: string;
    ref: string;
    date: string;
    source: 'STAFF_CLAIMS' | 'COMPANY_EXPENSES' | 'PETTY_CASH';
    sourceLabel: string;
    category: string;
    party: string;
    person: string;
    description: string;
    netAed: number;
    vatAed: number;
    grossAed: number;
    status: string;
    isCashIn: boolean;
    linkedSettlement?: boolean;
  };

  const allTimeUniverse = useMemo<UnifiedReportEntry[]>(() => {
    const rows: UnifiedReportEntry[] = [];
    const claimsPool = isOwner ? (data?.allStaffClaims ?? []) : (data?.myClaims ?? []);
    for (const c of claimsPool) {
      rows.push({
        id: `clm_${c.id}`,
        ref: c.voucherNo,
        date: c.date,
        source: 'STAFF_CLAIMS',
        sourceLabel: c.ledger === 'PETTY_CASH' ? 'Staff Petty Cash' : 'Staff Expense Claim',
        category: c.category,
        party: c.vendor,
        person: c.submittedByName,
        description: c.description || c.proofRef || '—',
        netAed: c.netAmountAed,
        vatAed: c.vatAed,
        grossAed: c.amountAed,
        status: c.status,
        isCashIn: false,
      });
    }
    if (canCompany) {
      for (const e of data?.companyExpenses ?? []) {
        rows.push({
          id: `cmp_${e.id}`,
          ref: e.refNo,
          date: e.date,
          source: 'COMPANY_EXPENSES',
          sourceLabel: 'Company Expense',
          category: e.category,
          party: e.vendor,
          person: e.recordedByName,
          description: e.description || e.invoiceNo || '—',
          netAed: e.netAmountAed,
          vatAed: e.vatAed,
          grossAed: e.amountAed,
          status: e.status,
          isCashIn: false,
        });
      }
      for (const p of data?.pettyCashLedger ?? []) {
        const isLinked = Boolean(p.linkedClaimId || p.linkedCompanyExpenseId);
        rows.push({
          id: `pc_${p.id}`,
          ref: p.voucherNo,
          date: p.date,
          source: 'PETTY_CASH',
          sourceLabel: p.entryType === 'TOP_UP' ? 'Petty Cash Float In' : isLinked ? 'Petty Cash Settlement' : 'Petty Cash Out',
          category: p.category,
          party: p.partyName,
          person: p.recordedByName,
          description: p.description || p.proofRef || '—',
          netAed: p.amountAed,
          vatAed: 0,
          grossAed: p.amountAed,
          status: p.entryType === 'TOP_UP' ? 'FLOAT IN' : 'CASH OUT',
          isCashIn: p.entryType === 'TOP_UP',
          linkedSettlement: isLinked,
        });
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [data, isOwner, canCompany]);

  const filteredReportRows = useMemo(() => {
    const today = dubaiTodayIso();
    const monthPrefix = today.slice(0, 7);
    const yearPrefix = today.slice(0, 4);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const qStartMonth = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
    const quarterStart = `${yearPrefix}-${String(qStartMonth).padStart(2, '0')}-01`;
    const needle = repSearch.trim().toLowerCase();

    return allTimeUniverse.filter((r) => {
      if (repScope !== 'ALL' && r.source !== repScope) return false;
      if (repStatus !== 'ALL' && r.status !== repStatus) return false;
      if (repRange === 'THIS_MONTH' && !r.date.startsWith(monthPrefix)) return false;
      if (repRange === 'THIS_YEAR' && !r.date.startsWith(yearPrefix)) return false;
      if (repRange === 'THIS_QUARTER' && r.date < quarterStart) return false;
      if (repRange === 'LAST_30D') {
        const ms = Date.parse(`${r.date}T00:00:00Z`);
        if (Number.isFinite(ms) && todayMs - ms > 30 * 86_400_000) return false;
      }
      if (repRange === 'CUSTOM') {
        if (repFrom && r.date < repFrom) return false;
        if (repTo && r.date > repTo) return false;
      }
      if (
        needle &&
        ![r.ref, r.sourceLabel, r.category, r.party, r.person, r.description, r.status]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [allTimeUniverse, repRange, repScope, repStatus, repSearch, repFrom, repTo]);

  const reportAnalytics = useMemo(() => {
    let totalSpendAed = 0;
    let totalNetAed = 0;
    let totalVatAed = 0;
    let totalFloatInAed = 0;
    const byMonth = new Map<
      string,
      { month: string; staffAed: number; companyAed: number; pettyCashOutAed: number; totalAed: number; count: number }
    >();
    const byCategory = new Map<string, { category: string; totalAed: number; count: number }>();

    for (const r of filteredReportRows) {
      if (r.status === 'Rejected') continue;
      if (r.isCashIn) {
        totalFloatInAed += r.grossAed;
        continue;
      }
      // Avoid double-counting linked petty cash disbursements when unified across all ledgers.
      if (repScope === 'ALL' && r.source === 'PETTY_CASH' && r.linkedSettlement) {
        continue;
      }
      totalSpendAed += r.grossAed;
      totalNetAed += r.netAed;
      totalVatAed += r.vatAed;

      const mKey = (r.date || '').slice(0, 7) || 'Unknown';
      const m = byMonth.get(mKey) ?? {
        month: mKey,
        staffAed: 0,
        companyAed: 0,
        pettyCashOutAed: 0,
        totalAed: 0,
        count: 0,
      };
      if (r.source === 'STAFF_CLAIMS') m.staffAed += r.grossAed;
      if (r.source === 'COMPANY_EXPENSES') m.companyAed += r.grossAed;
      if (r.source === 'PETTY_CASH') m.pettyCashOutAed += r.grossAed;
      m.totalAed += r.grossAed;
      m.count += 1;
      byMonth.set(mKey, m);

      const c = byCategory.get(r.category) ?? { category: r.category, totalAed: 0, count: 0 };
      c.totalAed += r.grossAed;
      c.count += 1;
      byCategory.set(r.category, c);
    }

    return {
      totalSpendAed,
      totalNetAed,
      totalVatAed,
      totalFloatInAed,
      months: [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month)),
      categories: [...byCategory.values()].sort((a, b) => b.totalAed - a.totalAed),
    };
  }, [filteredReportRows, repScope]);

  // Exports (CSV + Official Branded Betterway Letterhead PDF)
  const exportCurrentCsv = () => {
    const today = dubaiTodayIso();
    if (tab === 'reports') {
      const csv = buildSafeCsv(
        ['Date', 'Ref #', 'Ledger', 'Category', 'Vendor / Party', 'Submitted / Recorded By', 'Description', 'Net AED', 'VAT 5% AED', 'Gross AED', 'Status'],
        filteredReportRows.map((r) => [
          r.date, r.ref, r.sourceLabel, r.category, r.party, r.person, r.description,
          r.netAed.toFixed(2), r.vatAed.toFixed(2), r.grossAed.toFixed(2), r.status,
        ]),
      );
      downloadCsvFile(`Betterway-All-Time-Expense-Report-${today}.csv`, csv);
      toast('Exported All-Time Expense & Petty Cash Master CSV');
      return;
    }
    if (tab === 'all_staff' && isOwner) {
      const csv = buildSafeCsv(
        ['Voucher #', 'Date', 'Staff', 'Emp Code', 'Department', 'Ledger', 'Category', 'Vendor', 'Description', 'Proof Ref', 'Case Ref', 'Net AED', 'VAT AED', 'Total AED', 'Status', 'Owner Note'],
        allStaffClaims.map((c) => [
          c.voucherNo, c.date, c.submittedByName, c.submittedByEmpCode, c.submittedByDepartment,
          c.ledger === 'PETTY_CASH' ? 'Petty Cash' : 'Expense Claim', c.category, c.vendor,
          c.description, c.proofRef || (c.proofs.length ? `${c.proofs.length} file(s)` : ''),
          c.caseRef, c.netAmountAed.toFixed(2), c.vatAed.toFixed(2), c.amountAed.toFixed(2),
          c.status, c.ownerNote,
        ]),
      );
      downloadCsvFile(`Betterway-All-Staff-Expense-Claims-${today}.csv`, csv);
      toast('Exported All Staff Claims CSV');
      return;
    }
    if (tab === 'company_sheet' && canCompany) {
      const csv = buildSafeCsv(
        ['Ref #', 'Date', 'Category', 'Vendor', 'Invoice #', 'Description', 'Payment Channel', 'Net AED', 'VAT 5% AED', 'Gross AED', 'Status', 'Recorded By'],
        companyExpenses.map((e) => [
          e.refNo, e.date, e.category, e.vendor, e.invoiceNo, e.description,
          e.paymentChannel, e.netAmountAed.toFixed(2), e.vatAed.toFixed(2), e.amountAed.toFixed(2),
          e.status, e.recordedByName,
        ]),
      );
      downloadCsvFile(`Betterway-Company-Expense-Sheet-${today}.csv`, csv);
      toast('Exported Company Expense Sheet CSV');
      return;
    }
    if (tab === 'petty_cash' && canCompany) {
      const csv = buildSafeCsv(
        ['Voucher #', 'Date', 'Type', 'Category', 'Party / Custodian', 'Description', 'Proof Ref', 'Cash In (AED)', 'Cash Out (AED)', 'Running Balance (AED)', 'Recorded By'],
        pettyCashRows.map((p) => [
          p.voucherNo, p.date, p.entryType === 'TOP_UP' ? 'Cash Float In' : 'Cash Out',
          p.category, p.partyName, p.description, p.proofRef,
          p.cashInAed.toFixed(2), p.cashOutAed.toFixed(2), p.runningBalanceAed.toFixed(2), p.recordedByName,
        ]),
      );
      downloadCsvFile(`Betterway-Petty-Cash-Cashbook-${today}.csv`, csv);
      toast('Exported Petty Cash Cashbook CSV');
      return;
    }
    const csv = buildSafeCsv(
      ['Voucher #', 'Date', 'Ledger', 'Category', 'Vendor', 'Description', 'Proof Ref', 'Case Ref', 'Net AED', 'VAT AED', 'Total AED', 'Status', 'Owner Note'],
      myClaims.map((c) => [
        c.voucherNo, c.date, c.ledger === 'PETTY_CASH' ? 'Petty Cash' : 'Expense Claim',
        c.category, c.vendor, c.description, c.proofRef || (c.proofs.length ? `${c.proofs.length} file(s)` : ''),
        c.caseRef, c.netAmountAed.toFixed(2), c.vatAed.toFixed(2), c.amountAed.toFixed(2),
        c.status, c.ownerNote,
      ]),
    );
    downloadCsvFile(`Betterway-My-Expenses-${user?.slug || 'staff'}-${today}.csv`, csv);
    toast('Exported My Expense Sheet CSV');
  };

  const exportCurrentLetterheadPdf = () => {
    const today = dubaiTodayIso();
    if (tab === 'reports') {
      openDocumentPreviewStudio({
        filename: `Betterway-All-Time-Expenses-Report-${today}`,
        title: 'All-Time Expenses, Staff Claims & Petty Cash Master Report',
        subtitle: `Betterway Mortgages LLC — Dubai · Range: ${repRange.replace(/_/g, ' ')} · Generated ${today}`,
        badge: 'ALL-TIME FINANCIAL REPORT',
        metaPairs: [
          { label: 'Total Recorded Spend', value: fmtAedExact(reportAnalytics.totalSpendAed) },
          { label: 'Net Spend (Excl. VAT)', value: fmtAedExact(reportAnalytics.totalNetAed) },
          { label: 'UAE 5% Input VAT', value: fmtAedExact(reportAnalytics.totalVatAed) },
          { label: 'Entries Included', value: `${filteredReportRows.length} voucher(s)` },
        ],
        sections: [
          {
            heading: 'Month-by-Month Spend Summary',
            rows: reportAnalytics.months.map((m) => ({
              label: `${m.month} (${m.count} entries)`,
              value: `Total ${fmtAedExact(m.totalAed)} · Staff ${fmtAedExact(m.staffAed)} · Company ${fmtAedExact(m.companyAed)}`,
            })),
          },
          {
            heading: 'Top Categories (All Time)',
            rows: reportAnalytics.categories.slice(0, 15).map((c) => ({
              label: `${c.category} (${c.count})`,
              value: fmtAedExact(c.totalAed),
            })),
          },
          {
            heading: `All-Time Register Extract (${Math.min(filteredReportRows.length, 60)} of ${filteredReportRows.length})`,
            rows: filteredReportRows.slice(0, 60).map((r) => ({
              label: `${r.date} · ${r.ref} · ${r.party} (${r.sourceLabel})`,
              value: `${fmtAedExact(r.grossAed)} [${r.status}] · ${r.person}`,
            })),
          },
        ],
        branding: { letterheadStyle: 'emerald-gloss', showLetterhead: true, showFooter: true },
      }, 'pdf');
      return;
    }
    if (tab === 'all_staff' && isOwner) {
      const s = data?.allStaffSummary;
      openDocumentPreviewStudio({
        filename: `Betterway-Consolidated-Staff-Claims-${today}`,
        title: 'Consolidated Staff Expense & Petty Cash Register',
        subtitle: `Owner Master Sheet · Generated by ${user?.name || 'Owner'} on ${today}`,
        badge: 'OWNER CONFIDENTIAL',
        metaPairs: [
          { label: 'Total Active Claimed', value: fmtAedExact(s?.totalClaimedAed ?? 0) },
          { label: 'Pending Approval', value: `${s?.pendingCount ?? 0} (${fmtAedExact(s?.pendingAed ?? 0)})` },
          { label: 'Approved Unpaid', value: fmtAedExact(s?.approvedAed ?? 0) },
          { label: 'Reimbursed Total', value: fmtAedExact(s?.reimbursedAed ?? 0) },
        ],
        sections: [
          {
            heading: 'Staff Breakdown Summary',
            rows: (s?.byStaff ?? []).map((m) => ({
              label: `${m.name} (${m.empCode || m.department})`,
              value: `Claimed ${fmtAedExact(m.totalClaimedAed)} · Pending ${fmtAedExact(m.pendingAed)} · Reimbursed ${fmtAedExact(m.reimbursedAed)}`,
            })),
          },
          {
            heading: `Itemized Staff Claims (${allStaffClaims.length})`,
            rows: allStaffClaims.slice(0, 60).map((c) => ({
              label: `${c.date} · ${c.voucherNo} · ${c.submittedByName} · ${c.vendor}`,
              value: `${fmtAedExact(c.amountAed)} [${c.status}]${c.proofRef ? ` · Ref ${c.proofRef}` : ''}`,
            })),
          },
        ],
        branding: { letterheadStyle: 'emerald-gloss', showLetterhead: true, showFooter: true },
      }, 'pdf');
      return;
    }

    if (tab === 'company_sheet' && canCompany) {
      const s = data?.companySummary;
      openDocumentPreviewStudio({
        filename: `Betterway-Company-Expense-Sheet-${today}`,
        title: 'Company Operating Expense Sheet',
        subtitle: `Betterway Mortgages LLC — Dubai · UAE FTA 5% Input VAT Ledger · ${today}`,
        badge: 'CORPORATE FINANCE',
        metaPairs: [
          { label: 'Gross Company Spend', value: fmtAedExact(s?.totalGrossAed ?? 0) },
          { label: 'Net Operating Spend', value: fmtAedExact(s?.totalNetAed ?? 0) },
          { label: 'UAE 5% Input VAT', value: fmtAedExact(s?.totalVatAed ?? 0) },
          { label: 'Paid / Pending', value: `${fmtAedExact(s?.paidAed ?? 0)} / ${fmtAedExact(s?.pendingAed ?? 0)}` },
        ],
        sections: [
          {
            heading: `Company Expense Entries (${companyExpenses.length})`,
            rows: companyExpenses.slice(0, 60).map((e) => ({
              label: `${e.date} · ${e.refNo} · ${e.vendor} (${e.category})`,
              value: `${fmtAedExact(e.amountAed)} (VAT ${fmtAedExact(e.vatAed)}) · ${e.paymentChannel} · ${e.status}`,
            })),
          },
        ],
        branding: { letterheadStyle: 'emerald-gloss', showLetterhead: true, showFooter: true },
      }, 'pdf');
      return;
    }

    if (tab === 'petty_cash' && canCompany) {
      const s = data?.pettyCashSummary;
      openDocumentPreviewStudio({
        filename: `Betterway-Petty-Cash-Cashbook-${today}`,
        title: 'Company Petty Cash Cashbook & Running Float',
        subtitle: `Oud Metha HQ Cash Box Statement · Generated ${today}`,
        badge: 'PETTY CASH LEDGER',
        metaPairs: [
          { label: 'Cash-in-Hand Balance', value: fmtAedExact(s?.balanceAed ?? 0) },
          { label: 'Total Cash In (Float)', value: fmtAedExact(s?.cashInAed ?? 0) },
          { label: 'Total Cash Out', value: fmtAedExact(s?.cashOutAed ?? 0) },
          { label: 'This Month Outflow', value: fmtAedExact(s?.monthOutAed ?? 0) },
        ],
        sections: [
          {
            heading: `Cashbook Transactions (${pettyCashRows.length})`,
            rows: pettyCashRows.slice(0, 60).map((p) => ({
              label: `${p.date} · ${p.voucherNo} · ${p.partyName} (${p.category})`,
              value: `${p.entryType === 'TOP_UP' ? `+${fmtAedExact(p.cashInAed)}` : `-${fmtAedExact(p.cashOutAed)}`} · Bal ${fmtAedExact(p.runningBalanceAed)}`,
            })),
          },
        ],
        branding: { letterheadStyle: 'emerald-gloss', showLetterhead: true, showFooter: true },
      }, 'pdf');
      return;
    }

    const s = data?.mySummary;
    openDocumentPreviewStudio({
      filename: `Betterway-Expense-Claim-${user?.slug || 'staff'}-${today}`,
      title: `Staff Expense & Petty Cash Sheet — ${user?.name || 'Staff'}`,
      subtitle: `${user?.designation || ''} · ${user?.department || ''} · Generated ${today}`,
      badge: 'STAFF EXPENSE CLAIM',
      metaPairs: [
        { label: 'Staff Member', value: `${user?.name || ''} (${user?.empCode || ''})` },
        { label: 'Total Active Claimed', value: fmtAedExact(s?.totalClaimedAed ?? 0) },
        { label: 'Pending Owner Approval', value: fmtAedExact(s?.pendingAed ?? 0) },
        { label: 'Reimbursed', value: fmtAedExact(s?.reimbursedAed ?? 0) },
      ],
      sections: [
        {
          heading: `Submitted Vouchers (${myClaims.length})`,
          rows: myClaims.slice(0, 60).map((c) => ({
            label: `${c.date} · ${c.voucherNo} · ${c.vendor} (${c.category})`,
            value: `${fmtAedExact(c.amountAed)} [${c.status}]${c.proofRef ? ` · Ref ${c.proofRef}` : ''}`,
          })),
        },
      ],
      branding: { letterheadStyle: 'emerald-gloss', showLetterhead: true, showFooter: true },
    }, 'pdf');
  };

  const pendingOwnerCount = data?.allStaffSummary?.pendingCount ?? 0;
  const cashBalance = data?.pettyCashSummary?.balanceAed ?? 0;

  // ================================================================= COMPACT MAIN-PAGE MODE (Simple entry + link to dedicated page)
  if (mode === 'compact') {
    const recentClaims = myClaims.slice(0, 4);
    return (
      <section
        id="home-expense-petty-cash"
        aria-label="Quick Expense Sheet"
        data-bw-guide="home-expenses"
        className="rounded-[24px] border border-[var(--bw-line)] bg-[var(--bw-card)] shadow-[var(--bw-shadow-sm)] overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/55 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-[#074637] text-[#ecd9a2]">
              <Receipt size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--bw-primary-ink)]">
                Quick Expense Sheet
              </div>
              <h2 className="m-0 font-display text-[17px] font-bold tracking-[-0.02em] text-[var(--bw-ink)]">
                Log Expense / Petty Cash · All-Time Reports on Dedicated Page
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] px-3 py-1 text-[11px] font-bold text-[var(--bw-ink)] font-mono-num">
              My Claims: {fmtAedExact(data?.mySummary.totalClaimedAed ?? 0)}
            </span>
            {canCompany && (
              <span className="rounded-full border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)] px-3 py-1 text-[11px] font-bold text-[var(--bw-primary-ink)] font-mono-num">
                Petty Cash: {fmtAedExact(cashBalance)}
              </span>
            )}
            {isOwner && pendingOwnerCount > 0 && (
              <Link
                href="/os/expenses?tab=all_staff"
                className="bw-pill-followup inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold no-underline"
              >
                {pendingOwnerCount} pending review
              </Link>
            )}
            <Link
              href="/os/expenses?tab=reports"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] hover:border-[var(--bw-primary)] px-3.5 py-1.5 text-[11.5px] font-bold text-[var(--bw-ink)] no-underline transition"
            >
              <BarChart3 size={13} /> All-Time Reports
            </Link>
            <Link
              href="/os/expenses"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#074637] hover:bg-[#0b5c48] px-3.5 py-1.5 text-[11.5px] font-bold text-white no-underline transition"
            >
              Open Full Expense Module <ArrowUpRight size={13} />
            </Link>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Simple 1-Row Quick Entry */}
          <form onSubmit={submitOwnClaim} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12 items-end">
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Type</span>
              <select
                value={claimLedger}
                onChange={(e) => setClaimLedger(e.target.value as StaffClaimLedger)}
                className={inputCls}
              >
                <option value="EXPENSE_CLAIM">Expense Claim</option>
                <option value="PETTY_CASH">Petty Cash</option>
              </select>
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Category</span>
              <select
                value={claimCategory}
                onChange={(e) => setClaimCategory(e.target.value)}
                className={inputCls}
              >
                {STAFF_EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Vendor</span>
              <input
                value={claimVendor}
                onChange={(e) => setClaimVendor(e.target.value)}
                placeholder="Merchant / place"
                className={inputCls}
              />
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Amount (AED)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={claimAmount}
                onChange={(e) => setClaimAmount(e.target.value)}
                placeholder="e.g. 125.00"
                className={`${inputCls} font-mono-num`}
              />
            </label>
            <label className="lg:col-span-2 space-y-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Description / Ref</span>
              <input
                value={claimDesc}
                onChange={(e) => setClaimDesc(e.target.value)}
                placeholder="Purpose or receipt #"
                className={inputCls}
              />
            </label>
            <div className="lg:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[12px] border-0 bg-[#074637] hover:bg-[#0b5c48] px-4 text-[12px] font-bold text-white cursor-pointer transition disabled:opacity-50"
              >
                <Plus size={14} /> Add Entry
              </button>
            </div>
          </form>

          {/* Compact Recent Entries */}
          {recentClaims.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {recentClaims.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/45 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-bold text-[var(--bw-ink)]">{c.vendor}</div>
                    <div className="truncate text-[10.5px] text-[var(--bw-muted)]">
                      {c.date} · {c.voucherNo}
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div className="font-mono-num text-[12px] font-bold text-[var(--bw-ink)]">{fmtAedExact(c.amountAed)}</div>
                    <ClaimStatusBadge status={c.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      id="home-expense-petty-cash"
      aria-label="Expense Sheet & Petty Cash"
      data-bw-guide="home-expenses"
      className="rounded-[24px] border border-[var(--bw-line)] bg-[var(--bw-card)] shadow-[var(--bw-shadow-sm)] overflow-hidden"
    >
      {/* Glossy Institutional Emerald Command Header */}
      <div className="bw-welcome-hero !rounded-none !border-x-0 !border-t-0 px-5 py-4 sm:px-6 sm:py-5">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <span className="grid size-11 shrink-0 place-items-center rounded-[14px] border border-[#d7b158]/45 bg-[#042c22]/85 text-[#ecd9a2] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]">
              <Receipt size={20} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#ecd9a2]">
                  Dedicated Finance Module · Expenses, Petty Cash &amp; All-Time Reports
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-[#c7ece0]">
                  {isOwner ? (
                    <>
                      <Crown size={10} className="text-[#ecd9a2]" /> Owner Consolidated View
                    </>
                  ) : canCompany ? (
                    <>
                      <ShieldCheck size={10} className="text-[#8adbc4]" /> Company Finance &amp; Personal Sheet
                    </>
                  ) : (
                    <>
                      <Lock size={10} className="text-[#ecd9a2]" /> Private Staff Sheet · Owner-Only Visibility
                    </>
                  )}
                </span>
              </div>
              <h2 className="m-0 mt-1 font-display text-[19px] sm:text-[21px] font-bold tracking-[-0.025em] text-white leading-tight">
                {isOwner
                  ? 'Staff Claims, Company Expense Sheet, Petty Cash & All-Time Reports'
                  : canCompany
                    ? 'Expense Claims, Company Expense Sheet, Petty Cash & Reports'
                    : 'My Expense Sheet, Petty Cash & All-Time History'}
              </h2>
              <p className="m-0 mt-1 text-[12px] text-[#c7ece0]/85 max-w-[780px]">
                {isOwner
                  ? 'Full ledger for all staff expense claims, company operating expenses, live petty cash float, and all-time historical analytics & audit exports.'
                  : 'Log your business expenses or petty cash vouchers with receipt proof or description, and review your full all-time history & reports.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCompany && (
              <div className="rounded-[14px] border border-[#d7b158]/40 bg-[#042c22]/70 px-3.5 py-2 text-right">
                <div className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-[#ecd9a2]">Petty Cash Box</div>
                <div className="font-display font-mono-num text-[16px] font-bold tabular-nums text-white">
                  {fmtAedExact(cashBalance)}
                </div>
              </div>
            )}
            <FormCustomiser form="page:expenses_hub" builtIns={EXPENSE_BUILTINS} />
            <button
              type="button"
              onClick={exportCurrentCsv}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 hover:bg-white/18 px-3.5 py-2 text-[11.5px] font-bold text-white transition cursor-pointer"
            >
              <Download size={13} /> CSV
            </button>
            <button
              type="button"
              onClick={exportCurrentLetterheadPdf}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#d7b158]/60 bg-[#d7b158]/20 hover:bg-[#d7b158]/30 px-3.5 py-2 text-[11.5px] font-bold text-[#f3e3b4] transition cursor-pointer"
            >
              <Printer size={13} /> Letterhead PDF
            </button>
          </div>
        </div>

        {/* Role-Aware Sheet Navigation Tabs */}
        <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2 border-t border-white/12 pt-3.5">
          <button
            type="button"
            onClick={() => setTab('my_sheet')}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-bold transition cursor-pointer border ${
              tab === 'my_sheet'
                ? 'bg-white text-[#042c22] border-white shadow-sm'
                : 'bg-white/10 text-white border-white/15 hover:bg-white/18'
            }`}
          >
            <Receipt size={14} />
            <span>My Expense &amp; Petty Cash</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] ${
                tab === 'my_sheet' ? 'bg-[#074637] text-white' : 'bg-white/15 text-[#ecd9a2]'
              }`}
            >
              {myClaims.length}
            </span>
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={() => setTab('all_staff')}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-bold transition cursor-pointer border ${
                tab === 'all_staff'
                  ? 'bg-[#d7b158] text-[#042c22] border-[#d7b158] shadow-sm'
                  : 'bg-[#d7b158]/16 text-[#f3e3b4] border-[#d7b158]/45 hover:bg-[#d7b158]/26'
              }`}
            >
              <Users size={14} />
              <span>All Staff Claims (Owner Only)</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] ${
                  tab === 'all_staff' ? 'bg-[#042c22] text-[#f3e3b4]' : 'bg-[#042c22]/60 text-white'
                }`}
              >
                {data?.allStaffClaims?.length ?? 0}
                {pendingOwnerCount > 0 ? ` · ${pendingOwnerCount} new` : ''}
              </span>
            </button>
          )}

          {canCompany && (
            <>
              <button
                type="button"
                onClick={() => setTab('company_sheet')}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-bold transition cursor-pointer border ${
                  tab === 'company_sheet'
                    ? 'bg-white text-[#042c22] border-white shadow-sm'
                    : 'bg-white/10 text-white border-white/15 hover:bg-white/18'
                }`}
              >
                <Building2 size={14} />
                <span>Company Expense Sheet</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] ${
                    tab === 'company_sheet' ? 'bg-[#074637] text-white' : 'bg-white/15 text-[#c7ece0]'
                  }`}
                >
                  {data?.companyExpenses?.length ?? 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('petty_cash')}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-bold transition cursor-pointer border ${
                  tab === 'petty_cash'
                    ? 'bg-white text-[#042c22] border-white shadow-sm'
                    : 'bg-white/10 text-white border-white/15 hover:bg-white/18'
                }`}
              >
                <Wallet size={14} />
                <span>Petty Cash Cashbook</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] ${
                    tab === 'petty_cash' ? 'bg-[#074637] text-white' : 'bg-white/15 text-[#c7ece0]'
                  }`}
                >
                  {data?.pettyCashLedger?.length ?? 0}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-bold transition cursor-pointer border ${
              tab === 'reports'
                ? 'bg-white text-[#042c22] border-white shadow-sm'
                : 'bg-white/10 text-white border-white/15 hover:bg-white/18'
            }`}
          >
            <BarChart3 size={14} />
            <span>All-Time Data &amp; Reports</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] ${
                tab === 'reports' ? 'bg-[#074637] text-white' : 'bg-white/15 text-[#ecd9a2]'
              }`}
            >
              {allTimeUniverse.length}
            </span>
          </button>
        </div>
      </div>

      {/* ================================================================= TAB 1: MY PROFILE EXPENSE & PETTY CASH */}
      {tab === 'my_sheet' && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Personal KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">My Total Claimed</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.mySummary.totalClaimedAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">{myClaims.length} submitted voucher(s)</div>
            </div>
            <div className="rounded-[16px] border border-[#d7b158]/40 bg-[#fefaf0] p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#8a6518]">Pending Owner Review</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[#8a6518]">
                {fmtAedExact(data?.mySummary.pendingAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8a6518]/80">{data?.mySummary.pendingCount ?? 0} awaiting sign-off</div>
            </div>
            <div className="rounded-[16px] border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/55 p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-primary-ink)]">Approved &amp; Reimbursed</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-primary-ink)]">
                {fmtAedExact((data?.mySummary.approvedAed ?? 0) + (data?.mySummary.reimbursedAed ?? 0))}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-primary-ink)]/80">
                Reimbursed: {fmtAedExact(data?.mySummary.reimbursedAed ?? 0)}
              </div>
            </div>
            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">My Petty Cash Vouchers</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.mySummary.pettyCashClaimsAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">Visible only to you &amp; Owners</div>
            </div>
          </div>

          {/* Quick Staff Claim Entry Form */}
          <form
            onSubmit={submitOwnClaim}
            className="rounded-[18px] border border-[var(--bw-primary-line)] bg-[var(--bw-soft)]/45 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--bw-primary-ink)]">
                  New Personal Entry · {user?.name || 'Profile'}
                </div>
                <p className="m-0 text-[12px] text-[var(--bw-muted)]">
                  Enter an expense reimbursement or petty cash voucher — attach receipt proof, write a description, or both.
                </p>
              </div>
              <div className="inline-flex rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setClaimLedger('EXPENSE_CLAIM');
                    if (claimPaymentMethod === 'Petty Cash Float') setClaimPaymentMethod('Personal Cash');
                  }}
                  className={`rounded-full px-3 py-1.5 text-[11.5px] font-bold border-0 transition cursor-pointer ${
                    claimLedger === 'EXPENSE_CLAIM'
                      ? 'bg-[#074637] text-white'
                      : 'bg-transparent text-[var(--bw-muted)] hover:text-[var(--bw-ink)]'
                  }`}
                >
                  Expense Claim
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClaimLedger('PETTY_CASH');
                    setClaimPaymentMethod('Petty Cash Float');
                  }}
                  className={`rounded-full px-3 py-1.5 text-[11.5px] font-bold border-0 transition cursor-pointer ${
                    claimLedger === 'PETTY_CASH'
                      ? 'bg-[#074637] text-white'
                      : 'bg-transparent text-[var(--bw-muted)] hover:text-[var(--bw-ink)]'
                  }`}
                >
                  Petty Cash Voucher
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Date</span>
                <input type="date" value={claimDate} onChange={(e) => setClaimDate(e.target.value)} className={inputCls} required />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Category</span>
                <select value={claimCategory} onChange={(e) => setClaimCategory(e.target.value)} className={inputCls}>
                  {STAFF_EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Merchant / Payee</span>
                <input
                  value={claimVendor}
                  onChange={(e) => setClaimVendor(e.target.value)}
                  placeholder="e.g. ENOC, RTA Parking, Caribou, DHL…"
                  className={inputCls}
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Amount (AED)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={claimAmount}
                  onChange={(e) => setClaimAmount(e.target.value)}
                  placeholder="e.g. 185.00"
                  className={`${inputCls} font-mono-num`}
                  required
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">UAE 5% VAT Mode</span>
                <select value={claimVatMode} onChange={(e) => setClaimVatMode(e.target.value as VatMode)} className={inputCls}>
                  <option value="INCLUSIVE_5_PCT">Amount Includes 5% VAT</option>
                  <option value="ADD_5_PCT">Add +5% VAT on top</option>
                  <option value="NONE">Zero-Rated / No VAT (0%)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Paid Via</span>
                <select value={claimPaymentMethod} onChange={(e) => setClaimPaymentMethod(e.target.value)} className={inputCls}>
                  {STAFF_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Receipt / Proof Ref (optional)</span>
                <input
                  value={claimProofRef}
                  onChange={(e) => setClaimProofRef(e.target.value)}
                  placeholder="e.g. RCPT-8842 / Tax Inv #"
                  className={inputCls}
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Case Login Ref (optional)</span>
                <input
                  value={claimCaseRef}
                  onChange={(e) => setClaimCaseRef(e.target.value)}
                  placeholder="e.g. BW-LGN-2026-0041"
                  className={inputCls}
                />
              </label>
            </div>

            <div className="grid gap-3 lg:grid-cols-12 items-start">
              <div className="lg:col-span-6 space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">
                  Description / Business Purpose <span className="font-normal">(required if no receipt proof attached)</span>
                </span>
                <textarea
                  rows={2}
                  value={claimDesc}
                  onChange={(e) => setClaimDesc(e.target.value)}
                  placeholder="Explain the client meeting, bank/DLD run, transport, or office purchase…"
                  className={textareaCls}
                />
              </div>

              <div className="lg:col-span-6 space-y-2">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">
                  Receipt Proof Upload <span className="font-normal">(JPG / PNG / PDF · auto-compressed)</span>
                </span>
                <ProofUploader
                  proofs={claimProofs}
                  onChange={setClaimProofs}
                  onError={(m) => toast(m, 'err')}
                  compactLabel="Upload receipt photo or PDF"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-[11px] font-mono-num text-[var(--bw-muted)]">
                    {Number(claimAmount) > 0 ? (
                      <>
                        Net <b>{fmtAedExact(claimVatPreview.netAed)}</b> · VAT <b>{fmtAedExact(claimVatPreview.vatAed)}</b> · Total{' '}
                        <b className="text-[var(--bw-primary-ink)]">{fmtAedExact(claimVatPreview.totalAed)}</b>
                      </>
                    ) : (
                      'Enter amount to preview UAE VAT split'
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="bw-btn bw-btn-primary text-[12px] px-5 py-2.5 min-h-[38px]"
                  >
                    <Plus size={14} />
                    {claimLedger === 'PETTY_CASH' ? 'Submit Petty Cash Voucher' : 'Submit Expense Claim'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          {/* My Submitted Claims Table */}
          <div className="overflow-x-auto rounded-[16px] border border-[var(--bw-line)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)] text-[10.5px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                  <th className="px-3.5 py-2.5">Voucher / Date</th>
                  <th className="px-3.5 py-2.5">Type &amp; Category</th>
                  <th className="px-3.5 py-2.5">Merchant &amp; Description</th>
                  <th className="px-3.5 py-2.5">Proof</th>
                  <th className="px-3.5 py-2.5 text-right">Amount (AED)</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bw-line)]">
                {myClaims.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[12.5px] text-[var(--bw-muted)]">
                      No personal expense claims or petty cash vouchers submitted yet. Use the form above to submit your first claim.
                    </td>
                  </tr>
                ) : (
                  myClaims.map((c) => (
                    <tr key={c.id} className="hover:bg-[var(--bw-soft)]/40 transition">
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <div className="font-mono text-[11.5px] font-bold text-[var(--bw-ink)]">{c.voucherNo}</div>
                        <div className="text-[11px] text-[var(--bw-muted)]">{c.date}</div>
                      </td>
                      <td className="px-3.5 py-3 align-top">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            c.ledger === 'PETTY_CASH'
                              ? 'bg-[#fef7e6] text-[#8a6518] border border-[#d7b158]/40'
                              : 'bg-[var(--bw-primary-tint)] text-[var(--bw-primary-ink)] border border-[var(--bw-primary-line)]'
                          }`}
                        >
                          {c.ledger === 'PETTY_CASH' ? 'Petty Cash' : 'Expense Claim'}
                        </span>
                        <div className="mt-1 text-[11.5px] font-semibold text-[var(--bw-ink)]">{c.category}</div>
                        <div className="text-[10.5px] text-[var(--bw-muted)]">{c.paymentMethod}</div>
                      </td>
                      <td className="px-3.5 py-3 align-top max-w-[300px]">
                        <div className="font-semibold text-[var(--bw-ink)]">{c.vendor}</div>
                        {c.description && <div className="mt-0.5 text-[11.5px] text-[var(--bw-muted)]">{c.description}</div>}
                        {c.caseRef && (
                          <div className="mt-1 font-mono text-[10px] text-[var(--bw-primary-ink)]">Case: {c.caseRef}</div>
                        )}
                        {c.ownerNote && (
                          <div className="mt-1 rounded-lg bg-[#fef7e6] px-2 py-1 text-[10.5px] text-[#8a6518]">
                            <b>Owner Note:</b> {c.ownerNote}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top">
                        <ProofCell
                          proofRef={c.proofRef}
                          proofs={c.proofs}
                          onInspect={(proof, refText) => setInspectingProof({ proof, refText })}
                        />
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num">
                        <div className="font-bold text-[var(--bw-ink)]">{fmtAedExact(c.amountAed)}</div>
                        {c.vatAed > 0 && (
                          <div className="text-[10px] text-[var(--bw-muted)]">incl. VAT {fmtAedExact(c.vatAed)}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <ClaimStatusBadge status={c.status} />
                        {c.reimbursedChannel && (
                          <div className="mt-1 text-[10px] text-[var(--bw-muted)]">{c.reimbursedChannel}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
                        {(c.status === 'Submitted' || isOwner) ? (
                          <button
                            type="button"
                            onClick={() => void removeEntry('claim', c.id, c.voucherNo)}
                            title="Withdraw / Delete claim"
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--bw-danger)] hover:bg-[var(--bw-danger-tint)] transition cursor-pointer"
                          >
                            <Trash2 size={12} /> Withdraw
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--bw-muted)]">
                            <Lock size={11} /> Locked
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= TAB 2: ALL STAFF CLAIMS (STRICTLY OWNER ONLY) */}
      {tab === 'all_staff' && isOwner && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Owner Consolidated KPI Row */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/60 p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">All Staff Claimed</div>
              <div className="mt-1 font-display font-mono-num text-[19px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.allStaffSummary?.totalClaimedAed ?? 0)}
              </div>
              <div className="text-[10.5px] text-[var(--bw-muted)]">
                {data?.allStaffSummary?.totalCount ?? 0} total claims across {data?.allStaffSummary?.byStaff.length ?? 0} staff
              </div>
            </div>
            <div className="rounded-[16px] border border-[#d7b158]/50 bg-[#fefaf0] p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#8a6518]">Pending Owner Action</div>
              <div className="mt-1 font-display font-mono-num text-[19px] font-bold tabular-nums text-[#8a6518]">
                {fmtAedExact(data?.allStaffSummary?.pendingAed ?? 0)}
              </div>
              <div className="text-[10.5px] text-[#8a6518]/85">{data?.allStaffSummary?.pendingCount ?? 0} awaiting review</div>
            </div>
            <div className="rounded-[16px] border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/55 p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--bw-primary-ink)]">Approved (Ready to Pay)</div>
              <div className="mt-1 font-display font-mono-num text-[19px] font-bold tabular-nums text-[var(--bw-primary-ink)]">
                {fmtAedExact(data?.allStaffSummary?.approvedAed ?? 0)}
              </div>
              <div className="text-[10.5px] text-[var(--bw-primary-ink)]/80">{data?.allStaffSummary?.approvedCount ?? 0} approved</div>
            </div>
            <div className="rounded-[16px] border border-[#0c624d]/30 bg-[#074637] p-3.5 text-white">
              <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#ecd9a2]">Reimbursed / Settled</div>
              <div className="mt-1 font-display font-mono-num text-[19px] font-bold tabular-nums text-white">
                {fmtAedExact(data?.allStaffSummary?.reimbursedAed ?? 0)}
              </div>
              <div className="text-[10.5px] text-[#c7ece0]">{data?.allStaffSummary?.reimbursedCount ?? 0} settled vouchers</div>
            </div>
            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/60 p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">Staff Petty Cash Claims</div>
              <div className="mt-1 font-display font-mono-num text-[19px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.allStaffSummary?.pettyCashClaimsAed ?? 0)}
              </div>
              <div className="text-[10.5px] text-[var(--bw-muted)]">Direct cash vouchers</div>
            </div>
          </div>

          {/* Per-Staff Quick Filter Breakdown Strip */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.11em] text-[var(--bw-muted)]">
                Team Claims Breakdown (Click a staff member to filter)
              </span>
              {staffFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setStaffFilter('ALL')}
                  className="text-[11.5px] font-bold text-[var(--bw-primary-ink)] hover:underline bg-transparent border-0 cursor-pointer"
                >
                  Show everyone all together
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setStaffFilter('ALL')}
                className={`rounded-[14px] border px-3.5 py-2 text-left transition cursor-pointer ${
                  staffFilter === 'ALL'
                    ? 'border-[#074637] bg-[#074637] text-white'
                    : 'border-[var(--bw-line)] bg-[var(--bw-card)] text-[var(--bw-ink)] hover:border-[var(--bw-primary)]'
                }`}
              >
                <div className="text-[11.5px] font-bold">All Staff Together</div>
                <div className={`font-mono-num text-[11px] ${staffFilter === 'ALL' ? 'text-[#ecd9a2]' : 'text-[var(--bw-muted)]'}`}>
                  {fmtAedExact(data?.allStaffSummary?.totalClaimedAed ?? 0)}
                </div>
              </button>

              {(data?.allStaffSummary?.byStaff ?? []).map((m) => {
                const active = staffFilter === m.userId;
                return (
                  <button
                    key={m.userId}
                    type="button"
                    onClick={() => setStaffFilter(active ? 'ALL' : m.userId)}
                    className={`rounded-[14px] border px-3.5 py-2 text-left transition cursor-pointer ${
                      active
                        ? 'border-[#074637] bg-[#074637] text-white'
                        : 'border-[var(--bw-line)] bg-[var(--bw-card)] text-[var(--bw-ink)] hover:border-[var(--bw-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[11.5px] font-bold">
                      <span>{m.name}</span>
                      {m.pendingCount > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[9.5px] font-mono-num ${
                            active ? 'bg-[#d7b158] text-[#042c22]' : 'bg-[#fef7e6] text-[#8a6518]'
                          }`}
                        >
                          {m.pendingCount} pending
                        </span>
                      )}
                    </div>
                    <div className={`font-mono-num text-[11px] ${active ? 'text-[#c7ece0]' : 'text-[var(--bw-muted)]'}`}>
                      {fmtAedExact(m.totalClaimedAed)} · {m.totalCount} claim(s)
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="grid gap-2.5 sm:grid-cols-4">
            <div className="relative sm:col-span-2">
              <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]" />
              <input
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Search staff name, voucher #, merchant, description, case ref…"
                className={`${inputCls} ps-9`}
              />
            </div>
            <select value={staffLedgerFilter} onChange={(e) => setStaffLedgerFilter(e.target.value)} className={inputCls}>
              <option value="ALL">All Claim Types</option>
              <option value="EXPENSE_CLAIM">Expense Claims Only</option>
              <option value="PETTY_CASH">Petty Cash Vouchers Only</option>
            </select>
            <select value={staffStatusFilter} onChange={(e) => setStaffStatusFilter(e.target.value)} className={inputCls}>
              <option value="ALL">All Statuses</option>
              <option value="Submitted">Submitted (Pending)</option>
              <option value="Approved">Approved</option>
              <option value="Reimbursed">Reimbursed</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          {/* Consolidated Staff Claims Table */}
          <div className="overflow-x-auto rounded-[16px] border border-[var(--bw-line)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)] text-[10.5px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                  <th className="px-3.5 py-2.5">Staff Member</th>
                  <th className="px-3.5 py-2.5">Voucher / Date</th>
                  <th className="px-3.5 py-2.5">Ledger &amp; Merchant</th>
                  <th className="px-3.5 py-2.5">Proof</th>
                  <th className="px-3.5 py-2.5 text-right">Amount</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Owner Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bw-line)]">
                {allStaffClaims.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[12.5px] text-[var(--bw-muted)]">
                      No staff claims match your current filter.
                    </td>
                  </tr>
                ) : (
                  allStaffClaims.map((c) => (
                    <tr key={c.id} className="hover:bg-[var(--bw-soft)]/40 transition">
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <div className="font-bold text-[var(--bw-ink)]">{c.submittedByName}</div>
                        <div className="text-[10.5px] text-[var(--bw-muted)]">
                          {c.submittedByEmpCode ? `${c.submittedByEmpCode} · ` : ''}
                          {c.submittedByDepartment || c.submittedByRole}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <div className="font-mono text-[11.5px] font-bold text-[var(--bw-ink)]">{c.voucherNo}</div>
                        <div className="text-[11px] text-[var(--bw-muted)]">{c.date}</div>
                      </td>
                      <td className="px-3.5 py-3 align-top max-w-[280px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                              c.ledger === 'PETTY_CASH'
                                ? 'bg-[#fef7e6] text-[#8a6518] border border-[#d7b158]/40'
                                : 'bg-[var(--bw-primary-tint)] text-[var(--bw-primary-ink)] border border-[var(--bw-primary-line)]'
                            }`}
                          >
                            {c.ledger === 'PETTY_CASH' ? 'Petty Cash' : 'Expense'}
                          </span>
                          <span className="font-semibold text-[var(--bw-ink)]">{c.vendor}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">{c.category}</div>
                        {c.description && <div className="mt-0.5 text-[11.5px] text-[var(--bw-ink)]/85">{c.description}</div>}
                        {c.ownerNote && (
                          <div className="mt-1 rounded-lg bg-[#fef7e6] px-2 py-0.5 text-[10.5px] text-[#8a6518]">
                            Note: {c.ownerNote}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top">
                        <ProofCell
                          proofRef={c.proofRef}
                          proofs={c.proofs}
                          onInspect={(proof, refText) => setInspectingProof({ proof, refText })}
                        />
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num">
                        <div className="font-bold text-[var(--bw-ink)]">{fmtAedExact(c.amountAed)}</div>
                        {c.vatAed > 0 && <div className="text-[10px] text-[var(--bw-muted)]">VAT {fmtAedExact(c.vatAed)}</div>}
                      </td>
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <ClaimStatusBadge status={c.status} />
                        {c.reimbursedChannel && (
                          <div className="mt-1 text-[10px] text-[var(--bw-muted)]">{c.reimbursedChannel}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {c.status === 'Submitted' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void runOwnerDecision(c, 'Approved', false)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#e7f5f0] border border-[#0e6954]/35 px-2.5 py-1 text-[10.5px] font-bold text-[#0b5645] hover:bg-[#074637] hover:text-white transition cursor-pointer"
                            >
                              <CheckCircle2 size={11} /> Approve
                            </button>
                          )}
                          {c.status !== 'Reimbursed' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setDecidingClaim(c);
                                setOwnerNoteDraft(c.ownerNote || '');
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-[#074637] border border-[#0c624d] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#042c22] transition cursor-pointer"
                            >
                              <HandCoins size={11} /> Settle / Review
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void removeEntry('claim', c.id, `${c.voucherNo} (${c.submittedByName})`)}
                            title="Delete claim"
                            className="inline-flex items-center justify-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] p-1.5 text-[var(--bw-danger)] hover:bg-[var(--bw-danger-tint)] transition cursor-pointer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= TAB 3: COMPANY EXPENSE SHEET */}
      {tab === 'company_sheet' && canCompany && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Company Expense KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[16px] border border-[#0c624d]/30 bg-[#074637] p-3.5 text-white">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#ecd9a2]">Total Company Spend</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-white">
                {fmtAedExact(data?.companySummary?.totalGrossAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#c7ece0]">
                {data?.companySummary?.totalCount ?? 0} company expense record(s)
              </div>
            </div>
            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">Net Spend + 5% Input VAT</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.companySummary?.totalNetAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-primary-ink)] font-semibold">
                Recoverable UAE VAT: {fmtAedExact(data?.companySummary?.totalVatAed ?? 0)}
              </div>
            </div>
            <div className="rounded-[16px] border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/50 p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-primary-ink)]">Paid Company Bills</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-primary-ink)]">
                {fmtAedExact(data?.companySummary?.paidAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-primary-ink)]/80">
                Petty Cash funded: {fmtAedExact(data?.companySummary?.pettyCashFundedAed ?? 0)}
              </div>
            </div>
            <div className="rounded-[16px] border border-[#d7b158]/45 bg-[#fefaf0] p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#8a6518]">Pending Payment</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[#8a6518]">
                {fmtAedExact(data?.companySummary?.pendingAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8a6518]/85">{data?.companySummary?.pendingCount ?? 0} unpaid bill(s)</div>
            </div>
          </div>

          {/* Add Company Expense Form */}
          <form
            onSubmit={submitCompanyExpense}
            className="rounded-[18px] border border-[var(--bw-primary-line)] bg-[var(--bw-soft)]/45 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--bw-primary-ink)]">
                  Record Company Operating Expense — Betterway Mortgages LLC
                </div>
                <p className="m-0 text-[12px] text-[var(--bw-muted)]">
                  Log rent, utilities, DET/MOHRE fees, software, marketing, or office supplies with UAE 5% VAT and proof.
                </p>
              </div>
              {cmpChannel === 'Petty Cash Float' && cmpStatus === 'Paid' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#d7b158]/50 bg-[#fef7e6] px-3 py-1 text-[11px] font-bold text-[#8a6518]">
                  <Wallet size={12} /> Auto-deducts from Petty Cash Cashbook
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Date</span>
                <input type="date" value={cmpDate} onChange={(e) => setCmpDate(e.target.value)} className={inputCls} required />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Expense Category</span>
                <select value={cmpCategory} onChange={(e) => setCmpCategory(e.target.value)} className={inputCls}>
                  {COMPANY_EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Supplier / Vendor</span>
                <input
                  value={cmpVendor}
                  onChange={(e) => setCmpVendor(e.target.value)}
                  placeholder="e.g. Etisalat, DEWA, DET, Microsoft…"
                  className={inputCls}
                  required
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Amount (AED)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={cmpAmount}
                  onChange={(e) => setCmpAmount(e.target.value)}
                  placeholder="e.g. 1499.00"
                  className={`${inputCls} font-mono-num`}
                  required
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">UAE 5% VAT Treatment</span>
                <select value={cmpVatMode} onChange={(e) => setCmpVatMode(e.target.value as VatMode)} className={inputCls}>
                  <option value="ADD_5_PCT">Net Amount (+5% VAT)</option>
                  <option value="INCLUSIVE_5_PCT">Gross Amount (Incl. 5% VAT)</option>
                  <option value="NONE">Exempt / Zero-Rated (0%)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Payment Channel</span>
                <select value={cmpChannel} onChange={(e) => setCmpChannel(e.target.value)} className={inputCls}>
                  {COMPANY_PAYMENT_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>{ch}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Payment Status</span>
                <select value={cmpStatus} onChange={(e) => setCmpStatus(e.target.value as CompanyExpenseStatus)} className={inputCls}>
                  <option value="Paid">Paid</option>
                  <option value="Pending Payment">Pending Payment</option>
                  <option value="Approved">Approved</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Tax Invoice / Proof Ref</span>
                <input
                  value={cmpInvoiceNo}
                  onChange={(e) => {
                    setCmpInvoiceNo(e.target.value);
                    setCmpProofRef(e.target.value);
                  }}
                  placeholder="e.g. INV-2026-88412"
                  className={inputCls}
                />
              </label>
            </div>

            <div className="grid gap-3 lg:grid-cols-12 items-start">
              <div className="lg:col-span-6 space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Description / Cost Center Note</span>
                <textarea
                  rows={2}
                  value={cmpDesc}
                  onChange={(e) => setCmpDesc(e.target.value)}
                  placeholder="Describe the company bill, billing period, or cost center…"
                  className={textareaCls}
                />
              </div>
              <div className="lg:col-span-6 space-y-2">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Invoice / Payment Proof Attachment</span>
                <ProofUploader
                  proofs={cmpProofs}
                  onChange={setCmpProofs}
                  onError={(m) => toast(m, 'err')}
                  compactLabel="Attach Tax Invoice PDF or Receipt"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-[11px] font-mono-num text-[var(--bw-muted)]">
                    {Number(cmpAmount) > 0 ? (
                      <>
                        Net <b>{fmtAedExact(cmpVatPreview.netAed)}</b> · VAT 5% <b>{fmtAedExact(cmpVatPreview.vatAed)}</b> · Gross{' '}
                        <b className="text-[var(--bw-primary-ink)]">{fmtAedExact(cmpVatPreview.totalAed)}</b>
                      </>
                    ) : (
                      'Auto-calculates UAE FTA 5% Input VAT'
                    )}
                  </div>
                  <button type="submit" disabled={busy} className="bw-btn bw-btn-primary text-[12px] px-5 py-2.5 min-h-[38px]">
                    <Plus size={14} /> Add Company Expense
                  </button>
                </div>
              </div>
            </div>
          </form>

          {/* Filter Strip */}
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]" />
              <input
                value={cmpSearch}
                onChange={(e) => setCmpSearch(e.target.value)}
                placeholder="Search vendor, invoice #, ref #, category, or payment channel…"
                className={`${inputCls} ps-9`}
              />
            </div>
            <select value={cmpStatusFilter} onChange={(e) => setCmpStatusFilter(e.target.value)} className={inputCls}>
              <option value="ALL">All Bill Statuses</option>
              <option value="Paid">Paid</option>
              <option value="Pending Payment">Pending Payment</option>
              <option value="Approved">Approved</option>
            </select>
          </div>

          {/* Company Expense Table */}
          <div className="overflow-x-auto rounded-[16px] border border-[var(--bw-line)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)] text-[10.5px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                  <th className="px-3.5 py-2.5">Ref / Date</th>
                  <th className="px-3.5 py-2.5">Vendor &amp; Category</th>
                  <th className="px-3.5 py-2.5">Channel &amp; Proof</th>
                  <th className="px-3.5 py-2.5 text-right">Net / VAT</th>
                  <th className="px-3.5 py-2.5 text-right">Gross Total</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bw-line)]">
                {companyExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[12.5px] text-[var(--bw-muted)]">
                      No company operating expenses recorded yet.
                    </td>
                  </tr>
                ) : (
                  companyExpenses.map((e: CompanyExpenseRecord) => (
                    <tr key={e.id} className="hover:bg-[var(--bw-soft)]/40 transition">
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <div className="font-mono text-[11.5px] font-bold text-[var(--bw-ink)]">{e.refNo}</div>
                        <div className="text-[11px] text-[var(--bw-muted)]">{e.date}</div>
                      </td>
                      <td className="px-3.5 py-3 align-top max-w-[300px]">
                        <div className="font-bold text-[var(--bw-ink)]">{e.vendor}</div>
                        <div className="text-[11px] text-[var(--bw-primary-ink)] font-semibold">{e.category}</div>
                        {e.description && <div className="mt-0.5 text-[11.5px] text-[var(--bw-muted)]">{e.description}</div>}
                      </td>
                      <td className="px-3.5 py-3 align-top">
                        <div className="text-[11.5px] font-semibold text-[var(--bw-ink)]">{e.paymentChannel}</div>
                        <div className="mt-1">
                          <ProofCell
                            proofRef={e.proofRef || e.invoiceNo}
                            proofs={e.proofs}
                            onInspect={(proof, refText) => setInspectingProof({ proof, refText })}
                          />
                        </div>
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num text-[11px]">
                        <div>{fmtAedExact(e.netAmountAed)}</div>
                        <div className="text-[var(--bw-muted)]">VAT {fmtAedExact(e.vatAed)}</div>
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num font-bold text-[var(--bw-ink)]">
                        {fmtAedExact(e.amountAed)}
                      </td>
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <ClaimStatusBadge status={e.status} />
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
                        <div className="flex justify-end gap-1.5">
                          {e.status !== 'Paid' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void mutate(
                                  { action: 'update_company_expense_status', id: e.id, status: 'Paid' },
                                  `${e.refNo} marked as Paid.`,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[#074637] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#042c22] border-0 cursor-pointer"
                            >
                              <CheckCircle2 size={11} /> Mark Paid
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void removeEntry('company_expense', e.id, e.refNo)}
                            title="Delete company expense"
                            className="inline-flex items-center justify-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] p-1.5 text-[var(--bw-danger)] hover:bg-[var(--bw-danger-tint)] transition cursor-pointer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= TAB 4: PETTY CASH CASHBOOK */}
      {tab === 'petty_cash' && canCompany && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Petty Cash KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div
              className={`rounded-[16px] border p-4 ${
                data?.pettyCashSummary?.lowBalanceAlert
                  ? 'border-[#d7b158] bg-[#fef7e6] text-[#8a6518]'
                  : 'border-[#0c624d]/40 bg-[#074637] text-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[10.5px] font-bold uppercase tracking-[0.1em] ${
                    data?.pettyCashSummary?.lowBalanceAlert ? 'text-[#8a6518]' : 'text-[#ecd9a2]'
                  }`}
                >
                  Live Cash-in-Hand
                </span>
                {data?.pettyCashSummary?.lowBalanceAlert && <AlertTriangle size={14} />}
              </div>
              <div className="mt-1 font-display font-mono-num text-[22px] font-bold tabular-nums">
                {fmtAedExact(data?.pettyCashSummary?.balanceAed ?? 0)}
              </div>
              <div
                className={`mt-0.5 text-[11px] ${
                  data?.pettyCashSummary?.lowBalanceAlert ? 'text-[#8a6518]' : 'text-[#c7ece0]'
                }`}
              >
                {data?.pettyCashSummary?.lowBalanceAlert
                  ? 'Below AED 1,000 threshold — replenish float'
                  : 'Oud Metha HQ Petty Cash Box'}
              </div>
            </div>

            <div className="rounded-[16px] border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/55 p-4">
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-primary-ink)]">
                <TrendingUp size={13} /> Total Cash In (Float &amp; Top-Ups)
              </div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-primary-ink)]">
                {fmtAedExact(data?.pettyCashSummary?.cashInAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-primary-ink)]/80">Opening float + replenishments</div>
            </div>

            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-4">
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">
                <TrendingDown size={13} /> Total Cash Out (Vouchers)
              </div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.pettyCashSummary?.cashOutAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">
                {data?.pettyCashSummary?.voucherCount ?? 0} total ledger entries
              </div>
            </div>

            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-4">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">This Month Cash Out</div>
              <div className="mt-1 font-display font-mono-num text-[20px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(data?.pettyCashSummary?.monthOutAed ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">Auto-reconciled with claims &amp; bills</div>
            </div>
          </div>

          {/* Petty Cash Voucher / Top-Up Form */}
          <form
            onSubmit={submitPettyCash}
            className="rounded-[18px] border border-[var(--bw-primary-line)] bg-[var(--bw-soft)]/45 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--bw-primary-ink)]">
                  Petty Cash Cashbook Entry
                </div>
                <p className="m-0 text-[12px] text-[var(--bw-muted)]">
                  Record office cash payouts or replenish the Petty Cash box float with proof or description.
                </p>
              </div>
              <div className="inline-flex rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setPcType('DISBURSEMENT');
                    if (pcCategory === PETTY_CASH_CATEGORIES[0]) setPcCategory(PETTY_CASH_CATEGORIES[1]);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-bold border-0 transition cursor-pointer ${
                    pcType === 'DISBURSEMENT'
                      ? 'bg-[#074637] text-white'
                      : 'bg-transparent text-[var(--bw-muted)] hover:text-[var(--bw-ink)]'
                  }`}
                >
                  − Cash Out (Voucher)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPcType('TOP_UP');
                    setPcCategory(PETTY_CASH_CATEGORIES[0]);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-bold border-0 transition cursor-pointer ${
                    pcType === 'TOP_UP'
                      ? 'bg-[#d7b158] text-[#042c22]'
                      : 'bg-transparent text-[var(--bw-muted)] hover:text-[var(--bw-ink)]'
                  }`}
                >
                  + Add Float / Top-Up (In)
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Date</span>
                <input type="date" value={pcDate} onChange={(e) => setPcDate(e.target.value)} className={inputCls} required />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Category</span>
                <select value={pcCategory} onChange={(e) => setPcCategory(e.target.value)} className={inputCls}>
                  {PETTY_CASH_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">
                  {pcType === 'TOP_UP' ? 'Custodian / Cash Source' : 'Paid To / Merchant'}
                </span>
                <input
                  value={pcParty}
                  onChange={(e) => setPcParty(e.target.value)}
                  placeholder={pcType === 'TOP_UP' ? 'e.g. ENBD ATM Withdrawal · Office Admin' : 'e.g. Carrefour, Desco, Staff Name…'}
                  className={inputCls}
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Amount (AED)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={pcAmount}
                  onChange={(e) => setPcAmount(e.target.value)}
                  placeholder="e.g. 250.00"
                  className={`${inputCls} font-mono-num`}
                  required
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Receipt / Slip Ref</span>
                <input
                  value={pcProofRef}
                  onChange={(e) => setPcProofRef(e.target.value)}
                  placeholder="e.g. ATM-004 / RCPT-22"
                  className={inputCls}
                />
              </label>
            </div>

            <div className="grid gap-3 lg:grid-cols-12 items-start">
              <div className="lg:col-span-6 space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Description / Particulars</span>
                <textarea
                  rows={2}
                  value={pcDesc}
                  onChange={(e) => setPcDesc(e.target.value)}
                  placeholder="Enter voucher purpose, items bought, or float replenishment remark…"
                  className={textareaCls}
                />
              </div>
              <div className="lg:col-span-6 space-y-2">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Receipt / ATM Slip Proof</span>
                <ProofUploader
                  proofs={pcProofs}
                  onChange={setPcProofs}
                  onError={(m) => toast(m, 'err')}
                  compactLabel="Attach cash receipt / slip"
                />
                <div className="flex justify-end pt-1">
                  <button type="submit" disabled={busy} className="bw-btn bw-btn-primary text-[12px] px-5 py-2.5 min-h-[38px]">
                    <Banknote size={14} />
                    {pcType === 'TOP_UP' ? 'Post Cash Top-Up (+AED)' : 'Post Petty Cash Voucher (−AED)'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          {/* Filter pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] p-1 text-[11.5px] font-bold">
              {(['ALL', 'TOP_UP', 'DISBURSEMENT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPcFilterType(t)}
                  className={`rounded-full px-3 py-1 border-0 transition cursor-pointer ${
                    pcFilterType === t ? 'bg-[#074637] text-white' : 'bg-transparent text-[var(--bw-muted)]'
                  }`}
                >
                  {t === 'ALL' ? 'All Entries' : t === 'TOP_UP' ? 'Cash Float In (+)' : 'Cash Out (−)'}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[var(--bw-muted)]">
              Chronological running cash balance calculated automatically
            </span>
          </div>

          {/* Petty Cash Cashbook Ledger Table */}
          <div className="overflow-x-auto rounded-[16px] border border-[var(--bw-line)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)] text-[10.5px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                  <th className="px-3.5 py-2.5">Voucher / Date</th>
                  <th className="px-3.5 py-2.5">Party &amp; Particulars</th>
                  <th className="px-3.5 py-2.5">Proof</th>
                  <th className="px-3.5 py-2.5 text-right">Cash In (+)</th>
                  <th className="px-3.5 py-2.5 text-right">Cash Out (−)</th>
                  <th className="px-3.5 py-2.5 text-right">Running Balance</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bw-line)]">
                {pettyCashRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[12.5px] text-[var(--bw-muted)]">
                      No petty cash transactions yet. Add an Opening Float (+AED) above to start your cashbook.
                    </td>
                  </tr>
                ) : (
                  pettyCashRows.map((p: PettyCashLedgerRow) => (
                    <tr key={p.id} className="hover:bg-[var(--bw-soft)]/40 transition">
                      <td className="px-3.5 py-3 align-top whitespace-nowrap">
                        <div className="font-mono text-[11.5px] font-bold text-[var(--bw-ink)]">{p.voucherNo}</div>
                        <div className="text-[11px] text-[var(--bw-muted)]">{p.date}</div>
                      </td>
                      <td className="px-3.5 py-3 align-top max-w-[320px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                              p.entryType === 'TOP_UP'
                                ? 'bg-[#e7f5f0] text-[#0b5645] border border-[#0e6954]/30'
                                : 'bg-[#fef7e6] text-[#8a6518] border border-[#d7b158]/40'
                            }`}
                          >
                            {p.entryType === 'TOP_UP' ? 'FLOAT IN' : 'CASH OUT'}
                          </span>
                          <span className="font-bold text-[var(--bw-ink)]">{p.partyName}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-semibold text-[var(--bw-primary-ink)]">{p.category}</div>
                        {p.description && <div className="mt-0.5 text-[11.5px] text-[var(--bw-muted)]">{p.description}</div>}
                        {(p.linkedClaimId || p.linkedCompanyExpenseId) && (
                          <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[var(--bw-primary-tint)] px-2 py-0.5 text-[9.5px] font-bold text-[var(--bw-primary-ink)]">
                            <FileSpreadsheet size={10} />
                            {p.linkedClaimId ? 'Auto-synced from Staff Claim Settlement' : 'Auto-synced from Company Expense'}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-top">
                        <ProofCell
                          proofRef={p.proofRef}
                          proofs={p.proofs}
                          onInspect={(proof, refText) => setInspectingProof({ proof, refText })}
                        />
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num font-bold text-[#0b5645]">
                        {p.cashInAed > 0 ? `+${fmtAedExact(p.cashInAed)}` : '—'}
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num font-bold text-[#9f1d22]">
                        {p.cashOutAed > 0 ? `−${fmtAedExact(p.cashOutAed)}` : '—'}
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap font-mono-num font-bold text-[var(--bw-ink)]">
                        {fmtAedExact(p.runningBalanceAed)}
                      </td>
                      <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void removeEntry('petty_cash', p.id, p.voucherNo)}
                          title="Delete petty cash voucher"
                          className="inline-flex items-center justify-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] p-1.5 text-[var(--bw-danger)] hover:bg-[var(--bw-danger-tint)] transition cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= TAB 5: ALL-TIME DATA & REPORTS */}
      {tab === 'reports' && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Period & Scope Filter Bar */}
          <div className="rounded-[18px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar size={15} className="text-[var(--bw-primary)]" />
                <span className="text-[12px] font-bold uppercase tracking-[0.1em] text-[var(--bw-ink)]">
                  All-Time Data &amp; Financial Reports
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['ALL_TIME', 'All Time'],
                    ['THIS_MONTH', 'This Month'],
                    ['LAST_30D', 'Last 30 Days'],
                    ['THIS_QUARTER', 'This Quarter'],
                    ['THIS_YEAR', 'This Year'],
                    ['CUSTOM', 'Custom Dates'],
                  ] as Array<[ReportRange, string]>
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRepRange(k)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold border transition cursor-pointer ${
                      repRange === k
                        ? 'bg-[#074637] text-white border-[#074637]'
                        : 'bg-[var(--bw-card)] text-[var(--bw-ink)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1">
                <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Ledger Scope</span>
                <select
                  value={repScope}
                  onChange={(e) => setRepScope(e.target.value as ReportScope)}
                  className={inputCls}
                >
                  <option value="ALL">All Permitted Ledgers</option>
                  <option value="STAFF_CLAIMS">{isOwner ? 'All Staff Claims' : 'My Staff Claims'}</option>
                  {canCompany && <option value="COMPANY_EXPENSES">Company Operating Expenses</option>}
                  {canCompany && <option value="PETTY_CASH">Petty Cash Cashbook</option>}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Status</span>
                <select value={repStatus} onChange={(e) => setRepStatus(e.target.value)} className={inputCls}>
                  <option value="ALL">All Statuses</option>
                  <option value="Submitted">Submitted (Pending)</option>
                  <option value="Approved">Approved</option>
                  <option value="Reimbursed">Reimbursed</option>
                  <option value="Paid">Paid</option>
                  <option value="Pending Payment">Pending Payment</option>
                  <option value="Rejected">Rejected</option>
                  <option value="FLOAT IN">Float In</option>
                  <option value="CASH OUT">Cash Out</option>
                </select>
              </label>

              {repRange === 'CUSTOM' ? (
                <>
                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">From Date</span>
                    <input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">To Date</span>
                    <input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} className={inputCls} />
                  </label>
                </>
              ) : null}

              <label className={`space-y-1 ${repRange === 'CUSTOM' ? 'lg:col-span-1' : 'lg:col-span-3'}`}>
                <span className="block text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--bw-muted)]">Search All-Time Register</span>
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]" />
                  <input
                    value={repSearch}
                    onChange={(e) => setRepSearch(e.target.value)}
                    placeholder="Ref #, vendor, staff, category, description…"
                    className={`${inputCls} ps-9`}
                  />
                </div>
              </label>
            </div>
          </div>

          {/* All-Time Executive KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[16px] border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)]/55 p-4">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-primary-ink)]">
                Total Recorded Spend
              </div>
              <div className="mt-1 font-display font-mono-num text-[22px] font-bold tabular-nums text-[var(--bw-primary-ink)]">
                {fmtAedExact(reportAnalytics.totalSpendAed)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-primary-ink)]/80">
                {filteredReportRows.length} entries in selected period
              </div>
            </div>

            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-4">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">
                Net Spend (Excl. VAT)
              </div>
              <div className="mt-1 font-display font-mono-num text-[22px] font-bold tabular-nums text-[var(--bw-ink)]">
                {fmtAedExact(reportAnalytics.totalNetAed)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">Before UAE 5% FTA VAT</div>
            </div>

            <div className="rounded-[16px] border border-[#d7b158]/45 bg-[#fefaf0] p-4">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#8a6518]">
                Total UAE 5% Input VAT
              </div>
              <div className="mt-1 font-display font-mono-num text-[22px] font-bold tabular-nums text-[#8a6518]">
                {fmtAedExact(reportAnalytics.totalVatAed)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8a6518]/85">FTA reclaimable input tax</div>
            </div>

            <div className="rounded-[16px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/55 p-4">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--bw-muted)]">
                {canCompany ? 'Petty Cash Float In / Balance' : 'Active Vouchers'}
              </div>
              <div className="mt-1 font-display font-mono-num text-[22px] font-bold tabular-nums text-[var(--bw-ink)]">
                {canCompany ? fmtAedExact(cashBalance) : `${filteredReportRows.length}`}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--bw-muted)]">
                {canCompany ? `Float In: ${fmtAedExact(reportAnalytics.totalFloatInAed)}` : 'All-time personal archive'}
              </div>
            </div>
          </div>

          {/* Month-by-Month + Category Distribution */}
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-[18px] border border-[var(--bw-line)] bg-[var(--bw-card)] overflow-hidden">
              <div className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/50 px-4 py-3 flex items-center justify-between">
                <div className="text-[12px] font-bold text-[var(--bw-ink)]">Month-by-Month All-Time Breakdown</div>
                <span className="text-[11px] font-mono-num text-[var(--bw-muted)]">{reportAnalytics.months.length} month(s)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/35 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                    <tr>
                      <th className="px-3.5 py-2.5">Month</th>
                      <th className="px-3.5 py-2.5 text-right">Staff Claims</th>
                      {canCompany && <th className="px-3.5 py-2.5 text-right">Company Ops</th>}
                      {canCompany && <th className="px-3.5 py-2.5 text-right">Petty Cash Out</th>}
                      <th className="px-3.5 py-2.5 text-right">Total Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bw-line)]">
                    {reportAnalytics.months.length === 0 ? (
                      <tr>
                        <td colSpan={canCompany ? 5 : 3} className="px-4 py-6 text-center text-[var(--bw-muted)]">
                          No entries match the selected filter range.
                        </td>
                      </tr>
                    ) : (
                      reportAnalytics.months.map((m) => (
                        <tr key={m.month} className="hover:bg-[var(--bw-soft)]/35">
                          <td className="px-3.5 py-2.5 font-mono font-bold text-[var(--bw-ink)]">
                            {m.month} <span className="text-[10.5px] font-normal text-[var(--bw-muted)]">({m.count})</span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num">{fmtAedExact(m.staffAed)}</td>
                          {canCompany && <td className="px-3.5 py-2.5 text-right font-mono-num">{fmtAedExact(m.companyAed)}</td>}
                          {canCompany && <td className="px-3.5 py-2.5 text-right font-mono-num">{fmtAedExact(m.pettyCashOutAed)}</td>}
                          <td className="px-3.5 py-2.5 text-right font-mono-num font-bold text-[var(--bw-primary-ink)]">
                            {fmtAedExact(m.totalAed)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-[18px] border border-[var(--bw-line)] bg-[var(--bw-card)] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--bw-line)] pb-2.5">
                <div className="text-[12px] font-bold text-[var(--bw-ink)]">Top Spend Categories (All-Time)</div>
                <span className="text-[11px] font-mono-num text-[var(--bw-muted)]">{reportAnalytics.categories.length} categories</span>
              </div>
              {reportAnalytics.categories.length === 0 ? (
                <p className="text-[12px] text-[var(--bw-muted)] m-0">No category spend in this range.</p>
              ) : (
                <div className="space-y-2.5">
                  {reportAnalytics.categories.slice(0, 8).map((c) => {
                    const pct = reportAnalytics.totalSpendAed > 0 ? Math.min(100, (c.totalAed / reportAnalytics.totalSpendAed) * 100) : 0;
                    return (
                      <div key={c.category} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="truncate font-semibold text-[var(--bw-ink)]">
                            {c.category} <span className="text-[var(--bw-muted)]">({c.count})</span>
                          </span>
                          <span className="font-mono-num font-bold text-[var(--bw-primary-ink)] shrink-0">
                            {fmtAedExact(c.totalAed)} · {pct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[var(--bw-soft)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#074637]"
                            style={{ width: `${Math.max(pct, 3)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Owner-Only Per-Staff All-Time Summary */}
          {isOwner && (data?.allStaffSummary?.byStaff?.length ?? 0) > 0 && (
            <div className="rounded-[18px] border border-[#d7b158]/40 bg-[var(--bw-card)] overflow-hidden">
              <div className="border-b border-[var(--bw-line)] bg-[#fefaf0] px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-[12px] font-bold text-[#8a6518]">
                  <Crown size={14} /> Per-Staff All-Time Claim Ledger (Owner Only)
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/40 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                    <tr>
                      <th className="px-3.5 py-2.5">Staff Member</th>
                      <th className="px-3.5 py-2.5">Department</th>
                      <th className="px-3.5 py-2.5 text-right">Entries</th>
                      <th className="px-3.5 py-2.5 text-right">Pending</th>
                      <th className="px-3.5 py-2.5 text-right">Approved</th>
                      <th className="px-3.5 py-2.5 text-right">Reimbursed</th>
                      <th className="px-3.5 py-2.5 text-right">All-Time Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bw-line)]">
                    {(data?.allStaffSummary?.byStaff ?? []).map((m) => (
                      <tr key={m.userId} className="hover:bg-[var(--bw-soft)]/35">
                        <td className="px-3.5 py-2.5 font-bold text-[var(--bw-ink)]">
                          {m.name} <span className="font-mono text-[10.5px] font-normal text-[var(--bw-muted)]">{m.empCode}</span>
                        </td>
                        <td className="px-3.5 py-2.5 text-[var(--bw-muted)]">{m.department}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono-num">{m.totalCount}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono-num text-[#8a6518]">{fmtAedExact(m.pendingAed)}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono-num text-[#0b5645]">{fmtAedExact(m.approvedAed)}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono-num text-[#074637] font-bold">{fmtAedExact(m.reimbursedAed)}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono-num font-bold text-[var(--bw-ink)]">{fmtAedExact(m.totalClaimedAed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Unified All-Time Master Register */}
          <div className="rounded-[18px] border border-[var(--bw-line)] bg-[var(--bw-card)] overflow-hidden">
            <div className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] font-bold text-[var(--bw-ink)]">
                Unified All-Time Master Register ({filteredReportRows.length} records)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportCurrentCsv}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-3 py-1 text-[11px] font-bold text-[var(--bw-ink)] hover:border-[var(--bw-primary)] cursor-pointer"
                >
                  <Download size={12} /> Export Master CSV
                </button>
                <button
                  type="button"
                  onClick={exportCurrentLetterheadPdf}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#d7b158] bg-[#fef7e6] px-3 py-1 text-[11px] font-bold text-[#8a6518] hover:bg-[#d7b158] hover:text-[#042c22] cursor-pointer"
                >
                  <Printer size={12} /> Print All-Time PDF
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/35 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                  <tr>
                    <th className="px-3.5 py-2.5">Date &amp; Ref</th>
                    <th className="px-3.5 py-2.5">Ledger</th>
                    <th className="px-3.5 py-2.5">Vendor / Party &amp; Category</th>
                    <th className="px-3.5 py-2.5">Person</th>
                    <th className="px-3.5 py-2.5 text-right">Net / VAT</th>
                    <th className="px-3.5 py-2.5 text-right">Gross AED</th>
                    <th className="px-3.5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bw-line)]">
                  {filteredReportRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[var(--bw-muted)]">
                        No records match these filters.
                      </td>
                    </tr>
                  ) : (
                    filteredReportRows.map((r) => (
                      <tr key={r.id} className="hover:bg-[var(--bw-soft)]/35">
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="font-mono text-[11.5px] font-bold text-[var(--bw-ink)]">{r.ref}</div>
                          <div className="text-[11px] text-[var(--bw-muted)]">{r.date}</div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[11.5px] font-semibold text-[var(--bw-primary-ink)]">
                          {r.sourceLabel}
                        </td>
                        <td className="px-3.5 py-2.5 max-w-[300px]">
                          <div className="font-bold text-[var(--bw-ink)] truncate">{r.party}</div>
                          <div className="text-[11px] text-[var(--bw-muted)] truncate">{r.category}</div>
                          {r.description && r.description !== '—' && (
                            <div className="text-[11px] text-[var(--bw-muted)] line-clamp-1">{r.description}</div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[11.5px] text-[var(--bw-ink)]">{r.person}</td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap font-mono-num text-[11px] text-[var(--bw-muted)]">
                          <div>{fmtAedExact(r.netAed)}</div>
                          {r.vatAed > 0 && <div className="text-[10px]">VAT {fmtAedExact(r.vatAed)}</div>}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap font-mono-num font-bold text-[var(--bw-ink)]">
                          {r.isCashIn ? `+${fmtAedExact(r.grossAed)}` : fmtAedExact(r.grossAed)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <ClaimStatusBadge status={r.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= OWNER CLAIM REVIEW & SETTLEMENT MODAL */}
      {decidingClaim && isOwner && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          onClick={() => setDecidingClaim(null)}
        >
          <div
            className="w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-[22px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#8a6518]">
                  Owner Claim Decision · {decidingClaim.voucherNo}
                </div>
                <h3 className="m-0 mt-0.5 font-display text-[18px] font-bold text-[var(--bw-ink)]">
                  {decidingClaim.submittedByName} · {fmtAedExact(decidingClaim.amountAed)}
                </h3>
                <p className="m-0 mt-1 text-[12px] text-[var(--bw-muted)]">
                  {decidingClaim.vendor} ({decidingClaim.category}) · {decidingClaim.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDecidingClaim(null)}
                className="grid size-8 place-items-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-[var(--bw-ink)] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {decidingClaim.description && (
              <div className="rounded-[12px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/70 p-3 text-[12px] text-[var(--bw-ink)]">
                {decidingClaim.description}
              </div>
            )}

            <label className="block space-y-1">
              <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Owner Remark / Settlement Reference</span>
              <textarea
                rows={2}
                value={ownerNoteDraft}
                onChange={(e) => setOwnerNoteDraft(e.target.value)}
                placeholder="e.g. Approved & paid in cash from Oud Metha Petty Cash Box / Paid with salary batch…"
                className={textareaCls}
              />
            </label>

            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runOwnerDecision(decidingClaim, 'Approved', false, ownerNoteDraft)}
                className="inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[#0e6954]/40 bg-[#e7f5f0] px-3.5 py-2.5 text-[12px] font-bold text-[#0b5645] hover:bg-[#074637] hover:text-white transition cursor-pointer"
              >
                <CheckCircle2 size={14} /> Approve (Pay Later)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runOwnerDecision(decidingClaim, 'Reimbursed', false, ownerNoteDraft)}
                className="inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[#0c624d] bg-[#074637] px-3.5 py-2.5 text-[12px] font-bold text-white hover:bg-[#042c22] transition cursor-pointer"
              >
                <Banknote size={14} /> Mark Reimbursed (Bank/Salary)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runOwnerDecision(decidingClaim, 'Reimbursed', true, ownerNoteDraft)}
                className="inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[#d7b158] bg-[#fef7e6] px-3.5 py-2.5 text-[12px] font-bold text-[#8a6518] hover:bg-[#d7b158] hover:text-[#042c22] transition cursor-pointer sm:col-span-2"
              >
                <Wallet size={14} /> Settle via Petty Cash Float (Auto-Deducts Cashbook)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runOwnerDecision(decidingClaim, 'Rejected', false, ownerNoteDraft)}
                className="inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--bw-danger)]/35 bg-[var(--bw-danger-tint)] px-3.5 py-2 text-[12px] font-bold text-[var(--bw-danger)] hover:bg-[var(--bw-danger)] hover:text-white transition cursor-pointer sm:col-span-2"
              >
                <XCircle size={14} /> Reject Claim
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= PROOF LIGHTBOX MODAL */}
      {inspectingProof && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          onClick={() => setInspectingProof(null)}
        >
          <div
            className="w-full max-w-[680px] max-h-[90dvh] overflow-y-auto rounded-[22px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--bw-primary-ink)]">
                  Receipt Proof Inspection
                </div>
                <h3 className="m-0 truncate text-[15px] font-bold text-[var(--bw-ink)]">
                  {inspectingProof.proof.name}
                  {inspectingProof.refText ? ` · Ref ${inspectingProof.refText}` : ''}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectingProof(null)}
                className="grid size-8 place-items-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-[var(--bw-ink)] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {(() => {
              const rawSrc = inspectingProof.proof.dataUrl || inspectingProof.proof.url || '';
              const isSafeProofSrc =
                /^https?:\/\//i.test(rawSrc) ||
                /^\/(?!\/|\\)/.test(rawSrc) ||
                /^data:(?:image\/(?:png|jpe?g|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(rawSrc);
              const safeSrc = isSafeProofSrc ? rawSrc : '';
              return (
                <>
                  {inspectingProof.proof.mimeType.startsWith('image/') && safeSrc ? (
                    <div className="max-h-[65vh] overflow-auto rounded-[14px] border border-[var(--bw-line)] bg-[#f7f6f2] p-2 flex justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={safeSrc}
                        alt={inspectingProof.proof.name}
                        className="max-h-[60vh] w-auto rounded-[10px] object-contain"
                      />
                    </div>
                  ) : (
                    <div className="rounded-[14px] border border-[var(--bw-line)] bg-[var(--bw-soft)] p-6 text-center space-y-3">
                      <FileText size={32} className="mx-auto text-[var(--bw-primary)]" />
                      <div className="text-[13px] font-semibold text-[var(--bw-ink)]">{inspectingProof.proof.name}</div>
                      <div className="text-[11.5px] text-[var(--bw-muted)]">{inspectingProof.proof.mimeType}</div>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    {safeSrc && (
                      <a
                        href={safeSrc}
                        download={inspectingProof.proof.name}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="bw-btn bw-btn-primary text-[12px] no-underline"
                      >
                        <Download size={13} /> Download Proof
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setInspectingProof(null)}
                      className="btn outline sm cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </section>
  );
}
