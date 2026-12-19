/**
 * The party sheet: the studio's default sheet template (server side, sharp).
 *
 * 1170×2010 px (3.9×6.7" at 300 dpi): a rounded trim frame in the theme's colours with a dotted
 * band, the title logo (the person's name) top centre between two small decor stickers, 12 big
 * stickers 3 per row in 4 rows, and the @mesticker.fun pill tag at the bottom. Every piece gets
 * the white die-cut outline with a thin grey cut line. The frame is its own full-sheet PNG (the
 * print queue prints it as the sheet's trim); the pieces are print-queue items in inches.
 *
 * Title and decor art: Gemini image on a white background, cut out with the white flood fill.
 */

import sharp from "sharp";
import { borderSticker } from "@/lib/sheet-render";
import { DPI, SHEET_H, SHEET_W } from "@/lib/sheet-layouts";
import { cutoutWhiteBackground } from "@/lib/cutout";
import { generateScene, hasGemini, hasKey } from "@/lib/image-providers";
import { drawIllustration } from "@/lib/generation";
import { TAG_TEXT_MASK } from "@/lib/party-sheet-tag";
import { decorIdeas, partyTheme, type PartyTheme, type RGB } from "@/lib/party-themes";

export const PARTY_STICKERS = 12;
type Box = [number, number, number, number];

// ---------------------------------------------------------------- geometry
const TITLE_BOX: Box = [245, 44, 680, 240];
const DECOR_BOXES: Box[] = [[62, 92, 170, 150], [938, 92, 170, 150]];
/** no title: the two decor stickers share the top band */
const DECOR_BOXES_NO_TITLE: Box[] = [[300, 60, 260, 220], [610, 60, 260, 220]];
const CELL_W = 353, CELL_H = 372, CELL_XS = [55, 408, 761], CELL_Y0 = 300, CELL_GAP = 6;
const TAG_BOX: Box = [395, 1832, 380, 104];
/** each piece fills 96% of its box */
const FILL = 0.96;
const STICKER_BORDER = 0.04;
const ART_BORDER = 0.045;

const cellBox = (i: number): Box => [CELL_XS[i % 3], CELL_Y0 + Math.floor(i / 3) * (CELL_H + CELL_GAP), CELL_W, CELL_H];
const rgb = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`;
const svgPng = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();

// ---------------------------------------------------------------- frame + tag

/** The trim: thick rounded band with white dots, a thin inner line and a light one inside it. */
export function partyFrame(theme: PartyTheme): Promise<Buffer> {
  const { outer, inner, light, dot } = theme.frame;
  const W = SHEET_W, H = SHEET_H;
  const dots: string[] = [];
  for (let x = 60; x < W - 40; x += 78) for (const cy of [19, H - 20]) dots.push(`<circle cx="${x}" cy="${cy}" r="6"/>`);
  for (let y = 70; y < H - 50; y += 78) for (const cx of [19, W - 20]) dots.push(`<circle cx="${cx}" cy="${y}" r="6"/>`);
  return svgPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect x="19" y="19" width="${W - 38}" height="${H - 38}" rx="33" fill="none" stroke="${rgb(outer)}" stroke-width="26"/>
    <rect x="34.5" y="34.5" width="${W - 69}" height="${H - 69}" rx="27.5" fill="none" stroke="${rgb(inner)}" stroke-width="5"/>
    <rect x="41.5" y="41.5" width="${W - 83}" height="${H - 83}" rx="22.5" fill="none" stroke="${rgb(light)}" stroke-width="3"/>
    <g fill="${rgb(dot)}">${dots.join("")}</g>
  </svg>`);
}

