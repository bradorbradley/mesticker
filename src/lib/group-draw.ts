import sharp from "sharp";
import { nanoBanana, onGoogle } from "@/lib/ai";
import { groupPrompt } from "@/lib/bold-sheet";
import type { SheetExtras } from "@/lib/me-account";
import { partyTheme } from "@/lib/party-themes";
import { splitIdea } from "@/lib/sheet-ideas";
import { splitOutfit } from "@/lib/sheet-poses";
import { loadImageBuffer } from "@/lib/sheet-render";
import { recordGeneration } from "@/lib/spend-tracker";
import { uploadImage } from "@/lib/storage";
import { setSheetPose, type StudioSheet } from "@/lib/studio";

/**
 * Several stickers in one picture, cut apart by code: a 2K picture with six costs about 5 cents
 * where six pictures cost 20. Each cell comes back as its own trimmed PNG, or null when it's
 * missing, runs off the edge or has grown into its neighbour (draw that one alone).
 */

/** Pieces of the picture that belong together, found on a small copy of its alpha channel. */
export async function splitCells(png: Buffer, cells: { x: number; y: number; w: number; h: number }[]): Promise<(Buffer | null)[]> {
  const { width: W, height: H } = (await sharp(png).metadata()) as { width: number; height: number };
  const w = 512, h = Math.round((H / W) * w);
  const a = await sharp(png).ensureAlpha().extractChannel(3).resize(w, h, { fit: "fill" }).raw().toBuffer();
  const label = new Int32Array(w * h).fill(-1);
  type Part = { n: number; x0: number; x1: number; y0: number; y1: number; sx: number; sy: number; edge: number };
  const parts: Part[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (label[s] >= 0 || a[s] < 60) continue;
    const id = parts.length, p: Part = { n: 0, x0: w, x1: 0, y0: h, y1: 0, sx: 0, sy: 0, edge: 0 };
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i / w) | 0;
      p.n++; p.sx += x; p.sy += y;
      p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) p.edge++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (label[j] < 0 && a[j] >= 60) { label[j] = id; stack.push(j); }
      }
    }
    parts.push(p);
  }
  const home = parts.map((p) => {
    const cx = p.sx / p.n / w, cy = p.sy / p.n / h;
    return cells.findIndex((c) => cx >= c.x && cx < c.x + c.w && cy >= c.y && cy < c.y + c.h);
  });
  const raw = await sharp(png).ensureAlpha().raw().toBuffer();
  return Promise.all(cells.map(async (c, k) => {
    const mine = parts.map((p, i) => ({ p, i })).filter(({ i, p }) => home[i] === k && p.n > 12);
    const area = mine.reduce((n, { p }) => n + p.n, 0);
    if (area < c.w * c.h * w * h * 0.08) return null; // nothing there
    if (mine.some(({ p }) => p.edge > 12)) return null; // cut off by the picture's edge
    if (mine.some(({ p }) => p.x1 - p.x0 > c.w * w * 1.35 || p.y1 - p.y0 > c.h * h * 1.35)) return null; // two in one
    const x0 = Math.min(...mine.map(({ p }) => p.x0)), x1 = Math.max(...mine.map(({ p }) => p.x1)), y0 = Math.min(...mine.map(({ p }) => p.y0)), y1 = Math.max(...mine.map(({ p }) => p.y1));
    const L = Math.max(0, Math.floor(((x0 - 1) * W) / w)), T = Math.max(0, Math.floor(((y0 - 1) * H) / h));
    const R = Math.min(W, Math.ceil(((x1 + 2) * W) / w)), B = Math.min(H, Math.ceil(((y1 + 2) * H) / h));
    const ids = new Set(mine.map(({ i }) => i));
    const out = Buffer.alloc((R - L) * (B - T) * 4);
    for (let y = T; y < B; y++) for (let x = L; x < R; x++) {
      // keep only this sticker's own pieces (plus their soft edge), never a neighbour's elbow
      const sx = Math.min(w - 1, Math.floor((x * w) / W)), sy = Math.min(h - 1, Math.floor((y * h) / H));
      let own = false;
      for (let dy = -1; dy <= 1 && !own; dy++) for (let dx = -1; dx <= 1 && !own; dx++) {
        const nx = sx + dx, ny = sy + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && ids.has(label[ny * w + nx])) own = true;
      }
      if (own) raw.copy(out, ((y - T) * (R - L) + x - L) * 4, (y * W + x) * 4, (y * W + x) * 4 + 4);
    }
    if (await slicedFlat(out, R - L, B - T)) return null;
    return sharp(out, { raw: { width: R - L, height: B - T, channels: 4 } }).png().toBuffer();
  }));
}

