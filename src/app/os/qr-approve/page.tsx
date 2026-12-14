'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { CheckCircle2, QrCode, ShieldCheck, Smartphone, XCircle } from '@/components/ui/icons';
import { useOs } from '@/components/os/OsProvider';

export default function QrApprovePage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { user, toast } = useOs();
  const challengeId = sp?.get('c') || '';
  const secretCode = sp?.get('k') || '';

  const [state, setState] = useState<'ready' | 'confirming' | 'done' | 'error'>('ready');
  const [message, setMessage] = useState('');
  const [matchCode, setMatchCode] = useState('');

  // Notify desktop that QR has been scanned as soon as the mobile user opens the link
  useEffect(() => {
    if (!challengeId || !secretCode || !user) return;
    void fetch('/api/v1/auth/qr-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve', challengeId, secretCode, step: 'scanned' }),
    }).catch(() => undefined);
  }, [challengeId, secretCode, user]);

  async function confirmCheckIn() {
    setState('confirming');
    try {
      const res = await fetch('/api/v1/auth/qr-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', challengeId, secretCode, step: 'confirmed', matchCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not approve QR check-in');
      setState('done');
      setMessage(
        data.purpose === 'unlock'
          ? 'Desktop OS unlocked! Screen-time usage tracking resumed.'
          : 'Desktop OS checked in and signed in! Screen-time tracking started.',
      );
      toast('Betterway OS QR check-in confirmed');
    } catch (err: unknown) {
      setState('error');
      setMessage(err instanceof Error ? err.message : 'Unable to confirm QR code.');
    }
  }

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="bw-card p-6 sm:p-8 text-center space-y-5">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[var(--bw-primary-tint)] text-[var(--bw-primary)] border border-[var(--bw-primary-line)]">
          {state === 'done' ? <CheckCircle2 size={28} /> : state === 'error' ? <XCircle size={28} className="text-[var(--bw-danger)]" /> : <QrCode size={28} />}
        </div>

        <div className="space-y-1">
          <h1 className="m-0 font-display text-xl font-extrabold text-[var(--bw-ink)]">
            {state === 'done' ? 'Check-In Confirmed' : 'Confirm Betterway OS Scan'}
          </h1>
          <p className="m-0 text-xs text-[var(--bw-muted)]">
            {state === 'done'
              ? message
              : `Approve signing in / unlocking Betterway OS as ${user?.name ?? 'staff member'} and log your screen-time session.`}
          </p>
        </div>

        {!challengeId || !secretCode ? (
          <div className="rounded-xl bg-[var(--bw-danger-tint)] p-3 text-xs font-semibold text-[var(--bw-danger)]">
            Missing QR challenge parameters. Scan a fresh QR code from the desktop OS login or lock screen.
          </div>
        ) : state === 'error' ? (
          <div className="rounded-xl bg-[var(--bw-danger-tint)] p-3 text-xs font-semibold text-[var(--bw-danger)]">
            {message}
          </div>
        ) : state === 'done' ? (
          <button
            type="button"
            onClick={() => router.push('/os')}
            className="w-full bw-btn bw-btn-primary"
          >
            Return to Betterway OS
          </button>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[var(--bw-line)] bg-[var(--bw-soft)] p-3.5 text-xs text-start space-y-1">
              <div className="flex items-center gap-2 font-bold text-[var(--bw-ink)]">
                <Smartphone size={14} className="text-[var(--bw-primary)]" /> Verified Staff Identity
              </div>
              <div className="text-[var(--bw-muted)]">
                {user?.name} ({user?.email}) · {user?.designation}
              </div>
            </div>
            <label className="block text-start text-xs font-bold text-[var(--bw-ink)]">
              4-digit code shown on the computer
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                value={matchCode}
                onChange={(e) => setMatchCode(e.target.value.replace(/\D+/g, ''))}
                className="mt-1 w-full rounded-xl border border-[var(--bw-line)] px-3 py-2 text-center text-lg font-extrabold tracking-[0.4em]"
                placeholder="0000"
              />
            </label>
            <button
              type="button"
              disabled={state === 'confirming' || matchCode.length !== 4}
              onClick={() => void confirmCheckIn()}
              className="w-full min-h-[46px] rounded-full text-sm font-bold text-white cursor-pointer transition"
              style={{
                background: 'linear-gradient(135deg, #119C78 0%, #095E4A 100%)',
                boxShadow: '0 14px 26px -12px rgba(17,156,120,0.65)',
              }}
            >
              {state === 'confirming' ? 'Confirming…' : 'Confirm OS Check-In / Unlock'}
            </button>
          </div>
        )}

        <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--bw-muted)]">
          <ShieldCheck size={13} className="text-[var(--bw-primary)]" />
          Protected by Betterway HMAC QR Handshake
        </div>
      </div>
    </div>
  );
}
