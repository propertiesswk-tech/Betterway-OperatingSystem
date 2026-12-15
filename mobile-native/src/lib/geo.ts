/** Great-circle distance in metres (same haversine the server uses for the office geofence lock). */
export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Hardcoded Betterway_Mortgage Oud Metha office Wi-Fi router LAN subnet (10.255.254.0/24). */
export function isOfficeWifiLanIp(ip: string | null | undefined): boolean {
  const clean = String(ip || '').trim();
  const m = clean.match(/^10\.255\.254\.(\d{1,3})$/);
  if (!m) return false;
  const host = Number(m[1]);
  return Number.isInteger(host) && host >= 1 && host <= 254;
}
