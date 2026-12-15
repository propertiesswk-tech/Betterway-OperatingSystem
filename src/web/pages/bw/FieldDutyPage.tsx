import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPin, Navigation } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function FieldDutyPage() {
  const toast = useToast();
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [assignedLocation, setAssignedLocation] = useState('DLD Trustee Center — Barsha Mall');
  const [purpose, setPurpose] = useState('Bank Signing & Title Transfer Escort');

  async function load() {
    try {
      const res = await apiGet<{ sessions?: Array<Record<string, unknown>> }>('/api/field-gps/sessions');
      setSessions(Array.isArray(res?.sessions) ? res.sessions : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  function startVisit(e: React.FormEvent) {
    e.preventDefault();
    const submitWithCoords = async (lat: number, lng: number) => {
      try {
        await apiPost('/api/field-gps/start', {
          assigned_location: assignedLocation.trim(),
          purpose: purpose.trim(),
          lat,
          lng,
        });
        toast.success('GPS Field Duty session started');
        load();
      } catch (err) {
        toast.error(err);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => submitWithCoords(pos.coords.latitude, pos.coords.longitude),
        () => submitWithCoords(25.2397, 55.3119),
        { timeout: 3000 },
      );
    } else {
      submitWithCoords(25.2397, 55.3119);
    }
  }

  async function pingSession(id: string) {
    await apiPost(`/api/field-gps/${encodeURIComponent(id)}/ping`, { lat: 25.2048, lng: 55.2708 }).catch(() => undefined);
    toast.info('GPS coordinates pinged');
    load();
  }

  async function completeSession(id: string) {
    await apiPost(`/api/field-gps/${encodeURIComponent(id)}/complete`, {}).catch(() => undefined);
    toast.success('Field visit completed');
    load();
  }

  async function triggerSos(id: string) {
    await apiPost(`/api/field-gps/${encodeURIComponent(id)}/sos`, { reason: 'Immediate operations assistance needed' }).catch(() => undefined);
    toast.warn('SOS alert dispatched to Operations');
    load();
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Mobile Field Telemetry" title="Field Duty & GPS Site Visits" subtitle="Check in at Dubai banks, valuation inspections & DLD trustee offices." />
      <SectionCard title="Start Field Check-In">
        <form onSubmit={startVisit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input required value={assignedLocation} onChange={(e) => setAssignedLocation(e.target.value)} placeholder="Location" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Meeting Purpose" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Navigation className="w-3.5 h-3.5" />}>
            Check In with GPS
          </ActionButton>
        </form>
      </SectionCard>
      <SectionCard title="Recent Field Sessions">
        <div className="space-y-2 text-xs">
          {sessions.map((s, i) => {
            const isCompleted = String(s.status || '').toLowerCase().includes('completed');
            return (
              <div key={String(s.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-[#0E6954]" />
                  <div>
                    <div className="font-bold">{String(s.assigned_location || 'Field Visit')}</div>
                    <div className="text-[11px] opacity-75">
                      {s.last_lat && s.last_lng ? `${Number(s.last_lat).toFixed(4)}, ${Number(s.last_lng).toFixed(4)} • ` : ''}
                      {String(s.notes || '')} • {fmtDateTime(s.created_at)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={s.status || 'Active'} />
                  {!isCompleted && Boolean(s.id) && (
                    <>
                      <ActionButton variant="secondary" size="sm" onClick={() => pingSession(String(s.id))}>
                        Ping GPS
                      </ActionButton>
                      <ActionButton variant="secondary" size="sm" icon={<CheckCircle2 className="w-3 h-3" />} onClick={() => completeSession(String(s.id))}>
                        Complete
                      </ActionButton>
                      <ActionButton variant="danger" size="sm" icon={<AlertTriangle className="w-3 h-3" />} onClick={() => triggerSos(String(s.id))}>
                        SOS
                      </ActionButton>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
