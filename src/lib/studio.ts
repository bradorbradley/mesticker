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
      .then(() => sql`ALTER TABLE studio_orders
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
        ADD COLUMN IF NOT EXISTS items JSONB, ADD COLUMN IF NOT EXISTS frame TEXT, ADD COLUMN IF NOT EXISTS preview TEXT,
        ADD COLUMN IF NOT EXISTS email TEXT, ADD COLUMN IF NOT EXISTS amount INT, ADD COLUMN IF NOT EXISTS ship JSONB,
        ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS printed_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_sheets (
        id BIGSERIAL PRIMARY KEY, guest_id TEXT NOT NULL, order_id TEXT NOT NULL, look TEXT NOT NULL, label TEXT,
        photo_url TEXT NOT NULL, people INT NOT NULL DEFAULT 1, hero TEXT, poses JSONB NOT NULL DEFAULT '[]'::jsonb,
        ideas JSONB NOT NULL DEFAULT '[]'::jsonb, sheet_url TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .then(() => sql`CREATE INDEX IF NOT EXISTS studio_sheets_guest ON studio_sheets (guest_id)`)
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS bonus BOOLEAN NOT NULL DEFAULT FALSE`)
      .then(() => sql`CREATE UNIQUE INDEX IF NOT EXISTS studio_deck_once ON studio_sheets (order_id, look) WHERE bonus`)
      .then(() => sql`ALTER TABLE studio_orders ADD COLUMN IF NOT EXISTS lines JSONB`)
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS items JSONB`)
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS prompt_idea TEXT`)
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS project_id INT`)
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE`)
      // versions: every remake of a sheet shares its first one's group; one per group is active
      .then(() => sql`ALTER TABLE studio_sheets ADD COLUMN IF NOT EXISTS group_id BIGINT, ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE, ADD COLUMN IF NOT EXISTS feedback TEXT`)
      .then(() => sql`CREATE TABLE IF NOT EXISTS studio_guest_photos (
        id BIGSERIAL PRIMARY KEY, guest_id TEXT NOT NULL, url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (guest_id, url))`)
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

export interface MailOrder {
  sessionId: string; guestId: string; orderId: string; queueId: string; sheets: number;
  status: "pending" | "paid" | "printing" | "shipped"; items: unknown[] | null; frame: string | null; preview: string | null;
  email: string | null; amount: number | null; ship: { name?: string; address?: Record<string, string | null> } | null;
  lines: { label: string; preview: string | null; qty: number }[] | null;
  createdAt: string; paidAt: string | null; printedAt: string | null; shippedAt: string | null;
}
const mailFrom = (r: Record<string, unknown>): MailOrder => ({
  sessionId: String(r.session_id), guestId: String(r.guest_id), orderId: String(r.order_id), queueId: String(r.queue_id), sheets: Number(r.sheets),
  status: (r.status as MailOrder["status"]) ?? "pending", items: (r.items as unknown[]) ?? null, frame: (r.frame as string) ?? null, preview: (r.preview as string) ?? null,
  email: (r.email as string) ?? null, amount: r.amount == null ? null : Number(r.amount), ship: (r.ship as MailOrder["ship"]) ?? null,
  lines: (r.lines as MailOrder["lines"]) ?? null,
  createdAt: new Date(r.created_at as string).toISOString(),
  paidAt: r.paid_at ? new Date(r.paid_at as string).toISOString() : null,
  printedAt: r.printed_at ? new Date(r.printed_at as string).toISOString() : null,
  shippedAt: r.shipped_at ? new Date(r.shipped_at as string).toISOString() : null,
});

