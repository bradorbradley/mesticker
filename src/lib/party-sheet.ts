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

import { onGoogle } from "@/lib/ai";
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
const TITLE_BOX: Box = [245, 40, 680, 218];
const DECOR_BOXES: Box[] = [[62, 78, 170, 150], [938, 78, 170, 150]];
/** no title: the two decor stickers share the top band */
const DECOR_BOXES_NO_TITLE: Box[] = [[300, 60, 260, 220], [610, 60, 260, 220]];
const TAG_BOX: Box = [405, 1858, 360, 100];
/**
 * The 12 stickers: 4 rows of 3 between the top band and the tag. Each row is as tall as the space
 * allows; within a row the stickers get width in proportion to their shape (a wide motorcycle gets
 * more than a tall pose), spread evenly. Boxes are the stickers' cut lines (trimmed tight), and
 * neighbouring cut lines stay at least GAP apart (2.9 mm; the printer check wants 2.5 mm).
 */
// y1 leaves the bottom band room for the QR printed on the backing beside the pill (sheet-qr.ts)
const GRID = { x0: 58, x1: 1112, y0: 276, y1: 1800 };
const GAP = 36;
/** each piece fills 96% of its box */
const FILL = 0.96;
const STICKER_BORDER = 0.04;
const ART_BORDER = 0.045;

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

