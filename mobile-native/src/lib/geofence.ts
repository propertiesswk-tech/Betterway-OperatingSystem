import * as Location from 'expo-location';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { askPermission, isAskingPermission } from './ask-permission';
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
            title: 'You have arrived at the office',
            body: 'Tap to check in.',
            sound: 'default',
            categoryIdentifier: 'bw_attendance_action',
            data: { url: '/check-in' },
          }
        : {
            title: 'Leaving the office?',
            body: 'Send your daily close before you check out.',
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

/** Where the phone is now. Waits a few seconds at most: indoors a phone can search for minutes. */
async function whereNow(showSettings: boolean): Promise<Location.LocationObjectCoords | null> {
  const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }).catch(() => null);
  const now = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: showSettings }).catch(() => null),
    new Promise<null>((done) => setTimeout(() => done(null), 8_000)),
  ]);
  return (now ?? last)?.coords ?? null;
}

/** For a button the person pressed: asks for permission when needed, then reads the position. */
export async function locateOnTap(): Promise<Location.LocationObjectCoords | null> {
  try {
    const known = await Location.getForegroundPermissionsAsync();
    const perm = known.granted || !known.canAskAgain ? known : await askPermission(() => Location.requestForegroundPermissionsAsync());
    return perm.granted ? await askPermission(() => whereNow(true)) : null;
  } catch {
    return null;
  }
}

/**
 * Office Wi-Fi and position while the check-in screen is open. Permission is asked for once, when the screen opens.
 * The repeated checks only look at the answer: on Android every question pauses the app, and a question on each
 * return to the app made the screen flash without end.
 */
export function useOfficeDistance() {
  const [pos, setPos] = useState<Location.LocationObjectCoords | null>(null);
  const [denied, setDenied] = useState(false);
  const [locating, setLocating] = useState(Platform.OS !== 'web');
  const [onWifi, setOnWifi] = useState(false);
  const [localIp, setLocalIp] = useState<string | null>(null);
  const [checkingWifi, setCheckingWifi] = useState(Platform.OS !== 'web');
  // The Wi-Fi address is part of the question, so ask once it is known.
  const checkinPath = checkingWifi
    ? null
    : localIp
      ? `/attendance/checkin?localIp=${encodeURIComponent(localIp)}`
      : '/attendance/checkin';
  const { data: fresh, error, reload } = useApi<AttendanceToday>(checkinPath, { pollMs: 45_000, areas: ['attendance'] });
  // A change of Wi-Fi asks the server again; until it answers, the last answer stays on the screen.
  const [data, setData] = useState<AttendanceToday | undefined>(fresh);
  if (fresh && fresh !== data) setData(fresh);
  const branch = data?.branch ?? null;

  const probeLocation = useCallback(async (ask: boolean) => {
    if (Platform.OS === 'web') return;
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (ask && !perm.granted && perm.canAskAgain) perm = await askPermission(() => Location.requestForegroundPermissionsAsync());
      setDenied(!perm.granted);
      if (!perm.granted) return;
      const here = await whereNow(false);
      if (here) setPos(here);
    } catch {
      /* The position is not known: office Wi-Fi and field duty still work. */
    } finally {
      setLocating(false);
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
    void probeWifi();
    void probeLocation(true);
    void reload();
  }, [probeLocation, probeWifi, reload]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const boot = setTimeout(() => {
      void probeWifi();
      void probeLocation(true);
    }, 0);
    const look = () => {
      if (AppState.currentState !== 'active' || isAskingPermission()) return;
      void probeWifi();
      void probeLocation(false);
    };
    const timer = setInterval(look, 30_000);
    const sub = AppState.addEventListener('change', look);
    return () => {
      clearTimeout(boot);
      clearInterval(timer);
      sub.remove();
    };
  }, [probeLocation, probeWifi]);

  const radiusM = branch?.geofence_radius_m ?? branch?.geofenceRadiusM ?? 600;
  const distance = branch && pos ? distanceMeters(pos, branch) : null;
  // The server decides, with the same rule it uses when the check-in is saved.
  const wifiVerified = onWifi && Boolean(data?.onOfficeWifiIp);
  const checkedInToday =
    Boolean(data?.checkedInToday) || Boolean(data?.events?.some((e) => e.event_kind === 'CHECK_IN'));
  const checkedOutToday =
    Boolean(data?.checkedOutToday) || Boolean(data?.events?.some((e) => e.event_kind === 'CHECK_OUT'));

  return {
    data,
    error,
    /** The server's answer and the Wi-Fi are known, so the right button can be shown. */
    ready: Boolean(data) || Boolean(error),
    locating,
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
    wifiVerified,
    checkedInToday,
    checkedOutToday,
    refreshNetwork,
    reload,
  };
}
