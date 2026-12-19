import sharp from "sharp";
import { composePartySheet, decorPrompt, drawArt, partyFrame, titlePrompt } from "@/lib/party-sheet";
import { partyTheme, type PartyTheme } from "@/lib/party-themes";
import { setSheetFinal, sheetById } from "@/lib/studio";
import { cachedArt, saveArt, setSheetExtras, sheetExtras, styleByIdAny } from "@/lib/me-account";
import { styleById } from "@/lib/sticker-styles";
import { giftFrameForSheet } from "@/lib/gifts";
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
const decorKey = (idea: string, theme: PartyTheme) => `decor|${theme.id}|${idea}`;
const frameKey = (theme: PartyTheme) => `frame|${theme.id}|v1`;

/** A piece of art from the cache, or drawn now (null if it can't be drawn). */
async function art(key: string, prompt: string, aspect: string): Promise<Buffer | null> {
  const hit = await cachedArt(key).catch(() => null);
  if (hit) return loadImageBuffer(hit).catch(() => null);
  try {
    const png = await drawArt(prompt, aspect);
    await saveArt(key, await keep(png, "image/png")).catch(() => {});
    return png;
  } catch (e) {
    console.warn("[party-studio] art failed:", key, e instanceof Error ? e.message : e);
    return null;
  }
}

/** Draw a sheet's title logo ahead of time (while the stickers are still drawing). */
export async function warmTitle(title: string, themeId: string) {
  const t = title.trim().slice(0, 24);
  if (!t) return;
  const theme = partyTheme(themeId);
  await art(titleKey(t, theme), titlePrompt(t, theme), "16:9");
}
export async function warmDecor(decor: [string, string], themeId: string) {
  const theme = partyTheme(themeId);
  await Promise.all(decor.map((d) => art(decorKey(d, theme), decorPrompt(d, theme), "1:1")));
}

/**
 * Lay out a finished sheet (every sticker drawn). `title` changes the sheet's title (undefined
 * keeps it). Returns the sheet picture, or null when stickers are still missing.
 */
export async function finishPartySheet(id: number, title?: string | null): Promise<string | null> {
  const s = await sheetById(id);
  if (!s?.hero || s.poses.some((p) => !p)) return null;
  const x = await sheetExtras(id);
  const want = title === undefined ? x.title : title?.trim().slice(0, 24) || null;
  if (s.sheetUrl && s.items?.length && x.frame && want === x.title) return s.sheetUrl;
  const theme = partyTheme(x.theme ?? "classic");
  const decor = x.decor ?? theme.decor;

  const [stickers, titleArt, d0, d1] = await Promise.all([
    Promise.all([s.hero, ...(s.poses as string[])].map((u) => loadImageBuffer(u))),
    want ? art(titleKey(want, theme), titlePrompt(want, theme), "16:9") : Promise.resolve(null),
    art(decorKey(decor[0], theme), decorPrompt(decor[0], theme), "1:1"),
    art(decorKey(decor[1], theme), decorPrompt(decor[1], theme), "1:1"),
  ]);
  // guest sheets keep the decor in the corners even before they add a name (the title drops in later)
  // a hand-made sheet's stickers (a gift) already have their die-cut edge
  const sheet = await composePartySheet({ stickers: stickers.slice(0, 12), theme, art: { title: titleArt, decor: [d0, d1] }, decorInCorners: true, prebordered: s.look === "gift" });

  let frame = await cachedArt(frameKey(theme)).catch(() => null);
  if (!frame) {
    frame = await keep(await partyFrame(theme), "image/png");
    await saveArt(frameKey(theme), frame).catch(() => {});
  }
  const picture = await sharp(sheet.sheetPng).resize({ width: 900 }).jpeg({ quality: 86 }).toBuffer();
  const urlOf = new Map<Buffer, Promise<string>>();
  for (const p of sheet.pieces) if (!urlOf.has(p.png)) urlOf.set(p.png, keep(p.png, "image/png"));
  const [sheetUrl, urls] = await Promise.all([keep(picture, "image/jpeg"), Promise.all(sheet.pieces.map((p) => urlOf.get(p.png)!))]);
  const items = sheet.items.map((it, i) => ({ ...it, url: urls[i] }));
  await setSheetFinal(id, sheetUrl, items);
  await setSheetExtras(id, { frame, title: want });
  return sheetUrl;
}

/**
 * Is this sheet on the standard template (trim, title, 12 stickers, @mesticker.fun tag)? A sheet
 * with a theme is; so is a hand-designed gift that came with its own trim.
 */
export const isStandard = (look: string, x: { theme: string | null; frame: string | null }) => !!x.theme || (look === "gift" && !!x.frame);

/** The old ready-made style sheets (studio-themes deck looks) → the trim colours that suit them. */
const DECK_THEMES: Record<string, string> = { holiday: "holiday", chibi: "hearts", simpsons: "classic", glam: "classic", "t-christmas": "holiday", "t-girlsnight": "hearts" };

/**
 * Put an older sheet (the 13-up layout, or a hand-made gift without a trim) on the standard
 * template, in its style's theme, keeping its stickers. `title` is used when it has none yet.
 */
export async function standardizeSheet(id: number, title: string | null): Promise<string | null> {
  const s = await sheetById(id);
  if (!s?.hero || s.poses.some((p) => !p)) return null;
  const x = await sheetExtras(id);
  if (isStandard(s.look, x)) return s.look === "gift" && !x.theme ? s.sheetUrl : finishPartySheet(id);
  // an invite's designed sheet keeps its trim on the gift: it's already on the template
  if (s.look === "gift" && (await giftFrameForSheet(id).catch(() => null))) return s.sheetUrl;
  const m = /^style:(\d+)$/.exec(s.look);
  const custom = m ? await styleByIdAny(Number(m[1])).catch(() => null) : null;
  const preset = styleById(s.look);
  const theme = partyTheme(preset?.theme ?? custom?.partyTheme ?? DECK_THEMES[s.look] ?? "classic");
  await setSheetExtras(id, { theme: theme.id, decor: preset?.decor ?? custom?.decor ?? theme.decor });
  return finishPartySheet(id, x.title ?? title);
}
