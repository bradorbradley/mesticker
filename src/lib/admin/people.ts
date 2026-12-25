import { bundlePrice } from "@/lib/booth-config";
import { queueTable } from "@/lib/booth-queue";
import { dbOn, getDb } from "@/lib/db";
import { getGuest, hasEmail } from "@/lib/guests";
import { LEGAL } from "@/lib/legal";
import { ensureAccountTables } from "@/lib/me-account";
import { listSheets } from "@/lib/owner-search";
import { pageUrl } from "@/lib/page-slug";
import { getPartyEvent } from "@/lib/party-events";
import { sheetById } from "@/lib/studio";
import { rowsOrNone } from "./data";
import { isOwner, ownerEmails } from "./gate";
import { people, type Person } from "./people-math";

/** Everyone who made or bought stickers, for /admin. Spend: mail orders are what they paid, booth orders are our price list. */

type Row = Record<string, unknown>;
const iso = (v: unknown) => new Date(v as string).toISOString();
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const pic = (v: unknown) => (typeof v === "string" && /^(https?:\/\/|\/)/.test(v) && v.length < 600 ? v : null);
const PLACES: Record<string, string> = { web: "Website", gift: "Gift", instagram: "Instagram" };
export const placeName = (slug: string) => PLACES[slug] ?? getPartyEvent(slug)?.name ?? slug;
const ours = (email: string | null) => isOwner(email, ownerEmails(process.env as Record<string, string | undefined>, LEGAL.email));
const TEST_EMAIL = "delivered@resend.dev";

async function tables() {
  await getGuest("-");
  await sheetById(0);
  await ensureAccountTables();
  await queueTable();
}

export async function listPeople(): Promise<Person[]> {
  if (!dbOn()) return [];
  await tables();
  const sql = getDb();
  const [guests, creations, sheets, mail, booth, chats] = await Promise.all([
    sql`SELECT id, name, email, phone, instagram, created_at FROM event_guests`,
    sql`SELECT order_id, guest_id, event, jsonb_array_length(sheets) AS n, COALESCE(sheets->>0, sticker_url) AS preview, created_at FROM guest_creations`,
    sql`SELECT guest_id AS owner, COUNT(DISTINCT COALESCE(group_id, id))::int AS n, MAX(created_at) AS at, (array_agg(COALESCE(sheet_url, hero) ORDER BY created_at DESC))[1] AS preview
        FROM studio_sheets WHERE hero IS NOT NULL AND NOT hidden AND NOT bonus GROUP BY 1`,
    sql`SELECT guest_id, order_id, COALESCE(amount, 0) AS cents, sheets, COALESCE(paid_at, created_at) AS at FROM studio_orders
        WHERE status <> 'pending' AND session_id NOT LIKE 'cs_test%' AND email IS DISTINCT FROM ${TEST_EMAIL}`,
    sql`SELECT id, array_length(string_to_array(product_id, '+'), 1) AS n, created_at FROM booth_queue WHERE verified AND checkout_id IS NOT NULL AND checkout_id NOT LIKE 'cs_test%' AND booth_id NOT IN ('mail', 'studio')`,
    rowsOrNone(sql`SELECT order_id, name, to_jsonb(c)->>'handle' AS handle FROM ig_chats c WHERE order_id IS NOT NULL`),
  ]);
  return people(
    {
      guests: (guests as Row[]).map((g) => ({ id: String(g.id), name: str(g.name), email: hasEmail(g.email as string) ? String(g.email) : null, phone: str(g.phone), instagram: str(g.instagram), at: iso(g.created_at) })),
      creations: (creations as Row[]).map((c) => ({ orderId: String(c.order_id), guestId: str(c.guest_id), event: String(c.event), sheets: Number(c.n) || 0, preview: pic(c.preview), at: iso(c.created_at) })),
      sheets: (sheets as Row[]).map((s) => ({ owner: String(s.owner), n: Number(s.n), preview: pic(s.preview), at: iso(s.at) })),
      mail: (mail as Row[]).map((o) => ({ owner: String(o.guest_id), orderId: String(o.order_id), cents: Number(o.cents), sheets: Number(o.sheets) || 1, at: iso(o.at) })),
      booth: (booth as Row[]).map((o) => ({ orderId: String(o.id), sheets: Number(o.n) || 1, at: iso(o.created_at) })),
      chats: chats.map((c) => ({ orderId: String(c.order_id), name: str(c.name), handle: str(c.handle) })),
    },
    placeName, bundlePrice, ours
  );
}

