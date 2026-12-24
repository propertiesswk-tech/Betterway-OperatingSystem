import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  MessageCircle,
  PhoneCall,
  PhoneOutgoing,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { PageHeader, SectionCard } from '../../ui/kit';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { AnimatedTabRail, CorporateActionButton, SpotlightSurface } from '../../components/motion/CorporatePrimitives21';
import { CallReportDialog } from '../../components/CallReportDialog';
import { GiveTo, } from '../../components/staff/give-to';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { useWhose, WhoseChips } from '../../components/staff/whose';
import { Pager } from '../../components/paging';

type ColdCallStatus =
  | 'new'
  | 'called'
  | 'no_answer'
  | 'callback'
  | 'follow_up'
  | 'interested'
  | 'not_interested'
  | 'dnc'
  | 'converted';

interface ColdCallRow {
  id: number;
  list_name: string;
  full_name: string;
  phone: string;
  email: string;
  company: string;
  nationality: string;
  monthly_salary_aed: number;
  property_interest: string;
  loan_amount_aed: number;
  status: ColdCallStatus;
  attempt_count: number;
  particular_remarks: string;
  callback_at: string | null;
  callback_condition: string;
  callback_notes: string;
  last_called_at: string | null;
  assigned_to: number | null;
  assigned_to_name: string | null;
  converted_lead_id: number | null;
  permanent_ref: string | null;
  is_overdue: boolean;
  is_today_followup: boolean;
}

interface ColdCallResponse {
  ok: boolean;
  todayDubai: string;
  summary: {
    total: number;
    overdueCallbacks: number;
    todayFollowUps: number;
    interested: number;
    converted: number;
    newCount: number;
    followUpTotal: number;
  };
  listNames: string[];
  rows: ColdCallRow[];
  total: number;
  page: number;
  pages: number;
  size: number;
  /** Also sees the numbers of other people. */
  seesOthers: boolean;
}

const STATUS_OPTIONS: Array<{ value: ColdCallStatus; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'called', label: 'Called' },
  { value: 'no_answer', label: 'No Answer' },
  { value: 'callback', label: 'Callback Scheduled' },
  { value: 'follow_up', label: 'Follow-Up Required' },
  { value: 'interested', label: 'Interested' },
  { value: 'not_interested', label: 'Not Interested' },
  { value: 'dnc', label: 'DNC / Do Not Call' },
  { value: 'converted', label: 'Became leads' },
];

const STATUS_LABELS: Record<ColdCallStatus, string> = Object.fromEntries(
  STATUS_OPTIONS.map((o) => [o.value, o.label]),
) as Record<ColdCallStatus, string>;

const inputCls =
  'h-9 w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-[var(--bwos-surface-2,#F6F4EF)] px-3 text-xs font-medium text-[var(--bwos-ink,#070E1A)] outline-none focus:border-[#0E6954]';

function statusTone(status: ColdCallStatus): 'ongoing' | 'followup' | 'alert' | 'emerald' | 'gold' | 'slate' {
  if (status === 'converted') return 'ongoing';
  if (status === 'interested') return 'emerald';
  if (status === 'callback' || status === 'follow_up' || status === 'no_answer') return 'followup';
  if (status === 'dnc' || status === 'not_interested') return 'alert';
  return 'slate';
}

function rowHighlightClass(row: ColdCallRow): string {
  if (row.status === 'converted') return 'bw-row-ongoing';
  if (row.is_overdue || row.status === 'dnc' || row.status === 'not_interested') return 'bw-row-alert-red';
  if (row.status === 'callback' || row.status === 'follow_up' || Boolean(row.callback_at)) return 'bw-row-followup';
  return '';
}

