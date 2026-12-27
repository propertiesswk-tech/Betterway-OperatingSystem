export interface Place {
  lat: number;
  lng: number;
  accuracy_m: number;
}

/** Where this device is right now, never an older place. Says in plain words why it cannot be found. */
export function currentPlace(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot give your location. Use the phone app.'));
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
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

/** "25.1139, 55.1971", or null when the place of a visit is not known. */
export function placeText(lat: unknown, lng: unknown): string | null {
  if (lat == null || lng == null || lat === '' || lng === '') return null;
  const [a, b] = [Number(lat), Number(lng)];
  return Number.isFinite(a) && Number.isFinite(b) ? `${a.toFixed(4)}, ${b.toFixed(4)}` : null;
}
