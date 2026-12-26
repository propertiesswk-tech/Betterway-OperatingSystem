import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, AppState, View } from 'react-native';

import { LivePhotoStep } from '@/components/live-photo';
import { Choice, Page } from '@/components/page';
import { Badge, Button, Card, EmptyState, Field, Row, success, Txt, warn } from '@/components/ui';
import { clock, VISIT_TONE, VisitCard, VisitDetails } from '@/components/visit-parts';
import { ApiError } from '@/lib/api';
import { type LivePhoto, livePlace, sendWithPhone } from '@/lib/check-in';
import { VISIT_PURPOSES, type VisitRow } from '@/lib/shared/check-in';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

const POINT_EVERY_MS = 2 * 60 * 1000;
const PURPOSES = VISIT_PURPOSES.map((p) => ({ value: p, label: p }));

/** Going to a bank or a client: start, arrive with a live photo, finish with the result. SOS works at any time. */
export default function FieldDuty() {
  const feed = useApi<{ visits: VisitRow[] }>('/field-gps', { areas: ['field'], pollMs: 30_000 });
  const visits = feed.data?.visits ?? [];
  const mine = visits.find((v) => v.mine && !v.endedAt);
  const visitId = mine ? Number(mine.id) : null;
  const [purpose, setPurpose] = useState<(typeof VISIT_PURPOSES)[number]>(VISIT_PURPOSES[0]);
  const [place, setPlace] = useState('');
  const [step, setStep] = useState<'' | 'arrive' | 'finish'>('');
  const [photo, setPhoto] = useState<LivePhoto | null>(null);
  const [outcome, setOutcome] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState('');

  // While the visit is open and the app is on the screen, the way is sent every two minutes.
  useEffect(() => {
    if (!visitId) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      livePlace(false)
        .then((at) => sendWithPhone('/field-gps', { action: 'waypoint', visitId, ...at }))
        .catch(() => {});
    }, POINT_EVERY_MS);
    return () => clearInterval(timer);
  }, [visitId]);

  const run = async (what: string, job: () => Promise<unknown>) => {
    setBusy(what);
    try {
      await job();
      success();
      setStep('');
      setPhoto(null);
      setOutcome('');
    } catch (e) {
      if (e instanceof ApiError && e.reason === 'photo') setPhoto(null);
      warn();
      Alert.alert('Not saved', (e as Error).message);
    } finally {
      setBusy('');
      await feed.reload();
    }
  };

  const start = () =>
    void run('start', async () => {
      await sendWithPhone('/field-gps', { purpose, destinationLabel: place.trim(), ...(await livePlace()) });
      setPlace('');
    });
  const pin = () => void run('pin', async () => sendWithPhone('/field-gps', { action: 'waypoint', visitId, ...(await livePlace()) }));
  const arrive = () => void run('arrive', async () => sendWithPhone('/field-gps', { action: 'arrive', visitId, ...photo, ...(await livePlace()) }));
  // Without a location the visit can still be finished; a manager then looks at it.
  const finish = () => void run('end', async () => sendWithPhone('/field-gps', { action: 'end', visitId, outcomeNotes: outcome.trim(), ...(await livePlace().catch(() => ({}))) }));
  const sos = () =>
    Alert.alert('Send SOS?', 'The Owners and managers are alerted at once, with your location.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send SOS',
        style: 'destructive',
        onPress: () =>
          void run('sos', async () => {
            // The call for help goes first. The place follows when it is found.
            const { visitId: id } = await sendWithPhone<{ visitId: string }>('/field-gps', { action: 'sos', visitId: visitId ?? undefined, reason: 'Help is needed at once' });
            void livePlace()
              .then((at) => sendWithPhone('/field-gps', { action: 'waypoint', visitId: id, ...at }))
              .catch(() => {});
          }),
      },
    ]);

  const others = visits.filter((v) => v !== mine);
  return (
    <Page title="Bank & client visits" subtitle="Start when you leave, take a live photo when you arrive, and finish with the result." feed={feed}>
      {mine ? (
        <Card style={{ gap: space.md }}>
          <Row style={{ alignItems: 'flex-start', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Txt variant="h2">{mine.place}</Txt>
              <Txt variant="caption" tone="muted">
                {[mine.purpose, `started ${clock(mine.startedAt)}`, mine.arrivedAt && `arrived ${clock(mine.arrivedAt)}`].filter(Boolean).join(' · ')}
              </Txt>
            </View>
            <Badge label={mine.state} tone={VISIT_TONE[mine.state]} />
          </Row>
          {step === 'arrive' ? (
            <>
              <Txt>Take a photo of yourself at the place. It is kept with your location and the time.</Txt>
              <LivePhotoStep value={photo} onChange={setPhoto} onError={(m) => Alert.alert('Your photo', m)} />
              <Button title="Record my arrival" icon="checkCircle" loading={busy === 'arrive'} disabled={!photo || !!busy} onPress={arrive} />
              <Button title="Back" kind="secondary" disabled={!!busy} onPress={() => setStep('')} />
            </>
          ) : step === 'finish' ? (
            <>
              {mine.arrivedAt ? null : <Txt>You did not record your arrival, so a manager looks at this visit.</Txt>}
              <Field label="What came out of it?" value={outcome} onChangeText={setOutcome} multiline maxLength={1000} placeholder="For example: offer letter signed, valuation next week" />
              <Button title="Finish and save" icon="checkCircle" loading={busy === 'end'} disabled={!!busy || outcome.trim().length < 3} onPress={finish} />
              <Button title="Back" kind="secondary" disabled={!!busy} onPress={() => setStep('')} />
            </>
          ) : (
            <>
              {mine.arrivedAt ? (
                <Button title="Finish visit" icon="checkCircle" onPress={() => setStep('finish')} />
              ) : (
                <>
                  <Button title="I have arrived" icon="camera" onPress={() => setStep('arrive')} />
                  <Button title="Finish without arriving" kind="secondary" onPress={() => setStep('finish')} />
                </>
              )}
              <Button title="Send my location" icon="pin" kind="secondary" loading={busy === 'pin'} disabled={!!busy} onPress={pin} />
              <Txt variant="caption" tone="muted">
                Your location is kept only while the visit is open. Keep the app open so the way is complete.
              </Txt>
            </>
          )}
        </Card>
      ) : feed.data ? (
        <Card style={{ gap: space.md }}>
          <Txt variant="h2">Start a visit</Txt>
          <Field label="Where are you going?" value={place} onChangeText={setPlace} maxLength={160} placeholder="For example: Trustee office, Al Barsha" />
          <Choice label="What for" options={PURPOSES} value={purpose} onChange={setPurpose} />
          <Button title="Start the visit" icon="pin" loading={busy === 'start'} disabled={!!busy || place.trim().length < 3} onPress={start} />
        </Card>
      ) : null}
      <Button kind="danger" icon="warning" title="SOS" loading={busy === 'sos'} onPress={sos} />
      <Button small kind="ghost" title="Write a visit report" onPress={() => router.push('/field-report')} />
      {others.length ? <Txt variant="h2">Recent visits</Txt> : feed.data && !mine ? <EmptyState icon="pin" title="No visits yet" body="The first one you start appears here." /> : null}
      {others.map((v) => (
        <VisitCard key={v.id} v={v} onPress={() => setOpen(Number(v.id))} />
      ))}
      {open !== null ? <VisitDetails id={open} onClose={() => setOpen(null)} onDone={() => void feed.reload()} /> : null}
    </Page>
  );
}
