import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AUTH_EXPIRED_EVENT, apiGet, apiPost, markSignedIn, maySignedIn } from './api';
import { isLiveReload, useLiveReload } from './live';
import { ApiHttpError, extractErrorMessage } from './http-messages';
import { BwRole, BW_ROLE_PERMISSIONS, isOwnerBwUser, resolveBwRole } from '@shared/bw-staff-access';
import { canAccessPermission, type RbacPermRequirement } from '@shared/rbac-matrix';
import { registerAvailableStaffPortraitSlugs, registerUploadedStaffPhotos } from '../components/ui/staff-photo';
import { useUiCustomization, UiPreferences } from './uiCustomization';

export interface WebUser {
  id: string;
  email: string;
  name: string;
  role: string;
  bw_role?: string;
  role_name?: string;
  isOwner?: boolean;
  dbVerified?: boolean;
  phone?: string;
  designation?: string;
  title?: string;
  avatar_url?: string | null;
  active?: boolean | number;
  department?: string;
  desk?: string;
}

export interface WebEntityField {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'money' | 'date' | 'datetime' | 'select' | 'bool' | 'ref' | 'email' | 'phone' | 'file' | 'json' | string;
  required?: boolean;
  options?: Array<string | { value: string; label: string }>;
  refEntity?: string;
  /** The server's field definitions name the linked record type `ref`. */
  ref?: string;
  refLabel?: string;
  /** Value a new record starts with (e.g. Active ticked). */
  default?: unknown;
  listColumn?: boolean;
  /** Marked by the server as worth a column in the list. */
  list?: boolean;
  searchable?: boolean;
  readonly?: boolean;
  placeholder?: string;
  help?: string;
  section?: string;
}

export interface WebEntityDef {
  key: string;
  label: string;
  plural: string;
  description?: string;
  icon?: string;
  primaryField?: string;
  secondaryField?: string;
  statusField?: string;
  fields: WebEntityField[];
  /** Lines that belong to a record, such as the lines of an invoice. */
  children?: Array<{ key: string; label: string; entity: string; fk: string; columns: string[] }>;
  /** What this person may do here, as the server will decide it. */
  rights?: { create: boolean; edit: boolean; delete: boolean; export: boolean };
}

export interface PipelineStageDef {
  key: string;
  label: string;
  order: number;
  color?: string;
  description?: string;
}

export interface MetaContextValue {
  loading: boolean;
  authenticated: boolean;
  user: WebUser | null;
  bwRole: BwRole | null;
  isOwner: boolean;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  demo: boolean;
  sessionError: string | null;
  permissions: Record<string, boolean>;
  rbacPermissions: Record<string, boolean>;
  modules: string[];
  entities: Record<string, WebEntityDef>;
  /** Record types the server lets this person open; undefined until the server has sent the list. */
  openEntities: ReadonlySet<string> | undefined;
  pipelineStages: PipelineStageDef[];
  settings: Record<string, unknown>;
  /** Loads the account after the server has set the sign-in cookie. */
  completeSignIn: () => Promise<void>;
  logout: () => Promise<void>;
  refreshMeta: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
  hasPerm: (permKey: RbacPermRequirement | undefined) => boolean;
}

const sameOr =
  <T,>(next: T) =>
  (prev: T): T =>
    JSON.stringify(prev) === JSON.stringify(next) ? prev : next;

const MetaContext = createContext<MetaContextValue | null>(null);

