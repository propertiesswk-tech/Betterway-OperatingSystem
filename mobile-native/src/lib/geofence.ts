import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import type { MyCheckIn } from './shared/check-in';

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
  /** The server sees the internet address of the phone itself; the app cannot claim it. */
  onOfficeWifiIp?: boolean;
  officeInternetSaved?: boolean;
  /** Owners and the Office Admin say which internet is the office's. */
  keepsOfficeInternet?: boolean;
  /** Reception, HR and Owners may scan a colleague's badge. */
  scansBadges?: boolean;
  mine: MyCheckIn;
  checkedInToday?: boolean;
  checkedOutToday?: boolean;
  dailyCloseSubmitted?: boolean;
  events: {
    id?: string;
    event_kind: 'CHECK_IN' | 'CHECK_OUT' | string;
    dubai_time_str: string;
    terminal_type?: string;
    late_minutes?: number;
    duty_status?: string;
    review?: string;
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
