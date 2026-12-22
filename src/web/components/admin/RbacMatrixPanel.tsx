import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  Eye,
  Lock,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type { BwRole } from '@shared/bw-staff-access';
import {
  buildDefaultRbacMatrix,
  RBAC_MODULES,
  RBAC_PERMISSIONS,
  RBAC_ROLES,
  resolveEffectiveRbac,
  type RbacMatrixState,
  type RbacModuleId,
  type RbacUserOverrideMap,
} from '@shared/rbac-matrix';
import { BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import { resolveOpenEntities } from '@shared/entity-access';
import { previewSidebarFoldersForRbac } from '../../bw/nav';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  SpotlightSurface,
} from '../motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../studio/DocumentPreviewStudio';

type PanelTab = 'roles' | 'staff';

interface StaffRbacSummary {
  id: number;
  emp_code: string;
  name: string;
  email: string;
  designation: string;
  active: boolean;
  role: BwRole;
  isOwner: boolean;
  overrideCount: number;
  allowOverrides: number;
  denyOverrides: number;
  effectiveGrantedCount: number;
  totalPermissions: number;
}

interface StaffRbacDetail {
  user: {
    id: number;
    emp_code: string;
    name: string;
    email: string;
    designation: string;
    active: boolean;
    role: BwRole;
    isOwner: boolean;
  };
  roleDefaults: Record<string, boolean>;
  roleOverrides: Record<string, boolean>;
  userOverrides: RbacUserOverrideMap;
  effective: Record<string, boolean>;
}

