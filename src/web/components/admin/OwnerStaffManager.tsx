import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Crown,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { BW_ALL_ROLES, BW_CORPORATE_DOMAIN, type BwRole } from '@shared/bw-staff-access';
import { RBAC_MODULES, RBAC_PERMISSIONS, resolveEffectiveRbac, type RbacUserOverrideMap } from '@shared/rbac-matrix';
import { resolveOpenEntities } from '@shared/entity-access';
import { previewSidebarFoldersForRbac } from '../../bw/nav';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { StaffPhoto } from '../ui/staff-photo';
import { ActionButton, SectionCard, SkeletonRows, StatusBadge } from '../../ui/kit';

export interface StaffAccountRow {
  id: number;
  emp_code: string;
  name: string;
  email: string;
  role: BwRole;
  role_id: number | null;
  title: string;
  designation: string;
  phone: string;
  active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string | null;
  google_workspace_synced: boolean;
  google_workspace_synced_at: string | null;
}

const ROLE_LABELS: Record<BwRole, string> = {
  OWNER: 'Co-Owner (Supreme)',
  OFFICE_ADMIN: 'Office Administrator',
  TEAM_MANAGER: 'Sales Team Manager',
  OPERATIONS_MANAGER: 'Operations Manager',
  HR_MANAGER: 'HR & Licensing Manager',
  IT_MARKETING: 'Marketing & IT Lead',
  ADVISOR: 'Mortgage Advisor',
};

function roleBadgeClass(role: BwRole): string {
  if (role === 'OWNER') return 'bg-[#D7B158]/20 text-[#8F6B17] dark:text-[#D7B158] border-[#D7B158]/40';
  if (role === 'OFFICE_ADMIN') return 'bg-[#070E1A]/10 text-[#070E1A] dark:bg-white/10 dark:text-white border-current/20';
  if (role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER') {
    return 'bg-[#0E6954]/15 text-[#0E6954] dark:text-emerald-300 border-[#0E6954]/30';
  }
  return 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20';
}

function evaluatePasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: 'Enter password', color: 'bg-slate-300' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^a-zA-Z0-9]/.test(pw)) score++;
  if (score <= 1) return { score: 25, label: 'Weak (min 8 chars)', color: 'bg-rose-500' };
  if (score === 2) return { score: 50, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score: 75, label: 'Good', color: 'bg-emerald-500' };
  return { score: 100, label: 'Strong', color: 'bg-[#0E6954]' };
}

function applyDomainSuffix(raw: string, domain: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) {
    const local = trimmed.split('@')[0];
    return local ? `${local}@${domain}` : trimmed;
  }
  return `${trimmed}@${domain}`;
}

