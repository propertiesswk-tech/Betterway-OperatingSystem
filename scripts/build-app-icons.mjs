// Builds the Betterway OS and Betterway Inside app icons from the OS gem "b" source.
// Run: node scripts/build-app-icons.mjs  (writes into mobile-native/assets, mobile-inside/assets, public/brand)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(root, 'mobile-native/assets/brand/os-gem-source.png');
const S = 1024;

const out = (rel, canvas) => {
  const p = resolve(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, canvas.toBuffer('image/png'));
  console.log('wrote', rel);
};

/** Apple-style continuous-corner squircle path (superellipse n≈5) for previews and splash. */
function squircle(ctx, x, y, size) {
  const n = 5;
  const r = size / 2;
  const cx = x + r;
  const cy = y + r;
  ctx.beginPath();
  for (let i = 0; i <= 360; i++) {
    const t = (i * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const px = cx + r * Math.sign(c) * Math.abs(c) ** (2 / n);
    const py = cy + r * Math.sign(s) * Math.abs(s) ** (2 / n);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Cuts the gem "b" (emerald + gold rim) out of its navy backdrop into a transparent layer. */
function extractGem(img) {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, S, S);
  const data = ctx.getImageData(0, 0, S, S);
  const px = data.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const inBox = x > 270 && x < 760 && y > 185 && y < 835;
      // Navy backdrop has blue >= green; emerald and gold both have green above blue.
      const a = inBox ? Math.max(0, Math.min(1, (px[i + 1] - px[i + 2] + 4) / 22)) : 0;
      px[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(data, 0, 0);
  return c;
}

function teardrop(ctx, tx, ty, cx, cy, r) {
  const a = Math.atan2(ty - cy, tx - cx);
  const t = Math.acos(r / Math.hypot(tx - cx, ty - cy));
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(cx + r * Math.cos(a + t), cy + r * Math.sin(a + t));
  ctx.arc(cx, cy, r, a + t, a - t, false);
  ctx.closePath();
}

/** Flat vector "b" matching the gem's geometry, for Android monochrome and notification icons. */
function vectorB(color = '#FFFFFF') {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(290, 208, 112, 604);
  teardrop(ctx, 512, 350, 548, 606, 190);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  teardrop(ctx, 515, 456, 516, 592, 118);
  ctx.fill();
  return c;
}

function navyBackdrop(ctx) {
  const g = ctx.createRadialGradient(S * 0.5, S * 0.32, 40, S * 0.5, S * 0.55, S * 0.85);
  g.addColorStop(0, '#1B2740');
  g.addColorStop(0.55, '#0E1729');
  g.addColorStop(1, '#070E1A');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
}

/** Soft top sheen used on both icons (the iOS "lit from above" look). */
function sheen(ctx, alpha = 0.10) {
  const g = ctx.createLinearGradient(0, 0, 0, S * 0.55);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S * 0.55);
}

function goldStroke(ctx) {
  const g = ctx.createLinearGradient(0, 200, 0, 840);
  g.addColorStop(0, '#F3DFA2');
  g.addColorStop(0.45, '#D7B158');
  g.addColorStop(1, '#9C7A2E');
  return g;
}

/** Rounded chat bubble with a tail at the lower left. */
function bubblePath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + 250, y + h);
  ctx.bezierCurveTo(x + 210, y + h + 40, x + 150, y + h + 92, x + 92, y + h + 100);
  ctx.bezierCurveTo(x + 128, y + h + 60, x + 140, y + h + 20, x + 132, y + h - 2);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function osIcon(img) {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, S, S);
  sheen(ctx, 0.07);
  return c;
}

function insideIcon(gem) {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  insideBackdrop(ctx);
  drawBubbleScene(ctx, gem);
  sheen(ctx, 0.08);
  return c;
}

