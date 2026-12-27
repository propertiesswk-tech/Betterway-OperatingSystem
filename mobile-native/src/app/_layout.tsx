import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { ForcePasswordResetScreen } from '@/components/force-password-reset';
import { LockScreen, PrivacyCover } from '@/components/lock-screen';
import { NotificationPopup } from '@/components/notification-popup';
import { api } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useAutoUpdate } from '@/lib/auto-update';
import { CALL_ANSWER, CALL_DECLINE, CHAT_READ, CHAT_REPLY, isActiveThread } from '@/lib/chat-notify'; // also registers the chat reply task
import '@/lib/geofence'; // registers the background geofence task before the OS can fire it
import '@/lib/calls/globals'; // LiveKit WebRTC globals + system call UI listeners, before anything rings
import { takePendingAnswer, unregisterVoipToken, useVoipTokenSync } from '@/lib/calls/native-ring';
import { openIncomingCall, useIncomingCalls } from '@/lib/incoming-calls';
import { startLive, stopLive, useLive } from '@/lib/live';
import {
  handleLiveNotification,
  loadPopupPreference,
  mapWebHrefToNativeRoute,
  registerDeviceForPushNotifications,
  syncLiveNotificationsAndBadge,
  unregisterDevicePushToken,
} from '@/lib/notifications-engine';
import { OwnerConfigProvider } from '@/lib/owner-config';
import { FONT_FILES, useTheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Notifications are native-only; the web build is a UI preview.
const useLastNotificationResponse = Platform.OS === 'web' ? () => null : Notifications.useLastNotificationResponse;
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // No banner or sound for messages in the chat already on screen, or for a call (the call screen rings).
      const inOpenChat = isActiveThread(n.request.content.data?.channel) || n.request.content.data?.type === 'call';
      return {
        shouldShowBanner: !inOpenChat,
        shouldShowList: !inOpenChat,
        shouldPlaySound: !inOpenChat,
        shouldSetBadge: true,
      };
    },
  });
}

function Gate() {
  const { status, locked, user, session } = useAuth();
  const t = useTheme();
  useAutoUpdate();
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const fontsReady = fontsLoaded || Boolean(fontError);

  useEffect(() => {
    if (status !== 'loading' && fontsReady) SplashScreen.hideAsync().catch(() => {});
  }, [status, fontsReady]);

  // Register Expo Push token, native channels & interactive categories on sign-in, and keep badge + instant local push live
  useEffect(() => {
    if (status === 'loading') return;
    if (status !== 'signedIn') {
      void unregisterDevicePushToken();
      void unregisterVoipToken();
      stopLive();
      return;
    }
    void registerDeviceForPushNotifications();
    void loadPopupPreference();
    void startLive();
    void syncLiveNotificationsAndBadge(user?.id);

    // Battery saver: poll badge/notifications every 60s ONLY while foregrounded; FCM handles background wakeups at 0% idle drain.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncLiveNotificationsAndBadge(user?.id);
      }
    }, 60_000);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void startLive();
        void syncLiveNotificationsAndBadge(user?.id);
      } else if (nextState === 'background') {
        stopLive();
      }
    });

    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [status, user?.id]);

  // New alert on the live stream: centre-screen pop-up at once. Chat or data pings refresh the badge and banners.
  useLive((e) => {
    if (status !== 'signedIn') return;
    if (e.event === 'notification' && e.notification) {
      void handleLiveNotification(e.notification, user?.id);
    } else if (e.event === 'chat' || e.event === 'data') {
      void syncLiveNotificationsAndBadge(user?.id);
    }
  });

  // Handle taps & interactive notification action buttons (Open Case Desk, Review Approval, Scan QR, Mark Read)
  useIncomingCalls(status === 'signedIn' && !locked, user?.id);
  useVoipTokenSync(status === 'signedIn');
  useEffect(() => {
    if (status !== 'signedIn' || locked) return;
    const answered = takePendingAnswer();
    if (answered) openIncomingCall(answered, true);
  }, [status, locked]);
  const lastResponse = useLastNotificationResponse();
  const handledResponse = useRef<string | null>(null);
  useEffect(() => {
    if (!lastResponse || status !== 'signedIn' || locked) return;
    const actionId = lastResponse.actionIdentifier;
    const responseKey = `${lastResponse.notification.request.identifier}:${actionId}`;
    if (handledResponse.current === responseKey) return; // unlocking re-runs this effect
    handledResponse.current = responseKey;
    if (actionId === CHAT_REPLY || actionId === CHAT_READ || actionId === CALL_DECLINE) return; // handled in chat-notify without opening the app
    const callId = lastResponse.notification.request.content.data?.callId;
    if (lastResponse.notification.request.content.data?.type === 'call' && typeof callId === 'string') {
      openIncomingCall(callId, actionId === CALL_ANSWER);
      return;
    }
    if (actionId === 'MARK_READ') {
      void api('/notifications', { body: {} }).catch(() => {});
      if (Platform.OS !== 'web') void Notifications.setBadgeCountAsync(0).catch(() => {});
      return;
    }
    if (actionId === 'OPEN_CHECKIN') {
      router.push('/check-in' as never);
      return;
    }
    if (actionId === 'OPEN_APPROVALS') {
      router.push('/approvals' as never);
      return;
    }
    const rawUrl = lastResponse.notification.request.content.data?.url;
    if (typeof rawUrl === 'string') {
      const target = mapWebHrefToNativeRoute(rawUrl, user?.id);
      router.push(target as never);
    }
  }, [lastResponse, status, locked, user?.id]);

  if (status === 'loading' || !fontsReady) return null;

  const base = t.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: t.bg, card: t.surface, text: t.text, border: t.border, primary: t.primary },
  };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={t.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack key={session} screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === 'signedIn'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={status !== 'signedIn'}>
          <Stack.Screen name="sign-in" options={{ animation: 'fade' }} />
        </Stack.Protected>
      </Stack>
      {status === 'signedIn' && !locked && user?.mustChangePassword ? <ForcePasswordResetScreen /> : null}
      {status === 'signedIn' && locked ? <LockScreen /> : null}
      {status === 'signedIn' && Platform.OS !== 'web' ? <PrivacyCover /> : null}
      {status === 'signedIn' && !locked && !user?.mustChangePassword ? <NotificationPopup userId={user?.id} /> : null}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <OwnerConfigProvider>
        <Gate />
      </OwnerConfigProvider>
    </AuthProvider>
  );
}
