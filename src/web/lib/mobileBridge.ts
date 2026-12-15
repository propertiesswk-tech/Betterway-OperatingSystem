export interface NativeBridge {
  getAuthToken?: () => string | null;
  setAuthToken?: (token: string) => void;
  clearAuthToken?: () => void;
  triggerHaptic?: (kind?: 'light' | 'medium' | 'heavy') => void;
  openExternal?: (url: string) => void;
  shareText?: (title: string, text: string, url?: string) => void;
  requestNotificationPermission?: () => Promise<string> | void;
  getAppVersion?: () => string;
}

declare global {
  interface Window {
    BetterwayNative?: NativeBridge;
    AndroidBridge?: NativeBridge;
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }
}

function getBridge(): NativeBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.BetterwayNative || window.AndroidBridge;
}

export function isNativeWrapper(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  if (getBridge()) return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return /BetterwayONE|BetterwayInside/i.test(ua);
}

export function getNativePlatform(): 'android-apk' | 'capacitor' | 'web' {
  if (typeof window === 'undefined') return 'web';
  if (window.BetterwayNative || window.AndroidBridge) return 'android-apk';
  if (window.Capacitor?.isNativePlatform?.()) return 'capacitor';
  return 'web';
}

export function readNativeToken(): string | null {
  try {
    return getBridge()?.getAuthToken?.() || null;
  } catch {
    return null;
  }
}

export function syncNativeToken(token: string | null): void {
  try {
    const b = getBridge();
    if (!b) return;
    if (token) b.setAuthToken?.(token);
    else b.clearAuthToken?.();
  } catch {
    // ignore bridge errors on plain web
  }
}

export function nativeHaptic(kind: 'light' | 'medium' | 'heavy' = 'light'): void {
  try {
    getBridge()?.triggerHaptic?.(kind);
  } catch {
    // ignore
  }
}

export function openExternalSafe(url: string): void {
  try {
    const b = getBridge();
    if (b?.openExternal) {
      b.openExternal(url);
      return;
    }
  } catch {
    // fallback to browser window.open
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function shareNativeOrCopy(title: string, text: string, url?: string): Promise<'shared' | 'copied' | 'none'> {
  try {
    const b = getBridge();
    if (b?.shareText) {
      b.shareText(title, text, url);
      return 'shared';
    }
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title, text, url });
      return 'shared';
    }
    const combined = [title, text, url].filter(Boolean).join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(combined);
      return 'copied';
    }
  } catch {
    // fallback ignored
  }
  return 'none';
}
