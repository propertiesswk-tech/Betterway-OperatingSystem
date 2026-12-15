import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import { apiGet } from '../lib/api';
import { fmtDate } from '../lib/format';
import { PageHeader, SectionCard, StatusBadge } from '../ui/kit';

export function CalendarPage() {
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    apiGet<{ events?: Array<Record<string, unknown>> }>('/api/compliance/calendar')
      .then((res) => setEvents(res?.events || []))
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Closing Timeline"
        title="Mortgage Milestones & Compliance Calendar"
        subtitle="Valuations, FOL expiry alerts, DLD trustee dates & CBUAE / FTA statutory deadlines."
      />

      <SectionCard title="Upcoming Dates & Statutory Events">
        <div className="space-y-2 text-xs">
          {events.length === 0 ? (
            <div className="py-6 text-center text-[var(--bwos-muted,#5E6B7B)]">No upcoming events scheduled.</div>
          ) : (
            events.map((ev, i) => (
              <div
                key={String(ev.id || i)}
                className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3">
                  <CalendarDays className="w-4 h-4 text-[#0E6954]" />
                  <div>
                    <div className="font-bold">{String(ev.title || ev.name || 'Milestone')}</div>
                    <div className="text-[11px] opacity-75">{String(ev.category || ev.type || 'Closing Event')}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                    <Clock className="w-3 h-3" />
                    {fmtDate(ev.due_date || ev.date)}
                  </span>
                  <StatusBadge status={ev.status || 'OPEN'} />
                </div>
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
