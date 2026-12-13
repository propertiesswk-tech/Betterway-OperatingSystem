import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isValidWebPushSub } from '@/lib/notifications/web-push';

const root = process.cwd();
const good = {
  endpoint: 'https://web.push.apple.com/QGxyz',
  keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' },
};

describe('iPhone Safari home-screen app (PWA) and web push', () => {
  it('accepts only real push-service endpoints with well-formed keys', () => {
    expect(isValidWebPushSub(good)).toBe(true);
    expect(isValidWebPushSub({ ...good, endpoint: 'https://fcm.googleapis.com/fcm/send/abc' })).toBe(true);
    expect(isValidWebPushSub({ ...good, endpoint: 'http://web.push.apple.com/x' })).toBe(false);
    expect(isValidWebPushSub({ ...good, endpoint: 'https://169.254.169.254/latest' })).toBe(false);
    expect(isValidWebPushSub({ ...good, endpoint: 'https://evilpush.apple.com.attacker.io/x' })).toBe(false);
    expect(isValidWebPushSub({ ...good, keys: { p256dh: 'short', auth: 'x' } })).toBe(false);
    expect(isValidWebPushSub(null)).toBe(false);
  });

  it('ships an installable manifest, a no-cache service worker and public offline assets', () => {
    const manifest = fs.readFileSync(path.join(root, 'src/app/manifest.ts'), 'utf8');
    expect(manifest).toContain("display: 'standalone'");
    expect(manifest).toContain('192x192');
    const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
    expect(sw).toContain("addEventListener('push'");
    expect(sw).toContain("addEventListener('notificationclick'");
    expect(fs.existsSync(path.join(root, 'public/offline.html'))).toBe(true);
    const mw = fs.readFileSync(path.join(root, 'src/middleware.ts'), 'utf8');
    expect(mw).toContain("'/sw.js'");
    expect(fs.readFileSync(path.join(root, 'next.config.ts'), 'utf8')).toContain('Service-Worker-Allowed');
  });

  it('has no native iPhone build left', () => {
    for (const f of ['mobile/app.json', 'inside-mobile/app.json']) {
      expect(JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).expo.ios).toBeUndefined();
    }
    expect(fs.existsSync(path.join(root, '.github/workflows/mobile-android-ios.yml'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'src/lib/notifications/voip-push.ts'), 'utf8')).not.toContain('apns');
  });
});
