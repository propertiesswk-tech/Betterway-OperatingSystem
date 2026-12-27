import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BwLive } from '../../../../modules/bw-live';
import { Icon } from '@/components/icon';
import { PhotoSheet } from '@/components/photo-sheet';
import { Avatar, Card, ListRow, Pill, Screen, SectionTitle, Txt } from '@/components/ui';
import { UpdateBanner } from '@/components/update-notice';
import { useAuth } from '@/lib/auth';
import { getActiveApiBaseUrl } from '@/lib/config';
import { useLiveConnected } from '@/lib/live';
import { deliveryHealth, registerForPush, type DeliveryHealth } from '@/lib/push';
import { Brand, space, useTheme } from '@/lib/theme';

/** Displays "Version 1.4.0 (build 16)" so staff and IT can verify the installed Betterway Inside build. */
function appVersionText(): string {
  const cfg = Constants.expoConfig;
  const version = cfg?.version ?? '';
  const build = Platform.OS === 'ios' ? cfg?.ios?.buildNumber : cfg?.android?.versionCode;
  return `Version ${version}${build ? ` (build ${build})` : ''}`;
}

export default function Me() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { boot, hasPerm, signOut, biometricLabel, biometricEnabled, setBiometricEnabled } = useAuth();
  const live = useLiveConnected();
  const [photo, setPhoto] = useState(false);
  if (!boot) return null;
  const { user, line, eibor } = boot;
  const showSocial = hasPerm('tools.social_media_hub');
  const showApps = hasPerm('tools.mobile_app_downloads');
  const showAcademy = hasPerm('tools.academy_access');

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 116 }}>
        <LinearGradient
          colors={['#DCEEE8', '#ECF4F1', '#F1EFE9']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            paddingTop: insets.top + 18,
            paddingBottom: 24,
            paddingHorizontal: 18,
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change my photo"
            disabled={boot.isExternal}
            onPress={() => setPhoto(true)}
            style={{
              width: 92,
              height: 92,
              borderRadius: 46,
              borderWidth: 2.5,
              borderColor: Brand.gold,
              backgroundColor: '#FFFFFF',
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#070E1A',
              shadowOpacity: 0.1,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 6 },
              elevation: 4,
            }}
          >
            <Avatar name={user.name} userId={user.id} size={80} tone={Brand.midnight} />
            {boot.isExternal ? null : (
              <View style={{ position: 'absolute', right: -4, bottom: -4, width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#0E6954', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="camera" size={17} color="#FFFFFF" />
              </View>
            )}
          </Pressable>
          <Txt variant="title" style={{ textAlign: 'center' }}>
            {user.name}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
            <Pill label={user.role} tone={t.brand} />
            <Pill label={live ? 'Connected' : 'Reconnecting…'} tone={live ? t.success : t.warning} />
          </View>
        </LinearGradient>

        {photo ? <PhotoSheet onClose={() => setPhoto(false)} /> : null}
        <UpdateBanner />

        <SectionTitle>Connection</SectionTitle>
        <Card style={{ marginHorizontal: 18, borderRadius: 24, gap: space.md }}>
          <Row label="Live connection" ok={live} text={live ? 'Connected to Betterway OS' : 'Reconnecting…'} />
          {eibor?.threeMonth ? (
            <Row label="3M EIBOR" ok text={`${Number(eibor.threeMonth).toFixed(2)}%`} />
          ) : null}
        </Card>

        {Platform.OS === 'android' && BwLive.available ? <InstantAlerts userId={user.id} /> : null}

        {showSocial || showApps || showAcademy ? (
          <>
            <SectionTitle>Learn & Grow</SectionTitle>
            <Card style={{ marginHorizontal: 18, borderRadius: 24, padding: 0, overflow: 'hidden' }}>
              {showSocial ? (
                <ListRow
                  title="Social Media"
                  subtitle="Multi-platform post packs, submit videos & track compliance"
                  left={<Icon name="globe" size={24} color={Brand.gold} />}
                  onPress={() => router.push('/social-media')}
                />
              ) : null}
              {showApps ? (
                <ListRow
                  title="Latest App Downloads"
                  subtitle="Current latest Betterway Inside & Betterway OS APKs"
                  left={<Icon name="download" size={24} color={t.brand} />}
                  onPress={() => router.push('/apps')}
                />
              ) : null}
              {showAcademy ? (
                <ListRow
                  title="Betterway Mortgage Academy"
                  subtitle="CBUAE DBR/LTV rules, UAE bank underwriting & certification"
                  left={<Icon name="book" size={24} color={t.brand} />}
                  onPress={() => router.push('/academy')}
                />
              ) : null}
            </Card>
          </>
        ) : null}

        <SectionTitle>Security</SectionTitle>
        <Card style={{ marginHorizontal: 18, borderRadius: 24, gap: space.md }}>
          {biometricLabel ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Txt variant="label">Lock with {biometricLabel}</Txt>
                <Txt variant="small">Require {biometricLabel} after 5 minutes in background</Txt>
              </View>
              <Switch value={biometricEnabled} onValueChange={(v) => void setBiometricEnabled(v)} />
            </View>
          ) : (
            <Txt variant="muted">Enable Face ID or fingerprint on this device to lock Betterway Inside.</Txt>
          )}
        </Card>

        <SectionTitle>Account</SectionTitle>
        <Card style={{ marginHorizontal: 18, borderRadius: 24, padding: 0, overflow: 'hidden' }}>
          <ListRow
            title="Open Betterway OS"
            subtitle="Full web Eligibility & Bank Offers, Pipeline & Company Overview"
            left={<Icon name="globe" size={22} color={t.brand} />}
            onPress={() => void Linking.openURL(getActiveApiBaseUrl())}
          />
          <ListRow
            title="Privacy policy"
            subtitle="Betterway Mortgage Broker L.L.C (DET 1193921)"
            left={<Icon name="shield" size={22} color={Brand.gold} />}
            onPress={() => void Linking.openURL(`${getActiveApiBaseUrl()}/privacy`)}
          />
          <ListRow
            title="Terms of use and notices"
            subtitle="Ownership, your licence and third-party notices"
            left={<Icon name="doc" size={22} color={t.textMuted} />}
            onPress={() => void Linking.openURL(`${getActiveApiBaseUrl()}/legal`)}
          />
          <ListRow
            title="Sign out"
            left={<Icon name="logout" size={22} color={t.danger} />}
            onPress={() =>
              Alert.alert('Sign out of Betterway Inside?', undefined, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
              ])
            }
          />
        </Card>
        <Txt variant="small" style={{ textAlign: 'center', marginTop: space.xl }}>
          Betterway Inside · {user.email}
        </Txt>
        <Txt variant="small" style={{ textAlign: 'center', marginTop: space.xs }}>
          {appVersionText()}
        </Txt>
      </ScrollView>
    </Screen>
  );
}

