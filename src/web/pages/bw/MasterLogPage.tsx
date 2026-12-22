import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, XCircle } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

export function MasterLogPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);

  async function load() {
    try {
      const res = await apiGet<{ requests?: Array<Record<string, unknown>> }>('/api/bw-ops/master-log');
      setRows(Array.isArray(res?.requests) ? res.requests : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['approvals', 'cases', 'leads', 'finance']);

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
      <PageHeader eyebrow="Immutable Governance" title="Master Log Ledger" subtitle="High-sensitivity financial & registry state changes requiring Co-Owner clearance." />
      <SectionCard title={`Master Log Requests (${rows.length})`} actions={<Database className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {rows.map((r, i) => (
            <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">
                  {String(r.entity || 'Record')} • {String(r.action || 'update').toUpperCase()}
                </div>
                <div className="text-[11px] opacity-75">
                  {String(r.requested_by_name || r.summary || 'Staff Proposal')} • {fmtDateTime(r.created_at)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status || 'Pending'} />
                {Boolean(r.id && String(r.status || '').toUpperCase().includes('PENDING')) && (
                  <>
                    <ActionButton variant="primary" size="sm" icon={<CheckCircle2 className="w-3 h-3" />} onClick={() => decide(String(r.id), 'APPROVED')}>
                      Approve
                    </ActionButton>
                    <ActionButton variant="danger" size="sm" icon={<XCircle className="w-3 h-3" />} onClick={() => decide(String(r.id), 'REJECTED')}>
                      Reject
                    </ActionButton>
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
