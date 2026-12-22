import { ApiErrorPayload, ApiHttpError, friendlyStatusMessage } from './http-messages';
import { readNativeToken, syncNativeToken } from './mobileBridge';

const TOKEN_KEY = 'bwos_token';
const DEVICE_KEY = 'bwos_device_id';
export const AUTH_EXPIRED_EVENT = 'bwos:auth-expired';

export function getToken(): string | null {
  try {
    const stored = localStorage.getItem(TOKEN_KEY);
    if (stored) return stored;
    const native = readNativeToken();
    if (native) {
      localStorage.setItem(TOKEN_KEY, native);
      return native;
    }
    return null;
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
  syncNativeToken(token);
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
  syncNativeToken(null);
}

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `bw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'bw-web-session';
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  json?: unknown;
  body?: BodyInit | null;
  skipAuth?: boolean;
  timeoutMs?: number;
}

export async function api<T = unknown>(path: string, opts: ApiRequestOptions = {}): Promise<T> {
  const { json, body, skipAuth, timeoutMs = 45000, headers: customHeaders, ...rest } = opts;

  const headers = new Headers(customHeaders || {});
  headers.set('X-BW-Client', 'web');
  headers.set('X-BW-Device', getDeviceId());

  if (!skipAuth) {
    const token = getToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let finalBody: BodyInit | null | undefined = body;
  if (json !== undefined) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    finalBody = JSON.stringify(json);
  }

  const controller = new AbortController();
  const timer = timeoutMs > 0 ? window.setTimeout(() => controller.abort(), timeoutMs) : undefined;
  const signal = opts.signal || controller.signal;

  try {
    const res = await fetch(path, {
      ...rest,
      headers,
      body: finalBody,
      credentials: 'include',
      signal,
    });

    const contentType = res.headers.get('content-type') || '';
    let data: unknown = null;
    if (contentType.includes('application/json')) {
      data = await res.json().catch(() => null);
    } else {
      const txt = await res.text().catch(() => '');
      try {
        data = txt ? JSON.parse(txt) : null;
      } catch {
        data = txt ? { message: txt } : null;
      }
    }

    if (!res.ok) {
      const payload = (data && typeof data === 'object' ? data : {}) as ApiErrorPayload;
      const msg =
        (typeof payload.error === 'string' && payload.error.trim()) ||
        (typeof payload.message === 'string' && payload.message.trim()) ||
        friendlyStatusMessage(res.status);

      if (res.status === 401 && !skipAuth && !path.startsWith('/api/auth/login') && !path.startsWith('/api/v1/portal') && !path.startsWith('/api/v1/partner-portal')) {
        window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { path, message: msg } }));
      }

      throw new ApiHttpError(res.status, msg, payload);
    }

    return data as T;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export function apiGet<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<T> {
  return api<T>(path, { ...opts, method: 'GET' });
}

export function apiPost<T = unknown>(path: string, json?: unknown, opts?: ApiRequestOptions): Promise<T> {
  return api<T>(path, { ...opts, method: 'POST', json });
}

export function apiPut<T = unknown>(path: string, json?: unknown, opts?: ApiRequestOptions): Promise<T> {
  return api<T>(path, { ...opts, method: 'PUT', json });
}

export function apiPatch<T = unknown>(path: string, json?: unknown, opts?: ApiRequestOptions): Promise<T> {
  return api<T>(path, { ...opts, method: 'PATCH', json });
}

export function apiDelete<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<T> {
  return api<T>(path, { ...opts, method: 'DELETE' });
}

/** Files over this go up in pieces (lib/upload.ts); smaller ones in one request. */
export const ONE_REQUEST_BYTES = 8 * 1024 * 1024;

/** Longest wait for one upload: a large scan on a slow mobile connection can take minutes, not 45 seconds. */
export const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Sends one file as multipart form data. The fields go before the file: some routes (record files)
 * check which record the file is for before reading it, and every route reads fields in either order.
 */
export async function uploadFile<T = unknown>(
  path: string,
  file: File,
  extraFields?: Record<string, string>,
  fieldName = 'file',
): Promise<T> {
  const fd = new FormData();
  if (extraFields) {
    for (const [k, v] of Object.entries(extraFields)) {
      fd.append(k, v);
    }
  }
  fd.append(fieldName, file, file.name);
  return api<T>(path, { method: 'POST', body: fd, timeoutMs: UPLOAD_TIMEOUT_MS });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export async function downloadAuthFile(path: string, filename: string): Promise<void> {
  const headers = new Headers({
    'X-BW-Client': 'web',
    'X-BW-Device': getDeviceId(),
  });
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(path, { method: 'GET', headers, credentials: 'include' });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({} as ApiErrorPayload));
    throw new ApiHttpError(res.status, payload.error || friendlyStatusMessage(res.status), payload);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

/** Bytes of a signed-in file (e.g. a PDF to open in the editor). */
export async function fetchAuthBytes(path: string): Promise<ArrayBuffer> {
  const headers = new Headers({ 'X-BW-Client': 'web', 'X-BW-Device': getDeviceId() });
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(path, { method: 'GET', headers, credentials: 'include' });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({} as ApiErrorPayload));
    throw new ApiHttpError(res.status, payload.error || friendlyStatusMessage(res.status), payload);
  }
  return res.arrayBuffer();
}

export async function downloadAuthPostFile(path: string, body: unknown, filename: string): Promise<void> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'X-BW-Client': 'web',
    'X-BW-Device': getDeviceId(),
  });
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    credentials: 'include',
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({} as ApiErrorPayload));
    throw new ApiHttpError(res.status, payload.error || friendlyStatusMessage(res.status), payload);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}
