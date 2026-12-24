import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { getGuest, hasEmail, noEmailAddress, validEmail, type Guest } from "@/lib/guests";
import type { CustomStyle } from "@/lib/sticker-styles";

/**
 * Accounts on the guest page: a phone number (plus optional email and Instagram handle) is the
 * account. Also the guest's saved styles, the cached title/decor art for party sheets, and
 * phone login codes. Postgres only.
 *
 * Before someone has an account, what they make belongs to their link ("order:<orderId>"); when
 * they add their number it moves to their account.
 */
let ready: Promise<unknown> | null = null;
export function ensureAccountTables() {
  if (!ready) {
    const sql = getDb();
    ready = sql`ALTER TABLE event_guests ADD COLUMN IF NOT EXISTS phone TEXT, ADD COLUMN IF NOT EXISTS instagram TEXT, ADD COLUMN IF NOT EXISTS sms_consent BOOLEAN NOT NULL DEFAULT FALSE`
      .then(() => sql`CREATE UNIQUE INDEX IF NOT EXISTS event_guests_phone ON event_guests (phone) WHERE phone IS NOT NULL`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_styles (
        id BIGSERIAL PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, theme TEXT NOT NULL, outfit TEXT NOT NULL DEFAULT '',
        party_theme TEXT NOT NULL DEFAULT 'classic', decor JSONB NOT NULL DEFAULT '[]'::jsonb, poses JSONB NOT NULL DEFAULT '[]'::jsonb,
        preview TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE INDEX IF NOT EXISTS studio_styles_owner ON studio_styles (owner_id)`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_art (key TEXT PRIMARY KEY, url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS me_login_codes (
        phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, tries INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      // a sheet on the party template: its title, trim theme, corner decor and (custom) style
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS title TEXT, ADD COLUMN IF NOT EXISTS theme TEXT, ADD COLUMN IF NOT EXISTS frame TEXT,
        ADD COLUMN IF NOT EXISTS decor JSONB, ADD COLUMN IF NOT EXISTS style_id BIGINT, ADD COLUMN IF NOT EXISTS outfit TEXT`)
      // the poses being drawn by /api/me/make itself (in parallel with the main sticker): when it started, and any that failed
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS prefetch_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS prefetch_failed JSONB`)
      // their Instagram handle on the order, so the sticker video they DM us for can be matched to it
      .then(() => sql`ALTER TABLE studio_orders ADD COLUMN IF NOT EXISTS instagram TEXT`)
      // a party sheet renamed or removed from their page by the guest
      .then(() => sql`ALTER TABLE guest_creations ADD COLUMN IF NOT EXISTS page_label TEXT, ADD COLUMN IF NOT EXISTS page_hidden BOOLEAN NOT NULL DEFAULT FALSE`)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/** Put the guest's Instagram handle on their orders that don't have one yet. */
export async function tagOrdersInstagram(ownerIds: string[], orderId: string, handle: string) {
  await ensureAccountTables();
  await getDb()`UPDATE studio_orders SET instagram = ${handle} WHERE instagram IS NULL AND (guest_id = ANY(${ownerIds}) OR order_id = ${orderId})`;
}
export async function setOrderInstagram(sessionId: string, handle: string) {
  await ensureAccountTables();
  await getDb()`UPDATE studio_orders SET instagram = ${handle} WHERE session_id = ${sessionId}`;
}

export interface Contact { phone: string | null; email: string | null; instagram: string | null }

/** The guest's phone, email (real ones only) and Instagram handle. */
export async function contactOf(guestId: string): Promise<Contact> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT email, phone, instagram FROM event_guests WHERE id = ${guestId}`;
  if (!r) return { phone: null, email: null, instagram: null };
  return { phone: (r.phone as string) ?? null, email: hasEmail(r.email as string) ? String(r.email) : null, instagram: (r.instagram as string) ?? null };
}

export const cleanHandle = (raw: unknown) => {
  if (typeof raw !== "string") return null;
  const h = raw.trim().replace(/^@+/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(h) ? h.toLowerCase() : null;
};

/** Move everything made on a link before it had an account onto the account. */
async function adoptLink(orderId: string, guestId: string) {
  const sql = getDb();
  const from = `order:${orderId}`;
  await sql`UPDATE studio_sheets SET guest_id = ${guestId} WHERE guest_id = ${from} AND NOT bonus AND look <> 'gift'`;
  await sql`UPDATE studio_orders SET guest_id = ${guestId} WHERE guest_id = ${from}`;
  await sql`UPDATE studio_styles SET owner_id = ${guestId} WHERE owner_id = ${from}`;
  await sql`INSERT INTO studio_guest_photos (guest_id, url, created_at) SELECT ${guestId}, url, created_at FROM studio_guest_photos WHERE guest_id = ${from} ON CONFLICT DO NOTHING`;
}

/**
 * Save the guest's contact details on this link's account (made if there isn't one). A phone
 * number that already belongs to someone else isn't taken over here (that needs the texted code):
 * the result says so. Same for an email that's someone else's.
 */
export async function saveContact(
  orderId: string,
  input: { name?: string | null; phone?: string | null; email?: string | null; instagram?: string | null; sms: boolean }
): Promise<{ guest: Guest; phoneTaken: boolean } | null> {
  await ensureAccountTables();
  const sql = getDb();
  const [c] = await sql`SELECT guest_id FROM guest_creations WHERE order_id = ${orderId}`;
  if (!c) return null;
  const name = input.name?.trim().slice(0, 40) || null;
  const phone = input.phone ?? null;
  const email = validEmail(input.email) ? input.email.trim().toLowerCase() : null;
  let guestId = (c.guest_id as string) ?? null;

  let phoneTaken = false;
  if (phone) {
    const [other] = await sql`SELECT id FROM event_guests WHERE phone = ${phone}`;
    if (other && other.id !== guestId) phoneTaken = true;
  }
  let emailOk = !!email;
  if (email) {
    const [other] = await sql`SELECT id FROM event_guests WHERE email = ${email}`;
    if (other && other.id !== guestId) emailOk = false;
  }
  if (!guestId) {
    guestId = randomUUID();
    await sql`INSERT INTO event_guests (id, email, name, token, marketing_consent) VALUES (${guestId}, ${emailOk ? email : noEmailAddress()}, ${name}, ${randomBytes(18).toString("base64url")}, ${input.sms})`;
    await sql`UPDATE guest_creations SET guest_id = ${guestId} WHERE order_id = ${orderId}`;
  }
  const [cur] = await sql`SELECT email FROM event_guests WHERE id = ${guestId}`;
  const setEmail = emailOk && !hasEmail(cur?.email as string) ? email : null;
  await sql`UPDATE event_guests SET
      name = COALESCE(${name}, name),
      phone = COALESCE(${phoneTaken ? null : phone}, phone),
      email = COALESCE(${setEmail}, email),
      instagram = COALESCE(${input.instagram ?? null}, instagram),
      sms_consent = sms_consent OR ${input.sms && !!phone && !phoneTaken},
      marketing_consent = marketing_consent OR ${input.sms},
      updated_at = NOW()
    WHERE id = ${guestId}`;
  await adoptLink(orderId, guestId);
  return { guest: (await getGuest(guestId))!, phoneTaken };
}

/** Move this link onto the account that owns this phone (after they proved it with a texted code). */
export async function joinPhoneAccount(orderId: string, phone: string): Promise<string | null> {
  await ensureAccountTables();
  const sql = getDb();
  const [g] = await sql`SELECT id FROM event_guests WHERE phone = ${phone}`;
  if (!g) return null;
  return joinAccount(orderId, String(g.id));
}

/** Put this link, and what was made on it, on an account. */
async function joinAccount(orderId: string, guestId: string): Promise<string> {
  const sql = getDb();
  const [c] = await sql`SELECT guest_id FROM guest_creations WHERE order_id = ${orderId}`;
  const was = (c?.guest_id as string) ?? null;
  await sql`UPDATE guest_creations SET guest_id = ${guestId} WHERE order_id = ${orderId}`;
  if (was && was !== guestId) {
    await sql`UPDATE studio_sheets SET guest_id = ${guestId} WHERE guest_id = ${was} AND NOT bonus`;
    await sql`UPDATE studio_orders SET guest_id = ${guestId} WHERE guest_id = ${was}`;
    await sql`UPDATE studio_styles SET owner_id = ${guestId} WHERE owner_id = ${was}`;
    await sql`INSERT INTO studio_guest_photos (guest_id, url, created_at) SELECT ${guestId}, url, created_at FROM studio_guest_photos WHERE guest_id = ${was} ON CONFLICT DO NOTHING`;
  }
  await adoptLink(orderId, guestId);
  return guestId;
}

/**
 * A page that moved to another guest record (paying with an email that already has an account does that)
 * brings along what was made on it. Also mends pages that moved before this did: only things whose own
 * guest has no page left. Safe to run any time.
 */
export async function bringAlong(orderId: string, ownerId: string): Promise<void> {
  await ensureAccountTables();
  const sql = getDb();
  const left = await sql`SELECT DISTINCT s.guest_id FROM (
      SELECT guest_id FROM studio_sheets WHERE order_id = ${orderId} AND NOT bonus
      UNION SELECT guest_id FROM studio_orders WHERE order_id = ${orderId}) s
    WHERE s.guest_id <> ${ownerId} AND s.guest_id NOT LIKE 'order:%'
      AND NOT EXISTS (SELECT 1 FROM guest_creations c WHERE c.guest_id = s.guest_id)`;
  for (const { guest_id: was } of left) {
    await sql`UPDATE studio_sheets SET guest_id = ${ownerId} WHERE guest_id = ${was} AND order_id = ${orderId} AND NOT bonus`;
    await sql`UPDATE studio_orders SET guest_id = ${ownerId} WHERE guest_id = ${was} AND order_id = ${orderId}`;
    await sql`UPDATE studio_styles SET owner_id = ${ownerId} WHERE owner_id = ${was}`;
    await sql`INSERT INTO studio_guest_photos (guest_id, url, created_at) SELECT ${ownerId}, url, created_at FROM studio_guest_photos WHERE guest_id = ${was} ON CONFLICT DO NOTHING`;
  }
}

/**
 * Someone signed in (Google, or a link we emailed them) is on this page: it's theirs now. If their email
 * already has an account from another page, this page joins it (saving the email here again would silently
 * do nothing, and the page would keep asking who they are). A page that belongs to someone else stays theirs.
 */
export async function signInPage(orderId: string, who: { email: string; name: string | null }): Promise<void> {
  await ensureAccountTables();
  const sql = getDb();
  const [cur] = await sql`SELECT g.id, g.email, g.phone FROM guest_creations c JOIN event_guests g ON g.id = c.guest_id WHERE c.order_id = ${orderId}`;
  const email = who.email.trim().toLowerCase();
  if (cur && (cur.phone || hasEmail(cur.email as string)) && String(cur.email).toLowerCase() !== email) return;
  const [mine] = await sql`SELECT id, name FROM event_guests WHERE lower(email) = ${email} ORDER BY updated_at DESC LIMIT 1`;
  if (!mine) return void (await saveContact(orderId, { name: who.name, email, phone: null, instagram: null, sms: false }));
  if (cur?.id !== mine.id) await joinAccount(orderId, String(mine.id));
  if (!mine.name && who.name) await sql`UPDATE event_guests SET name = ${who.name.slice(0, 40)}, updated_at = NOW() WHERE id = ${mine.id}`;
}

/** The newest link (order) of the account with this phone. */
export async function latestOrderForPhone(phone: string): Promise<string | null> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT c.order_id FROM guest_creations c JOIN event_guests g ON g.id = c.guest_id WHERE g.phone = ${phone} ORDER BY c.created_at DESC LIMIT 1`;
  return r ? String(r.order_id) : null;
}

/** How a party sheet shows on its owner's page (their own name for it, or removed). */
export async function partyPageInfo(orderIds: string[]): Promise<Map<string, { label: string | null; hidden: boolean }>> {
  await ensureAccountTables();
  if (!orderIds.length) return new Map();
  const rows = await getDb()`SELECT order_id, page_label, page_hidden FROM guest_creations WHERE order_id = ANY(${orderIds})`;
  return new Map(rows.map((r) => [String(r.order_id), { label: (r.page_label as string) ?? null, hidden: !!r.page_hidden }]));
}
export async function setPartyPageInfo(orderId: string, x: { label?: string | null; hidden?: boolean }) {
  await ensureAccountTables();
  const sql = getDb();
  if (x.label !== undefined) await sql`UPDATE guest_creations SET page_label = ${x.label} WHERE order_id = ${orderId}`;
  if (x.hidden !== undefined) await sql`UPDATE guest_creations SET page_hidden = ${x.hidden} WHERE order_id = ${orderId}`;
}

/** Their newest page for an email they gave us (at any event or on the site), or null. */
export async function latestOrderForEmail(email: string): Promise<string | null> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT c.order_id FROM guest_creations c JOIN event_guests g ON g.id = c.guest_id WHERE lower(g.email) = lower(${email.trim()}) ORDER BY c.created_at DESC LIMIT 1`;
  return r ? String(r.order_id) : null;
}
/** Every guest record with this email (one per event they signed up at), so their pages merge. */
export async function guestIdsForEmail(email: string): Promise<string[]> {
  await ensureAccountTables();
  const rows = await getDb()`SELECT id FROM event_guests WHERE lower(email) = lower(${email.trim()})`;
  return rows.map((r) => String(r.id));
}

// ---------------------------------------------------------------- login codes

const hashCode = (phone: string, code: string) => createHash("sha256").update(`${phone}:${code}:${process.env.AUTH_SECRET ?? ""}`).digest("hex");

/** A fresh 6-digit code for this phone (valid 10 minutes). */
export async function newLoginCode(phone: string): Promise<string> {
  await ensureAccountTables();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await getDb()`INSERT INTO me_login_codes (phone, code_hash, tries, expires_at) VALUES (${phone}, ${hashCode(phone, code)}, 0, NOW() + INTERVAL '10 minutes')
    ON CONFLICT (phone) DO UPDATE SET code_hash = EXCLUDED.code_hash, tries = 0, expires_at = EXCLUDED.expires_at, created_at = NOW()`;
  return code;
}
/** Check a code (5 tries); a right code is used up. */
export async function checkLoginCode(phone: string, code: string): Promise<boolean> {
  await ensureAccountTables();
  const sql = getDb();
  const [r] = await sql`UPDATE me_login_codes SET tries = tries + 1 WHERE phone = ${phone} AND expires_at > NOW() AND tries < 5 RETURNING code_hash`;
  if (!r || r.code_hash !== hashCode(phone, code.replace(/\D/g, ""))) return false;
  await sql`DELETE FROM me_login_codes WHERE phone = ${phone}`;
  return true;
}

// ---------------------------------------------------------------- saved styles

const styleFrom = (r: Record<string, unknown>): CustomStyle => ({
  id: Number(r.id), name: String(r.name), theme: String(r.theme), outfit: String(r.outfit ?? ""), partyTheme: String(r.party_theme ?? "classic"),
  decor: ((r.decor as string[]) ?? []).slice(0, 2).concat(["a glossy pink star with little sparkles", "a shiny purple heart with a sparkle"]).slice(0, 2) as [string, string],
  poses: (r.poses as string[]) ?? [], preview: (r.preview as string) || null,
});
export async function saveStyle(ownerId: string, s: Omit<CustomStyle, "id" | "preview">): Promise<CustomStyle> {
  await ensureAccountTables();
  const [r] = await getDb()`INSERT INTO studio_styles (owner_id, name, theme, outfit, party_theme, decor, poses)
    VALUES (${ownerId}, ${s.name.slice(0, 40)}, ${s.theme.slice(0, 400)}, ${s.outfit.slice(0, 300)}, ${s.partyTheme}, ${JSON.stringify(s.decor)}::jsonb, ${JSON.stringify(s.poses)}::jsonb) RETURNING *`;
  return styleFrom(r as Record<string, unknown>);
}
export async function stylesOf(ownerIds: string[]): Promise<CustomStyle[]> {
  await ensureAccountTables();
  const rows = await getDb()`SELECT * FROM studio_styles WHERE owner_id = ANY(${ownerIds}) ORDER BY created_at DESC LIMIT 20`;
  return rows.map((r) => styleFrom(r as Record<string, unknown>));
}
export async function getStyle(id: number, ownerIds: string[]): Promise<CustomStyle | null> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT * FROM studio_styles WHERE id = ${id} AND owner_id = ANY(${ownerIds})`;
  return r ? styleFrom(r as Record<string, unknown>) : null;
}
export async function styleByIdAny(id: number): Promise<CustomStyle | null> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT * FROM studio_styles WHERE id = ${id}`;
  return r ? styleFrom(r as Record<string, unknown>) : null;
}
export async function setStylePreview(id: number, url: string) {
  await getDb()`UPDATE studio_styles SET preview = ${url} WHERE id = ${id} AND preview IS NULL`;
}

// ---------------------------------------------------------------- sheet extras + art cache

export interface SheetExtras { title: string | null; theme: string | null; frame: string | null; decor: [string, string] | null; styleId: number | null; outfit?: string | null }
export async function setSheetExtras(id: number, x: Partial<SheetExtras>) {
  await ensureAccountTables();
  const sql = getDb();
  if (x.title !== undefined) await sql`UPDATE studio_sheets SET title = ${x.title} WHERE id = ${id}`;
  if (x.theme !== undefined) await sql`UPDATE studio_sheets SET theme = ${x.theme} WHERE id = ${id}`;
  if (x.frame !== undefined) await sql`UPDATE studio_sheets SET frame = ${x.frame} WHERE id = ${id}`;
  if (x.decor !== undefined) await sql`UPDATE studio_sheets SET decor = ${JSON.stringify(x.decor)}::jsonb WHERE id = ${id}`;
  if (x.styleId !== undefined) await sql`UPDATE studio_sheets SET style_id = ${x.styleId} WHERE id = ${id}`;
  if (x.outfit !== undefined) await sql`UPDATE studio_sheets SET outfit = ${x.outfit} WHERE id = ${id}`;
}
/** /api/me/make is drawing this sheet's poses itself: the pose route waits for those instead of drawing them twice. */
export async function markPrefetch(id: number) {
  await ensureAccountTables();
  await getDb()`UPDATE studio_sheets SET prefetch_at = NOW(), prefetch_failed = '[]'::jsonb WHERE id = ${id}`;
}
export async function prefetchFailed(id: number, i: number) {
  await getDb()`UPDATE studio_sheets SET prefetch_failed = COALESCE(prefetch_failed, '[]'::jsonb) || ${JSON.stringify([i])}::jsonb WHERE id = ${id}`;
}
/** Is pose i still being drawn by the prefetch? (started under 100 s ago and not failed) */
export async function prefetchPending(id: number, i: number): Promise<boolean> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT prefetch_at, prefetch_failed, poses FROM studio_sheets WHERE id = ${id}`;
  if (!r?.prefetch_at) return false;
  if (Date.now() - new Date(r.prefetch_at as string).getTime() > 100_000) return false;
  if (((r.prefetch_failed as number[]) ?? []).includes(i)) return false;
  return !((r.poses as (string | null)[]) ?? [])[i];
}
export async function sheetExtras(id: number): Promise<SheetExtras> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT title, theme, frame, decor, style_id, outfit FROM studio_sheets WHERE id = ${id}`;
  return { title: (r?.title as string) ?? null, theme: (r?.theme as string) ?? null, frame: (r?.frame as string) ?? null, decor: (r?.decor as [string, string]) ?? null, styleId: r?.style_id == null ? null : Number(r.style_id), outfit: (r?.outfit as string) ?? null };
}
/** Extras for many sheets at once (the page). */
export async function sheetsExtras(ids: number[]): Promise<Map<number, SheetExtras>> {
  await ensureAccountTables();
  if (!ids.length) return new Map();
  const rows = await getDb()`SELECT id, title, theme, frame, decor, style_id FROM studio_sheets WHERE id = ANY(${ids})`;
  return new Map(rows.map((r) => [Number(r.id), { title: (r.title as string) ?? null, theme: (r.theme as string) ?? null, frame: (r.frame as string) ?? null, decor: (r.decor as [string, string]) ?? null, styleId: r.style_id == null ? null : Number(r.style_id) }]));
}

