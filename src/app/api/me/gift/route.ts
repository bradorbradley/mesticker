import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { ownerAuthorized } from "@/lib/owner-auth";
import { claimCreation, fillCreation } from "@/lib/guests";
import { insertMadeSheet, setSheetFinal } from "@/lib/studio";
import { createFreeSheetCode, saveGift } from "@/lib/gifts";
import { borderSticker, loadImageBuffer, renderSheet } from "@/lib/sheet-render";
import { slotPlacement } from "@/lib/booth-print";
import { uploadImage } from "@/lib/storage";
import { meKey } from "@/lib/me-link";
import { perSheet } from "@/lib/studio-price";

export const maxDuration = 180;

const PILL = "https://mesticker.fun/brand/handle-pill.png";
const ok = (u: unknown): u is string => typeof u === "string" && /^https:\/\/mesticker\.fun\/api\/images\/[\w.-]+$/.test(u);

/**
 * Owner only: a gift page for a friend. Their stickers become a finished 12-sticker sheet on a new
 * /me page (the style sheets are drawn from their photo when it opens), and their first sheet is
 * free with a single-use code that checkout applies by itself.
 * POST { name, from, label, photoUrl, stickers: [up to 12 urls], people? } → { url, code }
 */
export async function POST(req: NextRequest) {
  if (!(await ownerAuthorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { name?: string; from?: string; label?: string; photoUrl?: string; stickers?: string[]; people?: number };
  const stickers = (b.stickers ?? []).filter(ok).slice(0, 12);
  if (!ok(b.photoUrl) || !stickers.length || !b.name) return NextResponse.json({ error: "Need name, photoUrl and stickers" }, { status: 400 });
  const name = b.name.trim().slice(0, 40);

  const orderId = randomUUID();
  await claimCreation(orderId, null, "gift");
  await fillCreation(orderId, { photoUrl: b.photoUrl, stickerUrl: stickers[0], stickers, sheets: [] });

  // the sheet: 12 stickers (repeating if fewer), big one first, the handle pill along the bottom
  const order = Array.from({ length: 12 }, (_, i) => stickers[i % stickers.length]);
  const bordered = new Map<string, Buffer>();
  await Promise.all(stickers.map(async (u) => bordered.set(u, await borderSticker(await loadImageBuffer(u)))));
  const pill = await loadImageBuffer(PILL);
  const bufs = [...order.map((u) => bordered.get(u)!), pill];
  const sheet = await renderSheet(bufs, "pack13");
  const pic = await sharp(sheet.png).flatten({ background: "#ffffff" }).resize({ width: 900 }).jpeg({ quality: 88 }).toBuffer();
  const sheetUrl = await uploadImage(`data:image/jpeg;base64,${pic.toString("base64")}`);
  const urlOf = new Map<string, string>();
  await Promise.all(stickers.map(async (u) => urlOf.set(u, await uploadImage(`data:image/png;base64,${bordered.get(u)!.toString("base64")}`))));
  const items = await Promise.all(
    bufs.map(async (buf, i) => {
      const m = await sharp(buf).metadata();
      const isPill = i === bufs.length - 1;
      return { n: i + 1, url: isPill ? PILL : urlOf.get(order[i])!, ...slotPlacement("pack13", i, (m.width ?? 1) / (m.height ?? 1)), ...(isPill ? { brand: true } : {}) };
    })
  );
  const id = await insertMadeSheet({ ownerId: `order:${orderId}`, orderId, label: (b.label || `${name}'s sheet`).slice(0, 80), photoUrl: b.photoUrl, people: Math.max(1, Math.min(6, Number(b.people) || 2)), hero: stickers[0], poses: order.slice(1, 8) });
  await setSheetFinal(id, sheetUrl, items);

  const { promoId, code } = await createFreeSheetCode(name, perSheet(1));
  await saveGift({ orderId, name, from: (b.from ?? "").slice(0, 40) || null, promoId, code });
  return NextResponse.json({ url: `https://mesticker.fun/me/${meKey(orderId)}`, code, sheetUrl });
}
