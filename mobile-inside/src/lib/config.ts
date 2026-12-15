import Constants from 'expo-constants';

import { isTrustedApiOrigin, parseApiOrigin } from './server-trust';

// Canonical Betterway OS production origin.
export const LIVE_API_BASE_URL = 'https://os.betterwaymortgages.ae';
export const CUSTOM_DOMAIN_API_URL = LIVE_API_BASE_URL;

const DEV = typeof __DEV__ !== 'undefined' && __DEV__;

/** `https://host` for a valid origin; plain http only for local hosts in dev builds. */
export function normalizeApiBaseUrl(raw: string | null | undefined): string | null {
  return parseApiOrigin(raw, DEV);
}

const expoExtra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; fallbackApiBaseUrls?: string[] }
  | undefined;

export const API_BASE_URL: string =
  normalizeApiBaseUrl(process.env.EXPO_PUBLIC_API_URL) ||
  normalizeApiBaseUrl(expoExtra?.apiBaseUrl) ||
  LIVE_API_BASE_URL;

const BUILD_HOSTS: string[] = [
  process.env.EXPO_PUBLIC_API_URL,
  expoExtra?.apiBaseUrl,
  ...(Array.isArray(expoExtra?.fallbackApiBaseUrls) ? expoExtra.fallbackApiBaseUrls : []),
]
  .map((u) => normalizeApiBaseUrl(u))
  .filter((u): u is string => Boolean(u))
  .map((u) => new URL(u).host);

/** Only trusted Betterway hosts ever receive the bearer token or credentials. */
export const isTrustedApiBaseUrl = (url: string | null): boolean => isTrustedApiOrigin(url, BUILD_HOSTS, DEV);

export const API_BASE_URL_CANDIDATES: string[] = Array.from(
  new Set(
    [
      API_BASE_URL,
      ...(Array.isArray(expoExtra?.fallbackApiBaseUrls) ? expoExtra.fallbackApiBaseUrls : []),
      LIVE_API_BASE_URL,
    ]
      .map((u) => normalizeApiBaseUrl(u))
      .filter((u): u is string => isTrustedApiBaseUrl(u)),
  ),
);

let activeApiBaseUrl: string = API_BASE_URL;
const baseUrlListeners = new Set<(url: string) => void>();

export function getActiveApiBaseUrl(): string {
  return activeApiBaseUrl;
}

export function setActiveApiBaseUrl(url: string): string {
  const clean = normalizeApiBaseUrl(url);
  if (!clean || !isTrustedApiBaseUrl(clean)) return activeApiBaseUrl;
  if (clean !== activeApiBaseUrl) {
    activeApiBaseUrl = clean;
    for (const fn of baseUrlListeners) fn(clean);
  }
  return activeApiBaseUrl;
}

export function subscribeApiBaseUrl(fn: (url: string) => void): () => void {
  baseUrlListeners.add(fn);
  return () => {
    baseUrlListeners.delete(fn);
  };
}

export function getApiBaseUrlCandidates(): string[] {
  return Array.from(new Set([activeApiBaseUrl, ...API_BASE_URL_CANDIDATES]));
}
