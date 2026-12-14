'use client';

import { ErrorState, LoadingState } from '@/components/ui/States';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CalendarClock,
  CheckCircle2,
  Download,
  FileLock2,
  FileText,
  LayoutGrid,
  Mail,
  MapPin,
  MessageSquarePlus,
  Paperclip,
  Plus,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';
import { SovereignWelcomeBanner } from '@/components/os/SovereignWelcomeBanner';
import { fmtAed, GlossyBlackCard, MetricTile, ShineLink, StaffAvatar, StatusPill, WalletLoanCard } from '@/components/os/UiKit';
import { AttachmentChips, AttachmentPicker } from '@/components/os/AttachmentPicker';
import { TaskFollowUpDrawer, type FollowUpTaskItem } from '@/components/os/TaskFollowUpDrawer';
import { uploadFilesToScope } from '@/lib/workspace/attachments-types';
import { invalidateApiCache, useInstantApi } from '@/lib/client-cache';
import { canAssignTaskToOthers } from '@/lib/tasks/unified';
import { EIBOR_SNAPSHOT } from '@/lib/domain/banks';

const EMPTY_DASHBOARD = {
  todayDubai: '',
  visibilityScope: 'CREATOR_ONLY' as 'OWNER_ALL_COMPANY' | 'CREATOR_ONLY',
  leadVisibilityScope: 'CREATOR_ONLY' as 'OWNER_ALL_COMPANY' | 'MANAGER_ALL_LEADS' | 'CREATOR_ONLY',
  kpis: {
    loanBookAed: 0,
    expectedDsaAed: 0,
    todayEnquiriesCount: 0,
    todayNewLeadsCount: 0,
    todayQualifiedEnquiriesCount: 0,
    todayCaseLoginsCount: 0,
    totalCaseLoginsCount: 0,
    activatedPortalsCount: 0,
    totalLeadsCount: 0,
    ongoingLeadsCount: 0,
    cancelledLostLeadsCount: 0,
    activeCasesCount: 0,
    checkedInCount: 0,
    totalStaffCount: 9,
    eibor3m: EIBOR_SNAPSHOT.latest.threeMonth,
  },
  lifecycleSummary: {
    totalLeads: 0,
    todayLeads: 0,
    totalEnquiries: 0,
    todayEnquiries: 0,
    totalClientsLogins: 0,
    todayClientsLogins: 0,
    caseLoginsLoanVolumeAed: 0,
    activatedPortalsCount: 0,
  },
  ownerBankIntelligence: {
    totalBankMailThreads: 0,
    bankLoginsEmailedCount: 0,
    bankRevertsAwaitingDocsCount: 0,
    pendingAdditionalDocsCount: 0,
    atRiskCount: 0,
    opsUnreadAlertsCount: 0,
    recentBriefings: [] as Array<{
      caseLoginId: string;
      refId: string;
      clientName: string;
      teamManagerName: string;
      operationsManagerName: string;
      loanAmountAed: number;
      bankName: string;
      direction: 'OUTBOUND_TO_BANK' | 'INBOUND_FROM_BANK';
      intent: string;
      urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      sentiment: 'POSITIVE' | 'NEUTRAL' | 'ACTION_REQUIRED' | 'RISK';
      overallHealth: string;
      whoHoldsAction: string;
      requestedDocuments: string[];
      openAdditionalDocs: Array<{ id: string; docName: string; status: string; bankName: string; fileName?: string }>;
      ownerBriefingHeadline: string;
      ownerBriefingSummary: string;
      totalMailMessages: number;
      sentAt: string;
      banksAppliedCount?: number;
      bankLoginsSummary?: Array<{ id: string; bankName: string; status: string }>;
    }>,
  },
  leadStatusMonitor: [] as Array<{
    id: string;
    referenceCode: string;
    contactName: string;
    phoneDisplay: string;
    sourceChannel: string;
    community: string;
    propertyPriceAed: number;
    monthlyIncomeAed: number;
    status: string;
    statusCategory: 'ONGOING' | 'CANCELLED_LOST' | 'NEW_FOLLOWUP';
    statusNotice: string;
    cancellationReason: string;
    followUpCondition: string;
    nextFollowUpDate: string;
    creatorId: string;
    creatorName: string;
    creatorRole: string;
    assignedTo: string;
    assignedToName: string;
    caseLoginRefId: string;
    receivedDateDubai: string;
  }>,
  dayByDayLedger: [] as Array<{
    date: string;
    dayLabel: string;
    isToday: boolean;
    newLeads: number;
    enquiries: number;
    caseLogins: number;
    preApprovals: number;
    valuations: number;
    folSigned: number;
    developerNoc: number;
    disbursed: number;
    commissions: number;
    loggedVolumeAed: number;
  }>,
  ownerCreatorBreakdown: [] as Array<{
    userId: string;
    name: string;
    role: string;
    leadsCount: number;
    enquiriesCount: number;
    caseLoginsCount: number;
    todayLoginsCount: number;
    preApprovalCount: number;
    disbursedCount: number;
    loanVolumeAed: number;
    portalsActivated: number;
  }>,
  criticalAlerts: [] as any[],
  stageCounts: [] as any[],
  myTasks: [] as any[],
  teamTaskSummary: [] as any[],
  assignedClients: [] as any[],
  user: null as any,
};

