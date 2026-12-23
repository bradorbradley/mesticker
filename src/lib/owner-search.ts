import { isSceneTheme, partyTheme } from "@/lib/party-themes";
import { pageUrl } from "@/lib/page-slug";
import { getDb } from "@/lib/db";
import { meKey } from "@/lib/me-link";
import { getPartyEvent } from "@/lib/party-events";
import { ensureAccountTables } from "@/lib/me-account";
import { hasEmail } from "@/lib/guests";
import { STICKER_STYLES } from "@/lib/sticker-styles";

/**
 * Owner-only, read-only lookups for the MCP server (an agent like Muse finding someone's
 * sheets to make a video): people by name/email, their sheets, and one sheet's every image.
 *
 * Sheet ids are prefixed by where the sheet lives:
 *   party:<orderId>   a sheet printed at a party (guest_creations)
 *   sheet:<id>        a sheet on someone's page (studio_sheets: made on their phone, or a design-studio sheet given to them)
 *   project:<id>      a design-studio project (ds_projects), the owner's own designs
 */

const SITE = "https://mesticker.fun";
const page = (orderId: string | null | undefined) => {
  if (!orderId) return null;
  try {
    return `${SITE}/me/${meKey(orderId)}`;
  } catch {
    return null;
  }
};
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const eventName = (slug: unknown) => getPartyEvent(slug)?.name ?? (typeof slug === "string" ? slug : null);
const first = (name: unknown) => (typeof name === "string" && name.trim() ? name.trim().split(/\s+/)[0] : null);
const styleName = (look: string) => STICKER_STYLES.find((st) => st.id === look)?.name ?? look;
const looksLikeEmail = (q: string) => q.includes("@");

/** The sticker images on a laid-out sheet, in reading order (no brand tag, no title/decor art when the sheet has a sticker band). */
function stickersOf(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const its = items as { url?: string; brand?: boolean; x?: number; y?: number; kind?: string }[];
  const pick = (min: number) =>
    its
      .filter((it) => !it.brand && typeof it.url === "string" && Number(it.y ?? 1) >= min && (!it.kind || it.kind === "sticker"))
      .sort((a, b) => Number(a.y ?? 0) - Number(b.y ?? 0) || Number(a.x ?? 0) - Number(b.x ?? 0))
      .map((it) => it.url as string);
  const big = [...new Set(pick(0.95))];
  return big.length ? big : [...new Set(pick(-1))];
}

export interface PersonHit {
  person_id: string;
  first_name: string | null;
  email?: string;
  events: string[];
  page: string | null;
  party_sheets: number;
  page_sheets: number;
  source: "guest" | "gift";
}

