import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  CheckCircle2,
  Coins,
  Download,
  ExternalLink,
  FileUp,
  FolderArchive,
  Plus,
  Printer,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiGet, apiPost, apiPut, downloadAuthFile, uploadFile } from '../../lib/api';
import { fmtDate, fmtMoney } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  DocumentPreviewStudio,
  type StudioDocumentPayload,
} from '../../components/studio/DocumentPreviewStudio';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

type ExpenseTab = 'ledger' | 'petty_cash' | 'receipts' | 'approvals' | 'reports';

interface ExpenseRow {
  id: number;
  expense_no?: string;
  expense_date?: string;
  category: string;
  description: string;
  amount_aed: number;
  vat_amount_aed: number;
  total_aed: number;
  vendor?: string;
  payment_mode?: string;
  vat_recoverable?: boolean;
  permanent_ref?: string;
  entry_type?: 'IN' | 'OUT';
  is_petty_cash?: boolean;
  status: string;
  reject_reason?: string;
  employee_name?: string;
  created_at?: string;
}

interface ReceiptAttachment {
  id: number;
  file_name: string;
  category?: string;
  link_id?: number | null;
  size?: number;
  mime?: string;
  created_at?: string;
}

const CATEGORIES = [
  'Office supplies',
  'Travel',
  'Fuel',
  'Client Meeting',
  'Meals',
  'Communication',
  'Marketing',
  'Training',
  'Other',
];

const PAYMENT_MODES = [
  'Corporate Card',
  'Petty Cash',
  'Bank Transfer',
  'Staff Reimbursement',
];

