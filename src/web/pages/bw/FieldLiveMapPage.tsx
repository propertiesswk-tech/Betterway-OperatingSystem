import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Compass, MapPin, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';
import { placeText } from '../../lib/place';
import { useLiveReload } from '../../lib/live';
import { VisitDetails } from '../../components/staff/VisitDetails';

interface FieldSessionRow {
  id: number;
  user_id?: number;
  user_name?: string | null;
  assigned_location?: string;
  last_lat?: string | number;
  last_lng?: string | number;
  status?: string;
  notes?: string;
  created_at?: string;
}

export function FieldLiveMapPage() {
  const [sessions, setSessions] = useState<FieldSessionRow[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [liveStatus, setLiveStatus] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ sessions?: FieldSessionRow[] }>('/api/field-gps/sessions');
      setSessions(Array.isArray(res?.sessions) ? res.sessions : []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load, ['field']);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/field-gps/stream', { withCredentials: true });
    es.addEventListener('ready', () => setLiveStatus('live'));
    es.addEventListener('gps', () => {
      load();
    });
    es.onerror = () => setLiveStatus('offline');
    return () => {
      es.close();
    };
  }, [load]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, { center: [25.2397, 55.3119], zoom: 11 });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = markersRef.current;
    if (!layer) return;
    layer.clearLayers();
    sessions.forEach((s) => {
      const place = placeText(s.last_lat, s.last_lng);
      if (!place) return;
      const lat = Number(s.last_lat);
      const lng = Number(s.last_lng);
      const circle = L.circleMarker([lat, lng], {
        radius: 8,
        color: '#0E6954',
        fillColor: String(s.status || '').includes('SOS') ? '#e11d48' : '#D7B158',
        fillOpacity: 0.9,
        weight: 2,
      });
      // Built as text, not as HTML: the place name is typed by staff.
      const card = document.createElement('div');
      for (const line of [s.user_name || 'Colleague', s.assigned_location || 'Visit', s.status || 'Active', place]) card.appendChild(document.createElement('div')).textContent = line;
      circle.bindPopup(card);
      circle.addTo(layer);
    });
  }, [sessions]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="HR & Team"
        title="Visits on the Map"
        subtitle={`Where the team is during field visits${liveStatus === 'live' ? ' · live' : ''}`}
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Refresh
          </ActionButton>
        }
      />

      <SectionCard title="Dubai and the UAE" actions={<Compass className="w-4 h-4 text-[#0E6954]" />}>
        <div ref={mapContainerRef} className="w-full h-80 rounded-2xl overflow-hidden border border-[var(--bwos-border,rgba(7,14,26,0.12))] mb-4 z-0" />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {sessions.length === 0 ? (
            <div className="col-span-2 py-6 text-center text-[var(--bwos-muted,#516075)]">Nobody is on a visit.</div>
          ) : (
            sessions.map((s) => (
              <div key={s.id} className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-[#0E6954]" />
                  <div>
                    <div className="font-bold">
                      {s.user_name || 'Colleague'} — {s.assigned_location || 'Visit'}
                    </div>
                    <div className="text-[11px] font-mono opacity-75">
                      {placeText(s.last_lat, s.last_lng) ?? 'Location not known'} • {fmtDateTime(s.created_at)}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <StatusBadge status={s.status || 'Active'} />
                  <ActionButton size="sm" onClick={() => setOpen(s.id)}>
                    Open the visit
                  </ActionButton>
                </div>
              </div>
            ))
          )}
        </div>
      </SectionCard>
      {open !== null && <VisitDetails id={open} onClose={() => setOpen(null)} onDone={load} />}
    </div>
  );
}
