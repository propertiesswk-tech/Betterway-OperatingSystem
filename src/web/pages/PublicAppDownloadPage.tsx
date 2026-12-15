import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet } from '../lib/api';
import { ActionButton, CorporateFooterBar, SectionCard } from '../ui/kit';
import { useMeta } from '../lib/meta';

export function PublicAppDownloadPage() {
  const { authenticated } = useMeta();
  const [info, setInfo] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    apiGet<Record<string, unknown>>('/api/public/app/info')
      .then((res) => setInfo(res))
      .catch(() => undefined);
  }, []);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-[200px] sm:max-w-none">
            <BwLogo variant="master" className="max-w-full w-auto" style={{ height: 28 }} />
          </div>
          <div className="flex items-center gap-2">
            {authenticated ? (
              <Link to="/home">
                <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
                  Back to OS
                </ActionButton>
              </Link>
            ) : (
              <Link to="/login">
                <ActionButton variant="primary" size="sm">Sign In</ActionButton>
              </Link>
            )}
          </div>
        </div>

        <SectionCard>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            <div className="md:col-span-2 space-y-3 min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0E6954]/12 text-[#0E6954] text-[11px] font-bold uppercase tracking-wider">
                <Smartphone className="w-3.5 h-3.5" />
                Betterway ONE Mobile Suite
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Install Betterway ONE on Android & iOS
              </h1>
              <p className="text-xs sm:text-sm text-[var(--bwos-muted,#5E6B7B)] leading-relaxed">
                Full field CRM, CBUAE eligibility calculator, push alerts for FOL & valuation dates, and QR login pairing for Betterway Mortgage Broker Est. advisors.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a href="/api/public/app/apk">
                  <ActionButton variant="primary" size="lg" icon={<Download className="w-4 h-4" />}>
                    Download Android APK ({String(info?.version || 'v4.1.0')})
                  </ActionButton>
                </a>
                <Link to="/get-inside">
                  <ActionButton variant="secondary" size="lg">Get Betterway Inside</ActionButton>
                </Link>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                <ShieldCheck className="w-4 h-4 text-[#0E6954]" />
                <span>Signed corporate package • SHA-256 verified by Betterway DIFC Operations</span>
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] p-5 text-center space-y-2 border border-[var(--bwos-border,rgba(7,14,26,0.1))]">
              <img
                src="/api/public/app/qr.svg"
                alt="Install QR"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
                className="w-36 h-36 mx-auto rounded-xl bg-white p-2"
              />
              <QrCode className="w-8 h-8 mx-auto text-[#0E6954] opacity-70" />
              <div className="text-xs font-bold">Scan on Phone Camera</div>
              <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">Instant APK or PWA Home Screen install</div>
            </div>
          </div>
        </SectionCard>

        <CorporateFooterBar />
      </div>
    </div>
  );
}
