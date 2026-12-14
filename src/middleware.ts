import { NextRequest, NextResponse } from 'next/server';

// Exact public routes (no prefix matching, so `/loginx` or `/api/healthz` are never accidentally public).
const PUBLIC_EXACT = new Set([
  '/login',
  '/forgot-password',
  '/reset-password',
  '/portal',
  '/kiosk',
  '/app',
  '/inside/download',
  '/inside/manifest.webmanifest',
  '/api/health',
  '/api/v1/auth/login',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/me',
  '/api/v1/auth/demo-account',
  '/api/v1/auth/demo-switch',
  '/api/v1/auth/qr-session',
  '/api/v1/attendance/hikvision',
  '/api/v1/attendance/kiosk',
  '/api/v1/case-logins/bank-mail-webhook',
  '/api/v1/pbx/webhook',
  '/api/v1/utilities/daily-backup',
  '/api/v1/rates/cron-sync',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/sw.js',
  '/offline.html',
]);

// Public directory prefixes (static assets + signed webhooks + isolated client portal & public NFC cards). Each ends with '/'.
const PUBLIC_PREFIXES = [
  '/card/',
  '/api/v1/portal/',
  '/api/v1/partner-portal/',
  '/api/v1/intake/',
  '/api/v1/live-chat/',
  '/api/v1/public/',
  '/brand/',
  '/banks/',
  '/fonts/',
  '/staff/',
  '/images/',
  '/projects/',
  '/academy/',
  '/_next/',
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

const OWNER_ONLY_PREFIXES = [
  '/os/executive',
  '/os/place',
  '/os/corner',
  '/api/v1/executive',
  '/api/v1/approvals',
  '/api/v1/admin',
  '/api/v1/workspace/closings',
  '/api/v1/workspace/commissions-expenses',
  '/api/v1/workspace/catalog-studio',
  '/api/v1/workspace/team-daily',
];

// Kept in step with DEMO_SANDBOX_CREDENTIALS.id (the demo module is too heavy for the edge bundle).
const DEMO_USER_ID = 'USR-DEMO';

function base64UrlToUint8Array(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function verifyEdgeSessionCookie(token: string): Promise<{ userId: string; role: string; exp: number } | null> {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const secret =
    process.env.BW_SESSION_SECRET?.trim() ||
    (process.env.NODE_ENV === 'production' ? '' : 'dev-betterway-session-secret-change-in-prod');
  if (!secret) return null;

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const sigBytes = base64UrlToUint8Array(sig);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(encoded),
    );
    if (!ok) return null;

    const payloadBytes = base64UrlToUint8Array(encoded);
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      userId?: string;
      role?: string;
      exp?: number;
    };
    if (!parsed.userId || !parsed.role || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    // The demo account (OWNER role) is off in production; see isDemoAccountEnabled().
    if (process.env.NODE_ENV === 'production' && parsed.userId === DEMO_USER_ID) return null;
    return { userId: parsed.userId, role: parsed.role, exp: parsed.exp };
  } catch {
    return null;
  }
}

/** Constant-time string comparison (Edge runtime has no node:crypto timingSafeEqual). */
function timingSafeEqualText(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < eb.length; i++) diff |= (ea[i] ?? 0) ^ eb[i];
  return diff === 0;
}

const SAFE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/i;

function getConfiguredOrigins(): Set<string> {
  const out = new Set<string>();
  const add = (raw?: string) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    try {
      out.add(new URL(trimmed).origin);
    } catch {
      /* ignore malformed env entry */
    }
  };
  add(process.env.NEXT_PUBLIC_APP_URL);
  const extra = process.env.BW_ALLOWED_ORIGINS || '';
  for (const item of extra.split(',')) add(item);
  return out;
}

function getForwardedProto(req: NextRequest): 'http' | 'https' {
  const rawProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (rawProto === 'https' || rawProto === 'http') return rawProto;
  const cfVisitor = req.headers.get('cf-visitor') || '';
  if (cfVisitor.includes('"https"')) return 'https';
  try {
    return new URL(req.url).protocol === 'https:' ? 'https' : 'http';
  } catch {
    return 'https';
  }
}

/**
 * Resolves the canonical public origin for redirects behind Cloudflare -> AWS ALB / App Runner / ECS / Nginx,
 * where internal container `req.url` can be `http://0.0.0.0:3001/...` or `http://127.0.0.1:3001/...`.
 * Protects against Host / X-Forwarded-Host open-redirect poisoning by preferring configured origins in production.
 */