/** A mail order waiting on Stripe: everything needed to print it later, by hand. */
export async function recordStudioOrder(o: { sessionId: string; guestId: string; orderId: string; queueId: string; sheets: number; items: unknown[]; frame: string | null; preview: string | null; email: string | null; amount: number; lines?: MailOrder["lines"] }) {
  await ensure();
  await getDb()`INSERT INTO studio_orders (session_id, guest_id, order_id, queue_id, sheets, items, frame, preview, email, amount, lines)
    VALUES (${o.sessionId}, ${o.guestId}, ${o.orderId}, ${o.queueId}, ${o.sheets}, ${JSON.stringify(o.items)}::jsonb, ${o.frame}, ${o.preview}, ${o.email}, ${o.amount}, ${JSON.stringify(o.lines ?? null)}::jsonb)
    ON CONFLICT (session_id) DO NOTHING`;
}
export async function markStudioPaid(sessionId: string, ship: MailOrder["ship"], amount: number | null) {
  await ensure();
  await getDb()`UPDATE studio_orders SET status = 'paid', paid_at = NOW(), ship = ${JSON.stringify(ship)}::jsonb, amount = COALESCE(${amount}, amount)
    WHERE session_id = ${sessionId} AND status = 'pending'`;
}
export async function listMailOrders(): Promise<MailOrder[]> {
  await ensure();
  const rows = await getDb()`SELECT * FROM studio_orders WHERE status <> 'pending' OR created_at > NOW() - INTERVAL '3 days' ORDER BY created_at DESC LIMIT 200`;
  return rows.map((r) => mailFrom(r as Record<string, unknown>));
}
export async function getMailOrder(sessionId: string): Promise<MailOrder | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM studio_orders WHERE session_id = ${sessionId}`;
  return r ? mailFrom(r as Record<string, unknown>) : null;
}
/** One person's orders (paid ones), newest first. */
export async function ordersOf(ownerIds: string[], orderId: string): Promise<MailOrder[]> {
  await ensure();
  const rows = await getDb()`SELECT * FROM studio_orders WHERE status <> 'pending' AND (guest_id = ANY(${ownerIds}) OR order_id = ${orderId}) ORDER BY created_at DESC LIMIT 50`;
  return rows.map((r) => mailFrom(r as Record<string, unknown>));
}
export async function setMailStatus(sessionId: string, status: "paid" | "printing" | "shipped") {
  await ensure();
  if (status === "printing") await getDb()`UPDATE studio_orders SET status = 'printing', printed_at = NOW() WHERE session_id = ${sessionId} AND status <> 'pending'`;
  else if (status === "shipped") await getDb()`UPDATE studio_orders SET status = 'shipped', shipped_at = NOW() WHERE session_id = ${sessionId} AND status <> 'pending'`;
  else await getDb()`UPDATE studio_orders SET status = 'paid', shipped_at = NULL WHERE session_id = ${sessionId} AND status <> 'pending'`;
}

/** Mark a paid order as announced to the owner; true only the first time. */
export async function claimStudioAlert(sessionId: string): Promise<{ queueId: string; sheets: number } | null> {
  await ensure();
  const rows = await getDb()`UPDATE studio_orders SET alerted_at = NOW() WHERE session_id = ${sessionId} AND alerted_at IS NULL RETURNING queue_id, sheets`;
  return rows.length ? { queueId: String(rows[0].queue_id), sheets: Number(rows[0].sheets) } : null;
}

/** Did whoever placed this order pay for another one before it? */
export async function paidBefore(sessionId: string): Promise<boolean> {
  const [r] = await getDb()`SELECT EXISTS (SELECT 1 FROM studio_orders p WHERE p.session_id <> o.session_id AND p.status <> 'pending' AND (p.guest_id = o.guest_id OR p.order_id = o.order_id)) AS again
    FROM studio_orders o WHERE o.session_id = ${sessionId}`;
  return !!r?.again;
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

// ---------------------------------------------------------------- sheets made in the studio

/** Free sheets per account, and how many more each paid order unlocks. */
/** Guest generation limits (free sheets, chat budgets): on unless GEN_LIMITS=off. Moderation always applies. */
export const LIMITS_ON = process.env.GEN_LIMITS !== "off";
/** Sheets made before the limits came back don't count, so nobody who made a lot is suddenly locked out. */
const LIMITS_SINCE = "2026-12-25T21:00:00Z";
/** "unlimited" as a count the page can still do arithmetic with; the page hides counts this big */
export const UNLIMITED = 999;
export const SHEET_LIMIT = Number(process.env.STUDIO_SHEET_LIMIT) || 5;
export const SHEETS_PER_ORDER = 5;

export interface StudioSheet {
  id: number; look: string; label: string | null; photoUrl: string; people: number; hero: string | null;
  /** the page it's on (guest_creations order id) */
  orderId?: string;
  poses: (string | null)[]; ideas: string[]; sheetUrl: string | null; createdAt: string; bonus: boolean;
  /** the print layout (bordered stickers, placed), once the sheet is finished */
  items?: unknown[] | null;
  /** the idea as sent to the image model, when it had to be reworded (no brand or character names) */
  promptIdea?: string | null;
  /** versions: the group (the first version's id) and whether this is the one in use */
  groupId: number;
  active: boolean;
  /** what they asked to change for this version */
  feedback?: string | null;
  /** a design-studio sheet given to them (giveToGuest), or a version made from one */
  projectId?: number | null;
}
const sheetFrom = (r: Record<string, unknown>): StudioSheet => ({
  id: Number(r.id), orderId: r.order_id == null ? undefined : String(r.order_id), look: String(r.look), label: (r.label as string) ?? null, photoUrl: String(r.photo_url), people: Number(r.people) || 1,
  hero: (r.hero as string) || null, poses: (r.poses as (string | null)[]) ?? [], ideas: (r.ideas as string[]) ?? [],
  sheetUrl: (r.sheet_url as string) || null, createdAt: new Date(r.created_at as string).toISOString(), bonus: !!r.bonus,
  items: (r.items as unknown[]) ?? null,
  promptIdea: (r.prompt_idea as string) ?? null,
  groupId: Number(r.group_id ?? r.id),
  active: r.active !== false,
  feedback: (r.feedback as string) ?? null,
  projectId: r.project_id == null ? null : Number(r.project_id),
});

/**
 * Finished sheets (hero drawn), newest first: theirs, plus the ready-made style sheets for this link,
 * plus sheets made for the link before it had an account (a gift or invite sheet keeps showing after they add their email).
 */
export async function studioSheets(ownerId: string, orderId: string): Promise<StudioSheet[]> {
  await ensure();
  const rows = await getDb()`SELECT * FROM studio_sheets WHERE (guest_id = ${ownerId} OR guest_id = ${`order:${orderId}`} OR (bonus AND order_id = ${orderId})) AND hero IS NOT NULL AND NOT hidden ORDER BY created_at DESC`;
  return rows.map((r) => sheetFrom(r as Record<string, unknown>));
}
export async function getStudioSheet(id: number, ownerId: string, orderId = ""): Promise<StudioSheet | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM studio_sheets WHERE id = ${id} AND (guest_id = ${ownerId} OR (${orderId} <> '' AND guest_id = ${`order:${orderId}`}) OR (bonus AND order_id = ${orderId}))`;
  return r ? sheetFrom(r as Record<string, unknown>) : null;
}
/** Rename a sheet (all its versions). */
export async function renameSheet(id: number, label: string) {
  await ensure();
  const s = await sheetById(id);
  if (s) await getDb()`UPDATE studio_sheets SET label = ${label} WHERE COALESCE(group_id, id) = ${s.groupId}`;
}
/** Remove a sheet and all its versions from the page (kept, just hidden). */
export async function hideSheetGroup(id: number) {
  await ensure();
  const s = await sheetById(id);
  if (s) await getDb()`UPDATE studio_sheets SET hidden = TRUE WHERE COALESCE(group_id, id) = ${s.groupId}`;
}
/** The live versions of a sheet, oldest first. */
export async function sheetVersions(id: number): Promise<StudioSheet[]> {
  await ensure();
  const s = await sheetById(id);
  if (!s) return [];
  const rows = await getDb()`SELECT * FROM studio_sheets WHERE COALESCE(group_id, id) = ${s.groupId} AND NOT hidden ORDER BY created_at ASC`;
  return rows.map((r) => sheetFrom(r as Record<string, unknown>));
}
/** Make this version the one in use. */
export async function activateVersion(id: number) {
  await ensure();
  const s = await sheetById(id);
  if (!s) return;
  const sql = getDb();
  await sql`UPDATE studio_sheets SET active = (id = ${id}) WHERE COALESCE(group_id, id) = ${s.groupId}`;
}
/** Delete one version (hidden); the newest remaining one becomes active if it was. Never the last one. */
export async function deleteVersion(id: number): Promise<boolean> {
  const vs = await sheetVersions(id);
  if (vs.length <= 1) return false;
  const me = vs.find((v) => v.id === id);
  if (!me) return false;
  await getDb()`UPDATE studio_sheets SET hidden = TRUE, active = FALSE WHERE id = ${id}`;
  if (me.active) {
    const next = vs.filter((v) => v.id !== id).pop()!;
    await activateVersion(next.id);
  }
  return true;
}
/** A copy of a sheet (its stickers, ideas and settings) as its newest, active version, to edit. */
/** The version of this sheet made before this one (finished, unless `any`), or null. */
export async function versionBefore(id: number, any = false): Promise<number | null> {
  const s = await sheetById(id);
  if (!s) return null;
  const [r] = await getDb()`SELECT id FROM studio_sheets WHERE COALESCE(group_id, id) = ${s.groupId} AND id < ${id} AND NOT hidden AND hero IS NOT NULL AND (${any} OR sheet_url IS NOT NULL) ORDER BY id DESC LIMIT 1`;
  return r ? Number(r.id) : null;
}
export async function cloneAsVersion(baseId: number, note: string | null, opts: { activate?: boolean } = {}): Promise<number | null> {
  await ensure();
  const sql = getDb();
  const [r] = await sql`INSERT INTO studio_sheets (guest_id, order_id, look, label, photo_url, people, hero, poses, ideas, bonus, prompt_idea, title, theme, decor, style_id, outfit, refs, project_id)
    SELECT guest_id, order_id, look, label, photo_url, people, hero, poses, ideas, FALSE, prompt_idea, title, theme, decor, style_id, outfit, refs, project_id FROM studio_sheets WHERE id = ${baseId}
    RETURNING id`;
  if (!r) return null;
  await joinVersions(Number(r.id), baseId, note, opts.activate ?? true);
  return Number(r.id);
}
/** Each pose's idea, by position (e.g. captions of a studio sheet's stickers, so edits can find "the motorcycle one"). */
export async function setSheetIdeas(id: number, ideas: string[]) {
  await ensure();
  await getDb()`UPDATE studio_sheets SET ideas = ${JSON.stringify(ideas)}::jsonb WHERE id = ${id}`;
}
/** A copy's drawing style and (when known) the real photo its likeness comes from. */
export async function setSheetLookPhoto(id: number, look: string, photoUrl: string | null) {
  await ensure();
  const sql = getDb();
  await sql`UPDATE studio_sheets SET look = ${look} WHERE id = ${id}`;
  if (photoUrl) await sql`UPDATE studio_sheets SET photo_url = ${photoUrl} WHERE id = ${id}`;
}
/** A new sheet becomes the newest, active version of another one. */
export async function joinVersions(newId: number, ofId: number, feedback: string | null, activate = true) {
  await ensure();
  const base = await sheetById(ofId);
  if (!base) return;
  const sql = getDb();
  await sql`UPDATE studio_sheets SET group_id = ${base.groupId}, feedback = ${feedback}, label = ${base.label} WHERE id = ${newId}`;
  if (activate) await activateVersion(newId);
  else await sql`UPDATE studio_sheets SET active = FALSE WHERE id = ${newId}`;
}

