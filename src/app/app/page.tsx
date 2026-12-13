'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  ShieldCheck,
  Smartphone,
  Wifi,
} from '@/components/ui/icons';
import { OFFICIAL_OFFICE_WIFI } from '@/lib/attendance/office-network';
import { BETTERWAY_WEBSITE_CORP_DATA } from '@/lib/domain/staff';

type DeviceKind = 'android' | 'ios' | 'desktop';
type DownloadStage = 'preparing' | 'downloading' | 'started' | 'ready' | 'unavailable';

interface PublicBuildMeta {
  version: string;
  buildNumber: number | null;
  hasAndroidApk: boolean;
  androidSizeMb: number | null;
}

const ANDROID_DOWNLOAD_ENDPOINT = '/api/v1/public/mobile-download?platform=android';

function detectDeviceKind(): DeviceKind {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  return 'desktop';
}

export default function BrandedMobileAppDownloadPage() {
  const [device, setDevice] = useState<DeviceKind>('desktop');
  const [stage, setStage] = useState<DownloadStage>('preparing');
  const [meta, setMeta] = useState<PublicBuildMeta>({
    version: '4.0.0',
    buildNumber: null,
    hasAndroidApk: false,
    androidSizeMb: null,
  });
  const autoTriggeredRef = useRef(false);

  const triggerDownload = (endpoint: string) => {
    const link = document.createElement('a');
    link.href = endpoint;
    link.setAttribute('download', '');
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  useEffect(() => {
    let active = true;
    const detected = detectDeviceKind();
    setDevice(detected);

    let startTimer: ReturnType<typeof setTimeout> | null = null;
    let doneTimer: ReturnType<typeof setTimeout> | null = null;

    async function prepareAppPackage() {
      try {
        const res = await fetch('/api/v1/public/mobile-release', { cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          release?: {
            version?: string;
            buildNumber?: number;
            assets?: {
              androidApk?: { sizeBytes?: number } | null;
            };
          };
        } | null;

        if (!active) return;

        const rel = json?.release;
        const androidAsset = rel?.assets?.androidApk ?? null;
        const nextMeta: PublicBuildMeta = {
          version: rel?.version || '4.0.0',
          buildNumber: typeof rel?.buildNumber === 'number' ? rel.buildNumber : null,
          hasAndroidApk: Boolean(androidAsset),
          androidSizeMb: androidAsset?.sizeBytes ? Math.round(androidAsset.sizeBytes / 1_048_576) : null,
        };
        setMeta(nextMeta);

        if (detected === 'android') {
          if (!nextMeta.hasAndroidApk) {
            setStage('unavailable');
            return;
          }
          startTimer = setTimeout(() => {
            if (!active || autoTriggeredRef.current) return;
            autoTriggeredRef.current = true;
            setStage('downloading');
            triggerDownload(ANDROID_DOWNLOAD_ENDPOINT);
            doneTimer = setTimeout(() => {
              if (active) setStage('started');
            }, 2200);
          }, 950);
          return;
        }

        // iOS & Desktop: transition smoothly past the branded loading bar to ready state
        startTimer = setTimeout(() => {
          if (active) setStage('ready');
        }, 650);
      } catch {
        if (active) setStage('unavailable');
      }
    }

    void prepareAppPackage();

    return () => {
      active = false;
      if (startTimer) clearTimeout(startTimer);
      if (doneTimer) clearTimeout(doneTimer);
    };
  }, []);

  const versionBadge = meta.buildNumber ? `v${meta.version} · Build ${meta.buildNumber}` : `v${meta.version}`;

  return (
    <div
      className="min-h-[100dvh] flex flex-col justify-between text-white px-4 py-6 sm:px-6 sm:py-10"
      style={{
        background:
          'radial-gradient(72% 55% at 88% 8%, rgba(215,177,88,0.18) 0%, transparent 56%), radial-gradient(65% 65% at 12% 94%, rgba(14,105,84,0.34) 0%, transparent 62%), linear-gradient(155deg, #070E1A 0%, #091827 52%, #05261F 100%)',
      }}
    >
      <style>{`
        @keyframes bwAppShimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(260%); }
        }
        .bw-app-progress-sweep {
          animation: bwAppShimmer 1.6s ease-in-out infinite;
        }
      `}</style>

      {/* Top Official Brand Bar */}
      <header className="mx-auto w-full max-w-lg flex items-center justify-between gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/betterway-logo-horizontal-dark-transparent.svg"
          alt="Betterway Mortgages"
          className="h-9 w-auto object-contain"
        />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D7B158]/40 bg-white/10 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#D7B158]">
          <ShieldCheck size={12} /> Official App
        </span>
      </header>

      {/* Center Executive Download Card */}
      <main className="mx-auto w-full max-w-lg my-6">
        <section className="rounded-[26px] border border-[#D7B158]/35 bg-[#0A1628]/90 shadow-2xl overflow-hidden">
          <div className="h-[3px] w-full bg-[linear-gradient(90deg,#0E6954_0%,#179373_35%,#D7B158_70%,#0E6954_100%)]" />

          <div className="p-6 sm:p-8 space-y-6">
            {/* App Identity Header */}
            <div className="flex items-center gap-4">
              <div className="size-16 rounded-2xl border border-[#D7B158]/50 bg-[#070E1A] p-2.5 flex items-center justify-center shrink-0 shadow-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/betterway-icon.svg"
                  alt="Betterway Mortgages App Icon"
                  className="size-11 object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-[#D7B158]">
                  Betterway Staff Distribution
                </div>
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-white leading-tight">
                  Betterway Mobile App
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  <span className="rounded-md bg-[#0E6954]/45 border border-[#179373]/40 px-2 py-0.5 font-semibold text-white">
                    {versionBadge}
                  </span>
                  {meta.androidSizeMb ? <span>Android {meta.androidSizeMb} MB</span> : null}
                  <span>· Direct Secure Download</span>
                </div>
              </div>
            </div>

            {/* Live Branded Loading / Download Status Area (Direct Betterway distribution, zero spinners) */}
            {(stage === 'preparing' || stage === 'downloading') && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl border border-[#D7B158]/30 bg-white/[0.06] p-5 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-white">
                    {stage === 'preparing'
                      ? 'Preparing Betterway Mobile App…'
                      : 'Starting Your Official Download…'}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#D7B158]">
                    {stage === 'preparing' ? 'Connecting' : 'Downloading'}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden relative">
                  <div
                    className={`h-full rounded-full bg-[linear-gradient(90deg,#0E6954,#179373,#D7B158)] transition-all duration-700 ${
                      stage === 'preparing' ? 'w-3/5' : 'w-11/12'
                    }`}
                  />
                  <div className="bw-app-progress-sweep absolute inset-y-0 left-0 w-1/3 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.45),transparent)]" />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {stage === 'preparing'
                    ? 'Verifying the latest verified Betterway Mortgages build on our secure server. Please wait a moment…'
                    : `Your Betterway Mortgages Android installer (${versionBadge}) is downloading now. Check your browser downloads bar if prompted.`}
                </p>
              </div>
            )}

            {stage === 'started' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl border border-[#179373]/55 bg-[#0E6954]/25 p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                  <CheckCircle2 size={18} className="text-[#D7B158] shrink-0" />
                  Download Started — Ready to Install
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Open the downloaded <strong>Betterway-Mortgages-v{meta.version}.apk</strong> file from your phone
                  notifications or Downloads folder to install.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={ANDROID_DOWNLOAD_ENDPOINT}
                    download
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#D7B158] px-4 py-2 text-xs font-extrabold text-[#070E1A] no-underline hover:opacity-95 transition"
                  >
                    <Download size={14} /> Tap to Download Again
                  </a>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-4 py-2 text-xs font-bold text-white no-underline hover:bg-white/10 transition"
                  >
                    Open Web OS <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            )}

            {stage === 'ready' && device === 'ios' && (
              <div className="rounded-2xl border border-[#D7B158]/40 bg-white/[0.06] p-5 space-y-3.5">
                <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                  <Smartphone size={17} className="text-[#D7B158] shrink-0" />
                  Install Betterway OS on iPhone / iPad
                </div>
                <ol className="space-y-2 text-xs text-slate-200 leading-relaxed list-decimal list-inside">
                  <li>
                    Tap <strong>Open Betterway OS</strong> below in <strong>Safari</strong>.
                  </li>
                  <li>
                    Tap the <strong>Share</strong> icon at the bottom of Safari, then choose{' '}
                    <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    Launch the <strong>Betterway OS</strong> icon from your home screen and sign in with your work
                    email.
                  </li>
                </ol>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#D7B158] px-4 py-2.5 text-xs font-extrabold text-[#070E1A] no-underline hover:opacity-95 transition"
                  >
                    Open Betterway OS <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            )}

            {stage === 'ready' && device !== 'ios' && (
              <div className="rounded-2xl border border-[#D7B158]/35 bg-white/[0.06] p-5 space-y-3.5">
                <div className="text-sm font-extrabold text-white">Choose Your Platform</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Download the official Betterway Mortgages Mobile App directly from our company server, or sign in
                  using Betterway OS in your browser.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  {meta.hasAndroidApk ? (
                    <a
                      href={ANDROID_DOWNLOAD_ENDPOINT}
                      download
                      onClick={() => setStage('started')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0E6954] hover:bg-[#179373] border border-white/20 px-4 py-2.5 text-xs font-extrabold text-white no-underline transition"
                    >
                      <Download size={14} /> Download Android App (.apk
                      {meta.androidSizeMb ? ` · ${meta.androidSizeMb} MB` : ''})
                    </a>
                  ) : null}
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#D7B158] px-4 py-2.5 text-xs font-extrabold text-[#070E1A] no-underline hover:opacity-95 transition"
                  >
                    Open Web OS <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            )}

            {stage === 'unavailable' && (
              <div className="rounded-2xl border border-[#D7B158]/40 bg-white/[0.06] p-5 space-y-3">
                <div className="text-sm font-extrabold text-white">App Package Syncing</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  The latest Betterway Mobile App build is currently preparing. Please try refreshing in a minute, or
                  open Betterway OS directly in your mobile browser right now.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-4 py-2 text-xs font-bold text-white hover:bg-white/10 transition cursor-pointer"
                  >
                    Try Again
                  </button>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#D7B158] px-4 py-2 text-xs font-extrabold text-[#070E1A] no-underline hover:opacity-95 transition"
                  >
                    Open Betterway OS Web <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            )}

            {/* Quick 3-Step Install & First Check-In Guide */}
            <div className="grid sm:grid-cols-3 gap-2.5 pt-1">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#D7B158]">1 · Install</div>
                <div className="text-xs font-bold text-white">Allow &amp; Open</div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  On Android, allow install from browser when prompted, then open Betterway App.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#D7B158]">2 · Sign In</div>
                <div className="text-xs font-bold text-white flex items-center gap-1">
                  <Lock size={12} className="text-[#D7B158]" /> Work Email
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  Sign in with your @betterwaymortgages.com email &amp; enable Face ID / Fingerprint.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#D7B158]">3 · Check In</div>
                <div className="text-xs font-bold text-white flex items-center gap-1">
                  <Wifi size={12} className="text-[#179373]" /> {OFFICIAL_OFFICE_WIFI.ssid}
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  Join office Wi-Fi and scan the Reception Wall QR from the Check-In screen.
                </p>
              </div>
            </div>

            {/* Standalone Betterway Inside Messaging App Banner */}
            <div className="rounded-2xl border border-[#179373]/45 bg-[#0E6954]/15 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#D7B158]">
                  Separate WhatsApp-Style App
                </div>
                <div className="text-sm font-extrabold text-white">Betterway Inside (Android app &amp; iPhone Safari)</div>
                <div className="text-[11px] text-slate-300">
                  Internal WhatsApp chats, Cloud PBX extensions &amp; Zero-Leak Lead Vault.
                </div>
              </div>
              <Link
                href="/inside/download"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6954] hover:bg-[#179373] px-4 h-10 text-xs font-extrabold text-white no-underline transition shrink-0"
              >
                <Download size={14} /> Get Inside APK <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Corporate Footer */}
      <footer className="mx-auto w-full max-w-lg text-center text-[11px] text-slate-400 space-y-1">
        <div>
          {BETTERWAY_WEBSITE_CORP_DATA.legalName} · DET Licence {BETTERWAY_WEBSITE_CORP_DATA.detLicence} · DUL{' '}
          {BETTERWAY_WEBSITE_CORP_DATA.dulNumber}
        </div>
        <div>Official Internal App Distribution · Need help? Contact Office Admin at Reception</div>
      </footer>
    </div>
  );
}
