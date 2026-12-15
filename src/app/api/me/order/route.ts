import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { orderFromKey, meKey } from "@/lib/me-link";
import { getCreation, getGuest, hasEmail } from "@/lib/guests";
import { enqueue, getOrder, type QueueItem } from "@/lib/booth-queue";
import { recordStudioOrder, studioOn } from "@/lib/studio";
import { getStripe } from "@/lib/stripe";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/** first sheet / each extra (cents); printed by us and mailed free in the US */
const FIRST = Number(process.env.STUDIO_FIRST_SHEET_CENTS) || 1499;
const EXTRA = Number(process.env.STUDIO_EXTRA_SHEET_CENTS) || 999;
export const studioPrice = (n: number) => FIRST + Math.max(0, n - 1) * EXTRA;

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

/**
 * Order a custom sheet from the studio: Stripe Checkout (with a US shipping address), and the
 * sheet goes on our print queue right away, printing once Stripe confirms payment. We mail it.
 */
export async function POST(req: NextRequest) {
  if (!studioOn() || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Ordering isn't available right now" }, { status: 503 });
  if (!checkRateLimit(`me-order:${getClientIP(req)}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const { k, items: raw, sheets: rawSheets, reprint } = (await req.json().catch(() => ({}))) as { k?: string; items?: unknown; sheets?: unknown; reprint?: unknown };
  const orderId = orderFromKey(k);
  const creation = orderId ? await getCreation(orderId) : null;
  if (!orderId || !creation?.guestId) return NextResponse.json({ error: "This link isn't valid" }, { status: 404 });
  const guest = await getGuest(creation.guestId);
  if (!guest || !hasEmail(guest.email)) return NextResponse.json({ error: "Add your email first", needAccount: true }, { status: 403 });

  const sheets = Math.max(1, Math.min(5, Math.floor(Number(rawSheets) || 1)));
  const items: QueueItem[] = [];
  let frame: string | null = null;
  if (typeof reprint === "string") {
    // the exact sheet from the party, as it went to the printer (only the guest's own)
    const original = await getCreation(reprint);
    const queued = original?.guestId === guest.id ? await getOrder(reprint) : null;
    if (!queued) return NextResponse.json({ error: "Couldn't find that sheet, message us and we'll sort it" }, { status: 404 });
    items.push(...queued.items.filter((it) => (it.sheet ?? 0) === 0).map((it) => ({ ...it, sheet: undefined })));
    frame = queued.frame ?? null;
  }
  const list = items.length ? [] : Array.isArray(raw) ? raw.slice(0, 16) : [];
  for (const it of list as Record<string, unknown>[]) {
    const n = Number(it.n), x = Number(it.x), y = Number(it.y), w = Number(it.w), h = Number(it.h);
    if (!okUrl(it.url) || ![n, x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > 3.95 || y + h > 6.75) {
      return NextResponse.json({ error: "Something's off with that sheet, rebuild it and try again" }, { status: 400 });
    }
    items.push({ n, url: it.url, x, y, w, h, ...(it.brand ? { brand: true } : {}) });
  }
  if (items.filter((i) => !i.brand).length < 1) return NextResponse.json({ error: "Add some stickers to your sheet" }, { status: 400 });

  const queueId = randomUUID();
  const productId = Array(sheets).fill("pose").join("+");
  const key = meKey(orderId);
  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    customer_email: guest.email,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: studioPrice(sheets), product_data: { name: `MeSticker · ${sheets} custom sticker sheet${sheets === 1 ? "" : "s"}`, description: "Printed and kiss-cut by us, mailed free in the US" } } }],
    shipping_address_collection: { allowed_countries: ["US"] },
    metadata: { source: "booth", kind: "studio", sheets: productId, queueId, orderId, guestId: guest.id },
    payment_intent_data: { metadata: { source: "studio", queueId, orderId } },
    success_url: `${origin(req)}/me/${key}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin(req)}/me/${key}`,
  });
  // one copy of the sheet per sheet ordered; prints once Stripe says it's paid
  await enqueue({
    id: queueId, boothId: "mail", productId, checkoutId: session.id, verified: false, kitUrl: "", guideUrl: null, guides: [],
    items: Array.from({ length: sheets }, (_, s) => items.map((it) => ({ ...it, sheet: s }))).flat(),
    frame,
  });
  await recordStudioOrder({ sessionId: session.id, guestId: guest.id, orderId, queueId, sheets });
  return NextResponse.json({ url: session.url });
}
