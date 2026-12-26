import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import {
  getActiveApiBaseUrl,
  getApiBaseUrlCandidates,
  isTrustedApiBaseUrl,
  normalizeApiBaseUrl,
  setActiveApiBaseUrl,
} from './config';
import { secure } from './secure';

const K_API_BASE_URL = 'bw.apiBaseUrl';

/** The build this install runs (Android versionCode). The server compares it with the latest release. */
export function getAppBuildNumber(): number {
  const cfg = Constants.expoConfig;
  const raw = cfg?.android?.versionCode;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Headers every request to the Betterway OS server carries: native client, app build and version. */
export function nativeClientHeaders(): Record<string, string> {
  const build = getAppBuildNumber();
  return {
    'X-BW-Client': 'native',
    'X-BW-App-Build': String(build),
    'X-BW-App-Version': String(Constants.expoConfig?.version ?? ''),
    'X-BW-App-Platform': 'android',
    // Which native parts this app has: with the same ones as the newest app file, no install is needed.
    ...(Updates.isEnabled && Updates.runtimeVersion ? { 'X-BW-App-Runtime': Updates.runtimeVersion } : {}),
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** What the app has to do about it, when the server says so: 'photo' = take a new one. */
    readonly reason?: string,
  ) {
    super(message);
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export const getAuthToken = () => authToken;

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function hydratePreferredServerUrl(): Promise<string> {
  try {
    const saved = await secure.get(K_API_BASE_URL);
    const clean = normalizeApiBaseUrl(saved);
    if (clean && isTrustedApiBaseUrl(clean)) return setActiveApiBaseUrl(clean);
    if (saved) await secure.del(K_API_BASE_URL); // drop a stale or untrusted saved server
  } catch {
    /* ignore storage errors */
  }
  return getActiveApiBaseUrl();
}

const REQUEST_TIMEOUT_MS = 14_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  parentSignal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

// Server texts that are technical placeholders rather than a helpful plain-English explanation.
const GENERIC_SERVER_TEXT =
  /^(unexpected server error|internal server error|not found|bad request|bad gateway|service unavailable|gateway timeout|request failed|forbidden|unauthorized|rate limit exceeded.*)$/i;

/** Plain-language sentence for a failed request: keeps specific server messages, replaces generic codes. */
export function httpErrorText(status: number, serverText?: unknown): string {
  const raw = typeof serverText === 'string' ? serverText.trim() : '';
  if (raw && !GENERIC_SERVER_TEXT.test(raw)) return raw;
  if (status === 400) return 'Some details are missing or not valid. Please check and try again.';
  if (status === 401) return 'Your session has ended. Please sign in again.';
  if (status === 403) return 'You do not have access to this section. Contact your administrator if you need it.';
  if (status === 404) return 'This record no longer exists or was moved. Pull down to refresh.';
  if (status === 409) return 'This record was just updated by someone else. Refresh and try again.';
  if (status === 413) return 'This file is too large. Please choose a smaller file.';
  if (status === 429) return 'Too many requests in a short time. Wait a minute, then try again.';
  if (status === 408 || status === 504) return 'This is taking too long. Please try again.';
  if (status === 502 || status === 503) return 'Betterway OS is updating or briefly unavailable. Try again in a minute.';
  if (status >= 500) return 'Something went wrong on our side. Please try again in a moment.';
  return 'Something went wrong. Please try again.';
}

export async function pingServerUrl(
  rawUrl?: string,
): Promise<{ ok: boolean; url: string; latencyMs: number; detail: string }> {
  const parsed = normalizeApiBaseUrl(rawUrl);
  const target = parsed && isTrustedApiBaseUrl(parsed) ? parsed : getActiveApiBaseUrl();
  const started = Date.now();
  try {
    const res = await fetchWithTimeout(
      `${target}/api/health`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', ...nativeClientHeaders() },
      },
      undefined,
      8000,
    );
    const latencyMs = Date.now() - started;
    if (res.ok || res.status === 401) {
      return { ok: true, url: target, latencyMs, detail: `Connected (${latencyMs}ms)` };
    }
    return { ok: false, url: target, latencyMs, detail: httpErrorText(res.status) };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const isTimeout = (err as Error)?.name === 'AbortError';
    return {
      ok: false,
      url: target,
      latencyMs,
      detail: isTimeout ? 'No answer. Check your internet connection' : 'Host unreachable or no internet',
    };
  }
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal; skipUnauthorizedHandler?: boolean } = {},
): Promise<T> {
  const candidates = getApiBaseUrlCandidates();
  const reqInit: RequestInit = {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      Accept: 'application/json',
      ...nativeClientHeaders(),
      ...init.headers,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  };

  let res: Response | null = null;
  let sawTimeout = false;

  for (let i = 0; i < candidates.length; i += 1) {
    const base = candidates[i]!;
    try {
      const attempt = await fetchWithTimeout(
        // Full '/api/...' paths reach shared Betterway OS routes (Advisor Desk, Academy); short paths go to /api/v1.
        `${base}${path.startsWith('/api/') ? path : `/api/v1${path}`}`,
        reqInit,
        init.signal,
        i === 0 ? REQUEST_TIMEOUT_MS : 10_000,
      );
      if (attempt.status >= 502 && attempt.status <= 526 && i < candidates.length - 1) {
        continue;
      }
      res = attempt;
      if (base !== getActiveApiBaseUrl()) {
        setActiveApiBaseUrl(base);
      }
      break;
    } catch (err) {
      if (init.signal?.aborted) throw err;
      if ((err as Error)?.name === 'AbortError') sawTimeout = true;
    }
  }

  if (!res) {
    const hostLabel = getActiveApiBaseUrl().replace(/^https?:\/\//, '');
    if (sawTimeout) {
      throw new ApiError(`Request timed out reaching ${hostLabel}. Check your connection and try again.`, 0);
    }
    throw new ApiError(`No connection to ${hostLabel}. Check your internet and try again.`, 0);
  }

  const data = (await res.json().catch(() => ({}))) as T & { error?: string; reason?: string };
  if (!res.ok) {
    if (res.status === 401 && authToken && !init.skipUnauthorizedHandler) onUnauthorized?.();
    throw new ApiError(httpErrorText(res.status, data?.error), res.status, data?.reason);
  }
  return data;
}

export interface PickedMobileFile {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
  /** Web File object returned by expo-document-picker on web builds. */
  file?: File;
}

export interface UploadedAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  scope?: string;
  entityId?: string;
  downloadUrl?: string | null;
  dataUrl?: string | null;
  uploadedAt?: string;
}

/** A file picked on the phone (document picker, camera or photo library). */
function appendPickedFile(form: FormData, f: PickedMobileFile) {
  if (Platform.OS === 'web' && f.file) {
    form.append('file', f.file, f.name);
  } else {
    form.append('file', {
      uri: f.uri,
      name: f.name || 'attachment',
      type: f.mimeType || 'application/octet-stream',
    } as unknown as Blob);
  }
}

/** POST one multipart form to the API with the session, trying the trusted servers in turn. */
async function postMultipart<T>(path: string, form: FormData, timeoutMs = 60_000): Promise<T> {
  const candidates = getApiBaseUrlCandidates();
  let res: Response | null = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const base = candidates[i]!;
    try {
      const attempt = await fetchWithTimeout(
        `${base}${path}`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            ...nativeClientHeaders(),
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: form,
        },
        undefined,
        timeoutMs,
      );
      if (attempt.status >= 502 && attempt.status <= 526 && i < candidates.length - 1) {
        continue;
      }
      res = attempt;
      if (base !== getActiveApiBaseUrl()) setActiveApiBaseUrl(base);
      break;
    } catch {
      /* try next candidate */
    }
  }
  if (!res) {
    throw new ApiError('Could not upload the file. Check your internet connection.', 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 401 && authToken) onUnauthorized?.();
    throw new ApiError(httpErrorText(res.status, data?.error), res.status);
  }
  return data;
}

