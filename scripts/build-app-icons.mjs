// Builds the Betterway OS and Betterway Inside app icons from the Corporate Brand Kit.
// Sources (mobile-native/assets/brand/kit/, rendered from the kit's vector PDFs):
//   os-badge / os-mark / os-mark-white              Brand Mark (b + house)
//   inside-badge / inside-mark / inside-mark-white  Calling App, Wi-Fi edition
// Run: node scripts/build-app-icons.mjs  (writes into mobile-native/assets, mobile-inside/assets, public/brand)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const kit = (name) => loadImage(resolve(root, 'mobile-native/assets/brand/kit', `${name}.png`));

/** Kit badge navy; also the adaptive-icon background colour in both app.json files. */
const NAVY = '#0B1A2F';
const S = 1024;

const out = (rel, canvas) => {
  const p = resolve(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, canvas.toBuffer('image/png'));
  console.log('wrote', rel);
};

/** The kit badge (navy, gold rim, rounded) scaled onto a square canvas. */
function badge(img, size) {
  const c = createCanvas(size, size);
  c.getContext('2d').drawImage(img, 0, 0, size, size);
  return c;
}

/**
 * Adaptive-icon layer: the mark centred on a 1024 canvas. Android shows the middle 72/108 and masks it
 * (circle, squircle…), so the mark is kept inside the safe zone; `height` is its share of the canvas.
 */
function adaptive(mark, height) {
  const c = createCanvas(S, S);
  const h = S * height;
  const w = (mark.width / mark.height) * h;
  c.getContext('2d').drawImage(mark, (S - w) / 2, (S - h) / 2, w, h);
  return c;
}

/** Full-bleed legacy icon: navy square with the mark, for launchers without adaptive icons. */
function fullBleed(mark, height) {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, S, S);
  ctx.drawImage(adaptive(mark, height), 0, 0);
  return c;
}

const [osBadge, osMark, osWhite, inBadge, inMark, inWhite] = await Promise.all(
  ['os-badge', 'os-mark', 'os-mark-white', 'inside-badge', 'inside-mark', 'inside-mark-white'].map(kit),
);

// Betterway OS
out('mobile-native/assets/icon.png', fullBleed(osMark, 0.66));
out('mobile-native/assets/adaptive-foreground.png', adaptive(osMark, 0.44));
out('mobile-native/assets/adaptive-monochrome.png', adaptive(osWhite, 0.44));
out('mobile-native/assets/splash-icon.png', badge(osBadge, 512));
out('mobile-native/assets/favicon.png', badge(osBadge, 48));
out('mobile-native/assets/brand/inside-icon.png', badge(inBadge, 256));

// Betterway Inside
out('mobile-inside/assets/icon.png', fullBleed(inMark, 0.66));
out('mobile-inside/assets/adaptive-foreground.png', adaptive(inMark, 0.44));
out('mobile-inside/assets/adaptive-monochrome.png', adaptive(inWhite, 0.44));
out('mobile-inside/assets/notification-icon.png', adaptive(inWhite, 0.72));
out('mobile-inside/assets/splash-icon.png', badge(inBadge, 512));
out('mobile-inside/assets/favicon.png', badge(inBadge, 48));

// Download pages, Apps screen and onboarding kits
out('public/brand/betterway-os-ios-icon-3d.png', badge(osBadge, 1024));
out('public/brand/betterway-inside-ios-icon-3d.png', badge(inBadge, 1024));
out('public/brand/betterway-inside-icon-192.png', badge(inBadge, 192));
out('public/brand/betterway-inside-icon-512.png', badge(inBadge, 512));