/**
 * True when a side ends in a long dead-straight line: something was sliced off there (half a van),
 * which would print as a hard edge. Standing on flat ground is fine, so the bottom may be flatter.
 */
export async function slicedFlat(rgba: Buffer, w: number, h: number): Promise<boolean> {
  const on = (x: number, y: number) => rgba[(y * w + x) * 4 + 3] > 128;
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const d = Math.max(2, Math.round(Math.max(w, h) * 0.006)); // within this of the outermost pixel counts as "on the line"
  const count = (n: number, hit: (i: number, k: number) => boolean) => { let c = 0; for (let i = 0; i < n; i++) for (let k = 0; k <= d; k++) if (hit(i, k)) { c++; break; } return c / n; };
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  return count(H, (i, k) => on(x0 + k, y0 + i)) > 0.3 || count(H, (i, k) => on(x1 - k, y0 + i)) > 0.3 || count(W, (i, k) => on(x0 + i, y0 + k)) > 0.35 || count(W, (i, k) => on(x0 + i, y1 - k)) > 0.6;
}

const grid = (cols: number, rows: number) => Array.from({ length: cols * rows }, (_, i) => ({ x: (i % cols) / cols, y: Math.floor(i / cols) / rows, w: 1 / cols, h: 1 / rows }));
const png = (dataUrl: string) => Buffer.from(dataUrl.split(",")[1], "base64");

/** Up to six stickers in one 3 x 2 picture. `images`: the photo, then a finished sticker to match. */
export async function drawSix(images: string[], prompt: string, n: number): Promise<(Buffer | null)[]> {
  const p = png(await nanoBanana(images, prompt, { transparent: true, aspect: "3:2", size: "2K" }));
  return (await splitCells(p, grid(3, 2))).slice(0, n);
}

/**
 * Draw these stickers of a sheet (positions in `ideas`) six to a picture, in the cute look. What
 * doesn't come out cleanly is left empty: draw those one by one. Returns the ones that are done.
 */
export async function drawGroups(sheet: StudioSheet, which: number[], source: string, x: Pick<SheetExtras, "theme" | "outfit">): Promise<number[]> {
  if (!onGoogle() || !sheet.hero || which.length < 3) return [];
  const theme = partyTheme(x.theme ?? "classic"), { outfit, looks } = splitOutfit(x.outfit);
  const hero = `data:image/png;base64,${(await sharp(await loadImageBuffer(sheet.hero)).resize(768, 768, { fit: "inside" }).png().toBuffer()).toString("base64")}`;
  const size = which.length > 6 ? Math.ceil(which.length / 2) : which.length;
  const groups = [which.slice(0, size), which.slice(size)].filter((g) => g.length);
  const done = await Promise.all(groups.map(async (g) => {
    const list = g.map((i) => {
      const { moment, wearing } = splitIdea(sheet.ideas[i]);
      return `${moment}${wearing || outfit ? `. OUTFIT: ${wearing ?? outfit}` : ""}`;
    });
    try {
      const cells = await drawSix([source, hero], groupPrompt(list, sheet.people, { palette: theme.palette, world: theme.name, looks }), g.length);
      recordGeneration("preview");
      return Promise.all(g.map(async (i, k) => {
        const c = cells[k];
        if (!c) return [];
        await setSheetPose(sheet.id, i, await uploadImage(`data:image/png;base64,${c.toString("base64")}`));
        return [i];
      }));
    } catch (e) {
      console.warn("[group-draw]", sheet.id, e instanceof Error ? e.message : e);
      return [];
    }
  }));
  const ok = done.flat(2);
  console.log(`[group-draw] ${sheet.id}: ${ok.length} of ${which.length} came out together`);
  return ok;
}
