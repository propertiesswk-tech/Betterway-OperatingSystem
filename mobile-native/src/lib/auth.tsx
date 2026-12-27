import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api, ApiError, getAuthToken, hydratePreferredServerUrl, setAuthToken, setUnauthorizedHandler } from './api';
import { unregisterVoipToken } from './calls/native-ring';
import { onLive, stopLive } from './live';
import { unregisterDevicePushToken } from './notifications-engine';
import { secure } from './secure';
import type { Capabilities, SessionUser } from './types';
import { clearApiCache } from './use-api';

const K_TOKEN = 'bw.token';
const K_USER = 'bw.user';
const K_CAPS = 'bw.capabilities';
const K_RBAC = 'bw.rbac';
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
  rbacPermissions: Record<string, boolean> | null;
  hasPerm: (permKey: string | string[]) => boolean;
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
  /** In the demo account: carry on as another person of the invented company. */
  becomeDemo: (seat: string) => Promise<void>;
  /** Changes when the pages must start again, because somebody else is using them. */
  session: number;
}

const AuthContext = createContext<AuthState | null>(null);

interface RawServerUser {
  id?: string | number;
  empCode?: string;
  emp_code?: string;
  name?: string;
  full_name?: string;
  email?: string;
  phone?: string;
  role?: string;
  bw_role?: string;
  role_name?: string;
  designation?: string;
  department?: string;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  portraitUrl?: string | null;
  initials?: string;
  isOwner?: boolean;
  mustChangePassword?: boolean;
  must_change_password?: boolean | number;
}

type MePayload = {
  ok?: boolean;
  authenticated?: boolean;
  user?: RawServerUser | null;
  capabilities?: Capabilities | null;
  rbacPermissions?: Record<string, boolean> | null;
  mustChangePassword?: boolean;
  token?: string;
  demo?: boolean;
};

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BW';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

/** Normalizes Betterway OS v5 Fastify `/api/v1/auth/me` & `/api/v1/auth/login` user payloads. */
function normalizeSessionUser(raw: RawServerUser & { demo?: boolean }, me?: { mustChangePassword?: boolean; demo?: boolean }): SessionUser {
  const role = String(raw.role || raw.bw_role || raw.role_name || 'ADVISOR').trim().toUpperCase();
  const isOwner = Boolean(raw.isOwner || role === 'OWNER');
  const name = String(raw.name || raw.full_name || raw.email || 'Betterway Staff').trim();
  const avatar = raw.avatarUrl ?? raw.avatar_url ?? null;
  return {
    id: String(raw.id ?? ''),
    empCode: String(raw.empCode ?? raw.emp_code ?? ''),
    name,
    email: String(raw.email ?? '').trim().toLowerCase(),
    phone: String(raw.phone ?? ''),
    role,
    designation: String(raw.designation ?? ''),
    department: String(raw.department ?? ''),
    avatarUrl: avatar,
    portraitUrl: raw.portraitUrl ?? avatar,
    initials: raw.initials || computeInitials(name),
    isOwner,
    mustChangePassword: Boolean(me?.mustChangePassword ?? raw.mustChangePassword ?? raw.must_change_password),
    demo: Boolean(me?.demo ?? raw.demo),
  };
}

