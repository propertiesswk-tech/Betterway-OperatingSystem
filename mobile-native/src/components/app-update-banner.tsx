import { useEffect } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Txt } from '@/components/ui';
import { resolveSafeUpdateUrl, UPDATE_STATUS_PATH, type MobileUpdateStatus } from '@/lib/update';
import { useApi } from '@/lib/use-api';
import { Brand, radius, space } from '@/theme';

/** Ask again at most once an hour while the app stays open; the banner stays until the new build is installed. */
const ALERT_EVERY_MS = 60 * 60 * 1000;
let lastAlertAt = 0;

/**
 * Home-screen update notice for Betterway OS Mobile: polls `/api/v1/mobile/update-status`,
 * pops an hourly alert when a newer Android build is live, and keeps a Sovereign DIFC banner
 * on Home directing straight to the Betterway OS release download.
 */
export function AppUpdateBanner() {
  const { data } = useApi<MobileUpdateStatus>(UPDATE_STATUS_PATH, { pollMs: 10 * 60_000 });
  const needsUpdate = Boolean(data?.needsUpdate || data?.updateRequired);
  const url = resolveSafeUpdateUrl(data);

  useEffect(() => {
    if (!needsUpdate || !data?.latestBuild || !url) return;
    if (Date.now() - lastAlertAt < ALERT_EVERY_MS) return;
    lastAlertAt = Date.now();
    Alert.alert(
      data.forceUpdate ? 'Betterway OS Update Required' : 'Betterway OS Update Available',
      `Build ${data.latestBuild} of Betterway OS is available${data.myBuild ? ` (this device runs build ${data.myBuild})` : ''}.${data.releaseNotes ? `\n\n${data.releaseNotes}` : ''}`,
      [
        ...(data.forceUpdate ? [] : [{ text: 'Later', style: 'cancel' as const }]),
        { text: 'Update now', onPress: () => void Linking.openURL(url) },
      ],
    );
  }, [data, needsUpdate, url]);

  if (!needsUpdate || !url || !data?.latestBuild) return null;
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="button"
      accessibilityLabel={`Update Betterway OS app to build ${data.latestBuild}`}
      style={({ pressed }) => [styles.banner, pressed && { opacity: 0.9 }]}>
      <View style={styles.iconWrap}>
        <Icon name="warning" size={18} color={Brand.navy} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt variant="label" style={{ color: Brand.gold, letterSpacing: 1 }}>
          {data.forceUpdate ? 'REQUIRED UPDATE' : 'UPDATE AVAILABLE'} · BUILD {data.latestBuild}
        </Txt>
        <Txt variant="bodyStrong" style={{ color: '#FFFFFF' }} numberOfLines={2}>
          Install Betterway OS build {data.latestBuild}
        </Txt>
        <Txt variant="caption" style={{ color: '#D7ECE5' }} numberOfLines={2}>
          {data.myBuild
            ? `Running build ${data.myBuild}. Tap to install the latest Betterway OS release.`
            : 'Tap to download the latest Betterway OS release.'}
        </Txt>
      </View>
      <View style={styles.ctaPill}>
        <Txt variant="caption" style={{ color: Brand.navy, fontWeight: '800' }}>
          Update
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: Brand.teal,
    borderColor: Brand.gold,
    borderWidth: 1.5,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    marginBottom: space.lg,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaPill: {
    backgroundColor: Brand.gold,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
});
