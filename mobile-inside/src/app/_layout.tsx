import '@/lib/calls/globals';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, Redirect, Stack, ThemeProvider, router, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Button, Field, Txt } from '@/components/ui';
import { errorText } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useAutoUpdate } from '@/lib/auto-update';
import { FONT_FILES, space, useTheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

const useLastResponse: typeof Notifications.useLastNotificationResponse =
  Platform.OS === 'web' ? () => null : Notifications.useLastNotificationResponse;

function useNotificationRouting(enabled: boolean) {
  const last = useLastResponse();
  useEffect(() => {
    if (!enabled || !last) return;
    const data = (last.notification.request.content.data ?? {}) as Record<string, unknown>;
    const url = String(data.url ?? data.link ?? '');
    if (data.type === 'call' && typeof data.callId === 'string' && data.callId) {
      router.push({
        pathname: '/call/[id]',
        params: {
          id: data.callId,
          ...(typeof data.roomName === 'string' && data.roomName ? { roomName: data.roomName } : {}),
          ...(typeof data.title === 'string' && data.title ? { title: data.title } : {}),
          ...(typeof data.video === 'string' ? { video: data.video } : {}),
          ...(typeof data.group === 'string' ? { group: data.group } : {}),
        },
      });
      return;
    }
    const threadMatch = url.match(/\/chat\/(\d+)|[?&]t=(\d+)/);
    const threadId = Number(data.threadId ?? threadMatch?.[1] ?? threadMatch?.[2] ?? 0);
    if (threadId) router.push(`/chat/${threadId}`);
    else if (/vault|leads|inside/.test(url)) router.push('/leads');
    else if (/advisor-desk|desk/.test(url)) router.push('/desk');
  }, [enabled, last]);
}

function LockScreen() {
  const t = useTheme();
  const { unlock, biometricLabel, signOut } = useAuth();
  useEffect(() => {
    void unlock();
  }, [unlock]);
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', gap: space.xl, padding: space.xl }}>
      <Icon name="lock" size={42} color={t.brand} />
      <Txt variant="title">Betterway Inside is locked</Txt>
      <Button label={`Unlock with ${biometricLabel ?? 'passcode'}`} icon="faceid" onPress={() => void unlock()} style={{ alignSelf: 'stretch' }} />
      <Button label="Sign out" tone="secondary" onPress={() => void signOut()} style={{ alignSelf: 'stretch' }} />
    </View>
  );
}

function ChangePasswordScreen() {
  const t = useTheme();
  const { changePassword, signOut } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: space.xl, paddingTop: 72, gap: space.lg }}>
        <Txt variant="title">Set your corporate password</Txt>
        <Txt variant="muted">Your account still has a temporary password. Choose a strong password to continue.</Txt>
        <Field label="Temporary password" secureTextEntry value={current} onChangeText={setCurrent} autoCapitalize="none" />
        <Field
          label="New password"
          secureTextEntry
          value={next}
          onChangeText={setNext}
          autoCapitalize="none"
          hint="At least 10 characters with upper- and lower-case letters, a digit, and a symbol."
        />
        {err ? <Txt color={t.danger}>{err}</Txt> : null}
        <Button
          label="Save and continue"
          loading={busy}
          disabled={!current || next.length < 10}
          onPress={async () => {
            setBusy(true);
            setErr(null);
            try {
              await changePassword(current, next);
            } catch (e) {
              setErr(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button label="Sign out" tone="secondary" onPress={() => void signOut()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Gate() {
  const t = useTheme();
  const { status, locked, mustChangePassword, session } = useAuth();
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const segments = useSegments();
  useAutoUpdate();
  const ready = (fontsLoaded || Boolean(fontError)) && status !== 'loading';
  useNotificationRouting(status === 'signedIn' && !locked);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: t.bg }} />;
  const onSignIn = segments[0] === 'sign-in';
  if (status === 'signedOut' && !onSignIn) return <Redirect href="/sign-in" />;
  if (status === 'signedIn' && onSignIn) return <Redirect href="/" />;
  if (status === 'signedIn' && locked) return <LockScreen />;
  if (status === 'signedIn' && mustChangePassword) return <ChangePasswordScreen />;
  return <Stack key={session} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }} />;
}

export default function RootLayout() {
  const t = useTheme();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider value={t.scheme === 'dark' ? DarkTheme : DefaultTheme}>
          <AuthProvider>
            <StatusBar style="dark" />
            <Gate />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
