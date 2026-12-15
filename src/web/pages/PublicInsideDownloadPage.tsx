import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, PhoneCall, ShieldCheck } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { apiGet } from '../lib/api';
import { ActionButton, CorporateFooterBar, SectionCard } from '../ui/kit';
import { useMeta } from '../lib/meta';

export function PublicInsideDownloadPage() {
  const { authenticated } = useMeta();
  const [release, setRelease] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    apiGet<Record<string, unknown>>('/api/v1/public/inside-release')
      .then((res) => setRelease(res))
      .catch(() => undefined);
  }, []);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-[200px] sm:max-w-none">
            <BwLogo variant="master" className="max-w-full w-auto" style={{ height: 28 }} />
          </div>
          {authenticated ? (
            <Link to="/inside">
              <ActionButton variant="primary" size="sm" icon={<PhoneCall className="w-3.5 h-3.5" />}>
                Launch Betterway Inside
              </ActionButton>
            </Link>
          ) : (
            <Link to="/login">
              <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Sign In
              </ActionButton>
            </Link>
          )}
        </div>

        <SectionCard title="Betterway Inside — Live Advisor Calling Companion" subtitle="Standalone low-latency borrower dialer, call vault & instant lead qualification desk">
          <div className="space-y-4 text-xs sm:text-sm text-[var(--bwos-muted,#5E6B7B)]">
            <p>
              Betterway Inside runs both directly in your browser at <code className="px-1.5 py-0.5 rounded bg-black/5">/inside</code> and as a dedicated companion launcher for floor mortgage advisors and outbound coordinators.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/inside">
                <ActionButton variant="primary" size="lg" icon={<PhoneCall className="w-4 h-4" />}>
                  Open Betterway Inside Web Desk
                </ActionButton>
              </Link>
              <a href="/api/public/app/apk">
                <ActionButton variant="secondary" size="lg" icon={<Download className="w-4 h-4" />}>
                  Companion Android Build ({String(release?.version || 'v4.1.0')})
                </ActionButton>
              </a>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#0E6954] font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>Audited call dispositions synced directly with Advisor Desk & Client Vault</span>
            </div>
          </div>
        </SectionCard>

        <CorporateFooterBar />
      </div>
    </div>
  );
}
