import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { CodeScanner, LivePhotoStep } from '@/components/live-photo';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Choice } from '@/components/page';
import { SirenDetailHeader } from '@/components/siren-ui';
import { Badge, Button, Card, ErrorBanner, Field, Row, Skeleton, success, Txt, warn } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { type LivePhoto, livePlace, sendWithPhone } from '@/lib/check-in';
import type { AttendanceToday } from '@/lib/geofence';
import { FIELD_REASONS, type FieldReason, noPhotoHint, officeInternetText } from '@/lib/shared/check-in';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Mode = '' | 'scan' | 'outside' | 'badge' | 'colleague';

const REASONS = FIELD_REASONS.map((r) => ({ value: r, label: r }));
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** The staff badge. It changes every minute, so a picture of it is worth nothing. */
function MyBadge({ onClose }: { onClose: () => void }) {
  const { data, error, reload } = useApi<{ staffBadgeQrDataUrl: string }>('/attendance/qr-terminal', { pollMs: 45_000 });
  return (
    <Card style={{ gap: space.md, alignItems: 'center' }}>
      <Txt variant="h2">My badge</Txt>
      {data ? <Image source={{ uri: data.staffBadgeQrDataUrl }} style={{ width: 230, height: 230 }} contentFit="contain" accessibilityLabel="My badge code" /> : error ? <ErrorBanner message={error.message} onRetry={reload} /> : <ActivityIndicator />}
      <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        Reception scans it when your camera or location does not work. It changes every minute.
      </Txt>
      <Button title="Close" kind="secondary" onPress={onClose} style={{ alignSelf: 'stretch' }} />
    </Card>
  );
}