function insideBackdrop(ctx) {
  const bg = ctx.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#0F4A3A');
  bg.addColorStop(0.55, '#0A2B2A');
  bg.addColorStop(1, '#070E1A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  const glow = ctx.createRadialGradient(S * 0.5, S * 0.42, 30, S * 0.5, S * 0.45, S * 0.6);
  glow.addColorStop(0, 'rgba(43,190,140,0.28)');
  glow.addColorStop(1, 'rgba(43,190,140,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, S, S);
}

function drawBubbleScene(ctx, gem) {
  const bx = 168;
  const by = 188;
  const bw = 688;
  const bh = 560;
  // drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  bubblePath(ctx, bx, by, bw, bh, 170);
  ctx.fillStyle = 'rgba(8,20,28,0.92)';
  ctx.fill();
  ctx.restore();
  // glass fill
  bubblePath(ctx, bx, by, bw, bh, 170);
  const glass = ctx.createLinearGradient(0, by, 0, by + bh);
  glass.addColorStop(0, 'rgba(255,255,255,0.16)');
  glass.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  glass.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = glass;
  ctx.fill();
  // gold rim
  ctx.lineWidth = 16;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = goldStroke(ctx);
  ctx.stroke();
  // inner hairline highlight
  ctx.save();
  bubblePath(ctx, bx + 14, by + 14, bw - 28, bh - 28, 156);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.stroke();
  ctx.restore();

  // gem "b" inside the bubble
  const scale = 0.68;
  const gw = S * scale;
  const cx = bx + bw / 2;
  const cy = by + bh / 2 + 6;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  ctx.drawImage(gem, cx - gw / 2, cy - gw / 2, gw, gw);
  ctx.restore();

  // unread badge: emerald dot with gold ring, top right of the bubble
  const dx = bx + bw - 36;
  const dy = by + 36;
  ctx.beginPath();
  ctx.arc(dx, dy, 62, 0, Math.PI * 2);
  ctx.fillStyle = goldStroke(ctx);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(dx, dy, 48, 0, Math.PI * 2);
  const dot = ctx.createRadialGradient(dx - 14, dy - 16, 4, dx, dy, 48);
  dot.addColorStop(0, '#4FE3B0');
  dot.addColorStop(1, '#0E8A63');
  ctx.fillStyle = dot;
  ctx.fill();
}

/** Same artwork shrunk into Android's 66% adaptive-icon safe zone on transparency. */
function adaptiveFrom(fg, scale = 0.62) {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  const w = S * scale;
  ctx.drawImage(fg, (S - w) / 2, (S - w) / 2, w, w);
  return c;
}

function insideForeground(gem) {
  // Bubble + gem only, no backdrop (Android draws #070E1A behind it).
  const c = createCanvas(S, S);
  drawBubbleScene(c.getContext('2d'), gem);
  return c;
}

function insideNotification(gem) {
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  bubblePath(ctx, 168, 188, 688, 560, 170);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  const gw = S * 0.68;
  ctx.drawImage(vectorB(), 168 + 344 - gw / 2, 188 + 286 - gw / 2, gw, gw);
  return c;
}

function rounded(icon, size) {
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  squircle(ctx, 0, 0, size);
  ctx.clip();
  ctx.drawImage(icon, 0, 0, size, size);
  return c;
}

function resized(icon, size) {
  const c = createCanvas(size, size);
  c.getContext('2d').drawImage(icon, 0, 0, size, size);
  return c;
}

const img = await loadImage(SRC);
const gem = extractGem(img);
const os = osIcon(img);
const inside = insideIcon(gem);

out('mobile-native/assets/icon.png', os);
out('mobile-native/assets/adaptive-foreground.png', adaptiveFrom(gem, 0.86));
out('mobile-native/assets/adaptive-monochrome.png', adaptiveFrom(vectorB(), 0.86));
out('mobile-native/assets/splash-icon.png', rounded(os, 512));
out('mobile-native/assets/favicon.png', rounded(os, 48));

out('mobile-inside/assets/icon.png', inside);
out('mobile-inside/assets/adaptive-foreground.png', adaptiveFrom(insideForeground(gem), 0.78));
out('mobile-inside/assets/adaptive-monochrome.png', adaptiveFrom(insideNotification(gem), 0.78));
out('mobile-inside/assets/notification-icon.png', insideNotification(gem));
out('mobile-inside/assets/splash-icon.png', rounded(inside, 512));
out('mobile-inside/assets/favicon.png', rounded(inside, 48));

out('public/brand/betterway-os-ios-icon-3d.png', rounded(os, 1024));
out('public/brand/betterway-inside-ios-icon-3d.png', rounded(inside, 1024));
out('public/brand/betterway-inside-icon-192.png', resized(inside, 192));
out('public/brand/betterway-inside-icon-512.png', resized(inside, 512));
