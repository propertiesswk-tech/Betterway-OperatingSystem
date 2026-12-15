import { useState } from 'react';
import { Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, Txt } from '@/components/ui';
import { errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getActiveApiBaseUrl } from '@/lib/config';
import { Brand, space, useTheme } from '@/lib/theme';

export default function SignIn() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await signIn(email, password, needsCode ? code : undefined);
    } catch (e) {
      const msg = errorText(e);
      if (/two-step verification|authenticator/i.test(msg)) {
        setNeedsCode(true);
        setErr(msg);
        return;
      }
      setErr(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, padding: space.xl, paddingTop: insets.top + 36, gap: space.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ alignItems: 'center', gap: space.md }}>
          <View
            style={{
              width: 108,
              height: 108,
              borderRadius: 28,
              backgroundColor: Brand.midnight,
              borderWidth: 2,
              borderColor: Brand.gold,
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <Image source={require('@/../assets/splash-icon.png')} style={{ width: 92, height: 92 }} accessibilityIgnoresInvertColors />
          </View>
          <Txt variant="title">Betterway Inside</Txt>
          <Txt style={{ textAlign: 'center', color: t.textMuted }}>
            Team chat, LiveKit & Cloud PBX calls, Protected Vault, and Advisor Desk — live with Betterway OS.
          </Txt>
        </View>

        <View style={{ backgroundColor: t.surface, borderRadius: 24, borderWidth: 1, borderColor: t.border, padding: space.xl, gap: space.lg }}>
          <Field
            label="Work email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="advisor@betterwaymortgages.com"
            textContentType="username"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            textContentType="password"
            onSubmitEditing={submit}
          />
          {needsCode ? (
            <Field
              label="6-digit authenticator code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={7}
              onSubmitEditing={submit}
            />
          ) : null}
          {err ? <Txt color={t.danger}>{err}</Txt> : null}
          <Button
            label="Sign in"
            loading={busy}
            disabled={!email || !password || (needsCode && code.replace(/\s/g, '').length < 6)}
            onPress={submit}
          />
          <Txt variant="small" style={{ textAlign: 'center' }}>
            Use your Betterway OS corporate email and password.
          </Txt>
        </View>

        <Pressable
          accessibilityRole="link"
          hitSlop={12}
          onPress={() => void Linking.openURL(`${getActiveApiBaseUrl()}/privacy`).catch(() => {})}
          style={{ alignSelf: 'center', paddingVertical: space.sm, marginBottom: insets.bottom }}
        >
          <Txt variant="small" color={t.textMuted} style={{ textDecorationLine: 'underline' }}>
            Privacy policy · Betterway Mortgage Broker L.L.C
          </Txt>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
