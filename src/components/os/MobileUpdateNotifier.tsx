'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Download, Smartphone, X } from '@/components/ui/icons';
import type { SessionUser } from '@/lib/domain/types';
import { onLivePing } from '@/lib/live/client';

interface MobileReleaseAsset {
  name: string;
  url: string;
  sizeBytes?: number;
  updatedAt?: string;
}

interface MobileReleaseInfo {
  version: string;
  tag: string;
  title: string;
  notes: string;
  publishedAt: string;
  releaseUrl: string;
  commitSha?: string;
  source: 'webhook' | 'github' | 'fallback';
  assets: {
    androidApk: MobileReleaseAsset | null;
    androidAab: MobileReleaseAsset | null;
  };
}

interface UpdateStatus {
  latestBuild: number | null;
  latestVersion: string;
  myBuild: number | null;
  hasApp: boolean;
  needsUpdate: boolean;
  downloadUrl: string | null;
  releasePageUrl: string;
}

const DISMISS_STORAGE_KEY = 'bw_dismissed_mobile_release_v1';
const SNOOZE_STORAGE_KEY = 'bw_update_popup_snooze_v1';
/** "Later" hides the dashboard popup for an hour; it comes back until the phone runs the latest build. */
export const UPDATE_POPUP_SNOOZE_MS = 60 * 60 * 1000;
const DASHBOARD_ROUTES = new Set(['/os', '/os/dashboard', '/os/command-center', '/os/executive']);

export function isDashboardRoute(pathname: string): boolean {
  return DASHBOARD_ROUTES.has(pathname.replace(/\/+$/, '') || '/os');
}

function readSnooze(build: number): number {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SNOOZE_STORAGE_KEY) || 'null') as { build?: number; until?: number } | null;
    return raw && raw.build === build && typeof raw.until === 'number' ? raw.until : 0;
  } catch {
    return 0;
  }
}

function buildReleaseKey(r: MobileReleaseInfo): string {
  return `${r.version}|${r.publishedAt}|${r.commitSha || ''}|${r.assets.androidApk?.name || ''}`;
}

/**
 * Live in-OS notification banner for Betterway Mobile App (Android APK) updates.
 * Automatically detects whenever a green-tick merge publishes a fresh release to GitHub Releases / DB,
 * surfaces a sleek non-intrusive card with 1-click APK download + Mobile Studio link, and stays quiet
 * once dismissed until the next newer build arrives.
 */
