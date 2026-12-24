/**
 * Image storage in Neon Postgres (the database the app already uses), served
 * at /api/images/<id>. Replaces Vercel Blob, so stickers cost nothing extra.
 *
 * Neon's free tier is 0.5 GB, so old images are pruned: anything older than
 * RETENTION_DAYS, and the oldest first whenever the table grows past MAX_MB.
 * Orders print within minutes of payment, well inside that window.
 */
import { randomBytes } from "node:crypto";
import { getDb, dbOn } from "@/lib/db";
import { r2Delete, r2Get, r2On, r2Put } from "@/lib/r2";
import { SMALL_WIDTHS, type SmallWidth } from "@/lib/small-image";

const RETENTION_DAYS = Number(process.env.IMAGE_RETENTION_DAYS) || 14;
const MAX_MB = Number(process.env.IMAGE_STORE_MAX_MB) || 350;

let ready: Promise<unknown> | null = null;
function ensureTable() {
  ready ??= getDb()`
    CREATE TABLE IF NOT EXISTS stored_images (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      content_type TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
    .then(() => getDb()`CREATE INDEX IF NOT EXISTS idx_stored_images_kind_created ON stored_images(kind, created_at)`)
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

/** Public base URL for image links (the station and Stripe fetch these). */
export function publicBase() {
  if (process.env.IMAGE_PUBLIC_BASE) return process.env.IMAGE_PUBLIC_BASE.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production") return "https://mesticker.fun";
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/json": "json", "video/mp4": "mp4", "audio/wav": "wav", "audio/mpeg": "mp3", "audio/mp3": "mp3" };

/** Store bytes; returns the public URL. `kind` groups them ("sticker", "cart", "photo"). */
export async function saveImage(buf: Buffer, contentType: string, kind: string): Promise<string> {
  const id = `${kind}-${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${EXT[contentType] ?? "bin"}`;
  // a Vercel Blob store connected: images live there, the database stays tiny
  if (process.env.IMAGE_STORE === "blob" && process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import("@vercel/blob");
    const blob = await put(id, buf, { access: "public", contentType, token: process.env.BLOB_READ_WRITE_TOKEN, addRandomSuffix: false });
    return blob.url;
  }
  // Cloudflare R2 connected: images live there, the database keeps only small rows
  if (r2On()) {
    await r2Put(id, buf, contentType);
    return `${publicBase()}/api/images/${id}`;
  }
  if (!dbOn()) {
    const { devSave } = await import("@/lib/storage");
    return devSave(`data:${contentType};base64,${buf.toString("base64")}`, kind);
  }
  await ensureTable();
  await getDb()`INSERT INTO stored_images (id, kind, content_type, bytes, data) VALUES (${id}, ${kind}, ${contentType}, ${buf.length}, ${"\\x" + buf.toString("hex")}::bytea)`;
  // prune now and then (about 1 upload in 20), never blocking the caller
  if (Math.random() < 0.05) prune().catch((e) => console.error("[image-store] prune failed:", e));
  return `${publicBase()}/api/images/${id}`;
}

export async function getImage(id: string): Promise<{ data: Buffer; contentType: string } | null> {
  if (!/^[\w.-]{6,80}$/.test(id)) return null;
  if (r2On()) {
    const hit = await r2Get(id);
    if (hit || !dbOn()) return hit;
  }
  await ensureTable();
  const rows = await getDb()`SELECT content_type, encode(data, 'base64') AS b64 FROM stored_images WHERE id = ${id} AND octet_length(data) > 0`;
  if (!rows.length) return null;
  const img = { data: Buffer.from(rows[0].b64 as string, "base64"), contentType: rows[0].content_type as string };
  // an old image still in the database: copy it to R2 so it's never read from Postgres again
  // (the bytes stay in the database until migrateToR2 clears them)
  if (r2On()) await r2Put(id, img.data, img.contentType).catch((e) => console.error("[image-store] copy to R2 failed:", e));
  return img;
}

/**
 * A screen-size webp of an image (transparency kept). Made once, then kept in R2 next to the original,
 * which printing and layout keep using.
 */
export async function getSmallImage(id: string, w: SmallWidth): Promise<{ data: Buffer; contentType: string } | null> {
  const key = `w${w}-${id}`;
  if (r2On()) {
    const hit = await r2Get(key).catch(() => null);
    if (hit) return hit;
  }
  const img = await getImage(id);
  if (!img || !img.contentType.startsWith("image/")) return img;
  const { default: sharp } = await import("sharp");
  const data = await sharp(img.data).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 78, alphaQuality: 85 }).toBuffer().catch(() => null);
  if (!data) return img;
  if (r2On()) await r2Put(key, data, "image/webp").catch((e) => console.error("[image-store] small copy not kept:", e));
  return { data, contentType: "image/webp" };
}

/**
 * Move images still kept in Postgres (from before R2) to R2, `limit` at a time: upload, then empty
 * the row's bytes (the row stays, so recovery listings still find it). Owner studio action
 * "migrateImages"; run it until `left` is 0. Each image is read from the database exactly once.
 */
export async function migrateToR2(limit = 25): Promise<{ moved: number; bytes: number; left: number; failed: string[] }> {
  if (!r2On()) throw new Error("R2 isn't set up");
  await ensureTable();
  const sql = getDb();
  const rows = await sql`SELECT id, content_type, encode(data, 'base64') AS b64 FROM stored_images WHERE octet_length(data) > 0 ORDER BY created_at LIMIT ${Math.max(1, Math.min(100, limit))}`;
  const done: string[] = [];
  const failed: string[] = [];
  let bytes = 0;
  for (const r of rows) {
    const buf = Buffer.from(r.b64 as string, "base64");
    try {
      await r2Put(r.id as string, buf, r.content_type as string);
      done.push(r.id as string);
      bytes += buf.length;
    } catch (e) {
      console.error("[image-store] migrate failed:", r.id, e);
      failed.push(r.id as string);
    }
  }
  if (done.length) await sql`UPDATE stored_images SET data = ''::bytea WHERE id = ANY(${done})`;
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM stored_images WHERE octet_length(data) > 0`;
  return { moved: done.length, bytes, left: Number(n), failed };
}

/** Recent images of a kind (station recovery: stickers uploaded around a payment). */
export async function listRecent(kind: string, sinceSeconds: number) {
  await ensureTable();
  const rows = await getDb()`
    SELECT id, bytes, created_at FROM stored_images
    WHERE kind = ${kind} AND created_at >= to_timestamp(${sinceSeconds})
    ORDER BY created_at DESC LIMIT 1000`;
  return rows.map((r) => ({ url: `${publicBase()}/api/images/${r.id}`, uploadedAt: new Date(r.created_at as string).toISOString(), size: Number(r.bytes) }));
}

/**
 * Delete stored images by id, with their small copies, from the database and R2. One that fails doesn't
 * stop the rest: returns the ones that didn't go, with why. Deciding what may go is up to the caller
 * (see src/lib/guest-delete.ts: files are shared between pages).
 */
export async function removeStored(ids: string[]): Promise<Map<string, string>> {
  const failed = new Map<string, string>();
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
  if (!ids.length) return failed;
  // the database copy first: a read that finds only that one puts it back in R2
  if (dbOn()) {
    try {
      await ensureTable();
      await getDb()`DELETE FROM stored_images WHERE id = ANY(${ids})`;
    } catch (e) {
      return new Map(ids.map((id) => [id, why(e)]));
    }
  }
  if (!r2On()) return failed;
  const todo = [...ids];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let id = todo.pop(); id; id = todo.pop()) {
        try {
          // the original first: while it's there, a view would make the small copies again
          await r2Delete(id);
          await Promise.all(SMALL_WIDTHS.map((w) => r2Delete(`w${w}-${id}`)));
        } catch (e) {
          failed.set(id, why(e));
        }
      }
    })
  );
  return failed;
}

export async function prune() {
  await ensureTable();
  const sql = getDb();
  // kind 'keep' = event guests' photos and stickers, kept until they ask us to delete them
  await sql`DELETE FROM stored_images WHERE kind <> 'keep' AND created_at < NOW() - make_interval(days => ${RETENTION_DAYS})`;
  const [{ total }] = await sql`SELECT COALESCE(SUM(bytes), 0)::bigint AS total FROM stored_images WHERE kind <> 'keep'`;
  let over = Number(total) - MAX_MB * 1024 * 1024;
  if (over <= 0) return;
  // drop the oldest until under the cap
  const old = await sql`SELECT id, bytes FROM stored_images WHERE kind <> 'keep' ORDER BY created_at LIMIT 500`;
  const ids: string[] = [];
  for (const r of old) {
    if (over <= 0) break;
    ids.push(r.id as string);
    over -= Number(r.bytes);
  }
  if (ids.length) await sql`DELETE FROM stored_images WHERE id = ANY(${ids})`;
}
