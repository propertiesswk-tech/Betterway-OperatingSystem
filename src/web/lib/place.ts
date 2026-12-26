import { apiPost } from './api';

export interface Place {
  lat: number;
  lng: number;
  accuracy_m: number;
}

/** Where this device is now. Says in plain words why it cannot be found; a made-up place is never used instead. */
export function currentPlace(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot give your location. Use the phone app for visits.'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy_m: Math.round(coords.accuracy) }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Your location is switched off for this page. Allow it next to the web address, then try again.'
              : 'Your location was not found. Go near a window or use the phone app, then try again.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  });
}

/** "25.1139, 55.1971", or null when the place of a visit is not known. */
export function placeText(lat: unknown, lng: unknown): string | null {
  if (lat == null || lng == null || lat === '' || lng === '') return null;
  const [a, b] = [Number(lat), Number(lng)];
  return Number.isFinite(a) && Number.isFinite(b) ? `${a.toFixed(4)}, ${b.toFixed(4)}` : null;
}

/** Starts a visit here. Without a location it still counts, but is saved as "location not known", never as another place. */
export async function startVisit(where: { assigned_location: string; purpose: string }): Promise<{ id?: number; without: string | null }> {
  let place: Place | null = null;
  let without: string | null = null;
  try {
    place = await currentPlace();
  } catch (e) {
    without = e instanceof Error ? e.message : 'Your location was not found.';
  }
  const res = await apiPost<{ id?: number }>('/api/field-gps/start', { ...where, ...place });
  return { id: res?.id, without };
}
