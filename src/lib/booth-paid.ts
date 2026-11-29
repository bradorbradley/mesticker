import type Stripe from "stripe";
import { getDb } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { sendAlert } from "@/lib/alerts";
import { checkoutsNotQueued, verifyCheckout } from "@/lib/booth-queue";

/**
 * Paid booth checkouts, checked against the print queue the moment the payment is seen, so a
 * paid order that never reached the queue (the booth tab closed or lost Wi-Fi before it sent
 * the stickers) is caught at order time, not by a later sweep.
 *
 * A payment is seen up to three ways, whichever comes first (each one is idempotent):
 *  - the booth screen's own payment poll (GET /api/booth/checkout?id=…)
 *  - the guest's phone landing on /booth/paid after paying (Stripe adds the session id)
 *  - Stripe's payment_intent.succeeded webhook, if it's set up (/api/order/confirm)
 *
 * Each one marks the checkout's queued order paid right away (it prints, counts as waiting and
 * shows "in line" to the guest without waiting for the station's Stripe check) and records the
 * payment. If the checkout still has no order on the queue MISSING_AFTER_SECONDS later, that's
 * logged as a [station-health] warning, sent to ALERT_WEBHOOK_URL when set, and shown by
 * stationHealth() as a problem, once per payment.
 *
 * Neon in production; without DATABASE_URL (local dev) it lives in memory.
 */

/** The booth sends the order before the guest pays and again once paid; this is past both. */
export const MISSING_AFTER_SECONDS = 120;
/** A missing order stays a problem this long (it's refunded or rebuilt by then). */
const SHOW_FOR_MINUTES = 60;

type Paid = { checkoutId: string; productId: string; amount: number | null; paidAt: number; via: string; alertedAt: number | null };

const inMemory = () => !process.env.DATABASE_URL;
function memory(): Map<string, Paid> {
  const g = globalThis as { __boothPaid?: Map<string, Paid> };
  return (g.__boothPaid ??= new Map());
}

let tableReady: Promise<unknown> | null = null;
function ensureTable() {
  if (!tableReady) {
    const sql = getDb();
    tableReady = sql`
      CREATE TABLE IF NOT EXISTS booth_paid (
        checkout_id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        amount INTEGER,
        paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        seen_via TEXT,
        alerted_at TIMESTAMPTZ
      )
    `.catch((e) => {
      tableReady = null;
      throw e;
    });
  }
  return tableReady;
}

/** Record a payment the first time it's seen. True if this call recorded it. */
async function recordPaid(p: Omit<Paid, "paidAt" | "alertedAt">): Promise<boolean> {
  if (inMemory()) {
    if (memory().has(p.checkoutId)) return false;
    memory().set(p.checkoutId, { ...p, paidAt: Date.now(), alertedAt: null });
    return true;
  }
  await ensureTable();
  const rows = await getDb()`
    INSERT INTO booth_paid (checkout_id, product_id, amount, seen_via) VALUES (${p.checkoutId}, ${p.productId}, ${p.amount}, ${p.via})
    ON CONFLICT (checkout_id) DO NOTHING
    RETURNING checkout_id
  `;
  return rows.length > 0;
}

/** Payments from the last hour, MISSING_AFTER_SECONDS or more ago. */
async function recentPaid(): Promise<Paid[]> {
  const now = Date.now();
  const fresh = (p: Paid) => now - p.paidAt >= MISSING_AFTER_SECONDS * 1000 && now - p.paidAt <= SHOW_FOR_MINUTES * 60_000;
  if (inMemory()) return [...memory().values()].filter(fresh);
  await ensureTable();
  const rows = await getDb()`
    SELECT checkout_id, product_id, amount, paid_at, seen_via, alerted_at FROM booth_paid
    WHERE paid_at < NOW() - make_interval(secs => ${MISSING_AFTER_SECONDS})
      AND paid_at > NOW() - make_interval(mins => ${SHOW_FOR_MINUTES})
    ORDER BY paid_at LIMIT 50
  `;
  return (rows as Record<string, unknown>[]).map((r) => ({
    checkoutId: String(r.checkout_id),
    productId: String(r.product_id),
    amount: r.amount == null ? null : Number(r.amount),
    paidAt: new Date(r.paid_at as string).getTime(),
    via: String(r.seen_via ?? ""),
    alertedAt: r.alerted_at ? new Date(r.alerted_at as string).getTime() : null,
  }));
}

/** Paid, past the grace time, and still nothing on the queue for it. */
async function missingPaid(): Promise<Paid[]> {
  const paid = await recentPaid();
  const missing = new Set(await checkoutsNotQueued(paid.map((p) => p.checkoutId)));
  return paid.filter((p) => missing.has(p.checkoutId));
}

