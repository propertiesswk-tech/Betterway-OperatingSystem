import * as Location from 'expo-location';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { distanceMeters, isOfficeWifiLanIp } from './geo';
import { useApi } from './use-api';

export { distanceMeters, isOfficeWifiLanIp };

export const GEOFENCE_TASK = 'bw-office-geofence';
const BACKGROUND_REMINDERS_ENABLED = false;

export interface OfficeBranch {
  id?: string;
  code?: string;
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  geofence_radius_m: number;
  geofenceRadiusM?: number;
  geofence_lock_enabled: boolean;
  wifi_ssid?: string | null;
  wifi_lock_enabled?: boolean;
}

export interface DutyScheduleInfo {
  shiftName: string;
  display: string;
  startHHMM?: string;
  endHHMM?: string;
  graceMinutes: number;
  isWorkingDay?: boolean;
}

export interface AttendanceToday {
  today?: string;
  todayDubai?: string;
  branch: OfficeBranch | null;
  schedule?: DutyScheduleInfo;
  onOfficeWifiIp?: boolean;
  checkedInToday?: boolean;
  checkedOutToday?: boolean;
  dailyCloseSubmitted?: boolean;
  officeLanCidr?: string;
  officeWifiSsid?: string;
  events: {
    id?: string;
    event_kind: 'CHECK_IN' | 'CHECK_OUT' | string;
    dubai_time_str: string;
    terminal_type?: string;
    late_minutes?: number;
    duty_status?: string;
    created_at?: string;
  }[];
}

// Must be defined at module load (imported from the root layout) so the OS can wake the app for region events.
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(GEOFENCE_TASK)) {
  TaskManager.defineTask<{ eventType: Location.GeofencingEventType }>(GEOFENCE_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const entered = data.eventType === Location.GeofencingEventType.Enter;
    await Notifications.scheduleNotificationAsync({
      content: entered
        ? {
            title: 'Arrived at Betterway HQ (Oud Metha)',
            body: 'Connect to Betterway_Mortgage Wi-Fi and tap to check in instantly.',
            sound: 'default',
            categoryIdentifier: 'bw_attendance_action',
            data: { url: '/check-in' },
          }
        : {
            title: 'Leaving Betterway HQ?',
            body: 'Submit your 60-second Daily Close report before checking out.',
            sound: 'default',
            data: { url: '/day-close' },
          },
      trigger: Platform.OS === 'android' ? { channelId: 'attendance' } : null,
    });
  });
}

/** Opt-in arrival / leaving reminders. Needs "Always" location; office Wi-Fi check-in works indoors regardless of GPS drift. */
export async function startOfficeReminders(branch: OfficeBranch): Promise<{ ok: boolean; reason?: string }> {
  // Google Play review for background location is a heavy declaration; the store build does not request it.
  if (!BACKGROUND_REMINDERS_ENABLED) return { ok: false, reason: 'Arrival reminders are not part of this version. Check in with the reception QR code or office Wi-Fi.' };
  const notif = await Notifications.requestPermissionsAsync();
  if (!notif.granted) return { ok: false, reason: 'Allow notifications to get arrival reminders.' };
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return { ok: false, reason: 'Allow location access first.' };
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (!bg.granted) return { ok: false, reason: 'Choose "Allow all the time" / "Always" for location so reminders work when the app is closed.' };
  await Location.startGeofencingAsync(GEOFENCE_TASK, [
    {
      identifier: branch.id,
      latitude: branch.latitude,
      longitude: branch.longitude,
      // OS region monitoring is unreliable under ~100 m.
      radius: Math.max(100, branch.geofence_radius_m),
      notifyOnEnter: true,
      notifyOnExit: true,
    },
  ]);
  return { ok: true };
}

export async function stopOfficeReminders() {
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false)) await Location.stopGeofencingAsync(GEOFENCE_TASK);
}

export const officeRemindersOn = () => Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);

