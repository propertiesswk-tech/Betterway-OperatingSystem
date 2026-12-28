import { useEffect } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Txt } from '@/components/ui';
import { secure } from '@/lib/secure';
import { resolveSafeUpdateUrl, UPDATE_STATUS_PATH, type MobileUpdateStatus } from '@/lib/update';
import { useApi } from '@/lib/use-api';
import { Brand, radius, space, useTheme } from '@/lib/theme';

const K_ASKED = 'bw.askedForBuild';

/**
 * Normally this shows nothing: nobody is pushed to update. Small changes arrive by themselves (`lib/auto-update.ts`),
 * and a newer app file is only named on the Apps page. The server (`/api/v1/mobile/update-status`) asks here only when
 * an Owner stopped an old build with `BW_MOBILE_MIN_BUILD`. One question for each
 * version, then one line on Home until it is installed. Only an app that is too old to work is asked every time. The
 * words come from the server (`src/shared/app-release-notes.ts`), one text for each version.
 */
export function AppUpdateBanner() {
  const t = useTheme();
  const { data } = useApi<MobileUpdateStatus>(UPDATE_STATUS_PATH, { pollMs: 60 * 60_000 });
  const needsUpdate = Boolean(data?.needsUpdate || data?.updateRequired);
  const url = resolveSafeUpdateUrl(data);
  const version = `New version${data?.latestVersion ? ` ${data.latestVersion}` : ''}`;
  const title = data?.forceUpdate ? 'Please update the app' : version;

  useEffect(() => {
    if (!needsUpdate || !data?.latestBuild || !url) return;
    const build = String(data.latestBuild);
    let gone = false;
    void (async () => {
      if (!data.forceUpdate && (await secure.get(K_ASKED).catch(() => null)) === build) return;
      if (gone) return;
      await secure.set(K_ASKED, build).catch(() => {});
      Alert.alert(title, data.releaseNotes || 'It is ready to install.', [
        ...(data.forceUpdate ? [] : [{ text: 'Later', style: 'cancel' as const }]),
        { text: 'Update now', onPress: () => void Linking.openURL(url) },
      ]);
    })();
    return () => {
      gone = true;
    };
  }, [data, needsUpdate, title, url]);

  if (!needsUpdate || !url || !data?.latestBuild) return null;
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="button"
      accessibilityLabel={`${title}. Update now`}
      style={({ pressed }) => [styles.banner, { backgroundColor: t.surface, borderColor: t.gold }, pressed && { opacity: 0.85 }]}>
      <Icon name="download" size={20} color={t.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {title}
        </Txt>
        <Txt variant="caption" tone="muted" numberOfLines={1}>
          {data.forceUpdate ? `${version} is needed` : 'Press to install it'}
        </Txt>
      </View>
      <View style={[styles.pill, { backgroundColor: t.gold }]}>
        <Txt variant="caption" style={{ color: Brand.navy, fontWeight: '700' }}>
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
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingVertical: 10,
    marginBottom: space.md,
  },
  pill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
});
