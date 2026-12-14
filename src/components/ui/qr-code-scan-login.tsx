'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Laptop,
  Lock,
  LogIn,
  Mail,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Unlock,
} from '@/components/ui/icons';

export type QrLoginStatus = 'loading' | 'pending' | 'scanned' | 'confirmed' | 'expired';

export interface QrCodeScanLoginProps {
  /** 'signin' for /login page check-in; 'unlock' for unlocking the OS screen lock */
  mode?: 'signin' | 'unlock';
  /** Optional initial user email (for unlock password fallback) */
  lockedUserEmail?: string;
  lockedUserName?: string;
  /** Optional today's screen time summary displayed on unlock */
  screenTimeSummary?: string;
  unlockCountToday?: number;
  /** Called when password form submits */
  onPasswordSubmit: (email: string, password: string) => Promise<string | null>;
  /** Called when QR scan is confirmed */
  onQrConfirmed: (payload: { user?: { name?: string; email?: string } }) => void;
  /** Optional quick demo confirm (only rendered when local demoMode is true) */
  onQuickSelfUnlock?: () => Promise<void>;
  /** External error banner */
  externalError?: string;
}

/**
 * QR Code Scan Login Form with Password Fallback (inspired by 21st.dev/r/dhxwhy/qr-code-scan-login)
 * tailored for Betterway Mortgages OS:
 * - Animated QR scan laser & corner brackets in Betterway logo emerald (#179373/#0E6954) & gold (#D7B158)
 * - Real expiring QR challenge with live countdown, refresh, scanned/confirmed states
 * - Smooth sliding transition to Email + Password fallback
 * - Logs OS check-in & unlock screen-time sessions automatically
 */
