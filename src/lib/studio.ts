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
      .then(() => sql`ALTER TABLE studio_stickers ADD COLUMN IF NOT EXISTS bonus BOOLEAN NOT NULL DEFAULT FALSE`)
      .then(() => sql`CREATE UNIQUE INDEX IF NOT EXISTS studio_bonus_once ON studio_stickers (order_id, style) WHERE bonus`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_photos (order_id TEXT PRIMARY KEY, url TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

export const studioOn = () => dbOn();

export interface StudioSticker { url: string; style: string | null; createdAt: string; bonus: boolean }

/** Everything made in the studio for this guest, plus the free previews made for this order. */
export async function studioStickers(guestId: string | null, orderId: string): Promise<StudioSticker[]> {
  await ensure();
  const rows = await getDb()`SELECT url, style, created_at, bonus FROM studio_stickers
    WHERE url <> '' AND ((${guestId}::text IS NOT NULL AND guest_id = ${guestId}) OR (bonus AND order_id = ${orderId}))
    ORDER BY created_at ASC`;
  return rows.map((r) => ({ url: String(r.url), style: (r.style as string) ?? null, createdAt: new Date(r.created_at as string).toISOString(), bonus: !!r.bonus }));
}

/**
 * A free preview ("see yourself as…") for this order in one look: made once, never counted
 * against the guest's limit. Returns the url when it's done, "pending" while another request
 * is drawing it, or a slot id to draw it now.
 */
export async function claimPreview(orderId: string, guestId: string | null, look: string): Promise<{ url: string } | "pending" | number> {
  await ensure();
  const sql = getDb();
  // a stuck draw (the function died) frees up after 3 minutes
  await sql`DELETE FROM studio_stickers WHERE bonus AND order_id = ${orderId} AND style = ${look} AND url = '' AND created_at < NOW() - INTERVAL '3 minutes'`;
  const ins = await sql`INSERT INTO studio_stickers (guest_id, order_id, url, style, bonus)
    VALUES (${guestId ?? `order:${orderId}`}, ${orderId}, '', ${look}, TRUE)
    ON CONFLICT (order_id, style) WHERE bonus DO NOTHING RETURNING id`;
  if (ins.length) return Number(ins[0].id);
  const [r] = await sql`SELECT url FROM studio_stickers WHERE bonus AND order_id = ${orderId} AND style = ${look}`;
  return r && r.url ? { url: String(r.url) } : "pending";
}

/** Reserve one of the guest's generations; false once they've used them all. */
export async function reserveGeneration(guestId: string, orderId: string, style: string): Promise<number | null> {
  await ensure();
  const rows = await getDb()`
    INSERT INTO studio_stickers (guest_id, order_id, url, style)
    SELECT ${guestId}, ${orderId}, '', ${style.slice(0, 200)}
    WHERE (SELECT COUNT(*) FROM studio_stickers WHERE guest_id = ${guestId} AND NOT bonus) < ${STUDIO_LIMIT}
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
  const [r] = await getDb()`SELECT COUNT(*)::int AS n FROM studio_stickers WHERE guest_id = ${guestId} AND NOT bonus`;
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
