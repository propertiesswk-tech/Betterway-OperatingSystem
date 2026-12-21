import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, PhoneCall, Smartphone } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import {
  IosPwaQuickInstallCard,
  LatestAppDeploymentCard,
  type LatestReleaseManifest,
} from '../components/LatestAppDeploymentCard';
import { apiGet } from '../lib/api';
import { useMeta } from '../lib/meta';
import { ActionButton, CorporateFooterBar } from '../ui/kit';
import { CorporateActionButton } from '../components/motion/CorporatePrimitives21';

export function PublicInsideDownloadPage() {
  const { authenticated } = useMeta();
  const [release, setRelease] = useState<LatestReleaseManifest | null>(null);

  useEffect(() => {
    apiGet<LatestReleaseManifest>('/api/v1/public/inside-release', { skipAuth: true })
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
            <Link to="/get-app">
              <ActionButton variant="secondary" size="sm" icon={<Smartphone className="w-3.5 h-3.5" />}>
                Betterway OS App
              </ActionButton>
            </Link>
            {authenticated ? (
              <Link to="/inside">
                <ActionButton variant="primary" size="sm" icon={<PhoneCall className="w-3.5 h-3.5" />}>
                  Launch Betterway Inside
                </ActionButton>
              </Link>
            ) : (
              <Link to="/login">
                <ActionButton variant="primary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
                  Sign In
                </ActionButton>
              </Link>
            )}
          </div>
        </div>

        <LatestAppDeploymentCard
          channel="inside"
          manifest={release}
          subtitle="Standalone live calling desk, LiveKit HD voice/video, FLAG_SECURE Client Vault, Social Media Hub & always-on borrower alerts."
          fallbackIcon="/brand/betterway-inside-ios-icon-3d.png"
          fallbackVersion="1.3.3"
          fallbackBuild={12}
          fallbackApkPath="/api/public/inside/apk"
          secondaryAction={
            <Link to="/inside">
              <CorporateActionButton variant="gold" size="md" icon={<PhoneCall className="w-3.5 h-3.5" />}>
                Open /inside Web Desk
              </CorporateActionButton>
            </Link>
          }
        />

        <IosPwaQuickInstallCard />

        <CorporateFooterBar />
      </div>
    </div>
  );
}
