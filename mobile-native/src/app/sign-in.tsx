import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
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
import { SirenActionCapsule } from '@/components/siren-ui';
import { Button, Row, success, Txt, warn } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { COMPANY } from '@/lib/config';
import { fontFor, radius, space, useTheme } from '@/lib/theme';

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

  // Request seat form state (role-based governance handoff to Co-Owners / Managing Partners)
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
      'Dear Co-Owners / Managing Partners,',
      '',
      'Please provision a Betterway Mortgages OS seat with the details below:',
      `Full Name: ${reqName.trim()}`,
      `Work Email: ${reqEmail.trim()}`,
      `Requested Role: ${reqRole}`,
    ].join('\n');
    const url = `mailto:${COMPANY.supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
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
            { paddingTop: insets.top + 20, paddingBottom: insets.bottom + space.xl },
          ]}
          keyboardShouldPersistTaps="handled">
          {/* Frosted Emerald-Mist Top Banner */}
          <LinearGradient
            colors={['#DFEFEA', '#EDF5F2', '#F7F6F1']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroBanner}>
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
              <View style={styles.livePill}>
                <View style={[styles.liveDot, { backgroundColor: '#0E6954' }]} />
                <Text style={styles.livePillText}>MortgageUAE</Text>
              </View>
            </Row>

            <View style={{ marginTop: space.md }}>
              <Txt variant="label" style={{ color: '#0E6954' }}>
                Dubai Mortgage Advisory
              </Txt>
              <Txt variant="display" style={{ marginTop: 4, color: t.text, fontSize: 30, lineHeight: 36 }}>
                UAE mortgage desk,{'\n'}engineered for clarity.
              </Txt>
              <Txt variant="caption" tone="muted" style={{ marginTop: 6 }}>
                Unified tasks, 12-step CBUAE pipeline, document studio &amp; Co-Owner governance.
              </Txt>
            </View>
          </LinearGradient>

          {/* Elevated Tactile Auth Card */}
          <View
            onLayout={(e) => {
              cardY.current = e.nativeEvent.layout.y;
            }}
            style={styles.card}>
            {/* Frosted Pill Mode Switcher */}
            <View style={styles.switcher}>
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
                    style={{ flex: 1 }}>
                    {active ? (
                      <LinearGradient
                        colors={['#1BA37E', '#0E6954']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.switchBtnActive}>
                        <Text style={[styles.switchText, { color: '#FFFFFF' }]}>{tab.label}</Text>
                      </LinearGradient>
                    ) : (
                      <View style={styles.switchBtn}>
                        <Text style={[styles.switchText, { color: t.textMuted }]}>{tab.label}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>

            {mode === 'signin' ? (
              <View style={{ gap: space.md, marginTop: space.lg }}>
                <View>
                  <Txt variant="title">Welcome back</Txt>
                  <Txt variant="caption" tone="muted" style={{ marginTop: 2 }}>
                    Sign in with your `@betterwaymortgages.ae` work account.
                  </Txt>
                </View>

                <View style={styles.inputWrap}>
                  <Icon name="mail" size={17} color="#5F6B66" />
                  <TextInput
                    style={[styles.input, { color: t.text }]}
                    placeholder="name@betterwaymortgages.ae"
                    placeholderTextColor="#7A8682"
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

                <View style={styles.inputWrap}>
                  <Icon name="lock" size={17} color="#5F6B66" />
                  <TextInput
                    ref={passwordRef}
                    onFocus={revealCard}
                    style={[styles.input, { color: t.text }]}
                    placeholder="Password"
                    placeholderTextColor="#7A8682"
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
                    <Switch
                      value={remember}
                      onValueChange={setRemember}
                      trackColor={{ false: t.border, true: '#0E6954' }}
                      thumbColor="#ffffff"
                    />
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

                <SirenActionCapsule label="Open Betterway OS" icon="arrow" loading={busy} onPress={submit} />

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
                        await signIn('demo@betterwaymortgages.ae', 'BetterwayDemo@2026', false);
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
                    Seats are provisioned directly by Co-Owners / Managing Partners.
                  </Txt>
                </View>

                <View style={styles.inputWrap}>
                  <Icon name="me" size={17} color="#5F6B66" />
                  <TextInput
                    style={[styles.input, { color: t.text }]}
                    placeholder="Full Name *"
                    placeholderTextColor="#7A8682"
                    value={reqName}
                    onChangeText={setReqName}
                    onFocus={revealCard}
                  />
                </View>

                <View style={styles.inputWrap}>
                  <Icon name="mail" size={17} color="#5F6B66" />
                  <TextInput
                    style={[styles.input, { color: t.text }]}
                    placeholder="Work Email (@betterwaymortgages.ae) *"
                    placeholderTextColor="#7A8682"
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
                            backgroundColor: active ? '#0E6954' : '#F2F6F4',
                            borderColor: active ? '#0E6954' : '#DCE6E2',
                          },
                        ]}>
                        <Text style={{ fontFamily: fontFor(600), fontSize: 12, color: active ? '#FFFFFF' : '#334155' }}>
                          {r}
                        </Text>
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

                <SirenActionCapsule label="Email Seat Request" icon="mail" onPress={openSeatRequest} />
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
  heroBanner: {
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    padding: 18,
    shadowColor: '#0E6954',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  logo: { width: 166, height: 46 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCEAE4',
  },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  livePillText: { fontFamily: fontFor(700), fontSize: 11, color: '#070E1A', letterSpacing: 0.3 },
  card: {
    marginTop: space.lg,
    borderRadius: 26,
    padding: space.xl,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5EAE7',
    overflow: 'hidden',
    shadowColor: '#070E1A',
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  switcher: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    padding: 4,
    backgroundColor: '#EEF3F1',
    gap: 4,
  },
  switchBtn: {
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBtnActive: {
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E6954',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  switchText: { fontFamily: fontFor(700), fontSize: 13 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    borderRadius: 16,
    paddingHorizontal: space.lg,
    backgroundColor: '#F6F9F8',
    borderWidth: 1,
    borderColor: '#E2EBE7',
  },
  input: { flex: 1, fontFamily: fontFor(500), fontSize: 15, height: '100%' },
  rememberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 2 },
  error: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    padding: space.md,
    borderRadius: 14,
    borderWidth: 1,
  },
  rolePill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
});
