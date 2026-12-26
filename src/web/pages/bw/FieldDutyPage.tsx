import React, { useEffect, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, MapPin, Navigation } from 'lucide-react';
import { VISIT_PURPOSES, type VisitRow } from '@shared/check-in';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { ApiHttpError } from '../../lib/http-messages';
import { currentPlace } from '../../lib/place';
import { useToast } from '../../lib/toast';
import { ActionButton, ModalDialog, PageHeader, SectionCard } from '../../ui/kit';
import { useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';
import { LivePhotoStep, type LivePhoto } from '../../components/staff/LiveCamera';
import { REVIEW_LABEL, VISIT_TONE, VisitDetails } from '../../components/staff/VisitDetails';
import { AREA, dubaiTime, Field, INPUT, MUTED, Pill } from '../../components/staff/bits';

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

const PING_MS = 5 * 60_000;

export function FieldDutyPage() {
  const toast = useToast();
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [place, setPlace] = useState('');
  const [purpose, setPurpose] = useState<string>(VISIT_PURPOSES[0]);
  const [dialog, setDialog] = useState<'' | 'arrive' | 'finish'>('');
  const [photo, setPhoto] = useState<LivePhoto | null>(null);
  const [outcome, setOutcome] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState('');

  const load = () =>
    apiGet<{ sessions?: Array<{ visit: VisitRow }> }>('/api/field-gps/sessions')
      .then((r) => setVisits((r?.sessions ?? []).map((s) => s.visit)))
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  useEffect(() => {
    void load();
  }, []);
  useLiveReload(load, ['field']);
  const mine = visits.find((v) => v.mine && !v.endedAt);

  // While the visit is open and this page is on the screen, the place is sent every few minutes.
  useEffect(() => {
    if (!mine) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void currentPlace().then((p) => apiPost(`/api/field-gps/${mine.id}/ping`, p)).catch(() => undefined);
    }, PING_MS);
    return () => window.clearInterval(id);
  }, [mine?.id]);

  async function run(what: string, work: () => Promise<string>) {
    setBusy(what);
    try {
      toast.success(await work());
      setDialog('');
      setPhoto(null);
      setOutcome('');
      await load();
    } catch (err) {
      if (err instanceof ApiHttpError && (err.payload as { reason?: string } | undefined)?.reason === 'photo') setPhoto(null);
      toast.error(err);
    } finally {
      setBusy('');
    }
  }

  const sos = () =>
    run('sos', async () => {
      // The call for help goes first. The place follows when it is found.
      const { id } = await apiPost<{ id: number }>('/api/field-gps/sos', { reason: 'Help is needed at once' });
      void currentPlace()
        .then((p) => apiPost(`/api/field-gps/${id}/ping`, p))
        .catch(() => undefined);
      return 'The Owners and managers have been alerted';
    });

  const page = usePaged(visits);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="HR & Team"
        title="Bank & Client Visits"
        subtitle="Start when you leave, take a live photo when you arrive, and finish with the result."
        actions={
          <ActionButton variant="danger" icon={<AlertTriangle className="h-4 w-4" />} loading={busy === 'sos'} onClick={() => void sos()}>
            SOS
          </ActionButton>
        }
      />
      {mine ? (
        <SectionCard title={mine.place} subtitle={`${mine.purpose || 'Visit'} · started ${dubaiTime(mine.startedAt)}${mine.arrivedAt ? ` · arrived ${dubaiTime(mine.arrivedAt)}` : ''}`} actions={<Pill tone={VISIT_TONE[mine.state]}>{mine.state}</Pill>}>
          <div className="space-y-3" data-testid="open-visit">
            {mine.arrivedAt ? (
              <ActionButton variant="primary" size="lg" className="w-full" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setDialog('finish')}>
                Finish visit
              </ActionButton>
            ) : (
              <>
                <ActionButton variant="primary" size="lg" className="w-full" icon={<Camera className="h-4 w-4" />} onClick={() => setDialog('arrive')}>
                  I have arrived
                </ActionButton>
                <ActionButton size="lg" className="w-full" onClick={() => setDialog('finish')}>
                  Finish without arriving
                </ActionButton>
              </>
            )}
            <ActionButton
              className="w-full"
              icon={<MapPin className="h-4 w-4" />}
              loading={busy === 'ping'}
              onClick={() =>
                void run('ping', async () => {
                  await apiPost(`/api/field-gps/${mine.id}/ping`, await currentPlace());
                  return 'Your location was sent';
                })
              }
            >
              Send my location
            </ActionButton>
            <p className={`text-xs ${MUTED}`}>Your location is kept only while the visit is open. Keep this page open so the way is complete.</p>
          </div>
        </SectionCard>
      ) : (
        <SectionCard title="Start a visit">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              void run('start', async () => {
                await apiPost('/api/field-gps/start', { assigned_location: place.trim(), purpose, ...(await currentPlace()) });
                setPlace('');
                return 'Your visit has started, with your location';
              });
            }}
          >
            <Field label="Where are you going?">
              <input required minLength={3} maxLength={160} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="For example: Trustee office, Al Barsha" className={INPUT} />
            </Field>
            <Field label="What for">
              <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className={INPUT}>
                {VISIT_PURPOSES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <ActionButton type="submit" variant="primary" size="lg" loading={busy === 'start'} icon={<Navigation className="h-4 w-4" />}>
              Start the visit
            </ActionButton>
          </form>
        </SectionCard>
      )}
      <SectionCard title="Recent visits">
        <div className="space-y-2">
          {page.rows.map((v) => {
            const r = REVIEW_LABEL[v.review];
            return (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] p-3 text-sm">
                <div className="min-w-0">
                  <div className="font-bold">{v.mine ? v.place : `${v.name}: ${v.place}`}</div>
                  <div className={`text-xs ${MUTED}`}>
                    {[v.purpose || v.outcome, fmtDateTime(v.startedAt), v.minutesAtPlace !== null && `${v.minutesAtPlace} min at the place`].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Pill tone={r?.tone ?? VISIT_TONE[v.state]}>{r?.label ?? v.state}</Pill>
                  <ActionButton size="sm" onClick={() => setOpen(v.id)}>
                    Open the visit
                  </ActionButton>
                </div>
              </div>
            );
          })}
          {loaded && !visits.length && <p className={`text-sm ${MUTED}`}>No visits yet. The first one you start appears here.</p>}
        </div>
        {page.pager}
      </SectionCard>
      <FieldReports />

      <ModalDialog
        open={dialog === 'arrive'}
        onClose={() => {
          setDialog('');
          setPhoto(null);
        }}
        title="You have arrived"
        subtitle="Take a photo of yourself at the place. It is kept with your location and the time."
        maxWidth="max-w-lg"
        footer={
          <ActionButton
            variant="primary"
            disabled={!photo}
            loading={busy === 'arrive'}
            onClick={() =>
              void run('arrive', async () => {
                await apiPost(`/api/field-gps/${mine!.id}/arrive`, { ...photo, ...(await currentPlace()) });
                return 'Your arrival is recorded';
              })
            }
          >
            Record my arrival
          </ActionButton>
        }
      >
        <LivePhotoStep value={photo} onChange={setPhoto} onError={(m) => toast.error(m)} />
      </ModalDialog>
      <ModalDialog
        open={dialog === 'finish'}
        onClose={() => setDialog('')}
        title="Finish the visit"
        subtitle={mine?.arrivedAt ? undefined : 'You did not record your arrival, so a manager looks at this visit.'}
        maxWidth="max-w-lg"
        footer={
          <ActionButton
            variant="primary"
            disabled={outcome.trim().length < 3}
            loading={busy === 'end'}
            onClick={() =>
              void run('end', async () => {
                // Without a location the visit can still be finished; a manager then looks at it.
                await apiPost(`/api/field-gps/${mine!.id}/complete`, { outcome_notes: outcome.trim(), ...(await currentPlace().catch(() => ({}))) });
                return 'Visit finished';
              })
            }
          >
            Finish and save
          </ActionButton>
        }
      >
        <Field label="What came out of it?">
          <textarea rows={3} maxLength={1000} value={outcome} onChange={(e) => setOutcome(e.target.value)} className={AREA} placeholder="For example: offer letter signed, valuation next week" />
        </Field>
      </ModalDialog>
      {open !== null && <VisitDetails id={open} onClose={() => setOpen(null)} onDone={load} />}
    </div>
  );
}
