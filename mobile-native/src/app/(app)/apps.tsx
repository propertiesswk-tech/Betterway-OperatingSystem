import Constants from 'expo-constants';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';

import { Badge, Button, Card, ErrorBanner, Row, Txt } from '@/components/ui';
import { getAppBuildNumber } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import { space, useTheme } from '@/lib/theme';
import { UPDATE_STATUS_PATH, type MobileUpdateStatus } from '@/lib/update';
import { useApi } from '@/lib/use-api';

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
  if (!bytes || bytes <= 0) return 'About 35 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return 'Current version';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function LatestAppsScreen() {
  const t = useTheme();
  const osRel = useApi<ReleaseManifest>('/api/v1/public/mobile-release');
  const insideRel = useApi<ReleaseManifest>('/api/v1/public/inside-release');
  const status = useApi<MobileUpdateStatus>(UPDATE_STATUS_PATH);

  const currentBuild = getAppBuildNumber();
  const currentVersion = String(Constants.expoConfig?.version ?? '');

  const onRefresh = () => {
    void osRel.refresh();
    void insideRel.refresh();
    void status.refresh();
  };

  const renderAppCard = (
    title: string,
    subtitle: string,
    manifest: ReleaseManifest | undefined,
    fallbackVersion: string,
    fallbackPath: string,
    isCurrentApp: boolean,
  ) => {
    const version = manifest?.version ?? fallbackVersion;
    const published = manifest?.publishedAt ?? manifest?.release?.publishedAt ?? null;
    const apkUrl = manifest?.androidApkUrl || `${getActiveApiBaseUrl()}${fallbackPath}`;
    const hasUpdate = isCurrentApp && Boolean(status.data?.needsUpdate);

    return (
      <Card style={{ gap: space.md }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="h2">{title}</Txt>
            <Txt variant="caption" tone="muted">{subtitle}</Txt>
          </View>
          {isCurrentApp ? (
            <Badge label={hasUpdate ? 'Update available' : 'Up to date'} tone={hasUpdate ? 'warning' : 'success'} />
          ) : (
            <Badge label="Latest version" tone="gold" />
          )}
        </Row>

        <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
          <Badge label={`Version ${version}`} tone="info" />
          <Badge label={formatSize(manifest?.apkSizeBytes)} tone="neutral" />
          <Badge label={formatDate(published)} tone="neutral" />
        </Row>

        {manifest?.release?.notes ? <Txt variant="caption" tone="muted">{manifest.release.notes}</Txt> : null}

        <Button
          title={hasUpdate ? `Update to version ${version}` : 'Download for Android'}
          icon="download"
          kind={isCurrentApp ? 'primary' : 'gold'}
          onPress={() => void Linking.openURL(apkUrl)}
        />
      </Card>
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 100, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={osRel.refreshing || insideRel.refreshing} onRefresh={onRefresh} tintColor={t.primary} />}
    >
      {osRel.error ? <ErrorBanner message={osRel.error.message} onRetry={onRefresh} /> : null}

      <Card style={{ gap: 4 }}>
        <Txt variant="label" tone="primary">This phone</Txt>
        <Txt variant="bodyStrong">Installed: Betterway OS v{currentVersion} (build {currentBuild})</Txt>
        <Txt variant="caption" tone="muted">
          Small changes arrive by themselves the next time the app opens. You install a file only when this page says so.
        </Txt>
      </Card>

      {renderAppCard(
        'Betterway OS',
        'Mortgage calculators, cases, tasks, check-in and approvals',
        osRel.data,
        currentVersion,
        '/api/public/app/apk',
        true,
      )}

      {renderAppCard(
        'Betterway Inside',
        'Team chat and calls, alerts, social media and the client vault',
        insideRel.data,
        '1.4.0',
        '/api/public/inside/apk',
        false,
      )}
    </ScrollView>
  );
}
