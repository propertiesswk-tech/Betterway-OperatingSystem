import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Clock, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';

export interface QrCodeScanLoginProps {
  onAuthenticated: (token: string, user?: { role?: string; bw_role?: string; email?: string }) => Promise<void> | void;
}

type QrStatus = 'loading' | 'pending' | 'approved' | 'expired' | 'error';

export function QrCodeScanLogin({ onAuthenticated }: QrCodeScanLoginProps) {
  const [status, setStatus] = useState<QrStatus>('loading');
  const [code, setCode] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [secondsLeft, setSecondsLeft] = useState<number>(120);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const createQrSession = useCallback(async () => {
    setStatus('loading');
    setErrorMsg('');
    try {
      const res = await apiPost<{ ok?: boolean; code?: string; expiresAt?: string }>('/api/auth/qr-session', {});
      const sessionCode = res?.code || '';
      if (!sessionCode) throw new Error('Unable to generate QR handshake token.');

      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://os.betterwaymortgages.ae';
      const payloadUrl = `${origin}/profile?qrApprove=${encodeURIComponent(sessionCode)}`;
      const dataUrl = await QRCode.toDataURL(payloadUrl, {
        width: 212,
        margin: 2,
        color: {
          dark: '#070E1A',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      });

      setCode(sessionCode);
      setQrDataUrl(dataUrl);
      const ttl = res?.expiresAt
        ? Math.max(15, Math.round((new Date(res.expiresAt).getTime() - Date.now()) / 1000))
        : 120;
      setSecondsLeft(ttl);
      setStatus('pending');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'QR login service temporarily unavailable.');
    }
  }, []);

  useEffect(() => {
    void createQrSession();
  }, [createQrSession]);

  // Countdown timer
  useEffect(() => {
    if (status !== 'pending') return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setStatus('expired');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  // Poll approval status
  useEffect(() => {
    if (status !== 'pending' || !code) return;
    let cancelled = false;
    const id = window.setInterval(async () => {
      try {
        const res = await apiGet<{
          ok?: boolean;
          status?: string;
          token?: string;
          user?: { role?: string; bw_role?: string; email?: string };
        }>(`/api/auth/qr-session/${encodeURIComponent(code)}`);
        if (cancelled) return;
        if (res?.status === 'EXPIRED') {
          setStatus('expired');
          return;
        }
        if (res?.token) {
          setStatus('approved');
          await onAuthenticated(res.token, res.user);
        }
      } catch {
        // continue polling quietly
      }
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [code, onAuthenticated, status]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="space-y-4 text-center">
      <div className="text-xs text-[var(--bwos-muted,#5E6B7B)] leading-relaxed">
        Scan with a signed-in <span className="font-semibold text-[var(--bwos-ink,#070E1A)]">Betterway ONE</span> mobile
        session to authorize this workstation.
      </div>

      <div className="relative mx-auto w-[216px] h-[216px] rounded-2xl bg-white p-3 border border-[#D7B158]/45 shadow-md flex items-center justify-center overflow-hidden">
        {/* Corner institutional brackets */}
        <span aria-hidden="true" className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-[#0E6954] rounded-tl" />
        <span aria-hidden="true" className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-[#D7B158] rounded-tr" />
        <span aria-hidden="true" className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-[#D7B158] rounded-bl" />
        <span aria-hidden="true" className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-[#0E6954] rounded-br" />

        {status === 'loading' && (
          <div className="text-xs text-[#516075] font-medium">Generating QR token…</div>
        )}

        {status === 'pending' && qrDataUrl && (
          <>
            <img
              src={qrDataUrl}
              alt="Betterway OS QR Sign-In Code"
              className="w-[188px] h-[188px] object-contain rounded-lg"
            />
            <div className="bw-qr-scan-beam" aria-hidden="true" />
          </>
        )}

        {status === 'approved' && (
          <div className="flex flex-col items-center gap-2 text-[#0E6954]">
            <CheckCircle2 className="w-10 h-10" />
            <span className="text-xs font-bold">Session Authorized</span>
          </div>
        )}

        {(status === 'expired' || status === 'error') && (
          <div className="flex flex-col items-center gap-2 px-3">
            <span className="text-xs font-semibold text-rose-700">
              {status === 'expired' ? 'QR token expired' : errorMsg || 'QR unavailable'}
            </span>
            <button
              type="button"
              onClick={() => void createQrSession()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E6954] text-white text-xs font-semibold cursor-pointer hover:bg-[#0b5645]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh QR
            </button>
          </div>
        )}
      </div>

      {status === 'pending' && code && (
        <div className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] dark:bg-white/[0.05] border border-[var(--bwos-border,rgba(7,14,26,0.1))] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-[var(--bwos-muted,#5E6B7B)]">
            <Clock className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
            <span className="font-mono-num font-semibold">
              {mins}:{secs}
            </span>
          </div>
          <div className="font-mono-num text-[11px] font-bold tracking-wider text-[#0E6954] dark:text-[#D7B158] truncate max-w-[140px]" title={code}>
            {code.slice(0, 10)}…
          </div>
          <button
            type="button"
            onClick={() => void createQrSession()}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E6954] dark:text-[#D7B158] hover:underline cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Refresh
          </button>
        </div>
      )}

      <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
        <span className="inline-flex items-center gap-1">
          <Smartphone className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
          Betterway ONE App
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-[#0E6954] dark:text-[#D7B158]" />
          120s Expiring Handshake
        </span>
      </div>
    </div>
  );
}
