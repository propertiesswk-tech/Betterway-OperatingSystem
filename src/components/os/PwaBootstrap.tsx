'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Safari home-screen app (iPhone / iPad) and browser install support:
 *  1. registers the service worker (/sw.js);
 *  2. in iPhone Safari, shows how to Add to Home Screen (once every two weeks until dismissed);
 *  3. in the installed app, offers to turn on notifications (iOS needs a tap) and keeps the push subscription fresh.
 */
const HINT_KEY = 'bw.a2hs.dismissedAt';
const HINT_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
const APP_PATHS = ['/os', '/inside'];

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const iosDevice = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return iosDevice && /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua);
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function subscribe(): Promise<boolean> {
  const res = await fetch('/api/v1/notifications/web-push', { cache: 'no-store' });
  if (!res.ok) return false;
  const { publicKey } = (await res.json()) as { publicKey?: string };
  if (!publicKey) return false;
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
  const saved = await fetch('/api/v1/notifications/web-push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  return saved.ok;
}

type Mode = 'none' | 'install' | 'notify';

export function PwaBootstrap() {
  const pathname = usePathname() || '';
  const [mode, setMode] = useState<Mode>('none');
  const [busy, setBusy] = useState(false);
  const inApp = APP_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!inApp) return setMode('none');
    const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (isStandalone()) {
      if (!canPush) return setMode('none');
      if (Notification.permission === 'granted') {
        void subscribe().catch(() => undefined);
        return setMode('none');
      }
      return setMode(Notification.permission === 'default' ? 'notify' : 'none');
    }
    const dismissed = Number(localStorage.getItem(HINT_KEY) || 0);
    setMode(isIosSafari() && Date.now() - dismissed > HINT_SNOOZE_MS ? 'install' : 'none');
  }, [inApp, pathname]);

  const dismiss = useCallback(() => {
    localStorage.setItem(HINT_KEY, String(Date.now()));
    setMode('none');
  }, []);

  const enable = useCallback(async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') await subscribe();
    } catch {
      /* the user can try again from the banner */
    } finally {
      setBusy(false);
      setMode('none');
    }
  }, []);

  if (mode === 'none') return null;
  return (
    <div
      role="dialog"
      aria-label={mode === 'install' ? 'Add Betterway to your Home Screen' : 'Turn on notifications'}
      className="fixed inset-x-0 bottom-0 z-[60] flex justify-center px-3 pointer-events-none"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/15 bg-[#0b192c] p-4 text-white shadow-2xl">
        {mode === 'install' ? (
          <>
            <div className="text-sm font-bold">Add Betterway to your Home Screen</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Tap the <strong>Share</strong> button in Safari, then <strong>Add to Home Screen</strong>. It opens full-screen like an app
              and can send you call and message alerts. Alerts need iOS 16.4 or newer and only work from the Home Screen icon, not from a Safari tab.
            </p>
            <button type="button" onClick={dismiss} className="mt-3 h-10 w-full rounded-xl bg-white/10 text-xs font-bold text-white">
              Got it
            </button>
          </>
        ) : (
          <>
            <div className="text-sm font-bold">Turn on notifications</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">Get calls, messages and approvals even when the app is closed.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={dismiss} className="h-10 flex-1 rounded-xl bg-white/10 text-xs font-bold text-white">
                Not now
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void enable()}
                className="h-10 flex-1 rounded-xl bg-[#d7b158] text-xs font-extrabold text-[#070e1a] disabled:opacity-60"
              >
                {busy ? 'Turning on…' : 'Turn on'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
