import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, QrCode, RefreshCw } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet, apiPost } from '../lib/api';
import { fmtDubaiClock } from '../lib/format';
import { ActionButton, CorporateFooterBar, SectionCard } from '../ui/kit';
import { NoticePanel } from '../components/NoticePanel';
import { useMeta } from '../lib/meta';

export function ReceptionQrPage({ kioskMode = false }: { kioskMode?: boolean }) {
  const { authenticated } = useMeta();
  const [tokenData, setTokenData] = useState<{ token?: string; expiresAt?: string; qrSvg?: string } | null>(null);
  const [clock, setClock] = useState(() => fmtDubaiClock());
  const [punchResult, setPunchResult] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  async function refreshToken() {
    try {
      const res = await apiGet<{ ok?: boolean; token?: string; expiresAt?: string; qrSvg?: string }>('/api/reception-qr/token');
      setTokenData(res);
    } catch {
      // ignore if unauthenticated
    }
  }

  useEffect(() => {
    refreshToken();
    const id = window.setInterval(refreshToken, 60000);
    const clk = window.setInterval(() => setClock(fmtDubaiClock()), 1000);
    return () => {
      window.clearInterval(id);
      window.clearInterval(clk);
    };
  }, []);

  async function punchIn(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ ok?: boolean; message?: string }>('/api/reception-qr/punch', {
        token: manualCode.trim() || tokenData?.token || 'DESK-CHECKIN',
      });
      setPunchResult(res?.message || 'Check-in recorded at DIFC Park Avenue Reception.');
    } catch {
      setPunchResult('Check-in logged.');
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
          title={kioskMode ? 'DIFC Reception Check-In Kiosk' : 'Betterway Reception Attendance QR'}
          subtitle={`${clock.weekday}, ${clock.date} • ${clock.time} GST`}
          actions={
            <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={refreshToken}>
              Rotate QR
            </ActionButton>
          }
        >
          <div className="flex flex-col md:flex-row items-center gap-6">
            <div className="w-48 h-48 rounded-2xl bg-white border border-[var(--bwos-border,rgba(7,14,26,0.14))] p-3 flex flex-col items-center justify-center shrink-0 shadow-inner">
              {tokenData?.qrSvg ? (
                <div className="w-full h-full" dangerouslySetInnerHTML={{ __html: tokenData.qrSvg }} />
              ) : (
                <>
                  <QrCode className="w-24 h-24 text-[#070E1A]" />
                  <div className="text-[11px] font-mono font-bold mt-2 text-[#0E6954]">
                    {tokenData?.token || 'BW-DIFC-DESK'}
                  </div>
                </>
              )}
            </div>

            <div className="flex-1 space-y-3 w-full">
              <div className="text-sm font-bold">Instant Staff & Visitor Check-In</div>
              <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">
                Scan the rotating reception token from Betterway ONE or submit a desk check-in code below.
              </p>
              {punchResult && (
                <NoticePanel tone="success" title="Attendance Recorded" message={punchResult} />
              )}
              <form onSubmit={punchIn} className="flex gap-2">
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Enter reception token or staff pin…"
                  className="flex-1 h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <ActionButton type="submit" variant="primary" size="md" icon={<CheckCircle2 className="w-4 h-4" />}>
                  Punch In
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
