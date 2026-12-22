import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  QrCode,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { CorporateActionButton, SpotlightSurface } from './motion/CorporatePrimitives21';
import { StatusPill } from './os/UiKit';

export interface LatestReleaseManifest {
  ok: boolean;
  currentLatestOnly?: boolean;
  appName: string;
  packageId: string;
  iconUrl?: string;
  version: string;
  build: number;
  apkSizeBytes?: number | null;
  publishedAt?: string | null;
  downloadUrl?: string;
  androidApkUrl: string;
  release?: {
    version: string;
    build: number;
    title: string;
    notes: string;
    publishedAt: string;
  };
}

function formatApkSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'About 35 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatReleaseDate(iso?: string | null): string {
  if (!iso) return 'Current version';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function LatestAppDeploymentCard({
  channel,
  manifest,
  subtitle,
  fallbackIcon,
  fallbackVersion,
  fallbackBuild,
  fallbackApkPath,
  secondaryAction,
}: {
  channel: 'mobile' | 'inside';
  manifest: LatestReleaseManifest | null;
  subtitle: string;
  fallbackIcon: string;
  fallbackVersion: string;
  fallbackBuild: number;
  fallbackApkPath: string;
  secondaryAction?: React.ReactNode;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const appName = manifest?.appName || (channel === 'inside' ? 'Betterway Inside' : 'Betterway Mortgages OS');
  const iconUrl = manifest?.iconUrl || fallbackIcon;
  const version = manifest?.version || fallbackVersion;
  const build = manifest?.build || fallbackBuild;
  const apkSizeBytes = manifest?.apkSizeBytes ?? null;
  const publishedAt = manifest?.publishedAt || manifest?.release?.publishedAt || null;
  const notes = manifest?.release?.notes || '';
  const apkUrl = manifest?.androidApkUrl || `${typeof window !== 'undefined' ? window.location.origin : 'https://os.betterwaymortgages.ae'}${fallbackApkPath}`;
  const installLink = manifest?.downloadUrl || apkUrl;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(apkUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#070E1A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [apkUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(installLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] p-5 shadow-sm">
      <div className="space-y-4">
        {/* Icon, name and version */}
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-[22px] overflow-hidden border border-[#D7B158]/40 shadow-[0_14px_28px_-12px_rgba(7,14,26,0.55)] bg-[#070E1A]">
            <img
              src={iconUrl}
              alt={`${appName} app icon`}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill label="Latest version" tone="emerald" />
              <StatusPill label={`Version ${version}`} tone="gold" />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[var(--bwos-ink,#070E1A)] leading-tight truncate">
              {appName}
            </h2>
            <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] leading-relaxed">{subtitle}</p>
          </div>
        </div>

        {/* Version, size and date */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">Version</div>
            <div className="text-xs font-bold font-mono text-[var(--bwos-ink,#070E1A)] mt-0.5">{version} ({build})</div>
          </div>
          <div className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">Size</div>
            <div className="text-xs font-bold font-mono text-[var(--bwos-ink,#070E1A)] mt-0.5">{formatApkSize(apkSizeBytes)}</div>
          </div>
          <div className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">Updated</div>
            <div className="text-xs font-bold text-[var(--bwos-ink,#070E1A)] mt-0.5 truncate">{formatReleaseDate(publishedAt)}</div>
          </div>
        </div>

        {/* QR Code + Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          <div className="sm:col-span-4 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-3 text-center space-y-1.5">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Scan to download ${appName}`}
                className="w-32 h-32 mx-auto rounded-lg bg-white p-1.5 border border-black/5"
              />
            ) : (
              <div className="w-32 h-32 mx-auto rounded-lg bg-white flex items-center justify-center">
                <QrCode className="w-10 h-10 text-[#0E6954] opacity-70" />
              </div>
            )}
            <div className="text-[11px] font-bold text-[var(--bwos-ink,#070E1A)]">Scan to download</div>
          </div>

          <div className="sm:col-span-8 space-y-3 min-w-0">
            {notes && (
              <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] leading-relaxed line-clamp-3">{notes}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <a href={apkUrl} target="_blank" rel="noreferrer">
                <CorporateActionButton
                  variant={channel === 'mobile' ? 'primary' : 'obsidian'}
                  size="md"
                  icon={<Download className="w-4 h-4" />}
                >
                  Download for Android
                </CorporateActionButton>
              </a>
              <CorporateActionButton
                variant="secondary"
                size="md"
                onClick={() => void handleCopy()}
                icon={copied ? <Check className="w-3.5 h-3.5 text-[#0E6954]" /> : <Copy className="w-3.5 h-3.5" />}
              >
                {copied ? 'Link copied' : 'Copy link'}
              </CorporateActionButton>
              {secondaryAction}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#0E6954] font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Official app, from Betterway only</span>
            </div>
          </div>
        </div>
      </div>
    </SpotlightSurface>
  );
}

export function IosPwaQuickInstallCard() {
  return (
    <SpotlightSurface className="rounded-2xl border border-[#D7B158]/35 bg-[linear-gradient(135deg,#070E1A,#0C2438)] text-white p-5 shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-2xl min-w-0">
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#D7B158]/20 text-[#ECD9A2] text-[11px] font-bold uppercase tracking-wider border border-[#D7B158]/35">
            <Smartphone className="w-3.5 h-3.5" />
            iPhone and iPad
          </div>
          <h3 className="text-base sm:text-lg font-bold">
            Add Betterway OS and Betterway Inside to your home screen
          </h3>
          <ol className="text-xs sm:text-sm text-white/80 space-y-1 list-decimal list-inside">
            <li>Open <span className="font-mono text-[#ECD9A2]">https://os.betterwaymortgages.ae</span> (or <span className="font-mono text-[#ECD9A2]">/inside</span>) in Safari.</li>
            <li>Tap the <strong>Share</strong> button.</li>
            <li>Select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
          </ol>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/brand/betterway-os-ios-icon-3d.png"
            alt="Betterway OS"
            className="w-14 h-14 rounded-2xl border border-[#D7B158]/45 shadow-lg"
          />
          <img
            src="/brand/betterway-inside-ios-icon-3d.png"
            alt="Betterway Inside"
            className="w-14 h-14 rounded-2xl border border-[#D7B158]/45 shadow-lg"
          />
        </div>
      </div>
    </SpotlightSurface>
  );
}