/** How many times each sheet picture went to the printer from their mail orders (printing or shipped). */
export async function printedByPreview(ownerIds: string[]): Promise<Map<string, number>> {
  await ensure();
  const rows = await getDb()`SELECT lines, preview, sheets FROM studio_orders WHERE guest_id = ANY(${ownerIds}) AND status IN ('printing', 'shipped')`;
  const n = new Map<string, number>();
  for (const r of rows) {
    const lines = (r.lines as { preview?: string | null; qty?: number }[] | null) ?? [{ preview: r.preview as string, qty: Number(r.sheets) || 1 }];
    for (const l of lines) if (l?.preview) n.set(l.preview, (n.get(l.preview) ?? 0) + (Number(l.qty) || 1));
  }
  return n;
}

/** Owner: hide a sheet from a guest's page (or show it again); nothing is deleted. */
export async function setSheetHidden(id: number, hidden: boolean) {
  await ensure();
  await getDb()`UPDATE studio_sheets SET hidden = ${hidden} WHERE id = ${id}`;
}
/** How many new sheets this guest may still make: the free ones plus more for each paid order. */
export async function sheetsLeft(guestId: string): Promise<{ used: number; allowed: number }> {
  await ensure();
  const sql = getDb();
  // sheets made for them (gifts, studio sheets) don't use up their free ones
  const [u] = await sql`SELECT COUNT(*)::int AS n FROM studio_sheets WHERE guest_id = ${guestId} AND NOT bonus AND look <> 'gift' AND created_at >= ${LIMITS_SINCE}`;
  const [p] = await sql`SELECT COUNT(*)::int AS n FROM studio_orders WHERE guest_id = ${guestId} AND status <> 'pending'`;
  if (!LIMITS_ON) return { used: Number(u.n), allowed: Number(u.n) + UNLIMITED };
  return { used: Number(u.n), allowed: SHEET_LIMIT + SHEETS_PER_ORDER * Number(p.n) };
}
/** Start a sheet if they have one left; null when they've used them all. */
export async function reserveSheet(o: { guestId: string; orderId: string; look: string; label: string | null; photoUrl: string; people: number; ideas: string[]; /** an Instagram chat: it keeps its own daily limit */ chat?: boolean }): Promise<number | null> {
  const allowed = o.chat ? 1e6 : (await sheetsLeft(o.guestId)).allowed;
  const rows = await getDb()`
    INSERT INTO studio_sheets (guest_id, order_id, look, label, photo_url, people, ideas, poses)
    SELECT ${o.guestId}, ${o.orderId}, ${o.look}, ${o.label}, ${o.photoUrl}, ${o.people}, ${JSON.stringify(o.ideas)}::jsonb, ${JSON.stringify(o.ideas.map(() => null))}::jsonb
    WHERE (SELECT COUNT(*) FROM studio_sheets WHERE guest_id = ${o.guestId} AND NOT bonus AND look <> 'gift' AND created_at >= ${LIMITS_SINCE}) < ${allowed}
    RETURNING id`;
  return rows.length ? Number(rows[0].id) : null;
}
export async function setSheetHero(id: number, url: string) {
  await getDb()`UPDATE studio_sheets SET hero = ${url} WHERE id = ${id}`;
}
/** A failed first sticker doesn't count against them. */
export async function dropSheet(id: number) {
  await getDb()`DELETE FROM studio_sheets WHERE id = ${id} AND hero IS NULL`;
}
export async function setSheetPose(id: number, i: number, url: string) {
  await getDb()`UPDATE studio_sheets SET poses = jsonb_set(poses, ${`{${i}}`}::text[], to_jsonb(${url}::text)) WHERE id = ${id}`;
}
/** A finished sheet made outside the studio flow (e.g. a gift), owned by this guest, not counted against them. */
export async function insertMadeSheet(o: { ownerId: string; orderId: string; label: string; photoUrl: string; people: number; hero: string; poses: string[] }): Promise<number> {
  await ensure();
  const [r] = await getDb()`INSERT INTO studio_sheets (guest_id, order_id, look, label, photo_url, people, hero, poses, ideas, bonus)
    VALUES (${o.ownerId}, ${o.orderId}, 'gift', ${o.label}, ${o.photoUrl}, ${o.people}, ${o.hero}, ${JSON.stringify(o.poses)}::jsonb, ${JSON.stringify(o.poses.map(() => "gift"))}::jsonb, FALSE)
    RETURNING id`;
  return Number(r.id);
}

