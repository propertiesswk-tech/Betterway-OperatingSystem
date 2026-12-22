import React, { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

export function RecycleBinPage() {
  const toast = useToast();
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
      toast.success(decision === 'APPROVED' ? 'Deletion approved' : 'Record restored');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Co-Owner Deletion Protection" title="Recycle Bin & Soft Deletes" subtitle="Records cannot be permanently deleted without Co-Owner verification." />
      <SectionCard title={`Recycle Bin Queue (${items.length})`} actions={<Trash2 className="w-4 h-4 text-rose-600" />}>
        <div className="space-y-2 text-xs">
          {items.length === 0 ? (
            <div className="py-8 text-center text-[var(--bwos-muted,#5E6B7B)]">Recycle bin is empty.</div>
          ) : (
            items.map((r, i) => (
              <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{String(r.entity_type || 'Record')} — {String(r.title || r.entity_id || '')}</div>
                  <div className="text-[11px] opacity-75">{fmtDateTime(r.created_at)}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={r.status || 'PENDING'} />
                  {Boolean(r.id) && (
                    <>
                      <ActionButton variant="secondary" size="sm" icon={<RotateCcw className="w-3 h-3" />} onClick={() => decide(String(r.id), 'REJECTED')}>Restore</ActionButton>
                      <ActionButton variant="danger" size="sm" onClick={() => decide(String(r.id), 'APPROVED')}>Purge</ActionButton>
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
