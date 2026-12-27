import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { BwLive } from '../../modules/bw-live';
import { api, ApiError, getAuthToken, setAuthToken, setMustChangePasswordHandler, setUnauthorizedHandler } from './api';
import { getActiveApiBaseUrl } from './config';
import { startLive, stopLive } from './live';
import { unregisterPush } from './push';
import { secure } from './secure';
import type { Bootstrap } from './types';
import { clearApiCache } from './use-api';

const K_TOKEN = 'bw.inside.token';
const K_BIO = 'bw.inside.biometric';
const LOCK_AFTER_MS = 5 * 60 * 1000;

type Status = 'loading' | 'signedOut' | 'signedIn';

interface RawBootstrap {
  ok?: boolean;
  user?: {
    id: number;
    name: string;
    email: string;
    role?: string;
    role_name?: string;
    bw_role?: string;
    designation?: string;
    isOwner?: boolean;
  };
  isOwner?: boolean;
  isExternal?: boolean;
  demo?: boolean;
  rbacPermissions?: Record<string, boolean>;
  unreadNotifications?: number;
  openTasks?: number;
  threads?: unknown[];
  photos?: Record<string, string>;
  eibor?: { threeMonth?: number; sixMonth?: number; oneMonth?: number };
}

interface RawPbxWebrtc {
  ok?: boolean;
  configured?: boolean;
  extension?: {
    extension_no?: string;
    caller_id?: string;
    is_online?: number | boolean;
  } | null;
}

interface AuthState {
  status: Status;
  boot: Bootstrap | null;
  hasPerm: (permKey: string | string[]) => boolean;
  locked: boolean;
  mustChangePassword: boolean;
  biometricLabel: string | null;
  biometricEnabled: boolean;
  signIn: (email: string, password: string, totp?: string) => Promise<void>;
  signOut: () => Promise<void>;
  unlock: () => Promise<void>;
  refreshBoot: () => Promise<void>;
  /** The photo of a colleague by account number, or nothing when there is none. */
  photoOf: (userId: number | string | null | undefined) => string | null;
  setBiometricEnabled: (on: boolean) => Promise<void>;
  changePassword: (current: string, next: string) => Promise<void>;
  /** In the demo account: carry on as another person of the invented company. */
  becomeDemo: (seat: string) => Promise<void>;
  /** Changes when the pages must start again, because somebody else is using them. */
  session: number;
}

const Ctx = createContext<AuthState | null>(null);