export function MobileUpdateNotifier({ user }: { user: SessionUser | null }) {
  const pathname = usePathname() || '';
  const isOsRoute = pathname.startsWith('/os');
  const [release, setRelease] = useState<MobileReleaseInfo | null>(null);
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const onDashboard = isDashboardRoute(pathname);

  const checkStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/mobile/update-status', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as UpdateStatus & { ok?: boolean };
      if (!data.ok) return;
      setStatus(data);
      setPopupOpen(Boolean(data.needsUpdate && data.latestBuild && readSnooze(data.latestBuild) <= Date.now()));
    } catch {
      /* ignore */
    }
  }, []);

  const checkRelease = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/public/mobile-release', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; release?: MobileReleaseInfo };
      const rel = data.release;
      if (!rel) return;

      // Only pop the update notification if there is a real published build (not static offline fallback)
      const hasRealBuild =
        rel.source !== 'fallback' || Boolean(rel.assets?.androidApk);
      if (!hasRealBuild) return;

      const key = buildReleaseKey(rel);
      let dismissedKey = '';
      try {
        dismissedKey = window.localStorage.getItem(DISMISS_STORAGE_KEY) || '';
      } catch {
        /* ignore */
      }

      setRelease(rel);
      if (dismissedKey !== key) {
        setVisible(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!user || !isOsRoute) return;
    const runAll = () => {
      void checkRelease();
      void checkStatus();
    };
    const initialTimer = setTimeout(runAll, 2200);
    // Every 5 minutes, so a snoozed popup comes back on time and a fresh release shows up without a reload.
    const interval = setInterval(runAll, 5 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') runAll();
    };
    document.addEventListener('visibilitychange', onVisible);
    // A published release notifies everyone, which sends a live data ping: check then (at most once a minute).
    let lastPing = 0;
    const offLive = onLivePing((ping) => {
      if (ping.event !== 'data' || Date.now() - lastPing < 60_000) return;
      lastPing = Date.now();
      runAll();
    });
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      offLive();
    };
  }, [user, isOsRoute, checkRelease, checkStatus]);

  const snoozePopup = () => {
    if (status?.latestBuild) {
      try {
        window.localStorage.setItem(
          SNOOZE_STORAGE_KEY,
          JSON.stringify({ build: status.latestBuild, until: Date.now() + UPDATE_POPUP_SNOOZE_MS }),
        );
      } catch {
        /* ignore */
      }
    }
    setPopupOpen(false);
  };

  const dismiss = () => {
    if (release) {
      try {
        window.localStorage.setItem(DISMISS_STORAGE_KEY, buildReleaseKey(release));
      } catch {
        /* ignore */
      }
    }
    setVisible(false);
  };

  if (!user || !isOsRoute) return null;

  if (onDashboard && popupOpen && status?.needsUpdate) {
    const downloadUrl = status.downloadUrl || release?.assets.androidApk?.url || status.releasePageUrl;
    return (
      <div className="fixed inset-0 z-[125] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 no-print">
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="bw-app-update-title"
          className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#d7b158]/50 bg-[linear-gradient(145deg,#042c22,#074637)] text-white shadow-2xl p-5"
        >
          <div className="flex items-center gap-3">
            <div className="size-11 rounded-xl bg-[var(--bw-gold)]/20 border border-[var(--bw-gold)]/50 flex items-center justify-center shrink-0">
              <Smartphone size={20} className="text-[var(--bw-gold-soft)]" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--bw-gold-soft)]">
                Update required
              </div>
              <h2 id="bw-app-update-title" className="text-base font-extrabold">
                A new Betterway app is out (build {status.latestBuild})
              </h2>
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-200 leading-relaxed">
            {status.myBuild
              ? `Your phone is on build ${status.myBuild}.`
              : 'Your phone is on an older build.'}{' '}
            Install the new version so calls, chat and cases stay in sync with the office. This reminder comes back every
            hour until your phone is updated.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {(/^(?:https?:\/\/|\/(?!\/|\\))/i.test(String(downloadUrl || '').trim())) && (
              <a
                href={String(downloadUrl).trim()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={snoozePopup}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bw-gold)] text-[var(--bw-panel)] px-4 py-2 text-sm font-bold hover:opacity-95 transition"
              >
                <Download size={14} /> Download update
              </a>
            )}
            <Link
              href="/os/utilities?tab=mobile"
              onClick={snoozePopup}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-4 py-2 text-sm font-bold hover:bg-white/10 transition"
            >
              <Smartphone size={14} /> Install steps
            </Link>
            <button
              type="button"
              onClick={snoozePopup}
              className="text-sm text-slate-300 hover:text-white px-2 py-2 cursor-pointer"
            >
              Later
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!visible || !release) return null;

  const platforms = 'Android APK';

  const publishedLabel = (() => {
    const d = new Date(release.publishedAt);
    return Number.isNaN(d.getTime()) ? 'Latest build' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  })();

  const safeApkHref =
    release.assets.androidApk?.url && /^(?:https?:\/\/|\/(?!\/|\\))/i.test(String(release.assets.androidApk.url).trim())
      ? String(release.assets.androidApk.url).trim()
      : '';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(126px+env(safe-area-inset-bottom,0px))] min-[769px]:bottom-4 start-3 end-3 min-[769px]:start-4 min-[769px]:end-auto z-[85] min-[769px]:w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-[#d7b158]/70 bg-[#053529] bg-[linear-gradient(145deg,#042c22_0%,#074637_100%)] text-white shadow-2xl p-4 no-print"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="size-9 rounded-xl bg-[#0e6954]/55 border border-[#d7b158]/45 flex items-center justify-center shrink-0">
            <Smartphone size={17} className="text-[#ecd9a2]" />
          </div>
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ecd9a2]">
              <Bell size={11} /> Mobile App Update Ready
            </div>
            <div className="text-xs font-extrabold text-white truncate">
              Betterway v{release.version} ({platforms})
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss mobile app update notice"
          className="p-1 rounded-lg text-[#cde6dd] hover:text-white hover:bg-white/15 transition cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      <p className="mt-2 text-[11.5px] text-[#e2f2ec] leading-relaxed">
        Updated automatically on <strong className="text-white">{publishedLabel}</strong> from the latest verified merge. Download the latest Android APK to stay in sync. iPhone users get updates automatically from the home-screen app.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {safeApkHref ? (
          <a
            href={safeApkHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={dismiss}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0e6954] hover:bg-[#138067] border border-white/20 text-white px-3.5 py-1.5 text-[11px] font-bold transition shadow-sm"
          >
            <Download size={12} /> Download APK
          </a>
        ) : null}
        <Link
          href="/os/utilities?tab=mobile"
          onClick={dismiss}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#d7b158] hover:bg-[#e5c573] text-[#070e1a] px-3.5 py-1.5 text-[11px] font-extrabold transition shadow-sm"
        >
          <Smartphone size={12} /> Open Mobile Downloads
        </Link>
        <button
          type="button"
          onClick={dismiss}
          className="text-[11px] font-semibold text-[#d7ece5] hover:text-white px-2 py-1 cursor-pointer"
        >
          Later
        </button>
      </div>
    </div>
  );
}