/** The @mesticker.fun pill in the theme's colours, already with its white die-cut edge. */
export async function partyTag(theme: PartyTheme): Promise<Buffer> {
  const { fill, rim, text } = theme.tag;
  const tw = 760, th = 170, s = 2;
  const W = tw * s, H = th * s, r = H / 2;
  const pill = await svgPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" rx="${r}" fill="${rgb(rim)}"/>
    <rect x="${7 * s}" y="${7 * s}" width="${W - 14 * s}" height="${H - 14 * s}" rx="${r - 7 * s}" fill="${rgb(fill)}"/>
    <circle cx="${70 * s}" cy="${r}" r="${18 * s}" fill="${rgb(rim)}"/><circle cx="${W - 70 * s}" cy="${r}" r="${18 * s}" fill="${rgb(rim)}"/>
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

/** Google out of credit: don't ask it again for an hour (per server instance). */
let geminiOffUntil = 0;

/** One piece of art (title logo or decor) as a trimmed transparent PNG. */
export async function drawArt(prompt: string, aspect: string): Promise<Buffer> {
  // Gemini draws the nicest lettering; OpenAI is the fallback (and the only one when Google is out of credit)
  let img: string | null = null;
  if (!onGoogle() && hasGemini() && Date.now() > geminiOffUntil) {
    for (const model of [ART_MODEL, undefined]) {
      try {
        img = await generateScene(prompt, [], aspect, model);
        break;
      } catch (e) {
        console.warn(`[party-sheet] Gemini ${model ?? "default"} failed:`, e instanceof Error ? e.message : e);
        if (/credits? (are|is) depleted|prepayment|billing/i.test(e instanceof Error ? e.message : "")) {
          geminiOffUntil = Date.now() + 3600_000;
          break;
        }
      }
    }
  }
  // medium: a title or corner sticker in ~15 s instead of ~45 s at "high", and it still reads crisply at sticker size
  if (!img) img = await drawIllustration(prompt, aspect !== "1:1", (process.env.ART_QUALITY as "low" | "medium" | "high") || "medium");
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

/** Trim a bordered piece to its cut line (no transparent margin), so boxes measure what's cut. */
const tight = async (png: Buffer) => {
  try {
    return await sharp(png).ensureAlpha().trim({ threshold: 1 }).png().toBuffer();
  } catch {
    return png;
  }
};

/** The 12 sticker boxes, row by row (see GRID). */
async function stickerBoxes(pngs: Buffer[], rows: number[] = [3, 3, 3, 3]): Promise<Box[]> {
  const sizes = await Promise.all(pngs.map((b) => sharp(b).metadata().then((m) => ({ w: m.width!, h: m.height! }))));
  const W = GRID.x1 - GRID.x0;
  // fewer stickers in a row = a taller row (two big stars on top, small ones below)
  const share = rows.map((n) => 1 / n ** 0.75), total = share.reduce((a, b) => a + b, 0);
  const heights = share.map((s) => Math.floor(((GRID.y1 - GRID.y0 - (rows.length - 1) * GAP) * s) / total));
  let from = 0, top = GRID.y0;
  const boxes: Box[] = [];
  for (let r = 0; r < rows.length; r++) {
    const rowH = heights[r];
    const row = sizes.slice(from, from + rows[r]);
    from += rows[r];
    const aspects = row.map((z) => z.w / z.h);
    // as tall as the row, unless the three side by side are too wide for it
    const k = Math.min(1, (W - (row.length - 1) * GAP) / (aspects.reduce((a, b) => a + b, 0) * rowH));
    const h = Math.floor(rowH * k);
    const ws = aspects.map((a) => Math.floor(a * h));
    const spare = W - ws.reduce((a, b) => a + b, 0);
    const space = Math.max(GAP, Math.floor(spare / (row.length + 1)));
    // evenly spread; if the edges would be tighter than the gaps, pin the outer ones to the edges
    let x = GRID.x0 + (space * (row.length + 1) > spare ? Math.floor((spare - space * (row.length - 1)) / 2) : space);
    const y = top + Math.floor((rowH - h) / 2);
    top += rowH + GAP;
    for (const w of ws) {
      boxes.push([x, y, w, h]);
      x += w + space;
    }
  }
  return boxes;
}

/**
 * Grow the stickers into the empty space around them: stickers are mostly tall people in boxes, so
 * their corners are empty. Each sticker grows about its centre (a few % at a time, in turns) while
 * its real cut-line shape stays at least GAP from every other sticker's shape and inside the grid.
 * Checked on a 1/4-scale bitmap of the shapes; the gap is grown generously to cover the rounding.
 */
const F = 4;
async function growBoxes(pngs: Buffer[], boxes: Box[]): Promise<Box[]> {
  const W = Math.ceil(1170 / F), H = Math.ceil(2010 / F);
  const r = Math.ceil(GAP / F);
  // each sticker's alpha read once at full size; its shape at any box size is sampled from that
  // (nearest pixel) instead of resizing with sharp for every try, which made a layout take ~30 s
  const alphas = await Promise.all(
    pngs.map(async (png) => {
      const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
      return { a: data, w: info.width, h: info.height };
    })
  );
  type M = { x0: number; y0: number; w: number; h: number; a: Uint8Array };
  const mask = (i: number, [x, y, w, h]: Box): M => {
    const mw = Math.max(1, Math.round(w / F)), mh = Math.max(1, Math.round(h / F));
    const src = alphas[i];
    const a = new Uint8Array(mw * mh);
    for (let yy = 0; yy < mh; yy++) {
      const sy = Math.min(src.h - 1, Math.floor(((yy + 0.5) * src.h) / mh)) * src.w;
      for (let xx = 0; xx < mw; xx++) a[yy * mw + xx] = src.a[sy + Math.min(src.w - 1, Math.floor(((xx + 0.5) * src.w) / mw))];
    }
    return { x0: Math.round(x / F), y0: Math.round(y / F), w: mw, h: mh, a };
  };
  // the gap-dilated footprint of one sticker, and how many stickers cover each cell
  const disk = Array.from({ length: 2 * r + 1 }, (_, k) => Math.floor(Math.sqrt(r * r - (k - r) * (k - r))));
  const footprint = (m: M) => {
    const g = new Uint8Array(W * H);
    for (let yy = 0; yy < m.h; yy++)
      for (let xx = 0; xx < m.w; xx++)
        if (m.a[yy * m.w + xx] > 16) {
          const cx = m.x0 + xx, cy = m.y0 + yy;
          for (let dy = -r; dy <= r; dy++) {
            const py = cy + dy;
            if (py < 0 || py >= H) continue;
            const span = disk[dy + r], row = py * W;
            for (let px = Math.max(0, cx - span); px <= Math.min(W - 1, cx + span); px++) g[row + px] = 1;
          }
        }
    return g;
  };
  const count = new Uint16Array(W * H);
  const apply = (g: Uint8Array, d: number) => { for (let k = 0; k < g.length; k++) if (g[k]) count[k] += d; };
  const fits = (i: number, m: M) => {
    if (m.x0 < Math.floor(GRID.x0 / F) || m.y0 < Math.floor(GRID.y0 / F) || m.x0 + m.w > Math.ceil(GRID.x1 / F) || m.y0 + m.h > Math.ceil(GRID.y1 / F)) return false;
    const own = feet[i];
    for (let yy = 0; yy < m.h; yy++)
      for (let xx = 0; xx < m.w; xx++)
        if (m.a[yy * m.w + xx] > 16) {
          const k = (m.y0 + yy) * W + m.x0 + xx;
          if (count[k] - own[k] > 0) return false;
        }
    return true;
  };
  const out = boxes.map((b) => [...b] as Box);
  const feet = out.map((b, i) => footprint(mask(i, b)));
  feet.forEach((g) => apply(g, 1));
  const done = out.map(() => false);
  for (let round = 0; round < 16 && done.some((d) => !d); round++) {
    for (let i = 0; i < out.length; i++) {
      if (done[i]) continue;
      const [x, y, w, h] = out[i];
      const k = 1.05;
      const nw = Math.round(w * k), nh = Math.round(h * k);
      const dx = nw - w, dy = nh - h;
      // grow about the centre, or nudge toward whichever side has room
      const tries: Box[] = [
        [Math.round(x - dx / 2), Math.round(y - dy / 2), nw, nh],
        [Math.round(x - dx / 2), y, nw, nh],
        [Math.round(x - dx / 2), y - dy, nw, nh],
        [x, Math.round(y - dy / 2), nw, nh],
        [x - dx, Math.round(y - dy / 2), nw, nh],
      ];
      let ok = false;
      for (const cand of tries) {
        const m = mask(i, cand);
        if (fits(i, m)) {
          apply(feet[i], -1);
          feet[i] = footprint(m);
          apply(feet[i], 1);
          out[i] = cand;
          ok = true;
          break;
        }
      }
      if (!ok) done[i] = true;
    }
  }
  return out;
}

async function fit(png: Buffer, [x, y, w, h]: Box, fill = FILL) {
  const m = await sharp(png).metadata();
  const sc = Math.min(w / m.width!, h / m.height!) * fill;
  const pw = Math.max(1, Math.round(m.width! * sc)), ph = Math.max(1, Math.round(m.height! * sc));
  const placed = await sharp(png).resize(pw, ph, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  return { placed, x: x + Math.floor((w - pw) / 2), y: y + Math.floor((h - ph) / 2), w: pw, h: ph };
}

/**
 * Lay out a party sheet. `stickers` are the sheet's stickers (transparent PNGs; fewer than 12
 * repeat in order). `art` is the title logo and decor (transparent, unbordered; any may be null).
 */
export async function composePartySheet(opts: { stickers: Buffer[]; theme: PartyTheme | string; art: { title: Buffer | null; decor: (Buffer | null)[] }; decorInCorners?: boolean; frame?: Buffer | null; rows?: number[] }): Promise<PartySheet> {
  if (!opts.stickers.length) throw new Error("No stickers to place");
  const theme = typeof opts.theme === "string" ? partyTheme(opts.theme) : opts.theme;
  // nothing on the sheet is printed bigger than ~500 px, so the 1024 px drawings are shrunk first:
  // the die-cut outline (a pixel dilation) is then ~3x cheaper, which is most of a layout's time
  const shrink = (png: Buffer, max: number) => sharp(png).resize(max, max, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const [bordered, title, decor, tag, framePng] = await Promise.all([
    Promise.all(opts.stickers.map((s) => shrink(s, 720).then((b) => borderSticker(b, STICKER_BORDER)).then(tight))),
    opts.art.title ? shrink(opts.art.title, 1000).then((b) => borderSticker(b, ART_BORDER)) : null,
    Promise.all(opts.art.decor.map((d) => (d ? shrink(d, 600).then((b) => borderSticker(b, ART_BORDER)) : null))),
    partyTag(theme),
    // a sheet's own trim (e.g. a design-studio sheet's), else the theme's
    opts.frame ? sharp(opts.frame).resize(SHEET_W, SHEET_H, { fit: "fill" }).png().toBuffer() : partyFrame(theme),
  ]);

  const plan: { kind: PartyPiece["kind"]; png: Buffer; box: Box; src?: number }[] = [];
  if (title) plan.push({ kind: "title", png: title, box: TITLE_BOX });
  const decorBoxes = title || opts.decorInCorners ? DECOR_BOXES : DECOR_BOXES_NO_TITLE;
  decor.forEach((d, i) => d && i < 2 && plan.push({ kind: "decor", png: d, box: decorBoxes[i] }));
  const srcs = Array.from({ length: PARTY_STICKERS }, (_, i) => i % bordered.length);
  const boxes = await growBoxes(srcs.map((i) => bordered[i]), await stickerBoxes(srcs.map((i) => bordered[i]), opts.rows));
  srcs.forEach((src, i) => plan.push({ kind: "sticker", png: bordered[src], box: boxes[i], src }));
  plan.push({ kind: "tag", png: tag, box: TAG_BOX });

  // stickers fill their box exactly (the box is already the cut line); art and tag keep a little air
  const placed = await Promise.all(plan.map((p) => fit(p.png, p.box, p.kind === "sticker" ? 1 : FILL)));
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
