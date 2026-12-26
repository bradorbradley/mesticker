import sharp from "sharp";
import type { RGB } from "@/lib/party-themes";

/**
 * The strong colours in a photo (clothes, sky, decor…), biggest first, made vivid enough to print as a
 * trim. Greys, black, white and anything in the range of skin, hair or bare wood are left out: a
 * sheet's colours never come from how someone looks. Empty for a photo without strong colours.
 */
export interface PhotoColour { rgb: RGB; share: number }
export interface PhotoPalette { strong: PhotoColour[]; /** is this hue anywhere in the photo to speak of? (skin and wood tones count here) */ has: (hue: number) => boolean }
export const NO_PALETTE: PhotoPalette = { strong: [], has: () => false };

const toHsl = (r: number, g: number, b: number): [number, number, number] => {
  const hi = Math.max(r, g, b) / 255, lo = Math.min(r, g, b) / 255, d = hi - lo, l = (hi + lo) / 2;
  if (!d) return [0, 0, l];
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const h = hi === x ? ((y - z) / d + 6) % 6 : hi === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
};
const toRgb = (h: number, s: number, l: number): RGB => {
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
};
export const hueOf = (c: RGB) => toHsl(...c)[0];
export const greyish = (c: RGB) => { const hi = Math.max(...c), lo = Math.min(...c); return hi - lo < 34; };
export const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

export async function photoColours(photo: Buffer, max = 5): Promise<PhotoPalette> {
  const { data, info } = await sharp(photo).rotate().resize(120, 120, { fit: "inside" }).flatten({ background: "#fff" }).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const N = 24, bins = Array.from({ length: N }, () => ({ w: 0, n: 0, x: 0, y: 0, s: 0, l: 0 }));
  const seen = new Array<number>(N).fill(0);
  const total = info.width * info.height;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]], [h, s, l] = toHsl(r, g, b), chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    if (chroma < 0.075 || l < 0.08 || l > 0.94) continue; // muted clothes count (a sage hoodie), greys don't
    seen[Math.floor((h / 360) * N) % N] += 1 / total;
    // skin, lips, hair, wood: only a clearly vivid red or orange gets past
    if ((h <= 14 || h >= 340) && !(chroma >= 0.5 && s >= 0.7)) continue;
    if (h > 14 && h <= 50 && !(chroma >= 0.66 && s >= 0.86)) continue;
    if (h > 50 && h <= 68 && chroma < 0.4) continue; // lamp light on a wall
    const k = bins[Math.floor((h / 360) * N) % N], t = (h * Math.PI) / 180;
    k.w += chroma; k.n++; k.x += Math.cos(t) * chroma; k.y += Math.sin(t) * chroma; k.s += s; k.l += l;
  }
  const out: { h: number; rgb: RGB; share: number }[] = [];
  for (const k of [...bins].sort((a, b) => b.w - a.w)) {
    const share = k.n / total;
    if (share < 0.015 || out.length >= max) continue;
    const h = ((Math.atan2(k.y, k.x) * 180) / Math.PI + 360) % 360;
    if (out.some((o) => hueGap(o.h, h) < 24)) continue;
    out.push({ h, share, rgb: toRgb(h, Math.max(0.62, k.s / k.n), Math.min(0.56, Math.max(0.3, k.l / k.n))) });
  }
  return { strong: out.map(({ rgb, share }) => ({ rgb, share })), has: (h) => { const k = Math.floor((((h % 360) + 360) % 360) / (360 / N)); return seen[k] + seen[(k + 1) % N] + seen[(k + N - 1) % N] >= 0.02; } };
}
export const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
