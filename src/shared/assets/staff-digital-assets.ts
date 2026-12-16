/**
 * Betterway Mortgage Broker L.L.C — Dynamic Staff Digital Identity & Brand Asset Engine
 * Generates NFC Metal (Midnight Navy & Gold) and Executive Cotton (Alabaster & Emerald)
 * CR80 front/back business cards (SVG + PNG), CR80 Vertical Printable Office ID Lanyard Badge,
 * 1080x1080 Sovereign Square Avatar, RFC-6350 vCard (.vcf), Corporate HTML Email Signature,
 * LinkedIn 1584x396 Executive Cover Banner, Zoom / Microsoft Teams 1920x1080 Video Backdrop,
 * and zero-dependency PKZIP archive bundling for 1-Click Download All.
 */

import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_ADDRESS_LINE1,
  BW_COMPANY_ADDRESS_LINE2,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '../corporate-footer';

export type CardFinishId = 'nfc-metal' | 'executive-cotton';

export interface CardFinishPalette {
  id: CardFinishId;
  name: string;
  subtitle: string;
  bg: string;
  bgSecondary: string;
  ink: string;
  muted: string;
  accent: string;
  emerald: string;
  border: string;
  qrDark: string;
  qrLight: string;
}

export const CARD_FINISHES: Record<CardFinishId, CardFinishPalette> = {
  'nfc-metal': {
    id: 'nfc-metal',
    name: 'NFC Metal — Midnight Navy & Gold',
    subtitle: 'Brushed Sovereign Midnight Steel · Champagne Gold Engraving',
    bg: '#070E1A',
    bgSecondary: '#0C1524',
    ink: '#FFFFFF',
    muted: '#B5C2D3',
    accent: '#D7B158',
    emerald: '#179373',
    border: 'rgba(215, 177, 88, 0.45)',
    qrDark: '#070E1A',
    qrLight: '#FFFFFF',
  },
  'executive-cotton': {
    id: 'executive-cotton',
    name: 'Executive Cotton — Alabaster & Emerald',
    subtitle: '600gsm Warm DIFC Cotton Stock · Sovereign Emerald & Gold Foil',
    bg: '#F1EFE9',
    bgSecondary: '#FFFFFF',
    ink: '#070E1A',
    muted: '#516075',
    accent: '#D7B158',
    emerald: '#0E6954',
    border: 'rgba(14, 105, 84, 0.28)',
    qrDark: '#070E1A',
    qrLight: '#FFFFFF',
  },
};

export interface DigitalCardStaffProfile {
  slug: string;
  name: string;
  nameAr?: string;
  designation: string;
  department?: string;
  empCode?: string;
  role?: string;
  tier?: string;
  email: string;
  phone: string;
  linkedin?: string;
  bio?: string;
  avatarUrl?: string | null;
  photoDataUrl?: string | null;
}

function escXml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escVCard(s: string): string {
  return String(s || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .trim();
}

export function computeMonogramInitials(name: string): string {
  const tokens = String(name || '')
    .replace(/[—–-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => /[A-Za-z0-9]/.test(t));
  if (tokens.length === 0) return 'BW';
  if (tokens.length === 1) return tokens[0]!.slice(0, 2).toUpperCase();
  return `${tokens[0]![0] || ''}${tokens[tokens.length - 1]![0] || ''}`.toUpperCase();
}

export function formatUaePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('971') && digits.length === 12) {
    return `+971 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  return raw || BW_COMPANY_PHONE;
}

export function getStaffOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return 'https://os.betterwaymortgages.ae';
}

export function getStaffVcardApiUrl(slug: string, origin = getStaffOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/api/v1/public/vcard/${encodeURIComponent(slug)}`;
}

export function getStaffPublicCardUrl(slug: string, origin = getStaffOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/card/${encodeURIComponent(slug)}`;
}

/** RFC-6350 vCard (.vcf) for instant iPhone / Android Save Contact. */
export function generateStaffVCard(staff: DigitalCardStaffProfile, origin = getStaffOrigin()): string {
  const parts = staff.name.trim().split(/\s+/);
  const first = parts[0] || staff.name;
  const last = parts.slice(1).join(' ');
  const cardUrl = getStaffPublicCardUrl(staff.slug, origin);
  const cleanTel = (staff.phone || BW_COMPANY_PHONE).replace(/[^\d+]/g, '');
  const cleanEmail = (staff.email || BW_COMPANY_EMAIL).replace(/[\r\n\s]/g, '');
  const safeLinkedIn =
    staff.linkedin && /^https?:\/\//i.test(staff.linkedin.trim())
      ? staff.linkedin.trim().replace(/[\r\n]/g, '')
      : '';

  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${escVCard(last)};${escVCard(first)};;;`,
    `FN:${escVCard(staff.name)}`,
    `ORG:${escVCard(BW_COMPANY_NAME)}`,
    `TITLE:${escVCard(staff.designation)}`,
    `TEL;TYPE=CELL,VOICE:${cleanTel}`,
    `EMAIL;TYPE=WORK,INTERNET:${cleanEmail}`,
    `URL:${cardUrl}`,
    `URL;TYPE=COMPANY:https://${BW_COMPANY_PRIMARY_WEBSITE}`,
    ...(safeLinkedIn ? [`X-SOCIALPROFILE;TYPE=linkedin:${safeLinkedIn}`] : []),
    `ADR;TYPE=WORK:;;${escVCard(BW_COMPANY_ADDRESS)};Dubai;;UAE`,
    `NOTE:${escVCard(`DET Licence #${BW_DET_LICENCE} | DUL ${BW_DUL_NUMBER} | ${BW_FEE_POLICY}${staff.department ? ` | ${staff.department}` : ''}`)}`,
    'END:VCARD',
  ].join('\r\n');
}