/**
 * Owner: put a finished design-studio sheet on a guest's page (idempotent per project + guest):
 * the same picture and print layout, so ordering it prints exactly that sheet. Returns its id.
 */
export async function upsertProjectSheet(o: { ownerId: string; orderId: string; projectId: number; label: string; photoUrl: string; hero: string; poses: string[]; sheetUrl: string; items: unknown[] }): Promise<{ id: number; created: boolean }> {
  await ensure();
  const sql = getDb();
  const [had] = await sql`SELECT id FROM studio_sheets WHERE guest_id = ${o.ownerId} AND project_id = ${o.projectId} LIMIT 1`;
  if (had) {
    await sql`UPDATE studio_sheets SET label = ${o.label}, photo_url = ${o.photoUrl}, hero = ${o.hero}, poses = ${JSON.stringify(o.poses)}::jsonb, sheet_url = ${o.sheetUrl}, items = ${JSON.stringify(o.items)}::jsonb WHERE id = ${had.id}`;
    return { id: Number(had.id), created: false };
  }
  const [r] = await sql`INSERT INTO studio_sheets (guest_id, order_id, look, label, photo_url, people, hero, poses, ideas, bonus, sheet_url, items, project_id)
    VALUES (${o.ownerId}, ${o.orderId}, 'gift', ${o.label}, ${o.photoUrl}, 1, ${o.hero}, ${JSON.stringify(o.poses)}::jsonb, ${JSON.stringify(o.poses.map(() => "gift"))}::jsonb, FALSE, ${o.sheetUrl}, ${JSON.stringify(o.items)}::jsonb, ${o.projectId})
    RETURNING id`;
  return { id: Number(r.id), created: true };
}