/** Live Office Wi-Fi (Betterway_Mortgage 10.255.254.0/24 LAN IP + server office IP) & low-power foreground position. */
export function useOfficeDistance() {
  const [pos, setPos] = useState<Location.LocationObjectCoords | null>(null);
  const [denied, setDenied] = useState(false);
  const [onWifi, setOnWifi] = useState(false);
  const [localIp, setLocalIp] = useState<string | null>(null);
  const [checkingWifi, setCheckingWifi] = useState(Platform.OS !== 'web');
  const checkinPath = localIp
    ? `/attendance/checkin?localIp=${encodeURIComponent(localIp)}`
    : '/attendance/checkin';
  const { data, error, loading, reload } = useApi<AttendanceToday>(checkinPath, { pollMs: 45_000 });
  const branch = data?.branch ?? null;

  const probeLocation = useCallback(async () => {
    if (Platform.OS === 'web' || AppState.currentState !== 'active') return;
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setDenied(true);
        return;
      }
      const last = await Location.getLastKnownPositionAsync({ maxAge: 20_000 }).catch(() => null);
      if (last?.coords) setPos(last.coords);
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setPos(current.coords);
    } catch {
      setDenied(true);
    }
  }, []);

  const probeWifi = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      const state = await Network.getNetworkStateAsync();
      const wifi = state.type === Network.NetworkStateType.WIFI && Boolean(state.isConnected);
      const ip = wifi ? await Network.getIpAddressAsync().catch(() => null) : null;
      setOnWifi(wifi);
      setLocalIp(ip && ip !== '0.0.0.0' ? ip : null);
    } catch {
      setOnWifi(false);
      setLocalIp(null);
    } finally {
      setCheckingWifi(false);
    }
  }, []);

  const refreshNetwork = useCallback(() => {
    if (Platform.OS !== 'web') setCheckingWifi(true);
    void probeWifi();
    void probeLocation();
    reload();
  }, [probeLocation, probeWifi, reload]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;
    const check = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        const state = await Network.getNetworkStateAsync();
        const wifi = state.type === Network.NetworkStateType.WIFI && Boolean(state.isConnected);
        const ip = wifi ? await Network.getIpAddressAsync().catch(() => null) : null;
        if (!alive) return;
        setOnWifi(wifi);
        setLocalIp(ip && ip !== '0.0.0.0' ? ip : null);
      } catch {
        if (!alive) return;
        setOnWifi(false);
        setLocalIp(null);
      } finally {
        if (alive) setCheckingWifi(false);
      }
    };
    const boot = setTimeout(() => {
      void check();
      void probeLocation();
    }, 0);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void check();
        void probeLocation();
      }
    }, 30_000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void check();
        void probeLocation();
        reload();
      }
    });
    return () => {
      alive = false;
      clearTimeout(boot);
      clearInterval(timer);
      sub.remove();
    };
  }, [probeLocation, reload]);

  const radiusM = branch?.geofence_radius_m ?? branch?.geofenceRadiusM ?? 600;
  const distance = branch && pos ? distanceMeters(pos, branch) : null;
  const lanVerified = onWifi && isOfficeWifiLanIp(localIp);
  const wifiVerified = lanVerified || Boolean(data?.onOfficeWifiIp);
  const checkedInToday =
    Boolean(data?.checkedInToday) || Boolean(data?.events?.some((e) => e.event_kind === 'CHECK_IN'));
  const checkedOutToday =
    Boolean(data?.checkedOutToday) || Boolean(data?.events?.some((e) => e.event_kind === 'CHECK_OUT'));

  return {
    data,
    error,
    loading,
    branch,
    schedule: data?.schedule ?? null,
    events: data?.events ?? [],
    dailyCloseSubmitted: Boolean(data?.dailyCloseSubmitted),
    coords: pos,
    denied,
    distance,
    inside: distance !== null && branch ? distance <= radiusM : null,
    onWifi,
    localIp,
    checkingWifi,
    wifiVerified,
    checkedInToday,
    checkedOutToday,
    refreshNetwork,
    reload,
  };
}