function waTemplateUrl(row: ColdCallRow): string {
  const digits = row.phone.replace(/\D/g, '');
  const text = `Hello ${row.full_name || 'there'}, this is Betterway Mortgages. Following up regarding UAE mortgage pre-approval & live 2026 bank rates (0% broker fee). Would you have 3 minutes to review your best 3-bank options?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function fmtCallback(iso: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 16);
}

export function ColdCallingPage() {
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const isFollowUpsRoute = location.pathname.includes('/followups');
  const [viewMode, setViewMode] = useState<'all' | 'followups' | 'overdue' | 'converted'>(
    isFollowUpsRoute ? 'followups' : 'all',
  );

  useEffect(() => {
    setViewMode(isFollowUpsRoute ? 'followups' : 'all');
  }, [isFollowUpsRoute]);

  const [data, setData] = useState<ColdCallResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Filters
  const [listFilter, setListFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQ, setSearchQ] = useState('');
  // A bulk list opened from its notification: worked from the first number not called yet.
  const [params, setParams] = useSearchParams();
  const listId = params.get('listId') ?? '';
  const [page, setPage] = useState(1);
  const [reportId, setReportId] = useState<number | null>(null);
  // Until the server has said who sees more than their own numbers, the address is taken as it is.
  const mayChoose = data?.seesOthers ?? true;
  const whose = useWhose(mayChoose);
  const choice = whose.choice;
  useEffect(() => setPage(1), [viewMode, listFilter, statusFilter, searchQ, listId, whose.whose]);

  // Inline remarks cache
  const [remarkDrafts, setRemarkDrafts] = useState<Record<number, string>>({});

  // Quick-add form
  const [newPhone, setNewPhone] = useState('+971 5');
  const [newName, setNewName] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newSalary, setNewSalary] = useState('');
  const [newInterest, setNewInterest] = useState('');
  const [newList, setNewList] = useState('Dubai Outbound');
  const [newRemarks, setNewRemarks] = useState('');

  // Bulk Paste / CSV Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkListName, setBulkListName] = useState('Dubai Outbound Batch');
  const [bulkText, setBulkText] = useState('');

  // Schedule Callback Modal
  const [schedRow, setSchedRow] = useState<ColdCallRow | null>(null);
  const [schedDate, setSchedDate] = useState('');
  const [schedTime, setSchedTime] = useState('11:00');
  const [schedCondition, setSchedCondition] = useState('');
  const [schedNotes, setSchedNotes] = useState('');

  // Recently Converted Banner
  const [convertedBanner, setConvertedBanner] = useState<{
    permanentRef: string;
    leadId: number;
    fullName: string;
    phone: string;
  } | null>(null);

  const lastLoad = useRef(0);
  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('view', viewMode);
      if (listFilter !== 'ALL') qs.set('listName', listFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (searchQ.trim()) qs.set('q', searchQ.trim());
      if (listId) qs.set('listId', listId);
      if (whose.whose !== 'all') qs.set('whose', whose.whose);
      qs.set('page', String(page));
      qs.set('size', '50');
      const turn = ++lastLoad.current;
      const res = await apiGet<ColdCallResponse>(`/api/v1/cold-calling?${qs.toString()}`);
      // Another filter was chosen while this one was loading.
      if (turn !== lastLoad.current) return;
      setData(res);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [viewMode, listFilter, statusFilter, searchQ, listId, page, whose.whose, toast]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['leads']);

  const parsedBulkPreviewCount = useMemo(() => {
    if (!bulkText.trim()) return 0;
    return bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && (l.match(/\d/g) || []).length >= 7).length;
  }, [bulkText]);

  function handleModeSwitch(next: 'all' | 'followups' | 'overdue' | 'converted') {
    setViewMode(next);
    if (next === 'followups' && !location.pathname.includes('/followups')) {
      navigate(`/cold-calling/followups${location.search}`, { replace: true });
    } else if (next !== 'followups' && location.pathname.includes('/followups')) {
      navigate(`/cold-calling${location.search}`, { replace: true });
    }
  }

  function closeList() {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('listId');
      return next;
    }, { replace: true });
  }

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newPhone.trim() || newPhone.replace(/\D/g, '').length < 7) {
      toast.warn('Enter a valid UAE or international mobile number');
      return;
    }
    setBusy(true);
    try {
      await apiPost('/api/v1/cold-calling', {
        phone: newPhone.trim(),
        full_name: newName.trim() || 'Prospect',
        company: newCompany.trim(),
        monthly_salary_aed: Number(newSalary) || 0,
        property_interest: newInterest.trim(),
        list_name: newList.trim() || 'Dubai Outbound',
        particular_remarks: newRemarks.trim(),
        status: viewMode === 'followups' ? 'follow_up' : 'new',
      });
      toast.success('Prospect added to Cold Calling sheet');
      setNewPhone('+971 5');
      setNewName('');
      setNewCompany('');
      setNewSalary('');
      setNewInterest('');
      setNewRemarks('');
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkImport() {
    if (!bulkText.trim()) {
      toast.warn('Paste phone numbers or upload a CSV file first');
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<{ imported: number; skippedDuplicates: number; total: number }>('/api/v1/cold-calling/bulk', {
        listName: bulkListName.trim() || 'Dubai Outbound Batch',
        rawText: bulkText,
      });
      toast.success(
        `Imported ${res.imported} prospects${res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicates skipped)` : ''}`,
      );
      setBulkText('');
      setBulkOpen(false);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  function handleCsvFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setBulkText(String(reader.result || ''));
      if (!bulkListName || bulkListName === 'Dubai Outbound Batch') {
        setBulkListName(file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsText(file);
  }

  async function handlePatch(id: number, patch: Record<string, unknown>, okMsg?: string) {
    try {
      await apiPatch(`/api/v1/cold-calling/${id}`, patch);
      if (okMsg) toast.success(okMsg);
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  /** The server checks the UAE marketing rules (hours, do not call, call limits) before the phone or WhatsApp opens. */
  async function startContact(row: ColdCallRow, channel: 'call' | 'message') {
    // A tab opened by the click itself is not blocked by the browser.
    const tab = channel === 'message' ? window.open('', '_blank') : null;
    try {
      const { dial } = await apiPost<{ dial: string }>(`/api/v1/cold-calling/${row.id}/start`, { channel });
      if (channel === 'message') {
        if (tab) {
          tab.opener = null;
          tab.location.href = waTemplateUrl(row);
        }
        return;
      }
      window.location.href = `tel:${dial.replace(/[^\d+*#]/g, '')}`;
      await handleLogCall(row);
    } catch (err) {
      tab?.close();
      toast.error(err);
    }
  }

  async function handleLogCall(row: ColdCallRow) {
    try {
      await apiPost(`/api/v1/cold-calling/${row.id}/log-call`, {});
      toast.success(`Logged call #${row.attempt_count + 1} for ${row.full_name}`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  function openScheduleModal(row: ColdCallRow) {
    setSchedRow(row);
    const defaultDate = row.callback_at ? row.callback_at.slice(0, 10) : data?.todayDubai || new Date().toISOString().slice(0, 10);
    const defaultTime = row.callback_at && row.callback_at.length >= 16 ? row.callback_at.slice(11, 16) : '11:00';
    setSchedDate(defaultDate);
    setSchedTime(defaultTime);
    setSchedCondition(row.callback_condition || 'Call back with 3-bank rate sheet');
    setSchedNotes(row.callback_notes || '');
  }

  async function submitScheduleModal(e: React.FormEvent) {
    e.preventDefault();
    if (!schedRow || !schedDate) return;
    setBusy(true);
    try {
      const iso = `${schedDate}T${schedTime || '11:00'}:00`;
      await apiPatch(`/api/v1/cold-calling/${schedRow.id}`, {
        status: 'callback',
        callback_at: iso,
        callback_condition: schedCondition.trim(),
        callback_notes: schedNotes.trim(),
      });
      toast.success(`Callback scheduled for ${schedRow.full_name} (${schedDate} ${schedTime})`);
      setSchedRow(null);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleConvertToLead(row: ColdCallRow) {
    setBusy(true);
    try {
      const res = await apiPost<{ permanentRef: string; leadId: number; alreadyConverted?: boolean }>(
        `/api/v1/cold-calling/${row.id}/convert`,
        {},
      );
      setConvertedBanner({
        permanentRef: res.permanentRef,
        leadId: res.leadId,
        fullName: row.full_name,
        phone: row.phone,
      });
      toast.success(`Converted ${row.full_name} → Permanent Ref ${res.permanentRef}`);
      await load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(row: ColdCallRow) {
    if (!window.confirm(`Remove ${row.full_name} (${row.phone}) from Cold Calling sheet?`)) return;
    try {
      await apiDelete(`/api/v1/cold-calling/${row.id}`);
      toast.success('Cold call entry removed');
      await load();
    } catch (err) {
      toast.error(err);
    }
  }

  const summary = data?.summary ?? {
    total: 0,
    overdueCallbacks: 0,
    todayFollowUps: 0,
    interested: 0,
    converted: 0,
    newCount: 0,
    followUpTotal: 0,
  };
  const rows = data?.rows ?? [];
  const listNames = data?.listNames ?? [];
  const total = data?.total ?? rows.length;
  const reportAt = rows.findIndex((r) => r.id === reportId);
  const nextRow = reportAt >= 0 ? rows.slice(reportAt + 1).find((r) => r.status === 'new') : undefined;
  const morePages = page < (data?.pages ?? 1);
  // After the last number of a page the report goes on with the first open one of the next page.
  const goOn = useRef(false);
  useEffect(() => {
    if (!goOn.current) return;
    goOn.current = false;
    setReportId(data?.rows.find((r) => r.status === 'new')?.id ?? null);
  }, [data]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="New clients and refinance calls"
        title={viewMode === 'followups' ? 'Cold Calling · Follow-ups' : 'Cold Calling Call sheet'}
        subtitle="Your call list for today: call or message, note the result, plan callbacks and turn a contact into a lead."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CorporateActionButton
              variant="obsidian"
              size="sm"
              icon={<Upload className="w-3.5 h-3.5" />}
              onClick={() => setBulkOpen(true)}
            >
              Add many numbers
            </CorporateActionButton>
            <CorporateActionButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void load()}
            >
              Refresh
            </CorporateActionButton>
          </div>
        }
      />

      {/* Sovereign KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SpotlightSurface className="rounded-[18px]">
          <MetricTile label="Numbers to call" value={summary.total} hint={`${summary.newCount} untouched · ${listNames.length} batches`} tone="navy" />
        </SpotlightSurface>
        <SpotlightSurface className="rounded-[18px]">
          <MetricTile
            label="Overdue Callbacks"
            value={
              <span className="inline-flex items-center gap-2">
                {summary.overdueCallbacks}
                {summary.overdueCallbacks > 0 && (
                  <span className="size-2.5 rounded-full bg-rose-600 animate-pulse" aria-label="Overdue alert" />
                )}
              </span>
            }
            hint="Call these first"
            tone="red"
          />
        </SpotlightSurface>
        <SpotlightSurface className="rounded-[18px]">
          <MetricTile label="Follow-ups today" value={summary.todayFollowUps} hint={`${summary.followUpTotal} total scheduled`} tone="gold" />
        </SpotlightSurface>
        <SpotlightSurface className="rounded-[18px]">
          <MetricTile label="Became leads" value={summary.converted} hint={`${summary.interested} warm interested`} tone="emerald" />
        </SpotlightSurface>
      </div>

      {/* Mode Switcher + Filters */}
      {data ? <WhoseChips state={whose} what="numbers" /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabRail
          layoutIdPrefix="cold-call-mode"
          value={viewMode}
          onChange={handleModeSwitch}
          tabs={[
            { id: 'all', label: 'Call sheet', count: summary.total },
            { id: 'followups', label: 'Follow-ups', count: summary.followUpTotal },
            { id: 'overdue', label: 'Late', count: summary.overdueCallbacks },
            { id: 'converted', label: 'Became leads', count: summary.converted },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={listFilter}
            onChange={(e) => {
              setListFilter(e.target.value);
              if (listId) closeList();
            }}
            aria-label="Filter by calling list batch"
            className="h-9 px-3 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            <option value="ALL">All Batches ({listNames.length})</option>
            {listNames.map((ln) => (
              <option key={ln} value={ln}>
                {ln}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by call status"
            className="h-9 px-3 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            <option value="all">All Statuses</option>
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-55" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search phone, name, remarks, BW-REF…"
              className="h-9 pl-8 pr-3 w-56 max-w-full rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
        </div>
      </div>

      {listId && (
        <div className="p-3 rounded-xl bg-[#0E6954]/8 border border-[#0E6954]/25 text-xs flex flex-wrap items-center justify-between gap-2" data-testid="cold-call-list-banner">
          <span>
            <b>{rows[0]?.list_name || 'Calling list'}</b>: the numbers assigned to you, not yet called first. Press Report after each call.
          </span>
          <button type="button" className="font-bold underline cursor-pointer" onClick={closeList}>
            Show my whole call sheet
          </button>
        </div>
      )}

      {/* Sovereign Emerald Permanent Ref Conversion Banner */}
      {convertedBanner && (
        <div
          data-testid="cold-call-converted-banner"
          className="bw-glossy-black p-4 sm:p-5 rounded-2xl border border-[#D7B158]/50 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#6EE7B7]">
              <Sparkles className="w-3.5 h-3.5" /> Lead Converted · Permanent Reference Minted
            </div>
            <div className="text-sm sm:text-base font-extrabold text-white flex flex-wrap items-center gap-2">
              <span>{convertedBanner.fullName}</span>
              <span className="px-2.5 py-0.5 rounded-lg bg-[#D7B158] text-[#070E1A] font-mono text-xs font-extrabold">
                {convertedBanner.permanentRef}
              </span>
            </div>
            <div className="text-xs text-slate-300">
              Carry this exact permanent reference seamlessly into CRM, 3-Bank Proposal & Mortgage Application:
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/crm?ref=${encodeURIComponent(convertedBanner.permanentRef)}`}>
              <CorporateActionButton variant="secondary" size="sm" icon={<ArrowUpRight className="w-3.5 h-3.5" />}>
                Leads CRM
              </CorporateActionButton>
            </Link>
            <Link to={`/mortgage-desk?ref=${encodeURIComponent(convertedBanner.permanentRef)}`}>
              <CorporateActionButton variant="gold" size="sm" icon={<Calculator className="w-3.5 h-3.5" />}>
                Eligibility & 3-Bank Proposal
              </CorporateActionButton>
            </Link>
            <Link to={`/coordinator?ref=${encodeURIComponent(convertedBanner.permanentRef)}`}>
              <CorporateActionButton variant="primary" size="sm" icon={<ClipboardCheck className="w-3.5 h-3.5" />}>
                Mortgage Applications
              </CorporateActionButton>
            </Link>
            <button
              type="button"
              onClick={() => setConvertedBanner(null)}
              aria-label="Dismiss conversion banner"
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Quick-Add Inline Bar */}
      <SectionCard title="Add one number" subtitle="A number we already have is not added twice">
        <form onSubmit={handleQuickAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 text-xs">
          <input
            required
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="Phone (+971 50…)"
            className={`${inputCls} font-mono`}
          />
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Prospect Name" className={inputCls} />
          <input value={newCompany} onChange={(e) => setNewCompany(e.target.value)} placeholder="Company or employer" className={inputCls} />
          <input
            type="number"
            value={newSalary}
            onChange={(e) => setNewSalary(e.target.value)}
            placeholder="Salary AED/mo"
            className={`${inputCls} font-mono`}
          />
          <input value={newInterest} onChange={(e) => setNewInterest(e.target.value)} placeholder="Property / Community" className={inputCls} />
          <input value={newRemarks} onChange={(e) => setNewRemarks(e.target.value)} placeholder="Remarks…" className={inputCls} />
          <CorporateActionButton type="submit" variant="primary" size="md" className="whitespace-nowrap" loading={busy} icon={<Plus className="w-3.5 h-3.5" />}>
            Add Prospect
          </CorporateActionButton>
        </form>
      </SectionCard>

      {/* Main Dialing / Follow-Ups Table */}
      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-[#0E6954]" />
            {viewMode === 'followups'
              ? `Scheduled Follow-Ups (${total.toLocaleString('en-US')})`
              : viewMode === 'overdue'
                ? `Overdue Callbacks (${total.toLocaleString('en-US')})`
                : viewMode === 'converted'
                  ? `Converted Leads (${total.toLocaleString('en-US')})`
                  : `Call sheet (${total.toLocaleString('en-US')})`}
          </span>
        }
        subtitle="Edit particular remarks inline (auto-saves on Enter or blur). Red rows = overdue callback; Amber = scheduled follow-up; Emerald = converted BW-REF."
        noPad
      >
        {loading ? (
          <div className="p-8 text-center text-xs opacity-70">Loading cold calling desk…</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center space-y-2 text-xs">
            <div className="font-bold text-sm">No numbers here yet</div>
            <p className="opacity-70">Add one number above, or press Add many numbers.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs min-w-[920px]">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] text-[10.5px] uppercase tracking-wider opacity-80">
                  <th className="py-2.5 px-3">Prospect & Batch</th>
                  <th className="py-2.5 px-3">Phone & Quick Dial</th>
                  <th className="py-2.5 px-3 w-[28%]">Particular Remarks (Inline)</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Callback / Follow-Up</th>
                  <th className="py-2.5 px-3 text-right">Actions & Convert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                {rows.map((row) => {
                  const draftRemark = remarkDrafts[row.id] ?? row.particular_remarks;
                  return (
                    <tr key={row.id} className={`${rowHighlightClass(row)} transition-colors`}>
                      <td className="py-3 px-3 align-top">
                        <div className="font-bold text-[13px]">{row.full_name}</div>
                        <div className="text-[11px] opacity-75 flex flex-wrap gap-x-2">
                          <span>{row.list_name}</span>
                          {row.company && <span>• {row.company}</span>}
                          {row.monthly_salary_aed > 0 && <span className="font-mono">• {fmtMoney(row.monthly_salary_aed)}/mo</span>}
                        </div>
                        {choice ? (
                          <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                            <span className="opacity-75">With</span>
                            {row.status === 'converted' ? <b>{row.assigned_to_name || 'Nobody'}</b> : <GiveTo kind="numbers" id={row.id} name={row.full_name} holder={row.assigned_to} holderName={row.assigned_to_name || ''} choice={choice} onGiven={() => void load()} className="h-7" />}
                          </div>
                        ) : null}
                        {row.property_interest && (
                          <div className="text-[10.5px] text-[#0E6954] dark:text-[#8ADBC4] mt-0.5">{row.property_interest}</div>
                        )}
                        {row.permanent_ref && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/crm?ref=${encodeURIComponent(row.permanent_ref)}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#070E1A] text-[#D7B158] font-mono text-[10px] font-bold hover:brightness-110"
                            >
                              {row.permanent_ref} <ArrowUpRight className="w-2.5 h-2.5" />
                            </Link>
                            <Link
                              to={`/mortgage-desk?ref=${encodeURIComponent(row.permanent_ref)}`}
                              className="text-[10px] font-bold underline text-[#0E6954] dark:text-[#8ADBC4]"
                            >
                              Proposal
                            </Link>
                            <Link
                              to={`/coordinator?ref=${encodeURIComponent(row.permanent_ref)}`}
                              className="text-[10px] font-bold underline text-[#0E6954] dark:text-[#8ADBC4]"
                            >
                              Mortgage Application
                            </Link>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-mono font-bold text-[12px]">{row.phone}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void startContact(row, 'call')}
                            title="Record the call and open your phone app"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0E6954] text-white text-[10.5px] font-bold cursor-pointer hover:brightness-110"
                          >
                            <PhoneOutgoing className="w-3 h-3" /> Call
                          </button>
                          <button
                            type="button"
                            onClick={() => void startContact(row, 'message')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 text-[10.5px] font-bold cursor-pointer"
                          >
                            <MessageCircle className="w-3 h-3" /> WhatsApp
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleLogCall(row)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.15))] text-[10.5px] font-mono font-bold cursor-pointer hover:border-[#D7B158]"
                          >
                            +1 ({row.attempt_count})
                          </button>
                          <button
                            type="button"
                            onClick={() => setReportId(row.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#070E1A] text-[#D7B158] text-[10.5px] font-bold cursor-pointer hover:brightness-125"
                          >
                            <ClipboardCheck className="w-3 h-3" /> Report
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <input
                          value={draftRemark}
                          onChange={(e) => setRemarkDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))}
                          onBlur={() => {
                            if (draftRemark !== row.particular_remarks) {
                              void handlePatch(row.id, { particular_remarks: draftRemark }, 'Remarks saved');
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          placeholder="Type particular remarks (Enter/blur saves)…"
                          className="w-full h-8 px-2.5 rounded-lg text-xs bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] focus:border-[#0E6954] outline-none"
                        />
                      </td>

                      <td className="py-3 px-3 align-top space-y-1.5">
                        <div>
                          <StatusPill label={STATUS_LABELS[row.status] || row.status} tone={statusTone(row.status)} />
                        </div>
                        <select
                          value={row.status}
                          disabled={row.status === 'converted'}
                          onChange={(e) => void handlePatch(row.id, { status: e.target.value }, 'Status updated')}
                          aria-label={`Status for ${row.full_name}`}
                          className="h-7 px-2 rounded-lg text-[11px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3 px-3 align-top space-y-1">
                        {row.callback_at ? (
                          <div className="space-y-0.5">
                            <div className="inline-flex items-center gap-1 font-mono text-[11px] font-bold">
                              {row.is_overdue && <AlertTriangle className="w-3.5 h-3.5 text-rose-600 animate-pulse" />}
                              <span>{fmtCallback(row.callback_at)}</span>
                            </div>
                            {row.callback_condition && <div className="text-[10.5px] opacity-80">{row.callback_condition}</div>}
                          </div>
                        ) : (
                          <span className="opacity-55 text-[11px]">Not scheduled</span>
                        )}
                        <div>
                          <button
                            type="button"
                            onClick={() => openScheduleModal(row)}
                            className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#0E6954] dark:text-[#D7B158] hover:underline cursor-pointer"
                          >
                            <CalendarClock className="w-3 h-3" /> {row.callback_at ? 'Reschedule' : 'Schedule Callback'}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {row.status === 'converted' && row.permanent_ref ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0E6954] dark:text-[#6EE7B7]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Converted
                            </span>
                          ) : (
                            <CorporateActionButton
                              variant="primary"
                              size="sm"
                              className="whitespace-nowrap"
                              disabled={busy}
                              icon={<UserPlus className="w-3 h-3" />}
                              onClick={() => void handleConvertToLead(row)}
                            >
                              Make it a lead
                            </CorporateActionButton>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDelete(row)}
                            aria-label={`Delete ${row.full_name}`}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data ? <Pager page={data.page} size={data.size} total={data.total} onPage={setPage} className="px-3 pb-3" /> : null}
      </SectionCard>

      {reportId != null && (
        <CallReportDialog
          id={reportId}
          source={`/api/v1/cold-calling/${reportId}/reports`}
          hasNext={Boolean(nextRow) || morePages}
          onClose={() => setReportId(null)}
          onSaved={(next) => {
            setReportId(next && nextRow ? nextRow.id : null);
            if (next && !nextRow && morePages) {
              goOn.current = true;
              setPage(page + 1);
            } else void load();
          }}
        />
      )}

      {/* Add many numbers Modal */}
      {bulkOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.16))] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold">Add many numbers</h3>
                <p className="text-xs opacity-75">
                  Paste one prospect per line (<code>phone, name, salary, remarks</code>) or upload a CSV file. Duplicates are auto-skipped.
                </p>
              </div>
              <button type="button" onClick={() => setBulkOpen(false)} className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Batch / List Name</label>
                <input
                  value={bulkListName}
                  onChange={(e) => setBulkListName(e.target.value)}
                  placeholder="e.g. Dubai Marina Q2 Refinance"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Or Load CSV File</label>
                <input type="file" accept=".csv,.txt" onChange={handleCsvFilePick} className="text-xs w-full pt-1.5" />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-semibold">Prospects Paste Area</label>
                <span className="font-mono text-[11px] text-[#0E6954] font-bold">
                  {parsedBulkPreviewCount} valid phone lines detected
                </span>
              </div>
              <textarea
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'+971 50 123 4567, Layla Al Mansoori, 45000, Dubai Hills villa buyout\n0559876543, Omar Siddiqui, 32000, First home ready apartment'}
                className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-[var(--bwos-surface-2,#F6F4EF)] p-3 font-mono text-xs outline-none focus:border-[#0E6954]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <CorporateActionButton variant="secondary" size="sm" onClick={() => setBulkOpen(false)}>
                Cancel
              </CorporateActionButton>
              <CorporateActionButton
                variant="primary"
                size="sm"
                loading={busy}
                icon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => void handleBulkImport()}
              >
                Import {parsedBulkPreviewCount || ''} Prospects
              </CorporateActionButton>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Callback Modal */}
      {schedRow && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={submitScheduleModal}
            className="w-full max-w-md rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.16))] shadow-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">Schedule Callback</h3>
                <p className="opacity-75">
                  {schedRow.full_name} · <span className="font-mono">{schedRow.phone}</span>
                </p>
              </div>
              <button type="button" onClick={() => setSchedRow(null)} className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Callback Date</label>
                <input type="date" required value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="block font-semibold mb-1">Dubai Time</label>
                <input type="time" required value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className={inputCls} />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Callback Condition / Trigger</label>
              <input
                value={schedCondition}
                onChange={(e) => setSchedCondition(e.target.value)}
                placeholder="e.g. After salary credit / After viewing MOU"
                className={inputCls}
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Callback Notes</label>
              <textarea
                rows={3}
                value={schedNotes}
                onChange={(e) => setSchedNotes(e.target.value)}
                placeholder="Key rates or documents to discuss on follow-up…"
                className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-[var(--bwos-surface-2,#F6F4EF)] p-2.5 text-xs outline-none focus:border-[#0E6954]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <CorporateActionButton variant="secondary" size="sm" onClick={() => setSchedRow(null)}>
                Cancel
              </CorporateActionButton>
              <CorporateActionButton type="submit" variant="primary" size="sm" loading={busy} icon={<CalendarClock className="w-3.5 h-3.5" />}>
                Save Callback
              </CorporateActionButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
