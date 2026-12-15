import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, XCircle } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function MasterLogPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);

  async function load() {
    try {
      const res = await apiGet<{ items?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/bw-ops/master-log');
      setRows(res?.items || res?.rows || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function decide(id: string, decision: 'APPROVED' | 'REJECTED') {
    try {
      await apiPost(`/api/bw-ops/master-log/${encodeURIComponent(id)}/decide`, { decision });
      toast.success(`Master log entry ${decision.toLowerCase()}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Immutable Governance" title="Master Log Ledger" subtitle="High-sensitivity financial & deal state changes requiring Co-Owner clearance." />
      <SectionCard title={`Master Log Entries (${rows.length})`} actions={<Database className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {rows.map((r, i) => (
            <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{String(r.action || r.title || 'Change Request')}</div>
                <div className="text-[11px] opacity-75">{String(r.actor_email || '')} • {fmtDateTime(r.created_at)}</div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status || 'PENDING'} />
                {Boolean(r.id && r.status === 'PENDING') && (
                  <>
                    <ActionButton variant="primary" size="sm" icon={<CheckCircle2 className="w-3 h-3" />} onClick={() => decide(String(r.id), 'APPROVED')}>Approve</ActionButton>
                    <ActionButton variant="danger" size="sm" icon={<XCircle className="w-3 h-3" />} onClick={() => decide(String(r.id), 'REJECTED')}>Reject</ActionButton>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
