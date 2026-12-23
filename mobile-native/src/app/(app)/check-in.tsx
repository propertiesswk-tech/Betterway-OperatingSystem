import { type BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import {
  SirenAttributeStrip,
  SirenDetailHeader,
  SirenFilterPills,
} from '@/components/siren-ui';
import { Badge, Button, Card, ErrorBanner, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { askPermission } from '@/lib/ask-permission';
import { useAuth } from '@/lib/auth';
import { locateOnTap, useOfficeDistance } from '@/lib/geofence';
import { Brand, radius, space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

type Mode = 'office_checkin' | 'scan_reception' | 'my_badge';

type PunchResult =
  | { kind: 'idle' }
  | { kind: 'busy'; label: string }
  | { kind: 'done'; eventKind: string; time: string; late: number }
  | { kind: 'error'; message: string };

const OFFICE_WIFI_SSID = 'Betterway_Mortgage';
const QR_ONLY = { barcodeTypes: ['qr' as const] };

/** The camera. It is drawn once: the checks that run beside it do not restart it. */
const Scanner = memo(function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const read = useCallback(({ data }: BarcodeScanningResult) => {
    if (data) onCode(data);
  }, [onCode]);
  return <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={QR_ONLY} onBarcodeScanned={read} />;
});

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function CheckIn() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  // "Scan" shortcuts open the camera straight away.
  const { mode: opened } = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(opened === 'scan' ? 'scan_reception' : 'office_checkin');
  const [dutyNote, setDutyNote] = useState('');
  const [status, setStatus] = useState<PunchResult>({ kind: 'idle' });
  const scanLock = useRef(false);
  const office = useOfficeDistance();
  const {
    data: badgeData,
    loading: badgeInitialLoading,
    refreshing: badgeRefreshing,
    error: badgeApiErr,
    reload: loadBadge,
  } = useApi<{ staffBadgeQrDataUrl?: string; badgeCode?: string }>('/attendance/qr-terminal');
  const badgeLoading = badgeInitialLoading || (badgeRefreshing && !badgeData?.staffBadgeQrDataUrl);
  const badgeQr = badgeData?.staffBadgeQrDataUrl ?? null;
  const badgeError =
    badgeApiErr?.message ??
    (!badgeLoading && !badgeQr ? 'Your badge could not be loaded. Tap Refresh.' : null);

  /** On the office Wi-Fi the position is not needed, so nobody waits for it. */
  const readCoords = async (): Promise<{ latitude?: number; longitude?: number }> => {
    if (office.wifiVerified) return {};
    const here = office.coords ?? (await locateOnTap());
    return here ? { latitude: here.latitude, longitude: here.longitude } : {};
  };

  const resetStatus = () => {
    scanLock.current = false;
    setStatus({ kind: 'idle' });
    office.refreshNetwork();
  };

  const submitPunch = async (
    action: 'wifi_checkin' | 'gps_checkin' | 'remote_checkin' | 'checkout',
    extra: { qrToken?: string } = {},
  ) => {
    if (scanLock.current) return;
    scanLock.current = true;
    const label =
      action === 'checkout'
        ? 'Checking you out…'
        : extra.qrToken
          ? 'Checking the code…'
          : 'Checking you in…';
    setStatus({ kind: 'busy', label });
    const coords = action === 'checkout' ? {} : await readCoords();

    try {
      const res = await api<{
        eventKind?: string;
        personName?: string;
        dubaiTimeStr?: string;
        lateMinutes?: number;
      }>('/attendance/checkin', {
        body: {
          action,
          ...(extra.qrToken ? { qrToken: extra.qrToken } : {}),
          localIp: office.localIp ?? undefined,
          notes: dutyNote.trim() || undefined,
          ...coords,
        },
      });
      success();
      office.reload();
      setStatus({
        kind: 'done',
        eventKind: res.eventKind || (action === 'checkout' ? 'CHECK_OUT' : 'CHECK_IN'),
        time: res.dubaiTimeStr || 'Now GST',
        late: Number(res.lateMinutes || 0),
      });
    } catch (err) {
      warn();
      scanLock.current = false;
      setStatus({ kind: 'error', message: (err as Error).message || 'Check-in failed. Please retry.' });
    }
  };

  // The camera keeps one steady function; it always runs the newest check-in.
  const punch = useRef(submitPunch);
  useEffect(() => {
    punch.current = submitPunch;
  });
  const onCode = useCallback((code: string) => void punch.current('wifi_checkin', { qrToken: code }), []);
  const cameraOff = permission && !permission.granted && !permission.canAskAgain;

  const ssidLabel = office.branch?.wifi_ssid || OFFICE_WIFI_SSID;
  const scheduleDisplay =
    office.schedule?.display || 'Mon–Fri 09:30–18:30 · Sat 10:00–16:00 GST (15m grace)';
  const branchAddress =
    office.branch?.address || '';
  const cameraActive =
    mode === 'scan_reception' && Boolean(permission?.granted) && status.kind === 'idle';

  const primaryAction: 'wifi_checkin' | 'gps_checkin' | 'remote_checkin' = office.wifiVerified
    ? 'wifi_checkin'
    : office.inside
      ? 'gps_checkin'
      : 'remote_checkin';
  // Until the Wi-Fi and the position are known, the button would offer the wrong kind of check-in.
  const looking = !office.ready || (!office.wifiVerified && !office.coords && office.locating);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SirenDetailHeader
        title="Attendance & Check-In"
        onBack={leave}
        verified={office.checkedInToday}
        rightIcon="tasks"
        rightAccessibilityLabel="Open Daily Close"
        onPressRight={() => router.push('/day-close')}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, space.xl) + 32,
          gap: space.md,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <SirenFilterPills
          items={[
            { key: 'office_checkin', label: 'Office & GPS' },
            { key: 'scan_reception', label: 'Scan Reception QR' },
            { key: 'my_badge', label: 'My QR Badge' },
          ]}
          selectedKey={mode}
          onSelect={(k) => {
            scanLock.current = false;
            if (status.kind === 'error' || status.kind === 'done') setStatus({ kind: 'idle' });
            setMode(k as Mode);
          }}
          contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: 4 }}
        />

        <View style={{ paddingHorizontal: space.xl, gap: space.md }}>
          {office.error ? <ErrorBanner message={office.error.message} onRetry={office.reload} /> : null}

          {/* Live Duty Status Strip */}
          <SirenAttributeStrip
            items={[
              {
                icon: office.checkedInToday ? 'checkCircle' : 'clock',
                iconColor: office.checkedInToday ? '#0E6954' : '#D7B158',
                value: office.checkedOutToday
                  ? 'Checked Out'
                  : office.checkedInToday
                    ? 'On Duty'
                    : office.ready
                      ? 'Not Signed In'
                      : 'Checking…',
                label: 'Today Status',
              },
              {
                icon: 'bolt',
                iconColor: office.wifiVerified ? '#0E6954' : '#64748B',
                value: office.wifiVerified ? 'Verified' : office.onWifi ? 'Other Wi-Fi' : 'Mobile Data',
                label: ssidLabel,
              },
              {
                icon: 'pin',
                iconColor: office.inside ? '#0E6954' : '#D7B158',
                value: office.distance !== null ? `${office.distance}m` : office.locating ? 'Checking…' : office.denied ? 'Location off' : 'Not known',
                label: 'To the office',
              },
            ]}
          />

          {/* UAE Duty Schedule Banner */}
          <Card>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt variant="label" style={{ color: Brand.emerald }}>
                  OFFICE HOURS
                </Txt>
                <Txt variant="bodyStrong" style={{ marginTop: 2 }}>
                  {scheduleDisplay}
                </Txt>
                <Txt variant="caption" tone="muted" style={{ marginTop: 2 }}>
                  {branchAddress}
                </Txt>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh Wi-Fi and GPS status"
                onPress={office.refreshNetwork}
                style={styles.refreshCircle}>
                <Icon name="bolt" size={16} color="#0E6954" />
              </Pressable>
            </Row>
          </Card>

          {/* Status Feedback Panel */}
          {status.kind === 'busy' ? (
            <Card>
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={Brand.emerald} />
                <Txt variant="bodyStrong">{status.label}</Txt>
              </View>
            </Card>
          ) : status.kind === 'done' ? (
            <Card>
              <View style={styles.centerBox}>
                <View style={styles.okBubble}>
                  <Icon name="checkCircle" size={38} color="#FFFFFF" />
                </View>
                <Txt variant="h2" style={{ textAlign: 'center' }}>
                  {status.eventKind === 'CHECK_OUT' ? 'Checked Out' : 'Checked In'} · {status.time}
                </Txt>
                <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                  {status.eventKind === 'CHECK_OUT'
                    ? 'Your duty shift punch has been logged cleanly.'
                    : status.late > 0
                      ? `Recorded ${status.late} min after grace window (${scheduleDisplay}).`
                      : 'On time within Betterway UAE duty schedule. Have a productive session!'}
                </Txt>
                <Row style={{ gap: space.sm, alignSelf: 'stretch', marginTop: 6 }}>
                  <Button
                    title="Done"
                    style={{ flex: 1 }}
                    onPress={leave}
                  />
                  <Button
                    title="Stay Here"
                    kind="secondary"
                    style={{ flex: 1 }}
                    onPress={resetStatus}
                  />
                </Row>
              </View>
            </Card>
          ) : status.kind === 'error' ? (
            <Card>
              <View style={styles.centerBox}>
                <Icon name="warning" size={38} color="#B91C1C" />
                <Txt variant="bodyStrong" style={{ textAlign: 'center', color: '#B91C1C' }}>
                  {status.message}
                </Txt>
                <Button title="Try Again" onPress={resetStatus} style={{ alignSelf: 'stretch' }} />
              </View>
            </Card>
          ) : mode === 'office_checkin' ? (
            <Card>
              <View style={{ gap: space.md }}>
                <Row style={{ alignItems: 'center', gap: space.md }}>
                  <View
                    style={[
                      styles.modeIconWrap,
                      { backgroundColor: office.wifiVerified || office.inside ? '#0E6954' : '#FEF3C7' },
                    ]}>
                    <Icon
                      name={office.wifiVerified || office.inside ? 'checkCircle' : 'pin'}
                      size={26}
                      color={office.wifiVerified || office.inside ? '#FFFFFF' : '#B45309'}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">
                      {looking
                        ? 'Checking where you are…'
                        : office.wifiVerified
                        ? `Office Wi-Fi Verified (${ssidLabel})`
                        : office.inside
                          ? 'You are at the office'
                          : 'Field duty check-in'}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {looking
                        ? 'This takes a few seconds'
                        : office.wifiVerified
                        ? 'You are on the office network'
                        : office.inside
                          ? `${office.distance ?? 0} m from the office`
                          : `You are away from the office. Add a note about your visit, or join ${ssidLabel} Wi-Fi.`}
                    </Txt>
                  </View>
                </Row>

                <Field
                  label="Shift / Client Visit Note (Optional)"
                  value={dutyNote}
                  onChangeText={setDutyNote}
                  placeholder="e.g. Morning desk shift / Morning bank meeting"
                  maxLength={200}
                />

                {!office.checkedInToday ? (
                  <Button
                    title={
                      office.wifiVerified
                        ? 'Check in at the office'
                        : office.inside
                          ? 'Check in at the office'
                          : 'Check in for field duty'
                    }
                    icon="checkCircle"
                    loading={looking}
                    onPress={() => void submitPunch(primaryAction)}
                  />
                ) : (
                  <View style={{ gap: space.sm }}>
                    {!office.checkedOutToday ? (
                      <Button
                        title="Check Out for Today"
                        icon="logout"
                        kind="gold"
                        onPress={() => void submitPunch('checkout')}
                      />
                    ) : null}
                    <Row style={{ gap: space.sm }}>
                      <Button
                        title="Log Re-Entry"
                        kind="secondary"
                        style={{ flex: 1 }}
                        disabled={looking}
                        onPress={() => void submitPunch(primaryAction)}
                      />
                      <Button
                        title="Daily Close"
                        kind="secondary"
                        style={{ flex: 1 }}
                        onPress={() => router.push('/day-close')}
                      />
                    </Row>
                  </View>
                )}
              </View>
            </Card>
          ) : mode === 'scan_reception' ? (
            <Card>
              {!permission ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator color={Brand.emerald} />
                  <Txt variant="caption" tone="muted">
                    Checking camera permission…
                  </Txt>
                </View>
              ) : !permission.granted ? (
                <View style={styles.centerBox}>
                  <Icon name="qr" size={38} color={Brand.emerald} />
                  <Txt variant="h2" style={{ textAlign: 'center' }}>
                    Allow Camera for Reception QR
                  </Txt>
                  <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                    Scan the code on the reception screen or the wall poster.
                  </Txt>
                  <Button
                    title={cameraOff ? 'Open the phone settings' : 'Allow the camera'}
                    onPress={() => void (cameraOff ? Linking.openSettings() : askPermission(requestPermission))}
                    style={{ alignSelf: 'stretch' }}
                  />
                </View>
              ) : (
                <View style={styles.centerBox}>
                  <Txt variant="label" style={{ color: Brand.emerald }}>
                    SCAN THE RECEPTION CODE
                  </Txt>
                  {/* Bounded camera container prevents Android SurfaceView z-order bleed/flicker */}
                  <View style={styles.cameraViewport}>
                    {cameraActive ? <Scanner onCode={onCode} /> : null}
                    <View pointerEvents="none" style={styles.reticle} />
                  </View>
                  <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                    Point the camera at the reception screen or the wall poster. Reception staff can also scan a colleague’s badge.
                  </Txt>
                </View>
              )}
            </Card>
          ) : (
            <Card>
              <View style={styles.centerBox}>
                <Txt variant="label" style={{ color: Brand.emerald }}>
                  MY BADGE
                </Txt>
                <Txt variant="h2" style={{ textAlign: 'center' }}>
                  {user?.name || 'Betterway Staff'}
                </Txt>
                <Txt variant="caption" tone="muted">
                  {user?.empCode || 'BW'} · {user?.designation || 'Mortgage Advisory'}
                </Txt>

                <View style={styles.qrFrame}>
                  {badgeLoading ? (
                    <View style={styles.qrPlaceholder}>
                      <ActivityIndicator size="large" color={Brand.emerald} />
                      <Txt variant="caption" tone="muted">
                        Loading your badge…
                      </Txt>
                    </View>
                  ) : badgeQr ? (
                    <Image source={{ uri: badgeQr }} style={{ width: 210, height: 210 }} contentFit="contain" />
                  ) : (
                    <View style={styles.qrPlaceholder}>
                      <Icon name="warning" size={28} color="#B45309" />
                      <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                        {badgeError || 'Badge unavailable'}
                      </Txt>
                    </View>
                  )}
                </View>

                <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                  Show this to reception. The Office Admin or HR scans it with their Betterway app. It is valid today only.
                </Txt>
                <Button title="Refresh" kind="secondary" small onPress={loadBadge} />
              </View>
            </Card>
          )}

          {/* Today's Punches Timeline */}
          {office.events.length > 0 ? (
            <Card>
              <View style={{ gap: 10 }}>
                <Txt variant="label" tone="muted">
                  TODAY&apos;S ATTENDANCE LOG
                </Txt>
                {office.events.map((ev, idx) => (
                  <Row
                    key={ev.id ?? `${ev.event_kind}-${idx}`}
                    style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <Row style={{ alignItems: 'center', gap: 8 }}>
                      <Icon
                        name={ev.event_kind === 'CHECK_OUT' ? 'logout' : 'checkCircle'}
                        size={16}
                        color={ev.event_kind === 'CHECK_OUT' ? '#D7B158' : '#0E6954'}
                      />
                      <View>
                        <Txt variant="bodyStrong">
                          {ev.event_kind === 'CHECK_OUT' ? 'Check-Out' : 'Check-In'} · {ev.dubai_time_str}
                        </Txt>
                        <Txt variant="caption" tone="muted">
                          {ev.terminal_type || 'Betterway HQ'}
                        </Txt>
                      </View>
                    </Row>
                    <Badge
                      label={
                        ev.event_kind === 'CHECK_OUT'
                          ? 'Completed'
                          : (ev.late_minutes ?? 0) > 0
                            ? `${ev.late_minutes}m late`
                            : 'On Time'
                      }
                      tone={(ev.late_minutes ?? 0) > 0 ? 'warning' : 'success'}
                    />
                  </Row>
                ))}
              </View>
            </Card>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  refreshCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E8F3EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
  },
  okBubble: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#0E6954',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraViewport: {
    width: 264,
    height: 264,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: '#070E1A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticle: {
    width: 204,
    height: 204,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: '#D7B158',
  },
  qrFrame: {
    padding: 16,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE6E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrPlaceholder: {
    width: 210,
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
