import sharp from "sharp";
import { borderSticker, renderSheet } from "@/lib/sheet-render";
import { slotPlacement } from "@/lib/booth-print";
import { SHEET_RECIPE } from "@/lib/studio-themes";
import { setSheetFinal, setSheetPose, sheetById, studioPhoto } from "@/lib/studio";
import { generateSticker, hasKey, type Tier } from "@/lib/image-providers";
import { loadImageBuffer } from "@/lib/sheet-render";
import { uploadImage } from "@/lib/storage";
import { generateFromImages } from "@/lib/generation";
import { recordGeneration } from "@/lib/spend-tracker";


/**
 * The photo a sticker starts from, ready to send: a new selfie if given, else the photo asked for
 * (a sheet's own photo always wins), else the owner-picked photo for this order.
 */
export async function studioSource(orderId: string, photoUrl: string | null, selfie?: unknown): Promise<string | null> {
  let buf: Buffer;
  if (typeof selfie === "string" && selfie.startsWith("data:image/")) buf = await loadImageBuffer(selfie);
  else {
    const url = photoUrl ?? (await studioPhoto(orderId).catch(() => null));
    if (!url) return null;
    buf = await loadImageBuffer(url);
  }
  buf = await sharp(buf).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

/** Draw one sticker and store it; returns its public url. */
export async function drawSticker(source: string, prompt: string, tier: Tier = "preview"): Promise<string> {
  let out;
  try {
    out = await generateSticker(source, prompt, tier);
  } catch (e) {
    // a refusal from one image model isn't the last word: try the standard tier, then Google's model
    const refused = /safety|moderat|refus|policy/i.test(e instanceof Error ? e.message : "");
    if (tier === "print") out = await generateSticker(source, prompt, "preview").catch(() => null);
    if (!out && refused && hasKey("gemini")) out = await generateSticker(source, prompt, "preview", "gemini");
    if (!out) throw e;
    tier = "preview";
  }
  recordGeneration(tier === "print" ? "print" : "preview");
  return out.image.startsWith("data:") ? await uploadImage(out.image) : out.image;
}

/**
 * A sticker with extra people or pets from other photos (the design chat's "add her mom", "with
 * their black cat"): the main photo first, then the others, everyone drawn in the same cartoon look.
 * Falls back to the main photo alone if the model refuses the group.
 */
export async function drawWithRefs(source: string, refs: { url: string; who: string }[], prompt: string): Promise<string> {
  if (!refs.length) return drawSticker(source, prompt);
  const imgs = await Promise.all(refs.slice(0, 3).map(async (r) => {
    const buf = await sharp(await loadImageBuffer(r.url)).rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  }));
  const who = refs.slice(0, 3).map((r, i) => `image ${i + 2}: ${r.who}`).join("; ");
  const full = `${prompt}\n\nThe first image is the main person. Also in this sticker, drawn in exactly the same cartoon style and recognizable: ${who}. Each appears exactly once. One single sticker, transparent background.`;
  try {
    const out = await generateFromImages([source, ...imgs], full, "medium");
    recordGeneration("preview");
    return out.startsWith("data:") ? await uploadImage(out) : out;
  } catch (e) {
    console.warn("[studio-draw] group sticker failed, drawing the main photo alone:", e instanceof Error ? e.message : e);
    return drawSticker(source, prompt);
  }
}

// ---------------------------------------------------------------- finishing a sheet (server side)


const PILL_URL = "https://mesticker.fun/brand/handle-pill.png";

/**
 * A pose the image model won't draw: once most of the sheet is drawn, reuse another of its poses
 * in that spot so one refusal can't hold the whole sheet back. Returns the sheet picture if done.
 */
export async function fillRefusedPose(id: number, i: number): Promise<string | null> {
  const s = await sheetById(id);
  if (!s?.hero) return null;
  const drawn = s.poses.filter((p): p is string => !!p);
  if (s.poses[i] || drawn.length < 4) return null;
  await setSheetPose(id, i, drawn[i % drawn.length]);
  return finishSheet(id);
}

/**
 * Once every sticker of a sheet is drawn: give each its white die-cut edge, lay out the sheet
 * (main sticker big, 7 poses, favorites repeated, the handle pill), save its picture and its
 * print layout. Safe to run twice.
 */
export async function finishSheet(id: number): Promise<string | null> {
  const s = await sheetById(id);
  if (!s?.hero || s.poses.some((p) => !p)) return null;
  if (s.sheetUrl && s.items?.length) return s.sheetUrl;
  const srcs = SHEET_RECIPE.map((r) => (r === "hero" ? s.hero! : s.poses[r]!));
  const unique = Array.from(new Set(srcs));
  const borderedBy = new Map<string, Buffer>();
  await Promise.all(unique.map(async (u) => borderedBy.set(u, await borderSticker(await loadImageBuffer(u)))));
  const pill = await loadImageBuffer(PILL_URL);
  const stickers = [...srcs.map((u) => borderedBy.get(u)!), pill];
  const sheet = await renderSheet(stickers, "pack13");
  const picture = await sharp(sheet.png).flatten({ background: "#ffffff" }).resize({ width: 900 }).jpeg({ quality: 86 }).toBuffer();
  const sheetUrl = await uploadImage(`data:image/jpeg;base64,${picture.toString("base64")}`);
  // the print layout: each bordered sticker uploaded once, placed by slot
  const urlOf = new Map<string, string>();
  await Promise.all(unique.map(async (u) => urlOf.set(u, await uploadImage(`data:image/png;base64,${borderedBy.get(u)!.toString("base64")}`))));
  const items = await Promise.all(
    stickers.map(async (buf, i) => {
      const m = await sharp(buf).metadata();
      const isPill = i === stickers.length - 1;
      return { n: i + 1, url: isPill ? PILL_URL : urlOf.get(srcs[i])!, ...slotPlacement("pack13", i, (m.width ?? 1) / (m.height ?? 1)), ...(isPill ? { brand: true } : {}) };
    })
  );
  await setSheetFinal(id, sheetUrl, items);
  return sheetUrl;
}