/** People whose name (or email, when the query is one) matches. */
async function findPeopleRaw(query: string, limit = 20): Promise<PersonHit[]> {
  await ensureAccountTables();
  const sql = getDb();
  const q = query.trim();
  if (!q) return [];
  const pat = like(q);
  const emailQ = looksLikeEmail(q);
  const guests = emailQ
    ? await sql`SELECT * FROM event_guests WHERE email ILIKE ${pat} ORDER BY created_at DESC LIMIT ${limit}`
    : await sql`SELECT * FROM event_guests WHERE name ILIKE ${pat} ORDER BY created_at DESC LIMIT ${limit}`;
  const out: PersonHit[] = [];
  for (const g of guests) {
    const id = String(g.id);
    const creations = await sql`SELECT order_id, event FROM guest_creations WHERE guest_id = ${id} ORDER BY created_at DESC`;
    const orderIds = creations.map((c) => String(c.order_id));
    const owners = [id, ...orderIds.map((o) => `order:${o}`)];
    const [{ n }] = await sql`SELECT COUNT(DISTINCT COALESCE(group_id, id))::int AS n FROM studio_sheets WHERE guest_id = ANY(${owners}) AND NOT hidden AND hero IS NOT NULL`;
    out.push({
      person_id: id,
      first_name: first(g.name),
      ...(emailQ && hasEmail(String(g.email)) ? { email: String(g.email) } : {}),
      events: [...new Set(creations.map((c) => eventName(c.event)).filter(Boolean) as string[])],
      page: page(orderIds[0]),
      party_sheets: creations.length,
      page_sheets: Number(n) || 0,
      source: "guest",
    });
  }
  // invite / gift pages made in the design studio for someone (by the name on the invite)
  if (!emailQ) {
    const gifts = await sql`SELECT * FROM studio_gifts WHERE name ILIKE ${pat} ORDER BY created_at DESC LIMIT ${limit}`.catch(() => []);
    for (const gf of gifts) {
      const orderId = String(gf.order_id);
      const [c] = await sql`SELECT guest_id, event FROM guest_creations WHERE order_id = ${orderId}`;
      if (c?.guest_id && out.some((o) => o.person_id === String(c.guest_id))) continue;
      const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM studio_sheets WHERE (guest_id = ${`order:${orderId}`} OR order_id = ${orderId}) AND NOT hidden AND hero IS NOT NULL`;
      out.push({
        person_id: c?.guest_id ? String(c.guest_id) : `order:${orderId}`,
        first_name: first(gf.name),
        events: c?.event ? [eventName(c.event)!].filter(Boolean) : [],
        page: page(orderId),
        party_sheets: 0,
        page_sheets: Number(n) || 0,
        source: "gift",
      });
    }
  }
  return out.sort((a, b) => b.party_sheets + b.page_sheets - (a.party_sheets + a.page_sheets));
}

export interface SheetHit {
  id: string;
  title: string | null;
  kind: "party" | "page" | "studio_project";
  person: string | null;
  event: string | null;
  created: string | null;
  sheet_image: string | null;
  main_sticker: string | null;
  page: string | null;
  /** how the query matched: in the title/name (strong) or only in the sticker ideas (weak) */
  match?: "title" | "ideas";
}

/** Owner ids (studio_sheets.guest_id values) and order ids for a person id (guest id or "order:<id>"). */
async function ownersOf(personId: string) {
  const sql = getDb();
  if (personId.startsWith("order:")) {
    const orderId = personId.slice(6);
    return { owners: [personId], orderIds: [orderId], name: null as string | null };
  }
  const [g] = await sql`SELECT name FROM event_guests WHERE id = ${personId}`;
  const creations = await sql`SELECT order_id FROM guest_creations WHERE guest_id = ${personId}`;
  const orderIds = creations.map((c) => String(c.order_id));
  return { owners: [personId, ...orderIds.map((o) => `order:${o}`)], orderIds, name: first(g?.name) };
}

/**
 * Sheets for a person and/or matching some text (title, label, theme, style, ideas, project name).
 * `person` is a person_id from findPeople, or a name (every matching person is included).
 */
async function listSheetsRaw(o: { person?: string | null; query?: string | null; event?: string | null; limit?: number }): Promise<SheetHit[]> {
  await ensureAccountTables();
  const sql = getDb();
  const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
  const q = o.query?.trim() || null;
  const pat = q ? like(q) : null;
  const ev = o.event?.trim() || null;

  let owners: string[] | null = null;
  let orderIds: string[] | null = null;
  const names = new Map<string, string | null>();
  if (o.person?.trim()) {
    const p = o.person.trim();
    const ids = /^(order:)?[\w-]{8,}$/.test(p) && !/\s/.test(p) ? [p] : (await findPeople(p, 10)).map((h) => h.person_id);
    owners = [];
    orderIds = [];
    for (const id of ids) {
      const x = await ownersOf(id);
      owners.push(...x.owners);
      orderIds.push(...x.orderIds);
      for (const ow of x.owners) names.set(ow, x.name);
    }
    if (!owners.length) return [];
  }

  const hits: SheetHit[] = [];

  // party sheets
  {
    const rows = orderIds
      ? await sql`SELECT order_id, page_label, event, guest_id, sheets, sticker_url, created_at FROM guest_creations WHERE order_id = ANY(${orderIds}) AND NOT COALESCE(page_hidden, FALSE) ORDER BY created_at DESC`
      : q || ev
        ? await sql`SELECT gc.order_id, gc.page_label, gc.event, gc.guest_id, gc.sheets, gc.sticker_url, gc.created_at FROM guest_creations gc LEFT JOIN event_guests g ON g.id = gc.guest_id
            WHERE NOT COALESCE(gc.page_hidden, FALSE) AND jsonb_array_length(gc.sheets) > 0
              AND (${pat}::text IS NULL OR gc.page_label ILIKE ${pat} OR gc.event ILIKE ${pat} OR g.name ILIKE ${pat})
            ORDER BY gc.created_at DESC LIMIT ${limit}`
        : await sql`SELECT order_id, page_label, event, guest_id, sheets, sticker_url, created_at FROM guest_creations WHERE jsonb_array_length(sheets) > 0 ORDER BY created_at DESC LIMIT ${limit}`;
    for (const r of rows) {
      const evName = eventName(r.event);
      const title = (r.page_label as string) || evName;
      if (pat && orderIds && ![title, evName, r.event].some((t) => typeof t === "string" && t.toLowerCase().includes(q!.toLowerCase()))) continue;
      if (ev && ![evName, r.event].some((t) => typeof t === "string" && t.toLowerCase().includes(ev.toLowerCase()))) continue;
      const sheets = (typeof r.sheets === "string" ? JSON.parse(r.sheets) : r.sheets) as string[];
      hits.push({
        id: `party:${r.order_id}`,
        title,
        kind: "party",
        person: names.get(String(r.guest_id)) ?? null,
        event: evName,
        created: iso(r.created_at),
        sheet_image: sheets?.[0] ?? null,
        main_sticker: (r.sticker_url as string) ?? null,
        page: page(String(r.order_id)),
      });
    }
  }

  // sheets on people's pages (active version of each)
  if (!ev) {
    const rows = owners
      ? await sql`SELECT id, label, title, look, theme, guest_id, created_at, sheet_url, hero, order_id FROM studio_sheets WHERE guest_id = ANY(${owners}) AND NOT hidden AND active AND hero IS NOT NULL
          AND (${pat}::text IS NULL OR label ILIKE ${pat} OR title ILIKE ${pat} OR look ILIKE ${pat} OR theme ILIKE ${pat} OR prompt_idea ILIKE ${pat} OR ideas::text ILIKE ${pat})
          ORDER BY created_at DESC LIMIT ${limit}`
      : await sql`SELECT id, label, title, look, theme, guest_id, created_at, sheet_url, hero, order_id FROM studio_sheets WHERE NOT hidden AND active AND hero IS NOT NULL
          AND (${pat}::text IS NULL OR label ILIKE ${pat} OR title ILIKE ${pat} OR look ILIKE ${pat} OR theme ILIKE ${pat} OR prompt_idea ILIKE ${pat} OR ideas::text ILIKE ${pat})
          ORDER BY created_at DESC LIMIT ${limit}`;
    for (const r of rows) {
      const title = (r.label as string) || (r.title as string) || styleName(String(r.look));
      const strong = !q || [r.label, r.title, r.look, r.theme].some((t) => typeof t === "string" && t.toLowerCase().includes(q.toLowerCase()));
      hits.push({
        id: `sheet:${r.id}`,
        title,
        ...(q ? { match: strong ? ("title" as const) : ("ideas" as const) } : {}),
        kind: "page",
        person: names.get(String(r.guest_id)) ?? null,
        event: null,
        created: iso(r.created_at),
        sheet_image: (r.sheet_url as string) ?? null,
        main_sticker: (r.hero as string) ?? null,
        page: page(String(r.order_id)),
      });
    }
  }

  // the owner's design-studio projects (only when searching by text, or for projects given to this person)
  if (!ev && (pat || owners)) {
    const given = owners ? await sql`SELECT DISTINCT project_id FROM studio_sheets WHERE guest_id = ANY(${owners}) AND project_id IS NOT NULL` : [];
    const givenIds = given.map((g) => Number(g.project_id));
    const rows = pat
      ? owners
        ? await sql`SELECT * FROM ds_projects WHERE NOT archived AND id = ANY(${givenIds}) AND (name ILIKE ${pat} OR brief ILIKE ${pat} OR opts::text ILIKE ${pat} OR ideas::text ILIKE ${pat}) ORDER BY updated_at DESC`
        : await sql`SELECT * FROM ds_projects WHERE NOT archived AND (name ILIKE ${pat} OR brief ILIKE ${pat} OR opts::text ILIKE ${pat} OR ideas::text ILIKE ${pat}) ORDER BY updated_at DESC LIMIT ${limit}`
      : await sql`SELECT * FROM ds_projects WHERE NOT archived AND id = ANY(${givenIds}) ORDER BY updated_at DESC`;
    for (const r of rows) {
      const opts = (r.opts as { title?: string }) ?? {};
      const stickers = stickersOf(r.items);
      const pages = await sql`SELECT DISTINCT order_id FROM studio_sheets WHERE project_id = ${Number(r.id)} AND NOT hidden`;
      const strong = !q || [r.name, opts.title, r.brief].some((t) => typeof t === "string" && t.toLowerCase().includes(q.toLowerCase()));
      hits.push({
        id: `project:${r.id}`,
        title: opts.title?.trim() || String(r.name),
        ...(q ? { match: strong ? ("title" as const) : ("ideas" as const) } : {}),
        kind: "studio_project",
        person: null,
        event: null,
        created: iso(r.created_at),
        sheet_image: (r.sheet_url as string) ?? null,
        main_sticker: stickers[0] ?? null,
        page: page(pages[0] ? String(pages[0].order_id) : null),
      });
    }
  }
  // a text search: title/name matches first; sticker-idea-only matches only when nothing matched by title
  if (q) {
    const strong = hits.filter((h) => h.match !== "ideas");
    return (strong.length ? strong : hits).slice(0, limit);
  }
  return hits.slice(0, limit);
}

/** A design-studio project's original photos: the ones picked on it, else the ones its drawings were made from. */
async function projectPhotos(projectId: number, photoIds: number[]): Promise<string[]> {
  const sql = getDb();
  let ids = photoIds;
  if (!ids.length) {
    const gens = await sql`SELECT DISTINCT jsonb_array_elements(photo_ids)::bigint AS pid FROM ds_gens WHERE project_id = ${projectId} AND status = 'done'`;
    ids = gens.map((g) => Number(g.pid));
  }
  if (!ids.length) return [];
  const photos = await sql`SELECT id, url FROM ds_photos WHERE id = ANY(${ids})`;
  return ids.map((pid) => photos.find((p) => Number(p.id) === pid)?.url as string | undefined).filter((u): u is string => !!u);
}

/** Everything about one sheet: every image needed to make a video from it. */
async function getSheetRaw(id: string) {
  await ensureAccountTables();
  const sql = getDb();
  const [kind, raw] = [id.split(":")[0], id.slice(id.indexOf(":") + 1)];
  if (kind === "party") {
    const [r] = await sql`SELECT gc.*, g.name FROM guest_creations gc LEFT JOIN event_guests g ON g.id = gc.guest_id WHERE gc.order_id = ${raw}`;
    if (!r) return null;
    const parse = (v: unknown) => ((typeof v === "string" ? JSON.parse(v) : v) as string[]) ?? [];
    const sheets = parse(r.sheets);
    return {
      id,
      kind: "party",
      title: (r.page_label as string) || eventName(r.event),
      person: first(r.name),
      event: eventName(r.event),
      created: iso(r.created_at),
      sheet_image: sheets[0] ?? null,
      all_sheet_images: sheets,
      original_photos: [r.photo_url].filter(Boolean),
      main_sticker: (r.sticker_url as string) ?? null,
      stickers: parse(r.stickers),
      page: page(raw),
    };
  }
  if (kind === "sheet") {
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    const [r] = await sql`SELECT * FROM studio_sheets WHERE id = ${n}`;
    if (!r) return null;
    const versions = await sql`SELECT id, active, feedback, sheet_url, hero, created_at FROM studio_sheets WHERE COALESCE(group_id, id) = ${Number(r.group_id ?? r.id)} AND NOT hidden ORDER BY created_at`;
    const poses = ((r.poses as (string | null)[]) ?? []).filter(Boolean) as string[];
    const laid = stickersOf(r.items);
    const ownerGuest = String(r.guest_id).startsWith("order:") ? null : String(r.guest_id);
    const [g] = ownerGuest ? await sql`SELECT name FROM event_guests WHERE id = ${ownerGuest}` : [];
    return {
      id,
      kind: "page",
      title: (r.label as string) || (r.title as string) || null,
      title_on_sheet: (r.title as string) ?? null,
      person: first(g?.name),
      style: String(r.look),
      theme: isSceneTheme(r.theme as string) ? partyTheme(r.theme).name : (r.theme as string) ?? null,
      created: iso(r.created_at),
      sheet_image: (r.sheet_url as string) ?? null,
      print_frame: (r.frame as string) ?? null,
      original_photos:
        r.project_id != null && /\/sticker-/.test(String(r.photo_url))
          ? await projectPhotos(Number(r.project_id), ((await sql`SELECT photo_ids FROM ds_projects WHERE id = ${Number(r.project_id)}`)[0]?.photo_ids as number[] ?? []).map(Number))
          : [r.photo_url].filter(Boolean),
      main_sticker: (r.hero as string) ?? null,
      stickers: laid.length ? laid : [r.hero, ...poses].filter(Boolean),
      sticker_ideas: (r.ideas as string[]) ?? [],
      from_design_project: r.project_id == null ? null : `project:${r.project_id}`,
      versions: versions.map((v) => ({ id: `sheet:${v.id}`, in_use: v.active !== false, feedback: (v.feedback as string) ?? null, sheet_image: (v.sheet_url as string) ?? null, main_sticker: (v.hero as string) ?? null, created: iso(v.created_at) })),
      page: page(String(r.order_id)),
    };
  }
  if (kind === "project") {
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    const [r] = await sql`SELECT * FROM ds_projects WHERE id = ${n}`;
    if (!r) return null;
    const photoIds = ((r.photo_ids as number[]) ?? []).map(Number);
    const stickers = stickersOf(r.items);
    const opts = (r.opts as { title?: string; theme?: string; decor?: string }) ?? {};
    const pages = await sql`SELECT id, order_id FROM studio_sheets WHERE project_id = ${n} AND NOT hidden ORDER BY created_at`;
    return {
      id,
      kind: "studio_project",
      title: opts.title?.trim() || String(r.name),
      project_name: String(r.name),
      brief: (r.brief as string) ?? null,
      style: (r.style as string) ?? null,
      theme: opts.theme ?? null,
      created: iso(r.created_at),
      finished: !!r.final,
      sheet_image: (r.sheet_url as string) ?? null,
      print_frame: (r.frame as string) ?? null,
      original_photos: await projectPhotos(n, photoIds),
      main_sticker: stickers[0] ?? null,
      stickers,
      given_to_pages: pages.map((p) => ({ id: `sheet:${p.id}`, page: page(String(p.order_id)) })),
      page: page(pages[0] ? String(pages[0].order_id) : null),
    };
  }
  return null;
}

// page links are shown friendly (mesticker.fun/<name>-<code>); the /me/<key> form still works
const ME_LINK = /^https:\/\/mesticker\.fun\/me\/([\w-]{8,64})\.[\w-]+$/;
async function friendly<T>(v: T, key = ""): Promise<T> {
  if (typeof v === "string") {
    const m = key === "page" ? v.match(ME_LINK) : null;
    return (m ? await pageUrl(m[1]) : v) as T;
  }
  if (Array.isArray(v)) return (await Promise.all(v.map((x) => friendly(x, key)))) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = await friendly(x, k);
    return out as T;
  }
  return v;
}
export async function findPeople(query: string, limit = 20): Promise<PersonHit[]> {
  return friendly(await findPeopleRaw(query, limit));
}
export async function listSheets(o: Parameters<typeof listSheetsRaw>[0]): Promise<SheetHit[]> {
  return friendly(await listSheetsRaw(o));
}
export async function getSheet(id: string) {
  return friendly(await getSheetRaw(id));
}
