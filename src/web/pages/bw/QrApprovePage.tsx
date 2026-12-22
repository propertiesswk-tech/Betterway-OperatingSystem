import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, QrCode, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { extractErrorMessage } from '../../lib/http-messages';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import { ActionButton, SectionCard } from '../../ui/kit';

export function QrApprovePage() {
  const [searchParams] = useSearchParams();
  const { user } = useMeta();
  const toast = useToast();

  const token = (
    searchParams.get('token') ||
    searchParams.get('code') ||
    searchParams.get('qrApprove') ||
    ''
  ).trim();

  const [status, setStatus] = useState<'checking' | 'pending' | 'approving' | 'approved' | 'expired' | 'missing' | 'error'>(
    token ? 'checking' : 'missing',
  );
  const [expiresAt, setExpiresAt] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [requestedFrom, setRequestedFrom] = useState<{ ip?: string; device?: string } | null>(null);

  useEffect(() => {
    if (!token) {
      setStatus('missing');
      return;
    }
    let cancelled = false;
    apiGet<{ ok?: boolean; status?: string; expiresAt?: string; requestedFrom?: { ip?: string; device?: string } }>(
      `/api/auth/qr-session/${encodeURIComponent(token)}/info`,
    )
      .then((res) => {
        if (cancelled) return;
        if (!res?.ok || res.status === 'EXPIRED') {
          setStatus('expired');
          setMessage('This desktop QR sign-in token has expired. Refresh the QR code on the desktop login screen.');
        } else if (res.status === 'APPROVED') {
          setStatus('approved');
          setMessage('This desktop session has already been approved.');
        } else {
          setStatus('pending');
          setExpiresAt(res.expiresAt || '');
          setRequestedFrom(res.requestedFrom || null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus('pending');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function approveDesktopSignIn() {
    if (!token) return;
    setStatus('approving');
    setMessage('');
    try {
      await apiPost(`/api/auth/qr-session/${encodeURIComponent(token)}/approve`, { code: token });
      setStatus('approved');
      setMessage('Desktop sign-in approved! Your workstation is signing in automatically.');
      toast.success('Desktop Betterway OS session approved');
    } catch (err) {
      setStatus('error');
      setMessage(extractErrorMessage(err, 'Could not approve QR session — token may have expired.'));
    }
  }

  return (
    <div className="max-w-lg mx-auto py-8 px-4">
      <SectionCard
        title="Desktop QR Sign-In Approval"
        subtitle="Verify & authorize a Betterway OS workstation login from your signed-in session"
      >
        <div className="text-center space-y-5 py-2">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-[#0E6954]/12 border border-[#0E6954]/30 flex items-center justify-center text-[#0E6954]">
            {status === 'approved' ? (
              <CheckCircle2 className="w-8 h-8 text-[#0E6954]" />
            ) : status === 'expired' || status === 'error' || status === 'missing' ? (
              <XCircle className="w-8 h-8 text-rose-600" />
            ) : (
              <QrCode className="w-8 h-8" />
            )}
          </div>

          {status === 'missing' && (
            <div className="space-y-3 text-xs">
              <div className="font-bold text-sm text-rose-700">No QR Handshake Token Provided</div>
              <p className="text-[var(--bwos-muted,#516075)]">
                Scan a live QR code from the Betterway OS desktop login screen using your signed-in mobile device to open <span className="font-mono">/qr-approve?token=…</span>.
              </p>
              <Link to="/home">
                <ActionButton variant="secondary" size="sm">Return to Home</ActionButton>
              </Link>
            </div>
          )}

          {status === 'checking' && (
            <div className="text-xs text-[var(--bwos-muted,#516075)]">Verifying QR session token…</div>
          )}

          {(status === 'pending' || status === 'approving') && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-left space-y-1.5">
                <div className="font-bold flex items-center gap-1.5 text-[#0E6954]">
                  <Smartphone className="w-4 h-4" /> Signed-In Staff Identity
                </div>
                <div className="font-bold text-sm">{user?.name || 'Betterway Staff'}</div>
                <div className="text-[var(--bwos-muted,#516075)]">{user?.email}</div>
                <div className="pt-2 mt-2 border-t border-black/10 flex items-center justify-between font-mono text-[11px]">
                  <span>
                    Request from {requestedFrom?.device || 'a browser'}
                    {requestedFrom?.ip ? `, ${requestedFrom.ip}` : ''}
                  </span>
                  {expiresAt && (
                    <span className="inline-flex items-center gap-1 text-[#8A6518]">
                      <Clock className="w-3 h-3" /> Expires {new Date(expiresAt).toLocaleTimeString()}
                    </span>
                  )}
                </div>
              </div>

              <p className="text-left text-[var(--bwos-muted,#516075)]">
                Approve only if you opened the sign-in page on that computer yourself. Approving signs it in as you.
              </p>
              <ActionButton
                variant="primary"
                size="lg"
                className="w-full"
                loading={status === 'approving'}
                icon={<ShieldCheck className="w-4 h-4" />}
                onClick={approveDesktopSignIn}
              >
                Approve Desktop Sign-In
              </ActionButton>
            </div>
          )}

          {status === 'approved' && (
            <div className="space-y-3 text-xs">
              <div className="font-bold text-base text-[#0E6954]">Desktop Session Approved</div>
              <p className="text-[var(--bwos-muted,#516075)]">{message}</p>
              <Link to="/home">
                <ActionButton variant="primary" size="sm">Return to Betterway OS</ActionButton>
              </Link>
            </div>
          )}

          {(status === 'expired' || status === 'error') && (
            <div className="space-y-3 text-xs">
              <div className="font-bold text-sm text-rose-700">Unable to Approve QR Session</div>
              <p className="text-[var(--bwos-muted,#516075)]">{message}</p>
              <Link to="/home">
                <ActionButton variant="secondary" size="sm">Return to Betterway OS</ActionButton>
              </Link>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--bwos-muted,#516075)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0E6954]" />
            Protected by Betterway 120s Single-Use QR Handshake
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
