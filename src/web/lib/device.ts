/** "Chrome on Windows", or the name of our phone app, instead of the long text a browser sends about itself. */
export function deviceName(userAgent: string | null | undefined): string {
  const ua = String(userAgent ?? '');
  if (!ua) return 'Unknown device';
  const app = /betterway[-_ ]?(os|inside)/i.exec(ua);
  const system = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  if (app) return `Betterway ${app[1]!.toLowerCase() === 'os' ? 'OS' : 'Inside'} app${system ? ` on ${system}` : ''}`;
  if (/okhttp|expo/i.test(ua)) return 'Phone app on Android';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [browser || 'Browser', system].filter(Boolean).join(' on ');
}
