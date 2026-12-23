import { randomInt } from "node:crypto";
import { getDb, dbOn } from "@/lib/db";
import { meKey } from "@/lib/me-link";
import { getCreation, getGuest } from "@/lib/guests";

/**
 * Friendly page links: mesticker.fun/<firstname>-<code> (e.g. /elijah-k7m2qx) for a guest's page.
 * The random code (7 characters, no look-alike letters) keeps them unguessable, like the /me/<key>
 * links, which keep working forever. One slug per page, made the first time its link is shown.
 * Slugs never change, so lookups are cached in memory both ways.
 */
const SITE = "https://mesticker.fun";
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no i, l, o, 0, 1
const CODE_LEN = 7;

/** Top-level paths a slug can never be (the app's own routes and a few reserved words). */
export const RESERVED = new Set([
  "api", "me", "make", "mine", "my", "s", "q", "booth", "start", "studio", "events", "gallery", "pets",
  "privacy", "refunds", "terms", "contact", "brand", "landing", "presets", "styles", "admin", "login", "logout",
  "app", "help", "support", "shop", "about", "_next", "static", "favicon.ico", "robots.txt", "sitemap.xml",
]);

/** a slug as people see it: lowercase name part(s), then a dash and the code */
export const SLUG_RE = new RegExp(`^[a-z0-9]{1,24}(?:-[a-z0-9]{1,24}){0,2}-[${ALPHABET}]{${CODE_LEN}}$`);

const byOrder = new Map<string, string>();
const bySlug = new Map<string, string>();
const remember = (slug: string, orderId: string) => {
  byOrder.set(orderId, slug);
  bySlug.set(slug, orderId);
  if (bySlug.size > 5000) {
    const first = bySlug.keys().next().value as string;
    byOrder.delete(bySlug.get(first) as string);
    bySlug.delete(first);
  }
};

let ready: Promise<unknown> | null = null;
function ensure() {
  ready ??= getDb()`CREATE TABLE IF NOT EXISTS page_slugs (slug TEXT PRIMARY KEY, order_id TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** "Elijah Connell" → "elijah"; accents dropped; nothing usable → "my-stickers" */
export function namePart(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  const ascii = first.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return ascii && !RESERVED.has(ascii) ? ascii : "my-stickers";
}

const code = () => Array.from({ length: CODE_LEN }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/** The page's slug, made on first use (named after the guest, or `name` when given). */
export async function pageSlug(orderId: string, name?: string | null): Promise<string> {
  const hit = byOrder.get(orderId);
  if (hit) return hit;
  await ensure();
  const sql = getDb();
  const [had] = await sql`SELECT slug FROM page_slugs WHERE order_id = ${orderId}`;
  if (had) {
    remember(String(had.slug), orderId);
    return String(had.slug);
  }
  let who = name;
  if (who === undefined) {
    const c = await getCreation(orderId).catch(() => null);
    who = c?.guestId ? (await getGuest(c.guestId).catch(() => null))?.name ?? null : null;
  }
  const base = namePart(who);
  for (let i = 0; i < 5; i++) {
    const slug = `${base}-${code()}`;
    const [row] = await sql`INSERT INTO page_slugs (slug, order_id) VALUES (${slug}, ${orderId}) ON CONFLICT DO NOTHING RETURNING slug`;
    if (row) {
      remember(slug, orderId);
      return slug;
    }
    // the page got a slug meanwhile (two requests at once): use that one
    const [won] = await sql`SELECT slug FROM page_slugs WHERE order_id = ${orderId}`;
    if (won) {
      remember(String(won.slug), orderId);
      return String(won.slug);
    }
  }
  throw new Error("Couldn't make a page link");
}

/** The friendly link for a page; falls back to the /me/<key> link if the database can't make one. */
export async function pageUrl(orderId: string, name?: string | null): Promise<string> {
  if (!dbOn()) return `${SITE}/me/${meKey(orderId)}`;
  try {
    return `${SITE}/${await pageSlug(orderId, name)}`;
  } catch (e) {
    console.error("[page-slug]", e);
    return `${SITE}/me/${meKey(orderId)}`;
  }
}

/** The order a slug opens, or null. */
export async function orderFromSlug(slug: string): Promise<string | null> {
  const s = slug.toLowerCase();
  if (!SLUG_RE.test(s) || RESERVED.has(s)) return null;
  const hit = bySlug.get(s);
  if (hit) return hit;
  if (!dbOn()) return null;
  await ensure();
  const [r] = await getDb()`SELECT order_id FROM page_slugs WHERE slug = ${s}`;
  if (!r) return null;
  remember(s, String(r.order_id));
  return String(r.order_id);
}

// misses per IP (someone guessing slugs): 30 an hour, then every slug is a 404 for them
const misses = new Map<string, { n: number; until: number }>();
export function slugBlocked(ip: string): boolean {
  const m = misses.get(ip);
  return !!m && m.until > Date.now() && m.n >= 30;
}
export function slugMiss(ip: string) {
  const now = Date.now();
  const m = misses.get(ip);
  if (!m || m.until <= now) misses.set(ip, { n: 1, until: now + 3600_000 });
  else m.n++;
  if (misses.size > 10000) misses.clear();
}
