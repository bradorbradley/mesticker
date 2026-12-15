import { dbOn, getDb } from "@/lib/db";

/**
 * The guest studio (/me/<key>): new stickers a returning guest makes from their photo, and the
 * sheets they order to be printed and mailed by hand. Postgres only.
 */
export const STUDIO_LIMIT = Number(process.env.STUDIO_LIMIT) || 5;

let ready: Promise<unknown> | null = null;
function ensure() {
  if (!ready) {
    const sql = getDb();
    ready = sql`CREATE TABLE IF NOT EXISTS studio_stickers (
        id BIGSERIAL PRIMARY KEY, guest_id TEXT NOT NULL, order_id TEXT NOT NULL, url TEXT NOT NULL,
        style TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
      .then(() => sql`CREATE INDEX IF NOT EXISTS studio_stickers_guest ON studio_stickers (guest_id)`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_orders (
        session_id TEXT PRIMARY KEY, guest_id TEXT NOT NULL, order_id TEXT NOT NULL, queue_id TEXT NOT NULL,
        sheets INT NOT NULL, alerted_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_photos (order_id TEXT PRIMARY KEY, url TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

export const studioOn = () => dbOn();

export interface StudioSticker { url: string; style: string | null; createdAt: string }

export async function studioStickers(guestId: string): Promise<StudioSticker[]> {
  await ensure();
  const rows = await getDb()`SELECT url, style, created_at FROM studio_stickers WHERE guest_id = ${guestId} ORDER BY created_at ASC`;
  return rows.map((r) => ({ url: String(r.url), style: (r.style as string) ?? null, createdAt: new Date(r.created_at as string).toISOString() }));
}

/** Reserve one of the guest's generations; false once they've used them all. */
export async function reserveGeneration(guestId: string, orderId: string, style: string): Promise<number | null> {
  await ensure();
  const rows = await getDb()`
    INSERT INTO studio_stickers (guest_id, order_id, url, style)
    SELECT ${guestId}, ${orderId}, '', ${style.slice(0, 200)}
    WHERE (SELECT COUNT(*) FROM studio_stickers WHERE guest_id = ${guestId}) < ${STUDIO_LIMIT}
    RETURNING id`;
  return rows.length ? Number(rows[0].id) : null;
}
export async function fillGeneration(id: number, url: string) {
  await getDb()`UPDATE studio_stickers SET url = ${url} WHERE id = ${id}`;
}
/** A failed generation doesn't count against the guest. */
export async function releaseGeneration(id: number) {
  await getDb()`DELETE FROM studio_stickers WHERE id = ${id}`;
}
export async function usedGenerations(guestId: string): Promise<number> {
  await ensure();
  const [r] = await getDb()`SELECT COUNT(*)::int AS n FROM studio_stickers WHERE guest_id = ${guestId}`;
  return Number(r.n);
}

export async function recordStudioOrder(o: { sessionId: string; guestId: string; orderId: string; queueId: string; sheets: number }) {
  await ensure();
  await getDb()`INSERT INTO studio_orders (session_id, guest_id, order_id, queue_id, sheets)
    VALUES (${o.sessionId}, ${o.guestId}, ${o.orderId}, ${o.queueId}, ${o.sheets}) ON CONFLICT (session_id) DO NOTHING`;
}
/** Mark a paid order as announced to the owner; true only the first time. */
export async function claimStudioAlert(sessionId: string): Promise<{ queueId: string; sheets: number } | null> {
  await ensure();
  const rows = await getDb()`UPDATE studio_orders SET alerted_at = NOW() WHERE session_id = ${sessionId} AND alerted_at IS NULL RETURNING queue_id, sheets`;
  return rows.length ? { queueId: String(rows[0].queue_id), sheets: Number(rows[0].sheets) } : null;
}

/** The photo the studio starts from for this order, when the owner set a better one (e.g. a solo shot instead of a group photo). */
export async function studioPhoto(orderId: string): Promise<string | null> {
  await ensure();
  const [r] = await getDb()`SELECT url FROM studio_photos WHERE order_id = ${orderId}`;
  return r ? String(r.url) : null;
}
export async function setStudioPhoto(orderId: string, url: string) {
  await ensure();
  await getDb()`INSERT INTO studio_photos (order_id, url) VALUES (${orderId}, ${url}) ON CONFLICT (order_id) DO UPDATE SET url = EXCLUDED.url, updated_at = NOW()`;
}