export async function cachedArt(key: string): Promise<string | null> {
  await ensureAccountTables();
  const [r] = await getDb()`SELECT url FROM studio_art WHERE key = ${key}`;
  return r && r.url ? String(r.url) : null;
}
/**
 * Claim a piece of art to draw it (so two requests never draw the same title twice):
 * "mine" = draw it; { url } = it's done; "wait" = someone else is drawing it right now.
 */
export async function claimArt(key: string): Promise<"mine" | "wait" | { url: string }> {
  await ensureAccountTables();
  const sql = getDb();
  const [ins] = await sql`INSERT INTO studio_art (key, url) VALUES (${key}, '') ON CONFLICT (key) DO NOTHING RETURNING key`;
  if (ins) return "mine";
  const [r] = await sql`SELECT url, created_at FROM studio_art WHERE key = ${key}`;
  if (r?.url) return { url: String(r.url) };
  // a claim older than 2 minutes was abandoned: take it over
  if (!r || Date.now() - new Date(r.created_at as string).getTime() > 120_000) {
    await sql`UPDATE studio_art SET created_at = NOW() WHERE key = ${key} AND url = ''`;
    return "mine";
  }
  return "wait";
}
export async function releaseArt(key: string) {
  await getDb()`DELETE FROM studio_art WHERE key = ${key} AND url = ''`;
}
/** Owner: drop a cached piece of title/decor art (it's drawn again next time it's needed). Returns what it was. */
export async function forgetArt(key: string): Promise<string | null> {
  await ensureAccountTables();
  const [r] = await getDb()`DELETE FROM studio_art WHERE key = ${key} RETURNING url`;
  return r ? String(r.url) : null;
}
export async function saveArt(key: string, url: string) {
  await ensureAccountTables();
  await getDb()`INSERT INTO studio_art (key, url) VALUES (${key}, ${url}) ON CONFLICT (key) DO UPDATE SET url = EXCLUDED.url`;
}
