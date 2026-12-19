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
    ready = getDb()`CREATE TABLE IF NOT EXISTS studio_gifts (order_id TEXT PRIMARY KEY, name TEXT, from_name TEXT, promo_id TEXT, code TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
      // invites from the design studio: the project they came from, its sheet on the page, its trim, and a video
      .then(() => getDb()`ALTER TABLE studio_gifts ADD COLUMN IF NOT EXISTS project_id BIGINT, ADD COLUMN IF NOT EXISTS sheet_id BIGINT, ADD COLUMN IF NOT EXISTS frame TEXT, ADD COLUMN IF NOT EXISTS video_url TEXT`)
      .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}
export const giftsOn = () => dbOn();

export interface Gift {
  orderId: string; name: string | null; from: string | null; promoId: string | null; code: string | null;
  /** an invite: the design-studio project it was made from, the sheet it shows first, that sheet's trim, and a video of it */
  projectId?: number | null; sheetId?: number | null; frame?: string | null; videoUrl?: string | null;
}

export async function saveGift(g: Gift) {
  await ensure();
  await getDb()`INSERT INTO studio_gifts (order_id, name, from_name, promo_id, code, project_id, sheet_id, frame, video_url)
    VALUES (${g.orderId}, ${g.name}, ${g.from}, ${g.promoId}, ${g.code}, ${g.projectId ?? null}, ${g.sheetId ?? null}, ${g.frame ?? null}, ${g.videoUrl ?? null})
    ON CONFLICT (order_id) DO UPDATE SET name = EXCLUDED.name, from_name = EXCLUDED.from_name, promo_id = EXCLUDED.promo_id, code = EXCLUDED.code,
      project_id = EXCLUDED.project_id, sheet_id = EXCLUDED.sheet_id, frame = EXCLUDED.frame, video_url = EXCLUDED.video_url`;
}
const giftFrom = (r: Record<string, unknown>): Gift => ({
  orderId: String(r.order_id), name: (r.name as string) ?? null, from: (r.from_name as string) ?? null, promoId: (r.promo_id as string) ?? null, code: (r.code as string) ?? null,
  projectId: r.project_id == null ? null : Number(r.project_id), sheetId: r.sheet_id == null ? null : Number(r.sheet_id), frame: (r.frame as string) ?? null, videoUrl: (r.video_url as string) ?? null,
});
export async function getGift(orderId: string): Promise<Gift | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM studio_gifts WHERE order_id = ${orderId}`;
  return r ? giftFrom(r as Record<string, unknown>) : null;
}
/** The trim an invite's sheet was designed with (invites keep it on the gift, not the sheet). */
export async function giftFrameForSheet(sheetId: number): Promise<string | null> {
  await ensure();
  const [r] = await getDb()`SELECT frame FROM studio_gifts WHERE sheet_id = ${sheetId} AND frame IS NOT NULL LIMIT 1`;
  return r ? String(r.frame) : null;
}
/** The invite already made for a design-studio project, if any (so making it again keeps the same link). */
export async function giftForProject(projectId: number): Promise<Gift | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM studio_gifts WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 1`;
  return r ? giftFrom(r as Record<string, unknown>) : null;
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
