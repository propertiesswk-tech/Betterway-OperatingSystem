import webpush from 'web-push';
import { listSettings, withSharedLock, readSetting, writeSetting } from '@/lib/office/store';

/**
 * Web Push for the Safari home-screen app on iPhone (iOS 16.4+) and for desktop browsers.
 * Env: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: address).
 * Generate a pair once with `npx web-push generate-vapid-keys`. Without keys every call here does nothing.
 */
export interface WebPushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  updatedAt: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  /** Same tag replaces the earlier notification (one per chat or call). */
  tag?: string;
  /** Seconds the push service keeps an undelivered notification. */
  ttl?: number;
}

const key = (uid: string) => `web_push:${uid}`;
const MAX_SUBS = 5;
let configured: boolean | null = null;

export function webPushPublicKey(): string {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || '';
}

function configure(): boolean {
  if (configured !== null) return configured;
  const pub = webPushPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return (configured = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || 'mailto:it@betterwaymortgages.ae', pub, priv);
    configured = true;
  } catch {
    configured = false;
  }
  return configured;
}

export const getWebPushSubs = (uid: string) => readSetting<WebPushSub[]>(key(uid), []).catch(() => [] as WebPushSub[]);

/** Only genuine push-service endpoints are accepted, so a subscription can never point the server at an internal host. */
export function isValidWebPushSub(sub: unknown): sub is { endpoint: string; keys: { p256dh: string; auth: string } } {
  const s = sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 700) return false;
  if (typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string') return false;
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(s.keys.p256dh) || !/^[A-Za-z0-9_-]{8,64}$/.test(s.keys.auth)) return false;
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== 'https:') return false;
    return /(^|\.)(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

export async function saveWebPushSub(uid: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void> {
  // A browser belongs to whoever signed in on it last.
  const all = await listSettings<WebPushSub[]>('web_push:').catch(() => ({}) as Record<string, WebPushSub[]>);
  for (const [otherId, list] of Object.entries(all)) {
    if (otherId !== uid && Array.isArray(list) && list.some((d) => d.endpoint === sub.endpoint)) await removeWebPushSub(otherId, sub.endpoint);
  }
  await withSharedLock(key(uid), async () => {
    const rest = (await getWebPushSubs(uid)).filter((d) => d.endpoint !== sub.endpoint);
    await writeSetting(key(uid), [{ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, updatedAt: new Date().toISOString() }, ...rest].slice(0, MAX_SUBS), uid);
  });
}

export async function removeWebPushSub(uid: string, endpoint: string): Promise<void> {
  await withSharedLock(key(uid), async () => {
    const list = await getWebPushSubs(uid);
    if (list.some((d) => d.endpoint === endpoint)) await writeSetting(key(uid), list.filter((d) => d.endpoint !== endpoint), uid);
  });
}

/** Sends to every home-screen / browser subscription of these people. Never throws. */
export async function sendWebPushToUsers(userIds: string[], payload: WebPushPayload): Promise<{ sent: number; skipped: number }> {
  if (!configure()) return { sent: 0, skipped: 0 };
  let sent = 0;
  let skipped = 0;
  const body = JSON.stringify({ title: payload.title.slice(0, 120), body: payload.body.slice(0, 240), url: payload.url || '/os', tag: payload.tag });
  await Promise.all(
    Array.from(new Set(userIds.filter(Boolean))).map(async (uid) => {
      const subs = await getWebPushSubs(uid);
      if (!subs.length) return void (skipped += 1);
      await Promise.all(
        subs.map(async (s) => {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: payload.ttl ?? 3600, urgency: 'high', timeout: 8_000 });
            sent += 1;
          } catch (err) {
            skipped += 1;
            const status = (err as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) await removeWebPushSub(uid, s.endpoint).catch(() => undefined); // uninstalled / expired
          }
        }),
      );
    }),
  );
  return { sent, skipped };
}
