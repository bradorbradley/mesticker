import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { meKey } from "@/lib/me-link";
import { recordStudioOrder, studioOn } from "@/lib/studio";
import { linkOwner } from "@/lib/studio-guest";
import { getStripe } from "@/lib/stripe";
import { giftStillFree } from "@/lib/gifts";
import { contactOf, setOrderInstagram } from "@/lib/me-account";
import { buildCart, type Line } from "@/lib/studio-cart";
import { trackMeta } from "@/lib/track-server";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

const origin = (req: NextRequest) => {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env && !env.includes("localhost")) return env.replace(/\/$/, "");
  return `${req.headers.get("x-forwarded-proto") || "https"}://${req.headers.get("x-forwarded-host") || req.headers.get("host")}`;
};

/**
 * Check out a bag of sheets from a guest's page: Stripe Checkout (US shipping, Apple Pay / card),
 * priced on the total number of sheets. The order waits in the owner's mail queue
 * (/booth/mail/<key>) until they print it by hand and mail it. POST { k, cart: Line[] } → { url }
 */
export async function POST(req: NextRequest) {
  if (!studioOn() || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Ordering isn't available right now" }, { status: 503 });
  if (!checkRateLimit(`me-order:${getClientIP(req)}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const { k, cart, track } = (await req.json().catch(() => ({}))) as { k?: string; cart?: Line[]; track?: unknown };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  if (!Array.isArray(cart) || !cart.length) return NextResponse.json({ error: "Your bag is empty" }, { status: 400 });

  const built = await buildCart(o, cart);
  if ("error" in built) return NextResponse.json({ error: built.error }, { status: built.status });
  const { items, lines, frame, sheets, amount, gift } = built;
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
    metadata: { source: "booth", kind: "studio", sheets: Array(sheets).fill("pose").join("+"), queueId, orderId: o.orderId, guestId: o.guestId ?? "", ...trackMeta(track) },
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
