import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { isAskingPermission } from '@/lib/ask-permission';
import { useAuth } from '@/lib/auth';
import { space } from '@/lib/theme';
import { Button, Txt } from './ui';

export function LockScreen() {
  const { unlock, signOut, biometricLabel, user } = useAuth();

  useEffect(() => {
    void unlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <LinearGradient colors={['#0a0d0c', '#0a0d0c', '#0f3f32']} style={StyleSheet.absoluteFill}>
      <View style={styles.wrap} accessibilityViewIsModal importantForAccessibility="yes">
        <Image source={require('@/../assets/brand/mark.png')} style={{ width: 84, height: 92 }} contentFit="contain" />
        <Txt variant="title" tone="heroText" style={{ marginTop: space.xl }}>
          Welcome back{user ? `, ${user.name.split(' ')[0]}` : ''}
        </Txt>
        <Txt tone="heroMuted" style={{ marginTop: space.xs }}>
          Betterway is locked to keep client data private.
        </Txt>
        <Button title={`Unlock with ${biometricLabel ?? 'passcode'}`} icon="faceid" kind="gold" onPress={() => void unlock()} style={{ marginTop: space.xxl, alignSelf: 'stretch' }} />
        <Button title="Sign out" kind="ghost" color="#b9d4c3" onPress={() => void signOut()} style={{ marginTop: space.sm }} />
      </View>
    </LinearGradient>
  );
}

/**
 * Hides client data from the OS app switcher snapshot and from shoulder-surfers while the
 * app is inactive or backgrounded.
 */
export function PrivacyCover() {
  const [hidden, setHidden] = useState(AppState.currentState !== 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setHidden(next !== 'active' && !isAskingPermission()));
    return () => sub.remove();
  }, []);
  if (!hidden) return null;
  return (
    <LinearGradient colors={['#0a0d0c', '#0a0d0c', '#0f3f32']} style={[StyleSheet.absoluteFill, styles.wrap]} pointerEvents="none">
      <Image source={require('@/../assets/brand/mark.png')} style={{ width: 72, height: 80 }} contentFit="contain" />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
});
