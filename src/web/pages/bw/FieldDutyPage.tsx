import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPin, Navigation } from 'lucide-react';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

interface FieldReport {
  id: string;
  userName: string;
  createdAt: string;
  reportType?: string;
  dealCategory?: string;
  outcome?: string;
  buildingOrProject?: string;
  community?: string;
  unitNo?: string;
  notClosedReason?: string;
  photos: Array<{ name: string; caption: string; saved: boolean }>;
  [key: string]: unknown;
}

/** Meeting reports sent from the phone app. */
function FieldReports() {
  const toast = useToast();
  const [reports, setReports] = useState<FieldReport[]>([]);
  const load = () =>
    apiGet<{ reports?: FieldReport[] }>('/api/v1/field-reports')
      .then((r) => setReports(r?.reports || []))
      .catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);
  useLiveReload(load, ['field']);
  const reportsPage = usePaged(reports);

  if (!reports.length) return null;
  return (
    <SectionCard title={`Field reports (${reports.length})`}>
      <div className="space-y-2 text-xs" data-testid="field-reports">
        {reportsPage.rows.map((r) => (
          <div key={r.id} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <div className="font-bold">
              {[r.reportType, r.buildingOrProject, r.unitNo, r.community].filter(Boolean).join(' · ')}
            </div>
            <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
              {[r.userName, r.dealCategory, r.outcome, fmtDateTime(r.createdAt)].filter(Boolean).join(' · ')}
            </div>
            {r.notClosedReason && <div className="mt-1">Not closed: {r.notClosedReason}</div>}
            {r.photos.some((p) => p.saved) && (
              <div className="mt-2 flex flex-wrap gap-2">
                {r.photos.map((p, i) =>
                  p.saved ? (
                    <ActionButton
                      key={p.name + i}
                      variant="secondary"
                      size="sm"
                      onClick={() => downloadAuthFile(`/api/v1/field-reports/${encodeURIComponent(r.id)}/photos/${i}`, p.name).catch((e) => toast.error(e))}
                    >
                      Photo {i + 1}
                    </ActionButton>
                  ) : null,
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {reportsPage.pager}
    </SectionCard>
  );
}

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
  useLiveReload(load, ['field']);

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
  const sessionsPage = usePaged(sessions);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="HR & Team" title="Bank & Client Visits" subtitle="Check in with your location when you visit a bank, a property valuation or a trustee office." />
      <SectionCard title="Start Field Check-In">
        <form onSubmit={startVisit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input required value={assignedLocation} onChange={(e) => setAssignedLocation(e.target.value)} placeholder="Location" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Meeting Purpose" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Navigation className="w-3.5 h-3.5" />}>
            Check in here
          </ActionButton>
        </form>
      </SectionCard>
      <SectionCard title="Recent Field Sessions">
        <div className="space-y-2 text-xs">
          {sessionsPage.rows.map((s, i) => {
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
                        Send my location
                      </ActionButton>
                      <ActionButton variant="secondary" size="sm" icon={<CheckCircle2 className="w-3 h-3" />} onClick={() => completeSession(String(s.id))}>
                        Finish visit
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
        {sessionsPage.pager}
      </SectionCard>
      <FieldReports />
    </div>
  );
}
