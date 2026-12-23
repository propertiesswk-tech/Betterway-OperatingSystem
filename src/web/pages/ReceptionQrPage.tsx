import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, CheckCircle2, Clock, Printer, QrCode, RefreshCw } from 'lucide-react';
import { getDutyScheduleForDate, UAE_OFFICE_HOURS_DISPLAY } from '@shared/uae-company-standards';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost } from '../lib/api';
import { extractErrorMessage } from '../lib/http-messages';
import { fmtDubaiClock } from '../lib/format';
import { ActionButton, CorporateFooterBar, SectionCard } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';
import { useMeta } from '../lib/meta';

export function ReceptionQrPage({ kioskMode = false }: { kioskMode?: boolean }) {
  const { authenticated, isOwner, bwRole } = useMeta();
  const canShowCode = authenticated && (isOwner || ['OFFICE_ADMIN', 'HR_MANAGER', 'OPERATIONS_MANAGER'].includes(String(bwRole)));
  const [busy, setBusy] = useState(false);
  const [tokenData, setTokenData] = useState<{ token?: string; ttlSeconds?: number } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [portalQrUrl, setPortalQrUrl] = useState<string>('');
  const [clock, setClock] = useState(() => fmtDubaiClock());
  const [punchResult, setPunchResult] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const dutyToday = getDutyScheduleForDate(new Date());

  // Runs every few seconds by itself, so it leaves a message about a check-in on the screen.
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const refreshToken = useCallback(async () => {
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
      setCodeErr(null);
    } catch (error) {
      setTokenData(null);
      setQrDataUrl('');
      setCodeErr(extractErrorMessage(error, 'The reception code could not be loaded. Check the connection.'));
    }
  }, []);

  useEffect(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://os.betterwaymortgages.ae';
    QRCode.toDataURL(`${origin}/portal`, {
      width: 180,
      margin: 1,
      color: { dark: '#0E6954', light: '#FFFFFF' },
    })
      .then(setPortalQrUrl)
      .catch(() => undefined);

    if (canShowCode) refreshToken();
    const id = canShowCode ? window.setInterval(refreshToken, 18000) : 0;
    const clk = window.setInterval(() => setClock(fmtDubaiClock()), 1000);
    return () => {
      window.clearInterval(id);
      window.clearInterval(clk);
    };
  }, [refreshToken, canShowCode]);

  async function punchIn(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const token = manualCode.trim() || tokenData?.token || '';
    if (!token) {
      setErr('The reception code is not ready yet. Try again in a moment.');
      return;
    }
    try {
      const res = await apiPost<{ dubaiTimeStr?: string }>('/api/reception-qr/punch', { token });
      setPunchResult(`Your check-in was recorded at ${res?.dubaiTimeStr || clock.time}.`);
      setManualCode('');
      refreshToken();
    } catch (error) {
      setErr(extractErrorMessage(error, 'Your check-in was not recorded'));
    }
  }

  /** Someone who scanned the printed poster with a phone camera: the phone's location shows they are at the office. */
  async function punchFromPoster() {
    setErr(null);
    setBusy(true);
    try {
      const pos = await new Promise<GeolocationPosition | null>((resolve) =>
        navigator.geolocation
          ? navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 15_000 })
          : resolve(null),
      );
      const res = await apiPost<{ dubaiTimeStr?: string }>('/api/v1/attendance/checkin', {
        qrToken: 'BW-POSTER:reception',
        ...(pos ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude } : {}),
      });
      setPunchResult(`Your check-in was recorded at ${res?.dubaiTimeStr || clock.time}.`);
    } catch (error) {
      setErr(extractErrorMessage(error, 'Your check-in was not recorded'));
    } finally {
      setBusy(false);
    }
  }

  if (!canShowCode) {
    return (
      <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-md space-y-5">
          <BwLogo variant="master" style={{ height: 30 }} />
          <SectionCard title="Welcome to Betterway Mortgages" subtitle={`${clock.weekday}, ${clock.date} · ${clock.time}`}>
            <div className="space-y-3 text-sm">
              {err && <NoticePanel tone="warn" title="Not recorded" message={err} />}
              {punchResult && <NoticePanel tone="success" title="Checked in" message={punchResult} />}
              {authenticated ? (
                <ActionButton variant="primary" size="md" className="w-full" disabled={busy} icon={<CheckCircle2 className="w-4 h-4" />} onClick={() => void punchFromPoster()}>
                  {busy ? 'Checking your location…' : 'Check in at the office'}
                </ActionButton>
              ) : (
                <>
                  <p>Please tell our reception team that you have arrived.</p>
                  <Link to="/portal" className="block">
                    <ActionButton variant="primary" size="md" className="w-full">I am a client: open my portal</ActionButton>
                  </Link>
                  <Link to="/login" className="block">
                    <ActionButton variant="secondary" size="md" className="w-full">I work here: sign in</ActionButton>
                  </Link>
                </>
              )}
            </div>
          </SectionCard>
          <CorporateFooterBar />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <BwLogo variant="master" style={{ height: 30 }} />
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/reception-qr/poster">
              <ActionButton variant="gold" size="sm" icon={<Printer className="w-3.5 h-3.5" />}>
                Wall poster
              </ActionButton>
            </Link>
            {authenticated && (
              <Link to="/home">
                <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
                  Back to OS
                </ActionButton>
              </Link>
            )}
          </div>
        </div>

        <SectionCard
          title={kioskMode ? 'Reception check-in' : 'Reception check-in code'}
          subtitle={`${clock.weekday}, ${clock.date} · ${clock.time}. The code changes every 20 seconds.`}
          actions={
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={refreshToken}>
              New code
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
                    Loading the code…
                  </div>
                </>
              )}
            </div>

            <div className="flex-1 space-y-3 w-full">
              <div className="text-sm font-bold">Staff check-in</div>
              <div className="px-3 py-2 rounded-xl bg-[#EDF7F4] border border-[#C5E4DA] text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E6954]">
                  <Clock className="w-3.5 h-3.5" />
                  Office Duty Hours: {UAE_OFFICE_HOURS_DISPLAY}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#070E1A]">
                  Today ({dutyToday.dayOfWeek}): {dutyToday.display}
                </span>
              </div>
              <p className="text-xs text-[var(--bwos-muted,#516075)]">
                Scan this code with the Betterway app. The button below records the person signed in on this screen.
              </p>
              {codeErr && <NoticePanel tone="warn" title="The code is not available" message={codeErr} />}
              {err && <NoticePanel tone="warn" title="Not recorded" message={err} />}
              {punchResult && <NoticePanel tone="success" title="Checked in" message={punchResult} />}
              <form onSubmit={punchIn} className="flex gap-2">
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder={tokenData?.token ? 'Code ready' : 'Enter the reception code'}
                  className="flex-1 h-10 px-3 rounded-xl text-xs font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <ActionButton type="submit" variant="primary" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                  Check In
                </ActionButton>
              </form>

              {portalQrUrl && (
                <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] flex items-center gap-3 text-xs">
                  <img src={portalQrUrl} alt="Client Portal QR" className="w-12 h-12 rounded-lg border border-black/10 bg-white p-1" />
                  <div>
                    <div className="font-bold">Client portal</div>
                    <div className="text-[11px] text-[var(--bwos-muted,#516075)]">
                      Clients scan this to open their portal.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </SectionCard>

        <CorporateFooterBar />
      </div>
    </div>
  );
}
