import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import { apiGet } from '../lib/api';
import { fmtDate } from '../lib/format';
import { PageHeader, SectionCard, StatusBadge } from '../ui/kit';

interface CalendarEntry {
  code: string;
  title: string;
  authority: string;
  frequency: string;
  nextDate: string;
}

export function CalendarPage() {
  const [calendar, setCalendar] = useState<CalendarEntry[]>([]);
  const [today, setToday] = useState<string>('');

  useEffect(() => {
    apiGet<{ ok?: boolean; today?: string; calendar?: CalendarEntry[] }>('/api/compliance/calendar')
      .then((res) => {
        setCalendar(Array.isArray(res?.calendar) ? res.calendar : []);
        if (res?.today) setToday(res.today);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Closing & Statutory Timeline"
        title="Mortgage Milestones & Compliance Calendar"
        subtitle={`Dubai DET, CBUAE, FIU goAML, FTA VAT-201 & MOHRE statutory deadlines${today ? ` (Today: ${today})` : ''}.`}
      />

      <SectionCard title="Upcoming Dates & Statutory Events">
        <div className="space-y-2 text-xs">
          {calendar.length === 0 ? (
            <div className="py-6 text-center text-[var(--bwos-muted,#516075)]">No upcoming events scheduled.</div>
          ) : (
            calendar.map((ev) => (
              <div
                key={ev.code}
                className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3">
                  <CalendarDays className="w-4 h-4 text-[#0E6954]" />
                  <div>
                    <div className="font-bold">{ev.title}</div>
                    <div className="text-[11px] opacity-75">
                      {ev.authority} • {ev.frequency}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                    <Clock className="w-3 h-3" />
                    {fmtDate(ev.nextDate)}
                  </span>
                  <StatusBadge status="ACTIVE" label={ev.code} />
                </div>
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}
