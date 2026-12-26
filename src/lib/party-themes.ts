/**
 * Themes for the party sheet (the default studio sheet): the trim's colours, the @mesticker.fun
 * tag's colours, and how the title logo and the two corner decor stickers are drawn.
 * Client-safe (no sharp): the studio page lists these.
 */

import { isTrim, TRIMS, type Trim } from "@/lib/trims";

export type RGB = [number, number, number];

export interface PartyTheme {
  id: string;
  name: string;
  /** trim: thick outer band, thin inner line, light inner line, dots on the band */
  frame: { outer: RGB; inner: RGB; light: RGB; dot: RGB };
  /** the @mesticker.fun pill: fill, rim (and its two dots), text */
  tag: { fill: RGB; rim: RGB; text: RGB };
  /** lettering style for the title logo */
  logo: string;
  /** colours in words, for the decor art */
  palette: string;
  /** the two corner decor stickers when the owner doesn't name their own */
  decor: [string, string];
  /** the trim's pattern (trims.ts); none = the original dots */
  trim?: Trim;
  /** "logo" = the name in our logo's letters (the default for new sheets); "own" = drawn in `logo`'s style */
  lettering?: "logo" | "own";
  /** one of ours with another trim: whose corner art it shares */
  from?: string;
}

export const PARTY_THEMES: PartyTheme[] = [
  {
    id: "classic",
    name: "Classic",
    frame: { outer: [124, 92, 252], inner: [255, 107, 157], light: [236, 228, 255], dot: [255, 255, 255] },
    tag: { fill: [26, 19, 37], rim: [255, 107, 157], text: [255, 255, 255] },
    logo: "fun chunky glossy bubble-letter logo in a purple-to-pink gradient with a dark purple outline and a few tiny sparkles",
    palette: "purple, hot pink and white",
    decor: ["a glossy pink star with little sparkles", "a shiny purple heart with a sparkle"],
  },
  {
    id: "groovy70s",
    name: "Groovy 70s",
    frame: { outer: [226, 112, 38], inner: [214, 160, 40], light: [246, 222, 180], dot: [255, 255, 255] },
    tag: { fill: [120, 66, 30], rim: [214, 160, 40], text: [255, 243, 220] },
    logo: "groovy 1970s logo in big chunky retro bubble letters with an orange, mustard yellow and brown rainbow stripe, cream outline, two tiny daisies at the ends",
    palette: "orange, mustard yellow, brown and cream",
    decor: ["a flower-power peace sign made of daisies", "a vinyl record with an orange label"],
  },
  {
    id: "rock",
    name: "Rock & roll",
    frame: { outer: [120, 28, 36], inner: [214, 168, 60], light: [244, 222, 200], dot: [255, 255, 255] },
    tag: { fill: [28, 22, 24], rim: [214, 168, 60], text: [255, 236, 200] },
    logo: "classic 70s rock-band logo in chrome metal letters with a red-orange sunset gradient and a yellow lightning bolt underneath",
    palette: "burgundy, gold, black and chrome",
    decor: ["an electric guitar", "a yellow lightning bolt"],
  },
  {
    id: "baseball",
    name: "Baseball",
    frame: { outer: [22, 62, 170], inner: [255, 108, 20], light: [210, 224, 250], dot: [255, 255, 255] },
    tag: { fill: [22, 62, 170], rim: [255, 108, 20], text: [255, 255, 255] },
    logo: "vintage baseball team script logo in royal blue with an orange outline and a swoosh tail underline",
    palette: "royal blue, orange and white",
    decor: ["a baseball with red stitching", "a wooden baseball bat"],
  },
  {
    id: "hearts",
    name: "Blush & gold",
    frame: { outer: [236, 150, 170], inner: [212, 170, 90], light: [252, 230, 236], dot: [255, 255, 255] },
    tag: { fill: [150, 60, 90], rim: [212, 170, 90], text: [255, 240, 244] },
    logo: "romantic logo in plump blush-pink bubble letters with a gold outline and tiny hearts",
    palette: "blush pink, rose and gold",
    decor: ["a shiny red heart with a gold outline", "a pink love-letter envelope with a heart seal"],
  },
  {
    id: "comic",
    name: "Comic hero",
    frame: { outer: [214, 40, 40], inner: [255, 204, 0], light: [255, 240, 200], dot: [255, 255, 255] },
    tag: { fill: [24, 52, 150], rim: [255, 204, 0], text: [255, 255, 255] },
    logo: "bold comic-book title logo in chunky italic yellow letters with a thick red outline, a dark blue drop shadow and a burst of action lines behind",
    palette: "bold red, bright yellow and royal blue",
    decor: ["a comic-book action burst shape in red and yellow, no letters", "a gold star with a lightning bolt"],
  },
  {
    id: "holiday",
    name: "Holiday",
    frame: { outer: [196, 40, 48], inner: [40, 120, 70], light: [244, 226, 210], dot: [255, 255, 255] },
    tag: { fill: [30, 90, 55], rim: [214, 170, 60], text: [255, 245, 230] },
    logo: "festive Christmas logo in candy-cane red and white striped letters with snow on top and a sprig of holly",
    palette: "Christmas red, pine green, gold and white",
    decor: ["a decorated Christmas tree with a gold star", "a red present with a gold bow"],
  },
];

