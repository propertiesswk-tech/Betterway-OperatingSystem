import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Smartphone } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import {
  IosPwaQuickInstallCard,
  LatestAppDeploymentCard,
  type LatestReleaseManifest,
} from '../components/LatestAppDeploymentCard';
import { apiGet } from '../lib/api';
import { useMeta } from '../lib/meta';
import { ActionButton, CorporateFooterBar } from '../ui/kit';

export function PublicAppDownloadPage() {
  const { authenticated } = useMeta();
  const [release, setRelease] = useState<LatestReleaseManifest | null>(null);

  useEffect(() => {
    apiGet<LatestReleaseManifest>('/api/v1/public/mobile-release', { skipAuth: true })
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
          <div className="flex items-center gap-2">
            <Link to="/get-inside">
              <ActionButton variant="secondary" size="sm" icon={<Smartphone className="w-3.5 h-3.5" />}>
                Betterway Inside
              </ActionButton>
            </Link>
            {authenticated ? (
              <Link to="/home">
                <ActionButton variant="primary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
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

        <LatestAppDeploymentCard
          channel="mobile"
          manifest={release}
          subtitle="Official Android app for Betterway Mortgage Broker L.L.C (DET 1193921) — CBUAE eligibility, Social Media Hub, QR attendance, field GPS & approvals."
          fallbackIcon="/brand/betterway-os-ios-icon-3d.png"
          fallbackVersion="4.10.0"
          fallbackBuild={62}
          fallbackApkPath="/api/public/app/apk"
        />

        <IosPwaQuickInstallCard />

        <CorporateFooterBar />
      </div>
    </div>
  );
}
