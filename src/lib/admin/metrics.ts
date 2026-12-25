import { bundlePrice } from "@/lib/booth-config";
import { queueTable } from "@/lib/booth-queue";
import { dbOn, getDb } from "@/lib/db";
import { getPartyEvent } from "@/lib/party-events";
import { STICKER_STYLES } from "@/lib/sticker-styles";
import { rowsOrNone } from "./data";
import { getDoc, putDoc } from "./docs";
import { buckets, summarize, type Metrics, type Range, type RawMetrics } from "./metrics-math";
import { OWNER_CANCEL } from "./rules";

/**
 * The admin's numbers: sums done by the database, kept for ten minutes, so opening the page again
 * costs nothing. Money leaves out free events, the owner's own prints and test payments.
 * Not known to us, and said so on the page: visitors, refunds, and what a booth order really
 * charged (we only keep how many sheets, so it's our price list).
 */
const KEEP_MS = 10 * 60_000;
const TEST_EMAIL = "delivered@resend.dev";
const num = (v: unknown) => (v == null ? null : Number(v));

export async function metrics(range: Range, tz: string, fresh: boolean): Promise<Metrics | null> {
  if (!dbOn()) return null;
  const name = `numbers-${range}-${tz.replace(/\W+/g, "_")}`;
  const had = fresh ? null : await getDoc<Metrics>(name).catch(() => null);
  if (had && Date.now() - Date.parse(had.at) < KEEP_MS) return had;
  const m = await compute(range, tz);
  await putDoc(name, m).catch(() => {});
  return m;
}

