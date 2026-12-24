import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { meKey, orderFromKey } from "@/lib/me-link";
import { recordStudioOrder, sheetById, studioOn } from "@/lib/studio";
import { linkOwner } from "@/lib/studio-guest";
import { buildCart } from "@/lib/studio-cart";
import { getStripe } from "@/lib/stripe";
import { checkRateLimit, getClientIP } from "@/lib/rate-limit";

const SITE = () => (process.env.NEXT_PUBLIC_APP_URL && !process.env.NEXT_PUBLIC_APP_URL.includes("localhost") ? process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "") : "https://mesticker.fun");

/**
 * The Buy button in an Instagram chat: straight to Stripe Checkout for that exact sheet, no login
 * (it opens in Instagram's own browser). ?n= how many copies.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ t: string }> }) {
  const sorry = NextResponse.redirect(`${SITE()}/dm/done?oops=1`, 303);
  // Instagram peeking at the link to preview it isn't someone buying
  if (/facebookexternalhit|facebot|meta-external/i.test(req.headers.get("user-agent") ?? "")) return new NextResponse("MeSticker checkout", { headers: { "Content-Type": "text/plain" } });
  if (!studioOn() || !process.env.STRIPE_SECRET_KEY || !checkRateLimit(`dm-buy:${getClientIP(req)}`, 20, 3600_000).allowed) return sorry;
  const id = Number(orderFromKey((await params).t)?.match(/^dmsheet-(\d+)$/)?.[1]);
  const sheet = id ? await sheetById(id) : null;
  if (!sheet?.sheetUrl || !sheet.orderId) return sorry;
  try {
    const o = await linkOwner(meKey(sheet.orderId));
    if ("error" in o) return sorry;
    const n = Math.min(3, Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get("n")) || 1)));
    const built = await buildCart(o, [{ sheet: id, qty: n }]);
    if ("error" in built) return sorry;
    const { items, lines, frame, sheets, amount } = built;
    const queueId = randomUUID();
    const s = await getStripe().checkout.sessions.create({
      mode: "payment",
      allow_promotion_codes: true,
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: amount, product_data: { name: `MeSticker · ${sheets} sticker sheet${sheets === 1 ? "" : "s"}`, description: "Printed by us, mailed free in the US", images: [sheet.sheetUrl] } } }],
      shipping_address_collection: { allowed_countries: ["US"] },
      metadata: { source: "booth", kind: "studio", from: "instagram", sheets: Array(sheets).fill("pose").join("+"), queueId, orderId: o.orderId, guestId: o.guestId ?? "" },
      payment_intent_data: { metadata: { source: "studio", queueId, orderId: o.orderId } },
      success_url: `${SITE()}/dm/done?s={CHECKOUT_SESSION_ID}`,
      cancel_url: `${SITE()}/dm/done`,
    });
    await recordStudioOrder({ sessionId: s.id, guestId: o.ownerId, orderId: o.orderId, queueId, sheets, frame, preview: lines[0]?.preview ?? null, email: null, amount, items, lines });
    return s.url ? NextResponse.redirect(s.url, 303) : sorry;
  } catch (e) {
    console.error("[dm/buy]", e instanceof Error ? e.message : e);
    return sorry;
  }
}