/**
 * Inline sculpted emerald-gold Betterway "b" architectural crest vector for crisp zero-taint SVG/PNG export.
 */
function crestVectorSvg(x: number, y: number, size: number): string {
  const s = size / 64;
  return `<g transform="translate(${x},${y}) scale(${s.toFixed(4)})">
    <path d="M8 26 L32 6 L56 26 L56 56 L8 56 Z" fill="#0E6954" stroke="#D7B158" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M22 18 L22 48 M22 33 C22 27 38 27 38 35 C38 44 22 46 22 46" fill="none" stroke="#D7B158" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="32" cy="14" r="2.2" fill="#D7B158"/>
  </g>`;
}

function circularPortraitOrMonogramSvg(opts: {
  clipId: string;
  cx: number;
  cy: number;
  r: number;
  photoDataUrl?: string | null;
  initials: string;
  ringColor: string;
}): string {
  const { clipId, cx, cy, r, photoDataUrl, initials, ringColor } = opts;
  const hasInlinePhoto = Boolean(photoDataUrl && photoDataUrl.startsWith('data:image/'));
  const d = r * 2;
  const x = cx - r;
  const y = cy - r;

  if (hasInlinePhoto) {
    return `<g>
      <defs>
        <clipPath id="${clipId}">
          <circle cx="${cx}" cy="${cy}" r="${r - 3}"/>
        </clipPath>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="#070E1A" stroke="${ringColor}" stroke-width="3"/>
      <image href="${escXml(photoDataUrl!)}" x="${x + 3}" y="${y + 3}" width="${d - 6}" height="${d - 6}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"/>
      <circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="none" stroke="${ringColor}" stroke-opacity="0.65" stroke-width="1.5"/>
    </g>`;
  }

  return `<g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#0E6954" stroke="${ringColor}" stroke-width="3"/>
    <circle cx="${cx}" cy="${cy}" r="${r - 8}" fill="#070E1A" fill-opacity="0.55" stroke="${ringColor}" stroke-opacity="0.35" stroke-width="1"/>
    <text x="${cx}" y="${cy + Math.round(r * 0.28)}" text-anchor="middle" font-family="'Georgia', 'Times New Roman', serif" font-size="${Math.round(r * 0.78)}" font-weight="700" letter-spacing="2" fill="${ringColor}">${escXml(initials)}</text>
  </g>`;
}

/**
 * 1080x1080 High-DPI Sovereign DIFC Square Avatar SVG (frames studio portrait when available, or monogram crest).
 */
