import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, CheckCircle2, Clock, IdCard, LogOut, MapPin, QrCode, Wifi } from 'lucide-react';
import { FIELD_REASONS, noPhotoHint, officeInternetText, type MyCheckIn } from '@shared/check-in';
import { apiGet, apiPost } from '../../lib/api';
import { extractErrorMessage, ApiHttpError } from '../../lib/http-messages';
import { useLiveReload } from '../../lib/live';
import { currentPlace } from '../../lib/place';
import { useToast } from '../../lib/toast';
import { CodeScanner, LivePhotoStep, type LivePhoto } from '../../components/staff/LiveCamera';
import { Field, INPUT, MUTED, Pill } from '../../components/staff/bits';
import { ActionButton, ErrorBox, ModalDialog, PageHeader, SectionCard, SkeletonRows } from '../../ui/kit';

interface Today {
  branch: { wifi_ssid: string; address: string };
  schedule: { display: string };
  onOfficeWifiIp: boolean;
  officeInternetSaved: boolean;
  /** Owners and the Office Admin say which internet is the office's. */
  keepsOfficeInternet: boolean;
  checkedInToday: boolean;
  checkedOutToday: boolean;
  mine: MyCheckIn;
  events: Array<{ id: string; event_kind: string; dubai_time_str: string; review: string; late_minutes: number }>;
}

/** The staff badge. It changes every minute, so a picture of it is worth nothing. */
function Badge({ onClose }: { onClose: () => void }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const load = () => void apiGet<{ staffBadgeQrDataUrl: string }>('/api/v1/attendance/qr-terminal').then((r) => setSrc(r.staffBadgeQrDataUrl), () => undefined);
    load();
    const id = window.setInterval(load, 45_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <ModalDialog open onClose={onClose} title="My badge" subtitle="Reception scans it when your camera or location does not work. It changes every minute." maxWidth="max-w-sm">
      {src ? <img src={src} alt="My badge code" className="mx-auto w-64 rounded-2xl bg-white p-3" /> : <SkeletonRows rows={3} />}
    </ModalDialog>
  );
}

