import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Button, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useOfficeDistance } from '@/lib/geofence';
import { Brand, radius, space } from '@/lib/theme';

// Full-screen camera surface: always ink, like the lock screen, regardless of theme.
const INK = '#0a0d0c';

type State =
  | { kind: 'scan' }
  | { kind: 'busy' }
  | { kind: 'done'; time: string; late: number }
  | { kind: 'error'; message: string };

const OFFICE_WIFI_SSID = 'Betterway_Mortgage';

export default function CheckIn() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<'wifi_checkin' | 'scan_reception' | 'my_badge'>('wifi_checkin');
  const [badgeQr, setBadgeQr] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: 'scan' });
  const handled = useRef(false);
  const office = useOfficeDistance();

  useEffect(() => {
    void api<{ staffBadgeQrDataUrl?: string }>('/attendance/qr-terminal')
      .then((res) => {
        if (res.staffBadgeQrDataUrl) setBadgeQr(res.staffBadgeQrDataUrl);
      })
      .catch(() => {});
  }, []);

  const readOptionalCoords = async (): Promise<{ latitude?: number; longitude?: number }> => {
    if (office.coords) {
      return { latitude: office.coords.latitude, longitude: office.coords.longitude };
    }
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.granted) {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      }
    } catch {
      /* optional when verified on Betterway_Mortgage office Wi-Fi */
    }
    return {};
  };

  const onWifiCheckIn = async () => {
    if (handled.current) return;
    handled.current = true;
    setState({ kind: 'busy' });
    const coords = await readOptionalCoords();
    try {
      const res = await api<{ dubaiTimeStr?: string; lateMinutes?: number }>('/attendance/checkin', {
        body: {
          action: 'wifi_checkin',
          localIp: office.localIp ?? undefined,
          ...coords,
        },
      });
      success();
      setState({ kind: 'done', time: res.dubaiTimeStr ?? '', late: res.lateMinutes ?? 0 });
    } catch (err) {
      warn();
      setState({ kind: 'error', message: (err as Error).message });
    }
  };

  const onScan = async (qrToken: string) => {
    if (handled.current) return;
    handled.current = true;
    setState({ kind: 'busy' });
    const coords = await readOptionalCoords();
    try {
      const res = await api<{ dubaiTimeStr?: string; lateMinutes?: number }>('/attendance/checkin', {
        body: {
          qrToken,
          localIp: office.localIp ?? undefined,
          ...coords,
        },
      });
      success();
      setState({ kind: 'done', time: res.dubaiTimeStr ?? '', late: res.lateMinutes ?? 0 });
    } catch (err) {
      warn();
      setState({ kind: 'error', message: (err as Error).message });
    }
  };

  const retry = () => {
    handled.current = false;
    setState({ kind: 'scan' });
    office.refreshNetwork();
  };

  const ssidLabel = office.branch?.wifi_ssid || OFFICE_WIFI_SSID;
  // Once connected to Betterway_Mortgage Wi-Fi, NEVER shut off the camera due to indoor GPS meter drift.
  const canOpenCamera =
    mode === 'scan_reception' &&
    Boolean(permission?.granted) &&
    state.kind === 'scan' &&
    (office.wifiVerified || !(office.branch?.geofence_lock_enabled && office.inside === false));

  return (
    <View style={{ flex: 1, backgroundColor: INK }}>
      {canOpenCamera ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => void onScan(data)}
        />
      ) : null}

      <View style={[styles.top, { paddingTop: insets.top + space.md, gap: space.sm }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="h2" tone="heroText" numberOfLines={1}>
            Office Check-In
          </Txt>
          <Txt variant="caption" style={{ color: Brand.goldGleam }} numberOfLines={2}>
            Office Wi-Fi: {ssidLabel} · 10.255.254.0/24
          </Txt>
        </View>
        <Button small kind="secondary" title="Close" color="#fff" style={styles.glass} onPress={() => router.back()} />
      </View>

      {/* Mode Switch: Instant Office Wi-Fi Check-In | Scan Reception QR | Show Staff Badge */}
      <Row style={styles.modeSwitch}>
        {(
          [
            ['wifi_checkin', 'Wi-Fi Check-In'],
            ['scan_reception', 'Scan QR'],
            ['my_badge', 'My Badge'],
          ] as const
        ).map(([id, label]) => {
          const active = mode === id;
          return (
            <Pressable
              key={id}
              onPress={() => {
                setMode(id);
                if (state.kind === 'error') retry();
              }}
              style={[styles.modeBtn, active && { backgroundColor: Brand.gold }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.modeBtnText, { color: active ? INK : '#E5E7EB' }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </Row>

      {/* Live Office Wi-Fi Status Banner (hardcoded primary check — zero indoor GPS meter block) */}
      <Pressable
        onPress={office.refreshNetwork}
        style={[
          styles.fence,
          { borderColor: office.wifiVerified ? Brand.mint : office.checkingWifi ? 'rgba(255,255,255,0.2)' : Brand.gold },
        ]}>
        <Icon
          name={office.wifiVerified ? 'checkCircle' : 'bolt'}
          size={18}
          color={office.wifiVerified ? Brand.mint : Brand.goldGleam}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="caption" tone="heroText" style={{ fontWeight: '700' }}>
            {office.wifiVerified
              ? `Connected to ${ssidLabel} Wi-Fi · Ready to Check In`
              : office.checkingWifi
                ? `Checking ${ssidLabel} Wi-Fi…`
                : `Connect to "${ssidLabel}" Wi-Fi to check in`}
          </Txt>
          <Txt variant="caption" style={{ color: '#cbd5e1', fontSize: 11 }}>
            {office.wifiVerified
              ? office.localIp
                ? `Office LAN ${office.localIp} verified (GPS meter drift bypassed)`
                : 'Office Wi-Fi IP verified (GPS meter drift bypassed)'
              : office.onWifi
                ? `On Wi-Fi (${office.localIp || 'detecting IP…'}) · Switch to ${ssidLabel} · Tap to refresh`
                : `Currently on mobile data · Join ${ssidLabel} Wi-Fi · Tap to refresh`}
          </Txt>
        </View>
      </Pressable>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.center, { paddingBottom: Math.max(insets.bottom, space.xl) + space.md }]}
        showsVerticalScrollIndicator={false}>
        {state.kind === 'busy' ? (
          <View style={styles.panel}>
            <Icon name="bolt" size={42} color={Brand.gold} />
            <Txt variant="bodyStrong" tone="heroText">
              Verifying {ssidLabel} Wi-Fi &amp; Signing You In…
            </Txt>
          </View>
        ) : state.kind === 'done' ? (
          <View style={styles.panel}>
            <Icon name="checkCircle" size={56} color={Brand.mint} />
            <Txt variant="title" tone="heroText">
              Checked in {state.time}
            </Txt>
            <Txt tone="heroMuted">{state.late > 0 ? `${state.late} min after 09:25 + 5m grace.` : 'On time. Have a great day.'}</Txt>
            <Button title="Done" kind="gold" onPress={() => router.back()} style={{ alignSelf: 'stretch' }} />
          </View>
        ) : state.kind === 'error' ? (
          <View style={styles.panel}>
            <Icon name="warning" size={44} color="#ff8a80" />
            <Txt tone="heroText" style={{ textAlign: 'center' }}>
              {state.message}
            </Txt>
            <Button title="Try again" kind="gold" onPress={retry} style={{ alignSelf: 'stretch' }} />
          </View>
        ) : mode === 'wifi_checkin' ? (
          <View style={[styles.panel, office.wifiVerified ? styles.wifiReadyPanel : null]}>
            <View
              style={[
                styles.wifiBadgeIcon,
                { backgroundColor: office.wifiVerified ? Brand.emerald : 'rgba(215,177,88,0.16)' },
              ]}>
              <Icon
                name={office.wifiVerified ? 'checkCircle' : 'bolt'}
                size={38}
                color={office.wifiVerified ? Brand.goldGleam : Brand.gold}
              />
            </View>
            <Txt variant="label" style={{ color: office.wifiVerified ? Brand.mint : Brand.goldGleam }}>
              {office.wifiVerified ? 'OFFICE WI-FI VERIFIED' : 'OFFICE WI-FI REQUIRED'}
            </Txt>
            <Txt variant="h2" tone="heroText" style={{ textAlign: 'center' }}>
              {office.wifiVerified
                ? office.checkedInToday
                  ? `Already Checked In · ${ssidLabel}`
                  : `Connected to ${ssidLabel}`
                : `Join ${ssidLabel} Wi-Fi`}
            </Txt>
            <Txt tone="heroMuted" style={{ textAlign: 'center' }}>
              {office.wifiVerified
                ? 'Office Wi-Fi connection confirmed. Tap below for instant morning check-in — indoor GPS distance will not block you.'
                : `Connect your phone to the "${ssidLabel}" office Wi-Fi (10.255.254.0/24). Once connected, instant check-in unlocks automatically.`}
            </Txt>
            {office.wifiVerified ? (
              <Button
                title={office.checkedInToday ? 'Log Office Re-Entry Now' : 'Check In Now'}
                kind="gold"
                onPress={() => void onWifiCheckIn()}
                style={{ alignSelf: 'stretch' }}
              />
            ) : (
              <Button
                title="I Connected to Office Wi-Fi — Refresh"
                kind="gold"
                onPress={office.refreshNetwork}
                style={{ alignSelf: 'stretch' }}
              />
            )}
            <Pressable
              onPress={() => setMode('scan_reception')}
              hitSlop={8}
              style={{ paddingVertical: 4 }}>
              <Txt variant="caption" style={{ color: Brand.goldGleam, fontWeight: '700' }}>
                Or scan Reception / Fixed Wall QR instead →
              </Txt>
            </Pressable>
          </View>
        ) : mode === 'my_badge' ? (
          <View style={styles.panel}>
            <Txt variant="label" style={{ color: Brand.goldGleam }}>
              SIGNED RECEPTION ATTENDANCE BADGE
            </Txt>
            <Txt variant="h2" tone="heroText">
              {user?.name}
            </Txt>
            <Txt variant="caption" tone="heroMuted">
              {user?.empCode} · {user?.designation}
            </Txt>
            <View style={styles.qrBox}>
              {badgeQr ? (
                <Image source={{ uri: badgeQr }} style={{ width: 200, height: 200 }} contentFit="contain" />
              ) : (
                <Txt variant="caption" style={{ color: INK }}>
                  Loading signed badge…
                </Txt>
              )}
            </View>
            <Txt variant="caption" tone="heroMuted" style={{ textAlign: 'center' }}>
              Hold this badge up to the Oud Metha Fixed Reception Kiosk camera or USB scanner for instant check-in.
            </Txt>
          </View>
        ) : !permission ? null : !permission.granted ? (
          <View style={styles.panel}>
            <Icon name="qr" size={40} color={Brand.gold} />
            <Txt variant="h2" tone="heroText" style={{ textAlign: 'center' }}>
              Camera access needed
            </Txt>
            <Txt tone="heroMuted" style={{ textAlign: 'center' }}>
              Scan the live 20-second Reception QR or printed Fixed Wall QR at Office 603 to check in.
            </Txt>
            <Button title="Allow camera" kind="gold" onPress={requestPermission} style={{ alignSelf: 'stretch' }} />
          </View>
        ) : (
          <>
            <View style={styles.frame} />
            <Txt tone="heroText" style={styles.hint}>
              Point at the Reception screen or Fixed Wall QR while on {ssidLabel}.
            </Txt>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xl },
  modeSwitch: {
    marginHorizontal: space.xl,
    marginTop: space.md,
    padding: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  modeBtnText: { fontSize: 12, fontWeight: '700' },
  fence: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.xl,
    marginTop: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    backgroundColor: 'rgba(7,14,26,0.85)',
  },
  glass: { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'transparent' },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  frame: { width: 250, height: 250, borderRadius: radius.xl, borderWidth: 3, borderColor: Brand.gold },
  hint: {
    marginTop: space.xl,
    textAlign: 'center',
    backgroundColor: 'rgba(7,14,26,0.75)',
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  panel: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: space.md,
    padding: space.xxl,
    borderRadius: radius.xl,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  wifiReadyPanel: {
    backgroundColor: 'rgba(14,105,84,0.22)',
    borderColor: Brand.mint,
    borderWidth: 1.5,
  },
  wifiBadgeIcon: {
    width: 68,
    height: 68,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrBox: {
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
