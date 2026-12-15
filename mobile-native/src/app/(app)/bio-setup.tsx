import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Field, success, Txt, warn } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

export default function BioSetup() {
  const t = useTheme();
  const { biometricLabel, setBiometricEnabled } = useAuth();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await setBiometricEnabled(true, pw);
      success();
      router.back();
    } catch (err) {
      warn();
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, gap: space.lg, paddingBottom: 60 }}
      keyboardShouldPersistTaps="handled">
      <Txt variant="title">Enable {biometricLabel}</Txt>
      <Txt tone="muted">Confirm your password once. It is stored in the device secure enclave and only released after {biometricLabel}.</Txt>
      <Field label="Password" value={pw} onChangeText={setPw} secureTextEntry autoFocus textContentType="password" error={error} onSubmitEditing={save} />
      <Button title="Enable" icon="faceid" loading={busy} disabled={!pw} onPress={save} />
    </KeyboardScroll>
  );
}