export function QrCodeScanLogin({
  mode = 'signin',
  lockedUserEmail = '',
  lockedUserName = '',
  screenTimeSummary,
  unlockCountToday,
  onPasswordSubmit,
  onQrConfirmed,
  onQuickSelfUnlock,
  externalError,
}: QrCodeScanLoginProps) {
  const [view, setView] = useState<'qr' | 'password'>('qr');
  const [status, setStatus] = useState<QrLoginStatus>('loading');
  const [challengeId, setChallengeId] = useState('');
  const [pollSecret, setPollSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [matchCode, setMatchCode] = useState('');
  const [approveUrl, setApproveUrl] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(120);
  const [totalSeconds, setTotalSeconds] = useState(120);
  const [scannedByName, setScannedByName] = useState('');
  const [qrError, setQrError] = useState('');

  // Password fallback state
  const [email, setEmail] = useState(lockedUserEmail);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwError, setPwError] = useState('');
  const [busy, setBusy] = useState(false);

  const confirmedRef = useRef(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onQrConfirmedRef = useRef(onQrConfirmed);
  const onPasswordSubmitRef = useRef(onPasswordSubmit);

  useEffect(() => {
    onQrConfirmedRef.current = onQrConfirmed;
  }, [onQrConfirmed]);

  useEffect(() => {
    onPasswordSubmitRef.current = onPasswordSubmit;
  }, [onPasswordSubmit]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (lockedUserEmail) setEmail(lockedUserEmail);
  }, [lockedUserEmail]);

  const createChallenge = useCallback(async () => {
    confirmedRef.current = false;
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setStatus('loading');
    setQrError('');
    setScannedByName('');
    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const deviceLabel = /Mac/i.test(ua)
        ? 'Betterway macOS Web'
        : /Windows/i.test(ua)
          ? 'Betterway Windows Web'
          : /Android|iPhone|iPad/i.test(ua)
            ? 'Betterway Mobile Web'
            : 'Betterway Desktop OS';
      const res = await fetch('/api/v1/auth/qr-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', purpose: mode, deviceLabel }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate QR code');
      setChallengeId(data.challengeId);
      setPollSecret(typeof data.pollSecret === 'string' ? data.pollSecret : '');
      setQrDataUrl(data.qrDataUrl);
      setMatchCode(mode === 'signin' && typeof data.matchCode === 'string' ? data.matchCode : '');
      setApproveUrl(data.approveUrl || '');
      const ttl = Number(data.ttlSeconds || 120);
      setTotalSeconds(ttl);
      setSecondsLeft(ttl);
      setStatus('pending');
    } catch (err: unknown) {
      setStatus('expired');
      setQrError(err instanceof Error ? err.message : 'Unable to reach QR auth service.');
    }
  }, [mode]);

  useEffect(() => {
    void createChallenge();
  }, [createChallenge]);

  // Live expiry countdown
  useEffect(() => {
    if (status !== 'pending' && status !== 'scanned') return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [status]);

  useEffect(() => {
    if (secondsLeft === 0 && (status === 'pending' || status === 'scanned')) {
      setStatus('expired');
    }
  }, [secondsLeft, status]);

  // Poll QR handshake status every 2.2s
  useEffect(() => {
    if (!challengeId || (status !== 'pending' && status !== 'scanned')) return;
    const id = setInterval(async () => {
      if (confirmedRef.current) return;
      try {
        const res = await fetch(`/api/v1/auth/qr-session?challengeId=${encodeURIComponent(challengeId)}`, {
          cache: 'no-store',
          headers: pollSecret ? { 'x-qr-poll-secret': pollSecret } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          status?: QrLoginStatus;
          approvedUserName?: string;
          user?: { name?: string; email?: string };
        };
        if (data.status === 'scanned') {
          setStatus('scanned');
          if (data.approvedUserName) setScannedByName(data.approvedUserName);
        } else if (data.status === 'confirmed') {
          confirmedRef.current = true;
          setStatus('confirmed');
          if (data.user?.name) setScannedByName(data.user.name);
          if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
          confirmTimerRef.current = setTimeout(() => {
            confirmTimerRef.current = null;
            onQrConfirmedRef.current({ user: data.user });
          }, 650);
        } else if (data.status === 'expired') {
          setStatus('expired');
        }
      } catch {
        /* ignore transient poll error */
      }
    }, 2200);
    return () => clearInterval(id);
  }, [challengeId, pollSecret, status]);

  const handlePwSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setBusy(true);
    try {
      const err = await onPasswordSubmitRef.current(email, password);
      if (err) setPwError(err);
    } finally {
      setBusy(false);
    }
  };

  const progressPct = totalSeconds > 0 ? Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Header & Mode Switcher */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="m-0 font-display text-[21px] font-extrabold tracking-[-0.03em] text-[var(--bw-ink)]">
            {mode === 'unlock' ? 'Unlock Betterway OS' : view === 'qr' ? 'Scan QR to Check In' : 'Email Sign In'}
          </h2>
          <p className="m-0 mt-0.5 text-xs text-[var(--bw-muted)]">
            {mode === 'unlock'
              ? `Scan with Betterway Mobile${lockedUserName ? ` as ${lockedUserName}` : ''} to unlock & resume screen-time tracking.`
              : view === 'qr'
                ? 'Scan with your signed-in Betterway Mobile app to sign in & log your daily OS check-in.'
                : 'Sign in with your Betterway work credentials.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setView((v) => (v === 'qr' ? 'password' : 'qr'));
            setPwError('');
          }}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-[var(--bw-line-strong)] bg-[var(--bw-soft)] hover:bg-[var(--bw-hover)] px-3 py-1.5 text-[11px] font-bold text-[var(--bw-ink)] cursor-pointer transition"
        >
          {view === 'qr' ? (
            <>
              <Lock size={12} className="text-[var(--bw-primary)]" /> Password
            </>
          ) : (
            <>
              <QrCode size={12} className="text-[var(--bw-primary)]" /> QR Scan
            </>
          )}
        </button>
      </div>

      {/* Screen-Time Usage Banner (for unlock mode) */}
      {mode === 'unlock' && screenTimeSummary && (
        <div className="rounded-2xl border border-[var(--bw-primary-line)] bg-[var(--bw-primary-tint)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-2 font-semibold text-[var(--bw-primary-ink)]">
            <Clock size={14} className="text-[var(--bw-primary)]" />
            Today&apos;s Active Screen Time
          </span>
          <span className="font-mono-num font-extrabold text-[var(--bw-primary-ink)]">
            {screenTimeSummary}
            {typeof unlockCountToday === 'number' ? ` · ${unlockCountToday} unlock${unlockCountToday === 1 ? '' : 's'}` : ''}
          </span>
        </div>
      )}

      {(externalError || pwError || qrError) && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-2xl bg-[#fdeeee] border border-[#f5c2c2] text-[#a52828] text-xs font-semibold"
        >
          {externalError || pwError || qrError}
        </div>
      )}

      {/* Sliding Panel Container */}
      <div className="relative overflow-hidden">
        {view === 'qr' ? (
          <div className="space-y-4">
            {/* QR Scanner Frame */}
            <div className="relative mx-auto flex flex-col items-center justify-center rounded-[24px] border border-[var(--bw-line)] bg-[var(--bw-soft)]/80 p-5">
              {matchCode && (status === 'pending' || status === 'scanned') && (
                <div className="mb-3 text-center text-xs text-[var(--bw-muted)]">
                  Type this code on your phone
                  <div className="font-mono-num text-2xl font-extrabold tracking-[0.35em] text-[var(--bw-ink)]">{matchCode}</div>
                </div>
              )}
              <div className="relative grid size-[218px] place-items-center rounded-[20px] bg-white p-3 shadow-[0_14px_32px_-16px_rgba(9,94,74,0.28)] border border-[#119C78]/18">
                {/* 4 Logo-Colored Scanner Corner Brackets */}
                <span aria-hidden className="pointer-events-none absolute -top-1 -left-1 size-5 rounded-tl-xl border-t-[3px] border-l-[3px] border-[#119C78]" />
                <span aria-hidden className="pointer-events-none absolute -top-1 -right-1 size-5 rounded-tr-xl border-t-[3px] border-r-[3px] border-[#D4AE52]" />
                <span aria-hidden className="pointer-events-none absolute -bottom-1 -left-1 size-5 rounded-bl-xl border-b-[3px] border-l-[3px] border-[#D4AE52]" />
                <span aria-hidden className="pointer-events-none absolute -bottom-1 -right-1 size-5 rounded-br-xl border-b-[3px] border-r-[3px] border-[#119C78]" />

                {status === 'loading' && (
                  <div className="flex flex-col items-center gap-2 text-xs text-[var(--bw-muted)]">
                    <QrCode size={22} className="text-[#0E6954]" />
                    <span>Generating secure QR…</span>
                  </div>
                )}

                {(status === 'pending' || status === 'scanned' || status === 'expired') && qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="Scan QR code to check in or unlock Betterway OS"
                    className={`size-[192px] rounded-xl object-contain transition duration-300 ${
                      status === 'expired' ? 'opacity-20 blur-[2px]' : status === 'scanned' ? 'opacity-45' : 'opacity-100'
                    }`}
                  />
                )}

                {/* Animated Laser Scan Beam when active */}
                {status === 'pending' && <span aria-hidden className="bw-qr-scan-beam" />}

                {/* Center Brand Emblem */}
                {status === 'pending' && (
                  <div className="pointer-events-none absolute grid size-9 place-items-center rounded-xl bg-white shadow-md border border-[#119C78]/20">
                    <img src="/brand/betterway-icon.svg" alt="" className="size-6 object-contain" />
                  </div>
                )}

                {/* Scanned Overlay */}
                {status === 'scanned' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center rounded-[20px] bg-white/85 backdrop-blur-xs p-3 text-center">
                    <Smartphone size={28} className="text-[#119C78] animate-bounce" />
                    <div className="mt-1.5 text-xs font-extrabold text-[#0f2921]">QR Scanned!</div>
                    <div className="text-[11px] text-[#45635a]">
                      Confirm on {scannedByName ? `${scannedByName}'s` : 'your'} phone to continue
                    </div>
                  </div>
                )}

                {/* Confirmed Overlay */}
                {status === 'confirmed' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center rounded-[20px] bg-[#e6f7f1]/95 p-4 text-center">
                    <CheckCircle2 size={36} className="text-[#119C78]" />
                    <div className="mt-2 text-sm font-extrabold text-[#095E4A]">
                      {mode === 'unlock' ? 'OS Unlocked!' : 'Checked In!'}
                    </div>
                    <div className="text-[11px] text-[#165a48]">
                      {scannedByName ? `Welcome, ${scannedByName}` : 'Opening Betterway OS…'}
                    </div>
                  </div>
                )}

                {/* Expired Overlay */}
                {status === 'expired' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center rounded-[20px] bg-white/85 backdrop-blur-xs p-4 text-center gap-2">
                    <div className="text-xs font-bold text-[#112a22]">QR Code Expired</div>
                    <button
                      type="button"
                      onClick={() => void createChallenge()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#119C78] text-white px-4 py-1.5 text-xs font-bold cursor-pointer shadow-sm"
                    >
                      <RefreshCw size={13} /> Refresh QR
                    </button>
                  </div>
                )}
              </div>

              {/* Expiry Progress Bar + Status */}
              <div className="mt-4 w-full max-w-[260px] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--bw-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ScanLine size={12} className="text-[#119C78]" />
                    {status === 'pending'
                      ? 'Waiting for scan…'
                      : status === 'scanned'
                        ? 'Confirm on phone…'
                        : status === 'confirmed'
                          ? 'Verified · Logging screen time'
                          : 'Refresh required'}
                  </span>
                  <span className="font-mono-num font-bold text-[var(--bw-ink)]">
                    {status === 'pending' || status === 'scanned' ? `${secondsLeft}s` : '0s'}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bw-line)]">
                  <div
                    className="h-full rounded-full transition-all duration-1000"
                    style={{
                      width: `${progressPct}%`,
                      background: 'linear-gradient(90deg, #0E6954 0%, #179373 55%, #D7B158 100%)',
                    }}
                  />
                </div>
              </div>

              {/* Phone -> Desktop Guide Steps */}
              <div className="mt-3.5 grid w-full grid-cols-3 gap-1.5 text-center text-[10.5px] text-[var(--bw-muted)]">
                <div className="rounded-xl bg-[var(--bw-card)] border border-[var(--bw-line)] px-2 py-1.5">
                  <Smartphone size={13} className="mx-auto mb-0.5 text-[#119C78]" />
                  1. Open Phone
                </div>
                <div className="rounded-xl bg-[var(--bw-card)] border border-[var(--bw-line)] px-2 py-1.5">
                  <QrCode size={13} className="mx-auto mb-0.5 text-[#D4AE52]" />
                  2. Scan QR
                </div>
                <div className="rounded-xl bg-[var(--bw-card)] border border-[var(--bw-line)] px-2 py-1.5">
                  <Laptop size={13} className="mx-auto mb-0.5 text-[#119C78]" />
                  3. Track Time
                </div>
              </div>
            </div>

            {/* Action Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void createChallenge()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bw-line)] bg-[var(--bw-card)] hover:bg-[var(--bw-hover)] px-3.5 py-2 text-xs font-bold text-[var(--bw-ink)] cursor-pointer transition"
              >
                <RefreshCw size={13} /> Refresh QR
              </button>

              {mode === 'unlock' && onQuickSelfUnlock ? (
                <button
                  type="button"
                  onClick={() => void onQuickSelfUnlock()}
                  className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-white cursor-pointer transition"
                  style={{
                    background: 'linear-gradient(135deg, #119C78 0%, #095E4A 100%)',
                    boxShadow: '0 10px 22px -10px rgba(17,156,120,0.65)',
                  }}
                >
                  <Unlock size={13} /> Confirm Unlock on This Device
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setView('password')}
                  className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-[var(--bw-primary-ink)] bg-[var(--bw-primary-tint)] hover:brightness-95 cursor-pointer transition"
                >
                  Use Email &amp; Password <ArrowRight size={13} />
                </button>
              )}
            </div>

            {approveUrl && mode === 'unlock' && (
              <div className="text-center text-[10.5px] text-[var(--bw-muted)]">
                Scanning opens <span className="font-mono-num">/os/qr-approve</span> on your mobile browser to confirm unlock.
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handlePwSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="bw-qr-email" className="block text-xs font-semibold text-[var(--bw-body)]">
                Work Email
              </label>
              <div className="relative">
                <Mail
                  size={15}
                  aria-hidden
                  className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]"
                />
                <input
                  id="bw-qr-email"
                  type="email"
                  required
                  readOnly={mode === 'unlock' && Boolean(lockedUserEmail)}
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@betterwaymortgages.com"
                  className="w-full h-11 ps-10 pe-3.5 rounded-full bg-[var(--bw-card)] border border-[var(--bw-line-strong)] text-sm text-[var(--bw-ink)] outline-none transition focus:border-[#119C78]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bw-qr-password" className="block text-xs font-semibold text-[var(--bw-body)]">
                Password
              </label>
              <div className="relative">
                <Lock
                  size={15}
                  aria-hidden
                  className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-[var(--bw-muted)]"
                />
                <input
                  id="bw-qr-password"
                  type={showPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-11 ps-10 pe-11 rounded-full bg-[var(--bw-card)] border border-[var(--bw-line-strong)] text-sm text-[var(--bw-ink)] outline-none transition focus:border-[#119C78]"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute end-2 top-1/2 -translate-y-1/2 size-8 rounded-full hover:bg-[#119C78]/10 text-[var(--bw-muted)] flex items-center justify-center cursor-pointer transition"
                >
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[46px] rounded-full text-[13.5px] font-bold tracking-[-0.01em] text-white inline-flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.99] disabled:opacity-60"
              style={{
                background: 'linear-gradient(135deg, #21a683 0%, #167c61 100%)',
                boxShadow: '0 14px 28px -12px rgba(27,148,116,0.65), inset 0 1px 0 rgba(255,255,255,0.35)',
              }}
            >
              {mode === 'unlock' ? <Unlock size={16} /> : <LogIn size={16} />}
              <span>{busy ? 'Verifying…' : mode === 'unlock' ? 'Unlock OS & Resume Timer' : 'Sign In & Check In'}</span>
              <ArrowRight size={15} className="ms-0.5" />
            </button>

            <button
              type="button"
              onClick={() => setView('qr')}
              className="w-full py-2 rounded-full border border-[var(--bw-line)] bg-[var(--bw-soft)] text-xs font-bold text-[var(--bw-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--bw-hover)]"
            >
              <QrCode size={14} className="text-[#119C78]" /> Back to QR Code Scan
            </button>
          </form>
        )}
      </div>

      <div className="flex items-center justify-center gap-1.5 text-[10.5px] text-[var(--bw-muted)]">
        <ShieldCheck size={12} className="text-[#119C78]" />
        <span>Every check-in &amp; unlock logs verified OS screen-time usage</span>
      </div>
    </div>
  );
}