/**
 * Upload one or more files of any safe format (PDF, images, Office docs, audio, video, ZIP, etc.)
 * to `/api/files/upload` using the authenticated Bearer session.
 */
export async function uploadAttachments(
  scope: string,
  entityId: string,
  files: PickedMobileFile[],
): Promise<UploadedAttachment[]> {
  const uploaded: UploadedAttachment[] = [];
  for (const f of files) {
    const form = new FormData();
    form.append('entity', scope || 'attachments');
    if (entityId) form.append('record_id', entityId);
    form.append('category', scope || 'General');
    appendPickedFile(form, f);
    const data = await postMultipart<{ id?: number | string; filename?: string; mimeType?: string; sizeBytes?: number }>(
      '/api/files/upload',
      form,
      30_000,
    );
    const fileId = String(data.id ?? '');
    uploaded.push({
      id: fileId,
      name: data.filename || f.name || 'attachment',
      mimeType: data.mimeType || f.mimeType || 'application/octet-stream',
      sizeBytes: Number(data.sizeBytes ?? f.size ?? 0),
      scope,
      entityId,
      downloadUrl: fileId ? `/api/files/${encodeURIComponent(fileId)}` : null,
      uploadedAt: new Date().toISOString(),
    });
  }
  return uploaded;
}

/** Records whose files the phone shows: same names as the server's `/api/v1/files?type=`. */
export type RecordType = 'task' | 'enquiry' | 'case' | 'case_file' | 'approval';

export interface RecordFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  uploadedAt: string;
  uploadedBy: string;
  /** API path that serves the file in its own format, with the session. */
  url: string;
  checklist?: boolean;
  canDelete: boolean;
}

/** Add one file to a record (task, enquiry, case, case file or Owner decision). */
export async function uploadRecordFile(type: RecordType, id: string, file: PickedMobileFile, category?: string): Promise<RecordFile> {
  const form = new FormData();
  form.append('type', type);
  form.append('id', id);
  if (category) form.append('category', category);
  appendPickedFile(form, file);
  const data = await postMultipart<{ file: RecordFile }>('/api/v1/files', form);
  return data.file;
}

/** Add a checklist document to a case file (marks that document uploaded). */
export async function uploadCaseFileDocument(caseFileId: string, docId: string, file: PickedMobileFile): Promise<void> {
  const form = new FormData();
  form.append('docId', docId);
  appendPickedFile(form, file);
  await postMultipart(`/api/v1/case-logins/${encodeURIComponent(caseFileId)}/documents`, form);
}

/** Add the photo or PDF of a receipt to an expense. */
export async function uploadReceipt(kind: 'company' | 'staff', id: number, file: PickedMobileFile): Promise<void> {
  const form = new FormData();
  appendPickedFile(form, file);
  await postMultipart(`/api/v1/expenses/${kind}/${id}/receipt`, form);
}

/** The photo on a business card. The server turns it the right way up and makes it smaller. */
export async function uploadCardPhoto(slug: string, file: PickedMobileFile): Promise<void> {
  const form = new FormData();
  appendPickedFile(form, file);
  await postMultipart(`/api/v1/brand-kit/${encodeURIComponent(slug)}/photo`, form);
}