export function ExpensesPage() {
  const toast = useToast();
  const { user } = useMeta();
  const [tab, setTab] = useState<ExpenseTab>('ledger');

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [pettyEntries, setPettyEntries] = useState<ExpenseRow[]>([]);
  const [openingFloat, setOpeningFloat] = useState<number>(10000);
  const [openingFloatInput, setOpeningFloatInput] = useState<string>('10000');
  const [receipts, setReceipts] = useState<ReceiptAttachment[]>([]);
  const [busy, setBusy] = useState(false);

  // Tab 1: Expense Quick Entry
  const [desc, setDesc] = useState('');
  const [vendor, setVendor] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Office supplies');
  const [paymentMode, setPaymentMode] = useState('Corporate Card');
  const [vatRecoverable, setVatRecoverable] = useState(true);
  const [permanentRef, setPermanentRef] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Tab 2: Petty Cash Entry
  const [pcType, setPcType] = useState<'OUT' | 'IN'>('OUT');
  const [pcDesc, setPcDesc] = useState('');
  const [pcVendor, setPcVendor] = useState('');
  const [pcAmount, setPcAmount] = useState('');

  // Tab 3: Receipt Upload
  const [receiptExpenseId, setReceiptExpenseId] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // Tab 4: Reject Reason
  const [rejectReasons, setRejectReasons] = useState<Record<number, string>>({});

  // Tab 5: Print Studio
  const [studioOpen, setStudioOpen] = useState(false);

  async function loadAll() {
    const live = isLiveReload();
    try {
      const [expRes, pcRes, recRes] = await Promise.all([
        apiGet<{ expenses?: ExpenseRow[] }>('/api/finance/expenses'),
        apiGet<{ openingFloatAed?: number; entries?: ExpenseRow[] }>('/api/finance/petty-cash'),
        apiGet<{ receipts?: ReceiptAttachment[] }>('/api/finance/expense-receipts'),
      ]);
      setExpenses(Array.isArray(expRes?.expenses) ? expRes.expenses : []);
      setPettyEntries(Array.isArray(pcRes?.entries) ? pcRes.entries : []);
      if (typeof pcRes?.openingFloatAed === 'number') {
        setOpeningFloat(pcRes.openingFloatAed);
        // Never type over a float the person is editing.
        if (!live) setOpeningFloatInput(String(pcRes.openingFloatAed));
      }
      setReceipts(Array.isArray(recRes?.receipts) ? recRes.receipts : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAll();
  }, []);
  useLiveReload(loadAll, ['finance']);

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(amount);
    if (!desc.trim() || !Number.isFinite(num) || num <= 0) return;
    setBusy(true);
    try {
      await apiPost('/api/finance/expenses', {
        description: desc.trim(),
        vendor: vendor.trim(),
        amount_aed: num,
        category,
        payment_mode: paymentMode,
        vat_recoverable: vatRecoverable,
        permanent_ref: permanentRef.trim().toUpperCase(),
        expense_date: expenseDate,
      });
      setDesc('');
      setVendor('');
      setAmount('');
      setPermanentRef('');
      toast.success('Expense recorded & queued for review');
      loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function saveOpeningFloat() {
    const val = Number(openingFloatInput);
    if (!Number.isFinite(val) || val < 0) return;
    try {
      await apiPut('/api/finance/petty-cash-config', { openingFloatAed: val });
      setOpeningFloat(val);
      toast.success('Petty cash opening float updated');
    } catch (err) {
      toast.error(err);
    }
  }

  async function submitPettyCash(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(pcAmount);
    if (!pcDesc.trim() || !Number.isFinite(num) || num <= 0) return;
    setBusy(true);
    try {
      await apiPost('/api/finance/petty-cash', {
        entry_type: pcType,
        description: pcDesc.trim(),
        vendor: pcVendor.trim(),
        amount_aed: num,
      });
      setPcDesc('');
      setPcVendor('');
      setPcAmount('');
      toast.success(pcType === 'IN' ? 'Petty cash float replenished' : 'Petty cash disbursement logged');
      loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadReceipt(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingReceipt(true);
    try {
      await uploadFile('/api/files/upload', file, {
        entity: 'expenses',
        record_id: receiptExpenseId || '0',
        category: 'Expense Receipt',
      });
      toast.success(`Receipt "${file.name}" saved with the receipts`);
      loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setUploadingReceipt(false);
      e.target.value = '';
    }
  }

  async function decideExpense(id: number, decision: 'APPROVED' | 'REJECTED' | 'PAID') {
    setBusy(true);
    try {
      await apiPost(`/api/finance/expenses/${id}/decide`, {
        decision,
        reason: decision === 'REJECTED' ? rejectReasons[id] || 'Missing supporting receipt' : undefined,
      });
      toast.success(`Expense #${id} marked ${decision}`);
      loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  // Petty Cash Running Balance Ledger
  const pettyCashLedger = useMemo(() => {
    let running = openingFloat;
    const rows = pettyEntries.map((entry) => {
      const isIn = entry.entry_type === 'IN';
      const delta = isIn ? entry.total_aed : -entry.total_aed;
      running = Math.round((running + delta) * 100) / 100;
      return { ...entry, isIn, runningBalance: running };
    });
    return { rows, closingBalance: running };
  }, [pettyEntries, openingFloat]);

  // Monthly & Category Analytics (Tab 5)
  const reportData = useMemo(() => {
    const byMonth = new Map<string, { month: string; net: number; vat: number; total: number; count: number }>();
    const byCat = new Map<string, { category: string; total: number; count: number }>();
    let totalNet = 0;
    let totalVat = 0;

    for (const ex of expenses) {
      if (ex.status === 'Rejected' || ex.entry_type === 'IN') continue;
      const ym = String(ex.expense_date || ex.created_at || '').slice(0, 7) || 'Current';
      const m = byMonth.get(ym) || { month: ym, net: 0, vat: 0, total: 0, count: 0 };
      m.net += ex.amount_aed || 0;
      m.vat += ex.vat_amount_aed || 0;
      m.total += ex.total_aed || 0;
      m.count += 1;
      byMonth.set(ym, m);

      const c = byCat.get(ex.category) || { category: ex.category, total: 0, count: 0 };
      c.total += ex.total_aed || 0;
      c.count += 1;
      byCat.set(ex.category, c);

      totalNet += ex.amount_aed || 0;
      totalVat += ex.vat_amount_aed || 0;
    }

    return {
      months: Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month)),
      categories: Array.from(byCat.values()).sort((a, b) => b.total - a.total),
      totalNet: Math.round(totalNet * 100) / 100,
      totalVat: Math.round(totalVat * 100) / 100,
      totalGross: Math.round((totalNet + totalVat) * 100) / 100,
    };
  }, [expenses]);

  const approvalQueue = useMemo(
    () => expenses.filter((e) => e.status === 'Submitted' || e.status === 'Draft' || e.status === 'Approved'),
    [expenses],
  );

  function exportReportCsv() {
    const headers = ['Expense No', 'Date', 'Category', 'Vendor', 'Description', 'Payment Mode', 'BW-REF', 'Net AED', 'VAT 5% AED', 'Total AED', 'Status'];
    const safeCell = (v: unknown) => {
      const s = String(v ?? '');
      const g = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${g.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(safeCell).join(','),
      ...expenses.map((e) =>
        [
          e.expense_no || e.id,
          e.expense_date || '',
          e.category,
          e.vendor || '',
          e.description,
          e.payment_mode || '',
          e.permanent_ref || '',
          e.amount_aed,
          e.vat_amount_aed,
          e.total_aed,
          e.status,
        ]
          .map(safeCell)
          .join(','),
      ),
    ];
    const blob = new Blob(['\ufeff', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Betterway-Expenses-Report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast.success('Expenses CSV exported');
  }

  const reportStudioDoc = useMemo<StudioDocumentPayload>(() => {
    return {
      title: 'Betterway Operating Expenses & Recoverable VAT Report',
      docCategory: 'FINANCE & PETTY CASH LEDGER',
      referenceCode: `BW-EXP-RPT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      advisorName: user?.name || 'Betterway Finance Desk',
      advisorEmail: user?.email || 'accounts@betterwaymortgages.ae',
      executiveSummary: `All-time expense summary covering ${expenses.length} recorded entries. Petty cash live closing float: ${fmtMoney(pettyCashLedger.closingBalance)}.`,
      metrics: [
        { label: 'Net Pre-VAT Spend', value: fmtMoney(reportData.totalNet) },
        { label: 'Recoverable 5% VAT', value: fmtMoney(reportData.totalVat) },
        { label: 'Gross Spend (AED)', value: fmtMoney(reportData.totalGross) },
        { label: 'Petty cash', value: fmtMoney(pettyCashLedger.closingBalance) },
      ],
      sections: [
        {
          id: 'monthly',
          title: 'Monthly Spend Breakdown',
          type: 'table',
          headers: ['Month', 'Claims', 'Net AED', 'Recoverable VAT 5%', 'Gross Total AED'],
          rows: reportData.months.map((m) => [
            m.month,
            String(m.count),
            fmtMoney(m.net),
            fmtMoney(m.vat),
            fmtMoney(m.total),
          ]),
        },
        {
          id: 'cats',
          title: 'Spend by Expense Category',
          type: 'table',
          headers: ['Category', 'Count', 'Total AED'],
          rows: reportData.categories.map((c) => [c.category, String(c.count), fmtMoney(c.total)]),
        },
      ],
    };
  }, [expenses.length, pettyCashLedger.closingBalance, reportData, user]);

  const tabs: Array<{ id: ExpenseTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'ledger', label: 'Expenses', icon: <Wallet className="w-3.5 h-3.5" />, badge: expenses.length },
    { id: 'petty_cash', label: 'Petty cash', icon: <Coins className="w-3.5 h-3.5" /> },
    { id: 'receipts', label: 'Receipts', icon: <FolderArchive className="w-3.5 h-3.5" />, badge: receipts.length },
    { id: 'approvals', label: 'To approve', icon: <ShieldCheck className="w-3.5 h-3.5" />, badge: approvalQueue.length },
    { id: 'reports', label: 'Reports by month', icon: <BarChart3 className="w-3.5 h-3.5" /> },
  ];

  const expensesPage = usePaged(expenses);
  const rowsPage = usePaged(pettyCashLedger.rows);
  const receiptsPage = usePaged(receipts, { size: 24 });
  const approvalQueuePage = usePaged(approvalQueue);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Accounts & Compliance"
        title="Expenses & Petty Cash"
        subtitle="Company expenses with their receipts, the petty cash, claims to approve and the VAT we can claim back."
      />

      {/* 5-Tab Navigation */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`expenses-tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
              tab === t.id
                ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.12))] hover:border-[#0E6954]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
            {t.badge !== undefined && (
              <span className="px-1.5 py-0.5 rounded-full bg-black/15 text-[10px] font-mono">{t.badge}</span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: EXPENSE LEDGER & QUICK ENTRY */}
      {tab === 'ledger' && (
        <div className="space-y-5">
          <SectionCard title="Quick Expense Entry (5% FTA Recoverable VAT & BW-REF Tagging)">
            <form onSubmit={submitExpense} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <input
                required
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Expense Description *"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="Vendor / Supplier Name"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                required
                type="number"
                step="any"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Net Amount (AED) *"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <input
                value={permanentRef}
                onChange={(e) => setPermanentRef(e.target.value.toUpperCase())}
                placeholder="Case number (BW-REF-…)"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vatRecoverable}
                    onChange={(e) => setVatRecoverable(e.target.checked)}
                    className="accent-[#0E6954]"
                  />
                  <span>5% VAT</span>
                </label>
                <ActionButton type="submit" variant="primary" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
                  Record
                </ActionButton>
              </div>
            </form>
          </SectionCard>

          <SectionCard title={`Expenses (${expenses.length})`} actions={<Wallet className="w-4 h-4 text-[#0E6954]" />}>
            <div className="space-y-2 text-xs">
              {expenses.length === 0 && (
                <div className="p-6 text-center text-[var(--bwos-muted,#516075)]">No expenses logged yet.</div>
              )}
              {expensesPage.rows.map((x) => (
                <div
                  key={x.id}
                  className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold flex flex-wrap items-center gap-2">
                      <span>{x.description}</span>
                      {x.permanent_ref && (
                        <span className="px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] font-mono text-[10px]">
                          {x.permanent_ref}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                      {x.expense_no || `#${x.id}`} · {x.category} · {x.payment_mode || 'Corporate Card'}
                      {x.vendor ? ` · ${x.vendor}` : ''} · {fmtDate(x.expense_date || x.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(x.total_aed)}</div>
                      {x.vat_amount_aed > 0 && (
                        <div className="text-[10px] font-mono text-[var(--bwos-muted,#516075)]">
                          incl. {fmtMoney(x.vat_amount_aed)} VAT
                        </div>
                      )}
                    </div>
                    <StatusBadge
                      status={x.status === 'Paid' || x.status === 'Approved' ? 'ACTIVE' : x.status === 'Rejected' ? 'DANGER' : 'WARN'}
                      label={x.status}
                    />
                  </div>
                </div>
              ))}
            </div>
            {expensesPage.pager}
          </SectionCard>
        </div>
      )}

      {/* TAB 2: PETTY CASH FLOAT CASHBOOK */}
      {tab === 'petty_cash' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] space-y-2">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">Opening Float (AED)</div>
              <div className="flex gap-2">
                <input
                  type="number"
                  value={openingFloatInput}
                  onChange={(e) => setOpeningFloatInput(e.target.value)}
                  className="flex-1 h-9 px-2.5 rounded-lg font-mono font-bold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <ActionButton variant="secondary" size="sm" onClick={saveOpeningFloat}>Save</ActionButton>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">Cashbook Entries</div>
              <div className="text-2xl font-extrabold font-mono mt-1">{pettyCashLedger.rows.length}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40">
              <div className="text-[10.5px] font-bold uppercase text-[#D7B158]">Live Closing Float Balance</div>
              <div className="text-2xl font-extrabold font-mono mt-1">{fmtMoney(pettyCashLedger.closingBalance)}</div>
            </div>
          </div>

          <SectionCard title="Record Petty Cash Replenishment (IN) or Disbursement (OUT)">
            <form onSubmit={submitPettyCash} className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
              <select
                value={pcType}
                onChange={(e) => setPcType(e.target.value as 'IN' | 'OUT')}
                className="h-10 px-3 rounded-xl font-bold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="OUT">Money out</option>
                <option value="IN">Money in</option>
              </select>
              <input required value={pcDesc} onChange={(e) => setPcDesc(e.target.value)} placeholder="What was it for? *" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              <input value={pcVendor} onChange={(e) => setPcVendor(e.target.value)} placeholder="Who received or gave it" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              <input required type="number" step="any" min="0.01" value={pcAmount} onChange={(e) => setPcAmount(e.target.value)} placeholder="Amount (AED) *" className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
              <ActionButton type="submit" variant="primary" loading={busy} icon={<Coins className="w-3.5 h-3.5" />}>
                Save entry
              </ActionButton>
            </form>
          </SectionCard>

          <SectionCard title="Petty Cash Running Balance Cashbook">
            <div className="overflow-x-auto text-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[10.5px] uppercase text-[var(--bwos-muted,#516075)]">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Direction</th>
                    <th className="py-2 pr-3">Particulars</th>
                    <th className="py-2 pr-3 text-right">Cash In</th>
                    <th className="py-2 pr-3 text-right">Cash Out</th>
                    <th className="py-2 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] bg-[#0E6954]/6 font-semibold">
                    <td className="py-2 pr-3">—</td>
                    <td className="py-2 pr-3">OPENING</td>
                    <td className="py-2 pr-3">Opening Petty cash</td>
                    <td className="py-2 pr-3 text-right font-mono">{fmtMoney(openingFloat)}</td>
                    <td className="py-2 pr-3 text-right font-mono">—</td>
                    <td className="py-2 text-right font-mono font-bold">{fmtMoney(openingFloat)}</td>
                  </tr>
                  {rowsPage.rows.map((r) => (
                    <tr key={r.id} className="border-b border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                      <td className="py-2 pr-3 font-mono">{r.expense_date || fmtDate(r.created_at)}</td>
                      <td className="py-2 pr-3">
                        {r.isIn ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold"><ArrowUpCircle className="w-3.5 h-3.5" /> IN</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-bold"><ArrowDownCircle className="w-3.5 h-3.5" /> OUT</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">{r.description}{r.vendor ? ` (${r.vendor})` : ''}</td>
                      <td className="py-2 pr-3 text-right font-mono text-emerald-700">{r.isIn ? fmtMoney(r.total_aed) : '—'}</td>
                      <td className="py-2 pr-3 text-right font-mono text-rose-700">{!r.isIn ? fmtMoney(r.total_aed) : '—'}</td>
                      <td className="py-2 text-right font-mono font-bold">{fmtMoney(r.runningBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rowsPage.pager}
          </SectionCard>
        </div>
      )}

      {/* TAB 3: RECEIPTS & PROOF VAULT */}
      {tab === 'receipts' && (
        <SectionCard
          title={`Receipts (${receipts.length})`}
          subtitle="Upload FTA tax receipts, taxi/courier bills & petty cash vouchers (PDF, PNG, JPEG)"
        >
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]">
              <select
                value={receiptExpenseId}
                onChange={(e) => setReceiptExpenseId(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="">No claim: keep as a general receipt</option>
                {expenses.map((ex) => (
                  <option key={ex.id} value={String(ex.id)}>
                    {ex.expense_no || `#${ex.id}`} — {ex.description} ({fmtMoney(ex.total_aed)})
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#0E6954] text-white font-bold cursor-pointer">
                <FileUp className="w-3.5 h-3.5" />
                {uploadingReceipt ? 'Uploading…' : 'Upload Receipt (PDF / Image)'}
                <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadReceipt} />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {receipts.length === 0 && (
                <div className="col-span-full p-6 text-center text-[var(--bwos-muted,#516075)]">
                  No receipt files uploaded yet. Upload a PDF or image above to store it in the proof vault.
                </div>
              )}
              {receiptsPage.rows.map((r) => (
                <div key={r.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] flex flex-col justify-between gap-2">
                  <div>
                    <div className="font-bold truncate">{r.file_name}</div>
                    <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                      {r.mime || 'File'} · {r.size ? `${(r.size / 1024).toFixed(1)} KB` : ''} · {fmtDate(r.created_at)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => downloadAuthFile(`/api/files/${r.id}`, r.file_name)}
                    >
                      Download
                    </ActionButton>
                    <a
                      href={`/api/files/${r.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[#0E6954] font-semibold hover:underline"
                    >
                      Preview <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
            {receiptsPage.pager}
          </div>
        </SectionCard>
      )}

      {/* TAB 4: APPROVALS QUEUE */}
      {tab === 'approvals' && (
        <SectionCard
          title={`Owner & Accounts To approve (${approvalQueue.length})`}
          subtitle="Approve submitted expense claims, reject with documented reason, or mark settled as Paid"
        >
          <div className="space-y-3 text-xs">
            {approvalQueue.length === 0 && (
              <div className="p-6 text-center text-[var(--bwos-muted,#516075)]">All expense claims are settled!</div>
            )}
            {approvalQueuePage.rows.map((x) => (
              <div
                key={x.id}
                className="p-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-sm">
                    {x.expense_no || `#${x.id}`} · {x.description}
                  </div>
                  <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                    {x.category} · {x.payment_mode} · {x.vendor || 'General'} · {fmtMoney(x.total_aed)} · Status:{' '}
                    <strong>{x.status}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={rejectReasons[x.id] || ''}
                    onChange={(e) => setRejectReasons((p) => ({ ...p, [x.id]: e.target.value }))}
                    placeholder="Rejection reason (if rejecting)…"
                    className="h-8 px-2.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-xs"
                  />
                  {x.status !== 'Approved' && (
                    <ActionButton
                      variant="primary"
                      size="sm"
                      loading={busy}
                      icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      onClick={() => decideExpense(x.id, 'APPROVED')}
                    >
                      Approve
                    </ActionButton>
                  )}
                  <ActionButton
                    variant="gold"
                    size="sm"
                    loading={busy}
                    icon={<Coins className="w-3.5 h-3.5" />}
                    onClick={() => decideExpense(x.id, 'PAID')}
                  >
                    Mark Paid
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    loading={busy}
                    icon={<XCircle className="w-3.5 h-3.5 text-rose-600" />}
                    onClick={() => decideExpense(x.id, 'REJECTED')}
                  >
                    Reject
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
          {approvalQueuePage.pager}
        </SectionCard>
      )}

      {/* TAB 5: ALL-TIME MONTHLY REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[var(--bwos-muted,#516075)]">All-Time Net Spend</div>
              <div className="text-xl font-extrabold font-mono mt-1">{fmtMoney(reportData.totalNet)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <div className="text-[10.5px] font-bold uppercase text-[#0E6954]">Total Recoverable 5% Input VAT</div>
              <div className="text-xl font-extrabold font-mono text-[#0E6954] mt-1">{fmtMoney(reportData.totalVat)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40">
              <div className="text-[10.5px] font-bold uppercase text-[#D7B158]">Gross Operating Spend (AED)</div>
              <div className="text-xl font-extrabold font-mono mt-1">{fmtMoney(reportData.totalGross)}</div>
            </div>
          </div>

          <SectionCard
            title="Month-by-Month Spend & Category Breakdown"
            actions={
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="secondary" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={exportReportCsv}>
                  Export CSV
                </ActionButton>
                <ActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={() => setStudioOpen(true)}>
                  Print or save as PDF
                </ActionButton>
              </div>
            }
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
              <div>
                <div className="font-bold text-[#0E6954] uppercase text-[10.5px] mb-2">Totals of the month</div>
                <div className="space-y-2">
                  {reportData.months.map((m) => (
                    <div key={m.month} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                      <div>
                        <div className="font-mono font-bold">{m.month}</div>
                        <div className="text-[11px] opacity-75">{m.count} expense(s) · VAT {fmtMoney(m.vat)}</div>
                      </div>
                      <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(m.total)}</div>
                    </div>
                  ))}
                  {reportData.months.length === 0 && (
                    <div className="text-[var(--bwos-muted,#516075)]">No monthly data yet.</div>
                  )}
                </div>
              </div>
              <div>
                <div className="font-bold text-[#0E6954] uppercase text-[10.5px] mb-2">Category Spend Summary</div>
                <div className="space-y-2">
                  {reportData.categories.map((c) => (
                    <div key={c.category} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                      <div>
                        <div className="font-bold">{c.category}</div>
                        <div className="text-[11px] opacity-75">{c.count} entry(ies)</div>
                      </div>
                      <div className="font-mono font-bold text-[#0E6954]">{fmtMoney(c.total)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      <DocumentPreviewStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        document={reportStudioDoc}
        onToast={(msg) => toast.success(msg)}
      />
    </div>
  );
}
