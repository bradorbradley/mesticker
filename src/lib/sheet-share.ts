import { randomInt, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { claimCreation, fillCreation, getCreation, getGuest } from "@/lib/guests";
import { guestIdsForEmail, latestOrderForEmail, saveContact } from "@/lib/me-account";
import { sheetById } from "@/lib/studio";
import { meKey } from "@/lib/me-link";

/**
 * "Send to Diane": someone who made a sheet of another person sends them a link (/s/<code>).
 * Opening it shows the sheet; claiming it (first name + email) gives them their own page with a
 * copy of the sheet and all its versions, so they can change it, make more and order. Their copy
 * is theirs; the sender's stays the sender's. The share row is the referral record
 * (sender → recipient, claimed_at), kept for credits later.
 */

const SITE = "https://mesticker.fun";
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const SHARE_CODE_RE = /^[a-z2-9]{8}$/;
export const shareUrl = (code: string) => `${SITE}/s/${code}`;

export interface Share {
  code: string; senderOwner: string; senderOrder: string; senderName: string | null; groupId: number; name: string;
  createdAt: string; claimedAt: string | null; recipientOrder: string | null; recipientGuest: string | null;
}
const shareFrom = (r: Record<string, unknown>): Share => ({
  code: String(r.code), senderOwner: String(r.sender_owner), senderOrder: String(r.sender_order), senderName: (r.sender_name as string) ?? null,
  groupId: Number(r.group_id), name: String(r.name), createdAt: new Date(r.created_at as string).toISOString(),
  claimedAt: r.claimed_at ? new Date(r.claimed_at as string).toISOString() : null,
  recipientOrder: (r.recipient_order as string) ?? null, recipientGuest: (r.recipient_guest as string) ?? null,
});

let ready: Promise<void> | null = null;
function ensure() {
  ready ??= (async () => {
    const sql = getDb();
    await sql`CREATE TABLE IF NOT EXISTS sheet_shares (
      code TEXT PRIMARY KEY, sender_owner TEXT NOT NULL, sender_order TEXT NOT NULL, sender_name TEXT,
      group_id BIGINT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), claimed_at TIMESTAMPTZ, recipient_order TEXT, recipient_guest TEXT,
      UNIQUE (group_id, name_key))`;
    await sql`ALTER TABLE event_guests ADD COLUMN IF NOT EXISTS invited_by TEXT`;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export const cleanName = (s: unknown) => (typeof s === "string" ? s.replace(/[^\p{L}\p{N} '&.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 30) : "");
/** "Indigo - Wonder Woman" → "Indigo" (the person a sheet is of, as a starting guess) */
export const nameFromLabel = (label: string | null | undefined) => cleanName((label ?? "").split(/\s+[-–—·:|]\s+/)[0]);

/** The sheet's group, if it belongs to one of these owners. */
async function ownedGroup(sheetId: number, ownerIds: string[]): Promise<number | null> {
  const [r] = await getDb()`SELECT COALESCE(group_id, id) AS g FROM studio_sheets WHERE id = ${sheetId} AND guest_id = ANY(${ownerIds}) AND NOT hidden`;
  return r ? Number(r.g) : null;
}

/** Make (or find) the claim link for sending this sheet to `name`. Same sheet + same name → same link. */
export async function shareSheet(o: { sheetId: number; name: string; ownerIds: string[]; senderOwner: string; senderOrder: string; senderName: string | null }): Promise<Share | null> {
  await ensure();
  const name = cleanName(o.name);
  if (!name) return null;
  const g = await ownedGroup(o.sheetId, o.ownerIds);
  if (g == null) return null;
  const sql = getDb();
  const key = name.toLowerCase();
  for (let i = 0; i < 5; i++) {
    const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const [r] = await sql`INSERT INTO sheet_shares (code, sender_owner, sender_order, sender_name, group_id, name, name_key)
      VALUES (${code}, ${o.senderOwner}, ${o.senderOrder}, ${o.senderName}, ${g}, ${name}, ${key})
      ON CONFLICT (group_id, name_key) DO UPDATE SET name = EXCLUDED.name
      RETURNING *`.catch((e) => {
      if (String(e).includes("sheet_shares_pkey")) return [];
      throw e;
    });
    if (r) return shareFrom(r as Record<string, unknown>);
  }
  return null;
}

export async function getShare(code: string): Promise<Share | null> {
  if (!SHARE_CODE_RE.test(code)) return null;
  await ensure();
  const [r] = await getDb()`SELECT * FROM sheet_shares WHERE code = ${code}`;
  return r ? shareFrom(r as Record<string, unknown>) : null;
}

/** The shares of these sheet groups (for the sender's page: "Sent to Diane", "Diane joined ✓"). */
export async function sharesOf(groupIds: number[]): Promise<Share[]> {
  if (!groupIds.length) return [];
  await ensure();
  const rows = await getDb()`SELECT * FROM sheet_shares WHERE group_id = ANY(${groupIds}) ORDER BY created_at`;
  return rows.map((r) => shareFrom(r as Record<string, unknown>));
}

/** The link a printed sheet's QR should open when the sheet was sent to someone (newest share), else null. */
export async function shareUrlForSheet(sheetId: number): Promise<string | null> {
  await ensure();
  const [r] = await getDb()`SELECT s.code FROM sheet_shares s JOIN studio_sheets t ON COALESCE(t.group_id, t.id) = s.group_id WHERE t.id = ${sheetId} ORDER BY s.created_at DESC LIMIT 1`;
  return r ? shareUrl(String(r.code)) : null;
}
/** Same, for a design-studio project given to a page: its share link, else the page it's on. */
export async function qrTargetForProject(projectId: number): Promise<string | null> {
  const [r] = await getDb()`SELECT id, order_id FROM studio_sheets WHERE project_id = ${projectId} AND NOT hidden ORDER BY created_at LIMIT 1`;
  if (!r) return null;
  return (await shareUrlForSheet(Number(r.id)).catch(() => null)) ?? `${SITE}/me/${meKey(String(r.order_id))}`;
}

/** The sheet to show for a share: the group's version in use (or its newest finished one). */
export async function shareSheetView(groupId: number) {
  const [r] = await getDb()`SELECT id, label, title, hero, photo_url, sheet_url FROM studio_sheets
    WHERE COALESCE(group_id, id) = ${groupId} AND NOT hidden AND sheet_url IS NOT NULL ORDER BY active DESC, created_at DESC LIMIT 1`;
  return r ? { id: Number(r.id), label: (r.label as string) ?? null, title: (r.title as string) ?? null, hero: (r.hero as string) ?? null, photoUrl: String(r.photo_url), sheetUrl: String(r.sheet_url) } : null;
}

// copied as-is; everything else is the new owner's (or starts fresh)
const SKIP = new Set(["id", "guest_id", "order_id", "group_id", "hidden", "project_id", "bonus", "created_at", "prefetch_at", "prefetch_failed"]);

/** Copy every version of a sheet onto someone's page (one new group, same version in use). Returns the copy of the version in use. */
async function copyGroup(groupId: number, ownerId: string, orderId: string): Promise<number | null> {
  const sql = getDb();
  const cols = (await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'studio_sheets'`).map((r) => String(r.column_name)).filter((c) => !SKIP.has(c) && /^[a-z_]+$/.test(c));
  const list = cols.map((c) => `"${c}"`).join(", ");
  const versions = await sql`SELECT id, active FROM studio_sheets WHERE COALESCE(group_id, id) = ${groupId} AND NOT hidden ORDER BY created_at`;
  let first: number | null = null;
  let inUse: number | null = null;
  for (let i = 0; i < versions.length; i++) {
    const rows = (await sql.query(
      `INSERT INTO studio_sheets (guest_id, order_id, group_id, created_at, ${list}) SELECT $1, $2, $3, NOW() + ($4 || ' milliseconds')::interval, ${list} FROM studio_sheets WHERE id = $5 RETURNING id`,
      [ownerId, orderId, first, String(i), Number(versions[i].id)]
    )) as { id: number }[];
    const id = Number(rows[0].id);
    if (first == null) {
      first = id;
      await sql`UPDATE studio_sheets SET group_id = ${id} WHERE id = ${id}`;
    }
    if (versions[i].active !== false) inUse = id;
  }
  return inUse ?? first;
}

export type ClaimResult =
  | { kind: "page"; url: string; key: string }
  | { kind: "existing"; email: string }
  | { kind: "taken" }
  | { kind: "error"; error: string };

/**
 * Claim a share: a new page (their name + email are the account) with a copy of the sheet, or, when
 * the email already has a page, the copy goes there and they log in by email (we never hand out
 * someone else's page to whoever typed their address). `deviceOrder` = the page this device is
 * logged in to (its ms_me cookie): when it's that same account, they go straight there.
 */
export async function claimShare(code: string, input: { name: string; email: string; deviceOrder: string | null }): Promise<ClaimResult> {
  await ensure();
  const share = await getShare(code);
  if (!share) return { kind: "error", error: "This link isn't valid" };
  const sql = getDb();
  const email = input.email.trim().toLowerCase();
  if (share.claimedAt) {
    if (share.recipientOrder && input.deviceOrder === share.recipientOrder) return { kind: "page", url: `${SITE}/me/${meKey(share.recipientOrder)}`, key: meKey(share.recipientOrder) };
    return { kind: "taken" };
  }
  // one claim at a time
  const [lock] = await sql`UPDATE sheet_shares SET claimed_at = NOW() WHERE code = ${code} AND claimed_at IS NULL RETURNING code`;
  if (!lock) return { kind: "taken" };
  try {
    const view = await shareSheetView(share.groupId);
    if (!view) throw new Error("The sheet is gone");
    const sender = share.senderOwner.startsWith("order:") ? null : share.senderOwner;
    const known = await guestIdsForEmail(email);
    if (known.length) {
      const orderId = await latestOrderForEmail(email);
      const c = orderId ? await getCreation(orderId) : null;
      if (!orderId || !c) throw new Error("No page for that email");
      const ownerId = c.guestId ?? `order:${orderId}`;
      await copyGroup(share.groupId, ownerId, orderId);
      await sql`UPDATE sheet_shares SET recipient_order = ${orderId}, recipient_guest = ${c.guestId} WHERE code = ${code}`;
      // this device is already them: straight in
      const device = input.deviceOrder ? await getCreation(input.deviceOrder).catch(() => null) : null;
      const deviceGuest = device?.guestId ? await getGuest(device.guestId).catch(() => null) : null;
      if (deviceGuest && deviceGuest.email.toLowerCase() === email) return { kind: "page", url: `${SITE}/me/${meKey(orderId)}`, key: meKey(orderId) };
      return { kind: "existing", email };
    }
    const orderId = randomUUID();
    await claimCreation(orderId, null, "gift");
    const poses = ((await sheetById(view.id))?.poses ?? []).filter((x): x is string => !!x);
    const hero = view.hero ?? poses[0] ?? view.sheetUrl;
    await fillCreation(orderId, { photoUrl: view.photoUrl, stickerUrl: hero, stickers: [hero, ...poses], sheets: [] });
    const saved = await saveContact(orderId, { name: cleanName(input.name) || share.name, email, sms: false });
    if (!saved) throw new Error("Couldn't save the account");
    await sql`UPDATE event_guests SET invited_by = ${sender ?? share.senderOwner} WHERE id = ${saved.guest.id} AND invited_by IS NULL`;
    await copyGroup(share.groupId, saved.guest.id, orderId);
    await sql`UPDATE sheet_shares SET recipient_order = ${orderId}, recipient_guest = ${saved.guest.id} WHERE code = ${code}`;
    return { kind: "page", url: `${SITE}/me/${meKey(orderId)}`, key: meKey(orderId) };
  } catch (e) {
    console.error("[sheet-share] claim failed:", e);
    await sql`UPDATE sheet_shares SET claimed_at = NULL WHERE code = ${code} AND recipient_order IS NULL`;
    return { kind: "error", error: "Couldn't set that up, try again" };
  }
}
