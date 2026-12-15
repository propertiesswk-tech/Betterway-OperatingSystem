import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, CheckCircle2, QrCode, RefreshCw } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { fmtDubaiClock } from '../lib/format';
import { ActionButton, CorporateFooterBar, SectionCard } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';
import { useMeta } from '../lib/meta';

export function ReceptionQrPage({ kioskMode = false }: { kioskMode?: boolean }) {
  const { authenticated } = useMeta();
  const [tokenData, setTokenData] = useState<{ token?: string; ttlSeconds?: number } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [clock, setClock] = useState(() => fmtDubaiClock());
  const [punchResult, setPunchResult] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  const refreshToken = useCallback(async () => {
    setErr(null);
    try {
      const res = await apiGet<{ ok?: boolean; token?: string; ttlSeconds?: number }>('/api/reception-qr/token');
      setTokenData(res);
      if (res?.token) {
        const url = await QRCode.toDataURL(res.token, {
          width: 240,
          margin: 1,
          color: { dark: '#070E1A', light: '#FFFFFF' },
        });
        setQrDataUrl(url);
      }
    } catch (error) {
      setTokenData(null);
      setQrDataUrl('');
      setErr(extractErrorMessage(error, 'Sign in with Office Admin / HR / Owner clearance to display rotating kiosk QR.'));
    }
  }, []);

  useEffect(() => {
    refreshToken();
    const id = window.setInterval(refreshToken, 18000);
    const clk = window.setInterval(() => setClock(fmtDubaiClock()), 1000);
    return () => {
      window.clearInterval(id);
      window.clearInterval(clk);
    };
  }, [refreshToken]);

  async function punchIn(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const tok = manualCode.trim() || tokenData?.token || '';
    if (!tok) {
      setErr('No valid HMAC reception token available yet.');
      return;
    }
    try {
      const res = await apiPost<{ ok?: boolean; kind?: string; at?: string }>('/api/reception-qr/punch', {
        token: tok,
      });
      setPunchResult(`Attendance ${res?.kind || 'IN'} recorded at ${res?.at || clock.time} GST.`);
      refreshToken();
    } catch (error) {
      setErr(extractErrorMessage(error, 'Attendance punch failed'));
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <BwLogo variant="master" style={{ height: 30 }} />
          {authenticated && (
            <Link to="/home">
              <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Back to OS
              </ActionButton>
            </Link>
          )}
        </div>

        <SectionCard
          title={kioskMode ? 'Oud Metha HQ Reception Check-In Kiosk' : 'Betterway Reception Attendance QR'}
          subtitle={`${clock.weekday}, ${clock.date} • ${clock.time} GST (20s HMAC Window)`}
          actions={
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={refreshToken}>
              Rotate QR
            </ActionButton>
          }
        >
          <div className="flex flex-col md:flex-row items-center gap-6">
            <div className="w-48 h-48 rounded-2xl bg-white border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-3 flex flex-col items-center justify-center shrink-0 shadow-inner">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Betterway Rotating Attendance QR" className="w-40 h-40 object-contain" />
              ) : (
                <>
                  <QrCode className="w-20 h-20 text-[#070E1A]/40" />
                  <div className="text-[11px] font-mono mt-2 text-[var(--bwos-muted,#516075)]">
                    Awaiting HMAC Token
                  </div>
                </>
              )}
            </div>

            <div className="flex-1 space-y-3 w-full">
              <div className="text-sm font-bold">Instant Staff & Visitor Check-In</div>
              <p className="text-xs text-[var(--bwos-muted,#516075)]">
                Scan the single-use HMAC reception token from Betterway ONE or punch directly with the active window token.
              </p>
              {err && <NoticePanel tone="warn" title="Kiosk Status" message={err} />}
              {punchResult && <NoticePanel tone="success" title="Attendance Recorded" message={punchResult} />}
              <form onSubmit={punchIn} className="flex gap-2">
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder={tokenData?.token ? 'Active token loaded — click Check In' : 'Paste reception HMAC token…'}
                  className="flex-1 h-10 px-3 rounded-xl text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <ActionButton type="submit" variant="primary" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                  Check In
                </ActionButton>
              </form>
            </div>
          </div>
        </SectionCard>

        <CorporateFooterBar />
      </div>
    </div>
  );
}
