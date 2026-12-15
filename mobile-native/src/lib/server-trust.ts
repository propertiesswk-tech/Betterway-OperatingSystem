/**
 * Hardcoded API host allowlist. The bearer token and stored credentials are only ever
 * sent to these hosts, so a typo, a phishing "change your server" message or a hostile
 * Wi-Fi portal cannot redirect sign-in to an attacker's server.
 */
export const TRUSTED_API_HOSTS: readonly string[] = ['os.betterwaymortgages.ae'];

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$/;

/** Parses `raw` into `https://host`. Plain http is accepted only for local dev hosts when `dev` is true. */
export function parseApiOrigin(raw: string | null | undefined, dev = false): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let u: URL;
  try {
    u = new URL(withProto);
  } catch {
    return null;
  }
  if (u.username || u.password) return null; // no credentials smuggled in the URL
  const host = u.host.toLowerCase();
  if (u.protocol === 'https:') return `https://${host}`;
  if (u.protocol === 'http:' && dev && LOCAL_HOST.test(host)) return `http://${host}`;
  return null;
}

/** True when the origin's host is hardcoded, baked in at build time, or (dev builds only) local. */
export function isTrustedApiOrigin(origin: string | null, buildHosts: readonly string[] = [], dev = false): boolean {
  if (!origin) return false;
  const host = new URL(origin).host.toLowerCase();
  if (TRUSTED_API_HOSTS.includes(host) || buildHosts.includes(host)) return true;
  return dev && LOCAL_HOST.test(host);
}
