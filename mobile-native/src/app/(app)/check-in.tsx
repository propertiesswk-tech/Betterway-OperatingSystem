import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import {
  SirenAttributeStrip,
  SirenDetailHeader,
  SirenFilterPills,
} from '@/components/siren-ui';
import { Badge, Button, Card, ErrorBanner, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useOfficeDistance } from '@/lib/geofence';
import { Brand, radius, space, useTheme } from '@/lib/theme';

type Mode = 'office_checkin' | 'scan_reception' | 'my_badge';

type PunchResult =
  | { kind: 'idle' }
  | { kind: 'busy'; label: string }
  | { kind: 'done'; eventKind: string; time: string; late: number }
  | { kind: 'error'; message: string };

const OFFICE_WIFI_SSID = 'Betterway_Mortgage';

export default function CheckIn() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<Mode>('office_checkin');
  const [badgeQr, setBadgeQr] = useState<string | null>(null);
  const [badgeCode, setBadgeCode] = useState<string>('');
  const [badgeLoading, setBadgeLoading] = useState(true);
  const [badgeError, setBadgeError] = useState<string | null>(null);
  const [dutyNote, setDutyNote] = useState('');
  const [status, setStatus] = useState<PunchResult>({ kind: 'idle' });
  const scanLock = useRef(false);
  const office = useOfficeDistance();

  const loadBadge = useCallback(async () => {
    setBadgeLoading(true);
    setBadgeError(null);
    try {
      const res = await api<{ staffBadgeQrDataUrl?: string; badgeCode?: string }>('/attendance/qr-terminal');
      if (res.staffBadgeQrDataUrl) {
        setBadgeQr(res.staffBadgeQrDataUrl);
        setBadgeCode(res.badgeCode || '');
      } else {
        setBadgeError('Signed QR badge unavailable. Tap retry.');
      }
    } catch (err) {
      setBadgeError((err as Error).message || 'Could not load QR badge.');
    } finally {
      setBadgeLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBadge();
  }, [loadBadge]);

  const readCoords = async (): Promise<{ latitude?: number; longitude?: number }> => {
    if (office.coords) {
      return { latitude: office.coords.latitude, longitude: office.coords.longitude };
    }
    try {
      const fg = await Location.requestForegroundPermissionsAsync();
      if (fg.granted) {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      }
    } catch {
      /* optional fallback when on office Wi-Fi */
    }
    return {};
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
        ? 'Recording Duty Check-Out…'
        : extra.qrToken
          ? 'Verifying Reception QR Signature…'
          : 'Verifying Duty Check-In…';
    setStatus({ kind: 'busy', label });
    const coords = action === 'checkout' ? {} : await readCoords();

    try {
      const res = await api<{
        eventKind?: string;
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

  const ssidLabel = office.branch?.wifi_ssid || OFFICE_WIFI_SSID;
  const scheduleDisplay =
    office.schedule?.display || 'Mon–Fri 09:00–18:00 · Sat 10:00–16:00 GST (15m grace)';
  const branchAddress =
    office.branch?.address || 'Office 102, Metha Plaza Building B, Oud Metha, Dubai';
  const cameraActive =
    mode === 'scan_reception' && Boolean(permission?.granted) && status.kind === 'idle';

  const primaryAction: 'wifi_checkin' | 'gps_checkin' | 'remote_checkin' = office.wifiVerified
    ? 'wifi_checkin'
    : office.inside
      ? 'gps_checkin'
      : 'remote_checkin';

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SirenDetailHeader
        title="Attendance & Check-In"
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
                    : 'Not Signed In',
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
                value: office.distance !== null ? `${office.distance}m` : 'Ready',
                label: 'HQ Distance',
              },
            ]}
          />

          {/* UAE Duty Schedule Banner */}
          <Card>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt variant="label" style={{ color: Brand.emerald }}>
                  UAE DUTY SCHEDULE · DUBAI GST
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
                    onPress={() => router.back()}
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
                      {office.wifiVerified
                        ? `Office Wi-Fi Verified (${ssidLabel})`
                        : office.inside
                          ? 'HQ Geofence Verified (Oud Metha)'
                          : 'Mobile / Field Duty Check-In'}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {office.wifiVerified
                        ? `LAN ${office.localIp || 'verified'} · Instant 1-tap attendance unlocked`
                        : office.inside
                          ? `Within ${office.distance ?? 0}m of Oud Metha HQ`
                          : `Not on ${ssidLabel} Wi-Fi — add an optional client/bank visit note or scan Reception QR`}
                    </Txt>
                  </View>
                </Row>

                <Field
                  label="Shift / Client Visit Note (Optional)"
                  value={dutyNote}
                  onChangeText={setDutyNote}
                  placeholder="e.g. Morning desk shift / Morning bank RM meeting at DIFC"
                  maxLength={200}
                />

                {!office.checkedInToday ? (
                  <Button
                    title={
                      office.wifiVerified
                        ? 'Check In via Office Wi-Fi'
                        : office.inside
                          ? 'Check In at HQ (GPS Verified)'
                          : 'Check In (Mobile / Field Duty)'
                    }
                    icon="checkCircle"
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
                    Scan the live 20-second Reception Kiosk QR or the printed Wall Poster QR at Oud Metha HQ.
                  </Txt>
                  <Button title="Grant Camera Access" onPress={requestPermission} style={{ alignSelf: 'stretch' }} />
                </View>
              ) : (
                <View style={styles.centerBox}>
                  <Txt variant="label" style={{ color: Brand.emerald }}>
                    LIVE RECEPTION QR SCANNER
                  </Txt>
                  {/* Bounded camera container prevents Android SurfaceView z-order bleed/flicker */}
                  <View style={styles.cameraViewport}>
                    {cameraActive ? (
                      <CameraView
                        style={StyleSheet.absoluteFill}
                        facing="back"
                        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                        onBarcodeScanned={({ data }) => {
                          if (data) void submitPunch('wifi_checkin', { qrToken: data });
                        }}
                      />
                    ) : null}
                    <View pointerEvents="none" style={styles.reticle} />
                  </View>
                  <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                    Point at the Reception Kiosk screen (20s rotating code) or printed HQ Wall Poster QR.
                  </Txt>
                </View>
              )}
            </Card>
          ) : (
            <Card>
              <View style={styles.centerBox}>
                <Txt variant="label" style={{ color: Brand.emerald }}>
                  SIGNED STAFF ATTENDANCE BADGE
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
                        Generating signed QR…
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

                {badgeCode ? (
                  <Txt variant="caption" tone="faint" numberOfLines={1}>
                    {badgeCode.slice(0, 34)}…
                  </Txt>
                ) : null}

                <Txt variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                  Present this signed QR to the Reception Kiosk scanner or Hikvision terminal at Oud Metha HQ.
                </Txt>
                <Button title="Refresh Signed Badge" kind="secondary" small onPress={() => void loadBadge()} />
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
