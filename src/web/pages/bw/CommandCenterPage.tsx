import React, { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtPct } from '../../lib/format';
import { ActionButton, PageHeader, SectionCard, StatTile } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';

interface CommandCenterTelemetry {
  today?: string;
  eibor?: { oneMonth?: number; threeMonth?: number; sixMonth?: number; oneYear?: number };
  eiborAsOf?: string;
  metrics?: {
    activeCases?: number;
    activeLeads?: number;
    staffCheckedIn?: number;
    openTasks?: number;
    overdueTasks?: number;
    activeFieldVisits?: number;
    pendingApprovals?: number;
  };
}

export function CommandCenterPage() {
  const [data, setData] = useState<CommandCenterTelemetry | null>(null);

  async function load() {
    try {
      const res = await apiGet<CommandCenterTelemetry>('/api/bw-ops/command-center');
      setData(res);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);
  useLiveReload(load, ['cases', 'field', 'approvals']);

  const m = data?.metrics || {};
  const eibor = data?.eibor || {};

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Live Operations"
        title="Command Center"
        subtitle={`Real-time SLA monitoring, lender bottlenecks & DIFC team pulse${data?.today ? ` • ${data.today}` : ''}.`}
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Active Mortgage Cases" value={m.activeCases ?? 0} hint={`${m.activeLeads ?? 0} active leads`} tone="emerald" icon={<Activity className="w-4 h-4" />} />
        <StatTile label="Open / Overdue Tasks" value={`${m.openTasks ?? 0} / ${m.overdueTasks ?? 0}`} tone={m.overdueTasks ? 'amber' : 'navy'} />
        <StatTile label="Staff Online / Field Visits" value={`${m.staffCheckedIn ?? 0} / ${m.activeFieldVisits ?? 0}`} tone="navy" />
        <StatTile label="Pending Owner Queue" value={m.pendingApprovals ?? 0} tone="gold" />
      </div>

      <SectionCard title="Live CBUAE EIBOR Benchmark Telemetry" subtitle={data?.eiborAsOf ? `Fixing Date: ${data.eiborAsOf}` : undefined}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {[
            ['1M EIBOR', eibor.oneMonth],
            ['3M EIBOR', eibor.threeMonth],
            ['6M EIBOR', eibor.sixMonth],
            ['1Y EIBOR', eibor.oneYear],
          ].map(([label, rate]) => (
            <div key={String(label)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
              <span className="font-semibold">{label}</span>
              <strong className="font-mono text-[#0E6954]">{typeof rate === 'number' ? fmtPct(rate) : '—'}</strong>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
