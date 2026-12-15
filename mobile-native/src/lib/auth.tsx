import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api, ApiError, hydratePreferredServerUrl, setAuthToken, setUnauthorizedHandler } from './api';
import { unregisterVoipToken } from './calls/native-ring';
import { unregisterDevicePushToken } from './notifications-engine';
import { secure } from './secure';
import { clearApiCache } from './use-api';
import type { Capabilities, SessionUser } from './types';

const K_TOKEN = 'bw.token';
const K_USER = 'bw.user';
const K_CAPS = 'bw.capabilities';
const K_CREDS = 'bw.creds'; // biometric-gated email+password, opt-in
const LOCK_AFTER_MS = 5 * 60 * 1000;
const K_CREDS_FLAG = 'bw.creds.flag'; // non-biometric marker so boot can check without a prompt

function safeJsonParse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: Status;
  user: SessionUser | null;
  capabilities: Capabilities | null;
  locked: boolean;
  biometricLabel: string | null; // "Face ID" / "Fingerprint" when available
  biometricEnabled: boolean;
  signIn: (email: string, password: string, rememberBiometric: boolean) => Promise<void>;
  signInWithBiometrics: () => Promise<boolean>;
  signOut: () => Promise<void>;
  unlock: () => Promise<void>;
  setBiometricEnabled: (on: boolean, password?: string) => Promise<void>;
  confirmWithBiometrics: (reason: string) => Promise<boolean>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

type MePayload = { authenticated: boolean; user: SessionUser | null; capabilities: Capabilities | null; token?: string };

/** The server hands out a fresh token once ours is 6 hours old; keep it so daily use never hits the 24h expiry. */
async function adoptRefreshedToken(me: MePayload): Promise<void> {
  if (!me.token) return;
  setAuthToken(me.token);
  await secure.set(K_TOKEN, me.token).catch(() => undefined);
}

