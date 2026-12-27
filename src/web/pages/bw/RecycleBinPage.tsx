import React, { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

const OPEN_STATUSES = ['Pending Owner Approval', 'Owner 1 Approved'];

export function RecycleBinPage() {
  const toast = useToast();
  const { isOwner, entities } = useMeta();
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);

  async function load() {
    try {
      const res = await apiGet<{ items?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/bw-ops/recycle-bin');
      setItems(res?.items || res?.rows || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['approvals']);

  async function decide(id: string, decision: 'APPROVED' | 'REJECTED') {
    try {
      await apiPost(`/api/bw-ops/recycle-bin/${encodeURIComponent(id)}/decide`, { decision });
      toast.success(decision === 'APPROVED' ? 'Your approval is saved' : 'The record is kept');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Company Operations" title="Delete Requests" subtitle="A record is deleted for good only after both Owners agree." />
      <SectionCard title={`Waiting and decided (${items.length})`} actions={<Trash2 className="w-4 h-4 text-rose-600" />}>
        <div className="space-y-2 text-xs">
          {items.length === 0 ? (
            <div className="py-8 text-center text-[var(--bwos-muted,#5E6B7B)]">No delete requests.</div>
          ) : (
            items.map((r, i) => (
              <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{entities[String(r.entity_key)]?.label || 'Record'}: {String(r.record_label || `number ${r.record_id}`)}</div>
                  <div className="text-[11px] opacity-75">{[r.requested_by_name, fmtDateTime(r.requested_at || r.created_at)].filter(Boolean).map(String).join(', ')}</div>
                  {r.reason ? <div className="mt-0.5">Reason: {String(r.reason)}</div> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={r.status || 'PENDING'} />
                  {isOwner && OPEN_STATUSES.includes(String(r.status)) && (
                    <>
                      <ActionButton variant="secondary" size="sm" icon={<RotateCcw className="w-3 h-3" />} onClick={() => decide(String(r.id), 'REJECTED')}>Keep the record</ActionButton>
                      <ActionButton variant="danger" size="sm" onClick={() => decide(String(r.id), 'APPROVED')}>Delete for good</ActionButton>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