async function detectBiometric(): Promise<string | null> {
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

function normalizeBootstrap(raw: RawBootstrap, pbx: RawPbxWebrtc | null): Bootstrap {
  const u = raw.user;
  const bwRole = String(u?.bw_role ?? u?.role_name ?? u?.role ?? 'ADVISOR').toUpperCase();
  const isOwner = Boolean(raw.isOwner || u?.isOwner || bwRole === 'OWNER');
  const rbac = raw.rbacPermissions && typeof raw.rbacPermissions === 'object' ? raw.rbacPermissions : undefined;
  const fallbackAdvisorDesk =
    isOwner ||
    bwRole === 'OFFICE_ADMIN' ||
    bwRole === 'ADVISOR' ||
    bwRole === 'TEAM_MANAGER' ||
    bwRole === 'OPERATIONS_MANAGER';
  const advisorDesk =
    isOwner ||
    (rbac
      ? rbac['mortgage.eligibility_run'] === true || rbac['crm.cold_calling_desk'] === true
      : fallbackAdvisorDesk);
  const advisorDeskSupervisor = isOwner || bwRole === 'TEAM_MANAGER' || bwRole === 'OPERATIONS_MANAGER';

  return {
    user: {
      id: Number(u?.id ?? 0),
      name: String(u?.name ?? 'Betterway Staff'),
      email: String(u?.email ?? ''),
      role: String(u?.designation || u?.role_name || u?.bw_role || 'Staff'),
      bw_role: bwRole,
      designation: u?.designation,
    },
    isOwner,
    isExternal: raw.isExternal === true,
    demo: raw.demo === true,
    rbacPermissions: rbac,
    permissions: {
      can_assign_leads: isOwner || Boolean(rbac?.['cases.crm_vault_assign']),
      can_create_leads: isOwner || Boolean(rbac ? rbac['crm.leads_create_edit'] : false),
      advisor_desk: advisorDesk,
      advisor_desk_supervisor: advisorDeskSupervisor,
    },
    line: {
      pbx_configured: Boolean(pbx?.configured),
      extension: pbx?.extension
        ? {
            number: String(pbx.extension.extension_no ?? ''),
            caller_id: String(pbx.extension.caller_id ?? ''),
            online: Boolean(pbx.extension.is_online),
          }
        : null,
      sms_enabled: true,
    },
    counts: {
      unread_notifications: Number(raw.unreadNotifications ?? 0),
      open_tasks: Number(raw.openTasks ?? 0),
      threads_count: Array.isArray(raw.threads) ? raw.threads.length : 0,
    },
    eibor: raw.eibor,
    photos: raw.photos ?? {},
    lead_statuses: ['In Vault', 'Assigned', 'Contacted', 'Qualified', 'Pre-Approval', 'Disbursed', 'Not Interested'],
    mortgage_purposes: ['Residential Purchase', 'Buyout / Refinance', 'Equity Release', 'Off-Plan Handover', 'Commercial Mortgage', 'Non-Resident Mortgage'],
    remark_outcomes: ['Called', 'Connected', 'No Answer', 'Callback Requested', 'Pre-Approval Qualified', 'Follow-Up', 'Note'],
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState(0);
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [locked, setLocked] = useState(false);
  const [mustChangePassword, setMustChange] = useState(false);
  const [bioLabel, setBioLabel] = useState<string | null>(null);
  const [bioEnabled, setBioEnabled] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  const clear = useCallback(async () => {
    stopLive();
    BwLive.resetScreenSecure();
    BwLive.stop();
    setAuthToken(null);
    clearApiCache();
    await secure.del(K_TOKEN);
    setBoot(null);
    setLocked(false);
    setMustChange(false);
    setStatus('signedOut');
  }, []);

  const loadBoot = useCallback(async () => {
    try {
      const [raw, pbx] = await Promise.all([
        api<RawBootstrap>('/api/inside/bootstrap'),
        api<RawPbxWebrtc>('/api/pbx/webrtc-key').catch(() => null),
      ]);
      if (!raw?.user?.id) throw new ApiError('Your session could not be verified.', 401);
      setBoot(normalizeBootstrap(raw, pbx));
      setMustChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && /temporary password|must change password/i.test(e.message)) {
        setMustChange(true);
        return;
      }
      throw e;
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void clear());
    setMustChangePasswordHandler(() => setMustChange(true));
    (async () => {
      setBioLabel(await detectBiometric());
      setBioEnabled((await secure.get(K_BIO)) === '1');
      const token = await secure.get(K_TOKEN).catch(() => null);
      if (!token) {
        setStatus('signedOut');
        return;
      }
      setAuthToken(token);
      try {
        await loadBoot();
        setStatus('signedIn');
        if ((await secure.get(K_BIO)) === '1') setLocked(true);
        startLive();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) await clear();
        else setStatus('signedIn');
      }
    })();
    return () => {
      setUnauthorizedHandler(null);
      setMustChangePasswordHandler(null);
    };
  }, [clear, loadBoot]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') backgroundedAt.current = Date.now();
      if (s === 'active' && backgroundedAt.current && bioEnabled && status === 'signedIn') {
        if (Date.now() - backgroundedAt.current > LOCK_AFTER_MS) setLocked(true);
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, [bioEnabled, status]);

  const signIn = useCallback(
    async (email: string, password: string, totp?: string) => {
      const code = totp?.replace(/\s/g, '');
      const res = await api<{ ok?: boolean; token?: string; needsTotp?: boolean; mustChangePassword?: boolean }>('/api/v1/auth/login', {
        body: { email: email.trim().toLowerCase(), password, ...(code ? { totp: code } : {}) },
      });
      if (res.needsTotp) {
        throw new ApiError('Enter the 6-digit two-step verification code from your authenticator app.', 401);
      }
      if (!res.token) throw new ApiError('Sign-in did not complete. Please try again.', 500);
      setAuthToken(res.token);
      await secure.set(K_TOKEN, res.token);
      if (res.mustChangePassword) setMustChange(true);
      await loadBoot();
      setStatus('signedIn');
      startLive();
    },
    [loadBoot],
  );

  const signOut = useCallback(async () => {
    await unregisterPush();
    try {
      await api('/api/v1/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* best effort */
    }
    await clear();
  }, [clear]);

  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock Betterway Inside',
      fallbackLabel: 'Use passcode',
    });
    if (r.success) setLocked(false);
  }, []);

  const setBiometricEnabled = useCallback(async (on: boolean) => {
    if (on) {
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on app lock' });
      if (!r.success) return;
      await secure.set(K_BIO, '1');
    } else {
      await secure.del(K_BIO);
    }
    setBioEnabled(on);
  }, []);

  const changePassword = useCallback(
    async (current: string, next: string) => {
      const res = await api<{ ok?: boolean; token?: string }>('/api/v1/auth/change-password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      });
      if (res?.token) {
        setAuthToken(res.token);
        await secure.set(K_TOKEN, res.token);
      }
      await loadBoot();
    },
    [loadBoot],
  );

  const becomeDemo = useCallback(
    async (seat: string) => {
      const before = getAuthToken();
      const res = await api<{ token?: string }>('/api/demo/become', { body: { seat } });
      if (!res.token) throw new ApiError('Please update the app and try again.', 500);
      setAuthToken(res.token);
      clearApiCache();
      try {
        await loadBoot();
      } catch (e) {
        setAuthToken(before);
        throw e;
      }
      await secure.set(K_TOKEN, res.token).catch(() => {});
      stopLive(); // the live line belongs to the person before
      startLive();
      setSession((n) => n + 1);
    },
    [loadBoot],
  );

  const photos = boot?.photos;
  const photoOf = useCallback<AuthState['photoOf']>(
    (userId) => {
      const address = userId ? photos?.[String(userId)] : undefined;
      return address ? (address.startsWith('/') ? `${getActiveApiBaseUrl()}${address}` : address) : null;
    },
    [photos],
  );

  const hasPerm = useCallback(
    (permKey: string | string[]): boolean => {
      if (!boot) return false;
      if (boot.isOwner) return true;
      const map = boot.rbacPermissions;
      if (!map) return true;
      if (Array.isArray(permKey)) {
        return permKey.some((k) => map[k] === true);
      }
      return map[permKey] === true;
    },
    [boot],
  );

  const value = useMemo<AuthState>(
    () => ({
      status,
      boot,
      hasPerm,
      locked,
      mustChangePassword,
      biometricLabel: bioLabel,
      biometricEnabled: bioEnabled,
      signIn,
      signOut,
      unlock,
      refreshBoot: loadBoot,
      photoOf,
      setBiometricEnabled,
      changePassword,
      becomeDemo,
      session,
    }),
    [status, boot, hasPerm, photoOf, locked, mustChangePassword, bioLabel, bioEnabled, signIn, signOut, unlock, loadBoot, setBiometricEnabled, changePassword, becomeDemo, session],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