function InstantAlerts({ userId }: { userId: number }) {
  const [h, setH] = useState<DeliveryHealth | null>(null);
  const check = useCallback(() => {
    void deliveryHealth().then(setH);
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [check]);
  if (!h) return null;
  return (
    <>
      <SectionTitle>Instant alerts</SectionTitle>
      <Card style={{ marginHorizontal: 18, borderRadius: 24, gap: space.md }}>
        <FixRow
          label="Notifications"
          ok={h.notifications}
          okText="On"
          fixText="Turn on"
          onFix={() =>
            void registerForPush(userId).then((allowed) => {
              if (!allowed) BwLive.openNotificationSettings();
              check();
            })
          }
        />
        <FixRow
          label="Works when app is closed"
          ok={h.background && h.liveRunning}
          okText="Yes"
          fixText="Allow"
          onFix={() => (h.liveRunning ? BwLive.openBatterySettings() : void registerForPush(userId).then(check))}
        />
        <FixRow
          label="Full-screen calls"
          ok={h.fullScreenCalls}
          okText="On"
          fixText="Allow"
          onFix={() => BwLive.openFullScreenSettings()}
        />
        <Txt variant="small">
          With all three enabled, team calls ring over the lock screen and messages arrive instantly even when Betterway Inside is closed.
        </Txt>
      </Card>
    </>
  );
}

function FixRow({ label, ok, okText, fixText, onFix }: { label: string; ok: boolean; okText: string; fixText: string; onFix: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Txt variant="label" style={{ flex: 1 }}>
        {label}
      </Txt>
      {ok ? (
        <Pill label={okText} tone={t.success} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${fixText}: ${label}`}
          onPress={onFix}
          hitSlop={8}
          style={({ pressed }) => ({
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: 999,
            backgroundColor: pressed ? Brand.emeraldDeep : t.brand,
          })}
        >
          <Txt variant="label" color={t.onBrand}>
            {fixText}
          </Txt>
        </Pressable>
      )}
    </View>
  );
}

function Row({ label, ok, text }: { label: string; ok: boolean; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Txt variant="label" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
        {label}
      </Txt>
      <Pill label={text} tone={ok ? t.success : t.textMuted} />
    </View>
  );
}