async function biometricLabel(): Promise<string | null> {
  try {
    if (!(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) return null;
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'Face ID';
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'Fingerprint';
    return 'Biometrics';
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [locked, setLocked] = useState(false);
  const [bioLabel, setBioLabel] = useState<string | null>(null);
  const [bioEnabled, setBioEnabled] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  const clearSession = useCallback(async () => {
    setAuthToken(null);
    clearApiCache();
    await secure.del(K_TOKEN);
    await secure.del(K_USER);
    await secure.del(K_CAPS);
    setUser(null);
    setCapabilities(null);
    setLocked(false);
    setStatus('signedOut');
  }, []);

  const loginRequest = useCallback(async (email: string, password: string) => {
    const res = await api<{ user: SessionUser; token?: string }>('/auth/login', { body: { email, password } });
    if (!res.token) throw new ApiError('Server does not support the mobile app yet. Update Betterway OS.', 500);
    setAuthToken(res.token);
    await secure.set(K_TOKEN, res.token);
    const me = await api<{ user: SessionUser; capabilities: Capabilities }>('/auth/me');
    await secure.set(K_USER, JSON.stringify(me.user));
    if (me.capabilities) await secure.set(K_CAPS, JSON.stringify(me.capabilities)).catch(() => undefined);
    setUser(me.user);
    setCapabilities(me.capabilities);
    setLocked(false);
    setStatus('signedIn');
  }, []);

  const signInWithBiometrics = useCallback(async () => {
    try {
      const raw = await secure.get(K_CREDS, true); // OS shows Face ID / fingerprint prompt
      const parsed = safeJsonParse<{ email?: string; password?: string }>(raw);
      if (!parsed?.email || !parsed?.password) return false;
      await loginRequest(parsed.email, parsed.password);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Password changed on the web OS: forget the stale stored credentials.
        await secure.del(K_CREDS);
        await secure.del(K_CREDS_FLAG);
        setBioEnabled(false);
        throw new ApiError('Your password changed. Sign in again to re-enable quick sign-in.', 401);
      }
      if (err instanceof ApiError) throw err;
      return false; // user cancelled the biometric prompt
    }
  }, [loginRequest]);

  // Boot: restore session, fall back to biometric re-login when the 24h token expired.
  useEffect(() => {
    setUnauthorizedHandler(() => void clearSession());
    (async () => {
      await hydratePreferredServerUrl();
      const label = await biometricLabel();
      setBioLabel(label);
      const hasCreds = label ? (await secure.get(K_CREDS_FLAG)) === '1' : false;
      setBioEnabled(hasCreds);

      const token = await secure.get(K_TOKEN).catch(() => null);
      const cachedUser = safeJsonParse<SessionUser>(await secure.get(K_USER).catch(() => null));
      const cachedCaps = safeJsonParse<Capabilities>(await secure.get(K_CAPS).catch(() => null));
      if (token) {
        setAuthToken(token);
        try {
          const me = await api<MePayload>('/auth/me');
          if (me.authenticated && me.user) {
            await adoptRefreshedToken(me);
            await secure.set(K_USER, JSON.stringify(me.user)).catch(() => undefined);
            if (me.capabilities) await secure.set(K_CAPS, JSON.stringify(me.capabilities)).catch(() => undefined);
            setUser(me.user);
            setCapabilities(me.capabilities);
            if (hasCreds) setLocked(true);
            setStatus('signedIn');
            return;
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 0 && cachedUser) {
            // Offline: open with the cached profile & capabilities; screens show cached data and retry.
            setUser(cachedUser);
            setCapabilities(cachedCaps);
            if (hasCreds) setLocked(true);
            setStatus('signedIn');
            return;
          }
        }
        setAuthToken(null);
        await secure.del(K_TOKEN);
      }
      if (hasCreds) {
        try {
          if (await signInWithBiometrics()) return;
        } catch {
          /* fall through to sign-in screen */
        }
      }
      setStatus('signedOut');
    })();
    return () => setUnauthorizedHandler(null);
  }, [clearSession, signInWithBiometrics]);

  // Back in the foreground: re-check the session (role changes, password resets) and pick up a refreshed token.
  const lastMeCheck = useRef(0);
  useEffect(() => {
    if (status !== 'signedIn') return;
    const check = async () => {
      if (Date.now() - lastMeCheck.current < 5 * 60_000) return;
      lastMeCheck.current = Date.now();
      try {
        const me = await api<MePayload>('/auth/me');
        if (me.authenticated && me.user) {
          await adoptRefreshedToken(me);
          setUser(me.user);
          setCapabilities(me.capabilities);
          await secure.set(K_USER, JSON.stringify(me.user)).catch(() => undefined);
          if (me.capabilities) await secure.set(K_CAPS, JSON.stringify(me.capabilities)).catch(() => undefined);
        } else {
          await clearSession(); // signed out elsewhere (password changed, account switched off)
        }
      } catch {
        /* offline: keep going with what we have */
      }
    };
    lastMeCheck.current = Date.now();
    const timer = setInterval(() => void check(), 30 * 60_000);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void check();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [status, clearSession]);

  // Re-lock after 5 minutes in the background when biometrics are on.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') backgroundedAt.current = Date.now();
      if (next === 'active' && backgroundedAt.current && bioEnabled && status === 'signedIn') {
        if (Date.now() - backgroundedAt.current > LOCK_AFTER_MS) setLocked(true);
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, [bioEnabled, status]);

  const confirmWithBiometrics = useCallback(
    async (reason: string) => {
      if (!bioLabel) return true; // no biometrics on device: the in-app confirm dialog is the gate
      const res = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Cancel' });
      return res.success;
    },
    [bioLabel],
  );

  const setBiometricEnabled = useCallback(
    async (on: boolean, password?: string) => {
      if (!on) {
        await secure.del(K_CREDS);
        await secure.del(K_CREDS_FLAG);
        setBioEnabled(false);
        return;
      }
      if (!user || !password) throw new Error('Password required');
      await api('/auth/login', {
        body: { email: user.email, password },
        skipUnauthorizedHandler: true,
      }); // verify before storing without triggering global 401 sign-out on mistyped password
      await secure.set(K_CREDS, JSON.stringify({ email: user.email, password }), true);
      await secure.set(K_CREDS_FLAG, '1');
      setBioEnabled(true);
    },
    [user],
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      const me = await api<MePayload>('/auth/me');
      if (me.authenticated && me.user) {
        await adoptRefreshedToken(me);
        await secure.set(K_USER, JSON.stringify(me.user)).catch(() => undefined);
        if (me.capabilities) await secure.set(K_CAPS, JSON.stringify(me.capabilities)).catch(() => undefined);
        setUser(me.user);
        setCapabilities(me.capabilities);
      } else if (user) {
        const nextUser = { ...user, mustChangePassword: false };
        await secure.set(K_USER, JSON.stringify(nextUser)).catch(() => undefined);
        setUser(nextUser);
      }
      if (bioEnabled && user) {
        await secure.set(K_CREDS, JSON.stringify({ email: user.email, password: newPassword }), true).catch(() => undefined);
      }
    },
    [bioEnabled, user],
  );

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      capabilities,
      locked,
      biometricLabel: bioLabel,
      biometricEnabled: bioEnabled,
      signIn: async (email, password, rememberBiometric) => {
        await loginRequest(email.trim().toLowerCase(), password);
        if (rememberBiometric && bioLabel) {
          try {
            await secure.set(K_CREDS, JSON.stringify({ email: email.trim().toLowerCase(), password }), true);
            await secure.set(K_CREDS_FLAG, '1');
            setBioEnabled(true);
          } catch {
            /* user declined the biometric prompt; plain sign-in still succeeded */
          }
        }
      },
      signInWithBiometrics,
      signOut: async () => {
        // Detach this phone's notification and call-ring tokens while the session is still valid; once the
        // token is cleared these requests would be refused and the phone would keep getting this person's alerts.
        await Promise.allSettled([unregisterDevicePushToken(), unregisterVoipToken()]);
        await api('/auth/logout', { body: {} }).catch(() => {});
        // Explicit sign-out must also purge biometric-stored credentials so shared/reassigned devices cannot auto-relogin.
        await secure.del(K_CREDS).catch(() => {});
        await secure.del(K_CREDS_FLAG).catch(() => {});
        setBioEnabled(false);
        await clearSession();
      },
      unlock: async () => {
        const res = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Betterway' });
        if (res.success) setLocked(false);
      },
      setBiometricEnabled,
      confirmWithBiometrics,
      changePassword,
    }),
    [status, user, capabilities, locked, bioLabel, bioEnabled, loginRequest, signInWithBiometrics, clearSession, setBiometricEnabled, confirmWithBiometrics, changePassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

const SUPERVISOR_ROLES = new Set(['OWNER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN', 'SALES_MANAGER']);
export const isSupervisor = (u: SessionUser | null) => !!u && SUPERVISOR_ROLES.has(u.role);
