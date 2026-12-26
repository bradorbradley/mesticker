import sharp from "sharp";
import { composePartySheet, decorPrompt, drawArt, partyFrame, titlePrompt } from "@/lib/party-sheet";
import { partyTheme, type PartyTheme } from "@/lib/party-themes";
import { setSheetFinal, sheetById } from "@/lib/studio";
import { canLetter, logoTitle } from "@/lib/logo-title";
import { cachedArt, claimArt, releaseArt, saveArt, setSheetExtras, sheetExtras } from "@/lib/me-account";
import { loadImageBuffer } from "@/lib/sheet-render";
import { saveImage } from "@/lib/image-store";
import { uploadImage } from "@/lib/storage";
import { dbOn } from "@/lib/db";
import { r2On } from "@/lib/r2";

/**
 * Guest-page sheets on the party template (server side): the hero and its 11 poses laid out with
 * the trim, the title (their name) and two corner decor stickers in the style's theme.
 * Title, decor and trim art is drawn once and cached for everyone (same name + theme = same logo).
 */

/** Saved for good (sheets people may reorder months later). */
async function keep(buf: Buffer, type: "image/png" | "image/jpeg"): Promise<string> {
  if (dbOn() || r2On()) return saveImage(buf, type, "keep");
  return uploadImage(`data:${type};base64,${buf.toString("base64")}`);
}

const titleKey = (title: string, theme: PartyTheme) => `title|${theme.id}|${title}`;
const decorKey = (idea: string, theme: PartyTheme) => `decor|${theme.from ?? theme.id}|${idea}`;
const frameKey = (theme: PartyTheme) => `frame|${theme.id}|v1`;

/** A piece of art from the cache, or drawn now (null if it can't be drawn). */
async function art(key: string, prompt: string, aspect: string): Promise<Buffer | null> {
  const hit = await cachedArt(key).catch(() => null);
  if (hit) return loadImageBuffer(hit).catch(() => null);
  // being drawn already (e.g. the title, warmed when they typed their name): wait for that one
  let claim = await claimArt(key).catch(() => "mine" as const);
  for (let n = 0; claim === "wait" && n < 90; n++) {
    await new Promise((r) => setTimeout(r, 1000));
    claim = await claimArt(key).catch(() => "mine" as const);
  }
  if (typeof claim === "object") return loadImageBuffer(claim.url).catch(() => null);
  try {
    const png = await drawArt(prompt, aspect);
    await saveArt(key, await keep(png, "image/png")).catch(() => {});
    return png;
  } catch (e) {
    await releaseArt(key).catch(() => {});
    console.warn("[party-studio] art failed:", key, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * The name on top: in our logo's letters (in code: instant and free), or drawn when the guest asked for
 * a certain lettering, for a sheet from before this (it keeps the name it has), and for letters we don't have.
 */
const lettered = (theme: PartyTheme, title: string) => (theme.lettering === "logo" || (!theme.lettering && !theme.id.startsWith("scene-"))) && canLetter(title);
const titleArtOf = (title: string, theme: PartyTheme) => (lettered(theme, title) ? logoTitle(title, theme) : art(titleKey(title, theme), titlePrompt(title, theme), "16:9"));

/** Draw a sheet's title logo ahead of time (while the stickers are still drawing). */
export async function warmTitle(title: string, themeId: string) {
  const t = title.trim().slice(0, 24);
  if (!t) return;
  const theme = partyTheme(themeId);
  if (!lettered(theme, t)) await titleArtOf(t, theme);
}
export async function warmDecor(decor: [string, string], themeId: string) {
  const theme = partyTheme(themeId);
  await Promise.all(decor.map((d) => art(decorKey(d, theme), decorPrompt(d, theme), "1:1")));
}

/**
 * Lay out a finished sheet (every sticker drawn). `title` changes the sheet's title (undefined
 * keeps it). Returns the sheet picture, or null when stickers are still missing.
 */
export async function finishPartySheet(id: number, title?: string | null, force = false): Promise<string | null> {
  const s = await sheetById(id);
  if (!s?.hero || s.poses.some((p) => !p)) return null;
  const x = await sheetExtras(id);
  const want = title === undefined ? x.title : title?.trim().slice(0, 24) || null;
  if (!force && s.sheetUrl && s.items?.length && x.frame && want === x.title) return s.sheetUrl;
  const theme = partyTheme(x.theme ?? "classic");
  const decor = x.decor ?? theme.decor;

  const t0 = Date.now(), lap: Record<string, number> = {};
  const [stickers, titleArt, d0, d1] = await Promise.all([
    Promise.all([s.hero, ...(s.poses as string[])].map((u) => loadImageBuffer(u))),
    want ? (s.projectId ? art(titleKey(want, theme), titlePrompt(want, theme), "16:9") : titleArtOf(want, theme)) : Promise.resolve(null),
    art(decorKey(decor[0], theme), decorPrompt(decor[0], theme), "1:1"),
    art(decorKey(decor[1], theme), decorPrompt(decor[1], theme), "1:1"),
  ]);
  lap.inputs = Date.now() - t0;
  // guest sheets keep the decor in the corners even before they add a name (the title drops in later)
  // a version of a design-studio sheet keeps that sheet's own trim
  const ownFrame = s.projectId && x.frame ? await loadImageBuffer(x.frame).catch(() => null) : null;
  const sheet = await composePartySheet({ stickers, theme, art: { title: titleArt, decor: [d0, d1] }, decorInCorners: true, frame: ownFrame });

  lap.compose = Date.now() - t0;
  let frame = ownFrame ? x.frame : await cachedArt(frameKey(theme)).catch(() => null);
  if (!frame) {
    frame = await keep(await partyFrame(theme), "image/png");
    await saveArt(frameKey(theme), frame).catch(() => {});
  }
  const picture = await sharp(sheet.sheetPng).resize({ width: 900 }).jpeg({ quality: 86 }).toBuffer();
  const urlOf = new Map<Buffer, Promise<string>>();
  for (const p of sheet.pieces) if (!urlOf.has(p.png)) urlOf.set(p.png, keep(p.png, "image/png"));
  const [sheetUrl, urls] = await Promise.all([keep(picture, "image/jpeg"), Promise.all(sheet.pieces.map((p) => urlOf.get(p.png)!))]);
  lap.upload = Date.now() - t0;
  const items = sheet.items.map((it, i) => ({ ...it, url: urls[i] }));
  await setSheetFinal(id, sheetUrl, items);
  await setSheetExtras(id, { frame, title: want });
  console.log(`[party-studio] finish ${id} ms`, JSON.stringify({ ...lap, total: Date.now() - t0, pieces: sheet.pieces.length }));
  return sheetUrl;
}
