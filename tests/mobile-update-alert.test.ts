import { describe, expect, it } from 'vitest';
import { computeUpdateStatus, parseAppBuildHeaders } from '@/lib/mobile/app-builds';
import { extractBuildNumber } from '@/lib/mobile/release';
import { isDashboardRoute } from '@/components/os/MobileUpdateNotifier';

const release = (buildNumber?: number) => ({
  buildNumber,
  version: '4.0.0',
  publishedAt: '2026-12-07T00:00:00.000Z',
  releaseUrl: 'https://github.com/x/y/releases/tag/mobile-latest',
  assets: { androidApk: { name: 'app.apk', url: 'https://example.test/app.apk' }, androidAab: null },
});

describe('phone app update alert', () => {
  it('reads the build number from the release title', () => {
    expect(extractBuildNumber('Betterway Mortgages app v4.0.0 build 44 (Android APK/AAB & iOS)')).toBe(44);
    expect(extractBuildNumber('Betterway Mortgages app v4.0.0 (Android APK/AAB & iOS)')).toBeUndefined();
  });

  it('reads the app build only from native clients', () => {
    const native = new Headers({ 'x-bw-client': 'native', 'x-bw-app-build': '44', 'x-bw-app-version': '4.0.0', 'x-bw-app-platform': 'android' });
    expect(parseAppBuildHeaders(native)).toEqual({ build: 44, version: '4.0.0', platform: 'android' });
    expect(parseAppBuildHeaders(new Headers({ 'x-bw-app-build': '44' }))).toBeNull();
    expect(parseAppBuildHeaders(new Headers({ 'x-bw-client': 'native', 'x-bw-app-build': 'abc' }))).toBeNull();
  });

  it('asks for an update only when the phone runs an older build', () => {
    expect(computeUpdateStatus(release(44), 43, true).needsUpdate).toBe(true);
    expect(computeUpdateStatus(release(44), 44, true).needsUpdate).toBe(false);
    expect(computeUpdateStatus(release(44), 45, false).needsUpdate).toBe(false);
    // old installs that do not report a build, but have a phone registered
    expect(computeUpdateStatus(release(44), null, true).needsUpdate).toBe(true);
    // web-only staff are not nagged
    expect(computeUpdateStatus(release(44), null, false).needsUpdate).toBe(false);
    // a release without a known build never nags
    expect(computeUpdateStatus(release(undefined), 40, true).needsUpdate).toBe(false);
    expect(computeUpdateStatus(release(44), 43, true).downloadUrl).toBe('https://example.test/app.apk');
  });

  it('pops up on the dashboard pages only', () => {
    expect(isDashboardRoute('/os')).toBe(true);
    expect(isDashboardRoute('/os/dashboard/')).toBe(true);
    expect(isDashboardRoute('/os/crm')).toBe(false);
  });
});
