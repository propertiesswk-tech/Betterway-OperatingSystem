import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, RefreshCw } from 'lucide-react';
import { PIPELINE_STAGES } from '@shared/mortgage/workflow';
import { apiGet, apiPatch } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function PipelinePage() {
  const toast = useToast();
  const [deals, setDeals] = useState<Array<Record<string, unknown>>>([]);
  const [view, setView] = useState<'kanban' | 'daylog'>('kanban');

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ rows?: Array<Record<string, unknown>> }>('/api/e/mortgage_cases?limit=150');
      setDeals(Array.isArray(res?.rows) ? res.rows : []);
    } catch (err) {
      toast.error(err);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const byStage = useMemo(() => {
    const map: Record<string, Array<Record<string, unknown>>> = {};
    PIPELINE_STAGES.forEach((s) => {
      map[s.code] = [];
    });
    deals.forEach((d) => {
      const st = String(d.stage || '01_ENQUIRY');
      if (!map[st]) map[st] = [];
      map[st].push(d);
    });
    return map;
  }, [deals]);

  async function moveStage(id: string, nextStage: string) {
    try {
      await apiPatch(`/api/e/mortgage_cases/${encodeURIComponent(id)}`, { stage: nextStage });
      toast.success(`Moved deal to ${nextStage}`);
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="12-Stage UAE Origination"
        title="Mortgage Deal Pipeline"
        subtitle="01 Enquiry through Eligibility, Pick Banks, Collect Papers, Pre-Approval, Valuation, FOL, NOC, Transfer & Client Care."
        actions={
          <div className="flex items-center gap-2">
            <ActionButton
              variant={view === 'kanban' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setView('kanban')}
            >
              12-Stage Board
            </ActionButton>
            <ActionButton
              variant={view === 'daylog' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setView('daylog')}
            >
              Stage Day Log
            </ActionButton>
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </ActionButton>
            <Link to="/e/mortgage_cases/new">
              <ActionButton variant="gold" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
                New Deal
              </ActionButton>
            </Link>
          </div>
        }
      />

      {view === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {PIPELINE_STAGES.map((st) => {
            const list = byStage[st.code] || [];
            return (
              <SectionCard
                key={st.code}
                title={st.shortLabel}
                subtitle={`${st.ownerDesk}${st.slaHours > 0 ? ` • SLA ${st.slaHours}h` : ''}`}
                actions={
                  <span className="px-2 py-0.5 rounded-full bg-[#0E6954]/12 text-[#0E6954] text-[11px] font-bold">
                    {list.length}
                  </span>
                }
              >
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {list.length === 0 ? (
                    <div className="text-[11px] text-[var(--bwos-muted,#516075)] py-4 text-center">No files</div>
                  ) : (
                    list.map((d, i) => (
                      <div key={String(d.id || i)} className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] space-y-1.5">
                        <Link to={`/e/mortgage_cases/${d.id}`} className="font-bold hover:text-[#0E6954] block truncate">
                          {String(d.client_name || d.case_number || d.title || 'Mortgage File')}
                        </Link>
                        <div className="text-[11px] font-mono text-[#0E6954] dark:text-[#D7B158]">
                          {fmtMoney(Number(d.loan_amount_aed || 0) / 100 || 0)}
                        </div>
                        <select
                          value={st.code}
                          onChange={(e) => moveStage(String(d.id), e.target.value)}
                          className="w-full h-7 px-2 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[11px]"
                        >
                          {PIPELINE_STAGES.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.shortLabel}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))
                  )}
                </div>
              </SectionCard>
            );
          })}
        </div>
      ) : (
        <SectionCard title="Stage Velocity & Day Log">
          <div className="space-y-2 text-xs">
            {deals.map((d, i) => (
              <div key={String(d.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div>
                  <div className="font-bold">{String(d.client_name || d.case_number || d.title || 'Deal')}</div>
                  <div className="text-[11px] opacity-75">{fmtMoney(Number(d.loan_amount_aed || 0) / 100 || 0)}</div>
                </div>
                <StatusBadge status={d.stage || '01_ENQUIRY'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
