import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Lock, Minus, Printer } from 'lucide-react';
import { BW_ALL_ROLES, type BwRole } from '@shared/bw-staff-access';
import { BW_DET_LICENCE, BW_DUL_NUMBER } from '@shared/corporate-footer';
import { resolveOpenEntities } from '@shared/entity-access';
import { departmentForRole, DEPARTMENTS, RBAC_MODULES, RBAC_PERMISSIONS, RBAC_ROLES, resolveEffectiveRbac } from '@shared/rbac-matrix';
import { previewSidebarFoldersForRbac } from '../../bw/nav';
import { apiGet } from '../../lib/api';
import { useLiveReload } from '../../lib/live';
import { useMeta } from '../../lib/meta';
import { SectionCard } from '../../ui/kit';
import { CorporateActionButton } from '../motion/CorporatePrimitives21';
import { DocumentPreviewStudio, type StudioDocumentPayload } from '../studio/DocumentPreviewStudio';

interface StaffAccess {
  id: number;
  name: string;
  designation: string;
  active: boolean;
  department: string | null;
}

const ACCESS = Object.fromEntries(BW_ALL_ROLES.map((r) => [r, resolveEffectiveRbac(r)])) as Record<BwRole, Record<string, boolean>>;
const roleMeta = (role: BwRole) => RBAC_ROLES.find((r) => r.role === role)!;

function auditDocument(): StudioDocumentPayload {
  const today = new Date().toISOString().slice(0, 10);
  return {
    title: 'Access by Role and Department',
    docCategory: 'Access Control & Governance Audit',
    referenceCode: `BW-RBAC-${today.replace(/-/g, '')}`,
    issueDate: today,
    advisorName: 'Betterway Co-Owner Governance',
    advisorTitle: `Betterway Mortgage Broker L.L.C · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}`,
    executiveSummary: `What each of the ${RBAC_ROLES.length} roles in ${DEPARTMENTS.length} departments may do. The policy is fixed in the system.`,
    metrics: [
      { label: 'Departments', value: String(DEPARTMENTS.length) },
      { label: 'Roles', value: String(RBAC_ROLES.length) },
      { label: 'Permissions', value: String(RBAC_PERMISSIONS.length) },
    ],
    sections: RBAC_MODULES.map((mod) => ({
      id: `mod_${mod.id}`,
      title: mod.title,
      type: 'table',
      headers: ['Permission', ...RBAC_ROLES.map((r) => r.shortLabel)],
      rows: RBAC_PERMISSIONS.filter((p) => p.moduleId === mod.id).map((p) => [p.label, ...RBAC_ROLES.map((r) => (ACCESS[r.role][p.key] ? 'YES' : '—'))]),
    })),
  };
}

/** The fixed access policy: pick a department to see its people, the desks they open and what they may do there. */
export function RbacMatrixPanel() {
  const { isOwner } = useMeta();
  const [params, setParams] = useSearchParams();
  const asked = params.get('role') as BwRole | null;
  const role: BwRole = asked && BW_ALL_ROLES.includes(asked) ? asked : 'ADVISOR';
  const department = departmentForRole(role)!;
  const [staff, setStaff] = useState<StaffAccess[]>([]);
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const load = React.useCallback(async () => {
    if (!isOwner) return;
    const res = await apiGet<{ users?: StaffAccess[] }>('/api/admin/rbac/users').catch(() => null);
    if (res?.users) setStaff(res.users);
  }, [isOwner]);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['users']);

  const folders = useMemo(() => previewSidebarFoldersForRbac(role, ACCESS[role], resolveOpenEntities(role)), [role]);
  const people = staff.filter((s) => s.active && s.department === department.id);
  const choose = (next: BwRole) => setParams({ role: next }, { replace: true });

  return (
    <div className="space-y-4" data-testid="rbac-matrix-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="inline-flex items-center gap-2 text-sm">
          <Lock className="w-4 h-4 text-[#8A6A1F] shrink-0" /> Fixed for everyone. No exceptions can be added for one role or person.
        </p>
        <CorporateActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={() => setStudioDoc(auditDocument())}>
          Print access list
        </CorporateActionButton>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {DEPARTMENTS.map((d) => {
          const selected = d.id === department.id;
          return (
            <button
              key={d.id}
              type="button"
              aria-pressed={selected}
              data-testid={`department-${d.id}`}
              onClick={() => choose(d.roles[0]!)}
              className={`p-4 rounded-2xl border text-left cursor-pointer ${
                selected ? 'border-[#0E6954] bg-[#0E6954]/10' : 'border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)]'
              }`}
            >
              <div className="font-bold text-sm">{d.label}</div>
              <div className="text-xs mt-1 text-[var(--bwos-muted,#5E6B7B)]">{d.summary}</div>
            </button>
          );
        })}
      </div>

      {department.roles.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {department.roles.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === role}
              onClick={() => choose(r)}
              className={`h-9 px-4 rounded-full text-sm font-semibold cursor-pointer border ${
                r === role ? 'bg-[#0E6954] text-white border-[#0E6954]' : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.14))]'
              }`}
            >
              {roleMeta(r).label}
            </button>
          ))}
        </div>
      )}

      {isOwner && (
        <SectionCard title={`People in ${department.label}`}>
          <p className="text-sm">{people.length ? people.map((s) => `${s.name}${s.designation ? ` (${s.designation})` : ''}`).join(', ') : 'Nobody is in this department yet.'}</p>
        </SectionCard>
      )}

      <SectionCard title={`Desks the ${roleMeta(role).label} opens`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {folders.map((f) => (
            <div key={f.id}>
              <div className="font-bold text-sm">{f.title}</div>
              <p className="text-xs mt-1 leading-relaxed">{f.items.map((i) => i.label).join(', ')}</p>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title={`What the ${roleMeta(role).label} may do`}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5">
          {RBAC_MODULES.map((mod) => (
            <div key={mod.id}>
              <div className="font-bold text-sm mb-2">{mod.title}</div>
              <ul className="space-y-1.5">
                {RBAC_PERMISSIONS.filter((p) => p.moduleId === mod.id).map((p) => {
                  const ok = ACCESS[role][p.key];
                  return (
                    <li key={p.key} className={`flex items-start gap-2 text-xs ${ok ? '' : 'text-[var(--bwos-muted,#5E6B7B)]'}`}>
                      {ok ? <Check className="w-4 h-4 text-[#0E6954] shrink-0" aria-label="Allowed" /> : <Minus className="w-4 h-4 shrink-0" aria-label="Not allowed" />}
                      <span>{p.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </SectionCard>

      {studioDoc && <DocumentPreviewStudio open document={studioDoc} onClose={() => setStudioDoc(null)} />}
    </div>
  );
}
