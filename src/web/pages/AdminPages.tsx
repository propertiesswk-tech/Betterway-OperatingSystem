import React, { useCallback, useEffect, useState } from 'react';
import { Database, Download, Plus, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { apiGet, apiPatch, apiPost, apiPut, downloadAuthFile } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard, SkeletonRows, StatusBadge } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';

export function AdminUsersPage() {
  const toast = useToast();
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MORTGAGE_ADVISOR');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ users?: Array<Record<string, unknown>> }>('/api/admin/users');
      setUsers(Array.isArray(res?.users) ? res.users : []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/admin/users', { name: name.trim(), email: email.trim(), role });
      setName('');
      setEmail('');
      toast.success('Staff member created');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function toggleActive(u: Record<string, unknown>) {
    try {
      await apiPatch(`/api/admin/users/${encodeURIComponent(String(u.id))}`, {
        active: u.active ? 0 : 1,
      });
      toast.success('Staff status updated');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Staff Users & RBAC Governance"
        subtitle="7 Betterway access tiers across Co-Owners, Operations, Coordinator & Mortgage Advisors."
      />

      <SectionCard title="Invite New Team Member">
        <form onSubmit={createUser} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="staff@betterwaymortgages.ae"
            className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          >
            <option value="MORTGAGE_ADVISOR">Mortgage Advisor</option>
            <option value="SENIOR_MORTGAGE_ADVISOR">Senior Mortgage Advisor</option>
            <option value="CASE_COORDINATOR">Case Coordinator</option>
            <option value="OPERATIONS_MANAGER">Operations Manager</option>
            <option value="FINANCE_ADMIN">Finance Admin</option>
            <option value="CO_OWNER">Co-Owner</option>
          </select>
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
            Create Staff
          </ActionButton>
        </form>
      </SectionCard>

      <SectionCard title={`Authorized Staff Roster (${users.length})`}>
        {loading ? (
          <SkeletonRows rows={5} />
        ) : (
          <div className="space-y-2">
            {users.map((u) => (
              <div
                key={String(u.id)}
                className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-bold">{String(u.name)}</div>
                  <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                    {String(u.email)} • <span className="font-semibold">{String(u.bw_role || u.role)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={u.active ? 'ACTIVE' : 'INACTIVE'} />
                  <ActionButton variant="secondary" size="sm" onClick={() => toggleActive(u)}>
                    {u.active ? 'Suspend' : 'Reactivate'}
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        )}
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
      await apiPut('/api/admin/settings', { settings });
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
      const res = await apiGet<{ audit?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/admin/audit');
      setRows(res?.audit || res?.rows || []);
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
                  <span>{String(r.actor_email || r.user_email || 'System')}</span>
                  {Boolean(r.detail) && <span className="opacity-75 ml-2">— {String(r.detail)}</span>}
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
  const [backups, setBackups] = useState<Array<Record<string, unknown>>>([]);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ backups?: Array<Record<string, unknown>> }>('/api/admin/backup');
      setBackups(res?.backups || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function triggerBackup() {
    try {
      await apiPost('/api/admin/backup', {});
      toast.success('SQLite sovereign snapshot created');
      load();
    } catch (err) {
      toast.error(err);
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
            <ActionButton variant="primary" size="sm" icon={<Database className="w-3.5 h-3.5" />} onClick={triggerBackup}>
              Create Snapshot Now
            </ActionButton>
          </div>
        }
      />

      <NoticePanel
        tone="info"
        title="Co-Owner Disaster Recovery Policy"
        message="Database snapshots are cryptographically timestamped and can be downloaded alongside full Excel ledgers."
      />

      <SectionCard title="Snapshot History" actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {backups.map((b, i) => (
            <div key={String(b.filename || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
              <span className="font-mono font-semibold">{String(b.filename || b.name || `Snapshot #${i + 1}`)}</span>
              <span className="opacity-75">{fmtDateTime(b.created_at || b.mtime)}</span>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