export default function CheckIn() {
  const t = useTheme();
  // "Scan" shortcuts open the code scanner as soon as the photo is taken. On the office Wi-Fi neither is needed.
  const { mode: opened } = useLocalSearchParams<{ mode?: string }>();
  const { data: today, error, reload } = useApi<AttendanceToday>('/attendance/checkin', { pollMs: 45_000, areas: ['attendance'] });
  const [mode, setMode] = useState<Mode>(opened === 'scan' ? 'scan' : '');
  const [photo, setPhoto] = useState<LivePhoto | null>(null);
  const [reason, setReason] = useState<FieldReason>(FIELD_REASONS[0]);
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState('');

  const say = (title: string, message: string) => {
    warn();
    Alert.alert(title, message);
  };

  /** At the office the server also sees the office internet; anywhere else the place is the proof. */
  const send = async (what: string, body: Record<string, unknown>, needsPlace: boolean) => {
    setBusy(what);
    try {
      const at = await livePlace().catch((e) => {
        if (needsPlace) throw e;
        return {};
      });
      const res = await sendWithPhone<{ waiting?: boolean; dubaiTimeStr: string; note?: string; personName?: string }>('/attendance/checkin', { ...body, ...(what === 'out' || what === 'wifi' ? {} : photo), ...at });
      success();
      setPhoto(null);
      setMode('');
      if (what === 'colleague') Alert.alert('Checked in', `${res.personName} is checked in at ${res.dubaiTimeStr}.`);
      else if (what === 'out' && res.note) Alert.alert('Checked out', res.note);
    } catch (e) {
      if (e instanceof ApiError && e.reason === 'photo') setPhoto(null);
      say('Not recorded', (e as Error).message);
    } finally {
      setBusy('');
      await reload();
    }
  };

  const saveInternet = async () => {
    setBusy('internet');
    try {
      await api('/attendance/office-network', { body: await livePlace() });
      success();
      Alert.alert('Saved', 'From now on this internet is the office.');
    } catch (e) {
      say('Not saved', (e as Error).message);
    } finally {
      setBusy('');
      await reload();
    }
  };

  const mine = today?.mine;
  const inNow = Boolean(today?.checkedInToday && !today.checkedOutToday);
  const office = Boolean(today?.onOfficeWifiIp);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SirenDetailHeader title="Check in" onBack={leave} verified={mine?.state === 'counted'} rightIcon="tasks" rightAccessibilityLabel="Open the daily close" onPressRight={() => router.push('/day-close')} />
      <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
        {!today || !mine ? (
          <>
            <Skeleton height={120} />
            <Skeleton height={200} />
          </>
        ) : (
          <>
            {today.schedule ? <Txt tone="muted">Office hours today: {today.schedule.display}</Txt> : null}

            {mine.state !== 'none' ? (
              <Card style={{ gap: space.sm }}>
                <Txt variant="h2">
                  {mine.state === 'counted' ? `Checked in at ${mine.time}` : mine.state === 'waiting' ? `Sent at ${mine.time}: waits for approval` : `The check-in at ${mine.time} was not accepted`}
                </Txt>
                {mine.state === 'waiting' ? <Txt>Your time is kept. A manager, HR or an Owner looks at it because of this:</Txt> : null}
                {mine.state === 'refused' ? <Txt>{mine.answer || 'Speak to your manager.'} Check in again below.</Txt> : null}
                {mine.state === 'waiting' ? mine.reasons.map((r) => <Txt key={r}>• {r}</Txt>) : null}
                {inNow ? (
                  <Row style={{ gap: space.sm, marginTop: space.xs }}>
                    <Button title="Check out" icon="logout" kind="gold" style={{ flex: 1 }} loading={busy === 'out'} disabled={!!busy} onPress={() => void send('out', { action: 'checkout' }, false)} />
                    <Button title="Daily close" kind="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => router.push('/day-close')} />
                  </Row>
                ) : null}
              </Card>
            ) : null}

            {today.keepsOfficeInternet && !office ? (
              <Card style={{ gap: space.sm }}>
                <Txt variant="h2">Are you in the office now?</Txt>
                <Txt tone="muted">
                  {today.officeInternetSaved ? 'This internet is not known as the office.' : 'The office internet is not saved yet, so check-ins wait for approval.'} If you are on the Wi-Fi {today.branch?.wifi_ssid}, save it here once.
                </Txt>
                <Button title="This is the office internet" icon="building" loading={busy === 'internet'} disabled={!!busy} onPress={() => void saveInternet()} />
              </Card>
            ) : null}

            {!inNow && office ? (
              <Card style={{ gap: space.md }}>
                <Txt variant="h2">You are at the office</Txt>
                <Txt tone="muted">{officeInternetText(today)}</Txt>
                <Button title="Check in" icon="building" loading={busy === 'wifi'} disabled={!!busy} onPress={() => void send('wifi', { action: 'wifi_checkin' }, false)} />
                <Txt variant="caption" tone="muted">Allow the location when you are asked. Use your own phone.</Txt>
              </Card>
            ) : null}

            {!inNow && !office ? (
              <>
                <Card style={{ gap: space.md }}>
                  <Txt variant="h2">1. Your photo</Txt>
                  {today.officeInternetSaved ? <Txt tone="muted">{noPhotoHint({ ...today, names: today.branch?.wifi_ssid })}</Txt> : null}
                  <LivePhotoStep value={photo} onChange={setPhoto} onError={(m) => say('Your photo', m)} />
                </Card>
                <Card style={{ gap: space.md }}>
                  <Txt variant="h2">2. Where are you?</Txt>
                  {!photo ? (
                    <Txt tone="muted">Take the photo first.</Txt>
                  ) : busy === 'scan' ? (
                    <ActivityIndicator size="large" color={t.primary} />
                  ) : mode === 'scan' ? (
                    <CodeScanner hint="Point the camera at the code on the reception screen." onClose={() => setMode('')} onCode={(code) => void send('scan', { qrToken: code }, false)} />
                  ) : (
                    <>
                      <Button title="I am at the office" icon="building" loading={busy === 'office'} disabled={!!busy} onPress={() => void send('office', { action: 'gps_checkin' }, true)} />
                      <Txt variant="caption" tone="muted">
                        {officeInternetText({ ...today, names: today.branch?.wifi_ssid })}
                      </Txt>
                      <Button title="Scan the reception code" icon="qr" kind="secondary" disabled={!!busy} onPress={() => setMode('scan')} />
                      <Button title="Outside the office" icon="pin" kind="secondary" disabled={!!busy} onPress={() => setMode(mode === 'outside' ? '' : 'outside')} />
                      {mode === 'outside' ? (
                        <View style={{ gap: space.md }}>
                          <Choice label="Why" options={REASONS} value={reason} onChange={setReason} />
                          <Field label="Building and area" value={place} onChangeText={setPlace} maxLength={160} placeholder="For example: ENBD branch, Al Barsha" />
                          <Button title="Send for approval" icon="send" loading={busy === 'field'} disabled={!!busy || place.trim().length < 5} onPress={() => void send('field', { action: 'field_checkin', reason, place: place.trim() }, true)} />
                        </View>
                      ) : null}
                    </>
                  )}
                </Card>
              </>
            ) : null}

            {today.events.length ? (
              <Card style={{ gap: space.sm }}>
                <Txt variant="h2">Today</Txt>
                {today.events.map((e, i) => (
                  <Row key={e.id ?? i} style={{ justifyContent: 'space-between', gap: space.sm }}>
                    <Txt style={{ flex: 1 }}>
                      {e.event_kind === 'CHECK_OUT' ? 'Checked out' : 'Checked in'} at {e.dubai_time_str.replace(' GST', '')}
                    </Txt>
                    {e.event_kind !== 'CHECK_OUT' && e.review && e.review !== 'Counted' ? <Badge label={e.review} tone={e.review === 'Approved' ? 'success' : e.review === 'Not accepted' ? 'danger' : 'warning'} /> : null}
                    {(e.late_minutes ?? 0) > 0 ? <Badge label={`${e.late_minutes} min late`} tone="warning" /> : null}
                  </Row>
                ))}
              </Card>
            ) : null}

            {mode === 'badge' ? (
              <MyBadge onClose={() => setMode('')} />
            ) : mode === 'colleague' ? (
              <Card>
                <CodeScanner hint="Point the camera at the badge on your colleague's phone." onClose={() => setMode('')} onCode={(code) => void send('colleague', { qrToken: code }, false)} />
              </Card>
            ) : (
              <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
                <Button small title="My badge" icon="card" kind="secondary" style={{ flex: 1, minWidth: 140 }} onPress={() => setMode('badge')} />
                {today.scansBadges ? <Button small title="Scan a colleague’s badge" icon="qr" kind="secondary" style={{ flex: 1, minWidth: 190 }} loading={busy === 'colleague'} onPress={() => setMode('colleague')} /> : null}
              </Row>
            )}
            <Button small kind="ghost" title="Going to a bank or a client later? Start the visit" onPress={() => router.push('/field-duty')} />
          </>
        )}
      </KeyboardScroll>
    </View>
  );
}