export const DEFAULT_PARTY_THEME = "classic";
/** A sheet's theme: one of ours by id, or its own (made from the photo, stored on the sheet as JSON). */
export function partyTheme(id: unknown): PartyTheme {
  const own = typeof id === "string" && id.startsWith("{") ? parseTheme(id) : null;
  return own ?? PARTY_THEMES.find((t) => t.id === id) ?? PARTY_THEMES.find((t) => t.id === DEFAULT_PARTY_THEME)!;
}

// ---------------------------------------------------------------- a sheet's own theme

const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast ratio, 1 to 21 */
export const contrast = (a: RGB, b: RGB) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const WHITE: RGB = [255, 255, 255], INK: RGB = [28, 22, 30];
const mix = (a: RGB, b: RGB, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB;
/** Move a colour toward black or white, a bit at a time, until it stands out enough from `bg`. */
function standOut(c: RGB, bg: RGB, min: number): RGB {
  const to: RGB = lum(bg) > 0.3 ? [0, 0, 0] : WHITE;
  let out = c;
  for (let i = 1; i <= 20 && contrast(out, bg) < min; i++) out = mix(c, to, i / 20);
  return out;
}
const toRgb = (v: unknown): RGB | null => {
  if (Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) return v.map(Math.round) as RGB;
  const m = typeof v === "string" ? v.trim().match(/^#?([0-9a-f]{6})$/i) : null;
  return m ? ([0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as RGB) : null;
};
const words = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/["\\{}<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n) : "");
/** a short stable id from the content, so art and trims are cached per theme and never mix with ours */
function hash(s: string) {
  let a = 0x811c9dc5, b = 0x1000193;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ s.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** Check a made-up theme and fix its colours so the trim, its dots and the tag always read well when printed. */
export function sceneTheme(t: { trim?: unknown; lettering?: unknown; name?: unknown; logo?: unknown; palette?: unknown; decor?: unknown; frame?: Record<string, unknown>; tag?: Record<string, unknown> }): PartyTheme | null {
  const outer0 = toRgb(t.frame?.outer);
  const logo = words(t.logo, 220), palette = words(t.palette, 90);
  const decor = Array.isArray(t.decor) ? t.decor.map((d) => words(d, 90)).filter(Boolean) : [];
  if (!outer0 || !logo || !palette || decor.length < 2) return null;
  const outer = standOut(outer0, WHITE, 2.4); // a trim you can see on white paper
  const inner = standOut(toRgb(t.frame?.inner) ?? [214, 170, 90], outer, 1.5);
  const light = mix(toRgb(t.frame?.light) ?? mix(outer, WHITE, 0.8), WHITE, 0.15);
  const dot0 = toRgb(t.frame?.dot) ?? WHITE;
  const dot = contrast(dot0, outer) >= 2.4 ? dot0 : WHITE;
  const fill = toRgb(t.tag?.fill) ?? mix(outer, [0, 0, 0], 0.4);
  const text0 = toRgb(t.tag?.text) ?? WHITE;
  const text = contrast(text0, fill) >= 4.5 ? text0 : contrast(WHITE, fill) >= contrast(INK, fill) ? WHITE : INK;
  const rim = standOut(toRgb(t.tag?.rim) ?? inner, fill, 1.5);
  const body = { name: words(t.name, 40) || "Your scene", frame: { outer, inner, light, dot }, tag: { fill, rim, text }, logo, palette, decor: [decor[0], decor[1]] as [string, string] };
  // no pattern asked for: one that depends on the theme, so sheets don't all get the same
  const seed = hash(JSON.stringify(body));
  const more = { trim: isTrim(t.trim) ? t.trim : TRIMS[parseInt(seed.slice(0, 6), 36) % TRIMS.length], lettering: t.lettering === "own" ? ("own" as const) : ("logo" as const) };
  return { id: `scene-${hash(JSON.stringify({ ...body, ...more }))}`, ...body, ...more };
}
/** How a sheet's own theme is stored (studio_sheets.theme): JSON without the id, which comes from the content. */
export const themeText = (t: PartyTheme) => JSON.stringify({ name: t.name, frame: t.frame, tag: t.tag, logo: t.logo, palette: t.palette, decor: t.decor, trim: t.trim, lettering: t.lettering, from: t.from });
function parseTheme(json: string): PartyTheme | null {
  try {
    const t = JSON.parse(json) as PartyTheme;
    const rgbs = [t.frame?.outer, t.frame?.inner, t.frame?.light, t.frame?.dot, t.tag?.fill, t.tag?.rim, t.tag?.text];
    if (!rgbs.every(toRgb) || !t.logo || !t.palette || !(t.decor?.length >= 2)) return null;
    return { ...t, trim: isTrim(t.trim) ? t.trim : undefined, id: `scene-${hash(json)}` };
  } catch {
    return null;
  }
}
export const isSceneTheme = (theme: string | null | undefined) => !!theme?.startsWith("{");

/** One of our own themes with another trim (and colours from the photo), as stored on a sheet. */
export function dressTheme(id: string, change: { trim: Trim; frame?: PartyTheme["frame"]; tag?: PartyTheme["tag"] }): string {
  const t = partyTheme(id);
  return themeText({ ...t, ...change, lettering: "logo", from: t.from ?? t.id });
}
/** A pattern at random, not one of `avoid` (their last sheets) when there's another. */
export function pickTrim(from: readonly Trim[] = TRIMS, avoid: (Trim | undefined)[] = []): Trim {
  const list = from.filter((t) => !avoid.includes(t)), all = list.length ? list : from.length ? from : TRIMS;
  return all[Math.floor(Math.random() * all.length)];
}

/** The sheet's title by default: the people's names, from the project name ("Mom: Japan trip" → "Mom"). */
export function defaultTitle(projectName: string): string {
  return projectName
    .split(/[:(|–—]| - /)[0]
    .replace(/\b(project|sheet|stickers?|gift)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

/** The owner's own decor ideas ("scissors, a football") or the theme's two. */
export function decorIdeas(theme: PartyTheme, custom?: string | null): [string, string] {
  const own = (custom ?? "").split(/,| and /).map((s) => s.trim()).filter(Boolean);
  return [own[0] ?? theme.decor[0], own[1] ?? theme.decor[1]];
}