export function RbacMatrixPanel() {
  const toast = useToast();
  const { refreshMeta } = useMeta();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab: PanelTab = searchParams.get('tab') === 'staff' ? 'staff' : 'roles';
  const initialUserId = searchParams.get('userId') ? Number(searchParams.get('userId')) : null;

  const [activeTab, setActiveTab] = useState<PanelTab>(initialTab);
  const [matrix, setMatrix] = useState<RbacMatrixState>(() => buildDefaultRbacMatrix());
  const [overrides, setOverrides] = useState<Record<string, Record<string, boolean>>>({});
  const [canEdit, setCanEdit] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [moduleFilter, setModuleFilter] = useState<'all' | RbacModuleId>('all');
  const [searchQ, setSearchQ] = useState('');
  const [highlightRole, setHighlightRole] = useState<'ALL' | BwRole>('ADVISOR');
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  // Per-User Staff Access Overrides state
  const [staffList, setStaffList] = useState<StaffRbacSummary[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(initialUserId);
  const [staffDetail, setStaffDetail] = useState<StaffRbacDetail | null>(null);
  const [userDraftOverrides, setUserDraftOverrides] = useState<Record<string, boolean | null>>({});
  const [userDirty, setUserDirty] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [loadingStaff, setLoadingStaff] = useState(false);

  const loadMatrix = useCallback(async () => {
    try {
      const res = await apiGet<{
        matrix?: RbacMatrixState;
        overrides?: Record<string, Record<string, boolean>>;
        canEdit?: boolean;
      }>('/api/admin/rbac-matrix');
      if (res?.matrix) setMatrix(res.matrix);
      if (res?.overrides) setOverrides(res.overrides);
      setCanEdit(Boolean(res?.canEdit));
      setDirty(false);
    } catch {
      // keep default matrix cleanly
    }
  }, []);

  const loadStaffList = useCallback(async () => {
    setLoadingStaff(true);
    try {
      const res = await apiGet<{ users?: StaffRbacSummary[] }>('/api/admin/rbac/users');
      const list = Array.isArray(res?.users) ? res.users : [];
      setStaffList(list);
      setSelectedUserId((prev) => {
        if (prev && list.some((u) => u.id === prev)) return prev;
        const firstNonOwner = list.find((u) => !u.isOwner && u.active);
        return firstNonOwner?.id ?? list[0]?.id ?? null;
      });
    } catch {
      setStaffList([]);
    } finally {
      setLoadingStaff(false);
    }
  }, []);

  const loadStaffDetail = useCallback(async (uid: number) => {
    try {
      const res = await apiGet<StaffRbacDetail>(`/api/admin/rbac/users/${uid}`);
      if (res?.user) {
        setStaffDetail(res);
        setUserDraftOverrides({ ...(res.userOverrides || {}) });
        setUserDirty(false);
      }
    } catch (err) {
      toast.error(err);
    }
  }, [toast]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  useEffect(() => {
    if (canEdit && activeTab === 'staff') {
      loadStaffList();
    }
  }, [canEdit, activeTab, loadStaffList]);

  useEffect(() => {
    if (canEdit && activeTab === 'staff' && selectedUserId) {
      loadStaffDetail(selectedUserId);
    }
  }, [canEdit, activeTab, selectedUserId, loadStaffDetail]);

  const filteredPermissions = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return RBAC_PERMISSIONS.filter((p) => {
      if (moduleFilter !== 'all' && p.moduleId !== moduleFilter) return false;
      if (!q) return true;
      return `${p.label} ${p.description} ${p.key}`.toLowerCase().includes(q);
    });
  }, [moduleFilter, searchQ]);

  const overrideCount = useMemo(() => {
    return Object.values(overrides).reduce((acc, map) => acc + Object.keys(map || {}).length, 0);
  }, [overrides]);

  const previewRole: BwRole = highlightRole === 'ALL' ? 'ADVISOR' : highlightRole;
  const roleVisibleFolders = useMemo(
    () => previewSidebarFoldersForRbac(previewRole, matrix[previewRole] || {}, resolveOpenEntities(previewRole, overrides)),
    [previewRole, matrix, overrides],
  );
  const roleVisibleDeskCount = useMemo(
    () => roleVisibleFolders.reduce((sum, f) => sum + f.items.length, 0),
    [roleVisibleFolders],
  );

  // Live effective permissions preview for the selected employee
  const cleanDraftOverrides = useMemo(() => {
    const cleanOv: RbacUserOverrideMap = {};
    for (const [k, v] of Object.entries(userDraftOverrides)) {
      if (typeof v === 'boolean') cleanOv[k] = v;
    }
    return cleanOv;
  }, [userDraftOverrides]);

  const draftEffectiveForStaff = useMemo(() => {
    if (!staffDetail) return {};
    return resolveEffectiveRbac(
      staffDetail.user.role,
      { [staffDetail.user.role]: staffDetail.roleOverrides },
      cleanDraftOverrides,
    );
  }, [staffDetail, cleanDraftOverrides]);

  const staffVisibleFolders = useMemo(() => {
    if (!staffDetail) return [];
    const { role } = staffDetail.user;
    return previewSidebarFoldersForRbac(
      role,
      draftEffectiveForStaff,
      resolveOpenEntities(role, { [role]: staffDetail.roleOverrides }, cleanDraftOverrides),
    );
  }, [staffDetail, draftEffectiveForStaff, cleanDraftOverrides]);

  const staffVisibleDeskCount = useMemo(
    () => staffVisibleFolders.reduce((sum, f) => sum + f.items.length, 0),
    [staffVisibleFolders],
  );

  const staffEffectivePermCount = useMemo(
    () => RBAC_PERMISSIONS.filter((p) => draftEffectiveForStaff[p.key] === true).length,
    [draftEffectiveForStaff],
  );

  function toggleGrant(role: BwRole, permKey: string, ownerLocked?: boolean) {
    if (!canEdit) {
      toast.warn('Only Co-Owners may edit custom RBAC overrides');
      return;
    }
    if (role === 'OWNER') {
      toast.warn('Owner accounts retain full sovereignty and cannot be restricted');
      return;
    }
    if (ownerLocked) {
      toast.warn('Owner-locked permissions cannot be granted to non-Owner roles');
      return;
    }
    const current = Boolean(matrix[role]?.[permKey]);
    const nextVal = !current;
    setMatrix((prev) => ({
      ...prev,
      [role]: { ...prev[role], [permKey]: nextVal },
    }));
    setOverrides((prev) => ({
      ...prev,
      [role]: { ...(prev[role] || {}), [permKey]: nextVal },
    }));
    setDirty(true);
  }

  async function saveOverrides() {
    setSaving(true);
    try {
      const res = await apiPut<{ matrix?: RbacMatrixState; overrides?: Record<string, Record<string, boolean>> }>(
        '/api/admin/rbac-matrix',
        { overrides },
      );
      if (res?.matrix) setMatrix(res.matrix);
      if (res?.overrides) setOverrides(res.overrides);
      setDirty(false);
      await refreshMeta();
      toast.success('Role Access Policy saved — enforced live across all matching staff seats');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  async function resetDefaults() {
    setSaving(true);
    try {
      const res = await apiPut<{ matrix?: RbacMatrixState; overrides?: Record<string, Record<string, boolean>> }>(
        '/api/admin/rbac-matrix',
        { reset: true },
      );
      if (res?.matrix) setMatrix(res.matrix);
      setOverrides({});
      setDirty(false);
      await refreshMeta();
      toast.success('Role Access Policy reset to canonical Betterway defaults');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  function setStaffPermState(permKey: string, state: 'inherit' | 'allow' | 'deny') {
    if (!staffDetail || staffDetail.user.isOwner) return;
    setUserDraftOverrides((prev) => ({
      ...prev,
      [permKey]: state === 'inherit' ? null : state === 'allow',
    }));
    setUserDirty(true);
  }

  async function saveStaffOverrides() {
    if (!staffDetail) return;
    setSavingUser(true);
    try {
      await apiPut(`/api/admin/rbac/users/${staffDetail.user.id}`, {
        overrides: userDraftOverrides,
      });
      toast.success(`Saved exact visible access for ${staffDetail.user.name}`);
      await Promise.all([loadStaffDetail(staffDetail.user.id), loadStaffList()]);
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingUser(false);
    }
  }

  async function resetStaffOverrides() {
    if (!staffDetail) return;
    setSavingUser(true);
    try {
      await apiPost(`/api/admin/rbac/users/${staffDetail.user.id}/reset`, {});
      toast.success(`Reset ${staffDetail.user.name} to ${staffDetail.user.role} role policy`);
      await Promise.all([loadStaffDetail(staffDetail.user.id), loadStaffList()]);
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingUser(false);
    }
  }

  function printGovernanceAudit() {
    setStudioDoc({
      title: `Governance RBAC Audit Matrix — 7 Betterway Roles × ${RBAC_PERMISSIONS.length} Permissions`,
      docCategory: 'Access Control & Governance Audit',
      referenceCode: `BW-RBAC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      issueDate: new Date().toISOString().slice(0, 10),
      advisorName: 'Betterway Co-Owner Governance',
      advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
      executiveSummary: `Complete corporate access control matrix auditing 7 Betterway roles across ${RBAC_PERMISSIONS.length} granular permissions in 7 operational modules (${overrideCount} custom role override(s) active).`,
      metrics: [
        { label: 'Corporate Roles', value: String(RBAC_ROLES.length) },
        { label: 'Granular Permissions', value: String(RBAC_PERMISSIONS.length) },
        { label: 'Functional Modules', value: String(RBAC_MODULES.length) },
        { label: 'Owner Overrides', value: String(overrideCount) },
      ],
      sections: RBAC_MODULES.map((mod) => ({
        id: `mod_${mod.id}`,
        title: mod.title,
        type: 'table',
        headers: ['Permission', ...RBAC_ROLES.map((r) => r.shortLabel)],
        rows: RBAC_PERMISSIONS.filter((p) => p.moduleId === mod.id).map((p) => [
          p.label,
          ...RBAC_ROLES.map((r) => (matrix[r.role]?.[p.key] ? 'YES' : '—')),
        ]),
      })),
    });
  }

  function handleTabChange(next: PanelTab) {
    setActiveTab(next);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  return (
    <div className="space-y-4" data-testid="rbac-matrix-panel">
      {/* Top 2-Mode Governance Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabRail
          layoutIdPrefix="rbac-top-mode"
          value={activeTab}
          onChange={handleTabChange}
          tabs={[
            {
              id: 'roles',
              label: 'Role Access Policy (7 Roles)',
              icon: <Sliders className="w-3.5 h-3.5" />,
              count: RBAC_PERMISSIONS.length,
            },
            ...(canEdit
              ? [
                  {
                    id: 'staff' as const,
                    label: 'Individual Staff Access Overrides',
                    icon: <UserCog className="w-3.5 h-3.5" />,
                    count: staffList.filter((s) => s.overrideCount > 0).length || undefined,
                  },
                ]
              : []),
          ]}
        />
        <CorporateActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={printGovernanceAudit}>
          Printable RBAC Audit Matrix
        </CorporateActionButton>
      </div>

      {activeTab === 'roles' ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricTile label="Betterway Roles" value={RBAC_ROLES.length} hint="Tier 1 Owner to Tier 4 Advisor" tone="navy" />
            <MetricTile label="Granular Permissions" value={RBAC_PERMISSIONS.length} hint="Enforced across API, Web & Mobile" tone="emerald" />
            <MetricTile label="Role Overrides" value={overrideCount} hint={canEdit ? 'Co-Owner Editable' : 'Read-Only View'} tone="gold" />
            <MetricTile
              label={`${previewRole} Visible Desks`}
              value={`${roleVisibleDeskCount} desks`}
              hint={`${roleVisibleFolders.length} sidebar folders visible`}
              tone="default"
            />
          </div>

          {/* Role Summary Comparison Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {RBAC_ROLES.map((r) => {
              const granted = RBAC_PERMISSIONS.filter((p) => Boolean(matrix[r.role]?.[p.key])).length;
              const isHl = highlightRole === r.role;
              return (
                <button
                  key={r.role}
                  type="button"
                  onClick={() => setHighlightRole(isHl ? 'ALL' : r.role)}
                  className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                    isHl
                      ? 'border-[#0E6954] bg-[#0E6954]/12 shadow-sm'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-65">{r.tier}</div>
                  <div className="text-xs font-bold mt-0.5 truncate">{r.shortLabel}</div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#0E6954]">
                      {granted}/{RBAC_PERMISSIONS.length}
                    </span>
                    {r.role === 'OWNER' && <Lock className="w-3 h-3 text-[#D7B158]" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Live Visible Desks Preview for Selected Role */}
          <div className="rounded-2xl border border-[#0E6954]/25 bg-[#0E6954]/5 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0E6954] dark:text-[#D7B158]">
                <Eye className="w-4 h-4" />
                <span>
                  Live Sidebar Preview for {RBAC_ROLES.find((r) => r.role === previewRole)?.label || previewRole}
                </span>
              </div>
              <span className="text-[11px] font-mono font-semibold opacity-75">
                {roleVisibleFolders.length} folders · {roleVisibleDeskCount} visible desks (click any role card above to preview)
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {roleVisibleFolders.map((folder) => (
                <div
                  key={folder.id}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[11px]"
                >
                  <span className="font-bold text-[#0E6954] dark:text-[#D7B158]">{folder.title}:</span>{' '}
                  <span className="opacity-80">{folder.items.map((i) => i.label).join(' · ')}</span>
                </div>
              ))}
            </div>
          </div>

          <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                <div className="relative flex-1 max-w-xs">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    type="search"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder={`Search ${RBAC_PERMISSIONS.length} permissions…`}
                    className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
                {highlightRole !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setHighlightRole('ALL')}
                    className="h-9 px-3 rounded-xl text-xs font-bold bg-[#0E6954]/10 text-[#0E6954] cursor-pointer"
                  >
                    Clear Role Highlight ({highlightRole}) ×
                  </button>
                )}
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <CorporateActionButton
                    variant="secondary"
                    size="sm"
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    disabled={saving}
                    onClick={resetDefaults}
                  >
                    Reset Defaults
                  </CorporateActionButton>
                  <CorporateActionButton
                    variant="primary"
                    size="sm"
                    icon={<Save className="w-3.5 h-3.5" />}
                    loading={saving}
                    disabled={!dirty}
                    onClick={saveOverrides}
                    data-testid="save-rbac-policy-btn"
                  >
                    Save Policy
                  </CorporateActionButton>
                </div>
              )}
            </div>

            <AnimatedTabRail
              layoutIdPrefix="rbac-module-tabs"
              value={moduleFilter}
              onChange={setModuleFilter}
              tabs={[
                { id: 'all', label: 'All 7 Modules', count: RBAC_PERMISSIONS.length },
                ...RBAC_MODULES.map((m) => ({
                  id: m.id,
                  label: m.shortLabel,
                  count: RBAC_PERMISSIONS.filter((p) => p.moduleId === m.id).length,
                })),
              ]}
            />

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[var(--bwos-muted,#516075)]">
                    <th className="py-2.5 pr-3 min-w-[240px]">Module / Granular Permission</th>
                    {RBAC_ROLES.map((r) => (
                      <th
                        key={r.role}
                        className={`py-2.5 px-2 text-center whitespace-nowrap ${
                          highlightRole === r.role ? 'bg-[#0E6954]/10 text-[#0E6954] rounded-t-lg' : ''
                        }`}
                      >
                        {r.shortLabel}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {RBAC_MODULES.filter((m) => moduleFilter === 'all' || m.id === moduleFilter).map((mod) => {
                    const modPerms = filteredPermissions.filter((p) => p.moduleId === mod.id);
                    if (modPerms.length === 0) return null;
                    return (
                      <React.Fragment key={mod.id}>
                        <tr className="bg-[var(--bwos-surface-2,#F6F4EF)]">
                          <td colSpan={RBAC_ROLES.length + 1} className="py-2 px-3 font-bold text-[#0E6954] flex items-center gap-2">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{mod.title}</span>
                            <span className="text-[10.5px] font-normal opacity-75">— {mod.description}</span>
                          </td>
                        </tr>
                        {modPerms.map((perm) => (
                          <tr
                            key={perm.key}
                            className="border-b border-[var(--bwos-border,rgba(7,14,26,0.06))] hover:bg-[var(--bwos-surface-2,#F6F4EF)]/40"
                          >
                            <td className="py-2.5 pr-3">
                              <div className="font-semibold flex items-center gap-1.5">
                                <span>{perm.label}</span>
                                {perm.ownerLocked && <StatusPill label="Owner Locked" tone="gold" />}
                              </div>
                              <div className="text-[10.5px] opacity-70">{perm.description}</div>
                            </td>
                            {RBAC_ROLES.map((r) => {
                              const checked = Boolean(matrix[r.role]?.[perm.key]);
                              const locked = r.role === 'OWNER' || Boolean(perm.ownerLocked);
                              const isOv = typeof overrides[r.role]?.[perm.key] === 'boolean';
                              return (
                                <td
                                  key={`${perm.key}-${r.role}`}
                                  className={`py-2.5 px-2 text-center ${highlightRole === r.role ? 'bg-[#0E6954]/8' : ''}`}
                                >
                                  <button
                                    type="button"
                                    disabled={!canEdit || locked}
                                    onClick={() => toggleGrant(r.role, perm.key, perm.ownerLocked)}
                                    data-testid={`rbac-cell-${r.role}-${perm.key}`}
                                    title={`${r.label}: ${perm.label} (${checked ? 'Granted' : 'Denied'})`}
                                    className={`w-7 h-7 rounded-lg inline-flex items-center justify-center font-bold text-xs transition-all ${
                                      checked
                                        ? 'bg-[#0E6954] text-white shadow-sm'
                                        : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                                    } ${isOv ? 'ring-2 ring-[#D7B158]' : ''} ${!canEdit || locked ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer hover:scale-105'}`}
                                  >
                                    {locked ? <Lock className="w-3 h-3" /> : checked ? '✓' : '—'}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SpotlightSurface>
        </>
      ) : (
        /* Individual Staff Access Overrides Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Staff Roster Selector */}
          <div className="lg:col-span-4 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#0E6954]" />
                Select Staff Seat ({staffList.length})
              </div>
            </div>
            {loadingStaff ? (
              <div className="text-xs opacity-65 py-6 text-center">Loading staff seats…</div>
            ) : (
              <div className="space-y-1.5 max-h-[65vh] overflow-y-auto pr-1">
                {staffList.map((s) => {
                  const selected = s.id === selectedUserId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedUserId(s.id)}
                      data-testid={`rbac-staff-select-${s.id}`}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? 'border-[#0E6954] bg-[#0E6954]/10 shadow-xs'
                          : 'border-[var(--bwos-border,rgba(7,14,26,0.08))] hover:bg-[var(--bwos-surface-2,#F6F4EF)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold truncate">{s.name}</span>
                        {s.isOwner ? (
                          <StatusPill label="Owner" tone="gold" />
                        ) : s.overrideCount > 0 ? (
                          <StatusPill label={`${s.overrideCount} Custom`} tone="emerald" />
                        ) : (
                          <span className="text-[10px] font-mono opacity-65">{s.role}</span>
                        )}
                      </div>
                      <div className="text-[10.5px] font-mono opacity-70 truncate mt-0.5">{s.email}</div>
                      <div className="text-[10px] mt-1 flex items-center justify-between opacity-80">
                        <span>{s.role}</span>
                        <span className="font-mono font-bold text-[#0E6954]">
                          {s.effectiveGrantedCount}/{s.totalPermissions} granted
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Per-User 3-State Override Editor + Visible Sidebar Preview */}
          <div className="lg:col-span-8 space-y-4">
            {staffDetail ? (
              <>
                <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.08))] pb-3">
                    <div>
                      <div className="text-sm font-bold flex items-center gap-2">
                        <span>{staffDetail.user.name}</span>
                        <StatusPill label={staffDetail.user.role} tone={staffDetail.user.isOwner ? 'gold' : 'emerald'} />
                      </div>
                      <div className="text-xs font-mono opacity-70 mt-0.5">
                        {staffDetail.user.email} · {staffEffectivePermCount}/{RBAC_PERMISSIONS.length} permissions ·{' '}
                        {staffVisibleDeskCount} visible desks across {staffVisibleFolders.length} folders
                      </div>
                    </div>
                    {!staffDetail.user.isOwner && (
                      <div className="flex flex-wrap items-center gap-2">
                        <CorporateActionButton
                          variant="secondary"
                          size="sm"
                          icon={<RotateCcw className="w-3.5 h-3.5" />}
                          disabled={savingUser}
                          onClick={resetStaffOverrides}
                        >
                          Reset to Role Default
                        </CorporateActionButton>
                        <CorporateActionButton
                          variant="primary"
                          size="sm"
                          icon={<Save className="w-3.5 h-3.5" />}
                          loading={savingUser}
                          disabled={!userDirty}
                          onClick={saveStaffOverrides}
                          data-testid="save-staff-rbac-btn"
                        >
                          Save Staff Access
                        </CorporateActionButton>
                      </div>
                    )}
                  </div>

                  {/* Exact Visible Sidebar Preview for This Employee */}
                  <div className="rounded-xl border border-[#0E6954]/25 bg-[#0E6954]/5 p-3 space-y-2">
                    <div className="text-[11px] font-bold text-[#0E6954] dark:text-[#D7B158] flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5" />
                      Exact Visible Sidebar Preview for {staffDetail.user.name}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {staffVisibleFolders.map((folder) => (
                        <div
                          key={folder.id}
                          className="px-2 py-1 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[10.5px]"
                        >
                          <span className="font-bold text-[#0E6954] dark:text-[#D7B158]">{folder.title}:</span>{' '}
                          <span className="opacity-80">{folder.items.map((i) => i.label).join(', ')}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {staffDetail.user.isOwner ? (
                    <div className="p-4 rounded-xl bg-[#D7B158]/12 border border-[#D7B158]/35 text-xs flex items-center gap-2">
                      <Lock className="w-4 h-4 text-[#8F6B17] shrink-0" />
                      <span>
                        Co-Owner accounts always retain full sovereignty across all {RBAC_PERMISSIONS.length} permissions and cannot be restricted.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="relative max-w-xs">
                        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                        <input
                          type="search"
                          value={searchQ}
                          onChange={(e) => setSearchQ(e.target.value)}
                          placeholder="Filter permissions for this employee…"
                          className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                        />
                      </div>

                      <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                        {RBAC_MODULES.map((mod) => {
                          const modPerms = filteredPermissions.filter((p) => p.moduleId === mod.id);
                          if (modPerms.length === 0) return null;
                          return (
                            <div key={mod.id} className="space-y-1.5">
                              <div className="text-[11px] font-bold uppercase tracking-wider text-[#0E6954] px-1">
                                {mod.title}
                              </div>
                              {modPerms.map((perm) => {
                                const ov = userDraftOverrides[perm.key];
                                const state: 'inherit' | 'allow' | 'deny' =
                                  ov === true ? 'allow' : ov === false ? 'deny' : 'inherit';
                                const roleVal =
                                  typeof staffDetail.roleOverrides[perm.key] === 'boolean'
                                    ? staffDetail.roleOverrides[perm.key]
                                    : Boolean(staffDetail.roleDefaults[perm.key]);
                                const effectiveVal = Boolean(draftEffectiveForStaff[perm.key]);

                                return (
                                  <div
                                    key={perm.key}
                                    className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]/70 border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                                        <span>{perm.label}</span>
                                        {perm.ownerLocked && <StatusPill label="Owner Locked" tone="gold" />}
                                        {state !== 'inherit' && <StatusPill label="Custom Override" tone="emerald" />}
                                      </div>
                                      <div className="text-[10.5px] opacity-70">
                                        Role default: <strong>{roleVal ? 'Allow' : 'Deny'}</strong> · Effective:{' '}
                                        <strong className={effectiveVal ? 'text-[#0E6954]' : 'text-rose-600'}>
                                          {effectiveVal ? 'Visible & Allowed' : 'Hidden & Blocked'}
                                        </strong>
                                      </div>
                                    </div>

                                    {perm.ownerLocked ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/5 text-[10.5px] font-semibold opacity-70 shrink-0">
                                        <Lock className="w-3 h-3" /> Owner Only
                                      </span>
                                    ) : (
                                      <div className="inline-flex rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.14))] overflow-hidden shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => setStaffPermState(perm.key, 'inherit')}
                                          className={`px-2.5 py-1 text-[10.5px] font-bold cursor-pointer transition-colors ${
                                            state === 'inherit'
                                              ? 'bg-[#070E1A] text-white'
                                              : 'bg-[var(--bwos-surface,#FFFFFF)] opacity-75 hover:opacity-100'
                                          }`}
                                        >
                                          Inherit ({roleVal ? '✓' : '—'})
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setStaffPermState(perm.key, 'allow')}
                                          className={`px-2.5 py-1 text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer border-x border-[var(--bwos-border,rgba(7,14,26,0.12))] transition-colors ${
                                            state === 'allow'
                                              ? 'bg-[#0E6954] text-white'
                                              : 'bg-[var(--bwos-surface,#FFFFFF)] opacity-75 hover:opacity-100'
                                          }`}
                                        >
                                          <Check className="w-3 h-3" /> Allow
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setStaffPermState(perm.key, 'deny')}
                                          className={`px-2.5 py-1 text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer transition-colors ${
                                            state === 'deny'
                                              ? 'bg-rose-600 text-white'
                                              : 'bg-[var(--bwos-surface,#FFFFFF)] opacity-75 hover:opacity-100'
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
                    </>
                  )}
                </SpotlightSurface>
              </>
            ) : (
              <div className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-8 text-center text-xs opacity-70">
                Select a staff seat on the left to configure exact visible modules and per-user access overrides.
              </div>
            )}
          </div>
        </div>
      )}

      {studioDoc && <DocumentPreviewStudio open={Boolean(studioDoc)} document={studioDoc} onClose={() => setStudioDoc(null)} />}
    </div>
  );
}