function resolveCapabilities(user: SessionUser, rawCaps?: Capabilities | null): Capabilities {
  if (rawCaps) return rawCaps;
  const leadership =
    user.isOwner ||
    user.role === 'OFFICE_ADMIN' ||
    user.role === 'TEAM_MANAGER' ||
    user.role === 'OPERATIONS_MANAGER';
  return {
    pipelineScope: leadership ? 'ALL' : 'OWN',
    canViewFieldGpsAll: leadership,
  };
}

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
  const [session, setSession] = useState(0);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [rbacPermissions, setRbacPermissions] = useState<Record<string, boolean> | null>(null);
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
    await secure.del(K_RBAC);
    setUser(null);
    setCapabilities(null);
    setRbacPermissions(null);
    setLocked(false);
    setStatus('signedOut');
  }, []);

  const applyMePayload = useCallback(async (me: MePayload): Promise<boolean> => {
    if (!(me.ok || me.authenticated) || !me.user) return false;
    await adoptRefreshedToken(me);
    const normalized = normalizeSessionUser(me.user, me);
    const caps = resolveCapabilities(normalized, me.capabilities);
    const rbac =
      me.rbacPermissions && typeof me.rbacPermissions === 'object' ? me.rbacPermissions : null;
    await secure.set(K_USER, JSON.stringify(normalized)).catch(() => undefined);
    await secure.set(K_CAPS, JSON.stringify(caps)).catch(() => undefined);
    if (rbac) {
      await secure.set(K_RBAC, JSON.stringify(rbac)).catch(() => undefined);
    }
    setUser(normalized);
    setCapabilities(caps);
    setRbacPermissions(rbac);
    return true;
  }, []);

  const loginRequest = useCallback(
    async (email: string, password: string) => {
      const res = await api<MePayload & { token?: string }>('/auth/login', { body: { email, password } });
      if (!res.token) throw new ApiError('Please update the app and sign in again.', 500);
      setAuthToken(res.token);
      await secure.set(K_TOKEN, res.token);
      const me = await api<MePayload>('/auth/me');
      const ok = await applyMePayload(me);
      if (!ok && res.user) {
        await applyMePayload({ ok: true, user: res.user, mustChangePassword: res.mustChangePassword });
      }
      setLocked(false);
      setStatus('signedIn');
    },
    [applyMePayload],
  );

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
      const cachedRaw = safeJsonParse<RawServerUser>(await secure.get(K_USER).catch(() => null));
      const cachedUser = cachedRaw ? normalizeSessionUser(cachedRaw) : null;
      const cachedCaps = safeJsonParse<Capabilities>(await secure.get(K_CAPS).catch(() => null));
      const cachedRbac = safeJsonParse<Record<string, boolean>>(await secure.get(K_RBAC).catch(() => null));
      if (token) {
        setAuthToken(token);
        try {
          const me = await api<MePayload>('/auth/me');
          if (await applyMePayload(me)) {
            if (hasCreds) setLocked(true);
            setStatus('signedIn');
            return;
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 0 && cachedUser) {
            // Offline: open with the cached profile & capabilities; screens show cached data and retry.
            setUser(cachedUser);
            setCapabilities(resolveCapabilities(cachedUser, cachedCaps));
            setRbacPermissions(cachedRbac);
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
  }, [applyMePayload, clearSession, signInWithBiometrics]);

  // Back in the foreground: re-check the session (role changes, password resets) and pick up a refreshed token.
  const lastMeCheck = useRef(0);
  useEffect(() => {
    if (status !== 'signedIn') return;
    const check = async (minGapMs = 5 * 60_000) => {
      if (Date.now() - lastMeCheck.current < minGapMs) return;
      lastMeCheck.current = Date.now();
      try {
        const me = await api<MePayload>('/auth/me');
        if (!(await applyMePayload(me))) {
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
    // A role changed or an account was switched off: this person's desks and buttons follow at once.
    const offLive = onLive((e) => {
      if (e.event === 'data' && e.areas?.split(',').some((a) => a === 'users' || a === '*')) void check(2_000);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      offLive();
    };
  }, [status, applyMePayload, clearSession]);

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
      const res = await api<{ ok?: boolean; token?: string }>('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      // Backend revokes prior sessions immediately on password change — adopt the fresh token BEFORE calling /auth/me.
      if (res?.token) {
        setAuthToken(res.token);
        await secure.set(K_TOKEN, res.token).catch(() => undefined);
      }
      const me = await api<MePayload>('/auth/me');
      const applied = await applyMePayload(me);
      if (!applied && user) {
        const nextUser = { ...user, mustChangePassword: false };
        await secure.set(K_USER, JSON.stringify(nextUser)).catch(() => undefined);
        setUser(nextUser);
      }
      if (bioEnabled && user) {
        await secure.set(K_CREDS, JSON.stringify({ email: user.email, password: newPassword }), true).catch(() => undefined);
      }
    },
    [applyMePayload, bioEnabled, user],
  );

  const becomeDemo = useCallback(
    async (seat: string) => {
      const before = getAuthToken();
      const res = await api<{ token?: string }>('/api/demo/become', { body: { seat } });
      if (!res.token) throw new ApiError('Please update the app and try again.', 500);
      setAuthToken(res.token);
      let me: MePayload;
      try {
        me = await api<MePayload>('/auth/me');
      } catch (err) {
        setAuthToken(before);
        throw err;
      }
      stopLive(); // the live line belongs to the person before
      clearApiCache();
      await secure.set(K_TOKEN, res.token).catch(() => undefined);
      await applyMePayload(me);
      setSession((n) => n + 1);
    },
    [applyMePayload],
  );

  const hasPerm = useCallback(
    (permKey: string | string[]): boolean => {
      if (!user) return false;
      if (user.isOwner) return true;
      if (!rbacPermissions) return true;
      if (Array.isArray(permKey)) {
        return permKey.some((k) => rbacPermissions[k] === true);
      }
      return rbacPermissions[permKey] === true;
    },
    [user, rbacPermissions],
  );

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      capabilities,
      rbacPermissions,
      hasPerm,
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
        await Promise.allSettled([unregisterDevicePushToken(), unregisterVoipToken()]);
        await api('/auth/logout', { body: {} }).catch(() => {});
        await secure.del(K_CREDS).catch(() => {});
        await secure.del(K_CREDS_FLAG).catch(() => {});
        setBioEnabled(false);
        await clearSession();
      },
      unlock: async () => {
        const res = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Betterway OS' });
        if (res.success) setLocked(false);
      },
      setBiometricEnabled,
      confirmWithBiometrics,
      changePassword,
      becomeDemo,
      session,
    }),
    [
      status,
      user,
      capabilities,
      rbacPermissions,
      hasPerm,
      locked,
      bioLabel,
      bioEnabled,
      loginRequest,
      signInWithBiometrics,
      clearSession,
      setBiometricEnabled,
      confirmWithBiometrics,
      changePassword,
      becomeDemo,
      session,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

const SUPERVISOR_ROLES = new Set(['OWNER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN', 'SALES_MANAGER']);
export const isSupervisor = (u: SessionUser | null) => !!u && (u.isOwner || SUPERVISOR_ROLES.has(String(u.role).toUpperCase()));