/** Take the alert for one payment (true once, ever, across server instances). */
async function claimAlert(checkoutId: string): Promise<boolean> {
  if (inMemory()) {
    const p = memory().get(checkoutId);
    if (!p || p.alertedAt) return false;
    p.alertedAt = Date.now();
    return true;
  }
  const rows = await getDb()`UPDATE booth_paid SET alerted_at = NOW() WHERE checkout_id = ${checkoutId} AND alerted_at IS NULL RETURNING checkout_id`;
  return rows.length > 0;
}

const sheetsOf = (productId: string) => productId.split("+").filter(Boolean).length || 1;
const dollars = (cents: number | null) => (cents == null ? "" : `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`);

/** For stationHealth(): paid orders that never reached the queue. */
export async function paidNotQueued(): Promise<{ count: number; oldestSeconds: number | null; sheets: number }> {
  const missing = await missingPaid();
  if (!missing.length) return { count: 0, oldestSeconds: null, sheets: 0 };
  const oldest = Math.min(...missing.map((p) => p.paidAt));
  return { count: missing.length, oldestSeconds: Math.round((Date.now() - oldest) / 1000), sheets: missing.reduce((n, p) => n + sheetsOf(p.productId), 0) };
}

/**
 * Alert, once per payment, for every paid order that hasn't reached the queue. Cheap when there
 * are none (one small query), so it runs on the station's heartbeat and on health checks too.
 */
export async function alertMissingPaid(why: string): Promise<number> {
  let sent = 0;
  for (const p of await missingPaid()) {
    if (!(await claimAlert(p.checkoutId))) continue;
    sent++;
    const mins = Math.max(1, Math.round((Date.now() - p.paidAt) / 60000));
    const n = sheetsOf(p.productId);
    const what = `${n} sheet${n > 1 ? "s" : ""}${p.amount != null ? `, ${dollars(p.amount)}` : ""}`;
    console.warn(`[station-health] ${JSON.stringify({ why: "paid order missing from print queue", seen: why, state: "attention", urgent: true, problems: [`A guest paid ${mins} min ago (${what}) and the order never reached the print queue`], sheets: n, amount: p.amount, paidVia: p.via })}`);
    await sendAlert({
      level: "critical",
      title: "Paid order didn't reach the printer",
      message: `A guest paid ${mins} min ago (${what}), but the booth never sent the stickers to the print queue. Check the booth screen; if the order is gone, refund it in Stripe (paid around ${new Date(p.paidAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET).`,
    }).catch(() => {});
  }
  return sent;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A booth checkout's payment was seen. Marks its queued order paid and records the payment. With
 * `watch`, if the checkout has nothing on the queue yet, waits out the grace time and alerts if
 * it's still missing: call it from after() on a route whose maxDuration covers the wait.
 */
export async function confirmBoothPayment(session: Stripe.Checkout.Session, via: string, { watch = false } = {}): Promise<void> {
  if (session.payment_status !== "paid" || session.metadata?.source !== "booth") return;
  const productId = session.metadata?.sheets ?? "";
  try {
    const first = await recordPaid({ checkoutId: session.id, productId, amount: session.amount_total ?? null, via });
    const onQueue = await verifyCheckout(session.id, productId);
    if (first) console.log(`[booth-paid] ${JSON.stringify({ via, sheets: sheetsOf(productId), amount: session.amount_total ?? null, onQueue: onQueue > 0 })}`);
    if (onQueue || !watch) return;
    await sleep((MISSING_AFTER_SECONDS + 5) * 1000);
    await alertMissingPaid(via);
  } catch (e) {
    console.error("[booth-paid] confirm failed:", e instanceof Error ? e.message : e);
  }
}

/** Same, from a checkout id (the guest's paid page) or a payment intent (Stripe's webhook). */
export async function confirmBoothPaymentById(id: string, via: string, opts?: { watch?: boolean }): Promise<void> {
  if (!process.env.STRIPE_SECRET_KEY) return;
  try {
    const stripe = getStripe();
    const session = id.startsWith("cs_")
      ? await stripe.checkout.sessions.retrieve(id)
      : id.startsWith("pi_")
        ? (await stripe.checkout.sessions.list({ payment_intent: id, limit: 1 })).data[0]
        : undefined;
    if (session) await confirmBoothPayment(session, via, opts);
  } catch (e) {
    console.error("[booth-paid] lookup failed:", e instanceof Error ? e.message : e);
  }
}
