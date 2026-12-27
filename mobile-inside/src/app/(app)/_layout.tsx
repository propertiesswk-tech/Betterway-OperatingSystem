import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';

import { BwLive } from '../../../modules/bw-live';
import { DemoFrame } from '@/components/demo-bar';
import { Button, Sheet, Txt } from '@/components/ui';
import { UpdatePrompt } from '@/components/update-notice';
import { useAuth } from '@/lib/auth';
import { useIncomingCalls } from '@/lib/incoming-calls';
import { useLive } from '@/lib/live';
import { registerForPush, setBadge } from '@/lib/push';
import { secure } from '@/lib/secure';
import { space, useTheme } from '@/lib/theme';

const K_ASKED = 'bw.inside.instantAlertsAsked';

function InstantAlertsSheet() {
  const t = useTheme();
  const [show, setShow] = useState(false);
  const [battery, setBattery] = useState(true);
  const [fullScreen, setFullScreen] = useState(true);

  useEffect(() => {
    if (Platform.OS !== 'android' || !BwLive.available) return;
    const check = () => {
      setBattery(BwLive.batteryUnrestricted());
      setFullScreen(BwLive.canUseFullScreen());
    };
    check();
    void secure.get(K_ASKED).then((asked) => {
      if (!asked && (!BwLive.batteryUnrestricted() || !BwLive.canUseFullScreen())) setShow(true);
    });
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, []);

  const close = () => {
    setShow(false);
    void secure.set(K_ASKED, '1').catch(() => {});
  };

  return (
    <Sheet visible={show && (!battery || !fullScreen)} onClose={close} title="Get every call and message instantly">
      <View style={{ gap: space.md }}>
        <Txt variant="muted">
          Betterway Inside keeps a lightweight live connection open so incoming team calls ring and mortgage alerts arrive even when the app is closed.
        </Txt>
        {!battery ? (
          <View style={{ gap: space.sm }}>
            <Txt variant="label">1. Allow background connection</Txt>
            <Txt variant="small">Tap below and allow Unrestricted battery usage for Betterway Inside.</Txt>
            <Button label="Allow background" icon="bolt" onPress={() => BwLive.openBatterySettings()} />
          </View>
        ) : null}
        {!fullScreen ? (
          <View style={{ gap: space.sm }}>
            <Txt variant="label">{battery ? '1.' : '2.'} Show calls on the lock screen</Txt>
            <Txt variant="small">Enable full-screen notifications for Betterway Inside so incoming calls ring over the lock screen.</Txt>
            <Button label="Allow full-screen calls" icon="call" onPress={() => BwLive.openFullScreenSettings()} />
          </View>
        ) : null}
        <Button label="Not now" tone="secondary" onPress={close} />
        <Txt variant="small" style={{ textAlign: 'center', color: t.textFaint }}>
          You can adjust these anytime under You → Instant alerts.
        </Txt>
      </View>
    </Sheet>
  );
}

export default function AppLayout() {
  const t = useTheme();
  const { boot, refreshBoot } = useAuth();
  const userId = boot?.user.id;

  useEffect(() => {
    if (userId) void registerForPush(userId);
  }, [userId]);

  useIncomingCalls(Boolean(userId), userId);

  useEffect(() => {
    void setBadge(boot?.counts.unread_notifications ?? 0);
  }, [boot?.counts.unread_notifications]);

  useLive((e) => {
    const people = e.event === 'data' && /(^|,)(users|digital_cards|\*)(,|$)/.test(String(e.data?.areas ?? '')); // for example a new photo
    if (people || e.event === 'chat' || e.event === 'notification' || e.event === 'notify') {
      void refreshBoot().catch(() => {});
    }
  });

  return (
    <>
      <DemoFrame>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
          <Stack.Screen name="call/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
        </Stack>
      </DemoFrame>
      <InstantAlertsSheet />
      <UpdatePrompt />
    </>
  );
}
