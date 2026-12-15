import React, { useEffect, useState } from 'react';
import { Plus, ShieldAlert } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function WarningsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [staffName, setStaffName] = useState('');
  const [reason, setReason] = useState('');

  async function load() {
    try {
      const res = await apiGet<{ warnings?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/warnings');
      setRows(res?.warnings || res?.rows || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function issueWarning(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/warnings', { staff_name: staffName.trim(), reason: reason.trim(), severity: 'WRITTEN_NOTICE' });
      setStaffName('');
      setReason('');
      toast.success('HR notice logged');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="HR Governance" title="Staff Warnings & SLA Notices" subtitle="Confidential HR compliance records." />
      <SectionCard title="Issue Formal HR Notice">
        <form onSubmit={issueWarning} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input required value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="Staff Member" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason / Policy Clause" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Record Notice</ActionButton>
        </form>
      </SectionCard>
      <SectionCard title={`Logged Notices (${rows.length})`} actions={<ShieldAlert className="w-4 h-4 text-amber-600" />}>
        <div className="space-y-2 text-xs">
          {rows.map((w, i) => (
            <div key={String(w.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
              <div>
                <div className="font-bold">{String(w.staff_name || 'Staff Member')}</div>
                <div className="text-[11px] opacity-75">{String(w.reason || '')} • {fmtDate(w.created_at)}</div>
              </div>
              <StatusBadge status={w.severity || 'ACTIVE'} />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
