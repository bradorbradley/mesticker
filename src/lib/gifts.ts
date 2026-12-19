import { dbOn, getDb } from "@/lib/db";
import { getStripe } from "@/lib/stripe";

/**
 * Gift pages: the owner sets up a /me page for a friend (their sheet, plus the style sheets made
 * from their photo), with their first sheet free through a single-use Stripe promotion code that
 * checkout applies by itself.
 */
let ready: Promise<unknown> | null = null;
function ensure() {
  if (!ready)
    ready = getDb()`CREATE TABLE IF NOT EXISTS studio_gifts (order_id TEXT PRIMARY KEY, name TEXT, from_name TEXT, promo_id TEXT, code TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}
export const giftsOn = () => dbOn();

export interface Gift { orderId: string; name: string | null; from: string | null; promoId: string | null; code: string | null }

export async function saveGift(g: Gift) {
  await ensure();
  await getDb()`INSERT INTO studio_gifts (order_id, name, from_name, promo_id, code) VALUES (${g.orderId}, ${g.name}, ${g.from}, ${g.promoId}, ${g.code})
    ON CONFLICT (order_id) DO UPDATE SET name = EXCLUDED.name, from_name = EXCLUDED.from_name, promo_id = EXCLUDED.promo_id, code = EXCLUDED.code`;
}
export async function getGift(orderId: string): Promise<Gift | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM studio_gifts WHERE order_id = ${orderId}`;
  return r ? { orderId, name: (r.name as string) ?? null, from: (r.from_name as string) ?? null, promoId: (r.promo_id as string) ?? null, code: (r.code as string) ?? null } : null;
}

/** A single-use code worth one sheet ($ off, once), for a friend's first sheet. */
export async function createFreeSheetCode(name: string, cents: number) {
  const stripe = getStripe();
  const coupon = await stripe.coupons.create({ amount_off: cents, currency: "usd", duration: "once", max_redemptions: 1, name: `First sheet free · ${name}`.slice(0, 40) });
  const base = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "FRIEND";
  const code = `${base}FREE${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const promo = await stripe.promotionCodes.create({ coupon: coupon.id, code, max_redemptions: 1 });
  return { promoId: promo.id, code };
}

/** Is the friend's free-sheet code still unused? */
export async function giftStillFree(g: Gift | null): Promise<boolean> {
  if (!g?.promoId || !process.env.STRIPE_SECRET_KEY) return false;
  try {
    const p = await getStripe().promotionCodes.retrieve(g.promoId);
    return p.active && (p.max_redemptions == null || p.times_redeemed < p.max_redemptions);
  } catch {
    return false;
  }
}
