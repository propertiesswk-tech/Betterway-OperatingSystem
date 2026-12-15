import React, { useEffect, useState } from 'react';
import { Workflow } from 'lucide-react';
import { apiGet, apiPatch } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function AutomationsPage() {
  const toast = useToast();
  const [rules, setRules] = useState<Array<Record<string, unknown>>>([]);
  const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);

  async function load() {
    const [r, rn] = await Promise.all([
      apiGet<{ automations?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/automations').catch(() => null),
      apiGet<{ runs?: Array<Record<string, unknown>> }>('/api/automations/runs').catch(() => null),
    ]);
    setRules(r?.automations || r?.rows || []);
    setRuns(rn?.runs || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function toggle(rule: Record<string, unknown>) {
    try {
      await apiPatch(`/api/automations/${encodeURIComponent(String(rule.id))}`, { enabled: !rule.enabled });
      toast.success('Automation rule updated');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Workflow Engine" title="Automations & SLA Triggers" subtitle="Automated FOL expiry reminders, client portal updates & lead escalation." />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title={`Rules (${rules.length})`} actions={<Workflow className="w-4 h-4 text-[#0E6954]" />}>
          <div className="space-y-2 text-xs">
            {rules.map((r, i) => (
              <div key={String(r.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{String(r.name || r.title || 'Trigger')}</div>
                  <div className="text-[11px] opacity-75">{String(r.trigger || '')}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={r.enabled ? 'ACTIVE' : 'INACTIVE'} />
                  {Boolean(r.id) && (
                    <ActionButton variant="secondary" size="sm" onClick={() => toggle(r)}>
                      {r.enabled ? 'Pause' : 'Enable'}
                    </ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
        <SectionCard title={`Recent Runs (${runs.length})`}>
          <div className="space-y-2 text-xs">
            {runs.map((run, i) => (
              <div key={String(run.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between">
                <span>{String(run.rule_name || 'Execution')}</span>
                <StatusBadge status={run.status || 'COMPLETED'} />
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