export function generateSquareAvatarSvg(
  staff: DigitalCardStaffProfile,
  finish: CardFinishId = 'nfc-metal',
): string {
  const p = CARD_FINISHES[finish];
  const isDark = finish === 'nfc-metal';
  const initials = computeMonogramInitials(staff.name);
  const hasInlinePhoto = Boolean(staff.photoDataUrl && staff.photoDataUrl.startsWith('data:image/'));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
  <defs>
    <linearGradient id="sqAvBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bg}"/>
      <stop offset="55%" stop-color="${p.bgSecondary}"/>
      <stop offset="100%" stop-color="${isDark ? '#0B3F34' : '#E5F2EE'}"/>
    </linearGradient>
    <clipPath id="sqAvClip">
      <rect x="48" y="48" width="984" height="984" rx="88"/>
    </clipPath>
  </defs>
  <rect width="1080" height="1080" rx="110" fill="url(#sqAvBg)"/>
  ${
    hasInlinePhoto
      ? `<image href="${escXml(staff.photoDataUrl!)}" x="48" y="48" width="984" height="984" preserveAspectRatio="xMidYMid slice" clip-path="url(#sqAvClip)"/>
  <rect x="48" y="760" width="984" height="272" clip-path="url(#sqAvClip)" fill="#070E1A" fill-opacity="0.78"/>
  <line x1="96" y1="786" x2="984" y2="786" stroke="#D7B158" stroke-opacity="0.65" stroke-width="2"/>
  ${crestVectorSvg(96, 822, 82)}
  <text x="200" y="870" font-family="'Segoe UI', Arial, sans-serif" font-size="42" font-weight="700" fill="#FFFFFF">${escXml(staff.name)}</text>
  <text x="200" y="918" font-family="'Segoe UI', Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="3" fill="#D7B158">${escXml(staff.designation.toUpperCase())}</text>
  <text x="200" y="958" font-family="'Segoe UI', Arial, sans-serif" font-size="18" fill="#B5C2D3">BETTERWAY MORTGAGE BROKER L.L.C · DET ${escXml(BW_DET_LICENCE)}</text>`
      : `${circularPortraitOrMonogramSvg({
          clipId: 'sqMono',
          cx: 540,
          cy: 430,
          r: 220,
          photoDataUrl: null,
          initials,
          ringColor: p.accent,
        })}
  ${crestVectorSvg(502, 110, 76)}
  <text x="540" y="742" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="46" font-weight="700" fill="${p.ink}">${escXml(staff.name)}</text>
  <text x="540" y="796" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="3.2" fill="${isDark ? p.accent : p.emerald}">${escXml(staff.designation.toUpperCase())}</text>
  <line x1="340" y1="842" x2="740" y2="842" stroke="${p.accent}" stroke-width="2"/>
  <text x="540" y="894" text-anchor="middle" font-family="'Georgia', serif" font-size="26" font-weight="700" letter-spacing="5" fill="${p.ink}">BETTERWAY</text>
  <text x="540" y="936" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="17" fill="${p.muted}">DET Licence ${escXml(BW_DET_LICENCE)} · DUL ${escXml(BW_DUL_NUMBER)}</text>`
  }
  <rect x="48" y="48" width="984" height="984" rx="88" fill="none" stroke="${p.accent}" stroke-opacity="0.7" stroke-width="4"/>
</svg>`;
}

/**
 * Print-ready CR80 (1050x662px) Business Card FRONT SVG (incorporating circular DIFC portrait when available).
 */
export function generateBusinessCardFrontSvg(
  staff: DigitalCardStaffProfile,
  finish: CardFinishId = 'nfc-metal',
): string {
  const p = CARD_FINISHES[finish];
  const phone = formatUaePhone(staff.phone);
  const email = staff.email || BW_COMPANY_EMAIL;
  const isDark = finish === 'nfc-metal';
  const hasPhoto = Boolean(staff.photoDataUrl && staff.photoDataUrl.startsWith('data:image/'));
  const initials = computeMonogramInitials(staff.name);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1050" height="662" viewBox="0 0 1050 662">
  <defs>
    <linearGradient id="frontBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bg}"/>
      <stop offset="100%" stop-color="${p.bgSecondary}"/>
    </linearGradient>
    <linearGradient id="goldRule" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${p.emerald}"/>
      <stop offset="48%" stop-color="${p.accent}"/>
      <stop offset="100%" stop-color="${isDark ? '#0E6954' : '#070E1A'}"/>
    </linearGradient>
  </defs>
  <rect width="1050" height="662" rx="30" fill="url(#frontBg)"/>
  <rect x="24" y="24" width="1002" height="614" rx="22" fill="none" stroke="${p.accent}" stroke-opacity="${isDark ? '0.35' : '0.45'}" stroke-width="1.5"/>
  <rect x="0" y="644" width="1050" height="18" fill="url(#goldRule)"/>

  <!-- Top Brand Lockup -->
  ${crestVectorSvg(64, 58, 56)}
  <text x="136" y="84" font-family="'Georgia', 'Times New Roman', serif" font-size="28" font-weight="700" letter-spacing="5" fill="${p.ink}">BETTERWAY</text>
  <text x="136" y="109" font-family="'Segoe UI', Arial, sans-serif" font-size="11.5" font-weight="700" letter-spacing="4.2" fill="${isDark ? p.accent : p.emerald}">MORTGAGE BROKER L.L.C · DUBAI</text>

  <!-- NFC Indicator Top Right -->
  <g transform="translate(910, 66)">
    <rect x="0" y="0" width="76" height="32" rx="16" fill="${isDark ? 'rgba(215,177,88,0.14)' : 'rgba(14,105,84,0.10)'}" stroke="${p.accent}" stroke-opacity="0.55" stroke-width="1"/>
    <text x="38" y="21" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="2" fill="${isDark ? p.accent : p.emerald}">${isDark ? 'NFC' : 'VIP'}</text>
  </g>

  ${
    hasPhoto
      ? circularPortraitOrMonogramSvg({
          clipId: 'cardFrontPhotoClip',
          cx: 896,
          cy: 266,
          r: 82,
          photoDataUrl: staff.photoDataUrl,
          initials,
          ringColor: p.accent,
        })
      : ''
  }

  <!-- Staff Name & Designation -->
  <line x1="64" y1="226" x2="210" y2="226" stroke="${p.accent}" stroke-width="2.5"/>
  <text x="64" y="294" font-family="'Segoe UI', Arial, sans-serif" font-size="${hasPhoto && staff.name.length > 22 ? '38' : '44'}" font-weight="700" fill="${p.ink}">${escXml(staff.name)}</text>
  <text x="64" y="334" font-family="'Segoe UI', Arial, sans-serif" font-size="18" font-weight="600" letter-spacing="2.4" fill="${isDark ? p.accent : p.emerald}">${escXml(staff.designation.toUpperCase())}</text>
  ${staff.nameAr ? `<text x="64" y="368" font-family="'Segoe UI', Arial, sans-serif" font-size="18" fill="${p.muted}">${escXml(staff.nameAr)}</text>` : ''}

  <!-- Direct Contact Matrix -->
  <line x1="64" y1="424" x2="986" y2="424" stroke="${p.ink}" stroke-opacity="0.12" stroke-width="1"/>
  <text x="64" y="468" font-family="'Segoe UI', Arial, sans-serif" font-size="16" font-weight="600" fill="${p.ink}">M  ${escXml(phone)}</text>
  <text x="64" y="502" font-family="'Segoe UI', Arial, sans-serif" font-size="16" fill="${p.muted}">E  ${escXml(email)}</text>
  <text x="64" y="536" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="600" fill="${isDark ? p.accent : p.emerald}">W  ${escXml(BW_COMPANY_PRIMARY_WEBSITE)}</text>

  <!-- Right Regulatory Block -->
  <text x="986" y="468" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="700" fill="${p.ink}">${escXml(BW_FEE_POLICY.toUpperCase())}</text>
  <text x="986" y="498" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="13" fill="${p.muted}">DET Licence ${escXml(BW_DET_LICENCE)} · DUL ${escXml(BW_DUL_NUMBER)}</text>
  <text x="986" y="528" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="12.5" fill="${p.muted}">24 UAE Banking Partners · CBUAE Aligned</text>
  <text x="986" y="588" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="11.5" fill="${p.muted}">${escXml(BW_COMPANY_ADDRESS_LINE1)}, ${escXml(BW_COMPANY_ADDRESS_LINE2)}</text>
  ${staff.empCode ? `<text x="64" y="588" font-family="monospace" font-size="12" fill="${p.muted}">ID: ${escXml(staff.empCode)}</text>` : ''}
</svg>`;
}

