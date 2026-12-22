import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, PhoneCall, RefreshCw } from 'lucide-react';
import { apiGet } from '../../lib/api';
import { CorporateActionButton } from '../../components/motion/CorporatePrimitives21';
import { StatusPill } from '../../components/os/UiKit';
import {
  IosPwaQuickInstallCard,
  LatestAppDeploymentCard,
  type LatestReleaseManifest,
} from '../../components/LatestAppDeploymentCard';
import { PageHeader } from '../../ui/kit';

export function MobileAppsPage() {
  const [mobileRelease, setMobileRelease] = useState<LatestReleaseManifest | null>(null);
  const [insideRelease, setInsideRelease] = useState<LatestReleaseManifest | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, i] = await Promise.all([
        apiGet<LatestReleaseManifest>('/api/v1/public/mobile-release', { skipAuth: true }),
        apiGet<LatestReleaseManifest>('/api/v1/public/inside-release', { skipAuth: true }),
      ]);
      setMobileRelease(m);
      setInsideRelease(i);
    } catch {
      // keep fallback card metadata
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5 min-w-0">
      <PageHeader
        eyebrow="Latest-Only Companion Deployments"
        title="Betterway OS & Betterway Inside Mobile Apps"
        subtitle="Download strictly the single current latest corporate Android APK build or install the 3D iPhone / iPad Safari PWA."
        badge={<StatusPill label="Current Latest Deployment Only" tone="emerald" />}
        actions={
          <CorporateActionButton
            variant="secondary"
            size="sm"
            loading={loading}
            onClick={() => void load()}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh Build Info
          </CorporateActionButton>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <LatestAppDeploymentCard
          channel="mobile"
          manifest={mobileRelease}
          subtitle="Full native Betterway Mortgages OS companion for field advisors, CBUAE calculators, Social Media Hub, GPS check-in & owner approvals."
          fallbackIcon="/brand/betterway-os-ios-icon-3d.png"
          fallbackVersion="4.11.0"
          fallbackBuild={63}
          fallbackApkPath="/api/public/app/apk"
          secondaryAction={
            <Link to="/get-app">
              <CorporateActionButton variant="ghost" size="md" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                Public Install Page
              </CorporateActionButton>
            </Link>
          }
        />

        <LatestAppDeploymentCard
          channel="inside"
          manifest={insideRelease}
          subtitle="Dedicated always-on advisor dialer, LiveKit HD team calls, FLAG_SECURE Client Vault, Social Media Hub & instant borrower alerts."
          fallbackIcon="/brand/betterway-inside-ios-icon-3d.png"
          fallbackVersion="1.3.5"
          fallbackBuild={12}
          fallbackApkPath="/api/public/inside/apk"
          secondaryAction={
            <Link to="/inside">
              <CorporateActionButton variant="gold" size="md" icon={<PhoneCall className="w-3.5 h-3.5" />}>
                Launch /inside
              </CorporateActionButton>
            </Link>
          }
        />
      </div>

      <IosPwaQuickInstallCard />
    </div>
  );
}
