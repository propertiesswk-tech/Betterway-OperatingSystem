import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ScrollViewInstance, TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Button, Row, success, Txt, warn } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { COMPANY } from '@/lib/config';
import { radius, space, useTheme } from '@/lib/theme';

type AuthMode = 'signin' | 'request';

export default function SignIn() {
  const t = useTheme();
  const { signIn, signInWithBiometrics, biometricLabel, biometricEnabled } = useAuth();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Request seat form state (honest mailto handoff to Warda & Shabib — identical to web /login)
  const [reqName, setReqName] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [reqRole, setReqRole] = useState('Mortgage Advisor');

  // Keep the auth card in view above the keyboard while typing.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const cardY = useRef(0);
  const passwordRef = useRef<TextInputInstance>(null);
  const revealCard = () => {
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current - space.lg), animated: true }), 250);
  };

  const submit = async () => {
    if (!email.trim() || !password) {
      setError('Enter your work email and password.');
      warn();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password, remember);
      success();
    } catch (err) {
      setError((err as Error).message);
      warn();
    } finally {
      setBusy(false);
    }
  };

  const bio = async () => {
    setError(null);
    try {
      await signInWithBiometrics();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openSeatRequest = () => {
    if (!reqName.trim() || !reqEmail.trim()) {
      setError('Enter your full name and work email to request a seat.');
      warn();
      return;
    }
    setError(null);
    const subject = `Betterway OS Seat Request — ${reqName.trim()} (${reqRole})`;
    const body = [
      'Dear Warda Kapadia & Shabib Siraj,',
      '',
      'Please provision a Betterway Mortgages OS seat with the details below:',
      `Full Name: ${reqName.trim()}`,
      `Work Email: ${reqEmail.trim()}`,
      `Requested Role: ${reqRole}`,
    ].join('\n');
    const url = `mailto:warda@betterwaymortgages.com,shabib@betterwaymortgages.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    void Linking.openURL(url);
    success();
  };

  const isDark = t.scheme === 'dark';

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          keyboardDismissMode="interactive"
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: insets.top + 24, paddingBottom: insets.bottom + space.xl },
          ]}
          keyboardShouldPersistTaps="handled">
          {/* Clean Top Brand Header + Live UAE Pill */}
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Image
              source={
                isDark
                  ? require('@/../assets/brand/logo-on-dark.png')
                  : require('@/../assets/brand/logo-on-light.png')
              }
              style={styles.logo}
              contentFit="contain"
              accessibilityLabel="Betterway Mortgages"
            />
            <View
              style={[
                styles.livePill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.surfaceAlt,
                },
              ]}>
              <View style={[styles.liveDot, { backgroundColor: t.brand }]} />
              <Text style={[styles.livePillText, { color: t.text }]}>
                MortgageUAE
              </Text>
            </View>
          </Row>

          {/* Clean Light Editorial Headline */}
          <View style={{ marginTop: space.lg }}>
            <Txt variant="label" style={{ color: t.brand }}>
              Dubai Mortgage Advisory
            </Txt>
            <Txt variant="display" style={{ marginTop: 6, color: t.text }}>
              UAE mortgage desk,{'\n'}engineered for clarity.
            </Txt>
            <Txt variant="caption" tone="muted" style={{ marginTop: 6 }}>
              Unified tasks, 12-step pipeline, all-format uploads &amp; Owner governance.
            </Txt>
          </View>

          {/* Auth card */}
          <View
            onLayout={(e) => {
              cardY.current = e.nativeEvent.layout.y;
            }}
            style={[
              styles.card,
              {
                backgroundColor: t.surface,
                borderColor: t.border,
              },
            ]}>

            {/* Pill Mode Switcher */}
            <View
              style={[
                styles.switcher,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.surfaceAlt,
                },
              ]}>
              {(
                [
                  { id: 'signin', label: 'Staff Sign In' },
                  { id: 'request', label: 'Register / Seat' },
                ] as const
              ).map((tab) => {
                const active = mode === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      setMode(tab.id);
                      setError(null);
                    }}
                    style={[
                      styles.switchBtn,
                      active && { backgroundColor: t.primary },
                    ]}>
                    <Text
                      style={[
                        styles.switchText,
                        { color: active ? t.primaryText : t.textMuted },
                      ]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {mode === 'signin' ? (
              <View style={{ gap: space.md, marginTop: space.lg }}>
                <View>
                  <Txt variant="title">Welcome back</Txt>
                  <Txt variant="caption" tone="muted" style={{ marginTop: 2 }}>
                    Sign in with your Betterway work account.
                  </Txt>
                </View>

                <View style={[styles.inputWrap, { backgroundColor: t.surfaceAlt, borderColor: t.surfaceAlt }]}>
                  <Icon name="mail" size={17} color={t.textFaint} />
                  <TextInput
                    style={[styles.input, { color: t.text }]}
                    placeholder="name@betterwaymortgages.com"
                    placeholderTextColor={t.textFaint}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    textContentType="username"
                    value={email}
                    onChangeText={setEmail}
                    onFocus={revealCard}
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                  />
                </View>

                <View style={[styles.inputWrap, { backgroundColor: t.surfaceAlt, borderColor: t.surfaceAlt }]}>
                  <Icon name="lock" size={17} color={t.textFaint} />
                  <TextInput
                    ref={passwordRef}
                    onFocus={revealCard}
                    style={[styles.input, { color: t.text }]}
                    placeholder="Password"
                    placeholderTextColor={t.textFaint}
                    secureTextEntry={!showPw}
                    autoComplete="password"
                    textContentType="password"
                    value={password}
                    onChangeText={setPassword}
                    returnKeyType="go"
                    onSubmitEditing={submit}
                  />
                  <Pressable
                    onPress={() => setShowPw((v) => !v)}
                    hitSlop={10}
                    accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
                    <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} color={t.textMuted} />
                  </Pressable>
                </View>

                {biometricLabel ? (
                  <View style={styles.rememberRow}>
                    <Txt variant="caption" tone="muted" style={{ flex: 1 }}>
                      Quick sign-in with {biometricLabel}
                    </Txt>
                    <Switch value={remember} onValueChange={setRemember} trackColor={{ false: t.border, true: '#0e6954' }} thumbColor="#ffffff" />
                  </View>
                ) : null}

                {error ? (
                  <View style={[styles.error, { backgroundColor: `${t.danger}16`, borderColor: `${t.danger}38` }]} accessibilityLiveRegion="polite">
                    <Icon name="warning" size={15} color={t.danger} />
                    <Txt variant="caption" style={{ color: t.danger, flex: 1 }}>
                      {error}
                    </Txt>
                  </View>
                ) : null}

                <Button title="Open Betterway OS" icon="arrow" kind="primary" loading={busy} onPress={submit} />

                {biometricEnabled && biometricLabel ? (
                  <Button
                    title={`Sign in with ${biometricLabel}`}
                    icon="faceid"
                    kind="secondary"
                    onPress={bio}
                  />
                ) : null}

                {__DEV__ ? (
                <Button
                  title="Explore 16-Scenario Demo Account"
                  icon="globe"
                  kind="secondary"
                  onPress={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await signIn('demo@betterwaymortgages.com', 'BetterwayDemo@2026', false);
                      success();
                    } catch (err) {
                      setError((err as Error).message);
                      warn();
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
                ) : null}
              </View>
            ) : (
              <View style={{ gap: space.md, marginTop: space.lg }}>
                <View>
                  <Txt variant="title">Register for a staff seat</Txt>
                  <Txt variant="caption" tone="muted" style={{ marginTop: 2 }}>
                    Seats are provisioned directly by Warda Kapadia &amp; Shabib Siraj.
                  </Txt>
                </View>

                <View style={[styles.inputWrap, { backgroundColor: t.surfaceAlt, borderColor: t.surfaceAlt }]}>
                  <Icon name="me" size={17} color={t.textFaint} />
                  <TextInput
                    style={[styles.input, { color: t.text }]}
                    placeholder="Full Name *"
                    placeholderTextColor={t.textFaint}
                    value={reqName}
                    onChangeText={setReqName}
                    onFocus={revealCard}
                  />
                </View>

                <View style={[styles.inputWrap, { backgroundColor: t.surfaceAlt, borderColor: t.surfaceAlt }]}>
                  <Icon name="mail" size={17} color={t.textFaint} />
                  <TextInput
                    style={[styles.input, { color: t.text }]}
                    placeholder="Work Email (@betterwaymortgages.com) *"
                    placeholderTextColor={t.textFaint}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={reqEmail}
                    onChangeText={setReqEmail}
                    onFocus={revealCard}
                  />
                </View>

                <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                  {['Mortgage Advisor', 'Loan Coordinator', 'RERA Partner', 'Operations'].map((r) => {
                    const active = reqRole === r;
                    return (
                      <Pressable
                        key={r}
                        onPress={() => setReqRole(r)}
                        style={[
                          styles.rolePill,
                          {
                            backgroundColor: active ? t.primary : t.surfaceAlt,
                            borderColor: active ? t.primary : t.border,
                          },
                        ]}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: active ? t.primaryText : t.textMuted }}>{r}</Text>
                      </Pressable>
                    );
                  })}
                </Row>

                {error ? (
                  <View style={[styles.error, { backgroundColor: `${t.danger}16`, borderColor: `${t.danger}38` }]} accessibilityLiveRegion="polite">
                    <Icon name="warning" size={15} color={t.danger} />
                    <Txt variant="caption" style={{ color: t.danger, flex: 1 }}>
                      {error}
                    </Txt>
                  </View>
                ) : null}

                <Button title="Email Seat Request to Owners" icon="mail" kind="primary" onPress={openSeatRequest} />
              </View>
            )}
          </View>

          <View style={{ flex: 1, minHeight: 16 }} />

          <Pressable
            onPress={() =>
              Linking.openURL(
                `https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent('Hi, I need help signing in to the Betterway app.')}`,
              )
            }>
            <Txt variant="caption" tone="muted" style={{ textAlign: 'center', marginTop: space.lg }}>
              Trouble signing in? WhatsApp the office · {COMPANY.phone}
            </Txt>
          </Pressable>
          <Txt variant="caption" tone="faint" style={{ textAlign: 'center', marginTop: 4 }}>
            {COMPANY.legalName} · {COMPANY.licence}
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: space.xl },
  logo: { width: 170, height: 50 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#1b9474' },
  livePillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  card: {
    marginTop: space.lg,
    borderRadius: 20,
    padding: space.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  switcher: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    padding: 4,
    borderWidth: 1,
  },
  switchBtn: {
    flex: 1,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchText: { fontSize: 13, fontWeight: '700' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    borderWidth: 1.5,
  },
  input: { flex: 1, fontSize: 15, height: '100%' },
  rememberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 2 },
  error: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  rolePill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
});
