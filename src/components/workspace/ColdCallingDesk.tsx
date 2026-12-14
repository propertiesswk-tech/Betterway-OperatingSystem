'use client';

import { useLiveRefresh } from '@/lib/live/client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  PhoneCall,
  PhoneOutgoing,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';
import { MetricTile, PageHeader, StatusPill } from '@/components/os/UiKit';
import { FormCustomiser } from '@/components/office/FormCustomiser';
import { dialViaSip } from '@/lib/sip-store';
import { COLD_CALL_STATUSES, type ColdCallRecord, type ColdCallStatus } from '@/lib/cold-calling/types';

interface ColdCallPayload {
  todayDubai: string;
  summary: {
    total: number;
    newCount: number;
    leadGeneratedCount: number;
    followUpCount: number;
    overdueFollowUpCount: number;
    dueTodayFollowUpCount: number;
    dncCancelledCount: number;
  };
  rows: ColdCallRecord[];
  followUps: ColdCallRecord[];
}

const COLD_CALL_BUILTINS = [
  { key: 'phoneNumber', label: 'Phone Number' },
  { key: 'contactName', label: 'Contact Name' },
  { key: 'remarks', label: 'Particular Remarks' },
  { key: 'status', label: 'Call Status' },
  { key: 'followUpCondition', label: 'Follow-Up Condition' },
  { key: 'generatedLeadRef', label: 'Generated Lead Ref #' },
];

const inputCls =
  'h-9 w-full rounded-[10px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-2.5 text-[12px] font-medium text-[var(--bw-ink)] outline-none placeholder:text-[var(--bw-muted)] focus:border-[var(--bw-primary)]';

function statusTone(status: ColdCallStatus): 'ongoing' | 'followup' | 'alert' | 'slate' {
  if (status === 'Interested - Lead Generated') return 'ongoing';
  if (status === 'Follow-Up Required' || status === 'Callback Later' || status === 'No Answer') return 'followup';
  if (status === 'Not Interested / DNC' || status === 'Cancelled') return 'alert';
  return 'slate';
}

function rowHighlightClass(row: ColdCallRecord, today: string): string {
  if (row.status === 'Interested - Lead Generated') return 'bw-row-ongoing';
  if (row.status === 'Not Interested / DNC' || row.status === 'Cancelled') return 'bw-row-alert-red';
  if (row.followUpDate && row.followUpDate < today) return 'bw-row-alert-red';
  if (row.status === 'Follow-Up Required' || row.status === 'Callback Later' || row.followUpDate) return 'bw-row-followup';
  return '';
}

function waLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function ColdCallingDesk({ view }: { view: 'sheet' | 'followups' }) {
  const { toast } = useOs();
  const [payload, setPayload] = useState<ColdCallPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Inline remarks editing cache (rowId -> draft remarks)
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});

  // Quick Add single number + remarks form
  const [newPhone, setNewPhone] = useState('+971 5');
  const [newName, setNewName] = useState('');
  const [newList, setNewList] = useState('Dubai Outbound');
  const [newRemarks, setNewRemarks] = useState('');
  const [newStatus, setNewStatus] = useState<ColdCallStatus>(view === 'followups' ? 'Follow-Up Required' : 'New');
  const [newFuDate, setNewFuDate] = useState('');
  const [newFuTime, setNewFuTime] = useState('11:00');
  const [newFuCond, setNewFuCond] = useState('');

  // Bulk Paste Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkListName, setBulkListName] = useState('Dubai Cold List Batch');
  const [bulkText, setBulkText] = useState('');

  // Follow-Up Schedule Modal
  const [schedulingRow, setSchedulingRow] = useState<ColdCallRecord | null>(null);
  const [schedDate, setSchedDate] = useState('');
  const [schedTime, setSchedTime] = useState('11:00');
  const [schedCond, setSchedCond] = useState('');
  const [schedNotes, setSchedNotes] = useState('');

  // Convert Cold Call -> Permanent Ref # Lead Modal
  const [convertingRow, setConvertingRow] = useState<ColdCallRecord | null>(null);
  const [convName, setConvName] = useState('');
  const [convEmail, setConvEmail] = useState('');
  const [convCommunity, setConvCommunity] = useState('');
  const [convPrice, setConvPrice] = useState('');
  const [convIncome, setConvIncome] = useState('');
  const [convNotes, setConvNotes] = useState('');
  const [lastCreatedLead, setLastCreatedLead] = useState<{ ref: string; name: string; phone: string; price: number; income: number; community: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/v1/cold-calling${view === 'followups' ? '?followups=1' : ''}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = (await r.json()) as ColdCallPayload;
      setPayload(d);
    } catch {
      /* ignore */
    }
  }, [view]);
  useLiveRefresh(load, ['cold-calls', 'leads']);

  useEffect(() => {
    void load();
  }, [load]);

  const [clientToday, setClientToday] = useState('');
  useEffect(() => {
    setClientToday(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()));
  }, []);

  const today = payload?.todayDubai || clientToday;

  const filteredRows = useMemo(() => {
    const base = view === 'followups' ? (payload?.followUps ?? []) : (payload?.rows ?? []);
    const q = search.trim().toLowerCase();
    return base.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (
        q &&
        ![r.phoneNumber, r.contactName, r.remarks, r.listName, r.companyOrSource, r.followUpCondition, r.generatedLeadRef || '']
          .join(' ')
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [payload, view, search, statusFilter]);

  const addSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await fetch('/api/v1/cold-calling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_single',
          phoneNumber: newPhone.trim(),
          contactName: newName.trim() || 'Prospect',
          listName: newList.trim() || 'Dubai Outbound',
          companyOrSource: newList.trim() || 'Cold Calling List',
          status: newStatus,
          remarks: newRemarks.trim(),
          followUpDate: newFuDate || (view === 'followups' ? today : ''),
          followUpTime: newFuTime,
          followUpCondition: newFuCond.trim(),
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error || 'Could not add number', 'err');
        return;
      }
      toast('Cold calling number & remarks added');
      setNewPhone('+971 5');
      setNewName('');
      setNewRemarks('');
      setNewFuCond('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const runBulkAdd = async () => {
    if (!bulkText.trim()) return toast('Paste at least one phone number', 'err');
    setBusy(true);
    try {
      const r = await fetch('/api/v1/cold-calling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'bulk_add', rawLines: bulkText, listName: bulkListName }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error || 'Bulk import failed', 'err');
        return;
      }
      toast(`Imported ${out.createdCount} numbers with remarks!`);
      setBulkText('');
      setBulkOpen(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const patchRow = async (id: string, patch: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      const r = await fetch('/api/v1/cold-calling', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error || 'Update failed', 'err');
        return false;
      }
      if (okMsg) toast(okMsg);
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const removeRow = async (row: ColdCallRecord) => {
    if (!window.confirm(`Delete cold-call entry ${row.phoneNumber}?`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/v1/cold-calling?id=${encodeURIComponent(row.id)}`, { method: 'DELETE' });
      if (!r.ok) {
        const out = await r.json().catch(() => ({}));
        toast(out.error || 'Could not delete', 'err');
        return;
      }
      toast('Removed cold-calling entry');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const openScheduleModal = (row: ColdCallRecord) => {
    setSchedulingRow(row);
    setSchedDate(row.followUpDate || today);
    setSchedTime(row.followUpTime || '11:00');
    setSchedCond(row.followUpCondition || 'Callback requested — confirm mortgage requirement');
    setSchedNotes(row.followUpNotes || row.remarks || '');
  };

  const saveFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedulingRow) return;
    const ok = await patchRow(
      schedulingRow.id,
      {
        status: 'Follow-Up Required',
        followUpDate: schedDate || today,
        followUpTime: schedTime,
        followUpCondition: schedCond.trim() || 'Follow-Up Scheduled',
        followUpNotes: schedNotes.trim(),
      },
      `Scheduled in Follow-Ups Queue (${schedDate || today})`,
    );
    if (ok) setSchedulingRow(null);
  };

  const openConvertModal = (row: ColdCallRecord) => {
    setConvertingRow(row);
    setConvName(row.contactName === 'Prospect' ? '' : row.contactName);
    setConvEmail('');
    setConvCommunity('Dubai Hills Estate');
    setConvPrice('2500000');
    setConvIncome('45000');
    setConvNotes(row.remarks || row.followUpNotes || '');
  };

  const runConvertToLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingRow) return;
    setBusy(true);
    try {
      const r = await fetch('/api/v1/cold-calling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'convert_to_lead',
          id: convertingRow.id,
          contactName: convName.trim() || convertingRow.contactName || 'Cold Call Lead',
          contactEmail: convEmail.trim(),
          community: convCommunity.trim() || 'Dubai',
          propertyPriceAed: Number(convPrice || 0),
          monthlyIncomeAed: Number(convIncome || 0),
          notes: convNotes.trim(),
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error || 'Lead generation failed', 'err');
        return;
      }
      const lead = out.lead;
      setLastCreatedLead({
        ref: lead.reference_code,
        name: lead.contact_name,
        phone: lead.contact_phone,
        price: lead.property_price_aed,
        income: lead.monthly_income_aed,
        community: lead.community,
      });
      toast(`Lead Generated! Permanent Ref # ${lead.reference_code} created!`);
      setConvertingRow(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const summary = payload?.summary;

  // Separate Follow-Up Groups for view === 'followups'
  const overdueFollowUps = useMemo(
    () => filteredRows.filter((r) => r.followUpDate && r.followUpDate < today),
    [filteredRows, today],
  );
  const todayFollowUps = useMemo(
    () => filteredRows.filter((r) => r.followUpDate === today),
    [filteredRows, today],
  );
  const upcomingFollowUps = useMemo(
    () => filteredRows.filter((r) => !r.followUpDate || r.followUpDate > today),
    [filteredRows, today],
  );

  const renderCallRow = (row: ColdCallRecord) => {
    const draftRemark = remarkDrafts[row.id] ?? row.remarks;
    const remarkDirty = remarkDrafts[row.id] !== undefined && remarkDrafts[row.id] !== row.remarks;
    const isOverdue = Boolean(row.followUpDate && row.followUpDate < today && row.status !== 'Interested - Lead Generated');

    return (
      <tr key={row.id} className={`transition ${rowHighlightClass(row, today)}`}>
        {/* Dedicated Phone Number Column */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="font-mono text-[13px] font-extrabold text-[var(--bw-ink)]">{row.phoneNumber}</div>
          <div className="text-[11.5px] font-semibold text-[var(--bw-ink)] mt-0.5">{row.contactName}</div>
          <div className="text-[10.5px] text-[var(--bw-muted)]">
            {row.listName} · {row.attemptCount} dial{row.attemptCount === 1 ? '' : 's'}
          </div>
          {row.generatedLeadRef && (
            <Link
              href={`/os/crm?ref=${encodeURIComponent(row.generatedLeadRef)}`}
              className="mt-1 inline-flex items-center gap-1 rounded-full bw-pill-ongoing px-2 py-0.5 font-mono text-[10px] font-bold no-underline"
            >
              Ref: {row.generatedLeadRef}
            </Link>
          )}
        </td>

        {/* Dedicated Particular Remarks Column (Inline Editable) */}
        <td className="px-3.5 py-3 align-top min-w-[260px] max-w-[380px]">
          <div className="flex items-start gap-1.5">
            <textarea
              rows={2}
              value={draftRemark}
              onChange={(e) => setRemarkDrafts((m) => ({ ...m, [row.id]: e.target.value }))}
              placeholder="Enter call remarks, client budget, current bank rate, objections…"
              className="w-full rounded-[10px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-2.5 py-1.5 text-[11.5px] text-[var(--bw-ink)] outline-none focus:border-[var(--bw-primary)] resize-y"
            />
            {remarkDirty && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void patchRow(row.id, { remarks: draftRemark }, 'Remarks saved').then((ok) => {
                    if (ok) {
                      setRemarkDrafts((m) => {
                        const copy = { ...m };
                        delete copy[row.id];
                        return copy;
                      });
                    }
                  });
                }}
                className="shrink-0 rounded-[8px] bg-[#074637] text-white px-2.5 py-1.5 text-[11px] font-bold border-0 cursor-pointer"
              >
                Save
              </button>
            )}
          </div>
          {row.followUpNotes && (
            <div className="mt-1 text-[10.5px] text-[var(--bw-muted)]">
              <b>Follow-Up Note:</b> {row.followUpNotes}
            </div>
          )}
        </td>

        {/* Status + Highlighted Follow-Up Condition */}
        <td className="px-3.5 py-3 align-top min-w-[200px] space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill
              label={row.status}
              tone={statusTone(row.status)}
              shine={row.status === 'Interested - Lead Generated' || row.status === 'Not Interested / DNC' || row.status === 'Cancelled'}
            />
            {isOverdue && <StatusPill label="OVERDUE" tone="alert" shine />}
          </div>
          <select
            value={row.status}
            disabled={busy}
            onChange={(e) => void patchRow(row.id, { status: e.target.value }, `Status → ${e.target.value}`)}
            className="h-8 w-full rounded-[9px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-2 text-[11px] font-semibold text-[var(--bw-ink)]"
          >
            {COLD_CALL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          {row.followUpCondition && (
            <div className="text-[11px] font-semibold text-[var(--bw-ink)]">
              <span className="text-[10px] uppercase tracking-[0.06em] text-[var(--bw-muted)]">Condition: </span>
              {row.followUpCondition}
            </div>
          )}
          {row.followUpDate && (
            <div className="inline-flex items-center gap-1 rounded-full bg-[var(--bw-soft)] px-2 py-0.5 text-[10.5px] font-mono font-bold text-[var(--bw-ink)]">
              <CalendarClock size={11} /> {row.followUpDate} {row.followUpTime || ''}
            </div>
          )}
        </td>

        {/* Actions */}
        <td className="px-3.5 py-3 align-top text-right whitespace-nowrap">
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                dialViaSip({ number: row.phoneNumber, name: row.contactName, category: 'Borrower' });
                void patchRow(row.id, { incrementAttempt: true });
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-2.5 py-1 text-[11px] font-bold text-[var(--bw-ink)] hover:border-[var(--bw-primary)] cursor-pointer"
              title="Dial via SIP & increment dial counter"
            >
              <PhoneCall size={11} /> Call
            </button>
            <a
              href={waLink(
                row.phoneNumber,
                `Hello ${row.contactName !== 'Prospect' ? row.contactName : ''}, this is Betterway Mortgages LLC (Dubai). We compare 18 UAE banks at Zero Client Broker Fee. Would you like a free 3-bank mortgage comparison?`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-[#0e6954]/35 bg-[#e7f5f0] px-2.5 py-1 text-[11px] font-bold text-[#074637] no-underline hover:bg-[#074637] hover:text-white transition"
            >
              <MessageCircle size={11} /> WA
            </a>
            <button
              type="button"
              onClick={() => openScheduleModal(row)}
              className="inline-flex items-center gap-1 rounded-full border border-[#d7b158]/60 bg-[#fef7e6] px-2.5 py-1 text-[11px] font-bold text-[#8a6518] hover:bg-[#d7b158] hover:text-[#042c22] cursor-pointer"
            >
              <CalendarClock size={11} /> Follow-Up
            </button>
            {!row.generatedLeadRef ? (
              <button
                type="button"
                onClick={() => openConvertModal(row)}
                className="inline-flex items-center gap-1 rounded-full border-0 bg-[#047857] hover:bg-[#065f46] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer shadow-sm"
              >
                <UserPlus size={11} /> Generate Lead (Ref #)
              </button>
            ) : (
              <Link
                href={`/os/coordinator?create=1&ref=${encodeURIComponent(row.generatedLeadRef)}&name=${encodeURIComponent(row.contactName)}&phone=${encodeURIComponent(row.phoneNumber)}&channel=Cold+Calling`}
                className="inline-flex items-center gap-1 rounded-full bg-[#074637] px-2.5 py-1 text-[11px] font-bold text-[#ecd9a2] no-underline hover:bg-[#042c22]"
              >
                Case Login (Same Ref) <ArrowRight size={11} />
              </Link>
            )}
            <button
              type="button"
              onClick={() => void removeRow(row)}
              aria-label="Delete row"
              className="inline-flex items-center justify-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] p-1.5 text-[var(--bw-danger)] hover:bg-[var(--bw-danger-tint)] cursor-pointer"
            >
              <Trash2 size={11} />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          view === 'followups'
            ? 'Cold Calling · Dedicated Follow-Up Page & Section'
            : 'Workflow Step 01 · Cold Calling Numbers, Remarks & Lead Generation'
        }
        title={view === 'followups' ? 'Cold Calling' : 'Cold Calling'}
        accent={view === 'followups' ? 'Follow-Up Queue' : 'Sheet & Remarks'}
        subtitle={
          view === 'followups'
            ? 'Separate dedicated Follow-Up page for every callback, overdue reminder, and scheduled prospect — convert straight to a Permanent Ref # Lead when ready.'
            : 'Add phone numbers and particular remarks in dedicated columns, push callbacks to the separate Follow-Up page, or convert interested prospects directly into Permanent Ref # Leads.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <FormCustomiser
              form={view === 'followups' ? 'page:cold_followups' : 'page:cold_calling'}
              builtIns={COLD_CALL_BUILTINS}
            />
            {view === 'sheet' ? (
              <Link
                href="/os/cold-calling/followups"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#d7b158]/60 bg-[#fef7e6] px-3.5 py-2 text-xs font-bold text-[#8a6518] no-underline hover:bg-[#d7b158] hover:text-[#042c22] transition"
              >
                <CalendarClock size={14} /> Open Separate Follow-Up Page ({summary?.followUpCount ?? 0})
              </Link>
            ) : (
              <Link
                href="/os/cold-calling"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-3.5 py-2 text-xs font-bold text-[var(--bw-ink)] no-underline hover:border-[var(--bw-primary)] transition"
              >
                <PhoneOutgoing size={14} /> Back to Cold Calling Sheet
              </Link>
            )}
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="bw-btn bw-btn-outline text-xs min-h-[34px] cursor-pointer"
            >
              <Upload size={13} /> Bulk Paste Numbers
            </button>
            <Link href="/os/crm" className="bw-btn bw-btn-primary text-xs min-h-[34px] no-underline">
              Leads Page (Permanent Ref #) <ArrowRight size={13} />
            </Link>
          </div>
        }
      />

      {/* Shining Success Banner when a Lead with Permanent Ref # is generated */}
      {lastCreatedLead && (
        <div className="bw-shine-green p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={22} className="shrink-0 mt-0.5 text-[#bbf7d0]" />
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#d1fae5]">
                Lead Generated · Permanent Reference Number Created
              </div>
              <div className="text-[16px] font-extrabold text-white">
                {lastCreatedLead.name} — <span className="font-mono underline">{lastCreatedLead.ref}</span>
              </div>
              <div className="text-[12px] text-[#ecfdf5]/90">
                Use this exact permanent Ref # across Leads → Enquiry → Case Login.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/os/mortgage-desk?tab=matcher&ref=${encodeURIComponent(lastCreatedLead.ref)}&name=${encodeURIComponent(lastCreatedLead.name)}&price=${lastCreatedLead.price}&income=${lastCreatedLead.income}`}
              className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#042c22] no-underline hover:bg-[#ecfdf5]"
            >
              Proceed to Enquiry (Same Ref #) →
            </Link>
            <Link
              href={`/os/coordinator?create=1&ref=${encodeURIComponent(lastCreatedLead.ref)}&name=${encodeURIComponent(lastCreatedLead.name)}&phone=${encodeURIComponent(lastCreatedLead.phone)}&community=${encodeURIComponent(lastCreatedLead.community)}&price=${lastCreatedLead.price}&income=${lastCreatedLead.income}&channel=Cold+Calling`}
              className="rounded-full border border-white/40 bg-white/15 px-3.5 py-1.5 text-xs font-bold text-white no-underline hover:bg-white/25"
            >
              Proceed to Case Login (Same Ref #) →
            </Link>
            <button
              type="button"
              onClick={() => setLastCreatedLead(null)}
              className="grid size-7 place-items-center rounded-full bg-white/15 border-0 text-white cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <MetricTile label="Total Cold Numbers" value={summary?.total ?? 0} hint="All uploaded & dialed numbers" tone="navy" />
        <MetricTile label="Leads Generated" value={summary?.leadGeneratedCount ?? 0} hint="Assigned permanent BW-REF #" tone="emerald" />
        <MetricTile label="Follow-Up Queue" value={summary?.followUpCount ?? 0} hint="Tracked on Follow-Up page" tone="gold" />
        <MetricTile label="Due Today" value={summary?.dueTodayFollowUpCount ?? 0} hint={today} tone="gold" />
        <MetricTile label="Overdue Alerts" value={summary?.overdueFollowUpCount ?? 0} hint="Highlighted red for immediate call" tone="red" />
      </div>

      {/* Add Phone Number + Particular Remarks Bar */}
      <form onSubmit={addSingle} className="bw-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--bw-primary-ink)] flex items-center gap-1.5">
            <Plus size={14} /> {view === 'followups' ? 'Add Direct Follow-Up Number & Remarks' : 'Add Cold Calling Number & Particular Remarks'}
          </div>
          <span className="text-[11px] text-[var(--bw-muted)]">
            Every row keeps a dedicated <b>Phone Number</b> column and <b>Particular Remarks</b> column.
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12 items-end">
          <label className="lg:col-span-2 space-y-1">
            <span className="block text-[10.5px] font-bold text-[var(--bw-muted)]">Phone Number *</span>
            <input
              required
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="+971 50 123 4567"
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className="lg:col-span-2 space-y-1">
            <span className="block text-[10.5px] font-bold text-[var(--bw-muted)]">Contact Name</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Client / Owner Name"
              className={inputCls}
            />
          </label>
          <label className="lg:col-span-3 space-y-1">
            <span className="block text-[10.5px] font-bold text-[var(--bw-muted)]">Particular Remarks</span>
            <input
              value={newRemarks}
              onChange={(e) => setNewRemarks(e.target.value)}
              placeholder="Current rate, property community, callback preference…"
              className={inputCls}
            />
          </label>
          <label className="lg:col-span-2 space-y-1">
            <span className="block text-[10.5px] font-bold text-[var(--bw-muted)]">Status</span>
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as ColdCallStatus)}
              className={inputCls}
            >
              {COLD_CALL_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="lg:col-span-2 space-y-1">
            <span className="block text-[10.5px] font-bold text-[var(--bw-muted)]">Follow-Up Date</span>
            <input type="date" value={newFuDate} onChange={(e) => setNewFuDate(e.target.value)} className={inputCls} />
          </label>
          <div className="lg:col-span-1">
            <button
              type="submit"
              disabled={busy}
              className="h-9 w-full rounded-[10px] border-0 bg-[#074637] hover:bg-[#0b5c48] text-[12px] font-bold text-white cursor-pointer"
            >
              Add
            </button>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <input
            value={newList}
            onChange={(e) => setNewList(e.target.value)}
            placeholder="List / Source name (e.g. Dubai Hills Owners)"
            className={inputCls}
          />
          <input
            value={newFuCond}
            onChange={(e) => setNewFuCond(e.target.value)}
            placeholder="Follow-up condition (e.g. Call back after 4 PM with buyout rate)"
            className={inputCls}
          />
          <input
            type="time"
            value={newFuTime}
            onChange={(e) => setNewFuTime(e.target.value)}
            className={inputCls}
          />
        </div>
      </form>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-[440px]">
          <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search phone number, name, remarks, Ref #…"
            className={`${inputCls} ps-9`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...COLD_CALL_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold border transition cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#074637] text-white border-[#074637]'
                  : 'bg-[var(--bw-card)] text-[var(--bw-ink)] border-[var(--bw-line-strong)] hover:border-[var(--bw-primary)]'
              }`}
            >
              {st === 'ALL' ? `All (${filteredRows.length})` : st}
            </button>
          ))}
        </div>
      </div>

      {/* VIEW A: SEPARATE FOLLOW-UP PAGE SECTIONS (Overdue RED · Today GOLD · Upcoming GREEN) */}
      {view === 'followups' ? (
        <div className="space-y-5">
          {[
            {
              key: 'overdue',
              title: 'Overdue Follow-Ups — Immediate Callback Alert',
              rows: overdueFollowUps,
              headerCls: 'bw-shine-red px-4 py-3 flex items-center justify-between',
              badge: `${overdueFollowUps.length} overdue`,
              icon: AlertTriangle,
            },
            {
              key: 'today',
              title: `Due Today (${today}) — Priority Follow-Ups`,
              rows: todayFollowUps,
              headerCls: 'bw-shine-gold px-4 py-3 flex items-center justify-between',
              badge: `${todayFollowUps.length} today`,
              icon: CalendarClock,
            },
            {
              key: 'upcoming',
              title: 'Upcoming & Open Follow-Up Queue',
              rows: upcomingFollowUps,
              headerCls: 'bw-shine-green px-4 py-3 flex items-center justify-between',
              badge: `${upcomingFollowUps.length} scheduled`,
              icon: ClipboardList,
            },
          ].map((sec) => {
            const Icon = sec.icon;
            return (
              <div key={sec.key} className="rounded-[20px] border border-[var(--bw-line)] bg-[var(--bw-card)] overflow-hidden shadow-sm">
                <div className={`${sec.headerCls} !rounded-none`}>
                  <div className="flex items-center gap-2 text-[13px] font-extrabold">
                    <Icon size={16} />
                    <span>{sec.title}</span>
                  </div>
                  <span className="rounded-full bg-black/20 px-2.5 py-0.5 font-mono text-[11px] font-bold">
                    {sec.badge}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/45 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                      <tr>
                        <th className="px-3.5 py-2.5">Phone Number &amp; Contact</th>
                        <th className="px-3.5 py-2.5">Particular Remarks (Editable)</th>
                        <th className="px-3.5 py-2.5">Status &amp; Follow-Up Condition</th>
                        <th className="px-3.5 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bw-line)]">
                      {sec.rows.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-[12px] text-[var(--bw-muted)]">
                            No follow-ups in this bucket.
                          </td>
                        </tr>
                      ) : (
                        sec.rows.map(renderCallRow)
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VIEW B: MAIN COLD CALLING SHEET */
        <div className="rounded-[20px] border border-[var(--bw-line)] bg-[var(--bw-card)] overflow-hidden shadow-sm">
          <div className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[12.5px] font-extrabold text-[var(--bw-ink)]">
              Cold Calling Master Sheet — Phone Number &amp; Particular Remarks Columns ({filteredRows.length})
            </div>
            <Link
              href="/os/cold-calling/followups"
              className="text-[11.5px] font-bold text-[var(--bw-primary-ink)] no-underline hover:underline"
            >
              View Separate Follow-Up Page ({summary?.followUpCount ?? 0}) →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead className="border-b border-[var(--bw-line)] bg-[var(--bw-soft)]/40 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bw-muted)]">
                <tr>
                  <th className="px-3.5 py-2.5">Phone Number &amp; Contact</th>
                  <th className="px-3.5 py-2.5">Particular Remarks (Editable)</th>
                  <th className="px-3.5 py-2.5">Status &amp; Follow-Up Condition</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bw-line)]">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[12.5px] text-[var(--bw-muted)]">
                      No cold calling numbers match your filter. Add a number above or use Bulk Paste.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(renderCallRow)
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bulk Paste Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-[125] flex items-center justify-center bg-black/55 p-4" onClick={() => setBulkOpen(false)}>
          <div
            className="w-full max-w-[560px] max-h-[90dvh] overflow-y-auto rounded-[22px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 font-display text-[17px] font-bold text-[var(--bw-ink)]">Bulk Paste Cold Calling Numbers &amp; Remarks</h3>
              <button type="button" onClick={() => setBulkOpen(false)} className="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-[var(--bw-ink)] cursor-pointer">
                <X size={14} />
              </button>
            </div>
            <p className="m-0 text-[12px] text-[var(--bw-muted)]">
              One entry per line in format: <code>Phone | Name | Remarks</code> (comma or tab also supported).
            </p>
            <input
              value={bulkListName}
              onChange={(e) => setBulkListName(e.target.value)}
              placeholder="List / Campaign Name"
              className={inputCls}
            />
            <textarea
              rows={7}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'+971 50 111 2233 | Ahmed Saleh | Interested in Dubai Hills villa\n+971 55 999 4411 | Priya Nair | Wants buyout from 5.6% variable rate'}
              className="w-full rounded-[12px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-3 font-mono text-[12px] text-[var(--bw-ink)]"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setBulkOpen(false)} className="btn outline sm cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={busy} onClick={() => void runBulkAdd()} className="bw-btn bw-btn-primary text-xs cursor-pointer">
                Import Numbers
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Follow-Up Modal */}
      {schedulingRow && (
        <div className="fixed inset-0 z-[125] flex items-center justify-center bg-black/55 p-4" onClick={() => setSchedulingRow(null)}>
          <form
            onSubmit={saveFollowUp}
            className="w-full max-w-[480px] max-h-[90dvh] overflow-y-auto rounded-[22px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#8a6518]">Send to Separate Follow-Up Page</div>
                <h3 className="m-0 font-display text-[17px] font-bold text-[var(--bw-ink)]">
                  {schedulingRow.contactName} · {schedulingRow.phoneNumber}
                </h3>
              </div>
              <button type="button" onClick={() => setSchedulingRow(null)} className="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-[var(--bw-ink)] cursor-pointer">
                <X size={14} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Follow-Up Date</span>
                <input type="date" required value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Time</span>
                <input type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className={inputCls} />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Highlighted Follow-Up Condition</span>
              <input value={schedCond} onChange={(e) => setSchedCond(e.target.value)} placeholder="e.g. Callback after 4 PM — send 3-bank quote" className={inputCls} />
            </label>
            <label className="block space-y-1">
              <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Follow-Up Notes</span>
              <textarea
                rows={3}
                value={schedNotes}
                onChange={(e) => setSchedNotes(e.target.value)}
                className="w-full rounded-[10px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-2.5 text-[12px] text-[var(--bw-ink)]"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setSchedulingRow(null)} className="btn outline sm cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="bw-btn bw-btn-primary text-xs cursor-pointer">Save Follow-Up</button>
            </div>
          </form>
        </div>
      )}

      {/* Convert Cold Call -> Permanent Ref # Lead Modal */}
      {convertingRow && (
        <div className="fixed inset-0 z-[125] flex items-center justify-center bg-black/55 p-4" onClick={() => setConvertingRow(null)}>
          <form
            onSubmit={runConvertToLead}
            className="w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-[22px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#047857]">
                  Generate Permanent Lead Ref # (BW-REF)
                </div>
                <h3 className="m-0 font-display text-[17px] font-bold text-[var(--bw-ink)]">
                  Convert Cold Call ({convertingRow.phoneNumber}) to Lead
                </h3>
              </div>
              <button type="button" onClick={() => setConvertingRow(null)} className="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-[var(--bw-ink)] cursor-pointer">
                <X size={14} />
              </button>
            </div>
            <p className="m-0 text-[12px] text-[var(--bw-muted)]">
              Creates a Lead on the Leads page with a <b>Permanent Reference Number</b> that carries automatically into Enquiry and Case Login.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Client Full Name *</span>
                <input required value={convName} onChange={(e) => setConvName(e.target.value)} placeholder="Full legal name" className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Email (Optional)</span>
                <input type="email" value={convEmail} onChange={(e) => setConvEmail(e.target.value)} placeholder="client@company.ae" className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Community / Area</span>
                <input placeholder="e.g. Dubai Hills Estate" value={convCommunity} onChange={(e) => setConvCommunity(e.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Property Value (AED)</span>
                <input type="number" placeholder="Leave blank if not known" value={convPrice} onChange={(e) => setConvPrice(e.target.value)} className={`${inputCls} font-mono-num`} />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Monthly Income (AED)</span>
                <input type="number" placeholder="Leave blank if not known" value={convIncome} onChange={(e) => setConvIncome(e.target.value)} className={`${inputCls} font-mono-num`} />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="block text-[11px] font-bold text-[var(--bw-muted)]">Lead Details / Remarks Carried Over</span>
              <textarea
                rows={2}
                value={convNotes}
                onChange={(e) => setConvNotes(e.target.value)}
                className="w-full rounded-[10px] border border-[var(--bw-line-strong)] bg-[var(--bw-card)] p-2.5 text-[12px] text-[var(--bw-ink)]"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConvertingRow(null)} className="btn outline sm cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="bw-btn bw-btn-primary text-xs cursor-pointer">
                <UserPlus size={13} /> Create Lead &amp; Permanent Ref #
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
