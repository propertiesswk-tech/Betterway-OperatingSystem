import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeAttribution, DEFAULT_WEBSITE_SYNC_CONFIG } from '@/lib/cms/website-forms';
import { formatDurationHuman } from '@/lib/attendance/screen-time';
import { generateRoomCode, sanitizeExternalMeetingUrl } from '@/lib/meetings/types';
import { evaluateSpreadsheetCell } from '@/lib/office/types';
import { createStarterBlock } from '@/components/office/CustomSectionBlocks';
import { findNav } from '@/lib/os-nav';

describe('Ultimate Features Contract Suite', () => {
  it('1. Website Connector (BETTERWAYMORTGAGES) sanitizes attribution & wires live-chat + intake routes', () => {
    expect(DEFAULT_WEBSITE_SYNC_CONFIG.repoUrl).toBe('https://github.com/swkpropertiesuae/BETTERWAYMORTGAGES');
    const clean = sanitizeAttribution({
      utm_source: '  instagram ',
      utm_campaign: 'dubai_fixed_389',
      gclid: 'abc123',
      ignoredKey: 'drop-me',
    });
    expect(clean).toEqual({
      utm_source: 'instagram',
      utm_campaign: 'dubai_fixed_389',
      gclid: 'abc123',
    });
    expect(sanitizeAttribution({})).toBeUndefined();

    const root = process.cwd();
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/intake/leads/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/live-chat/messages/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/website-studio/forms-sync/route.ts'))).toBe(true);
    const mw = fs.readFileSync(path.join(root, 'src/middleware.ts'), 'utf8');
    expect(mw).toContain('/api/v1/live-chat/');
    expect(mw).toContain('/api/v1/auth/qr-session');
  });

  it('2. Animated corporate brand background, 21st.dev Sovereign Welcome Hero & Switzer/IBM Plex typography match Betterway logo palette', () => {
    const root = process.cwd();
    const bgSrc = fs.readFileSync(path.join(root, 'src/components/os/LogoAmbientBackground.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');
    const welcomeSrc = fs.readFileSync(path.join(root, 'src/components/os/SovereignWelcomeBanner.tsx'), 'utf8');
    const loginSrc = fs.readFileSync(path.join(root, 'src/app/login/page.tsx'), 'utf8');
    expect(bgSrc).toContain('rgba(23, 147, 115'); // Sovereign Emerald Mid #179373
    expect(bgSrc).toContain('rgba(14, 105, 84'); // Sovereign Emerald #0e6954
    expect(bgSrc).toContain('rgba(215, 177, 88'); // Sovereign Champagne Gold #d7b158
    expect(bgSrc).toContain('bw-sovereign-beam');
    expect(loginSrc).toContain('<LogoAmbientBackground variant="login" enabled />');
    expect(welcomeSrc).toContain('bw-welcome-hero');
    expect(welcomeSrc).toContain('BETTERWAY_SOVEREIGN_ASSETS.iconMark');
    expect(cssSrc).toContain("--font-display: 'Switzer'");
    expect(cssSrc).toContain("--font-sans: 'IBM Plex Sans'");
    expect(cssSrc).toContain('@keyframes bwSovereignDriftA');
    expect(cssSrc).toContain('@keyframes bwWelcomeBeamSweep');
    expect(cssSrc).toContain('@keyframes bwQrScanLine');
  });

  it('3. QR Code Scan Login & Screen Time duration formatting', () => {
    expect(formatDurationHuman(0)).toBe('0s');
    expect(formatDurationHuman(45)).toBe('45s');
    expect(formatDurationHuman(125)).toBe('2m 05s');
    expect(formatDurationHuman(7500)).toBe('2h 05m');

    const root = process.cwd();
    expect(fs.existsSync(path.join(root, 'src/components/ui/qr-code-scan-login.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/components/os/ScreenLockGate.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/auth/qr-session/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/attendance/screen-time/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/os/qr-approve/page.tsx'))).toBe(true);
  });

  it('4. In-House WebRTC Video Calls & Google Meet / Zoom connector URL safety', () => {
    expect(generateRoomCode()).toMatch(/^BW-[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    expect(sanitizeExternalMeetingUrl('https://meet.google.com/abc-defg-hij', 'google_meet')).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
    expect(sanitizeExternalMeetingUrl('https://evil.example.com/abc', 'google_meet')).toBe('');
    expect(sanitizeExternalMeetingUrl('https://us05web.zoom.us/j/1234567890', 'zoom')).toBe(
      'https://us05web.zoom.us/j/1234567890',
    );
    expect(sanitizeExternalMeetingUrl('javascript:alert(1)', 'zoom')).toBe('');
    expect(findNav('/os/meetings')?.item.label).toBe('Video & Team Meetings');
  });

  it('5. Ultimate UI Customizer evaluates Excel formulas client-side & creates all block types', () => {
    const rows = [
      ['Item A', '100', '2'],
      ['Item B', '250', '4'],
      ['Item C', '150', '3'],
    ];
    expect(evaluateSpreadsheetCell('=SUM(B1:B3)', rows)).toBe('500');
    expect(evaluateSpreadsheetCell('=AVG(B1:B3)', rows)).toBe('166.67');
    expect(evaluateSpreadsheetCell('=COUNT(B1:B3)', rows)).toBe('3');
    expect(evaluateSpreadsheetCell('=MIN(B1:B3)', rows)).toBe('100');
    expect(evaluateSpreadsheetCell('=MAX(B1:B3)', rows)).toBe('250');
    expect(evaluateSpreadsheetCell('=B1*C1', rows)).toBe('200');
    expect(evaluateSpreadsheetCell('Plain text', rows)).toBe('Plain text');

    const sheet = createStarterBlock('spreadsheet');
    const table = createStarterBlock('table');
    const dash = createStarterBlock('dashboard');
    const tpl = createStarterBlock('template');
    const sticky = createStarterBlock('sticky_note');
    const files = createStarterBlock('files');
    expect(sheet.spreadsheet?.columns.length).toBeGreaterThanOrEqual(3);
    expect(table.table?.columns.length).toBeGreaterThanOrEqual(3);
    expect(dash.dashboard?.cards.length).toBeGreaterThanOrEqual(2);
    expect(tpl.template?.items.length).toBeGreaterThanOrEqual(2);
    expect(sticky.stickyNote?.color).toBe('yellow');
    expect(Array.isArray(files.files)).toBe(true);
  });

  it('6. God-Level Module Customiser, Lifelong Cloud Storage & Drag-and-Paste Sticky Notes', () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/office/custom-modules/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/office/custom-storage/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/app/os/custom/[slug]/page.tsx'))).toBe(true);

    const stickyApi = fs.readFileSync(path.join(root, 'src/app/api/v1/office/sticky-board/route.ts'), 'utf8');
    expect(stickyApi).toContain('reorder_slots');
    expect(stickyApi).toContain('replace_dept');
    expect(stickyApi).toContain('restore_depts');

    const pageSections = fs.readFileSync(path.join(root, 'src/components/office/PageSections.tsx'), 'utf8');
    expect(pageSections).toContain('freeStickies');
    expect(pageSections).toContain('bwOrigHeading');

    // Byte-for-byte sync between web and mobile office types
    const webTypes = fs.readFileSync(path.join(root, 'src/lib/office/types.ts'), 'utf8');
    const mobileTypes = fs.readFileSync(path.join(root, 'mobile/src/lib/shared/office.ts'), 'utf8');
    expect(mobileTypes).toBe(webTypes);
  });

  it('7. Auto-Updating Android APK workflow on green-tick merge & In-OS Update Notifier', () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, 'src/app/api/v1/public/mobile-release/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/components/os/MobileUpdateNotifier.tsx'))).toBe(true);

    const provider = fs.readFileSync(path.join(root, 'src/components/os/OsProvider.tsx'), 'utf8');
    expect(provider).toContain('MobileUpdateNotifier');

    const workflow = fs.readFileSync(path.join(root, '.github/workflows/mobile-android.yml'), 'utf8');
    expect(workflow).toContain("APP_VERSION: '4.0.0'");
    expect(workflow).toContain('workflow_run:');
    expect(workflow).toContain('Betterway OS v3 CI');
    expect(workflow).toContain("needs.build-android.result == 'success'");
    expect(workflow).not.toContain('build-ios');
    expect(workflow).toContain('/api/v1/public/mobile-release');

    const appJson = JSON.parse(fs.readFileSync(path.join(root, 'mobile/app.json'), 'utf8'));
    expect(appJson.expo.version).toBe('4.0.0');
    expect(appJson.expo.android.versionCode).toBe(48);
    expect(appJson.expo.ios).toBeUndefined(); // iPhone uses the Safari home-screen app
  });

  it('8. Global Sovereign DIFC Locked UI consistency & Case Workboard removal', () => {
    const root = process.cwd();
    const globalsCss = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');
    const shellCss = fs.readFileSync(path.join(root, 'src/app/styles/shell.css'), 'utf8');
    const uiKit = fs.readFileSync(path.join(root, 'src/components/os/UiKit.tsx'), 'utf8');
    const officeUi = fs.readFileSync(path.join(root, 'src/components/office/ui.tsx'), 'utf8');
    const navSrc = fs.readFileSync(path.join(root, 'src/lib/os-nav.ts'), 'utf8');

    expect(globalsCss).toContain('--bw-glass-bg:');
    expect(globalsCss).toContain('--bw-tile-1: #ffffff');
    expect(globalsCss).toContain('--bw-card-radius: 18px');
    expect(shellCss).toContain('var(--bw-glass-bg)');
    expect(shellCss).toContain('var(--bw-cta-shadow)');
    expect(uiKit).toContain('bg-[var(--bw-tile-1)]');
    expect(officeUi).toContain('rounded-full');

    // Case workboard & its legacy standalone dashboards are completely removed
    expect(fs.existsSync(path.join(root, 'src/app/os/workboard'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'src/components/ui/corbel-sales-dashboard.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'src/components/ui/fernly-project-dashboard.tsx'))).toBe(false);
    expect(navSrc).not.toContain('/os/workboard');
  });
});
