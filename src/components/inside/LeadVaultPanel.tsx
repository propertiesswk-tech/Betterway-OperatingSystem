'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  MessageCircle,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from '@/components/ui/icons';
import { OFFICIAL_ROSTER } from '@/lib/domain/staff';
import { StaffAvatar } from '@/components/os/UiKit';
import { formatDubaiTime, type VaultLeadDto } from './types';

const STAGES: VaultLeadDto['stage'][] = [
  'New',
  'Contacted',
  'Qualified',
  'Docs Requested',
  'Pre-Approval',
  'Closed',
  'Archived',
];

const LOAN_BANDS = [
  'Under AED 1.5M',
  'AED 1.5M – 3M',
  'AED 3M – 5M',
  'AED 5M – 10M',
  'AED 10M+ (HNW)',
  'Confidential Band',
];

interface LeadVaultPanelProps {
  leads: VaultLeadDto[];
  canManage: boolean;
  /** Owners, Office Admin and Team Managers may hand a lead on, masked or with the number visible. */
  canAssign?: boolean;
  selectedVaultId: string | null;
  myExt: string;
  onSelectVaultId: (id: string | null) => void;
  onRefresh: () => Promise<void>;
  onBlindPbxCall: (vaultId: string, label?: string) => Promise<void>;
  onOpenVaultExternalThread: (vaultId: string) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function LeadVaultPanel({
  leads,
  canManage,
  canAssign: canAssignProp,
  selectedVaultId,
  myExt,
  onSelectVaultId,
  onRefresh,
  onBlindPbxCall,
  onOpenVaultExternalThread,
  onToast,
}: LeadVaultPanelProps) {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | VaultLeadDto['stage']>('ALL');
  const [ownerPrivacyBlur, setOwnerPrivacyBlur] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(selectedVaultId));