/**
 * Print-ready CR80 (1050x662px) Business Card BACK SVG with scannable QR code embedded as PNG data URL.
 */
export function generateBusinessCardBackSvg(
  staff: DigitalCardStaffProfile,
  qrDataUrl: string,
  finish: CardFinishId = 'nfc-metal',
): string {
  const p = CARD_FINISHES[finish];
  const isDark = finish === 'nfc-metal';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1050" height="662" viewBox="0 0 1050 662">
  <defs>
    <linearGradient id="backBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bgSecondary}"/>
      <stop offset="100%" stop-color="${p.bg}"/>
    </linearGradient>
  </defs>
  <rect width="1050" height="662" rx="30" fill="url(#backBg)"/>
  <rect x="24" y="24" width="1002" height="614" rx="22" fill="none" stroke="${p.accent}" stroke-opacity="${isDark ? '0.35' : '0.45'}" stroke-width="1.5"/>

  <!-- Left Brand Pillar -->
  ${crestVectorSvg(84, 152, 92)}
  <text x="84" y="302" font-family="'Georgia', 'Times New Roman', serif" font-size="34" font-weight="700" letter-spacing="6" fill="${p.ink}">BETTERWAY</text>
  <text x="84" y="336" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="700" letter-spacing="4.2" fill="${isDark ? p.accent : p.emerald}">PRIVATE MORTGAGE ADVISORY</text>
  <line x1="84" y1="364" x2="360" y2="364" stroke="${p.accent}" stroke-width="2"/>
  <text x="84" y="406" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" fill="${p.muted}">• 24 UAE Conventional &amp; Islamic Banks</text>
  <text x="84" y="436" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" fill="${p.muted}">• AED 0 Residential Client Broker Fee</text>
  <text x="84" y="466" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" fill="${p.muted}">• CBUAE 50% DBR &amp; LTV Structuring</text>
  <text x="84" y="540" font-family="'Segoe UI', Arial, sans-serif" font-size="13" font-weight="600" fill="${p.ink}">${escXml(BW_COMPANY_NAME)}</text>
  <text x="84" y="566" font-family="'Segoe UI', Arial, sans-serif" font-size="12" fill="${p.muted}">DET Licence ${escXml(BW_DET_LICENCE)} · DUL ${escXml(BW_DUL_NUMBER)} · Dubai, UAE</text>

  <!-- Right Scannable QR Container -->
  <rect x="652" y="128" width="308" height="378" rx="24" fill="${isDark ? '#0F1A2D' : '#FFFFFF'}" stroke="${p.accent}" stroke-width="2"/>
  <rect x="686" y="158" width="240" height="240" rx="16" fill="#FFFFFF"/>
  ${qrDataUrl ? `<image href="${escXml(qrDataUrl)}" x="696" y="168" width="220" height="220"/>` : ''}
  <text x="806" y="436" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="1.8" fill="${isDark ? p.accent : p.emerald}">SCAN FOR INSTANT VCARD</text>
  <text x="806" y="464" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="12.5" fill="${p.muted}">${escXml(staff.name)}</text>
  <text x="806" y="486" text-anchor="middle" font-family="monospace" font-size="11" fill="${p.muted}">/card/${escXml(staff.slug)}</text>
</svg>`;
}

/**
 * Printable CR80 Vertical Office ID Lanyard Badge (662x1050px) SVG with portrait/monogram & scannable QR.
 */
export function generateOfficeIdBadgeSvg(
  staff: DigitalCardStaffProfile,
  qrDataUrl: string,
  finish: CardFinishId = 'nfc-metal',
): string {
  const p = CARD_FINISHES[finish];
  const isDark = finish === 'nfc-metal';
  const initials = computeMonogramInitials(staff.name);
  const badgeRole = staff.role === 'OWNER' ? 'CO-OWNER · MANAGING PARTNER' : 'AUTHORIZED CORPORATE STAFF';
  const empCode = staff.empCode || 'BW-STAFF';
  const phone = formatUaePhone(staff.phone);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="662" height="1050" viewBox="0 0 662 1050">
  <defs>
    <linearGradient id="badgeBg" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0%" stop-color="${p.bg}"/>
      <stop offset="65%" stop-color="${p.bgSecondary}"/>
      <stop offset="100%" stop-color="${isDark ? '#0A332A' : '#E7F3EF'}"/>
    </linearGradient>
    <linearGradient id="badgeTopBar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#0E6954"/>
      <stop offset="50%" stop-color="#D7B158"/>
      <stop offset="100%" stop-color="#0E6954"/>
    </linearGradient>
  </defs>
  <rect width="662" height="1050" rx="34" fill="url(#badgeBg)"/>
  <rect x="0" y="0" width="662" height="16" fill="url(#badgeTopBar)"/>
  <rect x="22" y="22" width="618" height="1006" rx="26" fill="none" stroke="${p.accent}" stroke-opacity="0.45" stroke-width="1.8"/>

  <!-- Lanyard Punch Slot Guide -->
  <rect x="263" y="42" width="136" height="22" rx="11" fill="${isDark ? '#040811' : '#DCD8CE'}" stroke="${p.accent}" stroke-opacity="0.6" stroke-width="1.5"/>

  <!-- Brand Crest & Header -->
  ${crestVectorSvg(156, 94, 48)}
  <text x="218" y="118" font-family="'Georgia', 'Times New Roman', serif" font-size="25" font-weight="700" letter-spacing="4.5" fill="${p.ink}">BETTERWAY</text>
  <text x="218" y="140" font-family="'Segoe UI', Arial, sans-serif" font-size="10.5" font-weight="700" letter-spacing="3.2" fill="${isDark ? p.accent : p.emerald}">MORTGAGE BROKER L.L.C · DUBAI</text>

  <!-- Portrait / Monogram Medallion -->
  ${circularPortraitOrMonogramSvg({
    clipId: 'officeBadgePhotoClip',
    cx: 331,
    cy: 306,
    r: 122,
    photoDataUrl: staff.photoDataUrl,
    initials,
    ringColor: p.accent,
  })}

  <!-- Clearance Pill -->
  <rect x="161" y="454" width="340" height="34" rx="17" fill="${staff.role === 'OWNER' ? 'rgba(215,177,88,0.18)' : 'rgba(14,105,84,0.22)'}" stroke="${p.accent}" stroke-opacity="0.65" stroke-width="1.2"/>
  <text x="331" y="476" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="11.5" font-weight="700" letter-spacing="2.2" fill="${isDark ? p.accent : p.emerald}">${escXml(badgeRole)}</text>

  <!-- Staff Identity -->
  <text x="331" y="538" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="${staff.name.length > 24 ? '28' : '33'}" font-weight="700" fill="${p.ink}">${escXml(staff.name)}</text>
  <text x="331" y="574" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" font-weight="700" letter-spacing="2" fill="${isDark ? p.accent : p.emerald}">${escXml(staff.designation.toUpperCase())}</text>
  <text x="331" y="604" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" fill="${p.muted}">${escXml(staff.department || 'Dubai Headquarters · Advisory & Operations')}</text>

  <!-- Metadata Strip -->
  <line x1="74" y1="634" x2="588" y2="634" stroke="${p.accent}" stroke-opacity="0.3" stroke-width="1"/>
  <text x="92" y="666" font-family="monospace" font-size="13.5" font-weight="700" fill="${p.ink}">ID: ${escXml(empCode)}</text>
  <text x="570" y="666" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="13" fill="${p.muted}">${escXml(phone)}</text>
  <text x="331" y="694" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="13" fill="${p.muted}">${escXml(staff.email)}</text>
  <line x1="74" y1="716" x2="588" y2="716" stroke="${p.accent}" stroke-opacity="0.3" stroke-width="1"/>

  <!-- Bottom Verification QR -->
  <rect x="235" y="738" width="192" height="192" rx="18" fill="#FFFFFF" stroke="${p.accent}" stroke-width="2"/>
  ${qrDataUrl ? `<image href="${escXml(qrDataUrl)}" x="247" y="750" width="168" height="168"/>` : ''}
  <text x="331" y="958" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="11.5" font-weight="700" letter-spacing="1.8" fill="${isDark ? p.accent : p.emerald}">SCAN TO VERIFY STAFF CREDENTIAL</text>
  <text x="331" y="986" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="${p.ink}">${escXml(BW_COMPANY_NAME)}</text>
  <text x="331" y="1008" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-size="11" fill="${p.muted}">DET Licence ${escXml(BW_DET_LICENCE)} · DUL ${escXml(BW_DUL_NUMBER)} · ${escXml(BW_COMPANY_PRIMARY_WEBSITE)}</text>
</svg>`;
}

