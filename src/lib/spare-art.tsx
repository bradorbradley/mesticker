import { ImageResponse } from "next/og";
import sharp from "sharp";
import type { PartyTheme } from "@/lib/party-themes";

/**
 * Our own title and corner stickers, made without any AI: used when the drawing is refused every
 * time, so a sheet never goes out with a piece missing.
 */
const css = (c: readonly number[]) => `rgb(${c.slice(0, 3).join(",")})`;
const dark = (c: readonly number[]) => c.map((v) => Math.round(v * 0.35));

/** The shape of a picture, grown by about `px` pixels, in one colour. */
async function grown(mask: Buffer, w: number, h: number, px: number, color: readonly number[]) {
  const a = await sharp(mask, { raw: { width: w, height: h, channels: 1 } }).blur(px / 1.6).linear(12, -150).extractChannel(0).raw().toBuffer();
  return sharp({ create: { width: w, height: h, channels: 3, background: css(color) } }).joinChannel(a, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
}

export async function spareTitle(title: string, theme: PartyTheme): Promise<Buffer> {
  const w = 1200, h = 420, size = Math.min(250, Math.floor(1700 / Math.max(4, title.length)));
  const res = new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size, letterSpacing: size * 0.06, color: "black" }}>{title}</div>, { width: w, height: h });
  const mask = await sharp(Buffer.from(await res.arrayBuffer())).ensureAlpha().extractChannel(3).raw().toBuffer();
  const out = await sharp(await grown(mask, w, h, 26, dark(theme.frame.outer))).composite([{ input: await grown(mask, w, h, 8, theme.frame.outer) }]).png().toBuffer();
  return sharp(out).trim({ threshold: 10 }).png().toBuffer();
}

export async function spareDecor(i: number, theme: PartyTheme): Promise<Buffer> {
  const { outer, inner } = theme.frame;
  const star = Array.from({ length: 10 }, (_, k) => {
    const r = k % 2 ? 190 : 380, a = (k * Math.PI) / 5 - Math.PI / 2;
    return `${512 + r * Math.cos(a)},${530 + r * Math.sin(a)}`;
  }).join(" ");
  const shape = i ? `<path d="M512 880C120 600 130 230 350 220c90-4 140 60 162 110 22-50 72-114 162-110 220 10 230 380-162 660z"` : `<polygon points="${star}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${shape} fill="${css(i ? outer : inner)}" stroke="${css(dark(outer))}" stroke-width="44" stroke-linejoin="round"/><circle cx="440" cy="500" r="26"/><circle cx="584" cy="500" r="26"/><path d="M450 570q62 70 124 0" fill="none" stroke="#000" stroke-width="20" stroke-linecap="round"/></svg>`;
  return sharp(Buffer.from(svg)).png().trim({ threshold: 10 }).toBuffer();
}