/** Keep the reworded idea a sheet was drawn from, so its poses use it too. */
export async function setSheetLabelPrompt(id: number, idea: string) {
  await getDb()`UPDATE studio_sheets SET prompt_idea = ${idea} WHERE id = ${id}`;
}

/** Owner: clear a sheet's drawings so it's drawn again (same photo, same idea). */
export async function clearSheet(id: number) {
  await ensure();
  await getDb()`UPDATE studio_sheets SET hero = NULL, poses = (SELECT jsonb_agg(NULL::text) FROM jsonb_array_elements(ideas)), sheet_url = NULL, items = NULL WHERE id = ${id}`;
}
/** Owner: delete a sheet (e.g. a broken duplicate); it no longer counts against the guest. */
export async function deleteSheet(id: number) {
  await ensure();
  await getDb()`DELETE FROM studio_sheets WHERE id = ${id}`;
}

/** The finished sheet: its picture and its print layout. */
export async function setSheetFinal(id: number, sheetUrl: string, items: unknown[]) {
  await getDb()`UPDATE studio_sheets SET sheet_url = ${sheetUrl}, items = ${JSON.stringify(items)}::jsonb WHERE id = ${id}`;
}
export async function sheetById(id: number): Promise<StudioSheet | null> {
  await ensure();
  const [r] = await getDb()`SELECT * FROM studio_sheets WHERE id = ${id}`;
  return r ? sheetFrom(r as Record<string, unknown>) : null;
}
export async function setSheetImage(id: number, ownerId: string, orderId: string, url: string) {
  await getDb()`UPDATE studio_sheets SET sheet_url = ${url} WHERE id = ${id} AND (guest_id = ${ownerId} OR (bonus AND order_id = ${orderId}))`;
}

