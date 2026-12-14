import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  livekitHttpUrl,
  maskLiveKitKey,
  normalizeLiveKitWsUrl,
} from '@/lib/calls/livekit';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function readPngDimensions(rel: string): { width: number; height: number } {
  const buf = fs.readFileSync(path.join(root, rel));
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, IHDR width @ offset 16, height @ offset 20
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('3D App Icon, Mobile Chat Orientation & LiveKit Real Calling Contracts', () => {
  it('1. Normalizes LiveKit URLs cleanly and blocks SSRF metadata targets', () => {
    expect(normalizeLiveKitWsUrl('wss://betterway.livekit.cloud/')).toBe('wss://betterway.livekit.cloud');
    expect(normalizeLiveKitWsUrl('https://betterway.livekit.cloud/')).toBe('wss://betterway.livekit.cloud');
    expect(normalizeLiveKitWsUrl('http://livekit.internal:7880')).toBe('ws://livekit.internal:7880');
    expect(normalizeLiveKitWsUrl('betterway.livekit.cloud')).toBe('wss://betterway.livekit.cloud');
    expect(normalizeLiveKitWsUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLiveKitWsUrl('https://169.254.169.254/latest/meta-data')).toBeNull();
    expect(normalizeLiveKitWsUrl('')).toBeNull();

    expect(livekitHttpUrl('wss://betterway.livekit.cloud')).toBe('https://betterway.livekit.cloud');
    expect(livekitHttpUrl('ws://localhost:7880')).toBe('http://localhost:7880');

    expect(maskLiveKitKey('API1234567890ABCD')).toBe('API1••••ABCD');
    expect(maskLiveKitKey('short')).toBe('••••••••');
    expect(maskLiveKitKey('')).toBe('');
  });

  it('2. Protects /api/v1/settings/livekit behind Owner & Office Admin RBAC and never echoes raw secrets', () => {
    const route = read('src/app/api/v1/settings/livekit/route.ts');
    expect(route).toContain('requireSession');
    expect(route).toContain('requireLiveKitAdmin');
    expect(route).toContain("'OWNER'");
    expect(route).toContain("'OFFICE_ADMIN'");
    expect(route).toContain('isDemoAccount');
    expect(route).toContain('testLiveKitConnection');
    expect(route).toContain('saveLiveKitConfig');
    expect(route).not.toContain('return NextResponse.json({ apiSecret');

    const settingsPage = read('src/app/os/settings/page.tsx');
    expect(settingsPage).toContain('id="livekit"');
    expect(settingsPage).toContain('/api/v1/settings/livekit');
    expect(settingsPage).toContain('Test LiveKit Connection');
  });

  it('3. Wires real livekit-client calling into Web OS (OsProvider + LiveKitCallOverlay + Inside Chat)', () => {
    const overlay = read('src/components/os/LiveKitCallOverlay.tsx');
    expect(overlay).toContain("from 'livekit-client'");
    expect(overlay).toContain('room.connect(lk.url, lk.token)');
    expect(overlay).toContain('startLiveKitCall');

    const provider = read('src/components/os/OsProvider.tsx');
    expect(provider).toContain('LiveKitCallOverlay');

    const inside = read('src/components/inside/InsideStandaloneApp.tsx');
    expect(inside).toContain('startLiveKitCall');
  });

  it('4. Fixes reversed/upside-down "Start the conversation" in Mobile Inside Chat and hardens Mobile LiveKit', () => {
    const thread = read('mobile/src/app/(app)/thread/[channel].tsx');
    expect(thread).toContain('Start the conversation');
    expect(thread).not.toContain('scaleY: -1');
    expect(thread).toContain('messages.length === 0');

    const media = read('mobile/src/lib/calls/media.native.ts');
    expect(media).toContain('PermissionsAndroid');
    expect(media).toContain('AudioSession');
    expect(media).toContain('PERMISSION_DENIED');
    expect(media).toContain('LIVEKIT_CONNECT_FAILED');
  });

  it('5. Validates 3D App Icon PNG assets dimensions across Mobile, Adaptive Foreground, Apple Touch & Web PWA', () => {
    expect(readPngDimensions('mobile/assets/icon.png')).toEqual({ width: 1024, height: 1024 });
    expect(readPngDimensions('mobile/assets/adaptive-foreground.png')).toEqual({ width: 1024, height: 1024 });
    expect(readPngDimensions('mobile/assets/splash-icon.png')).toEqual({ width: 1024, height: 1024 });
    expect(readPngDimensions('mobile/assets/favicon.png')).toEqual({ width: 64, height: 64 });
    expect(readPngDimensions('public/apple-touch-icon.png')).toEqual({ width: 180, height: 180 });
    expect(readPngDimensions('public/brand/betterway-app-icon-dark-squircle-512x512.png')).toEqual({ width: 512, height: 512 });

    // Canonical SVG markers remain strictly intact
    const svg = read('public/brand/betterway-icon.svg');
    expect(svg).toContain('bw-emerald');
    expect(svg).toContain('bw-gold');
    expect(svg).toContain('bw-shining-black-home');
  });
});
