import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { meKey } from "@/lib/me-link";
import { getCreation } from "@/lib/guests";
import { getOrder, type QueueItem } from "@/lib/booth-queue";
import { MAX_SHEETS, sheetTotal } from "@/lib/studio-price";
import { getStudioSheet, recordStudioOrder, studioOn } from "@/lib/studio";
import { linkOwner } from "@/lib/studio-guest";
import { deckLook } from "@/lib/studio-themes";
import { getStripe } from "@/lib/stripe";
import { getGift, giftStillFree } from "@/lib/gifts";
import { contactOf, setOrderInstagram, sheetExtras } from "@/lib/me-account";
import { styleById } from "@/lib/sticker-styles";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

const okUrl = (u: unknown): u is string => {
  try {
    const x = new URL(String(u));
    return x.protocol === "https:" && (x.hostname === "mesticker.fun" || x.hostname.endsWith(".mesticker.fun") || x.hostname.endsWith(".public.blob.vercel-storage.com"));
  } catch {
    return false;
  }
};
const origin = (req: NextRequest) => {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env && !env.includes("localhost")) return env.replace(/\/$/, "");
  return `${req.headers.get("x-forwarded-proto") || "https"}://${req.headers.get("x-forwarded-host") || req.headers.get("host")}`;
};

type Line =
  | { party: string; qty: number } // a sheet from the booth, reprinted exactly
  | { sheet: number; qty: number; items: unknown; preview?: unknown }; // a sheet made on the page

/** One sheet's stickers, checked: inside the printable area (unless the owner laid it out), our images only. */
function cleanItems(raw: unknown, ownerLaidOut = false): QueueItem[] | null {
  const list = Array.isArray(raw) ? raw.slice(0, 16) : [];
  const out: QueueItem[] = [];
  for (const it of list as Record<string, unknown>[]) {
    const n = Number(it.n), x = Number(it.x), y = Number(it.y), w = Number(it.w), h = Number(it.h);
    if (!okUrl(it.url) || ![n, x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    if (!ownerLaidOut && (x < 0 || y < 0 || x + w > 3.95 || y + h > 6.75)) return null;
    out.push({ n, url: it.url, x, y, w, h, ...(it.brand ? { brand: true } : {}) });
  }
  return out.filter((i) => !i.brand).length ? out : null;
}

/**
 * Check out a bag of sheets from a guest's page: Stripe Checkout (US shipping, Apple Pay / card),
 * priced on the total number of sheets. The order waits in the owner's mail queue
 * (/booth/mail/<key>) until they print it by hand and mail it. POST { k, cart: Line[] } → { url }
 */
export async function POST(req: NextRequest) {
  if (!studioOn() || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Ordering isn't available right now" }, { status: 503 });
  if (!checkRateLimit(`me-order:${getClientIP(req)}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const { k, cart } = (await req.json().catch(() => ({}))) as { k?: string; cart?: Line[] };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  if (!Array.isArray(cart) || !cart.length) return NextResponse.json({ error: "Your bag is empty" }, { status: 400 });

  // a gift or invite page: its first sheet may be free, and an invite's designed sheet prints with its trim
  const gift = await getGift(o.orderId).catch(() => null);

  // every copy of every sheet, in order; sheet index s is the printed page
  const items: QueueItem[] = [];
  const lines: { label: string; preview: string | null; qty: number }[] = [];
  let frame: string | null = null;
  let sheetFrame: string | null = null;
  let count = 0;
  for (const line of cart.slice(0, MAX_SHEETS)) {
    const qty = Math.max(1, Math.min(MAX_SHEETS, Math.floor(Number(line.qty) || 1)));
    let sheetItems: QueueItem[] | null = null;
    let label = "Sheet";
    let preview: string | null = null;
    if ("party" in line) {
      // only the guest's own booth sheets
      const original = await getCreation(String(line.party));
      const mine = original && (original.orderId === o.orderId || (o.guestId && original.guestId === o.guestId));
      const queued = mine ? await getOrder(original.orderId) : null;
      if (!queued) return NextResponse.json({ error: "Couldn't find your party sheet, message us and we'll sort it" }, { status: 404 });
      sheetItems = queued.items.filter((it) => (it.sheet ?? 0) === 0).map((it) => ({ ...it, sheet: undefined }));
      frame = queued.frame ?? frame;
      label = "Party sheet";
      preview = original?.sheets[0] ?? null;
    } else {
      const sheet = await getStudioSheet(Number(line.sheet), o.ownerId, o.orderId);
      if (!sheet) return NextResponse.json({ error: "Couldn't find that sheet" }, { status: 404 });
      // the layout the server made when the sheet was finished (the phone's copy only as a fallback)
      const invited = !!gift?.sheetId && sheet.id === gift.sheetId;
      sheetItems = sheet.items?.length ? cleanItems(sheet.items, invited) : cleanItems(line.items);
      label = sheet.label ?? styleById(sheet.look)?.name ?? deckLook(sheet.look)?.name ?? "Sheet";
      // a party-template sheet prints with its trim
      sheetFrame ??= (await sheetExtras(sheet.id).catch(() => null))?.frame ?? null;
      preview = sheet.sheetUrl ?? (okUrl(line.preview) ? line.preview : null);
    }
    if (!sheetItems) return NextResponse.json({ error: "Something's off with a sheet, try again" }, { status: 400 });
    for (let c = 0; c < qty && count < MAX_SHEETS; c++, count++) items.push(...sheetItems.map((it) => ({ ...it, sheet: count })));
    lines.push({ label, preview, qty });
  }
  // the event's trim only fits booth sheets, an invite's trim only its designed sheet; a mixed bag prints without one
  if (gift?.sheetId && gift.frame && cart.every((l) => "sheet" in l && Number(l.sheet) === gift.sheetId)) frame = gift.frame;
  else if (cart.every((l) => "sheet" in l) && sheetFrame) frame = sheetFrame;
  else if (!cart.every((l) => "party" in l)) frame = null;
  const sheets = count;
  const amount = sheetTotal(sheets);
  const queueId = randomUUID();
  const key = meKey(o.orderId);
  // a gift page's first sheet is free: its single-use code applies itself while it's unused
  const free = gift && (await giftStillFree(gift)) ? gift.promoId : null;
  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    ...(free ? { discounts: [{ promotion_code: free }] } : { allow_promotion_codes: true }),
    ...(o.email ? { customer_email: o.email } : {}),
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: amount, product_data: { name: `MeSticker · ${sheets} sticker sheet${sheets === 1 ? "" : "s"}`, description: lines.map((l) => `${l.qty}× ${l.label}`).join(", ") + " · printed by us, mailed free in the US" } } }],
    shipping_address_collection: { allowed_countries: ["US"] },
    metadata: { source: "booth", kind: "studio", sheets: Array(sheets).fill("pose").join("+"), queueId, orderId: o.orderId, guestId: o.guestId ?? "" },
    payment_intent_data: { metadata: { source: "studio", queueId, orderId: o.orderId } },
    success_url: `${origin(req)}/me/${key}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin(req)}/me/${key}`,
  });
  await recordStudioOrder({ sessionId: session.id, guestId: o.ownerId, orderId: o.orderId, queueId, sheets, frame, preview: lines[0]?.preview ?? null, email: o.email, amount, items, lines });
  // their Instagram (if they gave it), so the sticker video they DM us for matches this order
  const ig = o.guestId ? (await contactOf(o.guestId).catch(() => null))?.instagram : null;
  if (ig) await setOrderInstagram(session.id, ig).catch(() => {});
  return NextResponse.json({ url: session.url });
}