/** Corporate Outlook / Gmail / Apple Mail / Google Workspace HTML Email Signature. */
export function generateCorporateEmailSignatureHtml(
  staff: DigitalCardStaffProfile,
  origin = getStaffOrigin(),
): string {
  const phone = formatUaePhone(staff.phone);
  const email = staff.email || BW_COMPANY_EMAIL;
  const cardUrl = getStaffPublicCardUrl(staff.slug, origin);
  const vcardUrl = getStaffVcardApiUrl(staff.slug, origin);
  const cleanOrigin = origin.replace(/\/+$/, '');
  const resolvedAvatar =
    staff.avatarUrl && staff.avatarUrl.startsWith('/')
      ? `${cleanOrigin}${staff.avatarUrl}`
      : staff.avatarUrl && /^https?:\/\//i.test(staff.avatarUrl)
        ? staff.avatarUrl
        : '';

  return `<table cellpadding="0" cellspacing="0" border="0" style="font-family:'Segoe UI',Arial,sans-serif;color:#070E1A;border-collapse:collapse;max-width:620px;">
  <tr>
    ${
      resolvedAvatar
        ? `<td style="padding-right:14px;vertical-align:top;">
      <img src="${escXml(resolvedAvatar)}" alt="${escXml(staff.name)}" width="58" height="58" style="width:58px;height:58px;border-radius:29px;object-fit:cover;border:2px solid #D7B158;display:block;" />
    </td>`
        : ''
    }
    <td style="padding-right:16px;border-right:3px solid #D7B158;vertical-align:top;">
      <div style="font-size:16px;font-weight:800;color:#070E1A;letter-spacing:-0.01em;">${escXml(staff.name)}</div>
      <div style="font-size:11.5px;font-weight:700;color:#0E6954;text-transform:uppercase;letter-spacing:0.08em;margin-top:2px;">${escXml(staff.designation)}</div>
      <div style="font-size:11px;font-weight:700;color:#8A6518;margin-top:6px;">${escXml(BW_COMPANY_NAME)}</div>
      <div style="font-size:10px;color:#516075;margin-top:2px;">DET Licence ${escXml(BW_DET_LICENCE)} &middot; DUL ${escXml(BW_DUL_NUMBER)}</div>
    </td>
    <td style="padding-left:16px;vertical-align:top;font-size:12px;line-height:1.65;color:#1E293B;">
      <div><strong>M:</strong> <a href="tel:${escXml((staff.phone || BW_COMPANY_PHONE).replace(/[^\d+]/g, ''))}" style="color:#070E1A;text-decoration:none;">${escXml(phone)}</a></div>
      <div><strong>E:</strong> <a href="mailto:${escXml(email)}" style="color:#070E1A;text-decoration:none;">${escXml(email)}</a></div>
      <div><strong>W:</strong> <a href="https://${BW_COMPANY_PRIMARY_WEBSITE}" style="color:#0E6954;text-decoration:none;font-weight:700;">${BW_COMPANY_PRIMARY_WEBSITE}</a> &nbsp;|&nbsp; <a href="${escXml(cardUrl)}" style="color:#8A6518;text-decoration:none;font-weight:700;">Digital Card</a> &nbsp;|&nbsp; <a href="${escXml(vcardUrl)}" style="color:#0E6954;text-decoration:none;">Save vCard</a></div>
      <div style="font-size:10.5px;color:#516075;margin-top:4px;">${escXml(BW_COMPANY_ADDRESS)} &middot; ${escXml(BW_FEE_POLICY)}</div>
    </td>
  </tr>
</table>`;
}