  // Create / Edit modal (Owner / Office Admin only)
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingLead, setEditingLead] = useState<VaultLeadDto | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('+971 ');
  const [fAltPhone, setFAltPhone] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fEid, setFEid] = useState('');
  const [fEmployer, setFEmployer] = useState('');
  const [fAddress, setFAddress] = useState('');
  const [fSalary, setFSalary] = useState('');
  const [fSafeAlias, setFSafeAlias] = useState('');
  const [fCommunity, setFCommunity] = useState('Dubai');
  const [fPropertyType, setFPropertyType] = useState('Villa');
  const [fProfile, setFProfile] = useState<'Salaried' | 'Self-Employed' | 'Non-Resident'>('Salaried');
  const [fLoanBand, setFLoanBand] = useState('AED 1.5M – 3M');
  const [fSource, setFSource] = useState('Owner Vault');
  const [fAdvisorBrief, setFAdvisorBrief] = useState('');
  const [fOwnerNotes, setFOwnerNotes] = useState('');
  const [fSharedIds, setFSharedIds] = useState<string[]>([]);
  const [fNotifyDm, setFNotifyDm] = useState(true);

  // Bulk import modal (Owner / Office Admin only)
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkLines, setBulkLines] = useState('');
  const [bulkSharedIds, setBulkSharedIds] = useState<string[]>([]);
  const [bulkCommunity, setBulkCommunity] = useState('Dubai');
  const [bulkBand, setBulkBand] = useState('AED 1.5M – 3M');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Share modal (Owner / Office Admin only)
  const [shareTarget, setShareTarget] = useState<VaultLeadDto | null>(null);
  const [shareIds, setShareIds] = useState<string[]>([]);
  const [unmaskIds, setUnmaskIds] = useState<string[]>([]);
  const canAssign = canAssignProp ?? canManage;
  const [shareBusy, setShareBusy] = useState(false);

  // Working progress note / stage update (both Owner/Admin & shared staff)
  const [noteDraft, setNoteDraft] = useState('');
  const [progressBusy, setProgressBusy] = useState(false);
  const [callBusyId, setCallBusyId] = useState<string | null>(null);

  const staffShareOptions = useMemo(
    () => OFFICIAL_ROSTER.filter((m) => m.role !== 'OWNER' && m.role !== 'OFFICE_ADMIN'),
    [],
  );

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageFilter !== 'ALL' && l.stage !== stageFilter) return false;
      if (!q) return true;
      if (canManage && l.unmasked) {
        return `${l.vaultCode} ${l.clientName || ''} ${l.rawPhone || ''} ${l.rawEmail || ''} ${l.community} ${l.loanRangeLabel} ${l.stage}`
          .toLowerCase()
          .includes(q);
      }
      return `${l.vaultCode} ${l.displayName} ${l.community} ${l.propertyType} ${l.loanRangeLabel} ${l.stage}`
        .toLowerCase()
        .includes(q);
    });
  }, [leads, search, stageFilter, canManage]);

  const activeLead = useMemo(
    () => leads.find((l) => l.id === selectedVaultId) ?? filteredLeads[0] ?? null,
    [leads, selectedVaultId, filteredLeads],
  );

  const openCreateModal = () => {
    setEditingLead(null);
    setFName('');
    setFPhone('+971 ');
    setFAltPhone('');
    setFEmail('');
    setFEid('');
    setFEmployer('');
    setFAddress('');
    setFSalary('');
    setFSafeAlias('');
    setFCommunity('Dubai');
    setFPropertyType('Villa');
    setFProfile('Salaried');
    setFLoanBand('AED 1.5M – 3M');
    setFSource('Owner Vault');
    setFAdvisorBrief('');
    setFOwnerNotes('');
    setFSharedIds([]);
    setFNotifyDm(true);
    setShowFormModal(true);
  };

  const openEditModal = (lead: VaultLeadDto) => {
    setEditingLead(lead);
    setFName(lead.clientName || '');
    setFPhone(lead.rawPhone || '');
    setFAltPhone(lead.altPhone || '');
    setFEmail(lead.rawEmail || '');
    setFEid(lead.emiratesId || '');
    setFEmployer(lead.employerOrCompany || '');
    setFAddress(lead.exactAddress || '');
    setFSalary(lead.monthlySalaryAed ? String(lead.monthlySalaryAed) : '');
    setFSafeAlias(lead.safeAlias || '');
    setFCommunity(lead.community || 'Dubai');
    setFPropertyType(lead.propertyType || 'Villa');
    setFProfile(lead.borrowerProfile || 'Salaried');
    setFLoanBand(lead.loanRangeLabel || 'Confidential Band');
    setFSource(lead.sourceChannel || 'Owner Vault');
    setFAdvisorBrief(lead.advisorBrief || '');
    setFOwnerNotes(lead.privateOwnerNotes || '');
    setFSharedIds(lead.sharedWithUserIds || []);
    setFNotifyDm(true);
    setShowFormModal(true);
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormBusy(true);
    try {
      const payload = {
        ...(editingLead ? { id: editingLead.id } : {}),
        clientName: fName.trim(),
        rawPhone: fPhone.trim(),
        altPhone: fAltPhone.trim() || undefined,
        rawEmail: fEmail.trim() || undefined,
        emiratesId: fEid.trim() || undefined,
        employerOrCompany: fEmployer.trim() || undefined,
        exactAddress: fAddress.trim() || undefined,
        monthlySalaryAed: fSalary.trim() ? Number(fSalary.trim()) : undefined,
        safeAlias: fSafeAlias.trim() || undefined,
        community: fCommunity.trim() || 'Dubai',
        propertyType: fPropertyType.trim() || 'Residential',
        borrowerProfile: fProfile,
        loanRangeLabel: fLoanBand,
        sourceChannel: fSource.trim() || 'Owner Vault',
        advisorBrief: fAdvisorBrief.trim(),
        privateOwnerNotes: fOwnerNotes.trim() || undefined,
        sharedWithUserIds: fSharedIds,
        assignedTo: fSharedIds[0] || undefined,
        notifySharedStaff: fNotifyDm,
      };
      const res = await fetch('/api/v1/inside/lead-vault', {
        method: editingLead ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; lead?: VaultLeadDto; error?: string };
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Could not save Vault Lead', 'err');
        return;
      }
      onToast(
        editingLead
          ? `Updated Vault Lead ${data.lead?.vaultCode || ''}`
          : `Locked ${data.lead?.vaultCode || 'Lead'} in Confidential Vault`,
      );
      setShowFormModal(false);
      await onRefresh();
      if (data.lead?.id) onSelectVaultId(data.lead.id);
    } catch {
      onToast('Network error saving Vault Lead', 'err');
    } finally {
      setFormBusy(false);
    }
  };

  const submitBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkLines.trim()) {
      onToast('Paste at least one lead line', 'err');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await fetch('/api/v1/inside/lead-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_import',
          rawLines: bulkLines,
          sharedWithUserIds: bulkSharedIds,
          assignedTo: bulkSharedIds[0] || undefined,
          community: bulkCommunity,
          loanRangeLabel: bulkBand,
          notifySharedStaff: true,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; importedCount?: number; skipped?: number; error?: string };
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Bulk import failed', 'err');
        return;
      }
      onToast(`Imported ${data.importedCount ?? 0} locked Vault Lead(s) (${data.skipped ?? 0} skipped).`);
      setShowBulkModal(false);
      setBulkLines('');
      setBulkSharedIds([]);
      await onRefresh();
    } catch {
      onToast('Network error importing leads', 'err');
    } finally {
      setBulkBusy(false);
    }
  };

  const submitShareUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareTarget) return;
    setShareBusy(true);
    try {
      const res = await fetch('/api/v1/inside/lead-vault', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: shareTarget.id,
          sharedWithUserIds: shareIds,
          unmaskedUserIds: unmaskIds.filter((id) => shareIds.includes(id)),
          assignedTo: shareIds[0] || undefined,
          notifySharedStaff: true,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Could not update Vault sharing', 'err');
        return;
      }
      onToast(
        shareIds.length > 0
          ? `Shared ${shareTarget.vaultCode} (${unmaskIds.some((id) => shareIds.includes(id)) ? 'numbers visible to chosen staff' : '100% hard-masked'}) with ${shareIds.length} staff member(s).`
          : `Revoked all staff sharing for ${shareTarget.vaultCode}.`,
      );
      setShareTarget(null);
      await onRefresh();
    } catch {
      onToast('Network error updating sharing', 'err');
    } finally {
      setShareBusy(false);
    }
  };

  const handleDelete = async (lead: VaultLeadDto) => {
    try {
      const res = await fetch(`/api/v1/inside/lead-vault?id=${encodeURIComponent(lead.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        onToast(d.error || 'Could not delete Vault Lead', 'err');
        return;
      }
      onToast(`Deleted ${lead.vaultCode} from Lead Vault`, 'info');
      onSelectVaultId(null);
      await onRefresh();
    } catch {
      onToast('Network error deleting Vault Lead', 'err');
    }
  };

  const handleStageChange = async (lead: VaultLeadDto, nextStage: VaultLeadDto['stage']) => {
    setProgressBusy(true);
    try {
      const res = await fetch('/api/v1/inside/lead-vault', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: lead.id, stage: nextStage }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        onToast(d.error || 'Stage update failed', 'err');
        return;
      }
      onToast(`Stage updated to ${nextStage}`);
      await onRefresh();
    } finally {
      setProgressBusy(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLead || !noteDraft.trim()) return;
    setProgressBusy(true);
    try {
      const res = await fetch('/api/v1/inside/lead-vault', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: activeLead.id, activityNote: noteDraft.trim() }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        onToast(d.error || 'Could not log remark', 'err');
        return;
      }
      setNoteDraft('');
      onToast('Remark saved to Vault timeline');
      await onRefresh();
    } finally {
      setProgressBusy(false);
    }
  };

  const handleTriggerCall = async (lead: VaultLeadDto) => {
    setCallBusyId(lead.id);
    try {
      await onBlindPbxCall(lead.id, lead.displayName);
      await onRefresh();
    } finally {
      setCallBusyId(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F1EFE9] dark:bg-[#0B1320] overflow-hidden">
      {/* Top Vault Hero Bar */}
      <header className="shrink-0 bg-[#070E1A] text-white px-5 py-3.5 border-b border-[#D7B158]/25 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="size-10 rounded-xl bg-[#0E6954]/30 border border-[#D7B158]/50 flex items-center justify-center text-[#D7B158] shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-white">
                Confidential Lead Vault
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-[#D7B158] text-[#070E1A] text-[9.5px] font-black uppercase tracking-wider">
                {canManage ? 'Owner / Admin Control' : 'Hard-Masked Access'}
              </span>
              <span className="text-[11px] font-mono text-slate-300">{leads.length} lead(s)</span>
            </div>
            <p className="text-[11px] text-slate-300 truncate">
              {canManage
                ? 'Store private leads and share them with staff. Numbers, emails, names & IDs are permanently hardcoded-masked everywhere for recipients.'
                : 'Shared Vault Leads — phone numbers, emails, names & sensitive details are permanently masked server-side. Dial & message blindly below.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setOwnerPrivacyBlur((v) => !v)}
                className="px-3 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                title="Blur sensitive details on your own screen during meetings"
              >
                {ownerPrivacyBlur ? <Eye size={13} /> : <EyeOff size={13} />}
                {ownerPrivacyBlur ? 'Show Unmasked' : 'Screen Blur'}
              </button>
              <button
                type="button"
                onClick={() => setShowBulkModal(true)}
                className="px-3 h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload size={13} /> Bulk Import
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="px-3.5 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} /> Add Vault Lead
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="size-9 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
            title="Refresh Lead Vault"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </header>

      {/* Split Pane: Vault List + Selected Vault Lead Workspace (Full-screen push on mobile like WhatsApp) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left List */}
        <aside
          className={`${
            mobileDetailOpen && activeLead ? 'hidden lg:flex' : 'flex'
          } w-full lg:w-[360px] xl:w-[390px] flex-1 lg:flex-none shrink-0 flex-col bg-white dark:bg-[#0F1929] lg:border-r border-slate-200 dark:border-white/10 overflow-hidden`}
        >
          <div className="p-3 border-b border-slate-200 dark:border-white/10 space-y-2">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  canManage
                    ? 'Search code, client name, phone, community…'
                    : 'Search vault code, community, stage…'
                }
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs outline-none focus:border-[#0E6954]"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {(['ALL', ...STAGES] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 cursor-pointer transition ${
                    stageFilter === st
                      ? 'bg-[#070E1A] text-[#D7B158]'
                      : 'bg-slate-100 dark:bg-white/10 text-[#516075] dark:text-slate-300'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 pb-20 lg:pb-2">
            {filteredLeads.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <div className="size-12 rounded-2xl bg-[#070E1A] text-[#D7B158] mx-auto flex items-center justify-center">
                  <Lock size={20} />
                </div>
                <div className="text-xs font-extrabold text-[#070E1A] dark:text-white">
                  {canManage ? 'Lead Vault is Empty' : 'No Vault Leads Shared With You'}
                </div>
                <p className="text-[11px] text-[#516075] dark:text-slate-400 leading-relaxed">
                  {canManage
                    ? 'Add confidential leads or bulk import a sheet, then share them with advisors with hardcoded zero-leak masking.'
                    : 'When Warda, Shabib, or Office Admin shares a protected Vault Lead with you, it appears here ready for blind PBX calling and messaging.'}
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="px-3.5 h-9 rounded-xl bg-[#0E6954] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={13} /> Add First Vault Lead
                  </button>
                )}
              </div>
            ) : (
              filteredLeads.map((lead) => {
                const selected = activeLead?.id === lead.id;
                return (
                  <button
                    key={lead.id}
                    type="button"
                    onClick={() => {
                      onSelectVaultId(lead.id);
                      setMobileDetailOpen(true);
                    }}
                    className={`w-full text-left px-3.5 py-3 space-y-1.5 transition cursor-pointer ${
                      selected
                        ? 'bg-[#F1EFE9] dark:bg-white/10 border-l-[3px] border-l-[#D7B158]'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Lock size={12} className="text-[#8A6518] dark:text-[#D7B158] shrink-0" />
                        <span className="text-xs font-extrabold truncate text-[#070E1A] dark:text-white">
                          {canManage && ownerPrivacyBlur ? lead.maskedPreviewName || lead.vaultCode : lead.displayName}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[#0E6954]/15 text-[#0E6954] dark:text-[#179373] text-[9.5px] font-black shrink-0">
                        {lead.stage}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-[#516075] dark:text-slate-300">
                        {canManage && ownerPrivacyBlur ? '••••••••••••' : lead.phoneDisplay}
                      </span>
                      <span className="font-mono text-[10px] font-extrabold text-[#8A6518] dark:text-[#D7B158]">
                        {lead.vaultCode}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#516075] dark:text-slate-400">
                      <span className="truncate">
                        {lead.community} · {lead.propertyType} · {lead.loanRangeLabel}
                      </span>
                      {canManage && (
                        <span className="inline-flex items-center gap-1 shrink-0 font-bold text-[#070E1A] dark:text-slate-200">
                          <Users size={11} /> {lead.sharedWithCount}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Workspace Detail */}
        <section
          className={`${
            mobileDetailOpen && activeLead ? 'block' : 'hidden lg:block'
          } flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 pb-24 lg:pb-6`}
        >
          {activeLead && (
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="lg:hidden mb-3 inline-flex items-center gap-1.5 px-3 h-8 rounded-xl bg-white dark:bg-[#111C2E] border border-[#070E1A]/12 dark:border-white/12 text-xs font-extrabold text-[#070E1A] dark:text-white cursor-pointer"
            >
              <ArrowLeft size={14} /> Back to Lead Vault
            </button>
          )}
          {!activeLead ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
              <div className="size-16 rounded-2xl bg-[#070E1A] border border-[#D7B158]/40 text-[#D7B158] flex items-center justify-center shadow-lg">
                <ShieldCheck size={30} />
              </div>
              <h2 className="text-base font-extrabold text-[#070E1A] dark:text-white">
                Zero-Leak Confidential Lead Vault
              </h2>
              <p className="text-xs text-[#516075] dark:text-slate-400 leading-relaxed">
                Select a Vault Lead to call or message privately. Phone numbers, emails, full names, Emirates IDs, and private details are hardcoded-masked on the server for all shared staff — impossible to reveal in UI, search, call logs, recordings, or browser dev tools.
              </p>
            </div>
          ) : (
            <div className="max-w-4xl mx-auto space-y-4">
              {/* Hardcoded Masking Security Guarantee Banner */}
              <div className="rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/45 p-4 sm:p-5 space-y-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-[#D7B158] text-[#070E1A] text-[10px] font-mono font-black">
                        {activeLead.vaultCode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#0E6954] text-white text-[10px] font-extrabold inline-flex items-center gap-1">
                        <Lock size={10} /> Hardcoded Masked Vault
                      </span>
                      <span className="text-[11px] text-slate-300">
                        {activeLead.borrowerProfile} · {activeLead.propertyType}
                      </span>
                    </div>
                    <h2 className="text-lg font-extrabold text-white truncate">
                      {canManage && ownerPrivacyBlur
                        ? activeLead.maskedPreviewName || activeLead.vaultCode
                        : activeLead.displayName}
                    </h2>
                    <div className="text-xs font-mono text-[#D7B158]">
                      {canManage && ownerPrivacyBlur ? '••••••••••••' : activeLead.phoneDisplay}
                      {' · '}
                      <span className="text-slate-300">
                        {canManage && ownerPrivacyBlur ? '••••••••@••••••' : activeLead.emailDisplay}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={callBusyId === activeLead.id}
                      onClick={() => void handleTriggerCall(activeLead)}
                      className="px-3.5 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <PhoneCall size={14} />
                      {callBusyId === activeLead.id ? 'Ringing Ext…' : `Blind Call (Ext ${myExt})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenVaultExternalThread(activeLead.id)}
                      className="px-3.5 h-9 rounded-xl bg-[#D7B158] hover:bg-[#c9a34a] text-[#070E1A] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle size={14} /> Blind WhatsApp / SMS
                    </button>
                    {canAssign && !canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setShareTarget(activeLead);
                          setShareIds(activeLead.sharedWithUserIds || []);
                          setUnmaskIds(activeLead.unmaskedUserIds || []);
                        }}
                        className="px-3 h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Share2 size={13} /> Assign
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setShareTarget(activeLead);
                            setShareIds(activeLead.sharedWithUserIds || []);
                            setUnmaskIds(activeLead.unmaskedUserIds || []);
                          }}
                          className="px-3 h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Share2 size={13} /> Share ({activeLead.sharedWithCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(activeLead)}
                          className="size-9 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
                          title="Edit Vault Lead"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(activeLead)}
                          className="size-9 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-200 flex items-center justify-center cursor-pointer"
                          title="Delete Vault Lead"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Staff Zero-Leak Guarantee Strip */}
                <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3.5 py-2.5 text-[11px] text-slate-300 flex items-start gap-2">
                  <ShieldCheck size={14} className="text-[#179373] shrink-0 mt-0.5" />
                  <span>
                    {canManage ? (
                      <>
                        <strong className="text-white">Hardcoded Staff Shield Active:</strong> Shared staff ONLY see{' '}
                        <code className="text-[#D7B158]">{activeLead.maskedPreviewName || `Vault Client · ${activeLead.vaultCode}`}</code>,{' '}
                        <code className="text-[#D7B158]">••••••••••••</code>, and redacted briefs. Real phone, email, name, Emirates ID, salary &amp; private notes NEVER leave the server to non-Owner/Admin sessions.
                      </>
                    ) : (
                      <>
                        <strong className="text-white">Protected Confidential Lead:</strong> Phone number, email, full name, Emirates ID, employer, and exact address are permanently hard-masked. Use <strong className="text-[#D7B158]">Blind Call</strong> or <strong className="text-[#D7B158]">Blind WhatsApp / SMS</strong> — Betterway connects your extension securely on the server.
                      </>
                    )}
                  </span>
                </div>
              </div>

              {/* Detail Grid */}
              <div className="grid md:grid-cols-2 gap-4">
                {/* Identity & Protected Details Card */}
                <div className="rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/10 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300">
                      Client Details
                    </span>
                    <span className="text-[10px] font-bold text-[#8A6518] dark:text-[#D7B158] inline-flex items-center gap-1">
                      <Lock size={11} /> {canManage && !ownerPrivacyBlur ? 'Owner Unmasked View' : 'Hard-Masked'}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <dt className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Phone</dt>
                      <dd className="font-mono font-extrabold mt-0.5 truncate">
                        {canManage && ownerPrivacyBlur ? '••••••••••••' : activeLead.phoneDisplay}
                      </dd>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <dt className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Email</dt>
                      <dd className="font-mono font-bold mt-0.5 truncate">
                        {canManage && ownerPrivacyBlur ? '••••••••@••••••' : activeLead.emailDisplay}
                      </dd>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <dt className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Emirates ID / Passport</dt>
                      <dd className="font-mono font-bold mt-0.5 truncate">
                        {activeLead.unmasked && !ownerPrivacyBlur
                          ? activeLead.emiratesId || '—'
                          : activeLead.emiratesIdDisplay || 'Protected · Vault Locked'}
                      </dd>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <dt className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Employer / Company</dt>
                      <dd className="font-bold mt-0.5 truncate">
                        {activeLead.unmasked && !ownerPrivacyBlur
                          ? activeLead.employerOrCompany || '—'
                          : activeLead.employerDisplay || 'Protected · Vault Locked'}
                      </dd>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <dt className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Exact Address</dt>
                      <dd className="font-bold mt-0.5 truncate">
                        {activeLead.unmasked && !ownerPrivacyBlur
                          ? activeLead.exactAddress || '—'
                          : activeLead.addressDisplay || 'Protected · Vault Locked'}
                      </dd>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <dt className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Monthly Salary</dt>
                      <dd className="font-mono font-bold mt-0.5 truncate">
                        {activeLead.unmasked && !ownerPrivacyBlur
                          ? activeLead.monthlySalaryAed
                            ? `AED ${activeLead.monthlySalaryAed.toLocaleString()}`
                            : '—'
                          : activeLead.salaryDisplay || 'Protected · Vault Locked'}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Mortgage Requirement & Stage Card */}
                <div className="rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/10 p-4 space-y-3">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300">
                    Mortgage Brief &amp; Stage
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <div className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Area / Emirate</div>
                      <div className="font-extrabold mt-0.5">{activeLead.community}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <div className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Loan Band</div>
                      <div className="font-extrabold text-[#0E6954] dark:text-[#179373] mt-0.5">{activeLead.loanRangeLabel}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <div className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Property Type</div>
                      <div className="font-bold mt-0.5">{activeLead.propertyType}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5">
                      <div className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">Stage</div>
                      <select
                        value={activeLead.stage}
                        disabled={progressBusy}
                        onChange={(e) => void handleStageChange(activeLead, e.target.value as VaultLeadDto['stage'])}
                        className="mt-0.5 w-full bg-white dark:bg-[#070E1A] border border-slate-200 dark:border-white/15 rounded-lg px-2 py-1 text-xs font-extrabold outline-none"
                      >
                        {STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-[#516075] dark:text-slate-400">
                      Advisor Working Brief (Auto-Redacted)
                    </div>
                    <p className="text-xs leading-relaxed text-[#070E1A] dark:text-slate-200 whitespace-pre-wrap">
                      {activeLead.advisorBrief || 'No working brief added yet.'}
                    </p>
                  </div>

                  {activeLead.unmasked && activeLead.privateOwnerNotes && !ownerPrivacyBlur && (
                    <div className="p-3 rounded-xl bg-[#070E1A] text-white border border-[#D7B158]/40 space-y-1">
                      <div className="text-[10px] font-black uppercase text-[#D7B158]">
                        Private Owner / Admin Notes (Never Visible to Staff)
                      </div>
                      <p className="text-xs text-slate-200 whitespace-pre-wrap">{activeLead.privateOwnerNotes}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Owner Sharing Status Card */}
              {canManage && (
                <div className="rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/10 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300">
                      Shared Staff Access ({activeLead.sharedWithCount})
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShareTarget(activeLead);
                        setShareIds(activeLead.sharedWithUserIds || []);
                            setUnmaskIds(activeLead.unmaskedUserIds || []);
                      }}
                      className="text-xs font-extrabold text-[#0E6954] dark:text-[#179373] hover:underline cursor-pointer"
                    >
                      Manage Sharing →
                    </button>
                  </div>
                  {(activeLead.sharedWithUserIds || []).length === 0 ? (
                    <div className="text-xs text-[#516075] dark:text-slate-400">
                      Private to Owners &amp; Office Admin only. Click &ldquo;Share&rdquo; to assign masked blind-call access to an advisor.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {(activeLead.sharedWithUserIds || []).map((uid) => {
                        const staff = OFFICIAL_ROSTER.find((m) => m.id === uid);
                        return (
                          <div
                            key={uid}
                            className="px-2.5 py-1.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center gap-2 text-xs font-bold"
                          >
                            <StaffAvatar
                              name={staff?.name || uid}
                              avatarUrl={staff?.avatarUrl || null}
                              initials={staff?.initials || 'BW'}
                              size="sm"
                            />
                            <span>{staff?.name || uid}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#070E1A] text-[#D7B158] text-[9px] font-black">
                              Masked
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Activity Timeline & Call Remark Box */}
              <div className="rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/10 p-4 space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300">
                  Vault Activity &amp; Call Outcomes ({activeLead.activityLog.length})
                </div>
                <form onSubmit={handleAddNote} className="flex items-center gap-2">
                  <input
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Log call outcome, follow-up date, or borrower feedback…"
                    className="flex-1 h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs outline-none focus:border-[#0E6954]"
                  />
                  <button
                    type="submit"
                    disabled={progressBusy || !noteDraft.trim()}
                    className="px-3.5 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    <Send size={12} /> Log Remark
                  </button>
                </form>

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {activeLead.activityLog.length === 0 ? (
                    <div className="text-xs text-[#516075] dark:text-slate-400">No activity recorded yet.</div>
                  ) : (
                    activeLead.activityLog.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-[#070E1A] text-[#D7B158] text-[9px] font-black">
                              {ev.action}
                            </span>
                            <span className="font-extrabold">{ev.actorName}</span>
                          </div>
                          <p className="text-[#516075] dark:text-slate-300 break-words">{ev.note}</p>
                        </div>
                        <span className="text-[10px] font-mono text-[#516075] dark:text-slate-400 shrink-0">
                          {formatDubaiTime(ev.at)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* === MODAL: ADD / EDIT VAULT LEAD (Owner / Admin Only) === */}
      {showFormModal && canManage && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={submitForm}
            className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#070E1A] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-[#D7B158]" />
                <span className="text-sm font-extrabold">
                  {editingLead ? `Edit Vault Lead (${editingLead.vaultCode})` : 'Add Confidential Vault Lead'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="size-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="rounded-xl bg-[#070E1A] text-white px-3.5 py-2.5 text-[11px] border border-[#D7B158]/35">
                <strong className="text-[#D7B158]">Hardcoded Zero-Leak Protection:</strong> All fields under &ldquo;Protected Client Identity&rdquo; are NEVER transmitted to shared staff — they only see an opaque <code className="text-[#179373]">VLT-XXXX</code> code and hard masks.
              </div>

              <div className="space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#8A6518] dark:text-[#D7B158]">
                  1. Protected Client Identity (Owner &amp; Admin Only — Permanently Masked for Staff)
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Client Full Name *</label>
                    <input
                      value={fName}
                      onChange={(e) => setFName(e.target.value)}
                      required
                      placeholder="e.g. Tariq Al Mansoori"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Primary Mobile (E.164) *</label>
                    <input
                      value={fPhone}
                      onChange={(e) => setFPhone(e.target.value)}
                      required
                      placeholder="+971 50 123 4567"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Alternate Phone</label>
                    <input
                      value={fAltPhone}
                      onChange={(e) => setFAltPhone(e.target.value)}
                      placeholder="+971 55 ..."
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Client Email</label>
                    <input
                      value={fEmail}
                      onChange={(e) => setFEmail(e.target.value)}
                      type="email"
                      placeholder="client@domain.ae"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Emirates ID / Passport</label>
                    <input
                      value={fEid}
                      onChange={(e) => setFEid(e.target.value)}
                      placeholder="784-1988-1234567-1"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Employer / Company</label>
                    <input
                      value={fEmployer}
                      onChange={(e) => setFEmployer(e.target.value)}
                      placeholder="Company LLC"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Exact Property / Building Address</label>
                    <input
                      value={fAddress}
                      onChange={(e) => setFAddress(e.target.value)}
                      placeholder="Tower / Villa #"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Monthly Salary / Income (AED)</label>
                    <input
                      value={fSalary}
                      onChange={(e) => setFSalary(e.target.value)}
                      type="number"
                      placeholder="65000"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none focus:border-[#0E6954]"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0E6954] dark:text-[#179373]">
                  2. Safe Working Mortgage Context (Visible to Shared Staff — Auto-Redacted)
                </div>
                <div className="grid sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Safe Alias (Optional)</label>
                    <input
                      value={fSafeAlias}
                      onChange={(e) => setFSafeAlias(e.target.value)}
                      placeholder="e.g. Dubai Hills Buyer"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Community / Area</label>
                    <input
                      value={fCommunity}
                      onChange={(e) => setFCommunity(e.target.value)}
                      placeholder="Dubai Hills"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Property Type</label>
                    <input
                      value={fPropertyType}
                      onChange={(e) => setFPropertyType(e.target.value)}
                      placeholder="Villa / Apt / Buyout"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Borrower Profile</label>
                    <select
                      value={fProfile}
                      onChange={(e) => setFProfile(e.target.value as 'Salaried' | 'Self-Employed' | 'Non-Resident')}
                      className="w-full h-9 px-2.5 rounded-xl bg-[#F7F5EE] dark:bg-[#070E1A] border border-slate-200 dark:border-white/15 text-xs outline-none"
                    >
                      <option value="Salaried">Salaried</option>
                      <option value="Self-Employed">Self-Employed</option>
                      <option value="Non-Resident">Non-Resident</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Loan Band</label>
                    <select
                      value={fLoanBand}
                      onChange={(e) => setFLoanBand(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-xl bg-[#F7F5EE] dark:bg-[#070E1A] border border-slate-200 dark:border-white/15 text-xs outline-none"
                    >
                      {LOAN_BANDS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Source</label>
                    <input
                      value={fSource}
                      onChange={(e) => setFSource(e.target.value)}
                      placeholder="VIP Referral"
                      className="w-full h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none focus:border-[#0E6954]"
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Advisor Working Brief</label>
                    <textarea
                      value={fAdvisorBrief}
                      onChange={(e) => setFAdvisorBrief(e.target.value)}
                      rows={2}
                      placeholder="Looking for 3Y fixed Islamic option, ready to book valuation next week…"
                      className="w-full p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none resize-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold mb-1">Private Owner/Admin Notes (Hidden from Staff)</label>
                    <textarea
                      value={fOwnerNotes}
                      onChange={(e) => setFOwnerNotes(e.target.value)}
                      rows={2}
                      placeholder="Private referrer details, VIP context, commission arrangement…"
                      className="w-full p-2.5 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none resize-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#516075] dark:text-slate-300">
                  3. Share With Staff (Hardcoded Masked Access)
                </div>
                <div className="grid sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-1">
                  {staffShareOptions.map((m) => {
                    const checked = fSharedIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <StaffAvatar name={m.name} avatarUrl={m.avatarUrl} initials={m.initials} size="sm" />
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{m.name}</div>
                            <div className="text-[10px] text-[#516075] dark:text-slate-400 truncate">{m.designation}</div>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setFSharedIds((prev) =>
                              prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                            )
                          }
                          className="size-4 accent-[#0E6954]"
                        />
                      </label>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#516075] dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fNotifyDm}
                    onChange={(e) => setFNotifyDm(e.target.checked)}
                    className="size-4 accent-[#0E6954]"
                  />
                  Send hard-masked DM alert inside Betterway Inside to newly shared staff
                </label>
              </div>
            </div>

            <div className="px-5 py-3 bg-[#F7F5EE] dark:bg-[#070E1A] border-t border-slate-200 dark:border-white/10 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="px-4 h-9 rounded-xl bg-slate-200 dark:bg-white/10 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formBusy}
                className="px-4 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Check size={14} /> {formBusy ? 'Saving…' : editingLead ? 'Save Vault Changes' : 'Lock in Lead Vault'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === MODAL: BULK IMPORT VAULT LEADS === */}
      {showBulkModal && canManage && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={submitBulkImport}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/15 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="px-5 py-3.5 bg-[#070E1A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload size={16} className="text-[#D7B158]" />
                <span className="text-sm font-extrabold">Bulk Import into Confidential Lead Vault</span>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="size-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[11px] text-[#516075] dark:text-slate-400">
                Paste one lead per line using commas, tabs, or pipes: <code className="font-mono">Name | +971 50 123 4567 | email@domain.ae | Dubai Hills | AED 3M – 5M</code>
              </p>
              <textarea
                value={bulkLines}
                onChange={(e) => setBulkLines(e.target.value)}
                rows={6}
                placeholder={'Tariq Al Mansoori | +971501234567 | tariq@example.ae | Dubai Hills | AED 3M – 5M\nNadia Karim | +971551112233 | nadia@example.ae | Marina | AED 1.5M – 3M'}
                className="w-full p-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs font-mono outline-none"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  value={bulkCommunity}
                  onChange={(e) => setBulkCommunity(e.target.value)}
                  placeholder="Default Community"
                  className="h-9 px-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-slate-200 dark:border-white/15 text-xs outline-none"
                />
                <select
                  value={bulkBand}
                  onChange={(e) => setBulkBand(e.target.value)}
                  className="h-9 px-2.5 rounded-xl bg-[#F7F5EE] dark:bg-[#070E1A] border border-slate-200 dark:border-white/15 text-xs outline-none"
                >
                  {LOAN_BANDS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="text-[10.5px] font-bold uppercase text-[#516075] dark:text-slate-300 mb-1">
                  Optionally Share Imported Batch (Hard-Masked) With:
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {staffShareOptions.map((m) => (
                    <label key={m.id} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-white/5 text-xs cursor-pointer">
                      <span className="font-bold">{m.name}</span>
                      <input
                        type="checkbox"
                        checked={bulkSharedIds.includes(m.id)}
                        onChange={() =>
                          setBulkSharedIds((prev) =>
                            prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                          )
                        }
                        className="size-4 accent-[#0E6954]"
                      />
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="px-4 h-9 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkBusy}
                  className="px-4 h-9 rounded-xl bg-[#0E6954] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Upload size={13} /> {bulkBusy ? 'Importing…' : 'Import to Vault'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* === MODAL: SHARE / REVOKE STAFF ACCESS === */}
      {shareTarget && canAssign && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={submitShareUpdate}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F1929] border border-slate-200 dark:border-white/15 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="px-5 py-3.5 bg-[#070E1A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 size={16} className="text-[#D7B158]" />
                <span className="text-sm font-extrabold">Share Vault Lead · {shareTarget.vaultCode}</span>
              </div>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                className="size-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="p-3 rounded-xl bg-[#F7F5EE] dark:bg-white/5 border border-[#D7B158]/40 text-[11px] space-y-1">
                <div className="font-extrabold text-[#8A6518] dark:text-[#D7B158]">
                  By default recipients see this (tick &ldquo;Show number&rdquo; to also reveal name, number and email):
                </div>
                <div className="font-mono font-bold">
                  {shareTarget.maskedPreviewName || `Vault Client · ${shareTarget.vaultCode}`} · ••••••••••••
                </div>
                <div className="text-[#516075] dark:text-slate-400">
                  Real number, email, name, Emirates ID &amp; private notes are permanently stripped server-side.
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 rounded-xl border border-slate-200 dark:border-white/10">
                {staffShareOptions.map((m) => (
                  <label
                    key={m.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StaffAvatar name={m.name} avatarUrl={m.avatarUrl} initials={m.initials} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{m.name}</div>
                        <div className="text-[10px] text-[#516075] dark:text-slate-400 truncate">{m.designation}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {shareIds.includes(m.id) && (
                        <label className="flex items-center gap-1 text-[10px] font-bold text-[#8A6518] dark:text-[#D7B158] cursor-pointer" title="Let this person see the client's name, number and email">
                          <input
                            type="checkbox"
                            checked={unmaskIds.includes(m.id)}
                            onChange={() => setUnmaskIds((prev) => (prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]))}
                            className="size-3.5 accent-[#D7B158]"
                          />
                          Show number
                        </label>
                      )}
                      <input
                        type="checkbox"
                        checked={shareIds.includes(m.id)}
                        onChange={() =>
                          setShareIds((prev) =>
                            prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                          )
                        }
                        className="size-4 accent-[#0E6954]"
                      />
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShareTarget(null)}
                  className="px-4 h-9 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={shareBusy}
                  className="px-4 h-9 rounded-xl bg-[#0E6954] hover:bg-[#179373] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check size={14} /> {shareBusy ? 'Updating…' : 'Save Sharing'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