/** The @mesticker.fun pill in the theme's colours (just the handle, nothing else), already with its white die-cut edge. */
export async function partyTag(theme: PartyTheme): Promise<Buffer> {
  const { fill, rim, text } = theme.tag;
  const tw = 760, th = 170, s = 2;
  const W = tw * s, H = th * s, r = H / 2;
  const pill = await svgPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" rx="${r}" fill="${rgb(rim)}"/>
    <rect x="${7 * s}" y="${7 * s}" width="${W - 14 * s}" height="${H - 14 * s}" rx="${r - 7 * s}" fill="${rgb(fill)}"/>
  </svg>`);
  const mask = Buffer.from(TAG_TEXT_MASK.split(",")[1], "base64");
  const mm = await sharp(mask).metadata();
  const ink = await sharp({ create: { width: mm.width!, height: mm.height!, channels: 3, background: { r: text[0], g: text[1], b: text[2] } } })
    .joinChannel(mask)
    .png()
    .toBuffer();
  const tag = await sharp(pill)
    .composite([{ input: ink, left: Math.round((W - mm.width!) / 2), top: Math.round((H - mm.height!) / 2) }])
    .png()
    .toBuffer()
    .then((b) => sharp(b).resize(tw, th, { kernel: "lanczos3" }).png().toBuffer());
  const edge = await svgPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw + 36}" height="${th + 36}">
    <rect width="${tw + 36}" height="${th + 36}" rx="${(th + 36) / 2}" fill="rgb(212,208,200)"/>
    <rect x="3" y="3" width="${tw + 30}" height="${th + 30}" rx="${(th + 30) / 2}" fill="#fff"/>
  </svg>`);
  return sharp(edge).composite([{ input: tag, left: 18, top: 18 }]).png().toBuffer();
}

// ---------------------------------------------------------------- title + decor art (Gemini)

const ART_MODEL = "gemini-3-pro-image";

/** One piece of art (title logo or decor) as a trimmed transparent PNG. */
export async function drawArt(prompt: string, aspect: string): Promise<Buffer> {
  // Gemini draws the nicest lettering; OpenAI is the fallback (and the only one when Google is out of credit)
  let img: string | null = null;
  if (hasGemini()) {
    for (const model of [ART_MODEL, undefined]) {
      try {
        img = await generateScene(prompt, [], aspect, model);
        break;
      } catch (e) {
        console.warn(`[party-sheet] Gemini ${model ?? "default"} failed:`, e instanceof Error ? e.message : e);
      }
    }
  }
  if (!img) img = await drawIllustration(prompt, aspect !== "1:1");
  const cut = await cutoutWhiteBackground(img);
  return sharp(Buffer.from(cut.split(",")[1], "base64")).ensureAlpha().trim({ threshold: 10 }).png().toBuffer();
}

export function titlePrompt(title: string, theme: PartyTheme) {
  const chars = title.replace(/\s+/g, "");
  const oneLine = title.length <= 12;
  return (
    `A ${theme.logo} sticker logo: the text "${title}" written ${oneLine ? "on ONE line, left to right" : "on one or two lines"}, big and bold. ` +
    `Spell it exactly "${title}" (${chars.length} letters/characters: ${chars.split("").join("-")}), nothing added, nothing left out, no other words. ` +
    `${oneLine ? "Very wide, short logo. " : ""}Isolated on a plain pure white background, nothing else, no shadow, no border, no frame.`
  );
}
export function decorPrompt(idea: string, theme: PartyTheme) {
  return `One small, cute sticker illustration of ${idea}, in ${theme.palette}, bold clean outlines, bright glossy cartoon finish, simple and readable at a small size. Just the one object, centred, isolated on a plain pure white background, nothing else: no text, no shadow, no border, no frame.`;
}

/** What the title art and the decor art depend on (each is redrawn only when its key changes). */
export const titleArtKey = (title: string, theme: PartyTheme) => JSON.stringify([title, theme.id]);
export const decorArtKey = (decor: [string, string], theme: PartyTheme) => JSON.stringify([decor, theme.id]);

export const artOn = () => hasGemini() || hasKey("openai");

/**
 * Draw the title logo and/or the decor stickers (transparent PNGs, unbordered). Pieces that fail
 * come back null, so the caller can keep the rest and retry those next time.
 */
export async function drawPartyArt(opts: { title: string | null; theme: PartyTheme; decorText?: string | null; need?: { title?: boolean; decor?: [boolean, boolean] } }) {
  const ideas = decorIdeas(opts.theme, opts.decorText);
  const need = opts.need ?? { title: true, decor: [true, true] };
  const safe = (p: Promise<Buffer>) => p.catch((e) => (console.warn("[party-sheet] art failed:", e instanceof Error ? e.message : e), null));
  const [title, d0, d1] = await Promise.all([
    opts.title && need.title ? safe(drawArt(titlePrompt(opts.title, opts.theme), "16:9")) : Promise.resolve(null),
    need.decor?.[0] ? safe(drawArt(decorPrompt(ideas[0], opts.theme), "1:1")) : Promise.resolve(null),
    need.decor?.[1] ? safe(drawArt(decorPrompt(ideas[1], opts.theme), "1:1")) : Promise.resolve(null),
  ]);
  return { title, decor: [d0, d1] as [Buffer | null, Buffer | null] };
}

