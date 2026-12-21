import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, RefreshControl, ScrollView, View } from 'react-native';

import { Button, Card, Header, Pill, Screen, Txt } from '@/components/ui';
import { apiGet } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import { Brand, space, useTheme } from '@/lib/theme';

interface ReleaseManifest {
  ok: boolean;
  currentLatestOnly?: boolean;
  appName: string;
  packageId: string;
  version: string;
  build: number;
  apkSizeBytes?: number | null;
  publishedAt?: string | null;
  androidApkUrl: string;
  release?: {
    notes?: string;
    publishedAt?: string;
  };
}

function formatSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'Signed Release APK';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return 'Current Production Build';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function InsideLatestAppsScreen() {
  const t = useTheme();
  const [osRel, setOsRel] = useState<ReleaseManifest | null>(null);
  const [insideRel, setInsideRel] = useState<ReleaseManifest | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const cfg = Constants.expoConfig;
  const currentVersion = String(cfg?.version ?? '1.3.5');
  const currentBuild = Number(Platform.OS === 'ios' ? cfg?.ios?.buildNumber : cfg?.android?.versionCode ?? 9) || 9;

  const fetchReleases = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([
        apiGet<ReleaseManifest>('/api/v1/public/mobile-release'),
        apiGet<ReleaseManifest>('/api/v1/public/inside-release'),
      ]);
      setOsRel(m);
      setInsideRel(i);
    } catch {
      // keep fallback card details
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiGet<ReleaseManifest>('/api/v1/public/mobile-release').catch(() => null),
      apiGet<ReleaseManifest>('/api/v1/public/inside-release').catch(() => null),
    ]).then(([m, i]) => {
      if (!active) return;
      if (m) setOsRel(m);
      if (i) setInsideRel(i);
    });
    return () => {
      active = false;
    };
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    void fetchReleases();
  };

  const renderCard = (
    title: string,
    subtitle: string,
    manifest: ReleaseManifest | null,
    fallbackVersion: string,
    fallbackBuild: number,
    fallbackPath: string,
    isCurrentApp: boolean,
  ) => {
    const version = manifest?.version ?? fallbackVersion;
    const build = manifest?.build ?? fallbackBuild;
    const published = manifest?.publishedAt ?? manifest?.release?.publishedAt ?? null;
    const apkUrl = manifest?.androidApkUrl || `${getActiveApiBaseUrl()}${fallbackPath}`;
    const hasUpdate = isCurrentApp && build > currentBuild;

    return (
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Txt variant="heading">{title}</Txt>
            <Txt variant="small">{subtitle}</Txt>
          </View>
          {isCurrentApp ? (
            <Pill label={hasUpdate ? 'Update Available' : 'Up to date ✓'} tone={hasUpdate ? Brand.gold : t.success} />
          ) : (
            <Pill label="Latest Build" tone={Brand.gold} />
          )}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Pill label={`v${version} · Build ${build}`} tone={t.brand} />
          <Pill label={formatSize(manifest?.apkSizeBytes)} tone={Brand.midnight} />
          <Pill label={formatDate(published)} tone={Brand.midnight} />
        </View>

        {manifest?.release?.notes ? <Txt variant="small">{manifest.release.notes}</Txt> : null}

        <Button
          label={`Download Latest APK (v${version})`}
          icon="download"
          tone={isCurrentApp ? 'primary' : 'secondary'}
          onPress={() => void Linking.openURL(apkUrl)}
        />
      </Card>
    );
  };

  return (
    <Screen>
      <Header title="Latest App Downloads" subtitle="Current latest production builds only" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 64, gap: space.lg }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.brand} />}
      >
        <Card style={{ gap: 4 }}>
          <Txt variant="caption" color={t.brand}>Current Latest Deployment Only</Txt>
          <Txt variant="label">Installed: Betterway Inside v{currentVersion} (build {currentBuild})</Txt>
          <Txt variant="small">Only the single current latest signed production APK is published per app.</Txt>
        </Card>

        {renderCard(
          'Betterway Inside',
          'LiveKit HD Calling, Always-On Alerts, Social Media Hub & Client Vault',
          insideRel,
          '1.3.5',
          14,
          '/api/public/inside/apk',
          true,
        )}

        {renderCard(
          'Betterway OS',
          'Full UAE Mortgage Advisory, CBUAE Calculators, Social Media Hub & Approvals',
          osRel,
          '4.5.0',
          57,
          '/api/public/app/apk',
          false,
        )}
      </ScrollView>
    </Screen>
  );
}
