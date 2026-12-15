import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, Printer, RotateCcw, Save, Search, ShieldCheck } from 'lucide-react';
import type { BwRole } from '@shared/bw-staff-access';
import {
  buildDefaultRbacMatrix,
  RBAC_MODULES,
  RBAC_PERMISSIONS,
  RBAC_ROLES,
  type RbacMatrixState,
  type RbacModuleId,
} from '@shared/rbac-matrix';
import { BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import { apiGet, apiPut } from '../../lib/api';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  SpotlightSurface,
} from '../motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../os/UiKit';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../studio/DocumentPreviewStudio';

export function RbacMatrixPanel() {
  const toast = useToast();
  const [matrix, setMatrix] = useState<RbacMatrixState>(() => buildDefaultRbacMatrix());
  const [overrides, setOverrides] = useState<Record<string, Record<string, boolean>>>({});
  const [canEdit, setCanEdit] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [moduleFilter, setModuleFilter] = useState<'all' | RbacModuleId>('all');
  const [searchQ, setSearchQ] = useState('');
  const [highlightRole, setHighlightRole] = useState<'ALL' | BwRole>('ALL');
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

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

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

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

  function toggleGrant(role: BwRole, permKey: string, ownerLocked?: boolean) {
    if (!canEdit) {
      toast.warn('Only Co-Owners may edit custom RBAC overrides');
      return;
    }
    if (role === 'OWNER' && ownerLocked) {
      toast.warn('Core Co-Owner sovereignty permission is locked');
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
      toast.success('40-Permission RBAC overrides persisted to governance ledger');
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
      toast.success('RBAC matrix reset to canonical Betterway defaults');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  function printGovernanceAudit() {
    setStudioDoc({
      title: 'Governance RBAC Audit Matrix — 7 Betterway Roles × 40 Permissions',
      docCategory: 'Access Control & Governance Audit',
      referenceCode: `BW-RBAC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      issueDate: new Date().toISOString().slice(0, 10),
      advisorName: 'Betterway Co-Owner Governance',
      advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
      executiveSummary: `Complete corporate access control matrix auditing 7 Betterway roles across 40 granular permissions in 7 operational modules (${overrideCount} custom owner override(s) active).`,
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

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Betterway Roles" value={RBAC_ROLES.length} hint="Tier 1 Owner to Tier 4 Advisor" tone="navy" />
        <MetricTile label="Granular Permissions" value={RBAC_PERMISSIONS.length} hint="Across 7 core modules" tone="emerald" />
        <MetricTile label="Owner Overrides" value={overrideCount} hint={canEdit ? 'Co-Owner Editable' : 'Read-Only View'} tone="gold" />
        <MetricTile
          label="Filtered Controls"
          value={`${filteredPermissions.length} / ${RBAC_PERMISSIONS.length}`}
          hint={highlightRole === 'ALL' ? 'Comparing all 7 roles' : `Highlighting ${highlightRole}`}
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
                <span className="font-mono text-xs font-bold text-[#0E6954]">{granted}/40</span>
                {r.role === 'OWNER' && <Lock className="w-3 h-3 text-[#D7B158]" />}
              </div>
            </button>
          );
        })}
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
                placeholder="Search 40 permissions…"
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
          <div className="flex flex-wrap items-center gap-2">
            <CorporateActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={printGovernanceAudit}>
              Printable RBAC Audit Matrix
            </CorporateActionButton>
            {canEdit && (
              <>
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
                >
                  Save Overrides
                </CorporateActionButton>
              </>
            )}
          </div>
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
                          const locked = r.role === 'OWNER' && Boolean(perm.ownerLocked);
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
                                title={`${r.label}: ${perm.label} (${checked ? 'Granted' : 'Denied'})`}
                                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center font-bold text-xs transition-all ${
                                  checked
                                    ? 'bg-[#0E6954] text-white shadow-sm'
                                    : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-muted,#516075)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                                } ${isOv ? 'ring-2 ring-[#D7B158]' : ''} ${!canEdit || locked ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer hover:scale-105'}`}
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

      {studioDoc && <DocumentPreviewStudio open={Boolean(studioDoc)} document={studioDoc} onClose={() => setStudioDoc(null)} />}
    </div>
  );
}