export function OwnerStaffManager({
  compact = false,
  onChanged,
}: {
  compact?: boolean;
  onChanged?: () => void;
}) {
  const { user, isOwner, refreshMeta } = useMeta();
  const toast = useToast();

  const [staff, setStaff] = useState<StaffAccountRow[]>([]);
  const [domain, setDomain] = useState(BW_CORPORATE_DOMAIN);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState('');
  const [showInactive, setShowInactive] = useState(true);

  // Add New Staff Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<BwRole>('ADVISOR');
  const [addTitle, setAddTitle] = useState('Senior Mortgage Advisor');
  const [addPhone, setAddPhone] = useState('+971 55 ');
  const [addPassword, setAddPassword] = useState('');
  const [showAddPw, setShowAddPw] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);

  // Edit Staff Modal
  const [editing, setEditing] = useState<StaffAccountRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<BwRole>('ADVISOR');
  const [editTitle, setEditTitle] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset Password Modal
  const [pwTarget, setPwTarget] = useState<StaffAccountRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  // Per-User Permissions Override Modal
  const [permTarget, setPermTarget] = useState<StaffAccountRow | null>(null);
  const [permRoleDefaults, setPermRoleDefaults] = useState<Record<string, boolean>>({});
  const [permRoleOverrides, setPermRoleOverrides] = useState<Record<string, boolean>>({});
  const [permDraft, setPermDraft] = useState<Record<string, boolean | null>>({});
  const [permSearch, setPermSearch] = useState('');
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [savingPerms, setSavingPerms] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{
        ok?: boolean;
        domain?: string;
        staff?: StaffAccountRow[];
      }>('/api/admin/staff');
      setStaff(Array.isArray(res?.staff) ? res.staff : []);
      if (res?.domain) setDomain(res.domain);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return staff.filter((s) => {
      if (!showInactive && !s.active) return false;
      if (!q) return true;
      return [s.name, s.email, s.role, s.title, s.emp_code, s.phone].join(' ').toLowerCase().includes(q);
    });
  }, [staff, searchQ, showInactive]);

  const activeCount = useMemo(() => staff.filter((s) => s.active).length, [staff]);
  const ownerCount = useMemo(() => staff.filter((s) => s.active && s.role === 'OWNER').length, [staff]);

  function openEditModal(row: StaffAccountRow) {
    setEditing(row);
    setEditName(row.name);
    setEditEmail(row.email);
    setEditRole(row.role);
    setEditTitle(row.title || row.designation || '');
    setEditPhone(row.phone || '');
    setEditActive(row.active);
  }

  async function openPermissionsModal(row: StaffAccountRow) {
    setPermTarget(row);
    setPermSearch('');
    setLoadingPerms(true);
    try {
      const res = await apiGet<{
        roleDefaults?: Record<string, boolean>;
        roleOverrides?: Record<string, boolean>;
        userOverrides?: RbacUserOverrideMap;
      }>(`/api/admin/rbac/users/${row.id}`);
      setPermRoleDefaults(res?.roleDefaults || {});
      setPermRoleOverrides(res?.roleOverrides || {});
      setPermDraft({ ...(res?.userOverrides || {}) });
    } catch (err) {
      toast.error(err);
      setPermTarget(null);
    } finally {
      setLoadingPerms(false);
    }
  }

  const permVisibleFolders = useMemo(() => {
    if (!permTarget) return [];
    const cleanOv: RbacUserOverrideMap = {};
    for (const [k, v] of Object.entries(permDraft)) {
      if (typeof v === 'boolean') cleanOv[k] = v;
    }
    const { role } = permTarget;
    const roleOv = { [role]: permRoleOverrides };
    return previewSidebarFoldersForRbac(
      role,
      resolveEffectiveRbac(role, roleOv, cleanOv),
      resolveOpenEntities(role, roleOv, cleanOv),
    );
  }, [permTarget, permDraft, permRoleOverrides]);

  async function handleSaveStaffPerms() {
    if (!permTarget) return;
    setSavingPerms(true);
    try {
      await apiPut(`/api/admin/rbac/users/${permTarget.id}`, { overrides: permDraft });
      toast.success(`Updated exact access permissions for ${permTarget.name}`);
      setPermTarget(null);
      onChanged?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingPerms(false);
    }
  }

  async function handleResetStaffPerms() {
    if (!permTarget) return;
    setSavingPerms(true);
    try {
      await apiPost(`/api/admin/rbac/users/${permTarget.id}/reset`, {});
      toast.success(`Reset ${permTarget.name} to ${permTarget.role} defaults`);
      setPermDraft({});
      onChanged?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingPerms(false);
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setSavingAdd(true);
    try {
      const finalEmail = addEmail.includes('@') ? addEmail.trim().toLowerCase() : applyDomainSuffix(addEmail, domain);
      await apiPost('/api/admin/staff', {
        name: addName.trim(),
        email: finalEmail,
        role: addRole,
        title: addTitle.trim() || ROLE_LABELS[addRole],
        phone: addPhone.trim(),
        password: addPassword,
      });
      toast.success(`Created staff seat for ${addName.trim()} (${finalEmail})`);
      setAddOpen(false);
      setAddName('');
      setAddEmail('');
      setAddRole('ADVISOR');
      setAddTitle('Senior Mortgage Advisor');
      setAddPhone('+971 55 ');
      setAddPassword('');
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      const finalEmail = editEmail.includes('@') ? editEmail.trim().toLowerCase() : applyDomainSuffix(editEmail, domain);
      await apiPatch(`/api/admin/staff/${editing.id}`, {
        name: editName.trim(),
        email: finalEmail,
        role: editRole,
        title: editTitle.trim(),
        phone: editPhone.trim(),
        active: editActive,
      });
      toast.success(`Updated ${editName.trim()}`);
      const editedSelf = String(editing.id) === String(user?.id);
      setEditing(null);
      await load();
      if (editedSelf) await refreshMeta();
      onChanged?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!pwTarget) return;
    setSavingPw(true);
    try {
      await apiPatch(`/api/admin/staff/${pwTarget.id}`, {
        newPassword,
      });
      toast.success(`Password updated for ${pwTarget.name}. Prior sessions revoked immediately.`);
      setPwTarget(null);
      setNewPassword('');
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingPw(false);
    }
  }

  async function handleToggleActive(row: StaffAccountRow) {
    try {
      if (row.active) {
        await apiDelete(`/api/admin/staff/${row.id}`);
        toast.success(`Deactivated ${row.name}`);
      } else {
        await apiPatch(`/api/admin/staff/${row.id}`, { active: true });
        toast.success(`Reactivated ${row.name}`);
      }
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err);
    }
  }

  const addStrength = evaluatePasswordStrength(addPassword);
  const resetStrength = evaluatePasswordStrength(newPassword);

  return (
    <div className="space-y-4" data-testid="owner-staff-manager">
      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0E6954]" />
            <span>Team Accounts, Roles &amp; Passwords ({activeCount} active / {staff.length} seats)</span>
          </span>
        }
        subtitle={`All seats use @${domain} · Co-Owners (${ownerCount}) may edit any display name, email, role, title, phone, or password at any time.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </ActionButton>
            {isOwner && (
              <ActionButton
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => setAddOpen(true)}
                data-testid="add-staff-btn"
              >
                Add Staff Member
              </ActionButton>
            )}
          </div>
        }
      >
        {/* Search & Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={`Search name, @${domain} email, role…`}
              className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="accent-[#0E6954]"
            />
            Show deactivated seats
          </label>
        </div>

        {loading ? (
          <SkeletonRows rows={compact ? 3 : 6} />
        ) : filtered.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--bwos-muted,#516075)]">
            No matching staff accounts found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">Staff Member</th>
                  <th className="py-2 pr-3">Corporate Email</th>
                  <th className="py-2 pr-3">Role &amp; Title</th>
                  {!compact && <th className="py-2 pr-3">Phone</th>}
                  <th className="py-2 pr-3">Status</th>
                  {isOwner && <th className="py-2 text-right">Owner Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--bwos-surface-2,#F6F4EF)]/60" data-testid={`staff-row-${row.id}`}>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <StaffPhoto name={row.name} email={row.email} size={34} />
                        <div className="min-w-0">
                          <div className="font-bold flex items-center gap-1.5">
                            <span className="truncate">{row.name}</span>
                            {row.role === 'OWNER' && <Crown className="w-3.5 h-3.5 text-[#D7B158] shrink-0" />}
                          </div>
                          <div className="text-[10.5px] font-mono opacity-65">{row.emp_code || `ID-${row.id}`}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono text-[11.5px] font-semibold">{row.email}</div>
                      {row.google_workspace_synced && (
                        <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] text-[#0E6954] font-semibold">
                          <CheckCircle2 className="w-3 h-3" /> Google Workspace Synced
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${roleBadgeClass(row.role)}`}>
                        {row.role}
                      </span>
                      <div className="text-[11px] opacity-75 mt-0.5 truncate max-w-[190px]">
                        {row.title || ROLE_LABELS[row.role]}
                      </div>
                    </td>
                    {!compact && (
                      <td className="py-2.5 pr-3 font-mono text-[11px] opacity-80">
                        {row.phone || '—'}
                      </td>
                    )}
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={row.active ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    {isOwner && (
                      <td className="py-2.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <ActionButton
                            variant="secondary"
                            size="sm"
                            icon={<Edit3 className="w-3 h-3" />}
                            onClick={() => openEditModal(row)}
                            data-testid={`edit-staff-${row.id}`}
                          >
                            Edit
                          </ActionButton>
                          {row.role !== 'OWNER' && (
                            <ActionButton
                              variant="secondary"
                              size="sm"
                              icon={<Sliders className="w-3 h-3" />}
                              onClick={() => void openPermissionsModal(row)}
                              data-testid={`perms-staff-${row.id}`}
                            >
                              Permissions
                            </ActionButton>
                          )}
                          <ActionButton
                            variant="gold"
                            size="sm"
                            icon={<KeyRound className="w-3 h-3" />}
                            onClick={() => {
                              setPwTarget(row);
                              setNewPassword('');
                              setShowResetPw(false);
                            }}
                            data-testid={`reset-pw-staff-${row.id}`}
                          >
                            Password
                          </ActionButton>
                          {String(row.id) !== String(user?.id) && (
                            <ActionButton
                              variant="secondary"
                              size="sm"
                              icon={row.active ? <UserMinus className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                              onClick={() => handleToggleActive(row)}
                            >
                              {row.active ? 'Deactivate' : 'Activate'}
                            </ActionButton>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Add Staff Member Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] pb-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#0E6954]" />
                  Add New Betterway Staff Member
                </h3>
                <p className="text-[11px] text-[var(--bwos-muted,#516075)]">
                  Provision a live account on @{domain} with instant RBAC &amp; Digital Card sync.
                </p>
              </div>
              <button type="button" onClick={() => setAddOpen(false)} className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStaff} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Display Name *</label>
                  <input
                    required
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    placeholder="e.g. Senior Mortgage Advisor 3"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Role *</label>
                  <select
                    value={addRole}
                    onChange={(e) => {
                      const r = e.target.value as BwRole;
                      setAddRole(r);
                      if (!addTitle || Object.values(ROLE_LABELS).includes(addTitle)) {
                        setAddTitle(ROLE_LABELS[r]);
                      }
                    }}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    {BW_ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r} — {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold">Corporate Email *</label>
                  <button
                    type="button"
                    onClick={() => setAddEmail((prev) => applyDomainSuffix(prev || addName.toLowerCase().replace(/[^a-z0-9]+/g, '.'), domain))}
                    className="text-[10.5px] font-bold text-[#0E6954] hover:underline cursor-pointer"
                  >
                    Auto-append @{domain}
                  </button>
                </div>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    required
                    value={addEmail}
                    onChange={(e) => setAddEmail(e.target.value)}
                    placeholder={`advisor3@${domain}`}
                    className="w-full h-9 pl-8 pr-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Job Title / Designation</label>
                  <input
                    value={addTitle}
                    onChange={(e) => setAddTitle(e.target.value)}
                    placeholder="Senior Mortgage Advisor"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">UAE Phone / WhatsApp</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                    <input
                      value={addPhone}
                      onChange={(e) => setAddPhone(e.target.value)}
                      placeholder="+971 55 155 4680"
                      className="w-full h-9 pl-8 pr-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Initial Password * (min 8 characters)</label>
                <div className="relative">
                  <input
                    required
                    minLength={8}
                    type={showAddPw ? 'text' : 'password'}
                    value={addPassword}
                    onChange={(e) => setAddPassword(e.target.value)}
                    placeholder="Enter strong password"
                    className="w-full h-9 pl-3 pr-9 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddPw((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    {showAddPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-black/10 overflow-hidden">
                    <div className={`h-full transition-all ${addStrength.color}`} style={{ width: `${addStrength.score}%` }} />
                  </div>
                  <span className="text-[10.5px] font-semibold opacity-75">{addStrength.label}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" size="sm" loading={savingAdd} icon={<Plus className="w-3.5 h-3.5" />}>
                  Create Staff Account
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] pb-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-[#0E6954]" />
                  Edit Staff Account — {editing.emp_code || `#${editing.id}`}
                </h3>
                <p className="text-[11px] text-[var(--bwos-muted,#516075)]">
                  Changes sync live across OS greetings, HR 360° dossiers, and Digital Business Cards.
                </p>
              </div>
              <button type="button" onClick={() => setEditing(null)} className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Display Name *</label>
                  <input
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Role *</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as BwRole)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  >
                    {BW_ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r} — {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold">Corporate Email *</label>
                  <button
                    type="button"
                    onClick={() => setEditEmail((prev) => applyDomainSuffix(prev, domain))}
                    className="text-[10.5px] font-bold text-[#0E6954] hover:underline cursor-pointer"
                  >
                    Use @{domain}
                  </button>
                </div>
                <input
                  required
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Job Title / Designation</label>
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Phone / WhatsApp</label>
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="accent-[#0E6954]"
                />
                Account Active (uncheck to suspend login access)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton type="button" variant="secondary" size="sm" onClick={() => setEditing(null)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" size="sm" loading={savingEdit} icon={<Save className="w-3.5 h-3.5" />}>
                  Save Changes
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change / Reset Password Modal */}
      {pwTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] pb-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#D7B158]" />
                  Reset Password — {pwTarget.name}
                </h3>
                <p className="text-[11px] font-mono text-[var(--bwos-muted,#516075)]">{pwTarget.email}</p>
              </div>
              <button type="button" onClick={() => setPwTarget(null)} className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">New Password * (min 8 characters)</label>
                <div className="relative">
                  <input
                    required
                    minLength={8}
                    type={showResetPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new strong password"
                    className="w-full h-9 pl-3 pr-9 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPw((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-black/10 overflow-hidden">
                    <div className={`h-full transition-all ${resetStrength.color}`} style={{ width: `${resetStrength.score}%` }} />
                  </div>
                  <span className="text-[10.5px] font-semibold opacity-75">{resetStrength.label}</span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Changing this password immediately invalidates all prior sessions and mobile tokens via cryptographic fingerprint (`pv`) rotation.
                </span>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <ActionButton type="button" variant="secondary" size="sm" onClick={() => setPwTarget(null)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="gold" size="sm" loading={savingPw} icon={<KeyRound className="w-3.5 h-3.5" />}>
                  Update Password &amp; Revoke Sessions
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Per-User RBAC Access Permissions Modal */}
      {permTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] pb-3 gap-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#0E6954]" />
                  Exact Access Policy — {permTarget.name} ({permTarget.role})
                </h3>
                <p className="text-[11px] font-mono text-[var(--bwos-muted,#516075)] mt-0.5">
                  {permTarget.email} · {permVisibleFolders.reduce((s, f) => s + f.items.length, 0)} visible desks across{' '}
                  {permVisibleFolders.length} folders
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/admin/roles?tab=staff&userId=${permTarget.id}`}
                  onClick={() => setPermTarget(null)}
                  className="text-[11px] font-semibold text-[#0E6954] hover:underline"
                >
                  Open Full Matrix →
                </Link>
                <button type="button" onClick={() => setPermTarget(null)} className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {loadingPerms ? (
              <SkeletonRows rows={5} />
            ) : (
              <>
                <div className="rounded-xl border border-[#0E6954]/25 bg-[#0E6954]/5 p-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-[#0E6954] dark:text-[#D7B158]">Visible Sidebar Preview</div>
                  <div className="flex flex-wrap gap-1.5">
                    {permVisibleFolders.map((f) => (
                      <span
                        key={f.id}
                        className="px-2 py-0.5 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))]"
                      >
                        <strong>{f.title}</strong> ({f.items.length})
                      </span>
                    ))}
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    type="search"
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                    placeholder="Search permissions…"
                    className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                  {RBAC_MODULES.map((mod) => {
                    const q = permSearch.trim().toLowerCase();
                    const list = RBAC_PERMISSIONS.filter(
                      (p) =>
                        p.moduleId === mod.id &&
                        (!q || `${p.label} ${p.description} ${p.key}`.toLowerCase().includes(q)),
                    );
                    if (!list.length) return null;
                    return (
                      <div key={mod.id} className="space-y-1.5">
                        <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#0E6954]">{mod.title}</div>
                        {list.map((perm) => {
                          const ov = permDraft[perm.key];
                          const state: 'inherit' | 'allow' | 'deny' =
                            ov === true ? 'allow' : ov === false ? 'deny' : 'inherit';
                          const roleVal =
                            typeof permRoleOverrides[perm.key] === 'boolean'
                              ? permRoleOverrides[perm.key]
                              : Boolean(permRoleDefaults[perm.key]);
                          return (
                            <div
                              key={perm.key}
                              className="p-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]/75 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold">{perm.label}</div>
                                <div className="text-[10.5px] opacity-70">{perm.description}</div>
                              </div>
                              {perm.ownerLocked ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/5 text-[10px] font-semibold opacity-70">
                                  <Lock className="w-3 h-3" /> Owner Only
                                </span>
                              ) : (
                                <div className="inline-flex rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] overflow-hidden shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setPermDraft((p) => ({ ...p, [perm.key]: null }))}
                                    className={`px-2 py-1 text-[10px] font-bold cursor-pointer ${
                                      state === 'inherit' ? 'bg-[#070E1A] text-white' : 'bg-[var(--bwos-surface,#FFFFFF)] opacity-75'
                                    }`}
                                  >
                                    Inherit ({roleVal ? '✓' : '—'})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPermDraft((p) => ({ ...p, [perm.key]: true }))}
                                    className={`px-2 py-1 text-[10px] font-bold inline-flex items-center gap-0.5 border-x border-[var(--bwos-border,rgba(7,14,26,0.12))] cursor-pointer ${
                                      state === 'allow' ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface,#FFFFFF)] opacity-75'
                                    }`}
                                  >
                                    <Check className="w-3 h-3" /> Allow
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPermDraft((p) => ({ ...p, [perm.key]: false }))}
                                    className={`px-2 py-1 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer ${
                                      state === 'deny' ? 'bg-rose-600 text-white' : 'bg-[var(--bwos-surface,#FFFFFF)] opacity-75'
                                    }`}
                                  >
                                    <X className="w-3 h-3" /> Deny
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                  <ActionButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    disabled={savingPerms}
                    onClick={() => void handleResetStaffPerms()}
                  >
                    Reset to Role Default
                  </ActionButton>
                  <div className="flex items-center gap-2">
                    <ActionButton type="button" variant="secondary" size="sm" onClick={() => setPermTarget(null)}>
                      Cancel
                    </ActionButton>
                    <ActionButton
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={savingPerms}
                      icon={<Save className="w-3.5 h-3.5" />}
                      onClick={() => void handleSaveStaffPerms()}
                    >
                      Save Staff Access
                    </ActionButton>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