/** 1584x396 LinkedIn Corporate Cover Banner SVG (right-aligned to clear LinkedIn profile circle). */
export function generateLinkedInBannerSvg(
  staff: DigitalCardStaffProfile,
  finish: CardFinishId = 'nfc-metal',
): string {
  const p = CARD_FINISHES[finish];
  const isDark = finish === 'nfc-metal';
  const hasPhoto = Boolean(staff.photoDataUrl && staff.photoDataUrl.startsWith('data:image/'));
  const initials = computeMonogramInitials(staff.name);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1584" height="396" viewBox="0 0 1584 396">
  <defs>
    <linearGradient id="liBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bg}"/>
      <stop offset="65%" stop-color="${p.bgSecondary}"/>
      <stop offset="100%" stop-color="${isDark ? '#0A3E33' : '#E7F3EF'}"/>
    </linearGradient>
  </defs>
  <rect width="1584" height="396" fill="url(#liBg)"/>
  <rect x="24" y="24" width="1536" height="348" rx="18" fill="none" stroke="${p.accent}" stroke-opacity="0.4" stroke-width="1.5"/>
  <rect x="0" y="384" width="1584" height="12" fill="${p.accent}"/>

  ${crestVectorSvg(540, 134, 114)}
  ${
    hasPhoto
      ? circularPortraitOrMonogramSvg({
          clipId: 'liBannerPhotoClip',
          cx: 760,
          cy: 196,
          r: 86,
          photoDataUrl: staff.photoDataUrl,
          initials,
          ringColor: p.accent,
        })
      : ''
  }
  <text x="1508" y="130" text-anchor="end" font-family="'Georgia', serif" font-size="40" font-weight="700" letter-spacing="8" fill="${p.ink}">BETTERWAY</text>
  <text x="1508" y="166" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="5.5" fill="${isDark ? p.accent : p.emerald}">UAE MORTGAGE ADVISORY · DUBAI</text>
  <line x1="1120" y1="196" x2="1508" y2="196" stroke="${p.accent}" stroke-width="2"/>
  <text x="1508" y="246" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="26" font-weight="700" fill="${p.ink}">${escXml(staff.name)} · ${escXml(staff.designation)}</text>
  <text x="1508" y="286" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" fill="${p.muted}">24 UAE Banking Partners · ${escXml(BW_FEE_POLICY)} · DET ${escXml(BW_DET_LICENCE)} · DUL ${escXml(BW_DUL_NUMBER)}</text>
  <text x="1508" y="324" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="1.4" fill="${isDark ? p.accent : p.emerald}">${escXml(BW_COMPANY_PRIMARY_WEBSITE)}</text>
</svg>`;
}

/** 1920x1080 Zoom / Microsoft Teams / Google Meet Corporate Video Call Backdrop SVG. */
export function generateVideoBackdropSvg(
  staff: DigitalCardStaffProfile,
  finish: CardFinishId = 'nfc-metal',
): string {
  const p = CARD_FINISHES[finish];
  const isDark = finish === 'nfc-metal';
  const hasPhoto = Boolean(staff.photoDataUrl && staff.photoDataUrl.startsWith('data:image/'));
  const initials = computeMonogramInitials(staff.name);
  const textX = hasPhoto ? 260 : 156;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>
    <linearGradient id="vbBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bg}"/>
      <stop offset="60%" stop-color="${p.bgSecondary}"/>
      <stop offset="100%" stop-color="${isDark ? '#0B3F34' : '#E7F3EF'}"/>
    </linearGradient>
  </defs>
  <rect width="1920" height="1080" fill="url(#vbBg)"/>
  <rect x="44" y="44" width="1832" height="992" rx="24" fill="none" stroke="${p.accent}" stroke-opacity="0.3" stroke-width="2"/>
  <line x1="120" y1="100" x2="120" y2="980" stroke="${p.ink}" stroke-opacity="0.06" stroke-width="1"/>
  <line x1="1800" y1="100" x2="1800" y2="980" stroke="${p.ink}" stroke-opacity="0.06" stroke-width="1"/>

  <!-- Top Left Sovereign Crest & Wordmark -->
  ${crestVectorSvg(156, 98, 72)}
  <text x="248" y="132" font-family="'Georgia', serif" font-size="36" font-weight="700" letter-spacing="8" fill="${p.ink}">BETTERWAY</text>
  <text x="248" y="166" font-family="'Segoe UI', Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="5.5" fill="${isDark ? p.accent : p.emerald}">MORTGAGE BROKER L.L.C · DUBAI</text>

  <!-- Top Right Badge -->
  <text x="1760" y="132" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="16" font-weight="700" letter-spacing="2" fill="${isDark ? p.accent : p.emerald}">24 UAE PARTNER BANKS</text>
  <text x="1760" y="162" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="14" fill="${p.muted}">${escXml(BW_FEE_POLICY)} · CBUAE Aligned</text>

  <!-- Bottom Left Identity (clear of speaker head/shoulders) -->
  ${
    hasPhoto
      ? circularPortraitOrMonogramSvg({
          clipId: 'vbPhotoClip',
          cx: 196,
          cy: 932,
          r: 42,
          photoDataUrl: staff.photoDataUrl,
          initials,
          ringColor: p.accent,
        })
      : ''
  }
  <line x1="${textX}" y1="882" x2="${textX + 184}" y2="882" stroke="${p.accent}" stroke-width="3"/>
  <text x="${textX}" y="932" font-family="'Segoe UI', Arial, sans-serif" font-size="34" font-weight="700" fill="${p.ink}">${escXml(staff.name)}</text>
  <text x="${textX}" y="968" font-family="'Segoe UI', Arial, sans-serif" font-size="16" font-weight="600" letter-spacing="2.8" fill="${p.muted}">${escXml(staff.designation.toUpperCase())}</text>

  <!-- Bottom Right Regulatory Footer -->
  <text x="1760" y="936" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="${isDark ? p.accent : p.emerald}">${escXml(BW_COMPANY_PRIMARY_WEBSITE)}</text>
  <text x="1760" y="968" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-size="14" letter-spacing="1.5" fill="${p.muted}">DET Licence ${escXml(BW_DET_LICENCE)} · DUL ${escXml(BW_DUL_NUMBER)}</text>
</svg>`;
}