async function compute(range: Range, tz: string): Promise<Metrics> {
  await queueTable();
  const sql = getDb();
  const now = Date.now();
  let slug: string | null = null;
  if (range === "event") {
    // the last party people made stickers at (website, gift and Instagram pages aren't parties)
    const [e] = await rowsOrNone(sql`SELECT event FROM guest_creations WHERE event NOT IN ('web', 'gift', 'instagram') ORDER BY created_at DESC LIMIT 1`);
    slug = e ? String(e.event) : null;
    if (!slug) return summarize(range, null, { booth: [], mail: [], prints: { orders: 0, sheets: 0, failed: 0, sheetSeconds: null, waitSeconds: null }, made: 0, bought: 0, styles: [] }, [], bundlePrice, String, now);
  }
  const span = range === "event" ? { from: 0, keys: [] as string[] } : buckets(range, now, tz);
  const from = new Date(span.from).toISOString();
  const fmt = range === "today" ? "YYYY-MM-DD HH24" : "YYYY-MM-DD";

  const [booth, mail, prints, people, styles] = await Promise.all([
    rowsOrNone(sql`
      SELECT to_char(q.created_at AT TIME ZONE ${tz}, ${fmt}) AS key, array_length(string_to_array(q.product_id, '+'), 1) AS sheets, COUNT(*)::int AS orders
      FROM booth_queue q
      WHERE q.verified AND q.checkout_id IS NOT NULL AND q.checkout_id NOT LIKE 'cs_test%' AND q.created_at >= ${from}
        AND (${slug}::text IS NULL OR EXISTS (SELECT 1 FROM guest_creations c WHERE c.order_id = q.id AND c.event = ${slug}))
      GROUP BY 1, 2`),
    rowsOrNone(sql`
      SELECT to_char(COALESCE(o.paid_at, o.created_at) AT TIME ZONE ${tz}, ${fmt}) AS key, COUNT(*)::int AS orders, COALESCE(SUM(o.amount), 0)::int AS cents
      FROM studio_orders o
      WHERE o.status <> 'pending' AND o.amount > 0 AND o.session_id NOT LIKE 'cs_test%' AND o.email IS DISTINCT FROM ${TEST_EMAIL} AND COALESCE(o.paid_at, o.created_at) >= ${from}
        AND (${slug}::text IS NULL OR EXISTS (SELECT 1 FROM guest_creations c WHERE c.order_id = o.order_id AND c.event = ${slug}))
      GROUP BY 1`),
    rowsOrNone(sql`
      WITH q AS (
        SELECT status, array_length(string_to_array(product_id, '+'), 1) AS n, booth_id, verified, checkout_id, claimed_at, done_at,
          EXTRACT(EPOCH FROM done_at - claimed_at) / GREATEST(array_length(string_to_array(product_id, '+'), 1), 1) AS each, EXTRACT(EPOCH FROM claimed_at - created_at) AS wait
        FROM booth_queue q
        WHERE status IN ('done', 'failed') AND done_at >= ${from} AND error IS DISTINCT FROM ${OWNER_CANCEL}
          AND (${slug}::text IS NULL OR EXISTS (SELECT 1 FROM guest_creations c WHERE c.order_id = q.id AND c.event = ${slug}))
      )
      SELECT COUNT(*) FILTER (WHERE status = 'done')::int AS orders, COALESCE(SUM(n) FILTER (WHERE status = 'done'), 0)::int AS sheets, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY each) FILTER (WHERE status = 'done' AND each > 60 AND each < 1500) AS sheet_seconds,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY wait) FILTER (WHERE status = 'done' AND verified AND booth_id NOT IN ('mail', 'studio') AND wait >= 0 AND wait < 7200) AS wait_seconds
      FROM q`),
    // people who made stickers, and how many of those same people paid for some
    rowsOrNone(sql`
      WITH made AS (
        SELECT DISTINCT COALESCE(guest_id, order_id) AS who FROM guest_creations WHERE created_at >= ${from} AND event <> 'gift' AND (${slug}::text IS NULL OR event = ${slug})
      ), paid AS (
        SELECT COALESCE(c.guest_id, c.order_id) AS who FROM guest_creations c JOIN booth_queue q ON q.id = c.order_id WHERE q.verified AND q.checkout_id IS NOT NULL AND q.checkout_id NOT LIKE 'cs_test%'
        UNION SELECT COALESCE(c.guest_id, c.order_id) FROM guest_creations c JOIN studio_orders o ON o.order_id = c.order_id WHERE o.status <> 'pending' AND o.amount > 0 AND o.session_id NOT LIKE 'cs_test%'
      )
      SELECT COUNT(*)::int AS made, COUNT(*) FILTER (WHERE who IN (SELECT who FROM paid))::int AS bought FROM made`),
    rowsOrNone(sql`
      SELECT s.look, COUNT(*)::int AS n FROM studio_sheets s
      WHERE s.active AND NOT s.bonus AND s.look <> 'gift' AND s.created_at >= ${from}
        AND (${slug}::text IS NULL OR EXISTS (SELECT 1 FROM guest_creations c WHERE c.order_id = s.order_id AND c.event = ${slug}))
      GROUP BY 1`),
  ]);
  const p = prints[0] ?? {}, who = people[0] ?? {};
  const raw: RawMetrics = {
    booth: booth.map((r) => ({ key: String(r.key), sheets: Number(r.sheets) || 1, orders: Number(r.orders) })),
    mail: mail.map((r) => ({ key: String(r.key), orders: Number(r.orders), cents: Number(r.cents) })),
    prints: { orders: Number(p.orders) || 0, sheets: Number(p.sheets) || 0, failed: Number(p.failed) || 0, sheetSeconds: num(p.sheet_seconds), waitSeconds: num(p.wait_seconds) },
    made: Number(who.made) || 0,
    bought: Number(who.bought) || 0,
    styles: styles.map((r) => ({ look: String(r.look), n: Number(r.n) })),
  };
  const style = (look: string) => STICKER_STYLES.find((s) => s.id === look)?.name ?? "Custom";
  return summarize(range, slug && (getPartyEvent(slug)?.name ?? slug), raw, span.keys, bundlePrice, style, now);
}
