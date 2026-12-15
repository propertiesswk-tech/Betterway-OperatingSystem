export interface ApiErrorPayload {
  ok?: boolean;
  error?: string;
  message?: string;
  detail?: string;
  code?: string;
  fields?: Record<string, string>;
  needsTotp?: boolean;
}

export class ApiHttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fields: Record<string, string>;
  readonly detail?: string;
  readonly needsTotp: boolean;
  readonly payload?: ApiErrorPayload;

  constructor(status: number, message: string, payload?: ApiErrorPayload) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = payload?.code;
    this.fields = payload?.fields && typeof payload.fields === 'object' ? payload.fields : {};
    this.detail = payload?.detail;
    this.needsTotp = Boolean(payload?.needsTotp);
    this.payload = payload;
  }
}

const STATUS_MESSAGES: Record<number, string> = {
  400: 'Please review the highlighted information and try again.',
  401: 'Your session has expired. Please sign in again.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested record or page could not be found.',
  409: 'This record conflicts with an existing entry or lock.',
  413: 'The uploaded file is too large for this desk limit.',
  422: 'Some fields need attention before saving.',
  429: 'Too many requests right now. Please wait a moment and retry.',
  500: 'Betterway OS encountered an unexpected server issue.',
  502: 'Service gateway is restarting. Please retry shortly.',
  503: 'This service is temporarily offline for maintenance.',
};

export function friendlyStatusMessage(status: number): string {
  return STATUS_MESSAGES[status] || `Request failed (${status}). Please try again.`;
}

export function extractErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err) return fallback;
  if (err instanceof ApiHttpError) {
    return err.message || friendlyStatusMessage(err.status);
  }
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed || fallback;
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'The request timed out. Please retry.';
    return err.message || fallback;
  }
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error;
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message;
    if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail;
  }
  return fallback;
}

export function extractFieldErrors(err: unknown): Record<string, string> {
  if (err instanceof ApiHttpError) return err.fields || {};
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (obj.fields && typeof obj.fields === 'object') {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj.fields as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) out[k] = v;
      }
      return out;
    }
  }
  return {};
}