export default function DashboardPage() {
  const { user, toast } = useOs();
  const { data: liveData, reload, error: loadError, loading: isLoading } = useInstantApi<any>('/api/v1/dashboard/overview');
  const data = liveData ?? EMPTY_DASHBOARD;

  const [ledgerWindow, setLedgerWindow] = useState<'today' | '7d' | '14d'>('7d');
  const [leadFilter, setLeadFilter] = useState<'ALL' | 'ONGOING' | 'CANCELLED_LOST' | 'NEW_FOLLOWUP'>('ALL');
  const [dashCancelLead, setDashCancelLead] = useState<{
    id: string;
    referenceCode: string;
    contactName: string;
    mode: 'Cancelled' | 'Lost';
  } | null>(null);
  const [dashCancelNotice, setDashCancelNotice] = useState('');
  const [dashCancelReason, setDashCancelReason] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<'Critical' | 'High' | 'Normal'>('High');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskDueDate, setTaskDueDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()));
  const [taskFiles, setTaskFiles] = useState<File[]>([]);
  const [taskBusy, setTaskBusy] = useState(false);
  const [activeFollowUpTask, setActiveFollowUpTask] = useState<FollowUpTaskItem | null>(null);
  const [selectedBoardMemberId, setSelectedBoardMemberId] = useState<string | null>(null);

  useEffect(() => {
    if (!taskAssignee && (liveData?.user?.id || user?.id)) {
      setTaskAssignee(liveData?.user?.id || user?.id || '');
    }
  }, [liveData, user, taskAssignee]);

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setTaskBusy(true);
    try {
      const r = await fetch('/api/v1/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskTitle,
          priority: taskPriority,
          dueDate: taskDueDate,
          assignedTo: taskAssignee || user?.id,
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (r.ok) {
        if (taskFiles.length > 0 && out.task?.id) {
          await uploadFilesToScope(taskFiles, 'task', out.task.id).catch(() => null);
        }
        toast(taskFiles.length > 0 ? `Task added with ${taskFiles.length} attachment(s)!` : 'Task added!');
        setTaskTitle('');
        setTaskFiles([]);
        invalidateApiCache('/api/v1/office/board');
        invalidateApiCache('/api/v1/tasks');
        invalidateApiCache('/api/v1/dashboard/overview');
        await reload();
      } else {
        toast(out.error || 'Unable to add task', 'err');
      }
    } finally {
      setTaskBusy(false);
    }
  };

  const toggleDone = async (task: any) => {
    const next = task.status === 'Done' ? 'Todo' : 'Done';
    await fetch(`/api/v1/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    invalidateApiCache('/api/v1/office/board');
    invalidateApiCache('/api/v1/tasks');
    invalidateApiCache('/api/v1/dashboard/overview');
    await reload();
  };

  const updateDashboardLeadStatus = async (
    leadId: string,
    patch: { status: string; statusNotice?: string; cancellationReason?: string },
    okMsg: string,
  ) => {
    const r = await fetch('/api/v1/crm/leads', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: leadId, ...patch }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      toast(out.error || 'Could not update lead status', 'err');
      return false;
    }
    toast(okMsg);
    invalidateApiCache('/api/v1/dashboard/overview');
    await reload();
    return true;
  };

  const submitDashCancelLost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dashCancelLead) return;
    if (dashCancelReason.trim().length < 3) {
      toast('Enter a clear cancellation or lost reason.', 'err');
      return;
    }
    const ok = await updateDashboardLeadStatus(
      dashCancelLead.id,
      {
        status: dashCancelLead.mode,
        statusNotice:
          dashCancelNotice.trim() ||
          `RED ALERT (${dashCancelLead.mode.toUpperCase()} — ${dashCancelLead.referenceCode}): ${dashCancelReason.trim()}`,
        cancellationReason: dashCancelReason.trim(),
      },
      `${dashCancelLead.referenceCode} marked ${dashCancelLead.mode} — RED alert published!`,
    );
    if (ok) {
      setDashCancelLead(null);
      setDashCancelNotice('');
      setDashCancelReason('');
    }
  };

  const leadMonitor: Array<{
    id: string;
    referenceCode: string;
    contactName: string;
    phoneDisplay: string;
    sourceChannel: string;
    community: string;
    propertyPriceAed: number;
    monthlyIncomeAed: number;
    status: string;
    statusCategory: 'ONGOING' | 'CANCELLED_LOST' | 'NEW_FOLLOWUP';
    statusNotice: string;
    cancellationReason: string;
    followUpCondition: string;
    nextFollowUpDate: string;
    creatorId: string;
    creatorName: string;
    creatorRole: string;
    assignedTo: string;
    assignedToName: string;
    caseLoginRefId: string;
    receivedDateDubai: string;
  }> = data.leadStatusMonitor ?? [];

  const ongoingLeads = leadMonitor.filter((l) => l.statusCategory === 'ONGOING');
  const cancelledLostLeads = leadMonitor.filter((l) => l.statusCategory === 'CANCELLED_LOST');
  const visibleMonitorLeads =
    leadFilter === 'ALL' ? leadMonitor : leadMonitor.filter((l) => l.statusCategory === leadFilter);

  const firstName = user?.name?.split(' ')[0];
  const lc = data.lifecycleSummary ?? EMPTY_DASHBOARD.lifecycleSummary;
  const allLedgerRows = data.dayByDayLedger ?? [];
  const visibleLedgerRows =
    ledgerWindow === 'today' ? allLedgerRows.slice(0, 1) : ledgerWindow === '7d' ? allLedgerRows.slice(0, 7) : allLedgerRows;
  const ledgerTotals = visibleLedgerRows.reduce(
    (acc: any, r: any) => ({
      newLeads: acc.newLeads + r.newLeads,
      enquiries: acc.enquiries + r.enquiries,
      caseLogins: acc.caseLogins + r.caseLogins,
      preApprovals: acc.preApprovals + r.preApprovals,
      valuations: acc.valuations + r.valuations,
      folSigned: acc.folSigned + r.folSigned,
      developerNoc: acc.developerNoc + r.developerNoc,
      disbursed: acc.disbursed + r.disbursed,
      commissions: acc.commissions + r.commissions,
      loggedVolumeAed: acc.loggedVolumeAed + r.loggedVolumeAed,
    }),
    { newLeads: 0, enquiries: 0, caseLogins: 0, preApprovals: 0, valuations: 0, folSigned: 0, developerNoc: 0, disbursed: 0, commissions: 0, loggedVolumeAed: 0 },
  );

  return (
    <div className="space-y-6">
      {loadError && !isLoading ? <ErrorState message={loadError} onRetry={() => void reload()} /> : null}
      {isLoading ? <LoadingState /> : null}
      {/* 21st.dev Brand-Matched Sovereign Executive Welcome Hero Card */}
      <SovereignWelcomeBanner
        eyebrow={
          data.leadVisibilityScope === 'OWNER_ALL_COMPANY'
            ? 'Owner Global Command · All Leads & Day-by-Day'
            : data.leadVisibilityScope === 'MANAGER_ALL_LEADS'
              ? 'Main Manager Command · All Team Leads & Alerts'
              : 'Creator Lead Desk · Live Status Monitor'
        }
        roleBadge={user?.designation ?? 'Betterway Dubai'}
        title={user?.isOwner ? 'Executive Mortgage Command' : 'Your Daily Mortgage'}
        accentText={user?.isOwner ? 'Dashboard' : 'Desk'}
        subtitle={
          <>
            {firstName ? `Welcome back, ${firstName}. ` : ''}Live visibility across{' '}
            <strong className="text-white">Ongoing Leads (Highlighted Green)</strong>,{' '}
            <strong className="text-[#fecaca]">Cancelled / Lost Alerts (Highlighted Red + Reason)</strong> &amp;{' '}
            <strong className="text-white">Permanent Ref # Case Logins</strong>.
          </>
        }
        metrics={[]}
        actions={
          <>
            <a
              href="/api/v1/utilities/master-backup-excel"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/18 border border-white/15 px-3.5 py-2 text-xs font-bold text-white no-underline transition"
            >
              <Download size={13} className="text-[#8adbc4]" /> Export Excel
            </a>
            <ShineLink href="/os/coordinator" variant="gold">
              Create Case Login
            </ShineLink>
            <ShineLink href="/os/mortgage-desk" variant="emerald">
              24-Bank &amp; Proposals
            </ShineLink>
            {user?.isOwner && (
              <Link
                href="/os/executive"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#d7b158]/20 hover:bg-[#d7b158]/30 border border-[#d7b158]/50 px-3.5 py-2 text-xs font-bold text-[#ecd9a2] no-underline transition"
              >
                {user.executiveAppTitle || "Warda's Place"} <ArrowRight size={13} />
              </Link>
            )}
          </>
        }
      />

      {/* ================================================================= OWNER LIVE BANK MAIL INTELLIGENCE & CORPORATE PIPELINE BRIEFING */}
      {(() => {
        const bankIntel = data.ownerBankIntelligence ?? EMPTY_DASHBOARD.ownerBankIntelligence;
        if (!bankIntel || (bankIntel.recentBriefings.length === 0 && bankIntel.bankLoginsEmailedCount === 0)) {
          return null;
        }
        return (
          <section data-bw-guide="dash-bank-intel" className="rounded-[22px] border border-[var(--bw-line)] bg-[var(--bw-card)] overflow-hidden shadow-sm" aria-label="Owner Bank Mail Intelligence">
            <div className="bg-[#070e1a] text-white px-5 py-4 border-b border-[#d7b158]/35 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-[#d7b158]/20 border border-[#d7b158]/50 text-[#ecd9a2]">
                  <Mail size={18} />
                </span>
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#ecd9a2]">
                    {user?.isOwner
                      ? 'Owner Live Bank Mail Intelligence · Automatically Analyzed'
                      : 'Live Bank Mail Conversation Analysis · Corporate Pipeline'}
                  </div>
                  <h2 className="m-0 font-display text-[17px] font-extrabold text-white">
                    {bankIntel.bankLoginsEmailedCount} Bank Login{bankIntel.bankLoginsEmailedCount === 1 ? '' : 's'} Emailed ·{' '}
                    {bankIntel.pendingAdditionalDocsCount} Pending Bank Doc Request{bankIntel.pendingAdditionalDocsCount === 1 ? '' : 's'}
                    {bankIntel.atRiskCount > 0 ? ` · ${bankIntel.atRiskCount} At Risk` : ''}
                  </h2>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-bold text-slate-200">
                  Team Manager → Ops (Elton) → Bank Mail → Owners
                </span>
                <Link
                  href="/os/coordinator"
                  className="rounded-full bg-[#d7b158] hover:bg-[#e5c26b] text-[#070e1a] px-3.5 py-1.5 text-[11px] font-extrabold no-underline inline-flex items-center gap-1 transition"
                >
                  Open Operations &amp; Mail Desk <ArrowRight size={12} />
                </Link>
              </div>
            </div>

            <div className="p-4 sm:p-5 grid gap-3 md:grid-cols-2">
              {bankIntel.recentBriefings.map((b: (typeof EMPTY_DASHBOARD.ownerBankIntelligence.recentBriefings)[number]) => {
                const isRisk = b.overallHealth === 'AT_RISK' || b.sentiment === 'RISK';
                const isDocsNeeded = b.overallHealth === 'DOCS_PENDING' || b.openAdditionalDocs.length > 0;
                return (
                  <div
                    key={b.caseLoginId}
                    className={`rounded-2xl border p-4 space-y-2.5 text-xs ${
                      isRisk
                        ? 'border-red-400/70 bg-red-50/60 dark:bg-red-950/20'
                        : isDocsNeeded
                          ? 'border-[#d7b158] bg-[#faf5e8]/65 dark:bg-amber-950/20'
                          : 'border-[var(--bw-line-strong)] bg-[var(--bw-soft)]/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#070e1a] text-[#ecd9a2] px-2.5 py-0.5 font-mono text-[10.5px] font-extrabold">
                            {b.refId}
                          </span>
                          <span className="font-extrabold text-[13.5px] text-[var(--bw-ink)]">{b.clientName}</span>
                          <StatusPill
                            label={b.bankName}
                            tone={isRisk ? 'alert' : isDocsNeeded ? 'gold' : 'emerald'}
                          />
                        </div>
                        <div className="text-[11px] text-[var(--bw-muted)]">
                          TM: <strong>{b.teamManagerName}</strong> → Ops: <strong>{b.operationsManagerName}</strong> ·{' '}
                          <span className="font-mono-num font-bold text-[var(--bw-ink)]">{fmtAed(b.loanAmountAed, true)}</span> ·{' '}
                          {b.totalMailMessages} mail{b.totalMailMessages === 1 ? '' : 's'}
                        </div>
                      </div>
                      <Link
                        href={`/os/coordinator?caseId=${encodeURIComponent(b.caseLoginId)}&tab=bank_mail`}
                        className="rounded-full bg-[#042c22] hover:bg-[#0b5c48] text-white px-3 py-1.5 text-[10.5px] font-bold no-underline inline-flex items-center gap-1 shrink-0 transition"
                      >
                        Open Mail Thread <ArrowRight size={11} />
                      </Link>
                    </div>

                    <div className="font-bold text-[var(--bw-ink)]">{b.ownerBriefingHeadline}</div>
                    <p className="text-[11.5px] text-[var(--bw-body)] leading-relaxed m-0">{b.ownerBriefingSummary}</p>

                    {(b.bankLoginsSummary?.length ?? 0) > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {b.bankLoginsSummary!.map((bl) => {
                          const tone =
                            bl.status === 'Declined'
                              ? 'alert'
                              : ['Pre-Approved', 'Valuation', 'FOL Issued', 'Disbursed'].includes(bl.status)
                                ? 'emerald'
                                : bl.status === 'Bank Revert — Docs Requested'
                                  ? 'gold'
                                  : 'navy';
                          return <StatusPill key={bl.id} label={`${bl.bankName}: ${bl.status}`} tone={tone} />;
                        })}
                      </div>
                    )}

                    {b.openAdditionalDocs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10.5px] font-extrabold text-red-700 dark:text-red-300">Bank Requested Docs:</span>
                        {b.openAdditionalDocs.map((d) => (
                          <span
                            key={d.id}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              d.status === 'UPLOADED_BY_TM'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-white text-red-700 border-red-300'
                            }`}
                          >
                            {(b.bankLoginsSummary?.length ?? 0) > 1 && d.bankName ? `[${d.bankName}] ` : ''}
                            {d.docName} · {d.status === 'UPLOADED_BY_TM' ? 'Uploaded (Ready for Ops)' : 'Pending TM'}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--bw-line)] text-[10.5px] text-[var(--bw-muted)]">
                      <span>
                        Next Action: <strong className="text-[var(--bw-ink)]">{b.whoHoldsAction}</strong>
                      </span>
                      <span className="font-mono-num">
                        Urgency: <strong className={b.urgency === 'CRITICAL' || b.urgency === 'HIGH' ? 'text-red-600' : 'text-[var(--bw-ink)]'}>{b.urgency}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* ================================================================= LIVE LEAD STATUS MONITOR (CREATOR · MAIN MANAGER · OWNER) */}
      <section data-bw-guide="dash-lead-monitor" className="space-y-4" aria-label="Live Lead Status Monitor">
        {/* SHINING RED ALERT BANNER FOR CANCELLED / LOST LEADS WITH NOTICE & REASON */}
        {cancelledLostLeads.length > 0 && (
          <div className="bw-shine-red p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <AlertTriangle size={20} className="shrink-0 text-[#fecaca]" />
                <div>
                  <div className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-[#fecaca]">
                    Red Alert Notice · Cancelled &amp; Lost Leads ({cancelledLostLeads.length})
                  </div>
                  <h2 className="m-0 font-display text-[17px] font-extrabold text-white">
                    Immediate Visibility for Creator, Main Manager &amp; Owner
                  </h2>
                </div>
              </div>
              <Link
                href="/os/crm"
                className="rounded-full bg-white/18 hover:bg-white/28 border border-white/30 px-3.5 py-1.5 text-[11.5px] font-bold text-white no-underline transition"
              >
                Inspect in Leads Page →
              </Link>
            </div>

            <div className="grid gap-2.5 md:grid-cols-2">
              {cancelledLostLeads.map((l) => (
                <div
                  key={l.id}
                  className="rounded-2xl border border-white/25 bg-black/25 p-3.5 text-white space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-white/20 px-2 py-0.5 font-mono text-[10.5px] font-extrabold">
                        {l.referenceCode}
                      </span>
                      <span className="font-extrabold text-[13.5px]">{l.contactName}</span>
                      <span className="rounded-full bg-[#fecaca] text-[#7f1d1d] px-2 py-0.5 text-[10px] font-extrabold uppercase">
                        {l.status}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void updateDashboardLeadStatus(
                          l.id,
                          {
                            status: 'Ongoing',
                            statusNotice: `Lead ${l.referenceCode} reopened and active in process.`,
                            cancellationReason: '',
                          },
                          `${l.referenceCode} reopened as Ongoing (Green)!`,
                        )
                      }
                      className="rounded-full bg-white text-[#7f1d1d] hover:bg-[#ecfdf5] hover:text-[#047857] px-2.5 py-1 text-[10.5px] font-extrabold border-0 cursor-pointer transition"
                    >
                      Reopen Ongoing
                    </button>
                  </div>
                  <div className="text-[11.5px] font-bold text-[#fee2e2]">
                    Notice: {l.statusNotice || `${l.status.toUpperCase()} — Attention required`}
                  </div>
                  <div className="text-[11.5px] text-white/90">
                    <b>Reason:</b> {l.cancellationReason || 'No reason recorded yet.'}
                  </div>
                  <div className="text-[10.5px] text-[#fecaca]/90 flex flex-wrap items-center gap-2 pt-0.5">
                    <span>Creator: <b>{l.creatorName}</b></span>
                    <span>·</span>
                    <span>Assigned: <b>{l.assignedToName}</b></span>
                    <span>·</span>
                    <span>{l.sourceChannel} · {l.community} · {fmtAed(l.propertyPriceAed, true)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* GLOSSING GREEN ONGOING & FULL STATUS MONITOR CARD */}
        <div className="rounded-[22px] border border-[var(--bw-line)] bg-[var(--bw-card)] overflow-hidden shadow-sm">
          <div className="bw-shine-green !rounded-none px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={22} className="shrink-0 text-[#bbf7d0]" />
              <div>
                <div className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-[#d1fae5]">
                  Live Lead Status Monitor ·{' '}
                  {data.leadVisibilityScope === 'OWNER_ALL_COMPANY'
                    ? 'Owner View (All Company Leads)'
                    : data.leadVisibilityScope === 'MANAGER_ALL_LEADS'
                      ? 'Main Manager View (All Team Leads)'
                      : 'Creator View (Your Created & Assigned Leads)'}
                </div>
                <h2 className="m-0 font-display text-[18px] font-extrabold text-white">
                  {ongoingLeads.length} In Process / Ongoing (Highlighted Green) · {cancelledLostLeads.length} Cancelled / Lost Alert
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', `All (${leadMonitor.length})`],
                  ['ONGOING', `Ongoing Green (${ongoingLeads.length})`],
                  ['CANCELLED_LOST', `Cancelled / Lost Red (${cancelledLostLeads.length})`],
                  ['NEW_FOLLOWUP', `New (${leadMonitor.filter((l) => l.statusCategory === 'NEW_FOLLOWUP').length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLeadFilter(k)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-extrabold border transition cursor-pointer ${
                    leadFilter === k
                      ? 'bg-white text-[#042c22] border-white shadow-sm'
                      : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 sm:p-5 grid gap-3 md:grid-cols-2">
            {visibleMonitorLeads.length === 0 ? (
              <div className="md:col-span-2 py-8 text-center text-xs text-[var(--bw-muted)]">
                No leads in this status filter. Add a lead in <Link href="/os/crm" className="font-bold text-[var(--bw-primary)]">Leads &amp; Permanent Ref #</Link> or <Link href="/os/cold-calling" className="font-bold text-[var(--bw-primary)]">Cold Calling</Link>.
              </div>
            ) : (
              visibleMonitorLeads.map((l) => {
                const isRed = l.statusCategory === 'CANCELLED_LOST';
                const isGreen = l.statusCategory === 'ONGOING';
                return (
                  <div
                    key={l.id}
                    className={`rounded-2xl border p-4 space-y-2.5 text-xs transition ${
                      isRed
                        ? 'bw-row-alert-red border-red-400/65'
                        : isGreen
                          ? 'bw-row-ongoing border-emerald-500/50'
                          : 'bw-row-followup border-amber-400/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#042c22] text-[#ecd9a2] px-2.5 py-0.5 font-mono text-[10.5px] font-extrabold">
                            {l.referenceCode}
                          </span>
                          <span className="font-extrabold text-[14px] text-[var(--bw-ink)]">{l.contactName}</span>
                          <StatusPill
                            label={l.status}
                            tone={isRed ? 'alert' : isGreen ? 'ongoing' : 'followup'}
                            shine={isRed || isGreen}
                          />
                        </div>
                        <div className="text-[11px] text-[var(--bw-muted)]">
                          {l.sourceChannel} · {l.community} · <b className="font-mono-num text-[var(--bw-ink)]">{fmtAed(l.propertyPriceAed, true)}</b>
                        </div>
                        <div className="text-[11px] text-[var(--bw-muted)]">
                          Creator: <b className="text-[var(--bw-ink)]">{l.creatorName}</b> → Assigned: <b className="text-[var(--bw-ink)]">{l.assignedToName}</b>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isRed ? (
                          <>
                            <Link
                              href={`/os/mortgage-desk?tab=matcher&ref=${encodeURIComponent(l.referenceCode)}&name=${encodeURIComponent(l.contactName)}&price=${l.propertyPriceAed}&income=${l.monthlyIncomeAed}`}
                              className="rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-card)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--bw-ink)] no-underline hover:border-[var(--bw-primary)]"
                            >
                              Enquiry (Ref #)
                            </Link>
                            <Link
                              href={`/os/coordinator?create=1&ref=${encodeURIComponent(l.referenceCode)}&leadId=${encodeURIComponent(l.id)}&name=${encodeURIComponent(l.contactName)}&community=${encodeURIComponent(l.community)}&price=${l.propertyPriceAed}&income=${l.monthlyIncomeAed}&channel=${encodeURIComponent(l.sourceChannel)}`}
                              className="rounded-full bg-[#047857] hover:bg-[#065f46] px-2.5 py-1 text-[10.5px] font-bold text-white no-underline"
                            >
                              Case Login →
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                setDashCancelLead({ id: l.id, referenceCode: l.referenceCode, contactName: l.contactName, mode: 'Cancelled' });
                                setDashCancelNotice('');
                                setDashCancelReason('');
                              }}
                              className="rounded-full border border-red-400/60 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white px-2 py-1 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle size={11} /> Cancel/Lost
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void updateDashboardLeadStatus(
                                l.id,
                                { status: 'Ongoing', statusNotice: `Lead ${l.referenceCode} back in process.`, cancellationReason: '' },
                                `${l.referenceCode} reopened as Ongoing (Green)!`,
                              )
                            }
                            className="rounded-full bg-[#047857] px-2.5 py-1 text-[10.5px] font-bold text-white border-0 cursor-pointer"
                          >
                            Reopen Ongoing
                          </button>
                        )}
                      </div>
                    </div>

                    {isRed ? (
                      <div className="rounded-xl border border-red-500/50 bg-red-600/12 px-3 py-2 text-[11px] text-red-900 dark:text-red-200 space-y-0.5">
                        <div className="font-extrabold text-red-700 dark:text-red-300">
                          {l.statusNotice || `RED ALERT: ${l.status.toUpperCase()}`}
                        </div>
                        {l.cancellationReason && <div><b>Reason:</b> {l.cancellationReason}</div>}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-600/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                        <span>{l.statusNotice || `In Process — permanent Ref # ${l.referenceCode}`}</span>
                        {l.followUpCondition && (
                          <span className="rounded-full bg-[var(--bw-card)] px-2 py-0.5 text-[10px] font-bold text-[var(--bw-ink)] border border-[var(--bw-line)]">
                            {l.followUpCondition}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Dashboard Cancel / Lost Alert Modal */}
      {dashCancelLead && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center bg-black/55 p-4"
          onClick={() => setDashCancelLead(null)}
        >
          <form
            onSubmit={submitDashCancelLost}
            className="w-full max-w-[460px] max-h-[90dvh] overflow-y-auto rounded-[22px] border border-red-400/60 bg-[var(--bw-card)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-red-600">
                  Red Alert · {dashCancelLead.referenceCode}
                </div>
                <h3 className="m-0 font-display text-[17px] font-bold text-[var(--bw-ink)]">
                  Mark {dashCancelLead.contactName} as Cancelled / Lost
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDashCancelLead(null)}
                className="grid size-8 place-items-center rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-[var(--bw-ink)] cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <div className="flex gap-2">
              {(['Cancelled', 'Lost'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDashCancelLead({ ...dashCancelLead, mode: m })}
                  className={`flex-1 h-9 rounded-xl font-bold text-xs border cursor-pointer ${
                    dashCancelLead.mode === m
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-[var(--bw-soft)] text-[var(--bw-ink)] border-[var(--bw-line-strong)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <input
              value={dashCancelNotice}
              onChange={(e) => setDashCancelNotice(e.target.value)}
              placeholder="Alert Notice headline (optional)"
              className="w-full h-9 px-3 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-card)] text-xs"
            />
            <textarea
              required
              rows={3}
              value={dashCancelReason}
              onChange={(e) => setDashCancelReason(e.target.value)}
              placeholder="Required reason for Cancelled / Lost status (shown in red alert to Owner, Manager & Creator)…"
              className="w-full p-2.5 rounded-xl border border-red-400/70 bg-[var(--bw-card)] text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDashCancelLead(null)} className="btn outline sm cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-full border-0 bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer">
                Confirm &amp; Highlight Red
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4-Column Sovereign Institutional KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5" aria-label="Key mortgage numbers">
        <MetricTile
          label="Active Loan Book"
          value={fmtAed(data.kpis.loanBookAed, true)}
          hint={`${data.kpis.activeCasesCount} active client files`}
          tone="navy"
        />
        <MetricTile
          label="Expected Bank DSA"
          value={fmtAed(data.kpis.expectedDsaAed, true)}
          hint="Corporate bank payouts"
          tone="emerald"
        />
        <MetricTile
          label="Today's Case Logins"
          value={data.kpis.todayCaseLoginsCount ?? lc.todayClientsLogins}
          hint={`${data.kpis.todayNewLeadsCount ?? data.kpis.todayEnquiriesCount} new leads today`}
          tone="gold"
        />
        <MetricTile
          label="3M CBUAE EIBOR"
          value={`${Number(data.kpis.eibor3m || EIBOR_SNAPSHOT.latest.threeMonth).toFixed(3)}%`}
          hint={data.kpis.eiborAsOfDate ? `CBUAE Fixing · ${data.kpis.eiborAsOfDate}` : 'Live UAE benchmark'}
        />
      </section>

      {/* OWNER & EXECUTIVE DAY-BY-DAY STRUCTURED OPERATIONS MATRIX */}
      <section className="bw-card overflow-hidden" aria-label="Day-by-day mortgage operations ledger">
        <div className="px-5 py-4 bg-[linear-gradient(166deg,rgba(255,255,255,0.10),transparent_46%),linear-gradient(135deg,#042c22_0%,#074637_50%,#0b5c48_100%)] text-white border-b border-[#d7b158]/35 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ecd9a2]">
              {user?.isOwner ? 'Owner Day-by-Day Executive Ledger (All Company)' : 'My Day-by-Day Activity Ledger (Creator Scope)'}
            </div>
            <h2 className="font-display text-base font-extrabold text-white mt-0.5">
              Exact Day-by-Day Leads, Enquiries, Case Logins &amp; Stage Progression
            </h2>
          </div>
          <div className="inline-flex rounded-full bg-white/10 p-0.5 border border-white/15 text-[11px] font-bold">
            {(
              [
                ['today', 'Today'],
                ['7d', 'Last 7 Days'],
                ['14d', 'Last 14 Days'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setLedgerWindow(k)}
                className={`px-3 py-1 rounded-full cursor-pointer transition ${
                  ledgerWindow === k ? 'bg-[#d7b158] text-[#042c22]' : 'text-emerald-50 hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-xs">
            <thead>
              <tr className="bg-[var(--bw-soft)] text-[10px] uppercase tracking-wider text-[var(--bw-muted)] border-b border-[var(--bw-line)]">
                <th className="py-2.5 px-4 text-start font-bold">Dubai Date (GST)</th>
                <th className="py-2.5 px-3 text-center font-bold">1. New Leads</th>
                <th className="py-2.5 px-3 text-center font-bold">2. Enquiries</th>
                <th className="py-2.5 px-3 text-center font-bold text-[var(--bw-primary)]">3. Case Logins</th>
                <th className="py-2.5 px-3 text-center font-bold">Pre-Approval</th>
                <th className="py-2.5 px-3 text-center font-bold">Valuation</th>
                <th className="py-2.5 px-3 text-center font-bold">FOL</th>
                <th className="py-2.5 px-3 text-center font-bold">Dev NOC</th>
                <th className="py-2.5 px-3 text-center font-bold">Disbursed</th>
                <th className="py-2.5 px-3 text-center font-bold">Commission</th>
                <th className="py-2.5 px-4 text-end font-bold">Logged Volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--bw-line)] font-mono-num">
              {visibleLedgerRows.map((row: any) => (
                <tr key={row.date} className={row.isToday ? 'bg-[#faf5e8]/75 dark:bg-[var(--bw-gold-tint)] font-bold' : 'hover:bg-[var(--bw-soft)]/70'}>
                  <td className="py-2.5 px-4 font-sans">
                    <span className="font-bold text-[var(--bw-ink)]">{row.dayLabel}</span>{' '}
                    <span className="text-[10.5px] font-mono-num text-[var(--bw-muted)]">({row.date})</span>
                    {row.isToday && (
                      <span className="ms-2 px-2 py-0.5 rounded-full bg-[#063d30] text-[#ecd9a2] text-[9px] font-extrabold uppercase">
                        Today
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-center">{row.newLeads}</td>
                  <td className="py-2.5 px-3 text-center text-[var(--bw-gold-deep)] dark:text-[var(--bw-gold)] font-bold">{row.enquiries}</td>
                  <td className="py-2.5 px-3 text-center text-[var(--bw-primary)] font-extrabold">{row.caseLogins}</td>
                  <td className="py-2.5 px-3 text-center">{row.preApprovals}</td>
                  <td className="py-2.5 px-3 text-center">{row.valuations}</td>
                  <td className="py-2.5 px-3 text-center">{row.folSigned}</td>
                  <td className="py-2.5 px-3 text-center">{row.developerNoc}</td>
                  <td className="py-2.5 px-3 text-center text-[var(--bw-primary)] font-bold">{row.disbursed}</td>
                  <td className="py-2.5 px-3 text-center">{row.commissions}</td>
                  <td className="py-2.5 px-4 text-end font-bold text-[var(--bw-ink)]">{fmtAed(row.loggedVolumeAed, true)}</td>
                </tr>
              ))}
              <tr className="bg-[var(--bw-panel)] text-white font-bold">
                <td className="py-2.5 px-4 font-sans text-[#ecd9a2]">Window Total ({visibleLedgerRows.length} day{visibleLedgerRows.length === 1 ? '' : 's'})</td>
                <td className="py-2.5 px-3 text-center">{ledgerTotals.newLeads}</td>
                <td className="py-2.5 px-3 text-center text-[#ecd9a2]">{ledgerTotals.enquiries}</td>
                <td className="py-2.5 px-3 text-center text-[#8adbc4]">{ledgerTotals.caseLogins}</td>
                <td className="py-2.5 px-3 text-center">{ledgerTotals.preApprovals}</td>
                <td className="py-2.5 px-3 text-center">{ledgerTotals.valuations}</td>
                <td className="py-2.5 px-3 text-center">{ledgerTotals.folSigned}</td>
                <td className="py-2.5 px-3 text-center">{ledgerTotals.developerNoc}</td>
                <td className="py-2.5 px-3 text-center text-[#8adbc4]">{ledgerTotals.disbursed}</td>
                <td className="py-2.5 px-3 text-center">{ledgerTotals.commissions}</td>
                <td className="py-2.5 px-4 text-end text-[#ecd9a2]">{fmtAed(ledgerTotals.loggedVolumeAed, true)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* OWNER-ONLY CREATOR ATTRIBUTION MATRIX (Every Staff Member's Isolated Portfolio) */}
      {user?.isOwner && (data.ownerCreatorBreakdown?.length ?? 0) > 0 && (
        <section className="bw-card overflow-hidden" aria-label="Owner staff creator breakdown">
          <div className="px-5 py-3.5 border-b border-[var(--bw-line)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bw-soft)]">
            <div>
              <h2 className="font-display text-sm font-extrabold text-[var(--bw-ink)]">
                Owner Desk: Staff-by-Staff Leads, Enquiries &amp; Client Case Logins
              </h2>
              <p className="text-[11px] text-[var(--bw-muted)]">
                Each Sales Advisor &amp; Coordinator sees only their own Clients/Logins; Owners (Warda &amp; Shabib) monitor every creator in real time.
              </p>
            </div>
            <Link href="/os/coordinator" className="text-xs font-extrabold text-[var(--bw-primary)] hover:underline inline-flex items-center gap-1">
              Inspect All Logins <ArrowRight size={13} />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-xs">
              <thead>
                <tr className="border-b border-[var(--bw-line)] text-[10px] uppercase tracking-wider text-[var(--bw-muted)]">
                  <th className="py-2.5 px-4 text-start font-bold">Creator / Advisor</th>
                  <th className="py-2.5 px-3 text-center font-bold">Leads</th>
                  <th className="py-2.5 px-3 text-center font-bold">Enquiries</th>
                  <th className="py-2.5 px-3 text-center font-bold">Client Case Logins</th>
                  <th className="py-2.5 px-3 text-center font-bold">Today Logins</th>
                  <th className="py-2.5 px-3 text-center font-bold">Pre-Approvals</th>
                  <th className="py-2.5 px-3 text-center font-bold">Disbursed</th>
                  <th className="py-2.5 px-3 text-center font-bold">Active Portals</th>
                  <th className="py-2.5 px-4 text-end font-bold">Loan Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bw-line)] font-mono-num">
                {data.ownerCreatorBreakdown.map((m: any) => (
                  <tr key={m.userId} className="hover:bg-[var(--bw-soft)]/70">
                    <td className="py-2.5 px-4 font-sans">
                      <div className="font-bold text-[var(--bw-ink)]">{m.name}</div>
                      <div className="text-[10.5px] text-[var(--bw-muted)]">{m.role}</div>
                    </td>
                    <td className="py-2.5 px-3 text-center">{m.leadsCount}</td>
                    <td className="py-2.5 px-3 text-center">{m.enquiriesCount}</td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-[var(--bw-primary)]">{m.caseLoginsCount}</td>
                    <td className="py-2.5 px-3 text-center">{m.todayLoginsCount}</td>
                    <td className="py-2.5 px-3 text-center">{m.preApprovalCount}</td>
                    <td className="py-2.5 px-3 text-center">{m.disbursedCount}</td>
                    <td className="py-2.5 px-3 text-center">{m.portalsActivated}</td>
                    <td className="py-2.5 px-4 text-end font-bold text-[var(--bw-ink)]">{fmtAed(m.loanVolumeAed, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Collapsible Needs Attention Disclosure */}
      {data.criticalAlerts?.length > 0 && (
        <details className="bw-disclosure" open>
          <summary>
            <span>Needs Attention Right Now</span>
            <span className="ms-auto px-2.5 py-0.5 rounded-full bg-[var(--bw-danger-tint)] text-[var(--bw-danger)] border border-[var(--bw-danger-line)] text-xs font-extrabold">
              {data.criticalAlerts.length}
            </span>
          </summary>
          <div className="grid md:grid-cols-2 border-t border-[var(--bw-line)] divide-y md:divide-y-0 md:divide-x divide-[var(--bw-line)]">
            {data.criticalAlerts.slice(0, 6).map((a: any) => (
              <div key={a.id} className="flex items-start gap-3 px-5 py-3.5 hover:bg-[var(--bw-hover)] text-xs">
                <AlertTriangle size={16} className="text-[var(--bw-danger)] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[var(--bw-ink)]">{a.title}</div>
                  <div className="text-[var(--bw-muted)] mt-0.5">{a.body}</div>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* 3-Column Overview: Sovereign Midnight Navy Portfolio + 12-Step Pipeline + Sovereign Loan Card */}
      <section className="grid lg:grid-cols-12 gap-5 items-start" aria-label="Mortgage wallet overview">
        <GlossyBlackCard className="lg:col-span-4 p-6 space-y-5" accent="gold">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold text-white">Mortgage Portfolio Summary</h2>
            <img src="/brand/betterway-icon.svg" alt="" aria-hidden className="size-8 object-contain" />
          </div>
          <dl className="divide-y divide-white/10">
            <div className="pb-4">
              <dt className="text-xs text-slate-400">Total Active Financed Volume</dt>
              <dd className="font-display text-3xl font-extrabold font-mono-num tracking-[-0.03em] text-white mt-1">
                {fmtAed(data.kpis.loanBookAed, true)}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-2 text-xs">
              <dt className="text-slate-300">Expected Bank DSA</dt>
              <dd className="font-display text-base font-extrabold font-mono-num text-[var(--bw-primary-bright)]">
                {fmtAed(data.kpis.expectedDsaAed, true)}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-2 text-xs">
              <dt className="text-slate-300">Active Mortgage Cases</dt>
              <dd className="font-display text-base font-extrabold font-mono-num text-white">{data.kpis.activeCasesCount}</dd>
            </div>
            <div className="pt-3 flex items-center justify-between gap-2 text-xs">
              <dt className="text-slate-300">Team Checked In Today</dt>
              <dd className="font-display text-base font-extrabold font-mono-num text-[var(--bw-gold-soft)]">
                {data.kpis.checkedInCount ?? 0} / {data.kpis.totalStaffCount ?? 9}
              </dd>
            </div>
          </dl>
        </GlossyBlackCard>

        <div className="lg:col-span-4 bw-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--bw-line)] flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-extrabold text-[var(--bw-ink)]">12-Step Mortgage Pipeline</h2>
              <p className="text-[11px] text-[var(--bw-muted)]">From 01 Enquiry to 12 Client Care</p>
            </div>
            <Link href="/os/pipeline" className="text-xs font-extrabold text-[var(--bw-primary)] hover:underline inline-flex items-center gap-1">
              Open <ArrowRight size={13} />
            </Link>
          </div>
          <div className="p-4 grid grid-cols-2 gap-2 max-h-[300px] overflow-y-auto">
            {(data.stageCounts ?? []).map((s: any) => (
              <Link
                key={s.code}
                href="/os/pipeline"
                className="p-3 rounded-xl bg-[var(--bw-soft)] hover:bg-[var(--bw-panel)] hover:text-white border border-[var(--bw-line)] hover:border-[var(--bw-primary-mid)]/50 transition group"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[var(--bw-muted)] group-hover:text-slate-300">Step {s.order}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--bw-panel)] group-hover:bg-[var(--bw-primary-mid)] text-[var(--bw-primary-bright)] group-hover:text-[var(--bw-panel)] font-mono-num font-extrabold">
                    {s.count}
                  </span>
                </div>
                <div className="text-xs font-extrabold mt-1 truncate">{s.label}</div>
              </Link>
            ))}
          </div>
        </div>

        <aside className="lg:col-span-4 space-y-4">
          <WalletLoanCard
            label="Bank DSA Commission Wallet"
            amount={fmtAed(data.kpis.expectedDsaAed, true)}
            subLabel="Corporate Bank Payouts · AED 0 Client Broker Fee"
            footerLeft="Betterway Mortgages LLC"
            footerHref={
              user?.isOwner
                ? '/os/executive?tab=commissions'
                : user?.role === 'OFFICE_ADMIN'
                  ? '/os/accounts'
                  : '/os/expenses'
            }
            footerLinkLabel={user?.isOwner || user?.role === 'OFFICE_ADMIN' ? 'Open Ledger' : 'My Expenses'}
          />
          <section className="bw-card p-5 space-y-3">
            <h2 className="font-display text-sm font-extrabold text-[var(--bw-ink)]">Quick Shortcuts</h2>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'New Lead', href: '/os/crm', icon: UserPlus },
                { label: 'Mortgage Desk', href: '/os/mortgage-desk', icon: Calculator },
                { label: 'Client Vault', href: '/os/vault', icon: FileLock2 },
                { label: 'Excel & Forms', href: '/os/utilities', icon: FileText },
                { label: 'Field GPS', href: '/os/field-gps', icon: MapPin },
                { label: 'All Apps', href: '/os', icon: LayoutGrid },
              ].map((s) => {
                const Icon = s.icon;
                return (
                  <Link
                    key={s.href}
                    href={s.href}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bw-soft)] hover:bg-[var(--bw-panel)] text-[var(--bw-ink)] hover:text-[var(--bw-primary-bright)] border border-[var(--bw-line)] hover:border-[var(--bw-primary-mid)]/50 text-xs font-bold transition"
                  >
                    <Icon size={13} /> {s.label}
                  </Link>
                );
              })}
            </div>
          </section>
        </aside>
      </section>

      {/* Tasks Today + Team Task Board */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bw-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-extrabold">
                {selectedBoardMemberId
                  ? `${(data.teamTaskSummary ?? []).find((m: any) => m.userId === selectedBoardMemberId)?.name || 'Staff'}'s Tasks`
                  : `My Tasks Today (${(data.myTasks ?? []).filter((t: any) => t.status !== 'Done').length} open)`}
              </h3>
              <p className="text-[11px] text-[var(--bw-muted)]">Attach documents &amp; click Follow Up on any task for step-by-step tracking.</p>
            </div>
            {selectedBoardMemberId && (
              <button
                type="button"
                onClick={() => setSelectedBoardMemberId(null)}
                className="text-[11px] font-bold text-[var(--bw-primary)] hover:underline cursor-pointer"
              >
                Show My Tasks
              </button>
            )}
          </div>
          <form onSubmit={addTask} className="space-y-2.5">
            <div className="flex flex-wrap gap-2">
              <input
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Write a quick follow-up or bank RM task..."
                className="flex-1 min-w-[180px] h-10 px-3.5 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] text-xs outline-none focus:border-[var(--bw-primary)]"
              />
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as any)}
                className="h-10 px-3 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] text-xs font-semibold"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Normal">Normal</option>
              </select>
              <input
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
                className="h-10 px-2.5 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] text-xs font-mono-num"
                title="Due date"
              />
              {canAssignTaskToOthers(user?.role) && (
                <select
                  value={taskAssignee}
                  onChange={(e) => setTaskAssignee(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] text-xs font-semibold"
                >
                  {(data.teamTaskSummary ?? []).map((m: any) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
              <button type="submit" disabled={taskBusy} className="bw-btn bw-btn-obsidian text-xs">
                <Plus size={14} /> {taskBusy ? 'Saving...' : 'Add'}
              </button>
            </div>
            <AttachmentPicker
              files={taskFiles}
              onChange={setTaskFiles}
              label="Attach files to task (any format)"
              compact
            />
          </form>

          <div className="space-y-2.5 max-h-96 overflow-y-auto pe-1">
            {((selectedBoardMemberId
              ? (data.teamTasks ?? []).filter((t: any) => t.assigned_to === selectedBoardMemberId)
              : data.myTasks) ?? []).length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--bw-muted)]">No tasks assigned yet today.</div>
            ) : (
              ((selectedBoardMemberId
                ? (data.teamTasks ?? []).filter((t: any) => t.assigned_to === selectedBoardMemberId)
                : data.myTasks) ?? []).map((t: any) => {
                const lastFu = Array.isArray(t.followUps) && t.followUps.length > 0 ? t.followUps[0] : null;
                return (
                  <div key={t.id} className="p-3.5 rounded-2xl border border-[var(--bw-line)] bg-[var(--bw-soft)]/70 space-y-2 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <button type="button" onClick={() => void toggleDone(t)} className="flex items-start gap-2.5 text-start cursor-pointer min-w-0 flex-1">
                        <CheckCircle2 size={17} className={`mt-0.5 shrink-0 ${t.status === 'Done' ? 'text-[var(--bw-primary)]' : 'text-[var(--bw-muted)]'}`} />
                        <div className="min-w-0">
                          <div className={t.status === 'Done' ? 'line-through text-[var(--bw-muted)]' : 'font-bold text-[var(--bw-ink)]'}>
                            {t.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10.5px] text-[var(--bw-muted)]">
                            {t.fromName && t.toName && (
                              <span>
                                <strong className="text-[var(--bw-body)]">{t.fromName}</strong> → <strong className="text-[var(--bw-body)]">{t.toName}</strong>
                              </span>
                            )}
                            {t.due_date && <span className="font-mono-num">· Due {t.due_date}</span>}
                            {t.followUpStage && t.followUpStage !== 'New' && (
                              <StatusPill
                                label={t.followUpStage}
                                tone={t.followUpStage === 'Done' ? 'emerald' : t.followUpStage === 'Escalated' ? 'red' : t.followUpStage === 'Waiting Client' ? 'gold' : 'navy'}
                              />
                            )}
                            {t.nextFollowUpDate && t.status !== 'Done' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bw-primary-tint)] text-[var(--bw-primary-ink)] font-bold font-mono-num">
                                <CalendarClock size={10} /> Next: {t.nextFollowUpDate}{t.nextFollowUpTime ? ` ${t.nextFollowUpTime}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <StatusPill label={t.priority} tone={t.priority === 'Critical' ? 'red' : t.priority === 'High' ? 'gold' : 'slate'} />
                        <button
                          type="button"
                          onClick={() => setActiveFollowUpTask(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bw-panel)] hover:bg-[var(--bw-panel)] text-[var(--bw-gold-soft)] text-[11px] font-bold cursor-pointer transition"
                        >
                          <MessageSquarePlus size={12} />
                          Follow Up{t.followUpCount > 0 ? ` (${t.followUpCount})` : ''}
                          {t.attachmentCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 ms-0.5 text-[var(--bw-primary-bright)]">
                              <Paperclip size={10} />{t.attachmentCount}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>

                    {lastFu && (
                      <div className="ps-6 text-[11px] text-[var(--bw-muted)] truncate">
                        <strong className="text-[var(--bw-ink)]">Last ({lastFu.channel}):</strong> {lastFu.outcome} — {lastFu.note}
                      </div>
                    )}

                    {Array.isArray(t.attachments) && t.attachments.length > 0 && (
                      <div className="ps-6">
                        <AttachmentChips attachments={t.attachments} compact />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-6 bw-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold">Team Task Board</h3>
            <span className="text-[11px] text-[var(--bw-muted)]">Click a team member to inspect &amp; follow up</span>
          </div>
          <div className="divide-y divide-[var(--bw-line)]">
            {(data.teamTaskSummary ?? []).map((m: any) => (
              <button
                key={m.userId}
                type="button"
                onClick={() => setSelectedBoardMemberId(selectedBoardMemberId === m.userId ? null : m.userId)}
                className={`w-full py-2.5 px-2 -mx-2 rounded-xl flex items-center justify-between text-xs text-start transition cursor-pointer ${
                  selectedBoardMemberId === m.userId ? 'bg-[var(--bw-primary-tint)] dark:bg-[var(--bw-primary-tint)]' : 'hover:bg-[var(--bw-hover)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <StaffAvatar name={m.name} avatarUrl={m.avatarUrl} initials={m.initials} size="sm" />
                  <div>
                    <div className="font-extrabold text-[var(--bw-ink)]">{m.name}</div>
                    <div className="text-[11px] text-[var(--bw-muted)]">{m.designation}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {m.criticalCount > 0 && <StatusPill label={`${m.criticalCount} Urgent`} tone="red" />}
                  <StatusPill label={`${m.openCount} Open`} tone="blue" />
                  <StatusPill label={`${m.doneCount} Done`} tone="emerald" />
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <TaskFollowUpDrawer
        task={activeFollowUpTask}
        assigneeName={
          activeFollowUpTask
            ? (data.teamTaskSummary ?? []).find((m: any) => m.userId === activeFollowUpTask.assigned_to)?.name || user?.name
            : undefined
        }
        onClose={() => setActiveFollowUpTask(null)}
        onUpdated={async () => {
          invalidateApiCache('/api/v1/office/board');
          invalidateApiCache('/api/v1/tasks');
          invalidateApiCache('/api/v1/dashboard/overview');
          await reload();
        }}
      />

      {/* Assigned Clients Table */}
      <section className="bw-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--bw-line)] flex items-center justify-between">
          <h3 className="font-display text-sm font-extrabold flex items-center gap-2">
            <UserCheck size={16} className="text-[var(--bw-primary)]" /> Assigned Clients &amp; Referrals
          </h3>
          <Link href="/os/crm" className="text-xs font-extrabold text-[var(--bw-primary)] hover:underline">
            Open All Leads →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[680px]">
            <thead>
              <tr className="bg-[var(--bw-soft)] border-b border-[var(--bw-line)] text-[11px] font-bold text-[var(--bw-muted)]">
                <th className="py-3 px-4 text-start">Case Ref</th>
                <th className="py-3 px-4 text-start">Client Name</th>
                <th className="py-3 px-4 text-start">Phone (PDPL)</th>
                <th className="py-3 px-4 text-start">Source / Partner</th>
                <th className="py-3 px-4 text-end">Property Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--bw-line)]">
              {(data.assignedClients ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[var(--bw-muted)]">
                    No assigned clients yet. Log a new enquiry in Leads &amp; Vault.
                  </td>
                </tr>
              ) : (
                data.assignedClients.map((c: any) => (
                  <tr key={c.id} className="hover:bg-[var(--bw-hover)]">
                    <td className="py-3.5 px-4 font-mono-num font-extrabold text-[var(--bw-primary)]">{c.referenceCode}</td>
                    <td className="py-3.5 px-4 font-bold text-[var(--bw-ink)]">{c.contactName}</td>
                    <td className="py-3.5 px-4 font-mono-num text-[var(--bw-body)]">{c.phoneDisplay}</td>
                    <td className="py-3.5 px-4 text-[var(--bw-body)]">{c.sourceChannel} · {c.referrerName}</td>
                    <td className="py-3.5 px-4 text-end font-mono-num font-extrabold text-[var(--bw-ink)]">
                      {fmtAed(c.propertyPriceAed, true)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