export function CheckInPage() {
  const toast = useToast();
  const [params] = useSearchParams();
  const poster = params.has('poster');
  const [today, setToday] = useState<Today | null>(null);
  const [err, setErr] = useState('');
  const [photo, setPhoto] = useState<LivePhoto | null>(null);
  const [mode, setMode] = useState<'' | 'scan' | 'outside' | 'badge'>('');
  const [reason, setReason] = useState<string>(FIELD_REASONS[0]);
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => apiGet<Today>('/api/v1/attendance/checkin').then((r) => (setToday(r), setErr('')), (e) => setErr(extractErrorMessage(e, 'Your check-in could not be loaded'))), []);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['attendance']);

  async function saveInternet() {
    setBusy('internet');
    try {
      await apiPost('/api/v1/attendance/office-network', await currentPlace());
      toast.success('Saved. From now on this internet is the office.');
      await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  }

  async function send(what: string, payload: Record<string, unknown>, needsPlace: boolean) {
    setBusy(what);
    try {
      // At the office the server can also see the office internet; anywhere else the place is the proof.
      const at = await currentPlace().catch((e) => {
        if (needsPlace) throw e;
        return {};
      });
      const res = await apiPost<{ waiting?: boolean; dubaiTimeStr: string; note?: string }>('/api/v1/attendance/checkin', { ...payload, ...at });
      if (what === 'out') toast.success(res.note || `You checked out at ${res.dubaiTimeStr}`);
      else toast.success(res.waiting ? 'Sent. Your check-in waits for approval.' : `You are checked in at ${res.dubaiTimeStr}`);
      setPhoto(null);
      setMode('');
      await load();
    } catch (e) {
      if (e instanceof ApiHttpError && (e.payload as { reason?: string } | undefined)?.reason === 'photo') setPhoto(null);
      toast.error(e);
      // The phone may have left the office Wi-Fi since the page was opened.
      await load();
    } finally {
      setBusy('');
    }
  }
  /** On the office internet: no photo. The browser gets the key it is known by, which otherwise comes with the photo. */
  async function onOfficeWifi() {
    setBusy('wifi');
    await apiGet('/api/v1/attendance/photo-task').catch(() => undefined);
    await send('wifi', { action: 'wifi_checkin' }, false);
  }
  const at = (payload: Record<string, unknown>) => ({ ...payload, ...photo });

  if (err && !today) return <ErrorBox message={err} onRetry={load} />;
  if (!today) return <SkeletonRows rows={6} />;
  const { mine } = today;
  const inNow = today.checkedInToday && !today.checkedOutToday;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        eyebrow="My Day"
        title="Check In"
        subtitle={`Office hours today: ${today.schedule.display}`}
        actions={
          <ActionButton size="sm" icon={<IdCard className="h-3.5 w-3.5" />} onClick={() => setMode('badge')}>
            My badge
          </ActionButton>
        }
      />

      {mine.state !== 'none' && (
        <SectionCard title={mine.state === 'counted' ? `Checked in at ${mine.time}` : mine.state === 'waiting' ? `Sent at ${mine.time}: waits for approval` : `The check-in at ${mine.time} was not accepted`}>
          <div className="space-y-2 text-sm" data-testid={`check-in-${mine.state}`}>
            {mine.state === 'waiting' && <p>Your time is kept. A manager, HR or an Owner looks at it because of this:</p>}
            {mine.state === 'refused' && <p>{mine.answer || 'Speak to your manager.'} Check in again below.</p>}
            {mine.state === 'waiting' && (
              <ul className="list-disc space-y-1 pl-5">
                {mine.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            {inNow && (
              <ActionButton variant="danger" size="lg" className="w-full" icon={<LogOut className="h-4 w-4" />} loading={busy === 'out'} onClick={() => void send('out', { action: 'checkout' }, false)}>
                Check out
              </ActionButton>
            )}
          </div>
        </SectionCard>
      )}

      {today.keepsOfficeInternet && !today.onOfficeWifiIp && (
        <SectionCard title="Are you in the office now?" subtitle={`${today.officeInternetSaved ? 'This internet is not known as the office.' : 'The office internet is not saved yet, so check-ins wait for approval.'} If you are on the Wi-Fi ${today.branch.wifi_ssid}, save it here once.`} testId="save-office-internet">
          <ActionButton variant="primary" icon={<Wifi className="h-4 w-4" />} loading={busy === 'internet'} disabled={!!busy} onClick={() => void saveInternet()}>
            This is the office internet
          </ActionButton>
          <p className={`mt-2 text-xs ${MUTED}`}>Only Owners and the Office Admin see this. Your location is checked, and the Owners are told.</p>
        </SectionCard>
      )}

      {!inNow && today.onOfficeWifiIp && (
        <SectionCard title="You are at the office" subtitle={officeInternetText(today)}>
          <ActionButton variant="primary" size="lg" className="w-full" icon={<Building2 className="h-4 w-4" />} loading={busy === 'wifi'} disabled={!!busy} onClick={() => void onOfficeWifi()}>
            Check in
          </ActionButton>
          <p className={`mt-2 text-xs ${MUTED}`}>Allow the location when you are asked. Use your own phone or computer, always the same one.</p>
        </SectionCard>
      )}

      {!inNow && !today.onOfficeWifiIp && (
        <>
          <SectionCard title="1. Your photo" subtitle={`A new photo each time, with your face and the hand sign. ${noPhotoHint({ ...today, names: today.branch.wifi_ssid })}`}>
            <LivePhotoStep value={photo} onChange={setPhoto} onError={(m) => toast.error(m)} />
          </SectionCard>
          <SectionCard title="2. Where are you?">
            {!photo ? (
              <p className={`text-sm ${MUTED}`}>Take the photo first.</p>
            ) : mode === 'scan' ? (
              <CodeScanner
                onClose={() => setMode('')}
                onError={(m) => toast.error(m)}
                onCode={(code) => {
                  setMode('');
                  void send('scan', at({ qrToken: code }), false);
                }}
              />
            ) : (
              <div className="space-y-3">
                <ActionButton variant="primary" size="lg" className="w-full" icon={<Building2 className="h-4 w-4" />} loading={busy === 'office'} disabled={!!busy} onClick={() => void send('office', at(poster ? { qrToken: 'BW-POSTER:reception' } : { action: 'gps_checkin' }), true)}>
                  I am at the office
                </ActionButton>
                <p className={`text-xs ${MUTED}`}>
                  {officeInternetText({ ...today, names: today.branch.wifi_ssid })}
                </p>
                <ActionButton size="lg" className="w-full" icon={<QrCode className="h-4 w-4" />} loading={busy === 'scan'} disabled={!!busy} onClick={() => setMode('scan')}>
                  Scan the reception code
                </ActionButton>
                <ActionButton size="lg" className="w-full" icon={<MapPin className="h-4 w-4" />} disabled={!!busy} aria-expanded={mode === 'outside'} onClick={() => setMode(mode === 'outside' ? '' : 'outside')}>
                  Outside the office
                </ActionButton>
                {mode === 'outside' && (
                  <form
                    className="space-y-3 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send('field', at({ action: 'field_checkin', reason, place }), true);
                    }}
                  >
                    <Field label="Why">
                      <select value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT}>
                        {FIELD_REASONS.map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Building and area" hint="A manager compares it with your location.">
                      <input required minLength={5} maxLength={160} value={place} onChange={(e) => setPlace(e.target.value)} className={INPUT} placeholder="For example: ENBD branch, Al Barsha" />
                    </Field>
                    <ActionButton type="submit" variant="primary" size="lg" className="w-full" loading={busy === 'field'}>
                      Send for approval
                    </ActionButton>
                  </form>
                )}
              </div>
            )}
          </SectionCard>
        </>
      )}

      {today.events.length > 0 && (
        <SectionCard title="Today">
          <ul className="space-y-2 text-sm">
            {today.events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2">
                {e.event_kind === 'CHECK_OUT' ? <LogOut className="h-4 w-4 opacity-60" /> : e.review === 'Waiting for approval' ? <Clock className="h-4 w-4 text-amber-600" /> : <CheckCircle2 className="h-4 w-4 text-[#0E6954]" />}
                <span className="font-semibold tabular-nums">{e.dubai_time_str.replace(' GST', '')}</span>
                <span>{e.event_kind === 'CHECK_OUT' ? 'Checked out' : 'Checked in'}</span>
                {e.event_kind !== 'CHECK_OUT' && e.review !== 'Counted' && <Pill tone={e.review === 'Approved' ? 'emerald' : e.review === 'Not accepted' ? 'crimson' : 'amber'}>{e.review}</Pill>}
                {e.late_minutes > 0 && <Pill tone="amber">{`${e.late_minutes} min late`}</Pill>}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      <p className={`text-xs ${MUTED}`}>
        Going to a bank or a client later today? Start it under{' '}
        <Link to="/field-duty" className="font-semibold text-[#0E6954] underline dark:text-emerald-300">
          Bank & Client Visits
        </Link>
        .
      </p>
      {mode === 'badge' && <Badge onClose={() => setMode('')} />}
    </div>
  );
}
