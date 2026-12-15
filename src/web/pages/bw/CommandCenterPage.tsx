import React, { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { ActionButton, PageHeader, SectionCard, StatTile } from '../../ui/kit';

export function CommandCenterPage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  async function load() {
    try {
      const res = await apiGet<Record<string, unknown>>('/api/bw-ops/command-center');
      setData(res);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  const stats = (data?.stats as Record<string, number> | undefined) || {};

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Live Operations"
        title="Command Center"
        subtitle="Real-time SLA monitoring, lender bottlenecks & DIFC team pulse."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Active Case Logins" value={stats.activeLogins ?? 0} tone="emerald" icon={<Activity className="w-4 h-4" />} />
        <StatTile label="Overdue SLA Tasks" value={stats.overdueTasks ?? 0} tone="amber" />
        <StatTile label="Staff Online Today" value={stats.checkedIn ?? 0} tone="navy" />
        <StatTile label="Pending Owner Queue" value={stats.pendingDecisions ?? 0} tone="gold" />
      </div>
      <SectionCard title="Operational Telemetry">
        <pre className="text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] p-4 rounded-xl overflow-x-auto">
          {JSON.stringify(data || { status: 'Connected' }, null, 2)}
        </pre>
      </SectionCard>
    </div>
  );
}
