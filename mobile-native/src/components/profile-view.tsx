import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Switch, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { COMPANY, getActiveApiBaseUrl } from '@/lib/config';
import { officeRemindersOn, startOfficeReminders, stopOfficeReminders, type AttendanceToday } from '@/lib/geofence';
import { useApi } from '@/lib/use-api';
import { humanize } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { Avatar, Card, Divider, IconBubble, ListRow, Row, ScreenHeader, SectionHeader, Txt } from './ui';

export function ProfileView({ showHeader }: { showHeader: boolean }) {
  const t = useTheme();
  const { user, hasPerm, signOut, biometricLabel, biometricEnabled, setBiometricEnabled } = useAuth();
  const [bioBusy, setBioBusy] = useState(false);
  const office = useApi<AttendanceToday>('/attendance/checkin').data?.branch;
  const [reminders, setReminders] = useState(false);
  useEffect(() => {
    void officeRemindersOn().then(setReminders);
  }, []);

  const toggleReminders = async (on: boolean) => {
    if (!on) {
      await stopOfficeReminders();
      return setReminders(false);
    }
    if (!office) return Alert.alert('Office location unavailable', 'Try again when you are online.');
    const r = await startOfficeReminders(office);
    if (!r.ok) return Alert.alert('Arrival reminders', r.reason);
    setReminders(true);
  };

  const toggleBio = (on: boolean) => {
    if (on) return router.push('/bio-setup');
    setBioBusy(true);
    void setBiometricEnabled(false).finally(() => setBioBusy(false));
  };

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'You will need your password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ paddingBottom: 120 }}>
      {showHeader ? <ScreenHeader subtitle="Account" title="Me" /> : null}
      <View style={{ paddingHorizontal: space.xl, paddingTop: showHeader ? 0 : space.lg }}>
        <Card>
          <Row>
            <Avatar name={user?.name} initials={user?.initials} url={user?.avatarUrl} size={60} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="h2" numberOfLines={1}>{user?.name}</Txt>
              <Txt tone="muted" numberOfLines={1}>{user?.designation}</Txt>
              <Txt variant="caption" tone="faint" numberOfLines={1}>
                {user?.empCode} · {humanize(user?.role ?? '')}
              </Txt>
            </View>
          </Row>
        </Card>

        <SectionHeader title="My day" />
        <Card padded={false}>
          {hasPerm('tools.social_media_hub') ? (
            <>
              <ListRow left={<IconBubble name="globe" color={t.accent} />} title="Social Media Hub" subtitle="Post packs, submit videos & track compliance" onPress={() => router.push('/social-media')} />
              <Divider inset={64} />
            </>
          ) : null}
          {hasPerm('tools.mobile_app_downloads') ? (
            <>
              <ListRow left={<IconBubble name="download" color={t.primary} />} title="Latest App Downloads" subtitle="Current latest Betterway OS & Inside APKs" onPress={() => router.push('/apps')} />
              <Divider inset={64} />
            </>
          ) : null}
          {hasPerm(['tools.document_word_pdf_studio', 'mortgage.calculators_access']) ? (
            <>
              <ListRow left={<IconBubble name="bolt" color={t.primary} />} title="Utilities" subtitle="Calculators, scan, letters, field duty, reports" onPress={() => router.push('/utilities')} />
              <Divider inset={64} />
            </>
          ) : null}
          <ListRow left={<IconBubble name="qr" color={t.primary} />} title="Office check-in" subtitle="Scan the reception QR" onPress={() => router.push('/check-in')} />
          <Divider inset={64} />
          <ListRow left={<IconBubble name="note" color={t.accent} />} title="Daily close report" subtitle="Required before check-out" onPress={() => router.push('/day-close')} />
          {hasPerm('mortgage.calculators_access') ? (
            <>
              <Divider inset={64} />
              <ListRow left={<IconBubble name="calculator" color={t.info} />} title="Quick quote" subtitle="EMI, LTV, DBR & cash to close" onPress={() => router.push('/calculator')} />
            </>
          ) : null}
          <Divider inset={64} />
          <ListRow left={<IconBubble name="bell" color={t.warning} />} title="Notifications" onPress={() => router.push('/notifications')} />
          <Divider inset={64} />
          <ListRow
            left={<IconBubble name="pin" color={t.info} />}
            title="Office arrival reminders"
            subtitle={`Geofence alert when you reach or leave ${office?.name ?? 'the office'}`}
            right={<Switch value={reminders} onValueChange={(v) => void toggleReminders(v)} trackColor={{ false: t.border, true: '#0e6954' }} thumbColor="#ffffff" />}
            chevron={false}
          />
        </Card>

        <SectionHeader title="Security" />
        <Card padded={false}>
          {biometricLabel ? (
            <ListRow
              left={<IconBubble name="faceid" color={t.success} />}
              title={`Unlock with ${biometricLabel}`}
              subtitle="Locks after 5 minutes away. Required for owner approvals."
              right={<Switch value={biometricEnabled} disabled={bioBusy} onValueChange={toggleBio} trackColor={{ false: t.border, true: '#0e6954' }} thumbColor="#ffffff" />}
              chevron={false}
            />
          ) : (
            <ListRow left={<IconBubble name="lock" color={t.textMuted} />} title="Biometrics unavailable" subtitle="Set up Face ID or fingerprint in device settings." chevron={false} />
          )}
        </Card>

        <SectionHeader title="Betterway office" />
        <Card padded={false}>
          <ListRow left={<IconBubble name="call" color={t.primary} />} title={COMPANY.phone} subtitle={COMPANY.hours} onPress={() => Linking.openURL(COMPANY.phoneHref)} />
          <Divider inset={64} />
          <ListRow left={<IconBubble name="chat" color={t.success} />} title="WhatsApp office" onPress={() => Linking.openURL(`https://wa.me/${COMPANY.whatsapp}`)} />
          <Divider inset={64} />
          <ListRow left={<IconBubble name="mail" color={t.info} />} title={COMPANY.supportEmail} onPress={() => Linking.openURL(`mailto:${COMPANY.supportEmail}`)} />
          <Divider inset={64} />
          <ListRow left={<IconBubble name="lock" color={t.textMuted} />} title="Privacy policy" subtitle="How Betterway handles your data" onPress={() => Linking.openURL('https://betterwaymortgages.ae/privacy-and-cbuae-disclosure')} />
          <Divider inset={64} />
          <ListRow left={<IconBubble name="globe" color={t.accent} />} title="Open full Betterway OS" subtitle="Reports, HR, finance and studio" onPress={() => Linking.openURL(`${getActiveApiBaseUrl()}/os`)} />
        </Card>

        <Card padded={false} style={{ marginTop: space.xxl }}>
          <ListRow left={<IconBubble name="logout" color={t.danger} />} title="Sign out" onPress={confirmSignOut} chevron={false} />
        </Card>

        <Txt variant="caption" tone="faint" style={{ textAlign: 'center', marginTop: space.xl }}>
          {COMPANY.legalName} · {COMPANY.licence}
          {'\n'}
          {COMPANY.address}
          {'\n'}v{Constants.expoConfig?.version}
        </Txt>
      </View>
    </ScrollView>
  );
}