export interface PersonMore {
  url: string | null;
  sheets: { id: string; title: string | null; preview: string | null; at: string | null; from: string | null }[];
  orders: { id: string; kind: "mail" | "booth"; cents: number; sheets: number; status: string; at: string }[];
  /** what they last answered at a party sign-up; null when they were never asked */
  photos: boolean | null;
  emails: boolean;
}

/** One person: their page, sheets and orders. `id` is a Person's id. */
export async function personMore(id: string): Promise<PersonMore | null> {
  if (!dbOn()) return null;
  await tables();
  const sql = getDb();
  const link = id.startsWith("order:") ? id.slice(6) : null;
  const pages = (await sql`SELECT order_id FROM guest_creations WHERE ${link ? null : id}::text = guest_id OR order_id = ${link} ORDER BY created_at DESC`).map((r) => String(r.order_id));
  const [guest] = link ? [] : await sql`SELECT name, media_consent, marketing_consent, unsubscribed_at FROM event_guests WHERE id = ${id}`;
  if (!guest && !pages.length) return null;
  const owners = [id, ...pages.map((p) => `order:${p}`)];
  const [sheets, mail, booth, asked, url] = await Promise.all([
    listSheets({ person: id, limit: 60 }),
    sql`SELECT session_id, amount, sheets, status, COALESCE(paid_at, created_at) AS at FROM studio_orders WHERE status <> 'pending' AND session_id NOT LIKE 'cs_test%' AND email IS DISTINCT FROM ${TEST_EMAIL} AND (guest_id = ANY(${owners}) OR order_id = ANY(${pages})) ORDER BY at DESC LIMIT 50`,
    sql`SELECT id, array_length(string_to_array(product_id, '+'), 1) AS n, status, verified AND checkout_id IS NOT NULL AND checkout_id NOT LIKE 'cs_test%' AS paid, created_at FROM booth_queue WHERE id = ANY(${pages}) AND booth_id NOT IN ('mail', 'studio') ORDER BY created_at DESC`,
    link ? [] : rowsOrNone(sql`SELECT given FROM guest_consents WHERE guest_id = ${id} AND kind = 'media' ORDER BY created_at DESC LIMIT 1`),
    pages[0] ? pageUrl(pages[0], str(guest?.name)) : null,
  ]);
  return {
    // peek: look at their page without this device becoming "logged in" as them
    url: url && `${url}?peek=1`,
    sheets: sheets.map((s) => ({ id: s.id, title: s.title, preview: pic(s.sheet_image) ?? pic(s.main_sticker), at: s.created, from: s.event })),
    orders: [
      ...mail.map((o) => ({ id: String(o.session_id), kind: "mail" as const, cents: Number(o.amount) || 0, sheets: Number(o.sheets) || 1, status: String(o.status), at: iso(o.at) })),
      ...booth.map((o) => ({ id: String(o.id), kind: "booth" as const, cents: o.paid ? bundlePrice(Number(o.n) || 1) : 0, sheets: Number(o.n) || 1, status: String(o.status), at: iso(o.created_at) })),
    ].sort((a, b) => b.at.localeCompare(a.at)),
    photos: asked.length ? Boolean(asked[0].given) : null,
    emails: Boolean(guest?.marketing_consent) && !guest?.unsubscribed_at,
  };
}