function resolvePublicOrigin(req: NextRequest): string {
  const configuredOrigins = getConfiguredOrigins();
  const proto = getForwardedProto(req);
  const trustForwardedHost =
    process.env.BW_TRUST_CLOUDFLARE === 'true' || process.env.BW_TRUST_PROXY === 'true';
  const fwdHost = trustForwardedHost ? req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || '' : '';
  const hostHeader = req.headers.get('host')?.split(',')[0]?.trim() || '';

  const candidateHost =
    (fwdHost && SAFE_HOST_RE.test(fwdHost) ? fwdHost : '') ||
    (hostHeader && SAFE_HOST_RE.test(hostHeader) && !hostHeader.startsWith('0.0.0.0') ? hostHeader : '');

  if (candidateHost) {
    const candidateOrigin = `${proto}://${candidateHost}`;
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(candidateHost);
    if (isLocal || configuredOrigins.has(candidateOrigin)) {
      return candidateOrigin;
    }
    // Outside production (local dev / previews without NEXT_PUBLIC_APP_URL), accept the request host.
    if (configuredOrigins.size === 0 && process.env.NODE_ENV !== 'production') {
      return candidateOrigin;
    }
  }

  const configuredApp = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredApp) {
    try {
      return new URL(configuredApp).origin;
    } catch {
      /* fall through */
    }
  }

  if (process.env.NODE_ENV === 'production') {
    return 'https://os.betterwaymortgages.ae';
  }

  try {
    return new URL(req.url).origin;
  } catch {
    return 'https://os.betterwaymortgages.ae';
  }
}

function isAllowedCsrfOrigin(req: NextRequest): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = req.headers.get('origin');
  if (!origin) return true; // Non-browser / same-origin clients without Origin header
  const isProd = process.env.NODE_ENV === 'production';
  const matchesHost = (h: string | undefined): boolean => {
    if (!h || !SAFE_HOST_RE.test(h)) return false;
    if (origin === `https://${h}`) return true;
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(h);
    return (!isProd || isLocal) && origin === `http://${h}`;
  };
  try {
    const reqOrigin = new URL(req.url).origin;
    if (origin === reqOrigin) return true;
    if (getConfiguredOrigins().has(origin)) return true;
    const host = req.headers.get('host')?.split(',')[0]?.trim();
    if (matchesHost(host)) return true;
    if (process.env.BW_TRUST_CLOUDFLARE === 'true' || process.env.BW_TRUST_PROXY === 'true') {
      const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
      if (matchesHost(fwdHost)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isInsideSubdomainHost(req: NextRequest): boolean {
  const trustForwardedHost =
    process.env.BW_TRUST_CLOUDFLARE === 'true' || process.env.BW_TRUST_PROXY === 'true';
  const rawHost = (trustForwardedHost ? req.headers.get('x-forwarded-host') : null) || req.headers.get('host') || '';
  const host = rawHost.split(',')[0]?.trim().toLowerCase() || '';
  return host.startsWith('inside.');
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const publicOrigin = resolvePublicOrigin(req);

  // Optional Cloudflare Edge → AWS origin lock: when BW_CLOUDFLARE_EDGE_SECRET is configured,
  // reject direct origin bypasses while keeping /api/health open for AWS App Runner / ALB probes.
  const expectedEdgeSecret = process.env.BW_CLOUDFLARE_EDGE_SECRET?.trim();
  if (expectedEdgeSecret && pathname !== '/api/health') {
    const provided = req.headers.get('x-betterway-edge-secret')?.trim() || '';
    if (!timingSafeEqualText(provided, expectedEdgeSecret)) {
      return NextResponse.json({ error: 'ORIGIN_LOCKED: Route traffic through Cloudflare Edge.' }, { status: 403 });
    }
  }

  if (pathname === '/') {
    const raw = req.cookies.get('bw_os_session')?.value;
    const valid = raw ? await verifyEdgeSessionCookie(raw) : null;
    if (isInsideSubdomainHost(req)) {
      return NextResponse.redirect(new URL(valid ? '/inside' : '/login?next=%2Finside', publicOrigin));
    }
    return NextResponse.redirect(new URL(valid ? '/os' : '/login', publicOrigin));
  }

  // CSRF origin check runs for every API mutation, including public ones (login CSRF, backup trigger).
  // Server-to-server webhooks send no Origin header and remain unaffected.
  if (pathname.startsWith('/api/') && !isAllowedCsrfOrigin(req)) {
    return NextResponse.json({ error: 'CSRF_BLOCKED: Untrusted request origin' }, { status: 403 });
  }

  if (isPublicPath(pathname)) {
    const res = NextResponse.next();
    if (pathname.startsWith('/api/') && !pathname.startsWith('/api/v1/public/')) {
      res.headers.set('Cache-Control', 'private, no-store');
    }
    return res;
  }

  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization')?.trim() || '')?.[1];
  const raw = req.cookies.get('bw_os_session')?.value || bearer;
  const session = raw ? await verifyEdgeSessionCookie(raw) : null;
  if (!session) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const loginDest = pathname.startsWith('/inside')
      ? `/login?next=${encodeURIComponent(pathname + (req.nextUrl.search || ''))}`
      : '/login';
    return NextResponse.redirect(new URL(loginDest, publicOrigin));
  }

  if (OWNER_ONLY_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    if (session.role !== 'OWNER') {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json({ error: 'OWNER_ONLY: Restricted to Warda Kapadia & Shabib Siraj' }, { status: 403 });
      }
      return NextResponse.redirect(new URL('/os', publicOrigin));
    }
  }

  const res = NextResponse.next();
  if (pathname.startsWith('/api/')) {
    res.headers.set('Cache-Control', 'private, no-store');
  }
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
