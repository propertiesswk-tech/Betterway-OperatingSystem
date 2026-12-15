import React, { useEffect, useState } from 'react';
import { Compass, MapPin } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function FieldLiveMapPage() {
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    apiGet<{ sessions?: Array<Record<string, unknown>> }>('/api/field-gps/sessions')
      .then((res) => setSessions(res?.sessions || []))
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Leadership Oversight" title="Field Live Map & Active Escorts" subtitle="Monitor active staff locations across UAE trustee & bank appointments." />
      <SectionCard title="Active & Recent Field Coordinates" actions={<Compass className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {sessions.length === 0 ? (
            <div className="col-span-2 py-8 text-center text-[var(--bwos-muted,#5E6B7B)]">No active field sessions logged.</div>
          ) : (
            sessions.map((s, i) => (
              <div key={String(s.id || i)} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-[#0E6954]" />
                  <div>
                    <div className="font-bold">{String(s.user_name || 'Advisor')} — {String(s.location_label || 'Dubai')}</div>
                    <div className="text-[11px] font-mono opacity-75">
                      {s.lat && s.lng ? `${Number(s.lat).toFixed(4)}, ${Number(s.lng).toFixed(4)}` : 'Dubai Metro Corridor'} • {fmtDateTime(s.created_at)}
                    </div>
                  </div>
                </div>
                <StatusBadge status={s.status || 'ACTIVE'} />
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