// ---------------------------------------------------------------- the sheet

export interface PartyPiece {
  kind: "title" | "decor" | "sticker" | "tag";
  /** the bordered piece (the same Buffer object for a repeated sticker, so it's uploaded once) */
  png: Buffer;
  /** where it sits on the sheet, px */
  x: number; y: number; w: number; h: number;
  /** for stickers: which of the inputs it is */
  src?: number;
}

export interface PartySheet {
  /** the finished sheet, white background with the trim on top (1170×2010) */
  sheetPng: Buffer;
  /** the trim alone, full sheet size, transparent elsewhere */
  framePng: Buffer;
  pieces: PartyPiece[];
  /** print-queue placement for each piece, in inches (add the url) */
  items: { n: number; x: number; y: number; w: number; h: number; brand?: true }[];
}

async function fit(png: Buffer, [x, y, w, h]: Box) {
  const m = await sharp(png).metadata();
  const sc = Math.min(w / m.width!, h / m.height!) * FILL;
  const pw = Math.max(1, Math.round(m.width! * sc)), ph = Math.max(1, Math.round(m.height! * sc));
  const placed = await sharp(png).resize(pw, ph, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  return { placed, x: x + Math.floor((w - pw) / 2), y: y + Math.floor((h - ph) / 2), w: pw, h: ph };
}

/**
 * Lay out a party sheet. `stickers` are the sheet's stickers (transparent PNGs; fewer than 12
 * repeat in order). `art` is the title logo and decor (transparent, unbordered; any may be null).
 * `prebordered`: the stickers already have their white die-cut edge.
 */
export async function composePartySheet(opts: { stickers: Buffer[]; theme: PartyTheme | string; art: { title: Buffer | null; decor: (Buffer | null)[] }; decorInCorners?: boolean; prebordered?: boolean }): Promise<PartySheet> {
  if (!opts.stickers.length) throw new Error("No stickers to place");
  const theme = typeof opts.theme === "string" ? partyTheme(opts.theme) : opts.theme;
  const [bordered, title, decor, tag, framePng] = await Promise.all([
    // stickers that already have their die-cut edge (a hand-made sheet's pieces) don't get a second one
    Promise.all(opts.stickers.map((s) => (opts.prebordered ? Promise.resolve(s) : borderSticker(s, STICKER_BORDER)))),
    opts.art.title ? borderSticker(opts.art.title, ART_BORDER) : null,
    Promise.all(opts.art.decor.map((d) => (d ? borderSticker(d, ART_BORDER) : null))),
    partyTag(theme),
    partyFrame(theme),
  ]);

  const plan: { kind: PartyPiece["kind"]; png: Buffer; box: Box; src?: number }[] = [];
  if (title) plan.push({ kind: "title", png: title, box: TITLE_BOX });
  const decorBoxes = title || opts.decorInCorners ? DECOR_BOXES : DECOR_BOXES_NO_TITLE;
  decor.forEach((d, i) => d && i < 2 && plan.push({ kind: "decor", png: d, box: decorBoxes[i] }));
  for (let i = 0; i < PARTY_STICKERS; i++) {
    const src = i % bordered.length;
    plan.push({ kind: "sticker", png: bordered[src], box: cellBox(i), src });
  }
  plan.push({ kind: "tag", png: tag, box: TAG_BOX });

  const placed = await Promise.all(plan.map((p) => fit(p.png, p.box)));
  const sheetPng = await sharp({ create: { width: SHEET_W, height: SHEET_H, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([...placed.map((p) => ({ input: p.placed, left: p.x, top: p.y })), { input: framePng, left: 0, top: 0 }])
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  const inch = (v: number) => Math.round((v / DPI) * 100) / 100;
  const pieces: PartyPiece[] = plan.map((p, i) => ({ kind: p.kind, png: p.png, src: p.src, x: placed[i].x, y: placed[i].y, w: placed[i].w, h: placed[i].h }));
  const items = pieces.map((p, i) => ({ n: i + 1, x: inch(p.x), y: inch(p.y), w: inch(p.w), h: inch(p.h), ...(p.kind === "tag" ? { brand: true as const } : {}) }));
  return { sheetPng, framePng, pieces, items };
}
