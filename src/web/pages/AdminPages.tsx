import React, { useCallback, useEffect, useState } from 'react';
import { Database, Download, Plus, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { apiGet, apiPatch, apiPost, apiPut, downloadAuthFile, downloadAuthPostFile } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';
import { RbacMatrixPanel } from '../components/admin/RbacMatrixPanel';
import { OwnerStaffManager } from '../components/admin/OwnerStaffManager';

export function AdminUsersPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Staff Accounts, Roles & Password Manager"
        subtitle="Manage all @betterwaymortgages.ae Owner and Staff seats — edit names, emails, roles, job titles, phone numbers, and passwords with instant session rotation."
      />
      <OwnerStaffManager />
    </div>
  );
}

export function AdminRolesPage() {
  const toast = useToast();
  const [roles, setRoles] = useState<Array<{ id: number; name: string; description?: string; permissions_json?: string; active?: number }>>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [descDraft, setDescDraft] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ roles?: typeof roles }>('/api/admin/roles');
      setRoles(Array.isArray(res?.roles) ? res.roles : []);
    } catch (err) {
      toast.error(err);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveRole(id: number) {
    try {
      await apiPut(`/api/admin/roles/${id}`, { description: descDraft });
      setEditingId(null);
      toast.success('Role updated');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Access Control & Governance"
        title="7 Betterway Roles × 40 Granular Permissions RBAC Checklist"
        subtitle="Interactive corporate governance permission matrix across 7 modules, owner-editable overrides & 1-click printable audit matrix."
      />
      <RbacMatrixPanel />
      <SectionCard title={`System Role Descriptions (${roles.length})`}>
        <div className="space-y-3 text-xs">
          {roles.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm">{r.name}</div>
                {editingId === r.id ? (
                  <div className="flex gap-2 mt-1">
                    <input
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-white border text-xs"
                    />
                    <ActionButton size="sm" variant="primary" onClick={() => saveRole(r.id)}>
                      Save
                    </ActionButton>
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--bwos-muted,#516075)]">{r.description || 'Standard permissions'}</div>
                )}
              </div>
              {r.name.toLowerCase() !== 'owner' && editingId !== r.id && (
                <ActionButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingId(r.id);
                    setDescDraft(r.description || '');
                  }}
                >
                  Edit Description
                </ActionButton>
              )}
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

export function AdminSettingsPage() {
  const toast = useToast();
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  useEffect(() => {
    apiGet<{ settings?: Record<string, unknown> }>('/api/admin/settings')
      .then((res) => setSettings(res?.settings || {}))
      .catch(() => undefined);
  }, []);

  async function save() {
    try {
      await apiPut('/api/admin/settings', settings);
      toast.success('System settings saved');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="System Control"
        title="System Settings"
        actions={
          <ActionButton variant="primary" size="sm" icon={<Save className="w-3.5 h-3.5" />} onClick={save}>
            Save Settings
          </ActionButton>
        }
      />
      <SectionCard title="Brokerage & Governance Parameters">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {Object.entries(settings).map(([k, v]) => (
            <div key={k}>
              <label className="block font-semibold mb-1">{k}</label>
              <input
                type="text"
                value={typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')}
                onChange={(e) => setSettings((prev) => ({ ...prev, [k]: e.target.value }))}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

export function AdminAuditPage() {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ events?: Array<Record<string, unknown>> }>('/api/admin/audit');
      setRows(Array.isArray(res?.events) ? res.events : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Security & Governance"
        title="Immutable Audit Trail"
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />
      <SectionCard title={`Recent Security & Decision Events (${rows.length})`}>
        {loading ? (
          <SkeletonRows rows={6} />
        ) : (
          <div className="space-y-2 max-h-[65vh] overflow-y-auto text-xs">
            {rows.slice(0, 80).map((r, i) => (
              <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-bold text-[#0E6954] mr-2">{String(r.action || 'EVENT')}</span>
                  <span className="font-mono text-[11px] opacity-75 mr-2">{String(r.entity || '')}</span>
                  <span>{String(r.user_name || r.actor_email || 'System')}</span>
                  {Boolean(r.summary || r.detail) && <span className="opacity-75 ml-2">— {String(r.summary || r.detail)}</span>}
                </div>
                <span className="font-mono text-[11px] opacity-70">{fmtDateTime(r.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export function AdminBackupPage() {
  const toast = useToast();
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<Record<string, unknown>>('/api/admin/backup');
      setMeta(res);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function triggerBackup() {
    setBusy(true);
    try {
      const fname = String(meta?.filename || `Betterway-Snapshot-${new Date().toISOString().slice(0, 10)}.xlsx`);
      await downloadAuthPostFile('/api/admin/backup', {}, fname);
      toast.success('Sovereign workbook snapshot downloaded');
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Disaster Recovery"
        title="Backup & Sovereign Vault"
        actions={
          <div className="flex items-center gap-2">
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadAuthFile('/api/utilities/master-backup-excel', 'Betterway-Master-Backup.xlsx')}
            >
              Export Master Excel
            </ActionButton>
            <ActionButton variant="primary" size="sm" loading={busy} icon={<Database className="w-3.5 h-3.5" />} onClick={triggerBackup}>
              Generate & Download Snapshot
            </ActionButton>
          </div>
        }
      />

      <NoticePanel
        tone="info"
        title="Co-Owner Disaster Recovery Policy"
        message="Database snapshots are cryptographically signed (SHA-256) and exported alongside complete multi-sheet Betterway Excel workbooks."
      />

      <SectionCard title="Live Snapshot Summary" actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <div className="opacity-70">Latest Workbook</div>
            <div className="font-mono font-bold mt-0.5 truncate">{String(meta?.filename || 'Ready')}</div>
          </div>
          {meta &&
            Object.entries(meta)
              .filter(([k, v]) => typeof v === 'number' && !['ok'].includes(k))
              .slice(0, 7)
              .map(([k, v]) => (
                <div key={k} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <div className="opacity-70 capitalize">{k.replace(/_/g, ' ')}</div>
                  <div className="font-mono font-bold mt-0.5">{String(v)}</div>
                </div>
              ))}
        </div>
      </SectionCard>
    </div>
  );
}
