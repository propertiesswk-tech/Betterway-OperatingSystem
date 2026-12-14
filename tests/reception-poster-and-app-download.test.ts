import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MobileReleaseInfo } from '@/lib/mobile/release';
import { getMobileAppDownloadUrl } from '@/lib/attendance/poster-content';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const BANNED_HEXES = ['#34f0bc', '#22e2ad', '#34dfac', '#e1b84c', '#fbf6e6', '#fbe8a4', '#0284c7', '#6d28d9'];

let mockRelease: MobileReleaseInfo = {
  version: '4.0.0',
  buildNumber: 48,
  tag: 'mobile-latest',
  title: 'Betterway Mortgages app v4.0.0 build 48',
  notes: 'Latest build',
  publishedAt: '2026-12-08T09:11:06Z',
  releaseUrl: 'https://github.com/swkpropertiesuae/BETTERWAYOS/releases/tag/mobile-latest',
  source: 'github',
  assets: {
    androidApk: {
      name: 'Betterway-Mortgages-Android-v4.0.0.apk',
      url: 'https://github.com/swkpropertiesuae/BETTERWAYOS/releases/download/mobile-latest/Betterway-Mortgages-Android-v4.0.0.apk',
      sizeBytes: 176_098_483,
    },
    androidAab: null,
  },
  checkedAt: new Date().toISOString(),
};

vi.mock('@/lib/mobile/release', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mobile/release')>();
  return {
    ...actual,
    getLatestMobileRelease: vi.fn(async () => mockRelease),
  };
});

describe('Double-Sided Reception Attendance Poster & Branded /app Download Portal', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('exposes /app in middleware PUBLIC_EXACT and enforces zero GitHub links or banned styles in /app UI', () => {
    const mw = read('src/middleware.ts');
    expect(mw).toContain("'/app'");

    const appPage = read('src/app/app/page.tsx');
    expect(appPage).toContain('/api/v1/public/mobile-download?platform=android');
    expect(appPage).not.toContain('platform=ios');
    expect(appPage).toContain('Add to Home Screen');
    expect(appPage).toContain('/brand/betterway-logo-horizontal-dark-transparent.svg');
    expect(appPage.toLowerCase()).not.toContain('github');
    expect(appPage).not.toContain('animate-spin');
    for (const hex of BANNED_HEXES) {
      expect(appPage.toLowerCase()).not.toContain(hex);
    }
  });

  it('streams Android APK from /api/v1/public/mobile-download without exposing GitHub links or SSRF', async () => {
    const fakeBody = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    globalThis.fetch = vi.fn(async () => {
      return new Response(fakeBody, {
        status: 200,
        headers: {
          'content-length': String(fakeBody.byteLength),
          'accept-ranges': 'bytes',
        },
      });
    }) as unknown as typeof fetch;

    const { GET } = await import('@/app/api/v1/public/mobile-download/route');

    // Android APK streaming
    const apkRes = await GET(new Request('http://localhost/api/v1/public/mobile-download?platform=android'));
    expect(apkRes.status).toBe(200);
    expect(apkRes.headers.get('content-type')).toBe('application/vnd.android.package-archive');
    expect(apkRes.headers.get('content-disposition')).toBe('attachment; filename="Betterway-Mortgages-v4.0.0.apk"');
    expect(apkRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(apkRes.headers.get('x-accel-buffering')).toBe('no');
    expect(apkRes.headers.get('location')).toBeNull();
    const apkBytes = new Uint8Array(await apkRes.arrayBuffer());
    expect(Array.from(apkBytes)).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // iPhone has no download: the retired iOS platform is rejected like any unknown one
    const iosRes = await GET(new Request('http://localhost/api/v1/public/mobile-download?platform=ios'));
    expect(iosRes.status).toBe(400);

    // Rejects invalid platform cleanly
    const badRes = await GET(new Request('http://localhost/api/v1/public/mobile-download?platform=windows'));
    expect(badRes.status).toBe(400);

    // Rejects untrusted upstream URLs (SSRF guard) and never leaks github.com in error
    const prevAsset = mockRelease.assets.androidApk;
    mockRelease = {
      ...mockRelease,
      assets: {
        ...mockRelease.assets,
        androidApk: { name: 'evil.apk', url: 'https://evil.example.com/payload.apk' },
      },
    };
    const ssrfRes = await GET(new Request('http://localhost/api/v1/public/mobile-download?platform=android'));
    expect(ssrfRes.status).toBe(503);
    const ssrfText = await ssrfRes.text();
    expect(ssrfText.toLowerCase()).not.toContain('github');
    mockRelease = {
      ...mockRelease,
      assets: { ...mockRelease.assets, androidApk: prevAsset },
    };
  });

  it('keeps the live /os/qr-scanner/poster double-sided A4 compliant with canonical terminology, branded /app QR, and zero GitHub references', () => {
    const url = getMobileAppDownloadUrl('https://os.betterwaymortgages.ae');
    expect(url).toBe('https://os.betterwaymortgages.ae/app');
    expect(url.toLowerCase()).not.toContain('github');

    const posterPage = read('src/app/os/qr-scanner/poster/page.tsx');
    expect(posterPage).toContain('size: A4 portrait');
    expect(posterPage).toContain('page-break-after: always');
    expect(posterPage).toContain('Side 1 of 2');
    expect(posterPage).toContain('Side 2 of 2');
    expect(posterPage).toContain('appDownloadQrDataUrl');
    expect(posterPage).toContain('POSTER_DOS');
    expect(posterPage).toContain('POSTER_DONTS');
    expect(posterPage).toContain('POSTER_SIGN_IN_METHODS');
    expect(posterPage).toContain('POSTER_OS_WORKFLOW');
    expect(posterPage).toContain('/brand/betterway-logo-horizontal-dark-transparent.svg');
    expect(posterPage.toLowerCase()).not.toContain('github');
    expect(posterPage).not.toContain('animate-spin');
    for (const hex of BANNED_HEXES) {
      expect(posterPage.toLowerCase()).not.toContain(hex);
    }
  });

  it('commits a valid 2-page A4 duplex print asset under print-kits/reception/ with zero GitHub references', async () => {
    const htmlPath = path.join(ROOT, 'print-kits/reception/betterway-reception-attendance-poster.html');
    const pdfPath = path.join(ROOT, 'print-kits/reception/betterway-reception-attendance-poster.pdf');

    expect(fs.existsSync(htmlPath)).toBe(true);
    expect(fs.existsSync(pdfPath)).toBe(true);

    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('betterway-logo-horizontal-dark-transparent.svg');
    expect(html).toContain('Staff Attendance Check-In');
    expect(html).toContain('How to Sign In to Betterway OS');
    expect(html).toContain('How to Use Betterway OS');
    expect(html).toContain('Do’s and Don’ts');
    expect(html).toContain('os.betterwaymortgages.ae/app');
    expect(html).toContain('Leads → Enquiry → Client (Case Login)');
    expect(html).toContain('Betterway_Mortgage');
    expect(html.toLowerCase()).not.toContain('github');
    for (const hex of BANNED_HEXES) {
      expect(html.toLowerCase()).not.toContain(hex);
    }

    const pdf = await PDFDocument.load(fs.readFileSync(pdfPath));
    expect(pdf.getPageCount()).toBe(2);
    for (const page of pdf.getPages()) {
      const { width, height } = page.getSize();
      // Exact A4 portrait in PDF points (~595 x 842)
      expect(width).toBeGreaterThan(590);
      expect(width).toBeLessThan(600);
      expect(height).toBeGreaterThan(838);
      expect(height).toBeLessThan(846);
    }
  });
});
