import sharp from "sharp";
import glyphs from "@/lib/logo-glyphs.json";
import type { PartyTheme, RGB } from "@/lib/party-themes";

/**
 * The name on a sheet, lettered like the MeSticker logo: fat, bouncy bubble letters in two bright
 * colours with a dark outline, a soft shade and a shine. Drawn in code (no AI), so it's instant,
 * free and always spelled right. The two colours come from the sheet's theme.
 * Letters: DynaPuff Bold (SIL Open Font License), as outlines in logo-glyphs.json ([width, path]).
 */
const G = glyphs as unknown as Record<string, [number, string]>;

const clean = (t: string) => t.normalize("NFC").replace(/[‘`´]/g, "'").replace(/\s+/g, " ").trim();
/** Can we letter this ourselves? (not Hebrew, emoji…: those are drawn) */
export const canLetter = (title: string) => !!clean(title) && [...clean(title)].every((c) => c === " " || !!G[c]);

// ---------------------------------------------------------------- colours

type HSL = [number, number, number];
const hsl = ([r, g, b]: RGB): HSL => {
  const [x, y, z] = [r / 255, g / 255, b / 255], hi = Math.max(x, y, z), lo = Math.min(x, y, z), d = hi - lo, l = (hi + lo) / 2;
  if (!d) return [0, 0, l];
  const h = hi === x ? ((y - z) / d + 6) % 6 : hi === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
};
const fromHsl = ([h, s, l]: HSL): RGB => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
};
/** The same colour, bright enough for bubble letters; null for a grey, black or white. */
const bright = (c: RGB): HSL | null => {
  const [h, s, l] = hsl(c);
  if (s < 0.22 || l > 0.93 || l < 0.05) return null;
  return [h, Math.max(0.8, s), Math.min(0.62, Math.max(h > 40 && h < 70 ? 0.5 : 0.54, l))];
};
const apart = (a: HSL, b: HSL) => Math.min(Math.abs(a[0] - b[0]), 360 - Math.abs(a[0] - b[0]));
const PINK: HSL = [342, 1, 0.62], SUN: HSL = [47, 1, 0.5];

/** Two colours that differ clearly, from the theme; the logo's own yellow or pink fills in. */
export function titleColours(theme: PartyTheme): [HSL, HSL] {
  const { outer, inner, dot, light } = theme.frame;
  const own = [outer, inner, dot, theme.tag.rim, theme.tag.fill, light].map(bright).filter((c): c is HSL => !!c);
  const a = own[0] ?? PINK;
  return [a, own.find((c) => apart(a, c) >= 35) ?? (apart(a, SUN) >= 35 ? SUN : PINK)];
}

// ---------------------------------------------------------------- lettering

const TILT = [-5, 3, -2, 4, -3, 2], HOP = [0, 26, -14, 18, -8, 22];
const css = (c: HSL, dl = 0) => { const [r, g, b] = fromHsl([c[0], c[1], Math.min(0.97, Math.max(0.03, c[2] + dl))]); return `rgb(${r},${g},${b})`; };

interface Line { letters: { ch: string; x: number; word: number; at: number }[]; width: number }
function setLine(text: string, word0: number): Line {
  let x = 0, word = word0, at = 0;
  const letters: Line["letters"] = [];
  for (const ch of text) {
    if (ch === " ") { x += 250; word++; at = 0; continue; }
    letters.push({ ch, x, word, at: at++ });
    x += G[ch][0] + 34;
  }
  return { letters, width: x };
}

const BOX = 680 / 218; // the title's place on the sheet: break a long name in two when it comes out bigger
const LEAD = 900;
function breakLines(t: string): string[] {
  const size = (ls: string[]) => Math.min(BOX / (Math.max(...ls.map((l) => setLine(l, 0).width)) + 320), 1 / (ls.length * LEAD + 380));
  const w = t.split(" ");
  let best = [t];
  for (let i = 1; i < w.length; i++) {
    const two = [w.slice(0, i).join(" "), w.slice(i).join(" ")];
    if (size(two) > size(best)) best = two;
  }
  return best;
}

const star = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x + r * 0.16} ${y - r * 0.16} ${x + r} ${y}Q${x + r * 0.16} ${y + r * 0.16} ${x} ${y + r}Q${x - r * 0.16} ${y + r * 0.16} ${x - r} ${y}Q${x - r * 0.16} ${y - r * 0.16} ${x} ${y - r}Z`;

export async function logoTitle(title: string, theme: PartyTheme): Promise<Buffer> {
  const text = clean(title), lines = breakLines(text), words = text.split(" ");
  const [A, B] = titleColours(theme);
  // two lines: a colour each. One line, like "Me" + "Sticker": the first bit in one colour and the rest in the other; whole words when there are several
  const head = words.length === 1 && text.length > 3 ? Math.max(1, Math.round(text.length * 0.3)) : text.length;
  const colour = (word: number, at: number, line: number) => (lines.length > 1 ? (line ? B : A) : words.length > 1 ? (word % 2 ? B : A) : at < head ? A : B);
  const ink = css([A[0], Math.min(0.75, A[1]), 0.13]);

  let word = 0;
  const set = lines.map((l) => { const s = setLine(l, word); word += l.split(" ").length; return s; });
  const wide = Math.max(...set.map((s) => s.width)), pad = 260;
  const W = wide + pad * 2, H = lines.length * LEAD + pad * 2 + 120;
  const defs: string[] = [], back: string[] = [], front: string[] = [];
  let n = 0;
  set.forEach((s, li) => {
    const x0 = pad + (wide - s.width) / 2, y0 = pad + 760 + li * LEAD;
    for (const { ch, x, word: w, at } of s.letters) {
      const [adv, d] = G[ch], c = colour(w, at, li), i = n++, k = i % 6;
      const place = `transform="translate(${x0 + x} ${y0 + HOP[k]}) rotate(${TILT[k]} ${adv / 2} -350) skewX(-5)"`;
      defs.push(
        `<linearGradient id="g${i}" gradientUnits="userSpaceOnUse" x1="0" y1="-740" x2="0" y2="40"><stop offset="0" stop-color="${css(c, 0.09)}"/><stop offset=".55" stop-color="${css(c)}"/><stop offset="1" stop-color="${css(c, -0.09)}"/></linearGradient>` +
        // the shine: a crescent just inside the top left edge, fading out halfway down
        `<mask id="m${i}" maskUnits="userSpaceOnUse" x="-100" y="-1100" width="${adv + 200}" height="1500"><path d="${d}" fill="#fff" stroke="#000" stroke-width="44"/><path d="${d}" transform="translate(40 62)" fill="#000" stroke="#000" stroke-width="16"/><rect x="-100" y="-330" width="${adv + 200}" height="700" fill="#000"/></mask>`
      );
      back.push(`<path ${place} d="${d}" fill="${ink}" stroke="${ink}" stroke-width="170" stroke-linejoin="round"/>`);
      front.push(
        `<g ${place}><path d="${d}" fill="${ink}" stroke="${ink}" stroke-width="92" stroke-linejoin="round"/>` +
        `<path d="${d}" fill="url(#g${i})" stroke="url(#g${i})" stroke-width="22" stroke-linejoin="round"/>` +
        `<rect x="-100" y="-1100" width="${adv + 200}" height="1500" fill="#fff" fill-opacity=".92" mask="url(#m${i})"/></g>`
      );
    }
  });
  // two sparkles tucked against the first and the last letter (touching their outline, so it's one sticker)
  const last = set[set.length - 1];
  const twinkle = star(pad + (wide - set[0].width) / 2 - 50, pad + 130, 125) + star(pad + (wide + last.width) / 2 + 10, pad + 760 + (set.length - 1) * LEAD + 20, 110);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${Math.round(Math.min(1800, W * 0.5))}"><defs>${defs.join("")}</defs>
    <g transform="rotate(-3 ${W / 2} ${H / 2})"><path d="${twinkle}" fill="${ink}" stroke="${ink}" stroke-width="80" stroke-linejoin="round"/>${back.join("")}${front.join("")}<path d="${twinkle}" fill="${css(SUN, 0.06)}"/></g></svg>`;
  return sharp(Buffer.from(svg), { limitInputPixels: false }).png().trim({ threshold: 10 }).toBuffer();
}
