import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { mapLink, type VisitPoint, type VisitRow } from '@shared/check-in';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, ModalDialog, SkeletonRows } from '../../ui/kit';
import { AREA, dubaiTime, Field, MUTED, Pill, type Tone } from './bits';

export const VISIT_TONE: Record<VisitRow['state'], Tone> = { 'on the way': 'amber', 'at the place': 'emerald', finished: 'slate', 'closed by the system': 'crimson', SOS: 'crimson' };
export const REVIEW_LABEL: Record<string, { label: string; tone: Tone }> = {
  'Pending Human Review': { label: 'To check', tone: 'amber' },
  Verified: { label: 'Checked', tone: 'emerald' },
  Excused: { label: 'Accepted with a note', tone: 'gold' },
  'Not accepted': { label: 'Not accepted', tone: 'crimson' },
};
const POINT: Record<VisitPoint['kind'], { label: string; color: string }> = {
  start: { label: 'Started', color: '#D7B158' },
  way: { label: 'On the way', color: '#5E6B7B' },
  arrived: { label: 'Arrived, with photo', color: '#0E6954' },
  end: { label: 'Finished', color: '#070E1A' },
};

/** What did not fit together, in the words of the server. */
export function Reasons({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-800 dark:text-amber-300">
      {reasons.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}

/** The live photo and the sign that was asked for. A press makes it large. */
export function ProofPhoto({ url, sign, name }: { url: string | null; sign: string; name: string }) {
  const [big, setBig] = useState(false);
  if (!url) return <div className={`grid h-24 w-24 shrink-0 place-items-center rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] text-center text-[11px] ${MUTED}`}>No photo</div>;
  return (
    <>
      <button type="button" onClick={() => setBig(true)} aria-label={`Photo of ${name}, larger`} className="shrink-0 cursor-pointer self-start">
        <img src={url} alt="" loading="lazy" className="h-24 w-24 rounded-2xl object-cover" />
      </button>
      <ModalDialog open={big} onClose={() => setBig(false)} title={name} subtitle={sign ? `The photo must show ${sign}` : undefined} maxWidth="max-w-lg">
        <img src={url} alt={`Photo of ${name}`} className="mx-auto max-h-[65vh] rounded-2xl" />
      </ModalDialog>
    </>
  );
}

function TrailMap({ trail }: { trail: VisitPoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current || !trail.length) return;
    const map = L.map(box.current);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    const way = trail.map((p) => [p.lat, p.lng] as [number, number]);
    L.polyline(way, { color: '#0E6954', weight: 3, opacity: 0.6 }).addTo(map);
    for (const p of trail) L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 2, fillColor: POINT[p.kind].color, fillOpacity: 1 }).bindTooltip(`${POINT[p.kind].label}, ${dubaiTime(p.at)}`).addTo(map);
    map.fitBounds(L.latLngBounds(way).pad(0.3), { maxZoom: 16 });
    return () => void map.remove();
  }, [trail]);
  return <div ref={box} className="z-0 h-64 w-full overflow-hidden rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))]" />;
}

/** One visit: its way on the map, the photo on arrival, and the answer of whoever checks it. */
export function VisitDetails({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ visit: VisitRow; trail: VisitPoint[] } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    void apiGet<{ visit: VisitRow; trail: VisitPoint[] }>(`/api/field-gps/${id}`).then(setData, (e) => {
      toast.error(e);
      onClose();
    });
    // Once per visit: looking at it is written down.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function answer(a: 'Verified' | 'Excused' | 'Not accepted') {
    setBusy(a);
    try {
      await apiPost(`/api/field-gps/${id}/review`, { answer: a, note });
      toast.success(a === 'Not accepted' ? 'The visit was not accepted. The person is told.' : 'Thank you, the visit is checked');
      onDone();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  }

  const v = data?.visit;
  const decide = v?.canDecide && v.endedAt;
  return (
    <ModalDialog
      open
      onClose={onClose}
      title={v ? `${v.name}: ${v.place}` : 'Visit'}
      subtitle={v ? [v.purpose || v.outcome, `started ${dubaiTime(v.startedAt)}`, v.arrivedAt && `arrived ${dubaiTime(v.arrivedAt)}`, v.endedAt && `finished ${dubaiTime(v.endedAt)}`].filter(Boolean).join(' · ') : undefined}
      footer={
        decide ? (
          <>
            <ActionButton variant="danger" loading={busy === 'Not accepted'} disabled={!!busy || note.trim().length < 3} onClick={() => void answer('Not accepted')}>
              Not accepted
            </ActionButton>
            <ActionButton loading={busy === 'Excused'} disabled={!!busy || note.trim().length < 3} onClick={() => void answer('Excused')}>
              Accept with a note
            </ActionButton>
            <ActionButton variant="primary" loading={busy === 'Verified'} disabled={!!busy} onClick={() => void answer('Verified')}>
              The visit is right
            </ActionButton>
          </>
        ) : undefined
      }
    >
      {!v || !data ? (
        <SkeletonRows rows={5} />
      ) : (
        <div className="space-y-4 text-sm">
          <div className="flex gap-4">
            <ProofPhoto url={v.photoUrl} sign={v.sign} name={v.name} />
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                <Pill tone={VISIT_TONE[v.state]}>{v.state}</Pill>
                {REVIEW_LABEL[v.review] && <Pill tone={REVIEW_LABEL[v.review]!.tone}>{REVIEW_LABEL[v.review]!.label}</Pill>}
              </div>
              {v.minutesAtPlace !== null && <p>{v.minutesAtPlace} {v.minutesAtPlace === 1 ? 'minute' : 'minutes'} at the place</p>}
              {v.sign && <p className={`text-xs ${MUTED}`}>The photo must show {v.sign}.</p>}
              {v.lat !== null && v.lng !== null && (
                <a href={mapLink(v.lat, v.lng)} target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#0E6954] underline dark:text-emerald-300">
                  Open the place in Google Maps
                </a>
              )}
            </div>
          </div>
          <Reasons reasons={v.reasons} />
          {data.trail.length ? <TrailMap trail={data.trail} /> : <p className={`text-xs ${MUTED}`}>There is no location for this visit.</p>}
          {v.answer && (
            <p className="text-xs">
              {v.decidedBy}: {v.answer}
            </p>
          )}
          {decide ? (
            <Field label="Note to the person" hint="Needed when you accept with a note or do not accept.">
              <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={AREA} />
            </Field>
          ) : null}
        </div>
      )}
    </ModalDialog>
  );
}
