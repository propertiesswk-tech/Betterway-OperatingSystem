import React from 'react';
import { Link } from 'react-router-dom';
import { Download, PhoneCall, Smartphone } from 'lucide-react';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function MobileAppsPage() {
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Companion Deployments" title="Betterway ONE & Betterway Inside Apps" subtitle="Distribute official mobile APKs, PWA launchers & live dialer workspaces to advisors." />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <SectionCard title="Betterway ONE Mobile APK" actions={<Smartphone className="w-4 h-4 text-[#0E6954]" />}>
          <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mb-4">
            Native Android wrapper for field mortgage advisors with QR sign-in pairing, GPS check-in & push notifications.
          </p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/public/app/apk">
              <ActionButton variant="primary" size="sm" icon={<Download className="w-3.5 h-3.5" />}>Download APK</ActionButton>
            </a>
            <Link to="/get-app">
              <ActionButton variant="secondary" size="sm">Open Public Install Page</ActionButton>
            </Link>
          </div>
        </SectionCard>

        <SectionCard title="Betterway Inside Companion" actions={<PhoneCall className="w-4 h-4 text-[#D7B158]" />}>
          <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mb-4">
            Standalone live dialer, protected borrower vault & rapid EMI estimator at /inside.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link to="/inside">
              <ActionButton variant="gold" size="sm" icon={<PhoneCall className="w-3.5 h-3.5" />}>Launch /inside</ActionButton>
            </Link>
            <Link to="/get-inside">
              <ActionButton variant="secondary" size="sm">Inside Download Guide</ActionButton>
            </Link>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