/** Fetches a same-origin image URL into a base64 `data:image/...` URL for zero-taint SVG & Canvas rasterization. */
export async function fetchImageAsDataUrl(srcUrl?: string | null): Promise<string | null> {
  if (!srcUrl || typeof window === 'undefined' || typeof fetch !== 'function') return null;
  if (srcUrl.startsWith('data:image/')) return srcUrl;
  try {
    const res = await fetch(srcUrl, { credentials: 'same-origin' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Client-side SVG -> High-DPI PNG rasterizer for instant offline download. */
export async function rasterizeSvgToPngBlob(svgString: string, width: number, height: number): Promise<Blob> {
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.drawImage(img, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png', 0.96));
    if (!pngBlob) throw new Error('PNG encoding failed');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------------------------------------------------------------------------
// Zero-Dependency PKZIP Store-Mode Archive Builder (for 1-Click Download All)
// ---------------------------------------------------------------------------
const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32Uint8(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array | string;
}

export function buildZipArchiveUint8(entries: readonly ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = encoder.encode(cleanName);
    const bodyBytes = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    const crc = crc32Uint8(bodyBytes);
    const size = bodyBytes.length;

    // Local file header (30 bytes + filename)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true);
    lhv.setUint16(4, 20, true);
    lhv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lhv.setUint16(8, 0, true); // Store (0 = uncompressed)
    lhv.setUint16(10, 0, true);
    lhv.setUint16(12, 0x4821, true);
    lhv.setUint32(14, crc, true);
    lhv.setUint32(18, size, true);
    lhv.setUint32(22, size, true);
    lhv.setUint16(26, nameBytes.length, true);
    lhv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, bodyBytes);

    // Central directory file header (46 bytes + filename)
    const ch = new Uint8Array(46 + nameBytes.length);
    const chv = new DataView(ch.buffer);
    chv.setUint32(0, 0x02014b50, true);
    chv.setUint16(4, 20, true);
    chv.setUint16(6, 20, true);
    chv.setUint16(8, 0x0800, true);
    chv.setUint16(10, 0, true);
    chv.setUint16(12, 0, true);
    chv.setUint16(14, 0x4821, true);
    chv.setUint32(16, crc, true);
    chv.setUint32(20, size, true);
    chv.setUint32(24, size, true);
    chv.setUint16(28, nameBytes.length, true);
    chv.setUint16(30, 0, true);
    chv.setUint16(32, 0, true);
    chv.setUint16(34, 0, true);
    chv.setUint16(36, 0, true);
    chv.setUint32(38, 0, true);
    chv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + bodyBytes.length;
  }

  let centralSize = 0;
  for (const c of centralParts) centralSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

export function buildZipArchiveBlob(entries: readonly ZipEntryInput[]): Blob {
  const bytes = buildZipArchiveUint8(entries);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
}
