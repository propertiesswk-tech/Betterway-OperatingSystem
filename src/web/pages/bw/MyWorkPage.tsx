import React, { useEffect, useState } from 'react';
import { CheckSquare, Plus } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

export function MyWorkPage() {
  const toast = useToast();
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [handovers, setHandovers] = useState<Array<Record<string, unknown>>>([]);
  const [summary, setSummary] = useState('');

  async function load() {
    const [it, ho] = await Promise.all([
      apiGet<{ items?: Array<Record<string, unknown>> }>('/api/work/items').catch(() => null),
      apiGet<{ handovers?: Array<Record<string, unknown>> }>('/api/work/shift-handovers').catch(() => null),
    ]);
    setItems(it?.items || []);
    setHandovers(ho?.handovers || []);
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['tasks', 'day']);

  async function submitHandover(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim()) return;
    try {
      await apiPost('/api/work/shift-handovers', { summary: summary.trim() });
      setSummary('');
      toast.success('Shift handover submitted');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Daily Desk Operations" title="My Work Items & Shift Handovers" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title={`Assigned Work (${items.length})`} actions={<CheckSquare className="w-4 h-4 text-[#0E6954]" />}>
          <div className="space-y-2 text-xs">
            {items.map((x, i) => (
              <div key={String(x.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
                <span className="font-semibold">{String(x.title || x.name || 'Task')}</span>
                <StatusBadge status={x.status || 'OPEN'} />
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Shift Handover Log">
          <form onSubmit={submitHandover} className="flex gap-2 mb-3">
            <input required value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Handover notes for next shift / Coordinator…" className="flex-1 h-9 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            <ActionButton type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>Submit</ActionButton>
          </form>
          <div className="space-y-2 text-xs">
            {handovers.map((h, i) => (
              <div key={String(h.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                <div className="font-semibold">{String(h.summary || '')}</div>
                <div className="text-[10px] opacity-70 mt-0.5">{fmtDateTime(h.created_at)}</div>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