/**
 * A ready-made style sheet for this link (free, made once): the sheet if it's drawn, "pending" while
 * another request draws its sticker, or a new id to draw it now. Stuck draws free up after 4 minutes.
 */
export async function claimDeckSheet(o: { orderId: string; ownerId: string; look: string; photoUrl: string; people: number; ideas: string[] }): Promise<StudioSheet | "pending" | number> {
  await ensure();
  const sql = getDb();
  await sql`DELETE FROM studio_sheets WHERE bonus AND order_id = ${o.orderId} AND look = ${o.look} AND hero IS NULL AND created_at < NOW() - INTERVAL '4 minutes'`;
  const ins = await sql`INSERT INTO studio_sheets (guest_id, order_id, look, photo_url, people, ideas, poses, bonus)
    VALUES (${o.ownerId}, ${o.orderId}, ${o.look}, ${o.photoUrl}, ${o.people}, ${JSON.stringify(o.ideas)}::jsonb, ${JSON.stringify(o.ideas.map(() => null))}::jsonb, TRUE)
    ON CONFLICT (order_id, look) WHERE bonus DO NOTHING RETURNING id`;
  if (ins.length) return Number(ins[0].id);
  const [r] = await sql`SELECT * FROM studio_sheets WHERE bonus AND order_id = ${o.orderId} AND look = ${o.look}`;
  return r && r.hero ? sheetFrom(r as Record<string, unknown>) : "pending";
}
/** Owner: throw away a ready-made style sheet so it's drawn again (e.g. after a prompt change). */
export async function resetDeckSheet(orderId: string, look: string) {
  await ensure();
  await getDb()`DELETE FROM studio_sheets WHERE bonus AND order_id = ${orderId} AND look = ${look}`;
}
/** Is the ready-made style sheet for this link already claimed? (cheap check for the page) */
export async function deckOrderPeople(orderId: string): Promise<number | null> {
  await ensure();
  const [r] = await getDb()`SELECT people FROM studio_sheets WHERE bonus AND order_id = ${orderId} LIMIT 1`;
  return r ? Number(r.people) : null;
}

/** Photos a guest added (uploaded or taken in the studio), newest first. */
export async function guestPhotos(guestId: string): Promise<string[]> {
  await ensure();
  const rows = await getDb()`SELECT url FROM studio_guest_photos WHERE guest_id = ${guestId} ORDER BY created_at DESC LIMIT 12`;
  return rows.map((r) => String(r.url));
}
export async function addGuestPhoto(guestId: string, url: string) {
  await ensure();
  await getDb()`INSERT INTO studio_guest_photos (guest_id, url) VALUES (${guestId}, ${url}) ON CONFLICT DO NOTHING`;
}
