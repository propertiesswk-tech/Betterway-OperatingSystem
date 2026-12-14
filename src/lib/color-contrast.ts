/** WCAG contrast helpers, shared by the UI customiser (client) and the saved company look (server). */
function lum(hex: string): number {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const ch = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function relativeLuminance(hex: string): number {
  return lum(hex);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Returns `fg` when it is readable on `bg` (WCAG AA 4.5:1), otherwise the fallback. */
export function readableOr(fg: string, bg: string, fallback: string, min = 4.5): string {
  return contrastRatio(fg, bg) >= min ? fg : fallback;
}
