import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { recordStudioOrder, studioOn } from "@/lib/studio";
import { linkOwner } from "@/lib/studio-guest";
import { getStripe } from "@/lib/stripe";
import { giftStillFree } from "@/lib/gifts";
import { contactOf, setOrderInstagram } from "@/lib/me-account";
import { buildCart, type Line } from "@/lib/studio-cart";
import { trackMeta } from "@/lib/track-server";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

/**
 * In-page checkout for the guest page (Apple Pay / Google Pay / card, right under the sheet):
 * a PaymentIntent for the bag, recorded in the owner's mail queue as pending until it's paid.
 * POST { k, cart: Line[] } → { clientSecret, paymentIntentId, amount, sheets }
 * A gift page's free first sheet still goes through Stripe Checkout (its promo code): → { checkout: true }
 */
export async function POST(req: NextRequest) {
  if (!studioOn() || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Ordering isn't available right now" }, { status: 503 });
  if (!checkRateLimit(`me-pay:${getClientIP(req)}`, 30, 3600_000).allowed) return NextResponse.json({ error: "Too many tries" }, { status: 429 });
  const { k, cart, track } = (await req.json().catch(() => ({}))) as { k?: string; cart?: Line[]; track?: unknown };
  const o = await linkOwner(k);
  if ("error" in o) return NextResponse.json({ error: o.error }, { status: o.status });
  if (!Array.isArray(cart) || !cart.length) return NextResponse.json({ error: "Your bag is empty" }, { status: 400 });
  const built = await buildCart(o, cart);
  if ("error" in built) return NextResponse.json({ error: built.error }, { status: built.status });
  if (built.gift && (await giftStillFree(built.gift))) return NextResponse.json({ checkout: true });

  const queueId = randomUUID();
  const pi = await getStripe().paymentIntents.create({
    amount: built.amount,
    currency: "usd",
    // card covers Apple Pay and Google Pay; must match the types in sheet-checkout.tsx
    payment_method_types: ["card", "link"],
    description: `MeSticker · ${built.sheets} sticker sheet${built.sheets === 1 ? "" : "s"} · ${built.lines.map((l) => `${l.qty}× ${l.label}`).join(", ")}`,
    ...(o.email ? { receipt_email: o.email } : {}),
    // "booth" keeps the web-app webhook from sending it to Printful; "studio" marks it a mail order
    metadata: { source: "booth", kind: "studio", sheets: String(built.sheets), queueId, orderId: o.orderId, guestId: o.guestId ?? "", ...trackMeta(track) },
  });
  await recordStudioOrder({ sessionId: pi.id, guestId: o.ownerId, orderId: o.orderId, queueId, sheets: built.sheets, frame: built.frame, preview: built.lines[0]?.preview ?? null, email: o.email, amount: built.amount, items: built.items, lines: built.lines });
  const ig = o.guestId ? (await contactOf(o.guestId).catch(() => null))?.instagram : null;
  if (ig) await setOrderInstagram(pi.id, ig).catch(() => {});
  return NextResponse.json({ clientSecret: pi.client_secret, paymentIntentId: pi.id, amount: built.amount, sheets: built.sheets });
}
