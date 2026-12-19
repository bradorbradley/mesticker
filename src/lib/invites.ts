import { randomUUID } from "node:crypto";
import { getProject, photosById } from "@/lib/design-studio";
import { claimCreation, fillCreation, getCreation } from "@/lib/guests";
import { orderFromKey } from "@/lib/me-link";
import { setSheetExtras } from "@/lib/me-account";
import { insertMadeSheet, setSheetFinal, upsertProjectSheet } from "@/lib/studio";
import { createFreeSheetCode, giftForProject, giftStillFree, saveGift } from "@/lib/gifts";
import { meKey } from "@/lib/me-link";
import { perSheet } from "@/lib/studio-price";

/**
 * Invites: the owner designs a friend's sheet in the design studio, makes a video of it, and DMs
 * them a link. The link opens their /me page with the video, that exact sheet (what they buy is
 * what prints: same picture, layout and trim), and a way to make another of themselves.
 * It's a gift page underneath (studio_gifts), so the free-first-sheet code works the same way.
 */

export interface InviteInput { projectId: number; name: string; from?: string | null; free: boolean; videoUrl?: string | null }
export interface Invite { url: string; caption: string; code: string | null; reused: boolean; sheetId: number }

/** The sheet's stickers (not the title or the corner decor in the top band, not the tag), in order. */
function sheetStickers(raw: unknown[]): string[] {
  const items = raw as { url?: string; brand?: boolean; y?: number }[];
  const urls = (min: number) => [...new Set(items.filter((it) => !it.brand && typeof it.url === "string" && Number(it.y ?? 1) >= min).map((it) => it.url as string))];
  const big = urls(0.95);
  return big.length ? big : urls(-1);
}

/** A video link we can play in the page: https only, nothing odd. */
export function cleanVideoUrl(u: unknown): string | null {
  if (typeof u !== "string" || !u.trim()) return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === "https:" && x.href.length <= 600 ? x.href : null;
  } catch {
    return null;
  }
}

/** A short, fun DM to paste with the link. */
export function inviteCaption(o: { name: string; url: string; free: boolean; video: boolean }): string {
  const first = o.name.trim().split(/\s+/)[0] || "you";
  const lines = [
    `${first}!! I turned you into stickers 😂${o.video ? " Watch the video 👀" : ""}`,
    `Made you a whole sheet. Tap to see it, and I'll print it and mail it right to your door 💌`,
    o.free ? `First sheet's on me 🎁` : `You can make more of yourself in there too ✨`,
    o.url,
  ];
  return lines.join("\n");
}

/**
 * Make (or refresh) the invite for a finished design-studio project. The first time it makes the
 * friend's page (a creation from the project's photo, and the designed sheet on it); after that it
 * keeps the same link and updates the sheet, the video and the free code.
 */
export async function makeInvite(input: InviteInput): Promise<Invite> {
  const p = await getProject(input.projectId);
  if (!p) throw new Error("No such project");
  if (!p.final || !p.sheetUrl || !p.items?.length) throw new Error("Finalize the sheet first");
  const stickers = sheetStickers(p.items);
  if (!stickers.length) throw new Error("The sheet has no stickers");
  const name = input.name.trim().slice(0, 40) || p.name.slice(0, 40);
  const from = input.from?.trim().slice(0, 40) || null;
  const videoUrl = cleanVideoUrl(input.videoUrl);
  const [photo] = await photosById(p.photoIds.slice(0, 1));
  const photoUrl = photo?.url ?? stickers[0];

  const had = await giftForProject(p.id);
  let orderId: string;
  let sheetId: number;
  if (had?.sheetId) {
    orderId = had.orderId;
    sheetId = had.sheetId;
    await setSheetFinal(sheetId, p.sheetUrl, p.items);
  } else {
    orderId = randomUUID();
    await claimCreation(orderId, null, "gift");
    await fillCreation(orderId, { photoUrl, stickerUrl: stickers[0], stickers, sheets: [] });
    sheetId = await insertMadeSheet({ ownerId: `order:${orderId}`, orderId, label: `${name.split(/\s+/)[0]}'s sheet`.slice(0, 80), photoUrl, people: 1, hero: stickers[0], poses: stickers.slice(1, 8) });
    await setSheetFinal(sheetId, p.sheetUrl, p.items);
  }

  // the free first sheet: keep an unused code, make one if asked, drop it if not
  let promoId: string | null = null;
  let code: string | null = null;
  if (input.free) {
    if (had && (await giftStillFree(had))) ({ promoId, code } = had);
    else ({ promoId, code } = await createFreeSheetCode(name, perSheet(1)));
  }
  await saveGift({ orderId, name, from, promoId, code, projectId: p.id, sheetId, frame: p.frame, videoUrl });
  const url = `https://mesticker.fun/me/${meKey(orderId)}`;
  return { url, caption: inviteCaption({ name, url, free: !!code, video: !!videoUrl }), code, reused: !!had?.sheetId, sheetId };
}

/**
 * Owner: give a finished design-studio sheet to someone who already has a page (a booth guest, say):
 * it shows in their My stickers with its own order box, and ordering it prints that exact sheet
 * (picture, layout and trim). Same project + same person again just refreshes it.
 * `to` is their /me link (or its key) or their booth order id.
 */
export async function giveToGuest(o: { projectId: number; to: string; label?: string | null }): Promise<{ sheetId: number; created: boolean; url: string }> {
  const p = await getProject(o.projectId);
  if (!p) throw new Error("No such project");
  if (!p.final || !p.sheetUrl || !p.items?.length) throw new Error("Finalize the sheet first");
  const key = o.to.trim().replace(/^https?:\/\/[^/]+\/me\//, "").replace(/[?#].*$/, "");
  const orderId = orderFromKey(key) ?? key;
  const creation = await getCreation(orderId);
  if (!creation) throw new Error("No page for that link");
  const stickers = sheetStickers(p.items);
  if (!stickers.length) throw new Error("The sheet has no stickers");
  const [photo] = await photosById(p.photoIds.slice(0, 1));
  const label = (o.label?.trim() || p.opts.title?.trim() || p.name).slice(0, 80);
  const r = await upsertProjectSheet({ ownerId: creation.guestId ?? `order:${orderId}`, orderId, projectId: p.id, label, photoUrl: photo?.url ?? stickers[0], hero: stickers[0], poses: stickers.slice(1), sheetUrl: p.sheetUrl, items: p.items });
  // its trim prints with it; no theme, so the page never re-letters the owner's title
  await setSheetExtras(r.id, { frame: p.frame ?? null, title: p.opts.title?.trim() || null });
  return { sheetId: r.id, created: r.created, url: `https://mesticker.fun/me/${meKey(orderId)}` };
}
