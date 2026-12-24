import { fileKey, type GuestStore, type Scope } from "@/lib/guest-delete";
import { removeStored } from "@/lib/image-store";
import { getDb } from "@/lib/db";
import { PARTY_EVENTS } from "@/lib/party-events";

/** Just enough of the Neon client, so a test database can stand in. */
export interface Sql {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  transaction(list: { text: string; params: unknown[] }[]): Promise<unknown>;
}
const neonSql = (): Sql => {
  const db = getDb();
  return { query: (t, p) => db.query(t, p) as Promise<Record<string, unknown>[]>, transaction: (l) => db.transaction(l.map((q) => db.query(q.text, q.params))) };
};

/**
 * Whose rows are whose: $1 = their owner ids, $2 = their order ids. Not here, so kept: guest_consents (the
 * proof of what they agreed to), studio_orders (paid orders) and booth_queue (the print history).
 */
const THEIRS: Record<string, string> = {
  studio_sheets: "guest_id = ANY($1) OR (bonus AND order_id = ANY($2))",
  studio_stickers: "guest_id = ANY($1) OR (bonus AND order_id = ANY($2))",
  studio_guest_photos: "guest_id = ANY($1)",
  studio_photos: "order_id = ANY($2)",
  studio_styles: "owner_id = ANY($1)",
  design_chats: "owner_id = ANY($1) OR order_id = ANY($2)",
  studio_gifts: "order_id = ANY($2)",
  page_slugs: "order_id = ANY($2)",
  sheet_shares: "sender_owner = ANY($1) OR sender_order = ANY($2) OR recipient_guest = ANY($1) OR recipient_order = ANY($2)",
  make_requests: "split_part(id, ':', 1) = ANY($2)",
  guest_creations: "order_id = ANY($2)",
  event_guests: "id = ANY($1)",
};
// both parameters always mentioned, so Postgres knows their types
const where = (t: string) => `($1::text[] IS NOT NULL AND $2::text[] IS NOT NULL AND (${THEIRS[t]}))`;

/** Mentions that don't count as a use: the files themselves, our own waiting list, and saved copies of old answers. */
const NOT_A_USE = new Set(["stored_images", "guest_file_deletes", "make_requests"]);

export function guestStore(sql: Sql = neonSql(), removeFiles: GuestStore["removeFiles"] = removeStored): GuestStore {
  // every table there is, so one added later is checked too
  const tables = async () => (await sql.query("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'")).map((r) => String(r.table_name)).filter((t) => /^\w+$/.test(t));
  const theirs = async () => {
    const have = new Set(await tables());
    return Object.keys(THEIRS).filter((t) => have.has(t));
  };
  const waitingTable = () => sql.query("CREATE TABLE IF NOT EXISTS guest_file_deletes (image_id TEXT PRIMARY KEY, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  return {
    async scope(guestId) {
      // "order:<id>": a page nobody has put an email on yet
      const order = guestId.startsWith("order:") ? guestId.slice(6) : null;
      if (order) {
        const r = await sql.query("SELECT order_id FROM guest_creations WHERE order_id = $1 AND guest_id IS NULL", [order]);
        return r.length ? { owners: [guestId], orders: [order] } : null;
      }
      const [g] = await sql.query("SELECT id FROM event_guests WHERE id = $1", [guestId]);
      if (!g) return null;
      const orders = (await sql.query("SELECT order_id FROM guest_creations WHERE guest_id = $1", [guestId])).map((r) => String(r.order_id));
      return { owners: [guestId, ...orders.map((o) => `order:${o}`)], orders };
    },
    async rows(s: Scope) {
      const out: Record<string, string[]> = {};
      for (const t of await theirs()) out[t] = (await sql.query(`SELECT x_row::text AS row FROM "${t}" AS x_row WHERE ${where(t)}`, [s.owners, s.orders])).map((r) => String(r.row));
      return out;
    },
    async usedKeys(keys, s) {
      const wanted = new Set(keys);
      // pictures the event pages have written into the code (hosts, logos)
      const used = new Set((JSON.stringify(PARTY_EVENTS).match(/[0-9a-f]{12}(?=\.[a-z0-9]{3,4})/g) ?? []).filter((k) => wanted.has(k)));
      for (const t of await tables()) {
        if (NOT_A_USE.has(t)) continue;
        const mine = s && THEIRS[t];
        const rows = await sql.query(
          `SELECT DISTINCT m[1] AS k FROM "${t}" AS x_row CROSS JOIN LATERAL regexp_matches(x_row::text, '([0-9a-f]{12})\\.[a-z0-9]{3,4}', 'g') AS m
           WHERE m[1] = ANY($${mine ? 3 : 1}::text[])${mine ? ` AND ${where(t)} IS NOT TRUE` : ""}`,
          mine ? [s.owners, s.orders, keys] : [keys]
        );
        for (const r of rows) used.add(String(r.k));
      }
      return used;
    },
    async deleteRows(s, files) {
      await waitingTable();
      await sql.transaction([
        { text: "INSERT INTO guest_file_deletes (image_id) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING", params: [files] },
        ...(await theirs()).map((t) => ({ text: `DELETE FROM "${t}" WHERE ${where(t)}`, params: [s.owners, s.orders] })),
      ]);
    },
    async waiting(limit) {
      await waitingTable();
      return (await sql.query("SELECT image_id FROM guest_file_deletes ORDER BY created_at LIMIT $1", [limit])).map((r) => String(r.image_id)).filter((id) => fileKey(id));
    },
    async settle(done, failed) {
      if (done.length) await sql.query("DELETE FROM guest_file_deletes WHERE image_id = ANY($1::text[])", [done]);
      if (failed.size) await sql.query("UPDATE guest_file_deletes w SET error = left(f.error, 300) FROM unnest($1::text[], $2::text[]) AS f(id, error) WHERE w.image_id = f.id", [[...failed.keys()], [...failed.values()]]);
    },
    removeFiles,
  };
}