export function MetaProvider({ children }: { children: React.ReactNode }) {
  const { hydrateFromServer } = useUiCustomization();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<WebUser | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [demo, setDemo] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [rbacPermissions, setRbacPermissions] = useState<Record<string, boolean>>({});
  const [modules, setModules] = useState<string[]>([]);
  const [entities, setEntities] = useState<Record<string, WebEntityDef>>({});
  const [pipelineStages, setPipelineStages] = useState<PipelineStageDef[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  const clearSessionState = useCallback(() => {
    setUser(null);
    setMustChangePassword(false);
    setTotpEnabled(false);
    setPermissions({});
    setRbacPermissions({});
    setModules([]);
    setEntities({});
    setPipelineStages([]);
  }, []);

  const refreshMeta = useCallback(async () => {
    const background = isLiveReload();
    const isSsoCallback =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sso') === 'google';

    if (!isSsoCallback && !maySignedIn()) {
      clearSessionState();
      setSessionError(null);
      setLoading(false);
      return;
    }

    try {
      setSessionError(null);
      const me = await apiGet<{
        ok: boolean;
        user: WebUser;
        rbacPermissions?: Record<string, boolean>;
        mustChangePassword?: boolean;
        totpEnabled?: boolean;
        uiPreferences?: Partial<UiPreferences>;
        settings?: Record<string, unknown>;
        demo?: boolean;
      }>('/api/auth/me');

      if (me?.user && typeof window !== 'undefined') {
        markSignedIn(true);
        if (isSsoCallback) {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('sso');
          window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        }
      }

      if (!me?.user) {
        markSignedIn(false);
        clearSessionState();
        setLoading(false);
        return;
      }

      const signedIn = me.user;
      setUser((prev) => prev ?? signedIn);
      if (me.rbacPermissions && typeof me.rbacPermissions === 'object') {
        setRbacPermissions(sameOr(me.rbacPermissions));
      }
      setMustChangePassword(Boolean(me.mustChangePassword));
      setTotpEnabled(Boolean(me.totpEnabled));
      setDemo(Boolean(me.demo));
      if (me.uiPreferences) {
        hydrateFromServer(me.uiPreferences);
      }
      // Nothing else opens until the temporary password is replaced.
      if (me.mustChangePassword) return;

      const meta = await apiGet<{
        ok: boolean;
        user?: WebUser;
        role?: string;
        bw_role?: string;
        isOwner?: boolean;
        permissions?: Record<string, boolean> | string[];
        rbacPermissions?: Record<string, boolean>;
        modules?: string[];
        entities?: Record<string, WebEntityDef>;
        pipelineStages?: PipelineStageDef[];
        settings?: Record<string, unknown>;
        staffPortraitSlugs?: string[];
        staffPhotos?: Record<string, string>;
      }>('/api/meta');

      if (meta) {
        if (Array.isArray(meta.staffPortraitSlugs)) {
          registerAvailableStaffPortraitSlugs(meta.staffPortraitSlugs);
        }
        registerUploadedStaffPhotos(meta.staffPhotos);
        setUser((prev) => sameOr<WebUser | null>({ ...(prev || {}), ...signedIn, ...(meta.user || {}) } as WebUser)(prev));
        if (meta.rbacPermissions && typeof meta.rbacPermissions === 'object') {
          setRbacPermissions(sameOr(meta.rbacPermissions));
        }
        if (Array.isArray(meta.permissions)) {
          const map: Record<string, boolean> = {};
          meta.permissions.forEach((p) => {
            map[p] = true;
          });
          setPermissions(sameOr(map));
        } else if (meta.permissions && typeof meta.permissions === 'object') {
          setPermissions(sameOr(meta.permissions));
        }
        // Keep the same objects when nothing changed, so a background refresh never resets a form being filled in.
        setModules(sameOr(Array.isArray(meta.modules) ? meta.modules : []));
        setEntities(sameOr(meta.entities && typeof meta.entities === 'object' ? meta.entities : {}));
        setPipelineStages(sameOr(Array.isArray(meta.pipelineStages) ? meta.pipelineStages : []));
        setSettings(sameOr(meta.settings || me.settings || {}));
      }
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 401) {
        markSignedIn(false);
        clearSessionState();
        setSessionError(null);
      } else if (!background) {
        setSessionError(extractErrorMessage(err, 'Betterway OS cannot be reached. Check your internet connection; you stay signed in.'));
      }
    } finally {
      setLoading(false);
    }
  }, [clearSessionState, hydrateFromServer]);

  useEffect(() => {
    refreshMeta();
  }, [refreshMeta]);
  // A changed role, department or company setting applies at once, without signing in again.
  useLiveReload(refreshMeta, ['users', 'settings']);

  useEffect(() => {
    const onExpired = () => {
      markSignedIn(false);
      clearSessionState();
      setLoading(false);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, [clearSessionState]);

  const completeSignIn = useCallback(async () => {
    markSignedIn(true);
    setLoading(true);
    await refreshMeta();
  }, [refreshMeta]);

  const logout = useCallback(async () => {
    try {
      await apiPost('/api/auth/logout', {});
    } catch {
      // ignore logout transport error
    }
    markSignedIn(false);
    clearSessionState();
    setSessionError(null);
  }, [clearSessionState]);

  const bwRole = useMemo<BwRole | null>(() => {
    if (!user) return null;
    return resolveBwRole(user);
  }, [user]);

  const isOwner = useMemo(() => {
    if (!user) return false;
    return isOwnerBwUser(user);
  }, [user]);

  const hasPermission = useCallback(
    (perm: string): boolean => {
      if (!user) return false;
      if (isOwner) return true;
      if (perm in rbacPermissions) return rbacPermissions[perm] === true;
      if (permissions['*'] || permissions[perm]) return true;
      if (bwRole) {
        const list = BW_ROLE_PERMISSIONS[bwRole] as unknown as string[] | undefined;
        if (Array.isArray(list) && (list.includes('*') || list.includes(perm))) return true;
      }
      return false;
    },
    [user, isOwner, rbacPermissions, permissions, bwRole],
  );

  const hasPerm = useCallback(
    (permKey: RbacPermRequirement | undefined): boolean => {
      if (!user) return false;
      return canAccessPermission(rbacPermissions, permKey, isOwner);
    },
    [user, rbacPermissions, isOwner],
  );

  const openEntities = useMemo(() => {
    const keys = Object.keys(entities);
    return keys.length > 0 ? new Set(keys) : undefined;
  }, [entities]);

  const value = useMemo<MetaContextValue>(
    () => ({
      loading,
      authenticated: Boolean(user),
      user,
      bwRole,
      isOwner,
      mustChangePassword,
      totpEnabled,
      demo,
      sessionError,
      permissions,
      rbacPermissions,
      modules,
      entities,
      openEntities,
      pipelineStages,
      settings,
      completeSignIn,
      logout,
      refreshMeta,
      hasPermission,
      hasPerm,
    }),
    [
      loading,
      user,
      bwRole,
      isOwner,
      mustChangePassword,
      totpEnabled,
      demo,
      sessionError,
      permissions,
      rbacPermissions,
      modules,
      entities,
      openEntities,
      pipelineStages,
      settings,
      completeSignIn,
      logout,
      refreshMeta,
      hasPermission,
      hasPerm,
    ],
  );

  return <MetaContext.Provider value={value}>{children}</MetaContext.Provider>;
}

export function useMeta(): MetaContextValue {
  const ctx = useContext(MetaContext);
  if (!ctx) {
    throw new Error('useMeta must be used inside MetaProvider');
  }
  return ctx;
}
